// Balão da Dica no SITE. Usa um "portal": desenha o balão direto no <body> da página,
// por cima de tudo, com posição fixa calculada a partir do ícone. Assim nenhum campo
// vizinho consegue cobrir o balão (no React Native Web cada View cria sua própria "camada").
import { createPortal } from "react-dom";
import { Text, View } from "react-native";
import { cores, familia } from "@/lib/tema";

export const LARGURA_BALAO = 270;

export function Balao({ texto, x, y }: { texto: string; x: number; y: number }) {
  return createPortal(
    <View pointerEvents="none" style={{
      // "fixed" = relativo à janela, não à rolagem da página
      position: "fixed" as any, left: x, top: y, width: LARGURA_BALAO, zIndex: 9999,
      padding: 12, borderRadius: 10, backgroundColor: "#1A1A1A", borderWidth: 1, borderColor: cores.douradoEscuro,
      shadowColor: "#000", shadowOpacity: 0.5, shadowRadius: 16, shadowOffset: { width: 0, height: 6 },
    }}>
      <Text style={{ color: cores.texto, fontFamily: familia.texto, fontSize: 13, lineHeight: 19 }}>{texto}</Text>
    </View>,
    document.body,
  );
}
