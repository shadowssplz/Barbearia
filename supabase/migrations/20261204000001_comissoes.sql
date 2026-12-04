-- =====================================================================
-- COMISSÕES (percentual do barbeiro) + PLANILHA GOOGLE
-- =====================================================================
-- O que entra no cálculo ("produção" do barbeiro):
--   a) agendamentos com status 'concluido' (o admin toca em "Concluir" na Agenda)
--   b) atendimentos avulsos: cliente que chegou sem marcar; o admin lança na tela Comissões
--
-- Fechamento configurável em config:
--   comissao_periodo       'semanal' | 'quinzenal' | 'mensal'
--   comissao_inicio_semana  dia em que a semana começa (0=domingo ... 6=sábado). Padrão 2 = terça,
--                           igual à planilha antiga (a semana fecha na segunda).
-- Percentual por barbeiro em barbeiros.comissao_pct (0 = não recebe percentual).
--
-- A planilha Google (Apps Script) chama planilha_dados(chave, de, ate) 1x por dia.
-- A chave é gerada pelo admin no app e fica guardada só no banco (tabela integracoes).
-- Pode rodar mais de uma vez sem problema.
-- =====================================================================

-- 1. Configuração ------------------------------------------------------
alter table public.barbeiros add column if not exists comissao_pct numeric(5,2) not null default 0;
alter table public.config    add column if not exists comissao_periodo text not null default 'semanal';
alter table public.config    add column if not exists comissao_inicio_semana int not null default 2;

