# Fazendo um jogo tático com bots: o raciocínio por trás

Este é um diário em forma de tutorial. Ele conta **por que** cada parte do Blackout (o modo Sabotagem) foi construída do jeito que foi: as decisões de modelagem, as alternativas descartadas e os erros que as medições pegaram. O *quê* (regras, números, mapa) está em [DESIGN.md](DESIGN.md); aqui fica o *porquê*.

Cada capítulo corresponde a uma etapa real do projeto, na ordem em que aconteceu. Ele vai crescendo conforme o jogo avança.

---

## Capítulo 0 — Antes do código: decidir o que é o jogo

A tentação é abrir o editor e começar pelo que é visível: personagem, arma, mapa bonito. Num jogo de regras (time contra time, objetivos, condições de vitória), isso costuma dar errado. Você constrói muita coisa e só depois descobre que a regra central não fecha.

**O que fizemos primeiro:** uma lista de perguntas com respostas curtas.
- Quantos por time?
- Como cada lado vence?
- O que acontece quando alguém morre?
- Onde se reaparece?
- Como se entra na base?
- O que os defensores têm além de armas?

Cada resposta virou uma linha numa tabela de regras (DESIGN.md, seção 2). Algumas ideias foram propostas e **recusadas**, como reforços limitados e fase de preparação. Elas ficaram registradas mesmo assim, porque uma ideia recusada que ninguém anotou volta a ser discutida.

**A decisão mais importante: bots contra bots primeiro.** Parece um desvio ("eu quero jogar, não assistir"), mas é o caminho mais curto para um jogo equilibrado:
- Bots jogam milhares de partidas por minuto, e um humano joga uma a cada cinco minutos.
- Toda regra pode ser medida. O tempo da rodada é curto demais? O N de mortes decide tudo? Uma entrada é dominante?
- Quando o humano entrar, ele substitui um bot. A partida já funciona sem ele.

> **Lição:** escreva as regras antes do código e decida cedo como você vai *medir* se elas funcionam.

---

## Capítulo 1 — Separar a lógica da imagem

A primeira decisão de arquitetura, tomada antes de qualquer linha da partida:

> **Tudo que é regra fica em JavaScript puro, sem three.js. O 3D só lê o estado e desenha.**

```
src/sab/
  mapa-dados.js   ← só dados (o que existe no mundo)
  mapa.js         ← transforma dados em geometria + navegação + consultas (puro)
  regras.js       ← todos os números (puro)
  partida.js      ← o núcleo: estado e regras (puro)
  bots.js         ← decisões dos bots (puro)
  navegacao.js    ← A* (puro)
  greybox.js      ← desenha o mapa (three.js)
  visual-partida.js ← desenha a partida (three.js)
  main.js         ← junta tudo no navegador
scripts/
  simular.mjs     ← roda partidas no Node, sem janela
```

**Por quê:**
1. **O mesmo código roda no navegador e no Node.** No Node, sem placa de vídeo nem `requestAnimationFrame`, uma partida de 5 minutos leva cerca de 0,15 s. É isso que torna possível simular 200 partidas em meio minuto.
2. **Testabilidade.** Um bug de regra aparece no simulador sem abrir o navegador.
3. **Rede, no futuro.** Um servidor de partida em Node vai usar exatamente o mesmo `partida.js`. Se a regra estivesse misturada com o desenho, isso exigiria uma reescrita.

**Como o desenho conversa com a lógica:** o visual nunca altera o estado. Ele recebe a `Partida` e, a cada quadro, lê posições, vida e estado dos spots. A lógica não sabe que o visual existe.

---

## Capítulo 2 — O mapa como dados

### Por que não modelar o mapa num editor 3D?

Para um protótipo tático, o mapa vai mudar dezenas de vezes: mover uma entrada, alargar um corredor, trocar um spot de sala. Se ele for um arquivo `.glb`, cada mudança exige abrir um editor e reexportar, e o jogo não "entende" o mapa: não sabe onde ficam as salas, as portas e os caminhos.

**A escolha:** o mapa é uma lista de retângulos com significado.

```js
{ id: 'servidores', nome: 'Sala dos servidores', tipo: 'sala', x0: -21, z0: -21, x1: -9, z1: -9, piso: F, teto: -4 },
{ id: 'portaW', tipo: 'porta', x0: -30, z0: -5, x1: -27, z1: -3, piso: F, teto: -5, tranca: 'hack' },
```

Desses dados saem a geometria, o colisor, o grafo de navegação, as métricas e as consultas de visão. Mudar uma sala é mudar quatro números.

### O modelo de colunas

Como transformar retângulos em paredes, piso e teto sem calcular interseções?

O mundo é dividido em **colunas de 1 m × 1 m**. Cada área "abre" um intervalo vertical `[piso, teto]` nas colunas que cobre. A superfície abre `[0, 4]` em todo lugar. Intervalos que se tocam se fundem, e é assim que uma rampa ou um poço "fura" o chão sem nenhum código especial. Tudo fora dos intervalos é rocha.

A partir disso:
- **paredes** surgem onde uma coluna está aberta e a vizinha não, na mesma altura;
- **pisos e tetos** são as bordas dos intervalos, juntadas em retângulos grandes por um algoritmo guloso (menos polígonos).

A alternativa seria CSG (operações booleanas de malhas): mais geral, porém muito mais complexa e frágil. Como a base é feita de salas retangulares, a grade resolve com uma fração do código.

> **Lição:** escolha a representação mais simples que cubra o caso real. Generalizar depois é possível; simplificar uma coisa geral demais quase nunca acontece.

### Validação automática

`npm run mapa` constrói o mapa e reclama de:
- áreas sobrepostas;
- partes desconectadas;
- entradas bloqueadas;
- sólidos em cima de buracos;
- móveis cortando caminhos.

Como o mapa é dado, dá para **testá-lo como se testa código**. Isso já pegou vários erros meus antes de qualquer bot andar.

---

## Capítulo 3 — Navegação: um grafo, não uma malha

Bots precisam achar caminhos. As opções:

| Opção | Prós | Contras |
|---|---|---|
| Navmesh (malha de polígonos andáveis) | padrão da indústria, preciso | difícil de gerar sem ferramenta, pesado para o protótipo |
| Grade (A* em células de 1 m) | simples | 40 mil células na superfície, caminhos em zigue-zague |
| **Grafo de pontos** | leve, fácil de depurar, rápido | menos preciso: o bot anda entre nós |

Escolhemos o **grafo**, porque o mapa já tem estrutura: salas, portas, corredores.
- Um **portal** (nó) fica no meio de cada passagem entre duas áreas.
- Áreas compridas ganham **nós internos** a cada cerca de 8 m.
- Dentro de uma área retangular (convexa), **todos os nós se ligam entre si**. Num retângulo, a linha reta entre dois pontos internos nunca sai dele. Esse é o truque que dispensa testar colisão nas arestas.
- Na superfície, uma grade de nós a cada 8 m, com teste de segmento contra os sólidos.

**Custo em segundos, não em metros.** Cada aresta guarda quanto tempo leva para ser percorrida:
- andar: distância ÷ 5,2 m/s;
- escada: 4 s;
- duto: mais lento (rastejar).

Um custo em tempo deixa trancas, escadas e dutos na mesma moeda. A porta trancada vira "+8 s se você for atacante":

```js
custoPara(a) {
  return (e) => {
    let c = e.custo;
    if (a.time === 'atk' && e.tranca && !this.portas[e.area]?.aberta) c += tranca[e.tranca];
    ...
  };
}
```

O A* recebe uma **função de custo por quem anda**. O mesmo grafo serve para atacante (que paga a tranca), defensor (que passa livre) e drone (que voa). Também é assim que cada atacante ganha um "viés" aleatório por entrada a cada vida, o que espalha o uso das quatro entradas sem nenhuma regra extra.

> **Lição:** dados neutros (o grafo) com políticas plugáveis (a função de custo) evitam um grafo diferente para cada tipo de agente.

---

## Capítulo 4 — Perguntas que o mundo precisa responder

Bots não "veem" a imagem; eles fazem perguntas ao mapa. Definimos quatro:

| Consulta | Pergunta | Usada para |
|---|---|---|
| `aberto(x, y, z)` | este ponto é ar? | base de todas as outras |
| `visao(A, B)` | A enxerga B? | percepção, tiro, cobertura |
| `andavel(x, y, z)` | cabe um corpo em pé aqui? | pontos de cobertura e espera |
| `linhaLivre(A, B)` | dá para andar em linha reta? | sair do grafo |

`visao` é a mais simples possível: **amostrar a linha a cada 0,35 m** e perguntar `aberto` em cada ponto. Não é exata (uma parede mais fina que 0,35 m poderia ser atravessada), mas nossas paredes têm no mínimo 1 m.

**Otimização só quando medida.** A primeira versão de `aberto` percorria todos os sólidos do mapa a cada chamada. Isso só virou problema quando a busca de cobertura passou a fazer milhares de consultas por segundo. Aí indexamos as caixas por coluna (um `Map` de coluna → caixas que a tocam). Antes disso seria otimização no escuro.

