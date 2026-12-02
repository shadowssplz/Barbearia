// Rota "/": a home da barbearia, para todo mundo (logado ou não).
// O conteúdo fica em components/SiteHome.tsx porque também aparece nas abas "Início".
import { SiteHome } from "@/components/SiteHome";

export default function Index() {
  return <SiteHome />;
}
