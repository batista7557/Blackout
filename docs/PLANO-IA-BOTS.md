# Plano de implementação — Blackout (5 itens) — gerado pelo planejador (Opus)

Repo: C:\Users\batis\orca\workspaces\blackout\Blackout. Só Node puro (v24). NÃO instalar Vite/vitest/jest; usar `node:test`.
Comandos: `npm run mapa`, `npm run simular -- N [--seed=S] [--log]`, `npm start`.

## 0. Infra (antes de qualquer item)
- 0.1 package.json: `"test": "node --test"`. Criar `tests/util.mjs`: `mapaPronto()` (construirMapa(MAPA) com cache), `nova(seed, regras?)`, `rodar(p, seg)`, `cenario(p,{manter:[ids]})` (agentes fora da lista: vivo=false, reaparecerEm=Infinity), `colocar(a, noId|{x,y,z,no})`, `detectorTravas(p)` (bot vivo, não humano, sem `acao`, sem `espera`, não operador, parado >15 s dentro da base (y<-1) e fora de `escondidoAte` = travado).
- 0.2 scripts/simular.mjs (partida criada ~linha 20): `--regra=caminho=valor` (repetível; structuredClone(REGRAS), atribui, passa em `new Partida(mapa, MAPA, {seed, regras})`; construtor aceita `regras` em partida.js:24, bots.js usa `p.R`). `--json`: imprime resumo como objeto.
- 0.3 Medir mecanismo: em `Partida.dano` (partida.js:506-533) ao morrer incrementar `stats.duelos[`${estado(autor)}>${estado(alvo)}`]`; estado ∈ espera, espera-corredor, recuando, entrando, sabotando, reparando, andando. Mostrar tabela no simular.
- 0.4 `tests/determinismo.test.mjs`: mesma semente 2x → `JSON.stringify(p.eventos)` idêntico.
- 0.5 Linha de base: `npm run simular -- 400 --seed=1` e `--seed=1001` antes de mudar; anotar em DESIGN e TUTORIAL.
- Regra geral: toda mecânica nova ganha chave `ativo` em REGRAS (A/B no mesmo teste).

## (a) Reaproveitar
- Fugir com pouca vida: bots.js:150-167 (`taticaCombate`), regras.js:44 `vidaFugir: 0.35`
- Cobertura e `ancora()`: partida.js:540-576; movimento `irPonto/#segLivre/manobra`: 189-221
- Movimento para quando há alvo (`a.parado && !a.manobra`): partida.js:225, 441 (crítico p/ recuo)
- Direção do olhar: partida.js:265-280 (`#posicionar`); `#chegou` 282-288
- Ruído→pista: partida.js:397-405, `#ruido` :411, `REGRAS.ruido` :18; `inimigos.atk`/`pistas.atk` existem (partida.js:39-40,375) mas bots.js não usa
- Cegueira (tablet): partida.js:369,421; reação pela metade se já olha (até 20°): 435-436, regras.js:26
- Exposição 7 pontos: partida.js:21,344-362; esperas (só salas, leque 100°, `vigia`): 781-835; uso: bots.js:171-184, 233-244, 226-231; `interesse()` bots.js:248-258
- Arestas do duto tipo 'rastejar' vel 0,45: mapa.js:239-241,289; mapa-dados.js:63; consultas mapa.js:382-415
- HP objetos (câmera 20, torreta 150, drone 40): regras.js:74-78; criação partida.js:58-71; atacantes veem objetos (374)
- Passos só na GUI: avisos.js:8-9,123-136; pose `agachado` personagem.js:22; visual-partida.js:168-169; `a.postura` reservado; humano.js:171,79-80; player.js:76; tecla C livre main.js:253,316

## Ordem: 0 → 1 Recuo → 2 Passos/agachar → 5 Esperas corredor/anel → 4 Cantos e utilitários → 3 HP objetos + rebalanceamento

