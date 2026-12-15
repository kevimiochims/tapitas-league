// Gerador de meme e notícia da Tapitas News (página /news/publicar).
// O site só repassa o pedido para o Apps Script da planilha (doPost no
// posts-sob-demanda.gs), que gera a prévia com o Gemini e a Cloudflare.
// Variáveis na Vercel:
//   POSTS_SCRIPT_URL  URL do App da Web do Apps Script (termina em /exec)
//   POSTS_TOKEN       token que o Apps Script confere (criaTokenDoSite)
//   POSTS_SENHA       senha da liga, digitada por quem quer publicar

const ACOES = new Set(['pedir', 'status', 'publicar', 'descartar', 'foto', 'editar', 'novaCharge'])
const MAX_FOTO = 3.5 * 1024 * 1024 // base64; a Vercel aceita até 4,5 MB por pedido

export async function POST(request) {
  const url = process.env.POSTS_SCRIPT_URL
  const token = process.env.POSTS_TOKEN
  const senha = process.env.POSTS_SENHA
  if (!url || !token || !senha) {
    return Response.json({ erro: 'O gerador ainda não foi ligado (faltam variáveis na Vercel).' }, { status: 503 })
  }

  let dados
  try {
    dados = await request.json()
  } catch {
    return Response.json({ erro: 'Pedido inválido.' }, { status: 400 })
  }
  if (String(dados?.senha || '') !== senha) {
    return Response.json({ erro: 'Senha errada.' }, { status: 401 })
  }
  if (!ACOES.has(dados.acao)) return Response.json({ erro: 'Ação desconhecida.' }, { status: 400 })
  if (dados.arquivo?.base64 && String(dados.arquivo.base64).length > MAX_FOTO) {
    return Response.json({ erro: 'A foto é grande demais.' }, { status: 413 })
  }

  const corpo = {
    acao: dados.acao,
    token,
    id: dados.id,
    tipo: dados.tipo,
    assunto: dados.assunto,
    imagem: dados.imagem,
    arquivo: dados.arquivo,
    charge: dados.charge,
    nome: dados.nome,
    titulo: dados.titulo,
    subtitulo: dados.subtitulo,
    categoria: dados.categoria,
    tamanho: dados.tamanho,
    cena: dados.cena,
    conteudo: dados.conteudo,
    imagens: dados.imagens,
  }
  try {
    // O Apps Script responde com um redirecionamento; o fetch segue sozinho
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(corpo),
      cache: 'no-store',
      signal: AbortSignal.timeout(60000),
    })
    const texto = await res.text()
    let json
    try {
      json = JSON.parse(texto)
    } catch {
      console.error('[api/news/publicar] resposta do Apps Script:', res.status, texto.slice(0, 300))
      return Response.json({ erro: 'O Apps Script não respondeu direito. Confira se a implantação do App da Web está atualizada.' }, { status: 502 })
    }
    return Response.json(json, { status: json.erro ? 400 : 200, headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    console.error('[api/news/publicar]', err)
    return Response.json({ erro: 'Não consegui falar com a planilha. Tente de novo.' }, { status: 502 })
  }
}
