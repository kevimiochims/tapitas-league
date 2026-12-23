// Teste da consolação nova (7x8, 9x10, jogo do 8º, Unicórnio Bowl) com os
// dados reais de 2025 do Sleeper, como se 2025 já usasse o formato novo.
//
//   node scripts/test-consolation.mjs
//
// Confere as duas cópias da regra:
//   - app/lib/consolation.js (site)
//   - apps-script/rotina-semanal-2026.gs (importação), rodando o código do
//     Apps Script de verdade num Node com planilha e Sleeper de mentira
//     (respostas salvas em scripts/test-fixtures/sleeper-2025).
// Não acessa a internet nem a planilha.

import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { consolationGames, consolationSeeds, playoffGameType, pointsByRoster, seedsFromSheet } from '../app/lib/consolation.js'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const FIX = path.join(root, 'scripts/test-fixtures/sleeper-2025')
const LEAGUE_2025 = '1249936175641149440'
const load = f => JSON.parse(fs.readFileSync(path.join(FIX, f), 'utf8'))

// Semana 15 de 2025 como se o comissário tivesse mudado os jogos da
// consolação no app: pares [[a, b], [c, d]] (roster_id)
function week15With(pairs) {
  const entries = load('matchups_15.json')
  const consolation = pairs.flat().map(String)
  const mid = {}
  pairs.forEach(([a, b], k) => { mid[a] = 4 + k; mid[b] = 4 + k })
  return entries.map(e => (consolation.includes(String(e.roster_id)) ? { ...e, matchup_id: mid[e.roster_id] } : e))
}

const NAMES = {
  1: 'Peytao da Massa', 2: 'Ocupa e Resiste', 3: 'Patrolao Squad', 4: 'Howmuch', 5: 'Rincao Settlers',
  6: 'H-Lera do Mahl', 7: 'Pequers Verde', 8: 'I am Megatron', 9: 'OldBrady', 10: 'Moneyball',
}
const name = id => NAMES[id] || id

// Resultado esperado, conferido à mão com os pontos de 2025:
//   seeds 7–10 (campanha 6-8, 5-9, 4-10 e 4-10 com menos pontos):
//     Pequers Verde (7), Howmuch (4), Peytao da Massa (1), Ocupa e Resiste (2)
//   W15: Pequers 125,76 x 120,00 Howmuch → Pequers 7º
//        Peytao 134,00 x 207,84 O&R → Peytao vai pro Unicórnio Bowl
//   W16: Howmuch 173,54 x 134,10 O&R → Howmuch 8º
//   W17: Peytao 154,70 x 143,44 O&R → Peytao 9º, O&R Unicórnio (10º)
const EXPECTED = {
  seeds: ['7', '4', '1', '2'],
  15: [{ teams: ['7', '4'], gameType: '7th Place' }, { teams: ['1', '2'], gameType: 'Consolation Bracket' }],
  16: [{ teams: ['4', '2'], gameType: '8th Place' }],
  17: [{ teams: ['1', '2'], gameType: 'Unicórnio' }],
}

let failures = 0
const check = (label, fn) => {
  try { fn(); console.log(`  ✔ ${label}`) } catch (e) { failures++; console.log(`  ✖ ${label}\n    ${e.message.split('\n').join('\n    ')}`) }
}

// ---------------------------------------------------------------------------
console.log('\n1) Site: app/lib/consolation.js')
const rosters = load('rosters.json'), bracket = load('winners_bracket.json')
// Em 2025 o Sleeper ficou no padrão dele (Pequers x O&R, Howmuch x Peytao)
const fromSleeper2025 = consolationSeeds(rosters, bracket, load('matchups_15.json'))
const seeds = fromSleeper2025?.seeds
const pts = [15, 16].map(w => pointsByRoster(load(`matchups_${w}.json`)))
check(`Sleeper no padrão (7x10, 8x9): vale a campanha → seeds 7–10 = ${seeds?.map(name).join(', ')}`, () => {
  assert.deepEqual(seeds, EXPECTED.seeds)
  assert.equal(fromSleeper2025.source, 'record')
})
check('Sleeper ajustado pelo comissário (7x8, 9x10): vale o Sleeper, mesmos seeds', () => {
  assert.deepEqual(consolationSeeds(rosters, bracket, week15With([[7, 4], [1, 2]])), { seeds: EXPECTED.seeds, source: 'sleeper' })
})
check('comissário pôs Pequers x Peytao e Howmuch x O&R: vale o Sleeper (Pequers x Peytao é o 7th Place)', () => {
  assert.deepEqual(consolationSeeds(rosters, bracket, week15With([[1, 7], [2, 4]])), { seeds: ['7', '1', '4', '2'], source: 'sleeper' })
})
check('playoffs: nome do jogo pelo matchup_id do Sleeper', () => {
  assert.deepEqual([playoffGameType(0, 1), playoffGameType(0, 2), playoffGameType(0, 4)], ['Wild Card', 'Wild Card', null])
  assert.deepEqual([playoffGameType(1, 1), playoffGameType(1, 3), playoffGameType(1, 5)], ['Conf Finals', '5th Place', null])
  assert.deepEqual([playoffGameType(2, 1), playoffGameType(2, 2)], ['Tapitas Bowl', '3rd Place'])
})
;[15, 16, 17].forEach((w, round) => {
  const games = consolationGames(seeds, round, pts)
  check(`W${w}: ${games.map(g => `${g.gameType}: ${g.teams.map(name).join(' x ')}`).join('; ')}`, () => assert.deepEqual(games, EXPECTED[w]))
})
check('sem o resultado da semana anterior não inventa jogo', () => assert.equal(consolationGames(seeds, 1, []), null))
check('empate: avança o seed melhor', () => {
  const tie = new Map([['7', 100], ['4', 100], ['1', 90], ['2', 80]])
  assert.deepEqual(consolationGames(seeds, 1, [tie]), [{ teams: ['4', '1'], gameType: '8th Place' }])
})
check('aba CONSOLACAO (com sigla) manda nos seeds', () => {
  const byTeam = new Map(Object.entries(NAMES).map(([id, team]) => [team, id]))
  const rows = [
    { Season: '2025', Seed: '7', Time: 'PEY' }, { Season: '2025', Seed: '8', Time: 'Howmuch' },
    { Season: '2025', Seed: '9', Time: 'PEQ' }, { Season: '2025', Seed: '10', Time: 'O&R' },
    { Season: '2024', Seed: '7', Time: 'MON' },
  ]
  assert.deepEqual(seedsFromSheet(rows, 2025, byTeam), ['1', '4', '7', '2'])
  assert.equal(seedsFromSheet(rows.slice(0, 3), 2025, byTeam), null)
})

// ---------------------------------------------------------------------------
// Apps Script num Node: planilha e serviços do Google de mentira
function makeSheet(name, rows = []) {
  const data = rows.map(r => r.slice())
  const sheet = {
    name, data,
    getLastRow: () => data.length,
    getLastColumn: () => Math.max(0, ...data.map(r => r.length)),
    getMaxRows: () => data.length,
    getRange(r, c, nr = 1, nc = 1) {
      return {
        getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => (data[r - 1 + i] || [])[c - 1 + j] ?? '')),
        getValue: () => (data[r - 1] || [])[c - 1] ?? '',
        setValues(v) { v.forEach((row, i) => { data[r - 1 + i] = data[r - 1 + i] || []; row.forEach((x, j) => { data[r - 1 + i][c - 1 + j] = x }) }); return this },
        setValue(x) { data[r - 1] = data[r - 1] || []; data[r - 1][c - 1] = x; return this },
        setFontWeight() { return this },
        setWrapStrategy() { return this },
        clearContent() { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) { if (data[r - 1 + i]) data[r - 1 + i][c - 1 + j] = '' } return this },
        getFormulas: () => Array.from({ length: nr }, () => Array.from({ length: nc }, () => '')),
      }
    },
    getDataRange() { const w = Math.max(1, ...data.map(r => r.length)); return sheet.getRange(1, 1, data.length, w) },
    deleteRow(n) { data.splice(n - 1, 1) },
    appendRow(r) { data.push(r.slice()) },
    insertSheet() {}, setFrozenRows() {}, hideSheet() {}, setRowHeightsForced() {},
  }
  return sheet
}

