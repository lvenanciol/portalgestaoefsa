import { useEffect, useMemo, useRef, useState } from 'react'
import pb from '@/lib/pocketbase/client'

/**
 * NUVEM DE PALAVRAS NO CARREGAMENTO — itens K1/K2/i2.3/k0 (04/12/2026)
 * ===================================================================
 * O DONO, sobre o FORMATO (item k0):
 *   "o formato da nuvem de palavras não está conforme print anexo de
 *    referência. Veja print do app com layout incorreto."
 *
 * O QUE ESTAVA ERRADO
 * -------------------
 * A versão anterior desenhava cada palavra dentro de um HEXÁGONO colorido com
 * clip-path. O print de referência (Mentimeter) não tem hexágono nenhum: é
 * TEXTO LIVRE, colorido, em tamanhos diferentes, distribuído como uma nuvem
 * de verdade. Os hexágonos escondiam a palavra (texto cortado por
 * `text-overflow`) e davam aparência de mapa, não de nuvem.
 *
 * O QUE MUDA AQUI
 * ---------------
 *  · sem hexágono, sem fundo — só texto
 *  · cor por palavra (paleta estável por hash) e leve rotação alternada nas
 *    palavras grandes, para o efeito de nuvem
 *  · tamanho da fonte proporcional ao VALOR (não à frequência) — o que o dono
 *    pediu nos itens K1/K2/i2.3
 *  · aparecem progressivamente, começando pelas maiores
 *
 * A fonte do dado continua a rota da tela. Se não houver valor, a nuvem fica
 * vazia e sobra só a barra — nunca palavra inventada.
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
    /**
     * BUSCA IMEDIATA, NÃO DEPOIS DO CARREGAMENTO — item b (06/12/2026)
     * ==============================================================
     * O DONO: "nuvem de palavras só começa a exibir depois de carregar barra
     * de progressão inteira, ao invés de exibir logo que identifica nuvem de
     * grupos de produtos".
     *
     * A nuvem usava a MESMA chamada da tabela (`fonte.url`) — a rota pesada do
     * nível. As palavras só apareciam quando ela terminava, ou seja, no fim.
     *
     * Agora há uma rota LEVE só para a nuvem (`fonteUrlNuvem`, servida do
     * cache local de métricas): os nomes dos grupos chegam em ~0,3 s,
     * enquanto a tabela continua carregando. A nuvem fica viva desde o
     * primeiro instante e não depende do fim da barra.
     */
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

    /* usa a rota LEVE quando existir — a nuvem não espera a tabela */
    const urlBusca = urlLeve || fonte.url
    if (tentou.current === urlBusca) return
    tentou.current = urlBusca
    let vivo = true

    pb.send(urlBusca, { method: 'GET' })
      .then((r: any) => {
        if (!vivo) return
        /**
         * ROTA LEVE PODE DEVOLVER `palavras` PRONTAS — 08/12/2026
         * ======================================================
         * `?nuvem=1` já entrega `[{ palavra, valor }]` calculado no servidor
         * (nome + valor por grupo, lido das tabelas locais em ~0,6 s). Sem
         * este ramo, a nuvem ficava vazia com essa rota — ela só sabia contar
         * campos de uma lista de registros.
         */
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
    return visiveis.map((p) => {
      const razao = Math.min(1, Math.max(0.06, p.valor / max))
      const lado = Math.sqrt(razao)
      return {
        ...p,
        tamanho: Math.round(13 + lado * 31),
        opacidade: 0.75 + lado * 0.25,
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
          {/**
           * TEXTO LIVRE — item k0 (04/12/2026)
           * Sem hexágono, sem caixa: as palavras fluem como no print de
           * referência do Mentimeter. `alignItems: baseline` mantém as linhas
           * com alturas diferentes sem buracos verticais.
           */}
          <div
            className="flex flex-wrap items-center justify-center px-6 max-w-5xl gap-x-3 gap-y-1"
            style={{ alignItems: 'baseline' }}
          >
            {escala.map((p, idx) => (
              <span
                key={p.texto}
                title={p.texto + ' · ' + brlCompacto(p.valor)}
                style={{
                  color: corDa(p.texto),
                  fontSize: p.tamanho + 'px',
                  fontWeight: p.tamanho > 28 ? 800 : p.tamanho > 20 ? 700 : 600,
                  opacity: p.opacidade,
                  lineHeight: 1.05,
                  /* rotação leve só nas maiores, alternando o sentido */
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
              </span>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

export default NuvemCarregando