A otimização revelou um **bug antigo**: um ponto no subterrâneo, embaixo de um galpão da superfície, contava como "fechado", porque o teste do sólido só olhava `y < altura`, sem `y > 0`. O código antigo funcionava por sorte: nenhum túnel passava sob um galpão.

---

## Capítulo 5 — O núcleo da partida: um relógio fixo

### Passo fixo de 0,1 s

A partida avança em **passos fixos**, nunca pelo tempo do quadro de vídeo:

```js
passo() {
  this.t += 0.1;
  reaparecer quem já pode
  percepção (a cada 2 passos)
  bots decidem
  cada agente: combate → ação → movimento
  armadilhas, spots, limpeza, vitória
}
```

**Por quê:**
- **Determinismo.** Com a mesma semente, a mesma partida acontece de novo, idêntica. Um bug visto na partida "semente 7" pode ser reproduzido mil vezes.
- **Independência do FPS.** No navegador lento do teste automático (swiftshader, 10 FPS), a lógica roda igual à de uma máquina rápida. No visualizador, um acumulador executa quantos passos couberem no tempo real (×1, ×4, ×8).
- **A ordem é explícita.** Quem atira antes de quem se mover fica escrito no código, e não depende de qual callback chegou primeiro.

A aleatoriedade vem de um **gerador com semente** (`mulberry32`), e nunca de `Math.random()` no núcleo.

### Estado plano e legível

Agentes são objetos simples, com campos nomeados em português:

```js
{ id, nome, time, papel, hp, vivo, x, y, z, yaw, no, seg, caminho, acao, alvo, visiveis, ... }
```

Não há sistema de componentes nem herança. Para um protótipo com 10 agentes, objetos simples são mais fáceis de ler no depurador e no registro. Se o jogo crescer para centenas de entidades, a hora de reorganizar é essa.

### O que o bot sabe ≠ o que é verdade

Um erro clássico de IA de jogo é o bot "trapacear": saber onde o inimigo está porque o código tem acesso a tudo. Separamos:
- **verdade:** `agentes[i].x`;
- **conhecimento do time:** `inimigos.def` guarda a última posição *vista*, com o horário. Expira em 10 s;
- **pistas:** posições aproximadas de ruídos (tiro, hack, escada) e alertas (sabotagem, laser).

Os bots só decidem com base no conhecimento e nas pistas. Com isso, o duto silencioso, o hack barulhento e a câmera que "marca" atacantes passam a ter efeito de verdade na partida.

### Combate probabilístico, não balístico

Não simulamos projéteis. A cada tiro:

```
chance = precisão × (1 − queda × distância) × (0,8 se o alvo anda) × (0,6 se o atirador anda) × exposição
```

**Por quê:** a balística exige mira, e a mira dos bots seria outra fonte de erro para calibrar. A fórmula expõe exatamente os parâmetros que importam para o equilíbrio. Quando o humano entrar, os tiros *dele* serão por raio de verdade, e o modelo dos bots só precisa produzir duelos com duração parecida.

### Registro de eventos

Tudo que importa vira uma linha no registro (`p.log`): "A3 começou a hackear", "SABOTADO: cofre", "D4 → A2 (fuzil)". Ele serve ao mesmo tempo para:
- o painel na tela;
- `npm run simular -- 1 --log`;
- depurar ("por que o defensor não respondeu ao alerta?").

---

## Capítulo 6 — Bots: regras de um lado, táticas do outro

`partida.js` decide **o que é possível e o que acontece**: mover, ver, atirar, sabotar.
`bots.js` decide **o que tentar**: para onde ir, o que fazer.

Algumas coisas ficam no núcleo, e não no bot, de propósito:
- **mirar e atirar em quem está à vista** é automático. Todo bot faz isso, e é mais "reflexo" que "decisão";
- **parar numa porta trancada para abri-la** faz parte do movimento.

O bot cuida da camada de cima, em dois níveis:
1. **Comandante por time:** escolhe os spots-alvo (atacantes) e manda gente responder a alertas e reparar (defensores).
2. **Papéis individuais:** assalto, hackeador, operador, âncora, patrulha. Cada um é uma função curta.

**Decisões a cada 0,5 s, desencontradas.** Cada bot tem um `proxDecisao` sorteado no início. Decidir a cada passo seria caro e deixaria os bots nervosos (trocando de ideia o tempo todo); decidir todos juntos criaria picos.

> **Lição:** separe "física/regras" de "cérebro". O cérebro do humano, quando ele entrar, vai substituir só `bots.js` para um agente; o resto continua igual.

---

## Capítulo 7 — Ver para entender: o visualizador

Números do simulador dizem *que* algo está errado; ver a partida diz *por quê*. O visualizador:
- desenha bots como cápsulas com rótulo (nome, papel, vida, ação);
- **interpola** entre passos (a lógica anda a 10 Hz, a tela a 60 Hz). Guarda a posição anterior e mistura pela fração do passo;
- não interpola quando a distância salta, porque isso é um reaparecimento;
- tem pausa, velocidade, câmera que segue um bot e vista de cima.

Para os testes automáticos no navegador headless, a página expõe ganchos (`window.__sab`). O teste avança a partida chamando `passo()` diretamente, sem esperar o tempo real.

---

## Capítulo 8 — Medir antes de ajustar

`npm run simular -- 200` roda 200 partidas e resume vitórias, motivos, mortes, entradas usadas e causas de morte. Os ajustes deste projeto saíram daí, não de intuição. Casos reais:

**1. O laser que nunca disparava.** A simulação mostrou 2 mortes por laser em 40 partidas.
- *Primeira causa:* a 5 m/s, o bot anda 0,5 m por passo, e o teste "está a menos de 0,45 m da linha?" pulava a faixa. Correção: testar se o **segmento percorrido no passo cruza** o laser.
- *Segunda causa:* mesmo assim um laser nunca disparava. Um script contou quantos atacantes passavam perto de cada laser: zero, porque ninguém usava aquele trecho do anel. O laser foi movido para o corredor que a rota de fato usa.

> Lição: quando um número parece errado, separe "o código está errado" de "os dados estão errados". Foram as duas coisas.

**2. Atacantes atirando em câmeras no meio do tiroteio.** Eles miravam o "alvo visível mais próximo", objeto ou pessoa. Passaram a priorizar pessoas.

**3. A escopeta fraca (capítulo 9).**

**A ferramenta de diagnóstico mais útil foi um contador por estado:** "quem matou quem, e o que cada um estava fazendo". Por exemplo, "defensor em espera matou 9, morreu 38". Essa linha mostra o defeito melhor que qualquer taxa de vitória.

> **Lição:** uma taxa de vitória de 50% não prova que está tudo certo; pode ser dois erros se cancelando. Instrumente o *mecanismo*, não só o resultado.

---

## Capítulo 9 — Cobertura e posições de espera

### Por que bots táticos precisam disso

Na primeira versão, os bots paravam onde viam o inimigo e trocavam tiros no meio da sala. Defensores morriam mais que atacantes, o que é estranho, porque quem defende deveria ter vantagem de posição. Faltavam duas coisas de jogo tático: **se proteger** e **esperar num bom ângulo**.

### Primeiro, dar ao mundo algo atrás do que se esconder

As salas eram caixas vazias. Adicionamos **móveis** como dados (racks altos, caixotes baixos), com uma restrição verificada pelo construtor: **nenhum móvel pode cortar uma aresta do grafo**. Sem isso, um bot andaria através de um rack. O anel ficou sem caixotes porque ali as arestas cruzam o corredor inteiro. A validação decidiu o design.

### Modelar "estar coberto" como um número

"Está coberto" ou "não está" é binário demais: atrás de uma mureta a cabeça aparece. A modelagem:

> **exposição** = fração de 7 pontos do corpo (pernas, tronco, ombros, cabeça) que o atirador enxerga.

A chance de acerto é multiplicada pela exposição. Atrás de uma mureta, cerca de 3/7 aparecem; atrás de um rack, 0. Com uma só regra saem a cobertura parcial, a total e o "espiar pela quina" (o ponto lateral do ombro aparece, o resto não).

### Deixar o bot sair do grafo

Bons ângulos ficam em cantos e atrás de móveis, não nos nós do grafo. Em vez de encher o grafo de nós, criamos **pontos livres**:
- o bot anda pelo grafo até um nó **âncora** e faz o último trecho em linha reta até o ponto;
- para sair, volta em linha reta à âncora;
- só aceitamos pontos com `andavel` e trajeto com `linhaLivre`.

O grafo continua pequeno e sem mudança; o "último metro" é resolvido localmente. Para isso, o segmento de movimento deixou de guardar só "de nó A para nó B" e passou a guardar **coordenadas**, o que serve aos dois casos.

### Busca de cobertura em combate

A cada cerca de 1,2 s, um bot em tiroteio testa pontos em anéis ao redor (1,2 m a 6,5 m, 12 direções) e pontua: menor exposição às ameaças, mais perto, *mas ainda vendo o inimigo*. Só se move se o ganho for claro (30 pontos percentuais), senão ficaria dançando. Com pouca vida, o critério muda para "ninguém me vê".

Para ficar barata, a busca descarta pelos testes mais baratos primeiro (`andavel`, depois exposição) e só testa o caminho (`linhaLivre`, o mais caro) nos 6 melhores.

