// Comissões: quanto cada barbeiro produziu no período e quanto recebe de percentual.
//
// De onde vêm os números (tudo calculado no banco, funções producao() e fechamentos()):
//  - agendamentos CONCLUÍDOS (na Agenda, botão "Concluir");
//  - atendimentos AVULSOS (cliente que chegou sem marcar), lançados aqui embaixo.
// O período (semanal, quinzenal ou mensal) e o percentual de cada barbeiro ficam no fim da tela.
// A mesma conta vai para a planilha Google (ver docs/PLANILHA_GOOGLE.md).
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { Linking, Platform, Pressable, Text, TextInput, View } from "react-native";
import { avisar, Botao, Campo, Cartao, Chip, confirmar, estilos, Secao, Tela, Vazio } from "@/components/ui";
import { diaCurto, dinheiro, hoje, somarDias } from "@/lib/formato";
import { msgErro, supabase } from "@/lib/supabase";
import { cores, familia, fontes } from "@/lib/tema";

type Barbeiro = { id: string; nome: string; ativo: boolean; comissao_pct: number };
type Servico = { id: string; nome: string; preco: number; ativo: boolean };
type Producao = { dia: string; barbeiro_id: string; barbeiro: string; servico: string; qtd: number; valor: number };
type Fechamento = { barbeiro_id: string; atendimentos: number; valor: number; pct: number; comissao: number };
type Avulso = { id: string; dia: string; valor: number; cliente_nome: string | null; barbeiros: { nome: string } | null; servicos: { nome: string } | null };
type Periodo = { inicio: string; fim: string };

const DIAS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const NOME_PERIODO = { semanal: "Semana", quinzenal: "Quinzena", mensal: "Mês" } as const;

