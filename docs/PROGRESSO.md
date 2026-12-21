# Progresso — melhorias de IA dos bots (retomada)

Arquivo de passagem de bastão: se a sessão acabar, comece por aqui.
Plano completo (critérios, riscos, constantes): `docs/PLANO-IA-BOTS.md`.
Os itens 1 e 2 já estão na `main` de `C:\dev\blackout` (`58466ae` e `e5c3a79`). O item 5 está no painel Changes de `C:\dev\blackout`, sem commit, com cópia no worktree do Orca.

## Pipeline combinado com o usuário
| Etapa | Modelo |
|---|---|
| Planejar | Opus (econômico, melhor que Haiku) |
| Desenvolver | Sonnet, effort medium |
| Revisar | Opus |
| Testar | Haiku |

Regra: se um item voltar da revisão para o desenvolvimento pela **3ª vez**, volta ao **planejamento** para entender a causa raiz.
Cada etapa atualiza `docs/TUTORIAL.md` (explicando o porquê) e `docs/DESIGN.md`.
Ambiente: só JS puro (Vite/binários nativos bloqueados pelo Smart App Control). Testes: `npm test` (node:test), `npm run mapa`, `npm run simular -- 400 --seed=1 [--json] [--regra=caminho=valor]`.

## Ordem dos itens e situação
| # | Item | Situação | Voltas ao dev |
|---|---|---|---|
| 0 | Infra de testes/simulador | Feito e aprovado | 0 |
| 1 | Atacantes recuam com pouca vida | CONCLUÍDO: ressalvas aplicadas, `npm test` 17/17, `npm run mapa` OK, teste Haiku passou (determinismo, robustez). Pendência: G5 (vitória atk 60–65%) → item 3 | 1 |
| 2 | Agachar + passos como ruído (duto) | APROVADO COM RESSALVAS (revisor Opus); ressalvas aplicadas; teste Haiku passou (32/32, mapa OK). Vitória atk com × sem: sem.1 54,5% × 60,0%; sem.1001 51,3% × 65,3%; 2000/5001 52,4% × 64,6%. `agachar.distSpot` 10 (plano 20: dava 36%). 2e: duto não teve a menor taxa de detecção (métrica satura); `custoRuido` desligado. GUI (Ctrl agacha) só verificada por sintaxe | 0 |
| 5 | Esperas em corredores e anel | **CONCLUÍDO.** Aprovado na 2ª revisão do Opus, com ressalvas de documentação aplicadas. Teste Haiku aprovado (62/62, mapa OK). Cerca de 2,1 emboscadas por partida, todas por hack de porta ou arrombamento de cadeado. G5 segue para o item 3. | 1 |
| 4 | Bots checam cantos + granada/flash | Não iniciado | 0 |
| 3 | HP dos objetos + rebalanceamento (N de mortes) | Não iniciado | 0 |

Ordem restante do plano: 4 → 3.

## Item 1 — estado detalhado
- Implementado: recuo por evento (`querRecuar`/`gatilhoRecuo`), `voltar`/`voltarAoNo` (meia-volta), regeneração do atacante, tabela de duelos, testes em `tests/`.
- Medido (400 partidas seed 1): vitória atk 62% (com recuo) vs 52,5% (sem); mortes de atacante −5% a −9%.
- Descoberta: sem a regeneração o recuo piora o ataque (+7% mortes de atacante, partida 120→151 s). Candidato para o item 3: regenerar só durante o recuo (57,75%).
- **Pendência formal G5:** vitória atk 62–65% (alvo 45–55%). Resolver no Item 3 (recalibrar `nMortes`/alavanca da regeneração). Cada item seguinte deve informar a vitória atk nas duas faixas de seeds (1 e 1001).
- Ressalvas finais pedidas ao dev (confira se foram aplicadas): (1) trocar métrica 1d para feridos salvos (`stats.feridos`/`feridosSalvos`), meta antiga de 50% abandonada; (2) plano C do recuo só para nós mais distantes das ameaças; (3) docs: parágrafo duplicado em DESIGN, gatilho por evento, regeneração; (4) meia-volta herdar tipo/velocidade do trecho (duto); (5) teste 1b não aceitar `!a1.vivo`.

Resultado do teste Haiku (item 1, 400 partidas): seed 1 com/sem recuo: vitória atk 60,0%/52,5%, mortes atk 11,90/12,50, feridos salvos 4,36/1,19. Seed 1001: 65,25%/43,25%, 11,72/13,46, 4,44/1,29. Observação: ganho em mortes varia muito entre seeds (−4,8% vs −12,9%); `recuo.vida=0.9` gera ~45 recuos/partida e `recuo.maxDur=1` leva a 80% de vitória atk (extremos, sem travar).

## Item 5 — resultado final

