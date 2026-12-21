# Blackout — documento de design

O jogo se chama **Blackout**; "Sabotagem" continua sendo o nome do modo e da mecânica principal. Estado: **pré-produção**. Existem o mapa em bloco, o núcleo da partida, os bots (com cobertura e posições de espera) e o jogador humano com minigames de teclado (`sabotagem.html`: tecla J para jogar, P para assistir). O tablet do Operador ainda não foi feito. O raciocínio por trás de cada decisão está em [TUTORIAL.md](TUTORIAL.md).

## 1. Visão

FPS **tático**, **5 contra 5**. Os **atacantes** invadem a base subterrânea dos **defensores** e sabotam pontos por meio de minigames curtos: desligar energia, instalar vírus, abrir cofre, sobrecarregar válvulas. Para entrar, precisam achar uma brecha e forçar a passagem (hackear porta, arrombar cadeado, descer pelo bueiro, rastejar pelo duto). Os defensores protegem a base com armas, armadilhas e uma classe que opera câmeras, torretas e drones pelo tablet.

Primeiro alvo: **bots contra bots** (dá para assistir e medir). O jogador humano entra depois, assumindo o lugar de um bot. Multiplayer online fica para o fim.

## 2. Regras da partida

| Item | Regra |
|---|---|
| Times | 5 contra 5 |
| Vitória do atacante | sabotar **todos** os spots antes do tempo acabar |
| Vitória do defensor | tempo esgotado **ou** N mortes de atacantes (N a definir pelas simulações; com reaparecimento rápido deve ficar alto, algo como 15 a 25) |
| Morte | volta em alguns segundos |
| Reaparecimento do atacante | ponto **aleatório da superfície**, a pelo menos 40 m da base |
| Reaparecimento do defensor | quartel, dentro da base |
| Sabotagem | o jogador fica parado fazendo o minigame, vulnerável. Ao começar, os defensores recebem um alerta |
| Reparo | o defensor pode consertar um spot sabotado, com custo (tempo longo e limite por spot, a definir) |

Ideias propostas e **recusadas por enquanto**: reforços limitados no lugar de N mortes; atacante reaparecer mais perto conforme as sabotagens; fase de preparação com drone de reconhecimento.

## 3. Entradas da base

| Entrada | Como funciona | Custo |
|---|---|---|
| Bueiro | poço com escada até o túnel de esgoto | rápido, barulhento, fácil de vigiar |
| Duto de ventilação | rampa fechada, rastejando | lento, silencioso |
| Porta de metal | rampa a céu aberto + porta que precisa ser **hackeada** | alguns segundos, avisa os defensores |
| Portão com cadeado | rampa de veículos + portão **arrombado** (pé de cabra) | rápido, barulho alto |

O **ruído** é uma mecânica: hackear, arrombar, atirar e correr geram eventos sonoros que os defensores (bots ou humanos) usam para reagir.

## 4. Classes e papéis

As classes do Pátio 7 (kits de armas, vida, velocidade) viram papéis com um equipamento próprio. As definidas até agora:

**Operador (defensor).** Controla, por um **tablet usável em qualquer lugar**, objetos que já estão posicionados no início da rodada:

| Objeto | Função |
|---|---|
| Câmera | fixa, gira, **marca** inimigos para o time todo |
| Torreta | gira num arco, atira em rajadas, superaquece |
| Drone | voa, vê e ataca com dano baixo (reaproveita o drone do Pátio 7) |

O que segura o operador:
- **Corpo exposto:** enquanto olha pelo tablet, fica parado e sem ver o mundo. Levar dano o tira da câmera.
- **Objetos frágeis e hackeáveis:** podem ser destruídos a tiro ou apagados por alguns segundos.
- **Denunciam o uso:** a luz vermelha acende e a torreta faz barulho ao girar.
- **Recursos limitados:** bateria e número de objetos.

**Hackeador (atacante, proposto).** Abre portas e apaga objetos do operador.

**Armadilhas (defensor).** Mina, laser e trava de porta (aumenta o tempo de hackear), sempre em **posições pré-definidas** no mapa.

## 5. Spots e minigames

| Spot | Minigame (humano) | Asset existente |
|---|---|---|
| Instalar vírus | inserir disquete e digitar código | Floppy (Street Furniture) |
| Desligar energia | fios ou disjuntores na ordem | — |
| Abrir cofre | cadeado / pé de cabra | OldLock, Crowbar |
| Sobrecarregar válvulas | acertar a pressão | tubos do pacote Sewer |

Os bots não jogam o minigame: seguram a interação por um tempo equivalente. A interface do minigame (HTML) é separada da lógica.

Desligar a energia apaga as luzes da base, e a **lanterna** (Street Furniture) passa a importar.

## 6. Arquitetura planejada

- **Lógica da partida separada da imagem.** Estado da rodada, spots, armadilhas, objetos do operador, bots e eventos de ruído ficam em JavaScript puro, sem three.js. Assim, a mesma lógica:
  - roda no navegador com gráficos;
  - roda no **Node, sem janela e mais rápido que o tempo real**, para simular milhares de partidas e ajustar números (duração, N, tempo dos minigames, equilíbrio das entradas).
- **Mapa descrito por dados** (`src/sab/mapa-dados.js`): áreas retangulares, entradas, spots, pontos de montagem, armadilhas, reaparecimentos e cobertura. O construtor (`src/sab/mapa.js`) gera daí a geometria, o colisor, o **grafo de navegação** e as métricas. Ele já existe e é o mesmo nos dois ambientes.
- **Bots:**
  - um "comandante" por time escolhe o plano (rota, dividir ou concentrar);
  - cada bot tem papel, percepção (cone de visão, audição de ruídos, memória da última posição vista) e dificuldade (tempo de reação, erro de mira);
  - o operador-bot passa o que as câmeras veem ao comandante.
- **Ferramentas de observação:** câmera livre, vista de cima, grafo desenhado, cones de visão e registro de eventos.
- Sem binários nativos: o Smart App Control desta máquina bloqueia ferramentas como Vite/rolldown.

## 7. Mapa em bloco atual (Base 01)

Para abrir, rode `npm start` e acesse **http://localhost:5173/sabotagem.html**. Para validar o mapa e ver as métricas, use `npm run mapa`.

- **Superfície:** 200 × 200 m, com galpões, contêineres e muretas. O atacante reaparece em 331 pontos possíveis, a pelo menos 40 m da base.
- **Base:** 54 × 54 m, 8 m abaixo do chão. Tem um átrio central, um anel externo, quatro corredores internos, o quartel dos defensores e quatro salas de sabotagem. Cada sala tem duas saídas: uma para o anel e outra para um corredor interno.
- **Entradas:** bueiro (norte), duto (leste), porta de metal (oeste) e portão (sul).
- **Objetos e armadilhas:**
  - 3 câmeras, sendo uma na superfície vigiando a rampa oeste;
  - 1 torreta no gerador;
  - 1 doca de drone no quartel;
  - 3 posições de mina e 3 de laser.

