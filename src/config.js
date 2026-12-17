// Configurações gerais do jogo de teste.

export const RENDER = {
  pixelScale: 0.5,      // resolução interna (0.5 = metade) -> visual "PSX" serrilhado
  fov: 75,
  viewmodelFov: 55,
  fogColor: 0x2a2f3a,
  fogNear: 12,
  fogFar: 95,
};

export const PLAYER = {
  radius: 0.35,
  height: 1.75,          // altura total da cápsula
  eye: 1.6,              // altura dos olhos (a partir dos pés)
  walkSpeed: 5.2,
  sprintSpeed: 8.5,
  aimSpeed: 3.0,
  jumpSpeed: 6.2,
  gravity: -22,
  maxHealth: 100,
  mouseSensitivity: 0.0022,
};

// ---------------------------------------------------------------------------
// Armas.
//  kind 'rigged': arma do RetroWeaponsPack (malha com esqueleto + animações próprias).
//  kind 'psx':    modelo estático dos pacotes PSX (OBJ). Usa as animações de braço da Pistol_01;
//                 ferrolho/carregador seguem os ossos de uma Pistol_01 invisível ("proxy").
//  akimbo: uma arma em cada mão (braço espelhado). revolver: tambor gira a cada tiro.
//  caliber: qual caixa de munição (assets/ammo/<caliber>) reabastece a arma.
export const WEAPONS = {
  M4: {
    name: 'M4', kind: 'rigged', rig: 'Rifle_01', caliber: 'rifle',
    auto: true, rpm: 650, damage: 26, pellets: 1, spread: 0.02, aimSpread: 0.003, mag: 30, reserve: 150, recoil: 0.014, range: 160,
    sound: { freq: 700, decay: 0.18, body: 120, gain: 0.75 },
  },
  SMG: {
    name: 'Submetralhadora', kind: 'rigged', rig: 'SMG_01', caliber: 'auto',
    auto: true, rpm: 850, damage: 17, pellets: 1, spread: 0.03, aimSpread: 0.012, mag: 32, reserve: 192, recoil: 0.01, range: 90,
    sound: { freq: 1400, decay: 0.09, body: 200, gain: 0.5 },
  },
  SHOTGUN: {
    name: 'Escopeta', kind: 'rigged', rig: 'Shotgun_01', caliber: '12g', shellReload: true,
    auto: false, rpm: 75, damage: 13, pellets: 9, spread: 0.075, aimSpread: 0.05, mag: 6, reserve: 36, recoil: 0.05, range: 45,
    sound: { freq: 380, decay: 0.32, body: 70, gain: 1.0 },
  },
  BERETTA_DUAL: {
    name: 'Berettas duplas', kind: 'psx', model: 'Beretta', akimbo: true, caliber: '9mm',
    parts: { show: ['Body', 'Slide', 'Hammer&Trigger', 'MagazineFull'], body: 'Body', slide: 'Slide', mag: 'MagazineFull' },
    auto: false, rpm: 480, damage: 24, pellets: 1, spread: 0.022, aimSpread: 0.016, mag: 30, reserve: 150, recoil: 0.016, range: 110,
    sound: { freq: 950, decay: 0.15, body: 170, gain: 0.65 },
  },
  GLOCK_SD: {
    name: 'Glock silenciada', kind: 'psx', model: 'Glock', caliber: '9mm', suppressed: true,
    parts: { show: ['GlockBody&Barrle&Trigger', 'GlockSlide', 'GlockMagazineLong', 'Supressor'], body: 'GlockBody&Barrle&Trigger', slide: 'GlockSlide', mag: 'GlockMagazineLong' },
    auto: false, rpm: 460, damage: 26, pellets: 1, spread: 0.01, aimSpread: 0.002, mag: 33, reserve: 132, recoil: 0.012, range: 120,
    sound: { freq: 2600, decay: 0.07, body: 300, gain: 0.25 },
  },
  DEAGLE: {
    name: 'Desert Eagle .50', kind: 'psx', model: 'HighCaliber', caliber: '50ae',
    parts: { show: ['HCBody', 'Plane', 'HC_Trigger&Hammer', 'HCSlide', 'HCMag'], body: 'HCBody', slide: 'HCSlide', mag: 'HCMag' },
    auto: false, rpm: 160, damage: 75, pellets: 1, spread: 0.014, aimSpread: 0.001, mag: 7, reserve: 42, recoil: 0.055, range: 140,
    sound: { freq: 600, decay: 0.26, body: 90, gain: 0.95 },
  },
  USP: {
    name: 'USP', kind: 'psx', model: 'USP', caliber: '9mm',
    parts: { show: ['USPBody', 'USPSlide', 'USPTrigger&Hammer', 'USPMag'], body: 'USPBody', slide: 'USPSlide', mag: 'USPMag' },
    auto: false, rpm: 400, damage: 32, pellets: 1, spread: 0.011, aimSpread: 0.002, mag: 12, reserve: 96, recoil: 0.02, range: 120,
    sound: { freq: 850, decay: 0.17, body: 150, gain: 0.7 },
  },
  PYTHON: {
    name: 'Colt Python', kind: 'psx', model: 'Python', caliber: '38', revolver: true,
    parts: { show: ['CPBody', 'CPCyilnder', 'CPTrigger&Hammer'], body: 'CPBody', cylinder: 'CPCyilnder' },
    auto: false, rpm: 140, damage: 65, pellets: 1, spread: 0.012, aimSpread: 0.001, mag: 6, reserve: 42, recoil: 0.05, range: 140,
    sound: { freq: 550, decay: 0.28, body: 85, gain: 0.95 },
  },
  SPECIAL38: {
    name: '.38 Special', kind: 'psx', model: 'Special38', caliber: '38', revolver: true,
    parts: { show: ['38SpecialBody', '38SpecialCylinder', '38SpecialTrigger&Hammer'], body: '38SpecialBody', cylinder: '38SpecialCylinder' },
    auto: false, rpm: 200, damage: 45, pellets: 1, spread: 0.013, aimSpread: 0.002, mag: 6, reserve: 48, recoil: 0.035, range: 120,
    sound: { freq: 700, decay: 0.22, body: 110, gain: 0.85 },
  },
  SNUB_DUAL: {
    name: '.38 Snub duplos', kind: 'psx', model: 'Snub', caliber: '38', revolver: true, akimbo: true,
    parts: { show: ['SnubNoseBody', 'SnubNoseCylinder', 'SnubNoseTrigger&Hammer'], body: 'SnubNoseBody', cylinder: 'SnubNoseCylinder' },
    auto: false, rpm: 330, damage: 36, pellets: 1, spread: 0.024, aimSpread: 0.018, mag: 12, reserve: 60, recoil: 0.03, range: 90,
    sound: { freq: 760, decay: 0.2, body: 120, gain: 0.8 },
  },
};

