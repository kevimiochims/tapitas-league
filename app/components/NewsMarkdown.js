import ReactMarkdown from 'react-markdown'
import NewsMedia from './NewsMedia'

// Texto de uma notícia da Tapitas News (Markdown), igual na página do post e
// na prévia do gerador (/news/publicar).
export default function NewsMarkdown({ content }) {
  return (
    <ReactMarkdown
        components={{
            h1: ({ children }) => <h1 className="mb-3 mt-6 text-[24px] font-bold leading-tight text-[#111]">{children}</h1>,
            h2: ({ children }) => <h2 className="mb-3 mt-6 text-[20px] font-bold leading-tight text-[#111]">{children}</h2>,
            h3: ({ children }) => <h3 className="mb-2 mt-5 text-[17px] font-bold text-[#111]">{children}</h3>,
            p: ({ children }) => <p className="mb-4 leading-[1.7] text-[#2F3542]">{children}</p>,
            strong: ({ children }) => <strong className="font-semibold text-[#111]">{children}</strong>,
            em: ({ children }) => <em className="font-semibold not-italic text-[#02275F]">{children}</em>,
            ul: ({ children }) => <ul className="mb-4 list-disc space-y-1 pl-5 text-[#2F3542]">{children}</ul>,
            ol: ({ children }) => <ol className="mb-4 list-decimal space-y-1 pl-5 text-[#2F3542]">{children}</ol>,
            li: ({ children }) => <li className="leading-[1.7]">{children}</li>,
            hr: () => <hr className="my-6 border-[#E6E8EB]" />,
            blockquote: ({ children }) => <blockquote className="my-4 border-l-4 border-[#02275F] bg-[#F6F7F9] py-2 pl-4 pr-3 text-[#3F4757]">{children}</blockquote>,
            // Foto, GIF ou vídeo no meio do texto, com a legenda (texto alternativo) embaixo
            img: ({ src, alt }) => (
                <span className="my-6 block">
                    <NewsMedia url={src} alt={alt} className="rounded-lg" />
                    {alt && <span className="mt-1.5 block text-[12px] leading-snug text-[#6B7280]">{alt}</span>}
                </span>
            ),
        }}
    >
        {content || ''}
    </ReactMarkdown>
  )
}