Métricas atuais (andando, sem correr; o atacante inclui o tempo de abrir trancas):

| Spot | Atacante (mín · média · máx) | Defensor |
|---|---|---|
| Instalar vírus | 15 · 28 · 42 s | 8 s |
| Desligar energia | 21 · 30 · 43 s | 8 s |
| Abrir cofre | 21 · 30 · 42 s | 6 s |
| Sobrecarregar válvulas | 17 · 30 · 41 s | 6 s |

**Primeiras leituras:**
- **O bueiro é a entrada mais curta em 40% dos casos.** Isso vem da posição da escada (norte, perto de dois spots). Se ele ficar dominante nos testes com bots, dá para afastá-lo ou aumentar o barulho.
- **A porta de metal raramente é a mais curta**, por causa dos 8 s de hackeamento. Ela tende a ser uma rota de flanco.
- **Os defensores chegam a qualquer spot em 6 a 8 s**, contra cerca de 30 s dos atacantes. É a vantagem esperada da base, mas o tempo do minigame precisa ser curto o bastante para a sabotagem ser possível. Esse é um dos primeiros números a calibrar.
- **O mapa é simétrico.** Mapas táticos costumam ser assimétricos; vale quebrar a simetria depois dos primeiros testes.

## 8. Assets

**Já temos:**
- braços e 4 armas animadas (RetroWeaponsPack);
- 7 pistolas e revólveres PSX;
- caixas de munição;
- kit industrial (superfície);
- pacote Sewer (118 peças: tubos, portas de metal, lixo, segmentos de esgoto, 23 texturas);
- Street Furniture (inclui disquete, cadeado, pé de cabra, lanterna, máscara de gás);
- árvores;
- drone procedural.

**Faltam:**

| Asset | Prioridade | Onde procurar |
|---|---|---|
| Personagens humanos (2 times) com animações (parado, correr, mirar, agachar, morrer, usar tablet, hackear) | **alta**: é preciso ver os bots | Quaternius (CC0), Mixamo, itch.io ("psx character") |
| Interior tecnológico: racks de servidor, gerador, painéis de disjuntores, consoles, portas com leitor | média | itch.io ("sci-fi/bunker low poly"), Kenney, Quaternius |
| Câmera de segurança, torreta, tablet, mina, emissor de laser, dispositivo de hackeamento | média (dá para usar formas simples no começo) | idem, ou modelar |
| Luminárias e fiação | média | idem |
| Sons: sirene, faísca, porta, teclado, ambiente de esgoto, passos por superfície, servo-motor, estática | média | freesound.org (CC0), OpenGameArt, Sonniss GDC |

Interfaces dos minigames, ícones, minimapa e o efeito de imagem de câmera de segurança são feitos em código. Confira sempre a licença de cada pacote.

## 9. Etapas

1. ~~**Mapa em bloco**, com navegação, montagens e reaparecimentos.~~ Feito.
2. ~~**Núcleo da partida sem imagem:** rodada, tempo, spots, N mortes, reaparecimento, alertas e ruído.~~ Feito (seção 11).
3. ~~**Bots:** movimento pelo grafo, visão e audição, combate, papéis; armadilhas, operador e reparo.~~ Primeira versão feita.
4. ~~**Observação:** assistir bot contra bot no visualizador e registrar eventos.~~ Feito (tecla P).
5. **Simulação em massa** e ajuste de números. A ferramenta existe (`npm run simular`); o ajuste fino continua.
6. **Humano entra:** assumir um bot, minigames com interface, tablet do operador. Os dois primeiros estão feitos (seção 13); o tablet ainda não.
7. **Rede:** servidor de partida em Node/WebSocket, hospedado fora do site estático.
8. **Acabamento:** personagens, sons, iluminação e apagão.

## 10. Em aberto

- **Valor de N** e duração da rodada (saem da simulação).
- **Objetos do operador:** voltam depois de destruídos durante a rodada? Na versão atual, não; a simulação mostra que eles morrem cedo demais (seção 11).
- **Mortes causadas por câmeras, torretas e drones contam no N?** Na versão atual, sim.
- **Proteção ao reaparecer:** 2 s na versão atual.
- **Regra de reparo:** 6 s e até 2 reparos por spot na versão atual (seção 16).
- **O jogador atacante regenera mesmo atirando:** o núcleo não preenche `a.alvo` do humano, e a regeneração exige "sem alvo". Decidir se o humano deve usar "sem tiro nos últimos N s".
- **Regeneração do atacante** (seção 18): 6 HP/s, só depois de 6 s sem dano e sem alvo, até 70%, e só para atacantes. Vale também para o jogador atacante. Pendência: o recuo + regeneração levam os atacantes a 62–65% de vitória (G5: 45–55%); recalibrar N (ou a taxa) ao fim das mecânicas.
- **Fogo amigo** (granadas, ainda não feitas): desligado.
- **Drone atingível na doca:** ainda a decidir junto com o ajuste de vida dos objetos.
- **Agachar e rastejar:** feito (seção 19). Falta animação própria de rastejar (usa a pose agachada) e tecla de agachar do humano só testada por sintaxe.
- **`agachar.distSpot` 10 m (plano: 20):** provisório; mascara o G5 (ver seção 19). Reavaliar no item 3.
- **`custoRuido` (2e):** implementado e desligado.

## 11. Núcleo da partida e bots (primeira versão)

**Arquivos:**
- `src/sab/regras.js`: todos os números (tempo, N, armas, minigames, ruído, visão, objetos, armadilhas);
- `src/sab/partida.js`: o núcleo;
- `src/sab/bots.js`: as decisões;
- `src/sab/navegacao.js`: A* sobre o grafo do mapa;
- `src/sab/visual-partida.js`: o desenho no visualizador.

O núcleo não usa three.js e usa uma semente, então a mesma semente reproduz a mesma partida.

