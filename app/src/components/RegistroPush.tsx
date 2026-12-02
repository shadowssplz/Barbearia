// Componente "invisível" montado no layout raiz.
// Quando um CLIENTE faz login no celular: registra o push e passa a ouvir os toques
// nas notificações para abrir a tela certa. Não desenha nada na tela.
import * as Notifications from "expo-notifications";
import { router } from "expo-router";
import { useEffect } from "react";
import { Platform } from "react-native";
import { registrarPush, rotaDaNotificacao } from "@/lib/push";
import { useSessao } from "@/lib/sessao";

export function RegistroPush() {
  const { perfil } = useSessao();

  // 1) Registrar o token quando o cliente logar (admin não recebe push de cliente)
  useEffect(() => {
    if (!perfil || perfil.role !== "cliente") return;
    registrarPush(perfil.id, perfil.push_token ?? null);
  }, [perfil]);

  // 2) Ouvir o toque na notificação
  useEffect(() => {
    if (Platform.OS === "web") return;

    const abrir = (resposta: Notifications.NotificationResponse | null) => {
      if (!resposta) return;
      const dados = resposta.notification.request.content.data as Record<string, unknown> | undefined;
      router.push(rotaDaNotificacao(dados));
    };

    // App estava FECHADO e foi aberto pelo toque na notificação
    abrir(Notifications.getLastNotificationResponse());
    // App já estava aberto ou em segundo plano
    const sub = Notifications.addNotificationResponseReceivedListener(abrir);
    return () => sub.remove();
  }, []);

  return null;
}
