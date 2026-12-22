import { useCallback, useEffect, useState } from 'react'
import { Settings, CheckCircle2, HardDrive, Trash2 } from 'lucide-react'
import { familiasNoStorage, purgarCacheLocal, usoLocalStorageKB } from '@/lib/purga-storage'
import { useAuth } from '@/hooks/use-auth'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

// Fase 11 — Configurações: timeout de inatividade (persistido, vale para
// toda a sessão) + informações do ambiente.

export default function ConfiguracoesPage() {
  const { timeoutMin, setTimeoutMin, user } = useAuth()
  const [salvo, setSalvo] = useState(false)

  /**
   * PAINEL DE ARMAZENAMENTO — pendência 2, 22/12/2026.
   * ==================================================
   * O dono só descobria o storage cheio quando o LOGIN falhava com
   * "exceeded the quota" — mensagem que nem parece ser de armazenamento.
   * Aqui o uso aparece antes de estourar, com o tamanho de cada família de
   * cache e um botão para limpar sem perder credencial nem preferências.
   *
   * Lê no mount e depois de cada limpeza: é uma varredura de chaves, custo
   * desprezível (dezenas), e evita valor velho na tela.
   */
  const [kb, setKb] = useState(0)
  const [familias, setFamilias] = useState<Array<{ prefixo: string; qtd: number; kb: number }>>([])
  const [limpou, setLimpou] = useState('')

  const medir = useCallback(() => {
    setKb(usoLocalStorageKB())
    setFamilias(familiasNoStorage())
  }, [])

  useEffect(() => {
    medir()
  }, [medir])

  /** Limite prático do navegador é ~5 MB por origem; usamos 10 MB como teto
   *  de referência porque o Chrome atual entrega ~10 MB. A barra é só
   *  referência visual — o número real é o que importa. */
  const TETO_KB = 10240
  const pct = Math.min(100, Math.round((kb / TETO_KB) * 100))
  const corBarra = pct >= 90 ? 'bg-red-500' : pct >= 70 ? 'bg-amber-500' : 'bg-emerald-500'

  const limpar = () => {
    const r = purgarCacheLocal(false)
    medir()
    setLimpou(
      r.apagadas +
        ' chave(s) de cache removida(s) · ' +
        r.kbLiberados +
        ' KB liberados · suas preferências foram mantidas',
    )
    setTimeout(() => setLimpou(''), 6000)
  }

  const mudar = (v: string) => {
    setTimeoutMin(parseInt(v, 10))
    setSalvo(true)
    setTimeout(() => setSalvo(false), 2500)
  }

  return (
    <div className="space-y-5 pb-8 w-full max-w-5xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-gray-200/80">
        <div>
          <h1 className="text-2xl lg:text-[26px] font-bold text-gray-900 tracking-tight flex items-center gap-2.5">
            <Settings className="h-6 w-6 text-[#1B5E20]" />
            Configurações
          </h1>
          <p className="text-xs sm:text-[13px] text-gray-500 mt-0.5">
            Preferências da sua conta e informações do portal
          </p>
        </div>
      </div>

      {/* Timeout de inatividade */}
      <div className="bg-white rounded-xl border border-[#E5E7EB] p-5 shadow-xs">
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-sm font-bold text-gray-900">Logout por inatividade</div>
            <p className="text-[12px] text-gray-500 mt-0.5">
              Encerra a sessão automaticamente após o período sem uso (segurança).
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Select value={String(timeoutMin)} onValueChange={mudar}>
              <SelectTrigger className="h-10 w-32 bg-gray-50">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[5, 10, 15, 30, 60, 120, 240].map((m) => (
                  <SelectItem key={m} value={String(m)}>
                    {m} min
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {salvo && <CheckCircle2 className="h-4 w-4 text-emerald-600" />}
          </div>
        </div>
      </div>

      {/* Armazenamento do navegador — pendência 2, 22/12/2026 */}
      <div className="bg-white rounded-xl border border-[#E5E7EB] p-5 shadow-xs">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="text-sm font-bold text-gray-900 flex items-center gap-1.5">
              <HardDrive className="h-4 w-4 text-[#1B5E20]" />
              Armazenamento do navegador
            </div>
            <p className="text-[12px] text-gray-500 mt-0.5">
              O portal guarda cache das telas para abrir mais rápido. Se este número chegar perto do
              limite, o <strong>login falha</strong> — limpe aqui.
            </p>
          </div>
          <div className="text-right shrink-0">
            <div className="text-lg font-bold text-gray-900 tabular-nums">{kb} KB</div>
            <div className="text-[10.5px] text-gray-500">de ~{TETO_KB / 1024} MB</div>
          </div>
        </div>

        <div className="mt-3 h-2 w-full rounded-full bg-gray-100 overflow-hidden">
          <div className={'h-full rounded-full ' + corBarra} style={{ width: pct + '%' }} />
        </div>

        {familias.length > 0 ? (
          <div className="mt-3 overflow-hidden rounded-lg border border-gray-100">
            <table className="w-full text-[11px]">
              <thead className="bg-gray-50 text-gray-500">
                <tr>
                  <th className="text-left px-2 py-1 font-semibold">Tipo de dado</th>
                  <th className="text-right px-2 py-1 font-semibold">Chaves</th>
                  <th className="text-right px-2 py-1 font-semibold">Tamanho</th>
                </tr>
              </thead>
              <tbody>
                {familias.map((f) => (
                  <tr key={f.prefixo} className="border-t border-gray-100">
                    <td className="px-2 py-1 font-mono text-gray-700">{f.prefixo}</td>
                    <td className="px-2 py-1 text-right tabular-nums text-gray-600">{f.qtd}</td>
                    <td className="px-2 py-1 text-right tabular-nums text-gray-700">{f.kb} KB</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        <div className="mt-3 flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={limpar}
            className="inline-flex items-center gap-1.5 rounded-md border border-gray-200 bg-white px-2.5 py-1.5 text-[11.5px] font-semibold text-gray-800 hover:bg-gray-50"
          >
            <Trash2 className="h-3.5 w-3.5" /> Limpar cache das telas
          </button>
          <span className="text-[10.5px] text-gray-500">
            Não apaga seu login, suas grades nem suas preferências.
          </span>
        </div>
        {limpou ? (
          <div className="mt-2 rounded-lg bg-emerald-50 border border-emerald-100 px-2.5 py-1.5 text-[11px] text-emerald-800">
            {limpou}
          </div>
        ) : null}
      </div>

      {/* Ambiente */}
      <div className="bg-white rounded-xl border border-[#E5E7EB] p-5 shadow-xs">
        <div className="text-sm font-bold text-gray-900 mb-3">Portal</div>
        <div className="space-y-2 text-[12px]">
          <div className="flex justify-between gap-3">
            <span className="text-gray-500">Usuário</span>
            <span className="font-semibold text-gray-900">{user?.email || '—'}</span>
          </div>
          <div className="flex justify-between gap-3">
            <span className="text-gray-500">Grupo</span>
            <span className="font-semibold text-gray-900">
              {user?.grupoNome || user?.cargo || '—'}
            </span>
          </div>
          <div className="flex justify-between gap-3">
            <span className="text-gray-500">ERP integrado</span>
            <span className="font-semibold text-gray-900">Sankhya (via edge proxy)</span>
          </div>
          <div className="flex justify-between gap-3">
            <span className="text-gray-500">IA</span>
            <span className="font-semibold text-gray-900">Gemini Flash (gateway $ai)</span>
          </div>
          <div className="flex justify-between gap-3">
            <span className="text-gray-500">E-mails</span>
            <span className="font-semibold text-gray-900">Relay Skip · marca Extrafruti</span>
          </div>
        </div>
      </div>
    </div>
  )
}
