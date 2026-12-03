// RFV: Recência (há quantos dias veio), Frequência (quantas vezes) e Valor (quanto gastou).
// Cada cliente ganha nota 1-5 em cada eixo e cai num segmento. Daqui o admin dispara a campanha no WhatsApp.
//
// Dois modos (coluna config.rfv_modo):
//  - simples  : só 4 segmentos com regras fixas (bom com poucos clientes). Os outros 5 aparecem
//               em cinza, com cadeado, até o admin desbloquear.
//  - completo : os 9 segmentos por notas 1-5 (bom quando já há bastante cliente e histórico).
import { useFocusEffect } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { Ionicons } from "@expo/vector-icons";
import { Linking, Text, View } from "react-native";
import { avisar, Botao, Campo, Cartao, Chip, confirmar, estilos, Secao, Tela, Vazio } from "@/components/ui";
import { dinheiro, diaNoFuso } from "@/lib/formato";
import { Config, msgErro, supabase } from "@/lib/supabase";
import { cores, fontes } from "@/lib/tema";

type LinhaRFV = {
  cliente_id: string; nome: string; telefone: string | null; recencia_dias: number;
  frequencia: number; valor: number; r: number; f: number; v: number; segmento: string;
};
type MsgSegmento = { segmento: string; mensagem: string; ativo: boolean };

// Os 4 segmentos do modo simples, na ordem em que aparecem
const SIMPLES = ["Leais", "Novos", "Não pode perder", "Em risco"];
// Explicação deles no modo simples (regras fixas; {d} = dias de cliente ativo)
const DICA_SIMPLES: Record<string, string> = {
  "Leais": "2 ou mais visitas e voltou nos últimos {d} dias",
  "Novos": "Primeira visita, nos últimos {d} dias",
  "Não pode perder": "Vinha bastante (3+ vezes) e sumiu há mais de {d} dias",
  "Em risco": "Não aparece há mais de {d} dias",
};

// ordem e explicação de cada segmento (modo completo)
const SEGMENTOS: Record<string, { cor: string; dica: string }> = {
  "Campeões": { cor: "#D4AF37", dica: "Vêm sempre, recentemente e gastam bem" },
  "Leais": { cor: "#E8C766", dica: "Frequentes, base fiel" },
  "Promissores": { cor: "#3FB950", dica: "Vieram há pouco, podem virar fiéis" },
  "Novos": { cor: "#58A6FF", dica: "Primeira visita recente" },
  "Precisam de atenção": { cor: "#A3A3A3", dica: "Na média, merecem um empurrão" },
  "Não pode perder": { cor: "#F0883E", dica: "Eram muito frequentes e sumiram" },
  "Em risco": { cor: "#F0B429", dica: "Frequentes que estão se afastando" },
  "Hibernando": { cor: "#8B949E", dica: "Pouco frequentes e sumidos" },
  "Perdidos": { cor: "#E5484D", dica: "Há muito tempo sem vir" },
};

