# 📘 Guia do código — como cada parte funciona

Este guia explica o projeto **na ordem em que você precisa entender**: primeiro a ideia geral,
depois o banco (onde mora a regra de negócio), depois as funções do WhatsApp e por último o app.
No fim tem uma seção "quero mudar X, onde mexo?".

> Dica: leia este guia com o código aberto ao lado. Todo arquivo começa com um comentário
> dizendo o que ele faz, e os trechos importantes têm comentários explicando o porquê.

---

## 1. A ideia geral em 1 minuto

```
   App Android ─┐
   App iOS ─────┼──►  SUPABASE  ◄──►  WhatsApp (bot)
   Site ────────┘     (banco + login + funções)
                           │
                           └──►  Notificação push (Expo)
```

- **Um só código de app** (pasta `app/`, feito com Expo/React Native) vira app Android, app iOS e site.
- **Toda regra de negócio está no banco** (PostgreSQL do Supabase), em funções SQL. O app só desenha
  telas e chama essas funções. Por isso app, site e bot nunca "discordam": todos usam a mesma regra.
- **O banco nunca fala direto com o WhatsApp.** Ele deixa recados numa fila, e uma função na nuvem
  (Edge Function) entrega. Isso se chama *padrão outbox* e evita perder mensagem se o WhatsApp cair.

### Por que a regra fica no banco e não no app?

Se a regra "não pode marcar dois clientes no mesmo horário" estivesse só no app, o bot do WhatsApp
precisaria repetir a mesma lógica, e um dia as duas versões iam ficar diferentes. Além disso,
qualquer pessoa com a chave pública poderia chamar o banco direto e burlar o app. Com a regra no
banco, **não importa por onde o pedido chega: ele passa pela mesma validação.**

---

## 2. Banco de dados (`supabase/migrations/`)

São dois arquivos, rodados em ordem:

| Arquivo | O que tem |
|---|---|
| `20261130000001_barbearia.sql` | Tudo do sistema: tabelas, regras, segurança, dados iniciais |
| `20261202000001_modo_sem_custo.sql` | Modo grátis do WhatsApp, push e envio assistido do RFV |
| `20261202000002_vitrine.sql` | Nome, endereço, Instagram, WhatsApp e frase da home |
| `20261202000003_site_completo.sql` | Fotos do topo (bucket `vitrine`), texto de Quem somos, cache do Instagram |
| `20261204000001_comissoes.sql` | `barbeiros.comissao_pct`, período de fechamento, `atendimentos_avulsos`, `producao()`, `fechamentos()`, `planilha_dados()` |
| `20261203000001_rfv_simples.sql` | `config.rfv_modo` (simples/completo), `config.rfv_dias_ativo` e a nova `rfv()` |

### 2.1 Tabelas (onde cada dado mora)

| Tabela | Guarda | Quem lê / escreve |
|---|---|---|
| `config` | Uma linha só com as regras: tolerância, fuso, link, modo do WhatsApp... | Todos leem; só admin altera |
| `profiles` | Um perfil por usuário: nome, WhatsApp, `role` (cliente/admin), faltas, push token | Cada um vê o seu; admin vê todos |
| `barbeiros` | Barbeiros e se estão ativos | Todos leem; admin altera |
| `servicos` | Categorias com preço e duração | Todos leem (o site mostra os preços); admin altera |
| `horarios_funcionamento` | Abre/fecha/almoço de cada dia da semana. Dia sem linha = fechado | Todos leem; admin altera |
| `bloqueios` | Folgas e feriados | Todos leem; admin altera |
| `agendamentos` | Cada horário marcado e seu status | Cliente vê os seus; alterações só pelas funções |
| `lista_espera` | "Se abrir vaga nesse dia, me encaixa" | Cliente vê/cria as suas |
| `notificacoes` | Avisos que aparecem na aba Avisos (e viram push) | Cliente vê as suas |
| `fila_whatsapp` | Mensagens esperando para sair pelo WhatsApp | Só o sistema |
| `janela_whatsapp` | Quando cada cliente falou com o bot pela última vez | Só o sistema |
| `rfv_mensagens` | Texto da campanha de cada segmento | Admin |
| `rfv_envios` | Quando cada cliente recebeu campanha (evita repetir) | Admin |
| `bot_sessoes` | Em que passo da conversa cada número está | Só o sistema |
| `fotos_vitrine` | Fotos que passam no topo da home | Todos leem; admin envia/apaga |
| `instagram_posts` | Cópia das últimas postagens do Instagram | Todos leem; só o sistema grava |
| `integracoes` | Token do Instagram (nunca vai para o app) | Só o sistema |

