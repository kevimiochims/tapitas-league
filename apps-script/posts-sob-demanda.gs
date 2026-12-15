// =============================================================================
// MEME E NOTÍCIA QUANDO VOCÊ QUISER (menu "Tapitas" na planilha)
// -----------------------------------------------------------------------------
// Ao abrir a planilha aparece o menu Tapitas, ao lado de "Ajuda":
//   - Gerar meme agora…     → você escreve o assunto (ou deixa em branco para a
//                             IA escolher a história da última rodada) e, se
//                             quiser, cola o link de uma imagem sua (Drive ou
//                             internet; sem link, a IA desenha a charge).
//   - Gerar notícia agora…  → você escreve o assunto e o que aconteceu (o que
//                             você escrever é tratado como verdade) e escolhe
//                             a capa: o link de uma foto sua, CHARGE para a IA
//                             desenhar uma charge da notícia, ou em branco
//                             (sem capa).
//   - Publicar prévias      → publica na Tapitas News as prévias de meme e
//                             notícia que estão na aba MATERIAS_TESTE.
// Cada pedido vira uma PRÉVIA (aba MATERIAS_TESTE). O menu só anota o pedido;
// a geração roda sozinha logo depois e o link chega por e-mail. Gostou: menu Tapitas → Publicar prévias. Não gostou: apague a linha
// na MATERIAS_TESTE (e gere de novo, se quiser). Com charge (meme ou notícia), vão duas versões: para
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

// Tamanho do texto escolhido no site (em palavras). Sem escolha (menu da
// planilha), fica o de sempre: meme de 120 a 250 e notícia de 250 a 600.
const TAMANHOS_POST = { curto: [80, 150], medio: [200, 350], longo: [450, 700] }

function faixaDeTamanho_(tamanho) {
  const faixa = TAMANHOS_POST[tamanho]
  return faixa ? `${faixa[0]} a ${faixa[1]} palavras` : ''
}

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

TAMANHO: {{TAMANHO}}, em português do Brasil, em Markdown, com 1 a 3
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
  if (pedido.tipo === 'charge') return processaChargeNova_(pedido)
  // O Google corta a execução em 6 min sem aviso (o Gemini às vezes leva 3).
  // Por isso o pedido fica anotado como "em andamento" e um gatilho de
  // conferência, 7 min depois, manda o e-mail se esta execução não mandou.
  pedido.inicio = Date.now()
  pedido.slug = `teste-${pedido.tipo === 'noticia' ? 'noticia' : 'meme-livre'}-${carimboPost_()}${pedido.id ? `-${pedido.id}` : ''}`
  estadoPedido_(pedido.id, { estado: 'gerando', slug: pedido.slug })
  PropertiesService.getScriptProperties().setProperty(POSTS_ANDAMENTO_PROP, JSON.stringify(pedido))
  ScriptApp.newTrigger(POSTS_CONFERE_HANDLER).timeBased().after(7 * 60 * 1000).create()
  try {
    const r = comNovaTentativa_(() => pedido.tipo === 'noticia' ? geraNoticiaLivre_(pedido.assunto, pedido.imagem, pedido.charge, pedido.slug, pedido.tamanho, pedido.cena) : geraMemeLivre_(pedido.assunto, pedido.imagem, pedido.slug, pedido.tamanho, pedido.cena))
    pedido.titulo = r && r.titulo
    avisaPostPronto_(pedido)
  } catch (e) {
    Logger.log(`[POST] Não consegui gerar ${nomeDoPost_(pedido)}: ${e && e.stack || e}`)
    avisaPostFalhou_(pedido, e && e.message || String(e))
  }
}

const POSTS_ANDAMENTO_PROP = 'POSTS_SOB_DEMANDA_ANDAMENTO'
const POSTS_CONFERE_HANDLER = 'conferePedidoDePost'

function nomeDoPost_(pedido) {
  return pedido.tipo === 'noticia' ? 'a notícia' : 'o meme'
}

function linkDoPost_(pedido) {
  const site = (PropertiesService.getScriptProperties().getProperty('SITE_URL') || '').replace(/\/+$/, '')
  return `${site}/news/${pedido.slug}`
}