### Posições de espera: pré-calcular o que não muda

Onde vale a pena esperar numa sala não depende da partida; depende do mapa. Então é calculado **uma vez**, no início: para cada sala, uma grade de pontos a cada 0,75 m, cada um com uma nota.

**A primeira versão errou, e o erro ensinou.** A nota premiava "ver uma porta a meia distância, encostado, fora do eixo dela". O diagnóstico do capítulo 8 mostrou que quem esperava matava 9 e morria 38. O bot olhava uma porta e ficava de **costas para a outra**: cada sala tem duas.

A segunda versão pergunta "o que se vê daqui?" (portas e o spot) e procura o **leque de 100°** que cobre o máximo. O bot olha para o meio do leque. Resultado: 45 abates contra 39 mortes.

> **Lição:** a primeira modelagem de "posição boa" refletia uma intuição incompleta. Só a medição mostrou o que faltava.

### O efeito cascata no equilíbrio

Com cobertura e esperas, os atacantes passaram a **vencer** 65%, o contrário do esperado. Investigando: as âncoras usavam escopeta, e com os números antigos ela dava cerca de um quarto do dano por segundo do fuzil a 7 m, justamente a distância das esperas. Antes, isso ficava escondido, porque as âncoras andavam de um lado para o outro.

O ajuste da escopeta foi feito por varredura (90 → 140 → 120 → 100 → 110), com 200 partidas por valor. O resultado é muito sensível: um único número moveu a vitória em 30 pontos.

> **Lição:** uma mudança de comportamento expõe desequilíbrios que já existiam. Ajuste uma coisa por vez e use amostras grandes (200 ou mais); com 40 partidas, a variação aleatória engana.

---

## Capítulo 10 — O jogador entra: trocar o cérebro de um agente

Até aqui, dez bots jogavam sozinhos. Agora um deles passa a ser você. Graças ao capítulo 6, a pergunta certa não é "como colocar um jogador no jogo", e sim **"quais partes do agente passam a vir do teclado?"**

### O que muda e o que não muda

| Parte | Bot | Jogador |
|---|---|---|
| Decidir para onde ir | `bots.js` | teclado |
| Mover | o núcleo anda pelo grafo | `Player` do Pátio 7 (física com colisão) **escreve** a posição no agente |
| Mirar e atirar | fórmula de chance | raio de verdade contra as cápsulas |
| Abrir porta, sabotar, reparar | o bot pede a ação | o jogador **pede a mesma ação** apertando E |
| Tempo de tranca, ruído, alerta, dano, morte, reaparecimento, vitória | núcleo | **núcleo** (não muda nada) |

A implementação no núcleo é uma marca, `a.humano = true`, e meia dúzia de métodos pequenos:

```js
tornarHumano(a)                       // o núcleo para de mover e decidir por ele
moverHumano(a, x, y, z, yaw, movendo) // a interface escreve a posição a cada quadro
iniciarAcao(a, { tipo: 'abrir', porta })   // mesmas regras que o bot usa
contribuir(a, spot, 1 / etapas)       // uma etapa do minigame resolvida
```

O passo da partida ganhou uma linha:

```js
if (a.humano) { this.#acao(a, dt); continue; } // posição e tiros vêm de fora
```

Os timers de ação (tranca, reparo) continuam correndo no núcleo. Por isso hackear uma porta faz o mesmo barulho e dispara o mesmo alerta, seja quem for que hackeia. **Regra escrita uma vez vale para todos.** Para isso foi preciso tirar de dentro do movimento o trecho "começar a abrir uma porta" e transformá-lo num método (`#comecarAbrir`), que o bot e o jogador chamam.

> **Lição:** quando um segundo "cliente" precisa da mesma regra, extraia a regra para um lugar só, em vez de copiar. Aqui o segundo cliente foi o jogador; no futuro será o servidor de rede.

### A física do jogador mora fora do núcleo

O núcleo trabalha em passos de 0,1 s e não tem colisão fina: os bots andam por um grafo validado. O jogador precisa de colisão de verdade a 60 quadros por segundo. Em vez de pôr física no núcleo, o `Player` do Pátio 7 (cápsula contra o BVH do mapa) roda na interface e só **informa** a posição.

Isso é uma inversão de autoridade aceitável **porque o jogo é local**. Num jogo em rede, o servidor não pode confiar na posição que o cliente manda (é assim que nascem os teleportes trapaceiros). Esse problema fica registrado para a etapa de rede: lá, o servidor terá de validar o movimento.

### Portas: colisão que muda durante a partida

O BVH do mapa é estático. Uma porta trancada precisa bloquear e, depois de aberta, deixar passar. A solução foi um **colisor composto**. O `Player` só chama `bvh.shapecast(...)`, então basta lhe entregar um objeto que repassa a chamada ao mapa e a cada porta ainda fechada:

```js
this.colisor = { bvh: { shapecast: (cb) => {
  this.grey.bvh.shapecast(cb);
  for (const d of this.portas) if (!d.pt.aberta) d.bvh.shapecast(cb);
} } };
```

Nada no `Player` mudou. Ele nem sabe que existem portas.

> **Lição:** depender de uma interface mínima (aqui, "algo com `shapecast`") permite compor comportamentos sem mexer no código que depende dela.

### Tiro do jogador contra o modelo de chance dos bots

São dois sistemas diferentes convivendo:
- **Jogador atira em bot:** raio de verdade. Primeiro contra o mapa e as portas (até onde a bala vai), depois contra uma cápsula em cada bot inimigo, **na posição desenhada na tela** (a interpolada, não a do último passo). Se a mira está em cima da cápsula, acerta.
- **Bot atira no jogador:** a mesma fórmula de chance que os bots usam entre si, incluindo a exposição da cobertura (capítulo 9). O jogador atrás de uma mureta é atingido menos, pelo mesmo motivo que um bot.

Por que não dar balística aos bots também? Porque o que importa para o jogador é a *sensação* (tempo para morrer, ser punido ao ficar exposto), e a fórmula já entrega isso com parâmetros fáceis de ajustar. Se um dia parecer injusto ("morri atrás da parede"), o caminho é mostrar de onde veio o dano, não reescrever o combate dos bots.

### Minigames: progresso do jogo, não tempo

Para o bot, sabotar é esperar `R.minigame[spot]` segundos. Para o jogador, esperar seria tedioso. A modelagem:
- cada minigame é uma sequência de **etapas**, e cada etapa resolvida contribui com `1/etapas` do spot;
- errar não tira progresso: custa meio segundo e troca a etapa. A punição é tempo exposto, coerente com a regra "sabotar te deixa vulnerável";
- o progresso **fica no spot**. Levar tiro fecha o minigame, mas outro atacante (bot ou você mesmo, depois) continua de onde parou;
- os minigames são puros (`minigames.js`): recebem teclas e devolvem `'etapa'`, `'erro'` ou nada, e se desenham como HTML. Dá para testá-los sem o jogo.

Decidimos **só teclado** por um motivo prático: um minigame com mouse obrigaria a soltar o ponteiro, o que no navegador pausa o jogo (Esc) e quebra o fluxo. Com teclado, o mouse continua preso e o jogador pode largar o minigame e reagir num instante.

O número de etapas foi escolhido para que um jogador ágil leve mais ou menos o mesmo tempo que o bot (10 a 14 s na época; depois, com o pedido de um jogo mais dinâmico, tudo caiu para 75%: bots de 7,5 a 10,5 s e uma etapa a menos em cada minigame. Como os tempos estavam todos em `regras.js` e as etapas em `minigames.js`, a mudança foi de poucos números, conferida com 400 partidas simuladas). Quando houver jogadores de verdade, isso também vira medida: tempo médio por minigame.

### Informação: o que a tela não deve contar

O visualizador foi feito para *ver tudo*: rótulos através de paredes, posições de mina, cones das câmeras. Para o jogador, isso é trapaça. Separamos o que é ferramenta de editor do que é informação de jogo:
- some: o grafo, os nomes das áreas, os reaparecimentos e os marcadores de editor;
- o rótulo atravessa paredes só para aliados (como nos jogos táticos);
- as minas ficam invisíveis para quem ataca; os lasers ficam visíveis, porque são feixes.

> **Lição:** decida explicitamente o que cada lado pode saber. Num jogo tático, informação *é* o recurso principal: câmera, barulho, alerta, laser. Um rótulo vazando pela parede apagaria metade das mecânicas.

### Testar um jogo de mouse e teclado sem mãos

Um navegador sem janela não consegue prender o mouse. Por isso:
- a página expõe `passoJogador(segundos)`, que roda a lógica do jogador em passos fixos, sem desenhar;
- o teste liga `input.locked = true` e escreve diretamente nas teclas (`input.keys.add('KeyW')`, `input.justPressed.add('KeyE')`);
- para o minigame, o teste lê o código mostrado e "digita" as letras.

O primeiro teste da porta falhou, e não por causa da porta. O jogador foi colocado 0,5 m abaixo do piso da rampa, caiu do mapa e foi levado de volta à origem. **Antes de culpar o código, desconfie do teste.** Com a altura certa, a porta segurou o jogador a 0,35 m da face (o raio do corpo) e deixou passar depois de aberta.

