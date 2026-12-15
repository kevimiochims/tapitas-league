// =============================================================================
// MATÉRIA DA RODADA NA TAPITAS NEWS (IA)
// -----------------------------------------------------------------------------
// Toda semana, depois que a rodada fecha, escreve uma matéria longa sobre ela e
// publica na Tapitas News (aba MEMES), com fotos. Mesma engrenagem dos recaps:
//   1. O site monta o DOSSIÊ DA RODADA (/api/recap/context?...&mode=week):
//      placares e ganchos de todos os confrontos, destaques, classificação,
//      Power Rankings, recaps já escritos e a próxima rodada.
//   2. Entram a LORE (com a época de cada item) e as fotos da semana (as
//      mesmas do Power Rankings: aba PR_FOTOS, ou a busca do site).
//   3. O Gemini escreve título, linha fina e o texto (em português, com
//      intertítulos) e marca onde cada foto entra.
//   4. A matéria vira uma linha na aba MEMES e o site é avisado.
//
// Fica no MESMO projeto do Apps Script dos recaps (usa recapConfig_,
// chamaGemini_ e loreTexto_ do recaps-ia.gs).
//
// TESTES (nada é publicado):
//   - Edite MATERIA_SEMANAS_TESTE e rode testaMateriaSemana(). Cada matéria vai
//     para a aba MATERIAS_TESTE (criada sozinha) e o log mostra o link da
//     prévia no site (/news/teste-...). A prévia tem o visual da matéria
//     publicada, mas não aparece na lista da Tapitas News.
//   - Para gerar de novo uma semana de teste, apague a linha dela na aba
//     MATERIAS_TESTE e rode outra vez.
//
// AUTOMÁTICO:
//   - Faz parte da automação completa da semana (instalaAutomacaoIA, no
//     recaps-ia.gs): assim que os recaps e as notas da rodada ficam prontos, a
//     matéria é escrita e publicada, com novas tentativas até sair. Cada
//     rodada sai uma vez só.
//   - Para publicar uma rodada na mão: publicaMateriaSemana('2026', '4').
//   - Para publicar as matérias de teste que você aprovou (ex.: as semanas
//     de 2026 que já passaram): publicaTestesMateria().
//
// PAUTA DO EDITOR: aba PAUTA da planilha da LORE, com Produto = Matéria (veja
// o recaps-ia.gs). A Instrução vira assunto obrigatório da matéria; com um
// link na coluna Imagem, ela vira a foto de capa.
// =============================================================================

const MATERIA_SEMANAS_TESTE = [['2026', '1'], ['2026', '2'], ['2026', '3']];
const MATERIA_ABA = 'MEMES';
const MATERIA_ABA_TESTE = 'MATERIAS_TESTE';
const MATERIA_CATEGORIA = 'Recap';
const MATERIA_AUTOR = 'Tapitas News';
const MATERIA_TEMPO_MAX_MS = 4.5 * 60 * 1000;
// Hora do gatilho diário (o Google roda em algum momento dentro dessa hora)
const MATERIA_HORA = 5;

