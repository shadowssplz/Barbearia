import { AbasLayout } from "@/components/AbasLayout";

export default function ClienteLayout() {
  return (
    <AbasLayout abas={[
      { nome: "inicio", titulo: "Início", icone: "home" },
      { nome: "agendar", titulo: "Agendar", icone: "cut" },
      { nome: "meus", titulo: "Meus horários", icone: "calendar" },
      { nome: "avisos", titulo: "Avisos", icone: "notifications" },
      { nome: "perfil", titulo: "Perfil", icone: "person" },
    ]} />
  );
}