**Como o núcleo funciona** (passo fixo de 0,1 s):
- **Movimento:** pelo grafo de navegação. A duração de cada aresta é o custo dela dividido pela velocidade do papel. Os atacantes param em trancas fechadas para hackear ou arrombar, o que faz barulho e alerta os defensores; a porta fica aberta depois. Os defensores passam pelas trancas livremente.
- **Visão:** cone de 120°, 60 m de alcance, e qualquer coisa a até 3 m é vista. A linha de visão é testada contra o mapa real (`mapa.visao`) e contra as portas ainda fechadas, que param visão e tiro de todos (bots, câmeras, torreta, drone e jogador). O defensor pode parar no vão de uma porta fechada: aí a porta não bloqueia, para os dois lados. O time compartilha o que vê por 10 s. As câmeras marcam atacantes para todos os defensores.
- **Audição:** tiro, hack, cadeado, escada e explosão têm raio de ruído. Quem ouve recebe uma "pista" da posição.
- **Combate:** cada bot mira o inimigo visível mais próximo; os atacantes preferem pessoas a objetos. Há um tempo de reação de 0,25 a 0,55 s, e a chance de acerto cai com a distância e com o alvo em movimento. *(Substituído pelo modelo de mira da seção 15: virar leva tempo, a mira assenta, rajadas com recuo e dificuldade escolhível.)*
- **Morte e reaparecimento:** o atacante volta após 6 s num ponto aleatório da superfície; o defensor volta após 4,5 s no quartel; os dois ficam 2 s protegidos. **Mortes por torreta, mina e laser contam no N.**
- **Spots:** sabotar leva de 5 a 5,5 s; com dois ou mais atacantes vai 1,6× mais rápido, e combate pausa a sabotagem. O primeiro início dispara um alerta. O defensor pode reparar um spot sabotado em 6 s, até duas vezes por spot (seção 16).
- **Operador:** usa o tablet parado e cego. Assume a torreta (atira dentro do arco) ou o drone (voa pelo grafo até o inimigo conhecido). Ao levar dano, sai do tablet e fica 1,5 s sem poder voltar. Objetos destruídos não voltam na rodada.
- **Armadilhas:** a cada partida, sorteiam-se 2 das 3 posições de mina e 2 das 3 de laser. Mina: 90 de dano num raio de 1,3 m. Laser: 25 de dano e revela o atacante.

**Bots:**
- **Atacantes:** dois esquadrões, cada um mirando um dos dois primeiros spots que faltam, numa ordem sorteada na rodada. A cada vida, o bot sorteia uma preferência por entrada, o que espalha o uso das quatro.
- **Defensores:**
  - o operador fica no quartel e usa o tablet quando um inimigo conhecido está perto da torreta ou do drone;
  - as âncoras alternam entre dois spots cada;
  - as patrulhas circulam pela base e vão atrás de qualquer pista;
  - um comandante manda os dois defensores mais próximos responderem a cada alerta de sabotagem e o mais próximo reparar.

**Primeira simulação** (100 partidas, cerca de 0,1 s cada no Node):

| | |
|---|---|
| Vitórias | atacantes 49% · defensores 51% (todas as dos defensores por N = 20 mortes; nenhuma por tempo) |
| Duração média | 2:24 de 5:00 |
| Mortes por partida | atacantes 16 · defensores 20 |
| Sabotagens concluídas | 4,6 por partida, com 1,9 reparos |
| Entradas usadas | bueiro 590 · portão S 517 · porta W 435 · duto 349 |
| Causas de morte | fuzil 2414 · smg 822 · escopeta 253 · mina 81 · torreta 61 · pistola 30 · laser 10 · drone 6 |

**O que a simulação mostra:**
- **O equilíbrio geral está bom**, mas as rodadas nunca chegam ao fim do tempo. O N = 20 decide tudo do lado defensor. Com mais tempo, ou um N maior, o relógio começa a pesar.
- **Os objetos do Operador são frágeis:** o drone é destruído em 100% das partidas e a torreta em 90%, quase sempre antes de render alguma coisa. Ideias: dar mais vida, esconder melhor, ou só ficarem visíveis/atingíveis quando ativos.
- **O laser quase não mata** (25 de dano). O valor dele está em revelar a posição, o que já funciona.
- **O defensor morre mais que o atacante.** Os bots não usam cobertura nem esperam em ângulos. Isso foi tratado na seção 12.
- **O duto é a entrada menos usada.** É lento (rastejar) e, sem furtividade nos bots, não compensa. Quando o ruído de passo existir, ele passa a ter uma razão de ser.

**Próximos passos sugeridos:**
- ~~cobertura e posições de espera para âncoras~~ (seção 12);
- ~~atacantes recuarem com pouca vida~~ (seção 18);
- ~~agachar e ruído de passos~~ (seção 19);
- ajustar a vida dos objetos;
- mais de um mapa para comparar;
- depois disso, o humano assume um bot (etapa 6).

## 12. Cobertura e posições de espera

**Mapa:**
- A base ganhou **móveis** (`moveis` em `mapa-dados.js`):
  - em cada sala de spot, dois altos (rack, gerador, armário, tanque; 2,2 m) e dois baixos (bancada, caixote; 1,1 m), espelhados de sala para sala;
  - quatro muretas nos cantos do átrio.
- Os móveis bloqueiam visão, tiro e movimento, e entram no colisor do modo de andar.
- **O construtor recusa um móvel que corte uma aresta do grafo** (com 0,4 m de folga). Por isso o anel ficou sem caixotes: lá as arestas cruzam o corredor inteiro.
- Corrigido um erro de `aberto`: um ponto subterrâneo sob um sólido da superfície contava como fechado.

**Exposição:**
- A chance de acerto agora é multiplicada pela **fração do corpo visível** para o atirador: 7 pontos (pernas, tronco e cabeça, com deslocamentos laterais).
- Atrás de uma mureta, só a cabeça e os ombros aparecem. Se o peito está coberto mas a cabeça não, o bot continua sendo visto.
- **Quem já mira na direção** em que o inimigo aparece (até 20°) reage na metade do tempo. **Quem atira andando** acerta 60% do normal.

**Movimento fora do grafo:**
- Um bot pode sair do grafo até um ponto livre (canto, atrás de um móvel) e voltar ao nó âncora depois.
- Só são aceitos pontos com chão, espaço para o corpo e caminho em linha reta livre (`mapa.andavel` e `mapa.linhaLivre`).

**Busca de cobertura** (`Partida.buscarCobertura`):
- Em troca de tiros, a cada cerca de 1,2 s, o bot testa até 60 pontos num raio de 6,5 m.
- Normalmente quer um ponto de onde **continue vendo** o inimigo, com no máximo 60% do corpo exposto e pelo menos 30 pontos percentuais melhor que o atual. Vai até lá atirando.
- **Com menos de 35% da vida**, procura um ponto onde nenhum inimigo o veja e fica de 3 a 5 s.
- Quem estava sabotando ou reparando larga a tarefa para se cobrir e volta depois.

**Posições de espera** (`calcularEsperas`, calculadas no começo da partida para cada sala):
- São pontos encostados em parede ou móvel, a mais de 3 m de qualquer porta.
- Cada um escolhe um **leque de 100°** que cubra o máximo de portas e o spot da sala; o bot fica olhando para o meio desse leque. Nas salas de spot, as 6 melhores posições veem as duas portas e o spot.
- Uso:
  - **âncoras:** seguram uma posição na sala de um dos seus spots e trocam de sala a cada 40 s; só saem atrás de um inimigo visto a até 10 m;
  - **patrulhas:** em 45% das vezes param de 10 a 18 s numa posição de espera de uma sala qualquer;
  - **defensor que responde a um alerta:** ocupa uma espera na sala atacada, em vez de pisar no spot;
  - **atacantes:** dois sabotam (o bônus de equipe vai até 2) e o terceiro do esquadrão vigia as portas da sala.

**Escopeta:** com os números antigos, a escopeta das âncoras dava cerca de um quarto do dano por segundo do fuzil a 7 m, e quem segurava posição perdia os duelos. Passou para dano 110 (somado dos chumbos), cadência 0,8 s, precisão 0,9 e queda 0,035/m.

