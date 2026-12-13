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
import { consolationGames, consolationSeeds, pointsByRoster, seedsFromSheet } from '../app/lib/consolation.js'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const FIX = path.join(root, 'scripts/test-fixtures/sleeper-2025')
const LEAGUE_2025 = '1249936175641149440'
const load = f => JSON.parse(fs.readFileSync(path.join(FIX, f), 'utf8'))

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
const seeds = consolationSeeds(load('rosters.json'), load('winners_bracket.json'))
const pts = [15, 16].map(w => pointsByRoster(load(`matchups_${w}.json`)))
check(`seeds 7–10 = ${seeds?.map(name).join(', ')}`, () => assert.deepEqual(seeds, EXPECTED.seeds))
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
    getMaxRows: () => data.length,
    getRange(r, c, nr = 1, nc = 1) {
      return {
        getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => (data[r - 1 + i] || [])[c - 1 + j] ?? '')),
        getValue: () => (data[r - 1] || [])[c - 1] ?? '',
        setValues(v) { v.forEach((row, i) => { data[r - 1 + i] = data[r - 1 + i] || []; row.forEach((x, j) => { data[r - 1 + i][c - 1 + j] = x }) }); return this },
        setValue(x) { data[r - 1] = data[r - 1] || []; data[r - 1][c - 1] = x; return this },
        setFontWeight() { return this },
      }
    },
    getDataRange() { const w = Math.max(1, ...data.map(r => r.length)); return sheet.getRange(1, 1, data.length, w) },
    deleteRow(n) { data.splice(n - 1, 1) },
    appendRow(r) { data.push(r.slice()) },
    insertSheet() {}, setFrozenRows() {}, hideSheet() {}, setRowHeightsForced() {},
  }
  return sheet
}

function runAppsScript({ leagueOverrides = {} } = {}) {
  const sheets = new Map()
  const players = load('players.json')
  sheets.set('_PLAYER_CACHE', makeSheet('_PLAYER_CACHE', [['player_id', 'name', 'full_name', 'position'],
    ...Object.entries(players).map(([id, p]) => [id, p.name, p.full_name, p.position])]))
  sheets.set('GAME_FACTS_ALL', makeSheet('GAME_FACTS_ALL', [['Season', 'Week', 'Team', 'Opponent', 'PF', 'PA', 'Result', 'Margin', 'GameStage', 'GameType']]))
  const ss = {
    getSheetByName: n => sheets.get(n) || null,
    insertSheet: n => { const s = makeSheet(n); sheets.set(n, s); return s },
  }
  const fetched = []
  const sleeper = url => {
    const p = url.replace('https://api.sleeper.app/v1', '')
    fetched.push(p)
    let m
    if (p === `/league/${LEAGUE_2025}`) { const l = load('league.json'); l.settings = { ...l.settings, ...leagueOverrides }; return l }
    if ((m = p.match(/^\/league\/\d+\/(rosters|winners_bracket|losers_bracket)$/))) return load(`${m[1]}.json`)
    if ((m = p.match(/^\/league\/\d+\/matchups\/(\d+)$/))) return load(`matchups_${m[1]}.json`)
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
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props.get(k) ?? null, setProperty: (k, v) => props.set(k, v) }) },
    Utilities: { formatDate: (d, tz, f) => (f === 'u' ? '2' : f === 'H' ? '3' : d.toISOString()) },
    MailApp: { sendEmail: (to, subject, body) => mails.push({ subject, body }) },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'teste' }) },
  })
  let src = fs.readFileSync(path.join(root, 'apps-script/rotina-semanal-2026.gs'), 'utf8')
  // 2025 jogado como se já fosse o formato novo
  src = src.replace("const CONSOLACAO_NOVA_DESDE_2026 = 2026;", 'const CONSOLACAO_NOVA_DESDE_2026 = 2025;')
  src += `
    CONFIG_2026.YEAR = 2025;
    CONFIG_2026.SLEEPER_LEAGUE_ID = '${LEAGUE_2025}';
    var __week = 0;
    ultimaSemanaEncerrada2026_ = function () { return __week; };
    function __importa(w) { __week = w; for (var k in PLANOS_CONSOLACAO_2026_) delete PLANOS_CONSOLACAO_2026_[k]; return executaAutomacaoSemanal2026(); }
    function __pronta(w) { __week = w; for (var k in PLANOS_CONSOLACAO_2026_) delete PLANOS_CONSOLACAO_2026_[k]; return semanaProntaParaImportar2026_(w, getPlayerDict2026()); }
  `
  vm.runInContext(src, context, { filename: 'rotina-semanal-2026.gs' })
  return { context, sheets, logs, mails, fetched }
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
check('aba CONSOLACAO criada com os seeds 7–10', () => {
  const sh = gs.sheets.get('CONSOLACAO')
  assert.ok(sh, 'aba não criada')
  assert.deepEqual(sh.data, [['Season', 'Seed', 'Time'], [2025, 7, 'Pequers Verde'], [2025, 8, 'Howmuch'], [2025, 9, 'Peytao da Massa'], [2025, 10, 'Ocupa e Resiste']])
})
check('site e Apps Script montam os mesmos jogos', () => {
  ;[15, 16, 17].forEach((w, round) => {
    gs.context.__week = w
    const plano = gs.context.planoConsolacao2026_(w)
    assert.deepEqual(JSON.parse(JSON.stringify(plano.jogos)), consolationGames(seeds, round, pts))
  })
})
check('nenhum e-mail de erro', () => assert.deepEqual(gs.mails, []))

// ---------------------------------------------------------------------------
console.log('\n3) Aba CONSOLACAO editada na mão manda nos seeds')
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
console.log('\n4) Espera do AutoSub: só os times com jogo gravado contam')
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

console.log(failures ? `\n✖ ${failures} verificação(ões) falharam\n` : '\n✔ Tudo certo\n')
process.exit(failures ? 1 : 0)
