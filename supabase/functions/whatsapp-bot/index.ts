// =====================================================================
//  whatsapp-bot — o "atendente" da barbearia no WhatsApp.
//  Recebe as mensagens (webhook da Meta ou Evolution) e conduz o cliente:
//    1 Meus horários | 2 Agendar | 3 Remarcar | 4 Cancelar
//    5 Vou me atrasar | 6 Dias livres num horário | ADIANTAR (oferta de vaga)
//  Toda regra (vaga livre, tolerância, falta...) está no banco; aqui só a conversa.
// =====================================================================
import { createClient } from "npm:@supabase/supabase-js@2";
import { assinaturaMetaValida, enviarTexto, lerFalhasDeEntrega, lerMensagens, variantesTelefone } from "../_shared/whatsapp.ts";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const PROVIDER = (Deno.env.get("WHATSAPP_PROVIDER") ?? "meta").toLowerCase();
const SESSAO_EXPIRA_MIN = 30;

type Sessao = { telefone: string; estado: string; dados: Record<string, any> };
type Perfil = { id: string; nome: string; telefone: string };

// ---------------------------------------------------------------- servidor
Deno.serve(async (req) => {
  const url = new URL(req.url);

  // Verificação do webhook da Meta (feita uma vez, ao cadastrar a URL)
  if (req.method === "GET") {
    const ok = url.searchParams.get("hub.mode") === "subscribe" &&
      url.searchParams.get("hub.verify_token") === Deno.env.get("META_VERIFY_TOKEN");
    return ok ? new Response(url.searchParams.get("hub.challenge")) : new Response("token inválido", { status: 403 });
  }

  const corpo = await req.text();
  // Segurança: Meta assina a requisição; na Evolution usamos ?token=WEBHOOK_SECRET na URL
  if (PROVIDER === "meta" && !(await assinaturaMetaValida(req, corpo))) {
    return new Response("assinatura inválida", { status: 401 });
  }
  const segredo = Deno.env.get("WEBHOOK_SECRET");
  if (PROVIDER === "evolution" && segredo && url.searchParams.get("token") !== segredo) {
    return new Response("não autorizado", { status: 401 });
  }

  let body: unknown = {};
  try { body = JSON.parse(corpo); } catch { /* corpo vazio */ }

  // Mensagens que a Meta aceitou mas NÃO conseguiu entregar: registra o motivo no log
  // (Supabase > Edge Functions > whatsapp-bot > Logs) para facilitar o diagnóstico.
  for (const f of lerFalhasDeEntrega(body)) {
    console.error("entrega falhou para", f.para, JSON.stringify(f.erros));
  }

  for (const msg of lerMensagens(body)) {
    try {
      await processar(msg.telefone, msg.texto);
    } catch (e) {
      console.error("erro no bot", e);
      await enviarTexto(msg.telefone, "Ops, tive um probleminha aqui 😅 Digite *menu* para tentar de novo.").catch(() => {});
    }
  }
  return new Response("ok"); // sempre 200, senão a Meta fica reenviando
});

// ---------------------------------------------------------------- utilidades
let configCache: any = null;
async function cfg() {
  if (!configCache) configCache = (await sb.from("config").select("*").eq("id", 1).single()).data;
  return configCache;
}