function avisaPostPronto_(pedido) {
  PropertiesService.getScriptProperties().deleteProperty(POSTS_ANDAMENTO_PROP)
  estadoPedido_(pedido.id, { estado: 'pronto', titulo: pedido.titulo || '' })
  if (pedido.origem === 'site') return // o site mostra a prévia na hora
  const titulo = pedido.titulo || ''
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), `Tapitas: ${pedido.tipo === 'noticia' ? 'notícia pronta' : 'meme pronto'} para ver`,
    `${titulo ? `"${titulo}"\n\n` : ''}Prévia: ${linkDoPost_(pedido)}\n\nGostou: na planilha, menu Tapitas → Publicar prévias.\nNão gostou: apague a linha na aba MATERIAS_TESTE.\nCom charge, vão duas versões e é publicada a 1ª: para usar a 2ª, apague a 1ª da célula imageUrl (o que vem antes do |).`)
}

function avisaPostFalhou_(pedido, erro) {
  PropertiesService.getScriptProperties().deleteProperty(POSTS_ANDAMENTO_PROP)
  estadoPedido_(pedido.id, { estado: 'erro', erro: String(erro).slice(0, 500) })
  if (pedido.origem === 'site') return
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), `Tapitas: não consegui gerar ${nomeDoPost_(pedido)}`,
    `Assunto pedido: ${pedido.assunto || '(a IA escolhe)'}\n\nErro: ${erro}\n\nSe for falta de cota do Gemini ou da Cloudflare, ou uma falha do Google Planilhas, peça de novo em alguns minutos pelo menu Tapitas. O detalhe fica em Execuções, no Apps Script.`)
}

// Gatilho de conferência: se a geração foi cortada pelo Google antes do e-mail
function conferePedidoDePost() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === POSTS_CONFERE_HANDLER).forEach(t => ScriptApp.deleteTrigger(t))
  const salvo = PropertiesService.getScriptProperties().getProperty(POSTS_ANDAMENTO_PROP)
  if (!salvo) return
  const pedido = JSON.parse(salvo)
  // Outro pedido da fila ainda está rodando: confere de novo quando ele estourar o limite
  const falta = (pedido.inicio || 0) + 6.5 * 60 * 1000 - Date.now()
  if (falta > 0) { ScriptApp.newTrigger(POSTS_CONFERE_HANDLER).timeBased().after(Math.max(60 * 1000, falta)).create(); return }
  if (pedido.tipo === 'charge') {
    PropertiesService.getScriptProperties().deleteProperty(POSTS_ANDAMENTO_PROP)
    estadoPedido_(pedido.id, { desenhando: false, aviso: 'A charge nova demorou demais e o Google cortou. Tente de novo.' })
    return
  }
  if (slugsDaAba_(MATERIA_ABA_TESTE).has(pedido.slug)) avisaPostPronto_(pedido)
  else avisaPostFalhou_(pedido, 'o Google cortou a execução por tempo (passou de 6 minutos; o Gemini ou a Cloudflare demoraram demais)')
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

// Resposta da pergunta da imagem: "charge" (ou "meme") pede a charge da IA;
// um link usa a sua foto; em branco fica o padrão de cada menu
function escolhaImagem_(resposta, padraoCharge) {
  const r = String(resposta || '').trim()
  if (!r) return { imagem: '', charge: padraoCharge }
  if (/^(charge|meme|desenh)/i.test(r)) return { imagem: '', charge: true }
  return { imagem: r, charge: false }
}

function menuGerarMeme() {
  const assunto = pergunta_('Gerar meme', 'Sobre o que é o meme? Conte a piada ou o que aconteceu (pode colar uma notícia inteira).\n(Em branco: a IA escolhe a história mais engraçada da última rodada.)')
  if (assunto === null) return
  const resposta = pergunta_('Gerar meme', 'Imagem do meme:\n- cole o link de uma foto sua (Drive ou internet), ou\n- deixe em branco (ou escreva CHARGE) para a IA desenhar a charge.')
  if (resposta === null) return
  enfileiraPost_(Object.assign({ tipo: 'meme', assunto }, escolhaImagem_(resposta, true)))
  SpreadsheetApp.getUi().alert(POSTS_AVISO_FILA)
}

function menuGerarNoticia() {
  const assunto = pergunta_('Gerar notícia', 'Qual é a notícia? Escreva o assunto e o que aconteceu (o que você escrever é tratado como verdade).')
  if (!assunto) return
  const resposta = pergunta_('Gerar notícia', 'Capa da notícia:\n- cole o link de uma foto sua (Drive ou internet), ou\n- escreva CHARGE para a IA desenhar uma charge (meme) da notícia, ou\n- deixe em branco para ficar sem capa.')
  if (resposta === null) return
  enfileiraPost_(Object.assign({ tipo: 'noticia', assunto }, escolhaImagem_(resposta, false)))
  SpreadsheetApp.getUi().alert(POSTS_AVISO_FILA)
}