**Simulação depois da mudança** (200 partidas em duas faixas de sementes):

| | |
|---|---|
| Vitórias | atacantes 45–47% · defensores 53–55% |
| Duração média | 2:31 |
| Mortes por partida | atacantes 17 · defensores 18,6 |
| Idas para cobertura | 17 por partida |
| Velocidade | cerca de 0,16 s por partida no Node (antes 0,11 s) |

**Leituras:**
- Defensores em espera matam mais do que morrem: 45 abates contra 39 mortes em 30 partidas. **Antes de o leque cobrir as duas portas**, eram 9 contra 38, porque o bot ficava de costas para uma das entradas.
- A torreta do gerador quase não é mais destruída: 5 de 200, antes 90%. O rack ao lado a protege de uma das portas. O drone continua morrendo em 100% das partidas.
- **O equilíbrio é sensível às armas:** só a troca da escopeta moveu a vitória dos atacantes de 65% para 35%. Vale ajustar uma coisa por vez, com 200 partidas ou mais.

**Ainda falta:**
- agachar atrás de móveis baixos;
- atacantes checarem cantos ao entrar numa sala, e usarem granada ou flash para tirar alguém de uma posição de espera;
- posições de espera nos corredores e no anel, e não só nas salas.

## 13. Jogador humano (primeira versão)

**Como jogar:** abra `sabotagem.html` e aperte **J**. Escolha um papel:
- **atacantes:** Assalto ou Hackeador;
- **defensores:** Âncora ou Patrulha.

Você assume o lugar do bot daquele papel, e os outros nove continuam jogando. O Operador não está na lista porque o tablet ainda não existe.

| Tecla | Ação |
|---|---|
| WASD, Shift, Espaço | andar (6,5 m/s, o ritmo dos bots), correr com qualquer Shift (9,4 m/s; a visão abre um pouco), pular (no poço do bueiro, andar para dentro já desce; para subir, olhar para cima e segurar W) |
| mouse | mirar e atirar; botão direito mira pela alça |
| R, 1/2, Q | recarregar, trocar de arma, arma anterior |
| E (segurar) | hackear porta / arrombar cadeado (atacante); reparar spot sabotado (defensor) |
| E (no spot) | abre o minigame de sabotagem; Q sai |
| Esc | pausa (a partida para junto) |
| J | trocar de papel a qualquer momento (pausa e abre o menu; escolher começa uma partida nova) |

**Kits:**

| Papel | Armas |
|---|---|
| Assalto | M4 e USP |
| Hackeador | submetralhadora e Glock silenciada; hackeia na metade do tempo |
| Âncora | escopeta e Colt Python |
| Patrulha | M4 e USP |

As armas são as do Pátio 7. O tiro do jogador é um raio de verdade contra a hitbox dos personagens (seção 17), e acerto na cabeça vale ×1,8. A Glock silenciada é ouvida a 10 m, e não a 45 m como as outras.

**Minigames** (todos no teclado, para o mouse continuar preso ao jogo):

| Spot | Minigame | Etapas |
|---|---|---|
| Instalar vírus | digitar códigos de 4 letras | 4 |
| Desligar energia | repetir a sequência de disjuntores que acende (1–4), cada vez mais longa | 3 |
| Abrir cofre | apertar Espaço com o ponteiro na faixa verde, que encolhe | 3 |
| Sobrecarregar válvulas | sequência de 5 setas em WASD | 4 |

Cada etapa vale 1/etapas da sabotagem. Errar não tira progresso: bloqueia por meio segundo e troca a etapa. Levar um tiro fecha o minigame, mas o progresso fica no spot. Se um bot do seu time estiver sabotando o mesmo spot, cada etapa vale mais (metade do bônus de equipe).

**O que o jogador vê e o que não vê:**
- rótulos só dos aliados;
- as camadas de editor somem: grafo, nomes, reaparecimentos e os marcadores que mostrariam câmeras e posições de mina;
- o atacante não vê as minas, mas vê os lasers;
- os tiros dos bots têm som com direção.

**Regras que continuam no núcleo:** tempo de tranca, ruído, alertas, dano, armadilhas, morte, reaparecimento e vitória. Os bots enxergam, ouvem e atiram no jogador pelo mesmo sistema que usam entre si.

**Testes automáticos** (navegador sem janela, com passo fixo):
- a porta de metal segura o jogador e abre com E segurado em 4 s (Hackeador);
- o minigame do vírus sabota o spot em 21 teclas;
- o tiro mata um defensor;
- a morte mostra a contagem e o jogador volta no quartel com vida e munição cheias;
- a partida chega ao fim e mostra o resultado.

**Direção do dano.** Um arco vermelho em volta da mira aponta de onde veio cada golpe (bot, torreta, drone, mina ou o emissor do laser), relativo para onde se olha, e some em 1,5 s. Várias fontes aparecem juntas. A marca guarda a posição do instante do golpe: não persegue o atirador nem mostra a distância.

**Sons** (sintetizados em `audio.js`; quem decide o que tocar é `src/sab/avisos.js`):

| Som | Quem ouve | Alcance |
|---|---|---|
| Passos próprios | o jogador | — |
| Passos dos outros bots (aliados e inimigos) | todos | 18 m |
| Escada, explosão de mina | todos | o raio de ruído do núcleo (14 m e 60 m) |
| Hack / arrombamento em andamento | todos | o raio de ruído do núcleo (18 m e 40 m) |
| Sabotagem / reparo em andamento | todos | 14 m |
| Sirene de sabotagem (repete no máximo a cada 8 s por spot) | só defensores | mapa todo |
| Bipe de invasão (porta forçada, laser, mina) | só defensores | mapa todo |
| Spot sabotado ou reparado; fim de rodada | todos (tom muda se é bom ou ruim para o seu time) | mapa todo |

Os sons com lugar têm lado (estéreo) e volume pela distância; atrás de parede ou porta fechada ficam abafados. O estéreo não distingue frente de trás. **Vantagem só do jogador:** ele ouve passos e sabotagem ou reparo em andamento, abafados mas através de parede. Os bots não têm esses ruídos (o núcleo não os gera), então não reagem a eles.

Um golpe vindo de menos de 1 m (mina sob o pé) não cria arco, só o clarão. O registro de eventos, para quem joga, omite o que é do outro time (porta aberta, câmera avistou, Operador assumiu).

**Falta:** tablet do Operador, agachar e passos como ruído que os bots ouvem, e minimapa. Os modelos de personagem estão na seção 17.

## 14. Ritmo mais rápido (75% dos tempos)

Pedido depois das primeiras partidas jogadas: o jogo precisava ser mais dinâmico. Todos os tempos de espera caíram para cerca de 75% do que eram.