const MATERIA_INSTRUCOES = `
Você é o editor-chefe da Tapitas News, o jornal da Tapitas League, uma liga de
fantasy football entre amigos que existe desde 2014. Escreva a MATÉRIA DA RODADA.

FONTE: tudo o que você escrever tem que estar no DOSSIÊ. Não invente placares,
pontos, recordes, sequências nem fatos. Os ganchos já vêm calculados e
verificados: escolha os melhores e conte as histórias. Os recaps já publicados
da rodada são a versão oficial de cada jogo: mantenha os mesmos fatos, mas não
copie frases deles.

TOM: jornal esportivo bem-humorado, com provocações leves entre os times, como
a imprensa esportiva brasileira faz no futebol. A LORE (piadas internas e
histórias do grupo) é o tempero: use quando encaixar, sem forçar, respeitando a
época indicada em cada item e os itens "Proibido".

TAMANHO E ESTRUTURA: texto longo, entre 900 e 1300 palavras, em português do
Brasil, em Markdown, com 4 a 6 intertítulos "## " criativos. Roteiro:
  - abertura: já é o jogo da semana (a grande história da rodada), contado ali
    mesmo, com os detalhes. Nada de parágrafo de "resumo da rodada" antes;
  - um giro por TODOS os outros confrontos (nenhum fica de fora);
  - destaques individuais: só quem ainda NÃO apareceu no texto, ou uma frase
    curta de ranking (sem recontar o jogo de ninguém);
  - classificação e Power Ranking: só o movimento da tabela (quem subiu, quem
    caiu, quem lidera), sem recontar placares nem jogos;
  - de olho na próxima rodada (os confrontos e o que está em jogo, sem prever
    resultado como se fosse fato).
Nos playoffs, na final e no jogo do Unicórnio, o texto gira em torno disso.
MOMENTO DA TEMPORADA: o dossiê diz em que ponto da temporada estamos (quantas
rodadas faltam, se esta foi a ÚLTIMA da temporada regular, os seeds, quem vai
para os playoffs e para a consolação, os jogos da próxima semana). Siga isso à
risca: na última rodada da temporada regular, a matéria é o FECHAMENTO da
temporada regular (balanço, quem se classificou, quem ficou de fora, os
confrontos do mata-mata e da consolação), nunca "a briga continua nas próximas
semanas". Na consolação, lembre que 7º e 8º têm mais chances de escapar do
Unicórnio Bowl do que 9º e 10º.

NÃO SE REPITA: cada confronto é contado UMA vez, num único trecho. Um placar,
uma pontuação de jogador ou um fato já citado não aparece de novo em outra
seção. O "atual campeão" é chamado assim no máximo uma vez no texto inteiro.
Só diga que um jogador "estreou" pelo time quando o dossiê disser ESTREIA;
quando disser "NÃO é estreia", ele já tinha jogado pelo time antes.
Não invente apelidos, cargos ou papéis de ninguém (quem é comissário, fundador
etc.) que não estejam no dossiê ou na LORE.
Cite os times pelo nome (pode usar **negrito** na primeira menção). Nunca diga
em que vaga um jogador atuou nem fale em FLEX.

FOTOS: você recebe a lista de FOTOS DISPONÍVEIS (uma por time). Coloque de 2 a 4
delas no texto, cada uma numa linha sozinha, logo depois do parágrafo que fala
daquele time, assim:
[[FOTO: Nome exato do time]]
Nunca a mesma foto duas vezes e nunca antes do primeiro parágrafo (a foto de
capa já fica no topo).

RESPOSTA, exatamente neste formato:
TÍTULO: (título curto e forte, sem aspas)
LINHA FINA: (uma frase que complementa o título)
---
(o texto em Markdown)
`;

// -----------------------------------------------------------------------------
// Entradas
// -----------------------------------------------------------------------------

function testaMateriaSemana() {
  const inicio = Date.now();
  const feitas = slugsDaAba_(MATERIA_ABA_TESTE);
  for (const [season, week] of MATERIA_SEMANAS_TESTE) {
    if (feitas.has(slugMateria_(season, week, true))) {
      Logger.log(`[MATÉRIA] Teste ${season} semana ${week} já existe (apague a linha na ${MATERIA_ABA_TESTE} para refazer).`);
      continue;
    }
    if (Date.now() - inicio > MATERIA_TEMPO_MAX_MS - 90 * 1000) {
      Logger.log('[MATÉRIA] Tempo quase no limite: rode de novo para continuar.');
      return;
    }
    geraMateria_(String(season), String(week), true);
  }
}

function publicaMateriaSemana(season, week) {
  if (!season || !week) throw new Error('Informe a temporada e a semana, ex.: publicaMateriaSemana("2026", "4")');
  geraMateria_(String(season), String(week), false);
}

// Antigo: hoje a matéria e o meme entram na automação completa da semana
// (instalaAutomacaoIA, no recaps-ia.gs), logo depois dos recaps e das notas.
// Esta função só chama a instalação nova, para não sobrar gatilho duplicado.
function instalaMateriaSemanal() {
  if (typeof instalaAutomacaoIA === 'function') return instalaAutomacaoIA();
  throw new Error('Cole o recaps-ia.gs atualizado e rode instalaAutomacaoIA().');
}

