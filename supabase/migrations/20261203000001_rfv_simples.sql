-- =====================================================================
-- RFV SIMPLES (4 segmentos) enquanto a barbearia tem poucos clientes
-- =====================================================================
-- Por quê: o RFV "completo" dá notas de 1 a 5 comparando um cliente com os
-- outros (NTILE). Com poucos clientes e pouco histórico essas notas pulam de
-- um segmento para outro a cada corte e os 9 grupos ficam quase vazios.
--
-- No modo 'simples' usamos regras fixas e fáceis de explicar:
--   Novos            -> só 1 visita na vida e veio há pouco tempo
--   Leais            -> 2+ visitas e veio há pouco tempo
--   Não pode perder  -> vinha muito (3+ visitas na janela) e sumiu
--   Em risco         -> não vem há um tempo (o resto)
-- "Há pouco tempo" = até config.rfv_dias_ativo dias (padrão 45).
--
-- Quando houver clientes e tempo suficientes, o admin troca para 'completo'
-- na tela RFV e volta a ter os 9 segmentos de antes. Nada é apagado.
-- Pode rodar mais de uma vez sem problema.
-- =====================================================================

alter table public.config add column if not exists rfv_modo text not null default 'simples';
alter table public.config add column if not exists rfv_dias_ativo int not null default 45;

-- garante que só existam os dois valores válidos
do $$ begin
  alter table public.config add constraint config_rfv_modo_chk check (rfv_modo in ('simples', 'completo'));
exception when duplicate_object then null; end $$;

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
           count(*)::int as total,   -- visitas na vida toda (para saber quem é novo)
           count(*) filter (where a.inicio >= now() - make_interval(days => c.rfv_janela_dias))::int as freq,
           coalesce(sum(a.valor) filter (where a.inicio >= now() - make_interval(days => c.rfv_janela_dias)), 0) as val
    from profiles p
    join agendamentos a on a.cliente_id = p.id and a.status = 'concluido'
    where p.role = 'cliente'
    group by p.id
  ), notas as (
    -- as notas 1-5 continuam sendo calculadas (aparecem na coluna R-F-V da tela)
    select b.*,
           ntile(5) over (order by b.rec desc)  as nr,   -- mais recente = 5
           ntile(5) over (order by b.freq asc)  as nf,   -- mais frequente = 5
           ntile(5) over (order by b.val asc)   as nv    -- gasta mais = 5
    from base b
  )
  select n.id, n.nome, n.telefone, n.ultima, n.rec, n.freq, n.val, n.nr, n.nf, n.nv,
         case
           -- ---------- modo simples: 4 segmentos com regras fixas ----------
           when c.rfv_modo = 'simples' then
             case
               when n.rec <= c.rfv_dias_ativo and n.total <= 1 then 'Novos'
               when n.rec <= c.rfv_dias_ativo                  then 'Leais'
               when n.freq >= 3                                then 'Não pode perder'
               else 'Em risco'
             end
           -- ---------- modo completo: 9 segmentos por quintis (como antes) ----------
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
  order by n.rec asc, n.freq desc, n.val desc;
end $$;
