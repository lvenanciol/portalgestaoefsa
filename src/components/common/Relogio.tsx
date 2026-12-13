import { useEffect, useState } from 'react'
import { cn } from '@/lib/utils'

// ============================================================================
// RELÓGIO DE CABEÇALHO — TASK b, 13/12/2026
// ============================================================================
//
// PEDIDO DO DONO:
//   "No topo de todas as telas abertas, exiba no canto superior direito
//    data/hora atual no formato DD/MM - HH:MM:SS"
//
// POR QUE UM COMPONENTE PRÓPRIO
// -----------------------------
// O estado do relógio muda UMA VEZ POR SEGUNDO, para sempre. Se ele morar no
// `Topbar` (que tem busca, popover de notificações, menu do avatar, dropdown
// de período), cada segundo re-renderiza a barra inteira — e o custo disso
// aparece justamente numa tela de dados pesada como a Gestão Casafruti.
//
// Aqui o intervalo e o estado ficam DENTRO do componente: só este texto
// re-renderiza. O `Topbar` não sabe que existe um segundo passando.
//
// FORMATO
// -------
// `DD/MM - HH:MM:SS`, com zero à esquerda em tudo (07/03 - 09:04:05).
// `toLocaleTimeString('pt-BR')` NÃO serve para o relógio: em alguns runtimes
// ele omite o zero à esquerda da hora, e o formato pedido é fixo. Por isso o
// preenchimento é manual.
//
// Hydration/troca de fuso: o valor nasce de `new Date()` no cliente, então
// não há divergência de servidor — este app é SPA, sem SSR.
//
// `tabular-nums` mantém a largura estável: sem isso, o número 1 é mais estreito
// que o 8 e o texto "treme" a cada segundo. `suppressHydrationWarning` não é
// necessário (sem SSR), mas o `title` dá a data completa para conferência.
// ============================================================================

function doisDigitos(n: number): string {
  return n < 10 ? '0' + n : String(n)
}

export function Relogio({ className }: { className?: string }) {
  const [agora, setAgora] = useState<Date>(() => new Date())

  useEffect(() => {
    /**
     * Alinha o primeiro tique ao segundo cheio da máquina.
     *
     * Um `setInterval(fn, 1000)` cego acumula desvio: se o componente monta em
     * 12:00:00.850, o relógio mostra 12:00:01 quando o relógio do sistema já
     * está em 12:00:01.900 — e a cada segundo o erro cresce. Aqui o primeiro
     * disparo é calculado para cair no próximo segundo redondo, e o intervalo
     * de 1 s mantém o passo.
     */
    let intervalo: ReturnType<typeof setInterval> | null = null
    const espera = 1000 - (Date.now() % 1000)
    const alinhador = setTimeout(() => {
      setAgora(new Date())
      intervalo = setInterval(() => setAgora(new Date()), 1000)
    }, espera)

    return () => {
      clearTimeout(alinhador)
      if (intervalo) clearInterval(intervalo)
    }
  }, [])

  const dia = doisDigitos(agora.getDate())
  const mes = doisDigitos(agora.getMonth() + 1)
  const hora = doisDigitos(agora.getHours())
  const minuto = doisDigitos(agora.getMinutes())
  const segundo = doisDigitos(agora.getSeconds())

  // usado só no title, para conferência com o relógio do sistema
  const ano = agora.getFullYear()

  return (
    <span
      className={cn(
        'tabular-nums select-none whitespace-nowrap text-[12px] font-semibold text-gray-600',
        className,
      )}
      title={`${dia}/${mes}/${ano} — ${hora}:${minuto}:${segundo}`}
      /**
       * O leitor de tela não deve anunciar a hora a cada segundo; o valor é
       * informativo, não um alerta. `aria-live` fica desligado de propósito.
       */
      aria-label={`Data e hora atual: ${dia}/${mes} às ${hora}:${minuto}`}
    >
      {dia}/{mes} - {hora}:{minuto}:{segundo}
    </span>
  )
}

export default Relogio