### Adendo: "o jogador não consegue correr"

O primeiro relato depois de jogar foi esse. Antes de mexer, medimos com um teste:
- andar: 5,4 m/s;
- correr com o Shift esquerdo: 8,8 m/s.

**Correr funcionava.** O problema era de percepção, com três causas:
1. **O jogador andava mais devagar que os bots.** Ele usava a velocidade do Pátio 7 (5,2 m/s), e os bots trotam a 6,5 m/s. Correndo, mal se passava deles.
2. **O Shift direito era ignorado.**
3. **Nada na tela mostrava que você estava correndo.**

As correções:
- o `Player` aceita velocidades próprias (`player.speeds`), sem mudar o Pátio 7. No modo Sabotagem, andar usa o **mesmo ritmo dos bots**, tirado do mapa (`ritmo.andar × velocidade`), e correr é 45% mais rápido;
- os dois Shifts funcionam;
- a visão abre 9° enquanto se corre.

> **Lição:** o relato do jogador descreve uma *sensação*, não necessariamente um bug. Meça primeiro, depois procure a causa da sensação. Aqui ela estava numa inconsistência entre dois números que viviam em arquivos diferentes (`config.js` do Pátio e `regras.js` da Sabotagem). Agora os dois vêm da mesma fonte.

## Capítulo 11 — Bots que miram como gente

O relato veio de quem jogou: "os bots estão um pouco apelões". A suspeita estava certa, e o motivo ficou claro olhando o modelo antigo. O bot via você, esperava de 0,25 a 0,55 s e passava a acertar com uma chance fixa por tiro. Ele não precisava virar, não errava mais no primeiro tiro do que no décimo e não sentia recuo. Contra outro bot isso era justo, porque os dois lados tinham o mesmo superpoder. Contra um humano, era um aimbot com atraso.

### Pensar no que torna a mira humana difícil

Em vez de simplesmente baixar a precisão (o que só deixa o bot "ruim" de um jeito estranho, errando tiros fáceis), a pergunta foi: **o que limita um humano?** Cada resposta virou um mecanismo pequeno, com um número próprio:

1. **Virar o mouse leva tempo.** O bot tem um `yaw` de verdade e gira no máximo N graus por segundo. Ele só atira quando a mira está a até 7° do alvo. Isso cria uma mecânica de graça: pegar alguém pelas costas passa a valer.
2. **A mira assenta.** Logo depois de achar o alvo, a precisão começa baixa e sobe até o máximo em cerca de um segundo. Guardamos `miraDesde` quando o alvo muda.
3. **Spray e recuo.** Cada tiro soma um "spray" que derruba a precisão; ele se recupera com o tempo. O bot solta o gatilho quando o spray passa de um limite que depende da distância. Perto, ele "segura o botão"; longe, dá tiros curtos. É o que um bom jogador faz.
4. **Velocidade angular, não velocidade.** Para quem mira, o difícil não é o alvo rápido, é o alvo que *cruza a tela* rápido. Dividir a velocidade lateral pela distância resolve: correr de lado a 8 m confunde muito, a 40 m quase nada.
5. **Susto.** Levar tiro atrapalha por um instante. Isso premia quem atira primeiro, que é a regra de ouro dos jogos táticos.
6. **Distância pesa mais.** A queda de precisão por metro dobrou nas armas automáticas. A escopeta ganhou alcance máximo.

Repare que cada mecanismo é um número em `regras.js`, e não um `if` espalhado pelo código. É isso que torna o passo seguinte possível.

### Dificuldade = um conjunto de números, não um modo de jogo

Com os mecanismos acima, a dificuldade virou uma tabela (`REGRAS.habilidade`): reação, velocidade de giro, tempo para assentar, precisão inicial e multiplicador final, para fácil, normal e difícil. O núcleo só pergunta "qual habilidade vale para este tiro?" (`#hab(alvo)`).

Uma decisão importante: **a dificuldade só vale para tiros de bot contra o humano.** Bot contra bot usa sempre a linha `base`. Se a dificuldade mudasse o confronto entre bots, escolher "fácil" mudaria quem vence a rodada, e as 200 partidas simuladas deixariam de dizer alguma coisa sobre o equilíbrio. Assim, a escolha muda a *sua* experiência sem mexer no jogo dos outros nove.

Para conferir que os três níveis são diferentes de verdade, fizemos um teste de duelo no Node: um patrulha parado e o jogador a 8 ou 25 m, parado ou correndo de lado, 300 vezes cada. O tempo para morrer vai de 1,2 s (difícil, perto e parado) a 4,6 s (fácil, longe e correndo). E o fácil fica sempre perto de 1,8× o difícil, uma progressão sentida sem que o fácil vire um alvo de treino.

### O efeito colateral que ninguém pediu

Depois da mudança, a simulação acusou atacantes com 67% das vitórias. O primeiro palpite foi a escopeta dos defensores, que sofre com "mira que assenta". Demos a ela uma precisão inicial mínima e... nada mudou. **O palpite estava errado, e a medida mostrou isso em um minuto.**

A causa real era mais estrutural. Os defensores vencem por N mortes. Com uma mira mais humana, os tiroteios duram mais, então há **menos mortes por minuto**, e o N = 20 ficou longe demais dentro dos 5 minutos. A variável certa a ajustar não estava na mira, e sim na regra de vitória. Uma varredura rápida (N = 16, 17, 20) achou o equilíbrio em 17: atacantes 49%, defensores 51%.

> **Lição:** uma mudança local (mira) pode deslocar uma taxa global (mortes por minuto), e o ajuste certo é na regra que depende dessa taxa. Por isso a simulação em massa vale tanto: ela mede o efeito no jogo inteiro, não só no duelo que você mudou.

> **Lição 2:** "mais humano" quase nunca é "menos preciso". É ter *limitações com estrutura*, que o jogador consegue perceber e explorar: flanquear, atirar primeiro, correr de lado perto do inimigo, trocar de alvo para fazê-lo re-mirar.

### Adendo: "o tempo para sabotagem ainda está alto"

Antes de cortar números no escuro, medimos **os dois lados**. O tempo dos bots está em `regras.js`. O do jogador não estava em lugar nenhum: depende de quantas teclas cada minigame pede e de quanto ele obriga a esperar. Escrevemos então um jogador simulado com tempo de leitura, tempo por tecla, taxa de erro e, no cofre, erro de tempo ao apertar. Ele joga os próprios minigames milhares de vezes.

O resultado mostrou o que nenhuma tabela mostrava. **O minigame mais lento era o de energia, e não por dificuldade, mas por espera:** o jogador passava 7 s só olhando as luzes acenderem. Cortar o tempo dos bots sem mexer nisso deixaria o humano ainda mais para trás. Cortamos os dois até o jogador médio simulado empatar com o bot, em cerca de 5 s.

Sabotar mais rápido empurrou o equilíbrio para os atacantes, de novo. Desta vez, em vez de mexer só no N, comparamos quatro variantes. Duas davam ~50%, mas uma encurtava a rodada (N menor) e a outra criava um cabo de guerra (mais reparos). **Quando duas soluções empatam no número, escolha pela partida que cada uma produz.**

### Adendo: "não tá dando para cair aqui"

O relato veio com uma foto da boca do bueiro. A regra da escada era "dentro do poço, W sobe, S desce e sem tecla você flutua". Parece razoável para quem **já está** na escada. Mas quem chega por cima anda com W, e W significava subir: o jogador cruzava o buraco boiando.

O erro é de projeto, não de física: a mesma tecla precisa significar "andar para dentro" em cima e "subir" embaixo. A solução usada em muitos FPS é deixar o **olhar** desempatar: dentro do poço você escorrega para baixo, e só sobe segurando W **e olhando para cima**. Um aviso na tela ensina isso no fundo do poço.

Por que os testes não pegaram? A simulação usa o grafo de navegação, e os bots nunca passam pela física do jogador. E os testes do jogador começavam na porta e no spot, nunca entravam pelo bueiro.

> **Lição:** o que só o humano usa só o humano testa. Cada entrada do mapa precisa de um teste de "entrar andando", do jeito que alguém faria de verdade.

### Adendo: percorrer o mapa inteiro a pé

Depois do bueiro, fizemos um teste que anda com as teclas do jogador pelas quatro entradas (ida e volta, como atacante e como defensor), por todos os trechos do grafo dentro da base, e ainda empurra e pula contra paredes, móveis e bordas de buracos. Achou duas coisas que nenhum bot acharia:

- **Descer rampa era "cair devagar".** O chão foge de baixo dos pés a cada passo, e o controle achava que você estava no ar: sem pular, sem som de passo, mira de quem está pulando. A correção é comum em jogos: quem estava no chão e não pulou é **encostado de volta** nele. Numa beirada de verdade não há o que encostar, e a queda segue normal.
- **O defensor ficava preso do lado de dentro das portas trancadas.** A regra "o defensor tem a chave" existia para os bots e nunca tinha chegado à colisão do jogador.

O teste também acusou falhas que eram dele: o grafo põe os portais em cima da linha da parede (bot não tem corpo), e o "jogador robô" abaixava o olhar antes de sair do poço.

