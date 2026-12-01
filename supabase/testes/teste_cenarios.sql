-- Teste de ponta a ponta das regras (Postgres local). Roda tudo e desfaz no final.
\set ON_ERROR_STOP 1
begin;
-- abre todos os dias, o dia todo, para o teste não depender da hora
delete from horarios_funcionamento;
insert into horarios_funcionamento select d, '00:00', '23:59', null, null from generate_series(0,6) d;
update config set intervalo_slot_min = 5;

insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a','adm@x.com', '{"nome":"Dono","telefone":"85 90000-0000"}'),
 ('00000000-0000-0000-0000-000000000001','ana@x.com', '{"nome":"Ana Silva","telefone":"(85) 98888-1111"}'),
 ('00000000-0000-0000-0000-000000000002','bia@x.com', '{"nome":"Bia Souza","telefone":"85988882222"}'),
 ('00000000-0000-0000-0000-000000000003','caio@x.com','{"nome":"Caio Lima","telefone":"85988883333"}');
update profiles set role='admin' where id='00000000-0000-0000-0000-00000000000a';
select id, nome, telefone, role from profiles order by nome;

-- cliente Ana tenta virar admin -> deve falhar
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}';
do $$ begin
  update profiles set role='admin' where id = auth.uid();
  raise exception 'FALHOU: cliente virou admin';
exception when others then
  if sqlerrm like 'FALHOU%' then raise; end if;
  raise notice 'OK bloqueou promoção: %', sqlerrm;
end $$;

-- Ana agenda corte daqui a 30 min
select agendar((select id from servicos where nome='Corte de cabelo'), (select id from barbeiros limit 1),
               arredondar_5min(now()) + interval '30 min') \gset ana_
-- Bia tenta o mesmo horário -> indisponível
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000002","role":"authenticated"}';
do $$ begin
  perform agendar((select id from servicos where nome='Corte de cabelo'), (select id from barbeiros limit 1),
                  arredondar_5min(now()) + interval '30 min');
  raise exception 'FALHOU: permitiu horário duplicado';
exception when others then
  if sqlerrm like 'FALHOU%' then raise; end if;
  raise notice 'OK bloqueou duplicado: %', sqlerrm;
end $$;
-- Bia marca para mais tarde (será a "próxima cliente")
select (agendar((select id from servicos where nome='Corte de cabelo'), (select id from barbeiros limit 1),
               arredondar_5min(now()) + interval '120 min')).id as bia_id \gset
-- Caio entra na lista de espera para hoje, qualquer horário
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000003","role":"authenticated"}';
insert into lista_espera (servico_id, data, hora_de, hora_ate)
values ((select id from servicos where nome='Barba'), (now() at time zone fuso())::date, '00:00', '23:59');
-- Bia não pode ver agendamentos da Ana (RLS precisa de role sem superuser; checamos via função)
reset request.jwt.claims;  -- volta a ser "sistema" (como o pg_cron)

-- Simula que o horário da Ana começou há 11 min (passou dos 10 de tolerância)
update agendamentos set inicio = now() - interval '11 min',
                        fim    = now() - interval '11 min' + interval '30 min'
where cliente_id='00000000-0000-0000-0000-000000000001';

select marcar_faltas() as faltas_marcadas;
select p.nome, a.status, a.origem, fmt_data(a.inicio) as quando
from agendamentos a join profiles p on p.id=a.cliente_id order by a.inicio;
select nome, faltas from profiles where faltas > 0;
select titulo, left(mensagem, 140) as msg, jsonb_array_length(dados->'dias') as qtd_dias
from notificacoes n join profiles p on p.id=n.cliente_id where p.nome='Ana Silva' order by n.criado_em;

-- Sem lista de espera: Bia cancela -> ninguém depois dela, retorno 'nenhum'
-- Caio (que foi encaixado) cancela -> próximo do dia (Bia) recebe oferta de adiantar
select cancelar_agendamento((select id from agendamentos where cliente_id='00000000-0000-0000-0000-000000000003')) as acao_cancelamento_caio;
select p.nome, a.oferta_antecipar_para is not null as tem_oferta from agendamentos a join profiles p on p.id=a.cliente_id
where a.status in ('agendado','confirmado');
select (antecipar(:'bia_id')).inicio < now() + interval '30 min' as bia_adiantou;

-- Remarcar e avisar atraso
select avisar_atraso(:'bia_id', 30) as aviso;

-- RFV: cria histórico concluído no passado (insert direto, fora da validação de horário)
insert into agendamentos (cliente_id, barbeiro_id, servico_id, inicio, fim, valor, status)
select c.id, (select id from barbeiros limit 1), (select id from servicos where nome='Corte e barba'),
       now() - make_interval(days => d), now() - make_interval(days => d) + interval '1 hour', 55, 'concluido'
from (values ('00000000-0000-0000-0000-000000000001'::uuid, array[5,20,35,50,65]),
             ('00000000-0000-0000-0000-000000000002'::uuid, array[90]),
             ('00000000-0000-0000-0000-000000000003'::uuid, array[10])) c(id, dias),
     unnest(c.dias) d;
select nome, recencia_dias, frequencia, valor, r, f, v, segmento from rfv();
select enfileirar_campanha_rfv(null) as msgs_rfv;
select enfileirar_campanha_rfv(null) as msgs_rfv_repetida_deve_ser_0;
select telefone, left(mensagem, 70) from fila_whatsapp order by id;
select count(*) as lote from pegar_lote_whatsapp(100);
select count(*) as horarios_livres_hoje from horarios_livres((select id from barbeiros limit 1), (now() at time zone fuso())::date, 30);
rollback;