| | Antes | Agora |
|---|---|---|
| Reaparecer (atacante / defensor) | 8 s / 6 s | 6 s / 4,5 s |
| Sabotagem dos bots (vírus / energia / cofre / válvulas) | 12 / 10 / 14 / 10 s | 9 / 7,5 / 10,5 / 7,5 s |
| Etapas do minigame do jogador | 5 / 4 / 4 / 5 | 4 / 3 / 3 / 4 |
| Reparo | 15 s | 11 s (acompanha a sabotagem, para não desequilibrar) |

**Simulação** (200 partidas, duas faixas de sementes): atacantes 54%, defensores 46%, contra 46/54 antes. Rodada média de 2:20, antes 2:31. Os números continuam numa faixa equilibrada; se o ataque ficar forte demais jogando, o primeiro ajuste é o N de mortes (20 → 18). *(Na seção 15 o N foi para 17, por outro motivo: a mira nova deixa os tiroteios mais longos.)*

**Ainda pesa no ritmo:** o caminho da superfície até a base, de 15 a 42 s andando. Reaparecer mais rápido ajuda pouco se a volta continua longa. Se o jogo ainda parecer lento, o próximo passo é aproximar os pontos de reaparecimento dos atacantes (hoje a pelo menos 40 m da base).

## 15. Mira dos bots parecida com a de um humano

Relato depois de jogar: os bots estavam "apelões". A causa era o modelo antigo. Depois de 0,25 a 0,55 s de reação, o bot acertava com chance fixa por tiro, virava instantaneamente para qualquer direção e mantinha a mesma precisão do primeiro ao último tiro. Nenhum humano faz isso.

**O que mudou** (tudo em `REGRAS.mira` e `REGRAS.habilidade`, aplicado em `Partida.#combate`/`#atirar`):

| Mecanismo | Como funciona |
|---|---|
| Virar leva tempo | O bot gira no máximo `giro` graus por segundo e só atira com a mira a até 7° do alvo. Quem é pego pelas costas tem vantagem real. |
| A mira assenta | Ao trocar de alvo, a precisão começa em `inicio` (30 a 55%) e sobe até 100% em `assentar` segundos. O primeiro tiro raramente é o melhor. |
| Distância pesa mais | A queda por metro do fuzil foi de 0,006 para 0,015, a da submetralhadora de 0,012 para 0,022 e a da pistola de 0,01 para 0,02. A escopeta tem alcance de 16 m e começa com pelo menos 85% de precisão (`inicioMin`), por ser uma arma de mirar pouco. |
| Rajadas e recuo | Cada tiro acumula um "spray" (fuzil 0,09, submetralhadora 0,06, pistola 0,14), que tira até 70% da precisão e se recupera a 0,9 por segundo. O bot solta o gatilho quando o spray passa do limite para a distância (perto 0,45, médio 0,27, longe 0,15) e volta a atirar quando a mira estabiliza. |
| Alvo que se move de lado | A penalidade é proporcional à velocidade *angular* (velocidade lateral ÷ distância). Correr de lado perto do bot ajuda muito, e longe ajuda pouco, como para um humano. Andar em linha reta para o bot ajuda pouco (×0,92). |
| Susto | Por 0,35 s depois de levar um tiro, a precisão cai para 55%. Quem toma o primeiro tiro reage pior. |
| Atirar andando | ×0,6 (como antes). |

**Dificuldade** (escolhida no menu J com F, N ou D, guardada no navegador). Ela vale **só para os tiros de bots contra o jogador humano**. Bot contra bot usa sempre a linha "base", para o equilíbrio das simulações não depender da escolha.

| | Reação | Giro | Assentar | Início | Precisão |
|---|---|---|---|---|---|
| Fácil | 0,45–0,9 s | 140°/s | 1,6 s | 30% | ×0,7 |
| Normal (padrão) | 0,32–0,65 s | 200°/s | 1,2 s | 40% | ×0,85 |
| Difícil | 0,22–0,45 s | 300°/s | 0,75 s | 55% | ×1 |
| base (bot × bot) | 0,25–0,55 s | 260°/s | 0,9 s | 50% | ×1 |

**Tempo médio para um patrulha (fuzil) matar o jogador**, contado desde que o bot o viu (300 duelos por linha):

| | 8 m parado | 8 m correndo de lado | 8 m, visto a 50° | 25 m parado | 25 m correndo de lado |
|---|---|---|---|---|---|
| Fácil | 2,1 s | 2,8 s | 2,3 s | 2,8 s | 4,6 s |
| Normal | 1,6 s | 2,1 s | 1,7 s | 2,2 s | 3,3 s |
| Difícil | 1,2 s | 1,6 s | 1,3 s | 1,6 s | 2,2 s |

**Efeito no equilíbrio:** com N = 20, os atacantes passaram de 54% para 67% das vitórias. Não foi a escopeta (o `inicioMin` não mudou nada). Tiroteios mais longos significam **menos mortes por minuto**, e os defensores dependem justamente das mortes para ganhar. O N caiu para **17**. Resultado com 200 partidas: atacantes 49% e defensores 51%, com rodada média de 2:14. A simulação ficou mais lenta (cerca de 0,4 s por partida, antes 0,2 s), por causa das contas de mira a cada passo.

## 16. Sabotagem rápida

Pedido seguinte: "o tempo para sabotagem ainda está alto". Medindo os minigames com um jogador simulado (tempo de leitura, tempo por tecla e taxa de erro de um jogador médio), o problema era maior para o humano que para os bots. Só *assistir* às três sequências de Desligar energia (3, 4 e 5 luzes a 0,6 s cada) já levava 7 s, e Instalar vírus pedia 16 letras.

| | Antes | Agora |
|---|---|---|
| Bots (vírus / energia / cofre / válvulas) | 9 / 7,5 / 10,5 / 7,5 s | 5 / 5 / 5,5 / 5 s |
| Vírus | 4 códigos de 4 letras | 2 códigos |
| Energia | 3 sequências (3, 4, 5 luzes), 0,6 s por luz | 2 sequências de 3, 0,45 s por luz |
| Cofre | 3 acertos | 3 acertos (já era rápido) |
| Válvulas | 4 sequências de 5 setas | 2 sequências |
| Jogador médio simulado | — | 3,9 / 5,7 / 3,9 / 4,0 s (ágil: 2,4 / 5,2 / 2,7 / 2,7 s) |

**Equilíbrio:** com N = 17 e as sabotagens rápidas, os atacantes venciam 69 a 77%. Opções medidas em 300 partidas:

| Variante | Atacantes | Rodada |
|---|---|---|
| só N = 14 | 59% | 1:44 |
| só N = 13 | 52% | 1:40 |
| reparo 6 s, 2 por spot (N 17) | 55% | 2:06 |
| **N = 16, reparo 6 s, 2 por spot** | **50%** | **2:01** |

Escolhemos a última. Baixar só o N equilibrava, mas encurtava a rodada e fazia as mortes decidirem tudo. Com dois reparos por spot, a disputa fica num **cabo de guerra**: o atacante sabota rápido, o defensor corre para consertar e o spot pode cair de novo. Conferência com 400 partidas em duas faixas de sementes: atacantes 46% e 53%, rodada média de 2:02, 5,7 sabotagens e 3,3 reparos por partida.

