// Lugar fácil para o admin trocar preços, duração e ativar/desativar categorias
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import { avisar, Botao, Campo, Cartao, confirmar, estilos, Interruptor, Secao, Tela } from "@/components/ui";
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

  async function excluir(l: Linha) {
    if (!(await confirmar(`Desativar "${l.nome}"?`, "Ela some para os clientes, mas o histórico é mantido."))) return;
    mudar(l.id, { ativo: false });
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
              <Text style={fontes.legenda}>Ativo</Text>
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
            {l.ativo && <Botao titulo="Desativar" variante="perigo" pequeno onPress={() => excluir(l)} />}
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
