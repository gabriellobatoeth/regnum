/**
 * Empacota texturas para a GPU (KTX2/Basis). Os GLB são tratados por glb.mjs.
 * Uso: node tools/assets/pack.mjs <texturas> <saida> [filtro]
 */
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';

/** Tamanhos por superfície: o mármore é protagonista; piso, parede e nogueira cobrem muita tela; o resto é detalhe de fundo. */
const SIZES = {
  marble_ivory: [1024], marble_nero: [1024], walnut: [512, 1024, 2048], oak_floor: [512, 1024, 2048], stone_wall: [512, 1024, 2048],
  stone_carved: [512, 1024], velvet: [512], leather: [512], brass: [512],
};

async function encode({ src, out, size, kind }) {
  const [{ encodeToKTX2 }, { default: sharp }] = await Promise.all([import('ktx2-encoder'), import('sharp')]);
  const imageDecoder = async (buf) => {
    const { data, info } = await sharp(buf).resize(size, size, { kernel: 'lanczos3' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    return { data: new Uint8Array(data), width: info.width, height: info.height };
  };
  const normal = kind === 'normal';
  const ktx = await encodeToKTX2(new Uint8Array(await readFile(src)), {
    imageDecoder, generateMipmap: true, isUASTC: normal, uastcLDRQualityLevel: 1, needSupercompression: normal,
    enableRDO: normal, rdoQualityLevel: 1.8, isNormalMap: normal, isPerceptual: kind === 'color', isSetKTX2SRGBTransferFunc: kind === 'color',
    qualityLevel: kind === 'color' ? 200 : 170, compressionLevel: 2,
  });
  await writeFile(out, ktx);
  return `${out.split('/').pop()} ${(ktx.length / 1024).toFixed(0)} KB`;
}

if (isMainThread) {
  const [src, out, filter = ''] = process.argv.slice(2);
  await mkdir(out, { recursive: true });
  const jobs = [], existing = new Set(await readdir(out)); // apague um arquivo para gerá-lo de novo
  for (const f of (await readdir(src)).filter((f) => f.endsWith('.webp') && f.includes(filter))) {
    const [, name, kind] = f.match(/^(.+)_(color|normal|orm)\.webp$/);
    for (const size of SIZES[name]) {
      const file = `${name}_${kind}_${size}.ktx2`;
      if (!existing.has(file)) jobs.push({ src: `${src}/${f}`, out: `${out}/${file}`, size, kind });
    }
  }
  jobs.sort((a, b) => b.size - a.size);
  const run = async () => {
    for (let j; (j = jobs.shift());) {
      console.log(await new Promise((res, rej) => { const w = new Worker(fileURLToPath(import.meta.url), { workerData: j }); w.once('message', res); w.once('error', rej); }));
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Number(process.env.JOBS) || availableParallelism() - 1) }, run));
} else {
  parentPort.postMessage(await encode(workerData));
}