// Gatilho diário: publica a matéria da última rodada fechada, uma vez só
function materiaDaSemanaAutomatica() {
  const { season, week } = ultimaRodadaFechada_();
  if (!season) { Logger.log('[MATÉRIA] Nenhuma rodada fechada encontrada.'); return; }
  if (slugsDaAba_(MATERIA_ABA).has(slugMateria_(season, week, false))) {
    Logger.log(`[MATÉRIA] ${season} semana ${week} já tem matéria.`);
    return;
  }
  if (!recapsProntos_(season, week)) {
    Logger.log(`[MATÉRIA] ${season} semana ${week}: os recaps ainda não foram escritos. Tento de novo amanhã.`);
    return;
  }
  geraMateria_(season, week, false);
}

// Publica na Tapitas News as matérias que estão na aba MATERIAS_TESTE (as que
// você aprovou). Cada uma entra com a data da própria rodada, para a lista da
// News ficar na ordem das semanas. Rodada já publicada é pulada. Para publicar
// só algumas, apague antes as outras linhas da MATERIAS_TESTE.
function publicaTestesMateria() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(MATERIA_ABA_TESTE);
  if (!sh || sh.getLastRow() < 2) { Logger.log('[MATÉRIA] A aba MATERIAS_TESTE está vazia.'); return; }
  const [h, ...rows] = sh.getDataRange().getValues();
  const head = h.map(x => semAcento_(String(x).trim()));
  const col = k => head.findIndex(x => MATERIA_COLUNAS[k].map(semAcento_).includes(x));
  const publicadas = slugsDaAba_(MATERIA_ABA);
  let n = 0;
  rows.forEach(r => {
    const slugTeste = String(r[col('slug')] || '').trim();
    const m = slugTeste.match(/^teste-rodada-(\d{4})-semana-([\d-]+)$/);
    if (!m) return;
    const slug = slugTeste.replace(/^teste-/, '');
    if (publicadas.has(slug)) { Logger.log(`[MATÉRIA] ${slug} já está publicada.`); return; }
    gravaMateria_(MATERIA_ABA, {
      title: String(r[col('title')] || ''),
      subtitle: col('subtitle') >= 0 ? String(r[col('subtitle')] || '') : '',
      slug,
      category: MATERIA_CATEGORIA,
      date: dataDaRodada_(m[1], m[2]),
      imageUrl: col('imageUrl') >= 0 ? imagemColadaParaSite_(String(r[col('imageUrl')] || '').split('|')[0], `capa-${slug}`) : '',
      content: midiasDoTextoParaSite_(String(r[col('content')] || ''), slug),
      author: MATERIA_AUTOR,
    }, false);
    n++;
    Logger.log(`[MATÉRIA] Publicada: ${slug}`);
  });
  if (n && typeof avisaSiteNovaNoticia_ === 'function') avisaSiteNovaNoticia_();
  Logger.log(`[MATÉRIA] ${n} matéria(s) publicada(s).`);
}

// imageUrl trocada à mão na MATERIAS_TESTE: link de compartilhamento do Drive
// ou de uma imagem da internet vira uma cópia pública que o site exibe (ver
// imagemParaSite_ no recaps-ia.gs). Link que já é do site fica como está.
function imagemColadaParaSite_(link, nome) {
  const url = String(link || '').trim();
  if (!url || /\/api\/pr-photo\//.test(url) || typeof imagemParaSite_ !== 'function') return url;
  return imagemParaSite_(url, nome) || url;
}

// Mídias coladas no meio do texto, no formato ![legenda](link): links do
// Drive, do Giphy etc. viram links que o site exibe (mesma regra da capa)
function midiasDoTextoParaSite_(texto, nome) {
  let i = 0;
  return String(texto || '').replace(/!\[([^\]]*)\]\(\s*([^)\s]+)\s*\)/g, (m, legenda, link) => {
    i++;
    return `![${legenda}](${imagemColadaParaSite_(link, `${nome}-midia-${i}`)})`;
  });
}

// Data da matéria de uma rodada: a terça-feira depois dos jogos da semana.
// A NFL começa na quinta depois do Labor Day (1ª segunda de setembro).
function dataDaRodada_(season, week) {
  const laborDay = new Date(Number(season), 8, 1, 12)
  while (laborDay.getDay() !== 1) laborDay.setDate(laborDay.getDate() + 1)
  const ultima = Math.max.apply(null, (String(week).match(/\d+/g) || ['1']).map(Number))
  const d = new Date(laborDay)
  d.setDate(d.getDate() + 8 + 7 * (ultima - 1))
  // Nunca no futuro (matéria publicada antes da terça)
  return d > new Date() ? new Date() : d
}