function runAppsScript({ leagueOverrides = {}, week15 = null, realConfig = false, extra = null, files = [], dropIds = [], dia = '2' } = {}) {
  const sheets = new Map()
  const players = load('players.json')
  // Mesmas colunas da aba de verdade
  sheets.set('_PLAYER_CACHE', makeSheet('_PLAYER_CACHE', [['player_id', 'full_name', 'position', 'name'],
    ...Object.entries(players).filter(([id]) => !dropIds.includes(id)).map(([id, p]) => [id, p.full_name, p.position, p.name])]))
  // Mesmo cabeçalho da planilha (buildHorizontalRow2026)
  const gfHeader = ['Season', 'Week', 'Team', 'Opponent', 'PF', 'PA', 'Result', 'Margin', 'GameStage', 'GameType', 'Streak', 'Streak_Total', 'MaxPF', 'OppStreak', 'OppStreak_Total', 'OppMaxPF']
  ;[['S', 13], ['B', 8], ['OS', 13], ['OB', 8]].forEach(([p, n]) => { for (let i = 1; i <= n; i++) gfHeader.push(`${p}${i}_Name`, `${p}${i}_Pts`) })
  sheets.set('GAME_FACTS_ALL', makeSheet('GAME_FACTS_ALL', [gfHeader]))
  const ss = {
    getSheetByName: n => sheets.get(n) || null,
    insertSheet: n => { const s = makeSheet(n); sheets.set(n, s); return s },
  }
  const fetched = []
  const sleeper = url => {
    const p = url.replace('https://api.sleeper.app/v1', '')
    fetched.push(p)
    let m
    if (extra) { const r = extra(p); if (r !== undefined) return r }
    if (p === `/league/${LEAGUE_2025}`) { const l = load('league.json'); l.settings = { ...l.settings, ...leagueOverrides }; return l }
    if ((m = p.match(/^\/league\/\d+\/(rosters|winners_bracket|losers_bracket)$/))) return load(`${m[1]}.json`)
    if ((m = p.match(/^\/league\/\d+\/matchups\/(\d+)$/))) return m[1] === '15' && week15 ? week15 : load(`matchups_${m[1]}.json`)
    if ((m = p.match(/^\/stats\/nfl\/regular\/2025\/(\d+)$/))) return load(`stats_${m[1]}.json`)
    if (p === '/state/nfl') return { week: 18, season: '2025' }
    throw new Error(`sem resposta salva para ${p}`)
  }
  const logs = []
  const mails = []
  const props = new Map()
  const context = vm.createContext({
    console, Date, Math, JSON, Number, String, Object, Array, Set, Map, Boolean, Error, parseInt, parseFloat, isNaN,
    Logger: { log: m => logs.push(String(m)) },
    SpreadsheetApp: { getActiveSpreadsheet: () => ss, flush() {} },
    UrlFetchApp: { fetch: url => { const body = sleeper(url); return { getResponseCode: () => 200, getContentText: () => JSON.stringify(body) } } },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props.get(k) ?? null, setProperty: (k, v) => props.set(k, v), deleteProperty: k => props.delete(k) }) },
    Utilities: { formatDate: (d, tz, f) => (f === 'u' ? dia : f === 'H' ? '3' : d.toISOString()) },
    MailApp: { sendEmail: (to, subject, body) => mails.push({ subject, body }) },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'teste' }) },
  })
  let src = fs.readFileSync(path.join(root, 'apps-script/rotina-semanal-2026.gs'), 'utf8')
  // 2025 jogado como se já fosse o formato novo
  src = src.replace("const CONSOLACAO_NOVA_DESDE_2026 = 2026;", 'const CONSOLACAO_NOVA_DESDE_2026 = 2025;')
  // Liga automática: a "última liga conhecida" passa a ser a de 2025
  src = src.replace("const LIGA_BASE_SLEEPER_2026 = { id: '1361545167261138944', season: 2026 };", `const LIGA_BASE_SLEEPER_2026 = { id: '${LEAGUE_2025}', season: 2025 };`)
  files.forEach(f => { src += '\n' + fs.readFileSync(path.join(root, 'apps-script', f), 'utf8') })
  src += realConfig ? '' : `
    CONFIG_2026.YEAR = 2025;
    CONFIG_2026.SLEEPER_LEAGUE_ID = '${LEAGUE_2025}';`
  src += `
    var __week = 0;
    ultimaSemanaEncerrada2026_ = function () { return __week; };
    function __importa(w) { __week = w; for (var k in PLANOS_CONSOLACAO_2026_) delete PLANOS_CONSOLACAO_2026_[k]; return executaAutomacaoSemanal2026(); }
    function __pronta(w) { __week = w; for (var k in PLANOS_CONSOLACAO_2026_) delete PLANOS_CONSOLACAO_2026_[k]; return semanaProntaParaImportar2026_(w, getPlayerDict2026()); }
  `
  vm.runInContext(src, context, { filename: 'rotina-semanal-2026.gs' })
  return { context, sheets, logs, mails, fetched, props }
}

const gamesOf = (sheets, week) => sheets.get('GAME_FACTS_ALL').data.slice(1)
  .filter(r => String(r[1]).replace(/\D/g, '') === String(week))
const fmt = r => `${r[2]} ${r[4].toFixed(2)} x ${r[5].toFixed(2)} ${r[3]} (${r[6]}) · ${r[8]} / ${r[9]}`

// ---------------------------------------------------------------------------
console.log('\n2) Importação (rotina-semanal-2026.gs) semanas 14 a 17 de 2025')
const gs = runAppsScript()
;[14, 15, 16, 17].forEach(w => {
  const ok = gs.context.__importa(w)
  const rows = gamesOf(gs.sheets, w)
  console.log(`  Semana ${w}: ${ok ? 'importada' : 'NÃO importada'}, ${rows.length / 2} jogo(s)`)
  rows.filter((_, i) => i % 2 === 0).forEach(r => console.log(`    ${fmt(r)}`))
})
const byType = (w, type) => gamesOf(gs.sheets, w).filter(r => r[9] === type)
const pair = (w, type) => byType(w, type).map(r => `${r[2]}|${r[3]}|${r[6]}`).sort()
check('semana 14: 5 jogos de temporada regular', () => {
  const rows = gamesOf(gs.sheets, 14)
  assert.equal(rows.length, 10)
  assert.ok(rows.every(r => r[8] === 'Reg Season' && r[9] === 'Reg Season'))
})
check('semana 15: 2 Wild Cards + 7th Place (Pequers x Howmuch) + Consolation Bracket (Peytao x O&R)', () => {
  assert.equal(gamesOf(gs.sheets, 15).length, 8)
  assert.equal(byType(15, 'Wild Card').length, 4)
  assert.deepEqual(pair(15, '7th Place'), ['Howmuch|Pequers Verde|L', 'Pequers Verde|Howmuch|W'])
  assert.deepEqual(pair(15, 'Consolation Bracket'), ['Ocupa e Resiste|Peytao da Massa|W', 'Peytao da Massa|Ocupa e Resiste|L'])
  assert.ok(byType(15, '7th Place').concat(byType(15, 'Consolation Bracket')).every(r => r[8] === 'Consolation'))
})
check('semana 16: Conf Finals x2 + 5th Place + 8th Place (Howmuch x O&R); o jogo extra do Sleeper (Peytao x Pequers) não entra', () => {
  assert.equal(gamesOf(gs.sheets, 16).length, 8)
  assert.equal(byType(16, 'Conf Finals').length, 4)
  assert.equal(byType(16, '5th Place').length, 2)
  assert.deepEqual(pair(16, '8th Place'), ['Howmuch|Ocupa e Resiste|W', 'Ocupa e Resiste|Howmuch|L'])
  assert.ok(!gamesOf(gs.sheets, 16).some(r => [r[2], r[3]].includes('Pequers Verde') || [r[2], r[3]].includes('Peytao da Massa')))
  assert.ok(!gamesOf(gs.sheets, 16).some(r => r[9] === '7th Place' || r[9] === 'Unicórnio'))
})
check('semana 17: Tapitas Bowl + 3rd Place + Unicórnio (Peytao 154,70 x 143,44 O&R → O&R é o Unicórnio)', () => {
  assert.equal(gamesOf(gs.sheets, 17).length, 6)
  assert.equal(byType(17, 'Tapitas Bowl').length, 2)
  assert.equal(byType(17, '3rd Place').length, 2)
  assert.deepEqual(pair(17, 'Unicórnio'), ['Ocupa e Resiste|Peytao da Massa|L', 'Peytao da Massa|Ocupa e Resiste|W'])
  const uni = byType(17, 'Unicórnio').find(r => r[2] === 'Peytao da Massa')
  assert.equal(uni[4], 154.7)
  assert.equal(uni[5], 143.44)
  assert.equal(uni[8], 'Consolation')
})
check('aba CONSOLACAO fica vazia (só para corrigir na mão)', () => {
  assert.deepEqual(gs.sheets.get('CONSOLACAO').data, [['Season', 'Seed', 'Time']])
})
check('site e Apps Script montam os mesmos jogos', () => {
  ;[15, 16, 17].forEach((w, round) => {
    gs.context.__week = w
    const plano = gs.context.planoConsolacao2026_(w)
    assert.deepEqual(JSON.parse(JSON.stringify(plano.jogos)), consolationGames(seeds, round, pts))
  })
})
check('nenhum e-mail de erro', () => assert.deepEqual(gs.mails, []))

