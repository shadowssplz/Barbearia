# ✂️ Barbearia — Agendamento com Bot de WhatsApp, Regra de No-show e RFV

![Expo](https://img.shields.io/badge/Expo-SDK%2058-000?logo=expo)
![React Native](https://img.shields.io/badge/React%20Native-iOS%20%7C%20Android%20%7C%20Web-D4AF37?logo=react)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript)
![Supabase](https://img.shields.io/badge/Supabase-Postgres%20%7C%20Auth%20%7C%20Edge%20Functions-3FCF8E?logo=supabase)
![WhatsApp](https://img.shields.io/badge/WhatsApp-Cloud%20API%20%7C%20Evolution-25D366?logo=whatsapp)

Sistema completo de agendamento para barbearias: **app Android, app iOS e site** a partir de um único código,
**bot de WhatsApp** que agenda, remarca e cancela, **regra automática de falta** (no-show) que repassa a vaga
para o próximo cliente, e **segmentação RFV** (Recência, Frequência, Valor) com campanhas no WhatsApp.

> *Full-stack scheduling system for barbershops: one Expo codebase for iOS/Android/Web, a WhatsApp bot,
> automatic no-show handling that reallocates the slot, and RFM customer segmentation with WhatsApp campaigns.*

| Site | Cliente — agendar | Admin — agenda do dia | Admin — RFV |
|:---:|:---:|:---:|:---:|
| ![Site](docs/screenshots/site.png) | ![Agendar](docs/screenshots/cliente-agendar.png) | ![Agenda](docs/screenshots/admin-agenda.png) | ![RFV](docs/screenshots/admin-rfv.png) |

## 🎯 Destaques técnicos

- **Regra de negócio no banco, não na tela.** Toda a lógica (horários livres, agendamento, falta, realocação,
  RFV) está em funções PL/pgSQL. App, site e bot chamam as mesmas funções, então nunca divergem.
- **Zero double-booking garantido pelo Postgres.** `EXCLUDE USING gist (barbeiro_id WITH =, tstzrange(inicio, fim) WITH &&)`
  impede dois horários sobrepostos mesmo com requisições simultâneas.
- **No-show automático com efeito cascata.** `pg_cron` roda a cada minuto: quem passou da tolerância vira falta,
  a vaga vai para a lista de espera ou é oferecida ao próximo cliente ("ADIANTAR"), e quem adianta libera o
  próprio horário para o seguinte. O faltante recebe os próximos dias em que aquele horário está livre.
- **Segurança com Row Level Security.** Cliente só enxerga os próprios dados; não consegue se promover a admin,
  zerar faltas nem alterar preços (testado com papéis reais do Postgres).
- **RFV com quintis (`NTILE(5)`)** e 9 segmentos (Campeões, Leais, Em risco, Perdidos...), mensagens
  editáveis por segmento e controle anti-spam (não reenvia antes de N dias, pula quem já tem horário).
- **Outbox pattern para o WhatsApp.** O banco só enfileira mensagens; uma Edge Function envia em lote com
  `FOR UPDATE SKIP LOCKED` e retentativas. Provedor trocável (Meta Cloud API ou Evolution) por uma variável.
- **Bot com máquina de estados** persistida no banco, validação de assinatura HMAC da Meta e tratamento do
  "9º dígito" dos celulares brasileiros.
- **Modo sem custo no WhatsApp.** O bot só responde (janela de 24h da Meta, faixa grátis de 1.000 respostas/mês).
  Avisos que a barbearia inicia vão por **notificação push** (Expo, grátis) e as campanhas RFV usam
  **envio assistido** (`wa.me` com a mensagem pronta), sem risco de banimento.

> 📘 **Quer entender o código?** Leia o [Guia do código](docs/GUIA_DO_CODIGO.md): explica cada pasta,
> cada função do banco e cada tela, com diagramas e glossário.

## 🧰 Stack

**Front:** Expo SDK 58 · React Native · Expo Router · TypeScript · react-native-web
**Back:** Supabase (PostgreSQL 16, Auth, RLS, pg_cron, pg_net, Edge Functions em Deno)
**Integrações:** WhatsApp Cloud API (Meta) ou Evolution API · Expo Push Notifications
**Deploy:** Vercel (site) · EAS Build (lojas)

## 👤 Autor

**Pedro Cruz** — Analista de Dados · Fortaleza-CE
[LinkedIn](https://www.linkedin.com/in/pedro-lucass) · [GitHub](https://github.com/shadowssplz)

---

Um único código gera **o app Android, o app iOS e o site**. Tudo fala com o mesmo banco
(Supabase), então cliente, admin e bot do WhatsApp veem exatamente a mesma agenda.

```
                ┌─────────────── Supabase (nuvem) ───────────────┐
 App Android ─┐ │  Login (cliente/admin)                          │
 App iOS ─────┼─┤  Banco PostgreSQL  ← TODAS as regras ficam aqui │
 Site ────────┘ │    • horários livres / agendar / remarcar        │
                │    • falta após 10 min → vaga p/ próximo cliente │
                │    • lista de espera / oferta de adiantar        │
                │    • RFV + campanhas                             │
                │  pg_cron (a cada minuto: checa faltas e envia)   │
                │  Edge Functions:                                 │
 WhatsApp ◄────►│    whatsapp-bot      (recebe e conversa)         │
                │    whatsapp-dispatch (envia avisos da fila)      │──► Push no celular (Expo)
                └─────────────────────────────────────────────────┘
```

## O que tem pronto

| Pedido | Onde está |
|---|---|
| Bot de ajustes de marcação (agendar, remarcar, cancelar, atraso, dias livres, ADIANTAR) | `supabase/functions/whatsapp-bot` |
| Falta sem justificativa após 10 min → vaga para o próximo cliente | função `marcar_faltas()` + `remanejar_vaga()` no banco, roda sozinha a cada minuto |
| Aviso ao faltante (app, push **e** WhatsApp quando grátis) com os dias em que aquele horário está livre | `registrar_falta()` — usa o mesmo horário perdido ou o **horário estipulado** em Ajustes |
| Login/senha para cliente e admin | tela única de login; o perfil diz quem é admin |
| Categorias: corte, barba, corte e barba, corte+barba+sobrancelha, luzes, pigmentação | já vêm cadastradas |
| Lugar fácil de trocar valores (admin) | aba **Preços** do admin |
| RFV com envio pelo WhatsApp | aba **RFV**: botão de WhatsApp por cliente (envio assistido) + campanha por notificação toda segunda |
| Sem pagar e sem risco no WhatsApp | **modo grátis** (padrão), veja a etapa 3 |
| Preto, branco e dourado | `app/src/lib/tema.ts` |
| Android, iOS e site | pasta `app/` (Expo) |

Extras que entraram porque fazem parte do mesmo problema: lista de espera, cliente pode **avisar que vai atrasar**
(ganha até +15 min), **justificar falta**, folgas/feriados, vários barbeiros, e o banco **impede dois clientes no mesmo
horário** mesmo se clicarem ao mesmo tempo.

---

## Passo a passo para colocar no ar

### 1) Banco — Supabase (grátis para começar)

1. Crie um projeto em <https://supabase.com> (região São Paulo).
2. Vá em **SQL Editor → New query**, cole TODO o arquivo
   `supabase/migrations/20261130000001_barbearia.sql` e clique **Run**.
   Depois faça o mesmo com `supabase/migrations/20261202000001_modo_sem_custo.sql`.
   (Os dois podem ser rodados de novo sem problema.)
3. Em **Authentication → Providers → Email**: se quiser que o cliente entre sem confirmar e-mail,
   desligue *Confirm email*.
4. Em **Project Settings → API** copie:
   - `Project URL` → vai no app
   - `anon public` key → vai no app
   - `service_role` key → **só** nas Edge Functions (nunca no app)

### 2) Criar o primeiro admin

Cadastre-se normalmente pelo app/site com o seu e-mail e depois rode no SQL Editor:

```sql
update public.profiles set role = 'admin'
where id = (select id from auth.users where email = 'SEU_EMAIL@exemplo.com');
```

Saia e entre de novo: você cai direto no painel do admin.

### 3) WhatsApp sem pagar e sem risco de perder o número

**Recomendado: API oficial da Meta no modo grátis** (já vem ligado em **Ajustes → Envio pelo WhatsApp**).

| O quê | Como sai | Custo |
|---|---|---|
| Conversa com o bot (agendar, remarcar, cancelar...) | WhatsApp, respondendo o cliente | Grátis até 1.000 respostas/mês por número |
| Confirmação de agendamento feito pelo bot | WhatsApp (o cliente acabou de falar) | Grátis (mesma faixa) |
| Aviso de falta, oferta de adiantar | **Push no celular** + aba Avisos. WhatsApp só se o cliente falou nas últimas 24h | Grátis |
| Campanha RFV | **Push** + aba Avisos, e **envio assistido**: botão em cada cliente abre o seu WhatsApp com a mensagem pronta | Grátis |

**Regras para não ter problema:**
- **Use um chip só para o bot.** O número cadastrado na API sai do app normal do WhatsApp. Nunca use o seu pessoal.
- Para testar, use o **número de teste** que a Meta dá de graça (aceita até 5 destinatários cadastrados).
- O envio assistido sai do **WhatsApp Business normal da barbearia** (outro número), um cliente por vez.
- Evite a Evolution API se não quiser risco: ela é grátis, mas é não-oficial e o número pode ser banido.

**Configurar a Meta (WhatsApp Cloud API):**
1. <https://developers.facebook.com> → **Criar app** → tipo *Empresa* → adicionar o produto **WhatsApp**.
   A Meta já entrega um **número de teste** e um **token temporário** (24h).
2. Em **API Setup**, cadastre o seu celular como destinatário de teste.
3. Copie o **Phone number ID**. Para uso real, gere um **token permanente**
   (Business Manager → Usuários do sistema → gerar token com `whatsapp_business_messaging`).
4. Webhook: **Configuração → Webhook** → URL `https://SEU_PROJECT_REF.supabase.co/functions/v1/whatsapp-bot`,
   token de verificação = o valor de `META_VERIFY_TOKEN`; depois assine o campo **messages**.
5. No modo grátis **não precisa de template**. Só crie um (`aviso_barbearia`, categoria *Utilidade*, corpo `{{1}}`)
   se um dia mudar para o modo pago.

<details>
<summary>Alternativa: Evolution API (grátis, mas com risco de banimento)</summary>

1. Suba uma instância (ex.: Docker num VPS) e conecte o número pelo QR Code.
2. Webhook da instância: `https://SEU_PROJECT_REF.supabase.co/functions/v1/whatsapp-bot?token=SEU_WEBHOOK_SECRET`,
   evento **MESSAGES_UPSERT**.
3. Secret `WHATSAPP_PROVIDER=evolution`.
</details>

### 4) Publicar as Edge Functions

Instale a CLI (`npm i -g supabase`) e, na pasta `barbearia/`:

```bash
supabase login
supabase init        # cria o config.toml (pode responder "não" às perguntas)
supabase link --project-ref SEU_PROJECT_REF

# segredos (rode só as linhas do provedor que você escolheu)
supabase secrets set CRON_SECRET=uma-senha-grande-qualquer
supabase secrets set WHATSAPP_PROVIDER=meta
supabase secrets set META_PHONE_NUMBER_ID=... META_TOKEN=... META_VERIFY_TOKEN=... META_APP_SECRET=...
# só no modo pago:  supabase secrets set META_TEMPLATE_AVISO=aviso_barbearia
# ou:
supabase secrets set WHATSAPP_PROVIDER=evolution EVOLUTION_URL=https://evo.seudominio.com EVOLUTION_INSTANCE=barbearia EVOLUTION_API_KEY=... WEBHOOK_SECRET=...

supabase functions deploy whatsapp-bot --no-verify-jwt
supabase functions deploy whatsapp-dispatch --no-verify-jwt
```

(`--no-verify-jwt` porque quem chama é a Meta/Evolution e o pg_cron; as funções têm a própria proteção.)

### 5) Ligar as automações

1. **Database → Extensions**: ative `pg_cron` e `pg_net`.
2. Abra `supabase/agendamentos_automaticos.sql`, troque `SEU_PROJECT_REF` e `SEU_CRON_SECRET`, rode no SQL Editor.

Pronto: a cada minuto o sistema marca faltas, passa a vaga adiante e envia os avisos (push e WhatsApp);
toda segunda às 10h dispara a campanha RFV para *Em risco, Não pode perder, Hibernando e Novos*
(no modo grátis ela chega como notificação; o WhatsApp fica para o envio assistido).

### 6) Rodar o app no seu celular (teste)

```bash
cd app
cp .env.example .env          # cole a Project URL e a anon key
npm install
npx expo start
```

- **Celular:** instale o app **Expo Go** (Android/iOS) e leia o QR Code do terminal.
- **Site no PC:** aperte `w` no terminal (abre em `localhost:8081`).

**Notificações push** (precisa de um passo a mais, porque o Expo Go **não recebe push no Android**):

```bash
npm i -g eas-cli
eas login                     # conta grátis em expo.dev
npx eas init                  # cria o projectId e grava no app.json
eas build -p android --profile development   # gera o "development build" (.apk), instale no celular
npx expo start --dev-client   # abre o app nesse build em vez do Expo Go
```

Faça login como cliente no celular, aceite as notificações e marque uma falta de teste: o aviso chega
mesmo com o app fechado. No site não há push; lá os avisos aparecem na aba **Avisos**.

### 7) Publicar o site

Na Vercel (grátis): importe a pasta `app/` do GitHub, adicione as variáveis
`EXPO_PUBLIC_SUPABASE_URL` e `EXPO_PUBLIC_SUPABASE_ANON_KEY` e faça deploy — o `vercel.json` já está pronto.
(Netlify também funciona: build `npx expo export --platform web`, pasta `dist`; o `_redirects` já está incluso.)
Depois coloque o endereço do site em **Ajustes → Link do app/site** (ele vai nas mensagens do bot).

### 8) Publicar nas lojas

```bash
npm i -g eas-cli
eas login
eas build -p android --profile preview      # gera um .apk para instalar direto (teste)
eas build -p android --profile production   # .aab para a Google Play
eas build -p ios --profile production       # iOS (precisa de conta Apple Developer)
eas submit -p android   /   eas submit -p ios
```

Antes, troque em `app/app.json`: `name`, `ios.bundleIdentifier`, `android.package` e os ícones em `app/assets/`.
Contas: Google Play US$ 25 (uma vez), Apple US$ 99/ano.

---

## Site: fotos do topo e Instagram

- **Fotos do topo:** app → admin → **Ajustes → Fotos do topo → Adicionar foto**. Use fotos deitadas (16:9).
  Elas passam sozinhas a cada 5 segundos; a segunda também aparece em "Quem somos".
- **Textos:** Ajustes → **Página inicial** (frase do topo, Quem somos, endereço, Instagram, WhatsApp).
- **Últimas postagens do Instagram:** a conta precisa ser **profissional** (comercial ou criador).
  1. No app da Meta (developers.facebook.com), adicione o produto **Instagram** → *API com login do Instagram*.
  2. Em **Gerar tokens de acesso**, conecte a conta da barbearia e copie o token.
  3. Cole em Ajustes → **Instagram na home** → *Salvar token*. O servidor renova o token sozinho a cada 30 dias.
  4. Rode de novo `supabase/agendamentos_automaticos.sql` (ele inclui a atualização de hora em hora).

## Como funciona cada regra

**Falta após 10 min** — se o cliente não fez check-in (admin toca em *Chegou*) até `início + tolerância`
(+ atraso que ele avisou, até 15 min), o agendamento vira **falta**, conta 1 falta no perfil e:

1. **A vaga vai para o próximo cliente:** primeiro alguém da **lista de espera** daquele dia é encaixado
   automaticamente e avisado; se não houver, o **próximo cliente do dia** recebe *"Quer adiantar? Responda ADIANTAR"*
   (vale 10 min). Se ele adiantar, o horário dele também abre e a oferta segue em cascata.
2. **O faltante recebe** no app (aba Avisos, com botões que já abrem o agendamento) e no WhatsApp
   a lista de dias em que **aquele horário** está livre. Em **Ajustes → Horário estipulado** você fixa
   um horário (ex.: 14:00) para sugerir sempre; vazio = o mesmo horário que ele perdeu.

**Desistência** (cancelar pelo app, site ou bot) dispara a mesma lógica de passar a vaga adiante.

**Justificativa:** o cliente pode justificar a falta pelo app; ela deixa de contar como "sem justificativa".

**RFV** — para cada cliente com atendimento concluído:
- **R**ecência: dias desde a última visita · **F**requência: visitas nos últimos 180 dias · **V**alor: quanto gastou nesse período.
- Cada eixo vira nota de 1 a 5 (quintis) e o cliente cai num segmento: Campeões, Leais, Promissores, Novos,
  Precisam de atenção, Não pode perder, Em risco, Hibernando, Perdidos.
- Cada segmento tem sua mensagem (editável no app, use `{nome}` e `{link}`).
- Não reenvia para o mesmo cliente antes de 15 dias e pula quem já tem horário marcado.

**Bot do WhatsApp** — o cliente é reconhecido pelo número cadastrado. Menu:
`1` meus horários · `2` agendar · `3` remarcar · `4` cancelar · `5` vou me atrasar · `6` dias livres num horário ·
`ADIANTAR` aceita oferta · `menu` volta ao início.

---

## Estrutura

```
barbearia/
├── supabase/
│   ├── migrations/20261130000001_barbearia.sql  ← banco + regras + segurança + dados iniciais
│   ├── migrations/20261202000001_modo_sem_custo.sql ← WhatsApp grátis, push, envio assistido
│   ├── agendamentos_automaticos.sql             ← pg_cron (faltas, envio, RFV semanal)
│   ├── functions/_shared/whatsapp.ts            ← Meta/Evolution (trocar provedor = 1 secret)
│   ├── functions/whatsapp-bot/index.ts          ← conversa do bot
│   ├── functions/whatsapp-dispatch/index.ts     ← envia a fila de mensagens
│   ├── functions/instagram-feed/index.ts        ← copia as últimas postagens do Instagram
│   └── testes/                                  ← teste das regras num Postgres local
└── app/                                         ← Expo (Android + iOS + Web)
    ├── src/app/index.tsx, login.tsx, cadastro.tsx   ← vitrine pública do site + acesso
    ├── src/app/(cliente)/ agendar, meus, avisos, perfil
    ├── src/app/(admin)/   agenda, servicos (preços), rfv, ajustes
    ├── src/components/    ui.tsx (tema), SeletorHorario, AbasLayout, RegistroPush
    └── src/lib/           supabase, sessao (login), push, tema, formato
```

## O que foi testado

- Todo o SQL rodado num PostgreSQL 16: falta → encaixe da lista de espera → cancelamento → oferta de adiantar →
  adiantamento; bloqueio de horário duplicado; cliente não consegue virar admin, ver agendamento de outro nem mudar
  preço; RFV e campanha sem reenvio duplicado (`supabase/testes/teste_cenarios.sql`).
- Edge Functions checadas pelo TypeScript do Deno; leitura do webhook da Meta e da Evolution e o ajuste do
  "9" no número testados.
- App: TypeScript sem erros, build do site gerado e telas conferidas no navegador.
- Modo sem custo: quem está fora da janela de 24h não recebe WhatsApp (vira `sem_janela`), quem tem push token
  recebe push, RFV no modo grátis vira notificação (`supabase/testes/teste_modo_sem_custo.sql`).
- **Não testado** (depende das suas contas): envio real pelo WhatsApp, entrega de push num celular e builds nas lojas.

## Ajustes rápidos

- **Fuso:** `config.fuso` (padrão `America/Fortaleza`).
- **Preços/categorias:** app → admin → Preços (ou tabela `servicos`).
- **Tolerância, intervalo entre horários, horário estipulado, RFV, modo do WhatsApp:** app → admin → Ajustes.
- **Cores:** `app/src/lib/tema.ts`.
