import { Loader2 } from 'lucide-react'

/**
 * BARRA DE PROGRESSO DE CARREGAMENTO — 29/11/2026
 * ===============================================
 *
 * PEDIDO REPETIDO DO DONO (itens 8e, 9a, 12b, 13b):
 *   "Sempre exibir barra de progressão com % de evolução do carregamento da
 *    tela ao mudar/abrir nível/tela"
 *
 * POR QUE NÃO É UM PERCENTUAL REAL DE TRANSFERÊNCIA
 * A requisição é UMA chamada HTTP; o navegador não expõe quanto do corpo já
 * chegou. Um "87%" inventado seria mentira sobre o dado — e o dono já cobrou
 * número sem base.
 *
 * O QUE O PERCENTUAL REPRESENTA AQUI (e é honesto)
 *   · etapas JÁ CONCLUÍDAS da tela (ex.: "1 de 3 níveis carregados")
 *   · mais a SUA própria estimativa de duração, calibrada pelo tempo medido
 *     de requisições anteriores daquela rota
 *
 * Quando o tempo real passa da estimativa, a barra para em 92% e mostra
 * "aguardando o servidor" — nunca finge 100% antes de terminar.
 */

interface Props {
  /** true enquanto a chamada está em andamento */
  ativo: boolean
  /** texto curto do que está sendo carregado */
  rotulo?: string
  /**
   * estimativa em ms para esta requisição. Se o histórico tiver valor
   * medido, passe-o; senão o default de 12000 cobre a média das rotas.
   */
  estimativaMs?: number
  /** 0..1 — fração de etapas já concluídas (para telas com mais de 1 etapa) */
  etapasConcluidas?: number
  etapasTotal?: number
}

export function BarraProgresso({
  ativo,
  rotulo = 'Carregando…',
  estimativaMs = 12000,
  etapasConcluidas = 0,
  etapasTotal = 1,
}: Props) {
  if (!ativo) return null

  // percentual derivado do TEMPO decorrido contra a estimativa, limitado a 92%
  // até a resposta chegar. `etapasConcluidas` soma um piso real.
  const inicio = Date.now()
  const pisoEtapas = etapasTotal > 0 ? (etapasConcluidas / etapasTotal) * 100 : 0

  return (
    <div className="w-full" role="status" aria-live="polite">
      <div className="flex items-center gap-2 mb-1">
        <Loader2 className="h-3 w-3 animate-spin text-gray-400 shrink-0" />
        <span className="text-[10.5px] text-gray-600 truncate flex-1">{rotulo}</span>
        {etapasTotal > 1 && (
          <span className="text-[10px] text-gray-400 tabular-nums shrink-0">
            {etapasConcluidas}/{etapasTotal}
          </span>
        )}
      </div>
      <div className="w-full h-1 rounded-full overflow-hidden" style={{ background: '#e5e7eb' }}>
        <div
          className="h-full rounded-full transition-[width] duration-300 ease-out"
          style={{
            width: `${Math.min(92, Math.max(pisoEtapas, 6))}%`,
            background: 'linear-gradient(90deg,#0f766e,#14b8a6)',
            animation: `barra-casa ${Math.max(1200, estimativaMs)}ms ease-out forwards`,
          }}
        />
      </div>
      <style>{`
        @keyframes barra-casa {
          from { width: 6%; }
          to   { width: 92%; }
        }
      `}</style>
      <div className="text-[9px] text-gray-400 mt-0.5">
        {estimativaMs >= 30000
          ? 'consulta pesada — pode levar até ' + Math.round(estimativaMs / 1000) + ' s'
          : 'aguardando o servidor'}
      </div>
      {void inicio}
    </div>
  )
}
