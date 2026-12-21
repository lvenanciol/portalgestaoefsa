/**
 * FILTRO DE PERÍODO COM RANGE DE DATAS — 20/12/2026
 * =================================================
 * DECISÃO DO DONO (20/12/2026): "faça o calendário com range de datas somente
 * nos cards 'despesas' e 'fluxo de caixa'".
 *
 * Por isso este componente NÃO mora no AppContext global: é filtro local de
 * card, importado só por CardDespesas e CardFluxoCaixa.
 *
 * O QUE MUDOU NESTA RODADA (TAREFA CASHFLOW/OPEX, item a):
 * ========================================================
 * O DONO: "filtro 'Período' não permite ser digitado e seleção por meio de
 * clique e arrasto no calendário não funciona".
 *
 * DEFEITO 1 — o arrasto nunca funcionava porque o `onClick` disparava DEPOIS
 * do `onMouseUp` e aplicava a faixa de UM dia por cima da faixa arrastada.
 * Agora os dois gestos são MUTUAMENTE EXCLUSIVOS: um `useRef` marca que houve
 * arrasto e o `onClick` é ignorado logo em seguida.
 *
 * DEFEITO 2 — não havia como DIGITAR a data. Agora dois campos `dd/mm/aaaa`
 * aceitam digitação (com máscara e validação de calendário real).
 *
 * Datas em ISO (`YYYY-MM-DD`) para comparar como texto, sem fuso —
 * `new Date('2026-12-01')` é UTC e vira dia anterior em tela BRT.
 */

import { useEffect, useRef, useState } from 'react'

export interface RangeDatas {
  de: string
  ate: string
}

interface Props {
  valor: RangeDatas | null
  onMudar: (r: RangeDatas | null) => void
  ano: number
  mes: number
  rotulo?: string
}

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

function iso(a: number, m: number, d: number): string {
  return a + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0')
}

function diasNoMes(a: number, m: number): number {
  return new Date(a, m, 0).getDate()
}

function diaDaSemana(a: number, m: number, d: number): number {
  return new Date(a, m - 1, d).getDay()
}

/** `YYYY-MM-DD` → `dd/mm/aaaa` */
function br(isoData: string): string {
  if (!isoData || isoData.length < 10) return ''
  return isoData.slice(8, 10) + '/' + isoData.slice(5, 7) + '/' + isoData.slice(0, 4)
}

/**
 * `dd/mm/aaaa` → `YYYY-MM-DD`, ou '' quando a data não existe.
 * Valida o calendário de verdade: 31/02 é rejeitado, não vira 03/03.
 */
function isoDeBr(txt: string): string {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(txt || '').trim())
  if (!m) return ''
  const d = Number(m[1])
  const mes = Number(m[2])
  const a = Number(m[3])
  if (mes < 1 || mes > 12 || d < 1) return ''
  if (d > diasNoMes(a, mes)) return ''
  return iso(a, mes, d)
}

/** máscara de digitação: só dígitos, com as barras entrando sozinhas */
function mascaraBr(txt: string): string {
  const d = String(txt || '')
    .replace(/\D/g, '')
    .slice(0, 8)
  if (d.length <= 2) return d
  if (d.length <= 4) return d.slice(0, 2) + '/' + d.slice(2)
  return d.slice(0, 2) + '/' + d.slice(2, 4) + '/' + d.slice(4)
}