function menuPublicarPrevias() {
  const n = comNovaTentativa_(() => publicaPostsLivres_())
  SpreadsheetApp.getUi().alert(n ? `${n} post(s) publicado(s) na Tapitas News.` : 'Nenhuma prévia de meme ou notícia nova para publicar (aba MATERIAS_TESTE).')
}

// -----------------------------------------------------------------------------
// Geração
// -----------------------------------------------------------------------------
function geraMemeLivre_(assunto, imagem, slug, tamanho, cena) {
  const { season, week } = ultimaRodadaFechada_()
  if (!season) throw new Error('não achei nenhuma rodada fechada na GAME_FACTS_ALL')
  return geraMeme_(season, week, true, { assunto, imagem, slug: slug || `teste-meme-livre-${carimboPost_()}`, tamanho: faixaDeTamanho_(tamanho), cena: String(cena || '').trim() })
}

// Pedido extra quando a notícia leva charge: a cena vem na mesma resposta
const NOTICIA_PEDIDO_CHARGE = `
A NOTÍCIA TAMBÉM LEVA UMA CHARGE (meme desenhado) NA CAPA. Depois do texto, na
ÚLTIMA linha, escreva "CENA: " e a cena em INGLÊS, de 2 a 4 frases, para um
desenhista que não sabe nada de fantasy football:
  - no máximo 2 personagens, escolhidos entre os MASCOTES (copie a descrição
    deles exatamente, sem citar o nome do time);
  - uma ação clara e engraçada que conte a piada da notícia sozinha;
  - cenário simples; nada de texto, placar, número ou palavra escrita na cena,
    e nenhum objeto que costuma ter escrita (placas, cartazes, papéis, telas).
`

function geraNoticiaLivre_(assunto, imagem, charge, slugPedido, tamanho, cenaPedida) {
  const cfg = recapConfig_()
  const { season, week } = ultimaRodadaFechada_()
  const dossie = season ? buscaTexto_(`${cfg.site}/api/recap/context?season=${encodeURIComponent(season)}&week=${encodeURIComponent(week)}&mode=week${cfg.token ? `&token=${encodeURIComponent(cfg.token)}` : ''}`) : ''
  const times = Object.keys(SLEEPER_TEAM_MAP_2026).map(k => SLEEPER_TEAM_MAP_2026[k])
  const slug = slugPedido || `teste-noticia-${carimboPost_()}`
  const capa = imagem ? imagemParaSite_(imagem, slug) : ''
  const texto = [
    `## ASSUNTO ESCOLHIDO PELO EDITOR (OBRIGATÓRIO; o que o editor afirma é verdade)\n${assunto}`,
    '',
    dossie ? `## CONTEXTO: DOSSIÊ DA ÚLTIMA RODADA (${season}, semana ${week})\n${dossie}` : '',
    season ? loreTexto_(cfg, times, season, week) : '',
    charge && !capa && cenaPedida ? `\n## CHARGE PEDIDA PELO EDITOR (a cena tem que mostrar isto; adapte com os mascotes)\n${String(cenaPedida).trim()}` : '',
    charge && !capa ? `\n## MASCOTES (para a cena da charge; copie a descrição em inglês)\n${Object.keys(MEME_MASCOTES).map(t => `- ${t}: ${MEME_MASCOTES[t]}`).join('\n')}` : '',
  ].join('\n')
  const instrucoes = NOTICIA_INSTRUCOES.replace('{{TAMANHO}}', `de ${faixaDeTamanho_(tamanho) || '250 a 600 palavras'}`) + (charge && !capa ? NOTICIA_PEDIDO_CHARGE : '')
  const { texto: resposta, modelo } = chamaGemini_(cfg, instrucoes, texto, { reserva: typeof GEMINI_RESERVA_LONGA_MS === 'number' ? GEMINI_RESERVA_LONGA_MS : 0 })
  const n = parseMateria_(resposta)
  const cena = ((n.corpo.match(/^\s*\**CENA:?\**:?\s*(.+)$/im) || [])[1] || '').trim()
  n.corpo = n.corpo.replace(/^\s*\**CENA:?\**:?\s*.+$/im, '').trim()
  if (!n.titulo || n.corpo.length < 300) throw new Error(`resposta do Gemini fora do formato: ${String(resposta).slice(0, 300)}`)
  // Charge na capa: duas versões (na prévia passam como carrossel; ao publicar
  // vai a 1ª, então apague a que não quiser da célula imageUrl)
  let imagens = capa ? [capa] : []
  if (charge && !capa) {
    if (!cena) Logger.log('[NOTÍCIA] O Gemini não mandou a CENA: a notícia sai sem charge.')
    else {
      const enquadramentos = [' Wide shot showing the whole scene.', ' Close-up on the characters\' faces and reactions.']
      enquadramentos.forEach((e, i) => {
        const blob = desenhaCharge_(MEME_ESTILO + cena + e + MEME_SEM_TEXTO)
        if (blob) imagens.push(salvaImagemMeme_(blob.setName(`${slug}-${i + 1}.jpg`), cfg.site))
      })
      if (!imagens.length) Logger.log('[NOTÍCIA] A Cloudflare não devolveu a charge: a notícia sai sem capa.')
    }
  }
  gravaMateria_(MATERIA_ABA_TESTE, {
    title: n.titulo,
    subtitle: n.linhaFina,
    slug,
    category: NOTICIA_CATEGORIA,
    date: `'${Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'yyyy-MM-dd')}`,
    imageUrl: imagens.join('|'),
    content: n.corpo,
    author: MATERIA_AUTOR,
  }, true)
  Logger.log(`[NOTÍCIA] "${n.titulo}" (${n.corpo.split(/\s+/).length} palavras, ${modelo}${charge && cena && !capa ? `, charge: ${cena}` : ''}). Prévia: ${cfg.site}/news/${slug}`)
  return { slug, titulo: n.titulo, link: `${cfg.site}/news/${slug}` }
}

