/**
 * GESTÃO DE ALERTAS — tela dentro de "Plataforma" (19/12/2026)
 * ===========================================================
 * O DONO: "Criar tela 'Gestão Alertas' dentro da seção 'Plataforma' para
 * gestão de todos os Crons existentes no sistema, onde deve ser possível
 * incluir destinatários, definir intervalos, executar agora, formato
 * (e-mail ou WhatsApp), etc… Inclua as melhores práticas na gestão do envio
 * de alertas de sistemas."
 *
 * AS MELHORES PRÁTICAS QUE ESTA TELA EMBUTE
 * -----------------------------------------
 * 1. **Um alerta que ninguém recebe é pior que nenhum alerta.** A tela
 *    mostra "sem destino" em vermelho no topo, para o job crítico de
 *    Alerta que não tem destinatário ativo. Silêncio parece saúde.
 * 2. **Distinguir falha de ausência de dado.** "Rodou e não achou nada" é
 *    resultado legítimo (não é falha); "falhou ao enviar" é problema. Os
 *    dois aparecem com nomes diferentes.
 * 3. **Nunca confundir "disparei" com "terminou".** O "Executar agora"
 *    devolve na hora porque o job roda em background; a tela mostra
 *    "solicitado" e depois o resultado real na coluna.
 * 4. **Falha repetida tem de doer.** `falhas_seguidas` fica visível; é o
 *    sinal de que o alerta parou de funcionar, não de que o problema acabou.
 * 5. **O intervalo efetivo é UM só e está dito de onde veio** (código ou
 *    tela), para ninguém procurar no hook um horário que foi mudado aqui.
 * 6. **Formato separado do conteúdo.** E-mail e WhatsApp têm regras
 *    diferentes: WhatsApp exige texto curto, sem tabela, com formatação
 *    própria. A tela guarda o canal por DESTINO, não por mensagem.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Clock,
  Mail,
  MessageCircle,
  Pause,
  Play,
  RefreshCw,
  Search,
  Settings2,
  XCircle,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'

type Destino = {
  id: string
  nome: string
  email: string
  telefone: string
  canal: string
  papel: string
  ativo: boolean
}

type Job = {
  chave: string
  titulo: string
  descricao: string
  hook: string
  categoria: string
  critico: boolean
  padrao_cron: string
  intervalo_humano: string
  cron_ativo: string
  cron_efetivo: string
  origem_intervalo: 'codigo' | 'tela'
  ativo: boolean
  formato: string
  ultima_execucao: string
  ultimo_status: string
  ultima_duracao_ms: number
  ultimo_erro: string
  falhas_seguidas: number
  destinos: Destino[]
}

const CORES_CATEGORIA: Record<string, { bg: string; fg: string }> = {
  Custo: { bg: '#EAF4EE', fg: '#1F7A4D' },
  Estoque: { bg: '#EEF2FF', fg: '#3730A3' },
  Alerta: { bg: '#FEF2F2', fg: '#B91C1C' },
  Dados: { bg: '#F3F4F6', fg: '#374151' },
  Desempenho: { bg: '#FEF3C7', fg: '#92400E' },
  Infra: { bg: '#E0F2FE', fg: '#075985' },
}

function dtBr(iso?: string): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (isNaN(d.getTime())) return '—'
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function msHum(ms?: number): string {
  if (!ms || ms <= 0) return '—'
  if (ms < 1000) return ms + ' ms'
  if (ms < 60000) return (ms / 1000).toFixed(1) + ' s'
  return Math.floor(ms / 60000) + ' min ' + Math.round((ms % 60000) / 1000) + ' s'
}

export default function GestaoAlertasPage() {
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [jobs, setJobs] = useState<Job[]>([])
  const [resumo, setResumo] = useState<any>(null)
  const [busca, setBusca] = useState('')
  const [fCat, setFCat] = useState<string>('todas')
  const [aberto, setAberto] = useState<string | null>(null)
  const [salvando, setSalvando] = useState<string>('')
  const [avisos, setAvisos] = useState<Record<string, string>>({})
  /** rascunho do intervalo por job, para não salvar a cada tecla */
  const [rascunho, setRascunho] = useState<Record<string, string>>({})

  const carregar = useCallback(async () => {
    setCarregando(true)
    setErro('')
    try {
      const r: any = await pb.send('/backend/v1/alertas/catalogo', { method: 'GET' })
      setJobs(r?.jobs || [])
      setResumo(r?.resumo || null)
    } catch (e: any) {
      setErro(String(e?.message || e).slice(0, 220))
    } finally {
      setCarregando(false)
    }
  }, [])

  useEffect(() => {
    void carregar()
  }, [carregar])

  const categorias = useMemo(() => {
    const s = new Set<string>()
    for (const j of jobs) s.add(j.categoria || 'Outros')
    return ['todas', ...Array.from(s).sort()]
  }, [jobs])

  const visiveis = useMemo(() => {
    const t = busca.trim().toLowerCase()
    return jobs.filter((j) => {
      if (fCat !== 'todas' && (j.categoria || 'Outros') !== fCat) return false
      if (!t) return true
      return (
        j.titulo.toLowerCase().includes(t) ||
        j.chave.toLowerCase().includes(t) ||
        j.descricao.toLowerCase().includes(t)
      )
    })
  }, [jobs, busca, fCat])

  async function salvarConfig(chave: string, corpo: Record<string, any>) {
    setSalvando(chave)
    try {
      await pb.send('/backend/v1/alertas/config', {
        method: 'POST',
        body: { chave, ...corpo },
      })
      await carregar()
      setAvisos((a) => ({ ...a, [chave]: 'Salvo.' }))
      setTimeout(() => setAvisos((a) => ({ ...a, [chave]: '' })), 2500)
    } catch (e: any) {
      setAvisos((a) => ({ ...a, [chave]: 'Erro: ' + String(e?.message || e).slice(0, 120) }))
    } finally {
      setSalvando('')
    }
  }

  async function executarAgora(chave: string) {
    setSalvando(chave)
    try {
      const r: any = await pb.send('/backend/v1/alertas/executar', {
        method: 'POST',
        body: { chave },
      })
      setAvisos((a) => ({
        ...a,
        [chave]: r?.iniciado
          ? 'Execução disparada. O resultado aparece em "última execução".'
          : r?.erro || 'Não foi possível disparar.',
      }))
      await carregar()
    } catch (e: any) {
      setAvisos((a) => ({ ...a, [chave]: 'Erro: ' + String(e?.message || e).slice(0, 120) }))
    } finally {
      setSalvando('')
    }
  }

  async function adicionarDestino(job: Job, dados: Partial<Destino>) {
    try {
      await pb.collection('alertas_destinos').create({
        chave_cron: job.chave,
        nome: dados.nome || '',
        email: dados.email || '',
        telefone: dados.telefone || '',
        canal: dados.canal || 'email',
        papel: dados.papel || 'admin',
        ativo: true,
      })
      await carregar()
    } catch (e: any) {
      setAvisos((a) => ({ ...a, [job.chave]: 'Erro ao adicionar: ' + String(e?.message || e) }))
    }
  }

  async function removerDestino(job: Job, id: string) {
    try {
      await pb.collection('alertas_destinos').delete(id)
      await carregar()
    } catch (e: any) {
      setAvisos((a) => ({ ...a, [job.chave]: 'Erro ao remover: ' + String(e?.message || e) }))
    }
  }

  const cardTopo = (rotulo: string, valor: any, cor: string, icone: any) => (
    <div
      className="rounded-xl px-3 py-2 flex items-center gap-2.5"
      style={{ border: '1px solid #E5E7EB', background: '#fff', minWidth: 150 }}
    >
      <span style={{ color: cor }}>{icone}</span>
      <div className="leading-tight">
        <div className="text-[17px] font-bold tabular-nums" style={{ color: cor }}>
          {valor}
        </div>
        <div className="text-[10px] text-gray-500">{rotulo}</div>
      </div>
    </div>
  )

  return (
    <div className="p-4 md:p-6 max-w-[1500px] mx-auto">
      {/* ---------------- CABEÇALHO ---------------- */}
      <div className="flex items-start gap-3 mb-4">
        <div
          className="h-10 w-10 rounded-xl flex items-center justify-center shrink-0"
          style={{ background: '#EAF4EE' }}
        >
          <BellRing className="h-5 w-5" style={{ color: '#1F7A4D' }} />
        </div>
        <div className="min-w-0">
          <h1 className="text-[20px] font-bold text-gray-900 leading-tight">Gestão de Alertas</h1>
          <p className="text-[11.5px] text-gray-500">
            Configuração, destinatários e saúde de todos os jobs automáticos do PGE
          </p>
        </div>
        <button
          type="button"
          onClick={() => void carregar()}
          className="ml-auto h-8 px-3 rounded-lg flex items-center gap-1.5 text-[12px] shrink-0"
          style={{ border: '1px solid #E5E7EB', background: '#fff' }}
        >
          <RefreshCw className={'h-3.5 w-3.5 ' + (carregando ? 'animate-spin' : '')} />
          Atualizar
        </button>
      </div>

      {/* ---------------- CARTÕES DE SAÚDE ---------------- */}
      {resumo && (
        <div className="flex flex-wrap gap-2 mb-4">
          {cardTopo('jobs ativos', resumo.ativos, '#1F7A4D', <CheckCircle2 className="h-4 w-4" />)}
          {cardTopo('pausados', resumo.pausados, '#6B7280', <Pause className="h-4 w-4" />)}
          {cardTopo(
            'com falha',
            resumo.com_falha,
            resumo.com_falha ? '#B91C1C' : '#1F7A4D',
            <XCircle className="h-4 w-4" />,
          )}
          {cardTopo(
            'alerta sem destino',
            resumo.alerta_sem_destino,
            resumo.alerta_sem_destino ? '#B45309' : '#1F7A4D',
            <AlertTriangle className="h-4 w-4" />,
          )}
        </div>
      )}

      {/**
       * AVISO DE MELHOR PRÁTICA — "alerta que ninguém recebe".
       * Fica no topo, em âmbar, porque é o único problema desta tela que
       * NÃO aparece como erro em lugar nenhum: o job roda verde e o
       * destinatário está vazio. Silêncio parece saúde.
       */}
      {resumo && resumo.alerta_sem_destino > 0 && (
        <div
          className="mb-4 rounded-xl px-3 py-2 flex items-start gap-2 text-[11.5px]"
          style={{ background: '#FFFBEB', border: '1px solid #FDE68A', color: '#92400E' }}
        >
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>
            <strong>{resumo.alerta_sem_destino} job(s) de Alerta sem destinatário ativo.</strong>{' '}
            Eles vão rodar e não avisar ninguém. Abra o job e inclua ao menos um destinatário.
          </span>
        </div>
      )}

      {erro && (
        <div
          className="mb-4 rounded-xl px-3 py-2 text-[11.5px]"
          style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C' }}
        >
          {erro}
        </div>
      )}

      {/* ---------------- FILTROS ---------------- */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <div className="relative">
          <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-gray-400" />
          <input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar job, hook ou descrição…"
            className="h-8 pl-7 pr-2 rounded-lg border text-[12px] w-[280px]"
            style={{ borderColor: '#E5E7EB' }}
          />
        </div>
        <div
          className="flex items-center rounded-lg overflow-hidden"
          style={{ border: '1px solid #E5E7EB' }}
        >
          {categorias.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setFCat(c)}
              className="h-7 px-2.5 text-[11px] whitespace-nowrap capitalize"
              style={{
                background: fCat === c ? '#1F7A4D' : '#fff',
                color: fCat === c ? '#fff' : '#374151',
                fontWeight: fCat === c ? 600 : 400,
              }}
            >
              {c}
            </button>
          ))}
        </div>
        <span className="text-[11px] text-gray-400 ml-auto">
          {visiveis.length} de {jobs.length} job(s)
        </span>
      </div>

      {/* ---------------- LISTA ---------------- */}
      {carregando && jobs.length === 0 && (
        <div className="py-10 text-center text-[12px] text-gray-400">Carregando os jobs…</div>
      )}

      <div className="flex flex-col gap-2">
        {visiveis.map((j) => {
          const cor = CORES_CATEGORIA[j.categoria] || CORES_CATEGORIA.Dados
          const expandido = aberto === j.chave
          const destinosAtivos = j.destinos.filter((d) => d.ativo)
          const semDestino = j.categoria === 'Alerta' && destinosAtivos.length === 0
          const falhou = j.falhas_seguidas > 0
          return (
            <div
              key={j.chave}
              className="rounded-xl overflow-hidden"
              style={{
                border: '1px solid ' + (semDestino ? '#FDE68A' : falhou ? '#FECACA' : '#E5E7EB'),
                background: '#fff',
              }}
            >
              {/* --------- linha do job --------- */}
              <div className="flex items-start gap-3 px-3 py-2.5">
                <button
                  type="button"
                  onClick={() => setAberto(expandido ? null : j.chave)}
                  className="mt-0.5 shrink-0"
                  aria-label={expandido ? 'Recolher' : 'Expandir'}
                >
                  <Settings2
                    className="h-4 w-4"
                    style={{ color: expandido ? '#1F7A4D' : '#9CA3AF' }}
                  />
                </button>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[12.5px] font-semibold text-gray-900">{j.titulo}</span>
                    <span
                      className="px-1.5 py-[1px] rounded text-[9.5px] font-semibold uppercase"
                      style={{ background: cor.bg, color: cor.fg }}
                    >
                      {j.categoria}
                    </span>
                    {j.critico && (
                      <span
                        className="px-1.5 py-[1px] rounded text-[9.5px] font-semibold"
                        style={{ background: '#FEF2F2', color: '#B91C1C' }}
                      >
                        crítico
                      </span>
                    )}
                    {!j.ativo && (
                      <span
                        className="px-1.5 py-[1px] rounded text-[9.5px] font-semibold"
                        style={{ background: '#F3F4F6', color: '#6B7280' }}
                      >
                        pausado
                      </span>
                    )}
                    {falhou && (
                      <span
                        className="px-1.5 py-[1px] rounded text-[9.5px] font-semibold"
                        style={{ background: '#FEE2E2', color: '#991B1B' }}
                      >
                        {j.falhas_seguidas} falha(s) seguida(s)
                      </span>
                    )}
                    {semDestino && (
                      <span
                        className="px-1.5 py-[1px] rounded text-[9.5px] font-semibold"
                        style={{ background: '#FEF3C7', color: '#92400E' }}
                      >
                        sem destino
                      </span>
                    )}
                  </div>
                  <div className="text-[10.5px] text-gray-500 mt-0.5 leading-snug">
                    {j.descricao}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1 text-[10px] text-gray-500">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      {j.intervalo_humano}
                      <code className="text-[9.5px] text-gray-400">{j.cron_efetivo}</code>
                      <span
                        className="px-1 rounded text-[9px]"
                        style={{
                          background: j.origem_intervalo === 'tela' ? '#EAF4EE' : '#F3F4F6',
                          color: j.origem_intervalo === 'tela' ? '#1F7A4D' : '#6B7280',
                        }}
                        title={
                          j.origem_intervalo === 'tela'
                            ? 'Intervalo alterado nesta tela'
                            : 'Intervalo definido no código (hook)'
                        }
                      >
                        {j.origem_intervalo}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Mail className="h-3 w-3" />
                      {destinosAtivos.filter((d) => d.canal === 'email').length}
                      <MessageCircle className="h-3 w-3 ml-1" />
                      {destinosAtivos.filter((d) => d.canal === 'whatsapp').length}
                    </span>
                    <span>
                      última: {dtBr(j.ultima_execucao)}
                      {j.ultimo_status ? ' · ' + j.ultimo_status : ''}
                    </span>
                    <span>{msHum(j.ultima_duracao_ms)}</span>
                    <code className="text-[9.5px] text-gray-400">{j.hook}</code>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void executarAgora(j.chave)}
                    disabled={salvando === j.chave}
                    className="h-7 px-2 rounded-lg flex items-center gap-1 text-[11px] font-medium text-white disabled:opacity-50"
                    style={{ background: '#1F7A4D' }}
                    title="Dispara o job agora (roda em background)"
                  >
                    <Play className="h-3 w-3" />
                    Executar
                  </button>
                  <button
                    type="button"
                    onClick={() => void salvarConfig(j.chave, { ativo: !j.ativo })}
                    disabled={salvando === j.chave}
                    className="h-7 px-2 rounded-lg flex items-center gap-1 text-[11px] disabled:opacity-50"
                    style={{ border: '1px solid #E5E7EB', background: '#fff', color: '#374151' }}
                    title={j.ativo ? 'Pausar o job' : 'Reativar o job'}
                  >
                    {j.ativo ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                    {j.ativo ? 'Pausar' : 'Ativar'}
                  </button>
                </div>
              </div>

              {avisos[j.chave] && (
                <div
                  className="px-3 py-1.5 text-[10.5px]"
                  style={{
                    background: avisos[j.chave].startsWith('Erro') ? '#FEF2F2' : '#EAF4EE',
                    color: avisos[j.chave].startsWith('Erro') ? '#B91C1C' : '#1F7A4D',
                  }}
                >
                  {avisos[j.chave]}
                </div>
              )}

              {/* --------- detalhe expandido --------- */}
              {expandido && (
                <div className="px-3 pb-3 pt-1" style={{ borderTop: '1px solid #F3F4F6' }}>
                  {/* intervalo */}
                  <div className="mt-2">
                    <div className="text-[10.5px] font-semibold text-gray-700 mb-1">Intervalo</div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        value={rascunho[j.chave] ?? j.cron_ativo ?? ''}
                        onChange={(e) => setRascunho((r) => ({ ...r, [j.chave]: e.target.value }))}
                        placeholder={j.padrao_cron}
                        className="h-7 px-2 rounded-lg border text-[11.5px] font-mono w-[180px]"
                        style={{ borderColor: '#E5E7EB' }}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const v = rascunho[j.chave] ?? j.cron_ativo ?? ''
                          void salvarConfig(j.chave, { cron_ativo: v })
                          setRascunho((r) => {
                            const c = { ...r }
                            delete c[j.chave]
                            return c
                          })
                        }}
                        disabled={salvando === j.chave}
                        className="h-7 px-2.5 rounded-lg text-[11px] font-semibold text-white disabled:opacity-50"
                        style={{ background: '#1F7A4D' }}
                      >
                        Salvar intervalo
                      </button>
                      {j.cron_ativo && (
                        <button
                          type="button"
                          onClick={() => void salvarConfig(j.chave, { cron_ativo: '' })}
                          className="h-7 px-2 rounded-lg text-[11px]"
                          style={{ border: '1px solid #E5E7EB', background: '#fff' }}
                        >
                          Voltar ao padrão
                        </button>
                      )}
                      <span className="text-[10px] text-gray-400">
                        padrão do código: <code>{j.padrao_cron}</code> · 5 campos (m h d m s) em UTC
                      </span>
                    </div>
                  </div>

                  {/* formato */}
                  <div className="mt-3">
                    <div className="text-[10.5px] font-semibold text-gray-700 mb-1">Formato</div>
                    <div className="flex items-center gap-1.5">
                      {(
                        [
                          ['email', 'E-mail'],
                          ['whatsapp', 'WhatsApp'],
                          ['ambos', 'Ambos'],
                          ['nenhum', 'Nenhum'],
                        ] as const
                      ).map(([v, r]) => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => void salvarConfig(j.chave, { formato: v })}
                          className="h-7 px-2.5 rounded-lg text-[11px]"
                          style={{
                            border: '1px solid ' + (j.formato === v ? '#1F7A4D' : '#E5E7EB'),
                            background: j.formato === v ? '#EAF4EE' : '#fff',
                            color: j.formato === v ? '#1F7A4D' : '#374151',
                            fontWeight: j.formato === v ? 600 : 400,
                          }}
                        >
                          {r}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* destinatários */}
                  <div className="mt-3">
                    <div className="text-[10.5px] font-semibold text-gray-700 mb-1">
                      Destinatários ({j.destinos.length})
                    </div>
                    {j.destinos.length === 0 && (
                      <div className="text-[10.5px] text-amber-700 mb-1.5">
                        Nenhum destinatário. Este job vai rodar e não avisar ninguém.
                      </div>
                    )}
                    <div className="flex flex-col gap-1 mb-1.5">
                      {j.destinos.map((d) => (
                        <div
                          key={d.id}
                          className="flex items-center gap-2 px-2 py-1 rounded-lg"
                          style={{ background: '#F9FAFB' }}
                        >
                          {d.canal === 'email' ? (
                            <Mail className="h-3 w-3 text-gray-400" />
                          ) : (
                            <MessageCircle className="h-3 w-3 text-gray-400" />
                          )}
                          <span className="text-[11px] text-gray-800">{d.nome || '—'}</span>
                          <span className="text-[10.5px] text-gray-500">
                            {d.canal === 'email' ? d.email : d.telefone}
                          </span>
                          <span
                            className="px-1 rounded text-[9px]"
                            style={{ background: '#EEF2FF', color: '#3730A3' }}
                          >
                            {d.papel}
                          </span>
                          {!d.ativo && <span className="text-[9.5px] text-gray-400">inativo</span>}
                          <button
                            type="button"
                            onClick={() => void removerDestino(j, d.id)}
                            className="ml-auto text-[10px] text-red-600 hover:underline"
                          >
                            remover
                          </button>
                        </div>
                      ))}
                    </div>
                    <FormDestino job={j} onAdicionar={adicionarDestino} />
                  </div>

                  {/* o que este alerta faz */}
                  <div
                    className="mt-3 rounded-lg px-2 py-1.5 text-[10px] text-gray-500"
                    style={{ background: '#F9FAFB' }}
                  >
                    <strong className="text-gray-700">Onde está definido:</strong>{' '}
                    <code>{j.hook}</code>. O intervalo padrão e a lógica vivem no código; o que você
                    muda aqui vira override e a coluna "origem" mostra qual está valendo.
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>

      {!carregando && visiveis.length === 0 && (
        <div className="py-10 text-center text-[12px] text-gray-400">
          Nenhum job para o filtro selecionado.
        </div>
      )}

      {/* ---------------- RODAPÉ COM AS PRÁTICAS ---------------- */}
      <div
        className="mt-5 rounded-xl px-3 py-2.5 text-[10.5px] text-gray-600"
        style={{ background: '#F9FAFB', border: '1px solid #E5E7EB' }}
      >
        <div className="font-semibold text-gray-800 mb-1">Boas práticas aplicadas aqui</div>
        <ul className="list-disc pl-4 space-y-0.5">
          <li>
            <strong>Todo alerta tem dono.</strong> Job de Alerta sem destinatário ativo aparece em
            âmbar no topo — silêncio não é saúde.
          </li>
          <li>
            <strong>Falha e ausência de dado são coisas diferentes.</strong> "Rodou sem achar nada"
            não é erro; "falhou ao enviar" é.
          </li>
          <li>
            <strong>"Executar agora" não espera o fim.</strong> O disparo volta na hora e o
            resultado real aparece em "última execução" — job longo não dá timeout falso.
          </li>
          <li>
            <strong>Falha repetida fica visível.</strong> A contagem de falhas seguidas é o sinal de
            que o alerta parou de funcionar.
          </li>
          <li>
            <strong>Canal por destino, não por mensagem.</strong> WhatsApp exige texto curto e sem
            tabela; e-mail aceita tabela. O mesmo alerta pode sair nos dois com formatos próprios.
          </li>
          <li>
            <strong>O intervalo efetivo é um só e diz de onde veio</strong> (código ou tela), para
            não procurar no hook um horário que foi mudado aqui.
          </li>
        </ul>
      </div>
    </div>
  )
}

/**
 * FORMULÁRIO DE DESTINO — componente separado só para manter o estado local
 * do formulário, sem poluir o estado da página.
 */
function FormDestino({
  job,
  onAdicionar,
}: {
  job: Job
  onAdicionar: (j: Job, d: Partial<Destino>) => Promise<void>
}) {
  const [canal, setCanal] = useState<'email' | 'whatsapp'>('email')
  const [nome, setNome] = useState('')
  const [email, setEmail] = useState('')
  const [telefone, setTelefone] = useState('')
  const [papel, setPapel] = useState('admin')
  const [enviando, setEnviando] = useState(false)

  const valido =
    canal === 'email' ? /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) : telefone.length >= 10

  return (
    <div className="flex flex-wrap items-end gap-1.5">
      <div>
        <div className="text-[9.5px] text-gray-500 mb-0.5">Canal</div>
        <select
          value={canal}
          onChange={(e) => setCanal(e.target.value as any)}
          className="h-7 px-1.5 rounded-lg border text-[11px]"
          style={{ borderColor: '#E5E7EB' }}
        >
          <option value="email">E-mail</option>
          <option value="whatsapp">WhatsApp</option>
        </select>
      </div>
      <div>
        <div className="text-[9.5px] text-gray-500 mb-0.5">Nome</div>
        <input
          value={nome}
          onChange={(e) => setNome(e.target.value)}
          placeholder="Ex.: Leonardo"
          className="h-7 px-2 rounded-lg border text-[11px] w-[130px]"
          style={{ borderColor: '#E5E7EB' }}
        />
      </div>
      <div>
        <div className="text-[9.5px] text-gray-500 mb-0.5">
          {canal === 'email' ? 'E-mail' : 'Telefone (E.164)'}
        </div>
        {canal === 'email' ? (
          <input
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="nome@empresa.com.br"
            className="h-7 px-2 rounded-lg border text-[11px] w-[200px]"
            style={{ borderColor: '#E5E7EB' }}
          />
        ) : (
          <input
            value={telefone}
            onChange={(e) => setTelefone(e.target.value)}
            placeholder="+5521999998888"
            className="h-7 px-2 rounded-lg border text-[11px] w-[160px]"
            style={{ borderColor: '#E5E7EB' }}
          />
        )}
      </div>
      <div>
        <div className="text-[9.5px] text-gray-500 mb-0.5">Papel</div>
        <select
          value={papel}
          onChange={(e) => setPapel(e.target.value)}
          className="h-7 px-1.5 rounded-lg border text-[11px]"
          style={{ borderColor: '#E5E7EB' }}
        >
          <option value="admin">admin</option>
          <option value="gestao">gestão</option>
          <option value="operacao">operação</option>
        </select>
      </div>
      <button
        type="button"
        disabled={!valido || enviando}
        onClick={async () => {
          setEnviando(true)
          try {
            await onAdicionar(job, { canal, nome, email, telefone, papel })
            setNome('')
            setEmail('')
            setTelefone('')
          } finally {
            setEnviando(false)
          }
        }}
        className="h-7 px-2.5 rounded-lg text-[11px] font-semibold text-white disabled:opacity-40"
        style={{ background: '#1F7A4D' }}
      >
        Incluir
      </button>
    </div>
  )
}
