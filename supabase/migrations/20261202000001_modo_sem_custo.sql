-- =====================================================================
--  MODO SEM CUSTO DO WHATSAPP  (rode DEPOIS da primeira migration)
--
--  A ideia, em uma frase: o WhatsApp só é usado quando o CLIENTE falou com a
--  gente nas últimas 24 horas (a "janela de atendimento" da Meta). Dentro da
--  janela, as respostas entram na faixa grátis de 1.000 mensagens/mês.
--  Fora da janela, a barbearia teria que usar template (pago), então em vez
--  disso o aviso vai por NOTIFICAÇÃO PUSH no celular e pela aba Avisos do app.
--
--  O que este arquivo adiciona:
--    1. config.whatsapp_modo ........ 'gratis' (padrão) ou 'pago'
--    2. janela_whatsapp ............. quando cada cliente mandou a última mensagem
--    3. profiles.push_token ......... "endereço" do celular para notificação push
--    4. notificacoes.push_status .... controle de envio das notificações push
--    5. fila_whatsapp 'sem_janela' .. mensagem não enviada para não gerar custo
--    6. RFV: no modo grátis a campanha vira notificação no app + envio assistido
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Modo de envio
-- ---------------------------------------------------------------------
alter table public.config
  add column if not exists whatsapp_modo text not null default 'gratis'
  check (whatsapp_modo in ('gratis', 'pago'));

comment on column public.config.whatsapp_modo is
  'gratis = só envia WhatsApp com a janela de 24h aberta (sem custo); pago = envia sempre (exige template aprovado na Meta)';

-- ---------------------------------------------------------------------
-- 2. Janela de 24h: o bot grava aqui toda vez que o cliente manda mensagem
-- ---------------------------------------------------------------------
create table if not exists public.janela_whatsapp (
  telefone             text primary key,   -- telefone como está no perfil (55 + DDD + número)
  wa_id                text,               -- número como a Meta envia (às vezes sem o 9)
  ultima_msg_cliente   timestamptz not null default now()
);
alter table public.janela_whatsapp enable row level security;
-- sem políticas: só o sistema (Edge Functions com service_role) lê e escreve

-- A janela da Meta dura 24h. Usamos 23h30 para ter margem (fila atrasada, relógio etc.)
create or replace function public.janela_aberta(p_telefone text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from janela_whatsapp
    where telefone = p_telefone
      and ultima_msg_cliente > now() - interval '23 hours 30 minutes'
  )
$$;

-- ---------------------------------------------------------------------
-- 3. Push: cada celular registra seu token ao fazer login no app
-- ---------------------------------------------------------------------
alter table public.profiles add column if not exists push_token text;

-- ---------------------------------------------------------------------
-- 4. Toda notificação do app também vira push (se o cliente tiver token)
-- ---------------------------------------------------------------------
alter table public.notificacoes
  add column if not exists push_status text not null default 'pendente'
  check (push_status in ('pendente', 'enviando', 'enviado', 'erro', 'sem_token'));

-- notificações antigas não devem ser disparadas agora
update public.notificacoes set push_status = 'enviado' where push_status = 'pendente' and criado_em < now();

-- ---------------------------------------------------------------------
-- 5. Fila do WhatsApp ganha o status 'sem_janela'
-- ---------------------------------------------------------------------
alter table public.fila_whatsapp drop constraint if exists fila_whatsapp_status_check;
alter table public.fila_whatsapp add constraint fila_whatsapp_status_check
  check (status in ('pendente', 'enviando', 'enviado', 'erro', 'sem_janela'));

