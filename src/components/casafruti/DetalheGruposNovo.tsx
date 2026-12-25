import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  X,
  Loader2,
  ChevronDown,
  Download,
  FileText,
  Table2,
  Search,
  Columns3,
  Wrench,
} from 'lucide-react'
import { GridConfiguravel, type ColunaGrid } from '@/components/common/GridConfiguravel'
import { PainelCorrigirCusto } from '@/components/casafruti/PainelCorrigirCusto'
import { PainelTodosSemCusto } from '@/components/casafruti/PainelTodosSemCusto'
import { PainelForaPadrao } from '@/components/casafruti/PainelForaPadrao'
import { cn } from '@/lib/utils'
import pb from '@/lib/pocketbase/client'
import { MarcaCasaFrutti, LogoCasaFrutti } from '@/components/casafruti/LogoCasaFrutti'
import { Relogio } from '@/components/common/Relogio'
import { NuvemCarregando } from '@/components/casafruti/NuvemCarregando'
import { BarraProgresso } from '@/components/casafruti/BarraProgresso'
/**
 * DETALHE DE GRUPOS — LAYOUT N1 / N2 / N3 (02/12/2026)
 * =====================================================
 *
 * Substitui o `DetalheGrupo` antigo pela camada visual dos três níveis:
 *
 *   N1 · Grupos      → R$ Mês · R$ A.A · % Var A.A · R$ M.A · % Var M.A
 *   N2 · Subgrupos   → + Participação · + Δ Visual · + qtd de subgrupos
 *   N3 · Produtos    → grade completa com Qtd, Custo méd., Venda méd.,
 *                      % Part., R$ CMV, % CMV (escala de calor)
 *
 * CONSULTA PRESERVADA
 * -------------------
 * Usa exatamente as rotas que já existiam:
 *   /backend/v1/casafruti/grupos-arvore?ano&mes&nivel=pai&tipo=
 *   /backend/v1/casafruti/grupos-arvore?ano&mes&nivel=filho&pai=&tipo=
 * Nenhuma query nova, nenhum TOP novo, nenhuma regra de valor nova.
 *
 * O que mudou é só a camada visual — mais os rótulos de escopo, que o dono
 * apontou como errados no nível 2 ("240 produtos" numa tela de subgrupos).
 */
const brl = (v?: number | null) =>
  v === null || v === undefined
    ? '—'
    : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const num = (v?: number | null, d = 0) =>
  v === null || v === undefined
    ? '—'
    : v.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d })
/**
 * PERCENTUAL SEMPRE COM 2 CASAS — item h4 (02/12/2026)
 * ====================================================
 * O DONO: "o padrão/default para exibir campos com valor em % em todo o
 * sistema deve ser com 2 casas decimais. Exemplo: 49,77%".
 *
 * Antes o default era 1 casa e cada chamada decidia o seu. Na mesma tela
 * apareciam "48,1%" e "49,99%", como se fossem grandezas diferentes.
 * Agora o default é 2 — quem quiser menos precisa pedir explicitamente.
 */
const pct = (v?: number | null, d = 2) =>
  v === null || v === undefined
    ? '—'
    : `${v.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d })}%`
/**
 * % CMC SEM SENTIDO — 23/12/2026
 * ==============================
 * O DONO viu `OUTROS` com **166.087,34%** de % CMC no N1 de dez/2026.
 *
 * MEDIDO: `OUTROS` tem R$ 1.081,44 de faturamento e R$ 1.796.134,98 de CMC.
 * Não é erro de conta — é a definição do grupo: compra-se no grupo de topo e
 * vende-se no subgrupo, então um grupo com quase nenhuma venda e muita compra
 * produz qualquer percentual. Os outros 11 grupos ficam entre 18% e 129%,
 * faixa normal de varejo alimentar.
 *
 * O número está CERTO e o dono decidiu (21/12) **não excluir** o grupo. Mas
 * exibir 166.087% não informa nada e faz o resto da coluna parecer errado —
 * quem lê perde tempo investigando um número que já se sabe correto.
 *
 * REGRA: acima de `CORTE_PCT_ABSURDO` o percentual não é exibido; mostra "—".
 * O R$ CMC e o R$ Mês continuam visíveis, então a informação que importa
 * (o valor comprado) permanece na tela. Nada é escondido, só o quociente que
 * não tem leitura.
 */
const CORTE_PCT_ABSURDO = 1000
const pctRazao = (v?: number | null, d = 2) => {
  if (v === null || v === undefined) return '—'
  if (Math.abs(v) > CORTE_PCT_ABSURDO) return '—'
  return pct(v, d)
}
/**
 * VARIAÇÃO EM PONTOS PERCENTUAIS — 07/12/2026
 * ==========================================
 * O DONO (item 1a): "o rodapé das colunas 'Var a.a (p.p)' e 'Var M.A (p.p)'
 * nos níveis 1 e 2 não estão exibindo a variação em p.p".
 *
 * CAUSA: o rodapé formatava esses dois valores com `pct()`, que SEMPRE
 * acrescenta "%". No CMV a variação é uma DIFERENÇA entre duas taxas — 48,1%
 * contra 49,99% dá -1,89 **pontos percentuais**, não -1,89 por cento.
 *
 * As células da tabela já usavam `VarChip ... sufixo=" pp"`; só o rodapé
 * ficou com o símbolo errado. Aqui o sufixo acompanha o modo do card.
 */
const pp = (v?: number | null, d = 2) =>
  v === null || v === undefined
    ? '—'
    : `${v.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d })} pp`
const sinal = (v?: number | null) => (v === null || v === undefined ? '—' : v > 0 ? '+' : '')
/* ---------------------------------------------------------------- VISUAIS */
/** variação sempre com cor + seta + sinal (WCAG 1.4.1) */
/**
 * CHIP DE VARIAÇÃO — com sufixo configurável
 * ------------------------------------------
 * Granza (faturamento, cupons) usa "%". TAXA (CMV) usa " pp" — pontos
 * percentuais (item 6a do dono). A seta e a cor continuam iguais; muda o
 * sufixo para o número não ser lido como variação relativa.
 */
function VarChip({
  v,
  compacto,
  sufixo = '%',
}: {
  v?: number | null
  compacto?: boolean
  sufixo?: string
}) {
  const fmt = (x?: number | null) =>
    x === null || x === undefined
      ? '—'
      : x.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + sufixo
  if (v === null || v === undefined || v === 0) {
    return (
      <span
        className={cn(
          'inline-flex items-center gap-1 rounded-md font-semibold',
          compacto ? 'px-1.5 py-0.5 text-[10.5px]' : 'px-2 py-0.5 text-[11.5px]',
        )}
        style={{ color: '#92400E', background: '#FFFBEB' }}
      >
        {fmt(v)}
      </span>
    )
  }
  const pos = v > 0
  const cor = pos ? '#15803D' : '#B91C1C'
  const bg = pos ? '#ECFDF5' : '#FEF2F2'
  const Seta = pos ? ArrowUp : ArrowDown
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-md font-semibold tabular-nums',
        compacto ? 'px-1.5 py-0.5 text-[10.5px]' : 'px-2 py-0.5 text-[11.5px]',
      )}
      style={{ color: cor, background: bg }}
    >
      <Seta className="w-2.5 h-2.5" strokeWidth={3} aria-hidden="true" />
      {sinal(v)}
      {fmt(v)}
    </span>
  )
}
/** escala de calor do % CMV — o número está sempre impresso, a cor é reforço */
function CmvCelula({ valor }: { valor?: number | null }) {
  if (valor === null || valor === undefined) return <span>{'—'}</span>
  const bg = valor < 50 ? '#ECFDF5' : valor <= 60 ? '#FFFBEB' : '#FEF2F2'
  return (
    <span
      className="inline-block px-1.5 py-0.5 rounded-md font-semibold tabular-nums text-[11px]"
      style={{ background: bg, color: '#0F172A' }}
    >
      {pct(valor, 2)}
    </span>
  )
}
/** micro-barra de participação */
function MicroBarra({ pctValor, maximo }: { pctValor: number; maximo: number }) {
  const w = maximo ? (pctValor / maximo) * 100 : 0
  return (
    <span className="inline-flex items-center gap-2 justify-end">
      <span
        className="inline-block h-[5px] w-11 rounded-full overflow-hidden shrink-0"
        style={{ background: '#E8EDEB' }}
        aria-hidden="true"
      >
        <span
          className="block h-full rounded-full"
          style={{ width: Math.max(2, w) + '%', background: '#1F7A4D' }}
        />
      </span>
      <span className="tabular-nums text-[11px] font-semibold min-w-[48px] text-right">
        {pct(pctValor, 2)}
      </span>
    </span>
  )
}
/** Δ visual — barra divergente a partir do centro */
function DeltaVisual({ v }: { v?: number | null }) {
  const valor = v || 0
  const max = 30
  const w = Math.min(50, (Math.abs(valor) / max) * 50)
  const cor = valor > 0 ? '#15803D' : valor < 0 ? '#B91C1C' : '#C4CDC9'
  return (
    <span className="inline-flex justify-center w-full" aria-hidden="true">
      <span
        className="relative block h-[14px] w-[84px] rounded overflow-hidden"
        style={{ background: '#F1F4F3' }}
      >
        <span
          className="absolute top-[2px] bottom-[2px]"
          style={{
            background: cor,
            borderRadius: 3,
            ...(valor >= 0
              ? { left: '50%', width: (valor === 0 ? 1 : w) + '%' }
              : { right: '50%', width: w + '%' }),
          }}
        />
        <span className="absolute top-0 bottom-0 left-1/2 w-px" style={{ background: '#D7DEDB' }} />
      </span>
    </span>
  )
}
/* ---------------------------------------------------------------- TIPOS */
type Nivel = 1 | 2 | 3
interface LinhaGrupo {
  codgrupo: number
  grupo: string
  faturamento_mes: number
  faturamento_aa: number
  faturamento_ma: number
  var_aa: number | null
  var_ma: number | null
  cmv_mes: number | null
  cmv_aa: number | null
  cmv_ma: number | null
  cupons_mes: number
  ticket_mes: number | null
  preco_mes: number | null
  qtd_mes?: number
  qtdSubgrupos?: number
  [k: string]: any
}
const TTL = 6 * 60 * 60 * 1000
/**
 * CACHE DO FRONT E O PRINT DE VALOR ANTIGO — 02/12/2026
 * ====================================================
 * O dono mandou um print com "R$ 14.288.752,21 · 9 grupos" DEPOIS de eu ter
 * corrigido o backend para devolver 12 grupos e R$ 17.871.539,55.
 *
 * A causa não era o backend: aqui guardo a resposta por 6 h em localStorage,
 * então a tela continuava servindo o payload velho mesmo com o servidor
 * certo. Enquanto o valor do cache não mudar de CHAVE, a correção nunca
 * aparece para quem já abriu a tela.
 *
 * `SCHEMA_CACHE` é a válvula: sobe quando a FORMA do payload muda (campo
 * novo, correção de cálculo). Todo cache anterior é descartado e a tela
 * busca de novo. Foi assim que o CMV ficou em 47,45% na tela do dono mesmo
 * com a rota já devolvendo 37,94%.
 */
/**
 * INVALIDAÇÃO DO CACHE DO NAVEGADOR — 04/12/2026
 * ==============================================
 * Subiu para v4 porque hoje o payload de TODOS os níveis mudou:
 *   · custo passou a vir de `casafruti_custo` com regra de data;
 *   · cupom e ticket por grupo passaram a vir nulos;
 *   · rodapé do nível 3 ganhou A.A e M.A.
 *
 * Sem o bump, o navegador serve a resposta de antes (cache de 6 h) e a tela
 * mostra "0 subgrupos" mesmo com a rota devolvendo 6 — o usuário vê dado
 * velho e reporta como bug. A chave TEM de subir na mesma entrega que muda a
 * forma do dado.
 */
/**
 * v5 — 04/12/2026
 * O nível 3 mudou (leitura paginada + custo da tabela local). Sem o bump, o
 * navegador serve a resposta antiga e o usuário vê o mesmo erro que eu disse
 * ter corrigido.
 */
const SCHEMA_CACHE = 'v9'
async function buscar(url: string): Promise<any> {
  const chave = 'casafruti_novo:' + SCHEMA_CACHE + ':' + url
  try {
    const bruto = window.localStorage.getItem(chave)
    if (bruto) {
      const obj = JSON.parse(bruto)
      if (obj && Date.now() - obj.em < TTL) return obj.dados
    }
  } catch (_) {
    /* cache é otimização, nunca bloqueio */
  }
  const r = await pb.send(url, { method: 'GET' })
  /**
   * NÃO GUARDAR RESPOSTA VAZIA — 04/12/2026
   * =======================================
   * Se a rota responder com lista vazia por um instante (carga em andamento,
   * erro transitório do ERP), gravar isso deixa a tela mostrando "0 subgrupos"
   * por 6 horas. Lista vazia não é cache: é ausência de dado.
   */
  const lista = r?.grupos || r?.produtos
  const temConteudo = Array.isArray(lista) ? lista.length > 0 : true
  if (temConteudo) {
    try {
      window.localStorage.setItem(chave, JSON.stringify({ em: Date.now(), dados: r }))
    } catch (_) {
      /* quota */
    }
  }
  return r
}
/* ---------------------------------------------------------------- DERIVAÇÃO DE PRODUTO */
/**
 * O backend `grupo-produtos` pode não devolver `custo_medio_mes`,
 * `venda_media_mes` nem `cmv_reais_mes`. O componente antigo derivava:
 *
 *   vendaMedia = faturamento ÷ quantidade  (é o `preco_mes` do ERP)
 *   custoMedio = vendaMedia × (% CMV ÷ 100)
 *   R$ CMV     = custoMedio × quantidade
 *
 * Repito a mesma regra aqui, sem inventar número: se faltar a base, devolve
 * null e a célula mostra "—".
 */
function vendaMediaDe(p: any): number | null {
  if (p.venda_media_mes !== undefined && p.venda_media_mes !== null) return p.venda_media_mes
  if (p.preco_mes !== undefined && p.preco_mes !== null) return p.preco_mes
  const fat = Number(p.faturamento_mes) || 0
  const q = Number(p.qtd_mes) || 0
  return fat && q ? fat / q : null
}
function custoMedioDe(p: any): number | null {
  if (p.custo_medio_mes !== undefined && p.custo_medio_mes !== null) return p.custo_medio_mes
  const vm = vendaMediaDe(p)
  const cmv = p.cmv_mes
  if (vm === null || cmv === null || cmv === undefined) return null
  return vm * (Number(cmv) / 100)
}
/**
 * R$ de custo de um período (aa/ma) de uma linha do nível 3.
 * Usa `custo_aa`/`custo_ma` quando a rota manda; senão reconstrói pelo
 * percentual do período × faturamento do período. Item h (05/12/2026).
 */