> **Lição:** quando a mesma regra vale para bots e para o humano, ela mora em dois lugares. Teste os dois. E antes de corrigir o jogo, confira se o erro não é do teste.

### Adendo: a porta que só existia para o corpo

A porta trancada barrava o movimento, mas os bots enxergavam e atiravam através dela: `mapa.visao` só conhece o mapa, que é fixo, e porta aberta ou fechada é **estado da partida**. A correção fica em `partida.js`: a visão do mapa primeiro, e depois um teste do segmento contra a caixa de cada porta fechada (o método das fatias: em que trecho o segmento está dentro dos limites em x, em y e em z ao mesmo tempo). O defensor atravessa portas, então pode estar **dentro** da caixa; nesse caso ela não bloqueia, para os dois lados, senão ele atiraria sem poder ser atingido.

No equilíbrio, duas séries de 200 partidas deram 57% e 44% para os atacantes, o que parecia um estrago. Com 2000 partidas, 50%. **Antes de mexer nas regras, confira se a amostra é grande o bastante.**

### Adendo: avisar sem contar demais

O jogador apanhava sem saber de onde e não percebia o que acontecia na base. Duas decisões resolveram quase tudo:

- **O núcleo anota, a interface mostra.** Só pela queda de vida não dá para saber a origem, e uma mina nem tem autor. `Partida.dano` passou a guardar a posição de cada golpe numa fila do jogador (`a.golpes`), que a interface consome. É só um registro: não sorteia nada, e a simulação deu resultado idêntico antes e depois.
- **O som segue o que o núcleo já sabe.** Cada ruído ganhou um `tipo`, e o jogador o ouve no mesmo raio que um bot. A sirene toca quando o núcleo entrega a pista de sabotagem à defesa, e só para a defesa. Passos são a exceção: os bots ainda não os ouvem.

Para o lado e o abafamento, em vez de repetir `pan` em cada som, `Audio.espacial` troca por um instante a saída geral por uma cadeia (volume, filtro, estéreo): qualquer som chamado ali dentro vem daquele lugar. Testar som sem ouvir é possível pela metade: o teste espiona as chamadas e confere o que tocou, quando e de que lado, mas não se **soa** bem.

### Adendo: um boneco sem animador

Sem modelo nem clipes de animação, o personagem é feito de caixas e a pose é **calculada** a cada quadro. A ordem é o que faz funcionar:

1. **Decida as pontas primeiro.** Onde está o quadril, cada pé, a arma e cada mão. Isso é fácil de pensar: o pé de apoio anda para trás na velocidade do corpo; as mãos estão sempre no punho e no apoio da arma.
2. **Deixe a matemática dobrar as juntas.** Com dois ossos de tamanho conhecido, a posição do joelho ou do cotovelo sai da lei dos cossenos (cinemática inversa). Pé em rampa e ajoelhar saem de graça: só muda onde ficam as pontas.
3. **Amarre o passo à distância, não ao tempo.** Se o ciclo avança por metro andado, o pé não patina em nenhuma velocidade.
4. **Amorteça as transições.** O núcleo pula de estado em estado a cada 0,1 s; na tela, mira, corrida e direção caminham até o alvo.

A hitbox veio junto: em vez de uma cápsula fixa, ela é lida da pose, e um teste dispara milhares de raios contra o desenho e contra a hitbox para comparar (poucos por cento do corpo ficam de fora). **O que o jogador vê é o que ele acerta**, e isso precisa ser medido, não presumido.

## Capítulo 12 — Testes, A/B e o atacante que recua

### Primeiro a régua, depois a mudança

Antes de mexer no comportamento, o projeto ganhou o que faltava para **provar** que uma mudança funciona:

- **`npm test`** (`node --test`, sem biblioteca nenhuma): o ambiente não roda Vite nem binários nativos, e o executor de testes do Node basta. `tests/util.mjs` monta partidas pequenas: `cenario` mata todos menos os agentes escolhidos, `colocar` põe alguém num nó, `rodar` avança segundos.
- **Determinismo como teste** (mesma semente duas vezes, eventos idênticos) e um **detector de travas** (bot parado mais de 15 s sem motivo, em 30 partidas). Sem isso, cada mecanismo novo é uma chance de quebrar as partidas reproduzíveis sem ninguém notar.
- **`--regra=caminho=valor`** no simulador: o mesmo código, com a regra ligada e desligada. Por isso **toda mecânica nova tem uma chave `ativo`**: o A/B é um parâmetro, não uma segunda versão do programa.
- **Tabela de duelos**: ao morrer, anota-se "estado do autor > estado do alvo". Medir só "vitória 55%" não diz *por que*; a tabela diz quem está ganhando as trocas (em espera, entrando, recuando...).
- **Referência das esperas de sala** (`tests/esperas-salas.ref.json`), gerada antes de tocar nas esperas: a calibração das âncoras (capítulo 9) depende delas, e um teste é a forma barata de proteger isso.

> **Lição:** meça antes de mudar e deixe a chave de ligar/desligar dentro da regra. A comparação A/B só vale se o único jeito de mudar é o parâmetro.

**Linha de base** (antes do recuo, 400 partidas cada): semente 1, atacantes 53%, mortes 12,5 (atk) × 14,7 (def), 196 ms por partida; semente 1001, atacantes 43%, 13,5 × 14,8. Dez pontos de diferença entre duas faixas do mesmo jogo: é **ruído de amostra**, e é por isso que o critério de equilíbrio olha 2000 partidas antes de concluir.

### O problema

Os defensores matavam mais do que morriam em espera, e o atacante ferido seguia em frente (ou parava para sabotar) até morrer. Uma pessoa recuaria. O modelo foi:

1. **Lembrar o caminho** (`a.trilha`, até 10 nós): o jeito mais simples de saber "para onde voltar" sem calcular nada novo. A alternativa, buscar a cobertura mais próxima, já existia e vira o plano B.
2. **Escolher** o primeiro nó entre 2 e 5 passos atrás que nenhuma ameaça enxerga (a mesma `exposicaoEm` da cobertura).
3. **Atirar andando para trás**: o movimento do núcleo parava quem tinha alvo; um recuo parado seria só ficar de alvo. Daí o `!a.recuando` em `#mover`.
4. **Regenerar**: sem isso o ferido volta ao combate no mesmo estado. A regeneração só começa 6 s depois do último dano e sem alvo, e vai até 70%: não é cura total, para o recuo ter custo.
5. Exceções: sabotagem com 80% ou mais de progresso termina; nunca recua para a superfície pela escada.

### O que a medição pegou (duas voltas)

**Primeira versão:** o recuo só era avaliado dentro da lógica de cobertura (a cada ~1,2 s, e só com alvo) e usava `ir()`. A/B com 2000 partidas: vitória 55,0% × 50,2%, mortes de atacante 12,39 × 12,79 (−3%), só 35% dos recuos terminando vivos. Eu atribuí isso a "dois tiros bastam a 40 de vida". **A revisão achou duas causas que eu não vi:**
1. **Gatilho atrasado:** 48% dos atacantes salváveis morriam *sem o recuo começar*; o atraso mediano era 0,7 s (p90 4,3 s). A decisão estava presa a um relógio feito para outra coisa (trocar de cobertura).
2. **Meia-volta que não era:** `ir()` calcula o caminho a partir do nó *à frente* do trecho atual. Em 70% dos casos o "recuo" começava andando em direção ao inimigo.

**Correção:** o dano agora *anuncia* o evento (`querRecuar`, uma vez, quando a vida cruza o limite) e o bot reage na hora; `voltar()` troca o trecho atual por um reto até o nó de onde veio. Tentar "reagir a cada tick" tinha piorado tudo antes, porque cada chamada cortava a trilha e escolhia um destino mais para trás: o gatilho precisa ser imediato **e único**.

**A métrica também estava errada.** "Sobreviveu / recuos" mede *episódios*, e o recuo se repete (5 para 14 por partida: o ferido sai por calmaria com pouca vida, volta, apanha, recua). Pior: sem regeneração essa taxa **subia** (54%) enquanto os atacantes morriam 7% *mais*. Troquei a unidade: **atacantes feridos** (os que cruzam 40% de vida, contados também com o recuo desligado) e a fração deles que se salva (chega a 70% ou vive 15 s). A meta antiga de 50% foi abandonada.

A/B final (vitória dos atacantes · mortes de atacante por partida · feridos salvos):

| Amostra | Com recuo | Sem recuo |
| --- | --- | --- |
| 400, semente 1 | 60,0% · 11,90 · 31,9% | 52,5% · 12,50 · 10,9% |
| 400, semente 1001 | 65,3% · 11,72 · 32,7% | 43,3% · 13,46 · 11,0% |
| 2000, semente 5001 | 64,5% · 11,71 · 32,6% | 50,2% · 12,79 · 10,8% |