### Item 1 — Atacantes recuam com pouca vida
regras.js: `recuo: { ativo:true, vida:0.4, maxDur:12, trilha:10, passosAtras:[2,5], regen:true, regenAtraso:6, regenTaxa:6, regenAte:0.7, terminarSabotagem:0.8 }`
1. partida.js `#chegou`: atacantes `a.trilha.push(a.no)` (máx R.recuo.trilha).
2. `#mover` linha 225: `if (a.acao || (a.parado && !a.manobra && !a.recuando))` (recua atirando).
3. `dano()`: `alvo.ultimoDano = this.t`.
4. `passo()` após loop vx/vz: regeneração só atacantes e R.recuo.regen: se `t-ultimoDano>regenAtraso` e sem alvo → `hp=min(hpMax*regenAte, hp+regenTaxa*dt)` (regra do núcleo, vale p/ humano atacante).
5. bots.js nova `recuar(p,a,ameacas)`: percorrer `a.trilha` de trás p/ frente, entre passosAtras[0]..[1] posições atrás; 1º nó sem visão de ameaças (`p.exposicaoEm(n.x,n.y,n.z,olho)===0`); não aceitar nó na superfície se na base; `soltar(a)`, `a.acao=null`, `p.ir(a,no)`, `a.recuando={ate:t+maxDur}`, `stats.recuos++`; trilha vazia/sem nó → `buscarCobertura(...,'esconder')` atual.
6. bots.js `taticaCombate` linha 158: atacante && R.recuo.ativo && hp<hpMax*vida → `recuar`; exceção: sabotando com `spot.progresso>=terminarSabotagem`. Defensor mantém `vidaFugir`.
7. bots.js `atacante()`: se `a.recuando`, não perseguir objetivo; sai quando hp>=regenAte*hpMax, ou t>ate, ou (sem inimigo conhecido nos últimos 4 s e aliado vivo a <12 m). Ao sair `stats.recuosSobreviveu++` se vivo.
8. `#reaparecer` (partida.js:147): zerar `recuando:null, trilha:[], ultimoDano:-99`.

### Item 2 — Agachar e passos como ruído
`passos:{ativo:true, passada:2.3, raio:{em_pe:14, agachado:4, rastejando:0, correndo:22}, paredeFator:0.5, pistaIdade:2}, postura:{agachado:{vel:0.55}}, agachar:{distSpot:20, semContato:3}`
1. Campo `a.postura` ('em_pe'|'agachado'|'rastejando'), zerado em `#reaparecer`.
2. `#mover`: se `a.seg?.tipo==='rastejar'` → postura 'rastejando' automático. `resta` inicial = `dt*(agachado? R.postura.agachado.vel : 1)`.
3. `passo()` loop vx/vz (119-128): `a.andado += hypot(x-ux,z-uz)` ignorando saltos >1,5 m; a cada `passada` → `#ruido(a, raioPasso(a), 'passo')`. `correndo` só humano (flag GUI).
4. `#percepcao` 398-405, tipo 'passo': ouvinte usa raio×paredeFator se `!mapa.visao(ruído→orelha)`; pista `motivo:'passos', de:r.de` substitui pista anterior do mesmo `de`.
5. bots.js `posturaBot(p,a)` a cada tick em `atualizarBots`: atacante na base (y<-1), sem inimigo conhecido a <15 m visto há ≤semContato s, sem alvo, a <distSpot do spot-alvo → 'agachado'; senão 'em_pe'; defensor sempre em pé.
6. bots.js `defensor()`: âncora em espera ouvindo pista 'passos' <15 m e idade ≤pistaIdade → `a.olhar` p/ a pista por 2 s. Patrulha já caça via `interesse()`.
7. Duto: rastejar raio 0 = entrada silenciosa. `stats.detectado[entrada]` (atacante visto/ouvido antes de chegar ao spot). Opcional 2e: `R.custoRuido` em `custoPara` (partida.js:159) somando +s às arestas `escada` e `tranca:'cadeado'` se duto continuar pouco usado.
8. Humano (GUI, por último): tecla C agacha; humano.js `moverHumano(a,x,y,z,yaw,movendo,{postura,correndo})` (3º arg opcional); player.js `eyeOffset` opcional padrão 0 (não alterar Pátio 7); avisos.js:123-136 toca passos a partir de `p.ruidos` tipo 'passo' com `r.raio`.
9. Opcional: altura do corpo agachado em `exposicaoEm`/`#ve` (CORPO×0,65) — medir separado.