**Status de um agendamento:**

```
agendado ──► em_atendimento ──► concluido
   │  (admin toca "Chegou")   (admin toca "Concluir")
   ├──► cancelado   (desistência: cliente ou admin cancelou)
   └──► falta       (passou da tolerância sem chegar)
```

### 2.2 Conceitos de banco usados (vale entender, caem em entrevista)

**RLS — Row Level Security (segurança por linha).**
O app usa a chave *anon*, que é pública (qualquer um pode extrair do app). Quem protege os dados é o
RLS: cada tabela tem **políticas** dizendo quem pode ler/escrever cada linha. Exemplo:

```sql
create policy "ver agendamentos" on public.agendamentos
  for select using (cliente_id = auth.uid() or public.is_admin());
-- "só deixa ver a linha se ela for do usuário logado, ou se ele for admin"
```

`auth.uid()` é o id do usuário logado, que o Supabase tira do token de login.

**Funções `security definer`.**
O cliente não tem permissão de inserir direto em `agendamentos`. Então como ele agenda? Chamando a
função `agendar(...)`, que roda **com permissão do dono do banco** (`security definer`), valida tudo e
só então insere. É como um balcão de atendimento: você não entra no estoque, pede no balcão e o
atendente confere antes de entregar.

**RPC.** É só o nome de "chamar uma função do banco pelo app". No código do app:
```ts
await supabase.rpc("agendar", { p_servico: id, p_barbeiro: id, p_inicio: horario });
```

**Constraint de exclusão (a trava anti-horário-duplicado).**
```sql
constraint sem_sobreposicao exclude using gist (
  barbeiro_id with =,                 -- mesmo barbeiro...
  tstzrange(inicio, fim) with &&      -- ...e intervalos que se sobrepõem (&&)
) where (status in ('agendado','confirmado','em_atendimento'))
```
Lê-se: "não podem existir duas linhas ativas com o **mesmo barbeiro** e **intervalos sobrepostos**".
Mesmo que dois clientes cliquem no mesmo segundo, o banco aceita um e recusa o outro. A extensão
`btree_gist` é o que permite misturar `=` e `&&` nessa regra.

**`FOR UPDATE SKIP LOCKED`.**
Usado nas filas (`pegar_lote_whatsapp`, `pegar_lote_push`). Se duas execuções do disparador rodarem ao
mesmo tempo, cada uma "tranca" as linhas que pegou e **pula** as trancadas pela outra. Resultado:
nenhuma mensagem é enviada duas vezes.

**pg_cron.** Um "despertador" dentro do banco. Roda `marcar_faltas()` e chama o disparador a cada minuto.

### 2.3 As funções principais, uma por uma

**Horários**
- `slot_disponivel(barbeiro, inicio, duracao)` — responde *sim/não*: o horário está no expediente,
  fora do almoço, no futuro, sem outro agendamento e sem folga? **Todas** as outras funções usam esta.
- `horarios_livres(barbeiro, dia, duracao)` — gera os horários do dia de X em X minutos
  (`config.intervalo_slot_min`) e filtra com `slot_disponivel`. É o que monta a grade do app e do bot.
- `dias_livres_no_horario(barbeiro, hora, duracao)` — "nos próximos 14 dias, em quais o horário 14:00
  está livre?". Usada no aviso de falta.

**Ações do cliente**
- `agendar(...)` — valida, insere, cria a notificação de confirmação.
- `remarcar(id, novo_inicio)` — muda o horário e oferece o horário antigo para outro cliente.
- `cancelar_agendamento(id)` — desistência: cancela e chama `remanejar_vaga`.
- `avisar_atraso(id, minutos)` — dá até `atraso_max_min` minutos a mais de tolerância.
- `antecipar(id)` — aceita a oferta de adiantar.
- `justificar_falta(id, texto)` — tira a falta da contagem de "sem justificativa".

**O coração da regra de falta**
- `marcar_faltas()` — roda a cada minuto. Pega quem passou de `início + tolerância (+ atraso avisado)`
  sem check-in e chama `registrar_falta` para cada um.
- `registrar_falta(id)` — faz 3 coisas:
  1. muda o status para `falta` e soma 1 em `profiles.faltas`;
  2. chama `remanejar_vaga` (a vaga vai para o próximo);
  3. calcula os dias com aquele horário livre e chama `notificar` para o faltante.