const early = runAppsScript()
early.context.criaAbaConsolacao()
check('criaAbaConsolacao(): cria a aba vazia antes dos playoffs e mostra os seeds no log', () => {
  assert.deepEqual(early.sheets.get('CONSOLACAO').data, [['Season', 'Seed', 'Time']])
  assert.ok(early.logs.some(l => l.includes('Seeds 7–10 agora') && l.includes('Pequers Verde, Howmuch, Peytao da Massa, Ocupa e Resiste')), early.logs.join('\n'))
})

// ---------------------------------------------------------------------------
console.log('\n3) Jogos ajustados pelo comissário no Sleeper')
const commish = runAppsScript({ week15: week15With([[1, 7], [2, 4]]) })
;[15, 16, 17].forEach(w => {
  commish.context.__importa(w)
  gamesOf(commish.sheets, w).filter((r, i) => i % 2 === 0 && r[8] === 'Consolation').forEach(r => console.log(`    W${w} ${fmt(r)}`))
})
check('W15 Pequers x Peytao (7th Place) e Howmuch x O&R, como no Sleeper', () => {
  assert.deepEqual(gamesOf(commish.sheets, 15).filter(r => r[9] === '7th Place').map(r => r[2]).sort(), ['Pequers Verde', 'Peytao da Massa'])
  assert.deepEqual(gamesOf(commish.sheets, 15).filter(r => r[9] === 'Consolation Bracket').map(r => r[2]).sort(), ['Howmuch', 'Ocupa e Resiste'])
})
check('W16 e W17 seguem a regra a partir desses jogos', () => {
  // W15: Pequers 125,76 x 134,00 Peytao → Pequers perde; Howmuch 120,00 x 207,84 O&R → Howmuch perde
  // W16 8th Place: Pequers x O&R; W17 Unicórnio: Howmuch x perdedor do 8th Place
  const g16 = gamesOf(commish.sheets, 16).filter(r => r[9] === '8th Place').map(r => r[2]).sort()
  assert.deepEqual(g16, ['Ocupa e Resiste', 'Pequers Verde'])
  const g17 = gamesOf(commish.sheets, 17).filter(r => r[9] === 'Unicórnio').map(r => r[2]).sort()
  assert.equal(g17.length, 2)
  assert.ok(g17.includes('Howmuch'))
})

// ---------------------------------------------------------------------------
console.log('\n4) Aba CONSOLACAO editada na mão manda nos seeds')
const manual = runAppsScript()
manual.sheets.set('CONSOLACAO', makeSheet('CONSOLACAO', [['Season', 'Seed', 'Time'], [2025, 7, 'PEY'], [2025, 8, 'HOW'], [2025, 9, 'PEQ'], [2025, 10, 'O&R']]))
manual.context.__importa(15)
check('semana 15 vira Peytao x Howmuch (7th Place) e Pequers x O&R', () => {
  const rows = gamesOf(manual.sheets, 15)
  assert.deepEqual(rows.filter(r => r[9] === '7th Place').map(r => r[2]).sort(), ['Howmuch', 'Peytao da Massa'])
  assert.deepEqual(rows.filter(r => r[9] === 'Consolation Bracket').map(r => r[2]).sort(), ['Ocupa e Resiste', 'Pequers Verde'])
})
const broken = runAppsScript()
broken.sheets.set('CONSOLACAO', makeSheet('CONSOLACAO', [['Season', 'Seed', 'Time'], [2025, 7, 'PEY'], [2025, 8, 'XYZ']]))
check('aba errada: não importa e avisa por e-mail uma vez só', () => {
  assert.equal(broken.context.__importa(15), false)
  assert.equal(broken.context.__importa(15), false)
  assert.equal(gamesOf(broken.sheets, 15).length, 0)
  assert.equal(broken.mails.length, 1)
  assert.match(broken.mails[0].subject, /consolação da semana 15/)
})

// ---------------------------------------------------------------------------
console.log('\n5) Espera do AutoSub: só os times com jogo gravado contam')
const waiting = runAppsScript({ leagueOverrides: { last_scored_leg: 16 } })
;[15, 16, 17].forEach(w => {
  waiting.context.__week = w
  const plano = w > 14 ? waiting.context.planoConsolacao2026_(w) : null
  const contam = waiting.context.rostersComJogo2026_(load(`matchups_${w}.json`), plano, w)
  const fora = Object.keys(NAMES).filter(id => !contam.has(id)).map(name)
  console.log(`  Semana ${w}: contam ${contam.size} times; fora: ${fora.join(', ') || 'ninguém'}`)
})
check('semana 15: os dois de folga (H-Lera, OldBrady) não contam', () => {
  waiting.context.__week = 15
  const c = waiting.context.rostersComJogo2026_(load('matchups_15.json'), waiting.context.planoConsolacao2026_(15), 15)
  assert.deepEqual([...c].sort(), ['1', '10', '2', '3', '4', '5', '7', '8'])
})
check('semana 16: Pequers (7º) e Peytao (folga) não contam', () => {
  waiting.context.__week = 16
  const c = waiting.context.rostersComJogo2026_(load('matchups_16.json'), waiting.context.planoConsolacao2026_(16), 16)
  assert.ok(!c.has('7') && !c.has('1') && c.has('4') && c.has('2') && c.size === 8)
})
check('semana 17: só os 4 dos jogos de playoff e os 2 do Unicórnio contam', () => {
  waiting.context.__week = 17
  const c = waiting.context.rostersComJogo2026_(load('matchups_17.json'), waiting.context.planoConsolacao2026_(17), 17)
  assert.deepEqual([...c].sort(), ['1', '2', '3', '6', '8', '9'])
})
const r17 = waiting.context.__pronta(17)
console.log(`  Semana 17 com o Sleeper ainda aberto: ${r17.pronta ? 'pronta' : 'esperando'} (${r17.motivo})`)

// ---------------------------------------------------------------------------
console.log('\n6) Virada de temporada: liga nova do Sleeper achada sozinha')
// A liga de 2025 é a "última conhecida"; o dono tem a liga renovada de 2026
const LEAGUE_2026 = '1361545167261138944'
const renewal = status => p => {
  if (p === `/league/${LEAGUE_2025}/users`) return load('users.json')
  if (p === '/user/757475260454010880/leagues/nfl/2026') return load('owner_leagues_2026.json').map(l => ({ ...l, status }))
  if (/^\/user\/\d+\/leagues\/nfl\/\d+$/.test(p)) return []
  if (p === `/league/${LEAGUE_2026}/users`) return load('users.json')
  if (p === `/league/${LEAGUE_2026}`) return { league_id: LEAGUE_2026, season: '2026', previous_league_id: LEAGUE_2025, settings: {} }
  return undefined
}
const turned = runAppsScript({ realConfig: true, extra: renewal('in_season') })
check('liga renovada com o draft feito: vale 2026 sozinho e manda um e-mail', () => {
  assert.equal(vm.runInContext('CONFIG_2026.YEAR', turned.context), 2026)
  assert.equal(vm.runInContext('CONFIG_2026.SLEEPER_LEAGUE_ID', turned.context), LEAGUE_2026)
  assert.equal(JSON.parse(turned.props.get('SLEEPER_LIGA_ATUAL')).id, LEAGUE_2026)
  assert.equal(turned.mails.length, 1)
  assert.match(turned.mails[0].subject, /temporada 2026/)
})
check('liga de um ano anterior (para o draft ou a auditoria): 2025 a partir de 2026', () => {
  assert.equal(turned.context.ligaDoSleeperPorAno2026_(2025), LEAGUE_2025)
  assert.equal(turned.context.ligaDoSleeperPorAno2026_(2026), LEAGUE_2026)
})
const preDraft = runAppsScript({ realConfig: true, extra: renewal('pre_draft') })
check('liga renovada mas sem draft: continua 2025 (a nova ainda está vazia)', () => {
  assert.equal(vm.runInContext('CONFIG_2026.YEAR', preDraft.context), 2025)
  assert.equal(vm.runInContext('CONFIG_2026.SLEEPER_LEAGUE_ID', preDraft.context), LEAGUE_2025)
  assert.equal(preDraft.mails.length, 0)
  // o draft de 2026 já acha a liga nova, mesmo antes de ela valer
  assert.equal(preDraft.context.ligaDoSleeperPorAno2026_(2026), LEAGUE_2026)
})
check('trava de calendário: semana 1 começa na quarta depois do Labor Day', () => {
  const src = fs.readFileSync(path.join(root, 'apps-script/rotina-semanal-2026.gs'), 'utf8')
  assert.ok(!/new Date\(20\d\d, 8, \d+\)/.test(src), 'ainda há data fixa de início')
})

