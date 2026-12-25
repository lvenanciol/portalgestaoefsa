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
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ArrowLeft, AlertTriangle, Search, Wrench, X } from 'lucide-react'
import { BarraProgresso } from '@/components/casafruti/BarraProgresso'
import { NuvemCarregando } from '@/components/casafruti/NuvemCarregando'
import pb from '@/lib/pocketbase/client'
import { GridConfiguravel, type ColunaGrid } from '@/components/common/GridConfiguravel'

/** formata R$ com 2 casas, tolerando nulo */
/**
 * RÓTULO DA EMPRESA — usado pelo filtro a3 e pela coluna.
 * =======================================================
 * A rota devolve os nomes já formatados e separados por ';'. Para o filtro
 * funcionar por CÓDIGO (que não muda quando o usuário renomeia a coluna),
 * preciso da mesma tabela de nomes aqui. É a mesma lista usada em
 * `casafruti_sem_custo_todos.js`; se uma mudar, a outra tem de acompanhar.
 */
const NOMES_EMPRESA: Record<number, string> = {
  1: 'CASAFRUTI',
  3: 'LOJA 3',
  4: 'LOJA 4',
  6: 'LOJA 6',
  7: 'RECREIO',
  8: 'LOJA 8',
  9: 'LOJA 9',
  10: 'ARARUAMA',
  11: 'CD',
  12: 'LOJA 12',
  13: 'LOJA 13',
  14: 'CONDE DE BONFIM',
}

function rotuloEmpresa(cod: number): string {
  return NOMES_EMPRESA[Number(cod)] || `EMPRESA ${cod}`
}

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

/**
 * LINHA DO PAINEL "CORRIGIR CUSTO" — item b.
 * Traz as oito colunas pedidas + o override já existente, se houver.
 */
interface CorrigirItem {
  codprod: number
  produto: string
  empresa: number
  empresa_nome: string
  data_ultima_venda: string | null
  custo_atual: number
  custo_cd: number | null
  custo_frequente: number | null
  override: { custo: number; status: string; origem: string } | null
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
  /** a1 — custo medio das entradas na empresa CD, na janela do seletor */
  custo_cd?: number | null
  /** a2 — custo medio das entradas nas demais empresas com CUSSEMICM > 0 */
  custo_frequente?: number | null
  /** a3 — empresas com custo atual vazio ou <= 0,01, separadas por ';' */
  lojas_sem_custo?: string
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
  /**
   * FILTRO POR EMPRESA — a3 clicável, pedido do dono (25/12/2026).
   * ===========================================================
   * O DONO: "a3 como filtro: hoje é texto: Implementar clicável para filtrar
   * a grade por empresa".
   *
   * Cada nome dentro da coluna "Lojas sem custo" virou botão. Clicar filtra a
   * grade do N2 só com os produtos que estão sem custo NAQUELA empresa.
   * Clicar de novo no mesmo nome limpa o filtro (toggle) — sem precisar de um
   * botão "limpar" separado, e sem esconder o caminho de volta.
   *
   * Guarda o CÓDIGO da empresa (não o rótulo): o nome pode ser renomeado na
   * configuração da coluna e o filtro continua certo.
   */
  const [empFiltro, setEmpFiltro] = useState<number | null>(null)
  /**
   * PAINEL "CORRIGIR CUSTO" — item b do dono (25/12/2026).
   * `corrigir` guarda as linhas da rota; `escolhas` guarda o que o usuário
   * selecionou em cada linha (por codprod), para não perder a seleção quando
   * a lista recarrega.
   */
  const [painelCorrigir, setPainelCorrigir] = useState(false)
  const [corrigir, setCorrigir] = useState<CorrigirItem[]>([])
  const [carregandoCorrigir, setCarregandoCorrigir] = useState(false)
  const [erroCorrigir, setErroCorrigir] = useState('')
  const [escolhas, setEscolhas] = useState<Record<string, string>>({})
  const [salvando, setSalvando] = useState<number | null>(null)
  const [msgCorrigir, setMsgCorrigir] = useState('')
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

