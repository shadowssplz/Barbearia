// Barra de abas dourada usada pelas áreas do cliente e do admin, com proteção de acesso
import { Ionicons } from "@expo/vector-icons";
import { Redirect } from "expo-router";
import { Tabs } from "expo-router/js-tabs";
import { useSessao } from "@/lib/sessao";
import { cores, familia } from "@/lib/tema";
import { Carregando } from "./ui";

export type Aba = { nome: string; titulo: string; icone: keyof typeof Ionicons.glyphMap };

export function AbasLayout({ abas, exigeAdmin }: { abas: Aba[]; exigeAdmin?: boolean }) {
  const { sessao, perfil, carregando } = useSessao();

  if (carregando || (sessao && !perfil)) return <Carregando />;
  if (!sessao || !perfil) return <Redirect href="/login" />;
  if (exigeAdmin && perfil.role !== "admin") return <Redirect href="/inicio" />;
  if (!exigeAdmin && perfil.role === "admin") return <Redirect href="/agenda" />;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: cores.dourado,
        tabBarInactiveTintColor: "#6B6B6B",
        tabBarStyle: { backgroundColor: "#050505", borderTopColor: cores.borda },
        tabBarLabelStyle: { fontFamily: familia.textoMedio, fontSize: 11 },
      }}>
      {abas.map((a) => (
        <Tabs.Screen key={a.nome} name={a.nome}
          options={{ title: a.titulo, tabBarIcon: ({ color, size }) => <Ionicons name={a.icone} color={color as string} size={size} /> }} />
      ))}
    </Tabs>
  );
}
