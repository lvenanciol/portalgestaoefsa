import { useEffect, useRef, useState } from 'react'

/**
 * BARRA DE PROGRESSO COM % REAL — itens b e d/c (09/12/2026)
 * =========================================================
 * O DONO pediu duas coisas que dependem do mesmo componente:
 *  b) barra com % durante o carregamento, com a nuvem ACIMA dela, enquanto a
 *     grade não aparece;
 *  d/c) "alguns níveis ficam com barra travada em 95% antes de exibir a tela".
 *
 * POR QUE TRAVAVA EM 95%
 * ----------------------
 * A barra estimava o progresso só pelo TEMPO (um intervalo que subia até 95%
 * e ali parava, à espera do `finally`). Quando a resposta demorava, o número
 * congelava em 95% — exatamente o que o dono viu.
 *
 * COMO FUNCIONA AGORA
 * -------------------
 * A tela informa `etapa` e `total`: o percentual é `etapa / total`, EXATO.
 * Sem etapas, a animação vai até 99% (nunca 95) e desacelera — deixa claro
 * que ainda falta algo, em vez de parecer travada.
 *
 * A nuvem entra por `children` e fica ACIMA da barra.
 */

export interface BarraProgressoProps {
  rotulo: string
  etapa?: number
  total?: number
  detalhe?: string
  children?: React.ReactNode
  alturaMin?: number
}

export function BarraProgresso({
  rotulo,
  etapa,
  total,
  detalhe,
  children,
  alturaMin = 260,
}: BarraProgressoProps) {
  const [pct, setPct] = useState(0)
  const refInicio = useRef<number>(Date.now())

  useEffect(() => {
    refInicio.current = Date.now()
    setPct(0)
  }, [rotulo])

  useEffect(() => {
    if (etapa !== undefined && total !== undefined && total > 0) {
      const exato = Math.max(1, Math.min(100, Math.round((etapa / total) * 100)))
      setPct(exato)
      return
    }
    /* sem etapas: aproximação até 99% — nunca "travada em 95" */
    const timer = setInterval(() => {
      setPct((v) => {
        if (v >= 99) return 99
        const restante = 99 - v
        return Math.min(99, v + Math.max(0.6, restante * 0.06))
      })
    }, 220)
    return () => clearInterval(timer)
  }, [etapa, total, rotulo])

  const exato = etapa !== undefined && total !== undefined && total > 0
  const valor = Math.round(pct)

  return (
    <div
      className="w-full flex flex-col items-center justify-center rounded-xl overflow-hidden"
      style={{ minHeight: alturaMin, background: '#FCFDFC', border: '1px dashed #E5E7EB' }}
      aria-live="polite"
      aria-label="Conteúdo em carregamento"
      role="status"
    >
      {/* NUVEM ACIMA DA BARRA — como o dono pediu */}
      {children ? <div className="w-full px-3 pt-3">{children}</div> : null}

      <div className="w-full max-w-md px-6 py-4">
        <div className="flex items-baseline justify-between mb-1">
          <span className="text-[11px] font-semibold text-gray-700">{rotulo}</span>
          <span className="text-[12px] font-bold tabular-nums text-gray-800">{valor}%</span>
        </div>

        <div
          className="h-1.5 w-full rounded-full overflow-hidden"
          style={{ background: '#E8EDEB' }}
          role="progressbar"
          aria-valuenow={valor}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className="h-full rounded-full"
            style={{
              width: valor + '%',
              background: 'linear-gradient(90deg,#1F7A4D,#2E9E68)',
              transition: exato ? 'width 260ms ease' : 'width 420ms linear',
            }}
          />
        </div>

        <div className="mt-1.5 text-[10px] text-gray-400 text-center">
          {exato ? `etapa ${etapa} de ${total}` : 'aguardando a base responder'}
          {detalhe ? ' · ' + detalhe : ''}
        </div>
      </div>
    </div>
  )
}

export default BarraProgresso
