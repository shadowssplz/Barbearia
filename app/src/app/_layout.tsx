// Layout raiz: provê a sessão de login e o tema escuro para todas as telas
import { DarkTheme, Stack, ThemeProvider } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { RegistroPush } from "@/components/RegistroPush";
import { SessaoProvider } from "@/lib/sessao";
import { cores } from "@/lib/tema";

const tema = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: cores.fundo, card: cores.fundo, primary: cores.dourado, text: cores.branco, border: cores.borda },
};

export default function RootLayout() {
  return (
    <ThemeProvider value={tema}>
      <SessaoProvider>
        <StatusBar style="light" />
        {/* registra o push e trata toques nas notificações (só no celular) */}
        <RegistroPush />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: cores.fundo } }} />
      </SessaoProvider>
    </ThemeProvider>
  );
}
