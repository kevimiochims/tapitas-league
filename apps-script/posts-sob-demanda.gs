// =============================================================================
// MEME E NOTÍCIA QUANDO VOCÊ QUISER (menu "Tapitas" na planilha)
// -----------------------------------------------------------------------------
// Ao abrir a planilha aparece o menu Tapitas, ao lado de "Ajuda":
//   - Gerar meme agora…     → você escreve o assunto (ou deixa em branco para a
//                             IA escolher a história da última rodada) e, se
//                             quiser, cola o link de uma imagem sua (Drive ou
//                             internet; sem link, a IA desenha a charge).
//   - Gerar notícia agora…  → você escreve o assunto e o que aconteceu (o que
//                             você escrever é tratado como verdade), e, se
//                             quiser, o link de uma foto de capa.
//   - Publicar prévias      → publica na Tapitas News as prévias de meme e
//                             notícia que estão na aba MATERIAS_TESTE.
// Cada pedido vira uma PRÉVIA (aba MATERIAS_TESTE). O menu só anota o pedido;
// a geração roda sozinha logo depois e o link chega por e-mail. Gostou: menu Tapitas → Publicar prévias. Não gostou: apague a linha
// na MATERIAS_TESTE (e gere de novo, se quiser). No meme vão duas charges: para
// publicar a 2ª, apague a 1ª da célula imageUrl (o que vem antes do |).
//
// Leva de 2 a 6 min (o Gemini escreve; a Cloudflare desenha a charge). Se der
// erro (cota do Gemini, por exemplo), o e-mail avisa: peça de novo mais tarde.
// Os memes e matérias automáticos da rodada continuam iguais.
//
// Usa funções do recaps-ia.gs, materia-semanal.gs e meme-semanal.gs (mesmo
// projeto).
// =============================================================================

const NOTICIA_CATEGORIA = 'Notícia'

const NOTICIA_INSTRUCOES = `
Você é o editor-chefe da Tapitas News, o jornal da Tapitas League, uma liga de
fantasy football entre amigos que existe desde 2014. Escreva uma NOTÍCIA sobre o
ASSUNTO ESCOLHIDO PELO EDITOR.

FONTE: o que o editor escreveu é verdade e é o centro da notícia. O DOSSIÊ da
última rodada e a LORE são contexto: use só o que tiver a ver com o assunto.
Não invente placares, números, falas nem fatos que não estejam no assunto, no
dossiê ou na LORE.

TOM: jornal esportivo bem-humorado, com provocações leves entre amigos. A LORE
(piadas internas) é o tempero, respeitando a época de cada item e os itens
"Proibido".

TAMANHO: de 250 a 600 palavras, em português do Brasil, em Markdown, com 1 a 3
intertítulos "## " se o texto pedir. Nunca use artigo antes do nome da
franquia ("Peytao venceu", não "O Peytao venceu").

RESPOSTA, exatamente neste formato:
TÍTULO: (título curto e forte, sem aspas)
LINHA FINA: (uma frase que complementa o título)
---
(o texto em Markdown)
`

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Tapitas')
    .addItem('Gerar meme agora…', 'menuGerarMeme')
    .addItem('Gerar notícia agora…', 'menuGerarNoticia')
    .addSeparator()
    .addItem('Publicar prévias', 'menuPublicarPrevias')
    .addToUi()
}

function carimboPost_() {
  return Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'yyyyMMdd-HHmm')
}

// Pergunta na planilha; null se a pessoa cancelar
function pergunta_(titulo, texto) {
  const ui = SpreadsheetApp.getUi()
  const r = ui.prompt(titulo, texto, ui.ButtonSet.OK_CANCEL)
  return r.getSelectedButton() === ui.Button.OK ? String(r.getResponseText() || '').trim() : null
}

// -----------------------------------------------------------------------------
// Fila: o menu só anota o pedido e volta na hora; a geração roda logo depois,
// sozinha (gatilho de 1 vez), e o link chega por e-mail. Assim a planilha não
// fica presa esperando o Gemini (o que estourava o tempo máximo do Google) e
// não depende de janela HTML (que falha com mais de uma conta Google logada).
// -----------------------------------------------------------------------------
const POSTS_FILA_PROP = 'POSTS_SOB_DEMANDA_FILA'
const POSTS_FILA_HANDLER = 'processaPedidosDePost'

function filaPosts_() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty(POSTS_FILA_PROP) || '[]') } catch (e) { return [] }
}

function salvaFilaPosts_(fila) {
  const props = PropertiesService.getScriptProperties()
  if (fila.length) props.setProperty(POSTS_FILA_PROP, JSON.stringify(fila))
  else props.deleteProperty(POSTS_FILA_PROP)
}