// Publica as prévias de meme e notícia sob demanda (a data é a de hoje).
// filtro (opcional, pedido do site): { slug, imagem (nº da charge escolhida, 0 ou 1), autor }
function publicaPostsLivres_(filtro) {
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
    if (filtro && teste !== filtro.slug) return
    const slug = teste.replace(/^teste-/, '')
    if (publicadas.has(slug)) return
    gravaMateria_(MATERIA_ABA, {
      title: String(r[col('title')] || ''),
      subtitle: col('subtitle') >= 0 ? String(r[col('subtitle')] || '') : '',
      slug,
      category: String(r[col('category')] || '') || NOTICIA_CATEGORIA,
      date: new Date(),
      imageUrl: imagemColadaParaSite_(escolheImagem_(String(r[col('imageUrl')] || ''), filtro && filtro.imagem), slug),
      content: typeof midiasDoTextoParaSite_ === 'function' ? midiasDoTextoParaSite_(String(r[col('content')] || ''), slug) : String(r[col('content')] || ''),
      author: (filtro && filtro.autor) || (col('author') >= 0 ? String(r[col('author')] || '') || MATERIA_AUTOR : MATERIA_AUTOR),
    }, false)
    n++
  })
  if (n && typeof avisaSiteNovaNoticia_ === 'function') avisaSiteNovaNoticia_()
  return n
}

function escolheImagem_(celula, indice) {
  if (Number(indice) < 0) return ''
  const imagens = String(celula || '').split('|').map(x => x.trim()).filter(Boolean)
  return imagens[Math.min(Math.max(Number(indice) || 0, 0), Math.max(imagens.length - 1, 0))] || ''
}

// =============================================================================
// GERADOR NO SITE (tapitasleague.vercel.app/news/publicar)
// -----------------------------------------------------------------------------
// O site manda os pedidos para cá (doPost, App da Web) com um token que só o
// site e este script conhecem. Faz o mesmo que o menu Tapitas: anota o pedido
// na fila, gera a prévia e o site mostra o resultado (sem e-mail). Quem pede
// escolhe a charge e publica ou descarta pelo próprio site.
//
// COMO LIGAR (uma vez só):
//   1. Rode criaTokenDoSite() e copie o token que aparece no log.
//   2. Implantar → Gerenciar implantações. Se já houver um "App da Web", edite
//      (lápis) e escolha Versão: Nova versão. Se não houver: Nova implantação →
//      App da Web, Executar como: Eu, Quem pode acessar: Qualquer pessoa.
//      Copie a URL do App da Web (termina em /exec).
//   3. Na Vercel (Settings → Environment Variables) crie POSTS_SCRIPT_URL (a
//      URL), POSTS_TOKEN (o token) e POSTS_SENHA (a senha que a galera da liga
//      digita no site para publicar). Depois, Redeploy.
// Sempre que mudar este arquivo, repita só o passo 2 (Nova versão).
// =============================================================================

