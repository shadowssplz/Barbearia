// =====================================================================
//  Home pública (o que aparece no site e no app antes do login).
//  Quem já está logado é levado direto para a sua área.
//
//  Ideia visual: a VITRINE de uma barbearia antiga.
//   • à esquerda, o poste listrado girando e o "T. A" em letreiro dourado;
//   • à direita, o quadro de preços da parede;
//   • logo abaixo do nome, o próximo horário livre (dado real, do banco).
//  No celular, as duas metades ficam uma embaixo da outra.
// =====================================================================
import { Ionicons } from "@expo/vector-icons";
import { Redirect, router } from "expo-router";
import { useEffect, useState } from "react";
import { Linking, Pressable, ScrollView, Text, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Botao, Carregando } from "@/components/ui";
import { Monograma, PosteBarbeiro, QuadroPrecos, quandoAmigavel, useProximoHorario } from "@/components/vitrine";
import { telefoneBonito } from "@/lib/formato";
import { useSessao } from "@/lib/sessao";
import { Config, Servico, supabase } from "@/lib/supabase";
import { cores, familia, fontes, larguraMaxima } from "@/lib/tema";

const DIAS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const LINK_PRIVACIDADE = "https://shadowssplz.github.io/Barbearia/privacidade.html";
type Horario = { dia_semana: number; abre: string; fecha: string; almoco_inicio: string | null; almoco_fim: string | null };

