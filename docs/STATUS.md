# Situação do desenvolvimento

Atualizado em 28/12/2026. **Pronto** significa implementado e exercitado; a evidência está em [RELATORIO_TESTES.md](RELATORIO_TESTES.md). **Parcial** e **Pendente** dizem o que falta.

| Fase | Situação |
|---|---|
| 1. Estrutura e motor de xadrez | Pronto |
| 2. Tabuleiro 3D, peças, mouse e toque | Pronto |
| 3. Multiplayer, convites, sincronização, reconexão | Pronto |
| 4. Modelagem, materiais, cenário, iluminação | Pronto |
| 5. Interface, animações, som | Parcial: sons verificados por medição, não por audição |
| 6. IA, análise, modalidades | Pronto |
| 7. Otimização, responsividade, testes | Parcial: falta medir FPS em placas de vídeo reais e testar em Safari, Firefox e aparelhos físicos |
| 8. Publicação e validação externa | Concluída em 29/12/2026: https://regnum-10e6.onrender.com (Render, plano gratuito) |

## Funcionalidades

| Funcionalidade | Situação |
|---|---|
| Regras completas da FIDE, SAN, FEN, PGN | Pronto |
| Empates automáticos e por reivindicação separados | Pronto, com duas ressalvas abaixo |
| Clique, arrastar e soltar, toque e teclado | Pronto |
| Convite por link, vaga única, terceiros barrados | Pronto |
| Servidor como autoridade de lances, turnos, relógios e resultado | Pronto |
| Reconexão, atualização de página, reinício do servidor | Pronto |
| Empate, abandono, revanche, vitória por ausência | Pronto |
| SQLite e PostgreSQL | Pronto |
| Partida local, contra o Stockfish (cinco níveis), análise livre | Pronto |
| Controles de tempo da especificação e personalizado | Pronto |
| Cinco modos de câmera, inversão, introdução com opção de pular | Pronto |
| Salão, tabuleiro e seis peças em geometria própria | Pronto |
| Quatro predefinições gráficas com detecção automática | Pronto |
| Alternativa 2D quando o WebGL falta ou falha | Pronto |
| Sons de peças, lareira, vento, avisos e trilha de alaúde | Pronto, sem avaliação auditiva |
| Volumes independentes e silenciar | Pronto |
| Modo de concentração, tela cheia, painéis recolhíveis | Pronto |
| Interface em português, textos isolados para tradução | Pronto. Só o português existe |
| URL pública | https://regnum-10e6.onrender.com |

## Limitações conhecidas

**Verificação**

1. **Sem GPU neste ambiente.** O 3D foi testado com renderização por software. As metas de 60 e 30 FPS não foram medidas. O jogo reduz a qualidade sozinho se a fluidez cair, e a opção "Mostrar quadros por segundo" permite conferir em cada aparelho.
2. **Só Chromium.** Celulares e tablets foram emulados. Safari, Firefox e aparelhos físicos não foram testados.
3. **Sons não ouvidos.** Foram sintetizados e conferidos por medição de volume e duração. Precisam de uma escuta sua.

**Regras**

4. A reivindicação de empate vale para a posição já no tabuleiro. A regra que permite anunciar o lance que *vai* produzir a repetição não foi implementada.
5. Posições mortas por bloqueio total de peões são detectadas de forma conservadora: na dúvida, a partida segue. Nesse caso, resta o acordo ou os 50 lances.

**Integridade competitiva**

6. A engine não aparece em partidas online, mas nenhum site impede o adversário de usá-la em outra aba. Não há detecção de trapaça.

**Operação**

7. Uma única instância do servidor. No teste de carga, ela atendeu 500 partidas simultâneas.
8. Quem limpar os dados do navegador perde a credencial da cadeira e não consegue voltar à partida. É o preço de não exigir cadastro.

**Jurídico**

9. **GPL-3.0.** O conjunto herda a licença do Stockfish. Impede fechar o código do cliente; ver as alternativas em [LICENCAS.md](../LICENCAS.md).
10. **Registros de acesso.** O servidor não guarda IP nem registro de acesso. Se o jogo for explorado por pessoa jurídica de forma profissional e com fins econômicos, o art. 15 do Marco Civil da Internet (Lei 12.965/2014) exige guardar os registros de acesso por seis meses, sob sigilo. Nesse cenário, a minimização atual vira descumprimento, e será preciso criar esse registro, com base legal e prazo próprios.
11. **Público menor de idade.** Não há verificação de idade nem mensagens livres entre jogadores; só o apelido é visível ao adversário. Antes de abrir ao público, avalie a incidência do ECA Digital (Lei 15.211/2025).
12. **Marca.** A disponibilidade do nome REGNUM não foi pesquisada no INPI nem em lojas de aplicativos.
