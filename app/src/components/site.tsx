// =====================================================================
//  Peças do site (home pública):
//   • CarrosselFotos ..... fotos do topo trocando sozinhas a cada 5 s (com bolinhas para escolher)
//   • Cabecalho .......... menu fixo no topo, com botão Agendar (vira menu ☰ no celular)
//   • GradeInstagram ..... últimas postagens do Instagram (lidas do banco, não do Instagram direto)
// =====================================================================
import { Ionicons } from "@expo/vector-icons";
import { ReactNode, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Image, Linking, Pressable, Text, View } from "react-native";
import { Foto } from "@/lib/fotos";
import { cores, familia, larguraMaxima } from "@/lib/tema";
import { Botao } from "./ui";

// ---------------------------------------------------------------------
// Carrossel: as fotos ficam empilhadas; só a da vez tem opacidade 1.
// Trocar = esmaecer a atual e acender a próxima (crossfade).
// ---------------------------------------------------------------------
export function CarrosselFotos({ fotos, altura, children }: { fotos: Foto[]; altura: number; children: ReactNode }) {
  const [atual, setAtual] = useState(0);
  const opacidades = useRef<Animated.Value[]>([]);
  const [semMovimento, setSemMovimento] = useState(false);

  // um valor de opacidade por foto (a primeira começa visível)
  if (opacidades.current.length !== fotos.length) {
    opacidades.current = fotos.map((_, i) => new Animated.Value(i === 0 ? 1 : 0));
  }

  useEffect(() => { AccessibilityInfo.isReduceMotionEnabled().then(setSemMovimento).catch(() => {}); }, []);

  // anima a troca sempre que "atual" muda
  useEffect(() => {
    opacidades.current.forEach((v, i) =>
      Animated.timing(v, { toValue: i === atual ? 1 : 0, duration: semMovimento ? 0 : 900, useNativeDriver: true }).start());
  }, [atual, semMovimento]);

  // passa sozinho a cada 5 segundos (para quem pediu menos movimento, a cada 9)
  useEffect(() => {
    if (fotos.length < 2) return;
    const t = setInterval(() => setAtual((a) => (a + 1) % fotos.length), semMovimento ? 9000 : 5000);
    return () => clearInterval(t);
  }, [fotos.length, semMovimento]);

  return (
    <View style={{ height: altura, backgroundColor: cores.preto, overflow: "hidden" }}>
      {fotos.map((f, i) => (
        <Animated.View key={f.id} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, opacity: opacidades.current[i] }}>
          <Image source={{ uri: f.url }} resizeMode="cover" accessibilityLabel={f.legenda ?? "Foto da barbearia"}
            style={{ width: "100%", height: "100%" }} />
        </Animated.View>
      ))}

      {/* véu escuro: garante leitura do texto por cima de qualquer foto */}
      <View pointerEvents="none" style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.58)" }} />

      {/* conteúdo do topo (título, botões) */}
      <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}>{children}</View>

      {/* bolinhas: mostram em qual foto está e deixam escolher */}
      {fotos.length > 1 && (
        <View style={{ position: "absolute", bottom: 22, alignSelf: "center", flexDirection: "row", gap: 10 }}>
          {fotos.map((f, i) => (
            <Pressable key={f.id} onPress={() => setAtual(i)} accessibilityRole="button" accessibilityLabel={`Mostrar foto ${i + 1}`}
              hitSlop={8} style={{ width: i === atual ? 26 : 9, height: 9, borderRadius: 5,
                backgroundColor: i === atual ? cores.dourado : "rgba(255,255,255,0.55)" }} />
          ))}
        </View>
      )}
    </View>
  );
}

// ---------------------------------------------------------------------
// Cabeçalho fixo
// ---------------------------------------------------------------------
export type ItemMenu = { titulo: string; acao: () => void };

