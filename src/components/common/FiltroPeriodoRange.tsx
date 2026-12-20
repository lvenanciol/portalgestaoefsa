/**
 * FILTRO DE PERÍODO COM RANGE DE DATAS — 20/12/2026
 * =================================================
 * DECISÃO DO DONO (20/12/2026): "faça o calendário com range de datas somente
 * nos cards 'despesas' e 'fluxo de caixa'".
 *
 * Por isso este componente NÃO mora no AppContext global: é um filtro local de
 * card, importado só por CardDespesas e CardFluxoCaixa. Faturamento, CMV e os
 * demais seguem com o seletor de mês/ano de sempre.
 *
 * O QUE RESOLVE
 *   O filtro "Período" era um par de textos; o dono pediu calendário de verdade
 *   com seleção de faixa — clicar no dia inicial e arrastar até o final. Dois
 *   cliques também funcionam (sem arrasto), que é o caso mais comum.
 *
 * SEM BIBLIOTECA: calendário em React puro. O projeto não tem date-picker e
 * trazer um por causa de dois card seria peso sem retorno. Datas em ISO
 * (`YYYY-MM-DD`) para comparar como texto, sem fuso — `new Date('2026-12-01')`
 * é UTC e já virou dia anterior em tela BRT.
 */

import { useEffect, useMemo, useState } from 'react'

export interface RangeDatas {
  de: string
  ate: string
}

interface Props {
  /** valor atual; `null` = período inteiro do mês do card */
  valor: RangeDatas | null
  onMudar: (r: RangeDatas | null) => void
  /** ano/mês de referência para abrir o calendário no lugar certo */
  ano: number
  mes: number
  rotulo?: string
}

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

/** `YYYY-MM-DD` sem passar por Date — evita o deslocamento de fuso */
function iso(a: number, m: number, d: number): string {
  return a + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0')
}

function diasNoMes(a: number, m: number): number {
  return new Date(a, m, 0).getDate()
}

/** 0 = domingo ... 6 = sábado, para a primeira coluna do calendário */
function diaDaSemana(a: number, m: number, d: number): number {
  return new Date(a, m - 1, d).getDay()
}

function br(isoData: string): string {
  if (!isoData || isoData.length < 10) return ''
  return isoData.slice(8, 10) + '/' + isoData.slice(5, 7)
}

export function FiltroPeriodoRange({ valor, onMudar, ano, mes, rotulo = 'Período' }: Props) {
  const [aberto, setAberto] = useState(false)
  const [arrastando, setArrastando] = useState<string | null>(null)
  const [sobre, setSobre] = useState<string | null>(null)

  /* fecha com Esc: o painel flutua sobre a grade e precisa sair sem clique */
  useEffect(() => {
    if (!aberto) return
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAberto(false)
    }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [aberto])

  const total = diasNoMes(ano, mes)
  const vazio = diaDaSemana(ano, mes, 1)

  const celulas = useMemo(() => {
    const out: (string | null)[] = []
    for (let i = 0; i < vazio; i++) out.push(null)
    for (let d = 1; d <= total; d++) out.push(iso(ano, mes, d))
    return out
  }, [ano, mes, total, vazio])

  /**
   * APLICA A FAIXA. Aceita os dois sentidos (arrastar de baixo para cima), e
   * normaliza para `de <= ate` — sem isso o filtro devolveria zero linha.
   */
  const aplicar = (a: string, b: string) => {
    const de = a <= b ? a : b
    const ate = a <= b ? b : a
    onMudar({ de, ate })
    setArrastando(null)
    setSobre(null)
  }

  const noRange = (d: string): boolean => {
    if (!arrastando || !sobre) return false
    const de = arrastando <= sobre ? arrastando : sobre
    const ate = arrastando <= sobre ? sobre : arrastando
    return d >= de && d <= ate
  }

  const texto = valor ? br(valor.de) + ' – ' + br(valor.ate) : 'Todo o mês'

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setAberto((v) => !v)}
        className="flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-2.5 py-1 text-[11px] text-gray-700 hover:bg-gray-50"
        title="Escolher a faixa de datas — clique no dia inicial e no final, ou arraste"
      >
        <span className="text-gray-500">{rotulo}:</span>
        <span className={valor ? 'font-semibold text-teal-700' : ''}>{texto}</span>
        <span aria-hidden className="text-gray-400">
          ▾
        </span>
      </button>

      {aberto && (
        <div
          className="absolute right-0 z-50 mt-1 w-[268px] rounded-md border border-gray-300 bg-white p-2 shadow-lg"
          onMouseLeave={() => {
            /* sair do painel cancela o arrasto pela metade, sem aplicar nada */
            setArrastando(null)
            setSobre(null)
          }}
        >
          <div className="mb-1 flex items-center justify-between">
            <span className="text-[11px] font-semibold text-gray-700">
              {MESES[mes - 1]}/{ano}
            </span>
            {valor && (
              <button
                type="button"
                onClick={() => {
                  onMudar(null)
                  setAberto(false)
                }}
                className="text-[10px] text-teal-700 underline"
              >
                limpar
              </button>
            )}
          </div>

          <div className="grid grid-cols-7 gap-0.5 text-center">
            {['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((d, i) => (
              <span key={i} className="text-[9px] font-semibold text-gray-400">
                {d}
              </span>
            ))}
            {celulas.map((d, i) =>
              d === null ? (
                <span key={'v' + i} />
              ) : (
                <button
                  key={d}
                  type="button"
                  onMouseDown={() => setArrastando(d)}
                  onMouseEnter={() => arrastando && setSobre(d)}
                  onMouseUp={() => {
                    if (!arrastando) return
                    if (arrastando === d) {
                      /* clique único: começa uma faixa de um dia; o segundo
                         clique no mesmo dia limpa — é o toggle natural */
                      if (valor && valor.de === d && valor.ate === d) {
                        onMudar(null)
                        setArrastando(null)
                        setSobre(null)
                        return
                      }
                    }
                    aplicar(arrastando, d)
                  }}
                  onClick={() => {
                    /**
                     * SEGUNDO CLIQUE (sem arrasto) — o caso mais usado.
                     * O primeiro clique define `arrastando`; solto no mesmo dia
                     * ele aplica a faixa de 1 dia. Para fechar uma faixa maior
                     * sem arrastar, o próximo clique com `valor` já posto
                     * estende até o novo dia.
                     */
                    if (arrastando) return
                    if (!valor) {
                      onMudar({ de: d, ate: d })
                      return
                    }
                    if (valor.de === d && valor.ate === d) {
                      onMudar(null)
                      return
                    }
                    const de = valor.de <= d ? valor.de : d
                    const ate = valor.de <= d ? d : valor.de
                    onMudar({ de, ate })
                  }}
                  className={
                    'rounded py-0.5 text-[10px] tabular-nums transition-colors ' +
                    (noRange(d)
                      ? 'bg-teal-200 text-teal-900'
                      : valor && d >= valor.de && d <= valor.ate
                        ? 'bg-teal-600 font-semibold text-white'
                        : 'text-gray-700 hover:bg-gray-100')
                  }
                >
                  {Number(d.slice(8, 10))}
                </button>
              ),
            )}
          </div>

          <div className="mt-1 text-[9.5px] leading-tight text-gray-400">
            clique no dia inicial e arraste até o final
          </div>
        </div>
      )}
    </div>
  )
}

export default FiltroPeriodoRange
