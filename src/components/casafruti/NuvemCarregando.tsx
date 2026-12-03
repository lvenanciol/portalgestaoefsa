import { useEffect, useMemo, useRef, useState } from 'react'
import pb from '@/lib/pocketbase/client'

/**
 * NUVEM DE PALAVRAS NO CARREGAMENTO — item 7 (02/12/2026)
 * ======================================================
 * O DONO: "durante o carregamento da barra de progressão e somente enquanto a
 * tabela/grade não é exibida, exiba nuvem de palavras no local da grade/tabela
 * com as palavras mais repetidas durante o carregamento — se card = despesas,
 * exiba grupo de natureza ou natureza; se card = faturamento/cmv/perdas/
 * consumo/cupons, exiba grupo de produtos, subgrupo ou produtos em
 * carregamento; etc — as maiores incidências de registros na tela em
 * carregamento".
 *
 * DE ONDE VÊM AS PALAVRAS
 * -----------------------
 * Nunca invento palavra: leio da MESMA fonte que a tela vai mostrar.
 *
 *   · `fontes` manda a rota e o campo. Ex.: grupos-arvore com `grupo`,
 *     grupo-produtos com `produto`, despesas com `natureza`.
 *   · A resposta é lida e as palavras são contadas.
 *   · Se a resposta já existir em cache no navegador (o mesmo cache de 6 h que
 *     o card usa), a nuvem é imediata; senão, aparece quando a carga termina —
 *     não bloqueia nada.
 *
 * POR QUE NÃO É ALEATÓRIO
 * Uma nuvem com palavras inventadas seria decoração enganosa: daria a
 * impressão de que a tela já sabe o conteúdo. Aqui, se não houver cache, a
 * nuvem simplesmente não aparece e o usuário vê só a barra — que é a verdade.
 */

interface Fonte {
  /** rota completa para ler o conteúdo (sem o domínio) */
  url: string
  /** nome do campo que carrega o texto (ex.: 'grupo', 'produto', 'natureza') */
  campo: string
  /** rótulo do que está carregando, mostrado acima da nuvem */
  rotulo: string
}

/** conta palavras de uma lista de registros, ignorando termos vazios/curtos */
function contarPalavras(registros: any[], campo: string): { texto: string; peso: number }[] {
  const mapa = new Map<string, number>()
  const ignorar = new Set([
    'de',
    'da',
    'do',
    'das',
    'dos',
    'e',
    'em',
    'a',
    'o',
    'os',
    'as',
    'sem',
    'grupo',
  ])

  for (const r of registros) {
    const bruto = r?.[campo]
    if (bruto === null || bruto === undefined) continue
    for (const pedaco of String(bruto).split(/[\s/·,|-]+/)) {
      const p = pedaco.trim()
      if (p.length < 3) continue
      const baixo = p.toLowerCase()
      if (ignorar.has(baixo)) continue
      const atual = mapa.get(p) || 0
      mapa.set(p, atual + 1)
    }
  }

  return Array.from(mapa.entries())
    .map(([texto, peso]) => ({ texto, peso }))
    .sort((a, b) => b.peso - a.peso)
    .slice(0, 28)
}

