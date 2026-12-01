// Identidade visual: preto, branco e dourado
export const cores = {
  fundo: "#0A0A0A",
  cartao: "#141414",
  cartaoClaro: "#1E1E1E",
  borda: "#2A2A2A",
  dourado: "#D4AF37",
  douradoEscuro: "#A8862A",
  douradoSuave: "rgba(212,175,55,0.12)",
  branco: "#FFFFFF",
  texto: "#F5F5F5",
  textoSuave: "#A3A3A3",
  perigo: "#E5484D",
  sucesso: "#3FB950",
  aviso: "#F0B429",
};

export const raio = 14;
export const larguraMaxima = 960; // no site o conteúdo fica centralizado

export const fontes = {
  titulo: { fontSize: 26, fontWeight: "800" as const, color: cores.branco, letterSpacing: 0.5 },
  subtitulo: { fontSize: 18, fontWeight: "700" as const, color: cores.branco },
  corpo: { fontSize: 15, color: cores.texto },
  legenda: { fontSize: 13, color: cores.textoSuave },
};

export const corStatus: Record<string, string> = {
  agendado: cores.dourado,
  confirmado: cores.dourado,
  em_atendimento: "#58A6FF",
  concluido: cores.sucesso,
  cancelado: cores.textoSuave,
  falta: cores.perigo,
};

export const nomeStatus: Record<string, string> = {
  agendado: "Agendado",
  confirmado: "Confirmado",
  em_atendimento: "Em atendimento",
  concluido: "Concluído",
  cancelado: "Cancelado",
  falta: "Falta",
};
