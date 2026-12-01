// Cliente escolhe categoria -> barbeiro -> dia -> horário -> confirma.
// Se o dia estiver lotado, pode entrar na lista de espera (é encaixado se alguém desistir/faltar).
import { Ionicons } from "@expo/vector-icons";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { SeletorHorario } from "@/components/SeletorHorario";
import { avisar, Botao, Cartao, Chip, estilos, Secao, Tela } from "@/components/ui";
import { dataHora, diaCurto, dinheiro, hoje } from "@/lib/formato";
import { useSessao } from "@/lib/sessao";
import { Barbeiro, msgErro, Servico, supabase } from "@/lib/supabase";
import { cores, fontes } from "@/lib/tema";

// ícone por categoria (cai no padrão se o admin criar uma nova)
const ICONES: Record<string, keyof typeof Ionicons.glyphMap> = {
  "Corte de cabelo": "cut", "Barba": "man", "Corte e barba": "star", "Corte, barba e sobrancelha": "diamond",
  "Luzes": "sunny", "Pigmentação": "color-palette",
};

export default function Agendar() {
  const { perfil } = useSessao();
  const params = useLocalSearchParams<{ dia?: string; servico?: string; barbeiro?: string }>();
  const [servicos, setServicos] = useState<Servico[]>([]);
  const [barbeiros, setBarbeiros] = useState<Barbeiro[]>([]);
  const [servico, setServico] = useState<Servico | null>(null);
  const [barbeiro, setBarbeiro] = useState<Barbeiro | null>(null);
  const [dia, setDia] = useState(hoje());
  const [inicio, setInicio] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    (async () => {
      const [s, b] = await Promise.all([
        supabase.from("servicos").select("*").eq("ativo", true).order("ordem"),
        supabase.from("barbeiros").select("*").eq("ativo", true).order("nome"),
      ]);
      const lista = (s.data as Servico[]) ?? [];
      const bs = (b.data as Barbeiro[]) ?? [];
      setServicos(lista);
      setBarbeiros(bs);
      // veio de um aviso de falta? já preenche
      if (params.servico) setServico(lista.find((x) => x.id === params.servico) ?? null);
      setBarbeiro(bs.find((x) => x.id === params.barbeiro) ?? (bs.length === 1 ? bs[0] : null));
      if (params.dia) setDia(params.dia);
    })();
  }, [params.servico, params.barbeiro, params.dia]);

  async function confirmar() {
    if (!servico || !barbeiro || !inicio) return;
    setSalvando(true);
    const { error } = await supabase.rpc("agendar", { p_servico: servico.id, p_barbeiro: barbeiro.id, p_inicio: inicio });
    setSalvando(false);
    if (error) return avisar("Não deu certo", msgErro(error));
    avisar("Agendado! ✂️", `${servico.nome} — ${dataHora(inicio)}. Você também recebe a confirmação no WhatsApp.`);
    setInicio(null);
    router.push("/meus");
  }

  async function entrarListaEspera() {
    if (!servico) return;
    const { error } = await supabase.from("lista_espera").insert({
      servico_id: servico.id, barbeiro_id: barbeiro?.id ?? null, data: dia, hora_de: "00:00", hora_ate: "23:59",
    });
    avisar(error ? "Erro" : "Você está na lista de espera",
      error ? msgErro(error) : `Se abrir uma vaga em ${diaCurto(dia)}, encaixamos você e avisamos no WhatsApp.`);
  }

  return (
    <Tela titulo={`Olá, ${perfil?.nome.split(" ")[0] ?? ""}!`} subtitulo="Escolha o serviço e o melhor horário">
      <Secao titulo="1. Serviço">
        <View style={[estilos.grade, { gap: 10 }]}>
          {servicos.map((s) => {
            const ativo = servico?.id === s.id;
            return (
              <Pressable key={s.id} onPress={() => { setServico(s); setInicio(null); }}
                style={{
                  flexGrow: 1, flexBasis: 150, padding: 14, borderRadius: 14, borderWidth: 1.5,
                  borderColor: ativo ? cores.dourado : cores.borda, backgroundColor: ativo ? cores.douradoSuave : cores.cartao,
                }}>
                <Ionicons name={ICONES[s.nome] ?? "cut-outline"} size={24} color={cores.dourado} />
                <Text style={[fontes.corpo, { fontWeight: "700", marginTop: 8 }]}>{s.nome}</Text>
                <Text style={{ color: cores.dourado, fontWeight: "800", marginTop: 4 }}>{dinheiro(s.preco)}</Text>
                <Text style={fontes.legenda}>{s.duracao_min} min</Text>
              </Pressable>
            );
          })}
        </View>
      </Secao>

      {servico && barbeiros.length > 1 && (
        <Secao titulo="2. Barbeiro">
          <View style={estilos.grade}>
            {barbeiros.map((b) => (
              <Chip key={b.id} texto={b.nome} ativo={barbeiro?.id === b.id} onPress={() => { setBarbeiro(b); setInicio(null); }} />
            ))}
          </View>
        </Secao>
      )}

      {servico && barbeiro && (
        <Secao titulo={barbeiros.length > 1 ? "3. Dia e horário" : "2. Dia e horário"}>
          <SeletorHorario barbeiroId={barbeiro.id} duracao={servico.duracao_min}
            dia={dia} onDia={(d) => { setDia(d); setInicio(null); }}
            selecionado={inicio} onSelecionar={setInicio} />
          <Botao titulo="Dia lotado? Entrar na lista de espera" variante="texto" icone="hourglass-outline"
            onPress={entrarListaEspera} pequeno style={{ marginTop: 4, alignSelf: "flex-start" }} />
        </Secao>
      )}

      {servico && barbeiro && inicio && (
        <Cartao destaque style={{ marginTop: 18 }}>
          <Text style={fontes.subtitulo}>Confirmar agendamento</Text>
          <Text style={[fontes.corpo, { marginTop: 8 }]}>✂️ {servico.nome} — {dinheiro(servico.preco)}</Text>
          <Text style={fontes.corpo}>📅 {dataHora(inicio)}</Text>
          <Text style={fontes.corpo}>💈 {barbeiro.nome}</Text>
          <Botao titulo="Confirmar" icone="checkmark" onPress={confirmar} carregando={salvando} style={{ marginTop: 14 }} />
        </Cartao>
      )}
    </Tela>
  );
}