// Classes (seleção de personagem). Cada uma traz um kit de armas (teclas 1..N).
export const CLASSES = [
  { id: 'soldado', name: 'Soldado', desc: 'Equilibrado. Fuzil para média distância e duas pistolas de apoio.', hp: 100, speed: 1.0, weapons: ['M4', 'BERETTA_DUAL'] },
  { id: 'cacador', name: 'Caçador', desc: 'Resistente e lento. Estrago enorme de perto e um revólver pesado.', hp: 130, speed: 0.92, weapons: ['SHOTGUN', 'PYTHON'] },
  { id: 'infiltrado', name: 'Infiltrado', desc: 'Rápido e frágil. Cadência alta e uma pistola silenciosa e precisa.', hp: 85, speed: 1.12, weapons: ['SMG', 'GLOCK_SD'] },
  { id: 'pistoleiro', name: 'Pistoleiro', desc: 'Só armas curtas: a .50 derruba drones em 1-2 tiros; os revólveres duplos cospem chumbo.', hp: 100, speed: 1.06, weapons: ['DEAGLE', 'SNUB_DUAL'] },
  { id: 'policial', name: 'Policial', desc: 'Colete reforçado. USP confiável e um .38 de reserva.', hp: 120, speed: 1.0, weapons: ['USP', 'SPECIAL38'] },
];

export const ENEMIES = {
  drone: { hp: 60, speed: 5.5, radius: 0.75, fireCooldown: [1.4, 2.6], damage: 8, projectileSpeed: 20, score: 100 },
  heavy: { hp: 220, speed: 3.2, radius: 1.2, fireCooldown: [2.4, 3.4], damage: 6, burst: 4, projectileSpeed: 16, score: 300 },
};

export const ARENA = {
  half: 36, // a área jogável vai de -36 a +36 em X e Z
};
