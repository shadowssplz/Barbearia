// Caixa de mensagem própria do app (substitui o alert/confirm do navegador e o Alert do celular).
// Fica centralizada na tela, com fundo escurecido, nas cores da marca.
//
// Como funciona:
//  - <DialogoGlobal /> fica montado uma única vez no _layout.tsx (raiz do app).
//  - As funções avisar() e confirmar() de ui.tsx chamam abrirDialogo() daqui.
//  - Se vierem duas mensagens seguidas, elas entram numa fila e aparecem uma de cada vez.
import { Ionicons } from "@expo/vector-icons";
import { useEffect, useRef, useState } from "react";
import { Animated, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { cores, familia } from "@/lib/tema";

export type PedidoDialogo = {
  titulo: string;
  mensagem?: string;
  tipo: "aviso" | "confirmar";
  textoSim?: string;   // botão principal  (padrão: "Ok" no aviso, "Sim" no confirmar)
  textoNao?: string;   // botão secundário (só no confirmar; padrão: "Voltar")
  perigo?: boolean;    // pinta o botão principal de vermelho (cancelar, excluir...)
  responder: (sim: boolean) => void;
};

// "ponte" entre as funções soltas (avisar/confirmar) e o componente montado na tela
let mostrar: ((p: PedidoDialogo) => void) | null = null;

/** Abre o diálogo. Retorna false se o <DialogoGlobal/> ainda não estiver na tela. */
export function abrirDialogo(p: PedidoDialogo) {
  if (!mostrar) return false;
  mostrar(p);
  return true;
}

// Ícone escolhido pelo conteúdo: erro = vermelho, pergunta = dourado, resto = check dourado
function iconeDe(p: PedidoDialogo): { nome: keyof typeof Ionicons.glyphMap; cor: string } {
  if (/^erro|inválid|não foi/i.test(p.titulo)) return { nome: "alert-circle-outline", cor: cores.perigo };
  if (p.tipo === "confirmar") return { nome: p.perigo ? "warning-outline" : "help-circle-outline", cor: p.perigo ? cores.perigo : cores.dourado };
  return { nome: "checkmark-circle-outline", cor: cores.dourado };
}

export function DialogoGlobal() {
  const [fila, setFila] = useState<PedidoDialogo[]>([]);
  const atual = fila[0];
  const escala = useRef(new Animated.Value(0.92)).current;

  // registra a ponte enquanto o componente existir
  useEffect(() => {
    mostrar = (p) => setFila((f) => [...f, p]);
    return () => { mostrar = null; };
  }, []);

  // pequena animação de "crescer" toda vez que um diálogo novo aparece
  useEffect(() => {
    if (!atual) return;
    escala.setValue(0.92);
    Animated.spring(escala, { toValue: 1, useNativeDriver: true, speed: 22, bounciness: 6 }).start();
  }, [atual, escala]);

  function fechar(sim: boolean) {
    if (!atual) return;
    atual.responder(sim);
    setFila((f) => f.slice(1)); // mostra o próximo da fila, se houver
  }

  if (!atual) return null;
  const icone = iconeDe(atual);
  const confirmar = atual.tipo === "confirmar";
  const corPrincipal = atual.perigo ? cores.perigo : cores.dourado;

  return (
    <Modal transparent visible animationType="fade" onRequestClose={() => fechar(false)} statusBarTranslucent>
      {/* tocar fora fecha como "não" */}
      <Pressable style={e.fundo} onPress={() => fechar(false)} accessibilityLabel="Fechar">
        {/* o Pressable de dentro impede que o toque na caixa feche o diálogo */}
        <Pressable onPress={() => {}} style={{ width: "100%", maxWidth: 400 }}>
          <Animated.View style={[e.caixa, { transform: [{ scale: escala }] }]} accessibilityRole="alert">
            <View style={[e.selo, { borderColor: icone.cor }]}>
              <Ionicons name={icone.nome} size={30} color={icone.cor} />
            </View>
            <Text style={e.titulo}>{atual.titulo}</Text>
            {atual.mensagem ? <Text style={e.mensagem}>{atual.mensagem}</Text> : null}

            <View style={[e.botoes, !confirmar && { justifyContent: "center" }]}>
              {confirmar && (
                <Pressable onPress={() => fechar(false)}
                  style={({ pressed, hovered }: any) => [e.botao, e.botaoSecundario, (pressed || hovered) && { borderColor: cores.textoSuave }]}>
                  <Text style={[e.textoBotao, { color: cores.texto }]}>{atual.textoNao ?? "Voltar"}</Text>
                </Pressable>
              )}
              <Pressable onPress={() => fechar(true)}
                style={({ pressed }) => [e.botao, { backgroundColor: corPrincipal, borderColor: corPrincipal, opacity: pressed ? 0.85 : 1 },
                  !confirmar && { flex: 0, minWidth: 140 }]}>
                <Text style={[e.textoBotao, { color: atual.perigo ? cores.branco : "#0A0A0A" }]}>
                  {atual.textoSim ?? (confirmar ? "Sim" : "Ok")}
                </Text>
              </Pressable>
            </View>
          </Animated.View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const e = StyleSheet.create({
  fundo: { flex: 1, backgroundColor: "rgba(0,0,0,0.72)", alignItems: "center", justifyContent: "center", padding: 24 },
  caixa: {
    backgroundColor: cores.cartao, borderRadius: 18, borderWidth: 1, borderColor: cores.douradoEscuro,
    paddingHorizontal: 24, paddingTop: 26, paddingBottom: 20, alignItems: "center",
    shadowColor: "#000", shadowOpacity: 0.6, shadowRadius: 30, shadowOffset: { width: 0, height: 12 }, elevation: 12,
  },
  selo: { width: 58, height: 58, borderRadius: 29, borderWidth: 1.5, alignItems: "center", justifyContent: "center", marginBottom: 14 },
  titulo: { color: cores.branco, fontFamily: familia.letreiro, fontSize: 24, textAlign: "center", lineHeight: 30 },
  mensagem: { color: cores.textoSuave, fontFamily: familia.texto, fontSize: 15, lineHeight: 22, textAlign: "center", marginTop: 10 },
  botoes: { flexDirection: "row", gap: 10, marginTop: 22, width: "100%" },
  botao: { flex: 1, paddingVertical: 13, borderRadius: 12, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  botaoSecundario: { backgroundColor: "transparent", borderColor: cores.borda },
  textoBotao: { fontFamily: familia.textoForte, fontSize: 15 },
});