// -----------------------------------------------------------------------------
// Geração
// -----------------------------------------------------------------------------

function geraMateria_(season, week, teste) {
  const cfg = recapConfig_();
  Logger.log(`[MATÉRIA] ${teste ? 'TESTE ' : ''}${season} semana ${week}: montando o dossiê...`);
  const base = `${cfg.site}/api/recap/context?season=${encodeURIComponent(season)}&week=${encodeURIComponent(week)}&mode=week${cfg.token ? `&token=${encodeURIComponent(cfg.token)}` : ''}`;
  const dossie = buscaTexto_(base);
  const dados = JSON.parse(buscaTexto_(`${base}&format=json`));
  const times = Array.from(new Set((dados.matchups || []).flatMap(m => m.teams)));

  // Fotos da semana (uma por time) e a de capa: a do time do melhor jogador
  const fotos = fotosDaRodada_(cfg, season, week);
  const capaTime = (dados.highs && dados.highs.players && dados.highs.players[0] && dados.highs.players[0].team) || (dados.highs && dados.highs.top && dados.highs.top.team) || times[0];
  const capa = fotos[capaTime] || Object.values(fotos)[0] || null;
  const lista = Object.keys(fotos)
    .filter(t => t !== capaTime)
    .map(t => `- ${t}: ${fotos[t].player || 'foto do time'}${fotos[t].pts ? ` (${fotos[t].pts} pts)` : ''}`);

  // Pauta do editor (aba PAUTA da planilha da LORE): assuntos obrigatórios e
  // mídias (foto, GIF ou vídeo). A 1ª mídia vira a capa; as outras entram no
  // meio do texto, onde a IA marcar [[MIDIA: n]] (as não usadas vão no fim)
  const pautaItens = typeof pautaItens_ === 'function' ? pautaItens_(cfg, 'materia', season, week, []) : [];
  const midiasPauta = pautaItens
    .filter(r => r.imagem)
    .map((r, i) => ({ url: imagemParaSite_(r.imagem, `pauta-materia-${season}-w${week}${i ? `-${i + 1}` : ''}`), r }))
    .filter(x => x.url);
  const capaPauta = midiasPauta.length ? midiasPauta[0].url : '';
  const extrasPauta = midiasPauta.slice(1);
  if (pautaItens.length) Logger.log(`[MATÉRIA] Com pauta do editor (${pautaItens.length} item(ns)${capaPauta ? ', com capa' : ''}${extrasPauta.length ? `, ${extrasPauta.length} mídia(s) no texto` : ''}).`);

  const anteriores = aberturasAnteriores_(teste);
  const texto = [
    `Escreva a matéria da rodada (${season}, semana ${week}).`,
    '',
    dossie,
    loreTexto_(cfg, times, season, week),
    pautaItens.length ? pautaTexto_(pautaItens) : '',
    lista.length ? `\n\n## FOTOS DISPONÍVEIS (use [[FOTO: time]])\n${lista.join('\n')}` : '',
    extrasPauta.length ? `\n\n## MÍDIAS DO EDITOR (fotos, GIFs ou vídeos escolhidos pelo editor; use TODAS, cada uma numa linha sozinha, logo depois do parágrafo do assunto dela, assim: [[MIDIA: número]])\n${extrasPauta.map((x, i) => `- MÍDIA ${i + 1}: ${x.r.time ? `[${x.r.time}] ` : ''}${x.r.instrucao || '(sem descrição: encaixe onde fizer sentido)'}`).join('\n')}` : '',
    anteriores.length ? `\n\n## MATÉRIAS ANTERIORES (não repita títulos, aberturas nem piadas)\n${anteriores.map(a => `- ${a}`).join('\n')}` : '',
  ].join('\n');

  const { texto: resposta, modelo } = chamaGemini_(cfg, MATERIA_INSTRUCOES, texto, { reserva: typeof GEMINI_RESERVA_LONGA_MS === 'number' ? GEMINI_RESERVA_LONGA_MS : 0 });
  const materia = parseMateria_(resposta);
  if (!materia.titulo || materia.corpo.length < 400) throw new Error(`Resposta do Gemini fora do formato:\n${resposta.slice(0, 500)}`);

  // Marcadores de foto viram imagens com legenda
  const usadas = new Set();
  let corpo = materia.corpo.replace(/\[\[\s*FOTO:\s*([^\]]+?)\s*\]\]/gi, (m, time) => {
    const t = Object.keys(fotos).find(x => semAcento_(x) === semAcento_(time)) || null;
    if (!t || usadas.has(t) || t === capaTime) return '';
    usadas.add(t);
    const f = fotos[t];
    const legenda = [f.player ? `${f.player} (${t})` : t, f.pts ? `${f.pts} pts na rodada` : '', f.credit ? `Foto: ${f.credit}` : ''].filter(Boolean).join(' · ');
    return `\n\n![${legenda}](${f.url})\n\n`; // linha própria (parágrafo separado)
  });
  // Mídias do editor: no lugar marcado pela IA; as que ela não usou vão no fim
  const midiasUsadas = new Set();
  corpo = corpo.replace(/\[\[\s*M[ÍI]DIA:?\s*(\d+)\s*\]\]/gi, (m, n) => {
    const i = Number(n) - 1;
    if (!extrasPauta[i] || midiasUsadas.has(i)) return '';
    midiasUsadas.add(i);
    return `\n\n![](${extrasPauta[i].url})\n\n`;
  });
  extrasPauta.forEach((x, i) => { if (!midiasUsadas.has(i)) corpo += `\n\n![](${x.url})\n\n`; });
  corpo = corpo.replace(/\n{3,}/g, '\n\n').trim();

  const linha = {
    title: materia.titulo,
    subtitle: materia.linhaFina,
    slug: slugMateria_(season, week, teste),
    category: MATERIA_CATEGORIA,
    // Data em texto ISO ("2026-10-04"): no formato da planilha (04/10/2026) o
    // site leria como mês/dia
    date: teste ? `'${Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'yyyy-MM-dd')}` : new Date(),
    imageUrl: capaPauta || (capa ? capa.url : ''),
    content: corpo,
    author: MATERIA_AUTOR,
  };
  gravaMateria_(teste ? MATERIA_ABA_TESTE : MATERIA_ABA, linha, teste);
  Logger.log(`[MATÉRIA] "${linha.title}" (${corpo.split(/\s+/).length} palavras, ${usadas.size} fotos no texto, modelo ${modelo}).`);
  if (teste) {
    Logger.log(`[MATÉRIA] Prévia: ${cfg.site}/news/${linha.slug}`);
  } else {
    if (typeof avisaSiteNovaNoticia_ === 'function') avisaSiteNovaNoticia_();
    Logger.log(`[MATÉRIA] Publicada: ${cfg.site}/news/${linha.slug}`);
  }
}