do $$ begin
  alter table public.barbeiros add constraint barbeiros_comissao_chk check (comissao_pct between 0 and 100);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.config add constraint config_comissao_periodo_chk check (comissao_periodo in ('semanal','quinzenal','mensal'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.config add constraint config_comissao_inicio_chk check (comissao_inicio_semana between 0 and 6);
exception when duplicate_object then null; end $$;

-- 2. Atendimentos avulsos (sem agendamento) ----------------------------
create table if not exists public.atendimentos_avulsos (
  id           uuid primary key default gen_random_uuid(),
  barbeiro_id  uuid not null references public.barbeiros(id),
  servico_id   uuid not null references public.servicos(id),
  dia          date not null,
  valor        numeric(10,2) not null check (valor >= 0),   -- preço na hora (pode ter desconto)
  cliente_nome text,                                         -- opcional, só para lembrar
  criado_em    timestamptz not null default now()
);
create index if not exists atendimentos_avulsos_dia_idx on public.atendimentos_avulsos (dia);
alter table public.atendimentos_avulsos enable row level security;

do $$ begin
  drop policy if exists avulsos_admin on public.atendimentos_avulsos;
end $$;
-- só o admin vê e mexe (cliente não tem nada a ver com isso)
create policy avulsos_admin on public.atendimentos_avulsos
  for all using (public.is_admin()) with check (public.is_admin());

-- 3. Em qual período de fechamento cai um dia --------------------------
create or replace function public.periodo_comissao(p_dia date, out inicio date, out fim date)
language plpgsql stable set search_path = public as $$
declare c config := public.cfg();
begin
  if c.comissao_periodo = 'mensal' then
    inicio := date_trunc('month', p_dia)::date;
    fim    := (date_trunc('month', p_dia) + interval '1 month - 1 day')::date;
  elsif c.comissao_periodo = 'quinzenal' then
    if extract(day from p_dia) <= 15 then
      inicio := date_trunc('month', p_dia)::date;
      fim    := inicio + 14;
    else
      inicio := date_trunc('month', p_dia)::date + 15;
      fim    := (date_trunc('month', p_dia) + interval '1 month - 1 day')::date;
    end if;
  else -- semanal: volta até o dia de início da semana
    inicio := p_dia - ((extract(dow from p_dia)::int - c.comissao_inicio_semana + 7) % 7);
    fim    := inicio + 6;
  end if;
end $$;

-- 4. Produção por dia, barbeiro e serviço (uso interno) -----------------
-- Junta agendamentos concluídos + avulsos. O dia é o dia no fuso da barbearia.
create or replace function public._producao(p_de date, p_ate date)
returns table (dia date, barbeiro_id uuid, barbeiro text, servico_id uuid, servico text,
               qtd int, valor numeric, periodo_inicio date, periodo_fim date)
language sql stable security definer set search_path = public as $$
  with tudo as (
    select (a.inicio at time zone (public.cfg()).fuso)::date as dia, a.barbeiro_id, a.servico_id, a.valor
    from agendamentos a
    where a.status = 'concluido'
      and a.inicio >= (p_de::timestamp at time zone (public.cfg()).fuso)
      and a.inicio <  ((p_ate + 1)::timestamp at time zone (public.cfg()).fuso)
    union all
    select v.dia, v.barbeiro_id, v.servico_id, v.valor
    from atendimentos_avulsos v
    where v.dia between p_de and p_ate
  )
  select t.dia, b.id, b.nome, s.id, s.nome, count(*)::int, sum(t.valor),
         (public.periodo_comissao(t.dia)).inicio, (public.periodo_comissao(t.dia)).fim
  from tudo t
  join barbeiros b on b.id = t.barbeiro_id
  join servicos  s on s.id = t.servico_id
  group by t.dia, b.id, b.nome, s.id, s.nome, s.ordem
  order by t.dia, b.nome, s.ordem;
$$;

-- Fechamento por período e barbeiro (uso interno)
create or replace function public._fechamentos(p_de date, p_ate date)
returns table (periodo_inicio date, periodo_fim date, barbeiro_id uuid, barbeiro text,
               atendimentos int, valor numeric, pct numeric, comissao numeric)
language sql stable security definer set search_path = public as $$
  select p.periodo_inicio, p.periodo_fim, p.barbeiro_id, p.barbeiro,
         sum(p.qtd)::int, sum(p.valor), b.comissao_pct,
         round(sum(p.valor) * b.comissao_pct / 100, 2)
  from public._producao(p_de, p_ate) p
  join barbeiros b on b.id = p.barbeiro_id
  group by p.periodo_inicio, p.periodo_fim, p.barbeiro_id, p.barbeiro, b.comissao_pct
  order by p.periodo_inicio desc, p.barbeiro;
$$;

-- as internas não podem ser chamadas de fora (só pelas funções abaixo)
revoke execute on function public._producao(date, date)    from public, anon, authenticated;
revoke execute on function public._fechamentos(date, date) from public, anon, authenticated;

-- 5. Para o app (só admin) ----------------------------------------------
create or replace function public.producao(p_de date, p_ate date)
returns table (dia date, barbeiro_id uuid, barbeiro text, servico_id uuid, servico text,
               qtd int, valor numeric, periodo_inicio date, periodo_fim date)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Sem permissão'; end if;
  return query select * from public._producao(p_de, p_ate);
end $$;

create or replace function public.fechamentos(p_de date, p_ate date)
returns table (periodo_inicio date, periodo_fim date, barbeiro_id uuid, barbeiro text,
               atendimentos int, valor numeric, pct numeric, comissao numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Sem permissão'; end if;
  return query select * from public._fechamentos(p_de, p_ate);
end $$;

-- período que contém um dia (o app usa para "período atual" e navegar ← →)
create or replace function public.periodo_de(p_dia date)
returns table (inicio date, fim date) language sql stable security definer set search_path = public as $$
  select (public.periodo_comissao(p_dia)).inicio, (public.periodo_comissao(p_dia)).fim
$$;

revoke execute on function public.producao(date, date)    from public, anon;
revoke execute on function public.fechamentos(date, date) from public, anon;

-- 6. Chave da planilha -------------------------------------------------
-- Admin gera no app; a chave aparece uma vez para colar na planilha. Gerar de novo invalida a antiga.
create or replace function public.gerar_chave_planilha() returns text
language plpgsql security definer set search_path = public as $$
declare k text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if not public.is_admin() then raise exception 'Sem permissão'; end if;
  insert into integracoes (nome, token, token_atualizado_em, ultimo_erro) values ('planilha', k, now(), null)
  on conflict (nome) do update set token = excluded.token, token_atualizado_em = now(), ultimo_erro = null;
  return k;
end $$;

-- status para o app (sem devolver a chave)
create or replace function public.status_planilha()
returns table (tem_chave boolean, criada_em timestamptz, ultimo_sync timestamptz)
language sql stable security definer set search_path = public as $$
  select coalesce(i.token is not null, false), i.token_atualizado_em, i.ultimo_sync
  from (select 1) x left join integracoes i on i.nome = 'planilha'
  where public.is_admin()
$$;

revoke execute on function public.gerar_chave_planilha() from public, anon;
revoke execute on function public.status_planilha()      from public, anon;

-- 7. O que a planilha busca (com a chave, sem login) --------------------
-- Devolve tudo de uma vez em JSON: barbeiros, serviços, produção diária e fechamentos.
create or replace function public.planilha_dados(p_chave text, p_de date default null, p_ate date default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  hoje date := (now() at time zone (public.cfg()).fuso)::date;
  -- começa no início do período (semana/quinzena/mês) para o primeiro bloco não vir cortado
  de   date := (public.periodo_comissao(coalesce(p_de, hoje - 120))).inicio;
  ate  date := coalesce(p_ate, hoje);
begin
  if p_chave is null or length(p_chave) < 32
     or not exists (select 1 from integracoes where nome = 'planilha' and token = p_chave) then
    raise exception 'Chave da planilha inválida';
  end if;
  if ate - de > 400 then raise exception 'Período grande demais (máx. 400 dias)'; end if;

  update integracoes set ultimo_sync = now() where nome = 'planilha';

  return jsonb_build_object(
    'gerado_em', now(),
    'barbearia', (public.cfg()).nome_barbearia,
    'periodo',   (public.cfg()).comissao_periodo,
    'de', de, 'ate', ate,
    'barbeiros', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'nome', nome, 'pct', comissao_pct) order by nome), '[]')
                  from barbeiros where ativo or id in (select barbeiro_id from public._producao(de, ate))),
    'servicos',  (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'nome', nome, 'preco', preco) order by ordem, nome), '[]')
                  from servicos),
    'diario',    (select coalesce(jsonb_agg(to_jsonb(p)), '[]') from public._producao(de, ate) p),
    'fechamentos', (select coalesce(jsonb_agg(to_jsonb(f)), '[]') from public._fechamentos(de, ate) f),
    -- todos os períodos do intervalo (inclusive os sem atendimento), em ordem
    'periodos', (select coalesce(jsonb_agg(jsonb_build_object('inicio', x.i, 'fim', x.f) order by x.i), '[]')
                 from (select distinct (public.periodo_comissao(d::date)).inicio as i, (public.periodo_comissao(d::date)).fim as f
                       from generate_series(de, ate, interval '1 day') d) x)
  );
end $$;

-- a planilha chama sem login (com a chave anon); a proteção é a chave
grant execute on function public.planilha_dados(text, date, date) to anon, authenticated;
