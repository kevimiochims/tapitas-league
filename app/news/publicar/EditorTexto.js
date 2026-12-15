'use client'

// Editor do texto de um post (Markdown) com barra de formatação: negrito,
// destaque, intertítulo, citação, lista, link e foto/GIF/vídeo no ponto do
// cursor. "Ver como fica" mostra o texto como sai no site.
// enviaFoto(file | link) → url pública da imagem (sobe pela planilha).

import { useEffect, useRef, useState } from 'react'
import { Bold, Heading2, Highlighter, ImagePlus, Link2, List, Loader2, Quote, Film } from 'lucide-react'
import { Segmented } from '../../components/ui'
import NewsMarkdown from '../../components/NewsMarkdown'

const BOTAO = 'inline-flex h-8 min-w-8 items-center justify-center gap-1 rounded-md px-2 text-[12px] font-semibold text-[#374151] transition-colors hover:bg-[#E6E8EB] disabled:opacity-50'

export default function EditorTexto({ value, onChange, enviaFoto, rows = 12, placeholder, maxLength = 20000 }) {
  const ref = useRef(null)
  const inputFoto = useRef(null)
  const [modo, setModo] = useState('escrever')
  const [subindo, setSubindo] = useState(false)
  const [erro, setErro] = useState('')
  // Valor e cursor de agora (a foto sobe em segundo plano; quando volta, o
  // texto pode ter mudado)
  const atual = useRef(value)
  useEffect(() => { atual.current = value }, [value])
  const cursor = useRef([value.length, value.length])
  const lembraCursor = () => { const el = ref.current; if (el) cursor.current = [el.selectionStart, el.selectionEnd] }

  // Troca o trecho selecionado (ou insere no cursor) e devolve o foco
  function aplica(fn) {
    const v = atual.current
    const [ini, fim] = cursor.current.map(n => Math.min(n, v.length))
    const r = fn(v.slice(0, ini), v.slice(ini, fim), v.slice(fim))
    atual.current = r.texto
    cursor.current = r.cursor
    onChange(r.texto)
    requestAnimationFrame(() => {
      const el = ref.current
      if (!el) return
      el.focus()
      el.setSelectionRange(r.cursor[0], r.cursor[1])
    })
  }

  const envolve = (antes, depois, exemplo) => aplica((a, sel, d) => {
    const meio = sel || exemplo
    return { texto: a + antes + meio + depois + d, cursor: [a.length + antes.length, a.length + antes.length + meio.length] }
  })

  // Prefixo no começo de cada linha selecionada (## , > , - )
  const prefixa = (prefixo, exemplo) => aplica((a, sel, d) => {
    const inicioLinha = a.lastIndexOf('\n') + 1
    const fimLinha = d.indexOf('\n') < 0 ? d.length : d.indexOf('\n')
    const antes = a.slice(0, inicioLinha)
    const depois = d.slice(fimLinha)
    const bloco = a.slice(inicioLinha) + sel + d.slice(0, fimLinha)
    const novo = (bloco || exemplo).split('\n').map(l => (l.startsWith(prefixo) ? l : prefixo + l)).join('\n')
    return { texto: antes + novo + depois, cursor: bloco ? [antes.length + novo.length, antes.length + novo.length] : [antes.length + prefixo.length, antes.length + novo.length] }
  })

  // Bloco sozinho (foto): com linha em branco antes e depois
  const insereBloco = bloco => aplica((a0, sel, d) => {
    const a = a0 + sel
    const antes = a && !a.endsWith('\n\n') ? (a.endsWith('\n') ? '\n' : '\n\n') : ''
    const depois = d && !d.startsWith('\n\n') ? (d.startsWith('\n') ? '\n' : '\n\n') : ''
    const ini = a.length + antes.length + 2
    return { texto: a + antes + bloco + depois + d, cursor: [ini, ini + bloco.indexOf(']') - 2] }
  })

  function link() {
    const url = window.prompt('Link (começa com http):')
    if (!url) return
    envolve('[', `](${url.trim()})`, 'texto do link')
  }

  async function foto(entrada) {
    setErro('')
    setSubindo(true)
    try {
      const url = await enviaFoto(entrada)
      insereBloco(`![Legenda da foto](${url})`)
    } catch (e) {
      setErro(e.message)
    } finally {
      setSubindo(false)
      if (inputFoto.current) inputFoto.current.value = ''
    }
  }

  function midiaPorLink() {
    const url = window.prompt('Link da foto, do GIF ou do vídeo do YouTube (Drive também vale):')
    if (!url) return
    // YouTube e Giphy o site mostra direto; o resto passa pela planilha
    if (/youtu\.?be|giphy\.com/i.test(url)) insereBloco(`![Legenda](${url.trim()})`)
    else foto(url.trim())
  }

  return (
    <div className="overflow-hidden rounded-lg border border-[#E6E8EB] focus-within:border-[#02275F]">
      <div className="flex flex-wrap items-center gap-0.5 border-b border-[#E6E8EB] bg-[#F6F7F9] px-1.5 py-1">
        {modo === 'escrever' && (
          <>
            <button type="button" title="Negrito" className={BOTAO} onClick={() => envolve('**', '**', 'negrito')}><Bold className="h-4 w-4" /></button>
            <button type="button" title="Destaque (azul)" className={BOTAO} onClick={() => envolve('*', '*', 'destaque')}><Highlighter className="h-4 w-4" /></button>
            <button type="button" title="Intertítulo" className={BOTAO} onClick={() => prefixa('## ', 'Intertítulo')}><Heading2 className="h-4 w-4" /></button>
            <button type="button" title="Citação" className={BOTAO} onClick={() => prefixa('> ', 'Citação')}><Quote className="h-4 w-4" /></button>
            <button type="button" title="Lista" className={BOTAO} onClick={() => prefixa('- ', 'Item')}><List className="h-4 w-4" /></button>
            <button type="button" title="Link" className={BOTAO} onClick={link}><Link2 className="h-4 w-4" /></button>
            <span className="mx-1 h-5 w-px bg-[#D9DCE1]" />
            <input ref={inputFoto} type="file" accept="image/*" className="hidden" onChange={e => e.target.files?.[0] && foto(e.target.files[0])} />
            <button type="button" title="Foto ou GIF do aparelho, onde está o cursor" className={BOTAO} disabled={subindo} onClick={() => inputFoto.current?.click()}>
              {subindo ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}<span>Foto</span>
            </button>
            <button type="button" title="Foto, GIF ou vídeo do YouTube por link" className={BOTAO} disabled={subindo} onClick={midiaPorLink}><Film className="h-4 w-4" /><span>Por link</span></button>
          </>
        )}
        <div className="ml-auto w-[190px]">
          <Segmented full options={[['escrever', 'Escrever'], ['ver', 'Ver como fica']]} value={modo} onChange={setModo} />
        </div>
      </div>
      {modo === 'escrever' ? (
        <textarea
          ref={ref}
          value={value}
          onChange={e => { onChange(e.target.value); cursor.current = [e.target.selectionStart, e.target.selectionEnd] }}
          onSelect={lembraCursor}
          onKeyUp={lembraCursor}
          onClick={lembraCursor}
          rows={rows}
          maxLength={maxLength}
          placeholder={placeholder}
          className="block w-full resize-y bg-white px-3 py-2 text-[14px] leading-relaxed text-[#111] outline-none placeholder:text-[#9CA3AF]"
        />
      ) : (
        <div className="min-h-[200px] bg-white px-4 py-3 text-[15px]">
          {value.trim() ? <NewsMarkdown content={value} /> : <p className="text-[13px] text-[#9CA3AF]">Nada escrito ainda.</p>}
        </div>
      )}
      {erro && <div className="border-t border-[#E6E8EB] bg-[#FDECEE] px-3 py-2 text-[12px] text-[#B01A26]">{erro}</div>}
      <details className="border-t border-[#E6E8EB] bg-[#F6F7F9] px-3 py-2 text-[12px] text-[#6B7280]">
        <summary className="cursor-pointer font-semibold text-[#374151]">Como formatar</summary>
        <ul className="mt-2 space-y-1 leading-relaxed">
          <li><b className="text-[#111]">**negrito**</b> · <span className="font-semibold text-[#02275F]">*destaque*</span> (sai em azul)</li>
          <li><code>## Intertítulo</code> numa linha sozinha</li>
          <li><code>&gt; citação</code> (sai num quadro) · <code>- item</code> (lista)</li>
          <li><code>[texto](https://link)</code> para um link</li>
          <li><code>![legenda](link)</code> numa linha sozinha: foto, GIF ou vídeo do YouTube no meio do texto, com a legenda embaixo. Os botões <b>Foto</b> e <b>Por link</b> fazem isso por você, onde estiver o cursor; depois troque &quot;Legenda da foto&quot; pelo texto que quiser.</li>
          <li>Deixe uma linha em branco entre os parágrafos.</li>
        </ul>
      </details>
    </div>
  )
}
