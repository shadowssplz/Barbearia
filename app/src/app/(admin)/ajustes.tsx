// Ajustes do admin: regras (tolerância, horário estipulado), funcionamento, barbeiros e folgas
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import { PainelSite } from "@/components/PainelSite";
import { avisar, Botao, Campo, Cartao, Chip, Dica, estilos, Interruptor, Secao, Tela } from "@/components/ui";
import { dataHora, hoje, normalizarTelefone } from "@/lib/formato";
import { useSessao } from "@/lib/sessao";
import { Barbeiro, Config, msgErro, supabase } from "@/lib/supabase";
import { cores, fontes } from "@/lib/tema";

const DIAS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
type Horario = { dia_semana: number; abre: string; fecha: string; almoco_inicio: string | null; almoco_fim: string | null; aberto: boolean };
type Bloqueio = { id: string; barbeiro_id: string | null; inicio: string; fim: string; motivo: string | null };

// Explicações do ícone (i) de cada regra. Escritas para o dono da barbearia, sem termos técnicos.
const DICAS: Record<string, string> = {
  nome_barbearia: "Nome que aparece no topo do site, do app e nas mensagens do WhatsApp.",
  link_app: "Endereço do site/app. Vai no fim das mensagens (campanhas e avisos) para o cliente tocar e agendar direto.",
  tolerancia_min: "Quanto tempo o sistema espera depois do horário marcado. Passou disso sem o cliente chegar nem avisar, vira falta e o horário é oferecido ao próximo da lista de espera. Ex.: 10 → o corte das 14:00 vira falta às 14:10.",
  atraso_max_min: "Se o cliente avisar pelo app ou pelo WhatsApp que vai atrasar, ganha até esses minutos a mais, somados à tolerância. Ex.: tolerância 10 + 15 → o horário das 14:00 fica guardado até 14:25.",
  intervalo_slot_min: "De quanto em quanto tempo aparecem os horários para agendar. Ex.: 30 → 09:00, 09:30, 10:00… Mínimo de 5.",
  dias_sugestao: "Quando alguém falta, recebe uma lista de dias com o mesmo horário livre para remarcar. Este número diz até quantos dias para frente o sistema procura. Ex.: 14 → próximas duas semanas.",
  horario_referencia: "Horário usado nessa lista de dias livres enviada a quem faltou. Deixe vazio para usar o mesmo horário que a pessoa perdeu, ou fixe um (ex.: 14:00) se quiser encaixar faltantes sempre num horário mais tranquilo.",
  rfv_janela_dias: "Período olhado para contar quantas vezes o cliente veio e quanto gastou. Ex.: 180 → últimos 6 meses. Visitas mais antigas não contam.",
  rfv_intervalo_dias: "Depois de receber uma campanha do RFV, o cliente fica esse número de dias sem receber outra. Evita incomodar e evita cara de spam.",
  rfv_dias_ativo: "Usado no RFV simples (4 grupos). Quem veio até esse número de dias atrás é cliente ativo (Novos ou Leais). Passou disso, vai para Em risco ou Não pode perder. Ex.: 45 → um mês e meio.",
  whatsapp_modo: "Grátis: o WhatsApp só responde quem mandou mensagem para o bot nas últimas 24h; os outros avisos chegam como notificação no celular e na aba Avisos. Pago: a barbearia também pode puxar conversa (avisos de falta e campanhas), mas a Meta cobra por mensagem e exige modelo aprovado.",
};

const hhmm = (t: string | null) => (t ? t.slice(0, 5) : "");
const horaValida = (t: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t);

