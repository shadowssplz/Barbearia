// Formatação de datas e dinheiro sempre no fuso da barbearia (padrão: Fortaleza)
export const FUSO = "America/Fortaleza";

export const dinheiro = (v: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(v) || 0);

export const hora = (iso: string, fuso = FUSO) =>
  new Intl.DateTimeFormat("pt-BR", { timeZone: fuso, hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

/** "ter 02/12 às 14:30" */
export const dataHora = (iso: string, fuso = FUSO) => `${diaCurtoDeISO(iso, fuso)} às ${hora(iso, fuso)}`;

/** "ter 02/12" a partir de um timestamp */
export const diaCurtoDeISO = (iso: string, fuso = FUSO) => diaCurto(diaNoFuso(new Date(iso), fuso));

/** "AAAA-MM-DD" do instante informado, no fuso da barbearia */
export const diaNoFuso = (d: Date, fuso = FUSO) => new Intl.DateTimeFormat("en-CA", { timeZone: fuso }).format(d);

export const hoje = (fuso = FUSO) => diaNoFuso(new Date(), fuso);

export function somarDias(ymd: string, n: number) {
  const d = new Date(ymd + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** "ter 02/12" a partir de "AAAA-MM-DD" */
export function diaCurto(ymd: string) {
  const d = new Date(ymd + "T12:00:00Z");
  return `${SEMANA[d.getUTCDay()]} ${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;
}

export const diaSemana = (ymd: string) => SEMANA[new Date(ymd + "T12:00:00Z").getUTCDay()];

/** Deixa só números e coloca o 55 do Brasil quando faltar */
export function normalizarTelefone(t: string) {
  const d = t.replace(/\D/g, "");
  return d.length === 10 || d.length === 11 ? "55" + d : d;
}

/** "5585999998888" -> "(85) 99999-8888" */
export function telefoneBonito(t?: string | null) {
  if (!t) return "";
  const d = t.replace(/^55/, "");
  return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : t;
}