- `remanejar_vaga(barbeiro, inicio, fim)` — tenta, nesta ordem:
  1. **lista de espera** do dia → encaixa automaticamente e avisa;
  2. **próximo cliente do dia** → grava `oferta_antecipar_para` e avisa "responda ADIANTAR";
  3. ninguém → devolve `'nenhum'`.

  Se o próximo cliente adiantar, o horário **dele** fica livre e `remanejar_vaga` roda de novo para
  o seguinte. É o "efeito cascata".

**Avisos**
- `notificar(cliente, titulo, mensagem, whats)` — grava em `notificacoes` (aba Avisos + push) e, se
  `whats = true`, também em `fila_whatsapp`. **Toda** comunicação passa por aqui.

**RFV**
- `rfv()` — calcula para cada cliente:
  - **R**ecência = dias desde a última visita concluída;
  - **F**requência = visitas nos últimos 180 dias;
  - **V**alor = quanto gastou nesse período.

  Depois `NTILE(5)` divide os clientes em 5 grupos iguais em cada eixo (nota 1 a 5; 5 = melhor) e um
  `CASE` traduz a combinação em segmento (ex.: R≥4, F≥4, V≥4 → *Campeões*).
  Isso vale no modo **completo**. No modo **simples** (`config.rfv_modo = 'simples'`, o padrão) o `CASE`
  usa regras fixas e só 4 segmentos: *Novos*, *Leais*, *Não pode perder* e *Em risco*, com
  `config.rfv_dias_ativo` (45) como limite de "veio há pouco". Com poucos clientes, comparar uns com os
  outros por quintis fica instável; por isso o simples é o padrão até o admin desbloquear.
- `enfileirar_campanha_rfv(segmentos)` — modo grátis: cria notificação/push; modo pago: WhatsApp.
- `registrar_envio_rfv(cliente, segmento)` — o app chama quando o admin usa o envio assistido.

---

## 3. Modo sem custo do WhatsApp (como economizamos)

A Meta cobra quando **a empresa** inicia conversa (template). Quando **o cliente** manda mensagem, abre
uma janela de 24h e as respostas entram numa faixa grátis de 1.000 por mês por número.

```
Cliente manda "oi" ──► bot grava em janela_whatsapp (agora)
                                      │
notificar() coloca mensagem na fila ──┤
                                      ▼
            pegar_lote_whatsapp(): a janela_aberta(telefone)?
              ├─ sim ─► envia como texto (grátis)
              └─ não ─► marca 'sem_janela' e NÃO envia
                         (o cliente recebe o mesmo aviso por push + aba Avisos)
```

- `config.whatsapp_modo = 'gratis'` (padrão) liga esse comportamento. `'pago'` envia sempre, como template.
- No RFV, o modo grátis troca o envio automático por **notificação** + **envio assistido**: o botão do
  WhatsApp em cada cliente abre o **seu** WhatsApp com a mensagem pronta (`https://wa.me/NUMERO?text=...`).

---

## 4. Funções na nuvem (`supabase/functions/`)

São programas em TypeScript que rodam no servidor do Supabase (runtime **Deno**). Elas usam a chave
`service_role`, que passa por cima do RLS. Por isso essa chave **nunca** vai para o app.

### `_shared/whatsapp.ts` — a "tomada" do WhatsApp
Esconde a diferença entre provedores. O resto do código só chama:
- `enviarTexto(telefone, texto)` — mensagem comum (dentro da janela de 24h);
- `enviarAviso(telefone, texto)` — template (modo pago);
- `lerMensagens(body)` — transforma o JSON do webhook (Meta ou Evolution) em `{ telefone, texto }`;
- `variantesTelefone(tel)` — resolve o "9 a mais" dos celulares brasileiros (a Meta às vezes manda
  `558588881111` para um número cadastrado como `5585988881111`).

### `whatsapp-bot/index.ts` — o atendente
Recebe cada mensagem (webhook) e responde. Funciona como **máquina de estados**: a tabela `bot_sessoes`
guarda em que passo o cliente está.

```
menu ──"2"──► ag_servico ──nº──► (ag_barbeiro) ──► ag_dia ──nº──► ag_hora ──nº──► ag_confirma ──"sim"──► agendar()
     ──"3"──► rm_escolher ─────────────────────► ag_dia ... ag_hora ──nº──► remarcar()
     ──"4"──► cn_escolher ──nº──► cn_confirma ──"sim"──► cancelar_agendamento()
     ──"5"──► (at_escolher) ──► at_minutos ──nº──► avisar_atraso()
     ──"6"──► dl_hora ──"14:00"──► dias_livres_no_horario()
 "ADIANTAR" em qualquer momento ──► antecipar()
```

