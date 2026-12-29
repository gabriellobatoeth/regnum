# Licenças

## Código do REGNUM

GPL-3.0-or-later (texto integral em `LICENSE`).

A escolha decorre do Stockfish, que é GPL-3.0 e é distribuído junto com o jogo. O motor roda em Web Worker próprio e conversa com o cliente só pelo protocolo textual UCI. Há argumento razoável de que isso configura mera agregação e não obra derivada, mas a questão não é pacífica. Licenciar o conjunto sob GPL elimina o risco.

**Consequência prática:** quem receber o jogo (e abrir a página já é receber o cliente) pode pedir o código-fonte correspondente. Vender, cobrar assinatura ou operar o serviço é permitido. Fechar o código do cliente não é. Para um produto proprietário, os caminhos são:

1. retirar o Stockfish e adotar um motor de licença permissiva;
2. executar o motor no servidor, sem distribuí-lo ao navegador (a GPL-3.0, ao contrário da AGPL, não alcança uso por rede).

Como o restante do código é original, a mudança de licença depende só da sua decisão e dessa troca.

## Motor de xadrez

| Item | Licença | Origem | Onde |
|---|---|---|---|
| Stockfish 19 (compilação WebAssembly "lite single", pacote npm `stockfish`) | GPL-3.0 | https://github.com/nmrugg/stockfish.js e https://github.com/official-stockfish/Stockfish | `/vendor/stockfish/`, sem modificações, com `COPYING.txt` ao lado |

A tela "Licenças e créditos" do jogo traz o texto da licença e o link do código-fonte.

## Assets

Nenhum modelo, textura, HDRI, gravação ou imagem de terceiros foi usado. Tudo foi gerado pelos programas em `tools/assets/`, que acompanham o projeto.

| Asset | Origem | Gerador |
|---|---|---|
| Peças (`models/pieces.glb`, 3 níveis de detalhe) | Original, modelagem por campos de distância | `sdf.py`, `pieces.py`, `export_pieces.py` |
| Tabuleiro (`models/board.glb`) | Original | `board.py` |
| Salão (`models/room.glb`) | Original | `room.py` |
| Texturas PBR (mármores, nogueira, carvalho, pedra, veludo, couro, latão) | Originais, ruído procedural | `textures.py`, `pack.mjs` |
| Iluminação pré-calculada e mapa HDR | Originais, renderizados do próprio salão no Blender Cycles | `room.py`, `finish.py` |
| Sons e trilha de alaúde | Originais, síntese digital | `audio.py` |
| Símbolo, ícones e silhuetas 2D | Originais | `apps/web/src/ui/Logo.tsx`, `Icon.tsx`, `silhouettes.json` |

O Blender (GPL) e o NumPy (BSD) foram usados só como ferramentas. A licença deles não alcança os arquivos produzidos.

## Fontes

Cinzel, Cormorant Garamond e Inter: SIL Open Font License 1.1, servidas pelo próprio site (pacotes `@fontsource`), sem requisição ao Google Fonts.

## Componente modificado

`basis_transcoder.js` (Basis Universal, Apache-2.0, Binomial LLC, distribuído com o Three.js) é ajustado na compilação para não gerar código em tempo de execução. A alteração está em `apps/web/build/basis.ts` e é indicada no cabeçalho do arquivo servido.

## Dependências de produção

Resumo: MIT (152), ISC (9), BlueOak-1.0.0 (6), Apache-2.0 (5), BSD-3-Clause (5), OFL-1.1 (3), BSD-2-Clause (1), CC0-1.0 (1), Zlib (1), GPL-3.0 (1).

