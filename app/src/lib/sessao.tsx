// Contexto de login: guarda a sessão e o perfil (cliente ou admin) para o app inteiro
import { Session } from "@supabase/supabase-js";
import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from "react";
import { removerPush } from "./push";
import { Perfil, supabase } from "./supabase";

type Ctx = {
  sessao: Session | null;
  perfil: Perfil | null;
  carregando: boolean;
  recarregarPerfil: () => Promise<void>;
  sair: () => Promise<void>;
};

const SessaoContext = createContext<Ctx>({
  sessao: null, perfil: null, carregando: true,
  recarregarPerfil: async () => {}, sair: async () => {},
});

export function SessaoProvider({ children }: { children: ReactNode }) {
  const [sessao, setSessao] = useState<Session | null>(null);
  const [perfil, setPerfil] = useState<Perfil | null>(null);
  const [carregando, setCarregando] = useState(true);

  const buscarPerfil = useCallback(async (s: Session | null) => {
    if (!s) { setPerfil(null); return; }
    const { data } = await supabase.from("profiles").select("*").eq("id", s.user.id).single();
    setPerfil(data as Perfil | null);
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      setSessao(data.session);
      await buscarPerfil(data.session);
      setCarregando(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_evento, s) => {
      setSessao(s);
      // fora do callback para não travar o cliente do Supabase
      setTimeout(() => buscarPerfil(s), 0);
    });
    return () => sub.subscription.unsubscribe();
  }, [buscarPerfil]);

  return (
    <SessaoContext.Provider
      value={{
        sessao, perfil, carregando,
        recarregarPerfil: () => buscarPerfil(sessao),
        sair: async () => {
          // desliga o push deste celular antes de sair (o próximo usuário não recebe avisos do anterior)
          if (perfil) await removerPush(perfil.id).catch(() => {});
          await supabase.auth.signOut();
          setPerfil(null);
        },
      }}>
      {children}
    </SessaoContext.Provider>
  );
}

export const useSessao = () => useContext(SessaoContext);
