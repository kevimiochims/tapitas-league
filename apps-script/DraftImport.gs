// =============================================================================
// TAPITAS LEAGUE — IMPORTAÇÃO DO DRAFT BOARD (NFL.com Auction + Sleeper)
// -----------------------------------------------------------------------------
// Todo ano o draft é importado SOZINHO quando termina no Sleeper (a automação
// de IA confere às 9h e às 15h; ver "TAREFAS DA TEMPORADA" no
// rotina-semanal-2026.gs, que precisa estar no mesmo projeto). Para importar na
// hora, rode importDraftBoard(). Não precisa editar nada: a temporada e a liga
// são as atuais do Sleeper. Se precisar refazer: clearDraftYear() e depois
// importDraftBoard().
//
// Para importar um ano antigo, ponha o ano em YEAR_TO_RUN (ex.: 2024) e volte
// para null depois. Anos do NFL.com (até 2024) precisam do cookie do NFL.com na
// propriedade do script NFL_COOKIE (Configurações do projeto → Propriedades
// do script). Nunca cole o cookie no código.
// =============================================================================

const DRAFT_CONFIG = {
  // null = temporada atual da liga no Sleeper
  YEAR_TO_RUN: null,

  // De 2025 em diante é Sleeper; antes, NFL.com
  FIRST_SLEEPER_YEAR: 2025,

  DRAFT_PAGES: {
    2014: 27, 2015: 27, 2016: 27, 2021: 27,
    2022: 27, 2023: 27, 2024: 27
  },
}

const DRAFT_NFL_TEAM_MAP = {
  'I amMegatron': 'I am Megatron',
  'Tackle': 'OldBrady',
  'Ganja Legalized': 'Ocupa e Resiste',
  'Ocupa & Resiste': 'Ocupa e Resiste',
  'Howmuchyoutruckyoucomethisaqui': 'Howmuch',
  'H-lera do Mahl': 'H-Lera do Mahl',
  'Rincao Del Rey Settlers': 'Rincao Settlers',
  'pequers verde': 'Pequers Verde',
}

function getDraftLeagueIdForYear(year) {
  if (year === 2015 || year === 2016) return '3650282'
  return '3027984'
}

function draftYear_() {
  if (DRAFT_CONFIG.YEAR_TO_RUN) return Number(DRAFT_CONFIG.YEAR_TO_RUN)
  if (typeof CONFIG_2026 === 'undefined') throw new Error('Precisa do rotina-semanal-2026.gs no mesmo projeto (ou ponha o ano em YEAR_TO_RUN).')
  return Number(CONFIG_2026.YEAR)
}

function draftPlatform_(year) {
  return year >= DRAFT_CONFIG.FIRST_SLEEPER_YEAR ? 'SLEEPER' : 'NFL'
}


// =============================================================================
// FUNÇÃO PRINCIPAL
// =============================================================================

function importDraftBoard() {
  const year = draftYear_()
  const platform = draftPlatform_(year)

  Logger.log(`=== Iniciando Importação do Draft: ${year} (${platform}) ===`)

  const ss = SpreadsheetApp.getActiveSpreadsheet()
  let draftSheet = ss.getSheetByName('DRAFT_BOARD')

  if (!draftSheet) {
    draftSheet = ss.insertSheet('DRAFT_BOARD')
    draftSheet.getRange(1, 1, 1, 6).setValues([['Season', 'Round', 'Pick', 'Team', 'Player', 'Position']])
    Logger.log('Aba DRAFT_BOARD criada.')
  }

  const lastRow = draftSheet.getLastRow()
  if (lastRow > 1) {
    const existingData = draftSheet.getRange(2, 1, lastRow - 1, 1).getValues()
    const alreadyExists = existingData.some(r => parseInt(r[0]) === year)
    if (alreadyExists) {
      Logger.log(`[AVISO] Draft de ${year} já existe. Rode clearDraftYear() primeiro.`)
      return
    }
  }

  let picks = []

  if (platform === 'SLEEPER') {
    picks = fetchSleeperDraft(year)
  } else {
    picks = fetchNFLDraft(year)
  }

  if (picks.length === 0) {
    Logger.log(`[AVISO] Nenhuma pick encontrada para ${year}.`)
    return
  }

  const rows = picks.map(p => [p.season, p.round, p.pick, p.team, p.player, p.position])
  draftSheet.getRange(draftSheet.getLastRow() + 1, 1, rows.length, 6).setValues(rows)

  Logger.log(`=== SUCESSO: ${picks.length} picks do draft de ${year} inseridas! ===`)
}

// =============================================================================
// NFL.COM — AUCTION DRAFT
// =============================================================================

