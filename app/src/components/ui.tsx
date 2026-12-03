// Componentes visuais reaproveitados em todas as telas (tema preto/branco/dourado)
import { Ionicons } from "@expo/vector-icons";
import { ReactNode, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator, Alert, Platform, Pressable, RefreshControl, ScrollView, StyleProp,
  StyleSheet, Switch, Text, TextInput, TextInputProps, View, ViewInstance, ViewStyle,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Balao, LARGURA_BALAO } from "@/components/Balao";
import { abrirDialogo } from "@/components/Dialogo";
import { cores, familia, fontes, larguraMaxima, raio } from "@/lib/tema";

// ---------- Mensagens (aviso e confirmação) ----------
// Usam a caixa própria do app (components/Dialogo.tsx), centralizada e nas cores da marca.
// Se por algum motivo ela ainda não estiver montada, cai no alerta padrão do sistema.
export function avisar(titulo: string, msg = "") {
  if (abrirDialogo({ titulo, mensagem: msg, tipo: "aviso", responder: () => {} })) return;
  if (Platform.OS === "web") window.alert(msg ? `${titulo}\n\n${msg}` : titulo);
  else Alert.alert(titulo, msg);
}

/** Pergunta sim/não. Ex.: await confirmar("Cancelar?", "A vaga é liberada", { sim: "Cancelar horário", perigo: true }) */
export function confirmar(titulo: string, msg = "", opcoes: { sim?: string; nao?: string; perigo?: boolean } = {}): Promise<boolean> {
  return new Promise((ok) => {
    const abriu = abrirDialogo({
      titulo, mensagem: msg, tipo: "confirmar", textoSim: opcoes.sim, textoNao: opcoes.nao, perigo: opcoes.perigo, responder: ok,
    });
    if (abriu) return;
    if (Platform.OS === "web") return ok(window.confirm(msg ? `${titulo}\n\n${msg}` : titulo));
    Alert.alert(titulo, msg, [
      { text: opcoes.nao ?? "Não", style: "cancel", onPress: () => ok(false) },
      { text: opcoes.sim ?? "Sim", onPress: () => ok(true) },
    ]);
  });
}

// ---------- Dica (ícone "i" com explicação) ----------
// No computador: pare o mouse em cima do ícone por 1 segundo e a explicação aparece ao lado.
// No celular (não tem mouse): toque no ícone e a explicação abre na caixa central.
export function Dica({ texto, titulo = "Como funciona" }: { texto: string; titulo?: string }) {
  // posição do balão na janela (null = fechado)
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ancora = useRef<ViewInstance>(null);

  // mede onde o ícone está na janela e põe o balão ao lado dele
  // (à direita; se não couber, à esquerda)
  const abrir = () => {
    ancora.current?.measureInWindow((x: number, y: number, w: number) => {
      const cabeDireita = x + w + 8 + LARGURA_BALAO + 12 < window.innerWidth;
      setPos({ x: cabeDireita ? x + w + 8 : Math.max(8, x - LARGURA_BALAO - 8), y: Math.max(8, y - 8) });
    });
  };
  const fechar = () => setPos(null);
  const cancelar = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; };
  useEffect(() => cancelar, []);

  // se a página rolar com o balão aberto, ele fecha (senão ficaria "flutuando" fora do lugar)
  useEffect(() => {
    if (!pos || Platform.OS !== "web") return;
    window.addEventListener("scroll", fechar, true);
    return () => window.removeEventListener("scroll", fechar, true);
  }, [pos]);

  return (
    <View ref={ancora} style={{ marginLeft: 6 }}>
      <Pressable
        accessibilityRole="button" accessibilityLabel={`Explicação: ${texto}`}
        // mouse: espera 1 s parado em cima antes de mostrar
        onHoverIn={() => { cancelar(); timer.current = setTimeout(abrir, 1000); }}
        onHoverOut={() => { cancelar(); fechar(); }}
        // celular: abre a caixa central (não tem mouse para o balão lateral)
        // computador: clicar também abre/fecha na hora, sem esperar 1 s
        onPress={() => {
          cancelar();
          if (Platform.OS !== "web") return avisar(titulo, texto);
          pos ? fechar() : abrir();
        }}
        hitSlop={8}>
        <Ionicons name={pos ? "information-circle" : "information-circle-outline"} size={17}
          color={pos ? cores.dourado : cores.textoSuave} />
      </Pressable>
      {pos && <Balao texto={texto} x={pos.x} y={pos.y} />}
    </View>
  );
}