- Feridos salvos triplicam e as mortes de atacante caem 8,4% nas 2000 partidas (4,8% na faixa de 400 da semente 1: no limite do critério).
- **O equilíbrio saiu da faixa** (60–65% dos atacantes; meta 45–55%) e **o ganho vem da regeneração**: com `regen=false` a vitória cai para 44,8%, as mortes de atacante *sobem* 7% (13,42 contra 12,50) e a partida vai de ~120 s a 151 s. Quem recua sem se curar só perde tempo. `regenAte` e `regenAtraso` não mexem no resultado; `regenTaxa` 3 dá 61%; regenerar **só durante o recuo** deu 57,75%, candidato para o Item 3. O N não foi recalibrado: pendência formal, e cada item seguinte informa a vitória dos atacantes nas duas faixas de sementes.
- A tabela de duelos não mostrava `*>sabotando`: `dano()` cancelava a ação *antes* de anotar o estado do alvo. Medir exige anotar o estado antes de a medição mexer nele.
- O plano C do recuo (sem nó escondido nem cobertura) podia levar o atacante *até o inimigo*; agora só aceita nó mais longe das ameaças. A meia-volta agora herda o tipo e a velocidade do trecho (no duto continua rastejando).

> **Lição:** numa decisão tática, atraso e direção importam tanto quanto a regra. Um gatilho por *evento* (o dano avisa) reage na hora; um gatilho por *relógio* herdado de outra mecânica chega tarde. E, antes de culpar o modelo ("dois tiros bastam"), meça *quando* a decisão ocorre e *para onde* o corpo vai. Meu primeiro diagnóstico estava certo pela metade.

### Detalhes que custaram tempo

- Um teste de "o bot recua ao ver o inimigo" falhou porque o bot de teste *já andava* para o objetivo e virava as costas ao defensor. Para testar um comportamento, é preciso **prender os outros** (`escondidoAte`) ou o teste mede outra coisa.
- Um teste de regeneração falhou porque o corredor tinha um laser. Cenário de teste = o mínimo possível de mundo.
- Comentário `//` no meio de uma linha com código atrás engoliu o resto da linha: o Node acusou "campo privado" lá longe. Quando o erro de sintaxe parece absurdo, olhe o que acabou de editar.

## Capítulo 13 — Agachar e passos como ruído

### O problema

Até aqui o duto de ventilação era só um caminho lento. Não havia motivo tático para escolhê-lo, nem para um defensor "escutar" a base. Andar não fazia barulho no núcleo (os passos existiam só no som da interface, e os bots não ouviam). A ideia: **andar faz ruído, a postura muda o raio, e o duto (rastejando) é silencioso.**

### Modelagem

1. **Medir o passo na distância andada**, não no tempo: a cada 2,3 m (a mesma passada do `Player`) o agente emite um ruído `tipo:'passo'`. Em pé raio 14, agachado 4, correndo (só o humano) 22, rastejando 0. Alternativa descartada: ruído por tempo — um bot lento faria passos demais e um agachado que anda 1,8× mais devagar teria o mesmo número de passos por metro andado só por acaso.
2. **Agachar custa velocidade** (`postura.agachado.vel` 0,55: 1,8× o tempo). Sem custo ninguém andaria em pé. O custo entra no `#mover` como fração do `dt`, então tudo que já dependia de tempo (trechos, escada) continua certo.
3. **Rastejar não é uma escolha:** o trecho `rastejar` do grafo já existia; basta o núcleo ler `a.seg.tipo` (`posturaDe`). O humano não tem trecho, então para ele vale a área do mapa (`mapa.areaEm` = duto).
4. **Parede abafa:** só para `passo`, o ouvinte além de `raio × 0,5` precisa de linha de visão (`#visao`, que conta portas fechadas). O teste é caro, então não vale para tiros.
5. **Uma pista por emissor:** a pista `'passos'` nova *substitui* a anterior do mesmo `de`. Sem isso, um atacante andando 20 m deixaria 9 pistas; com isso, a pista segue o atacante e a lista não cresce.
6. **Bots:** `posturaBot` agacha o atacante na base, perto do spot-alvo (`agachar.distSpot`), sem alvo e sem inimigo conhecido por perto. A âncora em espera que ouve uma pista `'passos'` a menos de 15 m e com menos de 2 s vira o olhar para ela por 2 s (`ouvirPassos`); a patrulha já caçava pistas por `interesse()`.
7. **Humano (GUI, não testada em navegador):** Ctrl (segurar; **C** é alternativa porque Ctrl+W fecha a aba e o navegador não deixa bloquear) agacha: olho 0,55 m mais baixo (`Player.eyeOffset`, padrão 0, o Pátio 7 não muda), 0,55× a velocidade, sem correr. `moverHumano(..., {postura, correndo})` leva isso ao núcleo, e `avisos.js` toca o passo dos outros a partir dos ruídos do núcleo (`r.raio`).

### O que a medição pegou

Com os números do plano (`distSpot` 20) o atacante agachava em todo o último trecho e a vitória dos atacantes **caiu de 60% para 36%** (400 partidas, semente 1). Isolando as peças:

| Variante (400, semente 1) | Vitória atk |
| --- | --- |
| passos desligados (item 1) | 60,0% |
| só passos, ninguém agacha (`distSpot` 0) | 61,3% |
| agacha, mas na velocidade normal | 68,3% |
| agacha a 20 m do spot (plano) | 36,3% |
| agacha a 14 m | 42,8% |
| agacha a 12 m | 48,8% |
| agacha a 10 m (adotado) | 54,5% |
| agacha a 6 m | 60,3% |

**O ruído quase não pesa; o custo de velocidade do agachar pesa tudo.** Os bots atiram bem, então ouvir passos muda pouco o duelo (a âncora já guarda o ângulo); o que mexe no jogo é o atacante demorar para chegar ao spot. Adotei `distSpot` 10 **provisoriamente** (desvio do plano); a revisão mostrou que isso só mascara o G5 (ver abaixo).

A/B final (`passos.ativo` true × false):

| Amostra | Vitória atk (com × sem) | Mortes atk | Mortes def | Duração |
| --- | --- | --- | --- | --- |
| 400, semente 1 | 54,5% × 60,0% | 12,78 × 11,90 | 18,46 × 17,07 | 146 s × 132 s |
| 400, semente 1001 | 51,3% × 65,3% | 12,84 × 11,72 | 18,36 × 16,57 | 146 s × 132 s |
| 2000, semente 5001 | 52,4% × 64,6% | 12,80 × 11,71 | 18,37 × 16,92 | 145 s × 133 s |

**Leitura corrigida (revisão):** a queda de vitória **não vem dos passos** (só ruído: +1,25 e +0,7 pontos, dentro do ruído amostral); vem do **agachar dos bots, que deixa o próprio ataque mais lento**. Mesmo com `distSpot` 10, o agachar tira 6,75 pontos na semente 1 e 14,7 na 1001 em relação a `distSpot=0` (61,25% e 66,0%, números do revisor). O custo de velocidade 0,55 é ruim para o bot em qualquer distância. Portanto **o item não "favorece a defesa" por tática, e o G5 segue pendência formal**: as faixas 51–55% acima estão mascaradas por um agachar mal calibrado, e `distSpot` 10 é **provisório**. Para o item 3: (a) resolver o G5 por N/regeneração; (b) rever a regra do agachar: só com ameaça provável (pista ou defensor conhecido a ≤ ~20 m sem contato visual), não sem informação; critério: agachar não pode baixar a vitória do ataque em relação a `distSpot=0`. Custo: ~300 ms por partida contra ~261 ms sem a mecânica (200 partidas isoladas: 1,15×).

### 2e: o duto, e a métrica que não distinguiu

- **Uso do duto não caiu:** 18,6% das entradas sem passos, 18,8% com (400, semente 1); em 2000 partidas, 5629 contra 5752 entradas (+2%). Está um pouco abaixo dos 25% de uma divisão igual, mas já estava antes.
- **`stats.detectado[entrada]` (visto ou ouvido antes de sabotar) não separou o duto:** bueiro 82%, portão 88%, porta oeste 93%, duto 86% (2000). A métrica satura: câmeras, patrulhas e a própria chegada ao anel denunciam quase todo mundo. Para dizer *como*, `stats.detCausa[entrada]` guarda a causa da PRIMEIRA detecção (visão, câmera, passos, dano, laser) e `detSoma` a distância ao spot e os segundos desde que entrou (200 partidas, semente 1: porta oeste denunciada por câmera 329 de ~620, a 24 m do spot e 4 s após entrar; duto por visão 223, passos 115, laser 97, a 13,5 m e 11 s; bueiro e portão por visão, a 12–15 m). O critério "duto com a menor taxa" **não passou** (o bueiro tem a menor). Não ajusto o critério para passar; a métrica precisaria separar "detectado ao entrar" de "detectado depois".
- **`custoRuido` (opcional) foi implementado e deixado desligado.** Somar 6 s à escada e ao cadeado leva o duto a 25,6% das entradas, mas empurra os atacantes para a porta hackeada e para o duto, e a vitória cai (51,0% na semente 1 e 47,0% na 1001, contra 54,5% e 51,3%; com 12 s, 46,5%). Como o duto não perdeu uso e o equilíbrio já estava na faixa, ligar só o enfraqueceria. Fica para o item 3 se precisar de alavanca.

> **Lição:** um parâmetro de "cor" (passos audíveis) pode ser irrelevante e um parâmetro de "custo" (andar devagar) decidir tudo. Antes de ajustar o que parece o centro da mecânica, desmonte-a em peças e meça cada uma. E os números do plano são hipóteses: o plano dizia 20 m e a medição disse 10.

