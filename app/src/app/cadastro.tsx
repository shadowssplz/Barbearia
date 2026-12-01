// Cadastro do cliente. O WhatsApp é obrigatório: é por ele que o bot reconhece o cliente.
import { Link, router } from "expo-router";
import { useState } from "react";
import { Text } from "react-native";
import { avisar, Botao, Campo, Cartao, Tela } from "@/components/ui";
import { normalizarTelefone } from "@/lib/formato";
import { msgErro, supabase } from "@/lib/supabase";
import { cores, fontes } from "@/lib/tema";

export default function Cadastro() {
  const [nome, setNome] = useState("");
  const [telefone, setTelefone] = useState("");
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [enviando, setEnviando] = useState(false);

  async function cadastrar() {
    const tel = normalizarTelefone(telefone);
    if (nome.trim().length < 2) return avisar("Informe seu nome");
    if (tel.length < 12) return avisar("WhatsApp inválido", "Use DDD + número. Ex: (85) 99999-8888");
    if (senha.length < 6) return avisar("Senha muito curta", "Use pelo menos 6 caracteres.");

    setEnviando(true);
    const { data, error } = await supabase.auth.signUp({
      email: email.trim().toLowerCase(),
      password: senha,
      options: { data: { nome: nome.trim(), telefone: tel } }, // o banco cria o perfil com esses dados
    });
    setEnviando(false);

    if (error) {
      const duplicado = /duplicate|unique|already|database error/i.test(error.message);
      return avisar("Não foi possível cadastrar", duplicado ? "Esse e-mail ou WhatsApp já está cadastrado." : msgErro(error));
    }
    if (!data.session) {
      avisar("Quase lá!", "Confirme seu e-mail pelo link que enviamos e depois faça login.");
      return router.replace("/login");
    }
    router.replace("/");
  }

  return (
    <Tela titulo="Criar conta" subtitulo="Leva 30 segundos">
      <Cartao style={{ marginTop: 12 }}>
        <Campo rotulo="Nome completo" value={nome} onChangeText={setNome} placeholder="Seu nome" />
        <Campo rotulo="WhatsApp" value={telefone} onChangeText={setTelefone} keyboardType="phone-pad" placeholder="(85) 99999-8888" />
        <Campo rotulo="E-mail" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" placeholder="voce@email.com" />
        <Campo rotulo="Senha" value={senha} onChangeText={setSenha} secureTextEntry placeholder="mínimo 6 caracteres" />
        <Botao titulo="Criar conta" onPress={cadastrar} carregando={enviando} />
      </Cartao>
      <Text style={[fontes.corpo, { textAlign: "center", marginTop: 10 }]}>
        Já tem conta? <Link href="/login" style={{ color: cores.dourado, fontWeight: "700" }}>Entrar</Link>
      </Text>
    </Tela>
  );
}