console.log('\n7) DraftImport.gs: draft da temporada atual, sem editar nada')
const ids = Object.keys(load('players.json')).slice(0, 3)
const draftApi = status => p => {
  const r = renewal('in_season')(p)
  if (r !== undefined) return r
  if (p === `/league/${LEAGUE_2026}/drafts`) return [{ draft_id: 'd2026', season: '2026', status }]
  if (p === '/draft/d2026/picks') return ids.map((id, k) => ({ round: 1, pick_no: k + 1, roster_id: k + 1, player_id: id }))
  return undefined
}
const draft = runAppsScript({ realConfig: true, extra: draftApi('complete'), files: ['DraftImport.gs'] })
draft.context.importDraftBoard()
check('importDraftBoard() grava as picks de 2026 com os times certos', () => {
  const rows = draft.sheets.get('DRAFT_BOARD').data
  assert.equal(rows.length, 4)
  assert.deepEqual(rows.slice(1).map(r => [r[0], r[2], r[3]]), [[2026, 1, 'Peytao da Massa'], [2026, 2, 'Ocupa e Resiste'], [2026, 3, 'Patrolao Squad']])
  const players = load('players.json')
  assert.deepEqual(rows.slice(1).map(r => r[4]), ids.map(id => players[id].full_name))
  assert.ok(rows.slice(1).every(r => r[5]), 'posição vazia')
})
draft.context.importDraftBoard()
check('rodar de novo não duplica', () => assert.equal(draft.sheets.get('DRAFT_BOARD').data.length, 4))
draft.context.clearDraftYear()
check('clearDraftYear() apaga só o ano atual', () => assert.equal(draft.sheets.get('DRAFT_BOARD').data.length, 1))
const drafting = runAppsScript({ realConfig: true, extra: draftApi('drafting'), files: ['DraftImport.gs'] })
drafting.context.importDraftBoard()
check('draft ainda em andamento: não grava nada', () => {
  assert.equal(drafting.sheets.get('DRAFT_BOARD').data.length, 1)
  assert.ok(drafting.logs.some(l => l.includes('ainda não terminou')))
})

console.log('\n8) _PLAYER_CACHE automática')
// Dois jogadores escalados na semana 14 ainda não estão na aba
const m14 = load('matchups_14.json')
const starterIds = m14.flatMap(e => e.starters).filter(id => /^\d+$/.test(id))
const dropIds = starterIds.slice(0, 2)
const kept = starterIds[5]
const allPlayers = load('players.json')
const sleeperPlayers = () => {
  const out = {}
  Object.entries(allPlayers).forEach(([id, p]) => {
    const [first, ...rest] = p.full_name.split(' ')
    out[id] = { player_id: id, full_name: id === kept ? 'Nome Mudado' : p.full_name, first_name: first, last_name: rest.join(' '), position: p.position, team: 'XXX', status: 'Active', fantasy_positions: [p.position] }
  })
  return out
}
const cacheRun = runAppsScript({ dropIds, extra: p => (p === '/players/nfl' ? sleeperPlayers() : undefined) })
cacheRun.context.__importa(14)
const cacheSheet = cacheRun.sheets.get('_PLAYER_CACHE').data
const cacheRow = id => cacheSheet.find(r => String(r[0]) === id)
check('importação acha jogador fora da aba, atualiza a _PLAYER_CACHE e grava o nome certo', () => {
  assert.ok(cacheRun.fetched.includes('/players/nfl'))
  dropIds.forEach(id => {
    const r = cacheRow(id)
    assert.ok(r, `jogador ${id} não entrou na aba`)
    assert.equal(r[1], allPlayers[id].full_name)
    assert.equal(r[2], allPlayers[id].position)
    assert.equal(r[3], allPlayers[id].full_name.split(' ')[0][0] + '. ' + allPlayers[id].full_name.split(' ').slice(1).join(' '))
  })
  const rows = gamesOf(cacheRun.sheets, 14)
  assert.equal(rows.length, 10)
  assert.ok(!rows.some(r => r.some(c => String(c).startsWith('ID:'))), 'ainda há ID: na GAME_FACTS_ALL')
})
check('entram TODOS os jogadores do Sleeper que faltavam (não só os da semana); quem já estava não muda', () => {
  assert.equal(cacheSheet.length - 1, Object.keys(allPlayers).length)
  assert.equal(cacheRow(kept)[1], allPlayers[kept].full_name)
  assert.equal(cacheSheet[0].join('|'), 'player_id|full_name|position|name')
  assert.ok(cacheSheet.every(r => r.length === 4), 'criou coluna nova')
})
const noRefresh = runAppsScript({ extra: p => (p === '/players/nfl' ? sleeperPlayers() : undefined) })
noRefresh.context.__importa(14)
check('sem jogador novo, a aba não é baixada de novo', () => assert.ok(!noRefresh.fetched.includes('/players/nfl')))

console.log('\n9) Tarefas da temporada (rodam sozinhas na automação de IA)')
const seasonApi = (draftStatus, cachePlayers) => p => {
  if (p === '/players/nfl') return cachePlayers
  return draftApi(draftStatus)(p)
}
const extraRookie = () => ({ ...sleeperPlayers(), 99999: { full_name: 'Rookie Nao Draftado', first_name: 'Rookie', last_name: 'Nao Draftado', position: 'WR' } })
const auto = runAppsScript({ realConfig: true, files: ['DraftImport.gs'], dia: '4', extra: seasonApi('complete', extraRookie()) })
auto.context.tarefasDaTemporada2026_()
check('draft terminou: DRAFT_BOARD gravada sozinha e e-mail avisando', () => {
  assert.equal(auto.sheets.get('DRAFT_BOARD').data.length, 4)
  assert.ok(auto.mails.some(m => /draft de 2026 importado/.test(m.subject)))
})
check('quinta-feira, cache com mais de 6 dias: entra todo mundo, inclusive rookie não draftado', () => {
  assert.ok(auto.sheets.get('_PLAYER_CACHE').data.some(r => r[0] === '99999' && r[1] === 'Rookie Nao Draftado' && r[3] === 'R. Nao Draftado'))
  assert.ok(auto.props.get('PLAYER_CACHE_ATUALIZADA_EM'))
})
const fetchesAntes = auto.fetched.length
auto.context.tarefasDaTemporada2026_()
check('na execução seguinte não refaz nada (draft já gravado, cache em dia)', () => {
  assert.equal(auto.sheets.get('DRAFT_BOARD').data.length, 4)
  assert.ok(!auto.fetched.slice(fetchesAntes).some(p => p === '/players/nfl' || p.startsWith('/draft/')))
})
const tuesday = runAppsScript({ realConfig: true, files: ['DraftImport.gs'], dia: '2', extra: seasonApi('drafting', extraRookie()) })
tuesday.context.tarefasDaTemporada2026_()
check('draft em andamento e terça-feira: não grava draft nem baixa a cache', () => {
  assert.equal(tuesday.sheets.get('DRAFT_BOARD'), undefined)
  assert.ok(!tuesday.fetched.includes('/players/nfl'))
})

console.log('\n10) Calendário, classificação final e Tag_Ok (2025)')
const draftPicks2025 = load('draft_picks.json')
const fim = runAppsScript({
  extra: p => {
    if (/^\/league\/\d+\/users$/.test(p)) return []
    if (/^\/league\/\d+\/matchups\/([1-9]|1[0-3])$/.test(p)) return []
    if (p === `/league/${LEAGUE_2025}/drafts`) return [{ draft_id: 'd2025', season: '2025', status: 'complete' }]
    if (p === '/draft/d2025/picks') return draftPicks2025
    return undefined
  },
})
;[14, 15, 16, 17].forEach(w => fim.context.__importa(w))
// CALENDAR com uma linha de outra temporada, que não pode sumir
fim.sheets.set('CALENDAR', makeSheet('CALENDAR', [['Season', 'Week', 'Team A', 'Team B'], [2024, 1, 'Howmuch', 'Moneyball'], [2025, 99, 'velho', 'velho']]))
fim.context.__week = 17
fim.context.atualizaCalendario()
const cal = fim.sheets.get('CALENDAR').data
const calW = w => cal.filter(r => r[0] === 2025 && r[1] === w).map(r => [r[2], r[3]].sort().join(' x ')).sort()
check('CALENDAR: semanas 14 a 17 de 2025 pelo Sleeper, consolação pela regra, outras temporadas mantidas', () => {
  assert.deepEqual(cal[1], [2024, 1, 'Howmuch', 'Moneyball', 'Reg Season', 'Reg Season'])
  assert.ok(!cal.some(r => r[2] === 'velho'))
  assert.equal(calW(14).length, 5)
  assert.equal(calW(15).length, 4)
  assert.ok(calW(15).includes('Howmuch x Pequers Verde') && calW(15).includes('Ocupa e Resiste x Peytao da Massa'))
  assert.deepEqual(calW(16).filter(x => x.includes('Howmuch')), ['Howmuch x Ocupa e Resiste'])
  assert.ok(!calW(16).includes('Pequers Verde x Peytao da Massa'), 'entrou o jogo extra do Sleeper')
  assert.equal(calW(17).length, 3)
  assert.ok(calW(17).includes('Ocupa e Resiste x Peytao da Massa'))
})