### Detalhes que custaram tempo

- Para testar o ruído sem combate, o teste empurra um `ruido` direto em `p.ruidos`: o que se mede é a percepção, não o caminhar. Um teste "andando de verdade" separado cobre a integração (e precisa de `manobra=true`, senão o bot parado em combate não anda).
- A âncora virava o olhar, mas `segurar()` o devolvia à porta a cada decisão (0,5 s); o olhar de escuta mora em `a.ouvindo` e `segurar` o respeita.
- `a.postura` já era lido pelo desenho com `??`; ao passar a valer 'em_pe' sempre, o ajoelhar do spot sumiu. Um valor padrão novo engole um uso antigo do campo.
- O teste 2b media a distância até `p.agentes[3]` (um atacante morto, não o D4), e o 2d passava pelo motivo errado (a âncora virava pelo combate). Teste que passa não prova a causa: o 2d agora para no tick em que `ouvindo` nasce e exige `alvo` nulo e `stats.viradas === 1`.
- A GUI não tem teste headless: só sintaxe (`node --check`) foi verificada. Ctrl+W/Ctrl+T o navegador não deixa bloquear fora de tela cheia (o `Input` pede Keyboard Lock ao entrar em tela cheia e faz `preventDefault` nos demais Ctrl+tecla); o `Input` já solta as teclas no `keyup`, no `blur` e ao perder o pointer lock.

## Capítulo 14 — O placar (Tab): dados puros, desenho fino

**O que queríamos:** segurar Tab e ver, como em Counter-Strike, quem abateu quem: duas tabelas (atacantes e defensores) com papel, abates, mortes e estado, mais tempo restante, spots sabotados e reparos.

**Por que os contadores moram no núcleo.** O placar é só uma *vista*; quem sabe quem matou quem é `Partida.dano()`. Se a interface contasse eventos por conta própria, o simulador (`npm run simular`) e os testes headless não veriam o mesmo número. Então `a.abates` e `a.mortesProprias` (já existiam) são incrementados em `dano()`: abate só conta se o autor é um agente **inimigo**. Abate feito por objeto (torreta, drone), armadilha ou laser não pontua para ninguém. O filtro de time é só proteção defensiva: fogo amigo nunca chega a `dano()` (os bots só atiram em inimigos e `tiroHumano`/`#raioAlvos` filtram o time), então ele não muda número algum, e a morte conta sempre, pois quem cai por uma mina também morreu. Por isso, no placar, "abates de um time" pode ser menor que "mortes do outro" quando há armadilhas; nos testes sem armadilhas as duas somas batem. Os contadores são da partida inteira: `#reaparecer` não os toca (uma `Partida` é uma rodada só, não existe placar de rodadas).

**Por que `montarPlacar(p, humanoId)` é um módulo à parte** (`src/sab/placar.js`). Ele recebe a partida e devolve um objeto simples (linhas ordenadas, totais, relógio). Sem DOM, roda no Node e vira teste: 5+5 linhas, ordem estável (abates ↓, mortes ↑, id), humano marcado, mesma entrada gera a mesma saída, e chamá-lo não altera a simulação. O HTML (`htmlPlacar`) é só formatação; o `main.js` guarda o mínimo: ouvir Tab e colocar o texto numa `<div>`.

**Assistências (estilo Counter-Strike).** Um abate raramente é de um agente só: quem tirou metade da vida do alvo e deixou o colega acabar também ajudou. Regra: quando um agente morre, cada agente do time de quem deu o abate, **diferente do autor**, que causou dano ao morto nos últimos `R.placar.janelaAssist` s (8) com dano acumulado ≥ `R.placar.minAssist` (25, bem menos que uma vida de 90-110) ganha +1 `assistencias` (no máximo 1 por morte). Cada agente guarda `danoDe = {autorId: {dano, t}}`; `dano()` o atualiza (a janela é deslizante pelo último golpe: se passam mais de 8 s entre dois golpes do mesmo autor, a soma recomeça) e o consulta na morte. Dano de torreta, drone, câmera, mina e laser, e dano de quem é do mesmo time do morto, não entram; abate por objeto ou armadilha não pontua abate e, portanto, não gera assistência a ninguém. O registro é zerado ao morrer e em `#reaparecer`, para dano antigo não valer na vida seguinte; as assistências em si, como abates e mortes, só zeram em `Partida` nova. São só contadores: não mexem na simulação (400 partidas, seed 1: 54,5% de vitória atacante, igual a antes). Ordem do placar: abates ↓, assistências ↓, mortes ↑, id.

**Decisões de interface:**
- **Segurar, não alternar** (decisão registrada: o pedido dizia "ao clicar Tab"; escolhi segurar, padrão de FPS; alternar é trocar poucas linhas em `main.js`, se preferir): aparece no `keydown` do Tab e some no `keyup`, no `blur` e quando o mouse deixa de estar preso. Segurar libera a mão da arma só por um instante e nunca fica "esquecido" na tela. `preventDefault` evita o foco pular de elemento.
- **O que mostra do inimigo:** só vivo/morto (o HUD já mostra quantos vivos). Vida e tempo para voltar aparecem só para o seu time; assistindo bots, tudo aparece. Mostrar a vida dos inimigos entregaria informação ao jogador.
- **Custo:** o HTML só é gerado enquanto visível, na mesma cadência de 150 ms do HUD, e uma vez ao abrir.
- **Fim da partida:** o placar continua funcionando (é o resumo final); o banner de vitória fica no HUD do alto e o placar repete o resultado. Com o menu de papéis aberto, o Tab é ignorado.

> **Lição:** guarde o *fato* (quem matou quem) onde a regra acontece e faça a interface apenas consultá-lo. Assim o mesmo número serve ao jogo, ao simulador e aos testes, e a parte que não dá para testar sem navegador fica pequena.

## Capítulo 15 — Esperas em corredores e anel (emboscada)

### O problema

Desde o capítulo 9 os bots só "seguram um ângulo" em **salas**: `calcularEsperas` ignorava tudo que não fosse `tipo:'sala'`. A patrulha parava numa sala ou andava; os corredores (espN/W/E) e o **anel** externo, por onde entram três das quatro entradas, eram terra de ninguém. Resultado: o atacante que chega ao anel só encontra defensor em movimento ou já dentro da sala do spot. A ideia: **defensor que sabe que alguém está forçando uma porta no anel (a 1ª versão também disparava por passos; foi retirado do gatilho, ver adiante) vai esperar no corredor, de onde se vê o portal por onde o atacante vai sair.**

### Modelagem

1. **Extrair, não reescrever.** `calcularEsperas` virou um laço sobre as áreas; o miolo (grade de 0,75 m, nota, escolha) foi para `esperasDaArea(mapa, area, caixas, P)`. `P` leva o que muda entre sala e corredor: `alvos` (o que se quer ver), `folga(portal)`, `dIdeal`, `max`, `sep`. O ramo `sala` passa **exatamente os mesmos números de antes** (3 m, ideal 7, 6 posições, separação 2,5, spot com +4). O teste 5a compara as esperas de sala com um arquivo de referência gerado antes da mudança (a calibração das âncoras, cap. 9, depende delas) e continua passando bit a bit. Cada entrada ganhou `tipo:'sala'|'corredor'` (o simulador já separava `espera-corredor` na tabela de duelos desde o item 0; agora ela existe).
2. **Quais áreas.** Corredor com comprimento ≥ `corredorMin` (10 m): espN, espW, espE e os quatro lados do anel. As passagens de 8 m (srvW, genE...) e espS1/espS2 (5 e 4 m) ficam de fora: curtas demais para "vigiar" algo.
3. **Folga de portal diferente.** Numa sala, quem está a menos de 3 m da porta "dá de cara" com quem entra. Num corredor de 3 m de largura isso eliminaria os cantos do anel, justamente os melhores lugares. Então portais que ligam corredor a corredor têm folga 1 m; os que levam a sala/porta mantêm 3 m. Sem essa distinção o canto do anel some (risco 7 do plano).
4. **O que se vê.** Alvos = portais da área **mais** os das áreas de corredor vizinhas (1 salto). Um canto do anel então vigia o corredor que continua depois da curva: sem isso, num corredor reto cada ponto olharia para um portal só. Nota: `nPortas×6 + min(encosto,4)×0,8 − |dMédia − 9|×0,3`; no máximo `porCorredor` 2 (espN/W/E) ou `porAnel` 3 por área, separadas por 4 m. Resultado (18 esperas): 2 em cada espN/W/E, 3 em cada lado do anel (cantos vigiam 5 a 9 portais).
5. **Cache.** As esperas só dependem do mapa e de poucos números; `calcularEsperas` guarda o resultado num `WeakMap` por mapa (chave interna: os parâmetros). Antes cada `new Partida` recalculava tudo (testes de visão por candidata); agora a 2ª partida em diante só lê. Pré-requisito: as esperas nunca são alteradas (os bots guardam a referência em `a.espera`).
6. **Bots.** *Patrulha:* ao decidir parar (45% das vezes), com `chanceCorredor` (0,4) escolhe uma área de corredor, senão de sala; as chaves de `p.esperas` são listadas **uma vez, em ordem fixa** (a das áreas do mapa), pois sortear em cima de `Object.keys` é uma bomba-relógio para o determinismo. O sorteio extra só acontece com `corredores` ligado, então com ele desligado a sequência do gerador é a de antes (confirmado: o A/B "desligado" repete as linhas de base do item 2 até a 3ª casa). *Emboscada:* patrulha livre (sem tarefa, alvo ou ação) com pista `'porta sendo hackeada'` ou `'cadeado sendo arrombado'` de até 4 s (a pista nasce na **rampa** de fora, `rampaS`/`rampaW`; não se testa a área, só as distâncias) procura a espera de corredor **mais próxima** da pista (< 15 m) cuja `vigia` contenha um portal a < 8 m dela, vai e segura 12 s (`a.emboscada`, `stats.emboscadas++`, `stats.emboscadasPor[motivo]`). A pista `'passos'` (item 2) também foi gatilho na 1ª versão e foi **retirada** (`espera.emboscadaPassos`, padrão false; ver abaixo). Um `responder`/`reparar` tira a patrulha da emboscada e solta a espera de corredor. Âncora, `responder` e vigia do atacante seguem só com esperas de sala (não mexi no que o capítulo 9 calibrou).
7. **Chaves A/B.** `espera.corredores` (liga/desliga tudo: esperas, patrulha e emboscada), `espera.emboscadaAtiva` (só a emboscada) e `espera.chanceCorredor` (0 = só emboscada). Dá para decompor como no item 2.