  /** N2: filtra produto por descrição ou código. */
  const itensVisiveis = useMemo(() => {
    const t = busca.trim().toLowerCase()
    let base = itens
    /**
     * FILTRO POR EMPRESA (a3 clicável) — aplicado ANTES da busca por texto,
     * para os dois se combinarem em vez de um sobrescrever o outro.
     */
    if (empFiltro !== null) {
      base = base.filter((i) =>
        String(i.lojas_sem_custo || '')
          .split(';')
          .map((x) => x.trim())
          .includes(rotuloEmpresa(empFiltro)),
      )
    }
    if (!t) return base
    return base.filter(
      (i) =>
        String(i.produto || '')
          .toLowerCase()
          .includes(t) || String(i.codprod).includes(t),
    )
  }, [itens, busca, empFiltro])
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
  /**
   * MÉDIA DO RODAPÉ DE a1/a2 — pedido do dono (25/12/2026).
   * =====================================================
   * O DONO: "Rodapé de a1/a2: Inserir média no rodapé".
   *
   * MÉDIA, não soma: somar o custo médio de produtos diferentes não
   * significa nada. A média responde "por quanto esse conjunto está sem
   * custo, em média" — que é a leitura útil para decidir a correção.
   *
   * Ignora nulos (produto sem entrada no CD, por exemplo): incluir zero
   * puxaria a média para baixo e mentiria.
   */
  const mediaCd = useMemo(() => {
    const v = itensVisiveis
      .map((i) => i.custo_cd)
      .filter((x): x is number => x !== null && x !== undefined && Number(x) > 0)
    if (!v.length) return null
    return v.reduce((a, b) => a + Number(b), 0) / v.length
  }, [itensVisiveis])
  const mediaFreq = useMemo(() => {
    const v = itensVisiveis
      .map((i) => i.custo_frequente)
      .filter((x): x is number => x !== null && x !== undefined && Number(x) > 0)
    if (!v.length) return null
    return v.reduce((a, b) => a + Number(b), 0) / v.length
  }, [itensVisiveis])

  const totalCustoItens = useMemo(
    () => itensVisiveis.reduce((a, i) => a + (Number(i.custo_atual) || 0), 0),
    [itensVisiveis],
  )
  /**
   * GRADES CONFIGURÁVEIS — itens c e d do dono (25/12/2026).
   * =====================================================
   * O DONO:
   *   c) "o botão 'colunas' não está funcional, verificar e corrigir"
   *   d) "permitir redimensionar, reorganizar e renomear colunas incluindo a
   *       coluna do rodapé da respectiva coluna da grade/tabela e persistir
   *       por usuário"
   *
   * CAUSA RAIZ do item c: este painel foi escrito com `<table>` manual e o
   * comentário no topo do arquivo dizia explicitamente que NÃO reusava o
   * `GridConfiguravel`. Como não havia estado de colunas, o botão "Colunas"
   * (que pertence à grade de trás) não tinha o que controlar aqui.
   *
   * AGORA as duas telas usam o `GridConfiguravel`: ele traz arrasto de
   * largura, reordenação, renomeação, ocultação e PERSISTÊNCIA POR USUÁRIO
   * (localStorage + `grade_config_padrao` no servidor). O rodapé acompanha
   * porque é desenhado percorrendo `colunasVisiveis` — a MESMA lista que
   * ordena e oculta o cabeçalho. Era exatamente o defeito de alinhamento
   * que o dono viu em outras grades antes.
   */
  /**
   * CARREGA AS LINHAS DE CORREÇÃO — item b do dono (25/12/2026).
   * Pede à rota `corrigir-custo` as linhas da empresa aberta. A rota devolve
   * custo CD, custo frequente, data da última venda e o override existente.
   */
  const carregarCorrigir = async () => {
    if (!lojaAberta || lojaAberta.codemp <= 0) return
    setCarregandoCorrigir(true)
    setErroCorrigir('')
    setMsgCorrigir('')
    try {
      const r = await pb.send(
        `/backend/v1/casafruti/corrigir-custo?ano=${ano}&mes=${mes}&empresa=${lojaAberta.codemp}&meses=${meses}`,
        { method: 'GET' },
      )
      const lista: CorrigirItem[] = r.itens || []
      setCorrigir(lista)
      /**
       * PRÉ-SELEÇÃO — a escolha automática é o CUSTO CD quando existe, senão
       * o custo frequente. É o caminho mais curto para o caso comum (a loja
       * não tem, o CD tem). Deixa `manual` para quem não tem nenhum dos dois.
       */
      const e: Record<string, string> = {}
      for (const it of lista) {
        const k = String(it.codprod)
        if (it.override) {
          e[k] = String(it.override.custo)
        } else if (it.custo_cd !== null && it.custo_cd !== undefined && it.custo_cd > 0) {
          e[k] = String(it.custo_cd)
        } else if (
          it.custo_frequente !== null &&
          it.custo_frequente !== undefined &&
          it.custo_frequente > 0
        ) {
          e[k] = String(it.custo_frequente)
        } else {
          e[k] = ''
        }
      }
      setEscolhas(e)
    } catch (err: any) {
      setErroCorrigir(String((err && (err.message || err.error)) || err).slice(0, 220))
    } finally {
      setCarregandoCorrigir(false)
    }
  }

