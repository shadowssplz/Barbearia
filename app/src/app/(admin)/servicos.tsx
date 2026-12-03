// Lugar fácil para o admin trocar preços, duração e mostrar/esconder categorias.
// Chave "Visível": esconde a categoria dos clientes sem perder nada (dá para religar depois).
// Botão "Excluir": apaga de vez — só funciona se a categoria nunca foi usada em um agendamento.
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import { avisar, Botao, Campo, Cartao, confirmar, Dica, estilos, Interruptor, Secao, Tela } from "@/components/ui";
import { msgErro, Servico, supabase } from "@/lib/supabase";
import { fontes } from "@/lib/tema";

// guardamos preço e duração como texto enquanto o admin digita
type Linha = Servico & { precoTxt: string; duracaoTxt: string; alterado?: boolean };

const paraLinha = (s: Servico): Linha => ({ ...s, precoTxt: Number(s.preco).toFixed(2).replace(".", ","), duracaoTxt: String(s.duracao_min) });
const numeroBR = (t: string) => Number(t.replace(/\./g, "").replace(",", "."));

export default function ServicosAdmin() {
  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [salvando, setSalvando] = useState(false);
  const [novo, setNovo] = useState({ nome: "", preco: "", duracao: "30" });

  const carregar = useCallback(async () => {
    const { data } = await supabase.from("servicos").select("*").order("ordem");
    setLinhas(((data as Servico[]) ?? []).map(paraLinha));
  }, []);
  useFocusEffect(useCallback(() => { carregar(); }, [carregar]));

  const mudar = (id: string, campo: Partial<Linha>) =>
    setLinhas((ls) => ls.map((l) => (l.id === id ? { ...l, ...campo, alterado: true } : l)));

  async function salvarTudo() {
    const alteradas = linhas.filter((l) => l.alterado);
    for (const l of alteradas) {
      const preco = numeroBR(l.precoTxt), duracao = parseInt(l.duracaoTxt, 10);
      if (!(preco >= 0) || !(duracao > 0)) return avisar("Valor inválido", `Confira preço e duração de "${l.nome}".`);
    }
    setSalvando(true);
    for (const l of alteradas) {
      const { error } = await supabase.from("servicos").update({
        nome: l.nome.trim(), preco: numeroBR(l.precoTxt), duracao_min: parseInt(l.duracaoTxt, 10), ativo: l.ativo, ordem: l.ordem,
      }).eq("id", l.id);
      if (error) { setSalvando(false); return avisar("Erro ao salvar " + l.nome, msgErro(error)); }
    }
    setSalvando(false);
    avisar("Preços atualizados ✅", "Clientes já veem os novos valores no app, no site e no WhatsApp.");
    carregar();
  }

  async function adicionar() {
    if (!novo.nome.trim() || !(numeroBR(novo.preco) >= 0)) return avisar("Preencha nome e preço");
    const { error } = await supabase.from("servicos").insert({
      nome: novo.nome.trim(), preco: numeroBR(novo.preco), duracao_min: parseInt(novo.duracao, 10) || 30,
      ordem: linhas.length + 1,
    });
    if (error) return avisar("Erro", msgErro(error));
    setNovo({ nome: "", preco: "", duracao: "30" });
    carregar();
  }

  async function mover(i: number, dir: -1 | 1) {
    const j = i + dir;
    if (j < 0 || j >= linhas.length) return;
    const copia = [...linhas];
    [copia[i], copia[j]] = [copia[j], copia[i]];
    setLinhas(copia.map((l, k) => ({ ...l, ordem: k + 1, alterado: l.alterado || l.ordem !== k + 1 })));
  }

  // Exclui de verdade. Se a categoria já tem agendamentos (ou lista de espera) ligados a ela,
  // o banco não deixa apagar (erro 23503 = "ainda é usada em outra tabela") para não estragar o
  // histórico e o RFV. Nesse caso orientamos a só desligar a chave "Visível".
  async function excluir(l: Linha) {
    if (!(await confirmar(`Excluir "${l.nome}"?`, "Ela é apagada de vez e não dá para desfazer. Se quiser só tirar do ar por um tempo, use a chave Visível.",
      { sim: "Excluir", nao: "Voltar", perigo: true }))) return;
    const { error } = await supabase.from("servicos").delete().eq("id", l.id);
    if (error?.code === "23503") {
      const esconder = await confirmar("Essa categoria tem histórico",
        `"${l.nome}" já foi usada em agendamentos, então não pode ser apagada (o histórico e o RFV dependem dela). Quer escondê-la dos clientes?`,
        { sim: "Esconder", nao: "Voltar" });
      if (!esconder) return;
      const r = await supabase.from("servicos").update({ ativo: false }).eq("id", l.id);
      if (r.error) return avisar("Erro", msgErro(r.error));
      avisar("Categoria escondida", "Ela não aparece mais para os clientes. Para voltar, ligue a chave Visível.");
      return carregar();
    }
    if (error) return avisar("Erro", msgErro(error));
    avisar("Categoria excluída");
    carregar();
  }

  const pendentes = linhas.some((l) => l.alterado);

  return (
    <Tela titulo="Serviços e preços" subtitulo="Altere os valores e toque em Salvar"
      direita={<Botao titulo="Salvar" icone="save-outline" onPress={salvarTudo} carregando={salvando} desabilitado={!pendentes} pequeno />}>
      {linhas.map((l, i) => (
        <Cartao key={l.id} destaque={l.alterado} style={{ opacity: l.ativo ? 1 : 0.55 }}>
          <View style={[estilos.linha, { gap: 10 }]}>
            <View style={{ flex: 1 }}>
              <Campo rotulo="Categoria" value={l.nome} onChangeText={(t) => mudar(l.id, { nome: t })} />
            </View>
            <View style={{ alignItems: "center" }}>
              <View style={estilos.linha}>
                <Text style={fontes.legenda}>Visível</Text>
                <Dica texto="Ligado: a categoria aparece para os clientes no app, no site e no WhatsApp. Desligado: some para os clientes, mas o histórico e o RFV continuam. Dá para religar quando quiser. Lembre de tocar em Salvar." />
              </View>
              <Interruptor valor={l.ativo} aoMudar={(v) => mudar(l.id, { ativo: v })} />
            </View>
          </View>
          <View style={[estilos.linha, { gap: 10 }]}>
            <Campo rotulo="Preço (R$)" value={l.precoTxt} keyboardType="decimal-pad" onChangeText={(t) => mudar(l.id, { precoTxt: t })} />
            <Campo rotulo="Duração (min)" value={l.duracaoTxt} keyboardType="number-pad" onChangeText={(t) => mudar(l.id, { duracaoTxt: t })} />
          </View>
          <View style={[estilos.linha, { gap: 6 }]}>
            <Botao titulo="▲" variante="texto" pequeno onPress={() => mover(i, -1)} />
            <Botao titulo="▼" variante="texto" pequeno onPress={() => mover(i, 1)} />
            <View style={{ flex: 1 }} />
            {!l.ativo && <Text style={[fontes.legenda, { marginRight: 8 }]}>Escondida dos clientes</Text>}
            <Botao titulo="Excluir" icone="trash-outline" variante="perigo" pequeno onPress={() => excluir(l)} />
          </View>
        </Cartao>
      ))}

      <Secao titulo="Nova categoria">
        <Cartao>
          <Campo rotulo="Nome" value={novo.nome} onChangeText={(t) => setNovo({ ...novo, nome: t })} placeholder="Ex: Hidratação" />
          <View style={[estilos.linha, { gap: 10 }]}>
            <Campo rotulo="Preço (R$)" value={novo.preco} keyboardType="decimal-pad" onChangeText={(t) => setNovo({ ...novo, preco: t })} placeholder="30,00" />
            <Campo rotulo="Duração (min)" value={novo.duracao} keyboardType="number-pad" onChangeText={(t) => setNovo({ ...novo, duracao: t })} />
          </View>
          <Botao titulo="Adicionar" variante="contorno" icone="add" onPress={adicionar} />
        </Cartao>
      </Secao>
    </Tela>
  );
}
