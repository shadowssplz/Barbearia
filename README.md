# ✂️ T. A Barbearia — Site, App e Bot de WhatsApp com Agendamento, No-show e RFV

![Expo](https://img.shields.io/badge/Expo-SDK%2058-000?logo=expo)
![React Native](https://img.shields.io/badge/React%20Native-iOS%20%7C%20Android%20%7C%20Web-D4AF37?logo=react)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript)
![Supabase](https://img.shields.io/badge/Supabase-Postgres%20%7C%20Auth%20%7C%20Storage%20%7C%20Edge%20Functions-3FCF8E?logo=supabase)
![WhatsApp](https://img.shields.io/badge/WhatsApp-Cloud%20API-25D366?logo=whatsapp)
![Instagram](https://img.shields.io/badge/Instagram-API-E4405F?logo=instagram)

Sistema completo para a **T. A Barbearia** (Fortim-CE): **site, app Android e app iOS** a partir de um único código,
**bot de WhatsApp** que agenda, remarca e cancela, **regra automática de falta** (no-show) que repassa a vaga para o
próximo cliente, **segmentação RFV** (Recência, Frequência, Valor) e uma home com **fotos que o admin troca pelo app**
e as **últimas postagens do Instagram**.

> *Full-stack barbershop system: one Expo codebase for iOS/Android/Web, a WhatsApp bot, automatic no-show handling
> that reallocates the slot, RFM customer segmentation, an admin-managed photo carousel and a live Instagram feed.*

| Site — topo com fotos | Serviços e Instagram | Site no celular |
|:---:|:---:|:---:|
| ![Topo](docs/screenshots/site-topo.png) | ![Serviços e Instagram](docs/screenshots/site-servicos-instagram.png) | ![Celular](docs/screenshots/site-celular.png) |

| Cliente logado (menu da conta) | Cliente — agendar | Admin — agenda do dia | Admin — RFV |
|:---:|:---:|:---:|:---:|
| ![Logado](docs/screenshots/home-logado.png) | ![Agendar](docs/screenshots/cliente-agendar.png) | ![Agenda](docs/screenshots/admin-agenda.png) | ![RFV](docs/screenshots/admin-rfv.png) |

<sub>Prints com dados e imagens ilustrativos.</sub>

## 🎯 Destaques técnicos

- **Regra de negócio no banco, não na tela.** Horários livres, agendamento, falta, realocação e RFV são funções
  PL/pgSQL. Site, app e bot chamam as mesmas funções, então nunca divergem.
- **Zero double-booking garantido pelo Postgres.** `EXCLUDE USING gist (barbeiro_id WITH =, tstzrange(inicio, fim) WITH &&)`
  impede dois horários sobrepostos mesmo com cliques simultâneos.
- **No-show automático com efeito cascata.** `pg_cron` roda a cada minuto: quem passou da tolerância vira falta,
  a vaga vai para a lista de espera ou é oferecida ao próximo cliente ("ADIANTAR"), e quem adianta libera o
  próprio horário para o seguinte. O faltante recebe os próximos dias em que aquele horário está livre.
- **Segurança com Row Level Security.** Cliente só enxerga os próprios dados; não consegue virar admin,
  zerar faltas nem mudar preços (testado com papéis reais do Postgres). Upload de fotos restrito ao admin
  por política no Storage.
- **RFV em dois modos**: *simples* (4 segmentos com regras fixas, para quando há poucos clientes) e *completo* (quintis `NTILE(5)` e 9 segmentos), desbloqueável pelo admin; mensagens editáveis
- **Comissões por barbeiro** (percentual configurável, fechamento semanal/quinzenal/mensal) e **planilha Google** que se atualiza sozinha via Apps Script — [guia](docs/PLANILHA_GOOGLE.md)
- **Caixa de diálogo própria** (centralizada, nas cores da marca) no lugar do `alert` do navegador, e **dicas (i)** que aparecem ao parar o mouse 1 s em cima
  e anti-spam (não reenvia antes de N dias, pula quem já tem horário marcado).
- **Outbox pattern.** O banco só enfileira avisos; uma Edge Function envia WhatsApp e push em lote com
  `FOR UPDATE SKIP LOCKED` e retentativas.
- **WhatsApp sem custo e sem risco.** API oficial da Meta; o bot só responde dentro da janela de 24h (faixa grátis).
  Avisos que a barbearia inicia vão por **notificação push** (Expo) e as campanhas RFV usam **envio assistido**
  (`wa.me` com a mensagem pronta).
- **Bot com máquina de estados** persistida no banco, validação HMAC da Meta, tratamento do **9º dígito** dos
  celulares brasileiros (tenta o outro formato quando a Meta recusa) e registro das falhas de entrega no log.
- **Feed do Instagram em cache.** Uma Edge Function copia as últimas postagens para o banco e **renova o token
  sozinha**; a home lê do banco (rápido, sem expor o token e sem estourar limite da API).

> 📘 **Quer entender o código?** Leia o [Guia do código](docs/GUIA_DO_CODIGO.md): explica cada pasta,
> cada função do banco e cada tela, com diagramas e glossário.

## 🧰 Stack

**Front:** Expo SDK 58 · React Native · Expo Router · TypeScript · react-native-web · DM Serif Display + Archivo
**Back:** Supabase (PostgreSQL, Auth, RLS, Storage, pg_cron, pg_net, Edge Functions em Deno)
**Integrações:** WhatsApp Cloud API (Meta) · Instagram API · Expo Push Notifications
**Deploy:** Cloudflare Workers (site) · EAS Build (lojas)

## 👤 Autor

**Pedro Cruz** — Analista de Dados · Fortaleza-CE
[LinkedIn](https://www.linkedin.com/in/pedro-lucass) · [GitHub](https://github.com/shadowssplz)

---

## Como tudo se conecta

```
                ┌─────────────────── Supabase (nuvem) ───────────────────┐
 Site ────────┐ │  Login (cliente / admin)                                │
 App Android ─┼─┤  PostgreSQL  ← TODAS as regras ficam aqui               │
 App iOS ─────┘ │    • horários livres / agendar / remarcar / cancelar    │
                │    • falta após 10 min → vaga para o próximo cliente    │
                │    • lista de espera / oferta de adiantar               │
                │    • RFV + campanhas                                     │
                │  Storage: fotos do topo da home (bucket "vitrine")      │
                │  pg_cron: faltas e avisos (1 min), Instagram (1 h)      │
                │  Edge Functions:                                         │
 WhatsApp ◄────►│    whatsapp-bot       recebe e conversa                  │
                │    whatsapp-dispatch  envia avisos da fila ─────────────┼──► Push no celular (Expo)
 Instagram ────►│    instagram-feed     copia as últimas postagens         │
                └──────────────────────────────────────────────────────────┘
```

## O que tem pronto

| Funcionalidade | Onde está |
|---|---|
| **Home sempre visível** (logado ou não), com menu fixo, fotos passando, Quem somos, Serviços, Como agendar, Instagram e Contato | `app/src/components/SiteHome.tsx` |
| Menu da conta no topo: visitante (Entrar/Agendar), cliente (Meus horários, Avisos, Perfil, Sair), admin (Painel, Sair) | `app/src/components/site.tsx` |
| Fotos do topo trocadas pelo admin, sem código | Ajustes → **Fotos do topo** |
| Últimas postagens do Instagram na home | Ajustes → **Instagram na home** + `functions/instagram-feed` |
| Bot de WhatsApp (agendar, remarcar, cancelar, atraso, dias livres, ADIANTAR) | `supabase/functions/whatsapp-bot` |
| Falta após 10 min → vaga para o próximo cliente | `marcar_faltas()` + `remanejar_vaga()`, roda sozinha a cada minuto |
| Aviso ao faltante com os dias em que aquele horário está livre | `registrar_falta()`; usa o horário perdido ou o **horário estipulado** em Ajustes |
| Login/senha para cliente e admin | tela única; o perfil diz quem é admin |
| Categorias (corte, barba, combos, luzes, pigmentação) com preços editáveis | aba **Preços** do admin |
| RFV com envio pelo WhatsApp | aba **RFV**: botão por cliente (envio assistido) + campanha por notificação |
| WhatsApp sem custo | **modo grátis** (padrão) em Ajustes |
| Preto, branco e dourado | `app/src/lib/tema.ts` |

Extras: lista de espera, cliente **avisa que vai atrasar** (ganha até +15 min), **justifica falta**, folgas/feriados,
vários barbeiros, política de privacidade pública (`docs/privacidade.html`).

---

## Passo a passo para colocar no ar

### 1) Banco — Supabase (grátis para começar)

1. Crie um projeto em <https://supabase.com>.
2. Em **SQL Editor → New query**, rode **na ordem** cada arquivo de `supabase/migrations/` (cole o arquivo inteiro → **Run**):

   | Ordem | Arquivo | O que faz |
   |---|---|---|
   | 1 | `20261130000001_barbearia.sql` | Tabelas, regras, segurança e dados iniciais |
   | 2 | `20261202000001_modo_sem_custo.sql` | WhatsApp grátis (janela de 24h), push, envio assistido |
   | 3 | `20261202000002_vitrine.sql` | Nome, endereço, Instagram e WhatsApp da home |
   | 4 | `20261202000003_site_completo.sql` | Fotos do topo (Storage), Quem somos e cache do Instagram |
   | 5 | `20261203000001_rfv_simples.sql` | RFV simples (4 segmentos) e o modo de desbloquear os 9 |
   | 6 | `20261204000001_comissoes.sql` | Comissões por barbeiro, atendimentos avulsos e planilha Google |

   Todos podem ser rodados de novo sem problema.
3. Em **Authentication → Sign In / Providers**: ligue o provedor **Email**. Para testar sem confirmar e-mail,
   desligue **Confirm email** (seção *User Signups*).
4. Em **Project Settings → API** copie a **Project URL** e a chave **anon / publishable** (vão no app).
   A `service_role` **nunca** vai no app.

### 2) Criar o primeiro admin

Cadastre-se pelo site/app com o seu e-mail e rode no SQL Editor:

```sql
update public.profiles set role = 'admin'
where id = (select id from auth.users where email = 'SEU_EMAIL@exemplo.com');
```

### 3) Rodar o app e o site no seu computador

```bash
git clone https://github.com/shadowssplz/Barbearia.git
cd Barbearia/app
cp .env.example .env          # Windows: copy .env.example .env — cole a URL e a chave anon
npm install
npx expo start --go -c
```

- **Site:** aperte `w` (abre `http://localhost:8081`). Para ver como visitante, use uma **janela anônima**.
- **Celular:** abra o app **Expo Go** → **Enter URL** → `exp://SEU_IP:8081` (o IP aparece no terminal).
  Celular e PC no **mesmo Wi-Fi**. Se o celular pedir permissão de **rede local**, permita: é o celular
  buscando o app no seu PC (só acontece em desenvolvimento).
- **Atualizar depois:** `git pull`, `npm install` e `npx expo start --go -c`.

> O `--go` é importante: o projeto tem `expo-dev-client` (para push), e sem o `--go` o QR Code sai no formato
> "development build", que o Expo Go não abre. No terminal, a tecla `s` alterna entre os dois modos.

### 4) Conteúdo da home (pelo app, sem código)

Entre como **admin → Ajustes**:
- **Página inicial:** frase do topo, texto de Quem somos, endereço, Instagram (sem @) e WhatsApp de contato.
- **Fotos do topo → Adicionar foto:** fotos **deitadas** (16:9). Passam a cada 5 s; a 2ª também aparece em Quem somos.
- **Instagram na home:** a conta precisa ser **profissional** (Comercial ou Criador).
  1. Em <https://developers.facebook.com>, no seu app, adicione o produto **Instagram → API com login do Instagram**.
  2. Em **Gerar tokens de acesso**, conecte a conta da barbearia e copie o token.
     (Se pedir, adicione a conta em **Funções do app → Testadores do Instagram** e aceite o convite no Instagram.)
  3. Cole em **Ajustes → Instagram na home → Salvar token**. O token é renovado sozinho a cada 30 dias.

### 5) WhatsApp sem pagar e sem risco de perder o número

**API oficial da Meta no modo grátis** (já ligado em **Ajustes → Envio pelo WhatsApp**):

| O quê | Como sai | Custo |
|---|---|---|
| Conversa com o bot | WhatsApp, respondendo o cliente | Grátis até 1.000 respostas/mês por número |
| Aviso de falta, oferta de adiantar | **Push** + aba Avisos; WhatsApp só se o cliente falou nas últimas 24h | Grátis |
| Campanha RFV | **Push** + aba Avisos, e **envio assistido** pelo WhatsApp da barbearia | Grátis |

**Configurar a Meta:**
1. <https://developers.facebook.com> → **Criar app** (tipo *Empresa*) → produto **WhatsApp**.
   Use um **portfólio empresarial seu** (crie um se necessário; não use portfólio de terceiros).
2. **Etapa 1 (Experimente):** cadastre seu celular como **destinatário** e copie o **Phone number ID**.
3. **Token permanente:** business.facebook.com → **Usuários do sistema** → Adicionar (Admin) → *Atribuir ativos*
   (app e conta do WhatsApp com controle total) → **Gerar token** sem validade, com
   `whatsapp_business_messaging` e `whatsapp_business_management`.
4. **Secrets** no Supabase (**Edge Functions → Secrets**): `META_PHONE_NUMBER_ID`, `META_TOKEN`,
   `META_VERIFY_TOKEN` (uma frase sua) e `CRON_SECRET` (outra frase sua).
5. **Webhook** (Etapa 2 / Webhooks → *Whatsapp Business Account*):
   URL `https://SEU_PROJECT_REF.supabase.co/functions/v1/whatsapp-bot`, token = `META_VERIFY_TOKEN`,
   e **assine o campo `messages`**.
6. **Inscrever a conta do WhatsApp no app** (sem isso só os testes do painel chegam):
   no [Graph API Explorer](https://developers.facebook.com/tools/explorer), com o token permanente,
   faça `POST <ID_DA_CONTA_WHATSAPP>/subscribed_apps` → deve responder `{"success": true}`.
7. Coloque o app em **Ao vivo** (topo do painel). Exige a URL da política de privacidade:
   `https://shadowssplz.github.io/Barbearia/privacidade.html` (GitHub Pages, pasta `/docs`).

> ⚠️ **Número brasileiro é obrigatório para clientes no Brasil.** O número de teste da Meta é dos EUA (+1 555) e a Meta
> bloqueia mensagens de números estrangeiros para celulares brasileiros (erro **130497**). O teste prova toda a
> integração, mas para os clientes receberem é preciso registrar um **número +55** na **Etapa 2**:
> use um **chip só para o bot** (ou o fixo da barbearia). **Nunca o número pessoal**: o número sai do aplicativo WhatsApp.
> Confira também se o país do portfólio está como **Brasil**.

### 6) Publicar as Edge Functions

Com a CLI (`npx supabase ...` no Windows), na pasta do projeto:

```bash
npx supabase login
npx supabase link --project-ref SEU_PROJECT_REF
npx supabase functions deploy whatsapp-bot --no-verify-jwt
npx supabase functions deploy whatsapp-dispatch --no-verify-jwt
npx supabase functions deploy instagram-feed --no-verify-jwt
```

(`--no-verify-jwt` porque quem chama é a Meta e o pg_cron; cada função tem a própria proteção.)

### 7) Ligar as automações

1. **Database → Extensions**: ative `pg_cron` e `pg_net`.
2. Abra `supabase/agendamentos_automaticos.sql`, troque `SEU_PROJECT_REF` e `SEU_CRON_SECRET` e rode no SQL Editor.

A cada minuto: marca faltas, passa a vaga adiante e envia os avisos. De hora em hora: atualiza o Instagram.
Toda segunda às 10h: campanha RFV para *Em risco, Não pode perder, Hibernando e Novos*.

### 8) Notificações push (app próprio)

O Expo Go **não recebe push no Android**. Para testar push, gere o app próprio de desenvolvimento:

```bash
npm i -g eas-cli
eas login                     # conta grátis em expo.dev
npx eas init                  # cria o projectId no app.json
eas build -p android --profile development   # gera o .apk; instale no celular
npx expo start --dev-client
```

### 9) Publicar o site

**Cloudflare (recomendado, grátis e permite uso comercial):** em *Workers & Pages → Create application*, conecte o
GitHub e escolha o repositório. Configuração: **Root directory** `app` · **Build command** `npx expo export --platform web` ·
**Deploy command** `npx wrangler deploy` · variáveis de build `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY` e
`NODE_VERSION=22`. O `app/wrangler.jsonc` já publica a pasta `dist` como SPA.

**Vercel** (grátis): importe o repositório, **Root Directory** = `app`, variáveis `EXPO_PUBLIC_SUPABASE_URL` e
`EXPO_PUBLIC_SUPABASE_ANON_KEY` → Deploy (o `vercel.json` já está pronto). Depois coloque o endereço em
**Ajustes → Link do app/site** (vai nas mensagens do bot).

### 10) Publicar nas lojas

```bash
eas build -p android --profile production   # .aab para a Google Play
eas build -p ios --profile production       # precisa de conta Apple Developer
eas submit -p android   /   eas submit -p ios
```

Antes, troque em `app/app.json`: `ios.bundleIdentifier`, `android.package` e os ícones em `app/assets/`.
Contas: Google Play US$ 25 (uma vez), Apple US$ 99/ano.

---

## Como funciona cada regra

**Falta após 10 min** — sem check-in (admin toca em *Chegou*) até `início + tolerância` (+ atraso avisado, até 15 min),
o agendamento vira **falta**, conta 1 falta no perfil e:
1. **A vaga vai para o próximo cliente:** primeiro a **lista de espera** do dia (encaixe automático); se não houver,
   o **próximo cliente do dia** recebe *"Quer adiantar? Responda ADIANTAR"* (vale 10 min), em cascata.
2. **O faltante recebe** (app + push, e WhatsApp se a janela estiver aberta) os dias em que **aquele horário** está livre.
   Em **Ajustes → Horário estipulado** dá para fixar um horário (ex.: 14:00).

**Desistência** (cancelar pelo site, app ou bot) passa a vaga adiante da mesma forma.
**Justificativa:** o cliente pode justificar a falta; ela deixa de contar como "sem justificativa".

**RFV** — **R**ecência (dias desde a última visita) · **F**requência (visitas na janela, padrão 180 dias) ·
**V**alor (gasto na janela).
- **Modo simples (padrão):** 4 segmentos com regras fixas — *Novos* (1ª visita há até 45 dias), *Leais* (2+ visitas, veio há até 45 dias),
  *Não pode perder* (3+ visitas e sumiu) e *Em risco* (o resto). Os outros 5 aparecem em cinza, com cadeado.
- **Modo completo:** cada eixo vira nota 1–5 por quintis e o cliente cai num dos 9 segmentos. O admin liga em **RFV → Desbloquear** quando tiver mais clientes e histórico (e pode voltar).
Mensagens editáveis por segmento (`{nome}`, `{link}`); não reenvia antes de 15 dias.

**Bot do WhatsApp** — reconhece o cliente pelo número cadastrado. Menu:
`1` meus horários · `2` agendar · `3` remarcar · `4` cancelar · `5` vou me atrasar · `6` dias livres num horário ·
`ADIANTAR` aceita oferta · `menu` volta ao início.

---

## Estrutura

```
Barbearia/
├── docs/
│   ├── GUIA_DO_CODIGO.md        ← explicação de cada parte
│   ├── privacidade.html         ← política de privacidade (GitHub Pages)
│   └── screenshots/
├── supabase/
│   ├── migrations/              ← 4 arquivos SQL, rodar na ordem
│   ├── agendamentos_automaticos.sql   ← pg_cron (faltas, envios, RFV, Instagram)
│   ├── functions/_shared/whatsapp.ts  ← envio/recebimento Meta (e Evolution)
│   ├── functions/whatsapp-bot/        ← conversa do bot
│   ├── functions/whatsapp-dispatch/   ← envia a fila (WhatsApp + push)
│   ├── functions/instagram-feed/      ← copia as últimas postagens do Instagram
│   └── testes/                        ← testes das regras num Postgres local
└── app/                               ← Expo (Android + iOS + Web)
    ├── src/app/index.tsx, login.tsx, cadastro.tsx
    ├── src/app/(cliente)/  inicio (home), agendar, meus, avisos, perfil
    ├── src/app/(admin)/    site (home), agenda, servicos (preços), rfv, ajustes
    ├── src/components/     SiteHome, site (menu, carrossel, Instagram), vitrine (poste),
    │                       PainelSite (fotos/Instagram no admin), ui, SeletorHorario, AbasLayout, RegistroPush
    └── src/lib/            supabase, sessao, fotos, push, tema, formato
```

## O que foi testado

- **SQL** num PostgreSQL local: falta → lista de espera → cancelamento → oferta de adiantar → adiantamento; bloqueio de
  horário duplicado; RLS (cliente não vira admin, não vê dados de outro, não muda preço); RFV sem reenvio duplicado;
  modo grátis (`sem_janela`, push só para quem tem token); token do Instagram (`supabase/testes/`).
- **Integração real com a Meta** (número de teste): webhook verificado, mensagem recebida pelo bot, cliente reconhecido
  com e sem o 9, resposta aceita pela API. A entrega final para o Brasil depende de número +55 (erro 130497).
- **App:** TypeScript sem erros, build web gerado e telas conferidas no navegador (computador e celular).
- **Ainda não testado:** entrega de push num aparelho, feed real do Instagram (depende do token) e builds nas lojas.

## Ajustes rápidos

| Quero mudar... | Onde |
|---|---|
| Preços e categorias | Admin → **Preços** |
| Fotos, textos, endereço, Instagram, WhatsApp | Admin → **Ajustes → Página inicial / Fotos do topo / Instagram** |
| Tolerância, intervalo entre horários, horário estipulado, RFV, modo do WhatsApp | Admin → **Ajustes → Regras** |
| Horário de funcionamento, barbeiros, folgas | Admin → **Ajustes** |
| Cores e fontes | `app/src/lib/tema.ts` |
| Textos do bot | `supabase/functions/whatsapp-bot/index.ts` |