// ---------- Estrutura de tela ----------
export function Tela({ children, titulo, subtitulo, aoAtualizar, atualizando = false, direita }: {
  children: ReactNode; titulo?: string; subtitulo?: string;
  aoAtualizar?: () => void; atualizando?: boolean; direita?: ReactNode;
}) {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: cores.fundo }} edges={["top", "left", "right"]}>
      <ScrollView
        contentContainerStyle={estilos.conteudo}
        keyboardShouldPersistTaps="handled"
        refreshControl={aoAtualizar
          ? <RefreshControl refreshing={atualizando} onRefresh={aoAtualizar} tintColor={cores.dourado} />
          : undefined}>
        {titulo ? (
          <View style={estilos.cabecalho}>
            <View style={{ flex: 1 }}>
              <Text style={fontes.titulo}>{titulo}</Text>
              {subtitulo ? <Text style={[fontes.legenda, { marginTop: 4 }]}>{subtitulo}</Text> : null}
              <View style={estilos.filete} />
            </View>
            {direita}
          </View>
        ) : null}
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

export function Carregando() {
  return (
    <View style={{ flex: 1, backgroundColor: cores.fundo, alignItems: "center", justifyContent: "center" }}>
      <ActivityIndicator color={cores.dourado} size="large" />
    </View>
  );
}

export function Cartao({ children, style, destaque }: { children: ReactNode; style?: StyleProp<ViewStyle>; destaque?: boolean }) {
  return <View style={[estilos.cartao, destaque && { borderColor: cores.dourado }, style]}>{children}</View>;
}

export function Secao({ titulo, children, acao, dica }: { titulo: string; children: ReactNode; acao?: ReactNode; dica?: string }) {
  return (
    <View style={{ marginTop: 22 }}>
      <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 10 }}>
        <Text style={fontes.subtitulo}>{titulo}</Text>
        {dica ? <Dica texto={dica} titulo={titulo} /> : null}
        <View style={{ flex: 1 }} />
        {acao}
      </View>
      {children}
    </View>
  );
}

