-- =====================================================================
--  AUTOMAÇÕES (rode DEPOIS da migration e DEPOIS de publicar as Edge Functions)
--  Antes de rodar, troque:
--    SEU_PROJECT_REF  -> o "Reference ID" do projeto (Settings > General)
--    SEU_CRON_SECRET  -> o mesmo valor que você colocou em CRON_SECRET nos secrets
--  Precisa das extensões pg_cron e pg_net (Database > Extensions > ativar as duas).
-- =====================================================================

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Remove agendamentos antigos com o mesmo nome (pode rodar este arquivo de novo sem duplicar)
select cron.unschedule(jobname) from cron.job
where jobname in ('barbearia-faltas', 'barbearia-whatsapp', 'barbearia-rfv', 'barbearia-instagram');

-- 1) A cada minuto: quem passou da tolerância (10 min) vira falta,
--    a vaga vai para o próximo cliente e o faltante recebe os dias livres.
select cron.schedule('barbearia-faltas', '* * * * *', $$ select public.marcar_faltas(); $$);

-- 2) A cada minuto: envia a fila do WhatsApp (respeitando a janela de 24h no modo grátis)
--    e as notificações push
select cron.schedule('barbearia-whatsapp', '* * * * *', $$
  select net.http_post(
    url     := 'https://SEU_PROJECT_REF.supabase.co/functions/v1/whatsapp-dispatch',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', 'SEU_CRON_SECRET'),
    body    := '{}'::jsonb
  );
$$);

-- 3) Toda segunda às 10h (horário de Brasília = 13h UTC): campanha RFV automática
--    para os segmentos que mais precisam de um empurrão.
--    Modo grátis: chega como notificação no app/push. Modo pago: WhatsApp (template).
select cron.schedule('barbearia-rfv', '0 13 * * 1', $$
  select public.enfileirar_campanha_rfv(array['Em risco','Não pode perder','Hibernando','Novos']);
$$);

-- 4) De hora em hora: copia as últimas postagens do Instagram para a home do site/app
select cron.schedule('barbearia-instagram', '7 * * * *', $$
  select net.http_post(
    url     := 'https://SEU_PROJECT_REF.supabase.co/functions/v1/instagram-feed',
    headers := jsonb_build_object('Content-Type', 'application/json'),
    body    := '{}'::jsonb
  );
$$);
