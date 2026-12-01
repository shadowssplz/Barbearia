-- =====================================================================
--  BARBEARIA — banco de dados completo (Supabase / PostgreSQL)
--  Rode este arquivo inteiro no SQL Editor do Supabase (ou `supabase db push`).
--
--  Aqui fica TODA a regra de negócio, para que app, site e bot do WhatsApp
--  usem exatamente a mesma lógica:
--    • horários livres / agendar / remarcar / cancelar
--    • falta após X min de tolerância -> libera a vaga para o próximo cliente
--      e avisa o faltante com os dias em que aquele horário está livre
--    • lista de espera e oferta de "adiantar" horário
--    • RFV (Recência, Frequência, Valor) + campanhas por WhatsApp
--    • fila de saída do WhatsApp (outbox), enviada pela Edge Function
-- =====================================================================

create extension if not exists btree_gist;   -- necessário para impedir horários sobrepostos

-- ---------------------------------------------------------------------
-- 1. TABELAS
-- ---------------------------------------------------------------------

-- Configuração geral (uma única linha, id = 1)
create table if not exists public.config (
  id                   int primary key default 1 check (id = 1),
  nome_barbearia       text    not null default 'Barbearia',
  fuso                 text    not null default 'America/Fortaleza',
  intervalo_slot_min   int     not null default 30,  -- de quanto em quanto tempo aparecem os horários
  tolerancia_min       int     not null default 10,  -- atraso máximo antes de virar falta
  atraso_max_min       int     not null default 15,  -- quanto o cliente pode "avisar que atrasa" a mais
  dias_sugestao        int     not null default 14,  -- quantos dias à frente sugerir ao faltante
  horario_referencia   time,                         -- horário estipulado p/ sugerir; nulo = mesmo horário perdido
  rfv_janela_dias      int     not null default 180, -- janela para frequência e valor
  rfv_intervalo_dias   int     not null default 15,  -- não manda campanha RFV p/ o mesmo cliente antes disso
  link_app             text    default 'https://seusite.com'
);
insert into public.config (id) values (1) on conflict do nothing;

-- Perfil de cada usuário (cliente ou admin). Criado automaticamente no cadastro.
create table if not exists public.profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  nome       text not null default '',
  telefone   text unique,                 -- só dígitos com DDI: 5585999998888
  role       text not null default 'cliente' check (role in ('cliente','admin')),
  faltas     int  not null default 0,
  criado_em  timestamptz not null default now()
);

create table if not exists public.barbeiros (
  id     uuid primary key default gen_random_uuid(),
  nome   text not null,
  ativo  boolean not null default true
);

-- Categorias/serviços com preço editável pelo admin
create table if not exists public.servicos (
  id           uuid primary key default gen_random_uuid(),
  nome         text not null unique,
  descricao    text,
  preco        numeric(10,2) not null check (preco >= 0),
  duracao_min  int not null check (duracao_min > 0),
  ordem        int not null default 0,
  ativo        boolean not null default true
);

-- Horário de funcionamento por dia da semana (0 = domingo ... 6 = sábado).
-- Dia sem linha = fechado.
create table if not exists public.horarios_funcionamento (
  dia_semana     int primary key check (dia_semana between 0 and 6),
  abre           time not null,
  fecha          time not null,
  almoco_inicio  time,
  almoco_fim     time,
  check (fecha > abre)
);

-- Folgas, feriados, bloqueios pontuais (barbeiro_id nulo = barbearia inteira)
create table if not exists public.bloqueios (
  id           uuid primary key default gen_random_uuid(),
  barbeiro_id  uuid references public.barbeiros(id) on delete cascade,
  inicio       timestamptz not null,
  fim          timestamptz not null,
  motivo       text,
  check (fim > inicio)
);

create table if not exists public.agendamentos (
  id                      uuid primary key default gen_random_uuid(),
  cliente_id              uuid not null references public.profiles(id) on delete cascade,
  barbeiro_id             uuid not null references public.barbeiros(id),
  servico_id              uuid not null references public.servicos(id),
  inicio                  timestamptz not null,
  fim                     timestamptz not null,
  valor                   numeric(10,2) not null,
  status                  text not null default 'agendado'
                          check (status in ('agendado','confirmado','em_atendimento','concluido','cancelado','falta')),
  origem                  text not null default 'app'
                          check (origem in ('app','bot','admin','lista_espera')),
  atraso_avisado_min      int  not null default 0,
  oferta_antecipar_para   timestamptz,          -- vaga oferecida para adiantar
  check_in_em             timestamptz,
  justificativa           text,
  cancelado_motivo        text,
  criado_em               timestamptz not null default now(),
  check (fim > inicio),
  -- GARANTIA no banco: o mesmo barbeiro nunca tem dois horários ativos sobrepostos
  constraint sem_sobreposicao exclude using gist (
    barbeiro_id with =,
    tstzrange(inicio, fim) with &&
  ) where (status in ('agendado','confirmado','em_atendimento'))
);
create index if not exists agendamentos_cliente_idx on public.agendamentos (cliente_id, inicio desc);
create index if not exists agendamentos_inicio_idx  on public.agendamentos (inicio);

