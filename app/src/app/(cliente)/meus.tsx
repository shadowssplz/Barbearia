// Horários do cliente: remarcar, cancelar (desistência), avisar atraso, aceitar "adiantar" e justificar falta
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import { SeletorHorario } from "@/components/SeletorHorario";
import { avisar, Botao, Campo, Cartao, confirmar, estilos, Secao, Selo, Tela, Vazio } from "@/components/ui";
import { dataHora, dinheiro, diaNoFuso, hora } from "@/lib/formato";
import { useSessao } from "@/lib/sessao";
import { Agendamento, Config, msgErro, supabase } from "@/lib/supabase";
import { cores, corStatus, fontes, nomeStatus } from "@/lib/tema";

type Painel = { id: string; modo: "remarcar" | "justificar" } | null;

export default function MeusHorarios() {
  const { perfil } = useSessao();
  const [lista, setLista] = useState<Agendamento[]>([]);
  const [config, setConfig] = useState<Config | null>(null);
  const [atualizando, setAtualizando] = useState(false);
  const [painel, setPainel] = useState<Painel>(null);
  const [dia, setDia] = useState("");
  const [novoInicio, setNovoInicio] = useState<string | null>(null);
  const [texto, setTexto] = useState("");

  const carregar = useCallback(async () => {
    if (!perfil) return;
    setAtualizando(true);
    const [a, c] = await Promise.all([
      supabase.from("agendamentos").select("*, servicos(nome), barbeiros(nome)")
        .eq("cliente_id", perfil.id).order("inicio", { ascending: false }).limit(60),
      supabase.from("config").select("*").eq("id", 1).single(),
    ]);
    setLista((a.data as Agendamento[]) ?? []);
    setConfig(c.data as Config);
    setAtualizando(false);
  }, [perfil]);

  useFocusEffect(useCallback(() => { carregar(); }, [carregar]));

  const ativos = lista.filter((a) => ["agendado", "confirmado", "em_atendimento"].includes(a.status))
    .sort((x, y) => x.inicio.localeCompare(y.inicio));
  const historico = lista.filter((a) => !ativos.includes(a));

  async function rpc(nome: string, args: Record<string, unknown>, sucesso: string) {
    const { data, error } = await supabase.rpc(nome, args);
    if (error) return avisar("Não deu certo", msgErro(error));
    avisar(typeof data === "string" && nome === "avisar_atraso" ? data : sucesso);
    setPainel(null); setNovoInicio(null); setTexto("");
    carregar();
  }

  async function cancelar(a: Agendamento) {
    if (await confirmar("Cancelar este horário?", "A vaga será liberada para outro cliente.", { sim: "Cancelar horário", nao: "Manter", perigo: true }))
      rpc("cancelar_agendamento", { p_id: a.id, p_motivo: "Cancelado pelo app" }, "Horário cancelado. Obrigado por avisar! 🙏");
  }

  return (
    <Tela titulo="Meus horários" aoAtualizar={carregar} atualizando={atualizando}
      subtitulo={perfil && perfil.faltas > 0 ? `Faltas sem justificativa: ${perfil.faltas}` : undefined}>
      <Secao titulo="Próximos">
        {ativos.length === 0 ? <Vazio texto="Nenhum horário marcado." /> : ativos.map((a) => (
          <Cartao key={a.id} destaque={!!a.oferta_antecipar_para}>
            <View style={[estilos.linha, { justifyContent: "space-between" }]}>
              <Text style={fontes.subtitulo}>{a.servicos?.nome}</Text>
              <Selo texto={nomeStatus[a.status]} cor={corStatus[a.status]} />
            </View>
            <Text style={[fontes.corpo, { marginTop: 6 }]}>📅 {dataHora(a.inicio)} · 💈 {a.barbeiros?.nome}</Text>
            <Text style={fontes.legenda}>{dinheiro(a.valor)} · tolerância {config?.tolerancia_min ?? 10} min
              {a.atraso_avisado_min ? ` + ${a.atraso_avisado_min} min avisados` : ""}</Text>

            {a.oferta_antecipar_para && (
              <View style={{ marginTop: 12, padding: 12, borderRadius: 12, backgroundColor: cores.douradoSuave }}>
                <Text style={[fontes.corpo, { fontWeight: "700" }]}>⚡ Abriu uma vaga às {hora(a.oferta_antecipar_para)}!</Text>
                <Botao titulo="Adiantar meu horário" pequeno style={{ marginTop: 8 }}
                  onPress={() => rpc("antecipar", { p_id: a.id }, "Horário adiantado! Corre que te esperamos 🏃")} />
              </View>
            )}

            {a.status !== "em_atendimento" && (
              <View style={[estilos.grade, { gap: 8, marginTop: 12 }]}>
                <Botao titulo="Remarcar" variante="contorno" pequeno icone="swap-horizontal"
                  onPress={() => { setPainel({ id: a.id, modo: "remarcar" }); setDia(diaNoFuso(new Date(a.inicio))); setNovoInicio(null); }} />
                {diaNoFuso(new Date(a.inicio)) === diaNoFuso(new Date()) && (
                  <>
                    <Botao titulo="Atraso 10 min" variante="contorno" pequeno icone="time-outline"
                      onPress={() => rpc("avisar_atraso", { p_id: a.id, p_minutos: 10 }, "Avisado!")} />
                    <Botao titulo="Atraso 15 min" variante="contorno" pequeno
                      onPress={() => rpc("avisar_atraso", { p_id: a.id, p_minutos: 15 }, "Avisado!")} />
                  </>
                )}
                <Botao titulo="Cancelar" variante="perigo" pequeno icone="close" onPress={() => cancelar(a)} />
              </View>
            )}

            {painel?.id === a.id && painel.modo === "remarcar" && (
              <View style={{ marginTop: 14 }}>
                <SeletorHorario barbeiroId={a.barbeiro_id}
                  duracao={Math.round((+new Date(a.fim) - +new Date(a.inicio)) / 60000)}
                  dia={dia} onDia={(d) => { setDia(d); setNovoInicio(null); }}
                  selecionado={novoInicio} onSelecionar={setNovoInicio} />
                <View style={[estilos.linha, { gap: 8, marginTop: 8 }]}>
                  <Botao titulo="Confirmar novo horário" pequeno desabilitado={!novoInicio}
                    onPress={() => rpc("remarcar", { p_id: a.id, p_novo_inicio: novoInicio }, "Horário remarcado! 🔁")} />
                  <Botao titulo="Fechar" variante="texto" pequeno onPress={() => setPainel(null)} />
                </View>
              </View>
            )}
          </Cartao>
        ))}
      </Secao>

      <Secao titulo="Histórico">
        {historico.length === 0 ? <Vazio texto="Seu histórico aparece aqui." icone="time-outline" /> : historico.map((a) => (
          <Cartao key={a.id} style={{ opacity: a.status === "cancelado" ? 0.6 : 1 }}>
            <View style={[estilos.linha, { justifyContent: "space-between" }]}>
              <Text style={[fontes.corpo, { fontWeight: "700" }]}>{a.servicos?.nome}</Text>
              <Selo texto={nomeStatus[a.status]} cor={corStatus[a.status]} />
            </View>
            <Text style={fontes.legenda}>{dataHora(a.inicio)} · {dinheiro(a.valor)}</Text>
            {a.status === "falta" && !a.justificativa && (painel?.id === a.id ? (
              <View style={{ marginTop: 10 }}>
                <Campo rotulo="O que aconteceu?" value={texto} onChangeText={setTexto} multiline />
                <Botao titulo="Enviar justificativa" pequeno desabilitado={texto.trim().length < 3}
                  onPress={() => rpc("justificar_falta", { p_id: a.id, p_texto: texto.trim() }, "Justificativa enviada.")} />
              </View>
            ) : (
              <Botao titulo="Justificar falta" variante="texto" pequeno style={{ alignSelf: "flex-start", marginTop: 6 }}
                onPress={() => { setPainel({ id: a.id, modo: "justificar" }); setTexto(""); }} />
            ))}
            {a.justificativa ? <Text style={[fontes.legenda, { marginTop: 6 }]}>Justificativa: {a.justificativa}</Text> : null}
          </Cartao>
        ))}
      </Secao>
    </Tela>
  );
}
