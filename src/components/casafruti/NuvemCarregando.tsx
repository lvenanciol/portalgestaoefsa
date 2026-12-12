import { useEffect, useMemo, useRef, useState } from 'react'
import pb from '@/lib/pocketbase/client'

/**
 * NUVEM DE PALAVRAS NO CARREGAMENTO
 * ================================
 * TEXTO LIVRE, colorido, tamanhos diferentes — o formato que o dono aprovou
 * (referência Mentimeter). Sem hexágono, sem fundo.
 *
 *  · cor por palavra (paleta estável por hash)
 *  · tamanho da fonte proporcional ao VALOR de R$ Mês de cada item
 *  · PARTICIPAÇÃO % ao lado do nome — itens (d)(e)(f), 12/12/2026
 *    ("JARDIM 26,76%"). É a mesma conta da coluna "% Part." da grade:
 *    valor do item ÷ total do nível.
 *  · aparecem progressivamente, começando pelas maiores
 */

export interface PalavraValor {
  texto: string
  /** valor em R$ do mês — define o tamanho da palavra */
  valor: number
}

interface Fonte {
  url: string
  campo: string
  campoValor?: string
  rotulo: string
}

/** conta/valoriza uma lista de registros */
function valorar(registros: any[], campo: string, campoValor: string): PalavraValor[] {
  const mapa = new Map<string, number>()
  const ignorar = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em', 'a', 'o', 'os', 'as', 'sem'])

  for (const r of registros) {
    let bruto = r?.[campo]
    if (bruto === null || bruto === undefined) {
      bruto = r?.empresa ?? r?.nome ?? null
    }
    if (bruto === null || bruto === undefined) continue

    const texto = String(bruto).trim()
    if (!texto || texto === '(sem grupo)') continue
    if (ignorar.has(texto.toLowerCase())) continue
    if (texto.length < 3) continue

    const v = Number(
      r?.[campoValor] ??
        r?.faturamento_mes ??
        r?.valor ??
        r?.faturamento ??
        r?.mes ??
        r?.custo_mes ??
        0,
    )
    mapa.set(texto, (mapa.get(texto) || 0) + (isNaN(v) ? 0 : Math.abs(v)))
  }

  return Array.from(mapa.entries())
    .map(([texto, valor]) => ({ texto, valor }))
    .sort((a, b) => b.valor - a.valor)
    .slice(0, 34)
}

