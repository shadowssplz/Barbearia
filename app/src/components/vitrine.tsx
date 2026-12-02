// =====================================================================
//  Peças da vitrine (home do site e Início do app)
//
//   • PosteBarbeiro ...... a faixa listrada que gira, símbolo universal de barbearia.
//                          É o único movimento automático da página.
//   • Monograma .......... "T. A" em letreiro dourado.
//   • QuadroPrecos ....... a tabela de preços como o quadro da parede:
//                          nome ........ preço (linha pontilhada guiando o olho)
//   • useProximoHorario .. busca o primeiro horário livre (dado real do banco)
// =====================================================================
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, StyleProp, Text, View, ViewStyle } from "react-native";
import { dataHora, diaNoFuso, hoje, hora, somarDias } from "@/lib/formato";
import { Servico, supabase } from "@/lib/supabase";
import { cores, familia } from "@/lib/tema";

// ---------------------------------------------------------------------
// Poste de barbeiro: listras diagonais (dourado / branco / preto) subindo devagar
// ---------------------------------------------------------------------
const LISTRA = 16;                                        // altura de cada listra
const SEQUENCIA = [cores.dourado, cores.branco, cores.preto]; // uma "volta" do poste
const PERIODO = LISTRA * SEQUENCIA.length;                // quanto sobe até a padronagem se repetir

export function PosteBarbeiro({ largura = 18, altura = 360, style }: { largura?: number; altura?: number; style?: StyleProp<ViewStyle> }) {
  const sobe = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let animacao: Animated.CompositeAnimation | null = null;
    // Respeita quem pediu "reduzir movimento" no celular/computador: o poste fica parado
    AccessibilityInfo.isReduceMotionEnabled().then((reduzir) => {
      if (reduzir) return;
      animacao = Animated.loop(
        Animated.timing(sobe, { toValue: -PERIODO, duration: 2400, easing: Easing.linear, useNativeDriver: true }),
      );
      animacao.start();
    }).catch(() => {});
    return () => animacao?.stop();
  }, [sobe]);

  // listras suficientes para cobrir a altura + uma volta extra (para o loop não "pular")
  const quantidade = Math.ceil(altura / LISTRA) + SEQUENCIA.length * 2;

  return (
    <View
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={[{ width: largura, height: altura, overflow: "hidden", borderRadius: largura / 2,
        borderWidth: 2, borderColor: cores.dourado, backgroundColor: cores.preto }, style]}>
      <Animated.View style={{ transform: [{ translateY: sobe }] }}>
        {Array.from({ length: quantidade }, (_, i) => (
          <View key={i} style={{
            height: LISTRA, width: largura * 2.5, marginLeft: -largura * 0.75,
            backgroundColor: SEQUENCIA[i % SEQUENCIA.length],
            transform: [{ skewY: "-32deg" }],   // inclina a listra, como no poste de verdade
          }} />
        ))}
      </Animated.View>
    </View>
  );
}

// ---------------------------------------------------------------------
// Monograma "T. A" + "Barbearia"
// ---------------------------------------------------------------------
export function Monograma({ tamanho = 120 }: { tamanho?: number }) {
  return (
    <View accessibilityRole="header" accessibilityLabel="T. A Barbearia">
      <Text style={{
        fontFamily: familia.letreiro, fontSize: tamanho, lineHeight: tamanho * 1.02, color: cores.dourado,
        // leve sombra escura deslocada: dá o relevo de letra pintada no vidro
        textShadowColor: "rgba(168,134,42,0.55)", textShadowOffset: { width: 2, height: 3 }, textShadowRadius: 0,
      }}>
        T. A
      </Text>
      <Text style={{ fontFamily: familia.texto, fontSize: tamanho * 0.2, color: cores.branco, letterSpacing: tamanho * 0.045, marginTop: 2 }}>
        Barbearia
      </Text>
    </View>
  );
}

// ---------------------------------------------------------------------
// Quadro de preços da parede
// ---------------------------------------------------------------------
export function QuadroPrecos({ servicos, compacto }: { servicos: Servico[]; compacto?: boolean }) {
  const real = (v: number) => Number(v).toFixed(2).replace(".", ",");
  return (
    <View>
      {servicos.map((s) => (
        <View key={s.id} style={{ paddingVertical: compacto ? 9 : 13 }}>
          <View style={{ flexDirection: "row", alignItems: "flex-end" }}>
            <Text style={{ fontFamily: familia.textoMedio, fontSize: compacto ? 15 : 17, color: cores.branco }}>{s.nome}</Text>
            {/* linha pontilhada que liga o nome ao preço */}
            <View style={{ flex: 1, borderBottomWidth: 1.5, borderStyle: "dotted", borderColor: cores.douradoEscuro, marginHorizontal: 8, marginBottom: 5 }} />
            <Text style={{ fontFamily: familia.letreiro, fontSize: compacto ? 18 : 22, color: cores.dourado }}>
              <Text style={{ fontSize: compacto ? 12 : 14 }}>R$ </Text>{real(s.preco)}
            </Text>
          </View>
          {!compacto && (
            <Text style={{ fontFamily: familia.texto, fontSize: 13, color: cores.textoSuave, marginTop: 2 }}>
              {s.descricao ? `${s.descricao}, ` : ""}{s.duracao_min} min
            </Text>
          )}
        </View>
      ))}
    </View>
  );
}

// ---------------------------------------------------------------------
// Próximo horário livre (do serviço mais curto, em qualquer barbeiro)
// ---------------------------------------------------------------------
export function useProximoHorario() {
  const [proximo, setProximo] = useState<string | null | undefined>(undefined); // undefined = carregando

  useEffect(() => {
    let ativo = true;
    (async () => {
      const [{ data: servicos }, { data: barbeiros }] = await Promise.all([
        supabase.from("servicos").select("duracao_min").eq("ativo", true).order("duracao_min").limit(1),
        supabase.from("barbeiros").select("id").eq("ativo", true),
      ]);
      const duracao = servicos?.[0]?.duracao_min ?? 30;
      // procura dia a dia (até 14 dias) e para no primeiro que tiver vaga
      for (let i = 0; i < 14 && ativo; i++) {
        const dia = somarDias(hoje(), i);
        const respostas = await Promise.all((barbeiros ?? []).map((b) =>
          supabase.rpc("horarios_livres", { p_barbeiro: b.id, p_data: dia, p_duracao: duracao })));
        const livres = respostas.flatMap((r) => (r.data as string[] | null) ?? []).sort();
        if (livres.length) { if (ativo) setProximo(livres[0]); return; }
      }
      if (ativo) setProximo(null);
    })().catch(() => ativo && setProximo(null));
    return () => { ativo = false; };
  }, []);

  return proximo;
}

/** "hoje às 15:30", "amanhã às 09:00" ou "qua 04/12 às 10:00" */
export function quandoAmigavel(iso: string) {
  const dia = diaNoFuso(new Date(iso));
  if (dia === hoje()) return `hoje às ${hora(iso)}`;
  if (dia === somarDias(hoje(), 1)) return `amanhã às ${hora(iso)}`;
  return dataHora(iso);
}
