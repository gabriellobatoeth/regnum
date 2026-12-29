// Compila a prévia sem servidor em apps/web/dist-preview: `npm run build:preview`.
import { execSync } from 'node:child_process';
import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
const dir = 'apps/web/dist-preview';
execSync('npm run build -w @regnum/web', { stdio: 'inherit', env: { ...process.env, VITE_PREVIEW: '1' } });
for (const f of readdirSync(`${dir}/assets`)) if (/\.(glb|ktx2|hdr)$|^inter-(cyrillic|greek|vietnamese)|_2k-/.test(f) && !/^lm_.*_2k-/.test(f)) rmSync(`${dir}/assets/${f}`);
const html = readFileSync(`${dir}/index.html`, 'utf8');
writeFileSync(`${dir}/index.html`, html.replace('</title>', '</title>\n    <meta name="claude:search" content="Jogo de xadrez 3D em português, ambientado em um salão medieval à luz de velas, com peças esculpidas e tabuleiro de mármore. Joga-se contra o Stockfish em cinco níveis, a dois no mesmo aparelho ou em modo de análise com avaliação, FEN e PGN. Também conhecido como xadrez contra o computador, 3D chess." />'));
