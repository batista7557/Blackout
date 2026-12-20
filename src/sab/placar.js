// Placar (Tab): dados puros, sem DOM. A interface só desenha o que sai daqui.
// Abates, assistências e mortes vivem no núcleo (Partida.dano): a.abates / a.assistencias / a.mortesProprias, da partida inteira (reaparecer não zera).
// humanoId: id do agente do jogador (ou null/undefined ao assistir bots).
// Vida: o time do jogador mostra vida e tempo para voltar; o inimigo mostra só vivo/morto (não vaza informação).
// Ao assistir (sem humano) tudo é visível.

const NOME_TIME = { atk: 'ATACANTES', def: 'DEFENSORES' };

export function montarPlacar(p, humanoId = null) {
  const eu = humanoId == null ? null : p.agentes.find((a) => a.id === humanoId) ?? null;
  const meuTime = eu ? eu.time : null;
  const times = {};
  for (const time of ['atk', 'def']) {
    const detalhe = meuTime == null || meuTime === time; // vida visível
    const linhas = p.agentes.filter((a) => a.time === time).map((a) => ({
      id: a.id, nome: a.nome, papel: a.papel, time,
      humano: a.id === humanoId,
      abates: a.abates, assistencias: a.assistencias, mortes: a.mortesProprias,
      vivo: a.vivo,
      hp: detalhe ? Math.max(0, Math.ceil(a.hp)) : null,
      hpMax: detalhe ? a.hpMax : null,
      volta: detalhe && !a.vivo && Number.isFinite(a.reaparecerEm) ? Math.max(0, +(a.reaparecerEm - p.t).toFixed(1)) : null,
    }));
    // abates (maior primeiro), assistências (maior), mortes (menor), depois id: ordem total e estável
    linhas.sort((x, y) => y.abates - x.abates || y.assistencias - x.assistencias || x.mortes - y.mortes || x.id - y.id);
    times[time] = {
      time, titulo: NOME_TIME[time], linhas,
      abates: linhas.reduce((s, l) => s + l.abates, 0),
      assistencias: linhas.reduce((s, l) => s + l.assistencias, 0),
      mortes: linhas.reduce((s, l) => s + l.mortes, 0),
      vivos: linhas.filter((l) => l.vivo).length,
    };
  }
  const resta = Math.max(0, p.R.duracao - p.t);
  return {
    humanoId: eu ? eu.id : null, meuTime,
    resta, relogio: `${Math.floor(resta / 60)}:${String(Math.floor(resta % 60)).padStart(2, '0')}`,
    nMortes: p.R.nMortes, mortesAtk: p.mortes.atk,
    spots: { total: p.spots.length, sabotados: p.spots.filter((s) => s.estado === 'sabotado').length, sabotagens: p.stats.sabotagens, reparos: p.stats.reparos },
    // não há placar de rodadas: uma Partida é uma rodada só
    fim: p.fim ? { vencedor: p.fim.vencedor, motivo: p.fim.motivo } : null,
    times,
  };
}

const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

export function htmlPlacar(d) {
  const tabela = (t) => `
    <table class="pl ${t.time}">
      <tr><th colspan="2">${t.titulo} · ${t.vivos}/5 vivos</th><th>Papel</th><th class="n" title="Abates">Abates</th><th class="n" title="Assistências">Assist.</th><th class="n" title="Mortes">Mortes</th><th>Estado</th></tr>
      ${t.linhas.map((l) => `<tr class="${l.vivo ? '' : 'morto'}${l.humano ? ' eu' : ''}">
        <td>${esc(l.nome)}</td><td>${l.humano ? '<b>você</b>' : ''}</td><td>${esc(l.papel)}</td><td>${l.abates}</td><td>${l.assistencias}</td><td>${l.mortes}</td>
        <td>${l.vivo ? (l.hp == null ? 'vivo' : `vivo · ${l.hp}/${l.hpMax}`) : (l.volta == null ? 'morto' : `morto · volta em ${l.volta.toFixed(0)} s`)}</td></tr>`).join('')}
      <tr class="tot"><td colspan="3">Total</td><td>${t.abates}</td><td>${t.assistencias}</td><td>${t.mortes}</td><td></td></tr>
    </table>`;
  return `
    <div class="pl-topo">
      <span>Tempo <b>${d.relogio}</b></span>
      <span>Spots sabotados <b>${d.spots.sabotados}/${d.spots.total}</b> · sabotagens <b>${d.spots.sabotagens}</b> · reparos <b>${d.spots.reparos}</b></span>
      <span>Baixas atacantes <b>${d.mortesAtk}/${d.nMortes}</b></span>
    </div>
    ${d.fim ? `<div class="pl-fim ${d.fim.vencedor}">${d.fim.vencedor === 'atk' ? 'ATACANTES' : 'DEFENSORES'} VENCEM — ${esc(d.fim.motivo)}</div>` : ''}
    ${tabela(d.times.atk)}${tabela(d.times.def)}`;
}