### Item 5 — Esperas em corredores e anel
`espera:{troca:40, corredores:true, corredorMin:10, porCorredor:2, porAnel:3, folgaPortaSala:3, folgaPortaCorredor:1, separacao:4, dIdeal:9, chanceCorredor:0.4, emboscada:12}`
1. partida.js:781 `calcularEsperas`: extrair `esperasDaArea(mapa, area, params, caixas)`; ramo `sala` com os MESMOS parâmetros de hoje; adicionar `tipo:'sala'|'corredor'`.
2. Corredores com comprimento ≥corredorMin: espN, espW, espE, anelN/S/W/E (passagens de 8 m e espS1/espS2 fora). Descartar candidatos só a <folgaPortaSala de portais p/ sala/porta e <folgaPortaCorredor de portais corredor-corredor. Alvos de visão: portais da área + portais de áreas de corredor vizinhas (1 salto). Nota: `nPortas*6 + min(encosto,4)*0.8 - |dMedia-dIdeal|*0.3`; máx porCorredor/porAnel por área; separação.
3. Cache de `calcularEsperas` por `mapa` (WeakMap).
4. bots.js patrulha (238-242): escolher tipo 'corredor' com chanceCorredor, senão sala; chaves de `p.esperas` em ordem fixa.
5. Emboscada: patrulha livre com pista 'porta sendo hackeada'/'cadeado sendo arrombado'/'passos' no anel procura espera de corredor <15 m da pista cujo `vigia` contenha portal <8 m da pista; segura `emboscada` s (`stats.emboscadas++`).
6. Âncora, `responder`, vigia atacante continuam usando esperas de sala (não mudar).

### Item 4 — Checar cantos + granada/flash
```
utilitarios:{ granada:{dano:100,raio:5,minFator:0.25,pavio:1.2,alcance:12,ruido:60}, flash:{raio:8,cegueira:2.5,costas:0.35,pavio:0.8,alcance:14,ruido:30}, kit:{assalto:{granada:1,flash:1}, hackeador:{flash:2}}, fogoAmigo:false },
limpeza:{ ativo:true, checar:true, porCanto:0.35, maxCantos:3, janela:6, idadeInfo:4, chanceSemInfo:0.25, esperaExtra:0.3 }
```
Núcleo (partida.js):
1. `#reaparecer`: `a.kit={...R.utilitarios.kit[papel]}`, `cegoAte:0`, `mirarPara:null`, `entrada:null`.
2. `lancar(a,tipo,ponto,via=null)` público: valida kit, distância≤alcance, `visao(olho→ponto)` ou (`visao(olho→via)` e `visao(via→ponto)`); push em `this.projeteis` `{tipo,time,de,x,y,z,explodeEm:t+pavio}`; decrementa kit; log.
3. `#projeteis()` em `passo()` antes de `#armadilhas`: granada: cada inimigo (agente/objeto) a d≤raio com `#visao` do ponto(y+0,3) ao peito → `dano*(1-(1-minFator)*d/raio)` via `this.dano(alvo,...,autor,'granada',ponto)`. Flash: inimigo d≤raio com visão ao olho → `cegoAte=t+cegueira*(olhando?1:costas)*(1-0.5*d/raio)` (olhando = diff yaw<60°). Ambas fazem ruído via `#ruido` tipo próprio.
4. Cegueira: `#percepcao` (369) pula quem tem `t<a.cegoAte`; `#combate` (421): se cego `a.alvo=null; a.parado=true; return`.
5. `#posicionar` (271): se `!a.alvo && a.mirarPara` → yaw para `mirarPara`.
Bots (bots.js):
1. `iniciarBots`: `p.areaPorId=new Map(dados.areas.map(...))`.
2. `antesDeEntrar(p,a)` a cada tick p/ atacantes sem alvo/recuando/acao: olhar `a.caminho[0..2]`; achar nó `portal` cujas `areas` incluam sala S com `p.esperas[S]` fora das áreas do nó atual, a ≤janela m; cantos = `p.esperas[S].filter(e=>e.tipo==='sala' && e.vigia.includes(portal.id))` (máx maxCantos, ordenados por ângulo); informação: inimigo em `p.inimigos.atk` idade≤idadeInfo e `areaEm`==S; senão pista em `p.pistas.atk` dentro de S; senão sorteio `chanceSemInfo` (`p.rand()`) usando melhor canto.
3. Com informação e kit: alvo parado na última leitura → granada na posição; senão flash no canto mais próximo da suspeita; `p.parar(a)`, `p.lancar(a,tipo,ponto,portal)`, `a.entrada={ate:t+pavio+esperaExtra}`; `atacante()` retorna cedo enquanto `t<a.entrada.ate`.
4. Checar cantos (com ou sem utilitário): `a.checar={pontos,i:0,prox:t+porCanto}`; a cada tick `a.mirarPara=pontos[i]` avançando por porCanto; limpar ao acabar, alvo, 2,5 s, morte.
5. Contadores `stats.cantos`, `stats.util[tipo].lancadas/.atingidos/.cegos`. Escopo: só entrada em sala.

