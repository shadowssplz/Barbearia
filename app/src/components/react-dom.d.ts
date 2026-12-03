// Tipo mínimo do react-dom (já vem instalado pelo Expo para o site), só para o portal do Balao.web.tsx
declare module "react-dom" {
  import type { ReactNode, ReactPortal } from "react";
  export function createPortal(children: ReactNode, container: Element): ReactPortal;
}
