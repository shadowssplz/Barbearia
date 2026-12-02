// =====================================================================
//  Notificações push (grátis) — o substituto do WhatsApp para avisos que a
//  barbearia manda primeiro (falta, vaga para adiantar, campanha RFV).
//
//  Como funciona, em 4 passos:
//   1. O app pede permissão ao cliente para mostrar notificações.
//   2. O Expo devolve um "endereço" único deste celular: o push token
//      (ex.: ExponentPushToken[xxxxxxxx]).
//   3. Salvamos esse token no perfil do cliente (profiles.push_token).
//   4. Quando o banco cria uma notificação, a Edge Function whatsapp-dispatch
//      manda para esse token pelo serviço gratuito do Expo, e o aviso aparece
//      no celular mesmo com o app fechado.
//
//  Limitações importantes:
//   • Não funciona no site (navegador) nem em emulador — lá o cliente vê os
//     avisos na aba "Avisos".
//   • No Android, o app Expo Go NÃO recebe push desde o SDK 53. Para testar
//     push no Android é preciso um "development build" (veja o README).
//   • Precisa de um projectId do EAS: rode `npx eas init` uma vez na pasta app/.
// =====================================================================
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { supabase } from "./supabase";
import { cores } from "./tema";

// Com o app ABERTO, a notificação também aparece como banner no topo
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/** Pede permissão, pega o token deste celular e salva no perfil. Devolve o token ou null. */
export async function registrarPush(perfilId: string, tokenAtual: string | null): Promise<string | null> {
  // Push só existe em celular de verdade (não no site, não em emulador)
  if (Platform.OS === "web" || !Device.isDevice) return null;

  // Android: cria o canal "avisos" (o mesmo nome que a Edge Function usa em channelId)
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("avisos", {
      name: "Avisos da barbearia",
      importance: Notifications.AndroidImportance.HIGH,
      lightColor: cores.dourado,
      vibrationPattern: [0, 250, 150, 250],
    });
  }

  // 1. Permissão: só pergunta se ainda não respondeu
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== "granted") status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== "granted") return null; // cliente recusou: segue só com a aba Avisos

  // 2. Token: precisa do projectId do EAS (criado por `npx eas init`)
  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) {
    console.warn("Push desativado: rode `npx eas init` na pasta app/ para gerar o projectId.");
    return null;
  }

  try {
    const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
    // 3. Só grava no banco se mudou (evita escrita a cada abertura do app)
    if (token !== tokenAtual) {
      await supabase.from("profiles").update({ push_token: token }).eq("id", perfilId);
    }
    return token;
  } catch (e) {
    // Ex.: Expo Go no Android, sem internet, ou Google Play Services ausente
    console.warn("Não foi possível obter o push token:", e);
    return null;
  }
}

/** Ao sair da conta, desliga o push deste celular (para o próximo usuário não receber avisos do anterior). */
export async function removerPush(perfilId: string) {
  if (Platform.OS === "web") return;
  await supabase.from("profiles").update({ push_token: null }).eq("id", perfilId);
}

/** Para onde levar o cliente quando ele toca na notificação */
export function rotaDaNotificacao(dados: Record<string, unknown> | undefined): "/meus" | "/avisos" | "/agendar" {
  if (dados?.tipo === "antecipar") return "/meus";   // oferta de adiantar: tela com o botão "Adiantar"
  if (dados?.tipo === "rfv") return "/agendar";      // campanha: direto para agendar
  return "/avisos";                                 // falta e demais avisos
}