- A revisão confirmou o gatilho de porta e cadeado. O teste 5c usa um atacante real para gerar a pista. Responder e reparar cancelam a emboscada. `stats.emboscadasPor` registra os gatilhos. Consulte `docs/TUTORIAL.md` (cap. 15) e `docs/DESIGN.md` (§21).
- O Haiku confirmou `npm test` 62/62, `npm run mapa` OK e `node --check` em 20 arquivos. As simulações foram determinísticas com a configuração padrão e com `espera.emboscadaPassos=true`. As rodadas de robustez cobriram as sementes 42 e 2024, `espera.chanceCorredor` em 0 e 1 e os corredores desligados.
- As 18 esperas de corredor e anel são andáveis e estão congeladas no cache. As esperas das seis áreas de sala conferem com a referência. O servidor respondeu HTTP 200 nas rotas verificadas. A interface no navegador e o tempo ocioso dos bots ficaram sem medição direta.

| Partidas por configuração | Semente | Vitória dos atacantes sem o item | Com o item | Emboscadas por partida com o item |
|---|---|---|---|---|
| 400 | 1 | 54,50% | 51,25% | 2,12 (517 hacks, 332 cadeados) |
| 400 | 1001 | 51,25% | 56,25% | 2,09 (509 hacks, 326 cadeados) |
| 2000 | 5001 | 52,35% | 54,15% | 2,12 (2602 hacks, 1637 cadeados) |

Com as regras padrão, houve zero emboscadas por passos. O efeito sobre a taxa de vitória mudou de direção entre sementes. Nas rodadas de 400, defensores em espera de corredor fizeram 0,25–0,26 abate e sofreram 0,49–0,51 morte por partida, cerca de duas mortes por abate.

No G4, o revisor mediu 1,00–1,09× o tempo sem o item, dentro do limite de 1,5×. As repetições do Haiku variaram até 20%, o que limita a estimativa do custo.

## Próximo passo

O item 4 (checagem de cantos e uso de granada ou flash pelos bots) aguarda autorização. Depois vem o item 3 (vida dos objetos e rebalanceamento). Reportar a vitória dos atacantes nas sementes 1 e 1001 para cada item.

O G5 (45–55% de vitória dos atacantes) segue pendente para o item 3. Com `agachar.distSpot=0`, os atacantes vencem 61,25% na semente 1 e 66,0% na 1001. O item 3 deve recalibrar N de mortes e regeneração e rever o agachar dos bots para ocorrer só com ameaça provável. A métrica de detecção do duto satura e `custoRuido` segue desligado.

O usuário faz os commits. As alterações ficam no painel Changes de `C:\dev\blackout`, com cópia no worktree do Orca.

## Assets gratuitos (entregues ao usuário, nada baixado)
- Animações/personagens: Quaternius Universal Animation Library (CC0) https://quaternius.com/packs/universalanimationlibrary.html ; Universal Base Characters https://quaternius.com/packs/universalbasecharacters.html ; Animated Human Low Poly https://opengameart.org/content/animated-human-low-poly
- Interior tech: Quaternius Modular Sci-Fi Megakit https://quaternius.com/packs/modularscifimegakit.html ; Sci-Fi Essentials Kit https://quaternius.com/packs/scifiessentialskit.html ; Kenney Space Station Kit https://kenney.nl/assets/space-station-kit
- Câmera: https://chafmere.itch.io/low-poly-security-camera (licença não confirmada). Torreta/mina/laser/tablet/luminárias: nada confirmado — modelar com primitivas + luz emissiva.
- Sons: Kenney Interface Sounds https://kenney.nl/assets/interface-sounds ; Platformer Sounds (yd) https://opengameart.org/content/platformer-sounds-terminal-interaction-door-shots-bang-and-footsteps ; Gunshot Sounds https://opengameart.org/content/gunshot-sounds ; Flash Bang https://opengameart.org/content/flash-bang-sound ; Freesound https://freesound.org ; Sonniss GDC bundle (licença em https://sonniss.com/gdc-bundle-license). Confirme licença de cada página antes de usar.

## Extra: placar (Tab)
Fora da ordem do plano (não altera os itens 5, 4, 3). **Dev concluído, aguardando revisão.**
- Núcleo: `abates` só conta inimigo com autor (`partida.js`, `dano()`); `mortesProprias` já existia. Nada zera no respawn.
- Novo `src/sab/placar.js` (`montarPlacar`, `htmlPlacar`); `main.js` (Tab segurar/soltar, blur, pointer lock) e CSS/div em `public/sabotagem.html`.
- Testes `tests/placar.test.mjs` (6); `npm test` 38/38, `npm run mapa` OK. GUI NÃO testada em navegador. Simulador não alterado.
- Decisão: Tab é por SEGURAR (padrão de FPS); o usuário escreveu "ao clicar Tab". Alternar é trocar poucas linhas em `main.js` (não implementado). Ressalvas da revisão aplicadas.
- Docs: TUTORIAL cap. 14, DESIGN seção 20.
- **Assistências implementadas, aguardando revisão:** `a.assistencias` + `a.danoDe` (partida.js, `dano()`/`#reaparecer`), `R.placar {janelaAssist: 8, minAssist: 25}`, coluna "Assist." no placar (ordem: abates, assist., mortes, id). Testes em `tests/placar.test.mjs` (+10); simulação inalterada (seed 1: 54,5%; seed 1001: 51,25%). GUI NÃO testada em navegador.