function parseMateria_(resposta) {
  const t = String(resposta || '').replace(/\r/g, '').replace(/^```[a-z]*\n?|```$/gim, '').trim();
  const titulo = (t.match(/^\s*T[ÍI]TULO:\s*(.+)$/im) || [])[1] || '';
  const linhaFina = (t.match(/^\s*LINHA FINA:\s*(.+)$/im) || [])[1] || '';
  const i = t.search(/^---\s*$/m);
  let corpo = i >= 0 ? t.slice(i).replace(/^---\s*$/m, '') : t.replace(/^\s*T[ÍI]TULO:.*$/im, '').replace(/^\s*LINHA FINA:.*$/im, '');
  corpo = corpo.trim();
  return { titulo: titulo.replace(/^["“]|["”]$/g, '').trim(), linhaFina: linhaFina.replace(/^["“]|["”]$/g, '').trim(), corpo };
}

// Fotos do Power Rankings da semana: as guardadas na PR_FOTOS (Drive, servidas
// pelo site) e, para os times sem linha lá, a busca automática do site
function fotosDaRodada_(cfg, season, week) {
  const fotos = {};
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('PR_FOTOS');
  if (sh) {
    const [h, ...rows] = sh.getDataRange().getValues();
    const col = n => h.map(x => String(x).trim()).indexOf(n);
    const iS = col('Season'), iW = col('Week'), iT = col('Team'), iF = col('FileId'), iU = col('Url'), iJ = col('Jogador'), iP = col('Pts'), iC = col('Credito');
    rows.forEach(r => {
      if (String(r[iS]).trim() !== String(season) || String(r[iW]).trim() !== String(week)) return;
      const team = String(r[iT]).trim();
      const fileId = String(r[iF] || '').trim();
      const url = fileId ? `${cfg.site}/api/pr-photo/${fileId}` : String(r[iU] || '').trim();
      if (!team || !url) return;
      fotos[team] = { url, player: String(r[iJ] || '').trim(), pts: String(r[iP] || '').trim(), credit: iC >= 0 ? String(r[iC] || '').trim() : '' };
    });
  }
  try {
    const res = UrlFetchApp.fetch(`${cfg.site}/api/league/pr-photos?season=${encodeURIComponent(season)}&week=${encodeURIComponent(week)}`, { muteHttpExceptions: true });
    if (res.getResponseCode() === 200) {
      const live = JSON.parse(res.getContentText() || '{}');
      Object.keys(live).forEach(team => {
        const f = live[team];
        if (fotos[team] || !f || !f.url) return;
        fotos[team] = { url: f.url, player: f.player || '', pts: f.pts ? Number(f.pts).toFixed(2) : '', credit: f.credit || '' };
      });
    }
  } catch (e) {
    Logger.log(`[MATÉRIA] Busca de fotos do site falhou: ${e}`);
  }
  return fotos;
}