### O que a medição pegou

Linha de base (`corredores=false`) reproduz os números do item 2 exatamente (54,5% e 51,25%): o determinismo sobreviveu à refatoração.

**1ª versão (com gatilho de passos) — achado da revisão: as emboscadas eram 100% de passos.** Eu medira 5,9 emboscadas/partida e 55,8% em 2000 partidas e concluí que a emboscada era "usada". A revisão contou por motivo (400 partidas, sementes 1 e 1001): `{passos: 2354}` e `{passos: 2376}`, **zero** de porta ou cadeado. Dois bugs escondiam isso: (1) a pista de porta nasce em `rampaS`/`rampaW` (tipo `rampa`, onde o atacante ainda está do lado de fora), e eu só aceitava área `anel*` ou `porta` — o filtro descartava todas; (2) o teste 5c injetava a pista à mão em `portaoS`, onde um atacante real nunca fica, então passava sem provar nada. Além disso, a emboscada por passos só trocava caça por espera: em 92,5% dos casos o time já conhecia o inimigo havia ≤ 6 s (a patrulha o teria caçado de qualquer jeito), só 38% chegavam a ocupar a espera e 72% tinham contato no caminho.

**Conserto:** (a) sem filtro de área, decidem só as distâncias (espera a < 15 m da pista, portal da `vigia` a < 8 m); (b) `'passos'` fora do gatilho (`espera.emboscadaPassos`, padrão false, para religar num A/B); (c) o teste 5c agora põe um **atacante real** no cadeado do portão S e deixa `#comecarAbrir` criar a pista; mede a chegada à espera (distância < 1 m), não só o sorteio; (d) `stats.emboscadasPor[motivo]` e linha no simulador; o 5d exige emboscadas de porta > 0 e nenhuma de passos; (e) esperas do cache congeladas (`Object.freeze`); o teste "âncora e responder só usam sala" olha a cada passo (e achou um defeito real: patrulha que virava `responder` mantinha a espera de corredor por até 0,5 s; `largarEmboscada` a solta ao atribuir a tarefa).

Resultado após o conserto (gatilho só de porta/cadeado): ~2,1 emboscadas/partida (400 sem. 1: 517 de porta hackeada + 332 de cadeado; sem. 1001: 509 + 326; 2000 sem. 5001: 2602 + 1637). Duelos: `espera-corredor>recuando` 0,17–0,20 abates/partida, `>andando` 0,04–0,05, `>entrando` 0,02–0,03.

| Amostra | Vitória atk (sem × com) | Mortes atk | Mortes def | Duração |
| --- | --- | --- | --- | --- |
| 400, semente 1 | 54,5% × 51,25% | 12,78 × 12,60 | 18,46 × 18,19 | 145,9 × 143,2 s |
| 400, semente 1001 | 51,25% × 56,25% | 12,84 × 12,50 | 18,37 × 18,59 | 145,5 × 145,9 s |
| 2000, semente 5001 | 52,35% × 54,15% | 12,80 × 12,53 | 18,37 × 18,35 | 145,3 × 144,9 s |

(Versão 1, só para comparação: 54,0% / 57,5% / 55,8%.) As diferenças (−3,25, +5,0, +1,8 pontos) mudam de sinal entre sementes: **o item é neutro, no máximo levemente pró-ataque** no bot × bot; está dentro do ruído de 400 partidas (±2,5 pontos). Por que a esperança de ajudar a defesa não se cumpre (análise do revisor; não agi sobre isso, é do item 3): (1) **ferir sem matar não vale nada com a regeneração** — o atacante ferido recua e regenera até 70%; (2) **morrer menos não entra na condição de vitória** (os atacantes vencem sabotando, os defensores matando N); Na versão atual (~2,1 emboscadas de porta/partida) valem os pontos (1) e (2). O ponto de que a emboscada **troca caça por espera** (tempo da patrulha andando 44,7% → 31,2%, 12,8% em emboscada) foi **medido na versão 1 (gatilho por passos)**, assim como o "92,5% com inimigo já conhecido" acima; não foi remedido com o gatilho só de porta.

**Mortes no corredor (dados do revisor, 400 partidas):** quem espera no corredor abate 0,25/partida (semente 1) e 0,26 (semente 1001); mas morre 0,51 e 0,49 (`andando>espera-corredor` + `entrando>espera-corredor` + `recuando>espera-corredor`): perde os duelos cerca de 2 para 1. Registrado como dado para os itens 4 (atacante que checa cantos) e 3 (rebalanceamento). O G5 segue pendência formal.

> **Lição:** um contador agregado (">0 emboscadas") não prova que o gatilho que você escreveu é o que dispara; quebre por causa (`emboscadasPor[motivo]`) assim que a mecânica nasce. E um teste que *injeta* o evento à mão, em vez de provocá-lo pelo jogo, só prova que o código reage ao seu cenário, não ao jogo. Extrair uma função de um bloco calibrado exige, antes, um arquivo de referência do comportamento antigo (o 5a).

### Detalhes que custaram tempo

- Os arquivos do projeto são CRLF no Windows; um `replace` de texto com `\n` simplesmente não encontra o trecho. Normalize antes de editar por script.
- `ehCorredor` para a folga: o portal 23 (anelS/portaoS) leva a uma *porta*, não a um corredor; usar "todas as áreas do portal são corredor" classifica certo sem lista à mão.
- A pista do cadeado nasce **na rampa** (`rampaS`, y ≈ −8), no ponto do atacante ao começar a abrir, não em `portaoS` nem no anel (a 1ª versão deste capítulo dizia o contrário e estava errada).
- `a.espera` é atribuída no instante da decisão, bem antes de o bot chegar: o teste 5c mede a chegada pela distância (< 1 m), senão "ocupou" daria 0,6 s.
- Um `responder` só vale se o spot realmente foi sabotado (`progresso > 0`); sem isso a tarefa se cancela na decisão seguinte (o teste que cobre a troca precisou disso).
- Tempo por partida: a máquina estava dividida com outras sessões e os ms oscilaram de ~100 a ~280 sem relação com a regra (60–100 partidas por medida); o acréscimo do item é só a leitura de um cache, ~1,0× (G4 atendido por construção, não por medida estável).

## Checklist de arquitetura (até aqui)

- [x] Regras escritas antes do código, ideias recusadas registradas.
- [x] Lógica pura separada do desenho; roda no Node.
- [x] Passo fixo + semente = partidas reproduzíveis.
- [x] Mapa como dados, com validação automática.
- [x] Grafo de navegação com custo em tempo e função de custo por agente.
- [x] O que o bot sabe separado do que é verdade.
- [x] Núcleo (regras) separado de cérebro (táticas).
- [x] Simulação em massa + diagnóstico por mecanismo.
- [x] Humano assumindo um agente (capítulo 10).
- [x] Mira dos bots com limites humanos; dificuldade como tabela de números (capítulo 11).
- [x] Testes headless (`npm test`), A/B por chave `ativo`, tabela de duelos (capítulo 12).
- [x] Atacante recua e regenera (capítulo 12): reage por evento e volta pelo caminho; pendência: recalibrar N (atacantes em 60–65%).
- [x] Passos são ruído, agachar e duto silencioso (capítulo 13): medir cada peça antes de calibrar; **o G5 segue pendência formal** (a queda de vitória vem do agachar lento dos bots, não dos passos).
- [x] Placar (Tab) em módulo de dados puro, contadores no núcleo (capítulo 14).
- [x] Esperas em corredores/anel e emboscada (capítulo 15): extração com arquivo de referência (5a), cache por mapa, chaves A/B; efeito em vitória dentro do ruído, G5 pendente.
- [ ] Tablet do Operador.
- [ ] Servidor de partida em rede.
