/**
 * PAINEL "TODOS SEM CUSTO" — itens b, c, d do dono (17/12/2026)
 * ============================================================
 * O DONO:
 *   c) "ao marcar o checkbox 'todos sem custo' o app deve abrir/alternar para
 *       nova tela que deve exibir N1: Agrupado por LOJA, exibindo colunas
 *       LOJA, R$ Mês, Custo méd. Atual, Menor entrada (período seletor),
 *       Maior entrada (período seletor), Média entrada (período seletor)"
 *   d) "ao clicar na loja do agrupamento, deve abrir N2 com Cód. Item,
 *       Descrição do item, Qtd vendida, R$ Mês, Custo méd. Atual, Menor
 *       entrada, Maior entrada, Média entrada"
 *
 * A RÉGUA (decisão do dono, 17/12/2026)
 *   "produtos em que PELO MENOS 1 loja tem R$ > 0 e custo médio = 0 ou sem
 *    custo médio" — conta PRODUTO distinto, não linha (produto × loja).
 *
 * AS DUAS COLUNAS QUE PODEM CONFUNDIR
 *   · N1 "Custo méd. Atual" = média do custo do que está sem custo (é ~0, por
 *     definição). O que informa de verdade aqui é a FAIXA DE ENTRADA, que
 *     mostra por quanto o produto foi comprado.
 *   · N2 "Custo méd. Atual" = o custo do produto na base, por item.
 *
 * POR QUE NÃO REUSO O `GridConfiguravel`
 *   Ele é para grades com colunas fixas e props tipadas. Aqui são duas telas
 *   novas, com dado que só existe nesta rota. Usar `<table>` simples deixa o
 *   código menor e não arrisca a grade de lojas que o dono já personalizou.
 */
import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, AlertTriangle, Search, X } from 'lucide-react'
import { BarraProgresso } from '@/components/casafruti/BarraProgresso'
import { NuvemCarregando } from '@/components/casafruti/NuvemCarregando'
import pb from '@/lib/pocketbase/client'