function fetchNFLDraft(year) {
  const picks = []
  const leagueId = getDraftLeagueIdForYear(year)
  const totalPages = DRAFT_CONFIG.DRAFT_PAGES[year] || 15
  const isAuction = year === 2014
  const cookie = PropertiesService.getScriptProperties().getProperty('NFL_COOKIE')
  if (!cookie) {
    Logger.log('[ERRO] Falta o cookie do NFL.com: crie a propriedade do script NFL_COOKIE (Configurações do projeto → Propriedades do script).')
    return picks
  }

  Logger.log(`Buscando draft NFL.com | League: ${leagueId} | Ano: ${year} | Auction: ${isAuction}`)

  const options = {
    muteHttpExceptions: true,
    headers: {
      'User-Agent': 'Mozilla/5.0',
      'Cookie': cookie
    }
  }

  for (let page = 1; page <= totalPages; page++) {
    const tab = isAuction ? 'nomination' : 'round'
    const url = `https://fantasy.nfl.com/league/${leagueId}/history/${year}/draftresults?draftResultsDetail=${page}&draftResultsTab=${tab}&draftResultsType=results`

    try {
      const response = UrlFetchApp.fetch(url, options)
      if (response.getResponseCode() !== 200) {
        Logger.log(`[AVISO] Página ${page} retornou status ${response.getResponseCode()}`)
        break
      }

      const html = response.getContentText()
      const picksBeforePage = picks.length

      // Para auction (2014): split por isAuction
      // Para snake (2021+): split por <li class=""> ou <li class="odd"> etc
      let liParts = []

      if (isAuction) {
        liParts = html.split('<li class="isAuction')
      } else {
        // Snake draft — picks são <li com span class="count">
        liParts = html.split('<span class="count">')
        // Remove o primeiro elemento (antes da primeira pick)
        liParts.shift()
        // Reconstrói com o marcador para manter o mesmo fluxo
        liParts = liParts.map(p => '<span class="count">' + p)
      }

      for (let i = isAuction ? 1 : 0; i < liParts.length; i++) {
        const li = liParts[i]

        // Número da pick
        const pickNumMatch = li.match(/<span class="count">(\d+)\.<\/span>/)
        if (!pickNumMatch) continue
        const pickNum = parseInt(pickNumMatch[1])

        // Nome do jogador
        const playerMatch = li.match(/class="playerCard playerName playerNameFull[^"]*"[^>]*>([^<]+)</)
        if (!playerMatch) continue
        const player = playerMatch[1].trim()

        // Posição
        const posMatch = li.match(/<em>([A-Z/]+)\s*-\s*[A-Z]+<\/em>/)
        let pos = posMatch ? posMatch[1].trim() : ''
        if (pos === 'D/ST' || pos === 'DST') pos = 'DEF'

        // Time
        const teamMatch = li.match(/class="teamName teamId-\d+"[^>]*>([^<]+)</)
        const rawTeam = teamMatch ? teamMatch[1].trim() : ''
        const team = DRAFT_NFL_TEAM_MAP[rawTeam] || rawTeam

        // Round
        const numTeams = 10
        const round = Math.ceil(pickNum / numTeams)

        if (!player || !team) continue

        picks.push({
          season: year,
          round: round,
          pick: pickNum,
          team: team,
          player: player,
          position: pos
        })

        Logger.log(`Pick ${pickNum} | R${round} | ${team} | ${player} | ${pos}`)
      }

      if (picks.length === picksBeforePage) {
        Logger.log(`Página ${page} sem picks novas — encerrando.`)
        break
      }

      Utilities.sleep(300)

    } catch (e) {
      Logger.log(`[ERRO] Página ${page}: ${e.message}`)
    }
  }

  picks.sort((a, b) => a.pick - b.pick)
  Logger.log(`Total: ${picks.length} picks encontradas`)
  return picks
}

// =============================================================================
// SLEEPER
// =============================================================================

function fetchSleeperEndpoint(endpoint) {
  const base = 'https://api.sleeper.app/v1'
  const response = UrlFetchApp.fetch(base + endpoint, { muteHttpExceptions: true })
  if (response.getResponseCode() !== 200) return null
  return JSON.parse(response.getContentText())
}