export default function Inicio() {
  const { sessao, perfil, carregando } = useSessao();
  const { width } = useWindowDimensions();
  const largo = width >= 820;                 // computador/tablet: vitrine em duas colunas
  const [servicos, setServicos] = useState<Servico[]>([]);
  const [config, setConfig] = useState<Config | null>(null);
  const [horarios, setHorarios] = useState<Horario[]>([]);
  const proximo = useProximoHorario();

  useEffect(() => {
    supabase.from("servicos").select("*").eq("ativo", true).order("ordem").then(({ data }) => setServicos((data as Servico[]) ?? []));
    supabase.from("config").select("*").eq("id", 1).single().then(({ data }) => setConfig(data as Config));
    supabase.from("horarios_funcionamento").select("*").order("dia_semana").then(({ data }) => setHorarios((data as Horario[]) ?? []));
  }, []);

  if (carregando || (sessao && !perfil)) return <Carregando />;
  if (sessao && perfil) return <Redirect href={perfil.role === "admin" ? "/agenda" : "/inicio"} />;

  const agendar = () => router.push("/cadastro");

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: cores.preto }} edges={["top", "left", "right"]}>
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>

        {/* ============ VITRINE (hero) ============ */}
        <View style={{ width: "100%", maxWidth: larguraMaxima + 120, alignSelf: "center", paddingHorizontal: 20, paddingTop: largo ? 64 : 28 }}>
          <View style={{ flexDirection: largo ? "row" : "column", gap: largo ? 56 : 32 }}>

            {/* metade esquerda: poste + letreiro */}
            <View style={{ flex: largo ? 1.1 : undefined, flexDirection: "row", gap: largo ? 28 : 18 }}>
              <PosteBarbeiro altura={largo ? 400 : 250} largura={largo ? 20 : 14} />
              <View style={{ flex: 1, justifyContent: "center" }}>
                <Monograma tamanho={largo ? 150 : 96} />
                <Text style={[fontes.corpo, { fontSize: largo ? 18 : 16, lineHeight: largo ? 28 : 24, marginTop: 22, maxWidth: 420, color: cores.texto }]}>
                  {config?.sobre ?? "Corte, barba e acabamento com hora marcada."}
                </Text>

                {/* próximo horário livre: a informação que mais interessa a quem chega */}
                <Text style={[fontes.legenda, { marginTop: 18, fontSize: 14 }]}>
                  {proximo === undefined ? "Procurando o próximo horário livre…"
                    : proximo ? <>Próximo horário livre: <Text style={{ color: cores.dourado, fontFamily: familia.textoForte }}>{quandoAmigavel(proximo)}</Text></>
                    : "Agenda cheia nos próximos dias. Entre na lista de espera pelo app."}
                </Text>

                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12, marginTop: 22 }}>
                  <Botao titulo="Agendar horário" icone="calendar" onPress={agendar} />
                  <Botao titulo="Entrar" variante="contorno" onPress={() => router.push("/login")} />
                </View>
              </View>
            </View>

            {/* metade direita: o quadro de preços da parede */}
            <View style={{
              flex: largo ? 1 : undefined, borderWidth: 1.5, borderColor: cores.douradoEscuro, borderRadius: 6,
              paddingHorizontal: 24, paddingVertical: 20, backgroundColor: cores.fundo,
            }}>
              <Text style={{ fontFamily: familia.letreiro, fontSize: 28, color: cores.branco, marginBottom: 6 }}>Serviços</Text>
              <QuadroPrecos servicos={servicos} />
            </View>
          </View>
        </View>

        {/* ============ COMO AGENDAR (é uma sequência real, por isso numerada) ============ */}
        <View style={{ width: "100%", maxWidth: larguraMaxima, alignSelf: "center", paddingHorizontal: 20, marginTop: largo ? 88 : 56 }}>
          <Text style={[fontes.titulo, { marginBottom: 22 }]}>Como agendar</Text>
          <View style={{ flexDirection: largo ? "row" : "column", gap: 26 }}>
            {[
              ["Escolha o serviço", "Corte, barba, combo, luzes ou pigmentação."],
              ["Pegue um horário", "Só aparecem horários realmente livres. Pelo app, pelo site ou pelo WhatsApp."],
              ["Chegue no horário", `A cadeira te espera por ${config?.tolerancia_min ?? 10} minutos. Se atrasar, avise pelo app que a gente segura mais um pouco.`],
            ].map(([titulo, texto], i) => (
              <View key={titulo} style={{ flex: 1, flexDirection: "row", gap: 14 }}>
                <Text style={{ fontFamily: familia.letreiro, fontSize: 44, lineHeight: 46, color: cores.dourado }}>{i + 1}</Text>
                <View style={{ flex: 1, paddingTop: 6 }}>
                  <Text style={fontes.subtitulo}>{titulo}</Text>
                  <Text style={[fontes.corpo, { color: cores.textoSuave, marginTop: 4 }]}>{texto}</Text>
                </View>
              </View>
            ))}
          </View>
        </View>

        {/* ============ HORÁRIO E ENDEREÇO ============ */}
        <View style={{
          width: "100%", maxWidth: larguraMaxima, alignSelf: "center", paddingHorizontal: 20, marginTop: largo ? 88 : 56,
          flexDirection: largo ? "row" : "column", gap: 40,
        }}>
          <View style={{ flex: 1 }}>
            <Text style={[fontes.titulo, { marginBottom: 14 }]}>Horário</Text>
            {DIAS.map((nome, i) => {
              const h = horarios.find((x) => x.dia_semana === i);
              return (
                <View key={nome} style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 7, borderBottomWidth: 1, borderColor: cores.borda }}>
                  <Text style={[fontes.corpo, { color: h ? cores.branco : cores.textoSuave }]}>{nome}</Text>
                  <Text style={[fontes.corpo, { color: h ? cores.branco : cores.textoSuave }]}>
                    {h ? `${h.abre.slice(0, 5)} às ${h.fecha.slice(0, 5)}` : "Fechado"}
                  </Text>
                </View>
              );
            })}
          </View>

          <View style={{ flex: 1, marginTop: largo ? 0 : 24 }}>
            <Text style={[fontes.titulo, { marginBottom: 14 }]}>Onde estamos</Text>
            <Text style={[fontes.corpo, { fontSize: 17, lineHeight: 26 }]}>
              {config?.endereco ?? "Fortaleza, CE"}
            </Text>
            <View style={{ gap: 4, marginTop: 14 }}>
              {config?.endereco ? (
                <Contato icone="map-outline" texto="Abrir no mapa"
                  url={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(config.endereco)}`} />
              ) : null}
              {config?.instagram ? (
                <Contato icone="logo-instagram" texto={`@${config.instagram.replace(/^@/, "")}`}
                  url={`https://instagram.com/${config.instagram.replace(/^@/, "")}`} />
              ) : null}
              {config?.whatsapp_contato ? (
                <Contato icone="logo-whatsapp" texto={telefoneBonito(config.whatsapp_contato)}
                  url={`https://wa.me/${config.whatsapp_contato}`} />
              ) : null}
            </View>
          </View>
        </View>

        {/* ============ RODAPÉ ============ */}
        <View style={{ width: "100%", maxWidth: larguraMaxima, alignSelf: "center", paddingHorizontal: 20, marginTop: 72,
          paddingTop: 20, borderTopWidth: 1, borderColor: cores.borda, flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 10 }}>
          <Text style={fontes.legenda}>© {new Date().getFullYear()} {config?.nome_barbearia ?? "T. A Barbearia"}</Text>
          <Pressable onPress={() => Linking.openURL(LINK_PRIVACIDADE)} accessibilityRole="link">
            <Text style={[fontes.legenda, { textDecorationLine: "underline" }]}>Política de privacidade</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

// Linha de contato clicável (mapa, Instagram, WhatsApp)
function Contato({ icone, texto, url }: { icone: keyof typeof Ionicons.glyphMap; texto: string; url: string }) {
  return (
    <Pressable onPress={() => Linking.openURL(url)} accessibilityRole="link"
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8, opacity: pressed ? 0.6 : 1 })}>
      <Ionicons name={icone} size={20} color={cores.dourado} />
      <Text style={[fontes.corpo, { color: cores.dourado, fontFamily: familia.textoMedio }]}>{texto}</Text>
    </Pressable>
  );
}
