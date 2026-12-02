-- Teste do modo sem custo (Postgres local). Roda tudo e desfaz no final.
\set ON_ERROR_STOP 1
begin;
delete from horarios_funcionamento;
insert into horarios_funcionamento select d, '00:00', '23:59', null, null from generate_series(0,6) d;
insert into auth.users (id, raw_user_meta_data) values
 ('00000000-0000-0000-0000-000000000001','{"nome":"Ana","telefone":"85988881111"}'),
 ('00000000-0000-0000-0000-000000000002','{"nome":"Bia","telefone":"85988882222"}');
update profiles set push_token = 'ExponentPushToken[ana]' where nome = 'Ana';

-- Ana falou com o bot agora (janela aberta); Bia nunca falou
insert into janela_whatsapp (telefone, wa_id) values ('5585988881111', '558588881111');

-- as duas agendam -> notificar() cria aviso no app + WhatsApp na fila
select (agendar((select id from servicos limit 1), (select id from barbeiros limit 1),
        arredondar_5min(now()) + interval '1 hour', '00000000-0000-0000-0000-000000000001')).status;
select (agendar((select id from servicos limit 1), (select id from barbeiros limit 1),
        arredondar_5min(now()) + interval '2 hour', '00000000-0000-0000-0000-000000000002')).status;

select 'lote whats (modo gratis)' as teste, telefone from pegar_lote_whatsapp(10);
select telefone, status from fila_whatsapp order by id;          -- Ana enviando, Bia sem_janela
select 'lote push' as teste, push_token, titulo from pegar_lote_push(10); -- só Ana (tem token)
select p.nome, n.push_status from notificacoes n join profiles p on p.id = n.cliente_id order by p.nome;

-- modo pago: Bia também iria
update config set whatsapp_modo = 'pago';
insert into fila_whatsapp (telefone, mensagem) values ('5585988882222', 'teste pago');
select 'lote whats (modo pago)' as teste, telefone from pegar_lote_whatsapp(10);

-- RFV no modo grátis vira notificação (não vai para a fila do WhatsApp)
update config set whatsapp_modo = 'gratis';
insert into agendamentos (cliente_id, barbeiro_id, servico_id, inicio, fim, valor, status)
select '00000000-0000-0000-0000-000000000002', (select id from barbeiros limit 1), (select id from servicos limit 1),
       now() - interval '90 days', now() - interval '90 days' + interval '30 min', 35, 'concluido';
update agendamentos set status = 'cancelado' where cliente_id = '00000000-0000-0000-0000-000000000002' and status = 'agendado';
select count(*) as fila_antes from fila_whatsapp;
select enfileirar_campanha_rfv(null) as rfv_enviados;
select count(*) as fila_depois_igual from fila_whatsapp;
select titulo, dados->>'segmento' as segmento, push_status from notificacoes where dados->>'tipo' = 'rfv';
select registrar_envio_rfv('00000000-0000-0000-0000-000000000002', 'Perdidos');
select count(*) as envios_rfv from rfv_envios;
rollback;