Fluxo de cada mensagem dentro de `processar()`:
1. acha o cliente pelo telefone (senão, manda o link de cadastro);
2. grava a janela de 24h (`janela_whatsapp`);
3. carrega a sessão (expira em 30 min sem resposta);
4. trata comandos globais (`menu`, `oi`, `ADIANTAR`);
5. `switch (estado)` decide o que fazer com a resposta e salva o próximo estado.

### `whatsapp-dispatch/index.ts` — o carteiro
Chamado a cada minuto. Esvazia as duas filas:
- **WhatsApp:** pega o lote liberado pelo banco e envia (texto no modo grátis, template no pago);
- **Push:** pega as notificações pendentes de quem tem `push_token` e manda tudo numa chamada para
  `https://exp.host/--/api/v2/push/send` (serviço grátis do Expo). Se o celular desinstalou o app, a
  resposta vem com `DeviceNotRegistered` e o token é apagado.

---

## 5. O app (`app/`)

### 5.1 Ferramentas
- **Expo** — facilita gerar Android, iOS e web do mesmo código React Native.
- **Expo Router** — as **telas são arquivos**: `src/app/login.tsx` vira a rota `/login`.
- **Supabase JS** — biblioteca que fala com o banco (`supabase.from(...)`, `supabase.rpc(...)`).

### 5.2 Mapa das pastas

```
app/src/
├── app/                       ← cada arquivo é uma tela (rota)
│   ├── _layout.tsx            ← "moldura" de todas as telas: fontes, tema escuro, sessão, push
│   ├── index.tsx              ← "/" : a home (SiteHome) para todo mundo, logado ou não
│   ├── login.tsx, cadastro.tsx
│   ├── (cliente)/             ← parênteses = grupo; NÃO aparece na URL (/agendar, não /cliente/agendar)
│   │   ├── _layout.tsx        ← barra de abas do cliente + bloqueia quem não está logado
│   │   ├── inicio.tsx         ← aba Início: a mesma home, com o horário do cliente no topo
│   │   ├── agendar.tsx        ← serviço → barbeiro → dia → horário → confirmar
│   │   ├── meus.tsx           ← próximos e histórico: remarcar, cancelar, atraso, adiantar, justificar
│   │   ├── avisos.tsx         ← notificações + "dias livres num horário"
│   │   └── perfil.tsx
│   └── (admin)/
│       ├── _layout.tsx        ← abas do admin + bloqueia quem não é admin
│       ├── site.tsx           ← aba Início do admin: a home como o cliente vê
│       ├── agenda.tsx         ← dia a dia: chegou, concluir, falta, cancelar
│       ├── servicos.tsx       ← preços e categorias
│       ├── rfv.tsx            ← segmentos, campanha, envio assistido
│       ├── comissoes.tsx      ← produção por barbeiro, % e a receber, avulsos, chave da planilha
│       └── ajustes.tsx        ← regras, página inicial, fotos, Instagram, funcionamento, barbeiros, folgas
├── components/
│   ├── SiteHome.tsx           ← a home completa (menu, fotos, Quem somos, serviços, Instagram, contato)
│   ├── site.tsx               ← menu fixo com conta, carrossel de fotos, grade do Instagram
│   ├── vitrine.tsx            ← poste de barbeiro animado, próximo horário livre
│   ├── PainelSite.tsx         ← em Ajustes: enviar fotos e conectar o Instagram
│   ├── ui.tsx                 ← peças visuais: Botao, Campo, Cartao, Chip, Tela, Interruptor, Dica (i)...
│   ├── Dialogo.tsx            ← caixa central de aviso/confirmação (usada por avisar() e confirmar())
│   ├── Balao.web.tsx          ← balão da Dica no site (portal por cima da página); Balao.tsx = celular
│   ├── SeletorHorario.tsx     ← faixa de dias + grade de horários (usado em agendar e remarcar)
│   ├── AbasLayout.tsx         ← barra de abas dourada + proteção de acesso
│   └── RegistroPush.tsx       ← registra o push e abre a tela certa ao tocar na notificação
└── lib/
    ├── supabase.ts            ← conexão com o banco + tipos (Perfil, Agendamento...)
    ├── sessao.tsx             ← quem está logado (Context do React)
    ├── push.ts                ← permissão, token e rotas das notificações push
    ├── fotos.ts               ← escolher, enviar (Storage) e apagar fotos do topo
    ├── tema.ts                ← cores preto/branco/dourado
    └── formato.ts             ← datas no fuso de Fortaleza, R$, telefone
```