-- Lista de espera: "se abrir vaga nesse dia entre X e Y, pode me encaixar"
create table if not exists public.lista_espera (
  id           uuid primary key default gen_random_uuid(),
  cliente_id   uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  servico_id   uuid not null references public.servicos(id),
  barbeiro_id  uuid references public.barbeiros(id),   -- nulo = qualquer barbeiro
  data         date not null,
  hora_de      time not null,
  hora_ate     time not null,
  status       text not null default 'aguardando' check (status in ('aguardando','atendido','cancelado')),
  criado_em    timestamptz not null default now(),
  check (hora_ate >= hora_de)
);

-- Notificações dentro do app (o mesmo aviso também vai pro WhatsApp)
create table if not exists public.notificacoes (
  id          uuid primary key default gen_random_uuid(),
  cliente_id  uuid not null references public.profiles(id) on delete cascade,
  titulo      text not null,
  mensagem    text not null,
  dados       jsonb not null default '{}',
  lida        boolean not null default false,
  criado_em   timestamptz not null default now()
);
create index if not exists notificacoes_cliente_idx on public.notificacoes (cliente_id, criado_em desc);

-- Fila de saída do WhatsApp (a Edge Function whatsapp-dispatch envia)
create table if not exists public.fila_whatsapp (
  id          bigserial primary key,
  telefone    text not null,
  mensagem    text not null,
  status      text not null default 'pendente' check (status in ('pendente','enviando','enviado','erro')),
  tentativas  int  not null default 0,
  erro        text,
  criado_em   timestamptz not null default now(),
  enviado_em  timestamptz
);
create index if not exists fila_whatsapp_pend_idx on public.fila_whatsapp (status, criado_em);

-- Mensagens por segmento RFV (editáveis pelo admin). Variáveis: {nome} {link}
create table if not exists public.rfv_mensagens (
  segmento  text primary key,
  mensagem  text not null,
  ativo     boolean not null default true
);

create table if not exists public.rfv_envios (
  id          bigserial primary key,
  cliente_id  uuid not null references public.profiles(id) on delete cascade,
  segmento    text not null,
  enviado_em  timestamptz not null default now()
);

-- Estado da conversa do bot por telefone
create table if not exists public.bot_sessoes (
  telefone       text primary key,
  estado         text not null default 'menu',
  dados          jsonb not null default '{}',
  atualizado_em  timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 2. FUNÇÕES AUXILIARES
-- ---------------------------------------------------------------------

create or replace function public.cfg() returns public.config
language sql stable security definer set search_path = public as
$$ select * from public.config where id = 1 $$;

create or replace function public.fuso() returns text
language sql stable security definer set search_path = public as
$$ select fuso from public.config where id = 1 $$;

-- Chamadas do sistema: Edge Functions (service_role) ou SQL direto/pg_cron (sem JWT)
create or replace function public.eh_sistema() returns boolean
language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', 'service_role') = 'service_role'
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select public.eh_sistema()
      or exists (select 1 from public.profiles where id = auth.uid() and role = 'admin')
$$;

-- "85 99999-8888" -> "5585999998888"
create or replace function public.normalizar_telefone(p text) returns text
language sql immutable as $$
  select case
    when p is null or regexp_replace(p, '\D', '', 'g') = '' then null
    when length(regexp_replace(p, '\D', '', 'g')) in (10, 11) then '55' || regexp_replace(p, '\D', '', 'g')
    else regexp_replace(p, '\D', '', 'g')
  end
$$;

-- "ter 02/12 14:30"
create or replace function public.fmt_data(p timestamptz, p_com_hora boolean default true) returns text
language sql stable set search_path = public as $$
  select (array['dom','seg','ter','qua','qui','sex','sáb'])[extract(dow from p at time zone public.fuso())::int + 1]
         || ' ' || to_char(p at time zone public.fuso(), 'DD/MM')
         || case when p_com_hora then ' ' || to_char(p at time zone public.fuso(), 'HH24:MI') else '' end
$$;

-- Próximo múltiplo de 5 minutos (para encaixes "agora")
create or replace function public.arredondar_5min(p timestamptz) returns timestamptz
language sql immutable as $$
  select to_timestamp(ceil(extract(epoch from p) / 300) * 300)
$$;

-- Cria notificação no app e (opcional) coloca a mesma mensagem na fila do WhatsApp
create or replace function public.notificar(p_cliente uuid, p_titulo text, p_msg text,
                                             p_whats boolean default true, p_dados jsonb default '{}')
returns void language plpgsql security definer set search_path = public as $$
declare v_tel text;
begin
  insert into notificacoes (cliente_id, titulo, mensagem, dados) values (p_cliente, p_titulo, p_msg, p_dados);
  if p_whats then
    select telefone into v_tel from profiles where id = p_cliente;
    if v_tel is not null then
      insert into fila_whatsapp (telefone, mensagem) values (v_tel, '*' || p_titulo || '*' || E'\n' || p_msg);
    end if;
  end if;
end $$;

-- Cria o perfil automaticamente quando alguém se cadastra
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, nome, telefone)
  values (new.id,
          coalesce(new.raw_user_meta_data ->> 'nome', ''),
          public.normalizar_telefone(new.raw_user_meta_data ->> 'telefone'))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Cliente não pode se promover a admin nem zerar as próprias faltas
