# Blackout

Jogo tático em primeira pessoa, **5 contra 5**, feito com **Three.js** e jogável contra bots. Os atacantes invadem uma base subterrânea e sabotam quatro pontos por minigames; os defensores seguram a base e consertam. O jogo fica em `sabotagem.html` e está descrito na seção "Blackout: modo Sabotagem", mais abaixo; as regras e o raciocínio estão em `docs/`.

O projeto nasceu do FPS de ondas **Pátio 7**, que continua na página inicial (`index.html`) e é o que as seções seguintes descrevem primeiro.

## Pátio 7 — FPS de teste (web)

FPS de ondas em primeira pessoa feito com **Three.js**, usando os assets da pasta `Assets/`:

- **Cenário:** `Cenário/Industrial_exterior_v2.glb` serve de kit modular. O mapa é montado em código (`src/level.js`): um pátio murado de 72×72 m com contêineres, tanques, tubulações e barricadas, e prédios do lado de fora do muro.
- **Braços e armas:** `RetroWeaponsPack` traz os braços, a submetralhadora, o fuzil e a escopeta, com as animações de idle, andar, correr, mirar, atirar, recarregar, sacar e guardar. Também usa o clarão do cano e as cápsulas ejetadas do pacote.
- **Pistolas e revólveres PSX:** `PSXPistolPack` (Beretta, Glock, USP, Desert Eagle) e `PSXRevolverPack` (Colt Python, .38 Special, .38 Snub). São modelos estáticos (OBJ): usam as animações de braço da pistola do RetroWeaponsPack, e o ferrolho e o carregador seguem os ossos de uma pistola invisível. Nos revólveres, o tambor gira a cada tiro.
- **Classes:** 5 personagens, cada um com um kit de 2 armas, vida e velocidade próprias (tabela abaixo; edite em `CLASSES` no `src/config.js`).
- **Itens:** os drones largam caixas de munição do `PSXAmmoBoxes`, do calibre de uma das armas do seu kit. A caixa grande recarrega todas as armas.
- **Objetos espalhados:** árvores secas do `Retro Tree Pack` e lixeiras, sacos de lixo, caixas, papelão, tambores e ar-condicionado do `Street Furniture`.
- **Inimigos:** drones-sentinela procedurais, porque o pacote não tem personagens. Eles entram voando por cima do muro e atiram projéteis lentos, que dá para desviar. A partir da onda 3 aparecem drones pesados.
- **Sons:** sintetizados com WebAudio, porque o pacote não tem áudio.

## Como rodar

Requisito: Node.js 18 ou mais recente.

```bash
npm install        # three + three-mesh-bvh
npm start          # http://localhost:5173
```

Os assets convertidos já estão em `public/assets/` (12 MB). Para gerá-los de novo a partir de `Assets/`, rode `npm run assets` (leva uns 10 minutos, porque os FBX de animação são enormes).

## Classes

| Classe | Armas | Vida | Velocidade |
|---|---|---|---|
| Soldado | M4 + Berettas duplas | 100 | normal |
| Caçador | Escopeta + Colt Python | 130 | −8% |
| Infiltrado | Submetralhadora + Glock silenciada | 85 | +12% |
| Pistoleiro | Desert Eagle .50 + .38 Snub duplos | 100 | +6% |
| Policial | USP + .38 Special | 120 | normal |

A classe é escolhida no menu inicial e depois de cada derrota (clique no cartão ou tecle 1–5). As armas duplas não têm mira pela alça. Revólveres e armas duplas usam recarga procedural, já que os modelos PSX não têm animação: as pistolas giram, soltam o carregador e recebem um novo; os revólveres apontam para cima, despejam as cápsulas e carregam o tambor.

## Controles

| Tecla | Ação |
|---|---|
| W A S D | mover |
| Mouse / botão esquerdo | olhar / atirar |
| Botão direito | mirar pela alça (ADS) |
| Shift / Espaço | correr / pular |
| R | recarregar (na escopeta, cartucho a cartucho; atire para interromper) |
| 1–2, scroll, Q | trocar de arma (Q volta para a anterior) |
| P | liga/desliga a resolução baixa (visual "PSX") |
| Esc | pausar |

## Blackout: modo Sabotagem (em pré-produção)

Próximo jogo planejado: 5 contra 5 tático, em que atacantes invadem uma base subterrânea e sabotam pontos por minigames. O design está em [docs/DESIGN.md](docs/DESIGN.md), e o raciocínio de modelagem e arquitetura, contado como tutorial, em [docs/TUTORIAL.md](docs/TUTORIAL.md).

Por enquanto existe o **mapa em bloco**: com `npm start`, abra http://localhost:5173/sabotagem.html. Tem câmera livre, modo de andar com o controle do jogo, vista de cima, raio-x e grafo de navegação; as teclas aparecem na tela.

