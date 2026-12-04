# Planilha Google de produção e comissões

A planilha fica no Google Drive da barbearia e **se atualiza sozinha 1 vez por dia** (por volta das 23h).
Ela também pode ser atualizada na hora pelo menu **Barbearia → Atualizar agora**.

## O que aparece nela

| Aba | O que mostra |
|---|---|
| **Uma aba por barbeiro** (ex.: *Pedro*, *Talisson Abreu*) | Cada dia: atendimentos, quantidade de cada serviço e valor. No fim de cada semana: **Total**, **Percentual** e **A receber** |
| **Fechamentos** | Resumo para pagar: período, barbeiro, atendimentos, produziu, % e a receber |
| **Barbearia (total)** | Cada dia: quanto cada barbeiro fez e o total da casa |

> ⚠️ Essas abas são **apagadas e refeitas** a cada atualização. Anotações à mão (vale, gasto, gorjeta)
> devem ficar numa **aba separada**, com outro nome (ex.: *Vales*).

### O que conta como produção
- Agendamento marcado como **Concluído** na aba **Agenda** do app;
- **Atendimento sem agendamento**, lançado em **Comissões → Lançar atendimento sem agendamento**.

Cancelados e faltas não entram.

## Montar a planilha (uma vez só, ~5 minutos)

1. **No app**, entre como admin → aba **Comissões** → role até **Planilha Google** → **Gerar chave da planilha**.
   Aparecem 3 itens: *Endereço do Supabase*, *Chave pública* e *Chave da planilha*. Deixe essa tela aberta.
2. No **Google Drive** da barbearia: **Novo → Planilhas Google → Planilha em branco**.
   Dê um nome, por exemplo *T. A Barbearia — Comissões*.
3. Na planilha: **Extensões → Apps Script**.
4. Apague o que estiver escrito e cole **todo** o conteúdo do arquivo
   [`planilha/Codigo.gs`](../planilha/Codigo.gs) (no GitHub, botão **Copy raw file**).
5. Clique no disquete (**Salvar**) e feche a aba do Apps Script.
6. Volte para a planilha e **recarregue a página** (F5). Aparece o menu **Barbearia** no topo.
7. **Barbearia → Configurar (colar as chaves)**. O Google pede autorização na primeira vez:
   - **Continuar** → escolha a conta da barbearia;
   - se aparecer *"O Google não verificou este app"*: **Avançado → Acessar (não seguro)**.
     É normal: o "app" é o próprio script que você colou, e ele só acessa esta planilha e o Supabase;
   - **Permitir**.
8. Rode **Configurar** de novo se ele parou na autorização, e cole os 3 itens na ordem que ele pedir.
9. Pronto: as abas aparecem e a atualização diária é ligada sozinha.

## Dúvidas comuns

| Problema | O que fazer |
|---|---|
| "Chave da planilha inválida" | Alguém gerou uma chave nova no app. Gere de novo e use **Barbearia → Configurar** |
| Um corte não apareceu | Ele foi marcado como **Concluído** na Agenda? Se o cliente veio sem marcar, lance como avulso |
| Mudar o percentual ou a semana | No app: **Comissões → Regras da comissão**. A planilha usa a regra nova na próxima atualização |
| Barbeiro novo | Cadastre em **Ajustes → Barbeiros**; a aba dele aparece na próxima atualização |
| Cortar o acesso da planilha | **Gerar chave nova** no app. A antiga para de funcionar na hora |

## Como funciona por dentro (para quem mantém o código)

- O script chama `POST /rest/v1/rpc/planilha_dados` com a chave pública (anon) e a **chave da planilha**.
- `planilha_dados` (migration `20261204000001_comissoes.sql`) confere a chave na tabela `integracoes`
  (sem políticas de leitura: o app nunca vê a chave guardada) e devolve um JSON com barbeiros, serviços,
  produção diária (`_producao`), fechamentos (`_fechamentos`) e a lista de períodos.
- A regra de período fica só no banco (`periodo_comissao`), então app e planilha nunca discordam.
- Custo: 1 chamada por dia ao Supabase. Nada passa pelo Cloudflare.