export function NuvemCarregando({
  fonte,
  ativo,
  alturaMin = 260,
  palavrasValoradas,
  urlLeve,
}: {
  fonte: Fonte
  ativo: boolean
  alturaMin?: number
  palavrasValoradas?: PalavraValor[]
  /** rota LEVE só com nomes/valores dos grupos — carrega em milissegundos */
  urlLeve?: string
}) {
  const [palavras, setPalavras] = useState<PalavraValor[]>([])
  const [reveladas, setReveladas] = useState(0)
  const tentou = useRef<string>('')

  /* ---------- origem ---------- */
  useEffect(() => {
    if (!ativo) return

    if (palavrasValoradas && palavrasValoradas.length) {
      setPalavras(
        palavrasValoradas
          .filter((p) => p && p.texto && String(p.texto).trim().length >= 3)
          .map((p) => ({ texto: String(p.texto).trim(), valor: Math.abs(Number(p.valor) || 0) }))
          .sort((a, b) => b.valor - a.valor)
          .slice(0, 34),
      )
      return
    }

    const urlBusca = urlLeve || fonte.url
    if (tentou.current === urlBusca) return
    tentou.current = urlBusca
    let vivo = true

    pb.send(urlBusca, { method: 'GET' })
      .then((r: any) => {
        if (!vivo) return
        if (Array.isArray(r?.palavras) && r.palavras.length) {
          setPalavras(
            r.palavras
              .filter((p: any) => p && String(p.palavra || p.texto || '').trim().length >= 3)
              .map((p: any) => ({
                texto: String(p.palavra || p.texto || '').trim(),
                valor: Math.abs(Number(p.valor) || 0),
              }))
              .sort((a: any, b: any) => b.valor - a.valor)
              .slice(0, 34),
          )
          return
        }
        const lista =
          r?.grupos || r?.produtos || r?.itens || r?.linhas || r?.lojas || r?.empresas || []
        if (Array.isArray(lista) && lista.length) {
          setPalavras(valorar(lista, fonte.campo, fonte.campoValor || 'faturamento_mes'))
        }
      })
      .catch(() => {})

    return () => {
      vivo = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ativo, fonte.url, fonte.campo, fonte.campoValor, urlLeve])

  /* ---------- revelação em ondas ---------- */
  useEffect(() => {
    if (!palavras.length) {
      setReveladas(0)
      return
    }
    setReveladas(0)
    let atual = 0
    const timer = setInterval(() => {
      atual += 5
      if (atual >= palavras.length) {
        setReveladas(palavras.length)
        clearInterval(timer)
      } else {
        setReveladas(atual)
      }
    }, 160)
    return () => clearInterval(timer)
  }, [palavras])

  /**
   * ESCALA PELO VALOR — raiz quadrada sobre a razão ao maior.
   * Fonte de 13px (menor valor) a 44px (maior). A raiz evita que uma palavra
   * com 100× o valor de outra vire 100× maior — a nuvem continuaria legível.
   */
  const escala = useMemo(() => {
    const visiveis = palavras.slice(0, reveladas || palavras.length)
    if (!visiveis.length) return []
    const max = Math.max(...palavras.map((p) => p.valor), 1)
    const total = palavras.reduce((a, p) => a + (p.valor || 0), 0)
    return visiveis.map((p) => {
      const razao = Math.min(1, Math.max(0.06, p.valor / max))
      const lado = Math.sqrt(razao)
      return {
        ...p,
        tamanho: Math.round(13 + lado * 31),
        opacidade: 0.75 + lado * 0.25,
        /**
         * PARTICIPAÇÃO % — itens (d)(e)(f), 12/12/2026
         * valor do item ÷ total do nível — a mesma conta da coluna "% Part."
         */
        parte: total > 0 ? (p.valor / total) * 100 : 0,
      }
    })
  }, [palavras, reveladas])

  const PALETA = [
    '#1F7A4D',
    '#0E7490',
    '#7C3AED',
    '#B45309',
    '#BE123C',
    '#1D4ED8',
    '#047857',
    '#9333EA',
    '#C2410C',
    '#0F766E',
  ]
  const corDa = (texto: string) => {
    let h = 0
    for (let i = 0; i < texto.length; i++) h = (h * 31 + texto.charCodeAt(i)) % 997
    return PALETA[h % PALETA.length]
  }
  const brlCompacto = (v: number) => {
    if (!v) return ''
    if (v >= 1e6) return 'R$ ' + (v / 1e6).toFixed(1).replace('.', ',') + ' Mi'
    if (v >= 1e3) return 'R$ ' + Math.round(v / 1e3) + ' mil'
    return 'R$ ' + Math.round(v)
  }
  const fmtPct = (v: number) =>
    v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

  if (!ativo) return null

  return (
    <div
      className="w-full flex flex-col items-center justify-center rounded-xl overflow-hidden"
      style={{ minHeight: alturaMin, background: '#FCFDFC', border: '1px dashed #E5E7EB' }}
      aria-live="polite"
      aria-label="Conteúdo em carregamento"
    >
      {escala.length === 0 ? (
        <div className="text-[11.5px] text-gray-400 text-center px-6">
          {fonte.rotulo}…
          <div className="text-[10.5px] text-gray-400 mt-1">
            a nuvem aparece quando o conteúdo começar a chegar
          </div>
        </div>
      ) : (
        <>
          <div className="text-[10px] font-semibold uppercase tracking-wide text-gray-400 mb-2">
            {fonte.rotulo} em carregamento
          </div>
          <div
            className="flex flex-wrap items-center justify-center px-6 max-w-5xl gap-x-3 gap-y-1"
            style={{ alignItems: 'baseline' }}
          >
            {escala.map((p, idx) => (
              <span
                key={p.texto}
                title={p.texto + ' · ' + brlCompacto(p.valor) + ' · ' + fmtPct(p.parte) + '%'}
                style={{
                  color: corDa(p.texto),
                  fontSize: p.tamanho + 'px',
                  fontWeight: p.tamanho > 28 ? 800 : p.tamanho > 20 ? 700 : 600,
                  opacity: p.opacidade,
                  lineHeight: 1.05,
                  transform:
                    p.tamanho > 30
                      ? 'rotate(' +
                        (idx % 3 === 0 ? '-4deg' : idx % 3 === 1 ? '3deg' : '0deg') +
                        ')'
                      : undefined,
                  display: 'inline-block',
                  transition: 'opacity 260ms ease',
                  whiteSpace: 'nowrap',
                }}
              >
                {p.texto}
                <span
                  style={{
                    fontSize: Math.max(9, Math.round(p.tamanho * 0.42)) + 'px',
                    fontWeight: 600,
                    opacity: 0.85,
                    marginLeft: '0.22em',
                  }}
                >
                  {fmtPct(p.parte)}%
                </span>
              </span>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

export default NuvemCarregando