- O mapa é descrito por dados em `src/sab/mapa-dados.js`.
- `src/sab/mapa.js` gera a geometria, a navegação e as métricas. É JavaScript puro, sem three.js, e roda também no Node.
- `npm run mapa` valida o mapa e mostra o tempo de cada ponto de reaparecimento até cada spot.

**Jogar:** aperte **J**, escolha um papel (Assalto, Hackeador, Âncora ou Patrulha) e clique. Você entra no lugar de um bot. E segurado hackeia portas e repara spots; E num spot abre o minigame de sabotagem (Q sai); Esc pausa. No mesmo menu, F, N ou D escolhem a dificuldade dos bots (fácil, normal ou difícil): muda o quanto eles demoram para reagir, virar e assentar a mira contra você. Detalhes nas seções 13 e 15 do design.

**Partida bot contra bot:** no mesmo visualizador, aperte **P**. K pausa, `[` e `]` mudam a velocidade, F segue um bot e M mostra a vista de cima.

- O núcleo da partida (`src/sab/partida.js`) e os bots (`src/sab/bots.js`) não usam three.js. As regras e os números ficam em `src/sab/regras.js`.
- Os bots usam cobertura (móveis da base e muretas) e posições de espera nas salas; os detalhes estão na seção 12 do design.
- `npm run simular` roda 20 partidas no Node, sem janela, e resume vitórias, mortes, entradas usadas e causas de morte. `npm run simular -- 200` roda 200 partidas; `npm run simular -- 1 --log` mostra o registro de uma partida.

## Publicar

```bash
npm run build      # gera dist/ (site estático, ~14 MB)
npm run preview    # testa o dist/ em http://localhost:5173
```

O conteúdo de `dist/` pode ser enviado para qualquer hospedagem estática (GitHub Pages, Netlify, itch.io como "HTML5"). Como todos os caminhos são relativos, também funciona dentro de uma subpasta.

## Arquitetura

Não há bundler. Os módulos ES nativos são carregados pelo navegador através de um *importmap* (`public/index.html`). O servidor `server.mjs` é JavaScript puro, sem dependências.

> Por que não usar Vite? Neste Windows, o Smart App Control bloqueia o binário nativo do Vite 8 (rolldown). A abordagem sem binários funciona em qualquer máquina.

```
Assets/                 originais (FBX/GLB/PNG), não são servidos
public/
  index.html, style.css
  assets/               gerado por `npm run assets`
    arms/               FP_Arms.fbx + textura
    weapons/<Arma>/     malha FBX, textura, clipes de animação .json (braços e arma)
    guns/<Modelo>/      pistolas e revólveres PSX (OBJ + MTL + texturas)
    ammo/<calibre>/     caixas de munição PSX
    props/, trees/      Street Furniture (FBX) e árvores (GLB)
    fx/                 projéteis/cápsulas, clarão do cano
    level/              industrial.glb
src/
  main.js               loop, estados (menu/jogo/pausa/morte), ondas, hitscan
  config.js             parâmetros: armas, classes, jogador, inimigos, render
  level.js              montagem do mapa + colisor BVH (three-mesh-bvh)
  player.js             controle de cápsula (andar, correr, pular, recuo)
  weapons.js            viewmodel (cena e câmera próprias), máquina de estados das armas
  animator.js           mistura de animações base + one-shot com pesos normalizados
  enemies.js            drones (IA de órbita, linha de visão, rajadas), projéteis, itens
  effects.js            faíscas, poeira, explosões, traçantes (pools)
  audio.js, hud.js, input.js
scripts/
  convert-assets.mjs    FBX → clipes JSON (reamostra a 30 fps; os FBX originais têm ~2400 keys/s)
  build.mjs             gera dist/ copiando só os arquivos das libs que o jogo usa
server.mjs              servidor estático (dev e --dist)
```

### Detalhes técnicos que vale conhecer

- As animações FBX são lidas em Node com o próprio `FBXLoader` do three.js. O FBX2glTF foi descartado porque **descarta canais de animação constantes** (os dedos e ombros ficavam na pose errada).
- A arma fica presa ao osso `hand_item_r` do rig. A câmera do viewmodel fica presa ao osso `camera`, girada −90° em Y (o rig olha para +X). O carregador, que vem num FBX à parte, é preso ao osso `Magazine` da arma.
- Armas PSX: o modelo é escalado pela altura do corpo e encaixado na empunhadura da Pistol_01 invisível (ajuste fino por modelo em `PSX_FIT`, no `src/weapons.js`). Ao mirar, a câmera desce a diferença de altura entre a alça da Pistol_01 e a do modelo, medida automaticamente.
- Armas duplas: uma segunda cópia dos braços, espelhada, com o braço esquerdo de cada cópia recolhido.
- A ponta do cano é calculada automaticamente a partir da geometria da arma: é a fatia mais à frente no eixo +X.
- O modo `?autostart` na URL começa a partida sem *pointer lock* e expõe `window.__game`; `&class=cacador` (etc.) escolhe a classe. É usado nos testes automatizados.
