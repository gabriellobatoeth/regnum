import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { staticBasisTranscoder } from './build/basis';

const require = createRequire(import.meta.url);
const PREVIEW = process.env.VITE_PREVIEW === '1';
const here = dirname(fileURLToPath(import.meta.url));

/** Copia para `public/vendor` os binários servidos como estão: Stockfish (com sua licença) e o transcodificador Basis. */
function vendor(): Plugin {
  return {
    name: 'regnum-vendor',
    buildStart() {
      const out = join(here, 'public/vendor');
      const sf = join(dirname(require.resolve('stockfish/package.json')));
      mkdirSync(join(out, 'stockfish'), { recursive: true });
      mkdirSync(join(out, 'basis'), { recursive: true });
      for (const f of ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm']) cpSync(join(sf, 'bin', f), join(out, 'stockfish', f));
      cpSync(join(sf, 'Copying.txt'), join(out, 'stockfish/COPYING.txt'));
      const basis = join(dirname(require.resolve('three')), '../examples/jsm/libs/basis'); // o pacote não exporta package.json
      writeFileSync(join(out, 'basis/basis_transcoder.js'), staticBasisTranscoder(readFileSync(join(basis, 'basis_transcoder.js'), 'utf8')));
      cpSync(join(basis, 'basis_transcoder.wasm'), join(out, 'basis/basis_transcoder.wasm'));
    },
  };
}

/** Gera .br e .gz ao lado de cada arquivo compressível; o servidor os entrega prontos. */
function precompress(): Plugin {
  const exts = new Set(['.js', '.css', '.html', '.svg', '.json', '.wasm', '.webmanifest', '.glb', '.txt']);
  return {
    name: 'regnum-precompress', apply: 'build', enforce: 'post',
    closeBundle() {
      const walk = (dir: string) => {
        for (const name of readdirSync(dir)) {
          const p = join(dir, name);
          if (statSync(p).isDirectory()) { walk(p); continue; }
          if (!exts.has(extname(p)) || statSync(p).size < 1024) continue;
          const src = readFileSync(p);
          writeFileSync(`${p}.br`, brotliCompressSync(src, { params: { [constants.BROTLI_PARAM_QUALITY]: 10, [constants.BROTLI_PARAM_SIZE_HINT]: src.length } }));
          writeFileSync(`${p}.gz`, gzipSync(src, { level: 9 }));
        }
      };
      if (existsSync(join(here, 'dist'))) walk(join(here, 'dist')); // closeBundle roda mesmo se a compilação falhar
    },
  };
}

export default defineConfig({
  define: { __PREVIEW__: PREVIEW },
  // Prévia: caminhos relativos, sem servidor e em pasta própria.
  base: PREVIEW ? './' : '/',
  plugins: [react(), vendor(), ...(PREVIEW ? [] : [precompress()])],
  resolve: { alias: { '@': join(here, 'src'), '@regnum/shared': join(here, '../../packages/shared/src/index.ts') }, dedupe: ['three', 'react', 'react-dom'] },
  assetsInclude: ['**/*.glb', '**/*.hdr', '**/*.ktx2'],
  build: {
    outDir: PREVIEW ? 'dist-preview' : 'dist',
    target: 'es2022', assetsInlineLimit: 0, chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks: (id: string) => /node_modules\/(react|react-dom|scheduler|zustand)\//.test(id) ? 'react'
          : /node_modules\/(three|@react-three|postprocessing|three-stdlib|camera-controls|n8ao|troika|maath|meshoptimizer)/.test(id) ? 'three' : undefined,
      },
    },
  },
  server: { port: 5173, proxy: { '/api': 'http://localhost:8080', '/ws': { target: 'http://localhost:8080', ws: true } } },
});