function agendaFilaPosts_() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === POSTS_FILA_HANDLER).forEach(t => ScriptApp.deleteTrigger(t))
  ScriptApp.newTrigger(POSTS_FILA_HANDLER).timeBased().after(60 * 1000).create()
}

function enfileiraPost_(pedido) {
  const lock = LockService.getScriptLock()
  lock.waitLock(20000)
  try {
    const fila = filaPosts_()
    fila.push(Object.assign({ pedidoEm: new Date().toISOString() }, pedido))
    salvaFilaPosts_(fila)
    agendaFilaPosts_()
  } finally {
    lock.releaseLock()
  }
}

// Roda pelo gatilho: gera um pedido por vez e manda o link por e-mail
function processaPedidosDePost() {
  const lock = LockService.getScriptLock()
  if (!lock.tryLock(1000)) { agendaFilaPosts_(); return }
  let pedido
  try {
    ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === POSTS_FILA_HANDLER).forEach(t => ScriptApp.deleteTrigger(t))
    const fila = filaPosts_()
    pedido = fila.shift()
    salvaFilaPosts_(fila)
    if (fila.length) agendaFilaPosts_()
  } finally {
    lock.releaseLock()
  }
  if (!pedido) return
  const tipo = pedido.tipo === 'noticia' ? 'a notícia' : 'o meme'
  const email = Session.getEffectiveUser().getEmail()
  try {
    const r = comNovaTentativa_(() => pedido.tipo === 'noticia' ? geraNoticiaLivre_(pedido.assunto, pedido.imagem) : geraMemeLivre_(pedido.assunto, pedido.imagem))
    MailApp.sendEmail(email, `Tapitas: ${pedido.tipo === 'noticia' ? 'notícia pronta' : 'meme pronto'} para ver`,
      `"${r.titulo}"\n\nPrévia: ${r.link}\n\nGostou: na planilha, menu Tapitas → Publicar prévias.\nNão gostou: apague a linha na aba MATERIAS_TESTE.`)
  } catch (e) {
    Logger.log(`[POST] Não consegui gerar ${tipo}: ${e && e.stack || e}`)
    MailApp.sendEmail(email, `Tapitas: não consegui gerar ${tipo}`,
      `Assunto pedido: ${pedido.assunto || '(a IA escolhe)'}\n\nErro: ${e && e.message || e}\n\nSe for falta de cota do Gemini ou da Cloudflare, ou uma falha do Google Planilhas, peça de novo em alguns minutos pelo menu Tapitas. O detalhe fica em Execuções, no Apps Script.`)
  }
}

// Falha temporária do Google ao acessar a planilha: tenta de novo uma vez
function comNovaTentativa_(fn) {
  try {
    return fn()
  } catch (e) {
    if (!/Planilhas|Spreadsheets|Service.*failed|falha ao acessar/i.test(String(e && e.message))) throw e
    Logger.log(`[POST] Falha temporária do Google (${e.message}); tentando de novo em 5 s.`)
    Utilities.sleep(5000)
    SpreadsheetApp.flush()
    return fn()
  }
}

const POSTS_AVISO_FILA = 'Pedido anotado! Fica pronto em 2 a 6 minutos e o link chega no seu e-mail (a prévia também aparece na aba MATERIAS_TESTE). Pode fechar esta janela e continuar usando a planilha.'

function menuGerarMeme() {
  const assunto = pergunta_('Gerar meme', 'Sobre o que é o meme? Conte a piada ou o que aconteceu.\n(Em branco: a IA escolhe a história mais engraçada da última rodada.)')
  if (assunto === null) return
  const imagem = pergunta_('Gerar meme', 'Link de uma imagem sua (Drive ou internet), se quiser usar no lugar da charge.\n(Em branco: a IA desenha a charge.)')
  if (imagem === null) return
  enfileiraPost_({ tipo: 'meme', assunto, imagem })
  SpreadsheetApp.getUi().alert(POSTS_AVISO_FILA)
}

function menuGerarNoticia() {
  const assunto = pergunta_('Gerar notícia', 'Qual é a notícia? Escreva o assunto e o que aconteceu (o que você escrever é tratado como verdade).')
  if (!assunto) return
  const imagem = pergunta_('Gerar notícia', 'Link de uma foto para a capa (Drive ou internet), se quiser.\n(Em branco: sem foto de capa.)')
  if (imagem === null) return
  enfileiraPost_({ tipo: 'noticia', assunto, imagem })
  SpreadsheetApp.getUi().alert(POSTS_AVISO_FILA)
}

