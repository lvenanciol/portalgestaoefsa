import { useEffect, useMemo, useRef, useState } from 'react'
import pb from '@/lib/pocketbase/client'

/**
 * NUVEM DE PALAVRAS NO CARREGAMENTO
 * ================================
 * TEXTO LIVRE, colorido, tamanhos diferentes — o formato que o dono aprovou
 * (referência Mentimeter). Sem hexágono, sem fundo.
 *
 *  · cor por palavra (paleta estável por hash)
 *  · tamanho da fonte proporcional ao VALOR de cada item
 *  · número ao lado do nome, com o sufixo que o nível pedir
 *  · aparecem progressivamente, começando pelas maiores
 *
 * O QUE MUDOU EM 15/12/2026 — itens g, g1 e g2
 * ============================================
 * O DONO: "a nuvem de palavras no N1 deve exibir nome dos grupos + '% CMV' ao
 * invés de nome dos grupos + '% participação'. EX: AÇOUGUE 55,77%" — e o
 * mesmo para o N2 (SUÍNO 43,54%) e o N3 (AZEITE 35%).
 *
 * DEFEITO MEDIDO NO CÓDIGO: o número ao lado do nome NÃO vinha do chamador.
 * Este componente calculava sempre `parte = valor ÷ total do nível` e imprimia
 * `fmtPct(p.parte) + '%'`. Ou seja: mesmo quando a tela passava o % CMV, a
 * nuvem sobrescrevia com a participação. Era por isso que o print mostrava
 * HORTIFRUTI 29,16% (a fatia de venda) em vez do CMV do grupo.
 *
 * AGORA:
 *  · `sufixoValor='%'` → o valor recebido é impresso como está (é uma taxa);
 *  · sem `sufixoValor` → comportamento antigo (participação), para não mudar
 *    as nuvens que ainda usam faturamento;
 *  · o tamanho continua proporcional ao valor — no modo taxa, a escala usa o
 *    próprio % CMV, que é o que o dono quer ver destacado.
 */

export interface PalavraValor {
  texto: string
  /** valor do item — define o tamanho da palavra (R$ ou %) */
  valor: number
  /**
   * IDENTIDADE PARA O CLIQUE — TAREFA ESTOQUE (a), 19/12/2026.
   * ========================================================
   * O DONO: "as nuvens de palavras exibidas devem funcionar no fluxo
   * N1 -> N2 -> N3 -> N2 -> N1".
   *
   * `chave` é o que identifica a linha de origem (codemp, codgrupo,
   * codsubgrupo) e `nivel` diz de qual nível ela veio. Opcionais: nuvem
   * sem clique continua funcionando como antes (CMV usa assim).
   */
  chave?: string | number
  nivel?: number
}
/**
 * CLIQUE NA PALAVRA — item (a) do Estoque.
 * Recebe a palavra clicada e o nível de onde ela veio. Quem chama decide
 * se abre o próximo nível (N1->N2->N3) ou volta um nível (N3->N2->N1).
 */
export interface CliqueNuvem {
  (p: PalavraValor, nivel: number): void
}
interface Fonte {
  url: string
  campo: string
  campoValor?: string
  rotulo: string
}

/** conta/valoriza uma lista de registros */
function valorar(registros: any[], campo: string, campoValor: string): PalavraValor[] {
  const mapa = new Map<string, number>()
  const ignorar = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em', 'a', 'o', 'os', 'as', 'sem'])

  for (const r of registros) {
    let bruto = r?.[campo]
    if (bruto === null || bruto === undefined) {
      bruto = r?.empresa ?? r?.nome ?? null
    }
    if (bruto === null || bruto === undefined) continue

    const texto = String(bruto).trim()
    if (!texto || texto === '(sem grupo)') continue
    if (ignorar.has(texto.toLowerCase())) continue
    if (texto.length < 3) continue

    const v = Number(
      r?.[campoValor] ??
        r?.faturamento_mes ??
        r?.valor ??
        r?.faturamento ??
        r?.mes ??
        r?.custo_mes ??
        0,
    )
    mapa.set(texto, (mapa.get(texto) || 0) + (isNaN(v) ? 0 : Math.abs(v)))
  }

  return Array.from(mapa.entries())
    .map(([texto, valor]) => ({ texto, valor }))
    .sort((a, b) => b.valor - a.valor)
    .slice(0, 34)
}

