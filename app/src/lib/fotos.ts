// =====================================================================
//  Fotos do topo da home: escolher no celular/computador, enviar e apagar.
//
//  Onde ficam:
//   • o ARQUIVO vai para o Supabase Storage, no bucket público "vitrine";
//   • o ENDEREÇO da foto e a ordem ficam na tabela fotos_vitrine.
//  Só admin consegue enviar/apagar (regra no banco, não só no app).
// =====================================================================
import * as ImagePicker from "expo-image-picker";
import { supabase } from "./supabase";

export type Foto = { id: string; caminho: string; url: string; legenda: string | null; ordem: number };

/** Abre a galeria, envia a foto escolhida e cadastra no fim da lista. Devolve false se o admin cancelou. */
export async function escolherEEnviarFoto(proximaOrdem: number): Promise<boolean> {
  const escolha = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    quality: 0.8,          // comprime um pouco: a home carrega mais rápido
    allowsEditing: true,   // deixa recortar
    aspect: [16, 9],       // formato do topo do site
  });
  if (escolha.canceled || !escolha.assets?.length) return false;

  const foto = escolha.assets[0];
  const tipo = foto.mimeType ?? "image/jpeg";
  const extensao = tipo.split("/")[1]?.replace("jpeg", "jpg") ?? "jpg";
  const caminho = `topo/${Date.now()}.${extensao}`;   // nome único

  // Lê o arquivo escolhido como bytes (funciona igual no celular e no navegador)
  const bytes = await (await fetch(foto.uri)).arrayBuffer();

  const { error: erroUpload } = await supabase.storage.from("vitrine").upload(caminho, bytes, { contentType: tipo });
  if (erroUpload) throw erroUpload;

  const { data } = supabase.storage.from("vitrine").getPublicUrl(caminho);
  const { error } = await supabase.from("fotos_vitrine").insert({ caminho, url: data.publicUrl, ordem: proximaOrdem });
  if (error) throw error;
  return true;
}

/** Apaga o arquivo do Storage e a linha da tabela */
export async function apagarFoto(foto: Foto) {
  await supabase.storage.from("vitrine").remove([foto.caminho]);
  const { error } = await supabase.from("fotos_vitrine").delete().eq("id", foto.id);
  if (error) throw error;
}

/** Troca a posição de duas fotos (setas ▲▼ em Ajustes) */
export async function trocarOrdem(a: Foto, b: Foto) {
  await supabase.from("fotos_vitrine").update({ ordem: b.ordem }).eq("id", a.id);
  await supabase.from("fotos_vitrine").update({ ordem: a.ordem }).eq("id", b.id);
}