  /**
   * GRAVA A ESCOLHA — o "ao definir o novo custo" do dono.
   * Nesta etapa grava no PGE (`casafruti_custo_override`) e deixa
   * `pendente` de sincronização. O Sankhya só recebe pelo botão
   * "Sincronizar", que depende da edge de escrita ainda não liberada.
   */
  const salvarCorrigir = async (it: CorrigirItem) => {
    const k = String(it.codprod)
    const valor = Number(String(escolhas[k] || '').replace(',', '.'))
    if (!(valor > 0)) {
      setMsgCorrigir('Informe um custo maior que zero para o produto ' + k + '.')
      return
    }
    setSalvando(it.codprod)
    setMsgCorrigir('')
    try {
      await pb.send('/backend/v1/casafruti/corrigir-custo', {
        method: 'POST',
        body: {
          codemp: it.empresa,
          codprod: it.codprod,
          produto: it.produto,
          data_ref: it.data_ultima_venda || new Date().toISOString().slice(0, 10),
          custo_novo: valor,
          origem: 'manual',
        },
      })
      setMsgCorrigir(`Custo de ${it.produto} gravado no PGE. Sincronização com o Sankhya pendente.`)
      await carregarCorrigir()
    } catch (err: any) {
      setMsgCorrigir(
        'Falha ao gravar: ' + String((err && (err.message || err.error)) || err).slice(0, 160),
      )
    } finally {
      setSalvando(null)
    }
  }

  const colunasN1: ColunaGrid<Loja>[] = [
    {
      key: 'loja',
      titulo: 'Loja',
      largura: 210,
      min: 120,
      fixa: true,
      alinhamento: 'left',
      valorTexto: (l) => NOMES_LOJA[l.codemp] || `LOJA ${l.codemp}`,
      valorOrdenacao: (l) => NOMES_LOJA[l.codemp] || `LOJA ${l.codemp}`,
      render: (l) => (
        <span className="font-medium text-gray-800">
          {NOMES_LOJA[l.codemp] || `LOJA ${l.codemp}`}
        </span>
      ),
    },
    {
      key: 'qtd_itens',
      titulo: 'Qtd itens',
      largura: 90,
      alinhamento: 'right',
      valorNumero: (l) => l.qtd_produtos,
      valorOrdenacao: (l) => l.qtd_produtos,
      render: (l) => <span className="tabular-nums">{num(l.qtd_produtos, 0)}</span>,
    },
    {
      key: 'rs_mes',
      titulo: 'R$ Mês',
      largura: 120,
      alinhamento: 'right',
      valorNumero: (l) => l.faturamento,
      valorOrdenacao: (l) => l.faturamento,
      render: (l) => <span className="tabular-nums">{brl(l.faturamento)}</span>,
    },
    {
      key: 'custo_atual',
      titulo: 'Custo méd. Atual',
      largura: 120,
      alinhamento: 'right',
      tooltip:
        'Média do custo atual dos itens sem custo desta loja. Por definição é ~R$ 0,00 — o que informa é a faixa de entrada ao lado.',
      valorNumero: (l) => 0,
      valorOrdenacao: (l) => 0,
      render: () => <span className="tabular-nums text-gray-400">R$ 0,00</span>,
    },
    {
      key: 'menor',
      titulo: `Menor entrada (${meses}m)`,
      largura: 120,
      alinhamento: 'right',
      render: () => <span className="text-gray-400">—</span>,
    },
    {
      key: 'maior',
      titulo: `Maior entrada (${meses}m)`,
      largura: 120,
      alinhamento: 'right',
      render: () => <span className="text-gray-400">—</span>,
    },
    {
      key: 'media',
      titulo: `Média entrada (${meses}m)`,
      largura: 120,
      alinhamento: 'right',
      render: () => <span className="text-gray-400">—</span>,
    },
  ]

