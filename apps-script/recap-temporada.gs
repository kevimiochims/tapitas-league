// =============================================================================
// SEASON RECAP E DRAFT RECAP (IA)
// -----------------------------------------------------------------------------
// Dois textos por ano, escritos pelo Gemini com a mesma engrenagem da matéria
// da rodada (dossiê do site + LORE + PAUTA):
//   - SEASON RECAP: a recapitulação da temporada inteira, na página History
//     (coluna Season_Recap da GAME_FACTS_ALL, na linha da final do campeão).
//     Sai sozinho quando a final (Tapitas Bowl) é importada.
//   - DRAFT RECAP: o draft da temporada, com nota para cada time, na aba
//     Recap da página Draft (aba DRAFT_NOTES: Season | Note). Sai sozinho
//     quando o draft é importado para a DRAFT_BOARD.
// Os dois rodam dentro das "tarefas da temporada" (rotina-semanal-2026.gs),
// que a automação de IA chama às 9h e às 15h. Se o Gemini estiver sem cota,
// tenta de novo na execução seguinte. Texto já escrito nunca é sobrescrito:
// para refazer, apague a célula e rode de novo.
//
// NA MÃO (Executar):
//   geraSeasonRecap()  → temporada atual (ou RECAP_ANO_MANUAL)
//   geraDraftRecap()   → draft da temporada atual (ou RECAP_ANO_MANUAL)
// Para um ano antigo, ponha o ano em RECAP_ANO_MANUAL e volte para null depois.
//
// PAUTA DO EDITOR: na aba PAUTA, Produto = Temporada ou Draft.
//
// Fica no MESMO projeto do Apps Script dos recaps (usa recapConfig_,
// fetchDossie_, chamaGemini_, loreTexto_ e pautaItens_ do recaps-ia.gs).
// =============================================================================

const RECAP_ANO_MANUAL = null

const SEASON_RECAP_INSTRUCOES = `
Você é o editor-chefe da Tapitas News, o jornal da Tapitas League, uma liga de
fantasy football entre amigos que existe desde 2014. Escreva o SEASON RECAP: a
recapitulação da temporada inteira, que fica para sempre na página History.

FONTE: tudo o que você escrever tem que estar no DOSSIÊ. Não invente placares,
pontos, recordes, sequências nem fatos. Os números já vêm calculados e
verificados: escolha as melhores histórias e conte.

TOM: jornal esportivo bem-humorado, como a imprensa esportiva brasileira faz
num balanço de campeonato, com provocações leves entre os times. A LORE
(piadas internas e histórias do grupo) é o tempero: use quando encaixar, sem
forçar, respeitando a época de cada item e os itens "Proibido".

TAMANHO E ESTRUTURA: entre 900 e 1400 palavras, em português do Brasil, em
Markdown, com 4 a 6 intertítulos "## " criativos. Não escreva título no topo
(a página já tem). Roteiro:
  - abertura: o campeão e como a temporada terminou, já com o tamanho da
    conquista (ou da zebra);
  - a temporada regular: quem dominou, quem decepcionou, viradas na tabela,
    sequências, os jogos que marcaram;
  - os playoffs, rodada a rodada, até a final;
  - a briga para fugir do Unicórnio (a consolação) e quem ficou com ele;
  - destaques individuais (MVPs, maiores atuações) e recordes da liga
    batidos na temporada;
  - fecho: o que fica de herança para a próxima temporada.
Cite todos os 10 times pelo menos uma vez.

NÃO SE REPITA: cada jogo e cada número aparece uma vez só. Nunca use artigo
antes do nome da franquia ("Peytao venceu", não "O Peytao venceu").

RESPONDA SÓ COM O TEXTO EM MARKDOWN, sem comentários antes ou depois.
`