export default function Comissoes() {
  const [periodo, setPeriodo] = useState<Periodo | null>(null);
  const [barbeiros, setBarbeiros] = useState<Barbeiro[]>([]);
  const [servicos, setServicos] = useState<Servico[]>([]);
  const [producao, setProducao] = useState<Producao[]>([]);
  const [fechamentos, setFechamentos] = useState<Fechamento[]>([]);
  const [avulsos, setAvulsos] = useState<Avulso[]>([]);
  const [cfg, setCfg] = useState<{ comissao_periodo: keyof typeof NOME_PERIODO; comissao_inicio_semana: number } | null>(null);
  const [carregando, setCarregando] = useState(false);

  // ---------- carregar ----------
  // Busca o período que contém "dia" e tudo o que caiu nele
  const carregar = useCallback(async (dia?: string) => {
    setCarregando(true);
    const p = await supabase.rpc("periodo_de", { p_dia: dia ?? periodo?.inicio ?? hoje() }).single<Periodo>();
    if (p.error || !p.data) { setCarregando(false); return avisar("Erro", msgErro(p.error)); }
    const { inicio, fim } = p.data;
    const [b, s, pr, f, a, c] = await Promise.all([
      supabase.from("barbeiros").select("id, nome, ativo, comissao_pct").order("nome"),
      supabase.from("servicos").select("id, nome, preco, ativo").order("ordem"),
      supabase.rpc("producao", { p_de: inicio, p_ate: fim }),
      supabase.rpc("fechamentos", { p_de: inicio, p_ate: fim }),
      supabase.from("atendimentos_avulsos").select("id, dia, valor, cliente_nome, barbeiros(nome), servicos(nome)")
        .gte("dia", inicio).lte("dia", fim).order("dia", { ascending: false }),
      supabase.from("config").select("comissao_periodo, comissao_inicio_semana").eq("id", 1).single(),
    ]);
    setCarregando(false);
    const erro = b.error ?? s.error ?? pr.error ?? f.error ?? a.error ?? c.error;
    if (erro) return avisar("Erro", msgErro(erro));
    setPeriodo(p.data);
    setBarbeiros(b.data ?? []);
    setServicos(s.data ?? []);
    setProducao((pr.data ?? []) as Producao[]);
    setFechamentos((f.data ?? []) as Fechamento[]);
    setAvulsos((a.data ?? []) as unknown as Avulso[]);
    setCfg(c.data as any);
  }, [periodo?.inicio]);

  // ao abrir a aba: período atual
  useFocusEffect(useCallback(() => { carregar(hoje()); }, [])); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- contas para exibir ----------
  // barbeiros que aparecem: os ativos + quem produziu no período (mesmo inativo)
  const visiveis = barbeiros.filter((b) => b.ativo || fechamentos.some((f) => f.barbeiro_id === b.id));
  const totalValor = fechamentos.reduce((s, f) => s + Number(f.valor), 0);
  const totalAtend = fechamentos.reduce((s, f) => s + f.atendimentos, 0);

  // produção agrupada por dia -> barbeiro (para a lista "Por dia")
  const porDia = useMemo(() => {
    const m = new Map<string, Map<string, { nome: string; qtd: number; valor: number; itens: string[] }>>();
    for (const p of producao) {
      if (!m.has(p.dia)) m.set(p.dia, new Map());
      const dia = m.get(p.dia)!;
      const atual = dia.get(p.barbeiro_id) ?? { nome: p.barbeiro, qtd: 0, valor: 0, itens: [] };
      atual.qtd += p.qtd; atual.valor += Number(p.valor); atual.itens.push(`${p.qtd} ${p.servico}`);
      dia.set(p.barbeiro_id, atual);
    }
    return [...m.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)); // mais recente primeiro
  }, [producao]);

  const ehAtual = periodo ? hoje() >= periodo.inicio && hoje() <= periodo.fim : false;
  const nomePeriodo = cfg ? NOME_PERIODO[cfg.comissao_periodo] : "Período";

  return (
    <Tela titulo="Comissões" subtitulo="Produção e percentual de cada barbeiro"
      aoAtualizar={() => carregar()} atualizando={carregando}>

      {/* ---------- navegação entre períodos ---------- */}
      {periodo && (
        <Cartao style={{ flexDirection: "row", alignItems: "center" }}>
          <Pressable onPress={() => carregar(somarDias(periodo.inicio, -1))} hitSlop={10} accessibilityLabel="Período anterior">
            <Ionicons name="chevron-back" size={24} color={cores.dourado} />
          </Pressable>
          <View style={{ flex: 1, alignItems: "center" }}>
            <Text style={fontes.legenda}>{nomePeriodo}{ehAtual ? " atual" : ""}</Text>
            <Text style={[fontes.subtitulo, { textAlign: "center" }]}>{diaCurto(periodo.inicio)} a {diaCurto(periodo.fim)}</Text>
          </View>
          <Pressable onPress={() => carregar(somarDias(periodo.fim, 1))} hitSlop={10} accessibilityLabel="Próximo período">
            <Ionicons name="chevron-forward" size={24} color={cores.dourado} />
          </Pressable>
        </Cartao>
      )}

      {/* ---------- resumo por barbeiro ---------- */}
      <View style={[estilos.grade, { gap: 12 }]}>
        {visiveis.map((b) => {
          const f = fechamentos.find((x) => x.barbeiro_id === b.id);
          const pct = Number(f?.pct ?? b.comissao_pct);
          return (
            <Cartao key={b.id} destaque={pct > 0} style={{ flexGrow: 1, flexBasis: 240, marginBottom: 0 }}>
              <Text style={[fontes.subtitulo, { marginBottom: 6 }]}>{b.nome}</Text>
              <Linha rotulo="Atendimentos" valor={String(f?.atendimentos ?? 0)} />
              <Linha rotulo="Produziu" valor={dinheiro(Number(f?.valor ?? 0))} />
              {pct > 0 ? (
                <>
                  <Linha rotulo="Percentual" valor={`${pct}%`} />
                  <View style={{ height: 1, backgroundColor: cores.borda, marginVertical: 8 }} />
                  <Linha rotulo="A receber" valor={dinheiro(Number(f?.comissao ?? 0))} forte />
                </>
              ) : (
                <Text style={[fontes.legenda, { marginTop: 6 }]}>Sem percentual</Text>
              )}
            </Cartao>
          );
        })}
      </View>
      <Text style={[fontes.legenda, { marginTop: 10 }]}>
        Barbearia no período: {totalAtend} atendimentos · {dinheiro(totalValor)}
      </Text>

      {/* ---------- por dia ---------- */}
      <Secao titulo="Por dia" dica="Conta os agendamentos marcados como Concluído na Agenda e os atendimentos avulsos lançados aqui. Horário cancelado ou falta não entra.">
        {porDia.length === 0 ? <Vazio texto="Nenhum atendimento concluído neste período" icone="calendar-outline" /> : porDia.map(([dia, barbs]) => (
          <Cartao key={dia}>
            <Text style={[fontes.corpo, { fontFamily: familia.textoForte, marginBottom: 6 }]}>{diaCurto(dia)}</Text>
            {[...barbs.values()].map((x) => (
              <View key={x.nome} style={{ marginBottom: 6 }}>
                <View style={estilos.linha}>
                  <Text style={[fontes.corpo, { flex: 1 }]}>{x.nome}</Text>
                  <Text style={fontes.corpo}>{x.qtd} · {dinheiro(x.valor)}</Text>
                </View>
                <Text style={fontes.legenda}>{x.itens.join(" · ")}</Text>
              </View>
            ))}
          </Cartao>
        ))}
      </Secao>

      {/* ---------- lançar avulso ---------- */}
      <LancarAvulso barbeiros={barbeiros.filter((b) => b.ativo)} servicos={servicos.filter((s) => s.ativo)}
        aoSalvar={() => carregar()} />

      {avulsos.length > 0 && (
        <Secao titulo="Avulsos neste período">
          {avulsos.map((a) => (
            <Cartao key={a.id} style={{ flexDirection: "row", alignItems: "center" }}>
              <View style={{ flex: 1 }}>
                <Text style={fontes.corpo}>{diaCurto(a.dia)} · {a.barbeiros?.nome} · {a.servicos?.nome}</Text>
                <Text style={fontes.legenda}>{dinheiro(Number(a.valor))}{a.cliente_nome ? ` · ${a.cliente_nome}` : ""}</Text>
              </View>
              <Botao titulo="Apagar" variante="perigo" pequeno onPress={async () => {
                if (!(await confirmar("Apagar este atendimento?", "Ele sai da produção e da comissão.", { sim: "Apagar", nao: "Voltar", perigo: true }))) return;
                const { error } = await supabase.from("atendimentos_avulsos").delete().eq("id", a.id);
                if (error) return avisar("Erro", msgErro(error));
                carregar();
              }} />
            </Cartao>
          ))}
        </Secao>
      )}

      {/* ---------- regras ---------- */}
      {/* key: recria o formulário quando os dados mudam (ex.: barbeiro novo) */}
      {cfg && <RegrasComissao key={barbeiros.map((b) => b.id + b.comissao_pct).join() + cfg.comissao_periodo + cfg.comissao_inicio_semana} cfg={cfg} barbeiros={barbeiros.filter((b) => b.ativo)} aoSalvar={(d) => carregar(d)} />}

      {/* ---------- planilha ---------- */}
      <PainelPlanilha />
    </Tela>
  );
}

