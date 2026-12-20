import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'

/**
 * BARRA DE PROGRESSO COM % DENTRO — 02/12/2026
 * =============================================
 * PEDIDO DO DONO (itens 3d, 3a-Perdas, 4a-Consumo):
 *   "exibir barra de progressão com % de evolução DENTRO da barra durante o
 *    carregamento de qualquer nível em qualquer tela, igual à barra do card
 *    Despesas"
 *
 * O QUE MUDOU
 * A versão anterior animava a largura por CSS e o percentual NÃO aparecia —
 * o dono via a barra crescendo sem número. Agora:
 *   · o % é um número real, exibido DENTRO da barra;
 *   · o número cresce com o tempo medido, parando em 92% até a resposta;
 *   · ao terminar, quem chama desmonta o componente (ativo=false).
 *
 * POR QUE 92% E NÃO 100%
 * A requisição é uma chamada só; o navegador não expõe progresso de
 * transferência. Fingir 100% antes de ter o dado seria mentira sobre o
 * número — problema que o dono já cobrou várias vezes. A barra chega a 92%
 * e espera; quando o dado chega, a tela troca e a barra some.
 *
 * Honestidade do número: ele representa TEMPO decorrido contra a estimativa
 * daquela rota, mais o piso de etapas já concluídas. Nunca é aleatório.
 */

interface Props {
  ativo: boolean
  rotulo?: string
  /** estimativa em ms para esta requisição */
  estimativaMs?: number
  /** 0..N — etapas já concluídas (telas com mais de 1 etapa) */
  etapasConcluidas?: number
  etapasTotal?: number
  /** cor da barra; default é o verde Casafruti */
  cor?: string
  /** mostra o texto de apoio abaixo da barra */
  detalhe?: boolean
  /**
   * NUVEM ACIMA DA BARRA — itens (a), (b) e (b1) do INVENTÁRIO, 16/12/2026
   * ======================================================================
   * O DONO: "durante o carregamento da tela/nível 1 exibir barra de progressão
   * com % de carregamento dentro da barra, somente enquanto a tela/tabela/grade
   * não é exibida, exiba ACIMA da barra de progressão 'nuvem de grupos de
   * produtos + % de quebra' coloridas com tamanho da fonte proporcional ao
   * valor de 'EST. DEPOIS' de cada loja do filtro".
   *
   * Era o único lugar onde o padrão barra+nuvem do card CMV não existia: o
   * inventário mostrava só a barra. O slot entra aqui, e as três telas de
   * inventário (N1 lojas, N2 grupos, N3 produtos) passam a preenchê-lo.
   */
  children?: React.ReactNode
}

export function BarraProgresso({
  ativo,
  rotulo = 'Carregando…',
  estimativaMs = 12000,
  etapasConcluidas = 0,
  etapasTotal = 1,
  cor = '#1F7A4D',
  detalhe = true,
  children,
}: Props) {
  const [pct, setPct] = useState(6)
  const [segundos, setSegundos] = useState(0)

  /** piso vindo das etapas já concluídas (ex.: 1 de 3 níveis) */
  const pisoEtapas = etapasTotal > 0 ? (etapasConcluidas / etapasTotal) * 100 : 0

  /**
   * A BARRA NUNCA ANDA PARA TRAS — 20/12/2026.
   * ===========================================
   * O DONO, print: "a barra trava em 33% ou 67% ... 'aguardando o servidor',
   * etapa 3".
   *
   * CAUSA RAIZ MEDIDA: `pisoEtapas` estava nas DEPENDÊNCIAS deste efeito.
   * Toda vez que uma etapa concluía (1/3 -> 2/3), o efeito era DESTRUÍDO e
   * recriado, e recomeçava com `setPct(Math.max(pisoEtapas, 6))`. Ou seja:
   * a barra, que já podia estar em 92% pelo tempo decorrido, CAÍA de volta
   * para 33% ou 67% — o piso da etapa nova — e o cronômetro voltava a 0 s.
   * Na tela isso é indistinguível de "travou": o número para no piso e o
   * tempo reinicia.
   *
   * AGORA: o efeito depende só de `ativo` e da estimativa. O piso entra no
   * cálculo como `Math.max`, então a barra só pode SUBIR. A etapa muda o
   * rótulo; nunca o número para trás.
   */
  useEffect(() => {
    if (!ativo) {
      setPct(6)
      setSegundos(0)
      return
    }
    const t0 = Date.now()
    setPct(6)
    setSegundos(0)

    const t = setInterval(() => {
      const decorrido = Date.now() - t0
      setSegundos(Math.floor(decorrido / 1000))
      /* curva suave até 92%: rápido no começo, lento no fim */
      const alvo = Math.min(92, (decorrido / Math.max(1000, estimativaMs)) * 92)
      setPct((anterior) => Math.max(anterior, Math.min(92, alvo)))
    }, 180)

    return () => clearInterval(t)
  }, [ativo, estimativaMs])

  /* o piso da etapa entra na LEITURA, nunca zerando o que ja subiu */
  const pctVisivel = Math.max(pct, pisoEtapas)

  if (!ativo) return null

  const numero = Math.round(Math.min(100, pctVisivel))

  return (
    <div className="w-full" role="status" aria-live="polite">
      {/* NUVEM ACIMA DA BARRA — itens (a)/(b)/(b1) do inventário */}
      {children ? <div className="mb-2">{children}</div> : null}
      <div className="flex items-center gap-2 mb-1">
        <Loader2 className="h-3 w-3 animate-spin text-gray-400 shrink-0" />
        <span className="text-[11px] text-gray-700 truncate flex-1">{rotulo}</span>
        {etapasTotal > 1 && (
          <span className="text-[10px] text-gray-400 tabular-nums shrink-0">
            etapa {Math.min(etapasTotal, etapasConcluidas + 1)}/{etapasTotal}
          </span>
        )}
        <span className="text-[10px] text-gray-500 tabular-nums shrink-0">{segundos}s</span>
      </div>

      {/* barra com o % DENTRO dela */}
      <div
        className="relative w-full h-5 rounded-full overflow-hidden"
        style={{ background: '#E5E7EB' }}
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={numero}
        aria-valuetext={`${numero} por cento`}
      >
        {/*
          O % SEMPRE DENTRO DA BARRA — 16/12/2026
          ======================================
          O DONO, print das 19:15: "a barra de progressao com % de carregamento
          DENTRO da barra". No print o "12%" aparecia FORA, a direita do
          preenchimento: a barra estava em 12% e o numero era desenhado sobre a
          parte cinza, porque o componente caia no ramo `!cabeTexto`.

          Agora o numero vai sempre DENTRO do preenchimento. Enquanto a barra e
          curta (numero < 14%), ele ancora a ESQUERDA com um respiro, para nao
          ser cortado pelo `overflow-hidden` nem sair do preenchimento verde.
        */}
        <div
          className="h-full rounded-full flex items-center transition-[width] duration-200 ease-out"
          style={{
            width: numero + '%',
            background: cor,
            justifyContent: numero < 14 ? 'flex-start' : 'center',
            paddingLeft: numero < 14 ? 6 : 0,
            minWidth: 28,
          }}
        >
          <span className="text-[10px] font-bold text-white tabular-nums leading-none">
            {numero}%
          </span>
        </div>
      </div>

      {detalhe && (
        <div className="text-[9.5px] text-gray-400 mt-0.5">
          {estimativaMs >= 30000
            ? 'consulta pesada — pode levar até ' + Math.round(estimativaMs / 1000) + ' s'
            : 'aguardando o servidor'}
        </div>
      )}
    </div>
  )
}

export default BarraProgresso