create or replace function public.proteger_profile() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.telefone := public.normalizar_telefone(new.telefone);
  if not public.is_admin() and (new.role is distinct from old.role or new.faltas is distinct from old.faltas) then
    raise exception 'Sem permissão para alterar este campo';
  end if;
  return new;
end $$;

drop trigger if exists proteger_profile on public.profiles;
create trigger proteger_profile before update on public.profiles
  for each row execute function public.proteger_profile();

-- ---------------------------------------------------------------------
-- 3. HORÁRIOS LIVRES (fonte única da verdade para app, site e bot)
-- ---------------------------------------------------------------------

create or replace function public.slot_disponivel(p_barbeiro uuid, p_inicio timestamptz, p_duracao int,
                                                   p_ignorar uuid default null)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  v_tz   text := public.fuso();
  v_ini  timestamp := p_inicio at time zone v_tz;
  v_fim  timestamp := v_ini + make_interval(mins => p_duracao);
  h      horarios_funcionamento;
begin
  if p_inicio < now() then return false; end if;
  if not exists (select 1 from barbeiros where id = p_barbeiro and ativo) then return false; end if;

  select * into h from horarios_funcionamento where dia_semana = extract(dow from v_ini)::int;
  if not found then return false; end if;                                   -- fechado
  if v_fim::date <> v_ini::date then return false; end if;
  if v_ini::time < h.abre or v_fim::time > h.fecha then return false; end if; -- fora do expediente
  if h.almoco_inicio is not null and v_ini::time < h.almoco_fim and v_fim::time > h.almoco_inicio then
    return false;                                                           -- almoço
  end if;

  if exists (select 1 from agendamentos a
             where a.barbeiro_id = p_barbeiro
               and a.status in ('agendado','confirmado','em_atendimento')
               and (p_ignorar is null or a.id <> p_ignorar)
               and tstzrange(a.inicio, a.fim) && tstzrange(p_inicio, p_inicio + make_interval(mins => p_duracao))) then
    return false;                                                           -- já ocupado
  end if;

  if exists (select 1 from bloqueios b
             where (b.barbeiro_id is null or b.barbeiro_id = p_barbeiro)
               and tstzrange(b.inicio, b.fim) && tstzrange(p_inicio, p_inicio + make_interval(mins => p_duracao))) then
    return false;                                                           -- folga/feriado
  end if;

  return true;
end $$;

-- Lista os horários livres de um barbeiro num dia para um serviço de X minutos
create or replace function public.horarios_livres(p_barbeiro uuid, p_data date, p_duracao int)
returns setof timestamptz language sql stable security definer set search_path = public as $$
  select t
  from horarios_funcionamento h,
       lateral generate_series(
         (p_data + h.abre) at time zone public.fuso(),
         (p_data + h.fecha) at time zone public.fuso() - make_interval(mins => p_duracao),
         make_interval(mins => (select intervalo_slot_min from config where id = 1))
       ) t
  where h.dia_semana = extract(dow from p_data)::int
    and public.slot_disponivel(p_barbeiro, t, p_duracao)
  order by t
$$;

-- Próximos dias em que um determinado horário está livre (usado no aviso de falta)
create or replace function public.dias_livres_no_horario(p_barbeiro uuid, p_hora time, p_duracao int,
                                                          p_dias int default null)
returns table (dia date, inicio timestamptz)
language sql stable security definer set search_path = public as $$
  select d::date, (d::date + p_hora) at time zone public.fuso()
  from generate_series((now() at time zone public.fuso())::date + 1,
                       (now() at time zone public.fuso())::date + coalesce(p_dias, (select dias_sugestao from config where id = 1)),
                       interval '1 day') d
  where public.slot_disponivel(p_barbeiro, (d::date + p_hora) at time zone public.fuso(), p_duracao)
  order by 1
$$;

-- ---------------------------------------------------------------------
-- 4. AÇÕES DE AGENDAMENTO
-- ---------------------------------------------------------------------

-- Garante que quem chama é o dono do agendamento, admin ou o sistema (bot)
create or replace function public.checar_dono(p_cliente uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_admin() or p_cliente = auth.uid()) then
    raise exception 'Sem permissão';
  end if;
end $$;

