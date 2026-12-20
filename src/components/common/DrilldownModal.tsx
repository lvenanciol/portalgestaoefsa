import { useEffect, useRef, useState, type ReactNode } from 'react'
import { X, ArrowLeft, Loader2 } from 'lucide-react'
import { NuvemCarregando } from '@/components/casafruti/NuvemCarregando'
import { cn } from '@/lib/utils'

/**
 * MODAL DE DRILLDOWN PADRÃO — item 0 da TAREFA CASAFRUTI (01/12/2026)
 * ===================================================================
 *
 * PEDIDOS DO DONO
 *   a) "a tela anterior não deve ficar aberta pois, aparenta estar
 *       processando a tela do drilldown juntamente"
 *   b) "toda nova tela aberta, deve ser aberta em tela cheia e não manter a
 *       tela anterior aberta"
 *   c) "toda nova tela aberta deve possuir link exclusivo para voltar ao
 *       menu anterior"
 *   d) "exibir barra de progressão com % de evolução dentro da barra durante
 *       o carregamento de qualquer nível em qualquer tela"
 *   e) "clique simples em qualquer linha avança para o próximo nível"
 *
 * POR QUE UM COMPONENTE ÚNICO
 * Cada card tinha o seu próprio modal, com regras diferentes: um abria
 * `max-w-[1164px]`, outro tela cheia, outro empilhava. Unificar aqui garante
 * que os cinco pedidos valham em TODOS os cards de uma vez, e que corrigir um
 * defeito de modal não precise ser repetido em seis arquivos.
 *
 * COMO OS PEDIDOS SÃO ATENDIDOS
 *   a/b) o modal é `fixed inset-0` com fundo opaco — a tela de trás NÃO fica
 *        visível nem clicável. Um novo nível substitui o conteúdo; nunca
 *        empilha uma segunda instância.
 *   c)   a trilha no topo (raiz › nível 1 › nível 2) é clicável e leva de
 *        volta. "Voltar" sobe um nível; "Fechar" sai do drilldown.
 *   d)   `BarraProgressoPct` mostra o percentual DENTRO da barra, com o tempo
 *        decorrido ao lado. Não finge 100%: para em 92% até a resposta.
 *   e)   o corpo expõe `onRowClick` para o clique simples avançar — os cards
 *        passam a usar `onClick` além do duplo clique.
 */
export interface TrilhaItem {
  /** rótulo mostrado na trilha */
  label: string
  /** ação ao clicar: volta para este nível */
  onClick?: () => void
}

export function DrilldownModal({
  titulo,
  subtitulo,
  trilha,
  onVoltar,
  onFechar,
  carregando,
  rotuloCarregando,
  erro,
  children,
  rodape,
  nuvemUrl,
  nuvemCampo,
  nuvemRotulo,
  nuvemPalavras,
}: {
  titulo: string
  subtitulo?: string
  /** rota usada para montar a nuvem de palavras durante a carga */
  nuvemUrl?: string
  /** campo do registro que carrega o texto (grupo, natureza, produto…) */
  nuvemCampo?: string
  nuvemRotulo?: string
  /**
   * Palavras já em mão pela tela (ex.: as linhas já carregadas).
   * Evita uma consulta pesada só para desenhar a nuvem.
   */
  nuvemPalavras?: { texto: string; valor: number }[]
  /** caminho do nível atual; o último item é o atual (sem clique) */
  trilha?: TrilhaItem[]
  /** sobe um nível; se ausente, o botão "Voltar" fica oculto */
  onVoltar?: () => void
  onFechar: () => void
  carregando?: boolean
  rotuloCarregando?: string
  erro?: string
  children: ReactNode
  rodape?: ReactNode
}) {
  // trava o scroll do body enquanto o modal está aberto
  useEffect(() => {
    const ant = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = ant
    }
  }, [])

  // ESC fecha
  useEffect(() => {
    const h = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        if (onVoltar) onVoltar()
        else onFechar()
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onVoltar, onFechar])

  return (
    <div
      className="fixed inset-0 z-[80] bg-white flex flex-col"
      role="dialog"
      aria-modal="true"
      aria-label={titulo}
    >
      {/* cabeçalho — trilha + ações */}
      <div className="px-4 py-2.5 border-b shrink-0 bg-white" style={{ borderColor: '#e5e7eb' }}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              {onVoltar && (
                <button
                  type="button"
                  onClick={onVoltar}
                  className="h-6 px-2 rounded border inline-flex items-center gap-1 text-[11px] text-gray-700 hover:bg-gray-50 shrink-0"
                  style={{ borderColor: '#d1d5db' }}
                  title="Voltar ao nível anterior (Esc)"
                >
                  <ArrowLeft className="h-3 w-3" />
                  Voltar
                </button>
              )}
              {/* trilha: cada nível anterior é clicável */}
              {trilha && trilha.length > 0 && (
                <nav className="flex items-center gap-1 text-[11px] flex-wrap min-w-0">
                  {trilha.map((t, i) => {
                    const ultimo = i === trilha.length - 1
                    return (
                      <span key={i} className="inline-flex items-center gap-1 min-w-0">
                        {i > 0 && <span className="text-gray-300">›</span>}
                        {ultimo || !t.onClick ? (
                          <span className="font-semibold text-gray-900 truncate max-w-[220px]">
                            {t.label}
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={t.onClick}
                            className="text-gray-600 hover:text-gray-900 hover:underline truncate max-w-[220px]"
                          >
                            {t.label}
                          </button>
                        )}
                      </span>
                    )
                  })}
                </nav>
              )}
            </div>
            <h3 className="text-[15px] font-bold text-gray-900 mt-1 truncate">{titulo}</h3>
            {subtitulo && <p className="text-[11px] text-gray-500 mt-0.5 truncate">{subtitulo}</p>}
          </div>
          <button
            type="button"
            onClick={onFechar}
            className="p-1.5 rounded hover:bg-gray-100 text-gray-500 shrink-0"
            title="Fechar drilldown (Esc)"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* corpo */}
      <div className="flex-1 overflow-auto p-3 bg-gray-50">
        {carregando ? (
          <div className="p-2 h-full flex flex-col">
            {/**
             * NUVEM DE PALAVRAS NO CARREGAMENTO — item 2.0 (02/12/2026)
             * O dono: "estender nuvem de palavras para Perdas, Consumo,
             * Inventário, Estoque e Despesas".
             *
             * O `DrilldownModal` é usado por Perdas, Consumo e Despesas, então
             * a nuvem entra UMA vez aqui e vale para os três. As palavras vêm
             * de `nuvemCampo`/`nuvemUrl`, passados por cada tela; sem eles, a
             * nuvem não aparece e sobra só a barra — nunca inventa palavra.
             */}
            {nuvemUrl && nuvemCampo && (
              /**
               * A NUVEM OCUPA A GRADE INTEIRA — 20/12/2026 (item b do
               * Inventario).
               * ======================================================
               * O DONO: "a nuvem ocupe todo o tamanho da grade/tela
               * disponivel somente enquanto a grade/tela nao e exibida".
               *
               * Antes o container era `mb-3` (altura do CONTEUDO) e a nuvem
               * tinha `minHeight: 260` — num modal de 633 px sobrava metade
               * da tela vazia em branco embaixo, e o dono lia isso como "a
               * nuvem nao ocupa o espaco".
               *
               * Agora o container e `flex-1` + `h-full` e a nuvem recebe
               * `alturaMin="100%"` com `flexGrow`, entao ela estica ate o
               * rodape do modal. Quando o conteudo chega, o ramo de
               * `carregando` sai inteiro e a grade assume o lugar — a nuvem
               * nunca divide espaco com a grade.
               */
              <div className="flex-1 min-h-0 w-full">
                <NuvemCarregando
                  ativo={!!carregando}
                  alturaMin="100%"
                  fonte={{
                    url: nuvemUrl,
                    campo: nuvemCampo,
                    rotulo: nuvemRotulo || 'Registros em carregamento',
                  }}
                  palavrasValoradas={nuvemPalavras}
                />
              </div>
            )}
            <BarraProgressoPct rotulo={rotuloCarregando || 'Carregando…'} />
          </div>
        ) : erro ? (
          <div className="p-2 rounded bg-red-50 border border-red-200 text-[11px] text-red-700">
            {erro}
          </div>
        ) : (
          children
        )}
      </div>

      {rodape && (
        <div
          className="px-4 py-1.5 border-t text-[10px] text-gray-500 shrink-0 bg-white"
          style={{ borderColor: '#e5e7eb' }}
        >
          {rodape}
        </div>
      )}
    </div>
  )
}