## 17. Personagens

`src/sab/personagem.js` substitui as cápsulas por um humanoide low-poly montado em código (sem modelos nem clipes): caixas com cor por vértice, um grão de textura sem filtro e sombreamento plano. A geometria é compartilhada entre agentes de mesmo time e papel; cada agente tem só o seu material (pisca na proteção) e cerca de 17 chamadas de desenho.

| Time | Roupa | Destaque (colete, braçadeira, cobertura da cabeça) |
|---|---|---|
| Atacantes | marrom | laranja |
| Defensores | azul-marinho | azul |

| Papel | O que o diferencia |
|---|---|
| Assalto | capacete e bolsos no colete; fuzil |
| Hackeador | capuz, óculos verdes, mochila com antena; submetralhadora |
| Operador | boné com fone, tela no peito; pistola |
| Âncora | capacete fechado, ombreiras, membros mais grossos; escopeta |
| Patrulha | boina, lenço e bandoleira; fuzil |

**Animação** (procedural, no relógio da partida, interpolada entre os passos de 0,1 s):
- o ciclo das pernas avança pela distância andada, do andar à corrida, com passo para o lado e para trás;
- cinemática inversa de dois ossos nos joelhos e cotovelos; cada pé assenta no piso debaixo dele (rampas);
- arma abaixada, em porte na corrida ou erguida na mira (com inclinação vertical), coice e clarão a cada tiro;
- morte: queda em 0,65 s para o lado que estiver livre de parede; o corpo fica até o reaparecimento;
- abrir porta, sabotar e reparar: ajoelhado, arma nas costas; no tablet, em pé com o aparelho.

**Pose nova** (agachar, rastejar): entra em `POSTURAS` e o núcleo pede por `a.postura`. Rastejar também vai precisar deitar o tronco e de uma hitbox horizontal.

**Hitbox do tiro do jogador** (sai da pose desenhada): cápsula de raio 0,26 nas pernas, outra de 0,31 no tronco e esfera de 0,18 na cabeça. Antes era uma cápsula única de raio 0,42 e 1,8 m, com "cabeça" sendo tudo acima de 1,45 m: **acertar ficou mais exigente**, sobretudo na cabeça. Quem está ajoelhado agora é um alvo mais baixo para o jogador. O combate entre bots não usa essa hitbox, então o equilíbrio medido pela simulação não muda.

## 18. Atacantes recuam com pouca vida

**Regras** (`REGRAS.recuo`, com `ativo` para ligar e desligar em testes A/B):

| Chave | Valor | Significado |
| --- | --- | --- |
| `ativo` | true | liga recuo e regeneração |
| `vida` | 0,4 | abaixo desta fração da vida máxima, o atacante em combate recua (o defensor continua com `cobertura.vidaFugir` 0,35) |
| `maxDur` | 12 s | teto do recuo |
| `trilha` | 10 | quantos nós o atacante lembra de ter pisado |
| `passosAtras` | [2, 5] | recua até o primeiro nó, entre 2 e 5 passos atrás, que as ameaças não vejam |
| `regen`, `regenAtraso`, `regenTaxa`, `regenAte` | true, 6 s, 6 HP/s, 70% | regeneração (só atacantes): depois de 6 s sem dano e sem alvo |
| `terminarSabotagem` | 0,8 | sabotando com progresso ≥ 0,8: não recua |

**Comportamento:** `#chegou` anota a trilha; o gatilho é um **evento** de `dano()` (ver abaixo) e `recuar` (bots.js) escolhe o nó, solta a ação e a posição de espera e vai até lá, **atirando enquanto anda** (`#mover` deixa andar com alvo se `a.recuando`). Sem trilha ou sem nó escondido, usa `buscarCobertura(..., 'esconder')`; sem isso, o plano C só aceita um nó da trilha **mais longe de todas as ameaças** do que a posição atual (senão fica e briga, sem recuar). Nunca recua para a superfície pela escada. O recuo acaba com a vida em 70%, com 12 s, ou sem inimigo conhecido há 4 s (conhecimento do time) e com aliado a menos de 12 m. A meia-volta herda o tipo e a velocidade do trecho (no duto continua rastejando). `a.recuando`, `a.trilha`, `a.ultimoDano`, `a.querRecuar` e `a.ferido` zeram em `#reaparecer`.

**Infraestrutura de medição criada junto:**
- `npm test` (`node --test`, em `tests/`): determinismo, travamentos, mapa, esperas de sala (`tests/esperas-salas.ref.json`, gerado por `scripts/gerar-ref-esperas.mjs` antes de mexer nas esperas) e o recuo;
- `npm run simular -- N --regra=caminho=valor` (repetível) e `--json`;
- **tabela de duelos** em `stats.duelos`: quem abateu quem, por estado (espera, entrando, sabotando, recuando, andando…).

**Linha de base (antes do recuo):** 400 partidas, semente 1: atacantes 53% (mortes 12,5 × 14,7, duração 1:59, 196 ms por partida); semente 1001: 43% (13,5 × 14,8, 2:04). A diferença de 10 pontos entre as duas faixas é só amostra.

**Gatilho e meia-volta (2ª versão, após revisão):** a primeira versão só recuava dentro de `taticaCombate`, depois de `proxCobertura` (~1,2 s) e exigindo `a.alvo`; e `p.ir()` calculava o caminho a partir do nó *à frente*, então 70% dos recuos começavam andando em direção ao inimigo. Agora: `dano()` marca `querRecuar` quando o atacante cruza o limite (evento único) e `atualizarBots` chama `recuar` na hora (ameaças = o que ele vê, ou a posição do autor do tiro); as reavaliações seguem o ritmo de `proxCobertura`. O núcleo ganhou `voltarAoNo`/`voltar`: trocam o trecho em andamento por um trecho reto até o nó de onde veio e calculam o caminho dali. A exceção de sabotagem (≥ 0,8) lembra a ação por `ultimaSab` (4 s), porque o 1º tiro já cancela a ação; na prática vira "fica parado no spot e briga" (com alvo a sabotagem não progride) e volta a sabotar quando o combate acaba. A tabela de duelos agora guarda o estado do alvo *antes* de `dano()` cancelar a ação (antes nunca aparecia `*>sabotando`).

**Métrica do 1d (trocada após revisão):** a meta antiga, "50% dos recuos terminam com o atacante vivo", foi **abandonada**: o recuo se repete (14 por partida, o ferido sai por calmaria, volta e apanha de novo) e o episódio deixa de ser a unidade certa; sem regeneração a "sobrevivência" subia para 54% enquanto os atacantes morriam 7% mais. Agora: `stats.feridos` conta cada atacante que cruza `recuo.vida` (com `ativo` ligado ou desligado) e `stats.feridosSalvos` conta os que chegam a `regenAte` ou vivem 15 s depois. Critério: fração de salvos com recuo **maior** que sem, e queda de ≥ 5% nas mortes de atacante.

