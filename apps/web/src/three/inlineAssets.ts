import { Cache } from 'three';

/**
 * Só na prévia: hospedagens de página estática costumam recusar .glb, .ktx2 e .hdr, então cada um viaja dentro de um módulo.
 * As texturas de 2048 ficam de fora para conter o peso.
 */
const modules = import.meta.glob<string>(['../assets/textures/*_512.ktx2', '../assets/textures/*_1024.ktx2', '../assets/models/*.glb', '../assets/env/*.hdr'], { query: '?inline', import: 'default' });

/** Deixa o arquivo no cache do Three.js sob o endereço que os carregadores vão pedir. */
export async function preload(url: string, source: string): Promise<void> {
  const data = await modules[source]!(), raw = atob(data.slice(data.indexOf(',') + 1)), bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  Cache.enabled = true;
  Cache.add(`file:${url}`, bytes.buffer);
}
