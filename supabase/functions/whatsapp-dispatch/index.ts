// =====================================================================
//  whatsapp-dispatch — envia o que estiver na tabela fila_whatsapp.
//  Chamado a cada minuto pelo pg_cron (ver agendamentos_automaticos.sql)
//  ou manualmente pelo painel admin. Protegido pelo header x-cron-secret.
// =====================================================================
import { createClient } from "npm:@supabase/supabase-js@2";
import { enviarAviso } from "../_shared/whatsapp.ts";

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS }); // chamada pelo site (navegador)
  // Aceita: pg_cron (x-cron-secret) ou um admin logado no app (JWT de admin)
  const segredoOk = req.headers.get("x-cron-secret") === Deno.env.get("CRON_SECRET");
  if (!segredoOk && !(await ehAdmin(req))) {
    return new Response("não autorizado", { status: 401, headers: CORS });
  }

  const { data: lote, error } = await supabase.rpc("pegar_lote_whatsapp", { p_limite: 30 });
  if (error) return Response.json({ erro: error.message }, { status: 500, headers: CORS });

  let enviados = 0, falhas = 0;
  for (const msg of lote ?? []) {
    try {
      await enviarAviso(msg.telefone, msg.mensagem);
      await supabase.from("fila_whatsapp")
        .update({ status: "enviado", enviado_em: new Date().toISOString(), erro: null }).eq("id", msg.id);
      enviados++;
    } catch (e) {
      await supabase.from("fila_whatsapp").update({ status: "erro", erro: String(e).slice(0, 500) }).eq("id", msg.id);
      falhas++;
    }
    await new Promise((r) => setTimeout(r, 300)); // ritmo leve para não ser bloqueado
  }
  return Response.json({ enviados, falhas }, { headers: CORS });
});

async function ehAdmin(req: Request): Promise<boolean> {
  const jwt = req.headers.get("authorization")?.replace("Bearer ", "");
  if (!jwt) return false;
  const { data } = await supabase.auth.getUser(jwt);
  if (!data.user) return false;
  const { data: p } = await supabase.from("profiles").select("role").eq("id", data.user.id).single();
  return p?.role === "admin";
}