const teams10 = Object.values(NAMES)
fim.sheets.set('TEAM_HISTORY_RAW', makeSheet('TEAM_HISTORY_RAW', [['Season', 'Team', 'W', 'L', 'Standing'],
  ...teams10.map(t => [2025, t, 0, 0, t === 'Moneyball' ? 5 : '']), [2024, 'Howmuch', 0, 0, 3]]))
const th = fim.sheets.get('TEAM_HISTORY_RAW')
const cl = fim.context.preencheClassificacao2026_(2025)
const standing = t => th.data.find(r => r[0] === 2025 && r[1] === t)[4]
check('classificação final de 2025 pelos jogos decisivos (formato novo)', () => {
  assert.ok(cl.ok, cl.texto)
  const esperado = { 'H-Lera do Mahl': 1, 'I am Megatron': 2, 'Patrolao Squad': 3, 'OldBrady': 4, 'Moneyball': 5, 'Rincao Settlers': 6, 'Pequers Verde': 7, 'Howmuch': 8, 'Peytao da Massa': 9, 'Ocupa e Resiste': 10 }
  teams10.forEach(t => assert.equal(standing(t), esperado[t], t))
  assert.equal(th.data.find(r => r[0] === 2024)[4], 3)
})
check('classificação: linha de time faltando na TEAM_HISTORY_RAW → não grava e avisa', () => {
  th.data.splice(th.data.findIndex(r => r[1] === 'OldBrady' && r[0] === 2025), 1)
  const r = fim.context.preencheClassificacao2026_(2025)
  assert.equal(r.ok, false)
  assert.match(r.texto, /OldBrady/)
})

fim.sheets.set('DRAFT_BOARD', makeSheet('DRAFT_BOARD', [['Season', 'Round', 'Pick', 'Team', 'Player', 'Position', 'Tag_Ok'],
  ...draftPicks2025.map(p => [2025, p.round, p.pick_no, NAMES[p.roster_id], 'x', 'WR', p.pick_no === 1 ? 'tag' : '']), [2024, 1, 1, 'Howmuch', 'y', 'RB', '']]))
const tg = fim.context.preencheTagOk2026_(2025)
const ros = Object.fromEntries(load('rosters.json').map(r => [r.roster_id, new Set(r.players)]))
const esperadoSim = draftPicks2025.filter(p => p.pick_no !== 1 && ros[p.roster_id].has(p.player_id)).length
const db = fim.sheets.get('DRAFT_BOARD').data
check(`Tag_Ok de 2025: ${esperadoSim} "sim" (terminaram no elenco de quem draftou), o resto "não"`, () => {
  assert.ok(tg.ok, tg.texto)
  assert.equal(db.filter(r => r[0] === 2025 && r[6] === 'sim').length, esperadoSim)
  assert.equal(db.filter(r => r[0] === 2025 && r[6] === 'não').length, 179 - esperadoSim)
  assert.equal(db.find(r => r[0] === 2025 && r[2] === 1)[6], 'tag')
  assert.equal(db.find(r => r[0] === 2024)[6], '')
})

check('CALENDAR ganha as colunas GameStage e GameType (fase e tipo de cada jogo)', () => {
  assert.deepEqual(cal[0], ['Season', 'Week', 'Team A', 'Team B', 'GameStage', 'GameType'])
  assert.ok(cal.every(r => r.length === 6), `linha com ${Math.min(...cal.map(r => r.length))} colunas`)
  const tipo = (w, a) => cal.find(r => r[0] === 2025 && r[1] === w && (r[2] === a || r[3] === a))
  assert.deepEqual(tipo(14, 'Howmuch').slice(4), ['Reg Season', 'Reg Season'])
  assert.ok(cal.filter(r => r[0] === 2025 && r[1] === 15 && r[5] === 'Wild Card').every(r => r[4] === 'Playoffs'))
  assert.equal(cal.filter(r => r[0] === 2025 && r[1] === 15 && r[5] === 'Wild Card').length, 2)
  assert.deepEqual(cal.filter(r => r[0] === 2025 && r[1] === 15 && r[4] === 'Consolation').map(r => r[5]).sort(), ['7th Place', 'Consolation Bracket'])
  assert.deepEqual(cal.filter(r => r[0] === 2025 && r[1] === 17).map(r => r[5]).sort(), ['3rd Place', 'Tapitas Bowl', 'Unicórnio'])
})

// Logo depois da semana 14 o Sleeper ainda mostra na semana 15 os confrontos
// provisórios (matchup_id da tabela regular); o chaveamento oficial já está
// certo. Os jogos de playoff têm que sair do chaveamento.
const m15 = load('matchups_15.json')
const novoMid = { 10: 1, 5: 1, 3: 2, 8: 2, 1: 3, 2: 3, 4: 4, 7: 4, 6: 5, 9: 5 }
const provisoria = runAppsScript({ extra: p => (/^\/league\/\d+\/matchups\/15$/.test(p) ? m15.map(e => ({ ...e, matchup_id: novoMid[e.roster_id] })) : /^\/league\/\d+\/matchups\/([1-9]|1[0-3]|1[6-7])$/.test(p) ? [] : /^\/league\/\d+\/users$/.test(p) ? [] : undefined) })
;[14].forEach(w => provisoria.context.__importa(w))
provisoria.sheets.set('CALENDAR', makeSheet('CALENDAR', [['Season', 'Week', 'Team A', 'Team B']]))
provisoria.context.atualizaCalendario()
check('CALENDAR com a semana 15 provisória no Sleeper: Wild Card pelo chaveamento oficial', () => {
  const d = provisoria.sheets.get('CALENDAR').data
  const wc = d.filter(r => r[0] === 2025 && r[1] === 15 && r[5] === 'Wild Card').map(r => [r[2], r[3]].sort().join(' x ')).sort()
  const esperado = bracket.filter(m => m.r === 1).map(m => [NAMES[m.t1], NAMES[m.t2]].sort().join(' x ')).sort()
  assert.deepEqual(wc, esperado)
})

// Logo depois de fechar a semana 15, o Sleeper ainda não pôs no chaveamento
// quem venceu o Wild Card: as semanas 16 e 17 saem dos pontos da semana anterior
const semVencedores = bracket.map(m => ({ ...m, w: null, l: null, ...(m.t1_from ? { t1: null } : {}), ...(m.t2_from ? { t2: null } : {}) }))
const atrasado = runAppsScript({ extra: p => (/^\/league\/\d+\/winners_bracket$/.test(p) ? semVencedores : /^\/league\/\d+\/matchups\/([1-9]|1[0-3])$/.test(p) ? [] : /^\/league\/\d+\/users$/.test(p) ? [] : undefined) })
const chave = (ctxt, r) => ctxt.context.jogosDoChaveamento2026_(LEAGUE_2025, r).map(j => `${j.gameType}: ${j.teams.map(id => NAMES[id]).sort().join(' x ')}`).sort()
const completo = runAppsScript()
check('chaveamento sem os vencedores preenchidos: semanas 16 e 17 iguais às do Sleeper completo, pelos pontos', () => {
  assert.deepEqual(chave(atrasado, 2), chave(completo, 2))
  assert.deepEqual(chave(atrasado, 3), chave(completo, 3))
  assert.equal(chave(atrasado, 2).length, 3)
  assert.equal(chave(atrasado, 3).length, 2)
})

