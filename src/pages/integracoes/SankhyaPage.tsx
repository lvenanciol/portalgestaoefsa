import { useState, useEffect, useCallback } from 'react'
import {
  Database,
  Loader2,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Info,
  Eye,
  EyeOff,
  Save,
  Plug,
  Building2,
  AlertTriangle,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'

// ============================================================================
// TELA SANKHYA — UMA ABA POR EMPRESA (TAREFA CASAFRUTI, 26/11/2026)
//
// Antes: uma tela só, com as credenciais da Extrafruti.
// Agora: duas abas independentes — EXTRAFRUTI (a que já funcionava) e
// CASAFRUTI (nova, com a mesma estrutura). Cada aba lê e grava o SEU próprio
// registro em `integracoes_config` (chaves 'sankhya' e 'sankhya_casafruti'),
// então salvar uma nunca mexe na outra.
//
// A tela diz a verdade sobre o estado: se a edge daquela empresa não estiver
// configurada, mostra "conector pendente" com o motivo, em vez de um botão
// que falha sem explicação.
// ============================================================================

interface Creds {
  base_url: string
  client_id: string
  client_secret: string
  appkey: string
  token: string
  x_token: string
  user: string
  password: string
}

interface RespostaConfig {
  success?: boolean
  empresa?: string
  chave_banco?: string
  config?: Partial<Creds>
  has_client_id?: boolean
  has_client_secret?: boolean
  has_appkey?: boolean
  has_token?: boolean
  has_x_token?: boolean
  has_user?: boolean
  has_password?: boolean
  tem_credencial?: boolean
  conector_pronto?: boolean
  conector_motivo?: string
  atualizado_em?: string | null
  atualizado_por?: string
}

const VAZIO: Creds = {
  base_url: 'https://api.sankhya.com.br',
  client_id: '',
  client_secret: '',
  appkey: '',
  token: '',
  x_token: '',
  user: '',
  password: '',
}

const fmtDateTime = (iso?: string | null) => {
  if (!iso) return '—'
  try {
    const s = String(iso).replace(' ', 'T')
    return new Date(s.endsWith('Z') ? s : s + 'Z').toLocaleString('pt-BR', {
      dateStyle: 'short',
      timeStyle: 'short',
    })
  } catch {
    return iso
  }
}

const EMPRESAS = [
  {
    id: 'extrafruti',
    nome: 'EXTRAFRUTI',
    rota: 'extrafruti',
    descricao: 'Conector em produção — é o banco que alimenta indicadores e a quebra.',
  },
  {
    id: 'casafruti',
    nome: 'CASAFRUTI',
    rota: 'casafruti',
    descricao: 'Conector novo — outro banco Sankhya, credenciais próprias e independentes.',
  },
] as const

function AbaEmpresa({ empresaId }: { empresaId: 'extrafruti' | 'casafruti' }) {
  const [loading, setLoading] = useState(true)
  const [salvando, setSalvando] = useState(false)
  const [msg, setMsg] = useState('')
  const [erro, setErro] = useState('')
  const [creds, setCreds] = useState<Creds>(VAZIO)
  const [flags, setFlags] = useState<Record<string, boolean>>({})
  const [meta, setMeta] = useState<RespostaConfig | null>(null)
  const [showSecret, setShowSecret] = useState<Record<string, boolean>>({})
  const [testando, setTestando] = useState(false)
  const [teste, setTeste] = useState<{ ok?: boolean; msg?: string; quando?: string } | null>(null)

  const carregar = useCallback(async () => {
    setLoading(true)
    setErro('')
    try {
      const r = (await pb.send('/backend/v1/integracoes/sankhya/config?empresa=' + empresaId, {
        method: 'GET',
      })) as RespostaConfig
      if (r.success) {
        setCreds({ ...VAZIO, ...(r.config || {}) })
        setFlags({
          has_client_id: !!r.has_client_id,
          has_client_secret: !!r.has_client_secret,
          has_appkey: !!r.has_appkey,
          has_token: !!r.has_token,
          has_x_token: !!r.has_x_token,
          has_user: !!r.has_user,
          has_password: !!r.has_password,
        })
        setMeta(r)
      }
    } catch (e) {
      setErro(String(e))
    } finally {
      setLoading(false)
    }
  }, [empresaId])

  useEffect(() => {
    void carregar()
  }, [carregar])

  // ==========================================================================
  // SALVAR SEM REENVIAR MÁSCARA (26/11/2026)
  //
  // O GET devolve o segredo mascarado ("4cc18a••••••••708f") só para o usuário
  // reconhecer que existe. Se a tela manda esse texto de volta no POST, o
  // backend grava a máscara como se fosse a credencial — e a conexão morre.
  // Aqui, todo campo que ainda contém "•" é OMITIDO do corpo: assim o backend
  // preserva o valor real que já está no banco.
  // ==========================================================================
  const salvar = async () => {
    setSalvando(true)
    setMsg('')
    setErro('')
    try {
      const enviar: Record<string, string> = {}
      for (const k of Object.keys(creds) as (keyof Creds)[]) {
        const val = String(creds[k] || '')
        if (val.indexOf('•') >= 0) continue // máscara: não reenviar
        enviar[k] = val
      }
      enviar.empresa = empresaId
      await pb.send('/backend/v1/integracoes/sankhya/config?empresa=' + empresaId, {
        method: 'POST',
        body: JSON.stringify(enviar),
      })
      setMsg('Credenciais salvas com sucesso nesta empresa.')
      await carregar()
    } catch (e) {
      setErro('Falha ao salvar: ' + String(e))
    } finally {
      setSalvando(false)
    }
  }

  const testarConexao = async () => {
    setTestando(true)
    setTeste(null)
    try {
      const r = (await pb.send('/backend/v1/sankhya/proxy', {
        method: 'POST',
        body: JSON.stringify({
          op: 'dbExplorer',
          empresa: empresaId,
          payload: {
            requestBody: {
              serviceName: 'DbExplorerSP.executeQuery',
              requestBody: { sql: 'SELECT USER FROM DUAL' },
            },
          },
        }),
      })) as any

      const inner = r?.data?.responseBody
      const usuario = inner?.rows?.[0]?.[0]
      if (r.ok) {
        setTeste({
          ok: true,
          msg:
            'Conexão estabelecida com o Sankhya ' +
            (empresaId === 'casafruti' ? 'Casafruti' : 'Extrafruti') +
            (usuario ? ' — usuário do banco: ' + usuario : ''),
          quando: new Date().toLocaleString('pt-BR'),
        })
      } else {
        setTeste({
          ok: false,
          msg: r?.erro || r?.data?.erro || 'Falha na conexão (HTTP ' + (r?.status ?? '?') + ')',
          quando: new Date().toLocaleString('pt-BR'),
        })
      }
    } catch (e: any) {
      // 502 = conector daquela empresa ainda não provisionado
      setTeste({
        ok: false,
        msg: e?.message || String(e),
        quando: new Date().toLocaleString('pt-BR'),
      })
    } finally {
      setTestando(false)
    }
  }

  const campo = (
    key: keyof Creds,
    label: string,
    opts: { secret?: boolean; placeholder?: string } = {},
  ) => {
    const tem = flags['has_' + key]
    const oculto = opts.secret && !showSecret[key]
    return (
      <div className="grid gap-1.5">
        <Label className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">
          {label}
          {tem && (
            <Badge
              variant="outline"
              className="ml-2 text-[9px] bg-emerald-50 text-emerald-700 border-emerald-300"
            >
              salvo
            </Badge>
          )}
        </Label>
        <div className="flex items-center gap-2">
          <Input
            value={oculto ? '••••••••••••' : creds[key]}
            onChange={(e) => setCreds({ ...creds, [key]: e.target.value })}
            placeholder={opts.placeholder || ''}
            type={oculto ? 'password' : 'text'}
            className="h-10 bg-gray-50 text-[13px]"
            autoComplete="off"
          />
          {opts.secret && (
            <button
              type="button"
              onClick={() => setShowSecret({ ...showSecret, [key]: !showSecret[key] })}
              className="p-2 text-gray-400 hover:text-gray-600"
              title={showSecret[key] ? 'Ocultar' : 'Mostrar'}
            >
              {showSecret[key] ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          )}
        </div>
      </div>
    )
  }

  if (loading)
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-[#1B5E20]" />
      </div>
    )

  return (
    <div className="space-y-4">
      {/* Estado do conector — diz a verdade antes de qualquer clique */}
      <div
        className={cn(
          'flex items-start gap-2.5 p-3 rounded-lg border',
          meta?.conector_pronto
            ? 'bg-emerald-50 border-emerald-200'
            : 'bg-amber-50 border-amber-200',
        )}
      >
        {meta?.conector_pronto ? (
          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
        ) : (
          <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
        )}
        <div className="text-[12px] leading-relaxed">
          <div
            className={cn(
              'font-semibold',
              meta?.conector_pronto ? 'text-emerald-800' : 'text-amber-900',
            )}
          >
            {meta?.conector_pronto ? 'Conector ativo' : 'Conector pendente de provisionamento'}
          </div>
          <div className={meta?.conector_pronto ? 'text-emerald-700' : 'text-amber-800'}>
            {meta?.conector_pronto
              ? 'Credenciais e rota de saída configuradas para esta empresa.'
              : meta?.conector_motivo || 'Rota de saída não configurada para esta empresa.'}
          </div>
          <div className="text-[11px] text-gray-500 mt-1">
            Registro no banco: <span className="font-mono">{meta?.chave_banco || '—'}</span>
            {meta?.tem_credencial ? ' · credencial salva' : ' · nenhuma credencial salva'}
            {meta?.atualizado_em ? ' · atualizado ' + fmtDateTime(meta.atualizado_em) : ''}
          </div>
        </div>
      </div>

      {msg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-[12px] text-emerald-700">
          {msg}
        </div>
      )}
      {erro && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-[12px] text-red-700">
          {erro}
        </div>
      )}

      <div className="bg-white rounded-xl border border-[#E5E7EB] p-5 shadow-xs space-y-4">
        <div className="flex items-start gap-2.5 p-3 rounded-lg bg-sky-50 border border-sky-200">
          <Info className="h-4 w-4 text-sky-600 shrink-0 mt-0.5" />
          <p className="text-[12px] text-sky-800 leading-relaxed">
            As chamadas ao Sankhya saem por uma <strong>edge proxy</strong> (IPs autorizados no app
            OAuth), porque o IP deste portal não está na allowlist. As credenciais abaixo
            identificam a empresa no Sankhya —{' '}
            <strong>não são as mesmas entre Extrafruti e Casafruti</strong>.
          </p>
        </div>

        <div className="grid gap-3">
          {campo('base_url', 'Base URL', { placeholder: 'https://api.sankhya.com.br' })}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {campo('client_id', 'Client ID (OAuth)')}
            {campo('client_secret', 'Client Secret (OAuth)', { secret: true })}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {campo('appkey', 'App Key (legado)', { secret: true })}
            {campo('token', 'Token (legado)', { secret: true })}
          </div>
          {/* X-TOKEN — credencial de serviço do Sankhya (header X-Token).
              Na Casafruti este é o campo que identifica o OUTRO banco. */}
          <div className="grid grid-cols-1 gap-3">
            {campo('x_token', 'X-Token (credencial de serviço Sankhya)', {
              secret: true,
              placeholder: 'token do banco desta empresa',
            })}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {campo('user', 'Usuário (legado)')}
            {campo('password', 'Senha (legado)', { secret: true })}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
          <Button variant="outline" onClick={testarConexao} disabled={testando} className="h-9">
            {testando ? (
              <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
            ) : (
              <Plug className="h-4 w-4 mr-1.5" />
            )}
            Testar conexão
          </Button>
          <Button
            onClick={salvar}
            disabled={salvando}
            className="h-9 bg-[#1B5E20] hover:bg-[#0F3D13] text-white"
          >
            {salvando ? (
              <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
            ) : (
              <Save className="h-4 w-4 mr-1.5" />
            )}
            Salvar credenciais
          </Button>
        </div>
      </div>

      {teste && (
        <div
          className={cn(
            'flex items-start gap-2.5 p-3 rounded-lg border',
            teste.ok ? 'bg-emerald-50 border-emerald-200' : 'bg-red-50 border-red-200',
          )}
        >
          {teste.ok ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
          ) : (
            <XCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
          )}
          <div className="text-[12px] leading-relaxed">
            <div className={cn('font-semibold', teste.ok ? 'text-emerald-800' : 'text-red-800')}>
              {teste.msg}
            </div>
            <div className="text-[11px] text-gray-500 mt-0.5">Testado em {teste.quando}</div>
          </div>
        </div>
      )}
    </div>
  )
}