// Linha "rótulo ........ valor"
function Linha({ rotulo, valor, forte }: { rotulo: string; valor: string; forte?: boolean }) {
  return (
    <View style={[estilos.linha, { marginTop: 2 }]}>
      <Text style={[fontes.legenda, { flex: 1 }]}>{rotulo}</Text>
      <Text style={[fontes.corpo, forte && { color: cores.dourado, fontFamily: familia.textoForte, fontSize: 18 }]}>{valor}</Text>
    </View>
  );
}

// ---------- Lançar atendimento avulso (cliente sem agendamento) ----------
function LancarAvulso({ barbeiros, servicos, aoSalvar }: { barbeiros: Barbeiro[]; servicos: Servico[]; aoSalvar: () => void }) {
  const [barbeiro, setBarbeiro] = useState<string | null>(null);
  const [servico, setServico] = useState<Servico | null>(null);
  const [dia, setDia] = useState(hoje());
  const [valor, setValor] = useState("");
  const [cliente, setCliente] = useState("");
  const [salvando, setSalvando] = useState(false);

  async function salvar() {
    if (!barbeiro || !servico) return avisar("Falta escolher", "Escolha o barbeiro e o serviço.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) return avisar("Data inválida", "Use o formato AAAA-MM-DD, por exemplo 2026-12-04.");
    const v = Number(valor.replace(",", "."));
    if (!(v >= 0)) return avisar("Valor inválido", "Digite só números, por exemplo 35 ou 35,50.");
    setSalvando(true);
    const { error } = await supabase.from("atendimentos_avulsos").insert({
      barbeiro_id: barbeiro, servico_id: servico.id, dia, valor: v, cliente_nome: cliente.trim() || null,
    });
    setSalvando(false);
    if (error) return avisar("Erro", msgErro(error));
    avisar("Atendimento lançado", `${servico.nome} · ${dinheiro(v)} em ${diaCurto(dia)}`);
    setCliente(""); // mantém barbeiro/serviço/dia para lançar o próximo mais rápido
    aoSalvar();
  }

  return (
    <Secao titulo="Lançar atendimento sem agendamento"
      dica="Para o cliente que chegou sem marcar pelo app. Assim o corte entra na produção do barbeiro e no percentual. Quem marcou pelo app não precisa lançar aqui: basta tocar em Concluir na Agenda.">
      <Cartao>
        <Text style={[fontes.legenda, { marginBottom: 6 }]}>Barbeiro</Text>
        <View style={[estilos.grade, { gap: 8, marginBottom: 12 }]}>
          {barbeiros.map((b) => <Chip key={b.id} texto={b.nome} ativo={barbeiro === b.id} onPress={() => setBarbeiro(b.id)} />)}
        </View>
        <Text style={[fontes.legenda, { marginBottom: 6 }]}>Serviço</Text>
        <View style={[estilos.grade, { gap: 8, marginBottom: 12 }]}>
          {servicos.map((s) => (
            <Chip key={s.id} texto={`${s.nome} · ${dinheiro(Number(s.preco))}`} ativo={servico?.id === s.id}
              onPress={() => { setServico(s); setValor(String(s.preco).replace(".", ",")); }} />
          ))}
        </View>
        <View style={[estilos.grade, { gap: 8, marginBottom: 8 }]}>
          <Chip texto="Hoje" ativo={dia === hoje()} onPress={() => setDia(hoje())} />
          <Chip texto="Ontem" ativo={dia === somarDias(hoje(), -1)} onPress={() => setDia(somarDias(hoje(), -1))} />
        </View>
        <View style={[estilos.linha, { gap: 12 }]}>
          <Campo rotulo="Data (AAAA-MM-DD)" value={dia} onChangeText={setDia} autoCapitalize="none" />
          <Campo rotulo="Valor cobrado (R$)" value={valor} onChangeText={setValor} keyboardType="decimal-pad"
            dica="Já vem com o preço do serviço. Mude se deu desconto ou cobrou diferente." />
        </View>
        <Campo rotulo="Cliente (opcional)" value={cliente} onChangeText={setCliente} placeholder="Ex.: João" />
        <Botao titulo="Lançar atendimento" icone="add" onPress={salvar} carregando={salvando} />
      </Cartao>
    </Secao>
  );
}

// ---------- Percentual de cada barbeiro e tipo de fechamento ----------
function RegrasComissao({ cfg, barbeiros, aoSalvar }: {
  cfg: { comissao_periodo: keyof typeof NOME_PERIODO; comissao_inicio_semana: number };
  barbeiros: Barbeiro[]; aoSalvar: (dia: string) => void;
}) {
  const [tipo, setTipo] = useState(cfg.comissao_periodo);
  const [inicio, setInicio] = useState(cfg.comissao_inicio_semana);
  const [pcts, setPcts] = useState<Record<string, string>>(
    Object.fromEntries(barbeiros.map((b) => [b.id, String(Number(b.comissao_pct)).replace(".", ",")])));
  const [salvando, setSalvando] = useState(false);

  async function salvar() {
    // valida todos os percentuais antes de gravar qualquer coisa
    const valores: [string, number][] = [];
    for (const b of barbeiros) {
      const n = Number((pcts[b.id] ?? "0").replace(",", ".") || 0);
      if (!(n >= 0 && n <= 100)) return avisar("Percentual inválido", `O de ${b.nome} precisa ficar entre 0 e 100.`);
      valores.push([b.id, n]);
    }
    setSalvando(true);
    const c = await supabase.from("config").update({ comissao_periodo: tipo, comissao_inicio_semana: inicio }).eq("id", 1);
    const r = await Promise.all(valores.map(([id, n]) => supabase.from("barbeiros").update({ comissao_pct: n }).eq("id", id)));
    setSalvando(false);
    const erro = c.error ?? r.find((x) => x.error)?.error;
    if (erro) return avisar("Erro", msgErro(erro));
    avisar("Regras salvas", "Os totais e a planilha já usam as regras novas.");
    aoSalvar(hoje());
  }

  return (
    <Secao titulo="Regras da comissão"
      dica="Percentual: quanto cada barbeiro recebe do que produziu (0 = não recebe percentual). Fechamento: de quanto em quanto tempo a conta é fechada. Mudar aqui recalcula tudo, inclusive períodos antigos e a planilha.">
      <Cartao>
        <Text style={[fontes.legenda, { marginBottom: 6 }]}>Fechamento</Text>
        <View style={[estilos.grade, { gap: 8, marginBottom: 12 }]}>
          <Chip texto="Semanal" ativo={tipo === "semanal"} onPress={() => setTipo("semanal")} />
          <Chip texto="Quinzenal" ativo={tipo === "quinzenal"} onPress={() => setTipo("quinzenal")} />
          <Chip texto="Mensal" ativo={tipo === "mensal"} onPress={() => setTipo("mensal")} />
        </View>
        {tipo === "semanal" && (
          <>
            <Text style={[fontes.legenda, { marginBottom: 6 }]}>
              A semana começa na… (fecha no dia anterior: {DIAS[(inicio + 6) % 7]})
            </Text>
            <View style={[estilos.grade, { gap: 8, marginBottom: 12 }]}>
              {DIAS.map((d, i) => <Chip key={d} texto={d} ativo={inicio === i} onPress={() => setInicio(i)} />)}
            </View>
          </>
        )}
        <Text style={[fontes.legenda, { marginBottom: 6 }]}>Percentual de cada barbeiro (%)</Text>
        <View style={[estilos.grade, { gap: 12 }]}>
          {barbeiros.map((b) => (
            <View key={b.id} style={{ flexBasis: 160, flexGrow: 1 }}>
              <Campo rotulo={b.nome} value={pcts[b.id] ?? "0"} keyboardType="decimal-pad"
                onChangeText={(t) => setPcts((p) => ({ ...p, [b.id]: t }))} />
            </View>
          ))}
        </View>
        <Botao titulo="Salvar regras" icone="save-outline" onPress={salvar} carregando={salvando} />
      </Cartao>
    </Secao>
  );
}

// ---------- Planilha Google: gerar a chave e mostrar o que colar no script ----------
function PainelPlanilha() {
  const [status, setStatus] = useState<{ tem_chave: boolean; ultimo_sync: string | null } | null>(null);
  const [chave, setChave] = useState<string | null>(null); // só aparece logo depois de gerar

  useFocusEffect(useCallback(() => {
    supabase.rpc("status_planilha").single().then(({ data }) => setStatus(data as any));
  }, []));

  async function gerar() {
    if (status?.tem_chave && !(await confirmar("Gerar uma chave nova?",
      "A chave antiga para de funcionar. Depois cole a nova na planilha (menu Barbearia → Configurar).",
      { sim: "Gerar nova", nao: "Voltar" }))) return;
    const { data, error } = await supabase.rpc("gerar_chave_planilha");
    if (error) return avisar("Erro", msgErro(error));
    setChave(data as string);
    setStatus((s) => ({ tem_chave: true, ultimo_sync: s?.ultimo_sync ?? null }));
  }

  const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? "";
  const anon = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "";

  return (
    <Secao titulo="Planilha Google"
      dica="Uma planilha no Google Drive que se atualiza sozinha 1 vez por dia com a produção de cada barbeiro, por dia, e os fechamentos com o percentual. O passo a passo está no guia (link abaixo).">
      <Cartao>
        <Text style={fontes.corpo}>
          {status?.ultimo_sync
            ? `Última atualização da planilha: ${new Date(status.ultimo_sync).toLocaleString("pt-BR")}`
            : status?.tem_chave ? "Chave criada. A planilha ainda não buscou os dados." : "Ainda não conectada."}
        </Text>
        {chave && (
          <View style={{ marginTop: 12 }}>
            <Text style={[fontes.legenda, { color: cores.dourado, marginBottom: 8 }]}>
              Copie os 3 itens abaixo agora e cole na planilha (menu Barbearia → Configurar). A chave não aparece de novo.
            </Text>
            <Copiavel rotulo="1. Endereço do Supabase" valor={url} />
            <Copiavel rotulo="2. Chave pública (anon)" valor={anon} />
            <Copiavel rotulo="3. Chave da planilha" valor={chave} />
          </View>
        )}
        <View style={[estilos.linha, { gap: 10, marginTop: 12, flexWrap: "wrap" }]}>
          <Botao titulo={status?.tem_chave ? "Gerar chave nova" : "Gerar chave da planilha"} icone="key-outline"
            variante={status?.tem_chave ? "contorno" : "dourado"} pequeno onPress={gerar} />
          <Botao titulo="Ver passo a passo" icone="book-outline" variante="texto" pequeno onPress={() => {
            const link = "https://github.com/shadowssplz/Barbearia/blob/main/docs/PLANILHA_GOOGLE.md";
            Linking.openURL(link);
          }} />
        </View>
      </Cartao>
    </Secao>
  );
}

// Campo só leitura com botão "Copiar" (no celular: segure o texto para copiar)
function Copiavel({ rotulo, valor }: { rotulo: string; valor: string }) {
  const [copiado, setCopiado] = useState(false);
  const podeCopiar = Platform.OS === "web" && typeof navigator !== "undefined" && !!navigator.clipboard;
  return (
    <View style={{ marginBottom: 10 }}>
      <Text style={[fontes.legenda, { marginBottom: 4 }]}>{rotulo}</Text>
      <View style={[estilos.linha, { gap: 8 }]}>
        <TextInput value={valor} editable={false} selectTextOnFocus
          style={{ flex: 1, color: cores.texto, fontFamily: familia.texto, fontSize: 13, borderWidth: 1, borderColor: cores.borda, borderRadius: 8, padding: 10 }} />
        {podeCopiar && (
          <Botao titulo={copiado ? "Copiado" : "Copiar"} variante="contorno" pequeno onPress={async () => {
            await navigator.clipboard.writeText(valor); setCopiado(true); setTimeout(() => setCopiado(false), 2000);
          }} />
        )}
      </View>
    </View>
  );
}