### Item 3 — HP dos objetos
1. Instrumentar: `stats.obj[id]={morteT,danoRecebido,abates,controladoS,morreuControlado,causa}`; simular mostra por tipo: % destruído, tempo médio de vida, abates/partida, % destruído controlado ou na doca.
2. Se maioria das mortes do drone for na doca: `objetos.drone.atingivelNaDoca:false` (teste em partida.js:374).
3. Varredura via `--regra=objetos.drone.hp=` (40,60,80,100), câmera (20,30,40), torreta (150,120,100); uma variável por vez, 400 partidas em duas faixas de seeds. Iniciais sugeridos: câmera 30, drone 70, torreta 120.
4. Só então ajustar `nMortes` (16±2) se vitória sair da faixa.

## (c) Critérios de aceitação (headless: `npm test` + `npm run simular -- 400 --json`)
Gerais: G1 determinismo passa com todas as chaves ligadas; G2 `detectorTravas` 0 travamentos em 30 partidas (seeds 1-30); G3 `npm run mapa` sai 0; G4 tempo/partida ≤1,5× base (~0,4 s); G5 vitória atacantes 45–55% em cada faixa de 400 partidas (se sair, rodar 2000 antes de concluir).
Item 1: 1a cenário A1 hp 30 vê D4 parado a 15 m na base → em ≤1,5 s `a.recuando!=null`, após 2 s distância aumentou e A1 está num nó da trilha. 1b A1 hp30 `progresso 0.9` sabotando NÃO recua. 1c após 6 s sem dano/sem alvo vida sobe a 70% e não passa. 1d A/B `recuo.ativo` true×false: `recuosSobreviveu/recuos≥50%` e mortes de atacante/partida caem ≥5%.
Item 2: 2a bot anda 23 m em pé → 9–11 ruídos 'passo' raio 14; agachado raio 4 e ~1,8× o tempo; duto 0 ruídos. 2b patrulha parada, atacante em pé a 10 m com visão livre → pista 'passos' em `pistas.def` em ≤0,3 s; agachado a 10 m → nenhuma; em pé a 10 m atrás de parede (raio efetivo 7) → nenhuma. 2c máx 1 pista 'passos' por emissor. 2d âncora em espera ouve passos e yaw a ≤20° da pista em 0,6 s. 2e `detectado['duto']` menor taxa das 4 entradas; uso do duto não cai vs base (se 2e ativado, duto ≥20% das entradas).
Item 5: 5a esperas de SALA idênticas às de antes (arquivo de referência gerado no passo 0 antes da mudança). 5b espN/espW/espE ≥1 espera; cada lado do anel ≥2, todas `andavel` e com `linhaLivre` até o `no`; ≥1 espera por canto do anel vigia ≥2 portais. 5c pista de cadeado no portãoS → patrulha livre ocupa espera de `anelS` em ≤8 s. 5d `emboscadas>0` em média; `duelos['espera-corredor>*']` aparece; G5 vale.
Item 4: 4a granada a 2 m tira 85 de vida; a 6 m nada; atrás de rack nada. 4b flash de frente a 2 m cega ~2,2 s; de costas ~0,8 s; cego tem `visiveis` vazio e `alvo` nulo. 4c D4 em espera de `servidores` vigiando srvN, A1 em rota pela srvN: com `checar=true` no instante em que A1 vê D4 yaw de A1 a ≤20° dele em ≥60% de 200 seeds (checar=false bem menos). 4d mesmo cenário A/B 200 seeds: vitória de A1 sobe ≥10 pontos com checar=true. 4e com D4 injetado em `p.inimigos.atk`, A1 lança utilitário antes de cruzar portal, D4 fica cego/ferido e A1 vence ≥70%. 4f simulação: razão abates/mortes de "defensor em espera" cai vs base; `util.flash.lancadas>0`/partida; granada ≤1 por vida.
Item 3: 3a valores de `REGRAS.objetos` aplicados a `o.hp`. 3b (400×2): drone destruído em ≤70% das partidas com ≥0,2 abates/partida; torreta destruída 5–35%; câmera tempo médio de vida ≥20% acima da base; G5 vale.

