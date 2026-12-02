-- =====================================================================
--  VITRINE (home do site e do app)
--  Dados que aparecem na página inicial e que o admin edita em Ajustes,
--  sem precisar mexer no código.
-- =====================================================================

alter table public.config
  add column if not exists endereco          text,   -- ex.: "Rua X, 123 — Bairro, Fortaleza-CE"
  add column if not exists instagram         text,   -- só o usuário, sem @ (ex.: tabarbearia)
  add column if not exists whatsapp_contato  text,   -- número para falar com a barbearia (55 + DDD + número)
  add column if not exists sobre             text;   -- 1 ou 2 frases sobre a barbearia

-- nome oficial da barbearia
update public.config
   set nome_barbearia = 'T. A Barbearia',
       sobre = coalesce(sobre, 'Corte, barba e acabamento com hora marcada. Chegou no horário, sentou na cadeira.')
 where id = 1;
