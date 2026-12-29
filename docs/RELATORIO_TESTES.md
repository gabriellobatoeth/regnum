# Relatório de testes

Execução de 28 e 29/12/2026. As suítes de contêineres, carga, 3D e pacotes rodaram antes das últimas mudanças no servidor (origem do IP no limite de requisições e troca de versão com partida em andamento); as demais rodaram depois delas. Ambiente: Linux, 4 núcleos, sem GPU, Node 22, Chromium do Playwright. Resultados brutos em `docs/testes/*.json`.

| Suíte | Resultado | O que usa |
|---|---|---|
| Tipos (`npm run typecheck`) | Sem erros | |
| Regras, relógios, servidor, cliente (`npm test`) | 116 de 116 | PostgreSQL 16 real e SQLite |
| Ponta a ponta, modo 2D | 36 de 36 | Dois ou três navegadores isolados |
| Ponta a ponta, modo 3D | 5 de 5 | WebGL 2 por software |
| Pilha de produção em contêineres | 2 de 2 | `docker-compose.yml` entregue: Caddy (HTTPS e WSS), aplicação, PostgreSQL |
| Pacotes entregues, em pasta vazia | 2 de 2 | O código-fonte instala, compila e sobe; a versão compilada instala e sobe |

A suíte de regras compara a contagem de lances legais com valores de referência conhecidos (perft) em três posições, incluindo a "Kiwipete", que concentra roques, en passant e promoções.

**Ressalva sobre a pilha de contêineres:** a imagem foi construída com o certificado do proxy deste ambiente acrescentado, única diferença em relação ao `Dockerfile` entregue. O certificado HTTPS era local, não público.

**Carga** (servidor e clientes na mesma máquina, SQLite):

| Partidas simultâneas | Conexões | Lances | Erros | Entrega ao adversário, mediana | 95% | 99% |
|---|---|---|---|---|---|---|
| 100 | 200 | 2.046 | 0 | 0,9 ms | 1,6 ms | 2,5 ms |
| 500 | 1.000 | 13.975 | 0 | 1,2 ms | 4,9 ms | 22,5 ms |

Esses tempos medem o servidor. Pela internet, soma-se a latência da rede.

## Critérios de aceitação

| | Critério | Evidência |
|---|---|---|
| ✅ | O jogo abre pelo navegador | Todas as suítes de ponta a ponta |
| ✅ | O cenário 3D carrega corretamente | `salao`: cena carrega sem erro no console |
| ✅ | Peças com geometria 3D real | Malhas em `pieces.glb`, três níveis de detalhe |
| ✅ | Peças reconhecíveis em todas as perspectivas | Revisão visual das capturas nas cinco câmeras. É julgamento meu, não teste automático |
| ✅ | Movimentos legais funcionam | Perft e ponta a ponta |
| ✅ | Movimentos ilegais bloqueados | Cliente e servidor |
| ✅ | Roque, en passant e promoção | Nas regras e na interface, com as quatro promoções |
| ✅ | Mate e empates identificados | Mate, afogamento, repetição, 50/75 lances, posição morta |
| ✅ | Relógios sincronizados | Inclusive com cerca de 500 ms de latência variável |
| ✅ | Criar sala privada | `mesa.online` |
| ✅ | Copiar link de convite | `mesa.online` |
| ✅ | Adversário acessa pelo link | `mesa.online` |
| ✅ | Dois jogadores simultâneos | Partida completa até o mate |
| ✅ | Movimentos aparecem nos dois lados | Idem |
| ✅ | Orientação própria do tabuleiro | Em 2D e em 3D |
| ✅ | Terceiro não assume a vaga | Inclusive com credencial forjada |
| ✅ | Atualizar a página preserva a partida | As duas páginas ao mesmo tempo |
| ✅ | Reconexão após queda de internet | Um lado, os dois lados, com lance pendente entregue uma só vez |
| ✅ | Revanche | Cores trocadas, nova partida |
| ✅ | Exportação em PGN | Conteúdo do arquivo conferido |
| ⚠️ | Funciona em dispositivos móveis | Toque e layout em iPhone SE, iPhone 15, Pixel 7 e iPad **emulados** no Chromium. Nenhum aparelho físico |
| ✅ | Áudio pode ser desativado | Saída de áudio medida em zero |
| ✅ | Configurações gráficas | As quatro predefinições mudam a renderização sem erro |
| ✅ | Sem botões decorativos | Controles principais da partida, dos menus e das configurações acionados com efeito conferido |
| ✅ | Sem erros críticos no console | Restam avisos do Three.js e do driver de vídeo por software |
| ✅ | URL pública efetivamente testada | 29/12/2026, https://regnum-10e6.onrender.com: convite, partida entre dois navegadores por HTTPS e WSS, atualização das duas páginas e terceiro barrado (`docs/testes/publicado.json`). Cena 3D carregada sem erros em tela de computador e em iPhone emulado. IP forjado não burla o limite de requisições |
| ✅ | Troca de versão com partida em andamento | 29/12/2026, no endereço público: nova versão publicada no meio de uma partida, com lances antes, durante e depois. Os jogadores reconectaram sozinhos, e a lista de lances ficou idêntica nos dois navegadores, inclusive após atualizar as páginas |

## Condições adversas exercitadas

Latência alta e variável, queda de um lado, queda dos dois, atualização simultânea, evento duplicado, reinício do servidor no meio da partida (SQLite e PostgreSQL), perda do contexto gráfico, apelido com código malicioso, excesso de requisições, origem não autorizada.

## Defeitos encontrados pelos testes e corrigidos

- O limite de requisições contava texturas e sons, o que bloquearia jogadores na mesma rede. Agora arquivos e API têm cotas separadas.
- No 3D, clicar em um peão podia selecionar o rei atrás dele. A seleção passou a usar a silhueta real das peças.
- O texto de privacidade dizia que os dados eram apagados com a sala, mas as partidas encerradas ficavam guardadas. Passaram a ser apagadas em 30 dias, e o texto foi corrigido.
- A política de segurança bloqueava o carregamento das texturas comprimidas. O componente foi ajustado, sem afrouxar a política.

## Não testado

FPS em placa de vídeo real, Safari, Firefox, aparelhos físicos, qualidade auditiva dos sons, redes móveis reais, publicação no Fly.io (o arquivo `fly.toml` não foi executado).

## Capturas

| | |
|---|---|
| ![Menu](capturas/menu-desktop.jpg) | ![Partida](capturas/partida-desktop.jpg) |
| ![Peças](capturas/pecas-de-perto.jpg) | ![Salão](capturas/salao.jpg) |
| ![Pretas](capturas/partida-pretas.jpg) | ![Fim de partida](capturas/fim-de-partida.jpg) |
| ![Celular](capturas/partida-celular.jpg) | ![Modo 2D](capturas/modo-2d.jpg) |

Também em `docs/capturas`: convite, análise, configurações, menu no celular e celular deitado.
