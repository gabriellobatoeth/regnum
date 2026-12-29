# Arquitetura

```
Navegador A ─┐                                   ┌─ Room (Match, ClockState)  ← autoridade
             ├─ HTTPS /api, WSS /ws ─ Fastify ─ RoomManager ─┤
Navegador B ─┘        + site estático            └─ Store (SQLite ou PostgreSQL)

Navegador: Zustand (store da partida) ─┬─ Three.js / R3F (3D) ou SVG+CSS (2D)
                                       ├─ Interface React
                                       ├─ Web Audio
                                       └─ Web Worker: Stockfish (só IA e análise)
```

## Módulos

| Área | Onde |
|---|---|
| Regras, repetição, 50/75 lances, posição morta | `packages/shared/src/match.ts`, `deadPosition.ts` |
| Relógios | `packages/shared/src/clock.ts` |
| Contrato de rede (esquemas Zod) | `packages/shared/src/protocol.ts` |
| Sessões, salas e autoridade | `apps/server/src/rooms/` |
| Tempo real | `apps/server/src/realtime.ts` |
| Persistência | `apps/server/src/persistence/` |
| Cabeçalhos, origem, limites | `apps/server/src/app.ts`, `security.ts` |
| Renderização, materiais, câmera, entrada | `apps/web/src/three/` |
| Tabuleiro 2D e teclado | `apps/web/src/board2d/` |
| IA e análise | `apps/web/src/ai/engine.ts` |
| Áudio | `apps/web/src/audio/` |
| Interface e textos | `apps/web/src/ui/`, `apps/web/src/i18n/` |

## Partida online

**Entrada.** `POST /api/rooms` cria a sala e devolve o identificador (128 bits aleatórios) e a credencial do anfitrião (256 bits). O link contém só o identificador. O primeiro `POST /api/rooms/:id/join` ocupa a vaga e recebe credencial própria; os seguintes são recusados. O servidor guarda apenas o hash das credenciais. Conhecer o link nunca basta para mover peças.

**Lances.** Cada ação leva um identificador único, o número da partida na sala e, no caso de lance, o número do meio-lance. O servidor valida formato, autorização, turno, legalidade e tempo. Reenvio do mesmo identificador devolve a resposta original sem repetir o efeito, o que torna segura a retransmissão após queda.

**Relógios.** O servidor é a única fonte. O navegador estima a diferença de horário e só desenha a contagem. Há crédito de até 200 ms por lance para compensar latência, limitado para não virar vantagem. O tempo continua correndo durante a queda de um jogador, como no xadrez presencial.

**Desconexão.** O adversário vê o aviso na hora. Passada a tolerância (30 s no bullet, 60 s no blitz, 2 min no rapid, 5 min no clássico, 24 h sem limite de tempo), ele pode reivindicar a vitória. Se não puder dar mate com o material que tem, o resultado é empate.

**Persistência.** Cada mudança é gravada. No desligamento ordenado, os relógios param e a sala é salva; no retorno, tudo é restaurado, e o tempo em que o servidor esteve fora não é cobrado de ninguém.

## Empates

| Automáticos | Dependem de pedido do jogador |
|---|---|
| Afogamento, posição morta, cinco repetições, 75 lances | Três repetições, 50 lances, acordo |

## Renderização

- Modelos em GLB com três níveis de detalhe para as peças, geometria comprimida (Meshopt) e texturas KTX2.
- Luz do salão pré-calculada em mapas separados para o dia e o fogo, o que permite variar a chama sem recalcular sombras. Peças e tabuleiro recebem luz e sombra em tempo real.
- Quatro predefinições (`quality.ts`), escolhidas conforme a GPU detectada, com redução automática se a fluidez cair.
- Se o WebGL faltar ou falhar no meio da partida, o tabuleiro 2D assume com o estado intacto.

## Desvios da especificação

| Sugestão | O que foi feito | Motivo |
|---|---|---|
| Controles de câmera do Drei | Controlador próprio (`rig.ts`, `input.ts`) | Um único dono do gesto evita que arrastar peça gire a câmera, sobretudo no toque |
| PostgreSQL | PostgreSQL **ou** SQLite | O SQLite dispensa segundo serviço em servidor único. Os dois passam pelo mesmo conjunto de testes |
| CSS Modules ou Tailwind | CSS Modules | Identidade visual própria |
| HDRI | Panorama HDR renderizado do próprio salão | Reflexos coerentes com o ambiente e nenhum asset de terceiros |
| Stockfish | Versão "lite", de um só núcleo | Dispensa cabeçalhos de isolamento e baixa em segundos |

O transcodificador de texturas é ajustado na compilação (`apps/web/build/basis.ts`) para não gerar código em execução. Isso permite manter uma política de segurança de conteúdo sem `unsafe-eval`.

## Segurança

Origem verificada em HTTP e WebSocket; política de conteúdo restritiva; HSTS sob HTTPS; limites por IP separados para API e arquivos; limites por conexão; apelidos normalizados, limitados a 20 caracteres e sempre exibidos como texto; salas com expiração; contêiner sem root. Não há segredo no navegador além da credencial da própria cadeira. Os registros do servidor não incluem IP nem apelido.

## Escalar além de uma instância

Uma instância atendeu 500 partidas simultâneas no teste de carga. Para passar disso, seria preciso fixar cada sala em uma instância (roteamento por identificador) ou mover o estado ativo para armazenamento compartilhado com trava por sala.
