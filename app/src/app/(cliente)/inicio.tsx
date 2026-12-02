// =====================================================================
//  Início do cliente (primeira aba do app depois do login).
//  Responde, nesta ordem, o que o cliente quer saber ao abrir o app:
//    1. "Tenho horário marcado?"  -> cartão do próximo horário (ou convite para agendar)
//    2. "Quando tem vaga?"        -> próximo horário livre
//    3. "Quanto custa?"           -> quadro de preços resumido
// =====================================================================
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Botao, Secao, Tela } from "@/components/ui";
import { PosteBarbeiro, QuadroPrecos, quandoAmigavel, useProximoHorario } from "@/components/vitrine";
import { dinheiro, FUSO } from "@/lib/formato";
import { useSessao } from "@/lib/sessao";
import { Agendamento, Servico, supabase } from "@/lib/supabase";
import { cores, familia, fontes } from "@/lib/tema";

// "Bom dia" / "Boa tarde" / "Boa noite" pelo relógio de Fortaleza
function saudacao() {
  const h = Number(new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO, hour: "2-digit", hour12: false }).format(new Date()));
  return h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
}

export default function InicioCliente() {
  const { perfil } = useSessao();
  const [proximoMeu, setProximoMeu] = useState<Agendamento | null>(null);
  const [avisosNovos, setAvisosNovos] = useState(0);
  const [servicos, setServicos] = useState<Servico[]>([]);
  const [atualizando, setAtualizando] = useState(false);
  const vagaLivre = useProximoHorario();

  const carregar = useCallback(async () => {
    if (!perfil) return;
    setAtualizando(true);
    const [ag, av, sv] = await Promise.all([
      // o próximo horário ativo do cliente (o mais perto de agora)
      supabase.from("agendamentos").select("*, servicos(nome), barbeiros(nome)")
        .eq("cliente_id", perfil.id).in("status", ["agendado", "confirmado", "em_atendimento"])
        .gte("fim", new Date().toISOString()).order("inicio").limit(1),
      supabase.from("notificacoes").select("id", { count: "exact", head: true }).eq("cliente_id", perfil.id).eq("lida", false),
      supabase.from("servicos").select("*").eq("ativo", true).order("ordem"),
    ]);
    setProximoMeu(((ag.data as Agendamento[]) ?? [])[0] ?? null);
    setAvisosNovos(av.count ?? 0);
    setServicos((sv.data as Servico[]) ?? []);
    setAtualizando(false);
  }, [perfil]);

  useFocusEffect(useCallback(() => { carregar(); }, [carregar]));

  const primeiroNome = perfil?.nome.split(" ")[0] ?? "";

  return (
    <Tela aoAtualizar={carregar} atualizando={atualizando}>
      {/* cabeçalho: poste pequeno + saudação em letreiro */}
      <View style={{ flexDirection: "row", gap: 16, alignItems: "center", marginTop: 8 }}>
        <PosteBarbeiro altura={64} largura={12} />
        <View style={{ flex: 1 }}>
          <Text style={fontes.legenda}>T. A Barbearia</Text>
          <Text style={{ fontFamily: familia.letreiro, fontSize: 32, color: cores.branco }}>
            {saudacao()}, {primeiroNome}
          </Text>
        </View>
      </View>

      {/* 1. próximo horário do cliente */}
      <View style={{
        marginTop: 24, borderRadius: 6, padding: 20,
        borderWidth: 1.5, borderColor: proximoMeu ? cores.dourado : cores.borda, backgroundColor: cores.cartao,
      }}>
        {proximoMeu ? (
          <>
            <Text style={fontes.legenda}>Seu próximo horário</Text>
            <Text style={{ fontFamily: familia.letreiro, fontSize: 34, color: cores.dourado, marginTop: 4 }}>
              {quandoAmigavel(proximoMeu.inicio)}
            </Text>
            <Text style={[fontes.corpo, { marginTop: 4 }]}>
              {proximoMeu.servicos?.nome} com {proximoMeu.barbeiros?.nome}, {dinheiro(proximoMeu.valor)}
            </Text>
            {proximoMeu.oferta_antecipar_para && (
              <Text style={[fontes.corpo, { color: cores.dourado, marginTop: 10 }]}>
                Abriu uma vaga mais cedo. Toque em Ver detalhes para adiantar.
              </Text>
            )}
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 16 }}>
              <Botao titulo="Ver detalhes" variante="contorno" pequeno onPress={() => router.push("/meus")} />
            </View>
          </>
        ) : (
          <>
            <Text style={{ fontFamily: familia.letreiro, fontSize: 26, color: cores.branco }}>Nenhum horário marcado</Text>
            <Text style={[fontes.corpo, { color: cores.textoSuave, marginTop: 6 }]}>
              {vagaLivre ? `O próximo horário livre é ${quandoAmigavel(vagaLivre)}.` : "Escolha o serviço e veja os horários livres."}
            </Text>
            <Botao titulo="Agendar horário" icone="calendar" onPress={() => router.push("/agendar")} style={{ marginTop: 16, alignSelf: "flex-start" }} />
          </>
        )}
      </View>

      {/* avisos não lidos (falta, vaga para adiantar, campanhas) */}
      {avisosNovos > 0 && (
        <Pressable onPress={() => router.push("/avisos")} accessibilityRole="button"
          style={({ pressed }) => ({ marginTop: 12, padding: 14, borderRadius: 6, backgroundColor: cores.douradoSuave, opacity: pressed ? 0.7 : 1 })}>
          <Text style={[fontes.corpo, { color: cores.dourado, fontFamily: familia.textoMedio }]}>
            Você tem {avisosNovos} {avisosNovos === 1 ? "aviso novo" : "avisos novos"}. Toque para ver.
          </Text>
        </Pressable>
      )}

      {/* 3. preços */}
      <Secao titulo="Preços" acao={<Botao titulo="Agendar" variante="texto" pequeno onPress={() => router.push("/agendar")} />}>
        <QuadroPrecos servicos={servicos} compacto />
      </Secao>
    </Tela>
  );
}
