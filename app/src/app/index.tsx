// Página inicial: vitrine pública (preços e horários) + entrada. Logado, vai direto para a área certa.
import { Ionicons } from "@expo/vector-icons";
import { Redirect, router } from "expo-router";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { Botao, Carregando, Cartao, estilos, Secao, Tela } from "@/components/ui";
import { dinheiro } from "@/lib/formato";
import { useSessao } from "@/lib/sessao";
import { Config, Servico, supabase } from "@/lib/supabase";
import { cores, fontes } from "@/lib/tema";

const DIAS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

export default function Inicio() {
  const { sessao, perfil, carregando } = useSessao();
  const [servicos, setServicos] = useState<Servico[]>([]);
  const [config, setConfig] = useState<Config | null>(null);
  const [horarios, setHorarios] = useState<{ dia_semana: number; abre: string; fecha: string }[]>([]);

  useEffect(() => {
    supabase.from("servicos").select("*").eq("ativo", true).order("ordem").then(({ data }) => setServicos((data as Servico[]) ?? []));
    supabase.from("config").select("*").eq("id", 1).single().then(({ data }) => setConfig(data as Config));
    supabase.from("horarios_funcionamento").select("dia_semana, abre, fecha").order("dia_semana").then(({ data }) => setHorarios(data ?? []));
  }, []);

  if (carregando || (sessao && !perfil)) return <Carregando />;
  if (sessao && perfil) return <Redirect href={perfil.role === "admin" ? "/agenda" : "/agendar"} />;

  return (
    <Tela>
      {/* Topo / hero */}
      <View style={{ alignItems: "center", paddingVertical: 36 }}>
        <View style={{ width: 84, height: 84, borderRadius: 42, borderWidth: 2, borderColor: cores.dourado, alignItems: "center", justifyContent: "center" }}>
          <Ionicons name="cut" size={40} color={cores.dourado} />
        </View>
        <Text style={[fontes.titulo, { fontSize: 34, marginTop: 18, textAlign: "center", textTransform: "uppercase", letterSpacing: 3 }]}>
          {config?.nome_barbearia ?? "Barbearia"}
        </Text>
        <View style={{ width: 60, height: 3, backgroundColor: cores.dourado, marginVertical: 14 }} />
        <Text style={[fontes.corpo, { color: cores.textoSuave, textAlign: "center" }]}>
          Agende seu horário em segundos. Sem fila, sem espera.
        </Text>
        <View style={{ flexDirection: "row", gap: 12, marginTop: 26, flexWrap: "wrap", justifyContent: "center" }}>
          <Botao titulo="Agendar agora" icone="calendar" onPress={() => router.push("/cadastro")} />
          <Botao titulo="Já tenho conta" variante="contorno" onPress={() => router.push("/login")} />
        </View>
      </View>

      <Secao titulo="Serviços e valores">
        <View style={[estilos.grade, { gap: 12 }]}>
          {servicos.map((s) => (
            <Cartao key={s.id} style={{ flexGrow: 1, flexBasis: 260, marginBottom: 0 }}>
              <Text style={fontes.subtitulo}>{s.nome}</Text>
              {s.descricao ? <Text style={[fontes.legenda, { marginTop: 4 }]}>{s.descricao}</Text> : null}
              <View style={[estilos.linha, { marginTop: 12, justifyContent: "space-between" }]}>
                <Text style={{ color: cores.dourado, fontSize: 20, fontWeight: "800" }}>{dinheiro(s.preco)}</Text>
                <Text style={fontes.legenda}>{s.duracao_min} min</Text>
              </View>
            </Cartao>
          ))}
        </View>
      </Secao>

      <Secao titulo="Horário de funcionamento">
        <Cartao>
          {DIAS.map((nome, i) => {
            const h = horarios.find((x) => x.dia_semana === i);
            return (
              <View key={nome} style={[estilos.linha, { justifyContent: "space-between", paddingVertical: 6 }]}>
                <Text style={fontes.corpo}>{nome}</Text>
                <Text style={{ color: h ? cores.branco : cores.textoSuave }}>
                  {h ? `${h.abre.slice(0, 5)} – ${h.fecha.slice(0, 5)}` : "Fechado"}
                </Text>
              </View>
            );
          })}
        </Cartao>
      </Secao>

      <Text style={[fontes.legenda, { textAlign: "center", marginTop: 28 }]}>
        Tolerância de {config?.tolerancia_min ?? 10} min de atraso. Depois disso, a vaga é liberada para o próximo cliente.
      </Text>
    </Tela>
  );
}