// A importação gravou a semana 16 (placar final) antes de o Sleeper fechá-la:
// a CALENDAR já tem a semana 17, com o chaveamento ainda sem os vencedores
const antes = runAppsScript({ leagueOverrides: { last_scored_leg: 15 }, extra: p => (/^\/league\/\d+\/winners_bracket$/.test(p) ? semVencedores : /^\/league\/\d+\/matchups\/([1-9]|1[0-3])$/.test(p) ? [] : /^\/league\/\d+\/users$/.test(p) ? [] : undefined) })
;[14, 15, 16].forEach(w => antes.context.__importa(w))
antes.sheets.set('CALENDAR', makeSheet('CALENDAR', [['Season', 'Week', 'Team A', 'Team B']]))
antes.context.atualizaCalendario()
check('semana 16 importada antes de o Sleeper fechar: CALENDAR já tem os jogos da semana 17', () => {
  const d = antes.sheets.get('CALENDAR').data
  const w17 = d.filter(r => r[0] === 2025 && r[1] === 17).map(r => r[5]).sort()
  assert.deepEqual(w17, ['3rd Place', 'Tapitas Bowl', 'Unicórnio'])
  const final = d.find(r => r[0] === 2025 && r[1] === 17 && r[5] === 'Tapitas Bowl')
  const m6 = bracket.find(m => m.p === 1)
  assert.deepEqual([final[2], final[3]].sort(), [NAMES[m6.t1], NAMES[m6.t2]].sort())
})
fim.context.__week = 15
fim.sheets.get('CALENDAR').data.splice(0)
fim.sheets.get('CALENDAR').data.push(['Season', 'Week', 'Team A', 'Team B'])
// Sleeper com a semana 14 ainda aberta: semanas 15 a 17 não podem entrar
const aberta = runAppsScript({ leagueOverrides: { last_scored_leg: 13 }, extra: p => (/^\/league\/\d+\/matchups\/([1-9]|1[0-3])$/.test(p) ? [] : /^\/league\/\d+\/users$/.test(p) ? [] : undefined) })
aberta.sheets.set('CALENDAR', makeSheet('CALENDAR', [['Season', 'Week', 'Team A', 'Team B']]))
aberta.context.atualizaCalendario()
check('CALENDAR com a semana 14 em aberto: nada das semanas 15 a 17 (confrontos provisórios do Sleeper)', () => {
  const d = aberta.sheets.get('CALENDAR').data
  assert.ok(d.slice(1).every(r => r[1] <= 14), d.slice(1).map(r => r.join(' ')).join('; '))
  assert.equal(d.length - 1, 5)
})

// Tag_Ok dos anos do NFL.com: pela última escalação na GAME_FACTS_ALL.
// Conferido com 2025, que tem a resposta exata do Sleeper.
const players25 = load('players.json')
fim.sheets.set('DRAFT_BOARD', makeSheet('DRAFT_BOARD', [['Season', 'Round', 'Pick', 'Team', 'Player', 'Position', 'Tag_Ok'],
  ...draftPicks2025.map(p => [2025, p.round, p.pick_no, NAMES[p.roster_id], players25[p.player_id]?.full_name || `Fora ${p.player_id}`, players25[p.player_id]?.position || '', ''])]))
const pela = fim.context.preencheTagOkPelaPlanilha2026_(2025)
const dbp = fim.sheets.get('DRAFT_BOARD').data.slice(1)
const certo = dbp.filter((r, k) => (r[6] === 'sim') === ros[draftPicks2025[k].roster_id].has(draftPicks2025[k].player_id)).length
console.log(`  (pela planilha, 2025: ${certo} de ${dbp.length} iguais ao Sleeper)`)
check('Tag_Ok pela GAME_FACTS_ALL bate com o Sleeper em pelo menos 95% das picks de 2025', () => {
  assert.ok(pela.ok, pela.texto)
  assert.ok(certo / dbp.length >= 0.95, `${certo}/${dbp.length}`)
})

console.log('\n11) Calendário da temporada seguinte (regra da liga)')
const NFC = ['OldBrady', 'Pequers Verde', 'Rincao Settlers', 'Patrolao Squad', 'Peytao da Massa']
const AFC = ['Howmuch', 'I am Megatron', 'Ocupa e Resiste', 'H-Lera do Mahl', 'Moneyball']
const confereTabela = (t, a, b) => {
  assert.ok(t, 'sem tabela')
  assert.equal(t.semanas.length, 14)
  const vezes = {}
  t.semanas.forEach((jogos, w) => {
    assert.equal(jogos.length, 5, `semana ${w + 1} com ${jogos.length} jogos`)
    const times = jogos.flat()
    assert.equal(new Set(times).size, 10, `semana ${w + 1}: time repetido ou faltando`)
    jogos.forEach(([x, y]) => { const k = [x, y].sort().join(' x '); vezes[k] = (vezes[k] || 0) + 1 })
  })
  const div = (x, y) => (a.includes(x) && a.includes(y)) || (b.includes(x) && b.includes(y))
  a.concat(b).forEach((x, i, all) => all.slice(i + 1).forEach(y => {
    const k = [x, y].sort().join(' x ')
    const esperado = div(x, y) ? 2 : (a.indexOf(x) >= 0 ? a.indexOf(x) === b.indexOf(y) : b.indexOf(x) === a.indexOf(y)) ? 2 : 1
    assert.equal(vezes[k] || 0, esperado, `${k}: ${vezes[k] || 0} jogo(s), esperado ${esperado}`)
  }))
  // A rodada da mesma posição (1º x 1º, 2º x 2º...) existe, em alguma semana
  const posicao = a.map((x, i) => [x, b[i]].sort().join(' x ')).sort().join('|')
  assert.ok(t.semanas.some(jogos => jogos.map(j => [...j].sort().join(' x ')).sort().join('|') === posicao), 'falta a rodada 1º x 1º, 2º x 2º...')
  // Nunca o mesmo confronto em semanas seguidas
  for (let w = 1; w < 14; w++) {
    const antes = new Set(t.semanas[w - 1].map(j => [...j].sort().join(' x ')))
    t.semanas[w].forEach(j => assert.ok(!antes.has([...j].sort().join(' x ')), `revanche seguida na semana ${w + 1}`))
  }
}
const cal1 = runAppsScript()
const t2027 = cal1.context.sorteiaTabela2026_(NFC, AFC, {}, 2026, 2027)
check('tabela 2027: 14 semanas, 5 jogos, todos jogam; 2x divisão, 1x outra divisão, uma rodada da mesma posição; sem revanche seguida', () => confereTabela(t2027, NFC, AFC))
// Histórico: a tabela de 2027 inteira como se fosse do ano anterior → a de 2028 tem que fugir dela
const hist = {}
t2027.semanas.forEach((jogos, w) => jogos.forEach(([x, y]) => { hist[`${w + 1}|${[x, y].sort().join(' x ')}`] = 2027 }))
const t2028 = cal1.context.sorteiaTabela2026_(NFC, AFC, hist, 2027, 2028)
const repetiu = t2028.semanas.reduce((n, jogos, w) => n + jogos.filter(([x, y]) => hist[`${w + 1}|${[x, y].sort().join(' x ')}`]).length, 0)
console.log(`  (2028 contra 2027: ${repetiu} confronto(s) na mesma semana)`)
check('ano seguinte evita repetir o confronto na mesma semana', () => { confereTabela(t2028, NFC, AFC); assert.ok(repetiu <= 3, `${repetiu} repetidos`) })

// Com o Sleeper de 2025 (divisões e campanhas reais) e a planilha simulada
const gen = runAppsScript()
;[14, 15, 16, 17].forEach(w => gen.context.__importa(w))
gen.sheets.set('CALENDAR', makeSheet('CALENDAR', [['Season', 'Week', 'Team A', 'Team B'], [2025, 1, 'Howmuch', 'Moneyball']]))
const rg = gen.context.geraCalendarioProximaTemporada2026_()
check('geraCalendarioProximaTemporada: 2026 na CALENDAR pelas divisões e campanhas do Sleeper de 2025', () => {
  assert.ok(rg.ok, rg.texto)
  const d = gen.sheets.get('CALENDAR').data
  assert.deepEqual(d[1].slice(0, 4), [2025, 1, 'Howmuch', 'Moneyball'])
  const novas = d.filter(r => r[0] === 2026)
  assert.ok(novas.every(r => r[4] === 'Reg Season' && r[5] === 'Reg Season'))
  assert.equal(novas.length, 70)
  const semanas = Array.from({ length: 14 }, (_, w) => novas.filter(r => r[1] === w + 1).map(r => [r[2], r[3]]))
  const rosters25 = load('rosters.json'), lg = load('league.json')
  const div = k => rosters25.filter(r => r.settings.division === k).sort((x, y) => (y.settings.wins - x.settings.wins) || (y.settings.fpts - x.settings.fpts)).map(r => NAMES[r.roster_id])
  confereTabela({ semanas }, div(1), div(2))
  assert.match(rg.texto, new RegExp(lg.metadata.division_1 || 'Divisão 1'))
  assert.equal(gen.props.get('CALENDARIO_GERADO_2026'), '1')
})
console.log('  ' + rg.texto.split('\n').slice(0, 4).join('\n  '))

// Temporada com tabela gerada: a CALENDAR mantém a nossa e avisa o que o Sleeper tem diferente
const cmp = runAppsScript({ extra: p => (/^\/league\/\d+\/matchups\/([1-9]|1[0-3])$/.test(p) ? [] : /^\/league\/\d+\/users$/.test(p) ? [] : undefined) })
cmp.props.set('CALENDARIO_GERADO_2025', '1')
cmp.sheets.set('CALENDAR', makeSheet('CALENDAR', [['Season', 'Week', 'Team A', 'Team B'],
  [2025, 14, 'Howmuch', 'Moneyball'], [2025, 14, 'Peytao da Massa', 'Pequers Verde'], [2025, 14, 'Patrolao Squad', 'OldBrady'], [2025, 14, 'Rincao Settlers', 'Ocupa e Resiste'], [2025, 14, 'H-Lera do Mahl', 'I am Megatron']]))
