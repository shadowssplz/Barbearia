// =====================================================================
//  instagram-feed — copia as últimas postagens do Instagram para o banco.
//
//  Por que copiar em vez de o site buscar direto no Instagram?
//    • o token do Instagram é secreto: não pode ir para o site/app;
//    • o Instagram limita quantas consultas cada conta faz por hora;
//    • lendo do banco, a home abre rápido e funciona mesmo se o Instagram cair.
//
//  Quem chama:
//    • o pg_cron, de hora em hora (ver agendamentos_automaticos.sql);
//    • o admin, no botão "Atualizar postagens" em Ajustes.
//  Qualquer chamada a menos de 10 minutos da última sincronização só devolve o que já existe,
//  então não tem problema a função ser pública.
//
//  API usada: Instagram API com login do Instagram (conta profissional: comercial ou criador).
//    https://graph.instagram.com/<versão>/me/media
// =====================================================================
import { createClient } from "npm:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const VERSAO = Deno.env.get("INSTAGRAM_API_VERSION") ?? "v25.0";
const INTERVALO_MIN = 10;       // não sincroniza de novo antes disso
const RENOVAR_APOS_DIAS = 30;   // o token vale 60 dias; renovamos na metade do caminho

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

type Midia = {
  id: string; caption?: string; media_type: string; media_url?: string;
  thumbnail_url?: string; permalink: string; timestamp: string;
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const responder = (corpo: unknown, status = 200) => Response.json(corpo, { status, headers: CORS });

  // 1. Token guardado no banco (o admin cola em Ajustes)
  const { data: integ } = await sb.from("integracoes").select("*").eq("nome", "instagram").maybeSingle();
  if (!integ?.token) return responder({ ok: false, motivo: "Token do Instagram não configurado" });

  // 2. Evita consultar o Instagram toda hora
  const minutosDesdeSync = integ.ultimo_sync ? (Date.now() - new Date(integ.ultimo_sync).getTime()) / 60000 : Infinity;
  const forcar = new URL(req.url).searchParams.get("forcar") === "1";
  if (minutosDesdeSync < INTERVALO_MIN && !forcar) return responder({ ok: true, motivo: "Sincronizado há pouco" });

  try {
    let token: string = integ.token;

    // 3. Renova o token antes de vencer (cada renovação dá mais 60 dias)
    const diasToken = integ.token_atualizado_em ? (Date.now() - new Date(integ.token_atualizado_em).getTime()) / 86400000 : 0;
    if (diasToken > RENOVAR_APOS_DIAS) {
      const r = await fetch(`https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${token}`);
      const j = await r.json();
      if (r.ok && j.access_token) {
        token = j.access_token;
        await sb.from("integracoes").update({ token, token_atualizado_em: new Date().toISOString() }).eq("nome", "instagram");
      }
    }

    // 4. Busca as últimas 12 postagens
    const campos = "id,caption,media_type,media_url,thumbnail_url,permalink,timestamp";
    const resp = await fetch(`https://graph.instagram.com/${VERSAO}/me/media?fields=${campos}&limit=12&access_token=${token}`);
    const corpo = await resp.json();
    if (!resp.ok) throw new Error(corpo?.error?.message ?? `Instagram ${resp.status}`);

    const posts = ((corpo.data ?? []) as Midia[])
      // vídeo/Reels usa a capa (thumbnail); foto e carrossel usam media_url (1ª foto)
      .map((m) => ({
        id: m.id,
        legenda: m.caption?.slice(0, 500) ?? null,
        tipo: m.media_type,
        imagem_url: m.media_type === "VIDEO" ? m.thumbnail_url : m.media_url,
        link: m.permalink,
        publicado_em: m.timestamp,
        atualizado_em: new Date().toISOString(),
      }))
      .filter((p) => !!p.imagem_url);

    // 5. Grava as novas e apaga as que saíram das 12 últimas
    //    (os links das imagens do Instagram expiram, por isso atualizamos sempre)
    if (posts.length) {
      await sb.from("instagram_posts").upsert(posts);
      await sb.from("instagram_posts").delete().not("id", "in", `(${posts.map((p) => `"${p.id}"`).join(",")})`);
    }
    await sb.from("integracoes").update({ ultimo_sync: new Date().toISOString(), ultimo_erro: null }).eq("nome", "instagram");
    return responder({ ok: true, posts: posts.length });
  } catch (e) {
    // guarda o erro para o admin ver em Ajustes (ex.: token vencido)
    await sb.from("integracoes").update({ ultimo_erro: String(e).slice(0, 300) }).eq("nome", "instagram");
    console.error("instagram-feed", e);
    return responder({ ok: false, motivo: String(e) }, 502);
  }
});