const DRAFT_RECAP_INSTRUCOES = `
Você é o editor-chefe da Tapitas News, o jornal da Tapitas League, uma liga de
fantasy football entre amigos que existe desde 2014 (draft snake, 2 QBs
titulares). Escreva o DRAFT RECAP: a análise do draft da temporada, com uma
nota para cada time, que fica na página do Draft.

FONTE: tudo o que você escrever tem que estar no DOSSIÊ (picks, posições,
times da NFL, rookies, tags, ADP e a campanha de cada time no ano anterior).
Não invente lesões, contratações, notícias nem números. O ADP é a referência
do mercado (ligas 2QB do Sleeper): pick bem depois do ADP é barganha, bem antes
é aposta. TAG é um jogador mantido da temporada anterior: comente a escolha da
tag, mas ela não conta como barganha do draft.

TOM: análise esportiva bem-humorada, com provocações leves entre os times. A
LORE é o tempero: use quando encaixar, respeitando os itens "Proibido".

TAMANHO E ESTRUTURA: entre 1000 e 1500 palavras, em português do Brasil, em
Markdown. Não escreva título no topo (a página já tem). Roteiro:
  - abertura curta (2 parágrafos): o tom geral do draft, as primeiras picks,
    as corridas por posição e o que mais chamou atenção;
  - "## Notas por time": um "### <Time> — Nota <A+ a F>" para CADA um dos
    times, na ordem da primeira pick, com 60 a 100 palavras: a estratégia, a
    melhor pick, a maior aposta e a expectativa para a temporada (como
    expectativa, nunca como fato);
  - "## Curiosidades": de 3 a 6 itens curtos em lista ("- ").
As notas têm que ser coerentes com o texto e variar de verdade (nem todo mundo
tira B). Nunca use artigo antes do nome da franquia.

RESPONDA SÓ COM O TEXTO EM MARKDOWN, sem comentários antes ou depois.
`

function anoRecap_() {
  return Number(RECAP_ANO_MANUAL) || Number(CONFIG_2026.YEAR)
}

function geraSeasonRecap() {
  const r = geraSeasonRecap_(anoRecap_(), { manual: true })
  Logger.log(`[SEASON RECAP] ${r.ok ? '✔' : '✖'} ${r.texto}`)
}

function geraDraftRecap() {
  const r = geraDraftRecap_(anoRecap_(), { manual: true })
  Logger.log(`[DRAFT RECAP] ${r.ok ? '✔' : '✖'} ${r.texto}`)
}

// Limpa a resposta do Gemini (cerca de código, título no topo)
function limpaMarkdown_(texto) {
  return String(texto || '')
    .replace(/^\s*```(?:markdown|md)?\s*/i, '').replace(/\s*```\s*$/, '')
    .replace(/^\s*#\s+[^\n]+\n+/, '')
    .trim()
}

// semanaLore: até que semana vale a LORE (a do draft é a semana 1)
function escreveTexto_(cfg, produto, dossie, ano, instrucoes, semanaLore) {
  const times = Object.keys(SLEEPER_TEAM_MAP_2026).map(k => SLEEPER_TEAM_MAP_2026[k])
  const lore = typeof loreTexto_ === 'function' ? loreTexto_(cfg, times, String(ano), String(semanaLore)) : ''
  const pauta = typeof pautaItens_ === 'function' ? pautaTexto_(pautaItens_(cfg, produto, String(ano), '', [])) : ''
  const r = chamaGemini_(cfg, instrucoes, `${dossie}${lore}${pauta}`, { reserva: GEMINI_RESERVA_LONGA_MS })
  const texto = limpaMarkdown_(r.texto)
  if (texto.split(/\s+/).length < 300) throw new Error(`texto curto demais (${texto.split(/\s+/).length} palavras)`)
  return { texto, modelo: r.modelo }
}

// ---------------------------------------------------------------------------
// SEASON RECAP → GAME_FACTS_ALL, coluna Season_Recap, na linha da final do campeão
// ---------------------------------------------------------------------------
function linhaSeasonRecap_(ano) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('GAME_FACTS_ALL')
  const values = sh.getDataRange().getValues()
  const h = values[0].map(v => String(v).trim())
  let iRecap = h.indexOf('Season_Recap')
  const linhas = values.map((r, i) => ({ r, i })).filter(x => x.i > 0 && parseInt(x.r[0]) === Number(ano))
  const final = linhas.find(x => String(x.r[9]).trim() === 'Tapitas Bowl' && String(x.r[6]).trim() === 'W')
  const jaTem = iRecap >= 0 && linhas.some(x => String(x.r[iRecap] || '').trim())
  return { sh, h, iRecap, final, jaTem }
}

function seasonRecapPendente_(ano) {
  const l = linhaSeasonRecap_(ano)
  return Boolean(l.final) && !l.jaTem
}