create or replace function public.agendar(p_servico uuid, p_barbeiro uuid, p_inicio timestamptz,
                                          p_cliente uuid default null, p_origem text default 'app')
returns public.agendamentos
language plpgsql security definer set search_path = public as $$
declare
  v_cliente uuid := coalesce(p_cliente, auth.uid());
  s servicos;
  r agendamentos;
begin
  if v_cliente is null then raise exception 'Faça login para agendar'; end if;
  perform public.checar_dono(v_cliente);

  select * into s from servicos where id = p_servico and ativo;
  if not found then raise exception 'Serviço indisponível'; end if;

  if not public.slot_disponivel(p_barbeiro, p_inicio, s.duracao_min) then
    raise exception 'Horário indisponível, escolha outro';
  end if;

  begin
    insert into agendamentos (cliente_id, barbeiro_id, servico_id, inicio, fim, valor, origem)
    values (v_cliente, p_barbeiro, p_servico, p_inicio, p_inicio + make_interval(mins => s.duracao_min), s.preco,
            case when public.is_admin() and p_cliente is not null and p_origem = 'app' then 'admin' else p_origem end)
    returning * into r;
  exception when exclusion_violation then
    raise exception 'Alguém acabou de pegar esse horário, escolha outro';
  end;

  perform public.notificar(v_cliente, 'Horário confirmado ✂️',
    format('%s em %s. Tolerância de %s min — depois disso a vaga vai para o próximo cliente.',
           s.nome, public.fmt_data(r.inicio), (public.cfg()).tolerancia_min));
  return r;
end $$;

-- Encaixa alguém na vaga que abriu: 1º lista de espera, 2º oferece "adiantar" ao próximo cliente do dia
create or replace function public.remanejar_vaga(p_barbeiro uuid, p_inicio timestamptz, p_fim timestamptz,
                                                 p_cliente_origem uuid default null)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_ini  timestamptz := greatest(p_inicio, public.arredondar_5min(now()));
  v_dia  date := (greatest(p_inicio, now()) at time zone public.fuso())::date;
  e      record;
  novo   agendamentos;
  prox   agendamentos;
begin
  if v_ini >= p_fim then return 'nenhum'; end if;

  -- 1) Lista de espera (ordem de chegada)
  for e in
    select le.*, sv.duracao_min, sv.preco, sv.nome as servico_nome
    from lista_espera le join servicos sv on sv.id = le.servico_id
    where le.status = 'aguardando'
      and le.data = v_dia
      and (le.barbeiro_id is null or le.barbeiro_id = p_barbeiro)
      and (v_ini at time zone public.fuso())::time between le.hora_de and le.hora_ate
      and le.cliente_id is distinct from p_cliente_origem
      and not exists (select 1 from agendamentos x where x.cliente_id = le.cliente_id
                        and x.status in ('agendado','confirmado') and (x.inicio at time zone public.fuso())::date = v_dia)
    order by le.criado_em
  loop
    if public.slot_disponivel(p_barbeiro, v_ini, e.duracao_min) then
      insert into agendamentos (cliente_id, barbeiro_id, servico_id, inicio, fim, valor, origem)
      values (e.cliente_id, p_barbeiro, e.servico_id, v_ini, v_ini + make_interval(mins => e.duracao_min), e.preco, 'lista_espera')
      returning * into novo;
      update lista_espera set status = 'atendido' where id = e.id;
      perform public.notificar(e.cliente_id, 'Vaga liberada pra você! 🎉',
        format('Abriu um horário e você foi encaixado: %s em %s. Se não puder, cancele pelo app ou responda 4 aqui.',
               e.servico_nome, public.fmt_data(v_ini)));
      return 'lista_espera';
    end if;
  end loop;

  -- 2) Próximo cliente do dia pode adiantar
  select * into prox from agendamentos a
  where a.barbeiro_id = p_barbeiro
    and a.status in ('agendado','confirmado')
    and a.inicio > v_ini
    and (a.inicio at time zone public.fuso())::date = v_dia
    and a.cliente_id is distinct from p_cliente_origem
  order by a.inicio limit 1;

  if found then
    update agendamentos set oferta_antecipar_para = v_ini where id = prox.id;
    perform public.notificar(prox.cliente_id, 'Quer adiantar seu horário?',
      format('Abriu uma vaga às %s (seu horário é %s). Responda *ADIANTAR* aqui ou toque em "Adiantar" no app. A oferta vale por 10 min.',
             to_char(v_ini at time zone public.fuso(), 'HH24:MI'), to_char(prox.inicio at time zone public.fuso(), 'HH24:MI')),
      true, jsonb_build_object('tipo','antecipar','agendamento_id', prox.id));
    return 'oferta_antecipacao';
  end if;

  return 'nenhum';
end $$;