// -----------------------------------------------------------------------------
// Planilha
// -----------------------------------------------------------------------------

const MATERIA_COLUNAS = {
  id: ['id'],
  title: ['title', 'titulo', 'título'],
  subtitle: ['subtitle', 'subtitulo', 'subtítulo', 'linha fina'],
  slug: ['slug'],
  category: ['category', 'categoria'],
  date: ['date', 'data'],
  imageUrl: ['imageurl', 'image', 'imagem', 'image url'],
  content: ['content', 'conteudo', 'conteúdo', 'texto'],
  author: ['author', 'autor'],
};

function abaMateria_(nome, criar) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(nome);
  if (!sh && criar) {
    sh = ss.insertSheet(nome);
    sh.appendRow(['id', 'title', 'subtitle', 'slug', 'category', 'date', 'imageUrl', 'content', 'author']);
  }
  return sh;
}

function gravaMateria_(nome, linha, teste) {
  const sh = abaMateria_(nome, teste);
  if (!sh) throw new Error(`Aba ${nome} não encontrada.`);
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(h => semAcento_(String(h).trim()));
  const idx = {};
  Object.keys(MATERIA_COLUNAS).forEach(k => { idx[k] = head.findIndex(h => MATERIA_COLUNAS[k].map(semAcento_).includes(h)); });
  ['title', 'slug', 'content'].forEach(k => {
    if (idx[k] < 0) throw new Error(`A aba ${nome} não tem a coluna "${k}". Colunas encontradas: ${head.join(', ')}`);
  });
  const values = sh.getDataRange().getValues();
  // Mesma semana já gravada: substitui (só no teste; na MEMES nunca duplica)
  let rowNum = -1;
  values.slice(1).forEach((r, i) => { if (String(r[idx.slug]).trim() === linha.slug) rowNum = i + 2; });
  if (rowNum > 0 && !teste) { Logger.log(`[MATÉRIA] ${linha.slug} já existe na ${nome}; nada a fazer.`); return; }
  if (idx.id >= 0) linha.id = values.slice(1).reduce((m, r) => Math.max(m, Number(r[idx.id]) || 0), 0) + 1;
  const row = new Array(head.length).fill('');
  Object.keys(idx).forEach(k => { if (idx[k] >= 0 && linha[k] !== undefined) row[idx[k]] = linha[k]; });
  if (rowNum > 0) sh.getRange(rowNum, 1, 1, row.length).setValues([row]);
  else { sh.appendRow(row); rowNum = sh.getLastRow(); }
  // Linha de altura normal: o texto longo fica cortado na célula (sem quebrar
  // linha), em vez de esticar a linha da planilha
  sh.getRange(rowNum, 1, 1, row.length).setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP);
  sh.setRowHeightsForced(rowNum, 1, 21);
}