export default function Ajustes() {
  const { sair, perfil } = useSessao();
  const [cfg, setCfg] = useState<Record<string, string>>({});
  const [horarios, setHorarios] = useState<Horario[]>([]);
  const [barbeiros, setBarbeiros] = useState<Barbeiro[]>([]);
  const [bloqueios, setBloqueios] = useState<Bloqueio[]>([]);
  const [novoBarbeiro, setNovoBarbeiro] = useState("");
  const [folga, setFolga] = useState({ data: hoje(), barbeiro: "" as string, motivo: "Folga" });
  const [salvando, setSalvando] = useState(false);

  const carregar = useCallback(async () => {
    const [c, h, b, bl] = await Promise.all([
      supabase.from("config").select("*").eq("id", 1).single(),
      supabase.from("horarios_funcionamento").select("*"),
      supabase.from("barbeiros").select("*").order("nome"),
      supabase.from("bloqueios").select("*").gte("fim", new Date().toISOString()).order("inicio"),
    ]);
    const conf = c.data as Config;
    if (conf) setCfg(Object.fromEntries(Object.entries(conf).map(([k, v]) => [k, v == null ? "" : String(v)])));
    setHorarios(DIAS.map((_, i) => {
      const x = (h.data ?? []).find((r: any) => r.dia_semana === i);
      return x ? { ...x, aberto: true } : { dia_semana: i, abre: "09:00", fecha: "19:00", almoco_inicio: null, almoco_fim: null, aberto: false };
    }));
    setBarbeiros((b.data as Barbeiro[]) ?? []);
    setBloqueios((bl.data as Bloqueio[]) ?? []);
  }, []);
  useFocusEffect(useCallback(() => { carregar(); }, [carregar]));

  async function salvarRegras() {
    if (cfg.horario_referencia && !horaValida(cfg.horario_referencia.slice(0, 5))) return avisar("Horário estipulado inválido", "Use HH:MM ou deixe vazio.");
    setSalvando(true);
    const inteiro = (k: string) => parseInt(cfg[k], 10) || 0;
    const { error } = await supabase.from("config").update({
      nome_barbearia: cfg.nome_barbearia, link_app: cfg.link_app,
      tolerancia_min: inteiro("tolerancia_min"), atraso_max_min: inteiro("atraso_max_min"),
      intervalo_slot_min: Math.max(5, inteiro("intervalo_slot_min")), dias_sugestao: inteiro("dias_sugestao"),
      horario_referencia: cfg.horario_referencia ? cfg.horario_referencia.slice(0, 5) : null,
      rfv_janela_dias: inteiro("rfv_janela_dias"), rfv_intervalo_dias: inteiro("rfv_intervalo_dias"),
      rfv_dias_ativo: Math.max(1, inteiro("rfv_dias_ativo")),
      whatsapp_modo: cfg.whatsapp_modo === "pago" ? "pago" : "gratis",
      // vitrine (home do site/app); vazio vira null para a seção sumir da home
      endereco: cfg.endereco?.trim() || null,
      instagram: cfg.instagram?.trim().replace(/^@/, "") || null,
      whatsapp_contato: cfg.whatsapp_contato ? normalizarTelefone(cfg.whatsapp_contato) : null,
      sobre: cfg.sobre?.trim() || null,
      historia: cfg.historia?.trim() || null,
    }).eq("id", 1);
    setSalvando(false);
    avisar(error ? "Erro" : "Regras salvas ✅", error ? msgErro(error) : "");
  }

  async function salvarHorarios() {
    for (const h of horarios.filter((x) => x.aberto)) {
      const campos = [h.abre, h.fecha, h.almoco_inicio, h.almoco_fim].filter(Boolean) as string[];
      if (!campos.every((t) => horaValida(t.slice(0, 5)))) return avisar("Horário inválido em " + DIAS[h.dia_semana], "Use HH:MM");
    }
    const fechados = horarios.filter((x) => !x.aberto).map((x) => x.dia_semana);
    const abertos = horarios.filter((x) => x.aberto).map(({ aberto, ...h }) => ({
      ...h, abre: hhmm(h.abre), fecha: hhmm(h.fecha),
      almoco_inicio: h.almoco_inicio ? hhmm(h.almoco_inicio) : null, almoco_fim: h.almoco_fim ? hhmm(h.almoco_fim) : null,
    }));
    const r1 = fechados.length ? await supabase.from("horarios_funcionamento").delete().in("dia_semana", fechados) : { error: null };
    const r2 = await supabase.from("horarios_funcionamento").upsert(abertos);
    const erro = r1.error ?? r2.error;
    avisar(erro ? "Erro" : "Funcionamento salvo ✅", erro ? msgErro(erro) : "");
  }

  const mudarHorario = (i: number, campo: Partial<Horario>) =>
    setHorarios((hs) => hs.map((h) => (h.dia_semana === i ? { ...h, ...campo } : h)));

  async function adicionarBarbeiro() {
    if (!novoBarbeiro.trim()) return;
    const { error } = await supabase.from("barbeiros").insert({ nome: novoBarbeiro.trim() });
    if (error) return avisar("Erro", msgErro(error));
    setNovoBarbeiro(""); carregar();
  }

  async function adicionarFolga() {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(folga.data)) return avisar("Data inválida", "Use AAAA-MM-DD");
    const { error } = await supabase.from("bloqueios").insert({
      barbeiro_id: folga.barbeiro || null, motivo: folga.motivo,
      inicio: `${folga.data}T00:00:00-03:00`, fim: `${folga.data}T23:59:00-03:00`,
    });
    if (error) return avisar("Erro", msgErro(error));
    avisar("Folga registrada", "Esse dia não aparece mais para agendamento.");
    carregar();
  }

  const campoCfg = (rotulo: string, chave: string, numero = true) => (
    <Campo rotulo={rotulo} dica={DICAS[chave]} value={cfg[chave] ?? ""} keyboardType={numero ? "number-pad" : "default"}
      onChangeText={(t) => setCfg({ ...cfg, [chave]: t })} />
  );

  return (
    <Tela titulo="Ajustes" subtitulo={`Logado como ${perfil?.nome}`}>
      <Secao titulo="Regras de atendimento" dica="Aqui ficam as regras que o app, o site e o bot do WhatsApp seguem sozinhos: quanto esperar um atraso, quando virar falta, quais horários oferecer e como funcionam as campanhas do RFV. Passe o mouse (ou toque) no ícone de cada campo para ver o que ele faz.">
        <Cartao>
          {campoCfg("Nome da barbearia", "nome_barbearia", false)}
          {campoCfg("Link do app/site (vai nas mensagens)", "link_app", false)}
          <View style={[estilos.linha, { gap: 10 }]}>
            {campoCfg("Tolerância de atraso (min)", "tolerancia_min")}
            {campoCfg("Atraso extra avisado (máx. min)", "atraso_max_min")}
          </View>
          <View style={[estilos.linha, { gap: 10 }]}>
            {campoCfg("Intervalo entre horários (min)", "intervalo_slot_min")}
            {campoCfg("Dias sugeridos ao faltante", "dias_sugestao")}
          </View>
          <Campo rotulo="Horário estipulado p/ sugerir ao faltante (vazio = o mesmo que ele perdeu)" dica={DICAS.horario_referencia}
            value={hhmm(cfg.horario_referencia ?? "")} placeholder="Ex: 14:00"
            onChangeText={(t) => setCfg({ ...cfg, horario_referencia: t })} />
          <View style={[estilos.linha, { gap: 10 }]}>
            {campoCfg("RFV: janela (dias)", "rfv_janela_dias")}
            {campoCfg("RFV: reenvio após (dias)", "rfv_intervalo_dias")}
          </View>
          {campoCfg("RFV: cliente ativo até (dias sem vir)", "rfv_dias_ativo")}

          {/* Modo do WhatsApp: decide se a barbearia pode "puxar conversa" (pago) ou só responder (grátis) */}
          <View style={[estilos.linha, { marginBottom: 6 }]}>
            <Text style={fontes.legenda}>Envio pelo WhatsApp</Text>
            <Dica texto={DICAS.whatsapp_modo} titulo="Envio pelo WhatsApp" />
          </View>
          <View style={estilos.grade}>
            <Chip texto="Grátis — só responde" ativo={cfg.whatsapp_modo !== "pago"}
              onPress={() => setCfg({ ...cfg, whatsapp_modo: "gratis" })} />
            <Chip texto="Pago — também inicia conversa" ativo={cfg.whatsapp_modo === "pago"}
              onPress={() => setCfg({ ...cfg, whatsapp_modo: "pago" })} />
          </View>
          <Text style={[fontes.legenda, { marginBottom: 14 }]}>
            {cfg.whatsapp_modo === "pago"
              ? "Avisos de falta e campanhas saem pelo WhatsApp mesmo para quem não falou com o bot. Exige template aprovado na Meta e é cobrado por mensagem."
              : "WhatsApp só para quem falou com o bot nas últimas 24h (faixa grátis de 1.000 respostas/mês). Os outros avisos vão por notificação no celular e pela aba Avisos do app."}
          </Text>

          <Botao titulo="Salvar regras" onPress={salvarRegras} carregando={salvando} />
        </Cartao>
      </Secao>

      <Secao titulo="Página inicial">
        <Cartao>
          <Text style={[fontes.legenda, { marginBottom: 12 }]}>Aparece na home do site e do app. Campo vazio não aparece.</Text>
          <Campo rotulo="Frase de apresentação" value={cfg.sobre ?? ""} multiline style={{ minHeight: 70 }}
            onChangeText={(t) => setCfg({ ...cfg, sobre: t })} />
          <Campo rotulo="Texto de Quem somos" value={cfg.historia ?? ""} multiline style={{ minHeight: 110 }}
            onChangeText={(t) => setCfg({ ...cfg, historia: t })} />
          <Campo rotulo="Endereço" value={cfg.endereco ?? ""} placeholder="Rua, número — bairro, cidade"
            onChangeText={(t) => setCfg({ ...cfg, endereco: t })} />
          <View style={[estilos.linha, { gap: 10 }]}>
            <Campo rotulo="Instagram (sem @)" value={cfg.instagram ?? ""} autoCapitalize="none" placeholder="tabarbearia"
              onChangeText={(t) => setCfg({ ...cfg, instagram: t })} />
            <Campo rotulo="WhatsApp de contato" value={cfg.whatsapp_contato ?? ""} keyboardType="phone-pad" placeholder="(85) 99999-9999"
              onChangeText={(t) => setCfg({ ...cfg, whatsapp_contato: t })} />
          </View>
          <Botao titulo="Salvar página inicial" onPress={salvarRegras} carregando={salvando} />
        </Cartao>
      </Secao>

      {/* fotos do topo e Instagram (componente separado para não pesar esta tela) */}
      <PainelSite />

      <Secao titulo="Funcionamento" acao={<Botao titulo="Salvar" pequeno onPress={salvarHorarios} />}>
        <Cartao>
          {horarios.map((h) => (
            <View key={h.dia_semana} style={{ borderBottomWidth: 1, borderColor: cores.borda, paddingVertical: 10 }}>
              <View style={[estilos.linha, { justifyContent: "space-between" }]}>
                <Text style={[fontes.corpo, { fontWeight: "700" }]}>{DIAS[h.dia_semana]}</Text>
                <View style={estilos.linha}>
                  <Text style={[fontes.legenda, { marginRight: 8 }]}>{h.aberto ? "Aberto" : "Fechado"}</Text>
                  <Interruptor valor={h.aberto} aoMudar={(v) => mudarHorario(h.dia_semana, { aberto: v })} />
                </View>
              </View>
              {h.aberto && (
                <View style={[estilos.linha, { gap: 8, marginTop: 8 }]}>
                  <Campo rotulo="Abre" value={hhmm(h.abre)} onChangeText={(t) => mudarHorario(h.dia_semana, { abre: t })} />
                  <Campo rotulo="Fecha" value={hhmm(h.fecha)} onChangeText={(t) => mudarHorario(h.dia_semana, { fecha: t })} />
                  <Campo rotulo="Almoço de" value={hhmm(h.almoco_inicio)} placeholder="—" onChangeText={(t) => mudarHorario(h.dia_semana, { almoco_inicio: t || null })} />
                  <Campo rotulo="até" value={hhmm(h.almoco_fim)} placeholder="—" onChangeText={(t) => mudarHorario(h.dia_semana, { almoco_fim: t || null })} />
                </View>
              )}
            </View>
          ))}
        </Cartao>
      </Secao>

      <Secao titulo="Barbeiros">
        <Cartao>
          {barbeiros.map((b) => (
            <View key={b.id} style={[estilos.linha, { justifyContent: "space-between", paddingVertical: 6 }]}>
              <Text style={[fontes.corpo, { opacity: b.ativo ? 1 : 0.5 }]}>💈 {b.nome}</Text>
              <Interruptor valor={b.ativo} aoMudar={async (v) => { await supabase.from("barbeiros").update({ ativo: v }).eq("id", b.id); carregar(); }} />
            </View>
          ))}
          <View style={[estilos.linha, { gap: 8, marginTop: 8, alignItems: "flex-end" }]}>
            <Campo rotulo="Novo barbeiro" value={novoBarbeiro} onChangeText={setNovoBarbeiro} placeholder="Nome" />
            <Botao titulo="Adicionar" variante="contorno" pequeno onPress={adicionarBarbeiro} style={{ marginBottom: 14 }} />
          </View>
        </Cartao>
      </Secao>

      <Secao titulo="Folgas e feriados">
        <Cartao>
          <Campo rotulo="Data (AAAA-MM-DD)" value={folga.data} onChangeText={(t) => setFolga({ ...folga, data: t })} />
          <Text style={[fontes.legenda, { marginBottom: 6 }]}>Quem folga?</Text>
          <View style={estilos.grade}>
            <Chip texto="Barbearia toda" ativo={!folga.barbeiro} onPress={() => setFolga({ ...folga, barbeiro: "" })} />
            {barbeiros.map((b) => <Chip key={b.id} texto={b.nome} ativo={folga.barbeiro === b.id} onPress={() => setFolga({ ...folga, barbeiro: b.id })} />)}
          </View>
          <Campo rotulo="Motivo" value={folga.motivo} onChangeText={(t) => setFolga({ ...folga, motivo: t })} />
          <Botao titulo="Bloquear dia" variante="contorno" onPress={adicionarFolga} />
          {bloqueios.map((b) => (
            <View key={b.id} style={[estilos.linha, { justifyContent: "space-between", marginTop: 10 }]}>
              <Text style={fontes.corpo}>
                {dataHora(b.inicio).split(" às")[0]} · {b.motivo} · {barbeiros.find((x) => x.id === b.barbeiro_id)?.nome ?? "todos"}
              </Text>
              <Botao titulo="Remover" variante="perigo" pequeno
                onPress={async () => { await supabase.from("bloqueios").delete().eq("id", b.id); carregar(); }} />
            </View>
          ))}
        </Cartao>
      </Secao>

      <Botao titulo="Sair" variante="perigo" icone="log-out-outline" onPress={async () => { router.replace("/"); await sair(); }} style={{ marginTop: 24 }} />
    </Tela>
  );
}