### 5.3 Como uma tela funciona (padrão repetido em todas)

Pegando `meus.tsx` como exemplo:

```tsx
const [lista, setLista] = useState<Agendamento[]>([]);   // 1. estado: os dados que a tela mostra

const carregar = useCallback(async () => {               // 2. função que busca no banco
  const { data } = await supabase.from("agendamentos")
    .select("*, servicos(nome), barbeiros(nome)")        //    o "(nome)" traz o nome da tabela ligada (join)
    .eq("cliente_id", perfil.id);
  setLista(data ?? []);                                  //    atualizar o estado redesenha a tela
}, [perfil]);

useFocusEffect(useCallback(() => { carregar(); }, [carregar]));  // 3. recarrega sempre que a aba ganha foco

// 4. ações chamam funções do banco e recarregam
await supabase.rpc("cancelar_agendamento", { p_id: a.id });
carregar();
```

### 5.4 Login e proteção das áreas
- `sessao.tsx` guarda a sessão do Supabase e busca o `profiles` do usuário.
- `AbasLayout.tsx` decide: sem login → `/login`; cliente tentando abrir área de admin → `/agendar`.
- Mesmo que alguém burle o app, o **RLS no banco** barra: o app esconde, o banco proíbe.

### 5.5 Push no app
`RegistroPush.tsx` (montado no `_layout.tsx`) chama `registrarPush()` quando um cliente loga:
pede permissão → pega o token do Expo → salva em `profiles.push_token`. Ao tocar numa notificação,
`rotaDaNotificacao()` decide a tela: oferta de adiantar → Meus horários; campanha → Agendar; resto → Avisos.

---

## 6. Quero mudar X, onde mexo?

| Quero... | Onde |
|---|---|
| Trocar cores | `app/src/lib/tema.ts` |
| Trocar preços/categorias | App → admin → **Preços** (sem código) |
| Mudar tolerância, horário estipulado, modo do WhatsApp | App → admin → **Ajustes** (sem código) |
| Mudar o texto das campanhas RFV | App → admin → **RFV → Mensagem** |
| Mudar um texto do bot | `supabase/functions/whatsapp-bot/index.ts` (procure o texto) e publique de novo |
| Mudar o texto do aviso de falta | função `registrar_falta` no SQL |
| Mudar as regras dos segmentos RFV | o `case` dentro da função `rfv()` no SQL |
| Criar uma tela nova | crie `app/src/app/(cliente)/nova.tsx` e adicione a aba em `(cliente)/_layout.tsx` |
| Mudar um componente em todas as telas | `app/src/components/ui.tsx` |

**Mudou algo no SQL?** Crie um arquivo novo em `supabase/migrations/` (ex.: `20261210000001_ajuste.sql`)
com só a mudança (`create or replace function ...`) e rode no SQL Editor. Não edite as migrations antigas:
elas são o histórico do banco.

**Mudou uma Edge Function?** `supabase functions deploy NOME --no-verify-jwt`.

---

## 7. Glossário rápido

| Termo | Significado |
|---|---|
| **Supabase** | Serviço que entrega PostgreSQL + login + funções na nuvem |
| **anon key** | Chave pública do app; segura porque o RLS protege os dados |
| **service_role key** | Chave de administrador; só no servidor (Edge Functions) |
| **RLS** | Regras por linha de quem pode ver/alterar cada dado |
| **RPC** | Chamar uma função do banco pelo app |
| **Edge Function** | Programa que roda na nuvem do Supabase (aqui: bot e disparador) |
| **Webhook** | URL que o WhatsApp chama quando chega mensagem |
| **Outbox / fila** | Tabela onde o banco deixa recados para serem enviados depois |
| **Janela de 24h** | Período após a mensagem do cliente em que a empresa pode responder livremente |
| **Template** | Mensagem pré-aprovada pela Meta, única forma de iniciar conversa (paga) |
| **Push token** | "Endereço" de um celular para receber notificações |
| **Expo Go** | App para testar sem compilar; não recebe push no Android |
| **Development build** | Versão do seu app para teste com todos os recursos nativos (inclui push) |
| **NTILE(5)** | Divide uma lista ordenada em 5 grupos de tamanho igual (quintis) |