| Pacote | Versão | Licença |
|---|---|---|
| @babel/runtime | 7.29.20 | MIT |
| @dimforge/rapier3d-compat | 0.12.0 | Apache-2.0 |
| @fastify/accept-negotiator | 2.1.4 | MIT |
| @fastify/ajv-compiler | 4.0.9 | MIT |
| @fastify/deepmerge | 3.2.4 | MIT |
| @fastify/error | 4.3.0 | MIT |
| @fastify/fast-json-stringify-compiler | 5.2.0 | MIT |
| @fastify/forwarded | 3.1.2 | MIT |
| @fastify/helmet | 13.2.1 | MIT |
| @fastify/merge-json-schemas | 0.2.2 | MIT |
| @fastify/proxy-addr | 5.1.3 | MIT |
| @fastify/rate-limit | 11.3.1 | MIT |
| @fastify/send | 4.2.1 | MIT |
| @fastify/static | 11.0.0 | MIT |
| @fontsource-variable/inter | 6.0.1 | OFL-1.1 |
| @fontsource/cinzel | 6.0.0 | OFL-1.1 |
| @fontsource/cormorant-garamond | 6.0.1 | OFL-1.1 |
| @isaacs/nonrecursive-glob-match | 1.1.13 | BlueOak-1.0.0 |
| @lukeed/ms | 2.0.2 | MIT |
| @mediapipe/tasks-vision | 0.10.17 | Apache-2.0 |
| @monogrid/gainmap-js | 3.7.5 | MIT |
| @pinojs/redact | 0.4.0 | MIT |
| @react-three/drei | 10.7.9 | MIT |
| @react-three/fiber | 9.8.2 | MIT |
| @react-three/postprocessing | 3.2.3 | MIT |
| @socket.io/component-emitter | 3.1.2 | MIT |
| @tweenjs/tween.js | 23.1.3 | MIT |
| @types/cors | 2.8.19 | MIT |
| @types/draco3d | 1.4.10 | MIT |
| @types/node | 22.20.8 | MIT |
| @types/offscreencanvas | 2019.7.3 | MIT |
| @types/react | 19.3.4 | MIT |
| @types/react-reconciler | 0.28.9 | MIT |
| @types/stats.js | 0.17.4 | MIT |
| @types/three | 0.187.0 | MIT |
| @types/webxr | 0.5.24 | MIT |
| @types/ws | 8.18.2 | MIT |
| @use-gesture/core | 10.3.1 | MIT |
| @use-gesture/react | 10.3.1 | MIT |
| abstract-logging | 2.0.1 | MIT |
| accepts | 1.3.9 | MIT |
| ajv | 8.21.0 | MIT |
| ajv-formats | 3.0.1 | MIT |
| atomic-sleep | 1.0.0 | MIT |
| avvio | 9.3.1 | MIT |
| balanced-match | 4.0.4 | MIT |
| base64-js | 1.5.1 | MIT |
| bidi-js | 1.1.0 | MIT |
| brace-expansion | 5.1.6 | MIT |
| buffer | 6.0.3 | MIT |
| camera-controls | 3.1.2 | MIT |
| chess.js | 1.4.0 | BSD-2-Clause |
| content-disposition | 3.1.0 | MIT |
| cookie | 2.0.2 | MIT |
| cookie | 0.7.2 | MIT |
| cors | 2.8.6 | MIT |
| cross-env | 7.0.3 | MIT |
| cross-spawn | 7.1.2 | MIT |
| csstype | 3.2.4 | MIT |
| debug | 4.4.3 | MIT |
| depd | 2.0.0 | MIT |
| dequal | 2.0.3 | MIT |
| detect-gpu | 5.0.70 | MIT |
| draco3d | 1.5.9 | Apache-2.0 |
| engine.io | 6.6.13 | MIT |
| engine.io-client | 6.6.9 | MIT |
| engine.io-parser | 5.2.3 | MIT |
| escape-html | 1.0.3 | MIT |
| fast-decode-uri-component | 1.0.1 | MIT |
| fast-deep-equal | 3.1.5 | MIT |
| fast-json-stringify | 7.4.3 | MIT |
| fast-querystring | 1.1.2 | MIT |
| fast-uri | 3.1.9 | BSD-3-Clause |
| fast-uri | 4.2.4 | BSD-3-Clause |
| fastify | 5.12.10 | MIT |
| fastify-plugin | 6.0.1 | MIT |
| fastq | 1.20.5 | ISC |
| fflate | 0.8.4 | MIT |
| fflate | 0.6.11 | MIT |
| find-my-way | 9.11.0 | MIT |
| glob | 14.0.9 | BlueOak-1.0.0 |
| glsl-noise | 0.0.0 | MIT |
| helmet | 8.3.1 | MIT |
| hls.js | 1.7.5 | Apache-2.0 |
| http-errors | 2.0.1 | MIT |
| ieee754 | 1.2.1 | BSD-3-Clause |
| immediate | 3.0.6 | MIT |
| inherits | 2.0.4 | ISC |
| ip-address | 10.7.8 | MIT |
| ipaddr.js | 2.5.0 | MIT |
| is-promise | 2.2.2 | MIT |
| isexe | 2.0.0 | ISC |
| its-fine | 2.1.1 | MIT |
| json-schema-ref-resolver | 3.0.1 | MIT |
| json-schema-traverse | 1.0.0 | MIT |
| lie | 3.3.0 | MIT |
| light-my-request | 6.8.4 | BSD-3-Clause |
| lru-cache | 11.6.8 | BlueOak-1.0.0 |
| maath | 0.10.8 | MIT |
| meshline | 3.3.1 | MIT |
| meshoptimizer | 1.1.1 | MIT |
| mime | 3.0.0 | MIT |
| mime-db | 1.52.0 | MIT |
| mime-types | 2.1.35 | MIT |
| minimatch | 11.0.28 | BlueOak-1.0.0 |
| minipass | 7.1.3 | BlueOak-1.0.0 |
| ms | 2.1.3 | MIT |
| n8ao | 2.1.2 | CC0-1.0 |
| negotiator | 0.6.5 | MIT |
| object-assign | 4.1.1 | MIT |
| on-exit-leak-free | 2.1.2 | MIT |
| path-key | 3.1.1 | MIT |
| path-scurry | 3.0.3 | BlueOak-1.0.0 |
| pg | 8.23.1 | MIT |
| pg-connection-string | 2.14.1 | MIT |
| pg-int8 | 1.0.1 | ISC |
| pg-pool | 3.14.0 | MIT |
| pg-protocol | 1.16.1 | MIT |
| pg-types | 2.2.0 | MIT |
| pgpass | 1.0.5 | MIT |
| pino | 10.4.0 | MIT |
| pino-abstract-transport | 3.0.0 | MIT |
| pino-std-serializers | 7.1.0 | MIT |
| postgres-array | 2.0.0 | MIT |
| postgres-bytea | 1.0.1 | MIT |
| postgres-date | 1.0.7 | MIT |
| postgres-interval | 1.2.0 | MIT |
| postprocessing | 6.39.6 | Zlib |
| potpack | 1.0.2 | ISC |
| process-warning | 5.1.1 | MIT |
| promise-worker-transferable | 1.0.4 | Apache-2.0 |
| quick-format-unescaped | 4.0.4 | MIT |
| react | 19.3.1 | MIT |
| react-dom | 19.3.1 | MIT |
| react-use-measure | 2.1.7 | MIT |
| real-require | 1.0.0 | MIT |
| require-from-string | 2.0.2 | MIT |
| ret | 0.5.1 | MIT |
| reusify | 1.1.0 | MIT |
| rfdc | 1.4.1 | MIT |
| safe-regex2 | 5.1.2 | MIT |
| safe-stable-stringify | 2.5.0 | MIT |
| scheduler | 0.28.0 | MIT |
| secure-json-parse | 4.1.1 | BSD-3-Clause |
| semver | 7.8.6 | ISC |
| set-cookie-parser | 4.1.1 | MIT |
| setprototypeof | 1.2.0 | ISC |
| shebang-command | 2.0.0 | MIT |
| shebang-regex | 3.0.0 | MIT |
| socket.io | 4.8.4 | MIT |
| socket.io-adapter | 2.5.9 | MIT |
| socket.io-client | 4.8.4 | MIT |
| socket.io-parser | 4.2.8 | MIT |
| sonic-boom | 4.2.1 | MIT |
| split2 | 4.2.0 | ISC |
| stats-gl | 2.4.2 | MIT |
| stats.js | 0.17.0 | MIT |
| statuses | 2.0.2 | MIT |
| stockfish | 19.0.2 | GPL-3.0 |
| suspend-react | 0.1.3 | MIT |
| thread-stream | 4.2.1 | MIT |
| three | 0.187.0 | MIT |
| three | 0.170.0 | MIT |
| three-mesh-bvh | 0.8.3 | MIT |
| three-stdlib | 2.36.1 | MIT |
| toad-cache | 3.7.4 | MIT |
| toidentifier | 1.0.1 | MIT |
| troika-three-text | 0.52.5 | MIT |
| troika-three-utils | 0.52.5 | MIT |
| troika-worker-utils | 0.52.0 | MIT |
| tunnel-rat | 0.1.2 | MIT |
| undici-types | 6.21.0 | MIT |
| use-sync-external-store | 1.7.0 | MIT |
| utility-types | 3.11.0 | MIT |
| vary | 1.1.2 | MIT |
| webgl-constants | 1.1.1 | MIT |
| webgl-sdf-generator | 1.1.1 | MIT |
| which | 2.0.2 | ISC |
| ws | 8.23.4 | MIT |
| xmlhttprequest-ssl | 2.1.3 | MIT |
| xtend | 4.0.2 | MIT |
| zod | 4.6.7 | MIT |
| zustand | 4.5.7 | MIT |
| zustand | 5.1.1 | MIT |
