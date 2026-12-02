// =====================================================================
//  Identidade visual da T. A Barbearia: preto, branco e dourado.
//  O dourado imita o "letreiro em folha de ouro" das vitrines de barbearia
//  antigas — por isso a fonte de títulos é uma serifada de letreiro
//  (DM Serif Display) e o texto corrido é uma sem serifa firme (Archivo).
// =====================================================================
export const cores = {
  preto: "#000000",          // fundo da vitrine (hero) — preto puro, como vidro à noite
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

// Nomes das fontes carregadas em app/_layout.tsx (useFonts)
export const familia = {
  letreiro: "DMSerifDisplay_400Regular", // títulos e o monograma "T. A"
  texto: "Archivo_400Regular",
  textoMedio: "Archivo_600SemiBold",
  textoForte: "Archivo_700Bold",
};

export const fontes = {
  titulo: { fontSize: 30, fontFamily: familia.letreiro, color: cores.branco },
  subtitulo: { fontSize: 18, fontFamily: familia.textoForte, color: cores.branco },
  corpo: { fontSize: 15, fontFamily: familia.texto, color: cores.texto, lineHeight: 22 },
  legenda: { fontSize: 13, fontFamily: familia.texto, color: cores.textoSuave, lineHeight: 18 },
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
