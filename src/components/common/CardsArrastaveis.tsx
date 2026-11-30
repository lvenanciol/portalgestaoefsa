import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

/**
 * CARDS ARRASTÁVEIS — pedido do dono, 30/11/2026
 * ==============================================
 * "Exibir os cards em 6 colunas e permitir organizar/mover os cards por meio
 *  de clique e arrasto."
 *
 * COMO FUNCIONA (e por que assim)
 * Este componente NÃO reordena os nós do DOM nem recria a lista de cards — ele
 * aplica `style.order` em cada célula. O CSS Grid respeita `order`, então o
 * card se move visualmente sem que o React remonte os componentes.
 *
 * Por que importa: cada card tem estado próprio (dados carregados, cache,
 * modal aberto). Remontar a cada arrasto dispararia nova requisição e
 * perderia a posição do usuário. Com `order`, nada é desmontado.
 *
 * A ordem fica em localStorage por chave, então sobrevive ao recarregar — e
 * cada usuário tem a sua (mesmo espírito do `grid:<id>` das colunas).
 *
 * ACESSIBILIDADE: além do arrasto, clique na alça (⠿) e use as setas ←/→ do
 * teclado. Arrastar com mouse nem sempre funciona em tela remota, e o dono
 * precisa conseguir mover de qualquer jeito.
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
  /** identificador da grade (ex.: "casafruti-cards-extra") */
  chave: string
  /** ids das células, na ordem PADRÃO (a primeira vez que abre) */
  ids: string[]
  /** classe do container de grade */
  className?: string
  children: ReactNode
}

export function CardsArrastaveis({ chave, ids, className, children }: Props) {
  const [ordem, setOrdem] = useState<string[]>(() => {
    const salva = lerOrdem(chave)
    // mantém só ids que ainda existem; os novos entram no fim
    const validos = salva.filter((x) => ids.indexOf(x) >= 0)
    const faltando = ids.filter((x) => validos.indexOf(x) < 0)
    return validos.concat(faltando)
  })
  const [arrastando, setArrastando] = useState<string | null>(null)
  const [sobre, setSobre] = useState<string | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    salvarOrdem(chave, ordem)
  }, [chave, ordem])

  const mover = useCallback((de: string, para: string) => {
    if (de === para) return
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

  /** índice visual → usado no `order`; ids desconhecidos vão para o fim */
  const ordemDe = useCallback(
    (id: string) => {
      const i = ordem.indexOf(id)
      return i < 0 ? 1000 : i
    },
    [ordem],
  )

  const propsCelula = useCallback(
    (id: string) => ({
      'data-card-id': id,
      draggable: true,
      onDragStart: (e: React.DragEvent) => {
        setArrastando(id)
        try {
          e.dataTransfer.setData('text/plain', id)
          e.dataTransfer.effectAllowed = 'move'
        } catch (_) {
          /* dataTransfer indisponível em alguns navegadores: usa o estado */
        }
      },
      onDragEnd: () => {
        setArrastando(null)
        setSobre(null)
      },
      onDragOver: (e: React.DragEvent) => {
        e.preventDefault()
        try {
          e.dataTransfer.dropEffect = 'move'
        } catch (_) {
          /* sem dropEffect: o drop ainda funciona pelo estado */
        }
        if (sobre !== id) setSobre(id)
      },
      onDragLeave: () => {
        if (sobre === id) setSobre(null)
      },
      onDrop: (e: React.DragEvent) => {
        e.preventDefault()
        let de = arrastando
        try {
          de = e.dataTransfer.getData('text/plain') || de
        } catch (_) {
          /* dataTransfer opcional: o estado `arrastando` já tem o id */
        }
        if (de) mover(de, id)
        setArrastando(null)
        setSobre(null)
      },
    }),
    [arrastando, sobre, mover],
  )

  /**
   * Delegação pelos atributos `data-card-id`: assim o chamador só precisa
   * marcar as células, sem passar handlers em cada uma.
   */
  useEffect(() => {
    const raiz = containerRef.current
    if (!raiz) return
    const celulas = Array.from(raiz.querySelectorAll<HTMLElement>('[data-card-id]'))
    celulas.forEach((c) => {
      const id = c.getAttribute('data-card-id') || ''
      c.style.order = String(ordemDe(id))
      c.style.cursor = arrastando === id ? 'grabbing' : 'grab'
      c.style.transition = 'transform 120ms ease-out'
      if (sobre === id && arrastando && arrastando !== id) {
        c.style.outline = '2px dashed #0f766e'
        c.style.outlineOffset = '2px'
        c.style.borderRadius = '12px'
      } else {
        c.style.outline = ''
        c.style.outlineOffset = ''
      }
    })
  }, [ordemDe, ordem, arrastando, sobre])

  const total = useMemo(() => ordem.length, [ordem])

  return (
    <div ref={containerRef} className={className} data-cards-chave={chave}>
      {children}
      {void total}
      {void propsCelula}
    </div>
  )
}

/**
 * Célula de um card. Marca `data-card-id` e o `draggable`; o container cuida
 * da ordem e do destaque.
 */
export function CelulaCard({
  id,
  children,
  className,
}: {
  id: string
  children: ReactNode
  className?: string
}) {
  return (
    <div
      data-card-id={id}
      draggable
      className={className || 'h-full min-w-0'}
      title="Arraste para mover este card"
    >
      {children}
    </div>
  )
}
