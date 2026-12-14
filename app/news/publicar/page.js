'use client'

// Gerador de meme e notícia da Tapitas News: a pessoa escreve o assunto,
// escolhe a imagem (foto dela, charge da IA ou nada), a planilha gera a
// prévia (Gemini + Cloudflare, 2 a 6 min) e daqui mesmo dá para escolher a
// charge e publicar ou descartar. Em "Escrever eu mesmo" o texto da pessoa
// vai sem IA, direto para a prévia. Rota: /api/news/publicar.

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ExternalLink, ImagePlus, Loader2, Sparkles } from 'lucide-react'
import { CardShell, PageBar, PageShell, Segmented, Tag } from '../../components/ui'
import NewsMedia from '../../components/NewsMedia'
import NewsMarkdown from '../../components/NewsMarkdown'

const SENHA_KEY = 'tapitas-posts-senha'
const NOME_KEY = 'tapitas-posts-nome'
const PEDIDO_KEY = 'tapitas-posts-pedido'
const POLL_MS = 8000

const ler = k => { try { return localStorage.getItem(k) || '' } catch { return '' } }
const grava = (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k) } catch {} }

async function chama(corpo) {
  const res = await fetch('/api/news/publicar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) })
  const json = await res.json().catch(() => ({ erro: 'Resposta inválida do site.' }))
  if (json.erro) throw new Error(json.erro)
  return json
}

// Foto do celular: reduz para no máximo 1600 px (JPEG) antes de mandar.
// GIF vai do jeito que está (perderia a animação).
async function preparaFoto(file) {
  const base64De = blob => new Promise((ok, falha) => {
    const r = new FileReader()
    r.onload = () => ok(String(r.result).split(',')[1])
    r.onerror = falha
    r.readAsDataURL(blob)
  })
  if (file.type === 'image/gif') {
    if (file.size > 2.5 * 1024 * 1024) throw new Error('GIF grande demais (máx. 2,5 MB). Use um link.')
    return { nome: file.name, tipo: file.type, base64: await base64De(file) }
  }
  const bmp = await createImageBitmap(file)
  const escala = Math.min(1, 1600 / Math.max(bmp.width, bmp.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bmp.width * escala)
  canvas.height = Math.round(bmp.height * escala)
  canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise(ok => canvas.toBlob(ok, 'image/jpeg', 0.85))
  return { nome: file.name.replace(/\.\w+$/, '') + '.jpg', tipo: 'image/jpeg', base64: await base64De(blob) }
}

const Rotulo = ({ children, extra }) => (
  <div className="mb-1 flex items-baseline justify-between gap-2 text-[12px] font-semibold text-[#111]">
    <span>{children}</span>
    {extra && <span className="text-[11px] font-normal text-[#9CA3AF]">{extra}</span>}
  </div>
)

const campo = 'w-full rounded-lg border border-[#E6E8EB] bg-white px-3 py-2 text-[14px] text-[#111] outline-none transition-colors placeholder:text-[#9CA3AF] focus:border-[#02275F]'
const botao = 'inline-flex h-10 items-center justify-center gap-2 rounded-full px-5 text-[13px] font-semibold transition-colors disabled:opacity-50'

export default function PublicarPage() {
  const [senha, setSenha] = useState('')
  const [nome, setNome] = useState('')
  const [tipo, setTipo] = useState('meme')
  const [assunto, setAssunto] = useState('')
  const [titulo, setTitulo] = useState('')
  const [subtitulo, setSubtitulo] = useState('')
  const [categoria, setCategoria] = useState('Notícia')
  const [tamanho, setTamanho] = useState('curto')
  const [modoImagem, setModoImagem] = useState('charge')
  const [link, setLink] = useState('')
  const [arquivo, setArquivo] = useState(null)
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState('')
  const [pedido, setPedido] = useState(null) // { id, ...status }
  const [escolhida, setEscolhida] = useState(0)
  const inputFoto = useRef(null)

  // localStorage só existe no navegador: lê depois de montar
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSenha(ler(SENHA_KEY))
    setNome(ler(NOME_KEY))
    const id = ler(PEDIDO_KEY)
    if (id) setPedido({ id, estado: 'fila' })
  }, [])

  // Notícia pode ficar sem imagem e meme não; texto próprio não tem charge
  const trocaTipo = t => {
    setTipo(t)
    setTamanho(t === 'noticia' ? 'longo' : 'curto')
    if (t === 'meme' && modoImagem === 'nenhuma') setModoImagem('charge')
    if (t === 'proprio' && modoImagem === 'charge') setModoImagem('foto')
  }
  const proprio = tipo === 'proprio'

  // Acompanha o pedido até ficar pronto (ou dar erro)
  const ativo = pedido && ['fila', 'gerando'].includes(pedido.estado)
  useEffect(() => {
    if (!pedido?.id || !ativo || !senha) return
    let parado = false
    const confere = async () => {
      try {
        const st = await chama({ acao: 'status', id: pedido.id, senha })
        if (!parado) setPedido(p => ({ ...p, ...st }))
      } catch (e) {
        if (!parado && /não encontrado/.test(e.message)) { grava(PEDIDO_KEY, ''); setPedido(null) }
      }
    }
    confere()
    const t = setInterval(confere, POLL_MS)
    return () => { parado = true; clearInterval(t) }
  }, [pedido?.id, ativo, senha])

  async function envia(e) {
    e.preventDefault()
    setErro('')
    if (tipo === 'noticia' && !assunto.trim()) { setErro('Escreva o assunto da notícia.'); return }
    if (proprio && !titulo.trim()) { setErro('Escreva o título.'); return }
    if (proprio && !assunto.trim()) { setErro('Escreva o texto.'); return }
    if (modoImagem === 'link' && !/^https?:\/\//i.test(link.trim())) { setErro('Cole um link que comece com http.'); return }
    if (modoImagem === 'foto' && !arquivo) { setErro('Escolha a foto.'); return }
    setEnviando(true)
    try {
      grava(SENHA_KEY, senha)
      grava(NOME_KEY, nome.trim())
      const r = await chama({
        acao: 'pedir',
        senha,
        tipo,
        titulo: proprio ? titulo.trim() : '',
        subtitulo: proprio ? subtitulo.trim() : '',
        categoria: proprio ? categoria : '',
        tamanho: proprio ? '' : tamanho,
        assunto: assunto.trim(),
        nome: nome.trim(),
        charge: modoImagem === 'charge',
        imagem: modoImagem === 'link' ? link.trim() : '',
        arquivo: modoImagem === 'foto' ? await preparaFoto(arquivo) : null,
      })
      grava(PEDIDO_KEY, r.id)
      setEscolhida(0)
      setPedido({ estado: 'fila', tipo, ...r })
    } catch (err) {
      setErro(err.message)
    } finally {
      setEnviando(false)
    }
  }

  async function acao(nomeAcao) {
    setErro('')
    setEnviando(true)
    try {
      const r = await chama({ acao: nomeAcao, id: pedido.id, imagem: escolhida, senha })
      setPedido(p => ({ ...p, ...r }))
      if (nomeAcao === 'descartar') { grava(PEDIDO_KEY, ''); setPedido(null) }
    } catch (err) {
      setErro(err.message)
    } finally {
      setEnviando(false)
    }
  }

  function novo() {
    grava(PEDIDO_KEY, '')
    setPedido(null)
    setAssunto('')
    setTitulo('')
    setSubtitulo('')
    setLink('')
    setArquivo(null)
    setErro('')
  }

  const voltar = (
    <Link href="/news" className="inline-flex h-8 items-center gap-1 rounded-full px-2 text-[12px] font-semibold text-[#6B7280] hover:text-[#111]">
      <ChevronLeft className="h-4 w-4" /> News
    </Link>
  )
  const nomeTipo = (pedido?.tipo || tipo) === 'noticia' ? 'notícia' : 'meme'

  return (
    <PageShell>
      <PageBar title="Publicar" right={voltar} />
      <div className={`mx-auto ${pedido?.estado === 'pronto' ? 'max-w-[1100px]' : 'max-w-[680px]'}`}>
        {erro && <div className="mb-2 rounded-xl bg-[#FDECEE] px-4 py-3 text-[13px] text-[#B01A26]">{erro}</div>}

        {pedido?.estado === 'pronto' ? (
          <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start lg:gap-4">
            {/* O post como vai aparecer no site */}
            <article className="mb-2 overflow-hidden rounded-xl bg-white">
              <div className="bg-[#FFF7E0] px-4 py-2 text-[12px] font-semibold text-[#8A6A00] sm:px-8">Prévia: ainda não está no site. {pedido.imagens?.length > 1 ? 'Escolha a imagem e publique' : 'Publique ou descarte'} <span className="lg:hidden">no fim da página</span><span className="hidden lg:inline">ao lado</span>.</div>
              <div className="px-4 pb-4 pt-4 sm:px-8 sm:pt-6">
                {pedido.categoria && <Tag tone="navy">{pedido.categoria}</Tag>}
                <h1 className="mt-2 text-[26px] font-bold leading-tight tracking-tight text-[#111] sm:text-[34px]">{pedido.titulo}</h1>
                {pedido.subtitulo && <p className="mt-3 text-[16px] leading-relaxed text-[#3F4757] sm:text-[18px]">{pedido.subtitulo}</p>}
                {pedido.autor && <div className="mt-3 text-[13px] font-semibold text-[#111]">{pedido.autor}</div>}
              </div>
              {pedido.imagens?.length > 0 && <NewsMedia url={pedido.imagens[Math.min(escolhida, pedido.imagens.length - 1)]} alt={pedido.titulo} />}
              <div className="px-4 py-6 text-[16px] sm:px-8 sm:py-8">
                <NewsMarkdown content={pedido.conteudo} />
              </div>
            </article>

            {/* Escolha da imagem e publicação */}
            <aside className="lg:sticky lg:top-4">
              <CardShell title="Prévia pronta" subtitle="Só vai para o site quando você publicar.">
                <div className="space-y-4 p-4">
                  {pedido.imagens?.length > 1 && (
                    <div>
                      <Rotulo extra="toque para escolher">Qual imagem vai no post?</Rotulo>
                      <div className="grid grid-cols-2 gap-2">
                        {pedido.imagens.map((src, i) => (
                          <button key={src} type="button" onClick={() => setEscolhida(i)} className={`overflow-hidden rounded-lg border-2 transition-colors ${escolhida === i ? 'border-[#D01F2D]' : 'border-transparent opacity-60 hover:opacity-100'}`}>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={src} alt={`Opção ${i + 1}`} className="aspect-square w-full bg-[#F1F2F4] object-cover" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  <button type="button" disabled={enviando} onClick={() => acao('publicar')} className={`${botao} w-full bg-[#D01F2D] text-white hover:bg-[#B01A26]`}>
                    {enviando && <Loader2 className="h-4 w-4 animate-spin" />} Publicar na Tapitas News
                  </button>
                  <button type="button" disabled={enviando} onClick={() => acao('descartar')} className={`${botao} w-full bg-[#F1F2F4] text-[#111] hover:bg-[#E6E8EB]`}>Descartar</button>
                </div>
              </CardShell>
            </aside>
          </div>
        ) : pedido ? (
          <CardShell title={pedido.estado === 'publicado' ? 'Publicado!' : pedido.estado === 'pronto' ? 'Prévia pronta' : pedido.estado === 'erro' ? 'Não deu certo' : `Gerando o ${nomeTipo}…`}>
            <div className="space-y-4 p-4">
              {ativo && (
                <div className="flex items-start gap-3 text-[13px] leading-relaxed text-[#374151]">
                  <Loader2 className="mt-0.5 h-5 w-5 flex-shrink-0 animate-spin text-[#02275F]" />
                  <div>
                    <p>{pedido.estado === 'fila' ? (pedido.posicao > 1 ? `Na fila: ${pedido.posicao - 1} pedido(s) na frente.` : 'Na fila: começa em até 1 minuto.') : 'A IA está escrevendo e desenhando.'}</p>
                    <p className="text-[#6B7280]">Leva de 2 a 6 minutos. Pode fechar a página e voltar depois: o pedido fica guardado neste aparelho.</p>
                  </div>
                </div>
              )}

              {pedido.estado === 'erro' && (
                <p className="text-[13px] leading-relaxed text-[#374151]">{pedido.erro || 'Erro desconhecido.'} Se for falta de cota do Gemini ou da Cloudflare, tente de novo mais tarde.</p>
              )}

              {pedido.estado === 'publicado' && (
                <a href={pedido.link} className="inline-flex items-center gap-1 text-[14px] font-semibold text-[#02275F] hover:underline">
                  Ver o post <ExternalLink className="h-4 w-4" />
                </a>
              )}

              {['publicado', 'erro', 'descartado'].includes(pedido.estado) && (
                <button type="button" onClick={novo} className={`${botao} bg-[#02275F] text-white hover:bg-[#011B45]`}>Fazer outro</button>
              )}
              {ativo && (
                <button type="button" disabled={enviando} onClick={() => acao('descartar')} className="text-[12px] text-[#6B7280] underline hover:text-[#111]">Cancelar pedido</button>
              )}
            </div>
          </CardShell>
        ) : (
          <form onSubmit={envia}>
            <CardShell title="Publicar na Tapitas News" subtitle={proprio ? 'Seu texto vai do jeito que você escrever. Antes de ir para o site, você vê a prévia.' : 'Você conta a história, a IA escreve e desenha. Antes de ir para o site, você vê a prévia.'}>
              <div className="space-y-4 p-4">
                <div>
                  <Rotulo>O que você quer?</Rotulo>
                  <Segmented full options={[['meme', 'Meme (IA)'], ['noticia', 'Notícia (IA)'], ['proprio', 'Eu escrevo']]} value={tipo} onChange={trocaTipo} />
                </div>

                {proprio && (
                  <>
                    <div>
                      <Rotulo>Categoria</Rotulo>
                      <Segmented full options={[['Notícia', 'Notícia'], ['Meme', 'Meme']]} value={categoria} onChange={setCategoria} />
                    </div>
                    <div>
                      <Rotulo>Título</Rotulo>
                      <input value={titulo} onChange={e => setTitulo(e.target.value)} maxLength={200} className={campo} placeholder="Curto e forte" />
                    </div>
                    <div>
                      <Rotulo extra="opcional">Linha fina</Rotulo>
                      <input value={subtitulo} onChange={e => setSubtitulo(e.target.value)} maxLength={300} className={campo} placeholder="Uma frase que complementa o título" />
                    </div>
                  </>
                )}

                <div>
                  <Rotulo extra={proprio ? 'aceita Markdown (## intertítulo, **negrito**)' : tipo === 'meme' ? 'opcional' : ''}>{proprio ? 'Texto' : tipo === 'meme' ? 'Qual é a piada?' : 'Qual é a notícia?'}</Rotulo>
                  <textarea
                    value={assunto}
                    onChange={e => setAssunto(e.target.value)}
                    rows={proprio ? 12 : 6}
                    maxLength={proprio ? 20000 : 6000}
                    className={campo}
                    placeholder={proprio ? 'Escreva o post. Para pôr uma foto ou GIF no meio do texto: ![legenda](link)' : tipo === 'meme' ? 'Conte o que aconteceu (pode colar uma notícia inteira). Em branco: a IA escolhe a história mais engraçada da última rodada.' : 'Conte o que aconteceu, com os detalhes. O que você escrever é tratado como verdade.'}
                  />
                </div>

                {!proprio && (
                  <div>
                    <Rotulo extra={{ curto: '80 a 150 palavras', medio: '200 a 350 palavras', longo: '450 a 700 palavras' }[tamanho]}>Tamanho do texto</Rotulo>
                    <Segmented full options={[['curto', 'Curto'], ['medio', 'Médio'], ['longo', 'Longo']]} value={tamanho} onChange={setTamanho} />
                  </div>
                )}

                <div>
                  <Rotulo>Imagem</Rotulo>
                  <Segmented
                    full
                    options={[...(proprio ? [] : [['charge', 'Charge da IA']]), ['foto', 'Minha foto'], ['link', 'Link'], ...(tipo !== 'meme' ? [['nenhuma', 'Sem imagem']] : [])]}
                    value={modoImagem}
                    onChange={setModoImagem}
                  />
                  <div className="mt-2 text-[12px] text-[#6B7280]">
                    {modoImagem === 'charge' && <span className="inline-flex items-center gap-1"><Sparkles className="h-3.5 w-3.5" /> A IA desenha duas versões com os mascotes da liga e você escolhe uma.</span>}
                    {modoImagem === 'nenhuma' && 'O post sai sem foto de capa.'}
                  </div>
                  {modoImagem === 'foto' && (
                    <div className="mt-2">
                      <input ref={inputFoto} type="file" accept="image/*" className="hidden" onChange={e => setArquivo(e.target.files?.[0] || null)} />
                      <button type="button" onClick={() => inputFoto.current?.click()} className={`${botao} w-full border border-dashed border-[#C7CBD1] bg-white text-[#374151] hover:border-[#02275F]`}>
                        <ImagePlus className="h-4 w-4" /> {arquivo ? arquivo.name : 'Escolher foto ou GIF'}
                      </button>
                    </div>
                  )}
                  {modoImagem === 'link' && (
                    <input value={link} onChange={e => setLink(e.target.value)} className={`${campo} mt-2`} placeholder="Link do Drive, de um GIF ou de uma imagem da internet" inputMode="url" />
                  )}
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <Rotulo extra="opcional">Seu nome</Rotulo>
                    <input value={nome} onChange={e => setNome(e.target.value)} maxLength={40} className={campo} placeholder={proprio ? 'Aparece como autor' : 'Aparece como autor da pauta'} />
                  </div>
                  <div>
                    <Rotulo>Senha da liga</Rotulo>
                    <input value={senha} onChange={e => setSenha(e.target.value)} type="password" autoComplete="current-password" className={campo} required />
                  </div>
                </div>

                <button type="submit" disabled={enviando || !senha} className={`${botao} w-full bg-[#D01F2D] text-white hover:bg-[#B01A26]`}>
                  {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} {proprio ? 'Ver prévia' : 'Gerar prévia'}
                </button>
              </div>
            </CardShell>
          </form>
        )}
      </div>
    </PageShell>
  )
}
