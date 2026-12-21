// Números da partida de sabotagem. Tudo aqui é chute inicial, para ajustar com `npm run simular`.
// Tempos em segundos, distâncias em metros.
export const REGRAS = {
  tick: 0.1,                 // passo da simulação
  duracao: 300,              // tempo da rodada
  nMortes: 16,               // defensores vencem ao matar N atacantes (20 → 17 com a mira humana; 16 com a sabotagem rápida)
  reaparecer: { atk: 6, def: 4.5 },      // 75% do original (8 / 6), para o jogo ficar mais dinâmico
  placar: { janelaAssist: 8, minAssist: 25 }, // assistência: dano de agente do mesmo time do autor do abate, ≥ minAssist em até janelaAssist s antes da morte
  protecao: 2,              // invulnerável logo após reaparecer
  velocidade: 1.25,          // ritmo dos bots em relação ao "andar" do mapa (trote tático)

  // tempo de cada minigame (1 atacante). Dois ou mais no mesmo spot: mais rápido.
  minigame: { virus: 5, energia: 5, cofre: 5.5, valvulas: 5 }, // ~40% do original (12 / 10 / 14 / 10); igual ao jogador médio nos minigames
  bonusEquipe: 1.6,
  reparo: 6,                               // defensor desfaz uma sabotagem
  reparosPorSpot: 2,                       // com sabotagem rápida, o spot vira cabo de guerra

  // raio em que cada ruído é ouvido pelo time inimigo
  ruido: { tiro: 45, hack: 18, cadeado: 40, escada: 14, explosao: 60, laser: 0 },
  // Mira dos bots. O modelo tenta imitar uma pessoa jogando:
  //  - virar leva tempo (giro, em °/s) e só se atira com a mira perto do alvo (tolerancia);
  //  - a mira "assenta": começa imprecisa num alvo novo e melhora enquanto ele continua à vista;
  //  - o recuo acumula a cada tiro e o bot solta o gatilho em rajadas (mais curtas de longe);
  //  - alvo cruzando a frente (velocidade angular) é difícil de acompanhar, sobretudo de perto;
  //  - quem toma tiro treme a mira por um instante (susto).
  mira: {
    angulo: 20, reacao: 0.5,            // já olhando para lá (até 20°): reage na metade do tempo
    andando: 0.6,                        // atirar andando
    tolerancia: 7,                       // erro de mira (°) aceitável para atirar
    angular: 0.9,                        // perda por rad/s de velocidade angular do alvo
    radial: 0.92,                        // alvo andando em sua direção ou se afastando
    susto: { dur: 0.35, fator: 0.55 },
    recuo: { fuzil: 0.09, smg: 0.06, pistola: 0.14, escopeta: 0, torreta: 0.02, drone: 0 }, // por tiro
    recuperacao: 0.9,                    // recuo que some por segundo sem atirar
    rajada: [[8, 0.45], [20, 0.27], [Infinity, 0.15]], // [até distância, recuo máximo antes de soltar o gatilho]
  },
  // "Jeito" dos bots. 'base' vale entre bots (é o que a simulação mede);
  // os níveis valem para os tiros dos bots contra o jogador.
  habilidade: {
    base:    { reacao: [0.25, 0.55], giro: 260, assentar: 0.9, inicio: 0.5, precisao: 1 },
    facil:   { reacao: [0.45, 0.9],  giro: 140, assentar: 1.6, inicio: 0.3, precisao: 0.7 },
    normal:  { reacao: [0.32, 0.65], giro: 200, assentar: 1.2, inicio: 0.4, precisao: 0.85 },
    dificil: { reacao: [0.22, 0.45], giro: 300, assentar: 0.75, inicio: 0.55, precisao: 1 },
  },
  cobertura: { intervalo: 1.2, raio: 6.5, ganhoMin: 0.3, vidaFugir: 0.35 }, // busca de cobertura em combate
  // Atacante ferido recua pela trilha por onde veio e se regenera (só atacantes; ver docs/TUTORIAL.md, cap. 12).
  // ativo=false desliga tudo (A/B). vida: fração que dispara o recuo; regen*: HP/s depois de regenAtraso s sem dano, até regenAte.
  recuo: { ativo: true, vida: 0.4, maxDur: 12, trilha: 10, passosAtras: [2, 5], regen: true, regenAtraso: 6, regenTaxa: 6, regenAte: 0.7, terminarSabotagem: 0.8 },
  // Passos são ruído (cap. 13): a cada `passada` m andados o agente faz um ruído 'passo' de raio conforme a postura.
  // Atrás de parede o raio cai (paredeFator); a pista 'passos' é uma por emissor e vale `pistaIdade` s para a âncora virar o olhar.
  // ativo=false: sem passos e sem agachar (A/B). O duto (rastejando) é silencioso.
  passos: { ativo: true, passada: 2.3, raio: { em_pe: 14, agachado: 4, rastejando: 0, correndo: 22 }, paredeFator: 0.5, pistaIdade: 2, olharDur: 2, olharDist: 15 },
  postura: { agachado: { vel: 0.55 } },
  // PROVISÓRIO (item 3 deve rever): o atacante se agacha perto do spot-alvo, na base, se ninguém que ele saiba está a menos de
  // `distContato` m há `semContato` s. Ressalva: isto NÃO favorece a defesa; só deixa o próprio ataque mais lento (vel 0,55).
  // distSpot=0 desliga o agachar dos bots (a vitória do ataque volta a ~61–66%). Plano pedia 20 m; 10 é só para a vitória não cair demais.
  agachar: { distSpot: 10, semContato: 3, distContato: 15 },
  // 2e: segundos somados ao custo da escada e do cadeado para os atacantes (rota silenciosa preferida). Desligado: ver cap. 13
  custoRuido: { ativo: false, escada: 6, cadeado: 6 },
  // Esperas: âncoras trocam de posição de sala a cada `troca` s. Item 5 (cap. 15): `corredores` liga as esperas em corredores
  // com comprimento >= corredorMin (porCorredor / porAnel por área, separação mínima `separacao`, distância ideal aos portais
  // `dIdeal`, folgas de portal diferentes para sala e corredor), que só as PATRULHAS usam (chanceCorredor ao escolher onde parar).
  // `emboscadaAtiva`: patrulha livre que ouve/vê pista de porta/passos no anel segura `emboscada` s numa espera de corredor
  // (gatilho: porta hackeada/cadeado; passos só com emboscadaPassos, desligado: ver cap. 15) (<= emboscadaDist m da pista, vigiando um portal a <= emboscadaPortal m dela, pista de até emboscadaIdade s).
  espera: { troca: 40, corredores: true, corredorMin: 10, porCorredor: 2, porAnel: 3, folgaPortaSala: 3, folgaPortaCorredor: 1, separacao: 4, dIdeal: 9, chanceCorredor: 0.4,
    emboscadaAtiva: true, emboscadaPassos: false, emboscada: 12, emboscadaDist: 15, emboscadaPortal: 8, emboscadaIdade: 4 },
  memoria: 10,               // quanto tempo uma informação sobre o inimigo vale

  visao: { alcance: 60, fov: 120, perto: 3 },

  // papéis: vida, arma, multiplicador de velocidade, tempo de hackear (fração)
  papeis: {
    assalto: { time: 'atk', hp: 100, arma: 'fuzil', vel: 1 },
    hackeador: { time: 'atk', hp: 90, arma: 'smg', vel: 1.08, hack: 0.5 },
    operador: { time: 'def', hp: 90, arma: 'pistola', vel: 1 },
    ancora: { time: 'def', hp: 110, arma: 'escopeta', vel: 0.95 },
    patrulha: { time: 'def', hp: 100, arma: 'fuzil', vel: 1 },
  },
  times: {
    atk: ['assalto', 'assalto', 'assalto', 'hackeador', 'hackeador'],
    def: ['operador', 'ancora', 'ancora', 'patrulha', 'patrulha'],
  },

  // precisao: chance de acerto a 0 m; queda: perda de chance por metro
  armas: {
    fuzil: { dano: 34, cadencia: 0.11, precisao: 0.6, queda: 0.015, alcance: 70 },
    smg: { dano: 24, cadencia: 0.075, precisao: 0.55, queda: 0.022, alcance: 40 },
    escopeta: { dano: 110, cadencia: 0.8, precisao: 0.9, queda: 0.035, alcance: 16, inicioMin: 0.85 }, // o espalhamento perdoa o 1º tiro (a mira quase não precisa assentar) // dano somado dos chumbos; cai com a distância
    pistola: { dano: 30, cadencia: 0.28, precisao: 0.55, queda: 0.02, alcance: 45 },
    torreta: { dano: 18, cadencia: 0.12, precisao: 0.5, queda: 0.012, alcance: 22 },
    drone: { dano: 9, cadencia: 0.3, precisao: 0.6, queda: 0.012, alcance: 18 },
  },

  // objetos do Operador
  objetos: {
    camera: { hp: 20, alcance: 24, fov: 70 },
    torreta: { hp: 150 },
    drone: { hp: 40, vel: 6.5, altura: 2.2 },
  },
  tabletSaida: 1.5,          // tomou dano: fica fora do tablet por este tempo

  armadilhas: { minas: 2, lasers: 2, mina: { dano: 90, raio: 1.3 }, laser: { dano: 25 } },
};