// ---------- Botões ----------
type VarianteBotao = "dourado" | "contorno" | "texto" | "perigo";
export function Botao({ titulo, onPress, variante = "dourado", icone, carregando, desabilitado, pequeno, style }: {
  titulo: string; onPress: () => void; variante?: VarianteBotao; icone?: keyof typeof Ionicons.glyphMap;
  carregando?: boolean; desabilitado?: boolean; pequeno?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const fundo = { dourado: cores.dourado, contorno: "transparent", texto: "transparent", perigo: "transparent" }[variante];
  const corTexto = { dourado: "#0A0A0A", contorno: cores.dourado, texto: cores.dourado, perigo: cores.perigo }[variante];
  const borda = { dourado: cores.dourado, contorno: cores.dourado, texto: "transparent", perigo: cores.perigo }[variante];
  const inativo = desabilitado || carregando;
  return (
    <Pressable
      onPress={onPress}
      disabled={inativo}
      style={({ pressed }) => [
        estilos.botao,
        pequeno && { paddingVertical: 8, paddingHorizontal: 12 },
        { backgroundColor: fundo, borderColor: borda, opacity: inativo ? 0.5 : pressed ? 0.8 : 1 },
        style,
      ]}>
      {carregando ? <ActivityIndicator color={corTexto} /> : (
        <>
          {icone ? <Ionicons name={icone} size={pequeno ? 16 : 18} color={corTexto} style={{ marginRight: 6 }} /> : null}
          <Text style={{ color: corTexto, fontFamily: familia.textoForte, fontSize: pequeno ? 13 : 15 }}>{titulo}</Text>
        </>
      )}
    </Pressable>
  );
}

export function Chip({ texto, ativo, onPress, cor }: { texto: string; ativo?: boolean; onPress?: () => void; cor?: string }) {
  return (
    <Pressable onPress={onPress}
      style={[estilos.chip, ativo && { backgroundColor: cores.dourado, borderColor: cores.dourado }, cor ? { borderColor: cor } : null]}>
      <Text style={{ color: ativo ? "#0A0A0A" : cor ?? cores.texto, fontFamily: familia.textoMedio, fontSize: 13 }}>{texto}</Text>
    </Pressable>
  );
}

// ---------- Campos ----------
export function Campo({ rotulo, dica, ...props }: TextInputProps & { rotulo: string; dica?: string }) {
  return (
    <View style={{ marginBottom: 14, flex: 1 }}>
      <View style={[estilos.linha, { marginBottom: 6 }]}>
        <Text style={[fontes.legenda, { flexShrink: 1 }]}>{rotulo}</Text>
        {dica ? <Dica texto={dica} /> : null}
      </View>
      <TextInput placeholderTextColor="#5A5A5A" {...props} style={[estilos.campo, props.style]} />
    </View>
  );
}

export function Vazio({ texto, icone = "cut-outline" }: { texto: string; icone?: keyof typeof Ionicons.glyphMap }) {
  return (
    <View style={{ alignItems: "center", padding: 28 }}>
      <Ionicons name={icone} size={36} color={cores.douradoEscuro} />
      <Text style={[fontes.legenda, { marginTop: 10, textAlign: "center" }]}>{texto}</Text>
    </View>
  );
}

export function Selo({ texto, cor }: { texto: string; cor: string }) {
  return (
    <View style={{ borderWidth: 1, borderColor: cor, borderRadius: 99, paddingHorizontal: 10, paddingVertical: 3, alignSelf: "flex-start" }}>
      <Text style={{ color: cor, fontSize: 12, fontFamily: familia.textoForte }}>{texto}</Text>
    </View>
  );
}

// Liga/desliga dourado (no site o react-native-web usa activeThumbColor)
export function Interruptor({ valor, aoMudar }: { valor: boolean; aoMudar: (v: boolean) => void }) {
  return (
    <Switch value={valor} onValueChange={aoMudar}
      trackColor={{ true: cores.douradoEscuro, false: cores.borda }} thumbColor={valor ? cores.dourado : "#888"}
      {...({ activeThumbColor: cores.dourado, activeTrackColor: cores.douradoEscuro } as object)} />
  );
}

export const estilos = StyleSheet.create({
  conteudo: { padding: 18, paddingBottom: 60, width: "100%", maxWidth: larguraMaxima, alignSelf: "center" },
  cabecalho: { flexDirection: "row", alignItems: "flex-start", marginBottom: 8 },
  filete: { width: 48, height: 3, backgroundColor: cores.dourado, borderRadius: 2, marginTop: 10 },
  cartao: { backgroundColor: cores.cartao, borderRadius: raio, borderWidth: 1, borderColor: cores.borda, padding: 16, marginBottom: 12 },
  botao: { flexDirection: "row", alignItems: "center", justifyContent: "center", paddingVertical: 14, paddingHorizontal: 18, borderRadius: 12, borderWidth: 1.5 },
  chip: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 99, borderWidth: 1, borderColor: cores.borda, backgroundColor: cores.cartao, marginRight: 8, marginBottom: 8 },
  campo: { backgroundColor: cores.cartaoClaro, color: cores.branco, borderRadius: 12, borderWidth: 1, borderColor: cores.borda, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, fontFamily: familia.texto },
  linha: { flexDirection: "row", alignItems: "center" },
  grade: { flexDirection: "row", flexWrap: "wrap" },
});
