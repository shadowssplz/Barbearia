import { AbasLayout } from "@/components/AbasLayout";

export default function AdminLayout() {
  return (
    <AbasLayout exigeAdmin abas={[
      { nome: "site", titulo: "Início", icone: "home" },
      { nome: "agenda", titulo: "Agenda", icone: "calendar" },
      { nome: "servicos", titulo: "Preços", icone: "pricetags" },
      { nome: "rfv", titulo: "RFV", icone: "stats-chart" },
      { nome: "comissoes", titulo: "Comissões", icone: "wallet" },
      { nome: "ajustes", titulo: "Ajustes", icone: "settings" },
    ]} />
  );
}
