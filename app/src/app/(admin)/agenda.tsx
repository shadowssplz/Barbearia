// Agenda do dia para o admin: chegou / concluir / falta / cancelar + resumo do dia
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Linking, Text, View } from "react-native";
import { avisar, Botao, Cartao, confirmar, estilos, Selo, Tela, Vazio } from "@/components/ui";
import { diaCurto, dinheiro, hoje, hora, somarDias, telefoneBonito } from "@/lib/formato";
import { Agendamento, msgErro, supabase } from "@/lib/supabase";
import { cores, corStatus, fontes, nomeStatus } from "@/lib/tema";

export default function AgendaAdmin() {
  const [dia, setDia] = useState(hoje());
  const [lista, setLista] = useState<Agendamento[]>([]);
  const [atualizando, setAtualizando] = useState(false);

  const carregar = useCallback(async () => {
    setAtualizando(true);
    // início e fim do dia no horário de Brasília/Fortaleza (UTC-3)
    const { data, error } = await supabase.from("agendamentos")
      .select("*, servicos(nome), barbeiros(nome), profiles(nome, telefone, faltas)")
      .gte("inicio", `${dia}T00:00:00-03:00`).lt("inicio", `${somarDias(dia, 1)}T00:00:00-03:00`)
      .order("inicio");
    if (error) avisar("Erro ao carregar", msgErro(error));
    setLista((data as Agendamento[]) ?? []);
    setAtualizando(false);
  }, [dia]);

  useFocusEffect(useCallback(() => { carregar(); }, [carregar]));
  useEffect(() => { const t = setInterval(carregar, 60000); return () => clearInterval(t); }, [carregar]); // atualiza a cada 1 min

  // pergunta = [título, detalhe, texto do botão]; ações destrutivas pedem confirmação antes
  async function acao(fn: string, id: string, pergunta?: [string, string, string]) {
    if (pergunta && !(await confirmar(pergunta[0], pergunta[1], { sim: pergunta[2], nao: "Voltar", perigo: true }))) return;
    const args = fn === "cancelar_agendamento" ? { p_id: id, p_motivo: "Cancelado pela barbearia" } : { p_id: id };
    const { data, error } = await supabase.rpc(fn, args);
    if (error) return avisar("Erro", msgErro(error));
    if (fn === "registrar_falta" || fn === "cancelar_agendamento") {
      const txt: Record<string, string> = {
        lista_espera: "Vaga passada para um cliente da lista de espera.",
        oferta_antecipacao: "Oferecemos a vaga para o próximo cliente adiantar.",
        nenhum: "Nenhum cliente disponível para encaixe.",
      };
      avisar("Vaga liberada", txt[data as string] ?? "");
    }
    carregar();
    supabase.functions.invoke("whatsapp-dispatch").catch(() => {}); // envia avisos na hora
  }

  async function verificarFaltas() {
    const { data, error } = await supabase.rpc("marcar_faltas");
    if (error) return avisar("Erro", msgErro(error));
    await supabase.functions.invoke("whatsapp-dispatch").catch(() => {});
    avisar("Verificação concluída", `${data} falta(s) registrada(s).`);
    carregar();
  }

  const validos = lista.filter((a) => a.status !== "cancelado");
  const previsto = validos.filter((a) => a.status !== "falta").reduce((s, a) => s + Number(a.valor), 0);
  const recebido = lista.filter((a) => a.status === "concluido").reduce((s, a) => s + Number(a.valor), 0);
  const faltas = lista.filter((a) => a.status === "falta").length;

  return (
    <Tela titulo="Agenda" subtitulo={dia === hoje() ? `Hoje, ${diaCurto(dia)}` : diaCurto(dia)}
      aoAtualizar={carregar} atualizando={atualizando}>
      <View style={[estilos.linha, { gap: 8, marginBottom: 14 }]}>
        <Botao titulo="◀" variante="contorno" pequeno onPress={() => setDia(somarDias(dia, -1))} />
        <Botao titulo="Hoje" variante="contorno" pequeno onPress={() => setDia(hoje())} />
        <Botao titulo="▶" variante="contorno" pequeno onPress={() => setDia(somarDias(dia, 1))} />
        <View style={{ flex: 1 }} />
        <Botao titulo="Checar faltas" variante="texto" pequeno icone="alarm-outline" onPress={verificarFaltas} />
      </View>

      <View style={[estilos.grade, { gap: 10, marginBottom: 6 }]}>
        {[["Atendimentos", String(validos.length)], ["Previsto", dinheiro(previsto)], ["Recebido", dinheiro(recebido)], ["Faltas", String(faltas)]]
          .map(([rot, val]) => (
            <Cartao key={rot} style={{ flexGrow: 1, flexBasis: 130, marginBottom: 0, padding: 12 }}>
              <Text style={fontes.legenda}>{rot}</Text>
              <Text style={{ color: cores.dourado, fontSize: 20, fontWeight: "800", marginTop: 2 }}>{val}</Text>
            </Cartao>
          ))}
      </View>

      <View style={{ marginTop: 12 }}>
        {lista.length === 0 ? <Vazio texto="Nenhum agendamento neste dia." /> : lista.map((a) => (
          <Cartao key={a.id} style={{ flexDirection: "row", gap: 14, opacity: a.status === "cancelado" ? 0.5 : 1 }}>
            <View style={{ alignItems: "center", width: 56 }}>
              <Text style={{ color: cores.dourado, fontSize: 18, fontWeight: "800" }}>{hora(a.inicio)}</Text>
              <Text style={fontes.legenda}>{hora(a.fim)}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <View style={[estilos.linha, { justifyContent: "space-between" }]}>
                <Text style={[fontes.corpo, { fontWeight: "700", flex: 1 }]}>{a.profiles?.nome}</Text>
                <Selo texto={nomeStatus[a.status]} cor={corStatus[a.status]} />
              </View>
              <Text style={fontes.legenda}>
                {a.servicos?.nome} · {dinheiro(a.valor)} · {a.barbeiros?.nome}
                {a.origem !== "app" ? ` · via ${a.origem.replace("_", " ")}` : ""}
              </Text>
              {a.atraso_avisado_min > 0 && <Text style={{ color: cores.aviso, fontSize: 13 }}>⏱ avisou atraso de {a.atraso_avisado_min} min</Text>}
              {(a.profiles?.faltas ?? 0) > 0 && <Text style={{ color: cores.perigo, fontSize: 13 }}>⚠ {a.profiles?.faltas} falta(s) no histórico</Text>}
              {a.justificativa && <Text style={fontes.legenda}>Justificativa: {a.justificativa}</Text>}

              <View style={[estilos.grade, { gap: 6, marginTop: 10 }]}>
                {["agendado", "confirmado"].includes(a.status) && (
                  <Botao titulo="Chegou" pequeno icone="enter-outline" onPress={() => acao("fazer_check_in", a.id)} />
                )}
                {["agendado", "confirmado", "em_atendimento"].includes(a.status) && (
                  <Botao titulo="Concluir" variante="contorno" pequeno icone="checkmark" onPress={() => acao("concluir", a.id)} />
                )}
                {["agendado", "confirmado"].includes(a.status) && (
                  <>
                    <Botao titulo="Falta" variante="perigo" pequeno
                      onPress={() => acao("registrar_falta", a.id, [`Marcar falta de ${a.profiles?.nome}?`, "A vaga vai para o próximo cliente e ele recebe os dias livres nesse horário.", "Marcar falta"])} />
                    <Botao titulo="Cancelar" variante="texto" pequeno
                      onPress={() => acao("cancelar_agendamento", a.id, [`Cancelar o horário de ${a.profiles?.nome}?`, "O cliente é avisado e a vaga é oferecida para a lista de espera.", "Cancelar horário"])} />
                  </>
                )}
                {a.profiles?.telefone && (
                  <Botao titulo={telefoneBonito(a.profiles.telefone)} variante="texto" pequeno icone="logo-whatsapp"
                    onPress={() => Linking.openURL(`https://wa.me/${a.profiles!.telefone}`)} />
                )}
              </View>
            </View>
          </Cartao>
        ))}
      </View>
    </Tela>
  );
}
