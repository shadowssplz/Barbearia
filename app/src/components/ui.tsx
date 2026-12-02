// Componentes visuais reaproveitados em todas as telas (tema preto/branco/dourado)
import { Ionicons } from "@expo/vector-icons";
import { ReactNode } from "react";
import {
  ActivityIndicator, Alert, Platform, Pressable, RefreshControl, ScrollView, StyleProp,
  StyleSheet, Switch, Text, TextInput, TextInputProps, View, ViewStyle,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { cores, familia, fontes, larguraMaxima, raio } from "@/lib/tema";

// ---------- Alertas que funcionam também no navegador ----------
export function avisar(titulo: string, msg = "") {
  if (Platform.OS === "web") window.alert(msg ? `${titulo}\n\n${msg}` : titulo);
  else Alert.alert(titulo, msg);
}

export function confirmar(titulo: string, msg = ""): Promise<boolean> {
  if (Platform.OS === "web") return Promise.resolve(window.confirm(msg ? `${titulo}\n\n${msg}` : titulo));
  return new Promise((ok) =>
    Alert.alert(titulo, msg, [
      { text: "Não", style: "cancel", onPress: () => ok(false) },
      { text: "Sim", onPress: () => ok(true) },
    ]));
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

export function Secao({ titulo, children, acao }: { titulo: string; children: ReactNode; acao?: ReactNode }) {
  return (
    <View style={{ marginTop: 22 }}>
      <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 10 }}>
        <Text style={[fontes.subtitulo, { flex: 1 }]}>{titulo}</Text>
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
export function Campo({ rotulo, ...props }: TextInputProps & { rotulo: string }) {
  return (
    <View style={{ marginBottom: 14, flex: 1 }}>
      <Text style={[fontes.legenda, { marginBottom: 6 }]}>{rotulo}</Text>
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
