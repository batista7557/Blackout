# Progresso — melhorias de IA dos bots (retomada)

Arquivo de passagem de bastão: se a sessão acabar, comece por aqui.
Plano completo (critérios, riscos, constantes): `docs/PLANO-IA-BOTS.md`.
Nada foi commitado; tudo está no worktree `C:\Users\batis\orca\workspaces\blackout\Blackout` (branch `batista7557/Blackout`).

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
| 2 | Agachar + passos como ruído (duto) | Não iniciado | 0 |
| 5 | Esperas em corredores e anel | Não iniciado | 0 |
| 4 | Bots checam cantos + granada/flash | Não iniciado | 0 |
| 3 | HP dos objetos + rebalanceamento (N de mortes) | Não iniciado | 0 |

Ordem a seguir: 2 → 5 → 4 → 3 (cada um: desenvolver → revisar → testar).

## Item 1 — estado detalhado
- Implementado: recuo por evento (`querRecuar`/`gatilhoRecuo`), `voltar`/`voltarAoNo` (meia-volta), regeneração do atacante, tabela de duelos, testes em `tests/`.
- Medido (400 partidas seed 1): vitória atk 62% (com recuo) vs 52,5% (sem); mortes de atacante −5% a −9%.
- Descoberta: sem a regeneração o recuo piora o ataque (+7% mortes de atacante, partida 120→151 s). Candidato para o item 3: regenerar só durante o recuo (57,75%).
- **Pendência formal G5:** vitória atk 62–65% (alvo 45–55%). Resolver no Item 3 (recalibrar `nMortes`/alavanca da regeneração). Cada item seguinte deve informar a vitória atk nas duas faixas de seeds (1 e 1001).
- Ressalvas finais pedidas ao dev (confira se foram aplicadas): (1) trocar métrica 1d para feridos salvos (`stats.feridos`/`feridosSalvos`), meta antiga de 50% abandonada; (2) plano C do recuo só para nós mais distantes das ameaças; (3) docs: parágrafo duplicado em DESIGN, gatilho por evento, regeneração; (4) meia-volta herdar tipo/velocidade do trecho (duto); (5) teste 1b não aceitar `!a1.vivo`.

## Próximo passo
**O usuário pediu para NÃO começar o Item 2 ainda — aguardar autorização explícita.**
Quando autorizado: Item 2 conforme `docs/PLANO-IA-BOTS.md` (dev Sonnet medium → revisão Opus → teste Haiku). Informar a vitória atk nas seeds 1 e 1001.
Commit: ainda não feito (usuário não autorizou). Alterações estão no worktree da branch `batista7557/Blackout`; abrir essa pasta no VS Code para ver no Source Control.

Resultado do teste Haiku (item 1, 400 partidas): seed 1 com/sem recuo: vitória atk 60,0%/52,5%, mortes atk 11,90/12,50, feridos salvos 4,36/1,19. Seed 1001: 65,25%/43,25%, 11,72/13,46, 4,44/1,29. Observação: ganho em mortes varia muito entre seeds (−4,8% vs −12,9%); `recuo.vida=0.9` gera ~45 recuos/partida e `recuo.maxDur=1` leva a 80% de vitória atk (extremos, sem travar).

## Assets gratuitos (entregues ao usuário, nada baixado)
- Animações/personagens: Quaternius Universal Animation Library (CC0) https://quaternius.com/packs/universalanimationlibrary.html ; Universal Base Characters https://quaternius.com/packs/universalbasecharacters.html ; Animated Human Low Poly https://opengameart.org/content/animated-human-low-poly
- Interior tech: Quaternius Modular Sci-Fi Megakit https://quaternius.com/packs/modularscifimegakit.html ; Sci-Fi Essentials Kit https://quaternius.com/packs/scifiessentialskit.html ; Kenney Space Station Kit https://kenney.nl/assets/space-station-kit
- Câmera: https://chafmere.itch.io/low-poly-security-camera (licença não confirmada). Torreta/mina/laser/tablet/luminárias: nada confirmado — modelar com primitivas + luz emissiva.
- Sons: Kenney Interface Sounds https://kenney.nl/assets/interface-sounds ; Platformer Sounds (yd) https://opengameart.org/content/platformer-sounds-terminal-interaction-door-shots-bang-and-footsteps ; Gunshot Sounds https://opengameart.org/content/gunshot-sounds ; Flash Bang https://opengameart.org/content/flash-bang-sound ; Freesound https://freesound.org ; Sonniss GDC bundle (licença em https://sonniss.com/gdc-bundle-license). Confirme licença de cada página antes de usar.