function fetchSleeperDraft(year) {
  const picks = []

  if (typeof ligaDoSleeperPorAno2026_ !== 'function') {
    Logger.log('[ERRO] Precisa do rotina-semanal-2026.gs no mesmo projeto (ele acha a liga do Sleeper de cada ano).')
    return picks
  }
  const leagueId = ligaDoSleeperPorAno2026_(year)
  if (!leagueId) {
    Logger.log(`[ERRO] Não achei a liga de ${year} no Sleeper. Ela já foi renovada?`)
    return picks
  }

  const drafts = fetchSleeperEndpoint(`/league/${leagueId}/drafts`)
  if (!drafts || drafts.length === 0) {
    Logger.log('[ERRO] Não foi possível buscar os drafts do Sleeper.')
    return picks
  }

  const draft = drafts.find(d => String(d.season) === String(year)) || drafts[0]
  if (!draft) {
    Logger.log('[ERRO] Draft não encontrado.')
    return picks
  }

  Logger.log(`Liga: ${leagueId} | Draft ID: ${draft.draft_id} | Season: ${draft.season} | Status: ${draft.status}`)
  if (draft.status !== 'complete') {
    Logger.log(`[AVISO] O draft de ${year} ainda não terminou no Sleeper (status: ${draft.status}). Rode de novo quando ele acabar.`)
    return picks
  }

  const draftPicks = fetchSleeperEndpoint(`/draft/${draft.draft_id}/picks`)
  if (!draftPicks || draftPicks.length === 0) {
    Logger.log('[ERRO] Nenhuma pick encontrada.')
    return picks
  }

  // Rookie que ainda não está na _PLAYER_CACHE: atualiza a aba antes
  if (typeof garanteJogadoresNoCache2026_ === 'function') garanteJogadoresNoCache2026_(draftPicks.map(p => p.player_id), getDraftPlayerDict())
  const playerDict = getDraftPlayerDict()
  // Mesmos números de roster da importação semanal (SLEEPER_TEAM_MAP_2026)
  const teamMap = typeof SLEEPER_TEAM_MAP_2026 !== 'undefined' ? SLEEPER_TEAM_MAP_2026 : {}

  draftPicks.forEach(pick => {
    const rosterId = pick.roster_id || pick.draft_slot
    const teamName = teamMap[rosterId] || `Team_${rosterId}`
    const playerInfo = playerDict[pick.player_id] || { name: `ID:${pick.player_id}`, pos: '' }
    let pos = (playerInfo.pos || '').toUpperCase()
    if (pos === 'DST') pos = 'DEF'

    picks.push({
      season: year,
      round: pick.round,
      pick: pick.pick_no,
      team: teamName,
      player: playerInfo.name,
      position: pos
    })
  })

  picks.sort((a, b) => a.pick - b.pick)
  Logger.log(`${picks.length} picks encontradas no Sleeper.`)
  return picks
}

// Nome: coluna B da _PLAYER_CACHE (como sempre foi). Posição: pela coluna
// "position" do cabeçalho (antes era fixo na coluna F)
function getDraftPlayerDict() {
  const ss = SpreadsheetApp.getActiveSpreadsheet()
  const cacheSheet = ss.getSheetByName('_PLAYER_CACHE')
  if (!cacheSheet || cacheSheet.getLastRow() < 2) return {}
  const data = cacheSheet.getDataRange().getValues()
  const head = data[0].map(h => String(h || '').trim().toLowerCase())
  const iPos = head.indexOf('position') >= 0 ? head.indexOf('position') : (head.indexOf('pos') >= 0 ? head.indexOf('pos') : 5)
  const dict = {}
  for (let i = 1; i < data.length; i++) {
    dict[String(data[i][0])] = { name: data[i][1], pos: data[i][iPos] }
  }
  return dict
}

// =============================================================================
// UTILITÁRIOS
// =============================================================================

function clearDraftYear() {
  const year = draftYear_()
  const ss = SpreadsheetApp.getActiveSpreadsheet()
  const draftSheet = ss.getSheetByName('DRAFT_BOARD')
  if (!draftSheet || draftSheet.getLastRow() <= 1) return
  const data = draftSheet.getRange(2, 1, draftSheet.getLastRow() - 1, 1).getValues()
  for (let i = data.length - 1; i >= 0; i--) {
    if (parseInt(data[i][0]) === year) draftSheet.deleteRow(i + 2)
  }
  Logger.log(`Picks de ${year} removidas.`)
}