cmp.context.__week = 17
cmp.context.atualizaCalendario()
check('tabela gerada: a CALENDAR mantém a nossa semana 14 e manda e-mail com a diferença do Sleeper', () => {
  const d = cmp.sheets.get('CALENDAR').data.filter(r => r[1] === 14).map(r => [r[2], r[3]].sort().join(' x ')).sort()
  assert.ok(d.includes('Rincao Settlers x Ocupa e Resiste'.split(' x ').sort().join(' x ')))
  assert.ok(cmp.mails.some(m => /ajustar os confrontos de 2025/.test(m.subject) && /Semana 14/.test(m.body)))
  assert.ok(cmp.sheets.get('CALENDAR').data.some(r => r[1] === 17), 'playoffs do Sleeper deveriam entrar')
})
cmp.context.atualizaCalendario()
check('a mesma diferença não gera e-mail de novo', () => assert.equal(cmp.mails.filter(m => /ajustar/.test(m.subject)).length, 1))

console.log('\n12) Season Recap e Draft Recap (Gemini simulado)')
const iaRun = runAppsScript({ realConfig: false, files: ['recap-temporada.gs'], extra: p => (/^\/league\/\d+\/users$/.test(p) ? [] : undefined) })
vm.runInContext(`
  var __chamadas = [];
  var GEMINI_RESERVA_LONGA_MS = 150000;
  function recapConfig_() { return { site: 'https://site', token: '' } }
  function fetchDossie_(cfg, params) { __chamadas.push(params); return 'DOSSIE ' + params.mode + ' ' + params.season }
  function loreTexto_(cfg, times) { return '\\nLORE ' + times.length + ' times' }
  function pautaItens_(cfg, produto) { return [{ instrucao: 'pauta de ' + produto }] }
  function pautaTexto_(itens) { return '\\nPAUTA ' + itens.map(function (i) { return i.instrucao }).join(';') }
  function chamaGemini_(cfg, sistema, texto) { __chamadas.push({ texto: texto }); return { texto: '\\u0060\\u0060\\u0060markdown\\n# Titulo\\n\\n' + Array(400).fill('palavra').join(' ') + '\\n\\u0060\\u0060\\u0060', modelo: 'gemini-teste' } }
`, iaRun.context)
;[14, 15, 16, 17].forEach(w => iaRun.context.__importa(w))
const sr = iaRun.context.geraSeasonRecap_(2025, { manual: true })
const gfa = iaRun.sheets.get('GAME_FACTS_ALL').data
const iRec = gfa[0].indexOf('Season_Recap')
check('Season Recap: dossiê mode=season, LORE com os 10 times, PAUTA "temporada"; grava na final do campeão', () => {
  assert.ok(sr.ok, sr.texto)
  assert.ok(iRec > 0, 'coluna Season_Recap não criada')
  const linha = gfa.find(r => r[0] === 2025 && r[9] === 'Tapitas Bowl' && r[6] === 'W')
  assert.equal(linha[2], 'H-Lera do Mahl')
  assert.ok(String(linha[iRec]).startsWith('palavra'), 'título ou cerca de código não foram limpos')
  assert.equal(gfa.slice(1).filter(r => String(r[iRec] || '').trim()).length, 1)
  const chamada = JSON.parse(JSON.stringify(vm.runInContext('__chamadas', iaRun.context)))
  assert.deepEqual(chamada[0], { season: '2025', mode: 'season' })
  assert.match(chamada[1].texto, /LORE 10 times/)
  assert.match(chamada[1].texto, /pauta de temporada/)
})
check('Season Recap já escrito não é refeito', () => {
  assert.equal(iaRun.context.seasonRecapPendente_(2025), false)
  const de = iaRun.context.geraSeasonRecap_(2025, { manual: true })
  assert.match(de.texto, /já tem Season Recap/)
})
iaRun.sheets.set('DRAFT_BOARD', makeSheet('DRAFT_BOARD', [['Season', 'Round', 'Pick', 'Team', 'Player', 'Position', 'Tag_Ok'], [2025, 1, 1, 'Patrolao Squad', 'Bijan Robinson', 'RB', '']]))
iaRun.sheets.set('DRAFT_NOTES', makeSheet('DRAFT_NOTES', [['Season', 'Note'], [2024, 'velho']]))
check('Draft Recap pendente quando o draft está na DRAFT_BOARD e a DRAFT_NOTES não tem o ano', () => assert.equal(iaRun.context.draftRecapPendente_(2025), true))
const dr = iaRun.context.geraDraftRecap_(2025, { manual: true })
check('Draft Recap: dossiê mode=draft, PAUTA "draft"; linha nova na DRAFT_NOTES', () => {
  assert.ok(dr.ok, dr.texto)
  const notas = iaRun.sheets.get('DRAFT_NOTES').data
  assert.deepEqual(notas[1], [2024, 'velho'])
  assert.equal(notas[2][0], 2025)
  assert.ok(notas[2][1].startsWith('palavra'))
  const chamada = JSON.parse(JSON.stringify(vm.runInContext('__chamadas', iaRun.context)))
  assert.deepEqual(chamada[2], { season: '2025', mode: 'draft' })
  assert.match(chamada[3].texto, /pauta de draft/)
  assert.equal(iaRun.context.draftRecapPendente_(2025), false)
})

console.log('\n13) Fotos do Draft Day pelo Google Drive')
const fotos = runAppsScript({ realConfig: false, files: ['DraftImport.gs'], extra: p => (/^\/league\/\d+\/users$/.test(p) ? [] : undefined) })
const iter = arr => { let i = 0; return { hasNext: () => i < arr.length, next: () => arr[i++] } }
const arquivo = (id, name, mime = 'image/jpeg') => ({ getId: () => id, getName: () => name, getMimeType: () => mime, compartilhado: false, setSharing() { this.compartilhado = true } })
const ano2025 = [arquivo('f10', 'foto10.jpg'), arquivo('f2', 'foto2.jpg'), arquivo('doc', 'lista.pdf', 'application/pdf')]
const pastas = [{ getName: () => '2025', getFiles: () => iter(ano2025) }, { getName: () => 'outra', getFiles: () => iter([]) }]
fotos.context.DriveApp = { Access: { ANYONE_WITH_LINK: 'x' }, Permission: { VIEW: 'v' }, getFoldersByName: () => iter([{ getFolders: () => iter(pastas) }]) }
const s1 = fotos.context.sincronizaFotosDoDraft_()
const fa = () => fotos.sheets.get('DRAFT_FOTOS').data
check('fotos da pasta 2025 entram na DRAFT_FOTOS em ordem de nome (2 antes de 10), visíveis por link; PDF fica de fora', () => {
  assert.equal(s1.novas, 2)
  assert.deepEqual(fa().slice(1).map(r => [r[0], r[1], r[2], r[4]]), [[2025, 'foto2.jpg', '/api/pr-photo/f2', 1], [2025, 'foto10.jpg', '/api/pr-photo/f10', 2]])
  assert.ok(ano2025[0].compartilhado && ano2025[1].compartilhado && !ano2025[2].compartilhado)
})
fa()[1][3] = 'Legenda escrita na mão'
ano2025.splice(0, 1)
ano2025.push(arquivo('f3', 'foto3.jpg'))
const s2 = fotos.context.sincronizaFotosDoDraft_()
check('foto apagada do Drive sai da aba; foto nova entra no fim; legenda escrita fica', () => {
  assert.deepEqual([s2.novas, s2.removidas], [1, 1])
  assert.deepEqual(fa().slice(1).map(r => r[1]), ['foto2.jpg', 'foto3.jpg'])
  assert.equal(fa()[1][3], 'Legenda escrita na mão')
})

