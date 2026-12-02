// =====================================================================
//  Home da T. A Barbearia — aparece SEMPRE:
//    • ao abrir o site/app (rota "/"), logado ou não;
//    • na aba "Início" do cliente e do admin.
//  O menu do topo muda conforme quem está vendo:
//    • visitante: Entrar + Agendar (leva ao cadastro)
//    • cliente:   Agendar + menu da conta (Meus horários, Meu perfil, Sair)
//    • admin:     menu da conta (Painel, Sair)
//
//  Ordem das seções (o menu do topo rola até cada uma):
//    Topo (fotos passando) → Quem somos → Serviços → Como agendar → Instagram → Contato
//
//  Tudo o que aparece vem do banco e o admin edita pelo app (Ajustes e Preços):
//  fotos, textos, serviços/preços, horário, endereço, Instagram e WhatsApp.
// =====================================================================
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { ReactNode, useEffect, useRef, useState } from "react";
import { Image, Linking, Pressable, ScrollView, ScrollViewInstance, Text, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Cabecalho, CarrosselFotos, GradeInstagram, PostInstagram } from "./site";
import { Botao, Carregando } from "./ui";
import { PosteBarbeiro, quandoAmigavel, useProximoHorario } from "./vitrine";
import { Foto } from "@/lib/fotos";
import { telefoneBonito } from "@/lib/formato";
import { useSessao } from "@/lib/sessao";
import { Agendamento, Config, Servico, supabase } from "@/lib/supabase";
import { cores, familia, fontes, larguraMaxima } from "@/lib/tema";

const DIAS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const LINK_PRIVACIDADE = "https://shadowssplz.github.io/Barbearia/privacidade.html";
const ALTURA_CABECALHO = 68;
type Horario = { dia_semana: number; abre: string; fecha: string };
type Secao = "topo" | "quem" | "servicos" | "instagram" | "contato";

// ícone de cada categoria (categorias novas usam a tesoura)
const ICONES: Record<string, keyof typeof Ionicons.glyphMap> = {
  "Corte de cabelo": "cut", "Barba": "man", "Corte e barba": "star", "Corte, barba e sobrancelha": "diamond",
  "Luzes": "sunny", "Pigmentação": "color-palette",
};