## (d) Riscos
1 Determinismo: sem Math.random/performance.now em partida.js/bots.js; novo `p.rand()` desloca a sequência — compare estatísticas, nunca semente×semente entre versões; Map/Object.keys em ordem conhecida.
2 Campos novos devem ser zerados em `#reaparecer` (partida.js:147): recuando, trilha, ultimoDano, postura, andado, kit, cegoAte, mirarPara, checar, entrada.
3 Bot travado: `a.parado` bloqueia movimento com alvo (ajuste linha 225); `ir()` zera `manobra`; `entrada.ate`/`recuando.ate` sempre com teto; proibir recuar para superfície pela escada.
4 Excesso de pistas/custo: dedup por emissor; teste de parede só para 'passo'; cache de esperas.
5 Equilíbrio: regeneração favorece ataque; granada vs âncora favorece ataque; passos/emboscada favorecem defesa; ajuste uma coisa por vez, ≥400 partidas, recalibrar N só no fim.
6 Esperas de sala mudando quebram âncora calibrada (cap. 9) → arquivo de referência 5a.
7 Canto do anel descartado pela regra de 3 m: folgas diferentes sala×corredor.
8 `mirarPara`/`olhar` giram instantâneo — se 4d ganho grande demais, limitar a `habilidade.base.giro` em `#posicionar`.
9 GUI sem teste headless (tecla C, olho, passos avisos.js, tela branca do flash): API do núcleo testável, GUI como última etapa de cada item; não alterar Player do Pátio 7 (parâmetros opcionais).
10 Fogo amigo da granada desligado — documentar.

## (e) Documentação obrigatória a cada etapa
docs/TUTORIAL.md: capítulo/adendo explicando o PORQUÊ (modelagem escolhida e alternativas descartadas; números antes/depois com tamanho da amostra; o que a medição pegou; `> **Lição:**`; atualizar checklist de arquitetura). docs/DESIGN.md: trocar "Próximos passos/Ainda falta" (§11-13) por "feito"; constantes novas e tabelas de simulação; decisões em aberto em §10 (regeneração, fogo amigo, drone atingível na doca).