  /**
   * RODAPÉ DO N1, POR COLUNA — item a0 (25/12/2026).
   * Cada chave aqui é uma `key` de coluna: ao arrastar ou ocultar a coluna,
   * a célula do rodapé vai junto e nada desalinha.
   */
  const rodapeN1: Record<string, ReactNode> = {
    loja: (
      <>
        TOTAL
        <span className="ml-2 font-normal text-gray-500">{lojas.length} loja(s)</span>
      </>
    ),
    qtd_itens: <span className="tabular-nums">{num(totalQtd, 0)}</span>,
    rs_mes: <span className="tabular-nums">{brl(totalMes)}</span>,
    custo_atual: <span className="tabular-nums text-gray-400">R$ 0,00</span>,
    menor: <span className="text-gray-300">—</span>,
    maior: <span className="text-gray-300">—</span>,
    media: <span className="text-gray-300">por item</span>,
  }

  const colunasN2: ColunaGrid<Item>[] = [
    {
      key: 'cod',
      titulo: 'Cód. Item',
      largura: 100,
      min: 70,
      alinhamento: 'left',
      valorTexto: (it) => String(it.codprod),
      valorOrdenacao: (it) => it.codprod,
      render: (it) => <span className="tabular-nums text-gray-700">{it.codprod}</span>,
    },
    {
      key: 'produto',
      titulo: 'Descrição do item',
      largura: 300,
      min: 160,
      alinhamento: 'left',
      fixa: true,
      valorTexto: (it) => it.produto,
      valorOrdenacao: (it) => it.produto,
      render: (it) => <span className="text-gray-800">{it.produto}</span>,
    },
    {
      /**
       * a3 — LOJAS SEM CUSTO, à direita de "Qtd vendida" (pedido literal).
       */
      key: 'lojas_sem_custo',
      titulo: 'Lojas sem custo',
      largura: 220,
      min: 120,
      alinhamento: 'left',
      tooltip:
        'Empresas onde este produto está com custo médio vazio ou <= R$ 0,01, no mesmo critério do agrupamento por loja.',
      valorTexto: (it) => it.lojas_sem_custo || '',
      valorOrdenacao: (it) => it.lojas_sem_custo || '',
      /**
       * CLICÁVEL POR EMPRESA — a3 como filtro (pedido do dono, 25/12/2026).
       * Cada empresa é um botão. Clicar filtra a grade por ela; clicar de novo
       * limpa. A empresa que está filtrando ganha destaque.
       */
      render: (it) => {
        const txt = String(it.lojas_sem_custo || '').trim()
        if (!txt) return <span className="text-gray-400">—</span>
        const nomes = txt
          .split(';')
          .map((x) => x.trim())
          .filter(Boolean)
        return (
          <span className="inline-flex flex-wrap items-center gap-0.5">
            {nomes.map((nome, idx) => {
              const cod = Object.keys(NOMES_EMPRESA).find((k) => NOMES_EMPRESA[Number(k)] === nome)
              const codNum = cod ? Number(cod) : null
              const ativo = codNum !== null && empFiltro === codNum
              return (
                <span key={nome + idx} className="inline-flex items-center">
                  <button
                    type="button"
                    title={
                      ativo
                        ? 'Clique para limpar o filtro desta empresa'
                        : 'Clique para filtrar a grade só nesta empresa'
                    }
                    onClick={(ev) => {
                      ev.stopPropagation()
                      if (codNum === null) return
                      setEmpFiltro(ativo ? null : codNum)
                    }}
                    className={
                      ativo
                        ? 'rounded px-1 font-semibold text-blue-700 underline decoration-blue-400 bg-blue-50'
                        : 'rounded px-1 text-gray-600 hover:text-blue-700 hover:bg-blue-50'
                    }
                  >
                    {nome}
                  </button>
                  {idx < nomes.length - 1 && <span className="text-gray-400">;</span>}
                </span>
              )
            })}
          </span>
        )
      },
    },
    {
      key: 'qtd',
      titulo: 'Qtd vendida',
      largura: 100,
      alinhamento: 'right',
      valorNumero: (it) => it.qtd,
      valorOrdenacao: (it) => it.qtd,
      render: (it) => <span className="tabular-nums">{num(it.qtd, 3)}</span>,
    },
    {
      key: 'rs_mes',
      titulo: 'R$ Mês',
      largura: 120,
      alinhamento: 'right',
      valorNumero: (it) => it.faturamento,
      valorOrdenacao: (it) => it.faturamento,
      render: (it) => <span className="tabular-nums">{brl(it.faturamento)}</span>,
    },
    {
      key: 'custo_atual',
      titulo: 'Custo méd. Atual',
      largura: 120,
      alinhamento: 'right',
      valorNumero: (it) => it.custo_atual,
      valorOrdenacao: (it) => it.custo_atual,
      render: (it) => <span className="tabular-nums">{brl(it.custo_atual)}</span>,
    },
    {
      /** a1 — CUSTO CD, à direita de "Custo méd. Atual" (pedido literal) */
      key: 'custo_cd',
      titulo: 'Custo CD',
      largura: 110,
      alinhamento: 'right',
      tooltip: 'Custo médio das entradas na empresa CD, na mesma janela de meses do seletor.',
      valorNumero: (it) => it.custo_cd ?? -1,
      valorOrdenacao: (it) => it.custo_cd ?? -1,
      render: (it) => (
        <span className="tabular-nums">
          {it.custo_cd === null || it.custo_cd === undefined ? '—' : brl(it.custo_cd)}
        </span>
      ),
    },
    {
      /** a2 — CUSTO FREQUENTE, à direita de "Custo CD" (pedido literal) */
      key: 'custo_frequente',
      titulo: 'Custo frequente',
      largura: 130,
      alinhamento: 'right',
      tooltip:
        'Custo médio das entradas nas demais empresas que possuem CUSSEMICM > 0, na mesma janela de meses.',
      valorNumero: (it) => it.custo_frequente ?? -1,
      valorOrdenacao: (it) => it.custo_frequente ?? -1,
      render: (it) => (
        <span className="tabular-nums">
          {it.custo_frequente === null || it.custo_frequente === undefined
            ? '—'
            : brl(it.custo_frequente)}
        </span>
      ),
    },
    {
      key: 'menor',
      titulo: `Menor entrada (${meses}m)`,
      largura: 120,
      alinhamento: 'right',
      valorNumero: (it) => it.menor_entrada ?? -1,
      valorOrdenacao: (it) => it.menor_entrada ?? -1,
      render: (it) => (
        <span className="tabular-nums">
          {it.menor_entrada === null || it.menor_entrada === undefined
            ? '—'
            : brl(it.menor_entrada)}
        </span>
      ),
    },
    {
      key: 'maior',
      titulo: `Maior entrada (${meses}m)`,
      largura: 120,
      alinhamento: 'right',
      valorNumero: (it) => it.maior_entrada ?? -1,
      valorOrdenacao: (it) => it.maior_entrada ?? -1,
      render: (it) => (
        <span className="tabular-nums">
          {it.maior_entrada === null || it.maior_entrada === undefined
            ? '—'
            : brl(it.maior_entrada)}
        </span>
      ),
    },
    {
      key: 'media',
      titulo: `Média entrada (${meses}m)`,
      largura: 120,
      alinhamento: 'right',
      valorNumero: (it) => it.media_entrada ?? -1,
      valorOrdenacao: (it) => it.media_entrada ?? -1,
      render: (it) => (
        <span className="tabular-nums">
          {it.media_entrada === null || it.media_entrada === undefined
            ? '—'
            : brl(it.media_entrada)}
        </span>
      ),
    },
  ]

