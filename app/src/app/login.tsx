// Login (cliente e admin usam a mesma tela; o sistema sabe quem é admin pelo perfil)
import { Link, router } from "expo-router";
import { useState } from "react";
import { Text } from "react-native";
import { avisar, Botao, Campo, Cartao, Tela } from "@/components/ui";
import { msgErro, supabase } from "@/lib/supabase";
import { cores, fontes } from "@/lib/tema";

export default function Login() {
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [enviando, setEnviando] = useState(false);

  async function entrar() {
    if (!email || !senha) return avisar("Preencha e-mail e senha");
    setEnviando(true);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password: senha });
    setEnviando(false);
    if (error) return avisar("Não foi possível entrar", error.message === "Invalid login credentials" ? "E-mail ou senha incorretos." : msgErro(error));
    router.replace("/");
  }

  async function esqueci() {
    if (!email) return avisar("Digite seu e-mail primeiro");
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase());
    avisar(error ? "Erro" : "Pronto!", error ? msgErro(error) : "Enviamos um link para redefinir sua senha.");
  }

  return (
    <Tela titulo="Entrar" subtitulo="Clientes e administradores">
      <Cartao style={{ marginTop: 12 }}>
        <Campo rotulo="E-mail" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" placeholder="voce@email.com" />
        <Campo rotulo="Senha" value={senha} onChangeText={setSenha} secureTextEntry placeholder="••••••" onSubmitEditing={entrar} />
        <Botao titulo="Entrar" onPress={entrar} carregando={enviando} />
        <Botao titulo="Esqueci minha senha" variante="texto" onPress={esqueci} style={{ marginTop: 6 }} />
      </Cartao>
      <Text style={[fontes.corpo, { textAlign: "center", marginTop: 10 }]}>
        Não tem conta? <Link href="/cadastro" style={{ color: cores.dourado, fontWeight: "700" }}>Cadastre-se</Link>
      </Text>
    </Tela>
  );
}
