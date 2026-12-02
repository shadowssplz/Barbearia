-- =====================================================================
--  SITE COMPLETO: fotos do topo, texto "Quem somos" e feed do Instagram
--
--  1. config.historia ........ texto da seção "Quem somos" (editável em Ajustes)
--  2. fotos_vitrine .......... fotos que passam no topo da home (admin envia pelo app)
--  3. bucket "vitrine" ....... onde os arquivos das fotos ficam guardados (Supabase Storage)
--  4. integracoes ............ token do Instagram (só o servidor lê; nunca vai para o app)
--  5. instagram_posts ........ cópia das últimas postagens (o site lê daqui, rápido e sem limite)
-- =====================================================================

-- 1. Quem somos ---------------------------------------------------------
alter table public.config add column if not exists historia text;
update public.config
   set historia = coalesce(historia,
     'A T. A Barbearia nasceu para quem quer sair da cadeira do jeito que pediu, sem esperar na fila. ' ||
     'Aqui cada horário é marcado, cada cliente é conhecido pelo nome e o acabamento é feito com calma.')
 where id = 1;

-- 2. Fotos do topo -----------------------------------------------------
create table if not exists public.fotos_vitrine (
  id         uuid primary key default gen_random_uuid(),
  caminho    text not null,          -- caminho do arquivo dentro do bucket (para apagar depois)
  url        text not null,          -- endereço público da imagem
  legenda    text,                   -- texto alternativo (acessibilidade) / legenda
  ordem      int  not null default 0,
  criado_em  timestamptz not null default now()
);
alter table public.fotos_vitrine enable row level security;
drop policy if exists "ver fotos"   on public.fotos_vitrine;
drop policy if exists "admin fotos" on public.fotos_vitrine;
create policy "ver fotos"   on public.fotos_vitrine for select using (true);                    -- o site é público
create policy "admin fotos" on public.fotos_vitrine for all using (public.is_admin()) with check (public.is_admin());

-- 3. Bucket de arquivos (só existe no Supabase; no Postgres de teste local é ignorado)
do $$
begin
  if exists (select 1 from information_schema.schemata where schema_name = 'storage') then
    insert into storage.buckets (id, name, public) values ('vitrine', 'vitrine', true)
    on conflict (id) do update set public = true;

    -- qualquer um VÊ (bucket público); só admin ENVIA e APAGA
    execute 'drop policy if exists "vitrine admin envia" on storage.objects';
    execute 'drop policy if exists "vitrine admin apaga" on storage.objects';
    execute $p$create policy "vitrine admin envia" on storage.objects for insert to authenticated
               with check (bucket_id = 'vitrine' and public.is_admin())$p$;
    execute $p$create policy "vitrine admin apaga" on storage.objects for delete to authenticated
               using (bucket_id = 'vitrine' and public.is_admin())$p$;
  end if;
end $$;

-- 5. Cópia das postagens ---------------------------------------------
create table if not exists public.instagram_posts (
  id            text primary key,      -- id da postagem no Instagram
  legenda       text,
  tipo          text,                  -- IMAGE, VIDEO, CAROUSEL_ALBUM
  imagem_url    text not null,         -- foto (ou capa do vídeo)
  link          text not null,         -- endereço da postagem no Instagram
  publicado_em  timestamptz,
  atualizado_em timestamptz not null default now()
);
alter table public.instagram_posts enable row level security;
drop policy if exists "ver posts" on public.instagram_posts;
create policy "ver posts" on public.instagram_posts for select using (true);

-- 4. Token do Instagram (guardado no banco para a função conseguir RENOVAR sozinha a cada 60 dias)
create table if not exists public.integracoes (
  nome                 text primary key,     -- 'instagram'
  token                text,
  token_atualizado_em  timestamptz,
  ultimo_sync          timestamptz,
  ultimo_erro          text
);
alter table public.integracoes enable row level security;
-- sem políticas: o app não lê nem escreve direto; só pelas funções abaixo (admin) e pela Edge Function

-- Admin cola o token no app (Ajustes). A função grava e zera o erro.
create or replace function public.salvar_token_instagram(p_token text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Sem permissão'; end if;
  insert into integracoes (nome, token, token_atualizado_em, ultimo_erro)
  values ('instagram', nullif(trim(p_token), ''), now(), null)
  on conflict (nome) do update
    set token = excluded.token, token_atualizado_em = now(), ultimo_erro = null;
end $$;

-- Admin vê se está tudo certo (sem nunca receber o token de volta)
create or replace function public.status_instagram()
returns table (tem_token boolean, ultimo_sync timestamptz, ultimo_erro text, posts int)
language sql stable security definer set search_path = public as $$
  select coalesce(i.token is not null, false), i.ultimo_sync, i.ultimo_erro,
         (select count(*)::int from instagram_posts)
  from (select 1) x
  left join integracoes i on i.nome = 'instagram'
  where public.is_admin()
$$;

revoke execute on function public.salvar_token_instagram(text) from public, anon;
revoke execute on function public.status_instagram()          from public, anon;

-- frase do topo: o título da home já diz "com hora marcada", então a frase fala dos serviços
update public.config
   set sobre = 'Corte, barba, luzes e pigmentação. Chegou no horário, sentou na cadeira.'
 where id = 1 and sobre = 'Corte, barba e acabamento com hora marcada. Chegou no horário, sentou na cadeira.';