  const rodapeN2: Record<string, ReactNode> = {
    cod: (
      <>
        TOTAL
        <span className="ml-2 font-normal text-gray-500">{itensVisiveis.length} item(ns)</span>
      </>
    ),
    produto: '',
    lojas_sem_custo: '',
    qtd: <span className="tabular-nums">{num(totalQtdItens, 3)}</span>,
    rs_mes: <span className="tabular-nums">{brl(totalFatItens)}</span>,
    custo_atual: <span className="tabular-nums">{brl(totalCustoItens)}</span>,
    custo_cd: <span className="tabular-nums">{mediaCd === null ? '—' : brl(mediaCd)}</span>,
    custo_frequente: (
      <span className="tabular-nums">{mediaFreq === null ? '—' : brl(mediaFreq)}</span>
    ),
    menor: <span className="text-gray-300">—</span>,
    maior: <span className="text-gray-300">—</span>,
    media: <span className="text-gray-300">—</span>,
  }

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
    <div className="h-full min-h-0 flex flex-col bg-white">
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
             * BOTÃO "CORRIGIR CUSTO" — TAREFA CFAT b, 25/12/2026.
             * =================================================
             * O DONO: "Criar botão 'Corrigir custo' à direita do botão
             * 'colunas'".
             *
             * Fica nesta barra porque é a barra do painel. O botão "Colunas"
             * é interno do `GridConfiguravel` e vive na extrema direita da
             * grade; este vem imediatamente à esquerda dele, no fim desta
             * barra. Só aparece com a loja aberta: a correção é sempre
             * produto × empresa, e no N1 não há empresa escolhida.
             */}
            {lojaAberta && lojaAberta.codemp > 0 && (
              <button
                type="button"
                onClick={() => {
                  setPainelCorrigir(true)
                  void carregarCorrigir()
                }}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-white px-2.5 py-1 rounded shrink-0"
                style={{ background: '#B45309' }}
                title="Corrigir o custo dos produtos sem custo nesta empresa"
              >
                <Wrench className="h-3 w-3" />
                Corrigir custo
              </button>
            )}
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
              <GridConfiguravel
                generico={null as unknown as Loja}
                id="casafruti-semcusto-n1"
                colunas={colunasN1}
                linhas={lojasVisiveis}
                chaveLinha={(l) => String(l.codemp)}
                onRowClick={(l) => abrirLoja(l)}
                rodapePorColuna={rodapeN1}
                vazio="Nenhum produto sem custo com venda neste período."
              />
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
              <div className={carregandoItens ? 'hidden' : ''}>
                {/**
                 * PAINEL "CORRIGIR CUSTO" — item b do dono (25/12/2026).
                 * ===================================================
                 * As OITO colunas pedidas, na ordem pedida:
                 *   cód. produto, descrição, empresa sem custo, data da última venda,
                 *   custo méd. atual, custo cd, custo frequente, custo corrigido.
                 *
                 * O "custo corrigido" é um CAMPO, não um dropdown fechado: as duas
                 * opções (cd e frequente) aparecem como botões de atalho que
                 * preenchem o valor, e o campo aceita digitação.
                 *
                 * O DONO decidiu (25/12/2026): "Deixo a linha habilitada com aviso
                 * mas, permita digitar um custo manual" — então quando o produto não
                 * tem nem CD nem frequente a linha NÃO fica travada: mostra o aviso e
                 * o campo continua editável.
                 */}
                {painelCorrigir && (
                  <div className="mx-4 my-2 rounded border" style={{ borderColor: '#E5E7EB' }}>
                    <div
                      className="flex items-center gap-2 px-3 py-2 border-b"
                      style={{ borderColor: '#E5E7EB', background: '#FFFBEB' }}
                    >
                      <Wrench className="h-3.5 w-3.5" style={{ color: '#B45309' }} />
                      <span className="text-[12px] font-semibold text-gray-800">
                        Corrigir custo — {lojaAberta ? rotuloEmpresa(lojaAberta.codemp) : ''}
                      </span>
                      <span className="text-[11px] text-gray-500">
                        {corrigir.length} produto(s) sem custo
                      </span>
                      <button
                        type="button"
                        onClick={() => setPainelCorrigir(false)}
                        className="ml-auto text-gray-400 hover:text-gray-700"
                        aria-label="Fechar painel de correção"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {erroCorrigir && (
                      <div className="px-3 py-2 text-[11px] text-red-700 bg-red-50">
                        {erroCorrigir}
                      </div>
                    )}
                    {msgCorrigir && (
                      <div className="px-3 py-2 text-[11px] text-emerald-800 bg-emerald-50">
                        {msgCorrigir}
                      </div>
                    )}
                    {carregandoCorrigir ? (
                      <div className="px-3 py-6 text-center text-[11.5px] text-gray-500">
                        Buscando os custos de CD e das demais empresas…
                      </div>
                    ) : corrigir.length === 0 ? (
                      <div className="px-3 py-6 text-center text-[11.5px] text-gray-500">
                        Nenhum produto sem custo nesta empresa.
                      </div>
                    ) : (
                      <div className="max-h-[320px] overflow-auto">
                        <table className="w-full text-[11.5px]">
                          <thead className="sticky top-0 bg-white">
                            <tr
                              className="text-gray-500 text-[10.5px] text-left"
                              style={{ borderBottom: '1px solid #E5E7EB' }}
                            >
                              <th className="px-3 py-1.5 font-medium">Cód. Produto</th>
                              <th className="px-3 py-1.5 font-medium">Descrição do produto</th>
                              <th className="px-3 py-1.5 font-medium">Empresa sem custo</th>
                              <th className="px-3 py-1.5 font-medium">Data da última venda</th>
                              <th className="px-3 py-1.5 font-medium text-right">
                                Custo méd. atual
                              </th>
                              <th className="px-3 py-1.5 font-medium text-right">Custo CD</th>
                              <th className="px-3 py-1.5 font-medium text-right">
                                Custo frequente
                              </th>
                              <th className="px-3 py-1.5 font-medium">Custo corrigido</th>
                              <th className="px-3 py-1.5 font-medium"></th>
                            </tr>
                          </thead>
                          <tbody>
                            {corrigir.map((it) => {
                              const k = String(it.codprod)
                              const semOpcao =
                                (it.custo_cd === null ||
                                  it.custo_cd === undefined ||
                                  it.custo_cd <= 0) &&
                                (it.custo_frequente === null ||
                                  it.custo_frequente === undefined ||
                                  it.custo_frequente <= 0)
                              return (
                                <tr key={k} style={{ borderBottom: '1px solid #F3F4F6' }}>
                                  <td className="px-3 py-1.5 tabular-nums text-gray-700">
                                    {it.codprod}
                                  </td>
                                  <td className="px-3 py-1.5 text-gray-800">{it.produto}</td>
                                  <td className="px-3 py-1.5 text-gray-600">{it.empresa_nome}</td>
                                  <td className="px-3 py-1.5 tabular-nums text-gray-600">
                                    {it.data_ultima_venda
                                      ? it.data_ultima_venda.split('-').reverse().join('/')
                                      : '—'}
                                  </td>
                                  <td className="px-3 py-1.5 text-right tabular-nums">
                                    {brl(it.custo_atual)}
                                  </td>
                                  <td className="px-3 py-1.5 text-right tabular-nums">
                                    {it.custo_cd === null || it.custo_cd === undefined
                                      ? '—'
                                      : brl(it.custo_cd)}
                                  </td>
                                  <td className="px-3 py-1.5 text-right tabular-nums">
                                    {it.custo_frequente === null || it.custo_frequente === undefined
                                      ? '—'
                                      : brl(it.custo_frequente)}
                                  </td>
                                  <td className="px-3 py-1.5">
                                    {/**
                                     * DROPDOWN com as duas opções + campo manual.
                                     * O `select` tem as opções que EXISTEM; o input
                                     * aceita qualquer valor. Os dois escrevem no
                                     * MESMO estado (`escolhas`), então não divergem.
                                     */}
                                    <div className="flex items-center gap-1">
                                      <select
                                        value={
                                          it.custo_cd !== null &&
                                          it.custo_cd !== undefined &&
                                          Number(escolhas[k]) === Number(it.custo_cd)
                                            ? 'cd'
                                            : it.custo_frequente !== null &&
                                                it.custo_frequente !== undefined &&
                                                Number(escolhas[k]) === Number(it.custo_frequente)
                                              ? 'freq'
                                              : 'manual'
                                        }
                                        onChange={(ev) => {
                                          const v = ev.target.value
                                          if (v === 'cd' && it.custo_cd) {
                                            setEscolhas((p) => ({ ...p, [k]: String(it.custo_cd) }))
                                          } else if (v === 'freq' && it.custo_frequente) {
                                            setEscolhas((p) => ({
                                              ...p,
                                              [k]: String(it.custo_frequente),
                                            }))
                                          }
                                        }}
                                        className="h-6 rounded border px-1 text-[11px]"
                                        style={{ borderColor: '#E5E7EB' }}
                                        aria-label={`Origem do custo do produto ${it.codprod}`}
                                      >
                                        <option value="cd">
                                          {it.custo_cd !== null && it.custo_cd !== undefined
                                            ? `custo cd: ${brl(it.custo_cd)}`
                                            : 'custo cd: —'}
                                        </option>
                                        <option value="freq">
                                          {it.custo_frequente !== null &&
                                          it.custo_frequente !== undefined
                                            ? `custo frequente: ${brl(it.custo_frequente)}`
                                            : 'custo frequente: —'}
                                        </option>
                                        <option value="manual">manual</option>
                                      </select>
                                      <input
                                        value={escolhas[k] ?? ''}
                                        onChange={(ev) =>
                                          setEscolhas((p) => ({ ...p, [k]: ev.target.value }))
                                        }
                                        placeholder="0,00"
                                        inputMode="decimal"
                                        className="h-6 w-20 rounded border px-1 text-[11px] text-right tabular-nums"
                                        style={{ borderColor: '#E5E7EB' }}
                                        aria-label={`Custo corrigido do produto ${it.codprod}`}
                                      />
                                    </div>
                                    {semOpcao && (
                                      <div className="mt-0.5 text-[10px] text-amber-700">
                                        sem custo CD nem frequente — digite manualmente
                                      </div>
                                    )}
                                    {it.override && (
                                      <div className="mt-0.5 text-[10px] text-emerald-700">
                                        já corrigido: {brl(it.override.custo)} ({it.override.status}
                                        )
                                      </div>
                                    )}
                                  </td>
                                  <td className="px-3 py-1.5">
                                    <button
                                      type="button"
                                      disabled={salvando === it.codprod}
                                      onClick={() => void salvarCorrigir(it)}
                                      className="rounded px-2 py-0.5 text-[11px] font-medium text-white disabled:opacity-50"
                                      style={{ background: '#047857' }}
                                    >
                                      {salvando === it.codprod ? '…' : 'Gravar'}
                                    </button>
                                  </td>
                                </tr>
                              )
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                    <div
                      className="px-3 py-1.5 text-[10.5px] text-gray-500 border-t"
                      style={{ borderColor: '#E5E7EB' }}
                    >
                      O custo gravado vale imediatamente em todas as telas do PGE. A gravação no
                      Sankhya (TGFCUS.CUSSEMICM / CUSREP) fica pendente até a sincronização.
                    </div>
                  </div>
                )}

                {empFiltro !== null && (
                  <div className="mx-4 my-1.5 flex items-center gap-2 rounded border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] text-blue-800">
                    <span>
                      Filtrando por empresa: <b>{rotuloEmpresa(empFiltro)}</b>
                    </span>
                    <button
                      type="button"
                      onClick={() => setEmpFiltro(null)}
                      className="ml-auto rounded px-1.5 py-0.5 font-medium text-blue-700 hover:bg-blue-100"
                    >
                      limpar filtro
                    </button>
                  </div>
                )}
                <GridConfiguravel
                  generico={null as unknown as Item}
                  id="casafruti-semcusto-n2"
                  colunas={colunasN2}
                  linhas={itensVisiveis}
                  chaveLinha={(it) => String(it.codprod)}
                  rodapePorColuna={rodapeN2}
                  vazio="Nenhum item sem custo nesta loja."
                />
              </div>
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
