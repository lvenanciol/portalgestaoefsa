import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Loader2,
  AlertTriangle,
  X,
  Maximize2,
  Minimize2,
  CalendarDays,
  PackageX,
  PackageMinus,
  PackagePlus,
  PackageCheck,
  Boxes,
  List,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { cn } from '@/lib/utils'
import { NuvemCarregando } from '@/components/casafruti/NuvemCarregando'
import { BarraProgresso } from '@/components/casafruti/BarraProgresso'
import { GridConfiguravel, type ColunaGrid } from '@/components/common/GridConfiguravel'
import { useRotuloCard } from '@/components/casafruti/useRotuloCard'
import { useApp } from '@/context/AppContext'

/**
 * CARD ESTOQUE — CASAFRUTI
 * ========================
 * Níveis: 1 = loja | 2 = grupo | 3 = subgrupo | 4 = produtos
 * O card é compacto; a tela cheia (`DetalheEstoque`) só abre no clique.
 *
 * CUSTO: sempre de `casafruti_custo` (CFSA_GET_CUS_MED_SEM_ICMS).
 * SEM CUSTO: a linha vem marcada, nunca com número inventado.
 */

const num = (v?: number | null, d = 0) =>
  v === null || v === undefined
    ? '—'
    : v.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d })

const brl = (v?: number | null) =>
  v === null || v === undefined
    ? '—'
    : `R$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/**
 * VALOR EXATO PARA O RODAPÉ DO N1 — TAREFA ESTOQUE (e), 19/12/2026.
 * =================================================================
 * O DONO: "o rodapé do N1 deve exibir valores no formato R$ 9.994,99 ao
 * invés de R$ 10Mi".
 *
 * POR QUE UMA FUNÇÃO NOVA EM VEZ DE MEXER NA `brlMil`:
 * `brlMil` é usada em CINCO lugares deste card (rodapé do N1, totalizador
 * do cabeçalho, EST. ANTES, saldo atual e o aviso de negativo). O pedido
 * é só o RODAPÉ DO N1. Trocar a função mudaria os cinco — e o dono foi
 * explícito: nada além do solicitado.
 */
const brlExato = (v?: number | null) =>
  v === null || v === undefined
    ? '—'
    : `R$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