export default function RFV() {
  const [dados, setDados] = useState<LinhaRFV[]>([]);
  const [mensagens, setMensagens] = useState<MsgSegmento[]>([]);
  const [filtro, setFiltro] = useState<string | null>(null);
  const [selecionados, setSelecionados] = useState<string[]>([]);
  const [editando, setEditando] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [atualizando, setAtualizando] = useState(false);
  const [config, setConfig] = useState<Config | null>(null);
  // último envio de campanha por cliente (para mostrar "enviado há X dias")
  const [ultimoEnvio, setUltimoEnvio] = useState<Record<string, string>>({});

  const carregar = useCallback(async () => {
    setAtualizando(true);
    const [r, m, c, e] = await Promise.all([
      supabase.rpc("rfv"),
      supabase.from("rfv_mensagens").select("*"),
      supabase.from("config").select("*").eq("id", 1).single(),
      supabase.from("rfv_envios").select("cliente_id, enviado_em").order("enviado_em", { ascending: false }).limit(1000),
    ]);
    if (r.error) avisar("Erro", msgErro(r.error));
    setDados((r.data as LinhaRFV[]) ?? []);
    setMensagens((m.data as MsgSegmento[]) ?? []);
    setConfig(c.data as Config);
    // a lista vem do mais novo para o mais antigo: o primeiro de cada cliente é o último envio
    const mapa: Record<string, string> = {};
    for (const x of (e.data ?? []) as { cliente_id: string; enviado_em: string }[]) mapa[x.cliente_id] ??= x.enviado_em;
    setUltimoEnvio(mapa);
    setAtualizando(false);
  }, []);

  const modoPago = config?.whatsapp_modo === "pago";
  const simples = (config?.rfv_modo ?? "simples") === "simples";
  const bloqueado = (seg: string) => simples && !SIMPLES.includes(seg);
  // no simples: primeiro os 4 ativos, depois os bloqueados; no completo: ordem normal
  const ordem = simples
    ? [...SIMPLES, ...Object.keys(SEGMENTOS).filter((x) => !SIMPLES.includes(x))]
    : Object.keys(SEGMENTOS);

  // Troca entre simples e completo (salva na config; o banco recalcula na hora)
  async function trocarModo() {
    const indo = simples ? "completo" : "simples";
    const ok = await confirmar(
      simples ? "Desbloquear os 9 segmentos?" : "Voltar para o RFV simples?",
      simples
        ? "Os clientes passam a ser separados por notas de 1 a 5, comparando uns com os outros. Funciona melhor com bastante cliente e alguns meses de histórico. Dá para voltar quando quiser."
        : "Os clientes voltam a ser separados em só 4 grupos (Leais, Novos, Não pode perder e Em risco).",
      { sim: simples ? "Desbloquear" : "Voltar ao simples", nao: "Cancelar" });
    if (!ok) return;
    const { error } = await supabase.from("config").update({ rfv_modo: indo }).eq("id", 1);
    if (error) return avisar("Erro", msgErro(error));
    setSelecionados([]); setFiltro(null);
    carregar();
  }

  // Monta o texto do segmento trocando {nome} e {link}
  function textoPara(d: LinhaRFV) {
    const modelo = mensagens.find((m) => m.segmento === d.segmento)?.mensagem ?? "Oi {nome}! Bora agendar seu próximo horário? {link}";
    return modelo.replace(/\{nome\}/g, d.nome.split(" ")[0]).replace(/\{link\}/g, config?.link_app ?? "");
  }

  // ENVIO ASSISTIDO (grátis e sem risco): abre o WhatsApp da barbearia com a mensagem
  // já escrita para esse cliente. O barbeiro só aperta "enviar". Como sai do WhatsApp
  // normal, para um cliente por vez, não tem custo nem cara de disparo em massa.
  async function enviarAssistido(d: LinhaRFV) {
    if (!d.telefone) return avisar("Cliente sem WhatsApp cadastrado");
    await Linking.openURL(`https://wa.me/${d.telefone}?text=${encodeURIComponent(textoPara(d))}`);
    // registra para a campanha automática não repetir e para mostrar "enviado hoje"
    await supabase.rpc("registrar_envio_rfv", { p_cliente: d.cliente_id, p_segmento: d.segmento });
    setUltimoEnvio((u) => ({ ...u, [d.cliente_id]: new Date().toISOString() }));
  }

  // "hoje", "há 3 dias"...
  function haQuanto(iso?: string) {
    if (!iso) return null;
    const dias = Math.round((+new Date(diaNoFuso(new Date())) - +new Date(diaNoFuso(new Date(iso)))) / 86400000);
    return dias <= 0 ? "enviado hoje" : `enviado há ${dias} dia${dias > 1 ? "s" : ""}`;
  }
  useFocusEffect(useCallback(() => { carregar(); }, [carregar]));

  const contagem = useMemo(() => {
    const c: Record<string, { qtd: number; valor: number }> = {};
    for (const d of dados) {
      c[d.segmento] ??= { qtd: 0, valor: 0 };
      c[d.segmento].qtd++; c[d.segmento].valor += Number(d.valor);
    }
    return c;
  }, [dados]);

  const visiveis = filtro ? dados.filter((d) => d.segmento === filtro) : dados;
  const alternar = (s: string) => setSelecionados((l) => (l.includes(s) ? l.filter((x) => x !== s) : [...l, s]));

  async function enviarCampanha() {
    if (!selecionados.length) return avisar("Escolha ao menos um segmento");
    const total = selecionados.reduce((s, seg) => s + (contagem[seg]?.qtd ?? 0), 0);
    if (!(await confirmar(modoPago ? "Enviar campanha no WhatsApp?" : "Enviar campanha como notificação?",
      `Segmentos: ${selecionados.join(", ")} (até ${total} clientes). Quem já recebeu recentemente ou já tem horário marcado é pulado.` +
      (modoPago ? "" : "\n\nModo grátis: chega como notificação no celular e na aba Avisos. Para WhatsApp, use o botão de cada cliente na lista.")))) return;
    setEnviando(true);
    const { data, error } = await supabase.rpc("enfileirar_campanha_rfv", { p_segmentos: selecionados });
    if (!error) await supabase.functions.invoke("whatsapp-dispatch").catch(() => {});
    setEnviando(false);
    avisar(error ? "Erro" : "Campanha enviada 🚀",
      error ? msgErro(error) : `${data} cliente(s) ${modoPago ? "na fila do WhatsApp" : "notificados no app"}.`);
  }

  async function salvarMensagem(m: MsgSegmento) {
    const { error } = await supabase.from("rfv_mensagens").upsert(m);
    if (error) return avisar("Erro", msgErro(error));
    setEditando(null);
    avisar("Mensagem salva");
  }

  return (
    <Tela titulo="RFV" subtitulo="Recência · Frequência · Valor" aoAtualizar={carregar} atualizando={atualizando}>
      {/* resumo por segmento: toque para filtrar, marque para a campanha */}
      <View style={[estilos.grade, { gap: 10, marginTop: 6 }]}>
        {ordem.map((seg) => {
          const info = SEGMENTOS[seg];
          const c = contagem[seg];
          const marcado = selecionados.includes(seg);
          // segmento bloqueado: cartão cinza com cadeado, sem ações
          if (bloqueado(seg)) return (
            <Cartao key={seg} style={{ flexGrow: 1, flexBasis: 200, marginBottom: 0, borderLeftWidth: 4, borderLeftColor: cores.borda, opacity: 0.45 }}>
              <View style={estilos.linha}>
                <Text style={[fontes.corpo, { fontWeight: "700", flex: 1, color: cores.textoSuave }]}>{seg}</Text>
                <Ionicons name="lock-closed" size={16} color={cores.textoSuave} />
              </View>
              <Text style={fontes.legenda}>{info.dica}</Text>
              <Text style={[fontes.legenda, { marginTop: 8 }]}>Libera com mais clientes e histórico</Text>
            </Cartao>
          );
          const dica = simples ? DICA_SIMPLES[seg].replace("{d}", String(config?.rfv_dias_ativo ?? 45)) : info.dica;
          return (
            <Cartao key={seg} destaque={filtro === seg} style={{ flexGrow: 1, flexBasis: 200, marginBottom: 0, borderLeftWidth: 4, borderLeftColor: info.cor }}>
              <Text style={[fontes.corpo, { fontWeight: "700" }]}>{seg}</Text>
              <Text style={fontes.legenda}>{dica}</Text>
              <Text style={{ color: info.cor, fontSize: 22, fontWeight: "800", marginTop: 6 }}>{c?.qtd ?? 0}</Text>
              <Text style={fontes.legenda}>{dinheiro(c?.valor ?? 0)}</Text>
              <View style={[estilos.grade, { marginTop: 8 }]}>
                <Chip texto={filtro === seg ? "Ver todos" : "Ver"} onPress={() => setFiltro(filtro === seg ? null : seg)} />
                <Chip texto={marcado ? "✓ Na campanha" : "+ Campanha"} ativo={marcado} onPress={() => alternar(seg)} />
                <Chip texto="Mensagem" onPress={() => setEditando(editando === seg ? null : seg)} />
              </View>
              {editando === seg && (() => {
                const m = mensagens.find((x) => x.segmento === seg) ?? { segmento: seg, mensagem: "", ativo: true };
                return (
                  <View style={{ marginTop: 8 }}>
                    <Campo rotulo="Use {nome} e {link}" multiline value={m.mensagem} style={{ minHeight: 90 }}
                      onChangeText={(t) => setMensagens((ms) => [...ms.filter((x) => x.segmento !== seg), { ...m, mensagem: t }])} />
                    <Botao titulo="Salvar mensagem" pequeno onPress={() => salvarMensagem(m)} />
                  </View>
                );
              })()}
            </Cartao>
          );
        })}
      </View>

      <Botao titulo={`${modoPago ? "Enviar no WhatsApp" : "Enviar como notificação"} (${selecionados.length} segmento(s))`}
        icone={modoPago ? "logo-whatsapp" : "notifications"}
        onPress={enviarCampanha} carregando={enviando} desabilitado={!selecionados.length} style={{ marginTop: 16 }} />

      {/* liga/desliga os segmentos bloqueados */}
      <Cartao style={{ marginTop: 16, flexDirection: "row", alignItems: "center", gap: 12 }}>
        <Ionicons name={simples ? "lock-closed-outline" : "lock-open-outline"} size={22} color={cores.dourado} />
        <View style={{ flex: 1 }}>
          <Text style={[fontes.corpo, { fontWeight: "700" }]}>{simples ? "RFV simples: 4 segmentos" : "RFV completo: 9 segmentos"}</Text>
          <Text style={fontes.legenda}>
            {simples
              ? "Os segmentos em cinza ficam bloqueados até a barbearia ter mais clientes e alguns meses de histórico."
              : "Clientes separados por notas de 1 a 5. Se os grupos ficarem vazios ou mudando muito, volte para o simples."}
          </Text>
        </View>
        <Botao titulo={simples ? "Desbloquear" : "Voltar ao simples"} variante="contorno" pequeno onPress={trocarModo} />
      </Cartao>

      <Secao titulo={filtro ? `Clientes — ${filtro}` : "Todos os clientes"}>
        {visiveis.length === 0 ? <Vazio texto="O RFV aparece quando houver atendimentos concluídos." icone="stats-chart-outline" /> : (
          <Cartao style={{ padding: 0 }}>
            <View style={[estilos.linha, { padding: 12, borderBottomWidth: 1, borderColor: cores.borda }]}>
              <Text style={[fontes.legenda, { flex: 2 }]}>Cliente</Text>
              <Text style={[fontes.legenda, { flex: 1, textAlign: "center" }]}>Dias</Text>
              <Text style={[fontes.legenda, { flex: 1, textAlign: "center" }]}>Visitas</Text>
              <Text style={[fontes.legenda, { flex: 1.3, textAlign: "right" }]}>Valor</Text>
              <Text style={[fontes.legenda, { flex: 1, textAlign: "right" }]}>R-F-V</Text>
              <View style={{ width: 44 }} />
            </View>
            {visiveis.map((d) => (
              <View key={d.cliente_id} style={[estilos.linha, { padding: 12, borderBottomWidth: 1, borderColor: cores.borda }]}>
                <View style={{ flex: 2 }}>
                  <Text style={[fontes.corpo, { fontWeight: "600" }]} numberOfLines={1}>{d.nome}</Text>
                  <Text style={{ color: SEGMENTOS[d.segmento]?.cor ?? cores.textoSuave, fontSize: 12 }}>{d.segmento}</Text>
                  {haQuanto(ultimoEnvio[d.cliente_id]) && (
                    <Text style={[fontes.legenda, { fontSize: 11 }]}>✓ {haQuanto(ultimoEnvio[d.cliente_id])}</Text>
                  )}
                </View>
                <Text style={[fontes.corpo, { flex: 1, textAlign: "center" }]}>{d.recencia_dias}</Text>
                <Text style={[fontes.corpo, { flex: 1, textAlign: "center" }]}>{d.frequencia}</Text>
                <Text style={[fontes.corpo, { flex: 1.3, textAlign: "right" }]}>{dinheiro(d.valor)}</Text>
                <Text style={{ flex: 1, textAlign: "right", color: cores.dourado, fontWeight: "800" }}>{d.r}{d.f}{d.v}</Text>
                {/* envio assistido pelo WhatsApp da barbearia */}
                <View style={{ width: 44, alignItems: "flex-end" }}>
                  <Botao titulo="" icone="logo-whatsapp" variante="texto" pequeno onPress={() => enviarAssistido(d)} />
                </View>
              </View>
            ))}
          </Cartao>
        )}
      </Secao>
    </Tela>
  );
}
