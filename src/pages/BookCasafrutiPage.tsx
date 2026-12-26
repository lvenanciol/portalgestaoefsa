import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  BookOpen,
  Loader2,
  RefreshCw,
  Settings2,
  Users,
  SlidersHorizontal,
  FileText,
  Download,
  Send,
  AlertTriangle,
  CheckCircle2,
  PlayCircle,
  Sparkles,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { usePermissoes } from '@/hooks/use-permissoes'
import { LogoCasaFrutti } from '@/components/casafruti/LogoCasaFrutti'
import { GridConfiguravel, type ColunaGrid } from '@/components/common/GridConfiguravel'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

/**
 * BOOK CASAFRUTI — P1 (tela administrativa)
 * =========================================
 * Escopo autorizado em 26/12/2026: lista de books, configuração persistida,
 * destinatários, parâmetros de alerta, prévia e log de envios.
 *
 * O QUE ESTA TELA NÃO FAZ (de propósito):
 *   · não calcula KPIs nem lê dados mensais como se fossem diários;
 *     a prévia permanece indisponível até a P2;
 *   · não gera PDF (P3) nem envia e-mail (P5). "Gerar agora" registra o book
 *     com status `gerando` e a tela diz que a geração entra na P3.
 *
 * Toda escrita passa por rota do backend que confere grupo Admin, exige
 * justificativa e grava em `book_casafruti_auditoria`.
 */

type Livro = {
  id: string
  data_referencia: string
  versao: number
  status: string
  modo: string
  destinatarios: number
  enviado_em: string
}
type Envio = {
  id: string
  ocorrido_em: string
  destinatario: string
  provedor: string
  modo: string
  resultado: string
  mensagem: string
}
type Parametros = {
  cmv_pp_vermelho: number
  perdas_pct_vermelho: number
  perdas_pct_amarelo: number
  inventario_pct_vermelho: number
  cmv_meta_pct: number
  cobertura_ruptura_dias: number
  cobertura_excesso_dias: number
  ticket_queda_pct_amarelo: number
}
type Config = {
  modo: 'link_assinado' | 'anexo'
  validade_dias: number
  provedor: 'smtp' | 'outlook'
  horario: string
  referencia: string
  ativo: boolean
  revisao: number
  parametros: Parametros
}
type Destino = { tipo: 'usuario' | 'grupo'; id: string; ativo: boolean }
type Semaforo = 'verde' | 'amarelo' | 'vermelho' | 'nd'
type LinhaDia = {
  codemp: number
  loja: string
  eh_loja: boolean
  faturamento: number
  cupons: number
  ticket: number | null
  cmv_custo: number | null
  cmv_pct: number | null
  perdas: number
  perdas_pct: number | null
  consumo: number | null
  despesas: number | null
  capex: number | null
  semaforo: { cmv: Semaforo; perdas: Semaforo }
}
type StatusEnvio = {
  ok: boolean
  data_ref: string
  calculado: boolean
  status_dia: string
  sem_custo: string[]
  faturamento: number
  enviado: boolean
  destinatarios_enviados: number
  envios: number
  teste: number
  config: { ativo: boolean; modo: string; provedor: string; horario: string } | null
}
type ResultadoEnvio = {
  ok: boolean
  data_ref: string
  status_dia: string
  anexo_bytes: number
  enviados: number
  pulados: number
  falharam: number
  erro?: string
  detalhes: { destinatario: string; resultado: string; motivo: string }[]
}
type Parecer = {
  ok: boolean
  data_ref: string
  existe?: boolean
  reaproveitado?: boolean
  texto?: string
  criado_em?: string
  tentativas?: number
  conferencia?: { ok: boolean; numeros_conferidos: boolean; problemas: string[] }
  erro?: string
  problemas?: string[]
}
type DiaBook = {
  ok: boolean
  data_ref: string
  calculado: boolean
  lojas: LinhaDia[]
  rede: {
    faturamento: number
    cupons: number
    qtd: number
    ticket: number | null
    cmv_custo: number | null
    cmv_pct: number | null
    perdas: number
    perdas_pct: number | null
    consumo: number
    despesas: number
    capex: number
  }
  semaforo: { cmv: Semaforo; perdas: Semaforo }
  limiares: Record<string, number>
}
type Dados = {
  configuracao: Config
  catalogo: { usuarios: { id: string; nome: string }[]; grupos: { id: string; nome: string }[] }
  destinos: Destino[]
  destinatarios_efetivos: number
  admins_padrao: number
  livros: Livro[]
  mais_livros: boolean
  envios: Envio[]
  mais_envios: boolean
}