const POSTS_PEDIDO_PREFIXO = 'POST_PEDIDO_'

function criaTokenDoSite() {
  const props = PropertiesService.getScriptProperties()
  let token = props.getProperty('POSTS_TOKEN')
  if (!token) {
    token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '')
    props.setProperty('POSTS_TOKEN', token)
  }
  Logger.log(`Token do site (cole em POSTS_TOKEN na Vercel; não mande para ninguém): ${token}`)
}

// Situação de um pedido do site (fila → gerando → pronto/erro → publicado/descartado)
function estadoPedido_(id, mudancas) {
  if (!id) return null
  const props = PropertiesService.getScriptProperties()
  const chave = POSTS_PEDIDO_PREFIXO + id
  let atual = {}
  try { atual = JSON.parse(props.getProperty(chave) || '{}') } catch (e) { atual = {} }
  if (!mudancas) return props.getProperty(chave) ? atual : null
  const novo = Object.assign(atual, mudancas, { atualizado: Date.now() })
  props.setProperty(chave, JSON.stringify(novo))
  return novo
}

// Apaga as situações de pedidos com mais de 3 dias
function limpaPedidosAntigos_() {
  const props = PropertiesService.getScriptProperties()
  const todas = props.getProperties()
  Object.keys(todas).filter(k => k.indexOf(POSTS_PEDIDO_PREFIXO) === 0).forEach(k => {
    try { if (Date.now() - (JSON.parse(todas[k]).atualizado || 0) > 3 * 24 * 3600 * 1000) props.deleteProperty(k) } catch (e) { props.deleteProperty(k) }
  })
}

function respostaJson_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON)
}

function doPost(e) {
  let dados = {}
  try { dados = JSON.parse(e && e.postData && e.postData.contents || '{}') } catch (err) { return respostaJson_({ erro: 'pedido inválido' }) }
  const token = PropertiesService.getScriptProperties().getProperty('POSTS_TOKEN')
  if (!token || dados.token !== token) return respostaJson_({ erro: 'não autorizado' })
  try {
    if (dados.acao === 'pedir') return respostaJson_(pedidoDoSite_(dados))
    if (dados.acao === 'status') return respostaJson_(statusDoPedido_(dados.id))
    if (dados.acao === 'publicar') return respostaJson_(publicaPedidoDoSite_(dados))
    if (dados.acao === 'descartar') return respostaJson_(descartaPedidoDoSite_(dados.id))
    if (dados.acao === 'foto') return respostaJson_(fotoDoSite_(dados))
    if (dados.acao === 'editar') return respostaJson_(editaPedidoDoSite_(dados))
    if (dados.acao === 'novaCharge') return respostaJson_(pedeChargeNova_(dados))
    return respostaJson_({ erro: 'ação desconhecida' })
  } catch (err) {
    Logger.log(`[SITE] ${dados.acao}: ${err && err.stack || err}`)
    return respostaJson_({ erro: String(err && err.message || err) })
  }
}

