// =====================================================================
//  Painel do site (aparece em Ajustes, só para o admin):
//   • Fotos do topo: enviar, mudar a ordem e apagar
//   • Instagram: colar o token, ver se está funcionando e atualizar as postagens
// =====================================================================
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Image, Text, View } from "react-native";
import { apagarFoto, escolherEEnviarFoto, Foto, trocarOrdem } from "@/lib/fotos";
import { dataHora } from "@/lib/formato";
import { msgErro, supabase } from "@/lib/supabase";
import { cores, fontes } from "@/lib/tema";
import { avisar, Botao, Campo, Cartao, confirmar, Secao } from "./ui";

type StatusInstagram = { tem_token: boolean; ultimo_sync: string | null; ultimo_erro: string | null; posts: number };

export function PainelSite() {
  const [fotos, setFotos] = useState<Foto[]>([]);
  const [enviando, setEnviando] = useState(false);
  const [status, setStatus] = useState<StatusInstagram | null>(null);
  const [token, setToken] = useState("");
  const [sincronizando, setSincronizando] = useState(false);

  const carregar = useCallback(async () => {
    const [f, s] = await Promise.all([
      supabase.from("fotos_vitrine").select("*").order("ordem"),
      supabase.rpc("status_instagram"),
    ]);
    setFotos((f.data as Foto[]) ?? []);
    setStatus(((s.data as StatusInstagram[]) ?? [])[0] ?? null);
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  // ---------------- fotos
  async function adicionar() {
    setEnviando(true);
    try {
      const ultima = fotos.reduce((m, f) => Math.max(m, f.ordem), 0);
      if (await escolherEEnviarFoto(ultima + 1)) await carregar();
    } catch (e) {
      avisar("Não foi possível enviar a foto", msgErro(e));
    }
    setEnviando(false);
  }

  async function remover(f: Foto) {
    if (!(await confirmar("Apagar esta foto?", "Ela sai do topo do site e do app.", { sim: "Apagar", nao: "Voltar", perigo: true }))) return;
    try { await apagarFoto(f); await carregar(); } catch (e) { avisar("Erro", msgErro(e)); }
  }

  async function mover(i: number, direcao: -1 | 1) {
    const j = i + direcao;
    if (j < 0 || j >= fotos.length) return;
    await trocarOrdem(fotos[i], fotos[j]);
    carregar();
  }

  // ---------------- instagram
  async function salvarToken() {
    if (token.trim().length < 20) return avisar("Token inválido", "Cole o token inteiro gerado no painel da Meta.");
    const { error } = await supabase.rpc("salvar_token_instagram", { p_token: token.trim() });
    if (error) return avisar("Erro", msgErro(error));
    setToken("");
    await sincronizar();
  }

  async function sincronizar() {
    setSincronizando(true);
    // ?forcar=1 ignora o intervalo mínimo de 10 minutos
    const { data, error } = await supabase.functions.invoke("instagram-feed?forcar=1");
    setSincronizando(false);
    await carregar();
    if (error || !data?.ok) avisar("Não foi possível atualizar", data?.motivo ?? msgErro(error));
    else avisar("Postagens atualizadas", `${data.posts ?? 0} postagens do Instagram na home.`);
  }

  return (
    <>
      <Secao titulo="Fotos do topo">
        <Cartao>
          <Text style={[fontes.legenda, { marginBottom: 12 }]}>
            Passam sozinhas no topo da home, na ordem abaixo. A segunda foto também aparece em "Quem somos".
            Use fotos deitadas (formato de tela de TV).
          </Text>

          {fotos.length === 0 && <Text style={[fontes.corpo, { marginBottom: 12 }]}>Nenhuma foto ainda. Sem fotos, o topo fica preto com o poste.</Text>}

          {fotos.map((f, i) => (
            <View key={f.id} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8, borderBottomWidth: 1, borderColor: cores.borda }}>
              <Image source={{ uri: f.url }} style={{ width: 96, height: 54, borderRadius: 4, backgroundColor: cores.cartaoClaro }} />
              <Text style={[fontes.corpo, { flex: 1 }]}>Foto {i + 1}</Text>
              <Botao titulo="▲" variante="texto" pequeno onPress={() => mover(i, -1)} desabilitado={i === 0} />
              <Botao titulo="▼" variante="texto" pequeno onPress={() => mover(i, 1)} desabilitado={i === fotos.length - 1} />
              <Botao titulo="Apagar" variante="perigo" pequeno onPress={() => remover(f)} />
            </View>
          ))}

          <Botao titulo="Adicionar foto" icone="image-outline" variante="contorno" onPress={adicionar}
            carregando={enviando} style={{ marginTop: 14, alignSelf: "flex-start" }} />
        </Cartao>
      </Secao>

      <Secao titulo="Instagram na home">
        <Cartao>
          {status === null ? <ActivityIndicator color={cores.dourado} /> : (
            <Text style={[fontes.corpo, { marginBottom: 12 }]}>
              {!status.tem_token ? "Ainda não conectado. Cole o token abaixo."
                : status.ultimo_erro ? `⚠️ Erro na última atualização: ${status.ultimo_erro}`
                : `✅ Conectado. ${status.posts} postagens na home` +
                  (status.ultimo_sync ? `, atualizadas ${dataHora(status.ultimo_sync)}.` : ".")}
            </Text>
          )}
          <Campo rotulo="Token de acesso do Instagram" value={token} onChangeText={setToken}
            placeholder="Cole aqui o token (começa com IG...)" autoCapitalize="none" secureTextEntry />
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
            <Botao titulo="Salvar token" pequeno onPress={salvarToken} desabilitado={!token} />
            {status?.tem_token && <Botao titulo="Atualizar postagens agora" variante="contorno" pequeno onPress={sincronizar} carregando={sincronizando} />}
          </View>
          <Text style={[fontes.legenda, { marginTop: 12 }]}>
            O token fica guardado só no servidor e é renovado sozinho a cada 30 dias. As postagens atualizam de hora em hora.
          </Text>
        </Cartao>
      </Secao>
    </>
  );
}