const STATUS: Record<string, { rotulo: string; cor: string }> = {
  gerando: { rotulo: 'Gerando', cor: 'bg-sky-50 text-sky-700 border-sky-200' },
  gerado: { rotulo: 'Gerado', cor: 'bg-slate-50 text-slate-700 border-slate-200' },
  enviado: { rotulo: 'Enviado', cor: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  falhou: { rotulo: 'Falhou', cor: 'bg-red-50 text-red-700 border-red-200' },
  parcial: { rotulo: 'Parcial', cor: 'bg-amber-50 text-amber-700 border-amber-200' },
}
const MODOS: Record<string, string> = { link_assinado: 'Link assinado', anexo: 'Anexo direto' }
const PROVEDORES: Record<string, string> = { smtp: 'SMTP', outlook: 'Outlook' }
const PARAM_ROTULO: Record<
  keyof Parametros,
  { rotulo: string; unidade: string; passo: string; max: number }
> = {
  cmv_pp_vermelho: { rotulo: 'CMV acima da meta', unidade: 'p.p.', passo: '0.1', max: 100 },
  perdas_pct_vermelho: {
    rotulo: 'Perdas sobre a venda líquida — vermelho',
    unidade: '%',
    passo: '0.1',
    max: 100,
  },
  perdas_pct_amarelo: {
    rotulo: 'Perdas sobre a venda líquida — amarelo',
    unidade: '%',
    passo: '0.1',
    max: 100,
  },
  inventario_pct_vermelho: {
    rotulo: 'Desvio de inventário sobre a venda',
    unidade: '%',
    passo: '0.1',
    max: 100,
  },
  cmv_meta_pct: {
    rotulo: 'Meta de CMV da rede (sem ela o CMV fica N/D)',
    unidade: '%',
    passo: '0.1',
    max: 100,
  },
  cobertura_ruptura_dias: {
    rotulo: 'Cobertura — ruptura abaixo de',
    unidade: 'dias',
    passo: '1',
    max: 365,
  },
  cobertura_excesso_dias: {
    rotulo: 'Cobertura — excesso acima de',
    unidade: 'dias',
    passo: '1',
    max: 365,
  },
  ticket_queda_pct_amarelo: {
    rotulo: 'Ticket médio — queda contra 7 dias',
    unidade: '%',
    passo: '0.1',
    max: 100,
  },
}

const brl = (v: number | null | undefined) =>
  v === null || v === undefined
    ? 'N/D'
    : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const num = (v: number | null | undefined) =>
  v === null || v === undefined ? 'N/D' : v.toLocaleString('pt-BR')
const pct = (v: number | null | undefined) =>
  v === null || v === undefined ? 'N/D' : v.toFixed(2).replace('.', ',') + '%'
/**
 * PDF DO DIA — P3.
 * O endpoint devolve bytes com `Content-Type: application/pdf`, não JSON, então
 * NÃO dá para usar `pb.send` (que desserializa). Vai por `fetch` com o token da
 * sessão; a resposta vira blob e daí um link temporário: `inline` abre em outra
 * aba, `attachment` baixa. O token não vai na URL — vai no cabeçalho.
 */
const abrirPdf = async (data: string, baixar: boolean) => {
  const base = (import.meta.env.VITE_POCKETBASE_URL || '').replace(/\/$/, '')
  const url = `${base}/backend/v1/casafruti/book-p3/pdf?data=${encodeURIComponent(data)}${baixar ? '&baixar=1' : ''}`
  const resp = await fetch(url, {
    headers: { Authorization: pb.authStore.token || '' },
  })
  if (!resp.ok) {
    let msg = `HTTP ${resp.status}`
    try {
      const j = await resp.json()
      msg = j?.message || j?.erro || msg
    } catch {
      /* corpo não-JSON: fica o status */
    }
    throw new Error(msg)
  }
  const blob = await resp.blob()
  const objUrl = URL.createObjectURL(blob)
  if (baixar) {
    const a = document.createElement('a')
    a.href = objUrl
    a.download = `book-casafruti-${data}.pdf`
    document.body.appendChild(a)
    a.click()
    a.remove()
  } else {
    window.open(objUrl, '_blank', 'noopener')
  }
  // o link vive o suficiente para o download/aba abrir; depois é liberado
  setTimeout(() => URL.revokeObjectURL(objUrl), 60000)
}

const COR: Record<Semaforo, { fundo: string; texto: string; rotulo: string }> = {
  verde: {
    fundo: 'bg-emerald-50 border-emerald-200',
    texto: 'text-emerald-700',
    rotulo: 'No alvo',
  },
  amarelo: { fundo: 'bg-amber-50 border-amber-200', texto: 'text-amber-700', rotulo: 'Atenção' },
  vermelho: { fundo: 'bg-red-50 border-red-200', texto: 'text-red-700', rotulo: 'Fora do limite' },
  nd: { fundo: 'bg-gray-50 border-gray-200', texto: 'text-gray-500', rotulo: 'N/D' },
}
const diaBrasilia = (diasAtras = 0) =>
  new Date(Date.now() - (3 + diasAtras * 24) * 3600000).toISOString().slice(0, 10)
const mesAtual = () => diaBrasilia().slice(0, 7)
const dataBR = (iso: string) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '—')
const horaBR = (iso: string) =>
  iso
    ? new Date(iso.replace(' ', 'T')).toLocaleString('pt-BR', {
        timeZone: 'America/Sao_Paulo',
        dateStyle: 'short',
        timeStyle: 'short',
      })
    : '—'
