// Dados do cliente (nome e WhatsApp usados pelo bot) e sair
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Text } from "react-native";
import { avisar, Botao, Campo, Cartao, Tela } from "@/components/ui";
import { normalizarTelefone, telefoneBonito } from "@/lib/formato";
import { useSessao } from "@/lib/sessao";
import { msgErro, supabase } from "@/lib/supabase";
import { fontes } from "@/lib/tema";

export default function PerfilTela() {
  const { perfil, sessao, recarregarPerfil, sair } = useSessao();
  const [nome, setNome] = useState("");
  const [telefone, setTelefone] = useState("");
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    setNome(perfil?.nome ?? "");
    setTelefone(telefoneBonito(perfil?.telefone));
  }, [perfil]);

  async function salvar() {
    if (!perfil) return;
    setSalvando(true);
    const { error } = await supabase.from("profiles")
      .update({ nome: nome.trim(), telefone: normalizarTelefone(telefone) }).eq("id", perfil.id);
    setSalvando(false);
    if (error) return avisar("Erro", /unique|duplicate/i.test(error.message) ? "Esse WhatsApp já está em outra conta." : msgErro(error));
    await recarregarPerfil();
    avisar("Dados salvos!");
  }

  return (
    <Tela titulo="Meu perfil" subtitulo={sessao?.user.email}>
      <Cartao style={{ marginTop: 12 }}>
        <Campo rotulo="Nome" value={nome} onChangeText={setNome} />
        <Campo rotulo="WhatsApp (o bot reconhece você por ele)" value={telefone} onChangeText={setTelefone} keyboardType="phone-pad" />
        <Botao titulo="Salvar" onPress={salvar} carregando={salvando} />
      </Cartao>
      <Text style={[fontes.legenda, { marginVertical: 10 }]}>
        Dica: mande "oi" no WhatsApp da barbearia para agendar, remarcar ou cancelar por lá também.
      </Text>
      <Botao titulo="Sair da conta" variante="perigo" icone="log-out-outline" onPress={async () => { router.replace("/"); await sair(); }} />
    </Tela>
  );
}