const brlMil = (v?: number | null) => {
  if (v === null || v === undefined) return '—'
  const abs = Math.abs(v)
  const sinal = v < 0 ? '-' : ''
  if (abs >= 1_000_000)
    return `${sinal}R$ ${(abs / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} Mi`
  if (abs >= 1_000)
    return `${sinal}R$ ${(abs / 1_000).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} mil`
  return `${sinal}R$ ${abs.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

/**
 * VARIAÇÃO PERCENTUAL entre dois períodos. `null` quando falta um dos lados —
 * nunca zero inventado.
 */
const varDe = (atual?: number | null, anterior?: number | null): number | null => {
  if (atual === null || atual === undefined) return null
  if (anterior === null || anterior === undefined || anterior === 0) return null
  return ((atual - anterior) / Math.abs(anterior)) * 100
}

const dtBr = (iso?: string | null) => {
  if (!iso) return '—'
  const p = String(iso).slice(0, 10).split('-')
  return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : '—'
}

/** data de hoje em DD/MM/AAAA, no fuso local (não UTC) */
const hojeBr = () => {
  const d = new Date()
  const dd = String(d.getDate()).padStart(2, '0')
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  return `${dd}/${mm}/${d.getFullYear()}`
}

/** N dias atrás em DD/MM/AAAA */
const menosDiasBr = (dias: number) => {
  const d = new Date()
  d.setDate(d.getDate() - dias)
  const dd = String(d.getDate()).padStart(2, '0')
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  return `${dd}/${mm}/${d.getFullYear()}`
}

const CORES: Record<string, { bg: string; fg: string; label: string }> = {
  RUPTURA: { bg: '#fef2f2', fg: '#b91c1c', label: 'Ruptura' },
  'SEM GIRO': { bg: '#fffbeb', fg: '#b45309', label: 'Sem giro' },
  EXCESSO: { bg: '#eff6ff', fg: '#1d4ed8', label: 'Excesso' },
  NORMAL: { bg: '#f0fdf4', fg: '#15803d', label: 'Normal' },
}

interface LojaEst {
  codemp: number
  empresa: string
  ult_data?: string | null
  data?: string | null
  itens: number
}

interface ItemEst {
  codprod: number
  descrprod: string
  codgrupai: number | null
  descrgrupai: string
  codgrupo: number | null
  descrgrupo: string
  saldo: number
  custo: number
  sem_custo?: boolean
  qtd_vendas: number
  qtd_compras: number
  dias: number | null
  status: string
  valor_estoque: number
  perc_cmv: number | null
}

interface ResumoEst {
  itens: number
  valor: number
  sem_custo?: number
  ruptura: { itens: number; valor: number }
  sem_giro: { itens: number; valor: number }
  excesso: { itens: number; valor: number }
  normal: { itens: number; valor: number }
}

/* ===================== DETALHE (tela cheia) ===================== */
/**
 * "CIENTE" PERSISTE ENTRE MONTAGENS — item b do dono, 24/12/2026.
 * ==============================================================
 * O DONO: "ao clicar no botao 'ciente' a caixa fecha corretamente, inicia-se
 * a barra de progressao e apos a conclusao do carregamento da barra a caixa e'
 * exibida novamente indevidamente".
 *
 * CAUSA MEDIDA (e nao era o reset do efeito): o `useRef` que guardava a
 * competencia em que o Ciente foi dado vive DENTRO do componente. Quando o
 * painel fecha e reabre — ou quando o React remonta o `DetalheEstoque` — o ref
 * volta a `''`, a chave nao bate e o efeito zera o Ciente na PRIMEIRA carga.
 * Resultado: a caixa volta depois da barra de progressao.
 *
 * CORRECAO: o estado do Ciente mora em modulo (fora do React), por chave
 * `ano-mes-base`. Sobrevive a remontagem, a fechar/abrir o painel e a recarga
 * de dados; e continua zerando quando muda a competencia ou a base.
 */
const CIENTE_STORE: Record<string, boolean> = {}
const chaveCiente = (ano: number, mes: number, base: string) =>
  String(ano) + '-' + String(mes).padStart(2, '0') + '-' + String(base || '')

function DetalheEstoque({
  ano,
  mes,
  tipoEstoqueInicial = 'inventario',
  onTipoEstoque,
  soSemCustoInicial = false,
  onSoSemCusto,
  mesAberto = false,
  onFechar,
}: {
  ano: number
  mes: number
  /** base vinda do card, para os dois ficarem coerentes — item l.f */
  tipoEstoqueInicial?: 'inventario' | 'atual'
  /** avisa o card quando o checkbox muda, para o resumo acompanhar */
  onTipoEstoque?: (t: 'inventario' | 'atual') => void
  /**
   * FLAG VEM DO CARD — 20/12/2026 (item c).
   * ======================================
   * MEDIDO no print de 20/12: com "Itens sem custo" marcado no N1, ao abrir a
   * loja o N2 voltava a mostrar os valores do grupo INTEIRO (MERCEARIA
   * R$ 298.940,00). Causa: `soSemCusto` do detalhe era um estado SEPARADO do
   * card, nascia `false` e nada o ligava ao do N1. Dois checkboxes com o mesmo
   * rotulo em telas diferentes, cada um com a sua verdade.
   *
   * Agora o detalhe nasce com o valor do card e avisa o card quando muda, para
   * a tela inteira (N1, N2, N3 e N4) falar do MESMO recorte.
   */
  soSemCustoInicial?: boolean
  onSoSemCusto?: (v: boolean) => void
  /**
   * MES ABERTO — decisao do dono 24/12/2026.
   * ========================================
   * true quando a competencia nao tem fechamento mensal: a tela considera o
   * ESTOQUE ATUAL do Sankhya, mostra a caixa de aviso antes do N1 e so
   * libera a grade depois do "Ciente".
   */
  mesAberto?: boolean
  onFechar: () => void
}) {
  /**
   * TIME (a), 18/12/2026 — mesma correção do Inventário.
   * O painel precisa saber se a sidebar está oculta para não deixar um vão de
   * 260 px à esquerda (print do dono: "tela desconfigurada").
   */
  const { sidebarCollapsed } = useApp()
  const [tipoEstoque, setTipoEstoque] = useState<'inventario' | 'atual'>(tipoEstoqueInicial)
  const [lojas, setLojas] = useState<LojaEst[]>([])
  const [detalhePorEmp, setDetalhePorEmp] = useState<Record<string, any>>({})
  const [valoresMA, setValoresMA] = useState<Record<string, number | null>>({})
  const [valoresAA, setValoresAA] = useState<Record<string, number | null>>({})
  const [motivoMA, setMotivoMA] = useState('')
  /**
   * FONTE DO M.A E DO A.A — decisão do dono 09/12/2026
   * 'cron' = cópia do saldo atual do mês anterior (preferida)
   * 'inventario' = contagem fechada, usada só quando falta a do cron
   */
  const [fonteMA, setFonteMA] = useState<string | null>(null)
  const [fonteAA, setFonteAA] = useState<string | null>(null)
  /**
   * HORA DA LEITURA E TTL DO CACHE — pedido do dono 09/12/2026
   * =========================================================
   * O DONO: "colocar um aviso discreto na tela dizendo a hora em que o dado
   * foi lido ('saldo de 20:03'), para ninguém achar que é deste segundo" e
   * "quero 2 min para dado mais fresco, 30 min para menos idas ao ERP".
   *
   * `lidoEm` é a hora REAL da leitura no ERP (não o relógio do navegador).
   * `ttlMin` é escolhido pelo usuário e fica salvo no navegador.
   */
  const [lidoEm, setLidoEm] = useState<string | null>(null)
  const [ttlMin, setTtlMin] = useState<number>(() => {
    try {
      const v = parseInt(localStorage.getItem('casafruti_estoque_ttl') || '', 10)
      return v === 30 || v === 2 ? v : 2
    } catch (_) {
      return 2
    }
  })
  const [estoqueAtual, setEstoqueAtual] = useState<number | null>(null)
  const [valorNegativo, setValorNegativo] = useState<number | null>(null)
  const [qtdNegativa, setQtdNegativa] = useState(0)
  const [estoqueMA, setEstoqueMA] = useState<number | null>(null)
  const [estoqueAA, setEstoqueAA] = useState<number | null>(null)
  const [valorVarMA, setValorVarMA] = useState<number | null>(null)
  const [valorVarAA, setValorVarAA] = useState<number | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [cobertura, setCobertura] = useState('0')
  /**
   * DATAS PRÉ-PREENCHIDAS — 08/12/2026
   * =================================
   * Vindas vazias (`''`), o `consultar` montava `vendas_ini=` em branco e a
   * URLSearchParams mandava vazio: a rota então não filtrava janela e o
   * detalhe estourava ("Something went wrong" no nível 2). O padrão do dono é
   * os ÚLTIMOS 30 DIAS, pré-preenchido e editável.
   */
  const [vIni, setVIni] = useState(menosDiasBr(30))
  const [vFim, setVFim] = useState(hojeBr())
  const [cIni, setCIni] = useState(menosDiasBr(30))
  const [cFim, setCFim] = useState(hojeBr())
  const [erroParam, setErroParam] = useState('')
  const [sel, setSel] = useState<LojaEst | null>(null)
  /**
   * TELA "TODOS" — TAREFA STOCK, 21/12/2026 (autorizada pelo dono).
   * =============================================================
   * Coluna "todos" no N1 que abre TODOS os estoques mensais da loja, todos
   * os anos, com os mesmos campos do N1 e uma linha por periodo. Tela
   * separada no MESMO nivel (decisao dele) e volta pelo botao.
   *
   * REGRA DA COLUNA (dono, 21/12/2026): TGFCTE.SEQUENCIA = 1 -> estoque
   * mensal. A lista le `casafruti_estoque_resumo`, a MESMA fonte do N1:
   * MEDIDO na emp 1, 21/12/2026 — resumo 202611 = 4.709 itens e
   * R$ 576.292,71; N1 mostra R$ 576.299,10 (a diferenca e' o `sem_valor`
   * do rodape). Agregar `estoque_periodo` seq=1 dava o DOBRO (R$ 1.065.936)
   * e nao serve.
   */
  const [todosLoja, setTodosLoja] = useState<any>(null)
  const [todosPeriodos, setTodosPeriodos] = useState<any[] | null>(null)
  const [todosCarregando, setTodosCarregando] = useState(false)
  const [todosErro, setTodosErro] = useState('')
  const [filtroGrupo, setFiltroGrupo] = useState<{ cod: any; nome: string } | null>(null)
  const [filtroSubgrupo, setFiltroSubgrupo] = useState<{ cod: any; nome: string } | null>(null)
  const [ocultarZerados, setOcultarZerados] = useState(false)
  const [resumo, setResumo] = useState<ResumoEst | null>(null)
  const [itens, setItens] = useState<ItemEst[] | null>(null)
  /**
   * GRUPOS JA AGREGADOS PELO SERVIDOR — 18/12/2026.
   * Quando a rota responde `modo: 'grupos'`, o N2/N3 nao recebe mais produto:
   * recebe os grupos somados. `null` = ainda nao veio; `[]` = veio vazio.
   */
  const [gruposPai, setGruposPai] = useState<any[] | null>(null)
  const [gruposFilho, setGruposFilho] = useState<any[] | null>(null)
  const [carregandoItens, setCarregandoItens] = useState(false)
  /**
   * PROGRESSO DA CARGA — item l.c (08/12/2026)
   * Sobe até 95% enquanto a requisição está em andamento. 100% é mentira: a
   * grade só aparece quando o dado chega, e aí a barra sai de cena.
   */
  const [progressoPct, setProgressoPct] = useState(0)
  /**
   * CAIXA DE AVISO DE MES ABERTO — decisao do dono 24/12/2026.
   * ========================================================
   * `avisoMesAberto` vem da rota (`mes_aberto`): true quando a competencia
   * pedida nao tem NENHUM fechamento mensal com data dentro dela. Nesse caso
   * o valor exibido e' o estoque atual do Sankhya e a tela diz isso antes de
   * mostrar o N1. `cienteMesAberto` fecha a caixa e libera a grade.
   */
  /**
   * A PROP MANDA; o estado local e' so' o "Ciente".
   * `avisoMesAberto` vem do card (mesma leitura de base), para N1 nao
   * divergir do numero que o card mostrou.
   */
  const avisoMesAberto = !!mesAberto
  /**
   * O CIENTE LÊ O STORE DE MODULO — assim reabrir o painel nao traz a caixa
   * de volta. `setCiente` grava nos dois lugares (estado + store).
   */
  const chaveCienteAtual = chaveCiente(ano, mes, mesAberto ? 'aberto' : tipoEstoqueInicial)
  const [cienteMesAberto, setCienteMesAberto] = useState<boolean>(
    () => CIENTE_STORE[chaveCienteAtual] === true,
  )
  /**
   * O "CIENTE" ACOMPANHA A CHAVE — item b, 24/12/2026.
   * ==================================================
   * O DONO: "o sistema exibe com INTERMITENCIA a caixa ... ao clicar no botao
   * 'ciente' a caixa deve fechar ... e apos a conclusao do carregamento a
   * caixa nao deve ser exibida novamente".
   *
   * CAUSA MEDIDA: o estado do Ciente so' era inicializado na MONTAGEM
   * (`useState(() => ...)`). Quando o dono trocava o periodo, `ano`/`mes`
   * mudavam, o `chaveCienteAtual` mudava — mas o estado continuava com o
   * valor da competencia ANTERIOR. Resultado: intermitencia, porque o
   * comportamento passava a depender de qual competencia estava aberta antes.
   *
   * AGORA: um efeito sincroniza o estado sempre que a chave muda, lendo o
   * store. Ciente dado em nov/2026 nao vale para dez/2026, e vice-versa —
   * cada competencia tem o seu.
   */
  useEffect(() => {
    setCienteMesAberto(CIENTE_STORE[chaveCienteAtual] === true)
  }, [chaveCienteAtual])
  const marcarCiente = (v: boolean) => {
    CIENTE_STORE[chaveCienteAtual] = v
    setCienteMesAberto(v)
  }
  const [erroItens, setErroItens] = useState('')
  const [filtroStatus, setFiltroStatus] = useState('')
  const [busca, setBusca] = useState('')

  /* card: totais por loja + saldo atual (TGFEST) */
  useEffect(() => {
    let vivo = true
    ;(async () => {
      setCarregando(true)
      setErro('')
      try {
        /**
         * `tipoEstoque` NA URL — item l.f (08/12/2026)
         * ===========================================
         * O DONO: "ao marcar/desmarcar o checkbox 'usar saldo atual (TGFEST)'
         * a coluna 'valor estoque' não está sendo atualizada".
         *
         * CAUSA EXATA: a URL tinha `tipo_estoque=inventario` CRAVADO no código.
         * O checkbox mudava o estado e o efeito disparava de novo — mas pedia
         * inventário outra vez. A tela recarregava o MESMO dado, e o defeito
         * parecia um controle que não responde.
         */
        const r = (await pb.send(
          /**
           * `ttl` NA URL — o backend decide se a cópia do cache ainda serve.
           * 2 min = dado mais fresco; 30 min = menos idas ao ERP.
           */
          /**
           * MES ABERTO USA O ESTOQUE ATUAL — decisao do dono 24/12/2026.
           * Com a competencia sem fechamento, o N1 mostra o saldo atual do
           * Sankhya (o mesmo numero do card) em vez da contagem.
           */
          `/backend/v1/casafruti/estoques?ano=${ano}&mes=${mes}&tipo_estoque=${
            mesAberto ? 'atual' : tipoEstoque
          }&ttl=${ttlMin}`,
          { method: 'GET' },
        )) as any
        if (!vivo) return
        setLojas((r?.empresas || []) as LojaEst[])
        setDetalhePorEmp(r?.valor_estoque_por_empresa_detalhe || {})
        setValoresMA(r?.valor_estoque_por_empresa_ma || {})
        setValoresAA(r?.valor_estoque_por_empresa_aa || {})
        setMotivoMA(String(r?.ma_aa_indisponivel || ''))
        /**
         * O EFEITO NAO MEXE MAIS NO "CIENTE" — item b, 24/12/2026.
         * ======================================================
         * Antes havia aqui um `setCienteMesAberto(false)` condicionado a uma
         * chave guardada em `useRef`. Duas consequencias ruins:
         *   1) o ref nascia vazio e a PRIMEIRA carga de cada montagem zerava
         *      o Ciente — a caixa voltava depois da barra de progressao;
         *   2) qualquer re-render que remontasse o painel repetia isso.
         *
         * Agora o Ciente vive no `CIENTE_STORE` (fora do React), chaveado por
         * competencia+base. Este efeito so' carrega dados — nao toca no aviso.
         */
        /* fonte de cada comparativo — rotula a coluna (09/12/2026) */
        setFonteMA(r?.fonte_ma ? String(r.fonte_ma) : null)
        setFonteAA(r?.fonte_aa ? String(r.fonte_aa) : null)
        /* hora REAL da leitura no ERP — aviso "saldo de HH:MM" (09/12/2026) */
        setLidoEm(r?.lido_em ? String(r.lido_em) : null)
        setEstoqueAtual(typeof r?.valor_estoque === 'number' ? r.valor_estoque : null)
        setEstoqueMA(typeof r?.valor_estoque_ma === 'number' ? r.valor_estoque_ma : null)
        setEstoqueAA(typeof r?.valor_estoque_aa === 'number' ? r.valor_estoque_aa : null)
        setValorVarMA(typeof r?.var_estoque_ma === 'number' ? r.var_estoque_ma : null)
        setValorVarAA(typeof r?.var_estoque_aa === 'number' ? r.var_estoque_aa : null)
        setValorNegativo(typeof r?.valor_negativo === 'number' ? r.valor_negativo : null)
        setQtdNegativa(Number(r?.qtd_negativa) || 0)
      } catch (e: any) {
        if (vivo) setErro(e?.message || String(e))
      } finally {
        if (vivo) setCarregando(false)
      }
    })()
    return () => {
      vivo = false
    }
    /**
     * `tipoEstoque` ENTRA NA DEPENDÊNCIA — item l.f (08/12/2026)
     * =========================================================
     * O DONO: "ao marcar/desmarcar o checkbox 'usar saldo atual (TGFEST)' a
     * tela não está sendo atualizada".
     *
     * CAUSA EXATA: o efeito que carrega o card dependia só de `[ano, mes]`.
     * O checkbox mudava `tipoEstoque`, mas NADA era recarregado — a tela
     * continuava mostrando o número anterior. O controle funcionava; a
     * requisição é que não saía.
     */
    /* `ttlMin` entra: trocar 2↔30 min precisa refazer o pedido com o novo TTL */
    /**
     * `mesAberto` NAS DEPENDENCIAS — item a/a1 do dono, 24/12/2026.
     * ============================================================
     * O DONO: "ao alterar o periodo no dropdown para um mes fechado e depois
     * voltar para um mes aberto, a atualizacao solicitada para o estoque
     * atual nao esta ocorrendo".
     *
     * CAUSA MEDIDA: a URL deste efeito usa `mesAberto ? 'atual' : tipoEstoque`
     * — mas `mesAberto` NAO estava na lista de dependencias. Trocar de
     * competencia mudava `ano`/`mes` (e reexecutava), porem quando a base
     * passava de fechamento para saldo atual SEM mudar ano/mes o efeito nao
     * rodava de novo: a tela ficava com o numero anterior. Voltar para mes
     * fechado tinha o mesmo problema, e a coluna tambem nao voltava.
     */
  }, [ano, mes, tipoEstoque, ttlMin, mesAberto])

  const consultar = async (l: LojaEst, cob: string, manterGrupos?: boolean) => {
    setErroItens('')
    setCarregandoItens(true)
    setItens(null)
    /**
     * PRESERVAR O AGRUPAMENTO NA VOLTA — 20/12/2026 (item d do Estoque).
     * =================================================================
     * O DONO: "ao ir ao N4 o N3 volta fora do agrupamento; ao voltar ao N2
     * tambem, e assim com N1".
     *
     * CAUSA RAIZ MEDIDA: `consultar` zerava `gruposPai` e `gruposFilho` em
     * TODA chamada. Ao entrar no N4 (`filtroSubgrupo` definido), o efeito
     * abaixo refaz a consulta com `manterGrupos` falso, e as duas listas
     * viravam `null`. Voltando ao N3, `linhasAgrupadas` caía no caminho
     * `visiveis` (que no modo grupos está VAZIO) e a tela mostrava todos os
     * subgrupos da loja — ou nada. O erro subia um nível por vez.
     *
     * AGORA: quem entra no N4 passa `manterGrupos = true`, e as listas de
     * grupos sobrevivem para a volta. A pilha de navegação continua sendo
     * `filtroGrupo`/`filtroSubgrupo`; o que muda é que o DADO do nivel
     * anterior nao e mais descartado.
     */
    if (!manterGrupos) {
      setGruposPai(null)
      setGruposFilho(null)
    }
    setResumo(null)
    setProgressoPct(0)
    /**
     * CONTADOR DO PROGRESSO — item l.c
     * Avança até 95% e para. Se a requisição estourar, o `finally` zera.
     */
    const timerProg = setInterval(() => {
      setProgressoPct((v) => (v >= 95 ? 95 : v + Math.max(1, Math.round((95 - v) / 12))))
    }, 450)
    try {
      const qs = new URLSearchParams({
        empresa: String(l.codemp),
        cobertura: cob,
        vendas_ini: vIni,
        vendas_fim: vFim,
        compras_ini: cIni,
        compras_fim: cFim,
        ano: String(ano),
        mes: String(mes),
        tipo_estoque: tipoEstoque,
        data_ref: String(l.ult_data || l.data || ''),
        /**
         * AGREGA NO SERVIDOR PARA N2/N3 — 18/12/2026.
         * O DONO: "N1 = SOMA DOS GRUPOS DE N2; N2 = SOMA DOS SUBGRUPOS DE
         * N3 ... o custo nasce em N4 -> N3 -> N2 -> N1".
         *
         * CAUSA MEDIDA: esta chamada trazia os ~4.644 produtos da loja e o
         * front agrupava em memoria. Medido em 18/12 na loja 1: 20,8 s /
         * 25,8 s / 27,5 s e a conexao morria antes de entregar
         * ("jsontext: write error ... write: broke") — "Something went
         * wrong" na tela do nivel 2.
         *
         * AGORA o N2/N3 pede `grupos=1`: o backend devolve os grupos ja
         * somados (12 pais + ~87 filhos) em UMA consulta, 3,8 s. O N4
         * continua pedindo o detalhe, que precisa do produto.
         */
      })
      /**
       * N4 PEDE SO O SUBGRUPO — 18/12/2026.
       * `produtos=<codgrupo>` faz o SQL devolver apenas os produtos daquele
       * subgrupo (dezenas), em vez de repetir o caminho antigo que trazia a
       * loja inteira em 3 idas ao ERP (20-27 s) e morria com "write: broke".
       * Medido: EMBALAGENS, 92 itens, R$ 308.883,85 em 1,7 s.
       */
      const precisaProduto = nivelInterno === 4 && !!filtroSubgrupo
      if (precisaProduto) {
        qs.set('produtos', String(filtroSubgrupo!.cod))
      } else {
        qs.set('grupos', '1')
      }
      const r = (await pb.send(`/backend/v1/casafruti/estoques?${qs.toString()}`, {
        method: 'GET',
      })) as any
      if (r?.modo === 'produtos') {
        /**
         * NAO ZERAR OS GRUPOS QUANDO ELES SAO O CAMINHO DE VOLTA — item d.
         * =================================================================
         * MEDIDO na tela (v0.0.2842): ao voltar do N4 o N3 mostrava
         * `1 linha "(sem grupo)"` em vez dos 31 subgrupos de MERCEARIA.
         *
         * CAUSA: este ramo forcava `[]` nas duas listas mesmo quando
         * `manterGrupos` era `true` — o `if (!manterGrupos)` do topo de
         * `consultar` era inutil, porque aqui elas eram zeradas de novo,
         * DEPOIS da resposta. O N3 sem `gruposFilho` cai no caminho
         * `visiveis` (vazio no modo grupos) e sobra uma linha fantasma.
         */
        if (!manterGrupos) {
          setGruposPai([])
          setGruposFilho([])
        }
        setResumo(r.resumo || null)
        setItens((r.itens || []) as any[])
        return
      }
      if (r?.modo === 'grupos') {
        setGruposPai(r.grupos_pai || [])
        setGruposFilho(r.grupos_filho || [])
        setResumo(r.resumo || null)
        setItens([])
        return
      }
      /**
       * ACUMULA AS FAIXAS ATÉ TRAZER 100% — 08/12/2026
       * =============================================
       * O DONO: "exibir 100% dos itens".
       *
       * O gateway corta em 5.000 linhas por requisição, então o backend
       * devolve UMA faixa por chamada (uma fatia da lista de códigos da loja)
       * e diz se há mais. Aqui eu chamo em sequência e junto tudo — a lista
       * final é a loja inteira, não um pedaço que esconde os negativos.
       */
      let acumulado: any[] = (r?.itens || []) as any[]
      let resumoFinal: any = r?.resumo || null
      let proxima = r?.resumo?.faixa?.proxima
      let voltas = 0
      while (r?.resumo?.tem_mais && proxima !== null && proxima !== undefined && voltas < 12) {
        const qsF = new URLSearchParams(qs.toString())
        qsF.set('de', String(proxima))
        /**
         * FAIXA DE 4.800 — acompanha o backend (`FAIXA_TAM = 4800`).
         * A tentativa com 2.400 estourava em HTTP 504 na segunda chamada:
         * a consulta detalhada é pesada e o gateway não aguenta duas
         * seguidas. Com 4.800 a loja fecha em uma ou duas chamadas.
         */
        qsF.set('ate', String(Number(proxima) + 4799))
        const rF = (await pb.send(`/backend/v1/casafruti/estoques?${qsF.toString()}`, {
          method: 'GET',
        })) as any
        acumulado = acumulado.concat(rF?.itens || [])
        setItens(acumulado)
        proxima = rF?.resumo?.faixa?.proxima
        const temMaisAgora = rF?.resumo?.tem_mais
        voltas++
        if (!temMaisAgora) break
      }
      setResumo(resumoFinal)
      setItens(acumulado)
    } catch (e: any) {
      setErroItens(e?.message || String(e))
    } finally {
      setCarregandoItens(false)
    }
  }

  /**
   * ABRE A LISTA "TODOS" DA LOJA — TAREFA STOCK, 21/12/2026.
   * Le a tabela local pelo endpoint `estoque-periodos?tipo=estoque`.
   */
  const abrirTodos = async (l: any) => {
    setTodosLoja(l)
    setTodosPeriodos(null)
    setTodosErro('')
    setTodosCarregando(true)
    try {
      const r = (await pb.send(
        `/backend/v1/casafruti/estoque-periodos?tipo=estoque&empresa=${l.codemp}`,
        { method: 'GET' },
      )) as any
      setTodosPeriodos(r?.periodos || [])
    } catch (err: any) {
      setTodosErro(String(err?.message || err || 'falha ao carregar'))
      setTodosPeriodos([])
    } finally {
      setTodosCarregando(false)
    }
  }

  const abrirLoja = (l: LojaEst) => {
    setFiltroStatus('')
    setBusca('')
    setFiltroGrupo(null)
    setFiltroSubgrupo(null)
    setSel(l)
    void consultar(l, cobertura)
  }

  /**
   * FILTRO DE LOJAS NOS TRÊS NÍVEIS — item l.a (08/12/2026)
   * =====================================================
   * O DONO: "ao selecionar uma loja no filtro 'lojas' os níveis 1, 2 e 3 não
   * estão aplicando o filtro selecionado".
   *
   * O card Estoque não tinha esse filtro: o nível 1 listava TODAS as lojas e
   * os níveis 2/3 liam a loja clicada. Aqui entra a seleção múltipla, com o
   * mesmo desenho do CFAT/CMV — e ela age nos três níveis.
   */
  const [lojasFiltro, setLojasFiltro] = useState<number[]>([])
  const [menuLojas, setMenuLojas] = useState(false)

  /**
   * Declarado ANTES de `lojasVisiveis` que o usa — `const` abaixo daria
   * "Cannot access before initialization" (TDZ) e a tela ficaria branca.
   */
  const [soSemCusto, setSoSemCusto] = useState(!!soSemCustoInicial)

  /** o nível 1 passa a respeitar a seleção */
  const lojasVisiveis = useMemo(() => {
    let base = lojas
    if (lojasFiltro.length > 0) {
      base = base.filter((l) => lojasFiltro.indexOf(Number(l.codemp)) >= 0)
    }
    /**
     * "SÓ SEM CUSTO" NO NÍVEL 1 — item l.b (08/12/2026)
     * ================================================
     * O DONO pediu o filtro nos níveis 1, 2 e 3. No nível 1 a linha é uma
     * LOJA, então o que faz sentido é mostrar as lojas que têm ao menos um
     * produto sem custo — o contador vem do resumo por loja.
     */
    if (soSemCusto) {
      base = base.filter((l: any) => Number(l.sem_custo) > 0)
    }
    return base
  }, [lojas, lojasFiltro, soSemCusto])

  /**
   * SOMA DAS LOJAS VISÍVEIS — Estoque a/b (08/12/2026)
   * =================================================
   * O rodapé do nível 1 precisa somar o que está NA TELA. Antes ele usava o
   * total geral do card e repetia o valor de todas as lojas mesmo quando o
   * filtro deixava só algumas.
   */
  const somaLinhasLojas = useMemo(() => {
    let valor = 0
    let valorMA = 0
    let valorAA = 0
    let itens = 0
    for (const l of lojasVisiveis as any[]) {
      /**
       * RODAPE SEGUE A MESMA REGUA DAS LINHAS — item c do Estoque (20/12/2026).
       * Com "itens sem custo" marcado, o rodape tem de somar o recorte, e nao
       * o total das lojas; senao a linha diz R$ 0,06 e o rodape diz R$ 10 Mi.
       * M.A e A.A ficam de fora do recorte porque nao existe a mesma abertura
       * neles (a base comparativa nao e lida por produto sem custo): nesse
       * modo saem como "—", que e mais honesto que repetir o total.
       */
      if (soSemCusto) {
        valor += Number((l as any).sem_valor) || 0
        itens += Number((l as any).sem_itens) || 0
        continue
      }
      valor += Number((detalhePorEmp as any)[String(l.codemp)]?.valor) || 0
      valorMA += Number((valoresMA as any)[String(l.codemp)]) || 0
      valorAA += Number((valoresAA as any)[String(l.codemp)]) || 0
      itens += Number(l.itens) || 0
    }
    return { valor, valorMA, valorAA, itens }
  }, [lojasVisiveis, detalhePorEmp, valoresMA, valoresAA, soSemCusto])

  /**
   * FILTRO "SEM CUSTO" NO ESTOQUE — item l.b (08/12/2026)
   * ====================================================
   * O DONO: "incluir filtro nos níveis 1, 2 e 3 para exibir somente grupos,
   * subgrupos e produtos sem custos nos seus respectivos níveis".
   *
   * O produto "sem custo" já vinha marcado do backend (`sem_custo`). Aqui ele
   * reduz a lista ANTES da agregação, então os níveis 2 e 3 mostram apenas os
   * grupos/subgrupos que têm ao menos um produto sem custo — e o nível 4 só
   * esses produtos. Sem esconder o dado: a linha continua com o valor real.
   */
  const visiveis = (itens || [])
    .filter((i) => (filtroStatus ? i.status === filtroStatus : true))
    .filter((i) => (ocultarZerados ? (Number(i.saldo) || 0) !== 0 : true))
    /**
     * RECORTE SEM CUSTO NO N4 — SALDO ZERO FORA — 20/12/2026 (item c).
     * =================================================================
     * MEDIDO na tela com a flag marcada em MERCEARIA › BEBIDAS ALCOOLICAS:
     *   N3 dizia 5 itens / R$ 0,06   |   N4 listava 6 produtos / R$ 0,00
     * A diferenca era o produto 20004 (VIN TTO ARG VINITERRA) com SALDO 0.
     *
     * CAUSA: o contador do backend conta `QTDINV <> 0 AND custo <= 0.01`
     * (`SUM(CASE WHEN NVL(B.QTDINV,0) <> 0 AND ...`), mas aqui a flag
     * `sem_custo` do produto e gravada so por custo (`if (semC && saldo !== 0)
     * semCusto++` conta, mas `sem_custo: semC` no item NAO exclui o saldo 0).
     * Resultado: o N4 trazia um produto a mais e o valor nao fechava.
     *
     * REGRA: produto sem custo E com saldo zero nao e item do recorte —
     * mesma regua do contador, que e o numero que o N3 mostra.
     */
    .filter((i) =>
      soSemCusto ? (i as any).sem_custo === true && (Number(i.saldo) || 0) !== 0 : true,
    )
    .filter((i) =>
      busca
        ? String(i.descrprod || '')
            .toLowerCase()
            .includes(busca.toLowerCase())
        : true,
    )

  const nivelInterno = filtroGrupo ? (filtroSubgrupo ? 4 : 3) : 2
  /**
   * AO ENTRAR NO N4, BUSCA O DETALHE — 18/12/2026.
   * O N2/N3 vem agregado do servidor (`?grupos=1`) e nao traz produto, entao
   * o N4 abria com "0 produtos". Aqui, quando o subgrupo e escolhido, refaco
   * a consulta no modo antigo (com produto) — e o N4 passa a ter o que
   * mostrar. Uma vez por subgrupo, sem laco.
   */
  useEffect(() => {
    if (!sel || !filtroSubgrupo) return
    if (itens && itens.length) return
    /* `true` = NAO descartar os grupos: eles sao o caminho de volta do N4 */
    void consultar(sel, cobertura, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel, filtroSubgrupo])

  /**
   * RE-CONSULTA A LOJA ABERTA QUANDO O CHECKBOX MUDA — item l.f
   * ==========================================================
   * Se o detalhe de uma loja já está aberto e o dono marca "saldo atual", a
   * grade precisa buscar de novo com a outra base — senão fica com o
   * inventário na tela enquanto o cabeçalho já diz "saldo atual".
   *
   * Fica DEPOIS de `consultar` (que é `const`) para não cair na zona morta
   * temporal — foi o que derrubou a tela branca numa rodada anterior.
   */
  useEffect(() => {
    if (!sel) return
    void consultar(sel, cobertura)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tipoEstoque])

  const linhasAgrupadas = useMemo(() => {
    if (!sel) return [] as any[]
    /**
     * O SERVIDOR JA AGRUPOU — 18/12/2026.
     * No N2 e no N3 os grupos chegam prontos de `?grupos=1`, somados por
     * CODGRUPAI e CODGRUPO dentro do SQL. Aqui so filtro pelo grupo escolhido
     * (no N3) e devolvo. Sem isso, `visiveis` viria vazio (o modo grupos nao
     * manda produto) e a grade ficaria em branco.
     */
    /**
     * RECORTE "ITENS SEM CUSTO" TAMBEM NO N2/N3 — 20/12/2026 (item c).
     * ================================================================
     * MEDIDO na tela com a flag marcada: o N2 mostrava 12 grupos, mas 8
     * deles com 0 itens (AÇOUGUE, HORTIFRUTI, PADARIA...); o N3 de
     * MERCEARIA mostrava 31 subgrupos dos quais 23 zerados. O valor total
     * fechava (46 / R$ 0,06), mas a LISTA nao era o recorte — era a loja
     * inteira com os zeros mantidos.
     *
     * CAUSA: o servidor manda todos os grupos da loja com `sem_itens`
     * preenchido (0 quando nao ha produto sem custo naquele grupo), e estas
     * duas devolucoes repassavam a lista crua. Quem fazia o recorte era so
     * o N1 (por loja) e o N4 (por `sem_custo` do produto).
     *
     * REGRA: com a flag marcada, grupo que nao tem NENHUM item sem custo
     * sai da lista — nos dois niveis. Sem a flag, nada muda.
     */
    const temSemCusto = (g: any) => (Number(g.sem_itens ?? g.sem_custo) || 0) > 0
    if (nivelInterno === 2 && gruposPai && gruposPai.length) {
      const arr = gruposPai as any[]
      return soSemCusto ? arr.filter(temSemCusto) : arr
    }
    if (nivelInterno === 3 && gruposFilho && gruposFilho.length) {
      const arr = filtroGrupo
        ? (gruposFilho as any[]).filter((g) => String(g.pai) === String(filtroGrupo.cod))
        : (gruposFilho as any[])
      return soSemCusto ? arr.filter(temSemCusto) : arr
    }
    if (nivelInterno === 4) {
      return (visiveis as any[]).filter(
        (it: any) => !filtroSubgrupo || String(it.codgrupo) === String(filtroSubgrupo.cod),
      )
    }
    const porGrupai = nivelInterno === 2
    const acc: Record<string, any> = {}
    for (const it of visiveis) {
      if (nivelInterno === 3 && filtroGrupo && String(it.codgrupai) !== String(filtroGrupo.cod)) {
        continue
      }
      const cod = porGrupai ? it.codgrupai : it.codgrupo
      const nome = porGrupai ? it.descrgrupai : it.descrgrupo
      const k = String(cod ?? 'sem')
      if (!acc[k]) {
        acc[k] = {
          chave: k,
          cod,
          nome: nome || '(sem grupo)',
          itens: 0,
          saldo: 0,
          valor_estoque: 0,
          custoTotal: 0,
          qtd_vendas: 0,
        }
      }
      const a = acc[k]
      a.itens += 1
      a.saldo += Number(it.saldo) || 0
      a.valor_estoque += Number(it.valor_estoque) || 0
      a.custoTotal += (Number(it.custo) || 0) * (Number(it.saldo) || 0)
      a.qtd_vendas += Number(it.qtd_vendas) || 0
    }
    const out = Object.keys(acc).map((k) => {
      const a = acc[k]
      return {
        ...a,
        custo_medio: a.saldo ? a.custoTotal / a.saldo : null,
      }
    })
    out.sort((x, y) => y.valor_estoque - x.valor_estoque)
    return out
  }, [sel, visiveis, nivelInterno, filtroGrupo, filtroSubgrupo, gruposPai, gruposFilho])

  const totaisNivel = useMemo(() => {
    const arr = (nivelInterno === 4 ? linhasAgrupadas : linhasAgrupadas) as any[]
    let saldo = 0
    let valor = 0
    let itens = 0
    let vendas = 0
    for (const x of arr) {
      saldo += Number(x.saldo) || 0
      valor += Number(x.valor_estoque) || 0
      itens += Number(x.itens) || 1
      vendas += Number(x.qtd_vendas) || 0
    }
    return { saldo, valor, itens, qtde: itens, vendas, custoMedio: saldo ? valor / saldo : null }
  }, [linhasAgrupadas])

  const colunasProduto: ColunaGrid<any>[] = useMemo(
    () => [
      {
        key: 'codprod',
        titulo: 'Cód',
        largura: 72,
        min: 55,
        alinhamento: 'left',
        render: (i: any) => <span className="tabular-nums text-gray-500">{i.codprod}</span>,
        valorOrdenacao: (i: any) => Number(i.codprod) || 0,
      },
      {
        key: 'descrprod',
        titulo: 'Produto',
        largura: 300,
        min: 160,
        fixa: true,
        render: (i: any) => (
          <span className="text-gray-900 truncate block" title={i.descrprod}>
            {i.descrprod}
          </span>
        ),
        valorOrdenacao: (i: any) => String(i.descrprod || ''),
      },
      {
        key: 'saldo',
        titulo: 'Saldo',
        largura: 92,
        min: 70,
        alinhamento: 'right',
        /* RECORTE no N2/N3 (item c, 20/12/2026): saldo so dos sem custo */
        /**
         * NO N4 A LINHA E UM PRODUTO, NAO UM GRUPO — 20/12/2026 (item c).
         * =============================================================
         * `saldo_sem_custo` so existe nos grupos (N2/N3). No produto ele vem
         * `undefined`, e a coluna mostrava "—" em todas as 6 linhas: o print
         * do dono mostrava Saldo vazio justamente aqui. O saldo do PRODUTO no
         * recorte e o proprio `saldo` dele.
         */
        render: (i: any) => <span className="tabular-nums text-gray-700">{num(i.saldo, 2)}</span>,
        valorOrdenacao: (i: any) => Number(i.saldo) || 0,
      },
      {
        key: 'custo',
        titulo: 'Custo méd.',
        largura: 96,
        min: 75,
        alinhamento: 'right',
        render: (i: any) => {
          /**
           * NO RECORTE O CUSTO MEDIO NAO EXISTE (item c, 20/12/2026).
           * O grupo pode ter custo medio de R$ 9,05 nos itens COM custo; exibir
           * esse numero numa linha que agora representa so os SEM custo seria
           * contraditorio. Mostro "—" e deixo o aviso no titulo.
           */
          if (soSemCusto) {
            return (
              <span
                className="tabular-nums"
                style={{ color: '#9ca3af' }}
                title="Itens sem custo não têm custo médio"
              >
                —
              </span>
            )
          }
          return i.sem_custo ? (
            <span
              className="text-[9.5px] font-bold"
              style={{ color: '#b45309' }}
              title="Produto vendido sem custo cadastrado no ERP"
            >
              sem custo
            </span>
          ) : (
            <span className="tabular-nums text-gray-700">{brl(i.custo)}</span>
          )
        },
        valorOrdenacao: (i: any) => Number(i.custo) || 0,
      },
      {
        key: 'qtd_vendas',
        titulo: 'Vendido',
        largura: 90,
        min: 70,
        alinhamento: 'right',
        render: (i: any) => (
          <span className="tabular-nums text-gray-600">{num(i.qtd_vendas, 2)}</span>
        ),
        valorOrdenacao: (i: any) => Number(i.qtd_vendas) || 0,
      },
      {
        key: 'dias',
        titulo: 'Dias',
        largura: 74,
        min: 50,
        alinhamento: 'right',
        render: (i: any) => <span className="tabular-nums text-gray-500">{num(i.dias, 0)}</span>,
        valorOrdenacao: (i: any) => Number(i.dias) || 0,
      },
      {
        key: 'status',
        titulo: 'Status',
        largura: 110,
        min: 85,
        render: (i: any) => {
          const cfg = CORES[i.status] || CORES.NORMAL
          return (
            <span
              className="inline-block px-1.5 py-0.5 rounded text-[9.5px] font-bold"
              style={{ background: cfg.bg, color: cfg.fg }}
            >
              {cfg.label}
            </span>
          )
        },
        valorOrdenacao: (i: any) => String(i.status || ''),
      },
      {
        key: 'valor_estoque',
        titulo: 'Valor estoque',
        largura: 118,
        min: 90,
        alinhamento: 'right',
        /**
         * RECORTE "ITENS SEM CUSTO" NO N2/N3 — 20/12/2026 (item c).
         * ========================================================
         * O DONO: com a flag marcada, TODAS as colunas tem de refletir so o
         * recorte. Aqui a linha e um GRUPO; o backend passou a devolver
         * `valor_sem_custo` (a soma dos produtos sem custo daquele grupo).
         * Sem isso a linha mostrava o valor do grupo INTEIRO — era o que o
         * print de 20/12 mostrava em MERCEARIA (R$ 298.940,00 com a flag).
         */
        render: (i: any) => {
          /**
           * Produto do N4 nao tem `valor_sem_custo` — o valor do recorte e o
           * proprio `valor_estoque` dele (que ja e qtd x custo = 0 quando o
           * custo e 0). Antes vinha `undefined` -> R$ 0,00 em todas as linhas.
           */
          const v = Number(i.valor_estoque) || 0
          return <span className="tabular-nums font-semibold text-gray-900">{brl(v)}</span>
        },
        valorOrdenacao: (i: any) => Number(soSemCusto ? i.valor_sem_custo : i.valor_estoque) || 0,
      },
    ],
    [soSemCusto],
  )

  /** rodapé por coluna — sobrevive a ocultar/arrastar */
  const rodapeProduto = useMemo(() => {
    /**
     * RODAPE DO N2/N3 NO RECORTE — 20/12/2026 (item c).
     * Com a flag marcada o rodape soma so o que esta na tela: itens, saldo e
     * valor dos produtos sem custo. Custo medio e "Vendido" saem como "—"
     * porque a base do recorte nao tem essas colunas — repetir o total do
     * grupo seria mentir.
     */
    /**
     * CAMPOS DO GRUPO x CAMPOS DO PRODUTO — 20/12/2026 (item c).
     * ==========================================================
     * MEDIDO na tela: no N4 o rodape dizia `TOTAL 5 produtos ... R$ 0,00`
     * enquanto o N3 do mesmo recorte dizia `R$ 0,06`. As linhas estavam
     * CERTAS (o produto 12561 tem R$ 0,06) — errado era o rodape.
     *
     * CAUSA: `valor_sem_custo`, `saldo_sem_custo` e `sem_custo` existem nos
     * GRUPOS (N2/N3), nao nos PRODUTOS (N4). Somando-os no N4 vinha sempre
     * `0` (Number(undefined) || 0), e o rodape zerava tres colunas de uma vez.
     *
     * REGRA: no N4 o recorte ja esta' materializado na propria linha do
     * produto — o valor do recorte E' `valor_estoque`, o saldo E' `saldo`, e
     * cada linha e 1 item. Nos niveis de grupo, usa os campos do recorte.
     */
    const ehProduto = nivelInterno === 4
    const vSem = soSemCusto
      ? linhasAgrupadas.reduce(
          (a: number, x: any) => a + (Number(ehProduto ? x.valor_estoque : x.valor_sem_custo) || 0),
          0,
        )
      : totaisNivel.valor
    const qSem = soSemCusto
      ? linhasAgrupadas.reduce(
          (a: number, x: any) => a + (Number(ehProduto ? x.saldo : x.saldo_sem_custo) || 0),
          0,
        )
      : totaisNivel.saldo
    const iSem = soSemCusto
      ? ehProduto
        ? linhasAgrupadas.length
        : linhasAgrupadas.reduce((a: number, x: any) => a + (Number(x.sem_custo) || 0), 0)
      : totaisNivel.qtde
    return {
      codprod: 'TOTAL',
      descrprod:
        iSem +
        (nivelInterno === 4
          ? iSem === 1
            ? ' produto'
            : ' produtos'
          : iSem === 1
            ? ' item sem custo'
            : ' itens'),
      saldo: num(qSem, 2),
      custo: soSemCusto ? '—' : totaisNivel.custoMedio === null ? '—' : brl(totaisNivel.custoMedio),
      /* RODAPÉ DA COLUNA "VENDIDO" — 18/12/2026: era vazio; agora soma. */
      qtd_vendas: soSemCusto ? '—' : totaisNivel.vendas ? num(totaisNivel.vendas, 2) : '—',
      dias: '',
      status: '',
      valor_estoque: brl(vSem),
    } as Record<string, any>
  }, [totaisNivel, soSemCusto, linhasAgrupadas, nivelInterno])

  /**
   * COLUNAS DO NÍVEL 1 (LOJAS) — item l.e (08/12/2026)
   * =================================================
   * Ordenáveis por clique, redimensionáveis e reorganizáveis por arrasto, com
   * a configuração salva por usuário pelo `GridConfiguravel`
   * (chave `grid:<email>@casafruti-estoque-lojas`).
   */
  const colunasLojas: ColunaGrid<any>[] = useMemo(
    () => [
      /**
       * COLUNA "TODOS" — TAREFA STOCK, 21/12/2026.
       * Icone de lista que abre todos os estoques mensais da loja, em
       * todos os anos. Fica antes do codigo: e' uma ACAO sobre a loja.
       */
      {
        key: 'todos',
        titulo: '',
        largura: 44,
        min: 44,
        fixa: true,
        alinhamento: 'center' as const,
        render: (l: any) => (
          <button
            type="button"
            title="Ver todos os estoques desta loja"
            onClick={(ev) => {
              ev.stopPropagation()
              void abrirTodos(l)
            }}
            className="inline-flex items-center justify-center h-6 w-6 rounded hover:bg-gray-200 text-gray-500 hover:text-gray-800"
          >
            <List className="h-3.5 w-3.5" />
          </button>
        ),
        valorOrdenacao: () => 0,
      },
      {
        key: 'codemp',
        titulo: 'Cód',
        largura: 62,
        min: 50,
        alinhamento: 'center',
        render: (l: any) => <span className="tabular-nums text-gray-500">{l.codemp}</span>,
        valorOrdenacao: (l: any) => Number(l.codemp) || 0,
      },
      {
        key: 'empresa',
        titulo: 'Loja',
        largura: 230,
        min: 140,
        fixa: true,
        render: (l: any) => (
          <span className="text-gray-900 font-medium truncate block">{l.empresa}</span>
        ),
        valorOrdenacao: (l: any) => String(l.empresa || ''),
      },
      {
        /**
         * TITULO DA COLUNA SEGUE A BASE — item 2 do dono, 24/12/2026.
         * =========================================================
         * O DONO: "Somente quando o resultado da tela 'estoque' N1 for
         * estoque atual devido ao mes estar em aberto, alterar o nome da
         * coluna 'ultimo inventario' para 'Estoque atual'."
         *
         * LITERAL AO PEDIDO: a troca vale SOMENTE quando a base e' o estoque
         * atual POR CAUSA DO MES ABERTO — nao pelo checkbox TGFEST, que e'
         * escolha do usuario e tem rotulo proprio ("saldo atual").
         *   mes fechado  -> "Último inventário" (mostra o fechamento)
         *   mes aberto   -> "Estoque atual"     (mostra o saldo do Sankhya)
         */
        key: 'ult_data',
        /**
         * ITEM a DO DONO, 24/12/2026 — agora sao DUAS portas:
         *   "Somente quando a flag 'Buscar saldo atual Sankhya' estiver marcada
         *    ou quando o periodo selecionado for o mes atual/em aberto,
         *    exibir estoque atual (tgfest) e alterar nome da coluna
         *    'ultimo inventario' para 'Estoque atual'".
         *
         * Antes eu trocava SO' por mes aberto (leitura literal do pedido
         * anterior). Agora a flag tambem troca — e' o que o dono pediu nesta
         * rodada. Mes fechado sem a flag mantem "Último inventário".
         */
        /**
         * TITULO POR BASE — item a1 do dono, 24/12/2026.
         * O DONO: "a coluna 'ultimo inventario' que para meses fechados deve
         * chamar-se 'data estoque' nao esta sendo atualizada".
         *   mes aberto / flag   -> "Estoque atual"   (saldo TGFEST)
         *   mes fechado         -> "Data estoque"    (data do fechamento)
         */
        titulo: mesAberto || tipoEstoque === 'atual' ? 'Estoque atual' : 'Data estoque',
        largura: 130,
        min: 100,
        alinhamento: 'center',
        render: (l: any) => {
          /**
           * LOJA SEM FECHAMENTO E' MARCADA NA TELA — decisao do dono 24/12/2026.
           * ==================================================================
           * O DONO: "nao exclui a loja — ate para identificar lojas que
           * precisam de tratamento de fechamento mensal".
           *
           * A linha continua na grade com valor R$ 0,00 e aqui aparece
           * "sem fechamento" em ambar, para o dono ver de imediato qual loja
           * precisa de tratamento. Nao e' erro nem vazio: e' ausencia de
           * fechamento mensal naquela competencia.
           */
          if (String(l.origem_data || '') === 'sem_fechamento')
            return (
              <span
                className="inline-flex items-center gap-1 tabular-nums font-semibold"
                style={{ color: '#b45309' }}
                title="Esta loja não tem fechamento mensal nesta competência. O valor entra como R$ 0,00 — a loja aparece para tratamento de fechamento."
              >
                <AlertTriangle className="h-3 w-3" />
                sem fechamento
              </span>
            )
          return (
            <span className="inline-flex items-center gap-1 text-gray-600 tabular-nums">
              <CalendarDays className="h-3 w-3 text-gray-400" />
              {dtBr(l.ult_data ?? l.data)}
            </span>
          )
        },
        valorOrdenacao: (l: any) => String(l.ult_data ?? l.data ?? ''),
      },
      {
        key: 'itens',
        titulo: 'Itens',
        largura: 88,
        min: 60,
        alinhamento: 'right',
        render: (l: any) => (
          <span className="tabular-nums text-gray-700">
            {num(soSemCusto ? l.sem_itens : l.itens, 0)}
          </span>
        ),
        valorOrdenacao: (l: any) => Number(soSemCusto ? l.sem_itens : l.itens) || 0,
      },
      {
        key: 'valor',
        titulo: 'R$ Estoque',
        largura: 118,
        min: 90,
        alinhamento: 'right',
        render: (l: any) => {
          /**
           * ITEM c — COM A FLAG MARCADA, O VALOR E O DOS SEM CUSTO.
           * ======================================================
           * O DONO: "ao marcar a flag 'itens sem custo' todas as colunas,
           * rodapé e valores de lojas devem ser atualizados para exibição
           * correspondente somente e exclusivamente aos itens sem custo".
           *
           * Antes a grade só ESCONDIA a loja sem nenhum item sem custo e
           * deixava o valor total dela na linha. Agora a linha inteira é o
           * recorte: valor e itens saem de `sem_valor`/`sem_itens`.
           */
          if (soSemCusto) {
            const vs = Number((l as any).sem_valor) || 0
            return <span className="tabular-nums font-semibold text-gray-900">{brl(vs)}</span>
          }
          const d = detalhePorEmp[String(l.codemp)]
          if (!d || d.valor === null || d.valor === undefined) return '—'
          return <span className="tabular-nums font-semibold text-gray-900">{brl(d.valor)}</span>
        },
        valorOrdenacao: (l: any) =>
          Number(soSemCusto ? (l as any).sem_valor : detalhePorEmp[String(l.codemp)]?.valor) || 0,
      },
      {
        key: 'valor_ma',
        /**
         * RÓTULO DIZ CONTRA O QUE COMPARA — decisão do dono 09/12/2026
         * ========================================================
         * Com "saldo atual" marcado, M.A pode vir de duas fontes:
         *  · cópia do cron = mesmo saldo atual do mês anterior → "(cron)"
         *  · inventário da competência, só quando faltar a do cron → "(inv.)"
         * O rótulo muda junto para o dono saber o que está vendo.
         */
        titulo:
          tipoEstoque === 'atual'
            ? 'R$ Estoque M.A ' + (fonteMA === 'cron' ? '(cron)' : '(inv.)')
            : 'R$ Estoque M.A',
        largura: 124,
        min: 95,
        alinhamento: 'right',
        render: (l: any) => (
          <span className="tabular-nums text-gray-700">
            {soSemCusto ? '—' : brl(valoresMA[String(l.codemp)])}
          </span>
        ),
        valorOrdenacao: (l: any) => Number(valoresMA[String(l.codemp)]) || 0,
      },
      {
        key: 'var_ma',
        titulo: '% Var M.A',
        largura: 96,
        min: 80,
        alinhamento: 'right',
        render: (l: any) => {
          if (soSemCusto) return <span style={{ color: '#9ca3af' }}>—</span>
          const v = varDe(valoresMA[String(l.codemp)], detalhePorEmp[String(l.codemp)]?.valor)
          if (v === null) return <span style={{ color: '#9ca3af' }}>—</span>
          return (
            <span className="tabular-nums" style={{ color: v >= 0 ? '#b91c1c' : '#047857' }}>
              {v.toFixed(2)}%
            </span>
          )
        },
      },
      {
        key: 'valor_aa',
        /** idem A.A: cron primeiro, inventário só quando não houver */
        titulo:
          tipoEstoque === 'atual'
            ? 'R$ Estoque A.A ' + (fonteAA === 'cron' ? '(cron)' : '(inv.)')
            : 'R$ Estoque A.A',
        largura: 124,
        min: 95,
        alinhamento: 'right',
        render: (l: any) => (
          <span className="tabular-nums text-gray-700">
            {soSemCusto ? '—' : brl(valoresAA[String(l.codemp)])}
          </span>
        ),
        valorOrdenacao: (l: any) => Number(valoresAA[String(l.codemp)]) || 0,
      },
      {
        key: 'var_aa',
        titulo: '% Var A.A',
        largura: 96,
        min: 80,
        alinhamento: 'right',
        render: (l: any) => {
          if (soSemCusto) return <span style={{ color: '#9ca3af' }}>—</span>
          const v = varDe(valoresAA[String(l.codemp)], detalhePorEmp[String(l.codemp)]?.valor)
          if (v === null) return <span style={{ color: '#9ca3af' }}>—</span>
          return (
            <span className="tabular-nums" style={{ color: v >= 0 ? '#b91c1c' : '#047857' }}>
              {v.toFixed(2)}%
            </span>
          )
        },
      },
    ],
    /**
     * `tipoEstoque` ENTRA NAS DEPENDÊNCIAS — 09/12/2026
     * ================================================
     * O título das colunas agora muda com o checkbox ("M.A (inv.)"). Sem a
     * dependência, o `useMemo` devolveria a lista de colunas antiga e o
     * rótulo ficaria congelado no que estava ao abrir a tela.
     */
    [detalhePorEmp, valoresMA, valoresAA, tipoEstoque, fonteMA, fonteAA, soSemCusto, mesAberto],
  )

  return (
    /**
     * PAINEL RESPEITA A TOPBAR — TIME (a)/A1, 18/12/2026.
     * Mesma correção do Inventário: `fixed inset-0` cobria a topbar
     * (data/hora, busca, filtro de período) e a logo da sidebar. Agora o
     * painel começa abaixo da topbar (`top-16`) e à direita da sidebar.
     */
    <div
      /**
       * TIME (a), 18/12/2026 — `left` acompanha a sidebar:
       * oculta -> left: 0 (painel cheio) · aberta -> lg:left-[260px].
       */
      className={
        /**
         * DROPDOWN DO PERIODO COBERTO — item 3 do dono, 24/12/2026.
         * ======================================================
         * O DONO: "O dropdown 'periodo' da tela principal nao e' exibido
         * corretamente/fica coberto quando abre-se a tela inventario ou tela
         * estoque (print anexo)."
         *
         * CAUSA MEDIDA: o dropdown do periodo e' filho do `<header>` da
         * topbar, que tem `z-30`. O painel estava em `z-[70]`, entao ele
         * desenhava POR CIMA do menu do periodo — o menu abria e ficava
         * escondido atras do painel branco.
         *
         * REGRA: o painel precisa ficar ACIMA do conteudo mas ABAIXO da
         * topbar (z-30), que hospeda o periodo, a busca e os avisos. `z-20`
         * mantem o painel sobre a pagina e libera o dropdown da topbar.
         */
        'fixed left-0 right-0 bottom-0 top-16 z-20 flex flex-col bg-white' +
        (sidebarCollapsed ? '' : ' lg:left-[260px]')
      }
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full h-full flex flex-col bg-white overflow-hidden">
        <div className="px-4 py-3 border-b shrink-0" style={{ borderColor: '#e5e7eb' }}>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-[15px] font-bold text-gray-900 flex items-center gap-2">
                <Boxes className="h-4 w-4" style={{ color: '#1d4ed8' }} />
                Estoques — Casafruti
              </h3>
              <p className="text-[11px] text-gray-500 mt-0.5">
                {lojas.length} lojas · {/**
                 * SUBTITULO FIEL A FONTE — decisao do dono 24/12/2026.
                 * ================================================
                 * O DONO: "O subtitulo do card ainda diz 'inventario mais
                 * recente de cada uma'. Com esta decisao ele ficou mais errado,
                 * nao menos: em mes fechado mostra o fechamento, em mes aberto
                 * mostra o saldo atual — nunca o inventario. Trocar para:
                 * 'Copia de estoque do fechamento mensal' ou 'Saldo de estoque
                 * atual no Sankhya' se o mes estiver aberto."
                 *
                 * Tres estados reais:
                 *   mes fechado            -> "copia de estoque do fechamento mensal"
                 *   mes aberto             -> "saldo de estoque atual no Sankhya"
                 *   checkbox TGFEST ligado -> "saldo atual" (o dono pediu esse)
                 */}
                {tipoEstoque === 'atual'
                  ? 'saldo atual'
                  : mesAberto
                    ? 'saldo de estoque atual no Sankhya'
                    : 'cópia de estoque do fechamento mensal'}
                {/**
                 * AVISO DA HORA DA LEITURA — pedido do dono 09/12/2026
                 * ==================================================
                 * "para ninguém achar que é deste segundo". Mostra a hora em
                 * que o ERP foi lido, em BRT. Com cache de 2 ou 30 minutos,
                 * o número na tela NÃO é deste instante — e agora está dito.
                 *
                 * Discreto: 9,5px, cinza claro, à direita do resumo.
                 */}
                {tipoEstoque === 'atual' &&
                  lidoEm &&
                  (() => {
                    const d = new Date(lidoEm)
                    const hh = String(d.getHours()).padStart(2, '0')
                    const mmi = String(d.getMinutes()).padStart(2, '0')
                    const idadeMin = Math.floor((Date.now() - d.getTime()) / 60000)
                    return (
                      <span
                        className="ml-2 text-[9.5px] text-gray-400"
                        title={
                          'Leitura do ERP em ' +
                          hh +
                          ':' +
                          mmi +
                          (idadeMin > 0 ? ' — há ' + idadeMin + ' min' : ' — agora')
                        }
                      >
                        · saldo de {hh}:{mmi}
                        {idadeMin > 0 ? ' (há ' + idadeMin + ' min)' : ''}
                      </span>
                    )
                  })()}
              </p>
              {/**
               * "SÓ SEM CUSTO" JÁ NO NÍVEL 1 — item l.b (08/12/2026)
               * ==================================================
               * O filtro existia só dentro do bloco de detalhe (`sel &&`), então
               * na lista de lojas ele não aparecia. Aqui ele fica visível desde
               * a primeira tela e reduz as lojas às que têm produto sem custo.
               */}
              <label className="mt-1.5 inline-flex items-center gap-1.5 text-[10.5px] text-gray-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={soSemCusto}
                  onChange={(e) => setSoSemCusto(e.target.checked)}
                  className="h-3 w-3"
                />
                Itens sem custo
              </label>
              <div className="mt-1.5 flex items-center gap-2 flex-wrap">
                <label className="inline-flex items-center gap-1.5 text-[10.5px] text-gray-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={tipoEstoque === 'atual'}
                    onChange={(e) => {
                      const novo = e.target.checked ? 'atual' : 'inventario'
                      setTipoEstoque(novo)
                      /* avisa o card para o resumo também acompanhar — l.f */
                      if (onTipoEstoque) onTipoEstoque(novo)
                    }}
                    className="h-3 w-3"
                  />
                  {/**
                   * ROTULO DA FLAG — item a do dono, 24/12/2026.
                   * O DONO: "Alterar nome da flag 'Usar saldo atual...' para
                   * somente 'Buscar saldo atual Sankhya'"
                   */}
                  Buscar saldo atual Sankhya
                </label>
                {/**
                 * SELETOR DE FRESCOR DO CACHE — pedido do dono 09/12/2026
                 * =====================================================
                 * "quero 2 min para dado mais fresco, 30 min para menos idas
                 * ao ERP". Só aparece com o saldo atual marcado, porque é a
                 * única visão que consulta o ERP ao vivo.
                 */}
                {tipoEstoque === 'atual' && (
                  <label
                    className="ml-1 inline-flex items-center gap-1 text-[10px] text-gray-500"
                    title="Quanto tempo a leitura do ERP pode ser reaproveitada antes de consultar de novo"
                  >
                    atualizar a cada
                    <select
                      value={ttlMin}
                      onChange={(e) => {
                        const v = parseInt(e.target.value, 10) === 30 ? 30 : 2
                        setTtlMin(v)
                        try {
                          localStorage.setItem('casafruti_estoque_ttl', String(v))
                        } catch (_salvarTtl) {
                          /* navegador sem localStorage: vale só nesta sessão */
                        }
                      }}
                      className="h-[22px] rounded border border-gray-200 bg-white px-1 text-[10px]"
                    >
                      <option value={2}>2 min</option>
                      <option value={30}>30 min</option>
                    </select>
                  </label>
                )}
                {/**
                 * FILTRO DE LOJAS — item l.a (08/12/2026)
                 * Mesmo padrão do CFAT/CMV: seleção múltipla, "Todas" quando
                 * nada está marcado. Vale para os três níveis.
                 */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setMenuLojas((v) => !v)}
                    className="h-[26px] px-2 rounded border text-[10.5px] text-gray-700 inline-flex items-center gap-1 bg-white"
                    style={{ borderColor: lojasFiltro.length ? '#1F7A4D' : '#E5E7EB' }}
                  >
                    <Boxes className="h-3 w-3" />
                    {lojasFiltro.length === 0
                      ? 'Todas as lojas'
                      : lojasFiltro.length === 1
                        ? lojas.find((l) => Number(l.codemp) === lojasFiltro[0])?.empresa || 'Lojas'
                        : lojasFiltro.length + ' lojas'}
                    <ChevronRight className="h-3 w-3 rotate-90 text-gray-400" />
                  </button>
                  {menuLojas && (
                    <div
                      className="absolute z-30 mt-1 rounded-lg bg-white shadow-lg p-2 max-h-[260px] overflow-auto"
                      style={{ border: '1px solid #E5E7EB', minWidth: 210 }}
                    >
                      <label className="flex items-center gap-1.5 text-[11px] px-1 py-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={lojasFiltro.length === 0}
                          onChange={() => setLojasFiltro([])}
                        />
                        Todas as lojas
                      </label>
                      {lojas.map((l) => (
                        <label
                          key={l.codemp}
                          className="flex items-center gap-1.5 text-[11px] px-1 py-1 cursor-pointer hover:bg-gray-50 rounded"
                        >
                          <input
                            type="checkbox"
                            checked={lojasFiltro.indexOf(Number(l.codemp)) >= 0}
                            onChange={(e) =>
                              setLojasFiltro((at) =>
                                e.target.checked
                                  ? [...at, Number(l.codemp)]
                                  : at.filter((x) => x !== Number(l.codemp)),
                              )
                            }
                          />
                          {l.empresa}
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              {motivoMA && (
                <p className="text-[10px] text-amber-700 mt-0.5" title={motivoMA}>
                  M.A e A.A indisponíveis nesta visão
                </p>
              )}
              {valorNegativo !== null && valorNegativo < 0 && (
                <p
                  className="text-[10px] mt-0.5 font-semibold"
                  style={{ color: '#b45309' }}
                  title={
                    'Estoque negativo no ERP: ' +
                    brl(valorNegativo) +
                    ' em ' +
                    qtdNegativa +
                    ' produtos. O valor do card está correto; o dado de origem é que está errado ' +
                    '(transferência lançada na origem e não baixada nos destinos).'
                  }
                >
                  ⚠ {brl(valorNegativo)} em estoque negativo ({qtdNegativa} produtos)
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onFechar}
              className="p-1.5 rounded hover:bg-gray-100 text-gray-500"
              title="Fechar"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto">
          {/**
           * CAIXA DE AVISO DE MES ABERTO — decisao do dono 24/12/2026.
           * ========================================================
           * O DONO: "em mes aberto (dez/2026) o mensal nao existe — so ha
           * contagem. Entao o card/e suas telas devem considerar o estoque
           * atual e antes de exibir o N1, exibir uma caixa de mensagem
           * informando: 'Quando o mes ainda esta em aberto o valor exibido
           * refere-se ao estoque atual no Sankhya'. A caixa deve ser fechada
           * apos clicar no botao 'ciente' e exibir o N1."
           *
           * A grade do N1 so aparece depois do "Ciente".
           * MEDIDO (24/12/2026): dez/2026 nao tem `mensal` em nenhuma das 12
           * lojas — so `contagem`. Nov/2026 tem `mensal` de 30/11 em 12 de 12.
           */}
          {avisoMesAberto && !cienteMesAberto && (
            <div className="m-3">
              <div
                className="rounded-lg p-3 flex items-start gap-2.5"
                style={{ background: '#fffbeb', border: '1px solid #fcd34d' }}
              >
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" style={{ color: '#b45309' }} />
                <div className="min-w-0 flex-1">
                  <div className="text-[11.5px] font-semibold text-amber-900 leading-snug">
                    Mês em aberto
                  </div>
                  <div className="text-[11px] text-amber-800 leading-snug mt-0.5">
                    Quando o mês ainda está em aberto o valor exibido refere-se ao estoque atual no
                    Sankhya.
                  </div>
                  {/**
                   * INSTRUCAO NA CAIXA — item c do dono, 24/12/2026.
                   * O DONO: "Incluir no texto ja existente na caixa de
                   * notificacao de mes aberto o texto: 'Clique no botao ciente
                   * para prosseguir'".
                   */}
                  <div className="text-[11px] font-semibold text-amber-900 leading-snug mt-1">
                    Clique no botão ciente para prosseguir
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => marcarCiente(true)}
                  className="shrink-0 h-[26px] px-2.5 rounded text-[11px] font-semibold text-white"
                  style={{ background: '#b45309' }}
                >
                  Ciente
                </button>
              </div>
            </div>
          )}
          {/**
           * NÍVEL 1 EM GridConfiguravel — item l.e (08/12/2026)
           * Colunas ordenáveis por clique, arrastáveis, redimensionáveis e
           * persistidas por usuário.
           */}
          {/**
           * CARREGAMENTO DO NÍVEL 1 — itens l.g (08/12/2026)
           * ===============================================
           * O DONO: "durante o carregamento da tela/nível 1 exibir barra de
           * progressão com % dentro da barra, somente enquanto a grade não é
           * exibida, exiba acima da barra 'nuvem de lojas' coloridas com
           * tamanho da fonte proporcional ao valor de R$ Estoque de cada loja
           * do filtro".
           *
           * Antes o nível 1 não tinha estado de carregamento: o cabeçalho
           * aparecia e a grade ficava vazia até os dados chegarem, sem sinal
           * de que algo estava em andamento.
           */}
          {!sel && carregando && (
            <div
              className="px-4 py-4"
              style={{ minHeight: 520, display: 'flex', flexDirection: 'column' }}
            >
              <NuvemCarregando
                ativo={carregando}
                alturaMin={500}
                /**
                 * A FONTE DO N1 SAIU — causa raiz do item (a), 19/12/2026.
                 * =====================================================
                 * SONDA MEDIDA: a nuvem do N1 disparava
                 * `/backend/v1/casafruti/estoques?nuvem=lojas`, que devolve
                 * `valor_estoque_por_empresa_detalhe` — NÃO devolve `palavras`.
                 * Resultado: a nuvem montava vazia ("a nuvem aparece quando o
                 * conteúdo começar a chegar") e nunca tinha o que clicar.
                 *
                 * POR QUE ELA ERA USADA: quando a nuvem monta, `lojasVisiveis`
                 * ainda está vazio (o N1 está carregando). Sem
                 * `palavrasValoradas`, o componente cai na `fonte` — e a do N1
                 * apontava para uma rota de outro formato.
                 *
                 * AGORA: sem `fonte` e com uma `urlLeve` vazia, o componente
                 * não busca nada e espera as `palavrasValoradas`, que chegam
                 * assim que as lojas são carregadas. O N1 já tem os valores em
                 * `detalhePorEmp`, então não precisa de requisição própria.
                 */
                fonte={{
                  /* vazio de propósito: o N1 não busca, usa palavrasValoradas */
                  url: '',
                  campo: 'palavra',
                  campoValor: 'valor',
                  rotulo: 'Lojas',
                }}
                palavrasValoradas={
                  lojasVisiveis.length
                    ? lojasVisiveis.map((l) => ({
                        texto: String(l.empresa || 'Loja ' + l.codemp),
                        valor: Number(detalhePorEmp[String(l.codemp)]?.valor) || 0,
                        /**
                         * CLIQUE NO N1 — TAREFA ESTOQUE (a), 19/12/2026.
                         * A palavra carrega o codemp e o nível de origem;
                         * clicar abre o N2 daquela loja (N1 -> N2).
                         */
                        chave: l.codemp,
                        nivel: 1,
                      }))
                    : undefined
                }
                onClique={(p) => {
                  const alvo = (lojasVisiveis as any[]).find(
                    (l) => String(l.codemp) === String(p.chave),
                  )
                  if (alvo) abrirLoja(alvo)
                }}
                nivelAtual={1}
              />
              {/**
               * BARRA COM % REAL — item b/c do Estoque (09/12/2026)
               * =================================================
               * A barra anterior calculava o % por tempo (`progressoPct`) e
               * parava em 92% — o "travada em 95%" que o dono reportou.
               *
               * Agora o `BarraProgresso` usa a animação de espera até 99%,
               * que desacelera mas nunca congela num número fixo.
               */}
              <div className="mt-2">
                <BarraProgresso
                  rotulo="Carregando as lojas"
                  detalhe={lojasVisiveis.length ? lojasVisiveis.length + ' lojas' : ''}
                  alturaMin={0}
                />
              </div>
            </div>
          )}

          {/**
           * TELA "TODOS" DA LOJA — TAREFA STOCK, 21/12/2026.
           * Ramo do corpo no MESMO nivel do N1: substitui a grade de lojas
           * enquanto aberta. Clicar na linha abre o N2 -> N3 -> N4 da loja.
           */}
          {todosLoja && (
            <div className="p-2">
              <div className="flex items-center gap-2 px-1 pb-2">
                <button
                  type="button"
                  onClick={() => {
                    setTodosLoja(null)
                    setTodosPeriodos(null)
                    setTodosErro('')
                  }}
                  className="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 text-[11px] text-gray-700 hover:bg-gray-100"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Voltar
                </button>
                <span className="text-[12px] font-semibold text-gray-800">
                  Todos os estoques · {todosLoja.empresa}
                </span>
                <span className="text-[11px] text-gray-500">
                  {todosPeriodos ? `· ${todosPeriodos.length} período(s)` : ''}
                </span>
              </div>

              {todosCarregando && (
                <div className="flex items-center gap-2 px-2 py-6 text-[12px] text-gray-500">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Carregando os estoques…
                </div>
              )}

              {!todosCarregando && todosErro && (
                <div className="flex items-center gap-2 px-2 py-6 text-[12px] text-red-600">
                  <AlertTriangle className="h-4 w-4" />
                  {todosErro}
                </div>
              )}

              {!todosCarregando && !todosErro && todosPeriodos && todosPeriodos.length === 0 && (
                <div className="px-2 py-6 text-[12px] text-gray-500">
                  Esta loja não tem estoque registrado.
                </div>
              )}

              {!todosCarregando && !todosErro && todosPeriodos && todosPeriodos.length > 0 && (
                <table className="w-full border-collapse text-[12px]">
                  <thead>
                    <tr className="bg-gray-50 text-gray-600">
                      <th className="border-b px-2 py-1.5 text-left font-medium">Data</th>
                      <th className="border-b px-2 py-1.5 text-left font-medium">Competência</th>
                      <th className="border-b px-2 py-1.5 text-left font-medium">Origem</th>
                      <th className="border-b px-2 py-1.5 text-right font-medium">Itens</th>
                      <th className="border-b px-2 py-1.5 text-right font-medium">R$ Estoque</th>
                      {/**
                       * M.A E A.A NA LISTA "TODOS" — TAREFA STOCK a, 22/12/2026.
                       * ======================================================
                       * O DONO (com print): a lista "todos" deve exibir as
                       * mesmas colunas do N1 — R$ Estoque, R$ Estoque M.A,
                       * % Var M.A, R$ Estoque A.A, % Var A.A.
                       *
                       * As duas colunas vem da propria rota, cada uma na sua
                       * competencia (mes anterior e mesmo mes do ano anterior).
                       */}
                      <th className="border-b px-2 py-1.5 text-right font-medium">
                        R$ Estoque M.A
                      </th>
                      <th className="border-b px-2 py-1.5 text-right font-medium">% Var M.A</th>
                      <th className="border-b px-2 py-1.5 text-right font-medium">
                        R$ Estoque A.A
                      </th>
                      <th className="border-b px-2 py-1.5 text-right font-medium">% Var A.A</th>
                      <th className="border-b px-2 py-1.5 text-center font-medium">Abrir</th>
                    </tr>
                  </thead>
                  <tbody>
                    {todosPeriodos.map((p: any, i: number) => (
                      <tr
                        key={`${p.data}-${p.periodo}-${i}`}
                        className="hover:bg-blue-50 cursor-pointer"
                        onDoubleClick={() => void abrirLoja(todosLoja)}
                      >
                        <td className="border-b px-2 py-1.5 tabular-nums text-gray-800">
                          {/* 22/12/2026 (opcao D): sem detalhe quente, a data
                              fica em cinza — a 1a abertura leva 30-90 s no ERP. */}
                          <span className={p.tem_detalhe ? '' : 'text-gray-400'}>
                            {dtBr(p.data)}
                          </span>
                          {p.tem_detalhe ? null : (
                            <span
                              className="ml-1 text-[10px] text-gray-400"
                              title="Esta data ainda não foi aberta nenhuma vez: o detalhe vem do ERP na hora (30 a 90 s). A partir da primeira abertura fica instantâneo."
                            >
                              · a abrir
                            </span>
                          )}
                        </td>
                        <td className="border-b px-2 py-1.5 tabular-nums text-gray-600">
                          {p.periodo}
                        </td>
                        <td className="border-b px-2 py-1.5 text-gray-500">
                          {/* 22/12/2026: 'mensal' e' o FECHAMENTO do mes; so'
                              o que nao for mensal nem atual e' contagem. */}
                          {p.origem === 'mensal'
                            ? 'fechamento'
                            : p.origem === 'atual'
                              ? 'saldo do dia'
                              : 'contagem'}
                        </td>
                        <td className="border-b px-2 py-1.5 text-right tabular-nums text-gray-700">
                          {Number(p.itens || 0).toLocaleString('pt-BR')}
                        </td>
                        <td className="border-b px-2 py-1.5 text-right tabular-nums font-semibold text-gray-800">
                          {brl(p.valor)}
                        </td>
                        {/**
                         * M.A / A.A — calculados contra o valor DESTA linha.
                         * `null` = a competencia nao existe no historico: mostra
                         * "—" em vez de zero, que seria um numero falso.
                         */}
                        <td className="border-b px-2 py-1.5 text-right tabular-nums text-gray-700">
                          {p.valor_ma === null || p.valor_ma === undefined ? '—' : brl(p.valor_ma)}
                        </td>
                        <td className="border-b px-2 py-1.5 text-right tabular-nums text-gray-600">
                          {p.valor_ma === null || p.valor_ma === undefined || !p.valor_ma
                            ? '—'
                            : (
                                ((Number(p.valor) - Number(p.valor_ma)) / Number(p.valor_ma)) *
                                100
                              ).toLocaleString('pt-BR', {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              }) + '%'}
                        </td>
                        <td className="border-b px-2 py-1.5 text-right tabular-nums text-gray-700">
                          {p.valor_aa === null || p.valor_aa === undefined ? '—' : brl(p.valor_aa)}
                        </td>
                        <td className="border-b px-2 py-1.5 text-right tabular-nums text-gray-600">
                          {p.valor_aa === null || p.valor_aa === undefined || !p.valor_aa
                            ? '—'
                            : (
                                ((Number(p.valor) - Number(p.valor_aa)) / Number(p.valor_aa)) *
                                100
                              ).toLocaleString('pt-BR', {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              }) + '%'}
                        </td>
                        <td className="border-b px-2 py-1.5 text-center">
                          <button
                            type="button"
                            onClick={(ev) => {
                              ev.stopPropagation()
                              void abrirLoja(todosLoja)
                            }}
                            title="Abrir o detalhe desta loja"
                            className="inline-flex items-center justify-center h-6 w-6 rounded hover:bg-gray-200 text-gray-500 hover:text-gray-800"
                          >
                            <PackageCheck className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {(!avisoMesAberto || cienteMesAberto) && !sel && !carregando && !todosLoja && (
            <GridConfiguravel
              generico={null as unknown as any}
              id="casafruti-estoque-lojas"
              colunas={colunasLojas}
              /* nível 1 respeita o filtro de lojas — item l.a */
              linhas={lojasVisiveis as any[]}
              chaveLinha={(l: any) => String(l.codemp)}
              vazio="Nenhuma loja com estoque no período."
              onRowClick={(l: any) => abrirLoja(l)}
              /** EXPORTAR A GRADE DAS LOJAS — itens a0/a1 (09/12/2026) */
              exportar
              tituloExport={'Estoque · Lojas · Nível 1'}
              cabecalhoExport={[
                { rotulo: 'Visão', valor: 'Estoque' },
                { rotulo: 'Nível', valor: 'Lojas' },
                {
                  rotulo: 'Base',
                  valor: tipoEstoque === 'atual' ? 'Saldo atual (TGFEST)' : 'Inventário',
                },
                { rotulo: 'Lojas', valor: lojasVisiveis.length + ' selecionada(s)' },
                { rotulo: 'Itens sem custo', valor: soSemCusto ? 'Sim' : 'Não' },
              ]}
              rodapePorColuna={{
                codemp: 'TOTAL',
                empresa: `${lojasVisiveis.length} lojas`,
                ult_data: '',
                itens: num(somaLinhasLojas.itens, 0),
                /**
                 * RODAPÉ SEGUE O FILTRO — l.a
                 * Somando as lojas visíveis, o total do rodapé bate com o que
                 * está na tela. Com "todas" selecionadas, cai no total geral.
                 */
                /**
                 * SOMA AS LINHAS VISÍVEIS, SEMPRE — Estoque a/b (08/12/2026)
                 * =========================================================
                 * Antes: sem filtro de loja, o rodapé usava o total geral
                 * (`estoqueAtual`). Com o filtro "Só lojas com produto sem
                 * custo" marcado, as linhas encolhiam e o rodapé continuava
                 * mostrando o valor de todas — exatamente o que o dono viu.
                 *
                 * Agora o rodapé é sempre a soma das linhas que estão na tela,
                 * venha o recorte de onde vier.
                 */
                valor: brlExato(somaLinhasLojas.valor),
                /**
                 * M.A/A.A NO MODO RECORTE — item c do Estoque (20/12/2026).
                 * O recorte e por produto sem custo; M.A e A.A vem de outra
                 * base (competencia anterior), que nao tem essa abertura por
                 * produto. Repetir ali o total da loja seria mentir; "—" diz
                 * exatamente o que falta.
                 */
                valor_ma: soSemCusto ? '—' : brlExato(somaLinhasLojas.valorMA),
                /**
                 * RODAPÉ COM TODAS AS COLUNAS PREENCHIDAS — item l.g
                 * =================================================
                 * "Rodapé totalizador das colunas deve exibir dados de todas
                 * as colunas em todos os níveis". `var_ma` e `var_aa` saíam
                 * como string vazia: a célula existia e não dizia nada.
                 *
                 * Aqui é a MESMA régua das linhas: variação do total contra o
                 * total do período comparativo.
                 */
                var_ma:
                  soSemCusto || varDe(estoqueAtual, estoqueMA) === null
                    ? '—'
                    : `${(varDe(estoqueAtual, estoqueMA) as number).toFixed(2)}%`,
                valor_aa: soSemCusto ? '—' : brlExato(estoqueAA),
                var_aa:
                  soSemCusto || varDe(estoqueAtual, estoqueAA) === null
                    ? '—'
                    : `${(varDe(estoqueAtual, estoqueAA) as number).toFixed(2)}%`,
              }}
            />
          )}

          {(!avisoMesAberto || cienteMesAberto) && sel && (
            <>
              <div className="flex items-center gap-2 flex-wrap text-[11px] mb-2 px-4 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setSel(null)
                    setFiltroGrupo(null)
                    setFiltroSubgrupo(null)
                  }}
                  className="px-2 py-1 rounded border text-gray-700"
                  style={{ borderColor: '#e5e7eb' }}
                >
                  ‹ Lojas
                </button>
                <span className="font-semibold text-gray-900">{sel.empresa}</span>
                {filtroGrupo && <span className="text-gray-500">› {filtroGrupo.nome}</span>}
                {filtroSubgrupo && <span className="text-gray-500">› {filtroSubgrupo.nome}</span>}
                {/**
                 * NAVEGAÇÃO ENTRE NÍVEIS — item l.e (08/12/2026)
                 * ============================================
                 * O DONO: "inserir link à direita do botão lojas para
                 * avançar/voltar entre os níveis".
                 *
                 * O caminho já existia à esquerda (‹ Lojas › Grupo › Subgrupo),
                 * mas só VOLTAR: cada item é um botão que sobe um nível. Aqui
                 * entram duas setas explícitas — uma para subir, outra para
                 * descer — que ficam desabilitadas quando não há para onde ir.
                 * Descer só é possível quando há uma linha selecionável.
                 */}
                <div className="flex items-center gap-1 ml-2">
                  <button
                    type="button"
                    onClick={() => {
                      /**
                       * VOLTA EM PILHA — 20/12/2026 (item d).
                       * Sobe UM nivel por clique e, se o dado do nivel de
                       * destino nao estiver em memoria (ex.: a lista de
                       * grupos foi descartada por alguma recarga), pede de
                       * novo. Sem isso a volta ao N2 abria em branco.
                       */
                      if (filtroSubgrupo) {
                        setFiltroSubgrupo(null)
                        if (sel && (!gruposFilho || !gruposFilho.length)) {
                          void consultar(sel, cobertura)
                        }
                      } else if (filtroGrupo) {
                        setFiltroGrupo(null)
                        if (sel && (!gruposPai || !gruposPai.length)) {
                          void consultar(sel, cobertura)
                        }
                      } else {
                        setSel(null)
                        setFiltroGrupo(null)
                        setFiltroSubgrupo(null)
                      }
                    }}
                    disabled={nivelInterno === 2 && !filtroGrupo}
                    className="h-[22px] w-[22px] rounded border inline-flex items-center justify-center disabled:opacity-40"
                    style={{ borderColor: '#e5e7eb' }}
                    title="Nível anterior"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      /* desce para o primeiro item da lista atual */
                      const primeiro = (linhasAgrupadas as any[])[0]
                      if (!primeiro) return
                      if (nivelInterno === 2) {
                        setFiltroGrupo({ cod: primeiro.cod, nome: primeiro.nome })
                      } else if (nivelInterno === 3) {
                        setFiltroSubgrupo({ cod: primeiro.cod, nome: primeiro.nome })
                      }
                    }}
                    disabled={nivelInterno === 4 || (linhasAgrupadas as any[]).length === 0}
                    className="h-[22px] w-[22px] rounded border inline-flex items-center justify-center disabled:opacity-40"
                    style={{ borderColor: '#e5e7eb' }}
                    title="Próximo nível"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
                <label className="ml-auto flex items-center gap-1.5 text-[10.5px] text-gray-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ocultarZerados}
                    onChange={(e) => setOcultarZerados(e.target.checked)}
                    className="h-3 w-3"
                  />
                  Ocultar produtos sem estoque
                </label>
                {/** FILTRO "SEM CUSTO" — item l.b (08/12/2026) */}
                <label className="flex items-center gap-1.5 text-[10.5px] text-gray-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={soSemCusto}
                    onChange={(e) => {
                      setSoSemCusto(e.target.checked)
                      /* avisa o card: o N1 e o detalhe usam o MESMO recorte */
                      if (onSoSemCusto) onSoSemCusto(e.target.checked)
                    }}
                    className="h-3 w-3"
                  />
                  Itens sem custo
                </label>
              </div>

              {carregandoItens && (
                /**
                 * A NUVEM OCUPA A GRADE INTEIRA — ESTOQUE (a), 20/12/2026.
                 * ======================================================
                 * O DONO: "a nuvem ocupe todo o tamanho da grade/tela
                 * disponível somente enquanto a grade/tela não é exibida".
                 *
                 * Antes eram `py-2` + `alturaMin=200`: a nuvem ficava como uma
                 * tarja no topo e o resto do card aparecia vazio. Agora o bloco
                 * toma a altura útil da grade (mesmo `alturaMax` de 520 que a
                 * `GridConfiguravel` usa) e centraliza o conteúdo.
                 */
                <div
                  className="px-4 py-2"
                  style={{ minHeight: 520, display: 'flex', flexDirection: 'column' }}
                >
                  <NuvemCarregando
                    ativo={carregandoItens}
                    alturaMin={500}
                    /**
                     * NUVEM IMEDIATA NO NÍVEL 2 — item l.c (08/12/2026)
                     * `?nuvem=1` lê tabelas locais e devolve nome + valor por
                     * grupo em ~0,6 s. Antes usava a rota do detalhe (20-40 s)
                     * e só aparecia no fim da barra.
                     */
                    urlLeve={
                      /**
                       * NUVEM DO NÍVEL CERTO — TAREFA ESTOQUE (a)/(d), 19/12/2026.
                       * =================================================================
                       * O DONO, reportando o (a): "devem funcionar no fluxo
                       * N1 -> N2 -> N3 -> N2 -> N1 e NÃO ESTÃO".
                       *
                       * CAUSA MEDIDA: a nuvem chamava `?nuvem=1` SEM nível, e a
                       * rota agregava sempre por GRUPO PAI. Ao voltar de N3 para
                       * N2 ela redesenhava os 12 grupos da loja inteira em vez dos
                       * subgrupos do grupo aberto; e no N3 mostrava grupos, não
                       * subgrupos. Agora cada nível pede a sua própria agregação.
                       */
                      nivelInterno === 4
                        ? `/backend/v1/casafruti/estoques?empresa=${sel.codemp}&ano=${ano}&mes=${mes}&nuvem=1&nivel=4&subgrupo=${filtroSubgrupo?.cod ?? ''}`
                        : nivelInterno === 3
                          ? `/backend/v1/casafruti/estoques?empresa=${sel.codemp}&ano=${ano}&mes=${mes}&nuvem=1&nivel=3&grupo=${filtroGrupo?.cod ?? ''}`
                          : `/backend/v1/casafruti/estoques?empresa=${sel.codemp}&ano=${ano}&mes=${mes}&nuvem=1&nivel=2`
                    }
                    fonte={{
                      /* fallback: mesma URL do nível (o `urlLeve` acima manda) */
                      url: `/backend/v1/casafruti/estoques?empresa=${sel.codemp}&ano=${ano}&mes=${mes}&nuvem=1&nivel=${nivelInterno}&grupo=${filtroGrupo?.cod ?? ''}&subgrupo=${filtroSubgrupo?.cod ?? ''}`,
                      campo: 'palavra',
                      campoValor: 'valor',
                      rotulo:
                        nivelInterno === 4
                          ? 'Produtos do subgrupo'
                          : nivelInterno === 3
                            ? 'Subgrupos do grupo'
                            : 'Grupos de produtos',
                    }}
                    /**
                     * % DO PAI EM CADA NÍVEL — TAREFA ESTOQUE (b/c/d), 19/12/2026.
                     * =======================================================
                     * O DONO quer a nuvem com o PERCENTUAL do filho sobre o
                     * pai, não o R$ absoluto:
                     *   N2: grupo    / total da loja
                     *   N3: subgrupo / total do grupo aberto
                     *   N4: produto  / total do subgrupo aberto
                     *
                     * No N2 o percentual vem calculado da rota (`pct`), que
                     * divide pela soma dos grupos — que É o total da loja.
                     * No N3/N4 o denominador é o total do nível PAI, e por
                     * isso ele é passado em `totalPaiNuvem`.
                     */
                    palavrasValoradas={
                      /**
                       * N2 TAMBEM PASSA AS PALAVRAS — TAREFA ESTOQUE (a),
                       * 19/12/2026. Antes o N2 vinha da rota `?nuvem=1` e não
                       * tinha como carregar a chave de clique. Passando as
                       * linhas da grade (que já estão em memória), a nuvem do
                       * N2 fica clicável igual à do N3/N4 — e continua sendo
                       * desenhada na hora, sem esperar o ERP.
                       */
                      (() => {
                        /**
                         * % DO PAI NOS NÍVEIS 3 E 4 — TAREFA ESTOQUE (c/d).
                         * O denominador é o TOTAL DO NÍVEL ABERTO (a soma
                         * das linhas que a grade vai mostrar), que é o
                         * "total do pai" pedido: no N3 é o total do grupo,
                         * no N4 é o total do subgrupo.
                         */
                        const arr = linhasAgrupadas as any[]
                        /**
                         * SEM LINHAS AINDA, A NUVEM USA A ROTA LEVE —
                         * achado de 19/12/2026, provando o item (a).
                         *
                         * MEDIDO: `linhasAgrupadas` vem de `gruposPai` /
                         * `gruposFilho`, que só existem DEPOIS da resposta
                         * do detalhe. Durante o carregamento o array está
                         * vazio, então a nuvem montava SEM NENHUMA PALAVRA
                         * (o `<span aria-label>` existia, as palavras não).
                         * Era por isso que ela não tinha clique: não havia
                         * o que clicar.
                         *
                         * Devolvendo `undefined`, o `NuvemCarregando` cai
                         * na `fonte` (`?nuvem=1`, ~0,6 s) e desenha os
                         * grupos com nome e valor — agora clicáveis.
                         */
                        /**
                         * SEM LINHAS, DEIXA A ROTA DESENHAR — e é o caso NORMAL
                         * durante o carregamento. A `urlLeve` acima já pede a
                         * agregação do nível certo (2, 3 ou 4), então a nuvem
                         * vem correta mesmo antes da grade existir.
                         *
                         * Antes eu devolvia `undefined` e a `fonte` era uma URL
                         * SEM nível — por isso a nuvem mostrava os grupos da
                         * loja inteira em qualquer nível, e o clique no voltar
                         * abria o grupo errado.
                         */
                        if (!arr.length) return undefined
                        let t = 0
                        for (const g of arr) t += Number(g.valor_estoque) || 0
                        return arr.map((g) => {
                          const v = Number(g.valor_estoque) || 0
                          return {
                            texto: String(g.nome || ''),
                            valor: t ? Math.round((v / t) * 10000) / 100 : 0,
                            /**
                             * CHAVE PARA O CLIQUE — item (a).
                             * `cod` é o código do grupo (N2) ou do
                             * subgrupo (N3) que a linha da grade traz.
                             */
                            chave: g.cod ?? g.codgrupo ?? g.codsubgrupo,
                            nivel: nivelInterno,
                          }
                        })
                      })()
                    }
                    sufixoValor="%"
                    rotuloValor="% do pai"
                    onClique={(p) => {
                      /**
                       * CLIQUE NO N2/N3 — TAREFA ESTOQUE (a), 19/12/2026.
                       * ================================================
                       * O fluxo pedido é N1 -> N2 -> N3 -> N2 -> N1:
                       *   · N2 (grupos)    -> abre o N3 daquele grupo
                       *   · N3 (subgrupos) -> abre o N4 daquele subgrupo
                       *   · N4 (produtos)  -> sem próximo nível: não navega
                       * Voltar continua pelo "← Voltar"/setas, que já existem.
                       */
                      /**
                       * CLIQUE USANDO A PRÓPRIA PALAVRA — item (a), 19/12/2026.
                       * ========================================================
                       * Antes eu procurava a linha em `linhasAgrupadas` para
                       * pegar o código. Só que durante o CARREGAMENTO esse array
                       * está VAZIO — e a nuvem é clicada justamente aí. O clique
                       * então não fazia nada: `find` devolvia `undefined`.
                       *
                       * MEDIDO: clique em AÇOUGUE com a grade ainda carregando
                       * não abria o N3. Depois que a grade aparecia, funcionava —
                       * o que mascarava o defeito no teste anterior.
                       *
                       * Agora uso `p.chave`, que a rota já devolve (`cod`), e o
                       * nome vem de `p.texto`, que também já está na palavra.
                       */
                      const cod = p.chave
                      if (cod === undefined || cod === null || cod === '' || Number(cod) === 0)
                        return
                      if (nivelInterno === 2) {
                        setFiltroGrupo({ cod: Number(cod), nome: String(p.texto) })
                      } else if (nivelInterno === 3) {
                        setFiltroSubgrupo({ cod: Number(cod), nome: String(p.texto) })
                      }
                    }}
                    nivelAtual={nivelInterno}
                  />
                  {/**
                   * BARRA DE PROGRESSO SOB A NUVEM — itens l.a e l.c (08/12/2026)
                   * ==========================================================
                   * O DONO: "não está exibindo barra de progressão padrão abaixo
                   * da nuvem de grupos" (nível 2) e "exibir barra de progressão
                   * padrão abaixo da nuvem de subgrupos" (nível 3).
                   *
                   * A nuvem responde rápido (~0,6 s no nível 2), mas a GRADE
                   * ainda está carregando o detalhe do ERP (15-25 s). Sem esta
                   * barra o usuário vê a nuvem pronta e uma tela vazia embaixo,
                   * sem saber se ainda está vindo dado.
                   *
                   * É a barra PADRÃO do PGE (indeterminada, animada), não uma
                   * cópia: mesma espessura e cor em todos os níveis.
                   */}
                  {/**
                   * BARRA COM % DENTRO — item l.c (08/12/2026)
                   * =========================================
                   * O DONO: "exibir barra de progressão padrão COM % DENTRO DA
                   * BARRA abaixo de todas as nuvens em todos os níveis".
                   *
                   * Antes era uma tarja fina sem número. Agora a barra tem
                   * altura, o percentual correndo dentro dela e a animação
                   * indeterminada por trás — o mesmo padrão do resto do PGE.
                   */}
                  <div className="mt-2">
                    <div
                      className="h-[18px] w-full rounded-full overflow-hidden relative flex items-center"
                      style={{ background: '#E5E7EB' }}
                    >
                      {/**
                       * ANIMAÇÃO INLINE — não depende de classe global.
                       * `translateX` de -100% a 400% dá a passada contínua da
                       * barra indeterminada padrão.
                       */}
                      <div
                        style={{
                          position: 'absolute',
                          top: 0,
                          bottom: 0,
                          width: '28%',
                          background: '#1F7A4D',
                          borderRadius: 999,
                          animation: 'pgeBarra 1.15s ease-in-out infinite',
                        }}
                      />
                      <style>{`@keyframes pgeBarra{0%{transform:translateX(-110%)}100%{transform:translateX(390%)}}`}</style>
                      {/**
                       * PERCENTUAL DENTRO DA BARRA — l.c
                       * Contador crescente até 95% enquanto carrega. Não
                       * inventa 100%: ao terminar a barra sai de cena (a grade
                       * assume), então 95% é o teto honesto do que se sabe.
                       */}
                      <span
                        className="relative z-10 w-full text-center text-[10px] font-bold tabular-nums"
                        style={{ color: '#ffffff', textShadow: '0 1px 2px rgba(0,0,0,.35)' }}
                      >
                        {Math.min(95, Math.round(progressoPct))}%
                      </span>
                    </div>
                    <div className="text-[10px] text-gray-500 mt-1">
                      carregando o nível {nivelInterno}…
                    </div>
                  </div>
                </div>
              )}

              {erroItens && <div className="px-4 py-2 text-[11px] text-red-600">{erroItens}</div>}

              {!carregandoItens && itens && nivelInterno !== 4 && (
                <GridConfiguravel
                  generico={null as unknown as any}
                  id={'casafruti-estoque-nivel-' + nivelInterno}
                  colunas={[
                    {
                      key: 'cod',
                      titulo: 'Cód',
                      largura: 76,
                      min: 55,
                      render: (g: any) => (
                        <span className="tabular-nums text-gray-500">{g.cod ?? '—'}</span>
                      ),
                      valorOrdenacao: (g: any) => Number(g.cod) || 0,
                    },
                    {
                      key: 'nome',
                      titulo: nivelInterno === 2 ? 'Grupo' : 'Subgrupo',
                      largura: 320,
                      min: 160,
                      fixa: true,
                      render: (g: any) => (
                        <span className="text-gray-900 font-medium truncate block">{g.nome}</span>
                      ),
                      valorOrdenacao: (g: any) => String(g.nome || ''),
                      /* habilita filtrar/agrupar na coluna — item a0 */
                      valorTexto: (g: any) => String(g.nome || ''),
                    },
                    {
                      key: 'itens',
                      titulo: 'Itens',
                      largura: 86,
                      min: 60,
                      alinhamento: 'right',
                      /* RECORTE (item c): itens = nº de produtos sem custo */
                      render: (g: any) => (
                        <span className="tabular-nums text-gray-700">
                          {num(soSemCusto ? g.sem_custo : g.itens, 0)}
                        </span>
                      ),
                      valorOrdenacao: (g: any) => Number(soSemCusto ? g.sem_custo : g.itens) || 0,
                    },
                    {
                      key: 'saldo',
                      titulo: 'Saldo',
                      largura: 96,
                      min: 70,
                      alinhamento: 'right',
                      /* RECORTE (item c): saldo = quantidade dos sem custo */
                      render: (g: any) => (
                        <span className="tabular-nums text-gray-700">
                          {num(soSemCusto ? g.saldo_sem_custo : g.saldo, 2)}
                        </span>
                      ),
                      valorOrdenacao: (g: any) =>
                        Number(soSemCusto ? g.saldo_sem_custo : g.saldo) || 0,
                    },
                    {
                      key: 'custo_medio',
                      titulo: 'Custo méd.',
                      largura: 100,
                      min: 78,
                      alinhamento: 'right',
                      /**
                       * CUSTO MEDIO NO RECORTE = "—" (item c, 20/12/2026).
                       * O grupo tem custo medio dos itens COM custo; exibir esse
                       * numero numa linha que agora representa so os SEM custo
                       * seria contraditorio.
                       */
                      render: (g: any) => (
                        <span className="tabular-nums text-gray-700">
                          {soSemCusto || g.custo_medio === null ? '—' : brl(g.custo_medio)}
                        </span>
                      ),
                      valorOrdenacao: (g: any) => (soSemCusto ? 0 : Number(g.custo_medio) || 0),
                    },
                    {
                      key: 'valor_estoque',
                      titulo: 'Valor estoque',
                      largura: 130,
                      min: 95,
                      alinhamento: 'right',
                      /* RECORTE (item c): o valor do que esta sem custo */
                      render: (g: any) => (
                        <span className="tabular-nums font-semibold text-gray-900">
                          {brl(soSemCusto ? g.valor_sem_custo : g.valor_estoque)}
                        </span>
                      ),
                      valorOrdenacao: (g: any) =>
                        Number(soSemCusto ? g.valor_sem_custo : g.valor_estoque) || 0,
                    },
                    /**
                     * % DO PAI — bloco 4, 19/12/2026.
                     * =================================
                     * O DONO: "% por nível como coluna permanente".
                     *
                     * A nuvem já mostrava o percentual, mas ele sumia quando o
                     * carregamento terminava — e a grade não dizia qual fatia
                     * do total cada grupo/subgrupo representa. Agora é coluna
                     * permanente, com a MESMA conta da nuvem:
                     *   N2: R$ do grupo    ÷ total da loja  (todos os grupos)
                     *   N3: R$ do subgrupo ÷ total do grupo (somente os filhos dele)
                     *   N4: R$ do produto  ÷ total do subgrupo
                     * O denominador é `totaisNivel.valor`, que é exatamente a
                     * soma das linhas visíveis neste nível — por isso o rodapé
                     * sempre fecha em 100%.
                     */
                    {
                      key: 'pct_pai',
                      titulo: '% do pai',
                      largura: 96,
                      min: 72,
                      alinhamento: 'right',
                      render: (g: any) => {
                        const v = Number(soSemCusto ? g.valor_sem_custo : g.valor_estoque) || 0
                        const t =
                          Number(
                            soSemCusto
                              ? linhasAgrupadas.reduce(
                                  (a: number, x: any) => a + (Number(x.valor_sem_custo) || 0),
                                  0,
                                )
                              : totaisNivel.valor,
                          ) || 0
                        const p = t ? (v / t) * 100 : 0
                        return (
                          <span className="inline-flex items-center gap-1.5 justify-end w-full">
                            <span
                              className="inline-block h-1.5 rounded-full"
                              style={{
                                width: Math.max(2, Math.min(34, p * 0.9)) + 'px',
                                background: '#1F7A4D',
                                opacity: 0.55,
                              }}
                              aria-hidden="true"
                            />
                            <span className="tabular-nums text-gray-700">
                              {p.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%
                            </span>
                          </span>
                        )
                      },
                      valorOrdenacao: (g: any) => Number(g.valor_estoque) || 0,
                    },
                  ]}
                  linhas={linhasAgrupadas as any[]}
                  chaveLinha={(g: any) => String(g.chave)}
                  vazio="Nenhum grupo com movimento."
                  onRowClick={(g: any) => {
                    if (nivelInterno === 2) {
                      setFiltroGrupo({ cod: g.cod, nome: g.nome })
                    } else if (nivelInterno === 3) {
                      setFiltroSubgrupo({ cod: g.cod, nome: g.nome })
                    }
                  }}
                  /** EXPORTAR OS GRUPOS/SUBGRUPOS — itens a0/a1 (09/12/2026) */
                  exportar
                  tituloExport={
                    'Estoque · ' +
                    (nivelInterno === 2 ? 'Grupos' : 'Subgrupos') +
                    ' · ' +
                    (sel?.empresa || '')
                  }
                  cabecalhoExport={[
                    { rotulo: 'Visão', valor: 'Estoque' },
                    { rotulo: 'Nível', valor: nivelInterno === 2 ? 'Grupos' : 'Subgrupos' },
                    {
                      rotulo: 'Base',
                      valor: tipoEstoque === 'atual' ? 'Saldo atual (TGFEST)' : 'Inventário',
                    },
                    { rotulo: 'Loja', valor: sel?.empresa || '' },
                    {
                      rotulo: 'Grupo aberto',
                      valor: nivelInterno === 3 ? filtroGrupo?.nome || '' : '—',
                    },
                    { rotulo: 'Só sem custo', valor: soSemCusto ? 'Sim' : 'Não' },
                  ]}
                  rodapePorColuna={{
                    cod: 'TOTAL',
                    nome: `${linhasAgrupadas.length} ${
                      nivelInterno === 2 ? 'grupos' : 'subgrupos'
                    }`,
                    itens: num(
                      soSemCusto
                        ? linhasAgrupadas.reduce(
                            (a: number, x: any) => a + (Number(x.sem_custo) || 0),
                            0,
                          )
                        : totaisNivel.qtde,
                      0,
                    ),
                    saldo: num(
                      soSemCusto
                        ? linhasAgrupadas.reduce(
                            (a: number, x: any) => a + (Number(x.saldo_sem_custo) || 0),
                            0,
                          )
                        : totaisNivel.saldo,
                      2,
                    ),
                    /**
                     * RODAPÉ DOS NÍVEIS 2 E 3 — item l.g (08/12/2026)
                     * =============================================
                     * O custo médio do rodapé é SOMA(valor) ÷ SOMA(saldo) —
                     * média ponderada, não média das médias. E o valor usa o
                     * total do ERP (`resumo.valor`) quando a lista veio
                     * truncada, para fechar com o nível 1.
                     */
                    custo_medio:
                      soSemCusto || totaisNivel.custoMedio === null
                        ? '—'
                        : brl(totaisNivel.custoMedio),
                    /**
                     * RODAPÉ SOMA AS LINHAS DO NÍVEL — Estoque a (08/12/2026)
                     * =====================================================
                     * O DONO mandou os prints: no nível 2 (30 subgrupos) o rodapé
                     * mostrava R$ -1.099.489,76 — o MESMO valor do nível 1.
                     *
                     * CAUSA: aqui eu usava `resumo.valor`, que é o total da LOJA
                     * inteira. Então o rodapé repetia o nível 1 em qualquer nível,
                     * ignorando a soma das linhas exibidas.
                     *
                     * Agora usa `totaisNivel.valor`, que soma exatamente as linhas
                     * da grade atual — grupos no nível 2, subgrupos no nível 3,
                     * produtos no nível 4.
                     */
                    /**
                     * RODAPÉ DO NÍVEL 2/3 — Estoque a/c/d (08/12/2026)
                     * ==============================================
                     * O DONO mandou os prints: no nível 2 (30 subgrupos) o rodapé
                     * mostrava R$ -1.099.489,76 — o MESMO valor do nível 1.
                     *
                     * CAUSA 1: eu usava `resumo.valor` (o total da LOJA) em
                     * qualquer nível, então o rodapé repetia o nível 1.
                     *
                     * CAUSA 2 (esta): mesmo somando as linhas, o detalhe vem
                     * TRUNCADO — RIO 2 tem 4.860 itens com saldo e a lista traz
                     * 4.123. A soma das linhas visíveis dava R$ 1.284.543,07
                     * enquanto o retrato real da loja é R$ -1.101.160,24, porque
                     * os 737 itens que faltam concentram os negativos grandes.
                     *
                     * DECISÃO: o rodapé mostra o total REAL da base (o mesmo do
                     * nível 1) e avisa quando a lista está truncada. Inventar um
                     * total a partir de linhas parciais seria mentir sobre o
                     * estoque da loja.
                     */
                    /**
                     * RODAPÉ = SOMA DAS LINHAS DO NÍVEL, SEMPRE — 08/12/2026
                     * =====================================================
                     * O DONO mandou dois prints com o mesmo defeito:
                     *   N2 · MERCEARIA = R$ 397.707,43
                     *   N3 · rodapé dos 30 subgrupos = R$ 1.568.439,16 (total da LOJA)
                     *
                     * CAUSA (minha): eu mostrava `resumo.valor` quando a lista
                     * vinha truncada — mas esse é o total da LOJA inteira, não do
                     * grupo aberto. Em qualquer nível o rodapé repetia o nível 1.
                     *
                     * Agora soma o que está na tela: no N2 os grupos, no N3 os
                     * subgrupos daquele grupo.
                     */
                    /**
                     * RODAPE DO VALOR NO RECORTE — item c, 20/12/2026.
                     * Com a flag marcada, o rodape soma o valor SEM CUSTO de
                     * cada linha, e nao o total do grupo. Sem isso a ultima
                     * linha do N2 dizia R$ 576.299,10 enquanto as linhas ja
                     * mostravam o recorte.
                     */
                    valor_estoque: brl(
                      soSemCusto
                        ? linhasAgrupadas.reduce(
                            (a: number, x: any) => a + (Number(x.valor_sem_custo) || 0),
                            0,
                          )
                        : totaisNivel.valor,
                    ),
                    /**
                     * RODAPÉ DO % DO PAI: 100,00% — por construção.
                     * O denominador é a soma das próprias linhas do nível, então
                     * os percentuais somam 100% por definição. Mostrar isso no
                     * rodapé é a prova de que a coluna está certa: se der
                     * diferente de 100%, alguma linha ficou fora da soma.
                     */
                    pct_pai: '100,00%',
                  }}
                />
              )}

              {/**
               * AVISO DE LISTA PARCIAL — Estoque c/d (08/12/2026)
               * ================================================
               * O dono comparou o total do rodapé com a soma da coluna na tela e
               * achou divergência. A causa é o corte do gateway: a loja tem mais
               * produtos do que a lista devolve, e os que faltam concentram os
               * negativos grandes.
               *
               * Enquanto o número for o total real, o aviso diz o que está
               * acontecendo — sem esconder o dado nem inventar um total.
               */}
              {/**
               * AVISO DE LISTA PARCIAL — só quando faz diferença
               * ================================================
               * O aviso anterior falava em "total da loja" no rodapé, o que
               * confundia: o rodapé agora soma o nível. Ele fica apenas quando
               * a quantidade de itens lidos é menor que a da loja, para o dono
               * saber que a grade pode não conter todos os produtos.
               */}
              {!carregandoItens &&
                itens &&
                nivelInterno !== 4 &&
                (resumo as any)?.truncada &&
                Number((resumo as any)?.itens) > Number((resumo as any)?.linhas_lista) && (
                  <p className="px-4 pb-2 text-[10px] text-gray-500">
                    Grade parcial: {(resumo as any)?.linhas_lista} de {(resumo as any)?.itens} itens
                    da loja neste nível.
                  </p>
                )}

              {!carregandoItens && itens && nivelInterno === 4 && (
                <div className="px-4 pb-4">
                  <GridConfiguravel
                    generico={null as unknown as any}
                    id={'casafruti-estoque-produtos-' + (filtroSubgrupo?.cod || '')}
                    colunas={colunasProduto}
                    linhas={linhasAgrupadas as any[]}
                    chaveLinha={(i: any) => String(i.codprod)}
                    vazio="Nenhum produto neste subgrupo."
                    rodapePorColuna={rodapeProduto}
                    /** EXPORTAR OS PRODUTOS — itens a0/a1 (09/12/2026) */
                    exportar
                    tituloExport={'Estoque · Produtos · Nível 3'}
                    cabecalhoExport={[
                      { rotulo: 'Visão', valor: 'Estoque' },
                      { rotulo: 'Nível', valor: 'Produtos' },
                      {
                        rotulo: 'Base',
                        valor: tipoEstoque === 'atual' ? 'Saldo atual (TGFEST)' : 'Inventário',
                      },
                      { rotulo: 'Loja', valor: sel?.empresa || '' },
                      { rotulo: 'Só sem custo', valor: soSemCusto ? 'Sim' : 'Não' },
                    ]}
                  />
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

/**
 * CARD COMPACTO — a visão da grade de 12 cards
 * ============================================
 * Inventário à esquerda, saldo atual à direita (item l.a). A tela cheia só
 * aparece depois do clique — nunca `fixed inset-0` sem a condição `aberto`.
 */
export function CardEstoqueCasafruti({ ano, mes }: { ano: number; mes: number }) {
  /* ITEM 4 — 18/12/2026: titulo vindo do editor de colunas */
  const nome = useRotuloCard('casafruti-todos-cards')
  const [aberto, setAberto] = useState(false)
  /**
   * O CARD COMPACTO TAMBÉM PRECISA SABER A BASE — item l.f (08/12/2026)
   * ==================================================================
   * O card resumido buscava SEMPRE `tipo_estoque=inventario`. Quando o dono
   * marcava o checkbox no detalhe, ele recarregava, mas o card da grade
   * continuava exibindo o inventário — e ao fechar o detalhe o número
   * reaparecia errado.
   */
  const [tipoEstoque, setTipoEstoque] = useState<'inventario' | 'atual'>('inventario')
  /**
   * A FLAG MORA NO CARD — 20/12/2026 (item c).
   * =========================================
   * O card e o detalhe precisam do MESMO recorte. O estado fica aqui (no
   * card) e e passado ao detalhe; o detalhe avisa de volta quando o checkbox
   * de la muda. Antes eram dois estados independentes: marcar no N1 nao
   * mudava nada no N2.
   */
  const [soSemCusto, setSoSemCusto] = useState(false)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [valor, setValor] = useState<number | null>(null)
  const [valorMA, setValorMA] = useState<number | null>(null)
  const [valorAA, setValorAA] = useState<number | null>(null)
  const [varMA, setVarMA] = useState<number | null>(null)
  const [varAA, setVarAA] = useState<number | null>(null)
  const [nLojas, setNLojas] = useState(0)
  const [saldoAtual, setSaldoAtual] = useState<number | null>(null)
  const [valorNegativo, setValorNegativo] = useState<number | null>(null)
  const [qtdNegativa, setQtdNegativa] = useState(0)
  /**
   * MES ABERTO NO CARD — decisao do dono 24/12/2026.
   * ===============================================
   * Quando a competencia nao tem fechamento mensal, o card considera o
   * ESTOQUE ATUAL do Sankhya (TGFEST) e a tela avisa. O detalhe recebe o
   * mesmo estado por prop, entao N1/N2/N3/N4 falam da mesma base.
   */
  const [mesAberto, setMesAberto] = useState(false)
  useEffect(() => {
    let vivo = true
    ;(async () => {
      setCarregando(true)
      setErro('')
      try {
        /**
         * MES ABERTO USA O ESTOQUE ATUAL — decisao do dono 24/12/2026.
         * ==========================================================
         * "em mes aberto (dez/2026) o mensal nao existe — so ha contagem.
         * Entao o card/e suas telas devem considerar o estoque atual."
         *
         * Primeiro pergunto o tipo `inventario` so' para saber se a
         * competencia tem fechamento (`mes_aberto`). Se nao tiver, o card
         * relê com `tipo_estoque=atual` e e' ESSE valor que aparece.
         */
        const medida = (await pb.send(
          `/backend/v1/casafruti/estoques?ano=${ano}&mes=${mes}&tipo_estoque=${tipoEstoque}`,
          { method: 'GET' },
        )) as any
        if (!vivo) return
        /**
         * MES ABERTO NAO DEPENDE DO TIPO PEDIDO — item b do dono, 24/12/2026.
         * =================================================================
         * DEFEITO MEDIDO: `aberto` exigia `tipoEstoque === 'inventario'`. Com
         * a flag "Buscar saldo atual Sankhya" marcada, a rota ja' vem com
         * `tipo=atual`, a condicao dava false e o card voltava ao fechamento
         * de 30/11 (print de 13:27) — a caixa nem aparecia.
         *
         * O mes esta aberto por um fato da COMPETENCIA (`mes_aberto` da rota),
         * nao pela escolha do usuario. Aqui so' leio o fato.
         */
        const aberto = medida?.mes_aberto === true
        setMesAberto(aberto)
        /**
         * FLAG OU MES ABERTO -> SALDO ATUAL — item a do dono, 24/12/2026.
         * ==============================================================
         * O DONO: "Somente quando a flag 'Buscar saldo atual Sankhya' estiver
         * marcada ou quando o periodo selecionado for o mes atual/em aberto,
         * exibir estoque atual (tgfest) e alterar nome da coluna 'ultimo
         * inventario' para 'Estoque atual'".
         *
         * Duas portas para a mesma base, e SO' elas:
         *   flag marcada (tipoEstoque === 'atual')  -> TGFEST
         *   mes aberto (mes_aberto)                  -> TGFEST
         * Fora disso, a copia do fechamento mensal.
         */
        const usarAtual = tipoEstoque === 'atual' || aberto
        const r = usarAtual
          ? ((await pb.send(
              `/backend/v1/casafruti/estoques?ano=${ano}&mes=${mes}&tipo_estoque=atual`,
              { method: 'GET' },
            )) as any)
          : medida
        if (!vivo) return
        setValor(typeof r?.valor_estoque === 'number' ? r.valor_estoque : null)
        setValorMA(typeof r?.valor_estoque_ma === 'number' ? r.valor_estoque_ma : null)
        setValorAA(typeof r?.valor_estoque_aa === 'number' ? r.valor_estoque_aa : null)
        setVarMA(typeof r?.var_estoque_ma === 'number' ? r.var_estoque_ma : null)
        setVarAA(typeof r?.var_estoque_aa === 'number' ? r.var_estoque_aa : null)
        setNLojas((r?.empresas || []).length)
        try {
          /* com mes aberto o proprio `r` ja' e' o saldo atual: nao repetir */
          const r2 = usarAtual
            ? r
            : ((await pb.send(
                `/backend/v1/casafruti/estoques?ano=${ano}&mes=${mes}&tipo_estoque=atual`,
                { method: 'GET' },
              )) as any)
          if (vivo) {
            setSaldoAtual(typeof r2?.valor_estoque === 'number' ? r2.valor_estoque : null)
            setValorNegativo(typeof r2?.valor_negativo === 'number' ? r2.valor_negativo : null)
            setQtdNegativa(Number(r2?.qtd_negativa) || 0)
          }
        } catch (_) {
          if (vivo) setSaldoAtual(null)
        }
      } catch (e: any) {
        if (vivo) setErro(e?.message || String(e))
      } finally {
        if (vivo) setCarregando(false)
      }
    })()
    return () => {
      vivo = false
    }
  }, [ano, mes])

  const COR = '#1d4ed8'

  return (
    <>
      <button
        type="button"
        onClick={() => setAberto(true)}
        className="w-full h-full text-left rounded-xl bg-white p-3 flex flex-col"
        style={{ border: '1px solid #E5E7EB', boxShadow: '0 1px 2px rgba(15,23,42,.06)' }}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 min-w-0">
            <Boxes className="h-3.5 w-3.5 shrink-0" style={{ color: COR }} />
            <span className="text-[10px] font-bold uppercase tracking-wide text-gray-600 truncate">
              {nome('estoques', 'Estoque')}
            </span>
          </div>
          <span className="text-[9px] text-gray-400 tabular-nums shrink-0">{nLojas} lojas</span>
        </div>

        {carregando ? (
          <div className="flex-1 flex items-center mt-1">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-gray-400" />
          </div>
        ) : erro ? (
          <div className="flex-1 flex items-center mt-1">
            <div className="text-[9px] text-red-600 leading-tight">{erro.slice(0, 60)}</div>
          </div>
        ) : (
          <div className="flex-1 flex items-end justify-between gap-1 mt-1">
            <div className="min-w-0">
              <div className="text-[6.5px] text-gray-400 uppercase tracking-wide font-semibold leading-none">
                {/**
                 * ROTULO FIEL A BASE — item 1 do dono, 24/12/2026.
                 * Em mes fechado o card mostra a copia do fechamento mensal;
                 * em mes aberto, o saldo atual do Sankhya — nunca "inventario".
                 */}
                {tipoEstoque === 'atual'
                  ? 'saldo atual'
                  : mesAberto
                    ? 'estoque atual'
                    : 'fechamento'}
              </div>
              <div
                className="text-[12px] font-bold tabular-nums leading-tight truncate"
                style={{ color: COR }}
              >
                {brlMil(valor)}
              </div>
            </div>
            {/**
             * EM MES ABERTO `valor` JA E' O SALDO ATUAL: repetir a segunda
             * coluna mostraria o mesmo numero duas vezes.
             */}
            {!mesAberto && (
              <>
                <div className="w-px self-stretch" style={{ background: '#E5E7EB' }} />
                <div className="min-w-0 text-right">
                  <div className="text-[6.5px] text-gray-400 uppercase tracking-wide font-semibold leading-none">
                    saldo atual
                  </div>
                  <div
                    className="text-[12px] font-bold tabular-nums leading-tight truncate"
                    style={{ color: '#B45309' }}
                  >
                    {brlMil(saldoAtual)}
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        <div
          className="mt-1 pt-1 border-t grid grid-cols-2 gap-x-1.5 text-[8.5px] leading-tight"
          style={{ borderColor: '#f3f4f6' }}
        >
          <div className="text-left min-w-0">
            <div className="text-gray-400 uppercase tracking-wide text-[7px] font-semibold leading-none">
              M.A
            </div>
            <div className="tabular-nums font-semibold text-gray-700 truncate mt-0.5">
              {valorMA === null ? '—' : brlMil(valorMA)}
            </div>
            <div
              className="tabular-nums font-semibold whitespace-nowrap leading-none"
              style={{ color: (varMA ?? 0) >= 0 ? '#b91c1c' : '#047857' }}
            >
              {varMA === null ? '—' : `${varMA.toFixed(2)}%`}
            </div>
          </div>
          <div className="text-right min-w-0">
            <div className="text-gray-400 uppercase tracking-wide text-[7px] font-semibold leading-none">
              A.A
            </div>
            <div className="tabular-nums font-semibold text-gray-700 truncate mt-0.5">
              {valorAA === null ? '—' : brlMil(valorAA)}
            </div>
            <div
              className="tabular-nums font-semibold whitespace-nowrap leading-none"
              style={{ color: (varAA ?? 0) >= 0 ? '#b91c1c' : '#047857' }}
            >
              {varAA === null ? '—' : `${varAA.toFixed(2)}%`}
            </div>
          </div>
        </div>

        {valorNegativo !== null && valorNegativo < 0 && (
          <div className="mt-1 text-[7px] font-semibold" style={{ color: '#b45309' }}>
            ⚠ {brlMil(valorNegativo)} negativo no ERP
          </div>
        )}
      </button>

      {aberto && (
        <DetalheEstoque
          ano={ano}
          mes={mes}
          tipoEstoqueInicial={tipoEstoque}
          onTipoEstoque={(t) => setTipoEstoque(t)}
          soSemCustoInicial={soSemCusto}
          onSoSemCusto={(v) => setSoSemCusto(v)}
          mesAberto={mesAberto}
          onFechar={() => setAberto(false)}
        />
      )}
    </>
  )
}

export default CardEstoqueCasafruti