function pedidoDoSite_(d) {
  const tipo = d.tipo === 'noticia' || d.tipo === 'proprio' ? d.tipo : 'meme'
  const assunto = String(d.assunto || '').trim().slice(0, 6000)
  if (tipo === 'noticia' && !assunto) throw new Error('escreva o assunto da notícia')
  let imagem = String(d.imagem || '').trim().slice(0, 1000)
  if (imagem && !/^https?:\/\//i.test(imagem)) throw new Error('o link da imagem precisa começar com http')
  if (d.arquivo && d.arquivo.base64) imagem = salvaArquivoDoSite_(d.arquivo)
  const charge = !imagem && (tipo === 'meme' || !!d.charge)
  const id = Utilities.getUuid().replace(/-/g, '').slice(0, 8)
  const nome = String(d.nome || '').trim().slice(0, 40)
  limpaPedidosAntigos_()
  if (tipo === 'proprio') return postProprio_(d, id, nome, imagem)
  estadoPedido_(id, { estado: 'fila', tipo, nome, criado: Date.now() })
  const tamanho = TAMANHOS_POST[d.tamanho] ? d.tamanho : ''
  const cena = charge ? String(d.cena || '').trim().slice(0, 1000) : ''
  enfileiraPost_({ tipo, assunto, imagem, charge, id, nome, tamanho, cena, origem: 'site' })
  return { id }
}

function statusDoPedido_(id) {
  const st = estadoPedido_(String(id || ''))
  if (!st) return { erro: 'pedido não encontrado' }
  const r = { estado: st.estado, tipo: st.tipo, titulo: st.titulo || '', erro: st.erro || '', slug: st.slug || '' }
  if (st.estado === 'fila') {
    const fila = filaPosts_()
    r.posicao = fila.findIndex(p => p.id === id) + 1
    if (PropertiesService.getScriptProperties().getProperty(POSTS_ANDAMENTO_PROP)) r.posicao++
  }
  if (st.estado === 'pronto') {
    const linha = linhaDoTeste_(st.slug)
    if (!linha) { r.estado = 'descartado'; return r }
    r.imagens = String(linha.imageUrl || '').split('|').map(x => x.trim()).filter(Boolean)
    r.subtitulo = linha.subtitle || ''
    r.conteudo = String(linha.content || '')
    r.categoria = linha.category || ''
    r.autor = st.tipo === 'proprio' ? st.nome || MATERIA_AUTOR : st.nome ? `${MATERIA_AUTOR} · pauta de ${st.nome}` : MATERIA_AUTOR
  }
  if (st.estado === 'publicado') r.link = st.link || ''
  r.desenhando = !!st.desenhando
  r.aviso = st.aviso || ''
  return r
}

// A linha de uma prévia na MATERIAS_TESTE (só as colunas do post)
function linhaDoTeste_(slug) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(MATERIA_ABA_TESTE)
  if (!sh || sh.getLastRow() < 2 || !slug) return null
  const [h, ...rows] = sh.getDataRange().getValues()
  const head = h.map(x => semAcento_(String(x).trim()))
  const col = k => head.findIndex(x => MATERIA_COLUNAS[k].map(semAcento_).includes(x))
  const i = rows.findIndex(r => String(r[col('slug')] || '').trim() === slug)
  if (i < 0) return null
  const r = rows[i]
  return { linha: i + 2, title: r[col('title')], subtitle: col('subtitle') >= 0 ? r[col('subtitle')] : '', imageUrl: r[col('imageUrl')], content: r[col('content')], category: col('category') >= 0 ? r[col('category')] : '' }
}

function publicaPedidoDoSite_(d) {
  const st = estadoPedido_(String(d.id || ''))
  if (!st) throw new Error('pedido não encontrado')
  if (st.estado === 'publicado') return { estado: 'publicado', link: st.link }
  if (st.estado !== 'pronto') throw new Error('a prévia ainda não está pronta')
  // Texto da própria pessoa: ela é a autora; gerado pela IA: "pauta de"
  const autor = st.tipo === 'proprio' ? st.nome || MATERIA_AUTOR : st.nome ? `${MATERIA_AUTOR} · pauta de ${st.nome}` : ''
  const n = comNovaTentativa_(() => publicaPostsLivres_({ slug: st.slug, imagem: d.imagem, autor }))
  if (!n) throw new Error('não achei a prévia na MATERIAS_TESTE (já foi publicada ou apagada?)')
  const site = (PropertiesService.getScriptProperties().getProperty('SITE_URL') || '').replace(/\/+$/, '')
  const link = `${site}/news/${st.slug.replace(/^teste-/, '')}`
  estadoPedido_(d.id, { estado: 'publicado', link })
  return { estado: 'publicado', link }
}

function descartaPedidoDoSite_(id) {
  const st = estadoPedido_(String(id || ''))
  if (!st) throw new Error('pedido não encontrado')
  if (st.estado === 'publicado') throw new Error('já foi publicado: para tirar do site, apague a linha na aba MEMES')
  if (st.estado === 'gerando') throw new Error('está sendo gerado agora: espere terminar para descartar')
  const linha = st.slug ? linhaDoTeste_(st.slug) : null
  if (linha) SpreadsheetApp.getActiveSpreadsheet().getSheetByName(MATERIA_ABA_TESTE).deleteRow(linha.linha)
  if (st.estado === 'fila') salvaFilaPosts_(filaPosts_().filter(p => p.id !== id))
  estadoPedido_(id, { estado: 'descartado' })
  return { estado: 'descartado' }
}