// =============================================================================
// FOTOS DO DRAFT DAY (Google Drive → aba DRAFT_FOTOS → página Draft)
// -----------------------------------------------------------------------------
// 1. No Drive, pasta "Tapitas League - Fotos do Draft", com uma subpasta por
//    ano (ex.: "2027"). Rode criaPastaFotosDoDraft() uma vez para criar a pasta
//    do ano atual; o log mostra o link.
// 2. Jogue as fotos na pasta do ano. A automação (9h e 15h) coloca cada foto
//    na aba DRAFT_FOTOS (Season | Arquivo | Foto | Legenda | Ordem | Mostrar) e
//    deixa o arquivo visível por link (só quem tem o link vê). Na mão:
//    sincronizaFotosDoDraft().
// 3. Na aba DRAFT_FOTOS: escreva a Legenda, mude a Ordem e ponha "não" em
//    Mostrar para esconder uma foto. Apagar a foto do Drive tira ela do site.
// Temporadas sem fotos na aba continuam com as fotos antigas do site.
// =============================================================================
const DRAFT_FOTOS_PASTA = 'Tapitas League - Fotos do Draft'
const DRAFT_FOTOS_ABA = 'DRAFT_FOTOS'
const DRAFT_FOTOS_HEADERS = ['Season', 'Arquivo', 'Foto', 'Legenda', 'Ordem', 'Mostrar', 'Id']

function pastaFotosDoDraft_() {
  const it = DriveApp.getFoldersByName(DRAFT_FOTOS_PASTA)
  return it.hasNext() ? it.next() : DriveApp.createFolder(DRAFT_FOTOS_PASTA)
}

function criaPastaFotosDoDraft() {
  const raiz = pastaFotosDoDraft_()
  const ano = String(draftYear_())
  const it = raiz.getFoldersByName(ano)
  const pasta = it.hasNext() ? it.next() : raiz.createFolder(ano)
  abaFotosDoDraft_()
  Logger.log(`[FOTOS DO DRAFT] Pasta de ${ano}: ${pasta.getUrl()} (jogue as fotos aqui).`)
}

function abaFotosDoDraft_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet()
  let sh = ss.getSheetByName(DRAFT_FOTOS_ABA)
  if (!sh) {
    sh = ss.insertSheet(DRAFT_FOTOS_ABA)
    sh.getRange(1, 1, 1, DRAFT_FOTOS_HEADERS.length).setValues([DRAFT_FOTOS_HEADERS]).setFontWeight('bold')
    sh.setFrozenRows(1)
  }
  return sh
}

function sincronizaFotosDoDraft() {
  const r = sincronizaFotosDoDraft_()
  Logger.log(`[FOTOS DO DRAFT] ${r.novas} foto(s) nova(s), ${r.removidas} removida(s).`)
}

function sincronizaFotosDoDraft_() {
  const it = DriveApp.getFoldersByName(DRAFT_FOTOS_PASTA)
  if (!it.hasNext()) return { novas: 0, removidas: 0 }
  const raiz = it.next()
  const sh = abaFotosDoDraft_()
  const values = sh.getDataRange().getValues()
  const h = values[0].map(v => String(v).trim())
  const col = k => h.indexOf(k)
  const iS = col('Season'), iA = col('Arquivo'), iF = col('Foto'), iO = col('Ordem'), iId = col('Id')
  const naAba = new Set(values.slice(1).map(r => String(r[iId] || '').trim()).filter(Boolean))
  const noDrive = new Set()
  const novas = []
  const anos = raiz.getFolders()
  while (anos.hasNext()) {
    const pasta = anos.next()
    const ano = parseInt(pasta.getName())
    if (!ano) continue
    const arquivos = []
    const files = pasta.getFiles()
    while (files.hasNext()) {
      const f = files.next()
      if (!/^image\//.test(f.getMimeType())) continue
      noDrive.add(f.getId())
      if (!naAba.has(f.getId())) arquivos.push(f)
    }
    arquivos.sort((a, b) => a.getName().localeCompare(b.getName(), undefined, { numeric: true }))
    const jaTem = values.slice(1).filter(r => parseInt(r[iS]) === ano).length
    arquivos.forEach((f, k) => {
      try { f.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW) } catch (e) { Logger.log(`[FOTOS DO DRAFT] Não consegui deixar ${f.getName()} visível por link: ${e.message}`) }
      const linha = h.map(() => '')
      linha[iS] = ano; linha[iA] = f.getName(); linha[iF] = `/api/pr-photo/${f.getId()}`; linha[iO] = jaTem + k + 1; linha[iId] = f.getId()
      novas.push(linha)
    })
  }
  // Foto apagada (ou tirada da pasta) no Drive: sai da aba
  let removidas = 0
  for (let i = values.length - 1; i >= 1; i--) {
    const id = String(values[i][iId] || '').trim()
    if (id && !noDrive.has(id)) { sh.deleteRow(i + 1); removidas++ }
  }
  if (novas.length) sh.getRange(sh.getLastRow() + 1, 1, novas.length, h.length).setValues(novas)
  return { novas: novas.length, removidas }
}