export default function BookCasafrutiPage() {
  const { isAdmin, carregando: carregandoPerm } = usePermissoes()
  const [dados, setDados] = useState<Dados | null>(null)
  const [erro, setErro] = useState('')
  const [carregando, setCarregando] = useState(true)
  const [filtroMes, setFiltroMes] = useState(mesAtual())
  const [filtroStatus, setFiltroStatus] = useState('todos')
  const [pagina, setPagina] = useState(1)
  const [paginaLog, setPaginaLog] = useState(1)
  const [dialogo, setDialogo] = useState<
    null | 'configuracao' | 'parametros' | 'destinatarios' | 'gerar' | 'calcular'
  >(null)
  const [dia, setDia] = useState<string>(diaBrasilia(1))
  const [diaDados, setDiaDados] = useState<DiaBook | null>(null)
  const [diaErro, setDiaErro] = useState('')
  const [diaCarregando, setDiaCarregando] = useState(false)
  const [pdfRodando, setPdfRodando] = useState(false)
  const [parecer, setParecer] = useState<Parecer | null>(null)
  const [parecerRodando, setParecerRodando] = useState(false)
  const [parecerErro, setParecerErro] = useState('')
  const [statusEnvio, setStatusEnvio] = useState<StatusEnvio | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [envioErro, setEnvioErro] = useState('')
  const [envioOk, setEnvioOk] = useState<ResultadoEnvio | null>(null)
  const [aviso, setAviso] = useState('')

  const carregar = useCallback(async () => {
    setCarregando(true)
    setErro('')
    try {
      const qs = new URLSearchParams({
        periodo: filtroMes,
        status: filtroStatus === 'todos' ? '' : filtroStatus,
        pagina: String(pagina),
        pagina_log: String(paginaLog),
      })
      const r = await pb.send(`/backend/v1/casafruti/book-p1?${qs.toString()}`, { method: 'GET' })
      setDados(r as Dados)
    } catch (e: any) {
      setErro(String(e?.message || e).slice(0, 180))
    } finally {
      setCarregando(false)
    }
  }, [filtroMes, filtroStatus, pagina, paginaLog])

  useEffect(() => {
    if (isAdmin) carregar()
  }, [isAdmin, carregar])

  const carregarParecer = useCallback(async (data: string) => {
    setParecerErro('')
    try {
      const r = await pb.send(
        `/backend/v1/casafruti/book-p4/parecer?data=${encodeURIComponent(data)}`,
        { method: 'GET' },
      )
      setParecer(r as Parecer)
    } catch (e: any) {
      setParecer(null)
      // 404 aqui é "dia sem parecer", não erro de tela
      const msg = String(e?.message || e)
      if (!/404/.test(msg)) setParecerErro(msg.slice(0, 180))
    }
  }, [])

  const gerarParecer = useCallback(
    async (data: string) => {
      setParecerRodando(true)
      setParecerErro('')
      try {
        const r = await pb.send('/backend/v1/casafruti/book-p4/parecer', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: { data, forcar: true },
        })
        setParecer(r as Parecer)
      } catch (e: any) {
        // 422 = a IA citou número fora dos dados: o texto NÃO é gravado
        const det = e?.response?.problemas || e?.response?.erro
        setParecerErro(
          det
            ? String(Array.isArray(det) ? det.join(' · ') : det).slice(0, 220)
            : String(e?.message || e).slice(0, 180),
        )
        await carregarParecer(data)
      } finally {
        setParecerRodando(false)
      }
    },
    [carregarParecer],
  )

  const carregarStatusEnvio = useCallback(async (data: string) => {
    try {
      const r = await pb.send(
        `/backend/v1/casafruti/book-p5/status?data=${encodeURIComponent(data)}`,
        { method: 'GET' },
      )
      setStatusEnvio(r as StatusEnvio)
    } catch {
      setStatusEnvio(null)
    }
  }, [])

  const enviarBook = useCallback(
    async (data: string, teste: boolean) => {
      setEnviando(true)
      setEnvioErro('')
      setEnvioOk(null)
      try {
        const r = await pb.send('/backend/v1/casafruti/book-p5/enviar', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: { data, teste },
        })
        const res = r as ResultadoEnvio
        setEnvioOk(res)
        if (!res.ok) setEnvioErro(`${res.falharam} envio(s) falharam — veja o motivo abaixo.`)
      } catch (e: any) {
        const det = e?.response?.erro || e?.response?.message
        setEnvioErro(String(det || e?.message || e).slice(0, 220))
      } finally {
        setEnviando(false)
        void carregarStatusEnvio(data)
        void carregar()
      }
    },
    [carregarStatusEnvio, carregar],
  )

  const carregarDia = useCallback(
    async (data: string) => {
      setDiaCarregando(true)
      setDiaErro('')
      try {
        const r = await pb.send(`/backend/v1/casafruti/book-p2?data=${encodeURIComponent(data)}`, {
          method: 'GET',
        })
        setDiaDados(r as DiaBook)
        void carregarParecer(data)
        void carregarStatusEnvio(data)
      } catch (e: any) {
        setDiaDados(null)
        setDiaErro(String(e?.message || e).slice(0, 180))
      } finally {
        setDiaCarregando(false)
      }
    },
    [carregarParecer],
  )

  useEffect(() => {
    if (isAdmin) void carregarDia(dia)
  }, [isAdmin, dia, carregarDia])

  const pedirPdf = useCallback(async (data: string, baixar: boolean) => {
    setPdfRodando(true)
    setDiaErro('')
    try {
      await abrirPdf(data, baixar)
    } catch (e: any) {
      setDiaErro(String(e?.message || e).slice(0, 200))
    } finally {
      setPdfRodando(false)
    }
  }, [])

  const salvar = useCallback(
    async (secao: string, corpo: any) => {
      if (!dados) throw new Error('Configuração ainda não carregada.')
      const r = await pb.send('/backend/v1/casafruti/book-p1/configurar', {
        method: 'POST',
        body: { secao, revisao: dados.configuracao.revisao, ...corpo },
        headers: { 'Content-Type': 'application/json' },
      })
      setAviso(
        r?.mudou
          ? 'Alteração gravada e registrada na auditoria.'
          : 'Nada mudou — nenhuma gravação.',
      )
      await carregar()
    },
    [dados, carregar],
  )

  const colunasLivros = useMemo<ColunaGrid<Livro>[]>(
    () => [
      {
        key: 'data',
        titulo: 'Data de referência',
        largura: 140,
        fixa: true,
        render: (l) => <span className="tabular-nums">{dataBR(l.data_referencia)}</span>,
        valorOrdenacao: (l) => l.data_referencia,
      },
      {
        key: 'versao',
        titulo: 'Versão',
        largura: 80,
        alinhamento: 'center',
        render: (l) => <span className="tabular-nums">v{l.versao}</span>,
        valorOrdenacao: (l) => l.versao,
      },
      {
        key: 'status',
        titulo: 'Status',
        largura: 110,
        render: (l) => (
          <Badge variant="outline" className={STATUS[l.status]?.cor}>
            {STATUS[l.status]?.rotulo || l.status}
          </Badge>
        ),
        valorOrdenacao: (l) => l.status,
        valorTexto: (l) => STATUS[l.status]?.rotulo || l.status,
      },
      {
        key: 'modo',
        titulo: 'Modo de envio',
        largura: 130,
        render: (l) => MODOS[l.modo] || '—',
        valorOrdenacao: (l) => MODOS[l.modo] || '',
        valorTexto: (l) => MODOS[l.modo] || '',
      },
      {
        key: 'dest',
        titulo: 'Destinatários',
        largura: 120,
        alinhamento: 'right',
        render: (l) => <span className="tabular-nums">{l.destinatarios}</span>,
        valorOrdenacao: (l) => l.destinatarios,
      },
      {
        key: 'enviado',
        titulo: 'Enviado em',
        largura: 170,
        render: (l) => horaBR(l.enviado_em),
        valorOrdenacao: (l) => l.enviado_em || '',
      },
      {
        key: 'acoes',
        titulo: 'Ações',
        largura: 250,
        render: (l) => (
          <div className="flex gap-1">
            <Button
              size="sm"
              variant="outline"
              disabled={pdfRodando || !l.data_referencia}
              title={
                l.data_referencia
                  ? 'PDF do dia ' + dataBR(l.data_referencia)
                  : 'Book sem data de referência'
              }
              onClick={() => void pedirPdf(l.data_referencia, false)}
            >
              <FileText className="h-3.5 w-3.5 mr-1" />
              Ver PDF
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={pdfRodando || !l.data_referencia}
              onClick={() => void pedirPdf(l.data_referencia, true)}
            >
              <Download className="h-3.5 w-3.5 mr-1" />
              Baixar
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setDia(l.data_referencia)
                void enviarBook(l.data_referencia, false)
              }}
              disabled={enviando}
              title="Enviar este book de novo (só para quem ainda não recebeu)"
            >
              <Send className="h-3.5 w-3.5 mr-1" />
              Enviar
            </Button>
          </div>
        ),
      },
    ],
    [enviarBook, enviando],
  )

  const colunasDia = useMemo<ColunaGrid<LinhaDia>[]>(
    () => [
      {
        key: 'loja',
        titulo: 'Loja',
        largura: 170,
        fixa: true,
        render: (l) => (
          <span className="flex items-center gap-1">
            {l.loja}
            {!l.eh_loja && (
              <Badge
                variant="outline"
                className="text-[9px] px-1 py-0 border-slate-300 text-slate-500"
              >
                CD
              </Badge>
            )}
          </span>
        ),
        valorTexto: (l) => l.loja,
      },
      {
        key: 'fat',
        titulo: 'Faturamento',
        largura: 130,
        alinhamento: 'right',
        render: (l) => brl(l.faturamento),
        valorOrdenacao: (l) => l.faturamento,
      },
      {
        key: 'cup',
        titulo: 'Cupons',
        largura: 90,
        alinhamento: 'right',
        render: (l) => num(l.cupons),
        valorOrdenacao: (l) => l.cupons,
      },
      {
        key: 'ticket',
        titulo: 'Ticket',
        largura: 100,
        alinhamento: 'right',
        render: (l) => brl(l.ticket),
        valorOrdenacao: (l) => l.ticket ?? -1,
      },
      {
        key: 'cmv',
        titulo: 'CMV %',
        largura: 100,
        alinhamento: 'right',
        render: (l) => (
          <span className={COR[l.semaforo.cmv].texto + ' font-semibold'}>{pct(l.cmv_pct)}</span>
        ),
        valorOrdenacao: (l) => l.cmv_pct ?? -1,
      },
      {
        key: 'perdas',
        titulo: 'Perdas',
        largura: 110,
        alinhamento: 'right',
        render: (l) => brl(l.perdas),
        valorOrdenacao: (l) => l.perdas,
      },
      {
        key: 'perdaspct',
        titulo: 'Perdas %',
        largura: 100,
        alinhamento: 'right',
        render: (l) => (
          <span className={COR[l.semaforo.perdas].texto + ' font-semibold'}>
            {pct(l.perdas_pct)}
          </span>
        ),
        valorOrdenacao: (l) => l.perdas_pct ?? -1,
      },
      {
        key: 'desp',
        titulo: 'Despesas',
        largura: 120,
        alinhamento: 'right',
        render: (l) => brl(l.despesas),
        valorOrdenacao: (l) => l.despesas ?? -1,
      },
      {
        key: 'capex',
        titulo: 'CapEx',
        largura: 110,
        alinhamento: 'right',
        render: (l) => brl(l.capex),
        valorOrdenacao: (l) => l.capex ?? -1,
      },
    ],
    [],
  )

  const colunasEnvios = useMemo<ColunaGrid<Envio>[]>(
    () => [
      {
        key: 'quando',
        titulo: 'Data/hora',
        largura: 170,
        fixa: true,
        render: (e) => horaBR(e.ocorrido_em),
        valorOrdenacao: (e) => e.ocorrido_em,
      },
      {
        key: 'dest',
        titulo: 'Destinatário',
        largura: 240,
        render: (e) => e.destinatario,
        valorTexto: (e) => e.destinatario,
      },
      {
        key: 'prov',
        titulo: 'Provedor',
        largura: 100,
        render: (e) => PROVEDORES[e.provedor] || e.provedor,
        valorTexto: (e) => PROVEDORES[e.provedor] || '',
      },
      {
        key: 'modo',
        titulo: 'Modo',
        largura: 130,
        render: (e) => MODOS[e.modo] || e.modo,
        valorTexto: (e) => MODOS[e.modo] || '',
      },
      {
        key: 'res',
        titulo: 'Resultado',
        largura: 110,
        render: (e) => (
          <Badge
            variant="outline"
            className={e.resultado === 'enviado' ? STATUS.enviado.cor : STATUS.falhou.cor}
          >
            {e.resultado === 'enviado' ? 'Enviado' : 'Falhou'}
          </Badge>
        ),
        valorTexto: (e) => e.resultado,
      },
      {
        key: 'msg',
        titulo: 'Mensagem de erro',
        largura: 280,
        render: (e) => e.mensagem || '—',
        valorTexto: (e) => e.mensagem || '',
      },
    ],
    [],
  )

  if (carregandoPerm) {
    return (
      <div className="p-8 flex items-center gap-2 text-sm text-gray-500">
        <Loader2 className="h-4 w-4 animate-spin" />
        Carregando permissões…
      </div>
    )
  }
  if (!isAdmin) {
    return (
      <div className="p-8 max-w-lg">
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-5">
          <div className="flex items-center gap-2 text-amber-700 font-semibold text-sm">
            <AlertTriangle className="h-4 w-4" />
            Acesso restrito
          </div>
          <p className="text-xs text-amber-800 mt-2">
            O Book Casafruti é exclusivo do grupo Admin. Fale com o administrador do sistema.
          </p>
        </div>
      </div>
    )
  }

  const cfg = dados?.configuracao

  return (
    <div className="p-4 md:p-6 space-y-4">
      <div className="flex items-center gap-3">
        <LogoCasaFrutti tamanho={40} />
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-gray-900">Book Casafruti</h1>
          <p className="text-[12px] text-gray-500 mt-0.5">
            Relatório diário da rede · acesso restrito ao grupo Admin
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={carregar} disabled={carregando}>
            <RefreshCw className={`h-3.5 w-3.5 mr-1 ${carregando ? 'animate-spin' : ''}`} />
            Atualizar
          </Button>
          <Button
            size="sm"
            className="bg-[#E9967A] hover:bg-[#dd8368] text-[#3b1d12]"
            disabled={!dados || carregando}
            onClick={() => setDialogo('gerar')}
          >
            <PlayCircle className="h-3.5 w-3.5 mr-1" />
            Gerar agora
          </Button>
        </div>
      </div>

      {aviso && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="h-3.5 w-3.5" />
          {aviso}
        </div>
      )}
      {erro && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 flex items-center gap-2">
          <AlertTriangle className="h-3.5 w-3.5" />
          {erro}
        </div>
      )}

      {/* BLOCO 1 — lista de books */}
      <section className="rounded-xl border border-gray-200 bg-white">
        <header className="px-4 py-3 border-b border-gray-100 flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-gray-900">
            <BookOpen className="h-4 w-4" />
            Books gerados
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Label htmlFor="filtro-mes" className="text-[11px] text-gray-500">
              Período
            </Label>
            <Input
              id="filtro-mes"
              type="month"
              value={filtroMes}
              onChange={(e) => {
                setPagina(1)
                setFiltroMes(e.target.value)
              }}
              className="h-8 w-[140px] text-xs"
            />
            <Select
              value={filtroStatus}
              onValueChange={(v) => {
                setPagina(1)
                setFiltroStatus(v)
              }}
            >
              <SelectTrigger className="h-8 w-[150px] text-xs">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos os status</SelectItem>
                {Object.entries(STATUS).map(([k, v]) => (
                  <SelectItem key={k} value={k}>
                    {v.rotulo}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </header>
        <div className="p-2">
          <GridConfiguravel
            id="book-casafruti-lista"
            generico={null as unknown as Livro}
            colunas={colunasLivros}
            linhas={dados?.livros || []}
            chaveLinha={(l) => l.id}
            alturaMax={300}
            vazio="Nenhum book no período. Use “Gerar agora” para registrar o primeiro."
          />
        </div>
        <footer className="px-4 py-2 border-t border-gray-100 flex items-center justify-between text-[11px] text-gray-500">
          <span>Ordenação padrão: data de referência (mais recente primeiro).</span>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="ghost"
              disabled={pagina === 1}
              onClick={() => setPagina((p) => Math.max(1, p - 1))}
            >
              Anterior
            </Button>
            <span>Página {pagina}</span>
            <Button
              size="sm"
              variant="ghost"
              disabled={!dados?.mais_livros}
              onClick={() => setPagina((p) => p + 1)}
            >
              Próxima
            </Button>
          </div>
        </footer>
      </section>

      {/* BLOCO 2 — configuração persistida */}
      <section className="rounded-xl border border-gray-200 bg-white">
        <header className="px-4 py-3 border-b border-gray-100 flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-gray-900">
            <Settings2 className="h-4 w-4" />
            Configuração
          </div>
          <Badge
            variant="outline"
            className={cfg?.ativo ? STATUS.enviado.cor : 'bg-gray-50 text-gray-600 border-gray-200'}
          >
            {cfg?.ativo ? 'Ativo' : 'Inativo'}
          </Badge>
          <div className="ml-auto flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={!dados || carregando}
              onClick={() => setDialogo('destinatarios')}
            >
              <Users className="h-3.5 w-3.5 mr-1" />
              Destinatários ({dados?.destinatarios_efetivos ?? 0})
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!dados || carregando}
              onClick={() => setDialogo('parametros')}
            >
              <SlidersHorizontal className="h-3.5 w-3.5 mr-1" />
              Parâmetros de alerta
            </Button>
            <Button
              size="sm"
              disabled={!dados || carregando}
              onClick={() => setDialogo('configuracao')}
            >
              Editar configuração
            </Button>
          </div>
        </header>
        <div className="p-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
          {[
            ['Modo de envio', MODOS[cfg?.modo || ''] || '—'],
            ['Validade do link', `${cfg?.validade_dias ?? '—'} dias`],
            ['Provedor', PROVEDORES[cfg?.provedor || ''] || '—'],
            ['Horário de envio', `${cfg?.horario || '—'} (Brasília)`],
            ['Data de referência', 'D-1 fechado'],
            ['Situação', cfg?.ativo ? 'Ativo' : 'Inativo'],
            [
              'Destinatários efetivos',
              `${dados?.destinatarios_efetivos ?? 0} (${dados?.admins_padrao ?? 0} admin padrão)`,
            ],
            ['Revisão da configuração', `r${cfg?.revisao ?? 0}`],
          ].map(([rotulo, valor]) => (
            <div key={rotulo} className="rounded-lg border border-gray-100 bg-gray-50/60 px-3 py-2">
              <div className="text-[10px] uppercase tracking-wide text-gray-400 font-semibold">
                {rotulo}
              </div>
              <div className="text-[12px] font-semibold text-gray-800 mt-0.5">{valor}</div>
            </div>
          ))}
        </div>
        <div className="px-4 pb-3 text-[11px] text-gray-500">
          A configuração é gravada no banco com justificativa e trilha de auditoria. O envio
          automático das 06:00 entra na P5.
        </div>
      </section>

      {/* BLOCO 3 — prévia do dia, calculada pelo backend da P2 */}
      <section className="rounded-xl border border-gray-200 bg-white">
        <header className="px-4 py-3 border-b border-gray-100 flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-gray-900">
            <FileText className="h-4 w-4" />
            Prévia do dia
          </div>
          <Input
            type="date"
            max={diaBrasilia(1)}
            value={dia}
            onChange={(e) => setDia(e.target.value)}
            className="h-8 w-[150px] text-xs"
          />
          <Button
            size="sm"
            variant="outline"
            onClick={() => void carregarDia(dia)}
            disabled={diaCarregando}
          >
            <RefreshCw className={`h-3.5 w-3.5 mr-1 ${diaCarregando ? 'animate-spin' : ''}`} />
            Atualizar
          </Button>
          <Button size="sm" onClick={() => setDialogo('calcular')} disabled={!dados || carregando}>
            <PlayCircle className="h-3.5 w-3.5 mr-1" />
            Calcular dia
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void pedirPdf(dia, false)}
            disabled={pdfRodando || !diaDados?.calculado}
          >
            <FileText className="h-3.5 w-3.5 mr-1" />
            Ver PDF
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void pedirPdf(dia, true)}
            disabled={pdfRodando || !diaDados?.calculado}
          >
            <Download className="h-3.5 w-3.5 mr-1" />
            Baixar
          </Button>
          <span className="ml-auto text-[11px] text-gray-500">
            números da mesma régua da Gestão Casafruti · nada é estimado
          </span>
        </header>

        {diaErro && <div className="px-4 pt-3 text-[11px] text-red-600">{diaErro}</div>}

        {!diaDados?.calculado ? (
          <p className="p-4 text-xs text-gray-500">
            {diaCarregando
              ? 'Carregando…'
              : 'Este dia ainda não foi calculado. Use “Calcular dia” para gerar as linhas por loja.'}
          </p>
        ) : (
          <div className="p-4 space-y-3">
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {[
                ['Faturamento', brl(diaDados.rede.faturamento), null],
                ['Cupons', num(diaDados.rede.cupons), null],
                ['Ticket médio', brl(diaDados.rede.ticket), null],
                ['CMV', pct(diaDados.rede.cmv_pct), diaDados.semaforo.cmv],
                ['Perdas', brl(diaDados.rede.perdas), diaDados.semaforo.perdas],
                ['Perdas %', pct(diaDados.rede.perdas_pct), diaDados.semaforo.perdas],
                ['Despesas', brl(diaDados.rede.despesas), null],
                ['CapEx', brl(diaDados.rede.capex), null],
              ].map(([rotulo, valor, sinal]) => {
                const c = COR[(sinal as Semaforo) || 'nd']
                return (
                  <div
                    key={String(rotulo)}
                    className={`rounded-lg border px-3 py-2 ${sinal ? c.fundo : 'border-gray-200'}`}
                  >
                    <div className="text-[10px] uppercase tracking-wide text-gray-400 font-semibold">
                      {rotulo}
                    </div>
                    <div className="text-[15px] font-bold text-gray-900 tabular-nums">{valor}</div>
                    {sinal && (
                      <div className={`text-[10px] font-semibold ${c.texto}`}>{c.rotulo}</div>
                    )}
                  </div>
                )
              })}
            </div>
            <GridConfiguravel
              id="book-casafruti-dia"
              generico={null as unknown as LinhaDia}
              colunas={colunasDia}
              linhas={diaDados.lojas}
              chaveLinha={(l) => String(l.codemp)}
              alturaMax={420}
              vazio="Nenhuma loja com movimento neste dia."
            />
            <p className="text-[11px] text-gray-500">
              Faturamento, cupons, quantidade, CMV e perdas somam só lojas; o CD aparece na lista,
              marcado, e não entra no CMV. Despesas e CapEx seguem a régua da tela e incluem ADM e
              CD. O semáforo do CMV depende da meta (Parâmetros de alerta): sem meta, fica N/D.
              Perdas: verde abaixo de {pct((diaDados.limiares.perdas_pct_amarelo ?? 0) as number)} ·
              amarelo até {pct((diaDados.limiares.perdas_pct_vermelho ?? 0) as number)}.
            </p>
          </div>
        )}
      </section>

      {/* BLOCO 3B — parecer da IA sobre o dia (P4) */}
      <section className="rounded-xl border border-gray-200 bg-white">
        <header className="px-4 py-3 border-b border-gray-100 flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-gray-900">
            <Sparkles className="h-4 w-4" />
            Parecer do dia
          </div>
          {parecer?.conferencia?.numeros_conferidos && (
            <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200">
              números conferidos
            </Badge>
          )}
          {parecer?.criado_em && (
            <span className="text-[11px] text-gray-500">gerado em {horaBR(parecer.criado_em)}</span>
          )}
          <Button
            size="sm"
            variant="outline"
            className="ml-auto"
            onClick={() => void gerarParecer(dia)}
            disabled={parecerRodando || !diaDados?.calculado}
          >
            <Sparkles className={`h-3.5 w-3.5 mr-1 ${parecerRodando ? 'animate-pulse' : ''}`} />
            {parecerRodando ? 'Escrevendo…' : parecer?.texto ? 'Gerar de novo' : 'Gerar parecer'}
          </Button>
        </header>
        {parecerErro && (
          <div className="px-4 pt-3 text-[11px] text-red-600">
            Parecer não gravado: {parecerErro}
          </div>
        )}
        {!diaDados?.calculado ? (
          <p className="p-4 text-xs text-gray-500">Calcule o dia para gerar o parecer.</p>
        ) : !parecer?.texto ? (
          <p className="p-4 text-xs text-gray-500">
            Ainda sem parecer para esta data. A IA escreve só com os números da tabela acima e o
            texto é recusado se citar qualquer número que não esteja neles.
          </p>
        ) : (
          <div className="p-4 space-y-2">
            {String(parecer.texto)
              .split(/\n+/)
              .filter((l) => l.trim())
              .map((linha, i) => {
                const m = linha.match(/^\s*(?:\*\*)?([^:*]{3,60}?)(?:\*\*)?:\s*(.*)$/)
                if (m) {
                  return (
                    <div key={i}>
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-[#c9755c]">
                        {m[1].replace(/\*/g, '')}
                      </div>
                      <p className="text-[12.5px] leading-relaxed text-gray-700">
                        {m[2].replace(/\*\*/g, '')}
                      </p>
                    </div>
                  )
                }
                return (
                  <p key={i} className="text-[12.5px] leading-relaxed text-gray-700">
                    {linha.replace(/\*\*/g, '').replace(/^#+\s*/, '')}
                  </p>
                )
              })}
            <p className="text-[10.5px] text-gray-400 pt-1">
              Texto gerado por IA a partir do JSON do dia. Todo número citado foi conferido contra
              os dados; o parecer não é gravado quando algum não existe neles.
            </p>
          </div>
        )}
      </section>

      {/* BLOCO 3C — envio do dia (P5) */}
      <section className="rounded-xl border border-gray-200 bg-white">
        <header className="px-4 py-3 border-b border-gray-100 flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-gray-900">
            <Send className="h-4 w-4" />
            Envio do book
          </div>
          {statusEnvio && (
            <Badge
              variant="outline"
              className={
                statusEnvio.status_dia === 'gerado'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : statusEnvio.status_dia === 'parcial'
                    ? 'bg-amber-50 text-amber-700 border-amber-200'
                    : 'bg-gray-50 text-gray-600 border-gray-200'
              }
            >
              {statusEnvio.status_dia === 'gerado'
                ? 'dia completo'
                : statusEnvio.status_dia === 'parcial'
                  ? 'dia parcial · N/D no que falta'
                  : 'dia sem cálculo'}
            </Badge>
          )}
          {statusEnvio?.enviado && (
            <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200">
              enviado para {statusEnvio.destinatarios_enviados}
            </Badge>
          )}
          <div className="ml-auto flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => void enviarBook(dia, true)}
              disabled={enviando || !diaDados?.calculado}
            >
              Enviar teste
            </Button>
            <Button
              size="sm"
              onClick={() => void enviarBook(dia, false)}
              disabled={enviando || !diaDados?.calculado}
            >
              <Send className={`h-3.5 w-3.5 mr-1 ${enviando ? 'animate-pulse' : ''}`} />
              {enviando ? 'Enviando…' : 'Enviar para os destinatários'}
            </Button>
          </div>
        </header>
        <div className="px-4 py-3 space-y-2">
          {!diaDados?.calculado ? (
            <p className="text-xs text-gray-500">Calcule o dia para poder enviar.</p>
          ) : statusEnvio?.config && !statusEnvio.config.ativo ? (
            <p className="text-xs text-amber-700">
              O envio está <strong>desligado</strong> na configuração. Ligue em Configuração ou use
              "Enviar teste", que vai só para leo@extrafruti.com.br.
            </p>
          ) : null}
          {statusEnvio && statusEnvio.status_dia === 'parcial' && (
            <p className="text-[11px] text-amber-700">
              Dia classificado como <strong>parcial</strong>: {(statusEnvio.sem_custo || []).length}{' '}
              loja(s) com venda e sem custo na data (
              {(statusEnvio.sem_custo || []).join(', ') || '—'}). O custo sai como N/D no e-mail —
              nunca 0%, e o envio não é abortado por isso.
            </p>
          )}
          {statusEnvio?.config && (
            <p className="text-[11px] text-gray-500">
              Modo{' '}
              <strong>
                {statusEnvio.config.modo === 'anexo' ? 'PDF em anexo' : 'link assinado'}
              </strong>{' '}
              · provedor {statusEnvio.config.provedor} · cron diário às {statusEnvio.config.horario}{' '}
              (BRT) · {statusEnvio.envios} registro(s) de envio, {statusEnvio.teste} de teste
            </p>
          )}
          {envioErro && <p className="text-[11px] text-red-600">{envioErro}</p>}
          {envioOk && (
            <div className="text-[11px] text-gray-700">
              <div className="font-medium">
                Envio de {envioOk.data_ref}: {envioOk.enviados} enviado(s), {envioOk.pulados}{' '}
                pulado(s) (já tinham recebido), {envioOk.falharam} falha(s) · anexo{' '}
                {Math.round(envioOk.anexo_bytes / 1024)} KB
              </div>
              {(envioOk.detalhes || []).some((d) => d.resultado !== 'enviado') && (
                <ul className="mt-1 space-y-0.5">
                  {(envioOk.detalhes || [])
                    .filter((d) => d.resultado !== 'enviado')
                    .slice(0, 6)
                    .map((d, i) => (
                      <li key={i} className="text-red-600">
                        {d.destinatario}: {d.resultado}
                        {d.motivo ? ' — ' + d.motivo.slice(0, 120) : ''}
                      </li>
                    ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </section>

      {/* BLOCO 4 — log de envios */}
      <section className="rounded-xl border border-gray-200 bg-white">
        <header className="px-4 py-3 border-b border-gray-100 flex items-center gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-gray-900">
            <Send className="h-4 w-4" />
            Log de envios
          </div>
          <span className="text-[11px] text-gray-500">
            um registro por destinatário, com o motivo quando falha
          </span>
        </header>
        <div className="p-2">
          <GridConfiguravel
            id="book-casafruti-envios"
            generico={null as unknown as Envio}
            colunas={colunasEnvios}
            linhas={dados?.envios || []}
            chaveLinha={(e) => e.id}
            alturaMax={280}
            vazio="Nenhum envio registrado para este período."
          />
        </div>
        <footer className="px-4 py-2 border-t border-gray-100 flex items-center justify-end gap-2 text-[11px] text-gray-500">
          <Button
            size="sm"
            variant="ghost"
            disabled={paginaLog === 1}
            onClick={() => setPaginaLog((p) => Math.max(1, p - 1))}
          >
            Anterior
          </Button>
          <span>Página {paginaLog}</span>
          <Button
            size="sm"
            variant="ghost"
            disabled={!dados?.mais_envios}
            onClick={() => setPaginaLog((p) => p + 1)}
          >
            Próxima
          </Button>
        </footer>
      </section>

      {dialogo === 'configuracao' && cfg && (
        <DialogoConfig cfg={cfg} aoFechar={() => setDialogo(null)} aoSalvar={salvar} />
      )}
      {dialogo === 'parametros' && cfg && (
        <DialogoParametros cfg={cfg} aoFechar={() => setDialogo(null)} aoSalvar={salvar} />
      )}
      {dialogo === 'destinatarios' && dados && (
        <DialogoDestinatarios dados={dados} aoFechar={() => setDialogo(null)} aoSalvar={salvar} />
      )}
      {dialogo === 'calcular' && (
        <DialogoCalcular
          dataInicial={dia}
          aoFechar={() => setDialogo(null)}
          aoConcluir={async (msg) => {
            setDialogo(null)
            setAviso(msg)
            await carregarDia(dia)
            await carregar()
          }}
        />
      )}
      {dialogo === 'gerar' && (
        <DialogoGerar
          aoFechar={() => setDialogo(null)}
          aoConcluir={async (msg) => {
            setDialogo(null)
            setAviso(msg)
            await carregar()
          }}
        />
      )}
    </div>
  )
}

function CampoJustificativa({ valor, set }: { valor: string; set: (v: string) => void }) {
  return (
    <div className="space-y-1">
      <Label className="text-xs">Justificativa (obrigatória, até 600 caracteres)</Label>
      <textarea
        value={valor}
        onChange={(e) => set(e.target.value)}
        maxLength={600}
        rows={3}
        className="w-full rounded-md border border-gray-300 px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#E9967A]/40"
        placeholder="Por que esta alteração está sendo feita?"
      />
      <div className="text-[10px] text-gray-400 text-right">{valor.length}/600</div>
    </div>
  )
}

function DialogoConfig({
  cfg,
  aoFechar,
  aoSalvar,
}: {
  cfg: Config
  aoFechar: () => void
  aoSalvar: (s: string, c: any) => Promise<void>
}) {
  const [modo, setModo] = useState(cfg.modo)
  const [validade, setValidade] = useState(String(cfg.validade_dias))
  const [provedor, setProvedor] = useState(cfg.provedor)
  const [horario, setHorario] = useState(cfg.horario)
  const [ativo, setAtivo] = useState(cfg.ativo)
  const [just, setJust] = useState('')
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)
  const salvar = async () => {
    setErro('')
    setSalvando(true)
    try {
      await aoSalvar('configuracao', {
        justificativa: just,
        dados: { modo, validade_dias: Number(validade), provedor, horario, ativo },
      })
      aoFechar()
    } catch (e: any) {
      setErro(String(e?.message || e).slice(0, 200))
    } finally {
      setSalvando(false)
    }
  }
  return (
    <Dialog open onOpenChange={aoFechar}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-base">Configuração do Book</DialogTitle>
          <DialogDescription className="text-xs">
            Vale para a geração e o envio diário. Toda alteração fica na auditoria.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label className="text-xs">Modo de envio</Label>
            <Select value={modo} onValueChange={(v) => setModo(v as any)}>
              <SelectTrigger className="h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="link_assinado">Link assinado com expiração</SelectItem>
                <SelectItem value="anexo">Anexo direto</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Validade do link (dias)</Label>
            <Input
              type="number"
              min={1}
              max={365}
              value={validade}
              onChange={(e) => setValidade(e.target.value)}
              className="h-8 text-xs"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Provedor</Label>
            <Select value={provedor} onValueChange={(v) => setProvedor(v as any)}>
              <SelectTrigger className="h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="smtp">SMTP</SelectItem>
                <SelectItem value="outlook">Outlook</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Horário de envio (Brasília)</Label>
            <Input
              type="time"
              value={horario}
              onChange={(e) => setHorario(e.target.value)}
              className="h-8 text-xs"
            />
          </div>
          <div className="flex items-center justify-between rounded-lg border border-gray-200 px-3 py-2">
            <div>
              <div className="text-xs font-semibold text-gray-800">Book ativo</div>
              <div className="text-[10px] text-gray-500">
                Agendamento indisponível nesta fase. O registro manual não dispara envio.
              </div>
            </div>
            <Switch checked={ativo} onCheckedChange={setAtivo} />
          </div>
          <CampoJustificativa valor={just} set={setJust} />
          {erro && <div className="text-[11px] text-red-600">{erro}</div>}
        </div>
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={aoFechar}>
            Cancelar
          </Button>
          <Button size="sm" disabled={salvando || just.trim().length === 0} onClick={salvar}>
            {salvando ? 'Salvando…' : 'Salvar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function DialogoParametros({
  cfg,
  aoFechar,
  aoSalvar,
}: {
  cfg: Config
  aoFechar: () => void
  aoSalvar: (s: string, c: any) => Promise<void>
}) {
  const [valores, setValores] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      Object.keys(PARAM_ROTULO).map((k) => [k, String((cfg.parametros as any)[k] ?? '')]),
    ),
  )
  const [just, setJust] = useState('')
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)
  const salvar = async () => {
    setErro('')
    setSalvando(true)
    try {
      const dados = Object.fromEntries(
        Object.keys(PARAM_ROTULO).map((k) => [k, Number(valores[k])]),
      )
      await aoSalvar('parametros', { justificativa: just, dados })
      aoFechar()
    } catch (e: any) {
      setErro(String(e?.message || e).slice(0, 200))
    } finally {
      setSalvando(false)
    }
  }
  return (
    <Dialog open onOpenChange={aoFechar}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="text-base">Parâmetros de alerta</DialogTitle>
          <DialogDescription className="text-xs">
            Limites do semáforo. O cálculo do semáforo entra na P2; aqui ficam os valores.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2 sm:grid-cols-2">
          {(Object.keys(PARAM_ROTULO) as (keyof Parametros)[]).map((k) => (
            <div key={k} className="space-y-1">
              <Label className="text-[11px]">
                {PARAM_ROTULO[k].rotulo} ({PARAM_ROTULO[k].unidade})
              </Label>
              <Input
                type="number"
                min={0}
                max={PARAM_ROTULO[k].max}
                step={PARAM_ROTULO[k].passo}
                value={valores[k]}
                onChange={(e) => setValores((v) => ({ ...v, [k]: e.target.value }))}
                className="h-8 text-xs"
              />
            </div>
          ))}
        </div>
        <CampoJustificativa valor={just} set={setJust} />
        {erro && <div className="text-[11px] text-red-600">{erro}</div>}
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={aoFechar}>
            Cancelar
          </Button>
          <Button size="sm" disabled={salvando || just.trim().length === 0} onClick={salvar}>
            {salvando ? 'Salvando…' : 'Salvar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function DialogoDestinatarios({
  dados,
  aoFechar,
  aoSalvar,
}: {
  dados: Dados
  aoFechar: () => void
  aoSalvar: (s: string, c: any) => Promise<void>
}) {
  const [extras, setExtras] = useState<Destino[]>(dados.destinos.map((d) => ({ ...d })))
  const [novoTipo, setNovoTipo] = useState<'usuario' | 'grupo'>('usuario')
  const [novoId, setNovoId] = useState('')
  const [just, setJust] = useState('')
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)
  const nome = (d: Destino) =>
    d.tipo === 'usuario'
      ? dados.catalogo.usuarios.find((u) => u.id === d.id)?.nome || d.id
      : dados.catalogo.grupos.find((g) => g.id === d.id)?.nome || d.id
  const ativos = extras.filter((d) => d.ativo).length
  const adicionar = () => {
    if (!novoId) return
    if (extras.some((d) => d.tipo === novoTipo && d.id === novoId)) {
      setErro('Este destinatário já está na lista.')
      return
    }
    setExtras((l) => [...l, { tipo: novoTipo, id: novoId, ativo: true }])
    setNovoId('')
    setErro('')
  }
  const salvar = async () => {
    setErro('')
    setSalvando(true)
    try {
      await aoSalvar('destinatarios', { justificativa: just, dados: extras })
      aoFechar()
    } catch (e: any) {
      setErro(String(e?.message || e).slice(0, 200))
    } finally {
      setSalvando(false)
    }
  }
  return (
    <Dialog open onOpenChange={aoFechar}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-base">Destinatários</DialogTitle>
          <DialogDescription className="text-xs">
            Todos os usuários ativos do grupo Admin recebem sempre. Aqui você inclui grupos e
            usuários extras.
          </DialogDescription>
        </DialogHeader>
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-800">
          Admin padrão: <strong>{dados.admins_padrao}</strong> destinatário(s) sempre ativo(s).
          Extras ativos: <strong>{ativos}</strong>. Total efetivo salvo:{' '}
          <strong>{dados.destinatarios_efetivos}</strong>.
        </div>
        <div className="max-h-56 overflow-auto rounded-lg border border-gray-200 divide-y divide-gray-100">
          {extras.length === 0 && (
            <div className="px-3 py-4 text-xs text-gray-500">Nenhum destinatário extra.</div>
          )}
          {extras.map((d, i) => (
            <div key={d.tipo + d.id} className="flex items-center gap-2 px-3 py-2">
              <Badge variant="outline" className="text-[10px]">
                {d.tipo === 'usuario' ? 'Usuário' : 'Grupo'}
              </Badge>
              <span className="text-xs text-gray-800 truncate flex-1">{nome(d)}</span>
              <Switch
                checked={d.ativo}
                onCheckedChange={(v) =>
                  setExtras((l) => l.map((x, j) => (j === i ? { ...x, ativo: v } : x)))
                }
              />
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setExtras((l) => l.filter((_, j) => j !== i))}
              >
                Remover
              </Button>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <Select
            value={novoTipo}
            onValueChange={(v) => {
              setNovoTipo(v as any)
              setNovoId('')
            }}
          >
            <SelectTrigger className="h-8 w-[110px] text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="usuario">Usuário</SelectItem>
              <SelectItem value="grupo">Grupo</SelectItem>
            </SelectContent>
          </Select>
          <Select value={novoId} onValueChange={setNovoId}>
            <SelectTrigger className="h-8 flex-1 min-w-[200px] text-xs">
              <SelectValue placeholder="Escolha…" />
            </SelectTrigger>
            <SelectContent>
              {(novoTipo === 'usuario' ? dados.catalogo.usuarios : dados.catalogo.grupos).map(
                (o) => (
                  <SelectItem key={o.id} value={o.id}>
                    {o.nome}
                  </SelectItem>
                ),
              )}
            </SelectContent>
          </Select>
          <Button size="sm" variant="outline" onClick={adicionar} disabled={!novoId}>
            Adicionar
          </Button>
        </div>
        <CampoJustificativa valor={just} set={setJust} />
        {erro && <div className="text-[11px] text-red-600">{erro}</div>}
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={aoFechar}>
            Cancelar
          </Button>
          <Button size="sm" disabled={salvando || just.trim().length === 0} onClick={salvar}>
            {salvando ? 'Salvando…' : 'Salvar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function DialogoCalcular({
  dataInicial,
  aoFechar,
  aoConcluir,
}: {
  dataInicial: string
  aoFechar: () => void
  aoConcluir: (msg: string) => Promise<void>
}) {
  const [data, setData] = useState(dataInicial)
  const [just, setJust] = useState('')
  const [erro, setErro] = useState('')
  const [rodando, setRodando] = useState(false)
  const calcular = async () => {
    setErro('')
    setRodando(true)
    try {
      const r = await pb.send('/backend/v1/casafruti/book-p2/calcular', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: { data, justificativa: just, forcar: true },
      })
      await aoConcluir(
        `Dia ${dataBR(data)} calculado: ${r.linhas} loja(s) em ${(r.tempo_ms / 1000).toFixed(1)} s.`,
      )
    } catch (e: any) {
      setErro(String(e?.message || e).slice(0, 200))
    } finally {
      setRodando(false)
    }
  }
  return (
    <Dialog open onOpenChange={aoFechar}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base">Calcular dia</DialogTitle>
          <DialogDescription className="text-xs">
            Lê o ERP e grava a linha de cada loja em book_casafruti_diario. Se uma consulta falhar,
            nada é gravado.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label className="text-xs">Data</Label>
            <Input
              type="date"
              max={diaBrasilia(1)}
              value={data}
              onChange={(e) => setData(e.target.value)}
              className="h-8 text-xs"
            />
          </div>
          <CampoJustificativa valor={just} set={setJust} />
          {erro && <div className="text-[11px] text-red-600">{erro}</div>}
        </div>
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={aoFechar}>
            Cancelar
          </Button>
          <Button size="sm" disabled={rodando || !just.trim() || !data} onClick={calcular}>
            {rodando ? 'Calculando…' : 'Calcular'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function DialogoGerar({
  aoFechar,
  aoConcluir,
}: {
  aoFechar: () => void
  aoConcluir: (msg: string) => Promise<void>
}) {
  const [data, setData] = useState(() => diaBrasilia(1))
  const [just, setJust] = useState('')
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)
  const gerar = async () => {
    setErro('')
    setSalvando(true)
    try {
      const r = await pb.send('/backend/v1/casafruti/book-p1/gerar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: { data_referencia: data, justificativa: just },
      })
      await aoConcluir(
        `Book de ${dataBR(data)} v${r.versao} registrado como GERANDO para ${r.destinatarios} destinatário(s). ${r.aviso}`,
      )
    } catch (e: any) {
      setErro(String(e?.message || e).slice(0, 200))
    } finally {
      setSalvando(false)
    }
  }
  return (
    <Dialog open onOpenChange={aoFechar}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base">Gerar book agora</DialogTitle>
          <DialogDescription className="text-xs">
            Cria uma nova versão (vN) sem apagar as anteriores. A geração do PDF entra na P3.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label className="text-xs">Data de referência</Label>
            <Input
              type="date"
              max={diaBrasilia(1)}
              value={data}
              onChange={(e) => setData(e.target.value)}
              className="h-8 text-xs"
            />
          </div>
          <CampoJustificativa valor={just} set={setJust} />
          {erro && <div className="text-[11px] text-red-600">{erro}</div>}
        </div>
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={aoFechar}>
            Cancelar
          </Button>
          <Button
            size="sm"
            disabled={salvando || just.trim().length === 0 || !data}
            onClick={gerar}
          >
            {salvando ? 'Registrando…' : 'Confirmar geração'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
