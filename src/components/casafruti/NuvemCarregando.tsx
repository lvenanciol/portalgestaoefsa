import { useEffect, useMemo, useRef, useState } from 'react'
import pb from '@/lib/pocketbase/client'

/**
 * NUVEM DE PALAVRAS NO CARREGAMENTO — item K1/K2 (04/12/2026)
 * ==========================================================
 * O DONO:
 *   "exiba acima da barra de progressão, nuvem de palavras coloridas com os
 *    itens mais relevantes durante o carregamento... o TAMANHO DA FONTE deve
 *    ser PROPORCIONAL AO VALOR de cada grupo no mês, de acordo com que forem
 *    sendo identificados".
 *
 * TRÊS MUDANÇAS EM RELAÇÃO À VERSÃO ANTERIOR
 * ------------------------------------------
 * 1. TAMANHO PELO VALOR, NÃO PELA FREQUÊNCIA
 *    Antes o tamanho saía da CONTAGEM de registros. Agora sai do valor
 *    (faturamento, despesa, custo…): "HORTIFRUTI" com R$ 5,4 Mi é um hexágono
 *    grande; "JARDIM" com R$ 224 mil é pequeno. É o que o dono pediu e é o que
 *    faz a nuvem informar algo.
 *
 * 2. CARGA PROGRESSIVA
 *    "de acordo com que forem sendo identificados". A nuvem abre vazia e as
 *    palavras vão aparecendo em ondas, com as maiores primeiro — a rota já
 *    devolve a lista ordenada por valor, então basta revelar em lotes.
 *
 * 3. FONTE POR NÍVEL
 *    No nível 1 a nuvem mostra GRUPOS; no nível 2, SUBGRUPOS; no nível 3,
 *    PRODUTOS. Quem chama passa a rota do nível certo.
 *
 * DE ONDE VÊM AS PALAVRAS
 * -----------------------
 * Nunca invento palavra. A lista vem da mesma rota que alimenta a grade.
 * Se a rota falhar, a nuvem fica vazia e o usuário vê só a barra — que é a
 * verdade, melhor que decoração enganosa.
 */

export interface PalavraValor {
  texto: string
  /** valor em R$ do mês — define o tamanho do hexágono */
  valor: number
}

interface Fonte {
  /** rota completa para ler o conteúdo (sem o domínio) */
  url: string
  /** campo de texto (ex.: 'grupo', 'produto', 'natureza', 'loja') */
  campo: string
  /** campo numérico que define o tamanho (ex.: 'faturamento_mes') */
  campoValor?: string
  /** rótulo do que está carregando */
  rotulo: string
}

/**
 * Lê uma lista de registros e devolve pares texto→valor.
 * Ignora termos vazios, curtos e genéricos.
 */
