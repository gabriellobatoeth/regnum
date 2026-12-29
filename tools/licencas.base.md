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

Resumo: {{RESUMO}}.

{{TABELA}}