-- Pega o próximo lote do WhatsApp para a Edge Function enviar.
-- No modo grátis, o que está fora da janela é marcado 'sem_janela' e NÃO é enviado
-- (o cliente já recebeu o mesmo aviso por push / app, porque notificar() grava os dois).
create or replace function public.pegar_lote_whatsapp(p_limite int default 30)
returns setof public.fila_whatsapp language plpgsql security definer set search_path = public as $$
begin
  if (select whatsapp_modo from config where id = 1) = 'gratis' then
    update fila_whatsapp
       set status = 'sem_janela', erro = 'Cliente sem mensagem nas últimas 24h (modo grátis)'
     where status = 'pendente'
       and not public.janela_aberta(telefone);
  end if;

  return query
  update fila_whatsapp f set status = 'enviando', tentativas = f.tentativas + 1
  where f.id in (select id from fila_whatsapp
                 where status = 'pendente' or (status = 'erro' and tentativas < 3)
                    or (status = 'enviando' and criado_em < now() - interval '10 minutes' and tentativas < 3)
                 order by criado_em limit p_limite for update skip locked)
  returning f.*;
end $$;

-- Pega o próximo lote de notificações para enviar como push.
-- Quem não tem token (nunca abriu o app no celular, ou usa só o site) é marcado 'sem_token'.
create or replace function public.pegar_lote_push(p_limite int default 100)
returns table (id uuid, push_token text, titulo text, mensagem text, dados jsonb)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  update notificacoes n set push_status = 'sem_token'
    from profiles p
   where p.id = n.cliente_id and n.push_status = 'pendente' and p.push_token is null;

  return query
  update notificacoes n set push_status = 'enviando'
    from profiles p
   where p.id = n.cliente_id
     and n.id in (select x.id from notificacoes x
                  where x.push_status = 'pendente'
                     or (x.push_status = 'enviando' and x.criado_em < now() - interval '10 minutes')
                  order by x.criado_em limit p_limite for update skip locked)
  returning n.id, p.push_token, n.titulo, n.mensagem, n.dados;
end $$;

revoke execute on function public.pegar_lote_whatsapp(int) from public, anon, authenticated;
revoke execute on function public.pegar_lote_push(int)     from public, anon, authenticated;
revoke execute on function public.janela_aberta(text)      from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 6. RFV
-- ---------------------------------------------------------------------

-- Campanha automática:
--   modo pago   -> WhatsApp (como antes)
--   modo grátis -> notificação no app + push (grátis). O WhatsApp fica para o
--                  "envio assistido": o admin toca no botão e manda do próprio WhatsApp.
create or replace function public.enfileirar_campanha_rfv(p_segmentos text[] default null) returns int
language plpgsql security definer set search_path = public as $$
declare c config := public.cfg(); x record; n int := 0; v_msg text;
begin
  if not public.is_admin() then raise exception 'Sem permissão'; end if;
  for x in
    select r.*, m.mensagem
    from public.rfv() r
    join rfv_mensagens m on m.segmento = r.segmento and m.ativo
    where (p_segmentos is null or r.segmento = any(p_segmentos))
      and not exists (select 1 from rfv_envios e where e.cliente_id = r.cliente_id
                        and e.enviado_em > now() - make_interval(days => c.rfv_intervalo_dias))
      and not exists (select 1 from agendamentos a where a.cliente_id = r.cliente_id
                        and a.status in ('agendado','confirmado') and a.inicio > now())
  loop
    v_msg := replace(replace(x.mensagem, '{nome}', split_part(x.nome, ' ', 1)), '{link}', coalesce(c.link_app, ''));

    if c.whatsapp_modo = 'pago' then
      if x.telefone is null then continue; end if;
      insert into fila_whatsapp (telefone, mensagem) values (x.telefone, v_msg);
    else
      -- p_whats = false: só app + push
      perform public.notificar(x.cliente_id, 'Tem horário te esperando ✂️', v_msg, false,
                               jsonb_build_object('tipo', 'rfv', 'segmento', x.segmento));
    end if;

    insert into rfv_envios (cliente_id, segmento) values (x.cliente_id, x.segmento);
    n := n + 1;
  end loop;
  return n;
end $$;

-- Envio assistido: o app registra quando o admin mandou a mensagem pelo próprio WhatsApp,
-- para o RFV mostrar "enviado há X dias" e a campanha automática não repetir.
create or replace function public.registrar_envio_rfv(p_cliente uuid, p_segmento text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Sem permissão'; end if;
  insert into rfv_envios (cliente_id, segmento) values (p_cliente, p_segmento);
end $$;