function valorar(registros: any[], campo: string, campoValor: string): PalavraValor[] {
  const mapa = new Map<string, number>()
  const ignorar = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em', 'a', 'o', 'os', 'as', 'sem'])

  for (const r of registros) {
    let bruto = r?.[campo]
    if (bruto === null || bruto === undefined) {
      /* alguns payloads usam `empresa`/`nome` para o mesmo dado */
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
    const valor = isNaN(v) ? 0 : Math.abs(v)
    mapa.set(texto, (mapa.get(texto) || 0) + valor)
  }

  return Array.from(mapa.entries())
    .map(([texto, valor]) => ({ texto, valor }))
    .sort((a, b) => b.valor - a.valor)
    .slice(0, 30)
}

export function NuvemCarregando({
  fonte,
  ativo,
  alturaMin = 260,
  palavrasValoradas,
}: {
  fonte: Fonte
  ativo: boolean
  alturaMin?: number
  /**
   * Palavras já com valor, quando a tela tem a lista carregada.
   * Preferido sempre que disponível: evita consulta e reflete exatamente
   * o que a grade vai mostrar.
   */
  palavrasValoradas?: PalavraValor[]
}) {
  const [palavras, setPalavras] = useState<PalavraValor[]>([])
  const [reveladas, setReveladas] = useState(0)
  const tentou = useRef<string>('')

  /* ---------- 1. origem das palavras ---------- */
  useEffect(() => {
    if (!ativo) return

    /* lista pronta vinda da tela */
    if (palavrasValoradas && palavrasValoradas.length) {
      setPalavras(
        palavrasValoradas
          .filter((p) => p && p.texto && p.texto.trim().length >= 3)
          .map((p) => ({ texto: String(p.texto).trim(), valor: Math.abs(Number(p.valor) || 0) }))
          .sort((a, b) => b.valor - a.valor)
          .slice(0, 30),
      )
      return
    }

    if (tentou.current === fonte.url) return
    tentou.current = fonte.url
    let vivo = true

    pb.send(fonte.url, { method: 'GET' })
      .then((r: any) => {
        if (!vivo) return
        const lista =
          r?.grupos || r?.produtos || r?.itens || r?.linhas || r?.lojas || r?.empresas || []
        if (Array.isArray(lista) && lista.length) {
          setPalavras(valorar(lista, fonte.campo, fonte.campoValor || 'faturamento_mes'))
        }
      })
      .catch(() => {
        /* apoio visual: sem dado, fica só a barra */
      })

    return () => {
      vivo = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ativo, fonte.url, fonte.campo, fonte.campoValor])

  /**
   * ---------- 2. revelação em ondas ----------
   * "de acordo com que forem sendo identificados": as palavras aparecem em
   * lotes de 5 a cada 160 ms, começando pelas de maior valor. Dá a sensação
   * de leitura em andamento e não despeja 30 nomes de uma vez.
   */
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
   * ---------- 3. escala pelo VALOR ----------
   * `razao = valor / maiorValor` (0..1). A ÁREA cresce com o valor, então o
   * lado cresce com √razao — convenção de nuvem de palavras.
   * Hexágono de 46px (o menor valor) a 210px (o maior).
   *
   * O piso de 8% evita que um grupo com R$ 200 ao lado de um com R$ 5 Mi vire
   * um ponto ilegível: ainda dá para ler o nome.
   */
  const escala = useMemo(() => {
    const visiveis = palavras.slice(0, reveladas || palavras.length)
    if (!visiveis.length) return []
    const max = Math.max(...palavras.map((p) => p.valor), 1)
    return visiveis.map((p) => {
      const razao = Math.min(1, Math.max(0.08, p.valor / max))
      const lado = Math.sqrt(razao)
      return {
        ...p,
        altura: Math.round(46 + lado * 164),
        opacidade: 0.6 + lado * 0.4,
      }
    })
  }, [palavras, reveladas])

  if (!ativo) return null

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
  const brlCompacto = (v: number) => {
    if (!v) return ''
    if (v >= 1e6) return 'R$ ' + (v / 1e6).toFixed(1).replace('.', ',') + ' Mi'
    if (v >= 1e3) return 'R$ ' + Math.round(v / 1e3) + ' mil'
    return 'R$ ' + Math.round(v)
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
          <div className="text-[10px] font-semibold uppercase tracking-wide text-gray-400 mb-3">
            {fonte.rotulo} em carregamento
          </div>
          <div className="flex flex-wrap items-center justify-center gap-1 px-6 max-w-5xl">
            {escala.map((p) => {
              const larg = Math.round(p.altura * 0.92)
              return (
                <span
                  key={p.texto}
                  title={p.texto + ' · ' + brlCompacto(p.valor)}
                  className="grid place-items-center font-bold text-white shrink-0"
                  style={{
                    width: larg + 'px',
                    height: p.altura + 'px',
                    clipPath: 'polygon(25% 0%, 75% 0%, 100% 50%, 75% 100%, 25% 100%, 0% 50%)',
                    background: corDa(p.texto),
                    opacity: p.opacidade,
                    transition: 'opacity 240ms ease, transform 240ms ease',
                    fontSize: Math.max(8, Math.round(p.altura * 0.155)) + 'px',
                    lineHeight: 1.05,
                    padding: '0 8px',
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