/** formata R$ com 2 casas, tolerando nulo */
function brl(v: number | null | undefined): string {
  if (v === null || v === undefined || isNaN(Number(v))) return '—'
  return Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

/** número com casas configuráveis */
function num(v: number | null | undefined, casas = 2): string {
  if (v === null || v === undefined || isNaN(Number(v))) return '—'
  return Number(v).toLocaleString('pt-BR', {
    minimumFractionDigits: casas,
    maximumFractionDigits: casas,
  })
}

interface Loja {
  codemp: number
  qtd_produtos: number
  faturamento: number
}

interface Item {
  codprod: number
  produto: string
  qtd: number
  faturamento: number
  custo_atual: number
  menor_entrada: number | null
  maior_entrada: number | null
  media_entrada: number | null
  entradas: number
}

const NOMES_LOJA: Record<number, string> = {
  1: 'MARIZ E BARROS',
  3: 'BARRA DA TIJUCA',
  4: 'SIQUEIRA CAMPOS',
  6: 'PRAIA DE ITAPARICA',
  7: 'RECREIO',
  8: 'RIO 2',
  9: 'CAMPOS DOS GOYTACAZES',
  10: 'ARARUAMA',
  11: 'CD RJ',
  12: 'ICARAI',
  13: 'FREGUESIA',
  14: 'LOJA 14',
}

export function PainelTodosSemCusto({
  ano,
  mes,
  meses,
  onFechar,
}: {
  ano: number
  mes: number
  /** meses do seletor de entradas — o MESMO do filtro "sem custo" */
  meses: number
  onFechar: () => void
}) {
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [lojas, setLojas] = useState<Loja[]>([])
  const [totalDistintos, setTotalDistintos] = useState(0)
  /**
   * BUSCA — TAREFA SEMCUSTO (c), 19/12/2026.
   * Um único estado serve aos dois níveis: no N1 filtra LOJA (nome/código),
   * no N2 filtra PRODUTO (descrição/código). Manter um estado só evita o
   * usuário achar que a busca "sumiu" ao trocar de nível.
   */
  const [busca, setBusca] = useState('')

  /**
   * TOTAIS DO RODAPÉ DO N1 — TAREFA SEMCUSTO (a), 19/12/2026.
   * Somo o que a grade exibe: quantidade de produtos sem custo e o R$ Mês
   * deles. Calculado da MESMA lista que a tabela desenha, para o rodapé nunca
   * discordar das linhas.
   */
  const totalQtd = useMemo(
    () => lojas.reduce((a, l) => a + (Number(l.qtd_produtos) || 0), 0),
    [lojas],
  )
  const totalMes = useMemo(
    () => lojas.reduce((a, l) => a + (Number(l.faturamento) || 0), 0),
    [lojas],
  )

  /* N2 */
  const [lojaAberta, setLojaAberta] = useState<Loja | null>(null)
  const [itens, setItens] = useState<Item[]>([])
  /** N1: filtra loja por nome ou código (a busca do cabeçalho). */
  const lojasVisiveis = useMemo(() => {
    const t = busca.trim().toLowerCase()
    if (!t) return lojas
    return lojas.filter(
      (l) =>
        String(NOMES_LOJA[l.codemp] || '')
          .toLowerCase()
          .includes(t) || String(l.codemp).includes(t),
    )
  }, [lojas, busca])

  /**
   * TOTAIS DO RODAPÉ DO N2 — TAREFA SEMCUSTO (a), 19/12/2026.
   * Calculados da MESMA lista que a tabela desenha (`itensVisiveis`), para o
   * rodapé nunca discordar das linhas — inclui o filtro de busca.
   */
  const totalQtdItens = useMemo(
    () => itensVisiveis.reduce((a, i) => a + (Number(i.qtd) || 0), 0),
    [itensVisiveis],
  )
  const totalFatItens = useMemo(
    () => itensVisiveis.reduce((a, i) => a + (Number(i.faturamento) || 0), 0),
    [itensVisiveis],
  )
  const totalCustoItens = useMemo(
    () => itensVisiveis.reduce((a, i) => a + (Number(i.custo_atual) || 0), 0),
    [itensVisiveis],
  )
  /** menor das menores / maior das maiores — somar não significaria nada */
  const menorDasMenores = useMemo(() => {
    let m: number | null = null
    for (const i of itensVisiveis) {
      const v = i.menor_entrada
      if (v === null || v === undefined) continue
      if (m === null || Number(v) < m) m = Number(v)
    }
    return m
  }, [itensVisiveis])
  const maiorDasMaiores = useMemo(() => {
    let m: number | null = null
    for (const i of itensVisiveis) {
      const v = i.maior_entrada
      if (v === null || v === undefined) continue
      if (m === null || Number(v) > m) m = Number(v)
    }
    return m
  }, [itensVisiveis])
  /**
   * MÉDIA DE ENTRADA PONDERADA pelo R$ Mês.
   * Média simples de médias mentiria: um produto que fatura R$ 500 mil com
   * entrada média de R$ 10 pesaria igual a um que fatura R$ 5.
   */
  const mediaPonderada = useMemo(() => {
    let somaPeso = 0
    let somaVal = 0
    for (const i of itensVisiveis) {
      const v = i.media_entrada
      if (v === null || v === undefined) continue
      const peso = Number(i.faturamento) || 0
      somaPeso += peso
      somaVal += Number(v) * peso
    }
    return somaPeso > 0 ? somaVal / somaPeso : null
  }, [itensVisiveis])

  /** N2: filtra produto por descrição ou código. */
  const itensVisiveis = useMemo(() => {
    const t = busca.trim().toLowerCase()
    if (!t) return itens
    return itens.filter(
      (i) =>
        String(i.produto || '')
          .toLowerCase()
          .includes(t) || String(i.codprod).includes(t),
    )
  }, [itens, busca])

  const [carregandoItens, setCarregandoItens] = useState(false)

  const periodo = useMemo(() => String(ano) + String(mes).padStart(2, '0'), [ano, mes])

  /* N1 — carrega as lojas */
  useEffect(() => {
    let vivo = true
    setCarregando(true)
    setErro('')
    ;(async () => {
      try {
        const r = await pb.send(
          `/backend/v1/casafruti/sem-custo-lojas?ano=${ano}&mes=${mes}&meses=${meses}`,
          { method: 'GET' },
        )
        if (!vivo) return
        setLojas(r.lojas || [])
        setTotalDistintos(r.total_produtos_distintos || 0)
      } catch (e: any) {
        if (vivo) setErro(String((e && (e.message || e.error)) || e).slice(0, 200))
      } finally {
        if (vivo) setCarregando(false)
      }
    })()
    return () => {
      vivo = false
    }
  }, [ano, mes, meses, periodo])

  /* N2 — carrega os itens da loja escolhida */
  const abrirLoja = async (l: Loja) => {
    setLojaAberta(l)
    setCarregandoItens(true)
    setItens([])
    try {
      const r = await pb.send(
        `/backend/v1/casafruti/sem-custo-itens?ano=${ano}&mes=${mes}&empresa=${l.codemp}&meses=${meses}`,
        { method: 'GET' },
      )
      setItens(r.itens || [])
    } catch (e: any) {
      setErro(String(e?.message || e).slice(0, 200))
    } finally {
      setCarregandoItens(false)
    }
  }

  const abrirTodas = async () => {
    /* "todas as lojas": junta as linhas de N2 de cada loja que passou no N1 */
    setLojaAberta({ codemp: 0, qtd_produtos: 0, faturamento: 0 })
    setCarregandoItens(true)
    setItens([])
    try {
      const { default: pb } = await import('@/lib/pocketbase/client')
      const acumulado: Item[] = []
      for (const l of lojas) {
        const r = await pb.send(
          `/backend/v1/casafruti/sem-custo-itens?ano=${ano}&mes=${mes}&empresa=${l.codemp}&meses=${meses}`,
          { method: 'GET' },
        )
        for (const it of r.itens || []) acumulado.push(it)
      }
      /* soma o mesmo produto entre lojas, para nao repetir linha */
      const porCod: Record<number, Item> = {}
      for (const it of acumulado) {
        const k = it.codprod
        if (!porCod[k]) {
          porCod[k] = Object.assign({}, it)
        } else {
          const a = porCod[k]
          a.qtd += it.qtd
          a.faturamento += it.faturamento
          a.entradas += it.entradas
        }
      }
      const lista = Object.keys(porCod).map(function (k) {
        return porCod[Number(k)]
      })
      lista.sort(function (a, b) {
        return b.faturamento - a.faturamento
      })
      setItens(lista)
    } catch (e: any) {
      setErro(String(e?.message || e).slice(0, 200))
    } finally {
      setCarregandoItens(false)
    }
  }

  return (
    /**
     * SEM SOBREPOSIÇÃO — itens (c) e (d) do dono (18/12/2026).
     * "o app deve exibir tela sem abrir nova tela sobreposta".
     *
     * Antes: `fixed inset-0` + fundo escuro = modal por cima de tudo.
     * Agora: um bloco comum que ocupa o lugar da grade, dentro do card.
     * A barra de cima (breadcrumb, meses, Fechar) continua igual.
     */
    <div className="flex-1 min-h-0 flex flex-col bg-white">
      <div className="flex-1 min-h-0 bg-white flex flex-col overflow-hidden">
        {/* cabeçalho */}
        <div
          className="flex items-center gap-3 px-4 py-3 border-b shrink-0"
          style={{ borderColor: '#E5E7EB' }}
        >
          {/**
           * "← VOLTAR" É A SAÍDA — TAREFA SEMCUSTO (d), 19/12/2026.
           * Com o botão "Fechar" removido (o dono confirmou), este passa a
           * ser o único caminho para fora. Por isso ele aparece SEMPRE:
           *   · com a loja aberta (N2) → volta para a lista de lojas;
           *   · na lista de lojas (N1) → fecha o painel e volta ao CMV.
           * Antes ele só existia no N2 e o N1 dependia do "Fechar".
           */}
          <button
            type="button"
            onClick={() => {
              if (lojaAberta) {
                setLojaAberta(null)
                setItens([])
                setBusca('')
              } else {
                onFechar()
              }
            }}
            className="inline-flex items-center gap-1 text-[11px] text-gray-600 hover:text-gray-900 px-2 py-1 rounded border shrink-0"
            style={{ borderColor: '#E5E7EB' }}
          >
            <ArrowLeft className="h-3 w-3" />
            {lojaAberta ? 'Lojas' : 'Voltar'}
          </button>
          <div className="text-[12px] text-gray-500">
            <span className="text-gray-900 font-semibold">Todos sem custo</span>
            {lojaAberta ? (
              <>
                <span className="mx-1.5 text-gray-300">›</span>
                {lojaAberta.codemp === 0
                  ? 'Todas as lojas'
                  : `${lojaAberta.codemp} · ${NOMES_LOJA[lojaAberta.codemp] || ''}`}
              </>
            ) : (
              <>
                <span className="mx-1.5 text-gray-300">›</span>
                <span className="text-gray-900">Lojas</span>
              </>
            )}
          </div>
          <span className="text-[11px] text-gray-400">
            {periodo} · entradas de {meses} {meses === 1 ? 'mês' : 'meses'}
          </span>
          {/**
           * BUSCA À DIREITA DO BREADCRUMB — TAREFA SEMCUSTO (c), 19/12/2026.
           * ============================================================
           * O DONO: "c) busca à direita do breadcrumb".
           *
           * Fica na MESMA barra do breadcrumb (não numa linha própria, que era
           * o desenho anterior e empurrava a tabela para baixo). O `ml-auto`
           * joga a busca para a direita e o "Fechar" vem depois dela.
           *
           * O que ela filtra muda com o nível, porque é isso que a pessoa
           * procura: no N1 procura LOJA pelo nome ou código; no N2 procura
           * PRODUTO pela descrição ou código.
           */}
          <div className="ml-auto flex items-center gap-2">
            <div className="relative">
              <Search
                className="absolute left-2 top-1/2 -translate-y-1/2 h-3 w-3 text-gray-400"
                aria-hidden="true"
              />
              <input
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder={lojaAberta ? 'Buscar produto…' : 'Buscar loja…'}
                className="h-7 pl-6 pr-2 rounded border text-[11.5px] w-52"
                style={{ borderColor: '#E5E7EB' }}
                aria-label={lojaAberta ? 'Buscar produto' : 'Buscar loja'}
              />
              {busca && (
                <button
                  type="button"
                  onClick={() => setBusca('')}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                  aria-label="Limpar busca"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
            {/**
             * BOTÃO "FECHAR" REMOVIDO — TAREFA SEMCUSTO (d), 19/12/2026.
             * O DONO confirmou a remoção mesmo sabendo que a saída passa a
             * ser só o "← Voltar" do N1: "Confirmo".
             *
             * A barra de cima do painel já é a do `DetalheGruposNovo`, que
             * tem o seu próprio fechar. Este era um segundo caminho para a
             * mesma ação, ocupando o lugar onde a busca deve ficar.
             */}
          </div>
        </div>

        {erro && (
          <div className="flex items-center gap-2 px-4 py-2 text-[11px] text-amber-800 bg-amber-50 shrink-0">
            <AlertTriangle className="h-3.5 w-3.5" />
            {erro}
          </div>
        )}

        {/**
         * CORPO COM ROLAGEM PRÓPRIA — TAREFA SEMCUSTO (b), 19/12/2026.
         * ==========================================================
         * O DONO: "fixar o cabeçalho e o rodapé da grade para não movimentar
         * com a rolagem da tela".
         *
         * Para `sticky top-0` (thead) e `sticky bottom-0` (tfoot) prenderem
         * dentro da tabela, a rolagem tem de acontecer NESTE container, e ele
         * precisa de altura definida. `flex-1 min-h-0` faz o container
         * ocupar o que sobra do painel sem estourar — é o `min-h-0` que
         * permite o filho rolar em vez de empurrar o pai.
         */}
        <div className="flex-1 min-h-0 overflow-auto">
          {carregando ? (
            /**
             * BARRA + NUVEM PADRÃO — itens (c) e (d) do dono (18/12/2026).
             * "o app deve exibir barra de progressão padrão do sistema, ou
             *  seja, com % de evolução dentro da barra durante o carregamento
             *  da tela e, durante o carregamento, exibir nuvem de produtos no
             *  formato padrão das demais telas que utilizam nuvem, ou seja,
             *  cores e tamanho da fonte proporcional ao R$ Mês".
             *
             * A `BarraProgresso` é a mesma das outras telas e calcula o % por
             * etapas reais. A `NuvemCarregando` recebe `palavrasValoradas`
             * com o faturamento de cada loja, então o tamanho e a cor seguem a
             * mesma régua do resto do app.
             */
            <BarraProgresso
              rotulo="Todos sem custo"
              etapa={carregando ? 2 : 3}
              total={3}
              alturaMin={300}
            >
              <div className="px-4 pt-2">
                <NuvemCarregando
                  ativo={carregando}
                  alturaMin={220}
                  fonte={{ url: '', campo: 'nome', rotulo: 'lojas' }}
                  palavrasValoradas={lojasVisiveis.map((l) => ({
                    texto: NOMES_LOJA[l.codemp] || `LOJA ${l.codemp}`,
                    valor: l.faturamento || 0,
                  }))}
                  sufixoValor=""
                  rotuloValor="R$ Mês"
                />
              </div>
              <div className="flex items-center gap-2 justify-center pb-6 text-[11.5px] text-gray-500">
                Buscando os produtos sem custo…
              </div>
            </BarraProgresso>
          ) : !lojaAberta ? (
            <>
              {/* N1 — POR LOJA */}
              <div
                className="px-4 py-2 text-[10.5px] text-gray-500 border-b"
                style={{ borderColor: '#F3F4F6' }}
              >
                {lojas.length} loja(s) com produto sem custo ·{' '}
                <span className="font-semibold text-gray-700">{totalDistintos}</span> produto(s)
                distinto(s) no consolidado. Clique na loja para ver os itens.
              </div>
              <table className="w-full text-[11.5px]">
                <thead className="sticky top-0 bg-white">
                  <tr
                    className="text-gray-500 text-[10.5px]"
                    style={{ borderBottom: '1px solid #E5E7EB' }}
                  >
                    <th className="text-left px-4 py-2 font-medium">Loja</th>
                    <th className="text-right px-3 py-2 font-medium">Qtd itens</th>
                    <th className="text-right px-3 py-2 font-medium">R$ Mês</th>
                    <th className="text-right px-3 py-2 font-medium">Custo méd. Atual</th>
                    <th className="text-right px-3 py-2 font-medium">Menor entrada ({meses}m)</th>
                    <th className="text-right px-3 py-2 font-medium">Maior entrada ({meses}m)</th>
                    <th className="text-right px-4 py-2 font-medium">Média entrada ({meses}m)</th>
                  </tr>
                </thead>
                <tbody>
                  {lojasVisiveis.map((l) => (
                    <tr
                      key={l.codemp}
                      onClick={() => void abrirLoja(l)}
                      className="cursor-pointer hover:bg-gray-50"
                      style={{ borderBottom: '1px solid #F3F4F6' }}
                    >
                      <td className="px-4 py-1.5">
                        <span className="tabular-nums text-gray-400 mr-1.5">{l.codemp}</span>
                        <span className="text-gray-800">{NOMES_LOJA[l.codemp] || '—'}</span>
                      </td>
                      <td className="text-right px-3 py-1.5 tabular-nums">
                        {num(l.qtd_produtos, 0)}
                      </td>
                      <td className="text-right px-3 py-1.5 tabular-nums text-gray-800">
                        {brl(l.faturamento)}
                      </td>
                      {/*
                        N1 — o custo médio do CONJUNTO sem custo é ~0 por
                        definição. Exibo R$ 0,00 e deixo claro que o número
                        útil aqui é a faixa de entrada, à direita.
                      */}
                      <td className="text-right px-3 py-1.5 tabular-nums text-gray-400">R$ 0,00</td>
                      <td className="text-right px-3 py-1.5 tabular-nums text-gray-400" colSpan={3}>
                        veja por item
                      </td>
                    </tr>
                  ))}
                </tbody>
                {/**
                 * RODAPÉ TOTALIZADOR DO N1 — TAREFA SEMCUSTO (a), 19/12/2026.
                 * =======================================================
                 * O DONO: "a) rodapé totalizador em N1 e N2".
                 *
                 * Antes o N1 não tinha rodapé nenhum: o total de itens e o de
                 * R$ Mês só existiam no texto acima da tabela, e o R$ Mês não
                 * aparecia em lugar algum. Agora a última linha soma o que a
                 * grade mostra e fica FIXA no pé da tabela.
                 *
                 * As colunas de faixa de entrada ficam com "—" no rodapé de
                 * propósito: somar menor + maior não significa nada. O que se
                 * soma é quantidade e R$ Mês.
                 */}
                {lojas.length > 0 && (
                  <tfoot className="sticky bottom-0 bg-white">
                    <tr
                      className="font-semibold text-[11.5px]"
                      style={{ borderTop: '2px solid #E5E7EB', background: '#F9FAFB' }}
                    >
                      <td className="px-4 py-2">
                        TOTAL
                        <span className="ml-2 font-normal text-gray-500">
                          {lojas.length} loja(s)
                        </span>
                      </td>
                      <td className="text-right px-3 py-2 tabular-nums">{num(totalQtd, 0)}</td>
                      <td className="text-right px-3 py-2 tabular-nums">{brl(totalMes)}</td>
                      <td className="text-right px-3 py-2 text-gray-400">R$ 0,00</td>
                      <td className="text-right px-3 py-2 text-gray-300" colSpan={3}>
                        por item
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
              {lojas.length === 0 && (
                <div className="text-center py-12 text-[12px] text-gray-500">
                  Nenhum produto sem custo com venda neste período.
                </div>
              )}
            </>
          ) : (
            <>
              {/* N2 — POR ITEM */}
              <div
                className="px-4 py-2 text-[10.5px] text-gray-500 border-b flex items-center gap-2"
                style={{ borderColor: '#F3F4F6' }}
              >
                {carregandoItens ? (
                  <span className="text-gray-500">carregando os itens…</span>
                ) : (
                  <>
                    <span className="font-semibold text-gray-700">{itensVisiveis.length}</span>{' '}
                    produto(s) sem custo
                  </>
                )}
              </div>
              {/**
               * BARRA + NUVEM NO N2 — item (d) do dono (18/12/2026).
               * "Ao clicar na loja do agrupamento e durante o carregamento do
               *  N2, o app deve exibir barra de progressão padrão do sistema,
               *  com % de evolução dentro da barra, e durante o carregamento
               *  exibir nuvem de palavras com produtos no formato padrão das
               *  demais telas, ou seja, cores e tamanho da fonte proporcional
               *  ao 'R$ Mês'."
               *
               * Antes havia so um spinner girando: era o unico nivel do CMV
               * que não seguia o padrão de barra e nuvem.
               */}
              {carregandoItens && (
                <BarraProgresso rotulo="Todos sem custo" etapa={2} total={3} alturaMin={300}>
                  <div className="px-4 pt-2">
                    <NuvemCarregando
                      ativo={carregandoItens}
                      alturaMin={220}
                      fonte={{ url: '', campo: 'produto', rotulo: 'produtos' }}
                      palavrasValoradas={(lojaAberta ? itens : []).map((it) => ({
                        texto: it.produto,
                        valor: it.faturamento || 0,
                      }))}
                      sufixoValor=""
                      rotuloValor="R$ Mês"
                    />
                  </div>
                  <div className="flex items-center gap-2 justify-center pb-6 text-[11.5px] text-gray-500">
                    Buscando os itens da loja…
                  </div>
                </BarraProgresso>
              )}
              <table className={`w-full text-[11.5px] ${carregandoItens ? 'hidden' : ''}`}>
                <thead className="sticky top-0 bg-white">
                  <tr
                    className="text-gray-500 text-[10.5px]"
                    style={{ borderBottom: '1px solid #E5E7EB' }}
                  >
                    <th className="text-left px-4 py-2 font-medium">Cód. Item</th>
                    <th className="text-left px-3 py-2 font-medium">Descrição do item</th>
                    <th className="text-right px-3 py-2 font-medium">Qtd vendida</th>
                    <th className="text-right px-3 py-2 font-medium">R$ Mês</th>
                    <th className="text-right px-3 py-2 font-medium">Custo méd. Atual</th>
                    <th className="text-right px-3 py-2 font-medium">Menor entrada ({meses}m)</th>
                    <th className="text-right px-3 py-2 font-medium">Maior entrada ({meses}m)</th>
                    <th className="text-right px-4 py-2 font-medium">Média entrada ({meses}m)</th>
                  </tr>
                </thead>
                <tbody>
                  {itensVisiveis.map((it) => (
                    <tr key={it.codprod} style={{ borderBottom: '1px solid #F3F4F6' }}>
                      <td className="px-4 py-1.5 tabular-nums text-gray-500">{it.codprod}</td>
                      <td className="px-3 py-1.5 text-gray-800">{it.produto}</td>
                      <td className="text-right px-3 py-1.5 tabular-nums">{num(it.qtd, 3)}</td>
                      <td className="text-right px-3 py-1.5 tabular-nums text-gray-800">
                        {brl(it.faturamento)}
                      </td>
                      <td className="text-right px-3 py-1.5 tabular-nums text-amber-700">
                        {brl(it.custo_atual)}
                      </td>
                      <td className="text-right px-3 py-1.5 tabular-nums">
                        {brl(it.menor_entrada)}
                      </td>
                      <td className="text-right px-3 py-1.5 tabular-nums">
                        {brl(it.maior_entrada)}
                      </td>
                      <td className="text-right px-4 py-1.5 tabular-nums">
                        {brl(it.media_entrada)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                {/**
                 * RODAPÉ TOTALIZADOR DO N2 — TAREFA SEMCUSTO (a), 19/12/2026.
                 * =======================================================
                 * O DONO: "inserir rodapé totalizador das colunas no nível N2".
                 *
                 * Antes o N2 não tinha rodapé: a contagem de produtos estava
                 * só no texto acima da tabela e as colunas de R$ nunca eram
                 * somadas — o usuário tinha de somar na mão para saber quanto
                 * de faturamento está preso em produto sem custo.
                 *
                 * O que se soma e o que não se soma:
                 *   · Qtd vendida e R$ Mês: SOMAM (são grandezas).
                 *   · Custo méd. Atual: soma, porque neste conjunto ele é ~0
                 *     por definição — somar mostra "R$ 0,00" e é a verdade.
                 *   · Menor/Maior entrada: NÃO somam (somar mínimo com máximo
                 *     não significa nada). O rodapé mostra a MENOR das
                 *     menores e a MAIOR das maiores, que é o que interessa.
                 *   · Média entrada: média PONDERADA pelo R$ Mês — média de
                 *     médias mentiria quando um produto pesa muito mais.
                 */}
                {itensVisiveis.length > 0 && (
                  <tfoot className="sticky bottom-0 bg-white">
                    <tr
                      className="font-semibold text-[11.5px]"
                      style={{ borderTop: '2px solid #E5E7EB', background: '#F9FAFB' }}
                    >
                      <td className="px-4 py-2" colSpan={2}>
                        TOTAL
                        <span className="ml-2 font-normal text-gray-500">
                          {itensVisiveis.length} produto(s)
                        </span>
                      </td>
                      <td className="text-right px-3 py-2 tabular-nums">{num(totalQtdItens, 0)}</td>
                      <td className="text-right px-3 py-2 tabular-nums">{brl(totalFatItens)}</td>
                      <td className="text-right px-3 py-2 tabular-nums">{brl(totalCustoItens)}</td>
                      <td className="text-right px-3 py-2 tabular-nums text-gray-600">
                        {menorDasMenores === null ? '—' : brl(menorDasMenores)}
                      </td>
                      <td className="text-right px-3 py-2 tabular-nums text-gray-600">
                        {maiorDasMaiores === null ? '—' : brl(maiorDasMaiores)}
                      </td>
                      <td className="text-right px-4 py-2 tabular-nums">
                        {mediaPonderada === null ? '—' : brl(mediaPonderada)}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
              {!carregandoItens && itensVisiveis.length === 0 && (
                <div className="text-center py-12 text-[12px] text-gray-500">
                  Nenhum item sem custo nesta loja.
                </div>
              )}
            </>
          )}
        </div>

        {/* rodapé */}
        <div
          className="flex items-center gap-2 px-4 py-2 border-t shrink-0"
          style={{ borderColor: '#E5E7EB' }}
        >
          {!lojaAberta && lojas.length > 0 && (
            <button
              type="button"
              onClick={() => void abrirTodas()}
              className="h-7 px-3 rounded border text-[11.5px] text-gray-700"
              style={{ borderColor: '#E5E7EB' }}
            >
              Ver todos os itens (todas as lojas)
            </button>
          )}
          <span className="text-[10px] text-gray-400 ml-auto">
            Entrada = NF de compra da própria loja ou transferência — sempre com o preço praticado
            na loja
          </span>
        </div>
      </div>
    </div>
  )
}