export function NuvemCarregando({
  fonte,
  ativo,
  alturaMin = 260,
  palavrasValoradas,
  urlLeve,
  sufixoValor,
  rotuloValor,
  onClique,
  nivelAtual,
}: {
  fonte: Fonte
  ativo: boolean
  /** aceita número (px) ou '100%' para esticar no modal — 20/12/2026 */
  alturaMin?: number | string
  palavrasValoradas?: PalavraValor[]
  /** rota LEVE só com nomes/valores dos grupos — carrega em milissegundos */
  urlLeve?: string
  /**
   * Quando informado, o número ao lado do nome é o VALOR RECEBIDO com este
   * sufixo (ex.: "%" para % CMV). Ausente = participação calculada aqui.
   */
  sufixoValor?: string
  /** dica de leitura no title: "AÇOUGUE · % CMV 55,77%" */
  rotuloValor?: string
  /**
   * CLIQUE NA PALAVRA — TAREFA ESTOQUE (a), 19/12/2026.
   * =================================================
   * O DONO: "as nuvens de palavras exibidas devem funcionar no fluxo
   * N1 -> N2 -> N3 -> N2 -> N1".
   *
   * Sem `onClique` a nuvem é só informativa (é o caso do CMV). Com ele,
   * cada palavra vira um botão que abre o nível seguinte ou volta um nível.
   */
  onClique?: CliqueNuvem
  /** nível de onde esta nuvem está falando (1, 2 ou 3) */
  nivelAtual?: number
}) {
  const [palavras, setPalavras] = useState<PalavraValor[]>([])
  const [reveladas, setReveladas] = useState(0)
  const tentou = useRef<string>('')
  /** número da última requisição disparada — ver o comentário no efeito */
  const seqAtual = useRef<number>(0)

  /* ---------- origem ---------- */
  useEffect(() => {
    if (!ativo) return

    if (palavrasValoradas && palavrasValoradas.length) {
      setPalavras(
        palavrasValoradas
          .filter((p) => p && p.texto && String(p.texto).trim().length >= 3)
          /**
           * `chave` E `nivel` PRECISAM SOBREVIVER AO MAP — item (a), 19/12/2026.
           * ==================================================================
           * MEDIDO: este map criava um objeto NOVO com só `texto` e `valor`.
           * `chave` e `nivel` vinham do chamador e eram DESCARTADOS aqui, então
           * `p.chave` era sempre `undefined` e a condição de clique nunca
           * ligava — a nuvem ficava com `cursor: default` e sem `onClick`.
           * Era o motivo real de o item (a) não funcionar na tela.
           */
          .map((p) => ({
            texto: String(p.texto).trim(),
            valor: Math.abs(Number(p.valor) || 0),
            chave: p.chave,
            nivel: p.nivel,
          }))
          .sort((a, b) => b.valor - a.valor)
          .slice(0, 34),
      )
      return
    }

    /**
     * FONTE VAZIA = NÃO BUSCAR — item (a), 19/12/2026.
     * ==============================================
     * O N1 do Estoque passou a alimentar a nuvem só por `palavrasValoradas`
     * (os valores já estão em `detalhePorEmp`). A `fonte` dele apontava para
     * `?nuvem=lojas`, que responde em outro formato (sem `palavras`), e era
     * isso que deixava a nuvem VAZIA: o componente montava, chamava essa
     * rota e não encontrava nada para desenhar.
     *
     * Com `fonte.url` vazio o componente não faz requisição nenhuma.
     */
    const urlBusca = urlLeve || fonte.url
    if (!urlBusca) return
    /**
     * NUVEM AO VOLTAR N2 → N1 — item (d), 15/12/2026
     * ==============================================
     * O DONO: "nuvem não exibe corretamente NOMES + % CMV ao chamar
     * N1 -> N2 -> N3 -> N2 -> N1".
     *
     * CAUSA: o guarda `if (tentou.current === urlBusca) return` impedia
     * QUALQUER re-busca da mesma URL. Ao voltar de N2 para N1, a URL volta a
     * ser a do N1 — já vista — e o componente saía sem buscar nada. A nuvem
     * ficava com as palavras do nível anterior (as de N2 apareciam sob o
     * título de N1), e o % CMV não correspondia ao que a grade mostrava.
     *
     * O guarda existia para evitar requisição duplicada no MESMO ciclo de
     * render. Agora a chave inclui o NÍVEL e o PAI: voltar troca a chave, e a
     * busca acontece. Requisição repetida no mesmo render continua barrada,
     * porque a chave não muda entre renders consecutivos do mesmo nível.
     */
    /**
     * CONTADOR EM VEZ DE BOOLEANO — hipótese do `vivo`, 19/12/2026.
     * ============================================================
     * O padrão anterior era `let vivo = true; ... return () => { vivo = false }`.
     * Isso é frágil por dois motivos:
     *
     *  1) O cleanup roda em TODA mudança de dependência, não só ao desmontar.
     *     Se o pai re-renderiza e a URL é remontada com um valor diferente
     *     (mesmo que só em formatação), o `vivo` da PRIMEIRA execução vira
     *     `false` e a resposta dela — que é a que ia popular a nuvem — é
     *     descartada. Com o cache quente, a requisição nova já volta com o
     *     componente em outro estado, e a nuvem fica vazia para sempre.
     *
     *  2) Em React 18 (StrictMode), o efeito roda duas vezes no mount. A
     *     primeira instância tem o `vivo` anulado; se a segunda não disparar
     *     por qualquer motivo, nenhuma resposta é aplicada.
     *
     * O contador resolve os dois: cada execução guarda o seu número e só
     * aplica o resultado se ainda for a MAIS RECENTE. Não depende de cleanup.
     */
    seqAtual.current += 1
    const minhaSeq = seqAtual.current

    pb.send(urlBusca, { method: 'GET' })
      .then((r: any) => {
        if (minhaSeq !== seqAtual.current) return
        if (Array.isArray(r?.palavras) && r.palavras.length) {
          /**
           * NUVEM DO N3 NO MODO TAXA — item (g), 16/12/2026
           * ============================================
           * Esta lista (`r.palavras`) vem da rota `grupo-produtos?nuvem=1`.
           * Antes ela só trazia `{palavra, valor}` e o `valor` era FATURAMENTO
           * — no modo taxa o componente imprimia `3.796,98%`, que é o número
           * do print do dono (faturamento com "%" colado).
           *
           * A rota agora manda `cmv_mes` por produto. No modo taxa o valor
           * exibido passa a ser essa taxa; no modo participação continua o
           * faturamento. O TAMANHO da palavra segue o mesmo número — quem tem
           * CMV maior aparece maior, que é o que o dono pediu.
           */
          /**
           * NUVEM DO N3: QUEM APARECE E EM QUE ORDEM — item (g), 16/12/2026
           * =================================================================
           * O DONO, ao ser perguntado se o tamanho deveria seguir o faturamento:
           * **"o tamanho deve seguir o % CMV"**. Então o tamanho fica na taxa —
           * o problema é OUTRO.
           *
           * DEFEITO MEDIDO (AVES, dez/2026) no print: a nuvem abria com
           *   CHESTER TRADICIONAL ... 95,60%   (faturamento R$ 61,35)
           *   PEITO DE PERU ......... 94,69%   (faturamento R$ 63,31)
           * enquanto o produto que mais vende no subgrupo — FILE DE PEITO DE
           * FRANGO, R$ 7.954,33 — aparecia pequeno, com 51,92%.
           *
           * CAUSA: eu lia a taxa certa, mas ORDENAVA por ela e cortava em 34.
           * Num subgrupo com 556 produtos, os 34 primeiros por TAXA são os de
           * maior CMV — quase sempre itens de venda residual, onde qualquer
           * centavo de custo vira 90%. A nuvem ficava dominada por produto que
           * não importa, e o produto relevante nem entrava na lista.
           *
           * CORREÇÃO: a nuvem mostra os 34 produtos de MAIOR FATURAMENTO (a
           * população que o dono reconhece da grade) e o tamanho da fonte segue
           * o % CMV, como ele decidiu. Assim a palavra grande é grande por ter
           * CMV alto ENTRE os que vendem — não por ter vendido R$ 61.
           *
           * Também arredondo a taxa a 2 casas aqui: o print mostrava
           * `89,125%`, com três casas, porque o valor vinha cru do registro.
           */
          setPalavras(
            r.palavras
              .filter((p: any) => p && String(p.palavra || p.texto || '').trim().length >= 3)
              .sort((a: any, b: any) => {
                /* 1º critério: faturamento — define QUEM entra na nuvem */
                const fa =
                  Number(a.faturamento_mes !== undefined ? a.faturamento_mes : a.valor) || 0
                const fb =
                  Number(b.faturamento_mes !== undefined ? b.faturamento_mes : b.valor) || 0
                return fb - fa
              })
              .slice(0, 34)
              .map((p: any) => {
                /**
                 * A TAXA DA ROTA LEVE CHAMA-SE `pct`, NÃO `cmv_mes` —
                 * corrigido 19/12/2026, provando o item (a) na tela.
                 *
                 * MEDIDO: a nuvem do N2 desenhava TODAS as palavras com
                 * "0,00%". A rota `?nuvem=1` devolve
                 * `{palavra, valor, pct, cod}` — não existe `cmv_mes` ali.
                 * Como o código lia só `cmv_mes`, caía no `: 0`.
                 *
                 * A ordem de leitura agora aceita as duas formas, porque a
                 * rota do N3 (`grupo-produtos?nuvem=1`) usa `cmv_mes`.
                 */
                const taxa =
                  p.cmv_mes !== undefined && p.cmv_mes !== null
                    ? p.cmv_mes
                    : p.pct !== undefined && p.pct !== null
                      ? p.pct
                      : undefined
                const bruto = sufixoValor
                  ? taxa !== undefined
                    ? taxa
                    : 0
                  : p.faturamento_mes !== undefined && p.faturamento_mes !== null
                    ? p.faturamento_mes
                    : p.valor
                const v = Number(bruto)
                return {
                  texto: String(p.palavra || p.texto || '').trim(),
                  valor: isFinite(v) ? Math.abs(Math.round(v * 100) / 100) : 0,
                  /**
                   * CÓDIGO VEM DA ROTA LEVE — item (a), 19/12/2026.
                   * `?nuvem=1` passou a devolver `cod`; sem repassá-lo a
                   * palavra desenhada pela fonte continuava sem clique.
                   */
                  chave: p.cod !== undefined ? p.cod : undefined,
                  nivel: nivelAtual,
                }
              })
              /* no modo taxa, os de maior CMV primeiro DENTRO dos que vendem */
              .sort((a: any, b: any) => b.valor - a.valor),
          )
          return
        }
        const lista =
          r?.grupos || r?.produtos || r?.itens || r?.linhas || r?.lojas || r?.empresas || []
        if (Array.isArray(lista) && lista.length) {
          /**
           * % CMV NA NUVEM — itens g/g1/g2, 15/12/2026
           * =======================================
           * DEFEITO no print do dono: "HORTIFRUTI 2.510.117,14%" — faturamento
           * em reais com "%" colado. A rota já manda `cmv_mes`; aqui eu lia
           * sempre `faturamento_mes` e ignorava a taxa.
           *
           * No modo taxa (`sufixoValor` presente) o valor exibido TEM de ser o
           * percentual. Sem ele, cai para faturamento — que é o que as nuvens
           * de participação usam.
           */
          const campo = sufixoValor ? 'cmv_mes' : fonte.campoValor || 'faturamento_mes'
          const palavras = lista
            .filter(function (x: any) {
              return x && String(x[fonte.campo] || '').trim().length >= 3
            })
            .map(function (x: any) {
              const bruto = x[campo]
              const v = Number(bruto)
              return {
                texto: String(x[fonte.campo] || '').trim(),
                valor: isFinite(v) ? Math.abs(v) : 0,
                /**
                 * SEGUNDO CAMINHO TAMBÉM PRECISA DA CHAVE — item (a).
                 * ====================================================
                 * Este map é o que trata a resposta quando ela vem em
                 * `grupos`/`itens`/`lojas` (não em `palavras`). Ele também
                 * criava objeto novo e perdia `chave`/`nivel`, então a nuvem
                 * desenhada por AQUI continuava sem clique — corrigir só o
                 * primeiro map deixava metade dos casos quebrada.
                 */
                chave:
                  x.cod !== undefined ? x.cod : x.codgrupo !== undefined ? x.codgrupo : undefined,
                nivel: nivelAtual,
              }
            })
            .filter(function (p: any) {
              return p.texto && p.texto !== '(sem grupo)'
            })
            .sort(function (a: any, b: any) {
              return b.valor - a.valor
            })
            .slice(0, 34)
          setPalavras(palavras)
        }
      })
      .catch(() => {})

    /**
     * O cleanup NÃO invalida mais a requisição: quem decide é o contador
     * acima. Manter um `vivo = false` aqui era o que descartava a resposta
     * boa quando as dependências mudavam uma vez a mais.
     */
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ativo, fonte.url, fonte.campo, fonte.campoValor, urlLeve])

  /* ---------- revelação em ondas ---------- */
  useEffect(() => {
    if (!palavras.length) {
      setReveladas(0)
      return
    }
    setReveladas(0)
    let atual = 0
    const timer = setInterval(() => {
      atual += 5
      if (atual >= palavras.length) {
        setReveladas(palavras.length)
        clearInterval(timer)
      } else {
        setReveladas(atual)
      }
    }, 160)
    return () => clearInterval(timer)
  }, [palavras])

  /**
   * ESCALA PELO VALOR — raiz quadrada sobre a razão ao maior.
   * Fonte de 13px (menor valor) a 44px (maior). A raiz evita que uma palavra
   * com 100× o valor de outra vire 100× maior — a nuvem continuaria legível.
   *
   * No modo TAXA (`sufixoValor`), a escala parte do % CMV: sem o ajuste, um
   * grupo com 55% e outro com 0,3% ficariam ambos colados no tamanho máximo
   * (a razão ia a 1) e a nuvem perderia a hierarquia que o dono quer ver.
   */
  const escala = useMemo(() => {
    const visiveis = palavras.slice(0, reveladas || palavras.length)
    if (!visiveis.length) return []
    const max = Math.max(...palavras.map((p) => p.valor), 1)
    const total = palavras.reduce((a, p) => a + (p.valor || 0), 0)
    const ehTaxa = !!sufixoValor
    return visiveis.map((p) => {
      const razao = Math.min(1, Math.max(0.06, p.valor / max))
      const lado = Math.sqrt(razao)
      return {
        ...p,
        tamanho: Math.round(ehTaxa ? 15 + lado * 26 : 13 + lado * 31),
        opacidade: 0.75 + lado * 0.25,
        /**
         * PARTICIPAÇÃO % — item (d)(e)(f), 12/12/2026
         * valor do item ÷ total do nível. Só é exibida quando o chamador NÃO
         * pediu um sufixo (ver `sufixoValor`).
         */
        parte: total > 0 ? (p.valor / total) * 100 : 0,
      }
    })
  }, [palavras, reveladas, sufixoValor])

  const PALETA = [
    '#1F7A4D',
    '#0E7490',
    '#7C3AED',
    '#B45309',
    '#BE123C',
    '#1D4ED8',
    '#047857',
    '#9333EA',
    '#C2410C',
    '#0F766E',
  ]
  const corDa = (texto: string) => {
    let h = 0
    for (let i = 0; i < texto.length; i++) h = (h * 31 + texto.charCodeAt(i)) % 997
    return PALETA[h % PALETA.length]
  }
  const brlCompacto = (v: number) => {
    if (!v) return ''
    if (v >= 1e6) return 'R$ ' + (v / 1e6).toFixed(1).replace('.', ',') + ' Mi'
    if (v >= 1e3) return 'R$ ' + Math.round(v / 1e3) + ' mil'
    return 'R$ ' + Math.round(v)
  }
  const fmtPct = (v: number) =>
    v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

  /** número exibido ao lado do nome: a taxa recebida ou a participação */
  const numeroDe = (p: any) => {
    if (sufixoValor) return fmtPct(p.valor) + sufixoValor
    return fmtPct(p.parte) + '%'
  }
  const dicaDe = (p: any) => {
    if (sufixoValor) return p.texto + ' · ' + (rotuloValor || 'valor') + ' ' + numeroDe(p)
    return p.texto + ' · ' + brlCompacto(p.valor) + ' · ' + numeroDe(p)
  }

  if (!ativo) return null

  return (
    <div
      /* `flexGrow` + `height: 100%` fazem a nuvem esticar ate o fim do modal
         quando o pai ja e flex — item b do Inventario, 20/12/2026. */
      className="w-full flex-1 flex flex-col items-center justify-center rounded-xl overflow-hidden"
      style={{
        minHeight: alturaMin,
        height: '100%',
        background: '#FCFDFC',
        border: '1px dashed #E5E7EB',
      }}
      aria-live="polite"
      aria-label="Conteúdo em carregamento"
    >
      {escala.length === 0 ? (
        <div className="text-[11.5px] text-gray-400 text-center px-6">
          {fonte.rotulo}…
          <div className="text-[10.5px] text-gray-400 mt-1">
            a nuvem aparece quando o conteúdo começar a chegar
          </div>
        </div>
      ) : (
        <>
          <div className="text-[10px] font-semibold uppercase tracking-wide text-gray-400 mb-2">
            {fonte.rotulo} em carregamento
          </div>
          <div
            className="flex flex-wrap items-center justify-center px-6 max-w-5xl gap-x-3 gap-y-1"
            style={{ alignItems: 'baseline' }}
          >
            {escala.map((p, idx) => (
              <span
                key={p.texto}
                title={dicaDe(p)}
                /**
                 * CLIQUE NA PALAVRA — TAREFA ESTOQUE (a), 19/12/2026.
                 * ================================================
                 * "as nuvens de palavras exibidas devem funcionar no fluxo
                 *  N1 -> N2 -> N3 -> N2 -> N1".
                 *
                 * Só é clicável quando o chamador passa `onClique` E a
                 * palavra tem `chave` (sem chave não há o que abrir). Quem
                 * decide se abre ou volta é o chamador, pelo `nivel`.
                 */
                onClick={
                  onClique && p.chave !== undefined ? () => onClique(p, nivelAtual || 1) : undefined
                }
                role={onClique && p.chave !== undefined ? 'button' : undefined}
                tabIndex={onClique && p.chave !== undefined ? 0 : undefined}
                onKeyDown={
                  onClique && p.chave !== undefined
                    ? (ev) => {
                        if (ev.key === 'Enter' || ev.key === ' ') {
                          ev.preventDefault()
                          onClique(p, nivelAtual || 1)
                        }
                      }
                    : undefined
                }
                style={{
                  color: corDa(p.texto),
                  fontSize: p.tamanho + 'px',
                  fontWeight: p.tamanho > 28 ? 800 : p.tamanho > 20 ? 700 : 600,
                  opacity: p.opacidade,
                  lineHeight: 1.05,
                  transform:
                    p.tamanho > 30
                      ? 'rotate(' +
                        (idx % 3 === 0 ? '-4deg' : idx % 3 === 1 ? '3deg' : '0deg') +
                        ')'
                      : undefined,
                  display: 'inline-block',
                  transition: 'opacity 260ms ease',
                  whiteSpace: 'nowrap',
                  cursor: onClique && p.chave !== undefined ? 'pointer' : 'default',
                }}
              >
                {p.texto}
                <span
                  style={{
                    fontSize: Math.max(9, Math.round(p.tamanho * 0.42)) + 'px',
                    fontWeight: 600,
                    opacity: 0.85,
                    marginLeft: '0.22em',
                  }}
                >
                  {numeroDe(p)}
                </span>
              </span>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

export default NuvemCarregando