-- Cliente aceita adiantar (app ou bot respondendo ADIANTAR)
create or replace function public.antecipar(p_id uuid) returns public.agendamentos
language plpgsql security definer set search_path = public as $$
declare a agendamentos; r agendamentos; v_dur interval;
begin
  select * into a from agendamentos where id = p_id for update;
  if not found then raise exception 'Agendamento não encontrado'; end if;
  perform public.checar_dono(a.cliente_id);
  if a.oferta_antecipar_para is null or now() > a.oferta_antecipar_para + interval '10 minutes'
     or a.status not in ('agendado','confirmado') then
    raise exception 'Essa oferta já expirou';
  end if;

  v_dur := a.fim - a.inicio;
  begin
    update agendamentos set inicio = a.oferta_antecipar_para, fim = a.oferta_antecipar_para + v_dur,
                            oferta_antecipar_para = null
    where id = p_id returning * into r;
  exception when exclusion_violation then
    update agendamentos set oferta_antecipar_para = null where id = p_id;
    raise exception 'A vaga já foi preenchida';
  end;

  perform public.notificar(a.cliente_id, 'Horário adiantado ✅', format('Seu novo horário: %s.', public.fmt_data(r.inicio)));
  -- o horário antigo dele abriu: tenta passar para o próximo (efeito cascata)
  perform public.remanejar_vaga(a.barbeiro_id, a.inicio, a.fim, a.cliente_id);
  return r;
end $$;

create or replace function public.remarcar(p_id uuid, p_novo_inicio timestamptz) returns public.agendamentos
language plpgsql security definer set search_path = public as $$
declare a agendamentos; r agendamentos; v_dur int;
begin
  select * into a from agendamentos where id = p_id for update;
  if not found then raise exception 'Agendamento não encontrado'; end if;
  perform public.checar_dono(a.cliente_id);
  if a.status not in ('agendado','confirmado') then raise exception 'Esse agendamento não pode ser remarcado'; end if;

  v_dur := extract(epoch from (a.fim - a.inicio))::int / 60;
  if not public.slot_disponivel(a.barbeiro_id, p_novo_inicio, v_dur, a.id) then
    raise exception 'Horário indisponível, escolha outro';
  end if;

  update agendamentos set inicio = p_novo_inicio, fim = p_novo_inicio + make_interval(mins => v_dur),
                          oferta_antecipar_para = null, atraso_avisado_min = 0
  where id = p_id returning * into r;

  perform public.notificar(a.cliente_id, 'Horário remarcado 🔁',
    format('De %s para %s.', public.fmt_data(a.inicio), public.fmt_data(r.inicio)));
  perform public.remanejar_vaga(a.barbeiro_id, a.inicio, a.fim, a.cliente_id);
  return r;
end $$;

-- Desistência (cancelamento) — libera a vaga e tenta encaixar outro cliente
create or replace function public.cancelar_agendamento(p_id uuid, p_motivo text default null) returns text
language plpgsql security definer set search_path = public as $$
declare a agendamentos;
begin
  select * into a from agendamentos where id = p_id for update;
  if not found then raise exception 'Agendamento não encontrado'; end if;
  perform public.checar_dono(a.cliente_id);
  if a.status not in ('agendado','confirmado') then raise exception 'Esse agendamento não pode ser cancelado'; end if;

  update agendamentos set status = 'cancelado', cancelado_motivo = p_motivo, oferta_antecipar_para = null where id = p_id;
  perform public.notificar(a.cliente_id, 'Agendamento cancelado', format('Seu horário de %s foi cancelado.', public.fmt_data(a.inicio)), true);
  return public.remanejar_vaga(a.barbeiro_id, a.inicio, a.fim, a.cliente_id);
end $$;

-- Cliente avisa que vai atrasar (ganha até config.atraso_max_min a mais de tolerância)
create or replace function public.avisar_atraso(p_id uuid, p_minutos int) returns text
language plpgsql security definer set search_path = public as $$
declare a agendamentos; c config := public.cfg(); v_min int;
begin
  select * into a from agendamentos where id = p_id for update;
  if not found then raise exception 'Agendamento não encontrado'; end if;
  perform public.checar_dono(a.cliente_id);
  if a.status not in ('agendado','confirmado') then raise exception 'Agendamento não está ativo'; end if;
  v_min := least(greatest(p_minutos, 0), c.atraso_max_min);
  update agendamentos set atraso_avisado_min = v_min where id = p_id;
  return format('Ok! Seguramos seu horário até %s.',
    to_char((a.inicio + make_interval(mins => c.tolerancia_min + v_min)) at time zone public.fuso(), 'HH24:MI'));
end $$;

