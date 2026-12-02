// =====================================================================
//  Módulo de WhatsApp — troca de provedor só mudando o secret WHATSAPP_PROVIDER
//    "meta"      -> WhatsApp Cloud API oficial (Meta)
//    "evolution" -> Evolution API (self-hosted, conecta via QR code)
// =====================================================================

export type MensagemRecebida = { telefone: string; texto: string };

const PROVIDER = (Deno.env.get("WHATSAPP_PROVIDER") ?? "meta").toLowerCase();

// ---------- ENVIO ----------------------------------------------------

/**
 * Envia texto livre. Na Meta, texto livre só é entregue se o cliente
 * falou com você nas últimas 24h (respostas do bot sempre se encaixam).
 */
export async function enviarTexto(telefone: string, texto: string): Promise<void> {
  if (PROVIDER === "evolution") return evolutionTexto(telefone, texto);
  return metaEnviar(telefone, { type: "text", text: { body: texto, preview_url: true } });
}

/**
 * Envia mensagem iniciada pela barbearia (avisos de falta, RFV, confirmações).
 * Na Meta isso EXIGE um template aprovado. Crie no Gerenciador do WhatsApp um
 * template de categoria "Utilidade", idioma pt_BR, com corpo:  {{1}}
 * e coloque o nome dele no secret META_TEMPLATE_AVISO.
 * Sem template configurado, tenta texto livre.
 */
export async function enviarAviso(telefone: string, texto: string): Promise<void> {
  const template = Deno.env.get("META_TEMPLATE_AVISO");
  if (PROVIDER !== "meta" || !template) return enviarTexto(telefone, texto);

  // parâmetros de template não aceitam quebra de linha nem muitos espaços seguidos
  const param = texto.replace(/\s*\n+\s*/g, " | ").replace(/\s{4,}/g, " ").slice(0, 1000);
  return metaEnviar(telefone, {
    type: "template",
    template: {
      name: template,
      language: { code: Deno.env.get("META_TEMPLATE_IDIOMA") ?? "pt_BR" },
      components: [{ type: "body", parameters: [{ type: "text", text: param }] }],
    },
  });
}

async function metaEnviar(telefone: string, payload: Record<string, unknown>) {
  try {
    await metaPost(telefone, payload);
  } catch (e) {
    // NÚMEROS BRASILEIROS: a Meta às vezes conhece o celular SEM o 9 extra (558588881111)
    // e às vezes COM o 9 (5585988881111). Se ela recusar um formato, tentamos o outro.
    // Ex.: no número de teste, a lista de destinatários guarda com o 9, mas o webhook
    // informa sem o 9 — responder para o formato errado dá "not in allowed list".
    const outro = variantesTelefone(telefone).find((v) => v !== telefone.replace(/\D/g, ""));
    if (!outro || !String(e).includes("Meta 400")) throw e;
    await metaPost(outro, payload);
  }
}

