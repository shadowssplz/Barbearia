// Faixa de dias + grade de horários livres (usada no agendar e no remarcar)
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import { diaCurto, diaSemana, hoje, hora, somarDias } from "@/lib/formato";
import { supabase } from "@/lib/supabase";
import { cores } from "@/lib/tema";
import { Chip, estilos, Vazio } from "./ui";

export function SeletorHorario({ barbeiroId, duracao, selecionado, onSelecionar, dia, onDia, diasAFrente = 21 }: {
  barbeiroId: string; duracao: number;
  selecionado: string | null; onSelecionar: (iso: string) => void;
  dia: string; onDia: (ymd: string) => void; diasAFrente?: number;
}) {
  const [horarios, setHorarios] = useState<string[]>([]);
  const [carregando, setCarregando] = useState(false);
  const dias = Array.from({ length: diasAFrente }, (_, i) => somarDias(hoje(), i));

  useEffect(() => {
    let ativo = true;
    setCarregando(true);
    supabase.rpc("horarios_livres", { p_barbeiro: barbeiroId, p_data: dia, p_duracao: duracao })
      .then(({ data }) => { if (ativo) { setHorarios((data as string[]) ?? []); setCarregando(false); } });
    return () => { ativo = false; };
  }, [barbeiroId, duracao, dia]);

  return (
    <View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 14 }}>
        {dias.map((d, i) => {
          const ativo = d === dia;
          return (
            <Pressable key={d} onPress={() => onDia(d)}
              style={{
                width: 62, paddingVertical: 10, marginRight: 8, borderRadius: 12, alignItems: "center",
                backgroundColor: ativo ? cores.dourado : cores.cartao, borderWidth: 1,
                borderColor: ativo ? cores.dourado : cores.borda,
              }}>
              <Text style={{ color: ativo ? "#0A0A0A" : cores.textoSuave, fontSize: 12, fontWeight: "600" }}>
                {i === 0 ? "hoje" : diaSemana(d)}
              </Text>
              <Text style={{ color: ativo ? "#0A0A0A" : cores.branco, fontSize: 18, fontWeight: "800" }}>{d.slice(8, 10)}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {carregando ? <ActivityIndicator color={cores.dourado} style={{ margin: 20 }} /> :
        horarios.length === 0 ? <Vazio texto={`Sem horários livres em ${diaCurto(dia)}.`} icone="calendar-outline" /> : (
          <View style={estilos.grade}>
            {horarios.map((h) => (
              <Chip key={h} texto={hora(h)} ativo={h === selecionado} onPress={() => onSelecionar(h)} />
            ))}
          </View>
        )}
    </View>
  );
}