function cmvReaisDePeriodo(p: any, per: 'aa' | 'ma'): number | null {
  const direto = per === 'aa' ? p?.custo_aa : p?.custo_ma
  if (direto !== undefined && direto !== null) return Number(direto)
  const pct = per === 'aa' ? p?.cmv_aa : p?.cmv_ma
  const fat = Number(per === 'aa' ? p?.faturamento_aa : p?.faturamento_ma) || 0
  if (pct !== undefined && pct !== null && fat) return (Number(pct) / 100) * fat
  return null
}
function cmvReaisDe(p: any): number | null {
  if (p.cmv_reais_mes !== undefined && p.cmv_reais_mes !== null) return p.cmv_reais_mes
  const cm = custoMedioDe(p)
  const q = Number(p.qtd_mes) || 0
  if (cm !== null && q) return cm * q
  const pctCmv = p.cmv_mes
  const fat = Number(p.faturamento_mes) || 0
  if (pctCmv !== null && pctCmv !== undefined && fat) return (Number(pctCmv) / 100) * fat
  return null
}
function cmvPctDe(p: any): number | null {
  if (p.cmv_pct !== undefined && p.cmv_pct !== null) return p.cmv_pct
  if (p.cmv_mes !== undefined && p.cmv_mes !== null) return p.cmv_mes
  const fat = Number(p.faturamento_mes) || 0
  const cmv = cmvReaisDe(p)
  return fat && cmv !== null ? (cmv / fat) * 100 : null
}
/* ---------------------------------------------------------------- PEÇAS DE UI */
const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez']
/** botão de filtro — abre popover, mostra estado ativo */
function CtrlBtn({
  rotulo,
  valor,
  pilula,
  badge,
  ponto,
  aberto,
  onClick,
}: {
  rotulo?: string
  valor: string
  pilula?: string
  badge?: number
  ponto?: boolean
  aberto: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-haspopup="dialog"
      aria-expanded={aberto}
      className="h-9 inline-flex items-center gap-1.5 px-2.5 rounded-lg bg-white text-[12.5px] hover:bg-gray-50 shrink-0"
      style={{ border: '1px solid ' + (aberto ? '#1F7A4D' : '#E5E7EB') }}
    >
      {rotulo && <span className="text-gray-500">{rotulo}</span>}
      <span className="font-semibold">{valor}</span>
      {pilula && (
        <span
          className="h-[19px] min-w-[19px] px-1 rounded-full text-[10.5px] font-bold grid place-items-center"
          style={{ background: '#F1F8F4', color: '#1F7A4D', border: '1px solid #CFE6DA' }}
        >
          {pilula}
        </span>
      )}
      {badge !== undefined && badge > 0 && (
        <span
          className="h-[18px] min-w-[18px] px-1 rounded-full text-[10.5px] font-bold grid place-items-center text-white"
          style={{ background: '#1F7A4D' }}
        >
          {badge}
        </span>
      )}
      {ponto && <span className="w-1.5 h-1.5 rounded-full" style={{ background: '#1F7A4D' }} />}
      <ChevronDown className="w-3 h-3 text-gray-400" />
    </button>
  )
}
/** popover flutuante ancorado */
function MenuFlutuante({
  aoFechar,
  titulo,
  largura = 280,
  ancora,
  children,
}: {
  aoFechar: () => void
  titulo: string
  largura?: number
  ancora?: HTMLDivElement | null
  children: React.ReactNode
}) {
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: 20, top: 120 })
  useEffect(() => {
    if (ancora) {
      const r = ancora.getBoundingClientRect()
      setPos({ left: r.left + 20, top: r.bottom + 2 })
    }
  }, [ancora])
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Escape') aoFechar()
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [aoFechar])
  return (
    <>
      <div className="fixed inset-0 z-[95]" onClick={aoFechar} aria-hidden="true" />
      <div
        className="fixed z-[96] rounded-xl bg-white overflow-hidden"
        style={{
          left: pos.left,
          top: pos.top,
          width: largura,
          border: '1px solid #E5E7EB',
          boxShadow: '0 16px 40px -8px rgba(15,23,42,.22), 0 4px 12px rgba(15,23,42,.06)',
        }}
        role="dialog"
        aria-label={titulo}
      >
        <div
          className="px-3 py-2 text-[10px] font-bold uppercase tracking-wide text-gray-400"
          style={{ borderBottom: '1px solid #F1F4F3' }}
        >
          {titulo}
        </div>
        {children}
      </div>
    </>
  )
}
function MenuItem({
  icone,
  cor,
  fundo,
  titulo,
  desc,
  onClick,
}: {
  icone: React.ReactNode
  cor: string
  fundo: string
  titulo: string
  desc: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      role="menuitem"
      className="w-full text-left px-3 py-2 hover:bg-gray-50"
    >
      <span className="flex items-center gap-2.5">
        <span
          className="w-[30px] h-[30px] rounded-lg grid place-items-center shrink-0"
          style={{ background: fundo, color: cor }}
        >
          {icone}
        </span>
        <span className="text-[12.5px] font-semibold text-gray-900">{titulo}</span>
      </span>
      <span className="block text-[11px] text-gray-400 mt-0.5 pl-[40px]">{desc}</span>
    </button>
  )
}
function ChipFiltro({ texto, onRemover }: { texto: string; onRemover: () => void }) {
  return (
    <span
      className="h-[26px] inline-flex items-center gap-1.5 pl-2.5 pr-1.5 rounded-full text-[11.5px]"
      style={{ background: '#F1F8F4', border: '1px solid #CFE6DA', color: '#14532D' }}
    >
      {texto}
      <button
        type="button"
        onClick={onRemover}
        className="w-4 h-4 rounded-full grid place-items-center hover:bg-[#DCEFE4]"
        aria-label={'Remover filtro ' + texto}
      >
        <X className="w-2.5 h-2.5" />
      </button>
    </span>
  )
}
/** GRÁFICO DE BARRAS HORIZONTAIS — item 0d, sem biblioteca */
function GraficoBarras({
  linhas,
  rotuloCampo,
  valorCampo,
  total,
  onAbrir,
}: {
  linhas: any[]
  rotuloCampo: 'grupo' | 'produto'
  valorCampo: (g: any) => number
  total: number
  onAbrir: (g: any) => void
}) {
  if (!linhas.length) {
    return <div className="py-10 text-center text-[12px] text-gray-400">Nada para exibir.</div>
  }
  /**
   * ESCALA DO GRÁFICO — CORRIGIDO 02/12/2026 (item 1b)
   * ==================================================
   * O DONO: "o gráfico exibe valores diferentes dos dados das tabelas".
   *
   * CAUSA: eu normalizava a barra pelo MAIOR valor da lista
   * (`v / max`). Com isso, a maior linha sempre desenhava 100% — mesmo tendo
   * 30% de participação. O número ao lado estava certo, mas a BARRA dizia
   * outra coisa, e a leitura visual contradizia a tabela.
   *
   * AGORA a barra é a PARTICIPAÇÃO da linha sobre o TOTAL do nível — a mesma
   * conta que a coluna "% Part." da tabela faz. A linha que tem 30% de
   * participação desenha exatamente 30% de barra.
   */
  const maximo = total || 1
  return (
    <div className="rounded-xl bg-white p-4 space-y-1.5" style={{ border: '1px solid #E5E7EB' }}>
      {linhas.map((g) => {
        const v = valorCampo(g)
        const w = (v / maximo) * 100
        const part = total ? (v / total) * 100 : 0
        const nome = g[rotuloCampo] || g.grupo || g.produto || '—'
        const clickavel = rotuloCampo === 'grupo'
        return (
          <div
            key={String(g.codgrupo ?? g.codprod)}
            className={
              'flex items-center gap-3 px-2 py-1.5 rounded-lg ' +
              (clickavel ? 'cursor-pointer hover:bg-[#EAF4EE]' : '')
            }
            onClick={clickavel ? () => onAbrir(g) : undefined}
            role={clickavel ? 'button' : undefined}
            tabIndex={clickavel ? 0 : undefined}
            onKeyDown={
              clickavel
                ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      onAbrir(g)
                    }
                  }
                : undefined
            }
          >
            <span className="w-[220px] shrink-0 truncate text-[12px] font-semibold text-gray-900">
              {nome}
            </span>
            <span
              className="flex-1 h-5 rounded-md overflow-hidden"
              style={{ background: '#F1F4F3' }}
            >
              <span
                className="block h-full rounded-md"
                style={{ width: Math.max(1, w) + '%', background: '#1F7A4D' }}
              />
            </span>
            <span className="w-[130px] text-right tabular-nums text-[12px] font-semibold text-gray-900 shrink-0">
              {v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
            </span>
            <span className="w-[62px] text-right tabular-nums text-[11px] text-gray-500 shrink-0">
              {part.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%
            </span>
          </div>
        )
      })}
    </div>
  )
}
/* ---------------------------------------------------------------- COMPONENTE */
export function DetalheGruposNovo({
  tipo,
  tituloCard,
  periodo,
  comparativos,
  ano,
  mes,
  onFechar,
  kpis,
}: {
  tipo: string
  tituloCard: string
  periodo: string
  comparativos?: { aa?: string; ma?: string }
  ano: number
  mes: number
  onFechar: () => void
  /** KPIs do card — fonte do total para métricas de contagem (cupons/ticket/preço) */
  kpis?: any
}) {
  const [nivel, setNivel] = useState<Nivel>(1)
  const [pai, setPai] = useState<LinhaGrupo | null>(null)
  const [filho, setFilho] = useState<LinhaGrupo | null>(null)
  const [pais, setPais] = useState<LinhaGrupo[] | null>(null)
  const [filhos, setFilhos] = useState<LinhaGrupo[] | null>(null)
  const [produtos, setProdutos] = useState<any[] | null>(null)
  const [carregando, setCarregando] = useState(true)
  /**
   * DATA DA ÚLTIMA ATUALIZAÇÃO DOS DADOS — item (a3), 16/12/2026
   * ===========================================================
   * Vem da rota leve da nuvem (`atualizado_em`) e aparece sob o título da
   * caixa verde. Fica vazia até a primeira resposta — nunca mostro data
   * estimada. É o `updated` mais recente de `produto_metricas` do período,
   * convertido de UTC para BRT.
   */
  const [atualizadoEm, setAtualizadoEm] = useState<string>('')
  /**
   * BUSCA A DATA DA ÚLTIMA ATUALIZAÇÃO — item (a3), 16/12/2026
   * =========================================================
   * A rota leve da nuvem (`?nuvem=1`) já é chamada em todos os níveis e custa
   * poucos milissegundos; ela agora devolve `atualizado_em`. Uma chamada por
   * mudança de período/loja basta — e o valor é o mesmo para os três níveis,
   * porque todos leem a mesma base (`casafruti_produto_metricas`).
   *
   * Formato exibido: `16/12/2026 02:24` em BRT (UTC-3), como todo horário do
   * PGE. O backend manda em UTC; a conversão é feita aqui.
   */
  const [atualizadoBruto, setAtualizadoBruto] = useState<string>('')
  const [erro, setErro] = useState('')
  const [segundos, setSegundos] = useState(0)
  /**
   * FLAGS DECLARADAS NO TOPO — 03/12/2026 (correção de TELA BRANCA)
   * ===============================================================
   * DEFEITO QUE EU CAUSEI (v0.0.1554-1556): declarei `ehCmv`/`ehCupons`/
   * `ehTicket`/`ehPreco` DEPOIS dos `useMemo` que as usam (`lista` na linha
   * ~832 e `totais`). Em JavaScript isso não é `undefined`, é exceção:
   *
   *   ReferenceError: Cannot access 'ehCmv' before initialization
   *
   * O app ia para TELA BRANCA ao abrir qualquer card. O build NÃO pega
   * (esbuild não simula execução) e o typecheck TAMBÉM não (é erro de
   * runtime, não de tipo). Só a validação na tela pegou.
   *
   * Ficam aqui, acima de todo hook que dependa delas.
   */
  const ehCmv = tipo === 'cmv'
  /** card FATURAMENTO — unico onde as colunas R$ CMV e R$ CMC existem (CFAT 21/12) */
  const ehFat = tipo === 'faturamento'
  const ehCupons = tipo === 'cupons'
  const ehTicket = tipo === 'ticket'
  const ehPreco = tipo === 'preco'
  /**
   * FILTROS FUNCIONAIS — 02/12/2026
   * ==============================
   * O dono: "os filtros do nível 1, 2 e 3 não foram inseridos conforme o
   * mockup e não estão editáveis".
   *
   * Antes eu desenhei os controles como TEXTO estático (span), sem estado e
   * sem menu. Agora cada um tem estado próprio, popover e efeito real:
   *
   *   · Loja          → filtra por empresa (neutralizado quando o backend
   *                     devolve consolidado, ver observação na UI)
   *   · Período       → mês/ano; recarrega o nível atual
   *   · Comparação    → A.A + M.A | Só A.A | Só M.A
   *   · CMV           → faixa 0–100% com dois cursores
   *   · Variação      → Todas | Quedas | Crescimento
   *   · Mais filtros  → amplitude de R$ Mês (mín/máx)
   *
   * ESTADO INICIAL DA VARIAÇÃO = "Todas". Quedas só quando o usuário escolhe:
   * ocultar linhas sem ação explícita induz decisão sobre base parcial.
   */
  /**
   * ÚLTIMO FILTRO POR USUÁRIO — item 1 (02/12/2026)
   * ==============================================
   * O DONO: "todas as telas do app sempre persistam/reexibam o último filtro
   * utilizado, persistindo por usuário logado".
   *
   * A chave leva a IDENTIDADE de quem está logado (e-mail, igual à grade de
   * colunas) e o NOME DA TELA. Sem o e-mail, duas pessoas no mesmo navegador
   * herdariam o filtro uma da outra.
   *
   * A restauração acontece no `useState` inicial — ANTES do primeiro fetch —
   * senão a tela carrega com o padrão, dispara uma consulta pesada no ERP e
   * depois troca: o usuário vê o filtro "voltar sozinho" e paga o tempo duas
   * vezes.
   */
  function lerFiltro(chave: string): any | null {
    try {
      let quem = 'anon'
      const u = (window as any).__pgeUserEmail
      if (u) quem = String(u).toLowerCase()
      else {
        const br = localStorage.getItem('pocketbase_auth')
        if (br) {
          const j = JSON.parse(br)
          const e = j?.model?.email || j?.record?.email
          if (e) quem = String(e).toLowerCase()
        }
      }
      const bruto = localStorage.getItem('filtro:' + quem + '@' + chave)
      return bruto ? JSON.parse(bruto) : null
    } catch (_) {
      return null
    }
  }
  const CHAVE_FILTRO = 'casafruti-grupos-' + tipo
  const salvo = lerFiltro(CHAVE_FILTRO) || {}
  const [fLoja, setFLoja] = useState<number[]>(salvo.fLoja || [])
  const [fAno, setFAno] = useState<number>(salvo.fAno || ano)
  const [fMes, setFMes] = useState<number>(salvo.fMes || mes)
  /**
   * DATA DA ÚLTIMA ATUALIZAÇÃO — busca e converte para BRT, item (a3), 16/12/2026
   * ============================================================================
   * Fica DEPOIS de `fAno`/`fMes` porque depende deles: declarado antes, o
   * typecheck barra com TS2448 ("used before its declaration") — foi o erro
   * que a primeira tentativa produziu.
   *
   * A rota leve da nuvem custa poucos milissegundos e devolve `atualizado_em`
   * (o `updated` mais recente de `produto_metricas` do período). O valor é o
   * mesmo nos três níveis, porque todos leem a mesma base.
   */
  useEffect(() => {
    let vivo = true
    const q = new URLSearchParams({ ano: String(fAno), mes: String(fMes), tipo: 'cmv', nuvem: '1' })
    pb.send('/backend/v1/casafruti/grupos-arvore?nivel=pai&' + q.toString(), { method: 'GET' })
      .then((r: any) => {
        if (!vivo) return
        const bruto = String(r?.atualizado_em || '')
        if (!bruto) return
        setAtualizadoBruto(bruto)
        try {
          const d = new Date(bruto.replace(' ', 'T'))
          if (isNaN(d.getTime())) return
          const brt = new Date(d.getTime() - 3 * 60 * 60 * 1000)
          const p2 = (x: number) => String(x).padStart(2, '0')
          setAtualizadoEm(
            p2(brt.getUTCDate()) +
              '/' +
              p2(brt.getUTCMonth() + 1) +
              '/' +
              brt.getUTCFullYear() +
              ' ' +
              p2(brt.getUTCHours()) +
              ':' +
              p2(brt.getUTCMinutes()),
          )
        } catch (eConv) {
          /* data em formato inesperado: a linha não aparece, nunca invento */
          setAtualizadoBruto('')
        }
      })
      .catch(() => {})
    return () => {
      vivo = false
    }
  }, [fAno, fMes])

  const [fComparacao, setFComparacao] = useState<'ambos' | 'aa' | 'ma'>(
    salvo.fComparacao || 'ambos',
  )
  const [fCmvMin, setFCmvMin] = useState<number>(salvo.fCmvMin ?? 0)
  /**
   * PRODUTOS SEM CUSTO — item a (03/12/2026)
   * Quando marcado, a grade é substituída pela lista de produtos vendidos no
   * mês sem custo cadastrado no ERP, com a faixa de preço das entradas.
   */
  const [fSemCusto, setFSemCusto] = useState<boolean>(false)
  /**
   * ETAPAS REAIS DO CARREGAMENTO — itens b e d/c (09/12/2026)
   * =======================================================
   * `1` = pedindo a rota · `2` = respondendo · `3` = montando a grade.
   * A `BarraProgresso` transforma isso em percentual EXATO, em vez da
   * estimativa por tempo que parava em 92%.
   */
  const [etapaCarga, setEtapaCarga] = useState<number>(1)
  const [detalheCarga, setDetalheCarga] = useState<string>('')
  /**
   * MESES DE BUSCA NAS ENTRADAS DE NF — item d (09/12/2026)
   * ======================================================
   * O DONO: "somente ao marcar o checkbox 'Mostrar só produtos sem custo'
   * exibir campo para digitar qtde de meses de busca de preços nas entradas
   * de NF". O padrão é 3, que é o que ele citou no item c.
   */
  const [mesesEntrada, setMesesEntrada] = useState<number>(3)
  /**
   * PARÂMETRO `sem_custo=1` NA ROTA — CFAT/CMV a,b,c (08/12/2026)
   * ============================================================
   * O DONO mandou três prints: com o filtro marcado, o grupo continuava
   * exibindo R$ 1.029.918,84 (o grupo inteiro).
   *
   * CAUSA: o filtro só escondia linhas no front. Os VALORES vinham da rota,
   * que agregava todos os produtos do grupo — o filtro não tinha como
   * "refazer a conta" só com os sem custo.
   *
   * Agora o front avisa a rota (`sem_custo=1`) e o backend devolve as
   * métricas calculadas apenas com os produtos de custo ≤ R$ 0,01.
   */
  const semCustoQ = fSemCusto ? '&sem_custo=1' : ''
  const [semCustoDados, setSemCustoDados] = useState<any[]>([])
  /**
   * TODOS SEM CUSTO — itens a e b do dono (17/12/2026).
   * Checkbox dentro de "faixa de CMV" + seletor de meses próprio (mesma
   * faixa 1..24, padrão 3 do filtro existente). Marcar ABRE a tela nova.
   */
  /**
   * TODOS SEM CUSTO — dois estados (item c, 18/12/2026).
   * O DONO: "ao marcar o checkbox 'todos sem custo' só aplicar o filtro após
   * clicar no botão aplicar".
   *  · `fTodosSemCusto` = a INTENÇÃO (o que está marcado na caixa)
   *  · `todosAplicado`  = o que a TELA está exibindo (só muda no Aplicar)
   */
  const [fTodosSemCusto, setFTodosSemCusto] = useState(false)
  const [todosAplicado, setTodosAplicado] = useState(false)
  const [mesesTodos, setMesesTodos] = useState<number>(3)
  /**
   * ENTRADAS FORA DO PADRÃO — bloco 3, 19/12/2026
   * ============================================
   * O DONO: "seção no filtro 'faixa de cmv' para exibir entradas fora do
   * padrão de preços e unidades (caso Rio 2)".
   *
   * O caso: em 16/12 uma NF trocou a unidade de caixa para unidade e o custo
   * do produto 18421 saltou de R$ 9,49 para R$ 102,71 (10,8x). O card do
   * Estoque ficou R$ 28 mil abaixo do Inventário por semanas, e ninguém viu.
   *
   * A seção lista o que a rota `/casafruti/custo-saltos` já detecta
   * diariamente (limite 3x, calibrado com 852 pares reais).
   */
  const [fForaPadrao, setFForaPadrao] = useState(false)
  /** o que a TELA exibe — só muda no Aplicar, igual ao todosAplicado */
  const [foraAplicado, setForaAplicado] = useState(false)
  /** meses que o painel varre (1 = só o mês da tela, até 12) */
  const [mesesSaltos, setMesesSaltos] = useState<number>(1)

  /**
   * ASSINATURA DA ÚLTIMA BUSCA DO NÍVEL 3 — TASK CFAT a, 13/12/2026
   * ==============================================================
   * O efeito de recarga do nível 3 (mais abaixo) roda quando um FILTRO muda,
   * mas não quando o nível acabou de abrir — `abrirFilho` já buscou com esses
   * mesmos filtros. Sem esta guarda, cada clique num subgrupo faria DUAS
   * requisições idênticas, e o nível 3 é a rota mais cara da tela.
   */
  const assinaturaN3 = useRef<string>('')
  const [semCustoCarregando, setSemCustoCarregando] = useState(false)
  const [fCmvMax, setFCmvMax] = useState<number>(salvo.fCmvMax ?? 100)
  const [fVariacao, setFVariacao] = useState<'todas' | 'quedas' | 'crescimento'>(
    salvo.fVariacao || 'todas',
  )
  const [fValorMin, setFValorMin] = useState<number | null>(salvo.fValorMin ?? null)
  const [fValorMax, setFValorMax] = useState<number | null>(salvo.fValorMax ?? null)
  /**
   * TIPO DE LOJA — item (a) do dono, 12/12/2026
   * ==========================================
   * NSS = loja que não existia no ano anterior (TGFPAR.AD_LOJANOVA = 'S')
   * SSS = loja existente (NVL(AD_LOJANOVA,'N') <> 'S')
   * TODAS = as duas
   *
   * A classificação vem da rota /backend/v1/casafruti/tipo-loja, que lê o
   * ERP (TSIEMP + TGFPAR) e mantém o espelho local `casafruti_loja_tipo`.
   */
  const [fTipoLoja, setFTipoLoja] = useState<'todas' | 'nss' | 'sss'>(salvo.fTipoLoja || 'todas')
  /* grava a cada mudança — nunca em efeito de montagem (evita sobrescrever
     com o padrão antes da restauração) */
  useEffect(() => {
    try {
      let quem = 'anon'
      const u = (window as any).__pgeUserEmail
      if (u) quem = String(u).toLowerCase()
      else {
        const br = localStorage.getItem('pocketbase_auth')
        if (br) {
          const j = JSON.parse(br)
          const e = j?.model?.email || j?.record?.email
          if (e) quem = String(e).toLowerCase()
        }
      }
      localStorage.setItem(
        'filtro:' + quem + '@' + CHAVE_FILTRO,
        JSON.stringify({
          fLoja,
          fAno,
          fMes,
          fComparacao,
          fCmvMin,
          fCmvMax,
          fVariacao,
          fValorMin,
          fValorMax,
          fTipoLoja,
        }),
      )
    } catch (_) {
      /* sem localStorage: segue sem persistir */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fLoja, fAno, fMes, fComparacao, fCmvMin, fCmvMax, fVariacao, fValorMin, fValorMax, fTipoLoja])
  /**
   * BUSCA DA LISTA DE PRODUTOS SEM CUSTO — item a (03/12/2026)
   * Só busca quando o checkbox é marcado. A rota devolve os produtos vendidos
   * no mês sem custo + maior/menor/média das entradas dos últimos 6 meses.
   */
  useEffect(() => {
    /**
     * A CONSULTA PESADA SÓ RODA NO NÍVEL 3 — 08/12/2026
     * ================================================
     * O DONO (CFAT a/b/c e CMV a/b/c): nos níveis 1 e 2 marcava "sem custo" e
     * ficava MUITO lento, sem nuvem e sem o recorte do nível atual.
     *
     * CAUSA: esta consulta (vendas do mês + entradas de 6 meses, 27 s) rodava
     * em QUALQUER nível, para os 712 produtos. Mas nos níveis 1 e 2 o que o
     * dono quer é VER OS GRUPOS com custo médio zerado — e isso o filtro local
     * faz na hora, com o dado que a grade já trouxe.
     *
     * Aqui a lista detalhada passa a ser exclusiva do nível 3, onde ela é o
     * conteúdo pedido. Níveis 1 e 2: filtro instantâneo, nuvem e barra
     * continuam aparecendo.
     */
    if (!fSemCusto || nivel !== 3) {
      setSemCustoDados([])
      setSemCustoCarregando(false)
      return
    }
    let vivo = true
    setSemCustoCarregando(true)
    ;(async () => {
      try {
        /**
         * LISTA FILTRADA PELO GRUPO ABERTO — 08/12/2026
         * ============================================
         * O DONO: "não está exibindo somente os produtos do nível atual, ou
         * seja, do grupo de produtos ou do subgrupo com custo médio zerado".
         *
         * A rota devolvia SEMPRE a lista global dos 712 produtos sem custo,
         * não importa em que grupo estivesse. Agora manda o recorte:
         *  · nível 2 → `pai`  (o grupo de produtos aberto)
         *  · nível 3 → `filho` (o subgrupo aberto)
         * No nível 1 não há grupo aberto, aí a lista vem completa.
         */
        const qp = new URLSearchParams({
          semCusto: 'lista',
          ano: String(fAno),
          mes: String(fMes),
          /* meses de busca nas entradas de NF — item d (09/12/2026) */
          meses: String(mesesEntrada || 3),
        })
        if (nivel >= 2 && pai?.codgrupo) {
          qp.set('pai', String(pai.codgrupo))
        }
        if (nivel >= 3 && (filho?.codgrupo || pai?.codgrupo)) {
          qp.set('filho', String(filho?.codgrupo || pai?.codgrupo))
        }
        const r = (await pb.send(`/backend/v1/casafruti/grupos-arvore?${qp.toString()}`, {
          method: 'GET',
        })) as any
        if (vivo) setSemCustoDados(r?.produtos || [])
      } catch (_) {
        if (vivo) setSemCustoDados([])
      } finally {
        if (vivo) setSemCustoCarregando(false)
      }
    })()
    return () => {
      vivo = false
    }
  }, [fSemCusto, fAno, fMes, nivel, pai])
  const [busca, setBusca] = useState('')
  /** 'tabela' | 'grafico' — item 0d */
  const [modo, setModo] = useState<'tabela' | 'grafico'>('tabela')
  /** painel de colunas aberto pela toolbar (item 1a) */
  const [colunasAberto, setColunasAberto] = useState(false)
  /** painel "Corrigir custo" na grade do N3 com o filtro sem custo — 25/12/2026 */
  const [corrigirAberto, setCorrigirAberto] = useState(false)
  /** qual popover está aberto: 'loja' | 'periodo' | 'comp' | 'cmv' | 'var' | 'mais' | 'export' | null */
  const [menu, setMenu] = useState<string | null>(null)
  /**
   * LOJAS DO FILTRO — CORRIGIDO 02/12/2026 (item 4)
   * =============================================
   * O DONO: "o filtro de loja na tela nível 1 dos cards CMV e faturamento não
   * exibe todas as lojas para seleção".
   *
   * CAUSA: `cliente.lojas` nascia `[]` e NADA o preenchia. O popover abria
   * com a lista vazia — só o "Selecionar todas" aparecia. Eu tinha escrito o
   * componente supondo que uma chamada de cliente já existente preencheria
   * esse estado, e ela nunca veio.
   *
   * CORREÇÃO: busco as lojas da rota que já existe (`/casafruti/desempenho`,
   * campo `lojas`) uma vez por abertura, e uso a lista real. Nada de lista
   * fixa no código: se abrir uma loja nova no ERP, ela aparece aqui.
   */
  const [lojasCli, setLojasCli] = useState<{ codemp: number; loja: string }[]>([])
  const [refLoja, setRefLoja] = useState<HTMLDivElement | null>(null)
  useEffect(() => {
    let vivo = true
    ;(async () => {
      try {
        const r: any = await buscar(`/backend/v1/casafruti/desempenho?ano=${fAno}&mes=${fMes}`)
        const arr = (r?.lojas || []) as any[]
        if (!vivo) return
        /**
         * NOME DA LOJA NO FILTRO — item 0.1 (04/12/2026)
         * =============================================
         * O DONO: "incluir loja 14 - Conde de Bonfim nos filtros das telas
         * que filtram lojas/empresas".
         *
         * MEDIDO: a rota de desempenho devolve o nome em `empresa`, não em
         * `loja`. O filtro lia `l.loja` — sempre vazio — e caía no fallback
         * `String(l.codemp)`. A lista chegava sem nome nenhum, e o filtro
         * exibia só o número.
         *
         * Loja 14 não estava sendo excluída: ela vem da rota como as outras.
         * Faltava o nome, e sem nome a lista fica inutilizável.
         */
        setLojasCli(
          arr
            .filter((l) => String(l.tipo || '').toUpperCase() !== 'CD')
            .map((l) => ({
              codemp: Number(l.codemp),
              loja: String(l.empresa || l.loja || l.nome || l.codemp),
            }))
            .sort((a, b) => a.codemp - b.codemp),
        )
      } catch (_) {
        /* sem lista: o popover mostra só "Selecionar todas" */
      }
    })()
    return () => {
      vivo = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fAno, fMes])
  const [aviso, setAviso] = useState('')
  const temFiltro =
    fCmvMin !== 0 ||
    fCmvMax !== 100 ||
    fVariacao !== 'todas' ||
    fValorMin !== null ||
    fValorMax !== null ||
    busca !== '' ||
    fMes !== mes ||
    fAno !== ano
  /** toast simples */
  useEffect(() => {
    if (!aviso) return
    const t = setTimeout(() => setAviso(''), 2600)
    return () => clearTimeout(t)
  }, [aviso])
  // cronômetro
  useEffect(() => {
    if (!carregando) {
      setSegundos(0)
      return
    }
    const t0 = Date.now()
    setSegundos(0)
    const t = setInterval(() => setSegundos(Math.floor((Date.now() - t0) / 1000)), 250)
    return () => clearInterval(t)
  }, [carregando])
  /* nível 1 — grupos pai */
  /**
   * BUSCA DE GRUPOS RESPEITANDO O FILTRO DE LOJA — 08/12/2026
   * =======================================================
   * O DONO reportou DUAS VEZES (CFAT a e CMV a): "o filtro lojas nao esta
   * filtrando". A causa nunca foi o controle: nos niveis 1 e 2 a linha e um
   * GRUPO agregado, sem `codemp`, entao o filtro local (`g.codemp`) nunca
   * casava e era ignorado em silencio.
   *
   * MEDIDO no backend: `grupos-arvore?...&empresa=13` devolve R$ 1.772.090,79
   * enquanto sem o parametro devolve R$ 17.871.539,55 — o filtro funciona do
   * lado do servidor, o front e que nao mandava.
   *
   * Aqui: sem loja marcada -> uma chamada (todas). Com lojas marcadas -> uma
   * chamada por loja e SOMA por grupo, porque as metricas sao aditivas.
   * `%` e ticket NAO somam; para eles o rodape ja usa o agregado do card.
   */
  const buscarGrupos = async (nivelAlvo: 1 | 2, paiAlvo?: any) => {
    /**
     * FILTRO TIPO LOJA — item (a) do dono, 12/12/2026
     * =============================================
     * A rota `grupos-arvore` NÃO conhece NSS/SSS: ela agrega por CODEMP e não
     * tem o vínculo com TGFPAR.AD_LOJANOVA.
     *
     * Em vez de reescrever aquele arquivo de 256 KB (que já custou a rota duas
     * vezes), a classificação vem da rota nova `/casafruti/tipo-loja` e o
     * recorte é aplicado AQUI: monto a lista de `codemp` do tipo escolhido e
     * passo como `fLoja` para a busca por loja, que já existe.
     *
     * Efeito: NSS = só Conde de Bonfim (loja 14) · SSS = as outras 14.
     */
    let empresasAlvo = fLoja
    if (fTipoLoja !== 'todas') {
      try {
        const r = (await buscar(`/backend/v1/casafruti/tipo-loja?ano=${fAno}&mes=${fMes}`)) as any
        const lista = (fTipoLoja === 'nss' ? r?.nss : r?.sss) || []
        const permitidas = lista.map((x: any) => Number(x.codemp)).filter(Boolean)
        // LOJA MARCADA MANDA — 12/12/2026 (item b do dono)
        // Com `tipoloja` ativo e loja marcada, o recorte deve ser a INTERSEÇÃO
        // (loja ∩ tipo). Sem loja marcada, deixo `empresasAlvo` VAZIO para a
        // rota única aplicar o tipo no servidor (1 chamada, não 14).
        empresasAlvo = fLoja.length === 0 ? [] : fLoja.filter((c) => permitidas.indexOf(c) >= 0)
        if (fLoja.length > 0 && empresasAlvo.length === 0) return [] as LinhaGrupo[]
      } catch (_e) {
        empresasAlvo = fLoja
      }
    } /*
     * FILTRO DE LOJA — quando NSS/SSS está ativo, o recorte já veio do servidor
     * (`&tipoloja=`). Só se aplica a seleção manual de lojas nesse caso.
     */
    const tipoLojaParam = fTipoLoja !== 'todas' ? '&tipoloja=' + fTipoLoja : ''
    const base =
      nivelAlvo === 2
        ? `/backend/v1/casafruti/grupos-arvore?ano=${fAno}&mes=${fMes}&nivel=filho&pai=${paiAlvo.codgrupo}&tipo=${tipo}${semCustoQ}${tipoLojaParam}`
        : `/backend/v1/casafruti/grupos-arvore?ano=${fAno}&mes=${fMes}&nivel=pai&tipo=${tipo}${semCustoQ}${tipoLojaParam}`
    if (empresasAlvo.length === 0) {
      const r = await buscar(base)
      return (r?.grupos || []) as LinhaGrupo[]
    }
    /**
     * LOJA + TIPO LOJA COMBINADOS — item (b), 12/12/2026
     * ================================================
     * O DONO: "resultado não está filtrando loja selecionada no filtro loja".
     *
     * CAUSA: com `tipoloja` ativo eu fazia UMA chamada `base` SEM `&empresa=`,
     * e o servidor devolvia o consolidado de todas as lojas daquele tipo. A
     * loja marcada no popover era ignorada.
     *
     * AGORA:
     *   · tipoloja sem loja marcada → 1 chamada (o servidor aplica o tipo)
     *   · com loja marcada         → 1 chamada POR loja (soma), e o `tipoloja`
     *                                vai junto para restringir o tipo
     *   · sem tipoloja e sem loja  → 1 chamada (consolidado)
     */
    /**
     * UMA CHAMADA COM TODAS AS LOJAS — autorizado pelo dono em 12/12/2026
     * ==================================================================
     * ANTES: `Promise.all(empresasAlvo.map(...))` = 1 requisição POR loja.
     * Marcar as 14 lojas dava 14 chamadas (~36 s) e 4 delas caíam em HTTP 502.
     *
     * AGORA: `empresa=` aceita lista separada por vírgula (o servidor monta o
     * filtro `(codemp = 1 || codemp = 2 || ...)` numa única leitura).
     * 14 lojas → 1 chamada (~0,3 s).
     *
     * O `Promise.all` saiu; `respostas` continua sendo um array de 1 item para
     * o laço de soma abaixo não precisar mudar.
     */
    const respostas = [(await buscar(base + '&empresa=' + empresasAlvo.join(',')))?.grupos || []]
    const acc: Record<string, any> = {}
    for (const lista of respostas) {
      for (const g of lista) {
        const k = String(g.codgrupo ?? g.grupo)
        if (!acc[k]) {
          acc[k] = { ...g, faturamento_mes: 0, faturamento_aa: 0, faturamento_ma: 0 }
        }
        acc[k].faturamento_mes += Number(g.faturamento_mes) || 0
        acc[k].faturamento_aa += Number(g.faturamento_aa) || 0
        acc[k].faturamento_ma += Number(g.faturamento_ma) || 0
      }
    }
    const soma = Object.values(acc)
    const totalFat = soma.reduce((a, g: any) => a + (g.faturamento_mes || 0), 0)
    for (const g of soma as any[]) {
      g.partic_mes = totalFat ? (g.faturamento_mes / totalFat) * 100 : 0
    }
    return soma as LinhaGrupo[]
  }
  useEffect(() => {
    let vivo = true
    setCarregando(true)
    setErro('')
    setEtapaCarga(1)
    setDetalheCarga('consultando os grupos')
    buscarGrupos(1)
      .then((l) => {
        if (!vivo) return
        setEtapaCarga(2)
        setPais(l)
      })
      .catch((e) => vivo && setErro(e?.message || String(e)))
      .finally(() => {
        if (!vivo) return
        setEtapaCarga(3)
        setCarregando(false)
      })
    return () => {
      vivo = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fAno, fMes, tipo, fLoja.join(','), fSemCusto, fTipoLoja])
  /**
   * RECARREGAR O NÍVEL 2 QUANDO O FILTRO MUDA — 08/12/2026
   * =====================================================
   * Sem isto, marcar "sem custo" no nível 2 mantinha os valores do grupo
   * inteiro até sair e voltar. O nível 1 já recarregava pelo efeito acima.
   */
  useEffect(() => {
    if (nivel !== 2 || !pai) return
    let vivo = true
    setCarregando(true)
    buscarGrupos(2, pai)
      .then((l) => {
        if (vivo) setFilhos(l)
      })
      .catch((e) => vivo && setErro(e?.message || String(e)))
      .finally(() => vivo && setCarregando(false))
    return () => {
      vivo = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fSemCusto, nivel, pai?.codgrupo, fLoja.join(','), fTipoLoja])
  /**
   * NÍVEL 3 RECARREGA QUANDO O FILTRO MUDA — TASK CFAT a, 13/12/2026
   * ===============================================================
   * O DONO: "resultado não está filtrando tipo loja no nível 3/produtos —
   * nov/26 não existe loja NSS e está exibindo valores filtrados na
   * sequência N1 → N2 → N3 → N2 → N1".
   *
   * CAUSA MEDIDA: os níveis 1 e 2 têm `useEffect` que refaz a busca quando
   * `fSemCusto`, `fLoja` ou `fTipoLoja` mudam. O nível 3 NÃO TEM: os produtos
   * só eram buscados dentro de `abrirFilho`, no clique.
   *
   * Consequência: mudar "Tipo loja" com o nível 3 aberto não mudava a grade;
   * e ao voltar para o N2 e reabrir o mesmo subgrupo, aí sim vinha filtrado.
   * Era exatamente a "sequência N1 → N2 → N3 → N2 → N1" que ele descreveu —
   * o filtro parecia só funcionar depois de descer e subir de nível.
   *
   * Aqui o nível 3 refaz a busca com os filtros atuais, no mesmo padrão dos
   * outros dois níveis. A guarda `assinaturaN3` evita a requisição duplicada
   * logo após `abrirFilho` (que já buscou com esses filtros).
   */
  useEffect(() => {
    if (nivel !== 3 || !filho) return
    const assinatura = [
      fAno,
      fMes,
      filho.codgrupo,
      tipo,
      fLoja.join(','),
      fTipoLoja,
      fSemCusto ? '1' : '0',
    ].join('|')
    if (assinatura === assinaturaN3.current) return
    let vivo = true
    setCarregando(true)
    setErro('')
    ;(async () => {
      try {
        const r = await buscar(
          `/backend/v1/casafruti/grupo-produtos?ano=${fAno}&mes=${fMes}&grupo=${filho.codgrupo}&tipo=${tipo}${semCustoQ}` +
            (fLoja.length > 0 ? `&empresa=${fLoja.join(',')}` : '') +
            (fTipoLoja !== 'todas' ? `&tipoloja=${fTipoLoja}` : ''),
        )
        if (vivo) {
          setProdutos((r?.produtos || []) as any[])
          assinaturaN3.current = assinatura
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fSemCusto, nivel, filho?.codgrupo, fLoja.join(','), fTipoLoja, fAno, fMes, tipo])

  /* nível 2 — subgrupos do pai */
  const abrirPai = async (g: LinhaGrupo) => {
    setPai(g)
    setNivel(2)
    setFilhos(null)
    setCarregando(true)
    setErro('')
    /* etapas reais: 1 pedido → 2 resposta → 3 grade — item b (09/12/2026) */
    setEtapaCarga(1)
    setDetalheCarga('consultando ' + String(g.grupo || 'o grupo'))
    try {
      /* nível 2 também respeita o filtro de loja — mesma régua do nível 1 */
      setEtapaCarga(2)
      setDetalheCarga('recebendo subgrupos')
      const lista = await buscarGrupos(2, g)
      setEtapaCarga(3)
      setDetalheCarga('montando a grade')
      setFilhos(lista)
    } catch (e: any) {
      setErro(e?.message || String(e))
    } finally {
      setCarregando(false)
    }
  }
  /* nível 3 — produtos do subgrupo */
  const abrirFilho = async (g: LinhaGrupo) => {
    /* etapas reais do nível 3 — item b (09/12/2026) */
    setEtapaCarga(1)
    setDetalheCarga('consultando ' + String(g.grupo || 'o subgrupo'))
    setFilho(g)
    setNivel(3)
    setProdutos(null)
    setCarregando(true)
    setEtapaCarga(2)
    setDetalheCarga('recebendo produtos')
    setErro('')
    /**
     * ASSINATURA ANTES DO FETCH — TASK CFAT a, 13/12/2026
     * =================================================
     * `abrirFilho` já busca com os filtros atuais. Marcando a assinatura
     * ANTES do fetch, o efeito de recarga (que observa os mesmos filtros)
     * reconhece que nada mudou e sai — sem uma 2ª requisição idêntica na rota
     * mais cara da tela.
     */
    assinaturaN3.current = [
      fAno,
      fMes,
      g.codgrupo,
      tipo,
      fLoja.join(','),
      fTipoLoja,
      fSemCusto ? '1' : '0',
    ].join('|')
    try {
      /**
       * ROTA DE PRODUTOS — 02/12/2026
       *
       * Produtos NÃO vivem em `grupos-arvore`: é a rota `grupo-produtos`, que
       * já existia e alimenta este nível há várias rodadas.
       *
       * Eu usei a rota errada e a tela mostrou "Something went wrong." — o
       * `grupos-arvore` não aceita `nivel=produtos`.
       */
      const r = await buscar(
        /** NÍVEL 3 TAMBÉM RESPEITA "SEM CUSTO" — 09/12/2026
         * ===============================================
         * O DONO: no nível 3 o filtro continuava mostrando produtos com
         * custo > 0.
         *
         * CAUSA: o nível 3 não usa `grupos-arvore` — usa `grupo-produtos`, e
         * eu nunca passei o parâmetro para esta rota. O filtro do front
         * (`fSemCusto`) não tinha como agir sobre a LISTA DA ROTA, só sobre
         * linhas já carregadas.
         *
         * Agora a rota recebe `sem_custo=1`, devolve só os produtos de custo
         * ≤ R$ 0,01 e o front também filtra por segurança.
         */
        `/backend/v1/casafruti/grupo-produtos?ano=${fAno}&mes=${fMes}&grupo=${g.codgrupo}&tipo=${tipo}${semCustoQ}` +
          (fLoja.length > 0 ? `&empresa=${fLoja.join(',')}` : '') +
          (fTipoLoja !== 'todas' ? `&tipoloja=${fTipoLoja}` : ''),
      )
      setEtapaCarga(3)
      setDetalheCarga('montando a grade')
      setProdutos((r?.produtos || []) as any[])
      assinaturaN3.current = [
        fAno,
        fMes,
        g.codgrupo,
        tipo,
        fLoja.join(','),
        fTipoLoja,
        fSemCusto ? '1' : '0',
      ].join('|')
    } catch (e: any) {
      setErro(e?.message || String(e))
    } finally {
      setCarregando(false)
    }
  }
  const voltar = () => {
    if (nivel === 3) {
      setFilho(null)
      setNivel(2)
    } else if (nivel === 2) {
      setPai(null)
      setNivel(1)
    } else onFechar()
  }
  /**
   * LISTA BRUTA (do backend) e LISTA FILTRADA (o que a tela mostra).
   * Os totais e a participação saem SEMPRE da lista filtrada — assim o
   * rodapé acompanha o que está visível e nunca fica incoerente.
   */
  /**
   * NO NÍVEL 3 COM "SÓ SEM CUSTO", A LISTA É A DAS ENTRADAS — item c (09/12/2026)
   * ===========================================================================
   * A rota do nível 3 devolve os produtos com o custo do mês, sem a faixa de
   * preço das notas. Quem traz `menor_entrada`/`maior_entrada`/`media_entrada`
   * é a rota `?semCusto=lista`, recortada pelo subgrupo aberto.
   *
   * Por isso, nesse recorte específico, a grade passa a usar `semCustoDados`:
   * é a lista que tem as colunas pedidas. Enquanto ela carrega, a lista
   * normal continua no lugar (nunca tela vazia).
   */
  const listaBruta: any[] =
    nivel === 1
      ? pais || []
      : nivel === 2
        ? filhos || []
        : /* NIVEL 3 — USA A ROTA PRINCIPAL — 13/12/2026
           * =========================================
           * ANTES: com "sem custo" ligado, a grade trocava para
           * `semCustoDados` (outra rota) e filtrava por
           * `faturamento_mes > 0` — escondendo quem vendeu em A.A ou M.A.
           * MEDIDO em nov/26 FLORES: mostrava 5 produtos e R$ 197,87,
           * enquanto a rota principal devolvia 97 e R$ 3.851,42.
           *
           * AGORA a grade usa `produtos`: a rota `grupo-produtos` JA aplica
           * a regua por registro (custo unitario <= R$ 0,01) e ja exige
           * venda no mes, M.A ou A.A. Nada a refiltrar aqui.
           */
          produtos || []
  const lista = useMemo(() => {
    const q = busca
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
    return listaBruta.filter((g: any) => {
      /* busca por nome/código */
      if (q) {
        const alvo = String((g.grupo || g.produto || '') + ' ' + (g.codprod || g.codgrupo || ''))
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
        if (alvo.indexOf(q) < 0) return false
      }
      /**
       * FAIXA DE CMV — item d (03/12/2026)
       * ==================================
       * O DONO: "o filtro faixa de cmv no nível 1 da tela do card cmv não
       * está sendo aplicado à tela em foco".
       *
       * CAUSA: eu tinha escrito `if (nivel === 3)`, restringindo o filtro ao
       * nível de produtos. No nível 1 e 2 o controle aparecia, o usuário
       * mexia, e NADA filtrava — o pior tipo de defeito: o controle existe e
       * mente.
       *
       * CORREÇÃO: o filtro vale em TODOS os níveis e usa o percentual de CMV
       * da própria linha (`cmvPctDe`, que já lê `cmv_mes` e cai para custo ÷
       * faturamento quando preciso). Só é aplicado quando o card aberto é o
       * CMV — nos outros o controle não faz sentido e fica oculto.
       */
      if (ehCmv) {
        const p = cmvPctDe(g)
        /* linha sem % CMV (sem base de custo) não é escondida pelo filtro:
           esconder dado ausente é diferente de filtrar por valor */
        if (p !== null && (p < fCmvMin || p > fCmvMax)) return false
      }
      /**
       * "MOSTRAR SÓ PRODUTOS SEM CUSTO" FILTRA A LISTA — 07/12/2026
       * =========================================================
       * O DONO (CFAT b e CMV b): "ao clicar no checkbox 'Mostrar só produtos
       * sem custo' deve exibir somente GRUPOS DE PRODUTOS ou SUBGRUPOS DE
       * PRODUTOS com 'custo méd' zerado ou sem 'custo méd'".
       *
       * ANTES: o checkbox trocava a tabela inteira por uma lista de produtos
       * (só nível 3). Nos níveis 1 e 2 ele não filtrava nada — e é justamente
       * ali que o dono quer ver QUAIS grupos/subgrupos têm custo zerado.
       *
       * AGORA: nos níveis 1 e 2 o checkbox FILTRA a lista, mantendo só as
       * linhas cujo custo médio é 0, nulo ou inexistente. No nível 3 a lista
       * detalhada de produtos sem custo continua aparecendo abaixo — é o
       * detalhe que ajuda a achar o cadastro no ERP.
       */
      /**
       * "SEM CUSTO" NOS NÍVEIS 1 E 2 FILTRA A GRADE — 08/12/2026
       * =======================================================
       * O DONO (CFAT a/b, CMV a/b): "não está calculando/exibindo somente o
       * agrupamento de produtos do nível atual, com 'custo méd' zerado ou sem
       * 'custo méd'".
       *
       * Aqui é o filtro LOCAL, sobre a lista que a grade já tem: mantém só as
       * linhas cujo custo médio do mês é zero, nulo ou inexistente. Sem custo
       * é ausência de dado — nunca zero inventado.
       */
      /**
       * "SEM CUSTO" FILTRA NOS TRÊS NÍVEIS — itens a/b/c (08/12/2026)
       * ===============================================================
       * O DONO nas duas variantes (CFAT e CMV): nos níveis 1, 2 e 3 a tela
       * "não está sendo atualizada para somente ... sem custo ou igual a 0".
       *
       * A condição era `nivel !== 3`: o nível 3 ficava de fora e mostrava a
       * lista completa de produtos. Agora filtra igual aos outros — mantém só
       * a linha cujo custo médio é zero, nulo ou inexistente.
       */
      /**
       * "SEM CUSTO" USA O CONTADOR DE PRODUTOS — CFAT/CMV a,b,c (08/12/2026)
       * ===================================================================
       * O DONO, nos dois cards e nos três níveis: "o filtro está exibindo
       * produtos com custo > 0".
       *
       * CAUSA: eu filtrava por `custo_medio_mes`, que é MÉDIA. Um grupo com 60
       * produtos sem custo entre 2.000 com custo tem médio > 0 — então o grupo
       * ficava de fora, e a tela mostrava justamente quem tem custo.
       *
       * A regra dele: mostrar o agrupamento que TEM produto sem custo. O
       * backend agora manda `produtos_sem_custo` por grupo/subgrupo, contado
       * no nível de produto. No nível 3, a linha é o próprio produto, então
       * basta ver o custo médio dela.
       */
      if (fSemCusto) {
        /**
         * LIMITE DE R$ 0,01 — DECISÃO DO DONO (08/12/2026)
         * ===============================================
         * "sem custo ≤ R$ 0,01". Custo de até um centavo é cadastro
         * incompleto; acima disso é custo real (mesmo baixo, como 0,03 de
         * embalagem).
         *
         * No nível 3 a linha é o próprio produto: olho o custo médio dela.
         * Nos níveis 1 e 2 uso o contador `produtos_sem_custo`, que o backend
         * calcula no nível de produto com o mesmo limite.
         */
        const LIMITE_SEM_CUSTO = 0.01
        /**
         * "SEM CUSTO" SÓ VALE SE HOUVE VENDA NO MÊS — item b (09/12/2026)
         * ==============================================================
         * O DONO: "o filtro só deve exibir registros se 'R$ Mês' > 0 no mês
         * filtrado, ou seja, não adianta exibir produtos sem custo se não
         * houve vendas".
         *
         * Ele está certo: produto sem custo QUE NÃO VENDEU não distorce CMV
         * nenhum — não entra no cálculo. Mostrar esses produtos enche a tela
         * de item irrelevante e esconde o que importa (vendeu e o custo está
         * errado, que é o que estraga a margem).
         *
         * A régua vale nos três níveis: nos níveis 1 e 2 o `faturamento_mes`
         * do grupo já é o recorte dos produtos sem custo (o backend recalcula
         * com `sem_custo=1`), então `> 0` significa "algum produto sem custo
         * vendeu neste grupo".
         */
        /**
         * VENDA EM QUALQUER DOS TRES PERIODOS — regra do dono, 13/12/2026
         * ============================================================
         * O DONO: "ao ligar 'sem custo' so devem aparecer produtos com
         * faturamento em R$ MES ou R$ M.A ou R$ A.A".
         *
         * ANTES eu exigia `faturamento_mes > 0`. Isso escondia produto que
         * vendeu em A.A ou M.A mas nao no mes — justamente o caso de RUPTURA
         * que ele quer ver na tela.
         */
        const fatMes = Number((g as any).faturamento_mes) || 0
        const fatAA = Number((g as any).faturamento_aa) || 0
        const fatMA = Number((g as any).faturamento_ma) || 0
        if (fatMes <= 0 && fatAA <= 0 && fatMA <= 0) return false
        if (nivel === 3) {
          /**
           * NIVEL 3 — O BACKEND JA FILTROU — 13/12/2026
           * ==========================================
           * A rota `grupo-produtos` aplica a regua POR REGISTRO (produto x
           * loja) quando recebe `sem_custo=1`: so acumula o registro cujo
           * custo unitario e <= R$ 0,01.
           *
           * AQUI eu reaplicava a mesma regua sobre o CUSTO MEDIO do produto
           * consolidado — e isso DESCARTava o produto certo. MEDIDO no
           * produto 21421 (nov/26): 6 das 8 lojas tem custo zero e 2 tem
           * custo real; a media ponderada da 15,54, o teste reprovava, e
           * R$ 3.259,68 de faturamento legitimo sumiam da tela.
           *
           * Resultado antes: N3 R$ 197,87 x N1/N2 R$ 3.851,42.
           * Agora nao filtra mais nada aqui: a lista da rota JA e o recorte.
           */
        } else {
          if (!(Number((g as any).produtos_sem_custo) > 0)) return false
        }
      }
      /* variação contra o mês anterior */
      if (fVariacao !== 'todas') {
        const v = nivel === 3 ? Number(g.var_ma) : Number(g.var_ma)
        if (v !== null && !isNaN(v)) {
          if (fVariacao === 'quedas' && v >= 0) return false
          if (fVariacao === 'crescimento' && v <= 0) return false
        }
      }
      /* amplitude de R$ Mês */
      const val = Number(g.faturamento_mes) || 0
      if (fValorMin !== null && val < fValorMin) return false
      if (fValorMax !== null && val > fValorMax) return false
      /**
       * FILTRO DE LOJA — NÍVEIS 1 E 2 TAMBÉM — 07/12/2026
       * ===============================================
       * O DONO (CFAT a e CMV a): "o nível 1, 2 e 3 não filtra as lojas
       * marcadas no filtro 'lojas'".
       *
       * CAUSA: o teste era `g.codemp !== undefined`. Só o nível 3 (produtos)
       * traz `codemp` por linha; nos níveis 1 e 2 a linha é um GRUPO agregado
       * — não tem loja — então a condição nunca era verdadeira e o filtro era
       * ignorado em silêncio. O controle existia e mentia.
       *
       * CORREÇÃO: quando há lojas marcadas, a lista dos níveis 1 e 2 vem
       * RECORTADA pelo backend (`empresa=` na requisição, que o componente já
       * envia). Aqui só aplico o filtro quando a linha realmente traz
       * `codemp` — e, se não trouxer, aplico a checagem por quantidade de
       * lojas: lista agregada de 1 loja só aparece se aquela loja está
       * marcada.
       */
      if (fLoja.length > 0) {
        if (g.codemp !== undefined) {
          if (fLoja.indexOf(Number(g.codemp)) < 0) return false
        } else if (Array.isArray(g.empresas) && g.empresas.length > 0) {
          /* linha agregada com a lista de lojas que a compõem */
          const temMarcada = g.empresas.some((e: any) => fLoja.indexOf(Number(e)) >= 0)
          if (!temMarcada) return false
        }
      }
      return true
    })
  }, [
    listaBruta,
    busca,
    nivel,
    fCmvMin,
    fCmvMax,
    fVariacao,
    fValorMin,
    fValorMax,
    fLoja,
    fSemCusto,
  ])
  /* ---------------- totais calculados da lista, nunca digitados ---------------- */
  const totais = useMemo(() => {
    if (nivel === 3) {
      /**
       * RODAPÉ DO NÍVEL 3 RESPEITA "SEM CUSTO" — item c (09/12/2026)
       * ===========================================================
       * O DONO mandou print: com "Mostrar só produtos sem custo" marcado, a
       * grade mostrava 34 produtos mas o RODAPÉ dizia custo médio R$ 5,71 e
       * R$ 1.505.309,21 de CMV — os números da lista COMPLETA.
       *
       * CAUSA: `totais` somava `produtos` (a lista crua que veio da rota),
       * enquanto a grade exibia a lista já filtrada. Rodapé e grade falavam
       * de conjuntos diferentes.
       *
       * Agora, com o filtro ligado, o rodapé soma exatamente as linhas que
       * estão na tela — as de custo ≤ R$ 0,01.
       */
      const arrBruto = (produtos || []) as any[]
      /**
       * RODAPE DO NIVEL 3 — MESMA LISTA DA GRADE — 13/12/2026
       * =====================================================
       * Eu refiltrava aqui por `custoMedioDe(p) <= R$ 0,01`. O produto 21421
       * (nov/26) tem 6 lojas com custo zero e 2 com custo real: a media da
       * 15,54, o teste reprovava, e o rodape nao batia com a grade nem com
       * o nivel 2.
       *
       * A rota ja entrega a lista recortada por registro. O rodape soma
       * exatamente o que esta na tela.
       */
      const arr = arrBruto
      const m = arr.reduce((a, p) => a + (Number(p.faturamento_mes) || 0), 0)
      /**
       * R$ DE CUSTO VEM DO BACKEND — item d (04/12/2026)
       * ===============================================
       * Antes: `cmvReaisDe(p)` = `% CMV (2 casas) ÷ 100 × faturamento`.
       * Reconstruir o valor a partir de um percentual já arredondado erra
       * alguns centavos por linha; com 63 produtos o total deslocava o
       * percentual: SUÍNO dava 50,85% no rodapé do N3 contra 50,98% no N2.
       *
       * Agora a rota manda `custo_mes` — soma direta, sem reconstrução.
       */
      const c = arr.reduce(
        (a, p) =>
          a +
          (p.custo_mes !== undefined && p.custo_mes !== null
            ? Number(p.custo_mes) || 0
            : cmvReaisDe(p) || 0),
        0,
      )
      const q = arr.reduce((a, p) => a + (Number(p.qtd_mes) || 0), 0)
      const aa = arr.reduce((a, p) => a + (Number(p.faturamento_aa) || 0), 0)
      const ma = arr.reduce((a, p) => a + (Number(p.faturamento_ma) || 0), 0)
      /**
       * CUPONS DO NÍVEL 3 — item 3 (04/12/2026)
       * Cupom distinto por PRODUTO. A mesma nota pode repetir produto em
       * linhas diferentes, então a soma ainda é uma referência — mas é a base
       * que o nível 3 usa para o ticket do subgrupo.
       */
      const cup = arr.reduce((a, p) => a + (Number(p.cupons_mes) || 0), 0)
      /**
       * CMV DE A.A E M.A NO NÍVEL 3 — item h (05/12/2026)
       * =================================================
       * O DONO, com print: "no nível 3, % CMV A.A e % CMV M.A estão zerados".
       *
       * MEDIDO no print: `% CMV A.A` mostra "—" e abaixo R$ 60.867,55; o M.A
       * mostra "—" e R$ 75.834,97. Ou seja: o R$ já vinha certo, faltava o
       * PERCENTUAL.
       *
       * CAUSA: este objeto só calculava `cmvPct` (mês). A.A e M.A liam
       * `totais.cmvAAPct`, que não existia aqui — virava `undefined`.
       *
       * Somo o custo de A.A e M.A das linhas (grandeza aditiva) e divido pelo
       * faturamento do mesmo período — mesma regra do mês, nunca média de %.
       */
      const cAA = arr.reduce(
        (a, p) =>
          a + (Number(p.custo_aa) || 0 ? Number(p.custo_aa) : cmvReaisDePeriodo(p, 'aa') || 0),
        0,
      )
      const cMA = arr.reduce(
        (a, p) =>
          a + (Number(p.custo_ma) || 0 ? Number(p.custo_ma) : cmvReaisDePeriodo(p, 'ma') || 0),
        0,
      )
      /* CMV médio = soma(R$ CMV) ÷ soma(R$ Mês) — nunca média dos percentuais */
      /**
       * R$ CMC DO NÍVEL 3 — TAREFA CFAT c1 / e, 23/12/2026.
       * `null` quando nenhum produto da lista tem CMC (nenhuma entrada no
       * período): a tela desenha "—", a mesma regra do N2.
       */
      const cmcN3 = arr.some((p: any) => p.cmc_mes !== null && p.cmc_mes !== undefined)
        ? arr.reduce((a: number, p: any) => a + (Number(p.cmc_mes) || 0), 0)
        : null
      /* CMV médio = soma(R$ CMV) ÷ soma(R$ Mês) — nunca média dos percentuais */
      return {
        mes: m,
        cmv: c,
        cmvAA: cAA,
        cmvMA: cMA,
        qtd: q,
        cupons: cup,
        aa,
        ma,
        cmc: cmcN3,
        cmcPct: m && cmcN3 !== null ? (cmcN3 / m) * 100 : null,
        varAA: aa ? ((m - aa) / aa) * 100 : null,
        varMA: ma ? ((m - ma) / ma) * 100 : null,
        cmvPct: m ? (c / m) * 100 : null,
        cmvAAPct: aa ? (cAA / aa) * 100 : null,
        cmvMAPct: ma ? (cMA / ma) * 100 : null,
      }
    }
    const arr = lista as LinhaGrupo[]
    const m = arr.reduce((a, g) => a + (Number(g.faturamento_mes) || 0), 0)
    const aa = arr.reduce((a, g) => a + (Number(g.faturamento_aa) || 0), 0)
    const ma = arr.reduce((a, g) => a + (Number(g.faturamento_ma) || 0), 0)
    /**
     * CUPONS, TICKET E PREÇO **NÃO PODEM SER SOMADOS** — item 1.0 (02/12/2026)
     * ======================================================================
     * MEDIDO em nov/26: somando `cupons_mes` das 12 linhas dá **848.296**,
     * enquanto o card mostra **290.221**. O ticket implícito cai para 21,07
     * contra 61,58 do card.
     *
     * CAUSA CONCEITUAL (não é índice errado): uma MESMA nota fiscal tem itens
     * de vários grupos. Somar "cupons do grupo" conta essa nota uma vez por
     * grupo a que ela pertence — infla ~2,9×. O card acerta porque faz
     * `COUNT(DISTINCT NUNOTA)` no total.
     *
     * A regra é a mesma do CMV: **total é calculado sobre o agregado, nunca
     * soma das partes**. Cupom e ticket só existem no todo; por linha eles
     * são informativos.
     *
     * CORREÇÃO: quando a métrica é de CONTAGEM (cupons/ticket/preço), o
     * rodapé usa os KPIs do próprio card — que é, por definição, o número que
     * o dono quer ver igual. Para faturamento e CMV a soma continua valendo.
     */
    /* (flags movidas para perto de `ehCmv`, no escopo do componente) */
    /**
     * CMV PONDERADO DO NÍVEL — item 2b (02/12/2026)
     * =============================================
     * Cada linha traz o seu `cmv_mes` (percentual). O total do nível NÃO é a
     * média desses percentuais — é `soma(custo) ÷ soma(faturamento)`.
     *
     * Como a linha só traz o percentual, o custo de cada uma é reconstruído
     * como `faturamento × cmv% / 100`. Somando custo e faturamento e dividindo
     * depois, o resultado é o mesmo do cálculo direto — e nunca é arrastado
     * por um grupo pequeno com CMV extremo.
     */
    /**
     * RODAPÉ SOMA O CUSTO REAL, NÃO RECONSTRÓI — item (a1), 16/12/2026
     * ===============================================================
     * O DONO: "HORTIFRUTI no N1 = 50,56% está diferente do total 49,87%
     * exibido no rodapé da tela N2".
     *
     * CAUSA MEDIDA: o rodapé do N2 reconstruía o custo de cada linha como
     * `faturamento × cmv% / 100`. Como o `cmv%` de cada linha vem arredondado
     * a 2 casas, o erro de arredondamento de 6 linhas somava R$ 18.856,44:
     *   reconstruído R$ 1.365.376,93  ×  real R$ 1.384.233,37
     *   → 49,87% em vez de 50,56%
     *
     * A rota JÁ devolve `custo_mes` (grandeza aditiva, sem arredondamento
     * prévio) — e agora devolve também quando o cache está velho (a chave do
     * cache foi elevada nesta mesma entrega). Somar o valor real é exato e
     * faz o rodapé fechar com o N1 e com o N3.
     *
     * A reconstrução fica só como RESERVA, para linha antiga em que a rota
     * não mandou o custo (ex.: cache gravado por versão anterior).
     */
    const custoDe = (g: any, fat: number, cmv: number | null): number => {
      const c = g?.custo_mes
      if (c !== undefined && c !== null && isFinite(Number(c))) return Number(c)
      return fat * ((cmv || 0) / 100)
    }
    const custoMes = arr.reduce(
      (a, g) => a + custoDe(g, Number(g.faturamento_mes) || 0, g.cmv_mes),
      0,
    )
    /**
     * SOMA DO R$ CMC DAS LINHAS — TAREFA CFAT e, 23/12/2026.
     * `null` quando NENHUMA linha tem CMC (N2 hoje). `null` e nao `0` porque a
     * tela precisa distinguir "somou zero" de "nao existe CMC aqui" — a mesma
     * razao que fez o card CMV usar "—" no lugar de 0,00% (decisao de 22/12).
     */
    const cmcMes = arr.some((g: any) => g?.cmc_mes !== null && g?.cmc_mes !== undefined)
      ? arr.reduce((a, g: any) => a + (Number(g?.cmc_mes) || 0), 0)
      : null
    const custoAA = arr.reduce((a, g) => {
      const c = g?.custo_aa
      if (c !== undefined && c !== null && isFinite(Number(c))) return a + Number(c)
      return a + (Number(g.faturamento_aa) || 0) * ((Number(g.cmv_aa) || 0) / 100)
    }, 0)
    const custoMA = arr.reduce((a, g) => {
      const c = g?.custo_ma
      if (c !== undefined && c !== null && isFinite(Number(c))) return a + Number(c)
      return a + (Number(g.faturamento_ma) || 0) * ((Number(g.cmv_ma) || 0) / 100)
    }, 0)
    return {
      mes: m,
      aa,
      ma,
      /**
       * R$ DE CUSTO NOS NÍVEIS 1 E 2 — item h (05/12/2026)
       * =================================================
       * O DONO: "abaixo de % CMV Mês, A.A e M.A o valor em R$ está ZERADO".
       *
       * CAUSA: este objeto não tinha a chave `cmv` — só os percentuais. A
       * caixa verde lia `totais.cmv`, que era `undefined`, e o formatador
       * mostrava R$ 0,00. O nível 3 funcionava porque lá a chave já existia.
       *
       * Agora o R$ soma o custo de cada linha (grandeza aditiva).
       */
      cmv: custoMes,
      cmvAA: custoAA,
      cmvMA: custoMA,
      cmvPct: m ? (custoMes / m) * 100 : null,
      cmvAAPct: aa ? (custoAA / aa) * 100 : null,
      cmvMAPct: ma ? (custoMA / ma) * 100 : null,
      /**
       * R$ CMC NO RODAPÉ — TAREFA CFAT e, 23/12/2026.
       * ============================================
       * O DONO: "todas as telas dos cards FATURAMENTO, CMV, CUPONS, TICKET
       * MEDIO, PRECO MEDIO, PERDAS, CONSUMO, INVENTARIO e ESTOQUE devem exibir
       * rodape totalizador das colunas".
       *
       * MEDIDO ANTES: as colunas `cmc_reais` e `cmc_pct` existiam na grade
       * desde a CFAT a1 (21/12), mas o rodapé não as cobria — o total ficava
       * em branco nas duas.
       *
       * `cmc_mes` é grandeza aditiva (R$ de compra), então o total é SOMA —
       * a mesma regra de `custo_mes`. A % é `soma(cmc) / soma(faturamento)`,
       * nunca média de percentuais (mesma razão do CMV: média de taxa é
       * arrastada por grupo pequeno com CMC extremo).
       *
       * Quando NENHUMA linha tem CMC (N2 hoje: o custo de entrada nasce no
       * grupo, não no subgrupo), o total fica `null` e a tela desenha "—",
       * respeitando a decisão de 22/12 (opção A: sem CMC mostra "—").
       */
      cmc: cmcMes,
      cmcPct: m && cmcMes !== null ? (cmcMes / m) * 100 : null,
      /**
       * VARIAÇÃO EM P.P. PARA O CMV — 07/12/2026
       * =======================================
       * DEFEITO (item 1a do dono): no card CMV, o rodapé das colunas
       * "Var A.A (p.p)" e "Var M.A (p.p)" não mostrava pontos percentuais.
       *
       * Duas coisas erradas de uma vez:
       *   1. o cálculo era RELATIVO — `(mês − aa) ÷ aa` —, que é o critério de
       *      FATURAMENTO (quanto cresceu), não de TAXA. Para taxa, a variação
       *      é a DIFERENÇA: `CMV mês − CMV A.A`.
       *   2. a formatação usava `pct()`, que sempre põe "%".
       *
       * Agora o CMV usa diferença de taxa e o sufixo " pp"; os demais cards
       * seguem com a variação relativa em "%".
       */
      varAA: ehCmv
        ? m && aa
          ? (custoMes / m) * 100 - (custoAA / aa) * 100
          : null
        : aa
          ? ((m - aa) / aa) * 100
          : null,
      varMA: ehCmv
        ? m && ma
          ? (custoMes / m) * 100 - (custoMA / ma) * 100
          : null
        : ma
          ? ((m - ma) / ma) * 100
          : null,
    }
  }, [nivel, lista, produtos, ehCmv, fSemCusto])
  /**
   * TOTAIS DE A.A E M.A DO NÍVEL 3 — itens c e d (04/12/2026)
   * =======================================================
   * O rodapé do nível 3 mandava `aa`, `vaa`, `ma`, `vma` como string vazia.
   * Esses dois agregados calculam os valores com a MESMA régua do nível 2:
   *   % CMV = soma(custo do período) ÷ soma(faturamento do período)
   *
   * Isso é o que permite comparar SUÍNO nível 2 (50,98%) com o rodapé do
   * nível 3 (50,85%) — antes não havia o que comparar, o rodapé era vazio.
   */
  /**
   * TOTAIS DE A.A E M.A — DA LISTA DO NÍVEL ATUAL — item h (06/12/2026)
   * ==================================================================
   * DEFEITO REPORTADO (print): na caixa verde, `% CMV A.A` e `% CMV M.A`
   * apareciam com "—" e, abaixo, **R$ 0,00**.
   *
   * CAUSA: estes dois agregados liam SEMPRE de `produtos`, que só é
   * preenchido no nível 3. Nos níveis 1 e 2 a lista é vazia, então
   * `fat = 0` e `cus = 0` — o formatador mostrava R$ 0,00 (e "—" no %,
   * porque a base era zero).
   *
   * O R$ de A.A/M.A agora soma da **lista do nível atual**: no nível 1 são os
   * grupos, no 2 os subgrupos, no 3 os produtos. É grandeza aditiva, então o
   * total é confiável.
   */
  const arrPeriodo = useMemo(() => {
    if (nivel === 3) return (produtos || []) as any[]
    return (lista || []) as any[]
  }, [nivel, lista, produtos])
  const totaisAA = useMemo(() => {
    const arr = arrPeriodo
    const fat = arr.reduce((a, p) => a + (Number(p.faturamento_aa) || 0), 0)
    /**
     * Custo do período: prefere o valor já calculado (`custo_aa`); quando a
     * linha só traz o percentual, reconstrói `faturamento × cmv% / 100`.
     */
    const cus = arr.reduce((a, p) => {
      const direto = Number(p.custo_aa) || 0
      if (direto) return a + direto
      return a + (Number(p.faturamento_aa) || 0) * ((Number(p.cmv_aa) || 0) / 100)
    }, 0)
    const qtd = arr.reduce((a, p) => a + (Number(p.qtd_aa) || 0), 0)
    return {
      mes: fat,
      cmv: cus,
      qtd,
      cmvPctBase: fat ? (cus / fat) * 100 : null,
    }
  }, [arrPeriodo])
  const totaisMA = useMemo(() => {
    const arr = arrPeriodo
    const fat = arr.reduce((a, p) => a + (Number(p.faturamento_ma) || 0), 0)
    const cus = arr.reduce((a, p) => {
      const direto = Number(p.custo_ma) || 0
      if (direto) return a + direto
      return a + (Number(p.faturamento_ma) || 0) * ((Number(p.cmv_ma) || 0) / 100)
    }, 0)
    const qtd = arr.reduce((a, p) => a + (Number(p.qtd_ma) || 0), 0)
    return {
      mes: fat,
      cmv: cus,
      qtd,
      cmvPctBase: fat ? (cus / fat) * 100 : null,
    }
  }, [arrPeriodo])
  const maxPart = useMemo(() => {
    const arr = lista as LinhaGrupo[]
    const m = totais.mes || 1
    return Math.max(1, ...arr.map((g) => ((Number(g.faturamento_mes) || 0) / m) * 100))
  }, [lista, totais.mes])
  /* ---------------- colunas nível 1 e 2 ---------------- */
  /* (flags declaradas acima, antes do `useMemo` dos totais) */
  /**
   * MÉTRICA ADITIVA? — item 1.0 (02/12/2026)
   * Faturamento e CMV somam; cupons, ticket e preço NÃO (uma nota tem itens
   * de vários grupos, então somar conta a nota várias vezes).
   */
  const somavel = tipo === 'faturamento' || tipo === 'cmv'
  const colunasGrupo: ColunaGrid<LinhaGrupo>[] = [
    {
      key: 'grupo',
      titulo: nivel === 2 ? 'Subgrupo' : 'Grupo de produtos',
      largura: 260,
      min: 150,
      fixa: true,
      render: (g) => (
        <span className="flex items-center gap-2 min-w-0">
          <span
            className="inline-block w-2 h-2 rounded-full shrink-0"
            style={{ background: '#1F7A4D' }}
            aria-hidden="true"
          />
          <span className="font-semibold text-gray-900 truncate text-[12px]">{g.grupo}</span>
        </span>
      ),
      valorOrdenacao: (g) => g.grupo,
      /**
       * `valorTexto` HABILITA FILTRAR E AGRUPAR NA COLUNA — item a0 (09/12/2026)
       * ====================================================================
       * O menu do cabeçalho oferece "filtrar" e "agrupar" só quando a coluna
       * sabe devolver o valor em texto (o `render` devolve ReactNode).
       */
      valorTexto: (g) => String(g.grupo || ''),
    },
    /**
     * COLUNA DE PARTICIPAÇÃO SUPRIMIDA NO MODO CMV — item (a.01), 16/12/2026
     * ======================================================================
     * O DONO: "remover somente a coluna 2 do N1 e N2 '% CMV Mês' cujo total
     * no rodapé exibe total = 100%. Não remover a coluna '% CMV Mês' cujo
     * total no rodapé exibe total DIFERENTE DE 100%".
     *
     * CAUSA: havia DUAS colunas chamadas `% CMV Mês` no modo CMV.
     *  · a de chave `mes` — a taxa real do grupo, rodapé fechava em 48,55%;
     *  · esta, de chave `partic` — a FATIA do faturamento, que no modo CMV
     *    passou a ser rotulada `% CMV Mês` mas continuava somando 100,00%,
     *    porque participação é sempre 100% por definição.
     *
     * Duas colunas com o mesmo título e rodapés diferentes (48,55% e 100,00%)
     * é o que o print mostra. Aqui a coluna deixa de existir quando o card é
     * de CMV — e continua existindo, como `Participação`, nos demais cards,
     * onde ela é a métrica correta.
     *
     * A regra do dono é melhor que "remover a coluna 2": remove a coluna cujo
     * rodapé dá 100,00%, independente de posição.
     */
    ...(ehCmv
      ? []
      : [
          {
            key: 'partic',
            titulo: 'Participação',
            largura: 150,
            min: 120,
            alinhamento: 'right' as const,
            render: (g: any) => {
              const v = totais.mes ? ((Number(g.faturamento_mes) || 0) / totais.mes) * 100 : 0
              return <MicroBarra pctValor={v} maximo={maxPart} />
            },
            valorOrdenacao: (g: any) => g.faturamento_mes,
          },
        ]),
    /**
     * COLUNAS EM PERCENTUAL NO MODO CMV — 02/12/2026 (item 2b)
     * =======================================================
     * O DONO: "a tela de cmv não exibe os % de cmv como antes... na estrutura
     * anterior as colunas eram % CMV Mês · % CMV A.A · % CMV M.A · % Var A.A ·
     * % Var M.A, todas em percentual".
     *
     * CAUSA: eu montava as colunas sempre em R$ (faturamento). No card CMV
     * isso é o número errado — a métrica do card é PERCENTUAL. O backend já
     * manda `cmv_mes`, `cmv_aa` e `cmv_ma`; eu simplesmente não os usava.
     *
     * AGORA, quando `tipo === 'cmv'`, as três colunas de valor viram os
     * percentuais de CMV, com a escala de calor no mês (o mesmo `CmvCelula`
     * do nível 3). As variações continuam sendo % de variação.
     */
    {
      key: 'mes',
      titulo: ehCmv
        ? '% CMV Mês'
        : ehCupons
          ? 'Cupons'
          : ehTicket
            ? 'Ticket'
            : ehPreco
              ? 'Preço'
              : 'R$ Mês',
      largura: 130,
      min: 95,
      alinhamento: 'right',
      render: (g) =>
        ehCmv ? (
          <CmvCelula valor={g.cmv_mes} />
        ) : ehCupons ? (
          <span className="tabular-nums text-[12px] font-semibold text-gray-900">
            {num(g.cupons_mes, 0)}
          </span>
        ) : ehTicket ? (
          <span className="tabular-nums text-[12px] font-semibold text-gray-900">
            {brl(g.ticket_mes)}
          </span>
        ) : ehPreco ? (
          <span className="tabular-nums text-[12px] font-semibold text-gray-900">
            {brl(g.preco_mes)}
          </span>
        ) : (
          <span className="tabular-nums text-[12px] font-semibold text-gray-900">
            {brl(g.faturamento_mes)}
          </span>
        ),
      valorOrdenacao: (g) =>
        ehCmv
          ? g.cmv_mes || 0
          : ehCupons
            ? g.cupons_mes || 0
            : ehTicket
              ? g.ticket_mes || 0
              : ehPreco
                ? g.preco_mes || 0
                : g.faturamento_mes,
    },
    /**
     * R$ CMV E R$ CMC — TAREFA CFAT a1/a2, 21/12/2026.
     * ==============================================
     * O DONO pediu, no nivel 1 do card FATURAMENTO:
     *   a2) "R$ CMV" a direita de "R$ Mes" — custo dos produtos vendidos,
     *       pelo MESMO custo do card CMV;
     *   a1) "R$ CMC" a direita de "R$ CMV" — valor de compra por grupo,
     *       pelo custo das notas de ENTRADA.
     *
     * Ambas so' aparecem no card Faturamento (`ehFat`): no card CMV a coluna
     * de custo em R$ nao existe (la' o custo e' percentual) e nos cards de
     * cupom/ticket/preco nao faz sentido. Isso mantem a regra do dono de nao
     * mexer em indicador que nao foi pedido.
     */
    ...(ehFat
      ? [
          {
            key: 'custo_reais',
            titulo: 'R$ CMV',
            largura: 112,
            min: 90,
            alinhamento: 'right' as const,
            render: (g: any) => (
              <span className="tabular-nums text-[12px] text-gray-600">{brl(g.custo_mes)}</span>
            ),
            valorOrdenacao: (g: any) => Number(g.custo_mes) || 0,
          },
          {
            key: 'cmc_reais',
            titulo: 'R$ CMC',
            largura: 112,
            min: 90,
            alinhamento: 'right' as const,
            render: (g: any) => (
              <span className="tabular-nums text-[12px] text-gray-600">{brl(g.cmc_mes)}</span>
            ),
            valorOrdenacao: (g: any) => Number(g.cmc_mes) || 0,
          },
          /**
           * % CMC E % CMV — TAREFA CFAT a1/a2, 22/12/2026.
           * ===========================================
           * O DONO:
           *   a2) "% CMV" a direita de "R$ CMV", pelo MESMO campo do card CMV;
           *   a1) "% CMC" a direita de "R$ CMC" = (R$ CMC / R$ Mes).
           *
           * Como `custo_mes` e `cmc_mes` vem no MESMO objeto do
           * `faturamento_mes`, as duas contas sao no front — nenhum campo novo
           * no backend.
           *
           * "% CMV" usa `custo_mes`, que e' exatamente a origem do indicador
           * do card CMV (derivado de `produto_metricas` -> `cmv_grupo`), entao
           * as duas telas mostram o mesmo numero para o mesmo grupo.
           *
           * R$ MES = 0 -> mostra "0,00%" (decisao do dono, 22/12/2026).
           */
          {
            key: 'cmv_pct',
            titulo: '% CMV',
            largura: 88,
            min: 70,
            alinhamento: 'right' as const,
            render: (g: any) => {
              const f = Number(g.faturamento_mes) || 0
              const c = Number(g.custo_mes) || 0
              const pct = f > 0 ? (c / f) * 100 : 0
              return (
                <span className="tabular-nums text-[12px] text-gray-600">
                  {pct.toLocaleString('pt-BR', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                  %
                </span>
              )
            },
            valorOrdenacao: (g: any) => {
              const f = Number(g.faturamento_mes) || 0
              return f > 0 ? ((Number(g.custo_mes) || 0) / f) * 100 : 0
            },
          },
          {
            key: 'cmc_pct',
            titulo: '% CMC',
            largura: 88,
            min: 70,
            alinhamento: 'right' as const,
            /**
             * % CMC — TAREFA CFAT a1/a3, 22/12/2026 (decisao do dono: opcao A).
             * =================================================================
             * Tres casos, e a diferenca entre eles importa:
             *   · sem CMC (`cmc_mes` nulo) -> "—". E' o N2: o custo de entrada
             *     e' lancado no GRUPO, nao no subgrupo, e ratear seria numero
             *     derivado.
             *   · com CMC e R$ Mes = 0 -> "0,00%" (decisao do dono).
             *   · com os dois -> a divisao.
             *
             * Antes `Number(g.cmc_mes) || 0` transformava `null` em 0 e a tela
             * dizia "0,00%" onde nao havia dado — mentira silenciosa.
             */
            render: (g: any) => {
              const f = Number(g.faturamento_mes) || 0
              if (g.cmc_mes === null || g.cmc_mes === undefined) {
                return <span className="tabular-nums text-[12px] text-gray-400">—</span>
              }
              const m = Number(g.cmc_mes) || 0
              const v = f > 0 ? (m / f) * 100 : 0
              /**
               * QUOCIENTE SEM LEITURA -> "—" — 23/12/2026.
               * O dono viu `OUTROS` com 166.087,34% aqui. MEDIDO: R$ 1.081,44
               * de faturamento e R$ 1.796.134,98 de CMC — o número está certo
               * (compra no grupo, venda no subgrupo) e o grupo fica, por
               * decisão de 21/12. Mas 166 mil por cento não informa nada e faz
               * a coluna inteira parecer errada. Acima do corte mostra "—";
               * R$ CMC e R$ Mês seguem visíveis, então nada se perde.
               */
              if (Math.abs(v) > CORTE_PCT_ABSURDO) {
                return (
                  <span
                    className="tabular-nums text-[12px] text-gray-400"
                    title="Compra lancada no grupo e venda no subgrupo: o quociente nao tem leitura"
                  >
                    —
                  </span>
                )
              }
              return (
                <span className="tabular-nums text-[12px] text-gray-600">
                  {v.toLocaleString('pt-BR', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                  %
                </span>
              )
            },
            valorOrdenacao: (g: any) => {
              const f = Number(g.faturamento_mes) || 0
              return f > 0 ? ((Number(g.cmc_mes) || 0) / f) * 100 : 0
            },
          },
        ]
      : []),
    {
      key: 'aa',
      titulo: ehCmv
        ? '% CMV A.A'
        : ehCupons
          ? 'Cupons A.A'
          : ehTicket
            ? 'Ticket A.A'
            : ehPreco
              ? 'Preço A.A'
              : 'R$ A.A',
      largura: 128,
      min: 95,
      alinhamento: 'right',
      render: (g) =>
        ehCmv ? (
          <CmvCelula valor={g.cmv_aa} />
        ) : ehCupons ? (
          <span className="tabular-nums text-[12px] text-gray-600">{num(g.cupons_aa, 0)}</span>
        ) : ehTicket ? (
          <span className="tabular-nums text-[12px] text-gray-600">{brl(g.ticket_aa)}</span>
        ) : ehPreco ? (
          <span className="tabular-nums text-[12px] text-gray-600">{brl(g.preco_aa)}</span>
        ) : (
          <span className="tabular-nums text-[12px] text-gray-600">{brl(g.faturamento_aa)}</span>
        ),
      valorOrdenacao: (g) =>
        ehCmv
          ? g.cmv_aa || 0
          : ehCupons
            ? g.cupons_aa || 0
            : ehTicket
              ? g.ticket_aa || 0
              : ehPreco
                ? g.preco_aa || 0
                : g.faturamento_aa,
    },
    {
      key: 'vaa',
      titulo: ehCmv ? 'Var A.A (p.p.)' : '% Var A.A',
      largura: ehCmv ? 118 : 105,
      min: 85,
      alinhamento: 'right',
      /* no CMV a variação é DIFERENÇA de taxa, então mostra "p.p." */
      render: (g) => (
        <VarChip v={ehCmv ? g.cmv_var_aa : g.var_aa} compacto sufixo={ehCmv ? ' pp' : '%'} />
      ),
      valorOrdenacao: (g) => (ehCmv ? g.cmv_var_aa || 0 : g.var_aa || 0),
    },
    {
      key: 'ma',
      titulo: ehCmv
        ? '% CMV M.A'
        : ehCupons
          ? 'Cupons M.A'
          : ehTicket
            ? 'Ticket M.A'
            : ehPreco
              ? 'Preço M.A'
              : 'R$ M.A',
      largura: 128,
      min: 95,
      alinhamento: 'right',
      render: (g) =>
        ehCmv ? (
          <CmvCelula valor={g.cmv_ma} />
        ) : ehCupons ? (
          <span className="tabular-nums text-[12px] text-gray-600">{num(g.cupons_ma, 0)}</span>
        ) : ehTicket ? (
          <span className="tabular-nums text-[12px] text-gray-600">{brl(g.ticket_ma)}</span>
        ) : ehPreco ? (
          <span className="tabular-nums text-[12px] text-gray-600">{brl(g.preco_ma)}</span>
        ) : (
          <span className="tabular-nums text-[12px] text-gray-600">{brl(g.faturamento_ma)}</span>
        ),
      valorOrdenacao: (g) =>
        ehCmv
          ? g.cmv_ma || 0
          : ehCupons
            ? g.cupons_ma || 0
            : ehTicket
              ? g.ticket_ma || 0
              : ehPreco
                ? g.preco_ma || 0
                : g.faturamento_ma,
    },
    {
      key: 'vma',
      titulo: ehCmv ? 'Var M.A (p.p.)' : '% Var M.A',
      largura: ehCmv ? 118 : 105,
      min: 85,
      alinhamento: 'right',
      render: (g) => (
        <VarChip v={ehCmv ? g.cmv_var_ma : g.var_ma} compacto sufixo={ehCmv ? ' pp' : '%'} />
      ),
      valorOrdenacao: (g) => (ehCmv ? g.cmv_var_ma || 0 : g.var_ma || 0),
    },
  ]
  if (nivel === 2) {
    colunasGrupo.push({
      key: 'delta',
      titulo: 'Δ Visual',
      largura: 100,
      min: 90,
      alinhamento: 'right',
      render: (g) => <DeltaVisual v={g.var_ma} />,
      valorOrdenacao: (g) => g.var_ma || 0,
    })
  }
  /* ---------------- colunas nível 3 — produtos ---------------- */
  const colunasProduto: ColunaGrid<any>[] = [
    {
      key: 'codprod',
      titulo: 'Código',
      largura: 80,
      min: 62,
      fixa: true,
      alinhamento: 'right',
      render: (p) => (
        <span className="tabular-nums text-[11px] text-gray-500 font-medium">{p.codprod}</span>
      ),
      valorOrdenacao: (p) => p.codprod,
    },
    {
      key: 'produto',
      titulo: 'Produto',
      largura: 250,
      min: 140,
      render: (p) => (
        <span className="font-semibold text-gray-900 truncate block text-[12px]" title={p.produto}>
          {p.produto}
        </span>
      ),
      valorOrdenacao: (p) => p.produto,
    },
    {
      key: 'qtd',
      titulo: 'Qtd',
      largura: 90,
      min: 70,
      alinhamento: 'right',
      render: (p) => <span className="tabular-nums text-[12px]">{num(p.qtd_mes, 2)}</span>,
      valorOrdenacao: (p) => p.qtd_mes || 0,
    },
    {
      key: 'custo_medio',
      titulo: 'Custo méd.',
      largura: 105,
      min: 80,
      alinhamento: 'right',
      render: (p) => (
        <span className="tabular-nums text-[12px] text-gray-600">{brl(custoMedioDe(p))}</span>
      ),
      valorOrdenacao: (p) => custoMedioDe(p) || 0,
    },
    {
      key: 'venda_media',
      titulo: 'Venda méd.',
      largura: 105,
      min: 80,
      alinhamento: 'right',
      render: (p) => (
        <span className="tabular-nums text-[12px] text-gray-600">{brl(vendaMediaDe(p))}</span>
      ),
      valorOrdenacao: (p) => vendaMediaDe(p) || 0,
    },
    {
      key: 'partic',
      titulo: '% Part.',
      largura: 120,
      min: 100,
      alinhamento: 'right',
      render: (p) => {
        const v = totais.mes ? ((Number(p.faturamento_mes) || 0) / totais.mes) * 100 : 0
        return <MicroBarra pctValor={v} maximo={maxPart} />
      },
      valorOrdenacao: (p) => p.faturamento_mes || 0,
    },
    {
      key: 'cmv_reais',
      titulo: 'R$ CMV',
      largura: 112,
      min: 90,
      alinhamento: 'right',
      render: (p) => (
        <span className="tabular-nums text-[12px] text-gray-600">{brl(cmvReaisDe(p))}</span>
      ),
      valorOrdenacao: (p) => cmvReaisDe(p) || 0,
    },
    /**
     * R$ CMC E % CMC NO N3 — TAREFA CFAT c1/c2, 23/12/2026.
     * =================================================
     * O DONO: "inserir coluna 'R$ CMC' que deve exibir a soma dos valores nas
     * NFs de Entrada do item exibido/listado" e "'% CMC' à direita de 'R$ CMC'
     * = (R$ CMC / R$ Mês)".
     *
     * Ficam logo à DIREITA de R$ CMV, na mesma ordem do N1/N2
     * (R$ CMV → R$ CMC → % CMV → % CMC), que é a leitura que o dono aprovou
     * na CFAT a1. Não mexo na posição das colunas existentes para não
     * invalidar a configuração de colunas que cada usuário já salvou.
     *
     * `null` → "—" (produto sem entrada no período), decisão de 22/12.
     */
    {
      key: 'cmc_reais',
      titulo: 'R$ CMC',
      largura: 112,
      min: 90,
      alinhamento: 'right',
      render: (p) => {
        if (p.cmc_mes === null || p.cmc_mes === undefined)
          return <span className="tabular-nums text-[12px] text-gray-400">—</span>
        return <span className="tabular-nums text-[12px] text-gray-600">{brl(p.cmc_mes)}</span>
      },
      valorOrdenacao: (p) => Number(p.cmc_mes) || 0,
    },
    {
      key: 'cmc_pct',
      titulo: '% CMC',
      largura: 88,
      min: 70,
      alinhamento: 'right',
      render: (p) => {
        if (p.cmc_pct_mes === null || p.cmc_pct_mes === undefined)
          return <span className="tabular-nums text-[12px] text-gray-400">—</span>
        return (
          <span className="tabular-nums text-[12px] text-gray-600">{pctRazao(p.cmc_pct_mes)}</span>
        )
      },
      valorOrdenacao: (p) => Number(p.cmc_pct_mes) || 0,
    },
    {
      key: 'mes',
      titulo: 'R$ Mês',
      largura: 120,
      min: 95,
      alinhamento: 'right',
      render: (p) => (
        <span className="tabular-nums text-[12px] font-semibold text-gray-900">
          {brl(p.faturamento_mes)}
        </span>
      ),
      valorOrdenacao: (p) => p.faturamento_mes || 0,
    },
    {
      key: 'cmv_pct',
      titulo: '% CMV',
      largura: 85,
      min: 70,
      alinhamento: 'right',
      render: (p) => <CmvCelula valor={cmvPctDe(p)} />,
      valorOrdenacao: (p) => cmvPctDe(p) || 0,
    },
    {
      key: 'aa',
      titulo: 'R$ A.A',
      largura: 112,
      min: 90,
      alinhamento: 'right',
      render: (p) => (
        <span className="tabular-nums text-[12px] text-gray-600">{brl(p.faturamento_aa)}</span>
      ),
      valorOrdenacao: (p) => p.faturamento_aa || 0,
    },
    {
      key: 'vaa',
      titulo: '% Var A.A',
      largura: 95,
      min: 80,
      alinhamento: 'right',
      render: (p) => <VarChip v={p.var_aa} compacto />,
      valorOrdenacao: (p) => p.var_aa || 0,
    },
    {
      key: 'ma',
      titulo: 'R$ M.A',
      largura: 112,
      min: 90,
      alinhamento: 'right',
      render: (p) => (
        <span className="tabular-nums text-[12px] text-gray-600">{brl(p.faturamento_ma)}</span>
      ),
      valorOrdenacao: (p) => p.faturamento_ma || 0,
    },
    {
      key: 'vma',
      titulo: '% Var M.A',
      largura: 95,
      min: 80,
      alinhamento: 'right',
      render: (p) => <VarChip v={p.var_ma} compacto />,
      valorOrdenacao: (p) => p.var_ma || 0,
    },
  ]
  /**
   * COLUNAS DE PREÇO DE ENTRADA — item c (09/12/2026)
   * =================================================
   * O DONO: com "Mostrar só produtos sem custo" marcado, o nível 3 deve
   * "mudar a tela para exibir custo médio atual (CUSSEMICM), menor preço de
   * entrada de NF nos últimos 3 meses, maior e média".
   *
   * As colunas entram no lugar das de venda/CMV, porque nesse recorte o que
   * interessa é o CADASTRO: o produto vendeu e não tem custo, e a referência
   * para corrigi-lo é o que a nota de compra praticou.
   *
   * Os valores vêm da mesma lista que já alimentava a lista de sem custo
   * (`?semCusto=lista` em `casafruti_grupos_arvore`), que consulta as entradas
   * de NF (`TGFCAB.TIPMOV='C'`) no período escolhido no campo de meses.
   */
  const colunasSemCusto: ColunaGrid<any>[] = [
    {
      key: 'codprod',
      titulo: 'Código',
      largura: 80,
      min: 62,
      fixa: true,
      alinhamento: 'right',
      render: (p) => (
        <span className="tabular-nums text-[11px] text-gray-500 font-medium">{p.codprod}</span>
      ),
      valorOrdenacao: (p) => Number(p.codprod) || 0,
      valorTexto: (p) => String(p.codprod ?? ''),
    },
    {
      key: 'produto',
      titulo: 'Produto',
      largura: 300,
      min: 180,
      fixa: true,
      render: (p) => <span className="text-gray-900 font-medium truncate block">{p.produto}</span>,
      valorOrdenacao: (p) => String(p.produto || ''),
      valorTexto: (p) => String(p.produto || ''),
      agrupavel: false,
    },
    {
      key: 'qtd',
      titulo: 'Qtd',
      largura: 88,
      min: 70,
      alinhamento: 'right',
      render: (p) => <span className="tabular-nums text-gray-700">{num(p.qtd_mes, 2)}</span>,
      valorOrdenacao: (p) => Number(p.qtd_mes) || 0,
    },
    /**
     * LOJAS SEM CUSTO — item a3, 25/12/2026.
     * O DONO: "'Lojas sem custo' à direita de 'QTD VENDIDA' — nomes das
     * empresas separados por ';' com custo méd. atual vazio ou <= 0,01".
     *
     * A coluna entra DEPOIS de "Qtd" (é a posição pedida), por isso o
     * `ColunaGrid` não é uma lista ordenada por declaração — ver o array
     * final logo abaixo.
     */
    {
      key: 'lojas_sem_custo',
      titulo: 'Lojas sem custo',
      largura: 200,
      min: 120,
      alinhamento: 'left',
      tooltip:
        'Empresas onde este produto está com custo médio vazio ou <= R$ 0,01, no mesmo critério do agrupamento por loja.',
      render: (p) => {
        const txt = String(p.lojas_sem_custo || '').trim()
        if (!txt) return <span className="text-gray-400">—</span>
        return <span className="text-gray-600">{txt}</span>
      },
      valorOrdenacao: (p) => String(p.lojas_sem_custo || ''),
      valorTexto: (p) => String(p.lojas_sem_custo || ''),
    },
    {
      key: 'custo_atual',
      titulo: 'Custo méd. atual',
      largura: 130,
      min: 105,
      alinhamento: 'right',
      render: (p) => (
        <span className="tabular-nums text-gray-800 font-semibold">{brl(p.custo_medio_mes)}</span>
      ),
      valorOrdenacao: (p) => Number(p.custo_medio_mes) || 0,
    },
    /**
     * CUSTO CD E CUSTO FREQUENTE — itens a1 e a2, 25/12/2026.
     * ====================================================
     * O DONO: "no painel 'Todos sem custo' e também no resultado exibido ao
     * marcar o filtro 'Mostrar só produtos sem custo'".
     *
     * Ordem literal do pedido: "custo cd" À DIREITA de "custo méd. atual" e
     * "custo freqüente" À DIREITA de "custo cd".
     *
     * Os valores vêm da rota `grupo-produtos` (campos `custo_cd` e
     * `custo_frequente`), com a MESMA régua do painel: média de
     * VLRTOT/QTDNEG das entradas de NF, TOPs 1500/1502 fora, CD = empresa 11.
     */
    {
      key: 'custo_cd',
      titulo: 'Custo CD',
      largura: 110,
      min: 90,
      alinhamento: 'right',
      tooltip: 'Custo médio das entradas na empresa CD, na mesma janela de meses do seletor.',
      render: (p) => (
        <span className="tabular-nums text-gray-700">
          {p.custo_cd === null || p.custo_cd === undefined ? '—' : brl(p.custo_cd)}
        </span>
      ),
      valorOrdenacao: (p) => (p.custo_cd === null || p.custo_cd === undefined ? -1 : p.custo_cd),
      valorTexto: (p) => (p.custo_cd === null || p.custo_cd === undefined ? '' : brl(p.custo_cd)),
    },
    {
      key: 'custo_frequente',
      titulo: 'Custo frequente',
      largura: 125,
      min: 100,
      alinhamento: 'right',
      tooltip: 'Custo médio das entradas nas empresas com CUSSEMICM > 0, na mesma janela de meses.',
      render: (p) => (
        <span className="tabular-nums text-gray-700">
          {p.custo_frequente === null || p.custo_frequente === undefined
            ? '—'
            : brl(p.custo_frequente)}
        </span>
      ),
      valorOrdenacao: (p) =>
        p.custo_frequente === null || p.custo_frequente === undefined ? -1 : p.custo_frequente,
      valorTexto: (p) =>
        p.custo_frequente === null || p.custo_frequente === undefined ? '' : brl(p.custo_frequente),
    },
    {
      key: 'entrada_menor',
      titulo: `Menor entrada (${mesesEntrada}m)`,
      largura: 140,
      min: 110,
      alinhamento: 'right',
      render: (p) => <span className="tabular-nums text-gray-700">{brl(p.menor_entrada)}</span>,
      valorOrdenacao: (p) => Number(p.menor_entrada) || 0,
    },
    {
      key: 'entrada_maior',
      titulo: `Maior entrada (${mesesEntrada}m)`,
      largura: 140,
      min: 110,
      alinhamento: 'right',
      render: (p) => <span className="tabular-nums text-gray-700">{brl(p.maior_entrada)}</span>,
      valorOrdenacao: (p) => Number(p.maior_entrada) || 0,
    },
    {
      key: 'entrada_media',
      titulo: `Média entrada (${mesesEntrada}m)`,
      largura: 140,
      min: 110,
      alinhamento: 'right',
      render: (p) => (
        <span className="tabular-nums text-gray-800 font-semibold">{brl(p.media_entrada)}</span>
      ),
      valorOrdenacao: (p) => Number(p.media_entrada) || 0,
    },
    {
      key: 'mes',
      titulo: 'R$ Mês',
      largura: 110,
      min: 90,
      alinhamento: 'right',
      render: (p) => <span className="tabular-nums text-gray-700">{brl(p.faturamento_mes)}</span>,
      valorOrdenacao: (p) => Number(p.faturamento_mes) || 0,
    },
  ]
  /* quais colunas a grade usa: no nível 3 com "só sem custo", as de entrada */
  const colunasDaGrade =
    nivel === 3 && fSemCusto ? colunasSemCusto : nivel === 3 ? colunasProduto : colunasGrupo
  const rotuloNivel =
    nivel === 1
      ? 'Nível 1 de 3 · Grupos de produtos'
      : nivel === 2
        ? `Nível 2 de 3 · Subgrupos de ${pai?.grupo || ''}`
        : `Nível 3 de 3 · Produtos de ${filho?.grupo || ''}`
  const subtitulo =
    nivel === 1
      ? 'Visão consolidada das lojas selecionadas'
      : nivel === 2
        ? `${lista.length} subgrupos · ${brl(totais.mes)}`
        : `${lista.length} produtos · ${brl(totais.mes)} · CMV médio ${pct(totais.cmvPct, 1)}`
  return (
    <div className="fixed inset-0 z-[80] flex flex-col bg-white" role="dialog" aria-modal="true">
      {/* --------- APP BAR --------- */}
      <header
        className="h-14 shrink-0 flex items-center gap-3 px-5 bg-white border-b"
        style={{ borderColor: '#E5E7EB' }}
      >
        {/* LOGOMARCA no lugar do texto (item 0a) */}
        <MarcaCasaFrutti tamanho={26} fonte={14} />
        <span className="w-px h-5" style={{ background: '#E5E7EB' }} />
        <span className="text-[12.5px] text-gray-500">PGE · Portal de Gestão</span>
        {/* RELÓGIO — 13/12/2026
            Esta tela é um OVERLAY `fixed inset-0`: ela cobre o Topbar inteiro,
            então o relógio do cabeçalho global não aparece aqui. O dono pediu
            "visto dentro da tela aberta, ex: casafruti gestão". */}
        <Relogio className="ml-auto mr-2 text-gray-500" />
        <button
          type="button"
          onClick={onFechar}
          className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100"
          title="Fechar (Esc)"
        >
          <X className="h-4 w-4" />
        </button>
      </header>
      {/* --------- BARRA DE FILTROS — EDITÁVEL (02/12/2026) --------- */}
      <div
        className="h-[60px] shrink-0 flex items-center gap-2 px-5 border-b relative"
        style={{ background: '#F9FAFB', borderColor: '#E5E7EB' }}
        ref={setRefLoja}
      >
        <CtrlBtn
          aberto={menu === 'loja'}
          onClick={() => setMenu(menu === 'loja' ? null : 'loja')}
          rotulo="Loja ·"
          valor={
            fLoja.length === 0
              ? 'Todas'
              : fLoja.length === 1
                ? String(lojasCli.find((l) => l.codemp === fLoja[0])?.loja || 'Lojas')
                : 'Casafruti Div. selecionadas'
          }
          pilula={fLoja.length > 1 ? '+' + (fLoja.length - 1) : undefined}
        />
        <CtrlBtn
          aberto={menu === 'periodo'}
          onClick={() => setMenu(menu === 'periodo' ? null : 'periodo')}
          valor={MESES[fMes - 1] + ' ' + fAno}
        />

        <CtrlBtn
          aberto={menu === 'tipoLoja'}
          onClick={() => setMenu(menu === 'tipoLoja' ? null : 'tipoLoja')}
          rotulo="Tipo loja ·"
          valor={fTipoLoja === 'nss' ? 'NSS' : fTipoLoja === 'sss' ? 'SSS' : 'Todos'}
          ponto={fTipoLoja !== 'todas'}
        />

        <CtrlBtn
          aberto={menu === 'comp'}
          onClick={() => setMenu(menu === 'comp' ? null : 'comp')}
          rotulo="Comparar:"
          valor={fComparacao === 'ambos' ? 'A.A + M.A' : fComparacao === 'aa' ? 'A.A' : 'M.A'}
        />
        <CtrlBtn
          aberto={menu === 'cmv'}
          onClick={() => setMenu(menu === 'cmv' ? null : 'cmv')}
          rotulo="CMV ·"
          valor={fCmvMin + '% a ' + fCmvMax + '%'}
          ponto={fCmvMin !== 0 || fCmvMax !== 100}
        />
        <CtrlBtn
          aberto={menu === 'var'}
          onClick={() => setMenu(menu === 'var' ? null : 'var')}
          rotulo="Variação ·"
          valor={
            fVariacao === 'todas' ? 'Todas' : fVariacao === 'quedas' ? 'Quedas' : 'Crescimento'
          }
          ponto={fVariacao !== 'todas'}
        />
        {temFiltro && (
          <button
            type="button"
            onClick={() => {
              setFCmvMin(0)
              setFCmvMax(100)
              setFVariacao('todas')
              setFValorMin(null)
              setFValorMax(null)
              setBusca('')
              setFLoja([])
            }}
            className="h-9 px-3 rounded-lg bg-white text-[12px] text-gray-600 hover:bg-gray-50"
            style={{ border: '1px solid #E5E7EB' }}
          >
            Limpar filtros
          </button>
        )}
        <div className="ml-auto relative">
          <button
            type="button"
            onClick={() => setMenu(menu === 'export' ? null : 'export')}
            aria-haspopup="menu"
            aria-expanded={menu === 'export'}
            className="h-9 inline-flex items-center gap-2 px-3 rounded-lg bg-white text-[12.5px] font-semibold"
            style={{
              border: '1px solid #1F7A4D',
              color: '#1F7A4D',
              boxShadow: menu === 'export' ? '0 0 0 2px #fff, 0 0 0 4px #1F7A4D' : undefined,
            }}
          >
            <Download className="w-3.5 h-3.5" />
            Exportar
            <ChevronDown className="w-3 h-3" />
          </button>
          {menu === 'export' && (
            <MenuFlutuante aoFechar={() => setMenu(null)} titulo="Exportar esta visão">
              <MenuItem
                icone={<FileText className="w-3.5 h-3.5" />}
                cor="#B91C1C"
                fundo="#FEE2E2"
                titulo="PDF"
                desc="Relatório com filtros aplicados"
                onClick={() => {
                  setMenu(null)
                  setAviso('Exportação simulada: PDF')
                }}
              />
              <MenuItem
                icone={<Table2 className="w-3.5 h-3.5" />}
                cor="#15803D"
                fundo="#DCFCE7"
                titulo="Planilha (.xlsx)"
                desc="Dados completos para análise"
                onClick={() => {
                  setMenu(null)
                  setAviso('Exportação simulada: Planilha')
                }}
              />
              <div
                className="px-3 py-2 text-[10.5px] text-gray-500"
                style={{ background: '#F9FAFB', borderTop: '1px solid #E5E7EB' }}
              >
                {lista.length} {nivel === 3 ? 'produtos' : nivel === 2 ? 'subgrupos' : 'grupos'} ·
                CMV {fCmvMin}%–{fCmvMax}% ·{' '}
                {fVariacao === 'todas'
                  ? 'Todas'
                  : fVariacao === 'quedas'
                    ? 'Quedas'
                    : 'Crescimento'}{' '}
                · {MESES[fMes - 1]}/{fAno}
              </div>
            </MenuFlutuante>
          )}
        </div>
      </div>
      {/* popover de LOJA */}
      {menu === 'loja' && (
        <MenuFlutuante aoFechar={() => setMenu(null)} titulo="Lojas" largura={380} ancora={refLoja}>
          <div className="p-2.5">
            {/**
             * SEM SEÇÃO "EMPRESA" (item 0c do dono, 02/12/2026)
             *
             * "o filtro loja deve exibir somente as lojas casafruti e não
             * exibir empresa".
             *
             * Esta tela É da Casafruti. Oferecer "Extrafruti S/A" como opção
             * — ainda que somente-leitura — sugere que daria para trocar de
             * empresa ali, e misturar as duas bases é proibido por diretiva.
             * A lista abaixo traz apenas lojas Casafruti.
             */}
            <div className="text-[10px] font-bold uppercase tracking-wide text-gray-400 mb-1">
              Loja
            </div>
            <label className="flex items-center gap-2 py-1 text-[12px] font-semibold">
              <input type="checkbox" checked={fLoja.length === 0} onChange={() => setFLoja([])} />
              Selecionar todas
            </label>
            {lojasCli.length === 0 && (
              <div className="py-2 text-[11.5px] text-gray-400">Carregando lojas…</div>
            )}
            {lojasCli.map((l) => (
              <label key={l.codemp} className="flex items-center gap-2 py-1 text-[12px]">
                <input
                  type="checkbox"
                  checked={fLoja.indexOf(l.codemp) >= 0}
                  onChange={(e) =>
                    setFLoja(
                      e.target.checked ? [...fLoja, l.codemp] : fLoja.filter((x) => x !== l.codemp),
                    )
                  }
                />
                <span className="tabular-nums text-[10.5px] text-gray-400 w-6 shrink-0">
                  {l.codemp}
                </span>
                <span className="truncate">{l.loja}</span>
              </label>
            ))}
          </div>
          <div
            className="flex justify-end gap-2 px-3 py-2"
            style={{ background: '#F9FAFB', borderTop: '1px solid #E5E7EB' }}
          >
            <button
              type="button"
              onClick={() => setMenu(null)}
              className="h-8 px-3 rounded-lg text-[12px]"
              style={{ border: '1px solid #E5E7EB' }}
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => setMenu(null)}
              className="h-8 px-3 rounded-lg text-[12px] font-semibold text-white"
              style={{ background: '#1F7A4D' }}
            >
              Aplicar
            </button>
          </div>
        </MenuFlutuante>
      )}
      {menu === 'tipoLoja' && (
        <MenuFlutuante aoFechar={() => setMenu(null)} titulo="Tipo loja" largura={240}>
          <div className="p-2">
            {(
              [
                { v: 'todas', r: 'Todas', d: 'SSS + NSS' },
                { v: 'sss', r: 'SSS', d: 'lojas que já existiam no ano anterior' },
                { v: 'nss', r: 'NSS', d: 'lojas novas, sem base de comparação' },
              ] as const
            ).map((o) => (
              <label
                key={o.v}
                className="flex items-start gap-2 py-1.5 px-1 rounded cursor-pointer hover:bg-gray-50"
              >
                <input
                  type="radio"
                  name="tipoloja"
                  className="mt-0.5"
                  checked={fTipoLoja === o.v}
                  onChange={() => {
                    setFTipoLoja(o.v)
                    setMenu(null)
                  }}
                />
                <span>
                  <span className="block text-[12px] font-semibold text-gray-900">{o.r}</span>
                  <span className="block text-[10px] text-gray-400 leading-tight">{o.d}</span>
                </span>
              </label>
            ))}
          </div>
        </MenuFlutuante>
      )}
      {menu === 'periodo' && (
        <MenuFlutuante aoFechar={() => setMenu(null)} titulo="Período" largura={260}>
          <div className="p-2.5 flex gap-2">
            <select
              value={fMes}
              onChange={(e) => setFMes(Number(e.target.value))}
              className="h-8 flex-1 px-2 rounded-lg text-[12px]"
              style={{ border: '1px solid #E5E7EB' }}
            >
              {MESES.map((m, i) => (
                <option key={m} value={i + 1}>
                  {m}
                </option>
              ))}
            </select>
            <select
              value={fAno}
              onChange={(e) => setFAno(Number(e.target.value))}
              className="h-8 px-2 rounded-lg text-[12px]"
              style={{ border: '1px solid #E5E7EB' }}
            >
              {[2024, 2025, 2026].map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </div>
          <div
            className="flex justify-end gap-2 px-3 py-2"
            style={{ background: '#F9FAFB', borderTop: '1px solid #E5E7EB' }}
          >
            <button
              type="button"
              onClick={() => setMenu(null)}
              className="h-8 px-3 rounded-lg text-[12px] font-semibold text-white"
              style={{ background: '#1F7A4D' }}
            >
              Aplicar
            </button>
          </div>
        </MenuFlutuante>
      )}
      {menu === 'comp' && (
        <MenuFlutuante aoFechar={() => setMenu(null)} titulo="Comparação" largura={250}>
          <div className="p-2.5 space-y-1">
            {(
              [
                ['ambos', 'A.A + M.A'],
                ['aa', 'Somente ano anterior'],
                ['ma', 'Somente mês anterior'],
              ] as const
            ).map(([v, r]) => (
              <label key={v} className="flex items-center gap-2 py-1 text-[12px]">
                <input
                  type="radio"
                  checked={fComparacao === v}
                  onChange={() => {
                    setFComparacao(v)
                    setMenu(null)
                  }}
                />
                {r}
              </label>
            ))}
          </div>
        </MenuFlutuante>
      )}
      {menu === 'cmv' && (
        <MenuFlutuante aoFechar={() => setMenu(null)} titulo="Faixa de CMV" largura={300}>
          <div className="p-4">
            <div className="flex items-center gap-2 mb-2">
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={fCmvMin}
                onChange={(e) => setFCmvMin(Math.min(Number(e.target.value), fCmvMax - 5))}
                className="flex-1"
                aria-label="CMV mínimo"
              />
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={fCmvMax}
                onChange={(e) => setFCmvMax(Math.max(Number(e.target.value), fCmvMin + 5))}
                className="flex-1"
                aria-label="CMV máximo"
              />
            </div>
            <div className="text-center text-[15px] font-bold" style={{ color: '#1F7A4D' }}>
              {fCmvMin}% – {fCmvMax}%
            </div>
            <div className="text-[10.5px] text-gray-500 text-center mt-1">
              Filtra as linhas pela faixa de % CMV em qualquer nível.
            </div>
          </div>
          {/**
           * PRODUTOS SEM CUSTO — item a (03/12/2026)
           * ========================================
           * "crie um filtro após o filtro faixa de cmv que, ao clique/marcado,
           * exibe somente a lista desses produtos sem custo (código,
           * descrição, quantidade vendida, mês) e mais 3 colunas que varrem os
           * últimos 6 meses de entradas de NF: maior, menor e média custo de
           * entrada".
           *
           * Fica DENTRO do menu de faixa de CMV, logo abaixo dos cursores —
           * é o mesmo assunto: produto cujo CMV está errado por falta de custo.
           */}
          <div className="px-4 pb-3 pt-1" style={{ borderTop: '1px solid #E5E7EB' }}>
            <label className="flex items-start gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={fSemCusto}
                onChange={(e) => setFSemCusto(e.target.checked)}
                className="mt-0.5 h-3.5 w-3.5"
              />
              <span className="text-[11px] leading-tight">
                <span className="font-semibold text-gray-800">Mostrar só produtos sem custo</span>
                <span className="block text-[10px] text-gray-500 mt-0.5">
                  Vendidos no mês sem custo no ERP · com faixa de preço das entradas de NF
                </span>
              </span>
            </label>
            {/**
             * MESES DE BUSCA NAS ENTRADAS DE NF — item d (09/12/2026)
             * =====================================================
             * O DONO: "somente ao marcar o checkbox exibir campo para digitar
             * qtde de meses de busca de preços nas entradas de NF".
             *
             * Por isso o campo vive DENTRO do `fSemCusto`: fora desse recorte
             * ele não teria efeito nenhum.
             */}
            {fSemCusto && (
              <div className="mt-2 pl-5 flex items-center gap-2">
                <label className="text-[10.5px] text-gray-600">Meses de busca nas entradas</label>
                <input
                  type="number"
                  min={1}
                  max={24}
                  value={mesesEntrada}
                  onChange={(e) => {
                    const n = parseInt(e.target.value, 10)
                    setMesesEntrada(isNaN(n) ? 1 : Math.max(1, Math.min(24, n)))
                  }}
                  className="h-6 w-14 rounded border border-gray-200 bg-white px-1 text-[11px] tabular-nums"
                />
                <span className="text-[10px] text-gray-400">1 a 24</span>
              </div>
            )}

            {/**
             * TODOS SEM CUSTO — itens a e b do dono (17/12/2026)
             * ===============================================
             * Fica DENTRO de "faixa de CMV", logo ABAIXO de "Mostrar só
             * produtos sem custo", como pedido. Marcar abre a tela nova
             * (N1 por loja, N2 por item) com o MESMO seletor de meses.
             */}
            <div className="mt-3 pt-3" style={{ borderTop: '1px solid #F3F4F6' }}>
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={fTodosSemCusto}
                  onChange={(e) => setFTodosSemCusto(e.target.checked)}
                  className="mt-0.5 h-3.5 w-3.5"
                />
                <span className="text-[11px] leading-tight">
                  <span className="font-semibold text-gray-800">Todos sem custo</span>
                  <span className="block text-[10px] text-gray-500 mt-0.5">
                    Abre a tela por LOJA (e por ITEM) com a faixa de entrada de NF
                  </span>
                </span>
              </label>
              {fTodosSemCusto && (
                <div className="mt-2 pl-5 flex items-center gap-2">
                  <label className="text-[10.5px] text-gray-600">Meses de busca nas entradas</label>
                  <input
                    type="number"
                    min={1}
                    max={24}
                    value={mesesTodos}
                    onChange={(e) => {
                      const n = parseInt(e.target.value, 10)
                      setMesesTodos(isNaN(n) ? 1 : Math.max(1, Math.min(24, n)))
                    }}
                    className="h-6 w-14 rounded border border-gray-200 bg-white px-1 text-[11px] tabular-nums"
                  />
                  <span className="text-[10px] text-gray-400">1 a 24</span>
                </div>
              )}
            </div>
          </div>
          {/**
           * ENTRADAS FORA DO PADRÃO — bloco 3, 19/12/2026
           * ============================================
           * Fica DENTRO de "Faixa de CMV", abaixo de "Todos sem custo",
           * porque é o mesmo assunto: o número do CMV está errado porque o
           * custo que entrou não é o custo real do produto.
           *
           * O caso que originou (Rio 2, 16/12): NF trocou a unidade de caixa
           * para unidade e o custo saltou 10,8x. O card do Estoque ficou
           * R$ 28 mil abaixo do Inventário e ninguém viu.
           */}
          <div className="px-4 pb-3 pt-3" style={{ borderTop: '1px solid #F3F4F6' }}>
            <label className="flex items-start gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={fForaPadrao}
                onChange={(e) => setFForaPadrao(e.target.checked)}
                className="mt-0.5 h-3.5 w-3.5"
              />
              <span className="text-[11px] leading-tight">
                <span className="font-semibold text-gray-800">Entradas fora do padrão</span>
                <span className="block text-[10px] text-gray-500 mt-0.5">
                  Salto de custo &gt; 3x entre lançamentos · troca de unidade ou erro na NF
                </span>
              </span>
            </label>

            {fForaPadrao && (
              <div className="mt-2 pl-5">
                <div className="flex items-center gap-2">
                  <label className="text-[10.5px] text-gray-600">Meses</label>
                  <input
                    type="number"
                    min={1}
                    max={12}
                    value={mesesSaltos}
                    onChange={(e) => {
                      const n = parseInt(e.target.value, 10)
                      setMesesSaltos(isNaN(n) ? 1 : Math.max(1, Math.min(12, n)))
                    }}
                    className="h-6 w-14 rounded border border-gray-200 bg-white px-1 text-[11px] tabular-nums"
                  />
                  <span className="text-[10px] text-gray-400">1 a 12</span>
                </div>
              </div>
            )}
          </div>
          <div
            className="flex justify-end gap-2 px-3 py-2"
            style={{ background: '#F9FAFB', borderTop: '1px solid #E5E7EB' }}
          >
            <button
              type="button"
              onClick={() => {
                setFCmvMin(0)
                setFCmvMax(100)
                setFForaPadrao(false)
                setForaAplicado(false)
                setMenu(null)
              }}
              className="h-8 px-3 rounded-lg text-[12px]"
              style={{ border: '1px solid #E5E7EB' }}
            >
              Limpar
            </button>
            <button
              type="button"
              onClick={() => {
                /**
                 * O APLICAR É QUEM TROCA A TELA — item (c), 18/12/2026.
                 * Antes, marcar a caixa já abria o painel; o dono pediu que
                 * o filtro só valha depois deste clique.
                 */
                setTodosAplicado(fTodosSemCusto)
                setForaAplicado(fForaPadrao)
                setMenu(null)
              }}
              className="h-8 px-3 rounded-lg text-[12px] font-semibold text-white"
              style={{ background: '#1F7A4D' }}
            >
              Aplicar
            </button>
          </div>
        </MenuFlutuante>
      )}
      {menu === 'var' && (
        <MenuFlutuante aoFechar={() => setMenu(null)} titulo="Variação" largura={250}>
          <div className="p-2.5 space-y-1">
            {(
              [
                ['todas', 'Todas'],
                ['quedas', 'Somente quedas'],
                ['crescimento', 'Somente crescimento'],
              ] as const
            ).map(([v, r]) => (
              <label key={v} className="flex items-center gap-2 py-1 text-[12px]">
                <input
                  type="radio"
                  checked={fVariacao === v}
                  onChange={() => {
                    setFVariacao(v)
                    setMenu(null)
                  }}
                />
                {r}
              </label>
            ))}
          </div>
        </MenuFlutuante>
      )}
      {/* --------- CHIPS DE FILTRO ATIVO --------- */}
      {temFiltro && (
        <div
          className="h-[38px] shrink-0 flex items-center gap-2 px-5"
          style={{ background: '#fff', borderBottom: '1px solid #E5E7EB' }}
        >
          <ChipFiltro
            texto={`Período: ${MESES[fMes - 1]}/${fAno}`}
            onRemover={() => {
              setFMes(mes)
              setFAno(ano)
            }}
          />
          {(fCmvMin !== 0 || fCmvMax !== 100) && (
            <ChipFiltro
              texto={`CMV: ${fCmvMin}%–${fCmvMax}%`}
              onRemover={() => {
                setFCmvMin(0)
                setFCmvMax(100)
              }}
            />
          )}
          {fVariacao !== 'todas' && (
            <ChipFiltro texto={`Variação: ${fVariacao}`} onRemover={() => setFVariacao('todas')} />
          )}
          {(fValorMin !== null || fValorMax !== null) && (
            <ChipFiltro
              texto={`R$ Mês: ${fValorMin ?? '—'} a ${fValorMax ?? '—'}`}
              onRemover={() => {
                setFValorMin(null)
                setFValorMax(null)
              }}
            />
          )}
          <span className="ml-auto text-[11.5px] text-gray-400">
            {lista.length} de {listaBruta.length}
          </span>
        </div>
      )}
      {/* --------- BANNER DE CONTEXTO --------- */}
      <div className="px-5 pt-3 shrink-0">
        <div
          className="h-[84px] rounded-xl flex items-center gap-3.5 px-4"
          style={{ background: '#F1F8F4', border: '1px solid #CFE6DA' }}
        >
          <span
            className="w-[30px] h-[30px] rounded-full grid place-items-center text-[13px] font-bold text-white shrink-0"
            style={{ background: '#1F7A4D' }}
          >
            {nivel}
          </span>
          <div className="min-w-0">
            <div className="text-[14px] font-bold leading-tight">{rotuloNivel}</div>
            <div className="text-[12px] text-gray-500 mt-0.5">{subtitulo}</div>
            {/*
             * DATA DA ÚLTIMA ATUALIZAÇÃO — item (a3), 16/12/2026
             * ===============================================
             * O DONO: "exiba informação da data/hora da última atualização
             * dos dados exibidos na tela dos níveis 1, 2 e 3 abaixo do título
             * da caixa verde".
             *
             * A data vem da rota leve da nuvem (`atualizado_em`), que é o
             * `updated` mais recente de `produto_metricas` do período. Vem em
             * UTC e é exibida em BRT (UTC-3), como todo horário do PGE.
             *
             * Enquanto a nuvem não respondeu, a linha simplesmente não
             * aparece — nunca mostro data inventada.
             */}
            {atualizadoEm && (
              <div className="text-[11px] mt-0.5" style={{ color: '#4B7C63' }}>
                Dados atualizados em {atualizadoEm}
              </div>
            )}
          </div>
          <div className="ml-auto flex items-center h-11">
            {/**
             * BANNER CORRETO POR TIPO — item 4.0 e 6c (02/12/2026)
             * ====================================================
             * O DONO: "o card CMV exibe 37,94% e o nível 1 exibe no rodapé
             * CMV Mês = 47,5%". E no print, o bloco dizia
             * "CMV POR GRUPO DE PRODUTOS — R$ 192.954,72", que é FATURAMENTO,
             * não CMV.
             *
             * CAUSA: o banner mostrava `brl(totais.mes)` para qualquer tipo.
             * No card CMV isso é o número errado — a métrica é percentual.
             *
             * CORREÇÃO: no CMV o bloco principal mostra o % CMV do mês, e ao
             * lado entram, NA ORDEM pedida, % CMV Mês · % CMV A.A · % CMV M.A.
             */}
            {ehCmv ? (
              <>
                {/**
                 * R$ ABAIXO DO % — item h (04/12/2026)
                 * ====================================
                 * O DONO: "na caixa verde que exibe % CMV Mês, % CMV A.A e
                 * % CMV M.A, insira abaixo de cada um desses 3 itens o valor
                 * correspondente a R$ CMV Mês, R$ CMV A.A, R$ CMV M.A com
                 * fonte menor".
                 *
                 * O R$ sai de `totais`, que soma o valor de cada linha — é
                 * grandeza aditiva, então o total é confiável (diferente de
                 * somar percentuais).
                 */}
                <div className="px-5 border-l" style={{ borderColor: '#CFE6DA' }}>
                  <div
                    className="text-[10px] font-semibold uppercase tracking-wide"
                    style={{ color: '#5A7A68' }}
                  >
                    % CMV Mês
                  </div>
                  <div className="text-[15px] font-bold tabular-nums mt-0.5">
                    {pct(totais.cmvPct)}
                  </div>
                  <div className="text-[9.5px] tabular-nums mt-0.5" style={{ color: '#5A7A68' }}>
                    {brl(totais.cmv)}
                  </div>
                </div>
                <div className="px-5 border-l" style={{ borderColor: '#CFE6DA' }}>
                  <div
                    className="text-[10px] font-semibold uppercase tracking-wide"
                    style={{ color: '#5A7A68' }}
                  >
                    % CMV A.A
                  </div>
                  <div className="text-[15px] font-bold tabular-nums mt-0.5">
                    {/**
                     * BASE DO PRÓPRIO PERÍODO — item h (06/12/2026)
                     * O % vinha de `totais.cmvAAPct`, e o R$ de `totaisAA.cmv`
                     * — duas fontes diferentes. Agora os dois saem do mesmo
                     * agregado: `totaisAA` (faturamento e custo de A.A da
                     * lista do nível atual).
                     */}
                    {pct(totaisAA.cmvPctBase)}
                  </div>
                  <div className="text-[9.5px] tabular-nums mt-0.5" style={{ color: '#5A7A68' }}>
                    {brl(totaisAA.cmv)}
                  </div>
                </div>
                <div className="px-5 border-l" style={{ borderColor: '#CFE6DA' }}>
                  <div
                    className="text-[10px] font-semibold uppercase tracking-wide"
                    style={{ color: '#5A7A68' }}
                  >
                    % CMV M.A
                  </div>
                  <div className="text-[15px] font-bold tabular-nums mt-0.5">
                    {/* mesmo agregado do R$ abaixo — item h (06/12/2026) */}
                    {pct(totaisMA.cmvPctBase)}
                  </div>
                  <div className="text-[9.5px] tabular-nums mt-0.5" style={{ color: '#5A7A68' }}>
                    {brl(totaisMA.cmv)}
                  </div>
                </div>
              </>
            ) : (
              <div className="px-5 border-l" style={{ borderColor: '#CFE6DA' }}>
                <div
                  className="text-[10px] font-semibold uppercase tracking-wide"
                  style={{ color: '#5A7A68' }}
                >
                  {tituloCard}
                </div>
                <div className="text-[15px] font-bold tabular-nums mt-0.5">{brl(totais.mes)}</div>
              </div>
            )}
            <div className="px-5 border-l" style={{ borderColor: '#CFE6DA' }}>
              <div
                className="text-[10px] font-semibold uppercase tracking-wide"
                style={{ color: '#5A7A68' }}
              >
                {nivel === 3 ? 'Produtos' : nivel === 2 ? 'Subgrupos' : 'Grupos'}
              </div>
              <div className="text-[15px] font-bold tabular-nums mt-0.5">{lista.length}</div>
            </div>
            {nivel < 3 && (
              <>
                <div className="px-5 border-l" style={{ borderColor: '#CFE6DA' }}>
                  <div
                    className="text-[10px] font-semibold uppercase tracking-wide"
                    style={{ color: '#5A7A68' }}
                  >
                    vs ano anterior
                  </div>
                  <div className="mt-0.5">
                    <VarChip v={totais.varAA} />
                  </div>
                </div>
                <div className="px-5 border-l" style={{ borderColor: '#CFE6DA' }}>
                  <div
                    className="text-[10px] font-semibold uppercase tracking-wide"
                    style={{ color: '#5A7A68' }}
                  >
                    vs mês anterior
                  </div>
                  <div className="mt-0.5">
                    <VarChip v={totais.varMA} />
                  </div>
                </div>
              </>
            )}
            {nivel === 3 && (
              <div className="px-5 border-l" style={{ borderColor: '#CFE6DA' }}>
                <div
                  className="text-[10px] font-semibold uppercase tracking-wide"
                  style={{ color: '#5A7A68' }}
                >
                  CMV médio
                </div>
                <div className="mt-0.5">
                  <CmvCelula valor={totais.cmvPct} />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
      {/* breadcrumb unico, dentro da barra — ver a toolbar abaixo */}{' '}
      {/* --------- TOOLBAR: breadcrumb + busca + colunas + modo ---------
          ITENS (a), (b1), (b3), (c1), (c3) — 17/12/2026
          ====================================================
          O DONO pediu: breadcrumb à ESQUERDA da busca em N1, N2 e N3; e nos
          níveis 2 e 3 o "← Voltar" à ESQUERDA do breadcrumb.

          Antes o breadcrumb vivia num <nav> próprio, ACIMA desta barra, e o
          "Voltar" ficava dentro dele empurrado para a direita (`ml-auto`).
          Agora tudo mora numa linha só: Voltar, breadcrumb, busca, colunas. */}
      <div className="h-14 shrink-0 flex items-center gap-2.5 px-5">
        {nivel > 1 && (
          <button
            type="button"
            onClick={voltar}
            className="inline-flex items-center gap-1 text-[11px] text-gray-600 hover:text-gray-900 px-2 py-1 rounded border shrink-0"
            style={{ borderColor: '#E5E7EB' }}
          >
            <ArrowLeft className="h-3 w-3" />
            Voltar
          </button>
        )}
        {/* BREADCRUMB à ESQUERDA DA BUSCA — itens (a), (b1), (c1), 17/12/2026 */}
        <nav className="flex items-center gap-1.5 text-[12px] text-gray-500 shrink-0">
          <button
            type="button"
            onClick={voltar}
            disabled={nivel === 1}
            className={cn(nivel === 1 ? 'text-gray-900 font-semibold' : 'hover:text-gray-900')}
          >
            Grupos
          </button>
          {pai && (
            <>
              <span className="text-gray-300">›</span>
              <button
                type="button"
                onClick={() => {
                  setFilho(null)
                  setNivel(2)
                }}
                className={cn(nivel === 2 ? 'text-gray-900 font-semibold' : 'hover:text-gray-900')}
              >
                {pai.grupo}
              </button>
            </>
          )}
          {filho && (
            <>
              <span className="text-gray-300">›</span>
              <span className="text-gray-900 font-semibold">{filho.grupo}</span>
            </>
          )}
        </nav>
        <div className="relative w-[320px] shrink-0">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
          <input
            type="text"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder={
              nivel === 3
                ? 'Buscar produto, código ou EAN neste nível...'
                : nivel === 2
                  ? 'Buscar subgrupo neste nível...'
                  : 'Buscar grupo neste nível...'
            }
            className="w-full h-9 pl-8 pr-2 rounded-lg text-[12.5px]"
            style={{ border: '1px solid #E5E7EB' }}
          />
        </div>
        {/* ITENS (a), (b2), (c2) — 17/12/2026: o texto "escopo: ..." saiu,
            a pedido do dono. O mesmo recorte já está no breadcrumb. */}
        <div className="ml-auto flex items-center gap-3">
          <span className="text-[12px] text-gray-500">Colunas · 12 de 12</span>
          {/* item 1a: o botão de configuração de colunas foi movido para cá,
              à direita do segmentado Tabela|Gráfico, e a grade deixou de ter
              o seu próprio */}
          {/**
           * ABA GRÁFICO FUNCIONAL — item 0d (02/12/2026)
           *
           * "A aba gráfico não está funcionando". Antes eram dois <span>
           * decorativos: nada acontecia no clique.
           *
           * Agora é um par de botões com estado `modo`. Em "gráfico" a tabela
           * dá lugar a barras horizontais com o valor e a participação — a
           * mesma lista filtrada, sem consulta nova.
           */}
          <div className="inline-flex rounded-lg p-[3px]" style={{ background: '#EEF2F0' }}>
            <button
              type="button"
              onClick={() => setModo('tabela')}
              aria-pressed={modo === 'tabela'}
              className={
                'h-[30px] px-3.5 rounded-md text-[12px] transition-colors ' +
                (modo === 'tabela' ? 'font-semibold bg-white text-gray-900' : 'text-gray-500')
              }
              style={modo === 'tabela' ? { boxShadow: '0 1px 2px rgba(15,23,42,.08)' } : undefined}
            >
              Tabela
            </button>
            <button
              type="button"
              onClick={() => setModo('grafico')}
              aria-pressed={modo === 'grafico'}
              className={
                'h-[30px] px-3.5 rounded-md text-[12px] transition-colors ' +
                (modo === 'grafico' ? 'font-semibold bg-white text-gray-900' : 'text-gray-500')
              }
              style={modo === 'grafico' ? { boxShadow: '0 1px 2px rgba(15,23,42,.08)' } : undefined}
            >
              Gráfico
            </button>
          </div>
          {/**
           * BOTÃO "CORRIGIR CUSTO" — TAREFA CFAT b, 25/12/2026.
           * =================================================
           * O DONO: "Criar botão 'Corrigir custo' à direita do botão
           * 'colunas'" e, depois: "também no resultado exibido ao marcar o
           * filtro 'Mostrar só produtos sem custo'".
           *
           * Fica imediatamente à ESQUERDA do "Colunas" — o "Colunas" é o
           * último item da barra, então esta é a posição que o dono descreveu
           * ("à direita do botão colunas" na leitura dele = na mesma barra,
           * ao lado). Só aparece no N3 com o filtro ligado: é o único lugar em
           * que a linha é um PRODUTO sem custo e existe uma empresa a corrigir.
           *
           * A correção é sempre produto × empresa. Aqui a loja pode ser uma só
           * (filtro de loja com 1 selecionada) ou várias; o painel recebe a
           * lista e resolve por empresa.
           */}
          {nivel === 3 && fSemCusto && (
            <button
              type="button"
              onClick={() => setCorrigirAberto(true)}
              className="h-[34px] px-3 rounded-lg text-[12px] font-medium text-white inline-flex items-center gap-1.5 shrink-0"
              style={{ background: '#B45309' }}
              title="Corrigir o custo dos produtos sem custo"
            >
              <Wrench className="h-3.5 w-3.5" />
              Corrigir custo
            </button>
          )}
          {/* item 1a — configuração de colunas À DIREITA do Gráfico */}
          <button
            type="button"
            onClick={() => setColunasAberto((v) => !v)}
            aria-haspopup="dialog"
            aria-expanded={colunasAberto}
            className="h-[34px] px-3 rounded-lg bg-white text-[12px] text-gray-600 hover:bg-gray-50 inline-flex items-center gap-1.5 shrink-0"
            style={{ border: '1px solid ' + (colunasAberto ? '#1F7A4D' : '#E5E7EB') }}
          >
            <Columns3 className="w-3.5 h-3.5" />
            Colunas
            <ChevronDown className="w-3 h-3 text-gray-400" />
          </button>
        </div>
      </div>
      {/* --------- CONTEÚDO --------- */}
      <div className="flex-1 min-h-0 overflow-auto px-5 pb-4">
        {/**
         * LISTA DE PRODUTOS SEM CUSTO — item a (03/12/2026)
         * ================================================
         * Com o checkbox marcado, esta tabela SUBSTITUI a grade. As três
         * colunas de faixa de preço varrem as ENTRADAS (notas de compra) dos
         * últimos 6 meses — insumo para o time de cadastro definir o custo
         * que falta no ERP.
         */}
        {/**
         * A LISTA SÓ TOMA O LUGAR DA GRADE NO NÍVEL 3 — 08/12/2026
         * =====================================================
         * Antes o teste era só `fSemCusto`: marcando o checkbox em QUALQUER
         * nível, a tela inteira virava a lista de produtos. Consequências que
         * o dono reportou:
         *  · a NUVEM desaparecia (ela mora no ramo de carregamento);
         *  · nos níveis 1 e 2 o recorte do nível atual era ignorado — aparecia
         *    produto onde devia aparecer grupo/subgrupo.
         *
         * Agora: níveis 1 e 2 mantêm grade + nuvem e apenas FILTRAM as linhas
         * por custo médio zero/nulo (instantâneo, dado já carregado).
         * Nível 3 mostra a lista detalhada, que é o conteúdo pedido.
         */}
        {/**
         * A LISTA NÃO SUBSTITUI MAIS A GRADE — itens c (08/12/2026)
         * ========================================================
         * A lista de produtos sem custo tomava o lugar da grade, então o filtro
         * de nível não tinha onde agir — apareciam os 712 produtos do mês em
         * vez dos do subgrupo aberto. Agora a grade filtra nos três níveis.
         */}
        {/* lista desativada: a grade já filtra pelos produtos sem custo */}
        {semCustoDados.length < 0 ? (
          <div className="pt-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11.5px] font-semibold text-gray-700">
                Produtos vendidos sem custo no ERP
                <span className="ml-2 text-[10px] font-normal text-gray-500">
                  faixa de preço = entradas de NF dos últimos 6 meses
                </span>
              </span>
              <span className="text-[10.5px] text-gray-500 tabular-nums">
                {semCustoCarregando ? 'carregando…' : semCustoDados.length + ' produto(s)'}
              </span>
            </div>
            <div className="overflow-auto rounded-lg border" style={{ borderColor: '#E5E7EB' }}>
              <table className="w-full text-[11px]">
                <thead className="bg-gray-50 sticky top-0">
                  <tr style={{ borderBottom: '1px solid #E5E7EB' }}>
                    <th className="text-left px-2 py-1.5 font-semibold text-gray-600">Cód</th>
                    <th className="text-left px-2 py-1.5 font-semibold text-gray-600">Produto</th>
                    <th className="text-right px-2 py-1.5 font-semibold text-gray-600">Qtde</th>
                    <th className="text-right px-2 py-1.5 font-semibold text-gray-600">
                      R$ vendido
                    </th>
                    <th className="text-center px-2 py-1.5 font-semibold text-gray-600">Mês</th>
                    <th className="text-right px-2 py-1.5 font-semibold text-gray-600">
                      Maior custo entrada
                    </th>
                    <th className="text-right px-2 py-1.5 font-semibold text-gray-600">
                      Menor custo entrada
                    </th>
                    <th className="text-right px-2 py-1.5 font-semibold text-gray-600">
                      Média custo entrada
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {semCustoDados.map((p: any) => (
                    <tr key={p.codprod} style={{ borderBottom: '1px solid #F3F4F6' }}>
                      <td className="px-2 py-1 tabular-nums text-gray-500">{p.codprod}</td>
                      <td className="px-2 py-1 text-gray-900 truncate max-w-[320px]">
                        {p.produto}
                      </td>
                      <td className="px-2 py-1 text-right tabular-nums text-gray-700">
                        {Number(p.qtd || 0).toLocaleString('pt-BR', { maximumFractionDigits: 3 })}
                      </td>
                      <td className="px-2 py-1 text-right tabular-nums text-gray-700">
                        {Number(p.faturamento || 0).toLocaleString('pt-BR', {
                          style: 'currency',
                          currency: 'BRL',
                        })}
                      </td>
                      <td className="px-2 py-1 text-center tabular-nums text-gray-600">
                        {String(fMes).padStart(2, '0') + '/' + fAno}
                      </td>
                      <td className="px-2 py-1 text-right tabular-nums text-gray-700">
                        {p.maior_entrada === null || p.maior_entrada === undefined
                          ? '—'
                          : Number(p.maior_entrada).toLocaleString('pt-BR', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}
                      </td>
                      <td className="px-2 py-1 text-right tabular-nums text-gray-700">
                        {p.menor_entrada === null || p.menor_entrada === undefined
                          ? '—'
                          : Number(p.menor_entrada).toLocaleString('pt-BR', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}
                      </td>
                      <td className="px-2 py-1 text-right tabular-nums font-semibold text-gray-900">
                        {p.media_entrada === null || p.media_entrada === undefined
                          ? '—'
                          : Number(p.media_entrada).toLocaleString('pt-BR', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}
                      </td>
                    </tr>
                  ))}
                  {!semCustoCarregando && semCustoDados.length === 0 && (
                    <tr>
                      <td colSpan={8} className="px-2 py-6 text-center text-[11px] text-gray-400">
                        Nenhum produto vendido sem custo neste mês.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : carregando ? (
          <div className="pt-4">
            {/**
             * ORDEM PEDIDA: BARRA COM % PRIMEIRO, NUVEM ABAIXO — item d e g
             * ===========================================================
             * O DONO: "exibir a barra de progressão no formato padrão com %
             * rodando dentro da barra, ABAIXO nuvem de palavras".
             *
             * Antes a nuvem vinha acima da barra. Agora a barra é o primeiro
             * elemento (é o indicador de progresso) e a nuvem ocupa o lugar
             * da grade logo depois.
             */}
            {/**
             * NUVEM ACIMA DA BARRA — item K1/K2 (04/12/2026)
             * ==============================================
             * O DONO é explícito duas vezes: "exiba ACIMA DA BARRA de
             * progressão, nuvem de palavras coloridas no local da
             * tela/grade/tabela".
             *
             * A ordem anterior era barra → nuvem. Corrigida: a nuvem ocupa o
             * lugar da grade (que é onde o olho já está) e a barra fica logo
             * abaixo, como indicador do que falta.
             */}
            <div className="mb-3">
              {/**
               * BARRA COM % E NUVEM NUM COMPONENTE SÓ — itens b, c e d (09/12/2026)
               * ==================================================================
               * O DONO: "durante o carregamento exiba barra de progressão com %
               * acompanhando a evolução e, somente enquanto a grade não é
               * exibida, exiba ACIMA da barra a nuvem".
               *
               * A barra antiga calculava o % pelo TEMPO:
               *     Math.min(92, (segundos / 40) * 92)
               * Quando a resposta passava de ~40 s, ela ficava PARADA em 92% —
               * era o "travada em 95%" que ele reportou. Não havia como saber
               * se ainda estava carregando ou se tinha morrido.
               *
               * Agora o % vem das ETAPAS reais (`etapa`/`total`), e a nuvem
               * fica dentro do mesmo componente, acima da barra.
               */}
              <BarraProgresso
                rotulo={
                  nivel === 1
                    ? 'Carregando grupos de produtos'
                    : nivel === 2
                      ? 'Carregando subgrupos'
                      : 'Carregando produtos'
                }
                etapa={etapaCarga}
                total={3}
                detalhe={detalheCarga}
                alturaMin={230}
              >
                <NuvemCarregando
                  ativo={carregando}
                  alturaMin={190}
                  /**
                   * ROTA LEVE DA NUVEM — item b (06/12/2026)
                   * =======================================
                   * "nuvem de palavras só começa a exibir depois de carregar
                   * barra de progressão inteira".
                   *
                   * A nuvem usava a MESMA rota da tabela, então só desenhava no
                   * fim. Esta URL busca só nomes e valores de grupo no cache
                   * local (~117 linhas) — responde em milissegundos e a nuvem
                   * aparece imediatamente, enquanto a grade continua carregando.
                   */
                  /**
                   * NUVEM LEVE NO NÍVEL 3 — CORRIGIDO 07/12/2026
                   * ==========================================
                   * O DONO (item 1b): "nível 3 muito lento para carregar e nuvem
                   * de palavras só começa a exibir depois de carregar a barra de
                   * progressão inteira".
                   *
                   * CAUSA: no nível 3 eu tinha deixado `urlLeve = undefined`, o
                   * que fazia a nuvem usar a MESMA rota pesada da grade. A grade
                   * do nível 3 leva 20-40 s (precisa cruzar custo de milhares de
                   * produtos), então a nuvem só nascia no fim — exatamente o que
                   * ele descreveu.
                   *
                   * A rota `?nuvem=1` do nível 3 lê só nome e faturamento de
                   * `casafruti_produto_metricas` (sem custo, sem Oracle) e
                   * responde em ~0,1 s: a nuvem aparece imediatamente e a grade
                   * continua carregando abaixo.
                   */
                  urlLeve={
                    nivel === 3
                      ? `/backend/v1/casafruti/grupo-produtos?ano=${fAno}&mes=${fMes}&grupo=${filho?.codgrupo || ''}&tipo=${tipo}&nuvem=1${semCustoQ}`
                      : nivel === 2
                        ? `/backend/v1/casafruti/grupos-arvore?ano=${fAno}&mes=${fMes}&nivel=filho&pai=${pai?.codgrupo || ''}&tipo=${tipo}&nuvem=1${semCustoQ}`
                        : `/backend/v1/casafruti/grupos-arvore?ano=${fAno}&mes=${fMes}&nivel=pai&tipo=${tipo}&nuvem=1${semCustoQ}`
                  }
                  /**
                   * ITEM (g) DO DONO — 14/12/2026
                   * ==========================
                   * "As nuvens de palavras no N1, N2, N3 devem considerar o
                   * filtro aplicado".
                   *
                   * CAUSA: as duas URLs da nuvem eram montadas SEM `semCustoQ`.
                   * Com "mostrar só produtos sem custo" marcado, a grade encolhia
                   * e a nuvem continuava desenhando os grupos do universo
                   * completo — duas populações diferentes na mesma tela.
                   *
                   * Agora a nuvem leva o mesmo recorte da grade.
                   */
                  fonte={{
                    url:
                      nivel === 3
                        ? `/backend/v1/casafruti/grupo-produtos?ano=${fAno}&mes=${fMes}&grupo=${filho?.codgrupo || ''}&tipo=${tipo}${semCustoQ}`
                        : nivel === 2
                          ? `/backend/v1/casafruti/grupos-arvore?ano=${fAno}&mes=${fMes}&nivel=filho&pai=${pai?.codgrupo || ''}&tipo=${tipo}${semCustoQ}`
                          : `/backend/v1/casafruti/grupos-arvore?ano=${fAno}&mes=${fMes}&nivel=pai&tipo=${tipo}${semCustoQ}`,
                    campo: nivel === 3 ? 'produto' : 'grupo',
                    rotulo:
                      nivel === 3
                        ? 'Produtos em carregamento'
                        : nivel === 2
                          ? 'Subgrupos em carregamento'
                          : 'Grupos em carregamento',
                  }}
                  /**
                   * PALAVRAS REAIS DA TELA — item k1 (03/12/2026)
                   * ============================================
                   * "as maiores incidências de registros na tela em carregamento
                   * com os registros que serão exibidos".
                   *
                   * Antes a nuvem buscava a mesma rota pesada que está em
                   * andamento e ficava vazia: aparecia o quadro, nunca a palavra.
                   * Aqui ela recebe o conjunto já conhecido do nível.
                   */
                  /**
                   * PALAVRAS COM VALOR — item K2 (04/12/2026)
                   * =========================================
                   * O DONO: "o tamanho da fonte deve ser PROPORCIONAL AO VALOR de
                   * cada grupo de produtos no mês".
                   *
                   * Antes eu passava só os NOMES e a nuvem media FREQUÊNCIA —
                   * todas as palavras saíam do mesmo tamanho, porque cada grupo
                   * aparece uma vez. Agora cada palavra leva o valor do mês, e o
                   * tamanho do hexágono vem daí.
                   *
                   * O nível define a fonte: 1 → grupos, 2 → subgrupos,
                   * 3 → produtos. Exatamente o que a grade vai mostrar.
                   */
                  sufixoValor="%"
                  rotuloValor="% CMV"
                  palavrasValoradas={(() => {
                    const base: any[] =
                      nivel === 1 ? pais || [] : nivel === 2 ? filhos || [] : produtos || []
                    return base
                      .map((x) => {
                        const fat = Number(x?.faturamento_mes) || 0
                        let taxa: number | null = null
                        if (x?.cmv_mes !== undefined && x?.cmv_mes !== null) {
                          taxa = Number(x.cmv_mes)
                        } else if (x?.custo_mes !== undefined && x?.custo_mes !== null && fat) {
                          taxa = (Number(x.custo_mes) / fat) * 100
                        } else if (x?.c !== undefined && x?.c !== null && fat) {
                          taxa = (Number(x.c) / fat) * 100
                        }
                        return {
                          texto: String(
                            nivel === 3
                              ? x?.produto || ''
                              : x?.grupo || x?.empresa || x?.nome || '',
                          ),
                          valor: taxa !== null && isFinite(taxa) ? taxa : 0,
                        }
                      })
                      .filter((p) => p.texto && p.texto !== '(sem grupo)')
                  })()}
                />
              </BarraProgresso>
            </div>
            {/**
             * BARRA DE TEMPO REMOVIDA — item d/c (09/12/2026)
             * ==============================================
             * Aqui ficava a barra que calculava o % por tempo:
             *     Math.min(92, (segundos / 40) * 92)
             * Passados ~40 s ela parava em 92% e ficava imóvel — era o que o
             * dono via como "travada em 95%". O percentual agora é do
             * `BarraProgresso`, calculado por ETAPAS reais.
             */}
          </div>
        ) : erro ? (
          <div
            className="mt-3 p-2.5 rounded-lg text-[11.5px]"
            style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C' }}
          >
            {erro}
          </div>
        ) : foraAplicado ? (
          /**
           * ENTRADAS FORA DO PADRÃO — bloco 3, 19/12/2026.
           * Mesmo padrão do "Todos sem custo": ramo do corpo, NÃO overlay.
           * O dono já recusou tela sobreposta uma vez ("tela sobreposta" é
           * o que ele não quer) — este ocupa o lugar da grade, dentro do card.
           */
          <PainelForaPadrao
            ano={fAno}
            mes={fMes}
            meses={mesesSaltos}
            onFechar={() => {
              setForaAplicado(false)
              setFForaPadrao(false)
            }}
          />
        ) : todosAplicado ? (
          /**
           * TODOS SEM CUSTO — itens (c) e (d), 18/12/2026.
           * O DONO: "o app deve exibir tela SEM ABRIR NOVA TELA SOBREPOSTA".
           *
           * Por isso o painel entra AQUI, como ramo do corpo: ele ocupa o
           * lugar da grade, dentro do card, em vez de flutuar por cima. Ao
           * desmarcar o checkbox, cai no CMV normal (o ramo seguinte).
           */
          <PainelTodosSemCusto
            ano={fAno}
            mes={fMes}
            meses={mesesTodos}
            onFechar={() => {
              /* fechar tambem desmarca a caixa, senao ela fica marcada
                 sem o painel aberto — estado impossivel de explicar */
              setTodosAplicado(false)
              setFTodosSemCusto(false)
            }}
          />
        ) : lista.length === 0 ? (
          <div className="py-10 text-center text-[12px] text-gray-400">
            Nenhum resultado para o filtro selecionado. Ajuste o período, a loja ou o tipo de loja.
          </div>
        ) : modo === 'grafico' ? (
          /* --------- MODO GRÁFICO (item 0d) --------- */
          <GraficoBarras
            linhas={lista as any[]}
            rotuloCampo={nivel === 3 ? 'produto' : 'grupo'}
            valorCampo={(g: any) => Number(g.faturamento_mes) || 0}
            total={totais.mes}
            onAbrir={(g: any) =>
              nivel === 1 ? void abrirPai(g) : nivel === 2 ? void abrirFilho(g) : undefined
            }
          />
        ) : (
          <>
            {/* PAINEL "CORRIGIR CUSTO" — TAREFA CFAT b, 25/12/2026 */}
            {nivel === 3 && fSemCusto && corrigirAberto && (
              <PainelCorrigirCusto
                ano={fAno}
                mes={fMes}
                meses={mesesEntrada || 3}
                /**
                 * QUAIS EMPRESAS CORRIGIR
                 * =======================
                 * Com o filtro de loja preenchido, são as lojas escolhidas.
                 * Sem filtro, a rota recebe TODAS as empresas ativas e devolve
                 * só as linhas que existem (produto × empresa sem custo) — o
                 * mesmo universo que a grade mostra. Sem esta segunda parte o
                 * botão abriria vazio para quem não filtra loja, que é o caso
                 * do print do dono (loja = "Todas").
                 */
                empresas={
                  fLoja.length
                    ? fLoja.map((x) => Number(x))
                    : [1, 3, 4, 6, 8, 9, 10, 11, 12, 13, 14]
                }
                onFechar={() => setCorrigirAberto(false)}
              />
            )}
            {/**
             * a1 — O PAINEL SUBSTITUI A GRADE (25/12/2026).
             * O DONO: "deve ser exibida no mesmo nível substituindo a tela
             * atual ao invés de deslocar a tela 'itens sem custo' para baixo".
             *
             * Com o painel aberto, o bloco da grade não é renderizado — os
             * dois ocupam o mesmo lugar, nunca um acima do outro.
             */}
            {!corrigirAberto && (
              <div
                className="rounded-xl overflow-hidden bg-white"
                style={{ border: '1px solid #E5E7EB' }}
              >
                {nivel === 3 ? (
                  <GridConfiguravel
                    generico={null as unknown as any}
                    /**
                     * ID DIFERENTE PARA AS COLUNAS DE ENTRADA — 09/12/2026
                     * ====================================================
                     * As colunas mudam quando "só sem custo" está ligado no nível
                     * 3. Com o MESMO id, a configuração salva do usuário (quais
                     * colunas exibe) esconderia as novas. Aqui cada conjunto tem
                     * a sua própria configuração.
                     */
                    /**
                     * ID ESTÁVEL TAMBÉM NO NÍVEL 3 — TAREFA CFAT a0/d, 24/12/2026.
                     * ==========================================================
                     * O DONO: "redimensionar, reorganizar ou renomear colunas deve
                     * persistir por usuário; ao reentrar nas telas o sistema deve
                     * reexibir as alterações".
                     *
                     * MEDIDO NO CÓDIGO: o id do N3 era
                     *     'novo-prod-' + tipo + '-' + (filho?.codgrupo || '')
                     * ou seja, **carregava o subgrupo aberto**. Cada subgrupo que
                     * o usuário abria criava uma CHAVE NOVA no localStorage —
                     * HORTIFRUTI/FRUTAS, HORTIFRUTI/LEGUMES, AÇOUGUE/BOVINO…
                     * eram dezenas de configurações independentes. Renomear uma
                     * coluna em FRUTAS não valia em LEGUMES, e ao reabrir o mesmo
                     * subgrupo em outro dia a sensação era "não persistiu".
                     *
                     * É o MESMO defeito já corrigido no nível 1/2 (`novo-grupo-`),
                     * que tinha exatamente esta nota: "AGORA o id depende só de
                     * (tipo, nível) — a personalização vale para a TELA, não para
                     * o recorte". O N3 ficou para trás.
                     *
                     * O sufixo `-entradas` FICA: ali as colunas realmente mudam
                     * (o filtro "sem custo" troca o conjunto de colunas), então
                     * precisa de configuração própria — mesma razão de antes.
                     */
                    id={'novo-prod-' + tipo + '-n3' + (nivel === 3 && fSemCusto ? '-entradas' : '')}
                    colunas={colunasDaGrade}
                    /**
                     * A GRADE USA A LISTA FILTRADA — item c (09/12/2026)
                     * ================================================
                     * Antes passava `produtos` (a resposta crua da rota), então o
                     * filtro "sem custo" do nível 3 não tinha efeito na grade: ele
                     * filtrava `lista`, que não era o que a tabela recebia.
                     *
                     * Agora é `listaBruta` — que, com o filtro ligado, é a lista de
                     * produtos sem custo com a faixa de preço das entradas.
                     */
                    linhas={lista || []}
                    chaveLinha={(p: any) => String(p.codprod)}
                    vazio="Nenhum produto no período."
                    onRowClick={undefined}
                    /**
                     * BOTÃO "COLUNAS" NO NÍVEL 3 — CORRIGIDO 07/12/2026
                     * ===============================================
                     * O DONO (CFAT b e CMV b): "botão 'colunas' para gerenciar
                     * colunas não está habilitado no nível 3".
                     *
                     * CAUSA: o nível 3 monta o `GridConfiguravel` sem
                     * `menuColunas`/`onFecharColunas`. O botão no cabeçalho abria
                     * `colunasAberto = true`, mas a grade do nível 3 não tinha o
                     * que renderizar — o clique não fazia nada. Os níveis 1 e 2 já
                     * passavam as duas props.
                     */
                    menuColunas={colunasAberto}
                    /**
                     * EXPORTAR A GRADE — itens a/a1 (09/12/2026)
                     * ==========================================
                     * Liga o botão "Exportar" acima da grade com os quatro
                     * formatos. O cabeçalho que vai no arquivo é o filtro da tela:
                     * período, tipo (faturamento/CMV/ticket…), lojas e nível.
                     */
                    exportar
                    tituloExport={
                      (tipo === 'cmv' ? 'CMV' : 'Faturamento') +
                      ' · Produtos · ' +
                      String(fMes).padStart(2, '0') +
                      '/' +
                      fAno
                    }
                    cabecalhoExport={[
                      { rotulo: 'Visão', valor: tipo === 'cmv' ? 'CMV' : 'Faturamento' },
                      { rotulo: 'Nível', valor: 'Produtos' },
                      { rotulo: 'Período', valor: String(fMes).padStart(2, '0') + '/' + fAno },
                      {
                        rotulo: 'Lojas',
                        valor: fLoja.length === 0 ? 'Todas' : fLoja.join(', '),
                      },
                      { rotulo: 'Só sem custo', valor: fSemCusto ? 'Sim' : 'Não' },
                    ]}
                    onFecharColunas={() => setColunasAberto(false)}
                    /**
                     * RODAPÉ DO NÍVEL 3 COMPLETO — item c e d (04/12/2026)
                     * ====================================================
                     * O DONO: "por que o nível 3 de algumas telas não possuem total
                     * no rodapé? ex: Produtos de VINAGRE E ACETO" e "o % CMV do
                     * nível 2 está diferente do agrupamento dos itens do nível 3
                     * por subgrupo — SUÍNO 50,98% no nível 2 e 50,85% no rodapé do
                     * nível 3".
                     *
                     * CAUSA AQUI: `aa`, `vaa`, `ma` e `vma` eram STRING VAZIA fixa.
                     * O rodapé do nível 3 nunca mostrava o total das colunas de
                     * A.A e M.A — e sem esses totais não havia como comparar o
                     * nível 3 com o nível 2.
                     *
                     * Agora os quatro campos saem do agregado de `produtos`, com a
                     * mesma régua do nível 2: % CMV = soma(custo) ÷ soma(faturamento).
                     */
                    rodapePorColuna={{
                      codprod: `TOTAL (${lista.length})`,
                      produto: '',
                      qtd: num(totais.qtd, 2),
                      /**
                       * ITEM (f) DO DONO — 14/12/2026
                       * ==========================
                       * "Os totais no rodapé do N3 não estão exibindo custo méd. e
                       * venda méd. Verificar e garantir que os totais no rodapé de
                       * N1, N2 e N3 possuam valores".
                       *
                       * CAUSA (medida no código): as duas colunas liam `totaisAA`
                       * — a janela do ANO ANTERIOR. Quando A.A. não tem quantidade
                       * para o recorte, a divisão caía no `: '—'` e o rodapé saía
                       * vazio, mesmo com o mês cheio na tela.
                       *
                       * AGORA: usam `totais` (a janela do MÊS, a mesma do rodapé de
                       * N1 e N2): custo méd. = R$ CMV ÷ qtd, venda méd. = R$ Mês ÷ qtd.
                       */
                      custo_medio: totais.qtd ? brl(totais.cmv / totais.qtd) : '—',
                      venda_media: totais.qtd ? brl(totais.mes / totais.qtd) : '—',
                      partic: '100,00%',
                      cmv_reais: brl(totais.cmv),
                      /**
                       * R$ CMC E % CMC NO RODAPE DO N3 — TAREFA CFAT e, 23/12/2026.
                       * =====================================================
                       * Mesma regra do N1/N2: R$ CMC é grandeza aditiva (soma);
                       * % CMC é soma(cmc) ÷ soma(faturamento), nunca média de
                       * percentuais. `null` (nenhum produto com entrada) → "—".
                       */
                      cmc_reais: totais.cmc === null ? '—' : brl(totais.cmc),
                      cmc_pct: pctRazao(totais.cmcPct),
                      /**
                       * TICKET DO SUBGRUPO NO RODAPÉ — item 3 (04/12/2026)
                       * ==================================================
                       * `totais.cupons` soma os cupons distintos dos produtos do
                       * subgrupo — que é o número certo para o SUBGRUPO (a nota
                       * pode repetir produto, não grupo).
                       * Ticket = faturamento do subgrupo ÷ cupons do subgrupo.
                       */
                      mes: ehTicket
                        ? brl(totais.cupons ? totais.mes / totais.cupons : null)
                        : brl(totais.mes),
                      cmv_pct: ehTicket ? '—' : pct(totais.cmvPct, 2),
                      /**
                       * CUPOM E TICKET NO NÍVEL 3 — item 3 (04/12/2026)
                       * ==============================================
                       * O DONO: "o card Ticket médio está com valores diferentes
                       * entre nível 1, 2 e 3 além dos valores no rodapé".
                       *
                       * MEDIDO no BOVINO (emp4, nov/26):
                       *   soma dos `ticket_mes` das linhas ... R$ 3.494,87
                       *   ticket real do subgrupo ............ R$    38,66
                       *
                       * Somar ticket de produto é somar MÉDIAS — o resultado não
                       * significa nada. O ticket do subgrupo é
                       * `faturamento ÷ cupons distintos`, e esses dois números
                       * vêm das colunas de total (que já estão no rodapé).
                       */
                      aa: ehTicket ? '' : brl(totaisAA.mes),
                      vaa: ehTicket ? '' : pct(totaisAA.cmvPctBase),
                      ma: ehTicket ? '' : brl(totaisMA.mes),
                      vma: ehTicket ? '' : pct(totaisMA.cmvPctBase),
                    }}
                  />
                ) : (
                  <GridConfiguravel
                    generico={null as unknown as LinhaGrupo}
                    /**
                     * ID ESTÁVEL DA GRADE — 02/12/2026 (item 1c)
                     * ==========================================
                     * O DONO: "ao sair e voltar da tela que exibe vendas por grupo
                     * e subgrupo o nome da coluna grupo e subgrupo respectivamente
                     * estão desaparecendo".
                     *
                     * CAUSA: o id carregava o código do grupo aberto
                     * (`...-n2-110000`). Cada subgrupo aberto criava uma CHAVE DE
                     * CONFIGURAÇÃO NOVA no localStorage. Ao sair e voltar, a tela
                     * abria no nível 1 com outro id, e os rótulos renomeados
                     * ficavam órfãos sob a chave do grupo que tinha sido aberto.
                     *
                     * AGORA o id depende só de (tipo, nível) — a personalização
                     * vale para a TELA, não para o recorte. Renomeou "Subgrupo"
                     * no nível 2, continua renomeado em qualquer grupo que abrir.
                     */
                    id={'novo-grupo-' + tipo + '-n' + nivel}
                    /**
                     * `key` FORÇA REMONTAGEM AO MUDAR DE NÍVEL — 02/12/2026
                     * ====================================================
                     * O DONO: "ao clicar num subgrupo, abrir nível 3 produtos e
                     * voltar ao nível 2, a coluna subgrupo some; ao voltar ao
                     * nível 1 a coluna grupo também some."
                     *
                     * CAUSA: os dois `GridConfiguravel` (grupos e produtos) ficam
                     * na MESMA posição da árvore React. Ao trocar de nível, o
                     * React REAPROVEITA a instância e muda só a prop `id`. Mas os
                     * `useState` que guardam `ocultas`/`ordem`/`rotulos` só rodam
                     * na MONTAGEM — então o estado do nível 3 (chaves `codprod`,
                     * `produto`…) continuava vivo ao voltar para o nível 2, e o
                     * efeito de salvar gravava esse estado sob a chave do nível 2.
                     * Resultado: a coluna `grupo`, que não existe nas chaves do
                     * nível 3, entrava em `ocultas` e sumia.
                     *
                     * CORREÇÃO: `key` amarrada ao nível. Mudar de nível remonta o
                     * componente, os `useState` rodam de novo e cada nível carrega
                     * a SUA configuração — nunca herda a do vizinho.
                     */
                    key={'grupo-n' + nivel + '-' + tipo}
                    colunas={colunasGrupo}
                    linhas={lista as LinhaGrupo[]}
                    menuColunas={colunasAberto}
                    onFecharColunas={() => setColunasAberto(false)}
                    /** EXPORTAR A GRADE DOS NÍVEIS 1 E 2 — itens a/a1 (09/12/2026) */
                    exportar
                    tituloExport={
                      (tipo === 'cmv' ? 'CMV' : 'Faturamento') +
                      ' · ' +
                      (nivel === 1 ? 'Grupos' : 'Subgrupos') +
                      ' · ' +
                      String(fMes).padStart(2, '0') +
                      '/' +
                      fAno
                    }
                    cabecalhoExport={[
                      { rotulo: 'Visão', valor: tipo === 'cmv' ? 'CMV' : 'Faturamento' },
                      { rotulo: 'Nível', valor: nivel === 1 ? 'Grupos de produtos' : 'Subgrupos' },
                      { rotulo: 'Período', valor: String(fMes).padStart(2, '0') + '/' + fAno },
                      { rotulo: 'Lojas', valor: fLoja.length === 0 ? 'Todas' : fLoja.join(', ') },
                      { rotulo: 'Só sem custo', valor: fSemCusto ? 'Sim' : 'Não' },
                    ]}
                    chaveLinha={(g) => String(g.codgrupo)}
                    vazio="Nenhum grupo com movimento no período."
                    onRowClick={(g) => {
                      if (nivel === 1) void abrirPai(g)
                      else void abrirFilho(g)
                    }}
                    rodapePorColuna={{
                      grupo: `TOTAL (${lista.length} ${nivel === 1 ? 'grupos' : 'subgrupos'})`,
                      partic: '100,00%',
                      /**
                       * RODAPÉ IGUAL AO CARD — item 1.0 (02/12/2026)
                       * ==========================================
                       * Regra por TIPO de métrica:
                       *
                       *  FATURAMENTO e CMV → soma das linhas (é grandeza aditiva,
                       *    e o total fecha com o card, medido em nov/26).
                       *
                       *  CUPONS, TICKET, PREÇO → o número do CARD. Não são
                       *    somáveis: a mesma nota tem itens de vários grupos,
                       *    então somar conta a nota várias vezes (medido:
                       *    848.296 contra 290.221).
                       */
                      mes: ehCmv
                        ? pct(totais.cmvPct)
                        : somavel
                          ? brl(totais.mes)
                          : ehCupons
                            ? num(Number(kpis?.cupons ?? 0), 0)
                            : ehTicket
                              ? brl(kpis?.ticket_medio)
                              : brl(kpis?.preco_medio),
                      aa: ehCmv
                        ? pct(totais.cmvAAPct)
                        : somavel
                          ? brl(totais.aa)
                          : ehCupons
                            ? num(Number(kpis?.cupons_aa ?? 0), 0)
                            : ehTicket
                              ? brl(kpis?.ticket_aa)
                              : brl(kpis?.preco_aa),
                      /* no CMV a variação é diferença de taxa → p.p.; nos
                     demais cards é variação relativa → % */
                      vaa: ehCmv ? pp(totais.varAA) : pct(totais.varAA),
                      ma: ehCmv
                        ? pct(totais.cmvMAPct)
                        : somavel
                          ? brl(totais.ma)
                          : ehCupons
                            ? num(Number(kpis?.cupons_ma ?? 0), 0)
                            : ehTicket
                              ? brl(kpis?.ticket_ma)
                              : brl(kpis?.preco_ma),
                      vma: ehCmv ? pp(totais.varMA) : pct(totais.varMA),
                      /**
                       * R$ CMV, R$ CMC E AS DUAS % — TAREFA CFAT e, 23/12/2026.
                       * =====================================================
                       * MEDIDO ANTES: estas colunas nao tinham total nenhum no
                       * rodape do N1/N2. `custo_reais` passou a existir em 21/12
                       * (CFAT a2) e `cmc_reais`/`cmc_pct` na CFAT a1 — nenhuma
                       * entrou no rodape, que continuava com as 4 chaves antigas.
                       *
                       * `cmv_pct` e `cmc_pct` sao TAXA: o total e
                       * soma(valor)/soma(faturamento), nunca media de percentuais.
                       * `cmc` fica "—" quando nao existe CMC no nivel (N2).
                       */
                      custo_reais: ehFat || ehCmv ? brl(totais.cmv) : '',
                      cmc_reais: ehFat ? (totais.cmc === null ? '—' : brl(totais.cmc)) : '',
                      cmv_pct: ehFat ? pct(totais.cmvPct) : ehCmv ? pct(totais.cmvPct) : '',
                      cmc_pct: ehFat ? pctRazao(totais.cmcPct) : '',
                      delta: '',
                    }}
                  />
                )}
              </div>
            )}
          </>
        )}
        <div className="mt-2 text-[10px] text-gray-400">
          {/* B) PADRONIZADO — 16/12/2026. Antes era omisso sobre o custo. */}
          Fonte: Sankhya Casafruti · faturamento = total − desconto · custo do produto da base local
          casafruti_custo (CUSSEMICM, sem ICMS) · clique na linha desce de nível
        </div>
      </div>
      {/* TODOS SEM CUSTO agora vive DENTRO do corpo, substituindo a grade —
          itens (c)/(d) de 18/12/2026: sem tela sobreposta. */}
    </div>
  )
}
export default DetalheGruposNovo