console.log('\n14) Draft importado na hora em que termina')
const scriptApp = () => {
  const triggers = []
  return {
    triggers,
    getProjectTriggers: () => triggers,
    deleteTrigger: t => triggers.splice(triggers.indexOf(t), 1),
    newTrigger: h => ({ timeBased: () => ({ at: d => ({ create: () => { const t = { getHandlerFunction: () => h, at: d.getTime() }; triggers.push(t); return t } }) }) }),
  }
}
// Liga de 2026 renovada a partir da de 2025, com o draft marcado / rolando / terminado
const draftLive = (status, start) => p => {
  if (p === `/league/${LEAGUE_2026}/drafts`) return [{ draft_id: 'd2026', season: '2026', status, start_time: start }]
  return draftApi(status)(p)
}
const renovada = status => p => (p === '/user/757475260454010880/leagues/nfl/2026' ? load('owner_leagues_2026.json').map(l => ({ ...l, status })) : undefined)
const comLiga = (ligaStatus, draftStatus, start) => p => renovada(ligaStatus)(p) ?? draftLive(draftStatus, start)(p)
const daqui2h = Date.now() + 2 * 3600 * 1000
const marcado = runAppsScript({ realConfig: true, files: ['DraftImport.gs'], extra: comLiga('pre_draft', 'pre_draft', daqui2h) })
marcado.context.ScriptApp = scriptApp()
marcado.context.agendaAcompanhamentoDoDraft_(vm.runInContext('ligaAtualSleeper2026_()', marcado.context))
check('draft marcado no Sleeper: gatilho de uma vez para meia hora depois do início', () => {
  const t = marcado.context.ScriptApp.triggers
  assert.equal(t.length, 1)
  assert.equal(t[0].getHandlerFunction(), 'acompanhaDraft')
  assert.equal(t[0].at, daqui2h + 30 * 60 * 1000)
})
const rolando = runAppsScript({ realConfig: true, files: ['DraftImport.gs'], extra: comLiga('drafting', 'drafting', Date.now() - 3600 * 1000) })
rolando.context.ScriptApp = scriptApp()
rolando.context.acompanhaDraft()
check('draft rolando: confere de novo em 10 min e ainda não grava nada', () => {
  const t = rolando.context.ScriptApp.triggers
  assert.equal(t.length, 1)
  assert.ok(Math.abs(t[0].at - (Date.now() + 10 * 60 * 1000)) < 5000)
  assert.equal(rolando.sheets.get('DRAFT_BOARD'), undefined)
})
const terminou = runAppsScript({ realConfig: true, files: ['DraftImport.gs'], extra: comLiga('in_season', 'complete', Date.now() - 4 * 3600 * 1000) })
terminou.context.ScriptApp = scriptApp()
terminou.props.set('SLEEPER_LIGA_ATUAL', JSON.stringify({ id: LEAGUE_2025, season: 2025, em: Date.now() }))
terminou.context.acompanhaDraft()
check('draft terminou: troca para a liga nova na hora, grava a DRAFT_BOARD de 2026 e apaga o gatilho', () => {
  assert.equal(terminou.sheets.get('DRAFT_BOARD').data.length, 4)
  assert.equal(terminou.sheets.get('DRAFT_BOARD').data[1][0], 2026)
  assert.equal(terminou.context.ScriptApp.triggers.length, 0)
  assert.ok(terminou.mails.some(m => /draft de 2026 importado/.test(m.subject)))
})

console.log('\n15) CALENDAR sempre em ordem')
const ord = runAppsScript({ extra: p => (/^\/league\/\d+\/matchups\/([1-9]|1[0-3])$/.test(p) ? [] : /^\/league\/\d+\/users$/.test(p) ? [] : undefined) })
;[14].forEach(w => ord.context.__importa(w))
// Tabela de 2026 gerada antes das semanas 15 a 17 de 2025 entrarem
ord.sheets.set('CALENDAR', makeSheet('CALENDAR', [['Season', 'Week', 'Team A', 'Team B'], [2024, 1, 'Howmuch', 'Moneyball']]))
ord.context.geraCalendarioProximaTemporada2026_()
ord.context.__week = 17
ord.context.atualizaCalendario()
check('tabela do ano seguinte gravada antes dos playoffs: a aba continua ordenada por temporada e semana', () => {
  const d = ord.sheets.get('CALENDAR').data.slice(1)
  const chave = r => r[0] * 100 + r[1]
  assert.ok(d.every((r, i) => i === 0 || chave(d[i - 1]) <= chave(r)), d.map(r => `${r[0]}/${r[1]}`).join(' '))
  assert.ok(d.some(r => r[0] === 2025 && r[1] === 17) && d.some(r => r[0] === 2026))
  assert.ok(d.findIndex(r => r[0] === 2026) > d.findIndex(r => r[0] === 2025 && r[1] === 17))
})

console.log('\n16) Meme e notícia sob demanda (menu Tapitas)')
const posts = runAppsScript({ files: ['materia-semanal.gs', 'meme-semanal.gs', 'posts-sob-demanda.gs'], extra: p => (/^\/league\/\d+\/users$/.test(p) ? [] : undefined) })
;[14].forEach(w => posts.context.__importa(w))
// Power Ranking da semana 14 (a "última rodada fechada")
const gfp = posts.sheets.get('GAME_FACTS_ALL').data
gfp[0].push('Power Ranking')
gfp.slice(1).forEach((r, i) => { r[gfp[0].length - 1] = (i % 10) + 1 })
posts.sheets.set('MEMES', makeSheet('MEMES', [['id', 'title', 'subtitle', 'slug', 'category', 'date', 'imageUrl', 'content', 'author']]))
vm.runInContext(`
  var __pedidos = [];
  var GEMINI_RESERVA_LONGA_MS = 150000;
  SpreadsheetApp.WrapStrategy = { CLIP: 'clip' };
  function semAcento_(v) { return String(v || '').normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase() }
  function recapConfig_() { return { site: 'https://site', token: '' } }
  function loreTexto_() { return '' }
  function pautaItens_() { return [] }
  function imagemParaSite_(link, nome) { return '/api/pr-photo/copia-' + nome }
  function avisaSiteNovaNoticia_() { __pedidos.push('aviso') }
  function buscaTexto_(url) { __pedidos.push(url); return url.indexOf('format=json') >= 0 ? JSON.stringify({ matchups: [{ teams: ['Howmuch', 'Moneyball'] }] }) : 'DOSSIE' }
  function chamaGemini_(cfg, sistema, texto) {
    __pedidos.push(texto);
    if (sistema.indexOf('NOTÍCIA') >= 0) return { texto: 'TÍTULO: Comissário anuncia novidade\\nLINHA FINA: E ninguém esperava\\n---\\n' + Array(80).fill('texto da noticia').join(' '), modelo: 'm' };
    return { texto: JSON.stringify({ titulo: 'Meme do momento', legenda: 'Que fase', times: ['Howmuch'], cena: 'a scene', texto: 'post do meme' }), modelo: 'm' };
  }
  function desenhaCharge_() { return { setName: function () { return this } } }
  var __charges = 0;
  function salvaImagemMeme_() { __charges++; return 'https://site/api/pr-photo/charge' + __charges }
`, posts.context)
const noticia = posts.context.geraNoticiaLivre_('O comissário vai trazer o troféu novo no draft', 'https://drive.google.com/file/d/abc/view')
const tst = () => posts.sheets.get('MATERIAS_TESTE').data
check('notícia sob demanda: prévia na MATERIAS_TESTE (categoria Notícia), com o assunto do editor e a capa', () => {
  assert.match(noticia.slug, /^teste-noticia-/)
  const linha = tst().find(r => r[3] === noticia.slug)
  assert.ok(linha, 'prévia não gravada')
  assert.equal(linha[1], 'Comissário anuncia novidade')
  assert.equal(linha[4], 'Notícia')
  assert.equal(linha[6], `/api/pr-photo/copia-${noticia.slug}`)
  const prompt = vm.runInContext('__pedidos', posts.context).find(t => String(t).includes('ASSUNTO ESCOLHIDO'))
  assert.match(prompt, /troféu novo no draft/)
})
const meme = posts.context.geraMemeLivre_('Howmuch perdeu de novo no último minuto', '')
check('meme sob demanda: prévia com as duas charges e o assunto do editor', () => {
  assert.match(meme.slug, /^teste-meme-livre-/)
  const linha = tst().find(r => r[3] === meme.slug)
  assert.equal(linha[4], 'Meme')
  assert.equal(String(linha[6]).split('|').length, 2)
  const prompt = vm.runInContext('__pedidos', posts.context).filter(t => String(t).includes('ASSUNTO ESCOLHIDO PELO EDITOR')).pop()
  assert.match(prompt, /perdeu de novo no último minuto/)
})
const publicados = posts.context.publicaPostsLivres_()
const memes = posts.sheets.get('MEMES').data
check('Publicar prévias: os dois vão para a MEMES sem o "teste-", meme só com a 1ª charge, e o site é avisado', () => {
  assert.equal(publicados, 2)
  assert.deepEqual(memes.slice(1).map(r => r[3]).sort(), [meme.slug.replace('teste-', ''), noticia.slug.replace('teste-', '')].sort())
  assert.equal(memes.find(r => r[3] === meme.slug.replace('teste-', ''))[6], 'https://site/api/pr-photo/charge1')
  assert.ok(vm.runInContext('__pedidos', posts.context).includes('aviso'))
  assert.equal(posts.context.publicaPostsLivres_(), 0)
})

console.log(failures ? `\n✖ ${failures} verificação(ões) falharam\n` : '\n✔ Tudo certo\n')
process.exit(failures ? 1 : 0)