// "Escrever eu mesmo": o texto da pessoa vai do jeito que está, sem IA. Entra
// direto como prévia (pronto), para ela conferir e publicar.
function postProprio_(d, id, nome, imagem) {
  const titulo = String(d.titulo || '').trim().slice(0, 200)
  const texto = String(d.assunto || '').trim().slice(0, 20000)
  if (!titulo) throw new Error('escreva o título')
  if (!texto) throw new Error('escreva o texto')
  const categoria = d.categoria === 'Meme' ? 'Meme' : NOTICIA_CATEGORIA
  const slug = `teste-noticia-${carimboPost_()}-${id}`
  gravaMateria_(MATERIA_ABA_TESTE, {
    title: titulo,
    subtitle: String(d.subtitulo || '').trim().slice(0, 300),
    slug,
    category: categoria,
    date: `'${Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'yyyy-MM-dd')}`,
    imageUrl: imagem ? imagemParaSite_(imagem, slug) : '',
    content: texto,
    author: nome || MATERIA_AUTOR,
  }, true)
  estadoPedido_(id, { estado: 'pronto', tipo: 'proprio', nome, slug, titulo, criado: Date.now() })
  return Object.assign({ id }, statusDoPedido_(id))
}

// Foto mandada pelo site (base64): vai para a pasta das charges no Drive e
// vira um link do site
function salvaArquivoDoSite_(arquivo) {
  const tipoArquivo = String(arquivo.tipo || 'image/jpeg')
  if (!/^image\//.test(tipoArquivo)) throw new Error('mande só imagem (foto ou GIF)')
  const site = (PropertiesService.getScriptProperties().getProperty('SITE_URL') || '').replace(/\/+$/, '')
  const blob = Utilities.newBlob(Utilities.base64Decode(arquivo.base64), tipoArquivo, `site-${carimboPost_()}-${String(arquivo.nome || 'foto').replace(/[^\w.-]+/g, '_').slice(0, 60)}`)
  return salvaImagemMeme_(blob, site)
}

// Foto para o meio do texto ou para a capa: arquivo enviado ou link (Drive,
// GIF, imagem da internet). Devolve { url } para o site usar.
function fotoDoSite_(d) {
  if (d.arquivo && d.arquivo.base64) return { url: salvaArquivoDoSite_(d.arquivo) }
  const link = String(d.imagem || '').trim()
  if (!/^https?:\/\//i.test(link)) throw new Error('o link da imagem precisa começar com http')
  const url = imagemParaSite_(link, `site-${carimboPost_()}`)
  if (!url) throw new Error('não consegui usar esse link (use o link do arquivo da imagem, não o da página)')
  return { url }
}

// Edição da prévia pelo site: título, linha fina, texto e a lista de imagens
// (a ordem é a das opções de capa)
function editaPedidoDoSite_(d) {
  const st = estadoPedido_(String(d.id || ''))
  if (!st) throw new Error('pedido não encontrado')
  if (st.estado !== 'pronto') throw new Error('só dá para editar uma prévia pronta')
  const linha = linhaDoTeste_(st.slug)
  if (!linha) throw new Error('não achei a prévia na MATERIAS_TESTE')
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(MATERIA_ABA_TESTE)
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(x => semAcento_(String(x).trim()))
  const col = k => head.findIndex(x => MATERIA_COLUNAS[k].map(semAcento_).includes(x))
  const grava = (k, v) => { if (col(k) >= 0) sh.getRange(linha.linha, col(k) + 1).setValue(v) }
  if (d.titulo !== undefined) {
    const titulo = String(d.titulo || '').trim().slice(0, 200)
    if (!titulo) throw new Error('o título não pode ficar vazio')
    grava('title', titulo)
    estadoPedido_(d.id, { titulo })
  }
  if (d.subtitulo !== undefined) grava('subtitle', String(d.subtitulo || '').trim().slice(0, 300))
  if (d.conteudo !== undefined) {
    const conteudo = String(d.conteudo || '').trim().slice(0, 20000)
    if (!conteudo) throw new Error('o texto não pode ficar vazio')
    grava('content', conteudo)
  }
  if (Array.isArray(d.imagens)) {
    if (st.desenhando) throw new Error('espere a charge nova ficar pronta para mexer nas imagens')
    grava('imageUrl', d.imagens.map(x => String(x || '').trim()).filter(x => /^https?:\/\//.test(x)).slice(0, 10).join('|'))
  }
  SpreadsheetApp.flush()
  return statusDoPedido_(d.id)
}

// Outra charge para a prévia: entra na fila; quando fica pronta, as duas
// versões novas aparecem como opções de capa (as antigas continuam)
function pedeChargeNova_(d) {
  const st = estadoPedido_(String(d.id || ''))
  if (!st) throw new Error('pedido não encontrado')
  if (st.estado !== 'pronto') throw new Error('só dá para pedir charge para uma prévia pronta')
  if (st.desenhando) throw new Error('já tem uma charge sendo desenhada')
  estadoPedido_(d.id, { desenhando: true, aviso: '' })
  enfileiraPost_({ tipo: 'charge', id: d.id, slug: st.slug, cena: String(d.cena || '').trim().slice(0, 1000), origem: 'site' })
  return statusDoPedido_(d.id)
}

const CHARGE_INSTRUCOES = `
Você é o chargista da Tapitas News (fantasy football entre amigos). A partir do
POST abaixo (e do pedido do editor, quando houver), descreva UMA cena de charge
em INGLÊS, para um desenhista que não sabe nada de fantasy football:
  - no máximo 2 personagens, escolhidos entre os MASCOTES (copie a descrição
    deles exatamente, sem citar o nome do time);
  - uma ação clara e engraçada que conte a piada sozinha;
  - cenário simples; nada de texto, placar, número ou palavra escrita na cena,
    e nenhum objeto que costuma ter escrita (placas, cartazes, papéis, telas).
Se o editor pediu uma cena, ela manda: adapte com os mascotes.
RESPOSTA: só um JSON, sem texto em volta: {"cena": "the scene in English, 2 to 4 sentences"}
`

function processaChargeNova_(pedido) {
  pedido.inicio = Date.now()
  const props = PropertiesService.getScriptProperties()
  props.setProperty(POSTS_ANDAMENTO_PROP, JSON.stringify(pedido))
  ScriptApp.newTrigger(POSTS_CONFERE_HANDLER).timeBased().after(7 * 60 * 1000).create()
  try {
    const linha = linhaDoTeste_(pedido.slug)
    if (!linha) throw new Error('a prévia não está mais na MATERIAS_TESTE')
    const cfg = recapConfig_()
    const mascotes = Object.keys(MEME_MASCOTES).map(t => `- ${t}: ${MEME_MASCOTES[t]}`).join('\n')
    const texto = [
      pedido.cena ? `## PEDIDO DO EDITOR PARA A CHARGE\n${pedido.cena}` : '',
      `## POST\n${linha.title}\n\n${String(linha.content || '').slice(0, 6000)}`,
      `## MASCOTES\n${mascotes}`,
    ].filter(Boolean).join('\n\n')
    const { texto: resposta } = chamaGemini_(cfg, CHARGE_INSTRUCOES, texto)
    const j = String(resposta || '')
    const cena = (() => { try { return String(JSON.parse(j.slice(j.indexOf('{'), j.lastIndexOf('}') + 1)).cena || '').trim() } catch (e) { return '' } })()
    if (!cena) throw new Error('o Gemini não mandou a cena')
    const enquadramentos = [' Wide shot showing the whole scene.', ' Close-up on the characters\' faces and reactions.']
    const novas = []
    enquadramentos.forEach((e, i) => {
      const blob = desenhaCharge_(MEME_ESTILO + cena + e + MEME_SEM_TEXTO)
      if (blob) novas.push(salvaImagemMeme_(blob.setName(`${pedido.slug}-nova-${carimboPost_()}-${i + 1}.jpg`), cfg.site))
    })
    if (!novas.length) throw new Error('a Cloudflare não devolveu nenhuma imagem')
    const atual = linhaDoTeste_(pedido.slug)
    const antigas = String(atual && atual.imageUrl || '').split('|').map(x => x.trim()).filter(Boolean)
    const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(MATERIA_ABA_TESTE)
    const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(x => semAcento_(String(x).trim()))
    const c = head.findIndex(x => MATERIA_COLUNAS.imageUrl.map(semAcento_).includes(x))
    sh.getRange(atual.linha, c + 1).setValue(novas.concat(antigas).slice(0, 10).join('|'))
    Logger.log(`[POST] Charge nova para ${pedido.slug}: ${cena}`)
    estadoPedido_(pedido.id, { desenhando: false, aviso: '' })
  } catch (e) {
    Logger.log(`[POST] Não consegui desenhar a charge nova: ${e && e.stack || e}`)
    estadoPedido_(pedido.id, { desenhando: false, aviso: `Não consegui desenhar a charge nova: ${e && e.message || e}. Tente de novo mais tarde.` })
  } finally {
    props.deleteProperty(POSTS_ANDAMENTO_PROP)
  }
}