function fmt(iso: string, tz: string, comHora = true) {
  const d = new Date(iso);
  const semana = new Intl.DateTimeFormat("pt-BR", { timeZone: tz, weekday: "short" }).format(d).replace(".", "");
  const data = new Intl.DateTimeFormat("pt-BR", { timeZone: tz, day: "2-digit", month: "2-digit" }).format(d);
  const hora = new Intl.DateTimeFormat("pt-BR", { timeZone: tz, hour: "2-digit", minute: "2-digit" }).format(d);
  return comHora ? `${semana} ${data} às ${hora}` : `${semana} ${data}`;
}
function hora(iso: string, tz: string) {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: tz, hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
}
const hojeISO = (tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date()); // AAAA-MM-DD
function somarDias(ymd: string, n: number) {
  const d = new Date(ymd + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function rotuloDia(ymd: string) {
  const d = new Date(ymd + "T12:00:00Z");
  const semana = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"][d.getUTCDay()];
  return `${semana} ${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;
}
// minúsculas e sem acento ("Olá" -> "ola"): NFD separa a letra do acento e o replace remove os acentos
const normal = (t: string) => t.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const numero = (t: string) => { const n = parseInt(t.replace(/\D/g, ""), 10); return Number.isFinite(n) ? n : NaN; };
const erroRpc = (e: any) => String(e?.message ?? "erro desconhecido");

async function salvarSessao(s: Sessao) {
  await sb.from("bot_sessoes").upsert({ ...s, atualizado_em: new Date().toISOString() });
}

async function carregarSessao(telefone: string): Promise<Sessao> {
  const { data } = await sb.from("bot_sessoes").select("*").eq("telefone", telefone).maybeSingle();
  if (!data) return { telefone, estado: "menu", dados: {} };
  const idadeMin = (Date.now() - new Date(data.atualizado_em).getTime()) / 60000;
  if (idadeMin > SESSAO_EXPIRA_MIN) return { telefone, estado: "menu", dados: {} };
  return data;
}

async function meusAgendamentos(clienteId: string, soHoje = false, tz = "America/Fortaleza") {
  let q = sb.from("agendamentos")
    .select("id, inicio, fim, status, barbeiro_id, oferta_antecipar_para, servicos(nome), barbeiros(nome)")
    .eq("cliente_id", clienteId)
    .in("status", ["agendado", "confirmado"])
    .gte("inicio", new Date(Date.now() - 60 * 60000).toISOString())
    .order("inicio");
  // fim do dia de hoje no fuso de Brasília/Fortaleza (UTC-3, sem horário de verão)
  if (soHoje) q = q.lte("inicio", new Date(somarDias(hojeISO(tz), 1) + "T03:00:00Z").toISOString());
  return (await q).data ?? [];
}

// ---------------------------------------------------------------- conversa
async function processar(telefone: string, texto: string) {
  const responder = (t: string) => enviarTexto(telefone, t);
  const c = await cfg();
  const tz = c.fuso as string;

  const { data: perfil } = await sb.from("profiles").select("id, nome, telefone")
    .in("telefone", variantesTelefone(telefone)).maybeSingle<Perfil>();

  if (!perfil) {
    await responder(`Olá! 👋 Aqui é a *${c.nome_barbearia}*.\nNão achei seu cadastro com este número.\n` +
      `Cadastre-se em ${c.link_app} usando este WhatsApp e depois é só mandar *oi* aqui. ✂️`);
    return;
  }

  // MODO GRÁTIS: o cliente acabou de falar com a gente, então a "janela de 24h" da Meta
  // está aberta. Gravamos o horário para o disparador saber que pode mandar WhatsApp
  // sem custo (dentro da faixa grátis) até 24h depois desta mensagem.
  await sb.from("janela_whatsapp").upsert({
    telefone: perfil.telefone,          // como está no cadastro (com o 9)
    wa_id: telefone,                    // como a Meta mandou (às vezes sem o 9)
    ultima_msg_cliente: new Date().toISOString(),
  });

  const s = await carregarSessao(telefone);
  const t = normal(texto);
  const primeiroNome = perfil.nome.split(" ")[0] || "cliente";

  // ---- comandos que funcionam em qualquer momento
  if (t === "adiantar") return adiantar(perfil, responder, tz);
  if (["menu", "oi", "ola", "inicio", "voltar", "0", "bom dia", "boa tarde", "boa noite"].includes(t) ||
      (s.estado === "menu" && isNaN(numero(t)))) {
    await salvarSessao({ telefone, estado: "menu", dados: {} });
    return responder(
      `✂️ *${c.nome_barbearia}*\nOlá, ${primeiroNome}! O que você quer fazer?\n\n` +
      `1️⃣ Meus horários\n2️⃣ Agendar\n3️⃣ Remarcar\n4️⃣ Cancelar\n5️⃣ Vou me atrasar\n6️⃣ Dias livres num horário\n\n` +
      `Digite o número. Para voltar a qualquer momento, digite *menu*.`);
  }

  const n = numero(t);

  switch (s.estado) {
    // ======================================================== MENU
    case "menu": {
      if (n === 1) {
        const ags = await meusAgendamentos(perfil.id, false, tz);
        if (!ags.length) return responder("Você não tem horários marcados. Digite *2* para agendar. 😉");
        return responder("📅 *Seus horários*\n\n" + ags.map((a: any) =>
          `• ${a.servicos.nome} — ${fmt(a.inicio, tz)} com ${a.barbeiros.nome}`).join("\n") +
          `\n\nTolerância de ${c.tolerancia_min} min de atraso.`);
      }
      if (n === 2) return iniciarAgendamento(s, responder);
      if (n === 3 || n === 4) {
        const ags = await meusAgendamentos(perfil.id, false, tz);
        if (!ags.length) return responder("Você não tem horários marcados. Digite *2* para agendar.");
        await salvarSessao({ telefone, estado: n === 3 ? "rm_escolher" : "cn_escolher", dados: { ags: ags.map((a: any) => a.id) } });
        return responder(`Qual horário você quer ${n === 3 ? "remarcar" : "cancelar"}?\n\n` +
          ags.map((a: any, i: number) => `${i + 1} - ${a.servicos.nome} ${fmt(a.inicio, tz)}`).join("\n"));
      }
      if (n === 5) {
        const ags = await meusAgendamentos(perfil.id, true, tz);
        if (!ags.length) return responder("Você não tem horário hoje. 🤔");
        if (ags.length === 1) {
          await salvarSessao({ telefone, estado: "at_minutos", dados: { id: ags[0].id } });
          return responder(`Seu horário é às ${hora(ags[0].inicio, tz)}. Quantos minutos você vai atrasar? (ex: 10)`);
        }
        await salvarSessao({ telefone, estado: "at_escolher", dados: { ags: ags.map((a: any) => a.id) } });
        return responder("Qual horário?\n\n" + ags.map((a: any, i: number) => `${i + 1} - ${hora(a.inicio, tz)} ${a.servicos.nome}`).join("\n"));
      }
      if (n === 6) {
        await salvarSessao({ telefone, estado: "dl_hora", dados: {} });
        return responder("Qual horário você prefere? Ex: *14:00* ou *9h30*");
      }
      return responder("Não entendi 🤔 Digite um número de 1 a 6 ou *menu*.");
    }

    // ======================================================== AGENDAR
    case "ag_servico": {
      const serv = s.dados.servicos?.[n - 1];
      if (!serv) return responder("Opção inválida. Digite o número do serviço.");
      const { data: barbeiros } = await sb.from("barbeiros").select("id, nome").eq("ativo", true).order("nome");
      if ((barbeiros ?? []).length === 1) {
        return escolherDia({ ...s, dados: { ...s.dados, servico: serv, barbeiro: barbeiros![0] } }, responder, tz);
      }
      await salvarSessao({ ...s, estado: "ag_barbeiro", dados: { ...s.dados, servico: serv, barbeiros } });
      return responder("Com qual barbeiro?\n\n" + barbeiros!.map((b, i) => `${i + 1} - ${b.nome}`).join("\n"));
    }
    case "ag_barbeiro": {
      const b = s.dados.barbeiros?.[n - 1];
      if (!b) return responder("Opção inválida. Digite o número do barbeiro.");
      return escolherDia({ ...s, dados: { ...s.dados, barbeiro: b } }, responder, tz);
    }
    case "ag_dia": {
      const dia = s.dados.dias?.[n - 1];
      if (!dia) return responder("Opção inválida. Digite o número do dia.");
      const { data: horas } = await sb.rpc("horarios_livres",
        { p_barbeiro: s.dados.barbeiro.id, p_data: dia, p_duracao: s.dados.duracao });
      const lista = ((horas ?? []) as string[]).slice(0, 20);
      if (!lista.length) return responder("Esse dia acabou de lotar 😕 Escolha outro número de dia.");
      await salvarSessao({ ...s, estado: "ag_hora", dados: { ...s.dados, horas: lista } });
      return responder(`🕐 Horários em ${rotuloDia(dia)}:\n\n` + lista.map((h, i) => `${i + 1} - ${hora(h, tz)}`).join("\n"));
    }
    case "ag_hora": {
      const inicio = s.dados.horas?.[n - 1];
      if (!inicio) return responder("Opção inválida. Digite o número do horário.");
      if (s.dados.modo === "remarcar") {
        const { error } = await sb.rpc("remarcar", { p_id: s.dados.agendamento_id, p_novo_inicio: inicio });
        await salvarSessao({ telefone, estado: "menu", dados: {} });
        return responder(error ? `❌ ${erroRpc(error)}` : `✅ Remarcado para ${fmt(inicio, tz)}!`);
      }
      await salvarSessao({ ...s, estado: "ag_confirma", dados: { ...s.dados, inicio } });
      return responder(`Confirma?\n\n✂️ ${s.dados.servico.nome} — R$ ${Number(s.dados.servico.preco).toFixed(2).replace(".", ",")}\n` +
        `📅 ${fmt(inicio, tz)}\n💈 ${s.dados.barbeiro.nome}\n\nResponda *SIM* ou *NÃO*.`);
    }
    case "ag_confirma": {
      await salvarSessao({ telefone, estado: "menu", dados: {} });
      if (!t.startsWith("s")) return responder("Beleza, não agendei. Digite *menu* quando quiser.");
      const { error } = await sb.rpc("agendar", {
        p_servico: s.dados.servico.id, p_barbeiro: s.dados.barbeiro.id, p_inicio: s.dados.inicio,
        p_cliente: perfil.id, p_origem: "bot",
      });
      return responder(error ? `❌ ${erroRpc(error)}. Digite *2* para tentar outro horário.`
        : `✅ Agendado! Te esperamos ${fmt(s.dados.inicio, tz)}.\nLembrando: tolerância de ${c.tolerancia_min} min. 😉`);
    }

    // ======================================================== REMARCAR
    case "rm_escolher": {
      const id = s.dados.ags?.[n - 1];
      if (!id) return responder("Opção inválida.");
      const { data: a } = await sb.from("agendamentos").select("id, inicio, fim, barbeiro_id, barbeiros(id, nome)").eq("id", id).single();
      const duracao = Math.round((new Date(a!.fim).getTime() - new Date(a!.inicio).getTime()) / 60000);
      return escolherDia({ ...s, dados: { modo: "remarcar", agendamento_id: id, barbeiro: a!.barbeiros, duracao } }, responder, tz);
    }

    // ======================================================== CANCELAR
    case "cn_escolher": {
      const id = s.dados.ags?.[n - 1];
      if (!id) return responder("Opção inválida.");
      await salvarSessao({ ...s, estado: "cn_confirma", dados: { id } });
      return responder("Tem certeza que quer cancelar? Responda *SIM* ou *NÃO*.");
    }
    case "cn_confirma": {
      await salvarSessao({ telefone, estado: "menu", dados: {} });
      if (!t.startsWith("s")) return responder("Ok, mantive seu horário. 👍");
      const { error } = await sb.rpc("cancelar_agendamento", { p_id: s.dados.id, p_motivo: "Cancelado pelo WhatsApp" });
      return responder(error ? `❌ ${erroRpc(error)}` : "Cancelado. Obrigado por avisar! Assim liberamos a vaga pra outro cliente. 🙏");
    }

    // ======================================================== ATRASO
    case "at_escolher": {
      const id = s.dados.ags?.[n - 1];
      if (!id) return responder("Opção inválida.");
      await salvarSessao({ ...s, estado: "at_minutos", dados: { id } });
      return responder("Quantos minutos você vai atrasar? (ex: 10)");
    }
    case "at_minutos": {
      if (isNaN(n)) return responder("Digite só o número de minutos. Ex: 10");
      await salvarSessao({ telefone, estado: "menu", dados: {} });
      const { data, error } = await sb.rpc("avisar_atraso", { p_id: s.dados.id, p_minutos: n });
      return responder(error ? `❌ ${erroRpc(error)}` : `${data} Se passar disso, a vaga vai para o próximo cliente.`);
    }

    // ======================================================== DIAS LIVRES
    case "dl_hora": {
      const m = t.match(/(\d{1,2})\s*[:h]?\s*(\d{2})?/);
      if (!m) return responder("Não entendi o horário. Ex: *14:00*");
      const hh = m[1].padStart(2, "0"), mm = (m[2] ?? "00");
      const [{ data: barbeiros }, { data: servicos }] = await Promise.all([
        sb.from("barbeiros").select("id, nome").eq("ativo", true).order("nome"),
        sb.from("servicos").select("duracao_min").eq("ativo", true).order("ordem").limit(1),
      ]);
      const linhas: string[] = [];
      for (const b of barbeiros ?? []) {
        const { data: dias } = await sb.rpc("dias_livres_no_horario",
          { p_barbeiro: b.id, p_hora: `${hh}:${mm}`, p_duracao: servicos?.[0]?.duracao_min ?? 30, p_dias: c.dias_sugestao });
        const txt = (dias ?? []).slice(0, 8).map((d: any) => rotuloDia(d.dia)).join(", ");
        linhas.push(`💈 ${b.nome}: ${txt || "sem vagas nesse horário"}`);
      }
      await salvarSessao({ telefone, estado: "menu", dados: {} });
      return responder(`📆 Dias com *${hh}:${mm}* livre (próximos ${c.dias_sugestao} dias):\n\n${linhas.join("\n")}\n\nDigite *2* para agendar.`);
    }
  }

  // estado desconhecido -> volta ao menu
  await salvarSessao({ telefone, estado: "menu", dados: {} });
  return responder("Vamos recomeçar. Digite *menu*.");
}

// ---------------------------------------------------------------- passos reaproveitados
async function iniciarAgendamento(s: Sessao, responder: (t: string) => Promise<void>) {
  const { data: servicos } = await sb.from("servicos").select("id, nome, preco, duracao_min").eq("ativo", true).order("ordem");
  await salvarSessao({ ...s, estado: "ag_servico", dados: { servicos } });
  return responder("Qual serviço?\n\n" + (servicos ?? []).map((sv, i) =>
    `${i + 1} - ${sv.nome} — R$ ${Number(sv.preco).toFixed(2).replace(".", ",")}`).join("\n"));
}

async function escolherDia(s: Sessao, responder: (t: string) => Promise<void>, tz: string) {
  const duracao = s.dados.duracao ?? s.dados.servico.duracao_min;
  const hoje = hojeISO(tz);
  const dias: string[] = [];
  const rotulos: string[] = [];
  for (let i = 0; i < 21 && dias.length < 7; i++) {
    const dia = somarDias(hoje, i);
    const { data } = await sb.rpc("horarios_livres", { p_barbeiro: s.dados.barbeiro.id, p_data: dia, p_duracao: duracao });
    if ((data ?? []).length) {
      dias.push(dia);
      rotulos.push(`${dias.length} - ${i === 0 ? "Hoje" : rotuloDia(dia)} (${data!.length} horários)`);
    }
  }
  if (!dias.length) {
    await salvarSessao({ telefone: s.telefone, estado: "menu", dados: {} });
    return responder("Sem horários livres nas próximas 3 semanas 😕 Chama a gente que a gente encaixa!");
  }
  await salvarSessao({ ...s, estado: "ag_dia", dados: { ...s.dados, duracao, dias } });
  return responder("📅 Qual dia?\n\n" + rotulos.join("\n"));
}

async function adiantar(perfil: Perfil, responder: (t: string) => Promise<void>, tz: string) {
  const { data: oferta } = await sb.from("agendamentos").select("id")
    .eq("cliente_id", perfil.id).not("oferta_antecipar_para", "is", null)
    .in("status", ["agendado", "confirmado"]).order("inicio").limit(1).maybeSingle();
  if (!oferta) return responder("Não há oferta de adiantamento ativa pra você agora.");
  const { data, error } = await sb.rpc("antecipar", { p_id: oferta.id });
  return responder(error ? `❌ ${erroRpc(error)}` : `✅ Pronto! Seu novo horário é ${fmt((data as any).inicio, tz)}. Corre que te esperamos! 🏃`);
}