export function FiltroPeriodoRange({ valor, onMudar, ano, mes, rotulo = 'Período' }: Props) {
  const [aberto, setAberto] = useState(false)
  const [arrastando, setArrastando] = useState<string | null>(null)
  const [sobre, setSobre] = useState<string | null>(null)
  /**
   * MARCA DE ARRASTO — a peça que faltava.
   * `useRef` e não estado: precisa ser lido no `onClick` do MESMO tick em que
   * o `onMouseUp` acabou, antes de qualquer re-render.
   */
  const houveArrasto = useRef(false)
  /* campos digitáveis: guardam o TEXTO (permite digitar pela metade) */
  const [txtDe, setTxtDe] = useState('')
  const [txtAte, setTxtAte] = useState('')

  useEffect(() => {
    setTxtDe(valor ? br(valor.de) : '')
    setTxtAte(valor ? br(valor.ate) : '')
  }, [valor])

  /**
   * ARRASTO NO DOCUMENTO, NÃO NO BOTÃO — 21/12/2026 (TAREFA CASHFLOW a).
   * ====================================================================
   * O DONO: "ao clicar na data inicial e arrastar até a data final não
   * funciona, pois a tela está movendo também ao invés de somente
   * selecionar datas".
   *
   * CAUSA MEDIDA: o arrasto era feito com `onMouseEnter` em cada botão de
   * dia. Quando o botão pressionado captura o ponteiro (captura implícita
   * do navegador ao dar mousedown), os eventos `mouseenter` dos OUTROS
   * botões NUNCA chegam. Resultado: `sobre` ficava travado no dia inicial,
   * a faixa nunca crescia, e o texto do card era selecionado durante o
   * movimento — daí a impressão de que "a tela está movendo".
   *
   * CORREÇÃO (mesma técnica já usada em outro componente deste projeto):
   * ouvir `mousemove`/`mouseup` no DOCUMENTO e descobrir o dia sob o
   * cursor com `elementFromPoint` + `data-dia`. Assim o arrasto funciona
   * mesmo com a captura do ponteiro, e `preventDefault` no mousedown
   * impede a seleção de texto que dava a sensação de arrastar a tela.
   */
  useEffect(() => {
    if (!aberto) return
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAberto(false)
    }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [aberto])

  useEffect(() => {
    if (!aberto || !arrastando) return

    const diaNoPonto = (x: number, y: number): string | null => {
      try {
        const el = document.elementFromPoint(x, y) as HTMLElement | null
        if (!el) return null
        const alvo = el.closest('[data-dia]') as HTMLElement | null
        return alvo ? String(alvo.getAttribute('data-dia') || '') || null : null
      } catch (_) {
        return null
      }
    }

    const aoMover = (e: MouseEvent) => {
      const d = diaNoPonto(e.clientX, e.clientY)
      if (!d) return
      if (d !== arrastando) houveArrasto.current = true
      setSobre(d)
    }

    const aoSoltar = (e: MouseEvent) => {
      const d = diaNoPonto(e.clientX, e.clientY) || sobre
      if (d && d !== arrastando) houveArrasto.current = true
      if (d) aplicar(arrastando, d)
      else {
        setArrastando(null)
        setSobre(null)
      }
    }

    document.addEventListener('mousemove', aoMover)
    document.addEventListener('mouseup', aoSoltar)
    return () => {
      document.removeEventListener('mousemove', aoMover)
      document.removeEventListener('mouseup', aoSoltar)
    }
  }, [aberto, arrastando, sobre])

  const total = diasNoMes(ano, mes)
  const vazio = diaDaSemana(ano, mes, 1)

  const celulas: (string | null)[] = []
  for (let i = 0; i < vazio; i++) celulas.push(null)
  for (let d = 1; d <= total; d++) celulas.push(iso(ano, mes, d))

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

  /** aplica o que foi DIGITADO nos dois campos, se as duas datas valerem */
  const aplicarDigitado = (de: string, ate: string) => {
    const iDe = isoDeBr(de)
    const iAte = isoDeBr(ate)
    if (iDe && iAte) aplicar(iDe, iAte)
    else if (iDe && !iAte) onMudar({ de: iDe, ate: iDe })
  }

  const texto = valor ? br(valor.de) + ' – ' + br(valor.ate) : 'Todo o mês'

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setAberto((v) => !v)}
        className="flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-2.5 py-1 text-[11px] text-gray-700 hover:bg-gray-50"
        title="Escolher a faixa de datas — digite ou arraste no calendário"
      >
        <span className="text-gray-500">{rotulo}:</span>
        <span className={valor ? 'font-semibold text-teal-700' : ''}>{texto}</span>
        <span aria-hidden className="text-gray-400">
          ▾
        </span>
      </button>

      {aberto && (
        <div
          className="absolute right-0 z-50 mt-1 w-[286px] rounded-md border border-gray-300 bg-white p-2 shadow-lg"
          /* sair do painel só cancela o arrasto pendente; NÃO apaga a faixa */
          onMouseLeave={() => {
            if (arrastando) {
              setArrastando(null)
              setSobre(null)
            }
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
                  setTxtDe('')
                  setTxtAte('')
                }}
                className="text-[10px] text-teal-700 underline"
              >
                limpar
              </button>
            )}
          </div>

          {/* CAMPOS DIGITÁVEIS — pedido (a): "não permite ser digitado" */}
          <div className="mb-1 flex items-center gap-1">
            <input
              value={txtDe}
              onBlur={() => aplicarDigitado(txtDe, txtAte)}
              /**
               * APLICA AO COMPLETAR — item b, 21/12/2026.
               * O dono: "ao informar um filtro o sistema deve aplicar
               * imediatamente e recarregar a tela se necessario".
               *
               * Antes so' aplicava no Enter ou ao sair do campo: quem
               * digitava 05/12/2026 e olhava a grade via o numero velho ate'
               * clicar fora. Agora, no instante em que o texto vira uma data
               * completa e valida, o filtro e' aplicado.
               */
              onChange={(e) => {
                const v = mascaraBr(e.target.value)
                setTxtDe(v)
                if (v.length === 10 && isoDeBr(v)) aplicarDigitado(v, txtAte)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') aplicarDigitado(txtDe, txtAte)
              }}
              placeholder="dd/mm/aaaa"
              inputMode="numeric"
              className="w-[92px] rounded border px-1 py-0.5 text-[11px] tabular-nums"
              style={{ borderColor: '#d1d5db' }}
              aria-label="Data inicial"
            />
            <span className="text-[10px] text-gray-400">até</span>
            <input
              value={txtAte}
              onChange={(e) => {
                const v = mascaraBr(e.target.value)
                setTxtAte(v)
                /* idem: ao completar a data final, aplica na hora */
                if (v.length === 10 && isoDeBr(v)) aplicarDigitado(txtDe, v)
              }}
              onBlur={() => aplicarDigitado(txtDe, txtAte)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') aplicarDigitado(txtDe, txtAte)
              }}
              placeholder="dd/mm/aaaa"
              inputMode="numeric"
              className="w-[92px] rounded border px-1 py-0.5 text-[11px] tabular-nums"
              style={{ borderColor: '#d1d5db' }}
              aria-label="Data final"
            />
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
                  /**
                   * O DIA CARREGA O PRÓPRIO VALOR — 21/12/2026.
                   * `data-dia` é o que o listener de `mousemove` no documento
                   * lê com `elementFromPoint`, porque durante o arrasto os
                   * eventos dos outros botões não chegam (captura do ponteiro).
                   *
                   * `preventDefault` no mousedown impede a SELEÇÃO DE TEXTO
                   * que fazia a tela parecer que estava sendo arrastada.
                   */
                  data-dia={d}
                  onMouseDown={(e) => {
                    e.preventDefault()
                    houveArrasto.current = false
                    setArrastando(d)
                    setSobre(d)
                  }}
                  onClick={() => {
                    if (houveArrasto.current) {
                      /* já aplicado no mouseup; não desfaz o arrasto */
                      houveArrasto.current = false
                      return
                    }
                    /* CLIQUE SIMPLES: define/estende a faixa */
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
            clique no dia inicial e arraste até o final, ou digite as datas
          </div>
        </div>
      )}
    </div>
  )
}

export default FiltroPeriodoRange