**Medição A/B (`recuo.ativo` true × false), versão final:**

| Amostra | Vitória atk (com × sem) | Mortes de atacante (com × sem) | Mortes de defensor (com × sem) | Feridos salvos (com × sem) |
| --- | --- | --- | --- | --- |
| 400, semente 1 | 60,0% × 52,5% | 11,90 × 12,50 (−4,8%) | 17,07 × 14,74 | 31,9% × 10,9% |
| 400, semente 1001 | 65,3% × 43,3% | 11,72 × 13,46 (−12,9%) | 16,57 × 14,78 | 32,7% × 11,0% |
| 2000, semente 5001 | 64,5% × 50,2% | 11,71 × 12,79 (−8,4%) | 16,92 × 14,63 | 32,6% × 10,8% |

Cerca de 11 a 14 feridos por partida. Primeira versão (gatilho tardio, avançando), 2000 partidas: vitória 55,0% × 50,2%, mortes de atacante 12,39 × 12,79, sobrevivência por recuo 35%.

**Leitura:**
- Passa: a fração de feridos salvos triplica (≈ 11% → 32%) e as mortes de atacante caem 8,4% (2000 partidas; na faixa de 400, semente 1, 4,8%, no limite).
- **Causa de ser o gatilho e a meia-volta** que importaram: a primeira versão salvava pouco porque decidia tarde (atraso mediano 0,7 s) e começava andando para o inimigo (70% dos casos). Mudar `vida` para 0,5 ou 0,3 não ajudou (46% e 41% de sobrevivência por recuo, 400 partidas).
- **O ganho vem da regeneração, não da fuga.** Com `regen=false` (semente 1, 400): vitória dos atacantes 44,8%, mortes de atacante **13,42 contra 12,50** sem recuo (+7%) e a partida passa de ~120 s para 151 s. `regenTaxa` 3: 61%. `regenAte` e `regenAtraso` não tiveram efeito. Candidato para o Item 3: regeneração **só durante o recuo** (vitória dos atacantes 57,75% numa medição).
- **Pendência formal (G5):** com o recuo os atacantes vencem **60–65%** (meta 45–55%): 60,0% e 65,3% nas faixas de 400 e 64,5% nas 2000. O N **não** foi recalibrado; fica para o Item 3. **Cada item seguinte deve informar a vitória dos atacantes nas duas faixas de sementes** (1 e 1001).
- Custo: 262 ms por partida (100 partidas, execução isolada) contra 243 ms com o recuo desligado e ~196 ms na linha de base.

## 19. Agachar e passos como ruído

**Regras** (`REGRAS.passos`, `postura`, `agachar`, `custoRuido`; `passos.ativo=false` desliga tudo para o A/B):

| Chave | Valor | Significado |
| --- | --- | --- |
| `passos.passada` | 2,3 m | cada passada andada gera um ruído `tipo:'passo'` |
| `passos.raio` | em pé 14, agachado 4, rastejando 0, correndo 22 | raio de audição; correndo só vale para o humano |
| `passos.paredeFator` | 0,5 | ouvinte além de `raio × 0,5` precisa de linha de visão (portas fechadas contam) |
| `passos.pistaIdade`, `olharDur`, `olharDist` | 2 s, 2 s, 15 m | âncora em espera ouve pista `'passos'` recente e vira o olhar |
| `postura.agachado.vel` | 0,55 | agachado leva 1,8× o tempo |
| `agachar.distSpot` / `semContato` / `distContato` | **10 m** (plano: 20) / 3 s / 15 m | atacante na base agacha perto do spot-alvo, sem alvo e sem inimigo conhecido por perto |
| `custoRuido` | desligado (6 s escada e cadeado) | 2e: rota silenciosa preferida; ver abaixo |

**Núcleo:** `a.postura` ('em_pe' | 'agachado' | 'rastejando'), `a.andado`, `a.correndo`, `posturaDe`/`raioPasso`; no duto a postura é sempre rastejando (para o humano, pela área). A pista `'passos'` é **uma por emissor** (a nova substitui a anterior). `stats.detectado[entrada]`, `stats.passosOuvidos` e `stats.viradas` medem o efeito. `moverHumano(a, x, y, z, yaw, movendo, { postura, correndo })` tem 3º argumento opcional. Campos novos zerados em `#reaparecer`.

**Bots:** `posturaBot` (agachar) e `ouvirPassos` (âncora em espera vira o olhar por 2 s; `segurar` respeita `a.ouvindo`).

**Humano (GUI, não testada em navegador):** Ctrl (segurar; ou C, porque Ctrl+W fecha a aba fora da tela cheia) agacha: `Player.eyeOffset` -0,55 m (padrão 0: o Pátio 7 não muda), velocidade × 0,55, sem correr; `avisos.js` toca o passo dos outros a partir dos ruídos do núcleo (`r.raio`; o contador por desenho só roda com `passos.ativo=false`). O desenho usa a pose agachada para 'agachado' e 'rastejando'. Ctrl+W e similares são atalhos do navegador; o código só lê a tecla.

**Ressalva da revisão:** o item **não favorece a defesa por tática**: o ruído dos passos quase não muda a vitória (+1,25/+0,7 pontos, ruído amostral); a queda vem do agachar dos bots, que os deixa mais lentos (com `distSpot` 10: −6,75 na semente 1 e −14,7 na 1001 contra `distSpot=0`). **G5 segue pendência formal**; `distSpot` 10 é provisório. Item 3: resolver o G5 por N/regeneração e rever o agachar (só com ameaça provável; não pode baixar a vitória do ataque em relação a `distSpot=0`).

**Medição** (vitória dos atacantes, com × sem passos): 400 sem. 1: 54,5% × 60,0%; 400 sem. 1001: 51,3% × 65,3%; 2000 sem. 5001: 52,4% × 64,6%. Mortes de atacante +0,9 a +1,1 por partida; duração ~146 s contra ~132 s. Com `distSpot` 20 (plano) caía a 36%: **o custo de velocidade do agachar pesa, o ruído quase não** (só passos: 61,3%; agachar sem custo: 68,3%). Tempo: ~300 ms por partida contra ~261 ms (1,15×).

**2e (rota silenciosa):** uso do duto 18,8% das entradas com passos contra 18,6% sem; `detectado` (2000): bueiro 82%, portão 88%, porta oeste 93%, duto 86%. `stats.detCausa`/`detSoma` registram causa, distância ao spot e tempo da 1ª detecção por entrada. A métrica satura (câmeras e patrulhas denunciam quase todos) e **o duto não tem a menor taxa**: critério não atendido. `custoRuido` ligado (6 s) leva o duto a 25,6% das entradas, mas baixa a vitória dos atacantes em ~3,5 a 4 pontos: deixado desligado.