-- Registra a falta, libera a vaga e manda os dias livres naquele horário
create or replace function public.registrar_falta(p_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  a     agendamentos;
  c     config := public.cfg();
  p     profiles;
  v_hora time;
  v_dur  int;
  v_dias jsonb;
  v_txt  text;
  v_acao text;
begin
  if not public.is_admin() then raise exception 'Sem permissão'; end if;
  select * into a from agendamentos where id = p_id for update;
  if not found or a.status not in ('agendado','confirmado') then return 'ignorado'; end if;
  select * into p from profiles where id = a.cliente_id;

  update agendamentos set status = 'falta', oferta_antecipar_para = null where id = a.id;
  update profiles set faltas = faltas + 1 where id = a.cliente_id;

  -- 1) vaga vai para o próximo cliente
  v_acao := public.remanejar_vaga(a.barbeiro_id, a.inicio, a.fim, a.cliente_id);

  -- 2) dias em que o horário estipulado está livre
  v_hora := coalesce(c.horario_referencia, (a.inicio at time zone c.fuso)::time);
  v_dur  := extract(epoch from (a.fim - a.inicio))::int / 60;

  select coalesce(jsonb_agg(jsonb_build_object('dia', d.dia, 'inicio', d.inicio) order by d.dia), '[]'::jsonb),
         string_agg(public.fmt_data(d.inicio, false), ', ' order by d.dia)
    into v_dias, v_txt
  from (select * from public.dias_livres_no_horario(a.barbeiro_id, v_hora, v_dur, c.dias_sugestao) limit 8) d;

  perform public.notificar(a.cliente_id, 'Sentimos sua falta 😕',
    format(E'Olá %s, passaram %s min do seu horário (%s) e a vaga foi liberada para o próximo cliente.\n\nDias com %s livre: %s.\n\nResponda *2* para agendar ou use o app: %s',
           split_part(p.nome, ' ', 1), c.tolerancia_min + a.atraso_avisado_min, public.fmt_data(a.inicio),
           to_char(v_hora, 'HH24:MI'), coalesce(v_txt, 'sem vagas nesse horário nos próximos dias, chame a gente'), c.link_app),
    true,
    jsonb_build_object('tipo','falta','agendamento_id', a.id, 'barbeiro_id', a.barbeiro_id,
                       'servico_id', a.servico_id, 'hora', to_char(v_hora, 'HH24:MI'), 'dias', v_dias));
  return v_acao;
end $$;

-- Rodada automática (pg_cron a cada minuto): quem passou da tolerância vira falta
create or replace function public.marcar_faltas() returns int
language plpgsql security definer set search_path = public as $$
declare c config := public.cfg(); a record; n int := 0;
begin
  if not public.is_admin() then raise exception 'Sem permissão'; end if;
  for a in
    select id from agendamentos
    where status in ('agendado','confirmado')
      and check_in_em is null
      and now() > inicio + make_interval(mins => c.tolerancia_min + least(atraso_avisado_min, c.atraso_max_min))
    order by inicio
  loop
    perform public.registrar_falta(a.id);
    n := n + 1;
  end loop;
  return n;
end $$;

-- Cliente justifica a falta (não conta como falta sem justificativa)
create or replace function public.justificar_falta(p_id uuid, p_texto text) returns void
language plpgsql security definer set search_path = public as $$
declare a agendamentos;
begin
  select * into a from agendamentos where id = p_id;
  perform public.checar_dono(a.cliente_id);
  if a.status <> 'falta' or a.justificativa is not null then raise exception 'Nada para justificar'; end if;
  update agendamentos set justificativa = p_texto where id = p_id;
  update profiles set faltas = greatest(faltas - 1, 0) where id = a.cliente_id;
end $$;