/**
 * BARRA DE PROGRESSO COM % DENTRO — item 0d
 * ==========================================
 * O dono: "exibir barra de progressão com % de evolução DENTRO da barra
 * durante o carregamento de qualquer nível em qualquer tela".
 *
 * Regras:
 *   · o % aparece DENTRO da barra, branco, legível sobre a cor de preenchimento
 *   · avança com o tempo decorrido até 92% e PARA ali — não finge 100%
 *     enquanto a resposta não chega. Fingir 100% e continuar carregando é
 *     pior que não ter barra
 *   · mostra os segundos decorridos ao lado, para o usuário saber que anda
 */
export function BarraProgressoPct({
  rotulo,
  estimativaMs = 45000,
}: {
  rotulo: string
  estimativaMs?: number
}) {
  const [ms, setMs] = useState(0)
  const inicio = useRef(Date.now())

  useEffect(() => {
    inicio.current = Date.now()
    const t = setInterval(() => setMs(Date.now() - inicio.current), 200)
    return () => clearInterval(t)
  }, [])

  const pct = Math.min(92, Math.round((ms / estimativaMs) * 92))
  const seg = Math.floor(ms / 1000)

  return (
    <div className="w-full">
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <span className="text-[11px] font-semibold text-gray-700 inline-flex items-center gap-1.5">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-gray-500" />
          {rotulo}
        </span>
        <span className="text-[10.5px] text-gray-500 tabular-nums">{seg}s</span>
      </div>
      <div
        className="relative h-5 w-full rounded-full overflow-hidden"
        style={{ background: '#e5e7eb' }}
      >
        <div
          className="h-full rounded-full transition-all duration-300 flex items-center justify-center"
          style={{ width: Math.max(pct, 8) + '%', background: '#0f766e' }}
        >
          <span
            className="text-[10px] font-bold text-white tabular-nums whitespace-nowrap"
            style={{ textShadow: '0 1px 1px rgba(0,0,0,.25)' }}
          >
            {pct}%
          </span>
        </div>
      </div>
    </div>
  )
}

/**
 * CÉLULA DE LINHA CLICÁVEL — item 0e
 * ==================================
 * "clique simples em qualquer linha avança para o próximo nível".
 *
 * Os cards já usavam `onDoubleClick`. Este wrapper deixa a linha inteira
 * clicável uma vez só, com cursor de link — e mantém o duplo clique por
 * compatibilidade enquanto o GridConfiguravel não expõe onClick.
 */
export function LinhaClicavel({
  children,
  onClick,
  className,
}: {
  children: ReactNode
  onClick?: () => void
  className?: string
}) {
  if (!onClick) return <>{children}</>
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onClick()
        }
      }}
      className={cn('cursor-pointer', className)}
      title="Clique para abrir o próximo nível"
    >
      {children}
    </div>
  )
}