function slugsDaAba_(nome) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(nome);
  if (!sh || sh.getLastRow() < 2) return new Set();
  const [h, ...rows] = sh.getDataRange().getValues();
  const i = h.map(x => semAcento_(String(x).trim())).indexOf('slug');
  return new Set(i < 0 ? [] : rows.map(r => String(r[i]).trim()).filter(Boolean));
}

function slugMateria_(season, week, teste) {
  return `${teste ? 'teste-' : ''}rodada-${season}-semana-${String(week).replace(/[^0-9]+/g, '-')}`;
}

// Começo das últimas matérias automáticas (para não repetir abertura/título)
function aberturasAnteriores_(teste) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(teste ? MATERIA_ABA_TESTE : MATERIA_ABA);
  if (!sh || sh.getLastRow() < 2) return [];
  const [h, ...rows] = sh.getDataRange().getValues();
  const head = h.map(x => semAcento_(String(x).trim()));
  const iT = head.findIndex(x => MATERIA_COLUNAS.title.map(semAcento_).includes(x));
  const iC = head.findIndex(x => MATERIA_COLUNAS.content.map(semAcento_).includes(x));
  const iA = head.findIndex(x => MATERIA_COLUNAS.author.map(semAcento_).includes(x));
  return rows
    .filter(r => iA < 0 || String(r[iA]).trim() === MATERIA_AUTOR)
    .slice(-3)
    .map(r => `"${String(r[iT] || '').trim()}" — ${String(r[iC] || '').replace(/\s+/g, ' ').slice(0, 160)}…`);
}

// Última rodada com Power Ranking calculado (= rodada fechada). Lê só as 3
// colunas necessárias: ler a GAME_FACTS_ALL inteira (com os recaps) às vezes
// faz o Google falhar ("O serviço Planilhas apresentou falha...")
function ultimaRodadaFechada_() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('GAME_FACTS_ALL');
  const n = sh.getLastRow() - 1;
  if (n < 1) return { season: '', week: '', key: -1 };
  const h = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(v => String(v).trim());
  const coluna = nome => sh.getRange(2, h.indexOf(nome) + 1, n, 1).getValues().map(r => r[0]);
  const seasons = coluna('Season'), weeks = coluna('Week'), prs = coluna('Power Ranking');
  let best = { season: '', week: '', key: -1 };
  for (let i = 0; i < n; i++) {
    if (!(Number(String(prs[i]).replace(',', '.')) > 0)) continue;
    const nums = String(weeks[i]).match(/\d+/g) || [];
    const w = nums.length ? Math.max.apply(null, nums.map(Number)) : 0;
    const key = Number(seasons[i]) * 100 + w;
    if (key > best.key) best = { season: String(seasons[i]), week: String(weeks[i]), key };
  }
  return best;
}

// A matéria espera os recaps dos jogos da rodada (para contar a mesma versão)
function recapsProntos_(season, week) {
  const values = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('GAME_FACTS_ALL').getDataRange().getValues();
  const h = values[0].map(v => String(v).trim());
  const iS = h.indexOf('Season'), iW = h.indexOf('Week'), iR = h.indexOf('Recap da Partida');
  if (iR < 0) return true;
  const rows = values.slice(1).filter(r => String(r[iS]).trim() === String(season) && String(r[iW]).trim() === String(week));
  return rows.length > 0 && rows.every(r => String(r[iR] || '').trim());
}

function buscaTexto_(url) {
  const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw new Error(`Site respondeu ${res.getResponseCode()}: ${res.getContentText().slice(0, 200)}`);
  return res.getContentText();
}

// Arruma de uma vez a altura das linhas que já existem (MEMES e MATERIAS_TESTE):
// texto cortado na célula e linhas de altura normal
function ajustaAlturaLinhasNoticias() {
  [MATERIA_ABA, MATERIA_ABA_TESTE].forEach(nome => {
    const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(nome);
    if (!sh || sh.getLastRow() < 2) return;
    sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP);
    sh.setRowHeightsForced(2, sh.getLastRow() - 1, 21);
    Logger.log(`[MATÉRIA] ${nome}: ${sh.getLastRow() - 1} linhas ajustadas.`);
  });
}