export function SiteHome() {
  const { sessao, perfil, carregando, sair } = useSessao();
  const { width } = useWindowDimensions();
  const largo = width >= 900;              // computador: menu completo e colunas lado a lado
  const medio = width >= 600;

  const [config, setConfig] = useState<Config | null>(null);
  const [servicos, setServicos] = useState<Servico[]>([]);
  const [horarios, setHorarios] = useState<Horario[]>([]);
  const [fotos, setFotos] = useState<Foto[]>([]);
  const [posts, setPosts] = useState<PostInstagram[]>([]);
  const [meuHorario, setMeuHorario] = useState<Agendamento | null>(null); // próximo horário do cliente logado
  const proximo = useProximoHorario();

  // posição (y) de cada seção na página, para o menu rolar até ela
  const rolagem = useRef<ScrollViewInstance>(null);
  const posicoes = useRef<Partial<Record<Secao, number>>>({});
  const irPara = (s: Secao) => rolagem.current?.scrollTo({ y: Math.max(0, (posicoes.current[s] ?? 0) - ALTURA_CABECALHO), animated: true });
  const marcar = (s: Secao) => (e: { nativeEvent: { layout: { y: number } } }) => { posicoes.current[s] = e.nativeEvent.layout.y; };

  useEffect(() => {
    supabase.from("config").select("*").eq("id", 1).single().then(({ data }) => setConfig(data as Config));
    supabase.from("servicos").select("*").eq("ativo", true).order("ordem").then(({ data }) => setServicos((data as Servico[]) ?? []));
    supabase.from("horarios_funcionamento").select("dia_semana, abre, fecha").order("dia_semana").then(({ data }) => setHorarios((data as Horario[]) ?? []));
    supabase.from("fotos_vitrine").select("*").order("ordem").then(({ data }) => setFotos((data as Foto[]) ?? []));
    supabase.from("instagram_posts").select("*").order("publicado_em", { ascending: false }).limit(6)
      .then(({ data }) => setPosts((data as PostInstagram[]) ?? []));
    // pede para o servidor atualizar as postagens (ele ignora se atualizou há menos de 10 min)
    supabase.functions.invoke("instagram-feed").catch(() => {});
  }, []);

  // Cliente logado: busca o próximo horário dele para mostrar no topo
  useEffect(() => {
    if (!perfil || perfil.role !== "cliente") { setMeuHorario(null); return; }
    supabase.from("agendamentos").select("*, servicos(nome)")
      .eq("cliente_id", perfil.id).in("status", ["agendado", "confirmado", "em_atendimento"])
      .gte("fim", new Date().toISOString()).order("inicio").limit(1)
      .then(({ data }) => setMeuHorario(((data as Agendamento[]) ?? [])[0] ?? null));
  }, [perfil]);

  if (carregando || (sessao && !perfil)) return <Carregando />;

  const logado = !!(sessao && perfil);
  const admin = perfil?.role === "admin";
  // "Agendar" leva cada um ao lugar certo: visitante cria conta, cliente vai direto escolher o horário
  const agendar = () => router.push(logado ? (admin ? "/agenda" : "/agendar") : "/cadastro");
  // Sair: volta para a home primeiro (sem login ela continua aparecendo) e então desloga
  const deslogar = async () => { router.replace("/"); await sair(); };
  const instagram = config?.instagram?.replace(/^@/, "") || null;
  const alturaTopo = largo ? 640 : 580;
  const fotoQuemSomos = fotos[1] ?? fotos[0];   // segunda foto (ou a primeira, se só houver uma)

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: cores.preto }} edges={["top", "left", "right"]}>
      <ScrollView ref={rolagem} stickyHeaderIndices={[0]} contentContainerStyle={{ paddingBottom: 32 }}>

        {/* 0. menu fixo (stickyHeaderIndices mantém este primeiro filho preso no topo) */}
        <Cabecalho largo={largo} aoAgendar={agendar} aoInicio={() => irPara("topo")}
          conta={logado && perfil ? {
            nome: perfil.nome.split(" ")[0] || "Conta",
            admin,
            opcoes: admin
              ? [{ titulo: "Painel da barbearia", icone: "grid-outline", acao: () => router.push("/agenda") },
                 { titulo: "Sair", icone: "log-out-outline", acao: deslogar }]
              : [{ titulo: "Meus horários", icone: "calendar-outline", acao: () => router.push("/meus") },
                 { titulo: "Avisos", icone: "notifications-outline", acao: () => router.push("/avisos") },
                 { titulo: "Meu perfil", icone: "person-outline", acao: () => router.push("/perfil") },
                 { titulo: "Sair", icone: "log-out-outline", acao: deslogar }],
          } : null}
          aoEntrar={() => router.push("/login")}
          itens={[
          { titulo: "Quem somos", acao: () => irPara("quem") },
          { titulo: "Serviços", acao: () => irPara("servicos") },
          { titulo: "Instagram", acao: () => irPara("instagram") },
          { titulo: "Contato", acao: () => irPara("contato") },
        ]} />

        {/* 1. TOPO: fotos passando + título + botões */}
        <View onLayout={marcar("topo")}>
          <CarrosselFotos fotos={fotos} altura={alturaTopo}>
            <View style={{ flex: 1, width: "100%", maxWidth: larguraMaxima + 120, alignSelf: "center", paddingHorizontal: 20,
              flexDirection: "row", alignItems: "center", gap: largo ? 32 : 18 }}>
              <PosteBarbeiro altura={largo ? 300 : 220} largura={largo ? 18 : 14} />
              <View style={{ flex: 1, maxWidth: 640 }}>
                <Text accessibilityRole="header" style={{ fontFamily: familia.letreiro, color: cores.branco,
                  fontSize: largo ? 64 : 40, lineHeight: largo ? 68 : 44 }}>
                  Barbearia com hora marcada em Fortaleza
                </Text>
                <Text style={[fontes.corpo, { fontSize: largo ? 19 : 16, lineHeight: largo ? 29 : 24, marginTop: 18, color: "#EDEDED" }]}>
                  {config?.sobre ?? "Corte, barba, luzes e pigmentação. Chegou no horário, sentou na cadeira."}
                </Text>
                <Text style={[fontes.corpo, { marginTop: 16, color: "#CFCFCF" }]}>
                  {meuHorario ? <>Seu horário: <Text style={{ color: cores.dourado, fontFamily: familia.textoForte }}>
                      {meuHorario.servicos?.nome}, {quandoAmigavel(meuHorario.inicio)}</Text></>
                    : proximo === undefined ? "Procurando o próximo horário livre…"
                    : proximo ? <>Próximo horário livre: <Text style={{ color: cores.dourado, fontFamily: familia.textoForte }}>{quandoAmigavel(proximo)}</Text></>
                    : "Agenda cheia nos próximos dias. Entre na lista de espera pelo app."}
                </Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12, marginTop: 24 }}>
                  {meuHorario
                    ? <Botao titulo="Ver meu horário" icone="calendar" onPress={() => router.push("/meus")} />
                    : !admin && <Botao titulo="Agendar horário" icone="calendar" onPress={agendar} />}
                  <Botao titulo="Quem somos" variante="contorno" onPress={() => irPara("quem")} />
                </View>
              </View>
            </View>
          </CarrosselFotos>
        </View>

        {/* 2. QUEM SOMOS: foto com moldura dourada deslocada + texto */}
        <Bloco aoLayout={marcar("quem")}>
          <View style={{ flexDirection: largo ? "row" : "column", gap: largo ? 64 : 28, alignItems: largo ? "center" : "stretch" }}>
            {fotoQuemSomos && (
              <View style={{ flex: largo ? 1 : undefined, paddingRight: 14, paddingBottom: 14 }}>
                {/* moldura dourada atrás da foto, deslocada como um quadro na parede */}
                <View style={{ position: "absolute", top: 14, left: 14, right: 0, bottom: 0, borderWidth: 2, borderColor: cores.dourado, borderRadius: 4 }} />
                <Image source={{ uri: fotoQuemSomos.url }} resizeMode="cover" accessibilityLabel="Ambiente da T. A Barbearia"
                  style={{ width: "100%", aspectRatio: 4 / 3, borderRadius: 4 }} />
              </View>
            )}
            <View style={{ flex: 1 }}>
              <Titulo>Quem somos</Titulo>
              <Text style={[fontes.corpo, { fontSize: 17, lineHeight: 28 }]}>{config?.historia}</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12, marginTop: 24 }}>
                <Botao titulo="Ver horários livres" variante="contorno" onPress={agendar} />
              </View>
            </View>
          </View>
        </Bloco>

        {/* 3. SERVIÇOS: grade de cartões com ícone, descrição, tempo e preço */}
        <Bloco aoLayout={marcar("servicos")}>
          <Titulo>Serviços</Titulo>
          <View style={{ flexDirection: "row", flexWrap: "wrap", marginHorizontal: -8 }}>
            {servicos.map((s) => (
              <View key={s.id} style={{ width: largo ? "33.333%" : medio ? "50%" : "100%", padding: 8 }}>
                <View style={{ flex: 1, borderWidth: 1, borderColor: cores.borda, borderRadius: 4, padding: 22, backgroundColor: cores.fundo }}>
                  <Ionicons name={ICONES[s.nome] ?? "cut-outline"} size={30} color={cores.dourado} />
                  <Text style={{ fontFamily: familia.letreiro, fontSize: 25, color: cores.branco, marginTop: 14 }}>{s.nome}</Text>
                  {s.descricao ? <Text style={[fontes.corpo, { color: cores.textoSuave, marginTop: 6 }]}>{s.descricao}</Text> : null}
                  <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", marginTop: 18 }}>
                    <Text style={fontes.legenda}>{s.duracao_min} min</Text>
                    <Text style={{ fontFamily: familia.letreiro, fontSize: 26, color: cores.dourado }}>
                      <Text style={{ fontSize: 15 }}>R$ </Text>{Number(s.preco).toFixed(2).replace(".", ",")}
                    </Text>
                  </View>
                </View>
              </View>
            ))}
          </View>
          <Botao titulo="Agendar um serviço" icone="calendar" onPress={agendar} style={{ alignSelf: "flex-start", marginTop: 20 }} />
        </Bloco>

        {/* 4. COMO AGENDAR (sequência real, por isso numerada) */}
        <Bloco>
          <Titulo>Como agendar</Titulo>
          <View style={{ flexDirection: largo ? "row" : "column", gap: 26 }}>
            {[
              ["Escolha o serviço", "Corte, barba, combo, luzes ou pigmentação."],
              ["Pegue um horário", "Só aparecem horários realmente livres. Pelo app, pelo site ou pelo WhatsApp."],
              ["Chegue no horário", `A cadeira te espera por ${config?.tolerancia_min ?? 10} minutos. Se for atrasar, avise pelo app.`],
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
        </Bloco>

        {/* 5. INSTAGRAM (no lugar do blog): últimas postagens */}
        <Bloco aoLayout={marcar("instagram")}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", gap: 10 }}>
            <Titulo>No Instagram</Titulo>
            {instagram && (
              <Pressable onPress={() => Linking.openURL(`https://instagram.com/${instagram}`)} accessibilityRole="link">
                <Text style={{ fontFamily: familia.textoMedio, fontSize: 16, color: cores.dourado }}>@{instagram}</Text>
              </Pressable>
            )}
          </View>
          <GradeInstagram posts={posts} colunas={largo ? 3 : 2} usuario={instagram} />
        </Bloco>

        {/* 6. CONTATO: horário + endereço + canais */}
        <Bloco aoLayout={marcar("contato")}>
          <View style={{ flexDirection: largo ? "row" : "column", gap: 40 }}>
            <View style={{ flex: 1 }}>
              <Titulo>Horário</Titulo>
              {DIAS.map((nome, i) => {
                const h = horarios.find((x) => x.dia_semana === i);
                return (
                  <View key={nome} style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 8, borderBottomWidth: 1, borderColor: cores.borda }}>
                    <Text style={[fontes.corpo, { color: h ? cores.branco : cores.textoSuave }]}>{nome}</Text>
                    <Text style={[fontes.corpo, { color: h ? cores.branco : cores.textoSuave }]}>
                      {h ? `${h.abre.slice(0, 5)} às ${h.fecha.slice(0, 5)}` : "Fechado"}
                    </Text>
                  </View>
                );
              })}
            </View>
            <View style={{ flex: 1 }}>
              <Titulo>Contato</Titulo>
              <Text style={[fontes.corpo, { fontSize: 17, lineHeight: 26 }]}>{config?.endereco ?? "Fortaleza, CE"}</Text>
              <View style={{ gap: 2, marginTop: 12 }}>
                {config?.endereco ? <Contato icone="map-outline" texto="Abrir no mapa"
                  url={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(config.endereco)}`} /> : null}
                {config?.whatsapp_contato ? <Contato icone="logo-whatsapp" texto={telefoneBonito(config.whatsapp_contato)}
                  url={`https://wa.me/${config.whatsapp_contato}`} /> : null}
                {instagram ? <Contato icone="logo-instagram" texto={`@${instagram}`} url={`https://instagram.com/${instagram}`} /> : null}
              </View>
              <Botao titulo="Agendar horário" icone="calendar" onPress={agendar} style={{ alignSelf: "flex-start", marginTop: 20 }} />
            </View>
          </View>
        </Bloco>

        {/* 7. RODAPÉ */}
        <View style={{ width: "100%", maxWidth: larguraMaxima + 120, alignSelf: "center", paddingHorizontal: 20, marginTop: 64,
          paddingTop: 22, borderTopWidth: 1, borderColor: cores.borda, flexDirection: "row", flexWrap: "wrap",
          justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8 }}>
            <Text style={{ fontFamily: familia.letreiro, fontSize: 22, color: cores.dourado }}>T. A</Text>
            <Text style={fontes.legenda}>© {new Date().getFullYear()} {config?.nome_barbearia ?? "T. A Barbearia"}</Text>
          </View>
          <Pressable onPress={() => Linking.openURL(LINK_PRIVACIDADE)} accessibilityRole="link">
            <Text style={[fontes.legenda, { textDecorationLine: "underline" }]}>Política de privacidade</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

// ------------------------------------------------- pecinhas de layout
// Bloco = uma seção centralizada com espaço em cima
function Bloco({ children, aoLayout }: { children: ReactNode; aoLayout?: (e: { nativeEvent: { layout: { y: number } } }) => void }) {
  return (
    <View onLayout={aoLayout} style={{ width: "100%", maxWidth: larguraMaxima + 120, alignSelf: "center", paddingHorizontal: 20, paddingTop: 84 }}>
      {children}
    </View>
  );
}

function Titulo({ children }: { children: ReactNode }) {
  return (
    <Text accessibilityRole="header" style={{ fontFamily: familia.letreiro, fontSize: 40, color: cores.branco, marginBottom: 22 }}>
      {children}
    </Text>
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