export function Cabecalho({ itens, largo, aoAgendar, aoInicio }: {
  itens: ItemMenu[]; largo: boolean; aoAgendar: () => void; aoInicio: () => void;
}) {
  const [aberto, setAberto] = useState(false);

  return (
    <View style={{ backgroundColor: "rgba(0,0,0,0.92)", borderBottomWidth: 1, borderColor: "rgba(212,175,55,0.35)" }}>
      <View style={{ width: "100%", maxWidth: larguraMaxima + 120, alignSelf: "center", paddingHorizontal: 20, height: 68,
        flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>

        {/* logo: volta ao topo */}
        <Pressable onPress={aoInicio} accessibilityRole="link" accessibilityLabel="T. A Barbearia, voltar ao início"
          style={{ flexDirection: "row", alignItems: "baseline", gap: 8 }}>
          <Text style={{ fontFamily: familia.letreiro, fontSize: 28, color: cores.dourado }}>T. A</Text>
          <Text style={{ fontFamily: familia.texto, fontSize: 13, color: cores.branco, letterSpacing: 3 }}>Barbearia</Text>
        </Pressable>

        {largo ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 26 }}>
            {itens.map((it) => (
              <Pressable key={it.titulo} onPress={it.acao} accessibilityRole="link">
                {({ hovered, pressed }: { hovered?: boolean; pressed: boolean }) => (
                  <Text style={{ fontFamily: familia.textoMedio, fontSize: 15,
                    color: hovered || pressed ? cores.dourado : cores.branco }}>{it.titulo}</Text>
                )}
              </Pressable>
            ))}
            <Botao titulo="Agendar" pequeno onPress={aoAgendar} />
          </View>
        ) : (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <Botao titulo="Agendar" pequeno onPress={aoAgendar} />
            <Pressable onPress={() => setAberto((a) => !a)} accessibilityRole="button"
              accessibilityLabel={aberto ? "Fechar menu" : "Abrir menu"} hitSlop={10}>
              <Ionicons name={aberto ? "close" : "menu"} size={28} color={cores.branco} />
            </Pressable>
          </View>
        )}
      </View>

      {/* menu do celular */}
      {!largo && aberto && (
        <View style={{ paddingHorizontal: 20, paddingBottom: 12 }}>
          {itens.map((it) => (
            <Pressable key={it.titulo} onPress={() => { setAberto(false); it.acao(); }} accessibilityRole="link"
              style={{ paddingVertical: 14, borderTopWidth: 1, borderColor: cores.borda }}>
              <Text style={{ fontFamily: familia.textoMedio, fontSize: 17, color: cores.branco }}>{it.titulo}</Text>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

// ---------------------------------------------------------------------
// Últimas postagens do Instagram
// ---------------------------------------------------------------------
export type PostInstagram = { id: string; legenda: string | null; tipo: string; imagem_url: string; link: string };

export function GradeInstagram({ posts, colunas, usuario }: { posts: PostInstagram[]; colunas: number; usuario: string | null }) {
  const perfil = usuario ? `https://instagram.com/${usuario}` : null;

  // ainda sem postagens sincronizadas: mostra só o convite para seguir
  if (!posts.length) {
    return (
      <View style={{ borderWidth: 1.5, borderColor: cores.borda, borderRadius: 6, padding: 28, alignItems: "flex-start", gap: 14 }}>
        <Text style={{ fontFamily: familia.texto, fontSize: 16, color: cores.texto }}>
          Cortes da semana, novidades e horários extras aparecem primeiro no nosso Instagram.
        </Text>
        {perfil && <Botao titulo={`Seguir @${usuario}`} icone="logo-instagram" variante="contorno" onPress={() => Linking.openURL(perfil)} />}
      </View>
    );
  }

  const largura = `${100 / colunas}%` as const;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", marginHorizontal: -5 }}>
      {posts.map((p) => (
        <Pressable key={p.id} onPress={() => Linking.openURL(p.link)} accessibilityRole="link"
          accessibilityLabel={p.legenda ? `Postagem: ${p.legenda.slice(0, 80)}` : "Postagem no Instagram"}
          style={{ width: largura, padding: 5 }}>
          {({ hovered }: { hovered?: boolean; pressed: boolean }) => (
            <View style={{ aspectRatio: 1, borderRadius: 4, overflow: "hidden", backgroundColor: cores.cartao }}>
              <Image source={{ uri: p.imagem_url }} resizeMode="cover" style={{ width: "100%", height: "100%", opacity: hovered ? 0.75 : 1 }} />
              {/* marca de vídeo / carrossel, como no próprio Instagram */}
              {p.tipo !== "IMAGE" && (
                <Ionicons name={p.tipo === "VIDEO" ? "play" : "copy"} size={18} color={cores.branco}
                  style={{ position: "absolute", top: 8, right: 8 }} />
              )}
            </View>
          )}
        </Pressable>
      ))}
    </View>
  );
}