**Em aberto:** o humano defensor ouve passos pelos ruídos do núcleo, mas não há som diferente para agachado; o corpo agachado não diminui a exposição (`exposicaoEm`/`#ve` seguem com a altura em pé; opcional 9 do plano, não feito); o atacante humano na superfície também faz ruído de passos (só ouvido por defensores na base, pelo raio 3D).

## 20. Placar (Tab)

Segurar **Tab** mostra o placar; soltar (ou perder o foco/o mouse preso) o esconde. Funciona jogando e assistindo bots. Com o menu de papéis aberto, é ignorado. Ao fim da partida continua disponível como resumo (o banner de vitória fica no HUD).

- **Núcleo:** `a.abates` (só inimigo, com autor agente; torreta, drone, armadilha e laser não pontuam, e fogo amigo nem chega a `dano()`) e `a.mortesProprias` (toda morte, inclusive armadilha) por agente, da partida inteira; `#reaparecer` não os zera. **Assistências** (`a.assistencias`, partida inteira): ao morrer um agente por abate de inimigo (agente), cada agente do time do autor, diferente dele, com dano acumulado ao morto ≥ `R.placar.minAssist` (25), com o último golpe há no máximo `R.placar.janelaAssist` (8 s) (janela deslizante por autor: lacuna maior que 8 s entre dois golpes do mesmo autor reinicia a soma), ganha +1 (máx. 1 por morte); registro `danoDe` por agente-autor zerado ao morrer e em `#reaparecer`; objetos, armadilhas e fogo amigo não contam, e abate por objeto/armadilha não gera assistência. Não há placar de rodadas (uma `Partida` é uma rodada).
- **Dados:** `src/sab/placar.js`, `montarPlacar(p, humanoId)` (puro, testável) e `htmlPlacar(dados)`. Colunas: nome (A1..A5, D1..D5), marcador "você", papel, abates, assistências (Assist.), mortes, estado. Linhas ordenadas por abates ↓, assistências ↓, mortes ↑, id. Totais por time; cabeçalho: tempo restante, spots sabotados/total, sabotagens, reparos, baixas de atacantes/N.
- **Visibilidade:** jogando, vida e tempo para voltar só do seu time; o inimigo mostra vivo/morto. Assistindo, tudo.
- **GUI:** `#placarTab` em `public/sabotagem.html`; `main.js` ouve keydown/keyup de Tab (com `preventDefault`), blur e `pointerlockchange`, e só gera o HTML enquanto visível (a cada 150 ms). Não testada em navegador. O Pátio 7 não foi alterado.
- **Testes:** `tests/placar.test.mjs`.

## 21. Esperas em corredores e anel (item 5)

**Regras** (`REGRAS.espera`; `corredores=false` desliga tudo para o A/B):

| Chave | Valor | Significado |
| --- | --- | --- |
| `corredores` | true | liga esperas em corredores, uso pela patrulha e emboscada |
| `corredorMin` | 10 m | só corredores com comprimento >= isto (espN/W/E e os quatro lados do anel) |
| `porCorredor` / `porAnel` | 2 / 3 | máximo de esperas por área |
| `folgaPortaSala` / `folgaPortaCorredor` | 3 m / 1 m | distância mínima de portais que levam a sala/porta, e de portais corredor-corredor |
| `separacao`, `dIdeal` | 4 m, 9 m | separação entre esperas da mesma área; distância média ideal aos portais vigiados (sala: 2,5 m e 7 m, como antes) |
| `chanceCorredor` | 0,4 | patrulha que vai parar sorteia corredor/anel com esta chance, senão sala |
| `emboscadaAtiva`, `emboscada` | true, 12 s | patrulha livre com pista de porta hackeada/cadeado (nasce na rampa de fora) segura uma espera de corredor |
| `emboscadaPassos` | false | religa o gatilho 'passos' (A/B): retirado porque o time já conhecia o inimigo em 92,5% dos casos |
| `emboscadaDist`, `emboscadaPortal`, `emboscadaIdade` | 15 m, 8 m, 4 s | espera a < 15 m da pista, cuja `vigia` tem portal a < 8 m dela; pista de até 4 s |

**Núcleo:** `calcularEsperas(mapa, dados, R.espera)` com cache em `WeakMap` por mapa (+ parâmetros) e `esperasDaArea(...)` com o miolo; cada espera tem `tipo:'sala'|'corredor'`. Alvos de visão dos corredores: portais da área e das áreas de corredor vizinhas (1 salto). Esperas de sala idênticas às de antes (teste 5a, `tests/esperas-salas.ref.json`). Total: 18 esperas de corredor (2 em espN/W/E, 3 em cada lado do anel). `a.emboscada` zerado em `#reaparecer`; `stats.emboscadas` e `stats.emboscadasPor[motivo]`.

**Bots:** `emboscada(p,a)` e `chavesDeEspera(p,tipo)` (ordem fixa) em `bots.js`. Âncora, `responder` e o vigia atacante só usam esperas de sala (`responder`/`reparar` cancelam a emboscada e soltam a espera de corredor). Sem teste de área da pista: decidem só as distâncias. Cache de esperas congelado (`Object.freeze`). O sorteio extra de tipo só ocorre com `corredores` ligado (desligado repete a sequência anterior).

**Medição** (vitória dos atacantes, sem × com; gatilho só de porta/cadeado): 400 sem. 1: 54,5% × 51,25%; 400 sem. 1001: 51,25% × 56,25%; 2000 sem. 5001: 52,35% × 54,15%. Mortes atk 12,8 × 12,5–12,6; def 18,4 × 18,2–18,6; duração ~145 s × ~143–146 s; ~2,1 emboscadas/partida (cadeado 332 + hack 517 em 400 partidas, sem. 1); duelos `espera-corredor>recuando` 0,17–0,20/partida. A 1ª versão media 5,9 emboscadas/partida, **100% de passos** (o filtro de área descartava as de porta, que nascem na rampa) e foi corrigida na revisão. **O item é neutro (no máximo levemente pró-ataque) no bot × bot**: ferir sem matar não vale com a regeneração (o ferido recua e regenera até 70%); morrer menos não entra na condição de vitória; na versão 1 (gatilho por passos) a emboscada trocava caça por espera (patrulha andando 44,7% → 31,2%; 12,8% em emboscada; 92,5% com inimigo já conhecido: números da versão 1, não remedidos). Mortes no corredor (revisor, 400 partidas): abates de quem espera no corredor 0,25 (sem. 1) e 0,26 (sem. 1001) por partida; mortes 0,51 e 0,49 (`andando`+`entrando`+`recuando` `>espera-corredor`): perde os duelos ~2 para 1 (dado para os itens 4 e 3). Tempo (G4, medida do revisor, 100 partidas uma por vez): com o item 367/364 ms, sem 336/364 ms: 1,0–1,09× (máquina carregada, igual nos dois braços). **G5 segue pendência formal.**

**Em aberto:** a emboscada não ajuda a defesa de modo mensurável; rever no item 3 junto com N/regeneração; as esperas de corredor não são usadas pela âncora nem pelo `responder` (decisão do plano).
