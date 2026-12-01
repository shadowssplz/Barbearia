// Avisos no app (os mesmos que vão pro WhatsApp) + consulta "quais dias têm este horário livre"
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { Cartao, Chip, estilos, Secao, Tela, Vazio } from "@/components/ui";
import { dataHora, diaCurto } from "@/lib/formato";
import { useSessao } from "@/lib/sessao";
import { Barbeiro, Notificacao, Servico, supabase } from "@/lib/supabase";
import { cores, fontes } from "@/lib/tema";

// horários para a consulta rápida (07:00 às 20:00 de 30 em 30)
const HORAS = Array.from({ length: 27 }, (_, i) => `${String(7 + Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);

export default function Avisos() {
  const { perfil } = useSessao();
  const [avisos, setAvisos] = useState<Notificacao[]>([]);
  const [atualizando, setAtualizando] = useState(false);
  const [barbeiros, setBarbeiros] = useState<Barbeiro[]>([]);
  const [servico, setServico] = useState<Servico | null>(null);
  const [barbeiro, setBarbeiro] = useState<Barbeiro | null>(null);
  const [horaEscolhida, setHoraEscolhida] = useState<string | null>(null);
  const [diasLivres, setDiasLivres] = useState<{ dia: string }[] | null>(null);

  const carregar = useCallback(async () => {
    if (!perfil) return;
    setAtualizando(true);
    const [n, b, s] = await Promise.all([
      supabase.from("notificacoes").select("*").eq("cliente_id", perfil.id).order("criado_em", { ascending: false }).limit(50),
      supabase.from("barbeiros").select("*").eq("ativo", true).order("nome"),
      supabase.from("servicos").select("*").eq("ativo", true).order("ordem").limit(1),
    ]);
    setAvisos((n.data as Notificacao[]) ?? []);
    setBarbeiros((b.data as Barbeiro[]) ?? []);
    setBarbeiro((atual) => atual ?? (b.data?.[0] as Barbeiro) ?? null);
    setServico((s.data?.[0] as Servico) ?? null);
    setAtualizando(false);
    // marca tudo como lido
    await supabase.from("notificacoes").update({ lida: true }).eq("cliente_id", perfil.id).eq("lida", false);
  }, [perfil]);

  useFocusEffect(useCallback(() => { carregar(); }, [carregar]));

  async function consultar(h: string, b = barbeiro) {
    setHoraEscolhida(h);
    if (!b) return;
    const { data } = await supabase.rpc("dias_livres_no_horario",
      { p_barbeiro: b.id, p_hora: h, p_duracao: servico?.duracao_min ?? 30 });
    setDiasLivres((data as { dia: string }[]) ?? []);
  }

  const irAgendar = (dia: string, servicoId?: string, barbeiroId?: string) =>
    router.push({ pathname: "/agendar", params: { dia, servico: servicoId ?? "", barbeiro: barbeiroId ?? "" } });

  return (
    <Tela titulo="Avisos" aoAtualizar={carregar} atualizando={atualizando}>
      <Secao titulo="Dias livres num horário">
        <Cartao>
          <Text style={fontes.legenda}>Escolha o horário que você costuma vir e veja os próximos dias com ele livre.</Text>
          {barbeiros.length > 1 && (
            <View style={[estilos.grade, { marginTop: 10 }]}>
              {barbeiros.map((b) => (
                <Chip key={b.id} texto={b.nome} ativo={barbeiro?.id === b.id}
                  onPress={() => { setBarbeiro(b); if (horaEscolhida) consultar(horaEscolhida, b); }} />
              ))}
            </View>
          )}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 10 }}>
            {HORAS.map((h) => <Chip key={h} texto={h} ativo={h === horaEscolhida} onPress={() => consultar(h)} />)}
          </ScrollView>
          {diasLivres && (diasLivres.length === 0
            ? <Text style={[fontes.legenda, { marginTop: 8 }]}>Sem vagas nesse horário nas próximas semanas.</Text>
            : (
              <View style={[estilos.grade, { marginTop: 8 }]}>
                {diasLivres.map((d) => (
                  <Chip key={d.dia} texto={diaCurto(d.dia)} cor={cores.dourado} onPress={() => irAgendar(d.dia, undefined, barbeiro?.id)} />
                ))}
              </View>
            ))}
        </Cartao>
      </Secao>

      <Secao titulo="Mensagens">
        {avisos.length === 0 ? <Vazio texto="Nenhum aviso por aqui." icone="notifications-outline" /> : avisos.map((n) => (
          <Cartao key={n.id} destaque={!n.lida}>
            <Text style={fontes.subtitulo}>{n.titulo}</Text>
            <Text style={[fontes.corpo, { marginTop: 6 }]}>{n.mensagem}</Text>
            <Text style={[fontes.legenda, { marginTop: 6 }]}>{dataHora(n.criado_em)}</Text>

            {/* aviso de falta: dias com o mesmo horário livre viram atalhos para agendar */}
            {n.dados?.tipo === "falta" && Array.isArray(n.dados.dias) && n.dados.dias.length > 0 && (
              <View style={[estilos.grade, { marginTop: 10 }]}>
                {n.dados.dias.map((d: { dia: string }) => (
                  <Chip key={d.dia} texto={`${diaCurto(d.dia)} ${n.dados.hora}`} cor={cores.dourado}
                    onPress={() => irAgendar(d.dia, n.dados.servico_id, n.dados.barbeiro_id)} />
                ))}
              </View>
            )}
            {n.dados?.tipo === "antecipar" && (
              <Chip texto="Ver em Meus horários →" cor={cores.dourado} onPress={() => router.push("/meus")} />
            )}
          </Cartao>
        ))}
      </Secao>
    </Tela>
  );
}
