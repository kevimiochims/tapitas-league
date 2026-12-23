// Por que um time não jogou numa semana de mata-mata (folga, já terminou a
// temporada, espera o Unicórnio Bowl), pelo último jogo dele antes da semana.
// Usado na página de Power Rankings e no dossiê da IA (verbete de quem não
// jogou). Formato da liga: ver app/lib/consolation.js.
// rows: linhas da temporada do time (GAME_FACTS_ALL, só jogos de verdade).
// Devolve { short, long }.

const str = v => String(v ?? '').trim()
const norm = v => str(v).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const weekNum = w => { const n = (str(w).match(/\d+/g) || []).map(Number); return n.length ? Math.max(...n) : 0 }
const won = g => {
  const r = str(g.Result).toUpperCase()
  if (r) return r[0] === 'W'
  return Number(String(g.PF).replace(',', '.')) > Number(String(g.PA).replace(',', '.'))
}

export function noGameStatus(rows, week, regWeeks = 14) {
  const w = weekNum(week)
  const last = (Array.isArray(rows) ? rows : [])
    .filter(g => str(g.Opponent) && weekNum(g.Week) < w)
    .sort((a, b) => weekNum(a.Week) - weekNum(b.Week))
    .pop()
  const none = { short: 'No game', long: 'não teve jogo nesta semana' }
  if (!last) return none
  const type = norm(last.GameType || last.GameStage)
  const W = won(last)
  if (/reg/.test(type)) {
    return w === regWeeks + 1
      ? { short: 'Bye', long: `folgou no Wild Card (semana ${w}) por ter terminado a temporada regular como seed 1 ou 2: já está nas Conf Finals da semana ${w + 1}` }
      : none
  }
  const byType = {
    '7th place': W ? { short: 'Finished 7th', long: 'já terminou a temporada em 7º (venceu o 7th Place e escapou do Unicórnio)' } : null,
    '8th place': W ? { short: 'Finished 8th', long: 'já terminou a temporada em 8º (venceu o 8th Place e escapou do Unicórnio)' } : null,
    '5th place': W ? { short: 'Finished 5th', long: 'já terminou a temporada em 5º (venceu o 5th Place)' } : { short: 'Finished 6th', long: 'já terminou a temporada em 6º (perdeu o 5th Place)' },
    'consolation bracket': W ? null : { short: 'Awaits Unicorn Bowl', long: `perdeu o 9º x 10º e espera o Unicórnio Bowl da semana ${regWeeks + 3}, onde quem perder é o Unicórnio da temporada` },
    '3rd place': W ? { short: 'Finished 3rd', long: 'terminou a temporada em 3º' } : { short: 'Finished 4th', long: 'terminou a temporada em 4º' },
    'tapitas bowl': W ? { short: 'Champion', long: 'é o campeão da temporada' } : { short: 'Runner-up', long: 'foi o vice-campeão da temporada' },
    unicornio: W ? { short: 'Finished 9th', long: 'terminou em 9º (venceu o Unicórnio Bowl)' } : { short: 'Unicorn', long: 'é o Unicórnio da temporada' },
    unicorn: W ? { short: 'Finished 9th', long: 'terminou em 9º (venceu o Unicórnio Bowl)' } : { short: 'Unicorn', long: 'é o Unicórnio da temporada' },
  }
  return byType[type] || none
}