function geraSeasonRecap_(ano, opcoes) {
  const l = linhaSeasonRecap_(ano)
  if (!l.final) return { ok: false, texto: `a final de ${ano} ainda não está na GAME_FACTS_ALL` }
  if (l.jaTem) return { ok: true, texto: `${ano} já tem Season Recap (para refazer, apague a célula na coluna Season_Recap)` }
  const cfg = recapConfig_()
  const dossie = fetchDossie_(cfg, { season: String(ano), mode: 'season' })
  const r = escreveTexto_(cfg, 'temporada', dossie, ano, SEASON_RECAP_INSTRUCOES, 17)
  let iRecap = l.iRecap
  if (iRecap < 0) { iRecap = l.h.length; l.sh.getRange(1, iRecap + 1).setValue('Season_Recap') }
  l.sh.getRange(l.final.i + 1, iRecap + 1).setValue(r.texto)
  SpreadsheetApp.flush()
  const texto = `Season Recap de ${ano} gravado (${r.texto.split(/\s+/).length} palavras, ${r.modelo}).`
  if (!(opcoes && opcoes.manual) && typeof avisaPorEmail_ === 'function') {
    avisaPorEmail_(`Tapitas: Season Recap de ${ano}`, `${texto} Ele já aparece na página History. Para refazer, apague a célula da coluna Season_Recap na GAME_FACTS_ALL.\n\n${r.texto}`)
  }
  return { ok: true, texto }
}

// ---------------------------------------------------------------------------
// DRAFT RECAP → aba DRAFT_NOTES (Season | Note)
// ---------------------------------------------------------------------------
function abaDraftNotes_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet()
  let sh = ss.getSheetByName('DRAFT_NOTES')
  if (!sh) { sh = ss.insertSheet('DRAFT_NOTES'); sh.getRange(1, 1, 1, 2).setValues([['Season', 'Note']]) }
  const values = sh.getDataRange().getValues()
  const h = values[0].map(v => String(v).trim())
  return { sh, values, iS: h.indexOf('Season'), iN: h.indexOf('Note'), largura: h.length }
}

function draftRecapPendente_(ano) {
  if (typeof draftJaImportado2026_ !== 'function' || !draftJaImportado2026_(ano)) return false
  const a = abaDraftNotes_()
  if (a.iS < 0 || a.iN < 0) return false
  return !a.values.slice(1).some(r => parseInt(r[a.iS]) === Number(ano) && String(r[a.iN] || '').trim())
}

function geraDraftRecap_(ano, opcoes) {
  if (typeof draftJaImportado2026_ === 'function' && !draftJaImportado2026_(ano)) return { ok: false, texto: `o draft de ${ano} ainda não está na DRAFT_BOARD` }
  const a = abaDraftNotes_()
  if (a.iS < 0 || a.iN < 0) return { ok: false, texto: 'a aba DRAFT_NOTES precisa das colunas Season e Note' }
  const linha = a.values.findIndex((r, i) => i > 0 && parseInt(r[a.iS]) === Number(ano))
  if (linha > 0 && String(a.values[linha][a.iN] || '').trim()) return { ok: true, texto: `${ano} já tem Draft Recap (para refazer, apague a célula Note de ${ano} na DRAFT_NOTES)` }
  const cfg = recapConfig_()
  const dossie = fetchDossie_(cfg, { season: String(ano), mode: 'draft' })
  const r = escreveTexto_(cfg, 'draft', dossie, ano, DRAFT_RECAP_INSTRUCOES, 1)
  if (linha > 0) a.sh.getRange(linha + 1, a.iN + 1).setValue(r.texto)
  else {
    const nova = Array.from({ length: a.largura }, () => '')
    nova[a.iS] = Number(ano)
    nova[a.iN] = r.texto
    a.sh.getRange(a.sh.getLastRow() + 1, 1, 1, a.largura).setValues([nova])
  }
  SpreadsheetApp.flush()
  const texto = `Draft Recap de ${ano} gravado (${r.texto.split(/\s+/).length} palavras, ${r.modelo}).`
  if (!(opcoes && opcoes.manual) && typeof avisaPorEmail_ === 'function') {
    avisaPorEmail_(`Tapitas: Draft Recap de ${ano}`, `${texto} Ele já aparece na aba Recap da página Draft. Para refazer, apague a célula Note de ${ano} na DRAFT_NOTES.\n\n${r.texto}`)
  }
  return { ok: true, texto }
}