function menuPublicarPrevias() {
  const n = comNovaTentativa_(() => publicaPostsLivres_())
  SpreadsheetApp.getUi().alert(n ? `${n} post(s) publicado(s) na Tapitas News.` : 'Nenhuma prévia de meme ou notícia nova para publicar (aba MATERIAS_TESTE).')
}

// -----------------------------------------------------------------------------
// Geração
// -----------------------------------------------------------------------------
function geraMemeLivre_(assunto, imagem) {
  const { season, week } = ultimaRodadaFechada_()
  if (!season) throw new Error('não achei nenhuma rodada fechada na GAME_FACTS_ALL')
  return geraMeme_(season, week, true, { assunto, imagem, slug: `teste-meme-livre-${carimboPost_()}` })
}

function geraNoticiaLivre_(assunto, imagem) {
  const cfg = recapConfig_()
  const { season, week } = ultimaRodadaFechada_()
  const dossie = season ? buscaTexto_(`${cfg.site}/api/recap/context?season=${encodeURIComponent(season)}&week=${encodeURIComponent(week)}&mode=week${cfg.token ? `&token=${encodeURIComponent(cfg.token)}` : ''}`) : ''
  const times = Object.keys(SLEEPER_TEAM_MAP_2026).map(k => SLEEPER_TEAM_MAP_2026[k])
  const slug = `teste-noticia-${carimboPost_()}`
  const capa = imagem ? imagemParaSite_(imagem, slug) : ''
  const texto = [
    `## ASSUNTO ESCOLHIDO PELO EDITOR (OBRIGATÓRIO; o que o editor afirma é verdade)\n${assunto}`,
    '',
    dossie ? `## CONTEXTO: DOSSIÊ DA ÚLTIMA RODADA (${season}, semana ${week})\n${dossie}` : '',
    season ? loreTexto_(cfg, times, season, week) : '',
  ].join('\n')
  const { texto: resposta, modelo } = chamaGemini_(cfg, NOTICIA_INSTRUCOES, texto, { reserva: typeof GEMINI_RESERVA_LONGA_MS === 'number' ? GEMINI_RESERVA_LONGA_MS : 0 })
  const n = parseMateria_(resposta)
  if (!n.titulo || n.corpo.length < 300) throw new Error(`resposta do Gemini fora do formato: ${String(resposta).slice(0, 300)}`)
  gravaMateria_(MATERIA_ABA_TESTE, {
    title: n.titulo,
    subtitle: n.linhaFina,
    slug,
    category: NOTICIA_CATEGORIA,
    date: `'${Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'yyyy-MM-dd')}`,
    imageUrl: capa,
    content: n.corpo,
    author: MATERIA_AUTOR,
  }, true)
  Logger.log(`[NOTÍCIA] "${n.titulo}" (${n.corpo.split(/\s+/).length} palavras, ${modelo}). Prévia: ${cfg.site}/news/${slug}`)
  return { slug, titulo: n.titulo, link: `${cfg.site}/news/${slug}` }
}

// Publica as prévias de meme e notícia sob demanda (a data é a de hoje)
function publicaPostsLivres_() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(MATERIA_ABA_TESTE)
  if (!sh || sh.getLastRow() < 2) return 0
  const [h, ...rows] = sh.getDataRange().getValues()
  const head = h.map(x => semAcento_(String(x).trim()))
  const col = k => head.findIndex(x => MATERIA_COLUNAS[k].map(semAcento_).includes(x))
  const publicadas = slugsDaAba_(MATERIA_ABA)
  let n = 0
  rows.forEach(r => {
    const teste = String(r[col('slug')] || '').trim()
    if (!/^teste-(meme-livre|noticia)-/.test(teste)) return
    const slug = teste.replace(/^teste-/, '')
    if (publicadas.has(slug)) return
    gravaMateria_(MATERIA_ABA, {
      title: String(r[col('title')] || ''),
      subtitle: col('subtitle') >= 0 ? String(r[col('subtitle')] || '') : '',
      slug,
      category: String(r[col('category')] || '') || NOTICIA_CATEGORIA,
      date: new Date(),
      imageUrl: imagemColadaParaSite_(String(r[col('imageUrl')] || '').split('|')[0], slug),
      content: typeof midiasDoTextoParaSite_ === 'function' ? midiasDoTextoParaSite_(String(r[col('content')] || ''), slug) : String(r[col('content')] || ''),
      author: col('author') >= 0 ? String(r[col('author')] || '') || MATERIA_AUTOR : MATERIA_AUTOR,
    }, false)
    n++
  })
  if (n && typeof avisaSiteNovaNoticia_ === 'function') avisaSiteNovaNoticia_()
  return n
}