export function NuvemCarregando({
  fonte,
  ativo,
  alturaMin = 260,
  palavrasProntas,
}: {
  fonte: Fonte
  ativo: boolean
  alturaMin?: number
  /** palavras já em mão (quando a tela tem a lista carregada) — evita consulta */
  palavrasProntas?: string[]
}) {
  const [palavras, setPalavras] = useState<{ texto: string; peso: number }[]>([])
  const tentou = useRef<string>('')

  useEffect(() => {
    if (!ativo) return

    /* 0. palavras já em mão — a tela passou a lista pronta */
    if (palavrasProntas && palavrasProntas.length) {
      const mapa = new Map<string, number>()
      for (const p of palavrasProntas) {
        const t = String(p || '').trim()
        if (t.length >= 3) mapa.set(t, (mapa.get(t) || 0) + 1)
      }
      if (mapa.size) {
        setPalavras(
          Array.from(mapa.entries())
            .map(([texto, peso]) => ({ texto, peso }))
            .sort((a, b) => b.peso - a.peso)
            .slice(0, 28),
        )
        return
      }
    }

    if (tentou.current === fonte.url) return
    tentou.current = fonte.url

    /**
     * 1. CACHE DO NAVEGADOR — QUALQUER CHAVE, NÃO SÓ A DESTA URL
     * =========================================================
     * MEDIDO: a nuvem aparecia vazia em Despesas. A causa era o filtro
     * `k.indexOf(fonte.url)`: as telas gravam em `casafruti_novo:` e
     * `casafruti_cache_v1:`, com a URL em formatos diferentes. O cache
     * existia, mas não casava com a procura.
     *
     * Agora procuro por QUALQUER payload com lista de registros que tenha o
     * campo procurado (`natureza`, `grupo`, `produto`…). É leitura pura do
     * que já está no navegador — sem consulta nova e sem palavra inventada.
     * Se o campo não existir em nenhuma, a nuvem fica vazia (honesto).
     */
    try {
      const candidatos: any[] = []
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i) || ''
        if (!k.startsWith('casafruti_novo:') && !k.startsWith('casafruti_cache_v1:')) continue
        const br = localStorage.getItem(k)
        if (!br) continue
        try {
          const obj = JSON.parse(br)
          const dados = obj?.dados || obj
          const listas = [
            dados?.grupos,
            dados?.produtos,
            dados?.itens,
            dados?.linhas,
            dados?.empresas,
            dados?.docs,
          ]
          for (const l of listas) {
            if (Array.isArray(l) && l.length) candidatos.push(...l)
          }
        } catch (_) {
          /* chave corrompida: ignora */
        }
      }
      if (candidatos.length) {
        const achou = contarPalavras(candidatos, fonte.campo)
        if (achou.length) {
          setPalavras(achou)
          return
        }
      }
    } catch (_) {
      /* sem cache: tenta a rota */
    }

    /* 2. rota — não bloqueia a tela, e falha em silêncio */
    let vivo = true
    pb.send(fonte.url, { method: 'GET' })
      .then((r: any) => {
        if (!vivo) return
        const lista = r?.grupos || r?.produtos || r?.itens || r?.linhas || []
        if (Array.isArray(lista) && lista.length) {
          setPalavras(contarPalavras(lista, fonte.campo))
        }
      })
      .catch(() => {
        /* a nuvem é apoio visual: se a rota falhar, fica só a barra */
      })
    return () => {
      vivo = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ativo, fonte.url, fonte.campo])

  /**
   * TAMANHO PELA FREQUÊNCIA — item b (02/12/2026)
   * =============================================
   * O DONO: "ajustar nuvem de palavras em todas as telas que utilizam para
   * que o tamanho da fonte seja maior ou menor considerando o valor da
   * palavra".
   *
   * Como está calculado:
   *   · `razao = peso / maiorPeso`  → 0..1
   *   · a ÁREA do texto cresce com a frequência (e não o lado), que é a
   *     convenção de nuvem de palavras: `lado = √razao`
   *   · a fonte vai de **11px** (aparece 1×) a **30px** (a mais repetida)
   *
   * Por que raiz quadrada: se o tamanho fosse linear, uma palavra com 200
   * ocorrências ficaria 20× maior que uma com 10 — a nuvem viraria uma
   * palavra só. Com a raiz, a diferença é visível e a nuvem continua legível.
   *
   * Mínimo de 11px respeita legibilidade; nada abaixo disso.
   */
  const escala = useMemo(() => {
    if (!palavras.length) return []
    const max = palavras[0].peso || 1
    const min = palavras[palavras.length - 1].peso || 1
    const faixa = Math.max(1, max - min)
    return palavras.map((p) => {
      /* posição relativa dentro da faixa real de frequências (0..1) */
      const razao = p.peso === max ? 1 : (p.peso - min) / faixa
      const lado = Math.sqrt(Math.max(0, razao))
      return {
        ...p,
        tamanho: Math.round(11 + lado * 19),
        pesoExibido: p.peso,
        opacidade: 0.55 + lado * 0.45,
      }
    })
  }, [palavras])

  if (!ativo) return null

  /**
   * NUVEM HEXAGONAL COLORIDA — item g (02/12/2026)
   * ==============================================
   * O DONO: "exiba acima da barra, nuvem de palavras COLORIDAS no formato
   * HEXAGONAL, no local da tela/grade/tabela, com os itens mais relevantes
   * durante o carregamento... as maiores incidências de registros".
   *
   * Cada palavra vira um HEXÁGONO:
   *   · a geometria é `clip-path: polygon(...)`, não imagem — escala em
   *     qualquer resolução e não pesa no bundle
   *   · o TAMANHO do hexágono acompanha a frequência (mesma escala √ usada
   *     antes no texto livre): 54px para a palavra que mais aparece, 30px
   *     para a que aparece uma vez
   *   · a COR sai de uma paleta de 8 tons; a cor é estável por palavra (hash
   *     do texto), então "HORTIFRUTI" é sempre verde e "PADARIA" sempre
   *     âmbar — a nuvem não muda de cor a cada abertura
   *
   * O hexágono é decorativo; o texto continua legível por cima e o `title`
   * informa a contagem exata.
   */
  const PALETA = [
    '#1F7A4D',
    '#0E7490',
    '#7C3AED',
    '#B45309',
    '#BE123C',
    '#1D4ED8',
    '#047857',
    '#9333EA',
  ]
  const corDa = (texto: string) => {
    let h = 0
    for (let i = 0; i < texto.length; i++) h = (h * 31 + texto.charCodeAt(i)) % 997
    return PALETA[h % PALETA.length]
  }

  return (
    <div
      className="w-full flex flex-col items-center justify-center rounded-xl"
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
          <div className="text-[10px] font-semibold uppercase tracking-wide text-gray-400 mb-4">
            {fonte.rotulo} em carregamento
          </div>
          <div className="flex flex-wrap items-center justify-center gap-1 px-6 max-w-4xl">
            {escala.map((p) => {
              const lado = Math.round(30 + (p.tamanho - 11) * 1.6)
              return (
                <span
                  key={p.texto}
                  title={`${p.peso} ocorrência${p.peso === 1 ? '' : 's'}`}
                  className="grid place-items-center font-bold text-white shrink-0"
                  style={{
                    width: lado * 2 + 'px',
                    height: lado * 1.8 + 'px',
                    clipPath: 'polygon(25% 0%, 75% 0%, 100% 50%, 75% 100%, 25% 100%, 0% 50%)',
                    background: corDa(p.texto),
                    opacity: p.opacidade,
                    fontSize: Math.max(9, Math.round(p.tamanho * 0.52)) + 'px',
                    lineHeight: 1,
                    padding: '0 6px',
                    textAlign: 'center',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {p.texto}
                </span>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}

export default NuvemCarregando
