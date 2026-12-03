// Layout raiz: carrega as fontes da marca, provê a sessão de login e o tema escuro para todas as telas
import { Archivo_400Regular, Archivo_600SemiBold, Archivo_700Bold } from "@expo-google-fonts/archivo";
import { DMSerifDisplay_400Regular } from "@expo-google-fonts/dm-serif-display";
import { useFonts } from "expo-font";
import { DarkTheme, Stack, ThemeProvider } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { View } from "react-native";
import { DialogoGlobal } from "@/components/Dialogo";
import { RegistroPush } from "@/components/RegistroPush";
import { SessaoProvider } from "@/lib/sessao";
import { cores } from "@/lib/tema";

const tema = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: cores.fundo, card: cores.fundo, primary: cores.dourado, text: cores.branco, border: cores.borda },
};

export default function RootLayout() {
  // As fontes vêm dentro do app (não dependem de internet depois de instalado).
  // Os nomes aqui são os mesmos usados em lib/tema.ts -> familia.
  const [fontesProntas] = useFonts({
    DMSerifDisplay_400Regular,
    Archivo_400Regular,
    Archivo_600SemiBold,
    Archivo_700Bold,
  });

  // Enquanto as fontes carregam (frações de segundo), mostra só o fundo preto
  if (!fontesProntas) return <View style={{ flex: 1, backgroundColor: cores.preto }} />;

  return (
    <ThemeProvider value={tema}>
      <SessaoProvider>
        <StatusBar style="light" />
        {/* registra o push e trata toques nas notificações (só no celular) */}
        <RegistroPush />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: cores.fundo } }} />
        {/* caixa de aviso/confirmação centralizada, usada por avisar() e confirmar() */}
        <DialogoGlobal />
      </SessaoProvider>
    </ThemeProvider>
  );
}