export default function SankhyaPage() {
  return (
    <div className="space-y-5 pb-8">
      <div className="pb-2 border-b border-gray-200/80">
        <h1 className="text-2xl lg:text-[26px] font-bold text-gray-900 tracking-tight flex items-center gap-2.5">
          <Database className="h-6 w-6 text-[#1B5E20]" /> Sankhya
        </h1>
        <p className="text-xs sm:text-[13px] text-gray-500 mt-0.5">
          Uma aba por empresa — cada conector tem credenciais e banco próprios.
        </p>
      </div>

      <Tabs defaultValue="extrafruti">
        <TabsList className="bg-gray-100">
          {EMPRESAS.map((emp) => (
            <TabsTrigger key={emp.id} value={emp.id} className="gap-1.5 text-xs">
              <Building2 className="h-3.5 w-3.5" /> {emp.nome}
            </TabsTrigger>
          ))}
        </TabsList>

        {EMPRESAS.map((emp) => (
          <TabsContent key={emp.id} value={emp.id} className="space-y-3">
            <p className="text-[12px] text-gray-600 leading-relaxed">{emp.descricao}</p>
            {/* key força remontar por aba: estado de uma não vaza para a outra */}
            <AbaEmpresa key={emp.id} empresaId={emp.id} />
          </TabsContent>
        ))}
      </Tabs>
    </div>
  )
}