async function metaPost(telefone: string, payload: Record<string, unknown>) {
  const phoneId = Deno.env.get("META_PHONE_NUMBER_ID");
  const token = Deno.env.get("META_TOKEN");
  if (!phoneId || !token) throw new Error("Configure META_PHONE_NUMBER_ID e META_TOKEN");

  // A Meta desliga versões antigas da API com o tempo. A versão fica num secret
  // (META_API_VERSION) para trocar sem mexer no código; padrão: a do painel da Meta.
  const versao = Deno.env.get("META_API_VERSION") ?? "v25.0";
  const resp = await fetch(`https://graph.facebook.com/${versao}/${phoneId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to: telefone, ...payload }),
  });
  if (!resp.ok) throw new Error(`Meta ${resp.status}: ${await resp.text()}`);
}

async function evolutionTexto(telefone: string, texto: string) {
  const url = Deno.env.get("EVOLUTION_URL");          // ex.: https://evo.seudominio.com
  const instancia = Deno.env.get("EVOLUTION_INSTANCE");
  const apikey = Deno.env.get("EVOLUTION_API_KEY");
  if (!url || !instancia || !apikey) throw new Error("Configure EVOLUTION_URL, EVOLUTION_INSTANCE e EVOLUTION_API_KEY");

  const resp = await fetch(`${url.replace(/\/$/, "")}/message/sendText/${instancia}`, {
    method: "POST",
    headers: { apikey, "Content-Type": "application/json" },
    body: JSON.stringify({ number: telefone, text: texto }),
  });
  if (!resp.ok) throw new Error(`Evolution ${resp.status}: ${await resp.text()}`);
}

// ---------- RECEBIMENTO (webhook) -----------------------------------

/** Converte o corpo do webhook (Meta ou Evolution) numa lista simples de mensagens */
export function lerMensagens(body: any): MensagemRecebida[] {
  const saida: MensagemRecebida[] = [];

  // Formato Meta
  for (const entry of body?.entry ?? []) {
    for (const change of entry?.changes ?? []) {
      for (const m of change?.value?.messages ?? []) {
        const texto = m?.text?.body ?? m?.button?.text ?? m?.interactive?.button_reply?.title ??
          m?.interactive?.list_reply?.title ?? "";
        if (m?.from && texto) saida.push({ telefone: String(m.from), texto: String(texto) });
      }
    }
  }

  // Formato Evolution (evento messages.upsert)
  if (body?.event && String(body.event).toLowerCase().includes("messages.upsert")) {
    const itens = Array.isArray(body.data) ? body.data : [body.data];
    for (const d of itens) {
      if (!d || d?.key?.fromMe) continue;                          // ignora o que nós mesmos enviamos
      const jid: string = d?.key?.remoteJid ?? "";
      if (!jid.endsWith("@s.whatsapp.net")) continue;              // ignora grupos
      const texto = d?.message?.conversation ?? d?.message?.extendedTextMessage?.text ?? "";
      if (texto) saida.push({ telefone: jid.split("@")[0], texto: String(texto) });
    }
  }
  return saida;
}

/**
 * Avisos de STATUS da Meta (sent, delivered, read, failed). Quando uma mensagem
 * nossa não é entregue, é por aqui que a Meta conta o motivo (código + descrição).
 */
export function lerFalhasDeEntrega(body: any): { para: string; erros: unknown }[] {
  const falhas: { para: string; erros: unknown }[] = [];
  for (const entry of body?.entry ?? []) {
    for (const change of entry?.changes ?? []) {
      for (const st of change?.value?.statuses ?? []) {
        if (st?.status === "failed") falhas.push({ para: String(st.recipient_id), erros: st.errors });
      }
    }
  }
  return falhas;
}

/** Valida a assinatura X-Hub-Signature-256 da Meta (se META_APP_SECRET estiver configurado) */
export async function assinaturaMetaValida(req: Request, corpo: string): Promise<boolean> {
  const segredo = Deno.env.get("META_APP_SECRET");
  if (!segredo) return true;
  const assinatura = req.headers.get("x-hub-signature-256") ?? "";
  const chave = await crypto.subtle.importKey("raw", new TextEncoder().encode(segredo),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", chave, new TextEncoder().encode(corpo));
  const hex = [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return assinatura === `sha256=${hex}`;
}

/**
 * No Brasil a Meta às vezes manda o número SEM o 9 extra (558588881111).
 * Devolve as duas variantes para achar o cliente no banco.
 */
export function variantesTelefone(tel: string): string[] {
  const d = tel.replace(/\D/g, "");
  const v = new Set([d]);
  if (d.startsWith("55") && d.length === 12) v.add(d.slice(0, 4) + "9" + d.slice(4));   // sem 9 -> com 9
  if (d.startsWith("55") && d.length === 13 && d[4] === "9") v.add(d.slice(0, 4) + d.slice(5)); // com 9 -> sem 9
  return [...v];
}
