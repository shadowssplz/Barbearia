// =====================================================================
//  whatsapp-dispatch — o "carteiro" do sistema.
//
//  O banco NUNCA fala direto com o WhatsApp nem com o celular. Ele só deixa
//  recados em duas filas (padrão "outbox"):
//    • fila_whatsapp ....... mensagens de WhatsApp
//    • notificacoes ........ avisos do app (cada um também vira notificação push)
//
//  Esta função esvazia as duas filas. Quem chama:
//    • o pg_cron, a cada minuto (com o header x-cron-secret)
//    • o painel do admin, logo depois de uma ação (com o login de admin)
//
//  Modo grátis: a decisão de "mandar ou não pelo WhatsApp" é do banco
//  (função pegar_lote_whatsapp). Aqui só enviamos o que ele liberar.
// =====================================================================
import { createClient } from "npm:@supabase/supabase-js@2";
import { enviarAviso, enviarTexto } from "../_shared/whatsapp.ts";

// Cliente com a chave service_role: passa por cima do RLS (só existe no servidor, nunca no app)
const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

// Cabeçalhos para o navegador (site do admin) poder chamar esta função
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });

  // Segurança: só o pg_cron (segredo) ou um admin logado podem disparar envios
  const segredoOk = req.headers.get("x-cron-secret") === Deno.env.get("CRON_SECRET");
  if (!segredoOk && !(await ehAdmin(req))) {
    return new Response("não autorizado", { status: 401, headers: CORS });
  }

  // As duas filas são independentes: se uma falhar, a outra continua
  const [whats, push] = await Promise.all([enviarWhatsApp(), enviarPush()]);
  return Response.json({ whatsapp: whats, push }, { headers: CORS });
});

// ---------------------------------------------------------------------
// WhatsApp
// ---------------------------------------------------------------------
async function enviarWhatsApp() {
  // O banco devolve só o que pode ser enviado e já marca como 'enviando'
  // (FOR UPDATE SKIP LOCKED: duas execuções ao mesmo tempo nunca pegam a mesma mensagem)
  const { data: lote, error } = await supabase.rpc("pegar_lote_whatsapp", { p_limite: 30 });
  if (error) return { erro: error.message };

  if (!lote?.length) return { enviados: 0, falhas: 0 };

  // Modo grátis: tudo que chegou aqui está dentro da janela de 24h, então vai como
  // TEXTO SIMPLES (mensagem de serviço, coberta pela faixa grátis).
  // Modo pago: vai como TEMPLATE (único jeito de falar com quem está fora da janela).
  const { data: cfg } = await supabase.from("config").select("whatsapp_modo").eq("id", 1).single();
  const modoPago = cfg?.whatsapp_modo === "pago";

  // A Meta às vezes identifica o cliente sem o 9 extra (wa_id). Se o bot já conversou
  // com ele, usamos exatamente o número que a Meta usou, para garantir a entrega.
  const { data: janelas } = await supabase.from("janela_whatsapp")
    .select("telefone, wa_id").in("telefone", lote.map((m: { telefone: string }) => m.telefone));
  const waId = new Map((janelas ?? []).map((j) => [j.telefone, j.wa_id ?? j.telefone]));

  let enviados = 0, falhas = 0;
  for (const msg of lote) {
    try {
      const destino = waId.get(msg.telefone) ?? msg.telefone;
      if (modoPago) await enviarAviso(destino, msg.mensagem);
      else await enviarTexto(destino, msg.mensagem);
      await supabase.from("fila_whatsapp")
        .update({ status: "enviado", enviado_em: new Date().toISOString(), erro: null }).eq("id", msg.id);
      enviados++;
    } catch (e) {
      // 'erro' volta para a fila e é tentado de novo até 3 vezes
      await supabase.from("fila_whatsapp").update({ status: "erro", erro: String(e).slice(0, 500) }).eq("id", msg.id);
      falhas++;
    }
    await new Promise((r) => setTimeout(r, 300)); // ritmo leve, sem rajadas
  }
  return { enviados, falhas };
}

// ---------------------------------------------------------------------
// Notificação push (grátis, pelo serviço de push do Expo)
// Documentação: https://docs.expo.dev/push-notifications/sending-notifications/
// ---------------------------------------------------------------------
type ItemPush = { id: string; push_token: string; titulo: string; mensagem: string; dados: Record<string, unknown> };

async function enviarPush() {
  const { data, error } = await supabase.rpc("pegar_lote_push", { p_limite: 100 });
  if (error) return { erro: error.message };
  const lote = (data ?? []) as ItemPush[];
  if (!lote.length) return { enviados: 0, falhas: 0 };

  // Uma única chamada envia até 100 notificações
  const mensagens = lote.map((n) => ({
    to: n.push_token,
    title: n.titulo,
    body: n.mensagem,
    sound: "default",
    channelId: "avisos",                         // canal criado pelo app no Android
    data: { ...n.dados, notificacao_id: n.id },  // o app usa isso para abrir a tela certa ao tocar
  }));

  const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json" };
  const tokenExpo = Deno.env.get("EXPO_ACCESS_TOKEN"); // opcional (só se ativar "push security" no Expo)
  if (tokenExpo) headers.Authorization = `Bearer ${tokenExpo}`;

  let enviados = 0, falhas = 0;
  try {
    const resp = await fetch("https://exp.host/--/api/v2/push/send", {
      method: "POST", headers, body: JSON.stringify(mensagens),
    });
    const corpo = await resp.json();
    // A resposta vem na MESMA ORDEM das mensagens enviadas: um "ticket" para cada
    const tickets: { status: string; details?: { error?: string } }[] = corpo?.data ?? [];

    for (let i = 0; i < lote.length; i++) {
      const t = tickets[i];
      if (t?.status === "ok") {
        await supabase.from("notificacoes").update({ push_status: "enviado" }).eq("id", lote[i].id);
        enviados++;
      } else {
        await supabase.from("notificacoes").update({ push_status: "erro" }).eq("id", lote[i].id);
        // App desinstalado / permissão retirada: apaga o token para não tentar de novo
        if (t?.details?.error === "DeviceNotRegistered") {
          await supabase.from("profiles").update({ push_token: null }).eq("push_token", lote[i].push_token);
        }
        falhas++;
      }
    }
  } catch (e) {
    // Expo fora do ar: devolve tudo para 'pendente' e tenta no próximo minuto
    await supabase.from("notificacoes").update({ push_status: "pendente" }).in("id", lote.map((n) => n.id));
    return { erro: String(e) };
  }
  return { enviados, falhas };
}

// ---------------------------------------------------------------------
// Confere se quem chamou é um admin logado (chamada vinda do app/site)
// ---------------------------------------------------------------------
async function ehAdmin(req: Request): Promise<boolean> {
  const jwt = req.headers.get("authorization")?.replace("Bearer ", "");
  if (!jwt) return false;
  const { data } = await supabase.auth.getUser(jwt);
  if (!data.user) return false;
  const { data: p } = await supabase.from("profiles").select("role").eq("id", data.user.id).single();
  return p?.role === "admin";
}
