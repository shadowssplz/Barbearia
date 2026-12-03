// Conexão com o Supabase (mesmo código para Android, iOS e Web)
import "react-native-url-polyfill/auto";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createClient } from "@supabase/supabase-js";
import { Platform } from "react-native";

// Valores vêm do arquivo .env (veja .env.example). A chave ANON é pública — pode ir no app.
const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? "";
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "";

if (!url || !anonKey) {
  console.warn("⚠️ Configure EXPO_PUBLIC_SUPABASE_URL e EXPO_PUBLIC_SUPABASE_ANON_KEY no arquivo .env");
}

export const supabase = createClient(url || "https://exemplo.supabase.co", anonKey || "chave", {
  auth: {
    // No celular a sessão fica no AsyncStorage; no navegador, no localStorage padrão
    storage: Platform.OS === "web" ? undefined : AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: Platform.OS === "web",
  },
});

// ---------- Tipos das tabelas usadas nas telas ----------
export type Perfil = {
  id: string; nome: string; telefone: string | null; role: "cliente" | "admin"; faltas: number;
  push_token?: string | null; // "endereço" do celular para notificação push (ver lib/push.ts)
};
export type Servico = { id: string; nome: string; descricao: string | null; preco: number; duracao_min: number; ordem: number; ativo: boolean };
export type Barbeiro = { id: string; nome: string; ativo: boolean };
export type StatusAgendamento = "agendado" | "confirmado" | "em_atendimento" | "concluido" | "cancelado" | "falta";
export type Agendamento = {
  id: string; cliente_id: string; barbeiro_id: string; servico_id: string;
  inicio: string; fim: string; valor: number; status: StatusAgendamento; origem: string;
  atraso_avisado_min: number; oferta_antecipar_para: string | null; justificativa: string | null;
  servicos?: { nome: string } | null; barbeiros?: { nome: string } | null;
  profiles?: { nome: string; telefone: string | null; faltas: number } | null;
};
export type Config = {
  id: number; nome_barbearia: string; fuso: string; intervalo_slot_min: number; tolerancia_min: number;
  atraso_max_min: number; dias_sugestao: number; horario_referencia: string | null;
  rfv_janela_dias: number; rfv_intervalo_dias: number; link_app: string | null;
  whatsapp_modo: "gratis" | "pago"; // gratis = WhatsApp só com janela de 24h aberta
  // vitrine (home): editáveis em Ajustes
  endereco: string | null; instagram: string | null; whatsapp_contato: string | null; sobre: string | null;
  historia: string | null; // texto da seção "Quem somos"
  // RFV: 'simples' = 4 segmentos com regras fixas (poucos clientes); 'completo' = os 9 por quintis
  rfv_modo: "simples" | "completo";
  rfv_dias_ativo: number; // no modo simples, quem veio até X dias conta como cliente ativo
};
export type Notificacao = { id: string; titulo: string; mensagem: string; dados: any; lida: boolean; criado_em: string };

/** Mensagem de erro amigável vinda do banco (raise exception) */
export const msgErro = (e: unknown) =>
  (e as { message?: string })?.message?.replace(/^.*exception:\s*/i, "") ?? "Algo deu errado";
