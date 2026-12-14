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

/**
 * CHAVE POR USUÁRIO — 13/12/2026
 * ==============================
 * O DONO: "na tela Gestão Casafruti em todos os cards, ao reorganizar,
 * redimensionar ou alterar qualquer coluna, persistir a alteração POR
 * USUÁRIO".
 *
 * CAUSA: a chave era `ordem-cards:<chave>`, sem identidade. Dois usuários no
 * mesmo navegador (ou o mesmo usuário trocando de conta) herdavam a ordem um
 * do outro, e a sensação era "a minha ordem não fica".
 *
 * Mesma resolução de identidade do GridConfiguravel: `window.__pgeUserEmail`
 * quando existir; senão o e-mail do `pocketbase_auth` gravado pelo SDK do
 * PocketBase (chave `pocketbase_auth`, campo `record`); senão `anon`.
 *
 * A chave ANTIGA continua sendo lida como migração, para a ordem que o dono
 * já ajustou não se perder no primeiro carregamento após esta correção.
 */
function quemSou(): string {
  let quem = 'anon'
  try {
    const u = (window as any).__pgeUserEmail
    if (u) quem = String(u).toLowerCase()
    else {
      const bruto = localStorage.getItem('pocketbase_auth')
      if (bruto) {
        const j = JSON.parse(bruto)
        const e = j?.record?.email || j?.model?.email
        if (e) quem = String(e).toLowerCase()
      }
    }
  } catch (_) {
    /* sem identidade legível: usa anon */
  }
  return quem
}

function chaveDe(chave: string): string {
  return PREFIXO + quemSou() + '@' + chave
}

function lerOrdem(chave: string): string[] {
  try {
    const raw = localStorage.getItem(chaveDe(chave))
    if (raw) return JSON.parse(raw)
    /* migração: ordem gravada antes de existir usuário na chave */
    const velha = localStorage.getItem(PREFIXO + chave)
    return velha ? JSON.parse(velha) : []
  } catch (_) {
    return []
  }
}

function salvarOrdem(chave: string, ordem: string[]) {
  try {
    localStorage.setItem(chaveDe(chave), JSON.stringify(ordem))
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
  spanDe: (id: string) => number
  iniciarRedim: (id: string, e: React.MouseEvent) => void
  redimindo: boolean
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

  /**
   * LARGURA POR CARD — 13/12/2026
   * ============================
   * O dono pediu "redimensionar" junto com reorganizar. Até aqui o card só
   * mudava de POSIÇÃO (CSS `order`); a largura era sempre a da coluna do grid.
   *
   * Como a grade usa `grid-template-columns` fixo, largura por card só faz
   * sentido como SPAN: a alça na borda direita aumenta/diminui quantas colunas
   * o card ocupa, e isso é o que muda a largura de verdade sem quebrar o
   * alinhamento das linhas.
   *
   * Guardado por usuário junto com a ordem (mesma chave), então acompanha o
   * layout pessoal.
   */
  const [spans, setSpans] = useState<Record<string, number>>(() => {
    try {
      const raw = localStorage.getItem(PREFIXO + 'spans@' + chaveDe(chave))
      return raw ? JSON.parse(raw) : {}
    } catch (_) {
      return {}
    }
  })
  const [redim, setRedim] = useState<{ id: string; inicioX: number; inicial: number } | null>(null)

  useEffect(() => {
    try {
      localStorage.setItem(PREFIXO + 'spans@' + chaveDe(chave), JSON.stringify(spans))
    } catch (_) {
      /* sem localStorage: vale só nesta sessão */
    }
  }, [chave, spans])

  useEffect(() => {
    if (!redim) return
    const mover = (ev: MouseEvent) => {
      const delta = Math.round((ev.clientX - redim.inicioX) / 90)
      const novo = Math.max(1, Math.min(6, redim.inicial + delta))
      setSpans((p) => (p[redim.id] === novo ? p : { ...p, [redim.id]: novo }))
    }
    const soltar = () => {
      setRedim(null)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
    document.addEventListener('mousemove', mover)
    document.addEventListener('mouseup', soltar)
    return () => {
      document.removeEventListener('mousemove', mover)
      document.removeEventListener('mouseup', soltar)
    }
  }, [redim])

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
      spanDe: (id: string) => {
        const s = spans[id]
        if (s) return s
        return 1
      },
      iniciarRedim: (id: string, e: React.MouseEvent) => {
        e.preventDefault()
        e.stopPropagation()
        setRedim({ id: id, inicioX: e.clientX, inicial: spans[id] || 1 })
        document.body.style.cursor = 'col-resize'
        document.body.style.userSelect = 'none'
      },
      redimindo: !!redim,
    }),
    [arrastando, sobre, mover, ordemDe, spans, redim],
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
        /*
         * SPAN — 13/12/2026
         * `gridColumn` diz quantas colunas este card ocupa; é o que muda a
         * largura. Sem span salvo, 1 coluna (o layout original).
         */
        gridColumn: ctx ? 'span ' + ctx.spanDe(id) + ' / span ' + ctx.spanDe(id) : undefined,
      }}
    >
      <div className="relative h-full w-full min-w-0">
        {children}

        {/*
          ALÇA DE LARGURA — 13/12/2026
          Arrastar a borda direita faz o card ocupar mais ou menos colunas do
          grid. É o "redimensionar" que o dono pediu, e persiste por usuário
          junto com a ordem.
        */}
        <div
          onMouseDown={(e) => ctx?.iniciarRedim(id, e)}
          onClick={(e) => e.stopPropagation()}
          title="Arraste para alterar a largura"
          style={{
            position: 'absolute',
            top: 0,
            right: 0,
            width: 7,
            height: '100%',
            cursor: 'col-resize',
            zIndex: 30,
          }}
        />
      </div>
    </div>
  )
}
