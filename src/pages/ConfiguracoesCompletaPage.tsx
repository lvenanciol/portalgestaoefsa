import { useCallback, useEffect, useState } from 'react'
import {
  Settings,
  CheckCircle2,
  XCircle,
  Loader2,
  Plug,
  Palette,
  DatabaseBackup,
  Globe,
  ShieldCheck,
  Upload,
  Download,
  RefreshCw,
  Mail,
  Inbox,
  LogOut,
  HardDrive,
  Trash2,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { familiasNoStorage, purgarCacheLocal, usoLocalStorageKB } from '@/lib/purga-storage'
import { useAuth } from '@/hooks/use-auth'
import { useAbas } from '@/hooks/use-abas'
import { GarminConfigSection } from '@/components/configuracoes/GarminConfigSection'
import {
  IDIOMAS,
  PADROES,
  Idioma,
  PadraoContabil,
  idiomaSalvo,
  padraoSalvo,
  salvarIdioma,
  salvarPadrao,
  traduzir,
} from '@/lib/i18n'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'

// Fase 10 (prompt-mestre) — Configurações: integrações (Sankhya, Power BI,
// E-mail, Gemini) com status e "Testar conexão"; Identidade Visual (logos
// Extrafruti/Casafruti/FoldBox + emblema EC); backup/restore JSON; auditoria
// consolidada; globalização (bandeiras BR/EUA/UE trocando idioma + padrão
// contábil sem reload).

const MARCA_LS = 'pge_marca_visual'

const LOGOS: Record<string, { nome: string; cor: string; sigla: string }> = {
  Extrafruti: { nome: 'Extrafruti', cor: '#1B5E20', sigla: 'EX' },
  Casafruti: { nome: 'Casafruti', cor: '#F59E0B', sigla: 'CA' },
  FoldBox: { nome: 'FoldBox', cor: '#0F3D13', sigla: 'FB' },
}

// marca ativa (persistida) — lida pelo Topbar para aplicar a identidade
export function marcaAtiva(): { nome: string; cor: string; sigla: string } {
  try {
    const k = localStorage.getItem(MARCA_LS) || 'Extrafruti'
    return LOGOS[k] || LOGOS.Extrafruti
  } catch (_) {
    return LOGOS.Extrafruti
  }
}

export default function ConfiguracoesCompletaPage() {
  // Gate das SEÇÕES por grupo (Controle de Acessos → Configurações → ABAS).
  const { abaVisivel } = useAbas('configuracoes')

  /**
   * PAINEL DE ARMAZENAMENTO — pendência 2, 22/12/2026.
   * ==================================================
   * O dono só descobria o storage cheio quando o LOGIN falhava com
   * "exceeded the quota" — mensagem que nem parece ser de armazenamento, e
   * que ele fotografoou. Aqui o uso aparece ANTES de estourar, com o tamanho
   * de cada família de cache e um botão que limpa só o descartável.
   */
  const [kb, setKb] = useState(0)
  const [familias, setFamilias] = useState<Array<{ prefixo: string; qtd: number; kb: number }>>([])
  const [limpou, setLimpou] = useState('')

  const medirStorage = useCallback(() => {
    setKb(usoLocalStorageKB())
    setFamilias(familiasNoStorage())
  }, [])

  useEffect(() => {
    medirStorage()
  }, [medirStorage])

  /** ~10 MB é o que o Chrome entrega por origem; a barra é referência visual */
  const TETO_KB = 10240
  const pctUso = Math.min(100, Math.round((kb / TETO_KB) * 100))
  const corUso = pctUso >= 90 ? 'bg-red-500' : pctUso >= 70 ? 'bg-amber-500' : 'bg-emerald-500'

  const limparStorage = () => {
    const r = purgarCacheLocal(false)
    medirStorage()
    setLimpou(
      r.apagadas +
        ' chave(s) de cache removida(s) · ' +
        r.kbLiberados +
        ' KB liberados · login, grades e preferências mantidos',
    )
    setTimeout(() => setLimpou(''), 6000)
  }
  const { timeoutMin, setTimeoutMin, user } = useAuth()
  const [testes, setTestes] = useState<
    Record<string, { ok?: boolean; erro?: string; detalhe?: string; loading?: boolean }>
  >({})
  const [idioma, setIdioma] = useState<Idioma>(idiomaSalvo())
  const [padrao, setPadrao] = useState<PadraoContabil>(padraoSalvo())
  const [logoSel, setLogoSel] = useState(() => {
    try {
      return localStorage.getItem('pge_marca_visual') || 'Extrafruti'
    } catch (_) {
      return 'Extrafruti'
    }
  })
  // T7: identidades reais da coleção logomarcas (upload na tela Logomarcas)
  const [logoMarcas, setLogoMarcas] = useState<any[]>([])
  const carregarLogos = async () => {
    try {
      const r = await pb.collection('logomarcas').getFullList({ sort: 'empresa' })
      setLogoMarcas(r as any[])
    } catch (_) {
      setLogoMarcas([])
    }
  }
  useEffect(() => {
    carregarLogos()
  }, [])
  const [backup, setBackup] = useState('')
  const [backupMsg, setBackupMsg] = useState('')
  const [auditoria, setAuditoria] = useState<any[]>([])
  const [tSalvo, setTSalvo] = useState(false)
  const [syncando, setSyncando] = useState(false)
  const [syncMsg, setSyncMsg] = useState('')

  // COR-4 F8 — conexão real Gmail/Outlook (OAuth)
  const [oauth, setOauth] = useState<Record<string, { conectado: boolean; conta?: string }>>({
    google: { conectado: false },
    microsoft: { conectado: false },
  })
  const [oauthMsg, setOauthMsg] = useState('')
  const [oauthLoading, setOauthLoading] = useState('')
  const [inbox, setInbox] = useState<any[]>([])
  const [inboxOpen, setInboxOpen] = useState(false)

  const carregarOauth = async () => {
    try {
      const r = (await pb.send('/backend/v1/email/oauth/status', { method: 'GET' })) as any
      setOauth({
        google: r.google || { conectado: false },
        microsoft: r.microsoft || { conectado: false },
      })
    } catch (_) {
      /* status sem tokens ainda */
    }
  }

  const carregarInbox = async () => {
    try {
      const r = await pb.collection('emails_inbox').getFullList({ sort: '-recebido_em' })
      setInbox(r as any[])
    } catch (_) {
      setInbox([])
    }
  }

  useEffect(() => {
    carregarOauth()
    // retorno do callback OAuth: ?oauth=ok|erro
    const p = new URLSearchParams(window.location.search)
    if (p.get('oauth') === 'ok') {
      setOauthMsg('Conectado com sucesso (' + (p.get('provedor') || '') + ').')
      carregarOauth()
      window.history.replaceState({}, '', '/configuracoes')
    } else if (p.get('oauth') === 'erro') {
      setOauthMsg('Falha na conexão: ' + (p.get('det') || 'erro desconhecido'))
      window.history.replaceState({}, '', '/configuracoes')
    }
  }, [])

  const conectarOauth = async (provedor: string) => {
    setOauthLoading(provedor)
    setOauthMsg('')
    try {
      const r = (await pb.send('/backend/v1/email/oauth/iniciar', {
        method: 'POST',
        body: JSON.stringify({ provedor }),
      })) as any
      if (r.ok && r.url) {
        window.location.href = r.url
        return
      }
      setOauthMsg(r.erro || 'Falha ao iniciar OAuth.')
    } catch (e) {
      setOauthMsg('Erro: ' + String(e))
    } finally {
      setOauthLoading('')
    }
  }

  const sincronizarInbox = async (provedor: string) => {
    setOauthLoading('sync-' + provedor)
    setOauthMsg('')
    try {
      const r = (await pb.send('/backend/v1/email/oauth/sync', {
        method: 'POST',
        body: JSON.stringify({ provedor }),
      })) as any
      if (r.ok) {
        setOauthMsg('Caixa sincronizada — ' + r.novos + ' novo(s) e-mail(s).')
        await carregarInbox()
        setInboxOpen(true)
      } else {
        setOauthMsg('Falha no sync: ' + (r.erro || 'desconhecido'))
      }
    } catch (e) {
      setOauthMsg('Erro no sync: ' + String(e))
    } finally {
      setOauthLoading('')
      setTimeout(() => setOauthMsg(''), 10000)
    }
  }

  const desconectarOauth = async (provedor: string) => {
    setOauthLoading('desc-' + provedor)
    try {
      await pb.send('/backend/v1/email/oauth/desconectar', {
        method: 'POST',
        body: JSON.stringify({ provedor }),
      })
      setOauthMsg('Desconectado (' + provedor + ').')
      await carregarOauth()
    } catch (e) {
      setOauthMsg('Erro: ' + String(e))
    } finally {
      setOauthLoading('')
    }
  }

  const sincronizarAgora = async () => {
    setSyncando(true)
    setSyncMsg('')
    try {
      const r = (await pb.send('/backend/v1/sankhya/sync', { method: 'POST', body: '{}' })) as any
      if (r.ok) setSyncMsg('Sync OK — ' + (r.gerado_em || '').slice(0, 16).replace('T', ' '))
      else
        setSyncMsg(
          'Sync parcial — ' +
            (r.falhas || []).length +
            ' falha(s): ' +
            (r.falhas || []).join('; ').slice(0, 120),
        )
    } catch (e) {
      setSyncMsg('Erro no sync: ' + String(e))
    } finally {
      setSyncando(false)
      setTimeout(() => setSyncMsg(''), 8000)
    }
  }

  const testar = async (alvo: string) => {
    setTestes((t) => ({ ...t, [alvo]: { loading: true } }))
    try {
      const payload: any = { alvo }
      if (alvo === 'powerbi') {
        // T11b (22/10): teste REAL — envia o client_id configurado e o token
        // Microsoft quando há sessão silenciosa; sem sessão, o hook devolve o
        // erro real ("sem conta MS conectada / token expirado").
        payload.client_id = localStorage.getItem('pge_ms_client_id') || ''
        try {
          if (payload.client_id) {
            const { PublicClientApplication } = await import('@azure/msal-browser')
            const pca = new PublicClientApplication({
              auth: {
                clientId: payload.client_id,
                authority:
                  'https://login.microsoftonline.com/f297b97e-1aa1-423f-81e0-008ad95e11f2/oauth2/v2.0',
                redirectUri: window.location.origin + '/power-bi',
              },
            })
            await pca.initialize()
            await pca.handleRedirectPromise()
            const contas = pca.getAllAccounts()
            if (contas.length) {
              const sil = await pca.acquireTokenSilent({
                scopes: ['https://analysis.windows.net/powerbi/api/Report.Read.All'],
                account: contas[0],
              })
              payload.access_token = sil.accessToken
            }
          }
        } catch (_e) {
          /* sem sessão MS — o hook reporta a pendência com o erro real */
        }
      }
      const r = (await pb.send('/backend/v1/integracoes/testar', {
        method: 'POST',
        body: JSON.stringify(payload),
      })) as any
      setTestes((t) => ({ ...t, [alvo]: { ok: r.ok, erro: r.erro, detalhe: r.detalhe } }))
    } catch (e) {
      setTestes((t) => ({ ...t, [alvo]: { ok: false, erro: String(e) } }))
    }
  }

  const carregarAuditoria = async () => {
    try {
      const r = await pb.collection('auditoria').getList(1, 30, { sort: '-created' })
      setAuditoria(r.items as any[])
    } catch (_) {
      setAuditoria([])
    }
  }

  useEffect(() => {
    carregarAuditoria()
  }, [])

  const exportarBackup = () => {
    ;(async () => {
      try {
        const cols = [
          'empresas',
          'unidades',
          'menus',
          'tarefas',
          'projetos',
          'atas',
          'contratos',
          'indicadores',
          'ia_prompts',
          'importacoes',
        ]
        const dump: any = {}
        for (const c of cols) {
          try {
            dump[c] = await pb.collection(c).getFullList()
          } catch (_) {
            dump[c] = []
          }
        }
        const json = JSON.stringify({ gerado_em: new Date().toISOString(), dados: dump }, null, 2)
        setBackup(json)
        const blob = new Blob([json], { type: 'application/json' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = 'pge-backup-' + new Date().toISOString().slice(0, 10) + '.json'
        a.click()
        URL.revokeObjectURL(url)
        setBackupMsg('Backup exportado (' + Object.keys(dump).length + ' coleções).')
        setTimeout(() => setBackupMsg(''), 4000)
      } catch (e) {
        setBackupMsg('Erro: ' + String(e))
      }
    })()
  }

  const importarBackup = (file: File) => {
    ;(async () => {
      try {
        const txt = await file.text()
        const j = JSON.parse(txt)
        const dump = j.dados || j
        let criados = 0
        for (const col of Object.keys(dump)) {
          for (const item of dump[col] || []) {
            try {
              const { id, created, updated, expand, collectionId, collectionName, ...resto } = item
              await pb.collection(col).create(resto)
              criados++
            } catch (_) {
              /* duplicado — pula */
            }
          }
        }
        setBackupMsg('Restore concluído: ' + criados + ' registros recriados.')
        setTimeout(() => setBackupMsg(''), 6000)
      } catch (e) {
        setBackupMsg('Erro no restore: ' + String(e))
      }
    })()
  }

  const trocarIdioma = (i: Idioma) => {
    setIdioma(i)
    salvarIdioma(i)
    // notifica módulos abertos (sidebar etc.) sem reload
    window.dispatchEvent(new Event('pge_idioma_change'))
  }

  const trocarPadrao = (p: PadraoContabil) => {
    setPadrao(p)
    salvarPadrao(p)
    // COR-2: notifica módulos abertos (títulos DRE/Balancete ganham sufixo do padrão)
    window.dispatchEvent(new Event('pge_padrao_change'))
  }

  return (
    <div className="space-y-5 pb-8 w-full max-w-none">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-gray-200/80">
        <div>
          <h1 className="text-2xl lg:text-[26px] font-bold text-gray-900 tracking-tight flex items-center gap-2.5">
            <Settings className="h-6 w-6 text-[#1B5E20]" /> Configurações
          </h1>
          <p className="text-xs sm:text-[13px] text-gray-500 mt-0.5">
            Integrações, identidade visual, globalização, backup e auditoria
          </p>
        </div>
      </div>

      {/* Integrações */}
      {abaVisivel('integracoes') && (
        <section className="bg-white rounded-xl border border-[#E5E7EB] p-5 shadow-xs">
          <h2 className="text-sm font-bold text-gray-900 mb-3 flex items-center gap-2">
            <Plug className="h-4 w-4 text-[#1B5E20]" /> Integrações
          </h2>
          <div className="space-y-2">
            {[
              {
                key: 'garmin',
                nome: 'Garmin Connect',
                desc: 'Activity API + Training API — requer aprovação no Developer Program',
              },
              {
                key: 'sankhya',
                nome: 'Sankhya (ERP)',
                desc: 'OAuth serviço via edge proxy — TGFCAB/TGFFIN',
              },
              { key: 'email', nome: 'E-mail', desc: 'Relay Skip — marca Extrafruti' },
              {
                key: 'gemini',
                nome: 'Gemini Flash (IA)',
                desc: 'Gateway $ai da Skip — chave gerenciada',
              },
              {
                key: 'powerbi',
                nome: 'Power BI',
                desc: 'Embed para organização — reportId 2cccfc31…',
              },
            ].map((i) => {
              const t = testes[i.key]
              return (
                <div
                  key={i.key}
                  className="flex items-center justify-between gap-3 p-3 rounded-lg border border-gray-100 bg-gray-50/50"
                >
                  <div className="min-w-0">
                    <div className="text-[13px] font-bold text-gray-900">{i.nome}</div>
                    <div className="text-[11px] text-gray-500">{t?.detalhe || i.desc}</div>
                    {t?.ok === false && (
                      <div className="text-[11px] text-red-600">Falha: {t.erro}</div>
                    )}
                    {i.key === 'sankhya' && syncMsg && (
                      <div className="text-[11px] text-emerald-700">{syncMsg}</div>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {t?.ok === true && <CheckCircle2 className="h-4 w-4 text-emerald-600" />}
                    {t?.ok === false && <XCircle className="h-4 w-4 text-red-600" />}
                    {t?.loading && <Loader2 className="h-4 w-4 animate-spin text-gray-400" />}
                    {i.key === 'sankhya' && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8"
                        onClick={sincronizarAgora}
                        disabled={syncando}
                      >
                        {syncando ? (
                          <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                        ) : (
                          <RefreshCw className="h-4 w-4 mr-1" />
                        )}
                        Sincronizar agora
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8"
                      onClick={() => testar(i.key)}
                      disabled={t?.loading}
                    >
                      Testar conexão
                    </Button>
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      )}

      {/* ============ GARMIN CONNECT — parâmetros da integração ============
          15/11/2026: seção própria dentro de Integrações, com credenciais,
          escopos, aprovação no Developer Program e diagnóstico do último teste. */}
      {abaVisivel('integracoes') && <GarminConfigSection />}

      {/* TAREFA MAIL (20/10): caixa OAuth movida p/ tela E-mail (/integracoes/email) */}
      <section hidden></section>
      {/* FIM bloco movido */}
      <section hidden className="hidden">
        <h2 className="hidden">movido p/ /integracoes/email</h2>
        <p className="hidden">OAuth 2.0 movido — TAREFA MAIL 20/10.</p>
        {/* corpo movido */}
        {oauthMsg && (
          <div
            className={cn(
              'p-2.5 rounded-lg text-[12px] font-semibold mb-3',
              oauthMsg.startsWith('Falha') || oauthMsg.startsWith('Erro')
                ? 'bg-red-50 text-red-700 border border-red-200'
                : 'bg-emerald-50 text-emerald-700 border border-emerald-200',
            )}
          >
            {oauthMsg}
          </div>
        )}
        <div className="hidden">
          {(['google', 'microsoft'] as const).map((prov) => {
            const st = oauth[prov] || { conectado: false }
            const nome = prov === 'google' ? 'Gmail (Google)' : 'Outlook (Microsoft 365)'
            return (
              <div
                key={prov}
                className="flex items-center justify-between gap-3 p-3 rounded-lg border border-gray-100 bg-gray-50/50"
              >
                <div className="min-w-0">
                  <div className="text-[13px] font-bold text-gray-900 flex items-center gap-2">
                    {nome}
                    {st.conectado ? (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                        Conectado
                      </span>
                    ) : (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 border border-gray-200">
                        Desconectado
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-gray-500">
                    {st.conectado ? st.conta || 'conta conectada' : 'OAuth 2.0 — leitura + envio'}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {st.conectado ? (
                    <>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8"
                        onClick={() => sincronizarInbox(prov)}
                        disabled={oauthLoading === 'sync-' + prov}
                      >
                        {oauthLoading === 'sync-' + prov ? (
                          <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                        ) : (
                          <Inbox className="h-4 w-4 mr-1" />
                        )}
                        Sincronizar caixa
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8"
                        onClick={() => desconectarOauth(prov)}
                        disabled={oauthLoading === 'desc-' + prov}
                      >
                        {oauthLoading === 'desc-' + prov ? (
                          <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                        ) : (
                          <LogOut className="h-4 w-4 mr-1" />
                        )}
                        Desconectar
                      </Button>
                    </>
                  ) : (
                    <Button
                      size="sm"
                      className="h-8 bg-[#1B5E20] hover:bg-[#0F3D13] text-white"
                      onClick={() => conectarOauth(prov)}
                      disabled={oauthLoading === prov}
                    >
                      {oauthLoading === prov ? (
                        <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                      ) : (
                        <Plug className="h-4 w-4 mr-1" />
                      )}
                      Conectar {prov === 'google' ? 'Gmail' : 'Outlook'}
                    </Button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
        {inboxOpen && inbox.length > 0 && (
          <div className="mt-3 border border-gray-100 rounded-lg overflow-hidden">
            <div className="px-3 py-2 bg-gray-50 border-b border-gray-100 text-[11px] font-bold uppercase tracking-wider text-gray-500">
              Caixa de entrada sincronizada ({inbox.length})
            </div>
            <div className="max-h-64 overflow-y-auto divide-y divide-gray-50">
              {inbox.slice(0, 15).map((m) => (
                <div key={m.id} className="px-3 py-2">
                  <div className="text-[12px] font-semibold text-gray-800 truncate">
                    {m.assunto}
                  </div>
                  <div className="text-[11px] text-gray-500 truncate">
                    {m.de} · {String(m.recebido_em).slice(0, 16).replace('T', ' ')}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* T7c (20/10): caixa "Identidade Visual" REMOVIDA — papel agregado à
          tela Logomarcas (upload direto lá, com PDF/PNG/JPG/SVG). */}
      {/* T7c: caixa Identidade Visual removida — papel na tela Logomarcas */}

      {/* Globalização */}
      {abaVisivel('globalizacao') && (
        <section className="bg-white rounded-xl border border-[#E5E7EB] p-5 shadow-xs">
          <h2 className="text-sm font-bold text-gray-900 mb-3 flex items-center gap-2">
            <Globe className="h-4 w-4 text-[#1B5E20]" /> Globalização — idioma e padrão contábil
          </h2>
          <div className="flex flex-wrap items-center gap-2 mb-3">
            {IDIOMAS.map((i) => (
              <button
                key={i.key}
                type="button"
                onClick={() => trocarIdioma(i.key)}
                className={cn(
                  'inline-flex items-center gap-2 px-3 py-2 rounded-lg border text-[12px] font-semibold transition-all',
                  idioma === i.key
                    ? 'border-[#1B5E20] bg-emerald-50 text-[#1B5E20]'
                    : 'border-gray-200 text-gray-600 hover:bg-gray-50',
                )}
              >
                <span className="text-[14px]">{i.bandeira}</span> {i.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {PADROES.map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => trocarPadrao(p.key)}
                className={cn(
                  'px-3 py-2 rounded-lg border text-[12px] font-semibold transition-all',
                  padrao === p.key
                    ? 'border-[#1B5E20] bg-emerald-50 text-[#1B5E20]'
                    : 'border-gray-200 text-gray-600 hover:bg-gray-50',
                )}
              >
                {p.label}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-gray-400 mt-2">
            Troca sem reload via dicionário i18n central — rótulos de navegação e módulos refletem
            na sidebar e nas telas.
          </p>
        </section>
      )}

      {/* Timeout */}
      {abaVisivel('seguranca') && (
        <section className="bg-white rounded-xl border border-[#E5E7EB] p-5 shadow-xs">
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-bold text-gray-900">Logout por inatividade</div>
              <p className="text-[12px] text-gray-500 mt-0.5">
                Encerra a sessão após o período sem uso.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Input
                type="number"
                min={5}
                max={240}
                value={timeoutMin}
                onChange={(e) =>
                  setTimeoutMin(Math.max(5, Math.min(240, parseInt(e.target.value, 10) || 30)))
                }
                className="h-10 w-24 bg-gray-50"
              />
              <span className="text-[12px] text-gray-500">min</span>
              {tSalvo && <CheckCircle2 className="h-4 w-4 text-emerald-600" />}
            </div>
          </div>
        </section>
      )}

      {/* Armazenamento do navegador — pendência 2, 22/12/2026.
          Fica em SEGURANÇA porque é a mesma pergunta do logout: "o que está
          guardado no meu navegador e como eu limpo". */}
      {abaVisivel('seguranca') && (
        <section className="bg-white rounded-xl border border-[#E5E7EB] p-5 shadow-xs">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="text-sm font-bold text-gray-900 flex items-center gap-1.5">
                <HardDrive className="h-4 w-4 text-[#1B5E20]" />
                Armazenamento do navegador
              </div>
              <p className="text-[12px] text-gray-500 mt-0.5">
                O portal guarda cache das telas para abrir mais rápido. Se este número chegar perto
                do limite, o <strong>login falha</strong> — limpe aqui antes.
              </p>
            </div>
            <div className="text-right shrink-0">
              <div className="text-lg font-bold text-gray-900 tabular-nums">{kb} KB</div>
              <div className="text-[10.5px] text-gray-500">de ~{TETO_KB / 1024} MB</div>
            </div>
          </div>

          <div className="mt-3 h-2 w-full rounded-full bg-gray-100 overflow-hidden">
            <div className={'h-full rounded-full ' + corUso} style={{ width: pctUso + '%' }} />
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
              onClick={limparStorage}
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
        </section>
      )}

      {/* Backup / Restore */}
      {abaVisivel('backup') && (
        <section className="bg-white rounded-xl border border-[#E5E7EB] p-5 shadow-xs">
          <h2 className="text-sm font-bold text-gray-900 mb-3 flex items-center gap-2">
            <DatabaseBackup className="h-4 w-4 text-[#1B5E20]" /> Backup & Restore (JSON)
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={exportarBackup} className="h-9">
              <Download className="h-4 w-4 mr-1.5" /> Exportar backup
            </Button>
            <label className="inline-flex">
              <input
                type="file"
                accept=".json"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) importarBackup(f)
                }}
              />
              <span className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 text-[13px] font-semibold text-gray-800 cursor-pointer">
                <Upload className="h-4 w-4" /> Importar backup
              </span>
            </label>
            {backupMsg && (
              <span className="text-[12px] font-semibold text-emerald-700">{backupMsg}</span>
            )}
          </div>
        </section>
      )}

      {/* Auditoria consolidada */}
      {abaVisivel('auditoria') && (
        <section className="bg-white rounded-xl border border-[#E5E7EB] p-5 shadow-xs">
          <h2 className="text-sm font-bold text-gray-900 mb-3 flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#1B5E20]" /> Auditoria — últimos 30 eventos
          </h2>
          <div className="space-y-1.5 max-h-72 overflow-y-auto">
            {auditoria.map((a) => (
              <div
                key={a.id}
                className="flex items-center justify-between gap-3 text-[12px] border-b border-gray-50 py-1.5"
              >
                <div className="min-w-0">
                  <span className="font-semibold text-gray-800">{a.acao}</span>
                  {a.modulo && <span className="text-gray-400"> · {a.modulo}</span>}
                  {a.detalhe && typeof a.detalhe === 'string' && (
                    <span className="text-gray-500 block truncate">
                      {String(a.detalhe).slice(0, 90)}
                    </span>
                  )}
                </div>
                <div className="text-right shrink-0">
                  <div className="text-gray-500">{a.usuario_email}</div>
                  <div className="text-gray-400 tabular-nums">
                    {String(a.created).slice(0, 16).replace('T', ' ')}
                  </div>
                </div>
              </div>
            ))}
            {auditoria.length === 0 && <p className="text-[12px] text-gray-400">Sem eventos.</p>}
          </div>
        </section>
      )}
    </div>
  )
}
