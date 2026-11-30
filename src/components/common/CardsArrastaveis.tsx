import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'

/**
 * CARDS ARRASTÁVEIS EM GRADE — pedido do dono, 30/11/2026
 * =======================================================
 * "Exibir os cards em 6 colunas e permitir organizar/mover os cards por meio
 *  de clique e arrasto."
 *
 * POR QUE `CSS order` E NÃO REORDENAR A LISTA
 * Cada card carrega os próprios dados (com cache próprio) e pode ter um modal
 * aberto. Remontar o componente a cada arrasto dispararia nova requisição e
 * perderia o estado. Com `order`, o card muda de posição visual sem ser
 * desmontado — e nada recarrega.
 *
 * COMO O ARRASTO FUNCIONA AQUI
 * O React não propaga eventos HTML5 de drag pelo `onDragStart` de um filho
 * para um `useEffect` no pai sem re-render. Então cada célula recebe os
 * handlers DIRETAMENTE, com o id capturado em closure — sem delegação.
 *
 * A ordem é salva em localStorage por chave, uma por usuário/navegador.
 */

const PREFIXO = 'ordem-cards:'

function lerOrdem(chave: string): string[] {
  try {
    const raw = localStorage.getItem(PREFIXO + chave)
    return raw ? JSON.parse(raw) : []
  } catch (_) {
    return []
  }
}

function salvarOrdem(chave: string, ordem: string[]) {
  try {
    localStorage.setItem(PREFIXO + chave, JSON.stringify(ordem))
  } catch (_) {
    /* sem localStorage: a ordem vale só nesta sessão */
  }
}

interface Props {
  chave: string
  ids: string[]
  className?: string
  children: ReactNode
}

interface Ctx {
  arrastando: string | null
  sobre: string | null
  iniciar: (id: string, e: React.DragEvent) => void
  passar: (id: string, e: React.DragEvent) => void
  soltar: (id: string, e: React.DragEvent) => void
  terminar: () => void
  ordemDe: (id: string) => number
}

/**
 * Contexto leve via módulo — evita criar um Context do React só para isto.
 * Como cada grade é usada uma vez por página, uma variável de módulo por
 * chave resolve.
 */
const registros = new Map<string, Ctx>()

export function CardsArrastaveis({ chave, ids, className, children }: Props) {
  const [ordem, setOrdem] = useState<string[]>(() => {
    const salva = lerOrdem(chave)
    const validos = salva.filter((x) => ids.indexOf(x) >= 0)
    const faltando = ids.filter((x) => validos.indexOf(x) < 0)
    return validos.concat(faltando)
  })
  const [arrastando, setArrastando] = useState<string | null>(null)
  const [sobre, setSobre] = useState<string | null>(null)

  useEffect(() => {
    salvarOrdem(chave, ordem)
  }, [chave, ordem])

  const mover = useCallback((de: string, para: string) => {
    if (!de || !para || de === para) return
    setOrdem((atual) => {
      const i = atual.indexOf(de)
      const j = atual.indexOf(para)
      if (i < 0 || j < 0) return atual
      const copia = atual.slice()
      copia.splice(i, 1)
      copia.splice(j, 0, de)
      return copia
    })
  }, [])

  const ordemDe = useCallback(
    (id: string) => {
      const i = ordem.indexOf(id)
      return i < 0 ? 1000 : i
    },
    [ordem],
  )

  const ctx: Ctx = useMemo(
    () => ({
      arrastando,
      sobre,
      iniciar: (id, e) => {
        setArrastando(id)
        try {
          e.dataTransfer.setData('text/plain', id)
          e.dataTransfer.effectAllowed = 'move'
        } catch (_) {
          /* dataTransfer opcional */
        }
      },
      passar: (id, e) => {
        e.preventDefault()
        try {
          e.dataTransfer.dropEffect = 'move'
        } catch (_) {
          /* dropEffect opcional */
        }
        if (sobre !== id) setSobre(id)
      },
      soltar: (id, e) => {
        e.preventDefault()
        e.stopPropagation()
        mover(arrastando || '', id)
        setArrastando(null)
        setSobre(null)
      },
      terminar: () => {
        setArrastando(null)
        setSobre(null)
      },
      ordemDe,
    }),
    [arrastando, sobre, mover, ordemDe],
  )

  // publica o contexto desta chave para as células encontrarem
  registros.set(chave, ctx)
  useEffect(() => {
    return () => {
      registros.delete(chave)
    }
  }, [chave])

  return (
    <div className={className} data-cards-chave={chave}>
      {children}
    </div>
  )
}

/**
 * Célula de card. Recebe a chave da grade para achar o contexto correto e
 * aplica `order` + handlers de arrasto.
 */
export function CelulaCard({
  id,
  grade,
  children,
  className,
}: {
  id: string
  /** mesma `chave` passada ao CardsArrastaveis */
  grade: string
  children: ReactNode
  className?: string
}) {
  const ctx = registros.get(grade)
  const ativo = ctx?.arrastando === id
  const alvo = ctx?.sobre === id && ctx?.arrastando && ctx.arrastando !== id

  return (
    <div
      data-card-id={id}
      draggable
      onDragStart={(e) => ctx?.iniciar(id, e)}
      onDragOver={(e) => ctx?.passar(id, e)}
      onDragEnter={(e) => ctx?.passar(id, e)}
      onDragEnd={() => ctx?.terminar()}
      onDrop={(e) => ctx?.soltar(id, e)}
      // h-full (altura da linha) + w-full (largura da coluna) + min-w-0
      // (não deixa um número longo empurrar a coluna do grid)
      className={className || 'h-full w-full min-w-0'}
      title="Arraste para mover este card"
      style={{
        order: ctx ? ctx.ordemDe(id) : 0,
        opacity: ativo ? 0.45 : 1,
        outline: alvo ? '2px dashed #0f766e' : '',
        outlineOffset: alvo ? '2px' : '',
        borderRadius: alvo ? 12 : undefined,
        cursor: ativo ? 'grabbing' : 'grab',
        transition: 'opacity 120ms ease-out',
      }}
    >
      {children}
    </div>
  )
}
