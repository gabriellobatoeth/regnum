# REGNUM — The Art of Strategy

Xadrez tridimensional em um salão medieval, no navegador, com partidas online por link de convite. Sem cadastro e sem instalação.

![Partida](docs/capturas/partida-desktop.jpg)

| Documento | Conteúdo |
|---|---|
| [docs/STATUS.md](docs/STATUS.md) | Situação real de cada funcionalidade e limitações |
| [docs/PUBLICACAO.md](docs/PUBLICACAO.md) | Como colocar no ar e validar o endereço público |
| [docs/ARQUITETURA.md](docs/ARQUITETURA.md) | Componentes, protocolo, decisões e desvios da especificação |
| [docs/RELATORIO_TESTES.md](docs/RELATORIO_TESTES.md) | O que foi testado, como e com qual resultado |
| [LICENCAS.md](LICENCAS.md) | Licenças de assets e dependências, e o efeito da GPL |

## Executar

Requer Node 22.13 ou mais novo.

```bash
npm ci
```

```bash
npm run build
```

```bash
npm start
```

Abra `http://localhost:8080`. Sem `DATABASE_URL`, as partidas ficam em `./data/regnum.db` (SQLite). As variáveis disponíveis estão em `.env.example`.

Para desenvolver, `npm run dev` sobe o servidor em 8080 e o Vite com recarga em `http://localhost:5173`.

## Testar

| Comando | Cobre |
|---|---|
| `npm run typecheck` | Tipos de todos os pacotes e dos testes |
| `npm test` | Regras, relógios, PGN, servidor e cliente. Com `TEST_DATABASE_URL`, também o PostgreSQL |
| `npm run test:e2e` | Dois navegadores reais, celular emulado, 3D e 2D. Exige `npm run build` antes |
| `REGNUM_URL=https://… npm run test:publicado` | O endereço já publicado |
| `node tools/carga.mjs http://localhost:8080 200 20` | Carga: 200 partidas simultâneas por 20 s |

Os testes de navegador precisam do Chromium do Playwright (`npx playwright install chromium`) ou de `CHROMIUM_PATH`.

## Estrutura

```
packages/shared   regras, relógio, PGN e contrato de rede (navegador e servidor usam o mesmo código)
apps/server       Fastify, Socket.IO, salas, persistência SQLite/PostgreSQL
apps/web          React, Three.js, interface, áudio e Stockfish em Web Worker
e2e               testes de ponta a ponta (Playwright)
tools/assets      geradores dos modelos, texturas, iluminação e sons
```

Os arquivos finais dos assets já estão em `apps/web/src/assets`. Só é preciso rodar `tools/assets` para alterá-los: exige Python com NumPy, SciPy, Pillow e Shapely, o módulo `bpy` do Blender e o FFmpeg.
