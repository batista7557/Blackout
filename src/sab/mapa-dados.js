// Mapa em bloco (greybox) do modo sabotagem — só dados, sem 3D.
// Unidades em metros. Eixos: x = leste, z = sul (norte = -z), y = cima. A superfície fica em y = 0.
// Todas as áreas são retângulos com coordenadas inteiras (o construtor trabalha em células de 1 m).
//
// Área:
//   tipo   'sala' | 'corredor' | 'porta' | 'esgoto' | 'poco' | 'rampa' | 'duto'
//   piso   altura do piso (m), ou rampa: { eixo: 'x'|'z', y0, y1 } (y0 na borda x0/z0, y1 na borda x1/z1)
//   teto   altura absoluta, 'ceu' (aberto) ou { rel: h } (acompanha o piso — dutos)
//   tranca 'hack' | 'cadeado' (só em portas de entrada)
//   velocidade  multiplicador de deslocamento (dutos = rastejar)

const F = -8; // piso da base subterrânea

export const MAPA = {
  nome: 'Base 01 — bloco',
  capParede: 4,                   // altura máxima das paredes acima do chão da superfície
  superficie: { x0: -100, z0: -100, x1: 100, z1: 100 },
  regiaoBase: { x0: -27, z0: -27, x1: 27, z1: 27 }, // pegada da base no chão
  distMinReaparecer: 40,          // atacante reaparece a pelo menos isto da base (m)

  // velocidades e custos usados nas métricas (segundos)
  ritmo: {
    andar: 5.2,                   // = PLAYER.walkSpeed
    escada: 4,                    // subir/descer o poço do bueiro
    tranca: { hack: 8, cadeado: 5 }, // atacante: tempo para abrir (defensor tem a chave)
  },

  areas: [
    // ---------------- base: centro, quartel e corredores
    { id: 'atrio', nome: 'Átrio', tipo: 'sala', x0: -7, z0: -7, x1: 7, z1: 7, piso: F, teto: -3 },
    { id: 'quartel', nome: 'Quartel (defensores)', tipo: 'sala', x0: -5, z0: 12, x1: 5, z1: 20, piso: F, teto: -4 },
    { id: 'espN', nome: 'Corredor norte', tipo: 'corredor', x0: -1, z0: -24, x1: 1, z1: -7, piso: F, teto: -5 },
    { id: 'espS1', nome: 'Corredor sul', tipo: 'corredor', x0: -1, z0: 7, x1: 1, z1: 12, piso: F, teto: -5 },
    { id: 'espS2', nome: 'Saída do quartel', tipo: 'corredor', x0: -1, z0: 20, x1: 1, z1: 24, piso: F, teto: -5 },
    { id: 'espW', nome: 'Corredor oeste', tipo: 'corredor', x0: -24, z0: -1, x1: -7, z1: 1, piso: F, teto: -5 },
    { id: 'espE', nome: 'Corredor leste', tipo: 'corredor', x0: 7, z0: -1, x1: 24, z1: 1, piso: F, teto: -5 },
    // anel externo
    { id: 'anelN', nome: 'Anel norte', tipo: 'corredor', x0: -27, z0: -27, x1: 27, z1: -24, piso: F, teto: -5 },
    { id: 'anelS', nome: 'Anel sul', tipo: 'corredor', x0: -27, z0: 24, x1: 27, z1: 27, piso: F, teto: -5 },
    { id: 'anelW', nome: 'Anel oeste', tipo: 'corredor', x0: -27, z0: -24, x1: -24, z1: 24, piso: F, teto: -5 },
    { id: 'anelE', nome: 'Anel leste', tipo: 'corredor', x0: 24, z0: -24, x1: 27, z1: 24, piso: F, teto: -5 },

    // ---------------- salas dos pontos de sabotagem
    { id: 'servidores', nome: 'Sala de servidores', tipo: 'sala', x0: -21, z0: -21, x1: -9, z1: -9, piso: F, teto: -4 },
    { id: 'gerador', nome: 'Gerador', tipo: 'sala', x0: 9, z0: -21, x1: 21, z1: -9, piso: F, teto: -4 },
    { id: 'cofre', nome: 'Cofre / arquivo', tipo: 'sala', x0: -21, z0: 9, x1: -9, z1: 21, piso: F, teto: -4 },
    { id: 'valvulas', nome: 'Válvulas', tipo: 'sala', x0: 9, z0: 9, x1: 21, z1: 21, piso: F, teto: -4 },
    // passagens (cada sala tem uma saída para o anel e outra para um corredor interno)
    { id: 'srvN', nome: 'Passagem', tipo: 'porta', x0: -16, z0: -24, x1: -14, z1: -21, piso: F, teto: -5.5 },
    { id: 'srvW', nome: 'Passagem', tipo: 'corredor', x0: -16, z0: -9, x1: -14, z1: -1, piso: F, teto: -5.5 },
    { id: 'genN', nome: 'Passagem', tipo: 'porta', x0: 14, z0: -24, x1: 16, z1: -21, piso: F, teto: -5.5 },
    { id: 'genE', nome: 'Passagem', tipo: 'corredor', x0: 14, z0: -9, x1: 16, z1: -1, piso: F, teto: -5.5 },
    { id: 'cofS', nome: 'Passagem', tipo: 'porta', x0: -16, z0: 21, x1: -14, z1: 24, piso: F, teto: -5.5 },
    { id: 'cofW', nome: 'Passagem', tipo: 'corredor', x0: -16, z0: 1, x1: -14, z1: 9, piso: F, teto: -5.5 },
    { id: 'valS', nome: 'Passagem', tipo: 'porta', x0: 14, z0: 21, x1: 16, z1: 24, piso: F, teto: -5.5 },
    { id: 'valE', nome: 'Passagem', tipo: 'corredor', x0: 14, z0: 1, x1: 16, z1: 9, piso: F, teto: -5.5 },

    // ---------------- entradas
    // 1. bueiro (norte): poço com escada + túnel de esgoto até o anel
    { id: 'poco', nome: 'Poço do bueiro', tipo: 'poco', x0: -20, z0: -42, x1: -18, z1: -40, piso: F, teto: 'ceu' },
    { id: 'esgoto', nome: 'Túnel de esgoto', tipo: 'esgoto', x0: -20, z0: -40, x1: -18, z1: -27, piso: F, teto: -5 },
    // 2. duto de ventilação (leste): desce em rampa, fechado, rastejando
    { id: 'duto', nome: 'Duto de ventilação', tipo: 'duto', x0: 27, z0: 10, x1: 49, z1: 12, piso: { eixo: 'x', y0: F, y1: 0 }, teto: { rel: 2.2 }, velocidade: 0.45 },
    // 3. porta de metal (oeste): rampa a céu aberto + porta que precisa ser hackeada
    { id: 'rampaW', nome: 'Rampa oeste', tipo: 'rampa', x0: -54, z0: -6, x1: -30, z1: -2, piso: { eixo: 'x', y0: 0, y1: F }, teto: 'ceu' },
    { id: 'portaW', nome: 'Porta de metal', tipo: 'porta', x0: -30, z0: -5, x1: -27, z1: -3, piso: F, teto: -5.5, tranca: 'hack' },
    // 4. portão com cadeado (sul): rampa de veículos + portão
    { id: 'rampaS', nome: 'Rampa sul', tipo: 'rampa', x0: 8, z0: 30, x1: 12, z1: 54, piso: { eixo: 'z', y0: F, y1: 0 }, teto: 'ceu' },
    { id: 'portaoS', nome: 'Portão com cadeado', tipo: 'porta', x0: 9, z0: 27, x1: 11, z1: 30, piso: F, teto: -5.5, tranca: 'cadeado' },
  ],

  // ponto da superfície de onde se usa cada entrada e como se chega à área de entrada
  entradas: [
    { id: 'bueiro', nome: 'Bueiro', area: 'poco', superficie: [-19, -43.5], ligacao: 'escada', ruido: 'alto' },
    { id: 'duto', nome: 'Duto de ventilação', area: 'duto', superficie: [50.5, 11], ligacao: 'andar', ruido: 'baixo' },
    { id: 'portaW', nome: 'Porta de metal (hackear)', area: 'rampaW', superficie: [-55.5, -4], ligacao: 'andar', ruido: 'médio' },
    { id: 'portaoS', nome: 'Portão com cadeado', area: 'rampaS', superficie: [10, 55.5], ligacao: 'andar', ruido: 'alto' },
  ],

  // pontos de sabotagem (minigames)
  spots: [
    { id: 'virus', nome: 'Instalar vírus', minigame: 'disquete + código', area: 'servidores', pos: [-15, -15] },
    { id: 'energia', nome: 'Desligar energia', minigame: 'fios / disjuntores', area: 'gerador', pos: [15, -15] },
    { id: 'cofre', nome: 'Abrir cofre', minigame: 'cadeado / pé de cabra', area: 'cofre', pos: [-15, 15] },
    { id: 'valvulas', nome: 'Sobrecarregar válvulas', minigame: 'pressão', area: 'valvulas', pos: [15, 15] },
  ],

  // objetos do Operador, já posicionados no início da rodada. yaw em graus: 0 = norte (-z), 90 = oeste.
  montagens: [
    { tipo: 'camera', nome: 'Câmera átrio', pos: [6.5, -3.4, 6.5], yaw: 45 },
    { tipo: 'camera', nome: 'Câmera anel oeste', pos: [-25.5, -5.3, -23.5], yaw: 180 },
    { tipo: 'camera', nome: 'Câmera da rampa oeste', pos: [-27, 3, -9], yaw: 90 },
    { tipo: 'torreta', nome: 'Torreta do gerador', pos: [20, F, -20], yaw: 135, arco: 90 },
    { tipo: 'drone', nome: 'Doca do drone', pos: [0, F, 19], yaw: 0 },
  ],

  // posições permitidas para armadilhas
  armadilhas: [
    { tipo: 'mina', pos: [-10, F, -25.5] },
    { tipo: 'mina', pos: [18, F, 25.5] },
    { tipo: 'mina', pos: [12, F, 0] },
    { tipo: 'laser', de: [-20, F + 0.4, -1], ate: [-20, F + 0.4, 1] },
    { tipo: 'laser', de: [24, F + 0.4, 6], ate: [27, F + 0.4, 6] },
    { tipo: 'laser', de: [-1, F + 0.4, -15], ate: [1, F + 0.4, -15] },
  ],

  // onde os defensores reaparecem
  reaparecerDefensor: [[-3, 14], [3, 14], [-3, 18], [3, 18], [0, 16]],

  // cobertura na superfície: { x0, z0, x1, z1, h }
  solidos: [
    // galpões
    { nome: 'Galpão', x0: -85, z0: -30, x1: -65, z1: -10, h: 8 },
    { nome: 'Galpão', x0: 60, z0: 55, x1: 85, z1: 75, h: 8 },
    { nome: 'Oficina', x0: 62, z0: -90, x1: 82, z1: -75, h: 6 },
    { nome: 'Depósito', x0: -30, z0: 80, x1: -5, z1: 95, h: 6 },
    // contêineres
    { x0: -45, z0: 20, x1: -39, z1: 22.4, h: 2.6 },
    { x0: 30, z0: -45, x1: 36, z1: -42.6, h: 2.6 },
    { x0: -30, z0: -60, x1: -24, z1: -57.6, h: 2.6 },
    { x0: 55, z0: -20, x1: 57.4, z1: -14, h: 2.6 },
    { x0: -62, z0: 45, x1: -56, z1: 47.4, h: 2.6 },
    { x0: 70, z0: 40, x1: 76, z1: 42.4, h: 2.6 },
    { x0: 20, z0: 70, x1: 26, z1: 72.4, h: 2.6 },
    { x0: -20, z0: 70, x1: -14, z1: 72.4, h: 5.2 },
    { x0: 75, z0: -70, x1: 81, z1: -67.6, h: 2.6 },
    { x0: -80, z0: -75, x1: -74, z1: -72.6, h: 2.6 },
    { x0: 0, z0: -70, x1: 6, z1: -67.6, h: 2.6 },
    { x0: -8, z0: 40, x1: -2, z1: 42.4, h: 2.6 },
    // muretas
    { x0: -10, z0: -50, x1: -2, z1: -49, h: 1.2 },
    { x0: -45, z0: -18, x1: -44, z1: -8, h: 1.2 },
    { x0: 38, z0: -5, x1: 39, z1: 5, h: 1.2 },
    { x0: 25, z0: 35, x1: 26, z1: 45, h: 1.2 },
    { x0: -40, z0: 35, x1: -30, z1: 36, h: 1.2 },
  ],

  // móveis da base (cobertura interna): { nome, x0, z0, x1, z1, y0, h }
  // Altos (racks, armários, gerador) escondem o corpo todo; baixos (caixotes, bancadas) escondem até a cintura.
  // Ficam fora das linhas do grafo de navegação; o construtor do mapa confere isso.
  moveis: [
    ...sala(-15, -15, 1, 1, 'Rack de servidor', 'Bancada'),
    ...sala(15, -15, -1, 1, 'Gerador', 'Caixote'),
    ...sala(-15, 15, 1, -1, 'Armário', 'Caixote'),
    ...sala(15, 15, -1, -1, 'Tanque', 'Caixote'),
    // átrio: quatro muretas nos cantos
    ...[[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([sx, sz]) => caixa('Mureta', sx * 5.6, sz * 5.6, 1.4, 1.4, F, 1.1)),
  ],
};

// caixa centrada em (cx, cz) com largura w (x) e profundidade d (z)
function caixa(nome, cx, cz, w, d, y0, h) {
  return { nome, x0: cx - w / 2, z0: cz - d / 2, x1: cx + w / 2, z1: cz + d / 2, y0, h };
}

// móveis de uma sala de spot de 12 × 12 com centro (cx, cz); sx/sz espelham o arranjo para as salas não ficarem iguais
function sala(cx, cz, sx, sz, alto, baixo) {
  const p = (u, v, w, d, nome, h) => caixa(nome, cx + u * sx, cz + v * sz, w, d, F, h);
  return [
    p(-4.75, -3, 1.5, 3, alto, 2.2),   // encostado numa parede lateral
    p(4.75, 3, 1.5, 3, alto, 2.2),     // e na oposta
    p(-3.75, 3.25, 1.5, 1.5, baixo, 1.1),
    p(3.75, -3.25, 1.5, 1.5, baixo, 1.1),
  ];
}