-- Admin: cliente chegou / atendimento concluído
create or replace function public.fazer_check_in(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Sem permissão'; end if;
  update agendamentos set status = 'em_atendimento', check_in_em = now()
  where id = p_id and status in ('agendado','confirmado');
end $$;

create or replace function public.concluir(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Sem permissão'; end if;
  update agendamentos set status = 'concluido', check_in_em = coalesce(check_in_em, now())
  where id = p_id and status in ('agendado','confirmado','em_atendimento');
end $$;

-- ---------------------------------------------------------------------
-- 5. RFV — Recência, Frequência e Valor
-- ---------------------------------------------------------------------
create or replace function public.rfv()
returns table (cliente_id uuid, nome text, telefone text, ultima_visita timestamptz,
               recencia_dias int, frequencia int, valor numeric, r int, f int, v int, segmento text)
language plpgsql stable security definer set search_path = public as $$
declare c config := public.cfg();
begin
  if not public.is_admin() then raise exception 'Sem permissão'; end if;
  return query
  with base as (
    select p.id, p.nome, p.telefone,
           max(a.inicio) as ultima,
           (now()::date - max(a.inicio)::date) as rec,
           count(*) filter (where a.inicio >= now() - make_interval(days => c.rfv_janela_dias))::int as freq,
           coalesce(sum(a.valor) filter (where a.inicio >= now() - make_interval(days => c.rfv_janela_dias)), 0) as val
    from profiles p
    join agendamentos a on a.cliente_id = p.id and a.status = 'concluido'
    where p.role = 'cliente'
    group by p.id
  ), notas as (
    select b.*,
           ntile(5) over (order by b.rec desc)  as nr,   -- mais recente = 5
           ntile(5) over (order by b.freq asc)  as nf,   -- mais frequente = 5
           ntile(5) over (order by b.val asc)   as nv    -- gasta mais = 5
    from base b
  )
  select n.id, n.nome, n.telefone, n.ultima, n.rec, n.freq, n.val, n.nr, n.nf, n.nv,
         case
           when n.nr >= 4 and n.nf >= 4 and n.nv >= 4 then 'Campeões'
           when n.nr >= 3 and n.nf >= 4               then 'Leais'
           when n.nr >= 4 and n.freq <= 1             then 'Novos'
           when n.nr >= 4                             then 'Promissores'
           when n.nr <= 2 and n.nf >= 4               then 'Não pode perder'
           when n.nr <= 2 and n.nf >= 3               then 'Em risco'
           when n.nr = 1                              then 'Perdidos'
           when n.nr <= 2                             then 'Hibernando'
           else 'Precisam de atenção'
         end
  from notas n
  order by n.nr desc, n.nf desc, n.nv desc;
end $$;

-- Coloca as mensagens da campanha RFV na fila do WhatsApp
create or replace function public.enfileirar_campanha_rfv(p_segmentos text[] default null) returns int
language plpgsql security definer set search_path = public as $$
declare c config := public.cfg(); x record; n int := 0;
begin
  if not public.is_admin() then raise exception 'Sem permissão'; end if;
  for x in
    select r.*, m.mensagem
    from public.rfv() r
    join rfv_mensagens m on m.segmento = r.segmento and m.ativo
    where r.telefone is not null
      and (p_segmentos is null or r.segmento = any(p_segmentos))
      and not exists (select 1 from rfv_envios e where e.cliente_id = r.cliente_id
                        and e.enviado_em > now() - make_interval(days => c.rfv_intervalo_dias))
      -- não incomoda quem já tem horário marcado
      and not exists (select 1 from agendamentos a where a.cliente_id = r.cliente_id
                        and a.status in ('agendado','confirmado') and a.inicio > now())
  loop
    insert into fila_whatsapp (telefone, mensagem)
    values (x.telefone, replace(replace(x.mensagem, '{nome}', split_part(x.nome, ' ', 1)), '{link}', coalesce(c.link_app, '')));
    insert into rfv_envios (cliente_id, segmento) values (x.cliente_id, x.segmento);
    n := n + 1;
  end loop;
  return n;
end $$;

-- Pega um lote da fila para envio (sem duplicar quando rodar em paralelo)
create or replace function public.pegar_lote_whatsapp(p_limite int default 30)
returns setof public.fila_whatsapp language sql security definer set search_path = public as $$
  update fila_whatsapp f set status = 'enviando', tentativas = f.tentativas + 1
  where f.id in (select id from fila_whatsapp
                 where status = 'pendente' or (status = 'erro' and tentativas < 3)
                    or (status = 'enviando' and criado_em < now() - interval '10 minutes' and tentativas < 3)
                 order by criado_em limit p_limite for update skip locked)
  returning f.*
$$;

-- ---------------------------------------------------------------------
-- 6. SEGURANÇA (Row Level Security)
-- ---------------------------------------------------------------------
alter table public.config                 enable row level security;
alter table public.profiles               enable row level security;
alter table public.barbeiros              enable row level security;
alter table public.servicos               enable row level security;
alter table public.horarios_funcionamento enable row level security;
alter table public.bloqueios              enable row level security;
alter table public.agendamentos           enable row level security;
alter table public.lista_espera           enable row level security;
alter table public.notificacoes           enable row level security;
alter table public.fila_whatsapp          enable row level security;
alter table public.rfv_mensagens          enable row level security;
alter table public.rfv_envios             enable row level security;
alter table public.bot_sessoes            enable row level security;

-- apaga políticas antigas (permite rodar o arquivo de novo sem erro)
do $$ declare pol record; begin
  for pol in select policyname, tablename from pg_policies where schemaname = 'public'
    and tablename in ('config','profiles','barbeiros','servicos','horarios_funcionamento','bloqueios','agendamentos',
                      'lista_espera','notificacoes','fila_whatsapp','rfv_mensagens','rfv_envios','bot_sessoes')
  loop execute format('drop policy %I on public.%I', pol.policyname, pol.tablename); end loop;
end $$;

-- leitura pública (o site mostra preços e horários sem login)
create policy "ler config"     on public.config                 for select using (true);
create policy "ler barbeiros"  on public.barbeiros              for select using (true);
create policy "ler servicos"   on public.servicos               for select using (true);
create policy "ler horarios"   on public.horarios_funcionamento for select using (true);
create policy "ler bloqueios"  on public.bloqueios              for select using (true);

-- escrita só admin
create policy "admin config"    on public.config                 for update using (public.is_admin());
create policy "admin barbeiros" on public.barbeiros              for all using (public.is_admin()) with check (public.is_admin());
create policy "admin servicos"  on public.servicos               for all using (public.is_admin()) with check (public.is_admin());
create policy "admin horarios"  on public.horarios_funcionamento for all using (public.is_admin()) with check (public.is_admin());
create policy "admin bloqueios" on public.bloqueios              for all using (public.is_admin()) with check (public.is_admin());
create policy "admin rfv msg"   on public.rfv_mensagens          for all using (public.is_admin()) with check (public.is_admin());
create policy "admin rfv env"   on public.rfv_envios             for select using (public.is_admin());
create policy "admin fila"      on public.fila_whatsapp          for select using (public.is_admin());

-- perfil: cada um vê/edita o seu; admin vê todos
create policy "ver perfil"    on public.profiles for select using (id = auth.uid() or public.is_admin());
create policy "editar perfil" on public.profiles for update using (id = auth.uid() or public.is_admin());

-- agendamentos: cliente vê os seus; alterações só pelas funções acima (RPC)
create policy "ver agendamentos" on public.agendamentos for select using (cliente_id = auth.uid() or public.is_admin());
create policy "admin agendamentos" on public.agendamentos for update using (public.is_admin());

create policy "ver lista espera"    on public.lista_espera for select using (cliente_id = auth.uid() or public.is_admin());
create policy "entrar lista espera" on public.lista_espera for insert with check (cliente_id = auth.uid());
create policy "sair lista espera"   on public.lista_espera for update using (cliente_id = auth.uid() or public.is_admin());

create policy "ver notificacoes"  on public.notificacoes for select using (cliente_id = auth.uid() or public.is_admin());
create policy "ler notificacao"   on public.notificacoes for update using (cliente_id = auth.uid());

-- funções internas não podem ser chamadas pelo app diretamente
revoke execute on function public.notificar(uuid, text, text, boolean, jsonb)        from public, anon, authenticated;
revoke execute on function public.remanejar_vaga(uuid, timestamptz, timestamptz, uuid) from public, anon, authenticated;
revoke execute on function public.pegar_lote_whatsapp(int)                            from public, anon, authenticated;
revoke execute on function public.marcar_faltas()                                     from public, anon;
revoke execute on function public.handle_new_user()                                   from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 7. DADOS INICIAIS (edite à vontade pelo painel admin depois)
-- ---------------------------------------------------------------------
insert into public.servicos (nome, descricao, preco, duracao_min, ordem) values
  ('Corte de cabelo',                  'Corte na tesoura ou máquina',            35.00,  30, 1),
  ('Barba',                            'Barba com toalha quente',                25.00,  30, 2),
  ('Corte e barba',                    'Combo corte + barba',                    55.00,  60, 3),
  ('Corte, barba e sobrancelha',       'Combo completo',                         65.00,  60, 4),
  ('Luzes',                            'Luzes / platinado',                     120.00, 120, 5),
  ('Pigmentação',                      'Pigmentação de barba ou cabelo',         40.00,  30, 6)
on conflict (nome) do nothing;

insert into public.barbeiros (nome)
select 'Barbeiro principal' where not exists (select 1 from public.barbeiros);

insert into public.horarios_funcionamento (dia_semana, abre, fecha, almoco_inicio, almoco_fim) values
  (2, '09:00', '19:00', '12:00', '13:00'),   -- terça
  (3, '09:00', '19:00', '12:00', '13:00'),
  (4, '09:00', '19:00', '12:00', '13:00'),
  (5, '09:00', '19:00', '12:00', '13:00'),
  (6, '08:00', '17:00', null,    null)        -- sábado
on conflict (dia_semana) do nothing;

insert into public.rfv_mensagens (segmento, mensagem) values
  ('Campeões',            'Fala {nome}! 🏆 Você é um dos nossos clientes VIP. Quer garantir seu próximo horário antes de lotar? {link}'),
  ('Leais',               'E aí {nome}! Valeu pela parceria de sempre ✂️ Já deixa o próximo corte marcado: {link}'),
  ('Novos',               'Oi {nome}, foi um prazer te atender! Bora manter o visual em dia? Agende aqui: {link}'),
  ('Promissores',         '{nome}, seu visual tá na hora de um tapa 😎 Escolha um horário: {link}'),
  ('Não pode perder',     '{nome}, sentimos sua falta! 💈 Faz tempo que você não aparece. Reserve seu horário: {link}'),
  ('Em risco',            'Oi {nome}, tudo certo? Faz um tempinho desde o último corte. Tem horário livre essa semana: {link}'),
  ('Hibernando',          '{nome}, a cadeira tá te esperando 💺 Agende quando quiser: {link}'),
  ('Perdidos',            'Oi {nome}! Faz tempo, hein? Volta pra dar aquele trato no visual: {link}'),
  ('Precisam de atenção', 'Oi {nome}! Bora agendar seu próximo horário? {link}')
on conflict (segmento) do nothing;
