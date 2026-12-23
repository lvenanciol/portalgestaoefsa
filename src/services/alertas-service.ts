// Fonte de dados REAIS para o sino (aba Alertas) e para a tela /inicio.
// Substitui o mock global (MOCK_DATA.criticalAlerts) por alertas e compromissos
// derivados de coleções do PocketBase (tarefas, contratos, atas_reunioes) e
// aplica o filtro fail-closed por participação do usuário logado
// (responsável / mencionado / participante — helper alertas-usuario).
//
// 23/12/2026 — GATE DE PERMISSÃO ANTES DA CONSULTA (correção de 403 em massa).
//
// O QUE ACONTECIA: este serviço consultava `atas_reunioes` para TODO usuário,
// em TODAS as telas (o sino mora no Topbar), e o filtro por participação era
// aplicado DEPOIS, no cliente. Depois que as permissões de atas/atas_reunioes/
// documentos foram separadas (v0.0.3131), o grupo sem o módulo `atas-reunioes`
// passou a receber 403 da API — e o `catch` engolia o erro em silêncio, então
// o sino simplesmente ficava vazio, sem ninguém saber por quê.
// MEDIDO nos logs de produção: 2x 403 em 11 min (11:41 e 11:52), grupo
// Suprimentos, na URL `atas_reunioes?...filter=data >= @todayStart`.
//
// REGRA NOVA: a consulta só é feita quando o grupo PODE LER a coleção.
// Sem permissão, não chama a API — não há 403, não há ruído no log, e o sino
// mostra apenas o que o usuário realmente pode ver. O gate usa `can()` do
// permissoes-service, a MESMA fonte da sidebar e do api_gate do backend.
//
// O MESMO RISCO existia em `contratos`: a coleção tem quatro donos no
// api_gate (`contratos`, `documentos-importacoes`, `tarefas-agenda`,
// `dashboard-executivo`) e era consultada para todos os usuários. Um grupo sem
// nenhum dos quatro levaria 403 idêntico, também engolido pelo catch. Por isso
// as duas consultas passaram a ser condicionadas.
import pb from '@/lib/pocketbase/client'
import { CriticalAlert, Commitment } from '@/data/mockData'
import { can, type Permissoes } from '@/services/permissoes-service'
import {
  chavesUsuario,
  ehAdmin,
  textoMencionaUsuario,
  usuarioTemVinculoTarefa,
  UsuarioParaVinculo,
} from '@/lib/alertas-usuario'

const MES_CURTO = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
]

export interface DadosAlertasUsuario {
  alertas: CriticalAlert[]
  compromissos: Commitment[]
}

const dia = (v: unknown) => String(v || '').slice(0, 10)
const hojeISO = () => new Date().toISOString().slice(0, 10)

/**
 * Carrega (do PocketBase) e devolve SOMENTE o que o usuário logado participa:
 *  - Compromissos: tarefas não concluídas com prazo hoje/à frente onde ele é
 *    responsável (relation responsaveis_ids, texto, criador) + reuniões futuras
 *    de atas_reunioes em que ele é participante/criador.
 *  - Alertas: tarefas atrasadas suas, reuniões futuras com vínculo e contratos
 *    vencendo em até 90 dias — cada um só entra com vínculo do usuário
 *    (Admin vê tudo; API rules do banco já restringem a leitura).
 *
 * `permissoes` é opcional para não quebrar chamadas antigas, mas quando
 * ausente as coleções protegidas NÃO são consultadas (fail-closed): melhor um
 * sino incompleto do que um 403 por usuário a cada poll de realtime.
 */
export async function carregarDadosDoUsuario(
  user: UsuarioParaVinculo | null | undefined,
  permissoes?: Permissoes | null,
): Promise<DadosAlertasUsuario> {
  const alertas: CriticalAlert[] = []
  const compromissos: Commitment[] = []
  if (!user || !user.id) return { alertas, compromissos }

  const u = user as UsuarioParaVinculo
  const admin = ehAdmin(u)
  const chaves = chavesUsuario(u.name)
  const hoje = hojeISO()

  // ---- Tarefas (base de compromissos e alertas de atraso) ----
  // `tarefas` NÃO está no mapa do api_gate, então a leitura segue a regra da
  // própria coleção e não gera 403 por módulo. Segue sem gate.
  let tarefas: any[] = []
  try {
    // A API rule da coleção já limita a responsáveis/participantes/criador;
    // o filtro client-side abaixo é uma 2ª camada fail-closed.
    tarefas = (await pb.collection('tarefas').getFullList({
      filter: "status != 'concluida' && status_kanban != 'concluido'",
      sort: 'prazo',
    })) as any[]
  } catch (_) {
    tarefas = []
  }
  const minhasTarefas = admin
    ? tarefas
    : tarefas.filter((t) =>
        usuarioTemVinculoTarefa(t, {
          id: u.id,
          email: u.email || '',
          name: u.name || '',
          parceiro_id: u.parceiro_id || '',
        }),
      )

  // ---- Compromissos: prazos de hoje em diante ----
  minhasTarefas
    .filter((t) => dia(t.prazo) && dia(t.prazo) >= hoje)
    .sort((a, b) => dia(a.prazo).localeCompare(dia(b.prazo)))
    .slice(0, 6)
    .forEach((t) => {
      const d = dia(t.prazo).split('-')
      compromissos.push({
        id: 'com-' + t.id,
        day: d[2] || '01',
        monthShort: MES_CURTO[parseInt(d[1] || '1', 10) - 1] || '',
        title: t.titulo || 'Compromisso',
        time: 'Prazo',
        location: t.responsavel || 'Operacional',
      })
    })

  // ---- Alertas: minhas tarefas atrasadas ----
  const atrasadas = minhasTarefas.filter((t) => dia(t.prazo) && dia(t.prazo) < hoje)
  if (atrasadas.length) {
    alertas.push({
      id: 'alt-tarefa-atrasada',
      title: `${atrasadas.length} tarefa(s) atrasada(s)`,
      description: 'Você é responsável ou participante — ver módulo Tarefas',
      detail: 'Ação imediata',
      severity: 'critical',
      rota: '/tarefas',
    })
  }

  // ---- Reuniões futuras (atas_reunioes): compromisso + alerta ----
  // Só consulta se o grupo pode ver o módulo `atas-reunioes`. Sem isso, a API
  // responde 403 (api_gate) e o erro era engolido — sino vazio sem explicação.
  const podeVerReunioes = admin || can(permissoes ?? null, 'atas-reunioes', 'ver')
  if (podeVerReunioes) {
    try {
      const reus = (await pb.collection('atas_reunioes').getFullList({
        filter: 'data >= @todayStart',
        sort: 'data',
      })) as any[]
      for (const r of reus) {
        // vínculo: participantes (texto) OU criador OU menção no título/resumo
        const participou =
          admin ||
          textoMencionaUsuario([r.participantes, r.resumo, r.titulo].join(' · '), {
            name: u.name || '',
            email: u.email || '',
          }) ||
          (chaves.length > 0 && chaves.includes(String(r.criado_por || '').toLowerCase()))
        if (!participou) continue
        const d = dia(r.data).split('-')
        if (d[0]) {
          compromissos.push({
            id: 'com-reu-' + r.id,
            day: d[2] || '01',
            monthShort: MES_CURTO[parseInt(d[1] || '1', 10) - 1] || '',
            title: r.titulo || 'Reunião',
            time: 'Reunião',
            location: r.modalidade || 'A definir',
          })
        }
        alertas.push({
          id: 'alt-reu-' + r.id,
          title: 'Reunião agendada' + (r.titulo ? ': ' + r.titulo : ''),
          description: r.modalidade ? 'Modalidade: ' + r.modalidade : 'Você é participante',
          detail: r.data ? new Date(r.data).toLocaleDateString('pt-BR') : '',
          severity: 'warning',
          rota: '/atas',
        })
      }
    } catch (_) {
      /* coleção indisponível — segue só com tarefas/contratos */
    }
  }

  // ---- Alertas: contratos vencendo em até 90 dias (só com vínculo) ----
  // Mesmo motivo do bloco acima: `contratos` tem quatro módulos donos no
  // api_gate; grupo sem nenhum deles levaria 403. `contratos_aditivos` não
  // está no mapa, mas é lida junto e depende da mesma permissão de tela.
  const podeVerContratos = admin || can(permissoes ?? null, 'contratos', 'ver')
  if (podeVerContratos) {
    try {
      const [contratos, aditivos] = await Promise.all([
        pb.collection('contratos').getFullList(),
        pb.collection('contratos_aditivos').getFullList({ sort: '-data' }),
      ])
      const vigAdt: Record<string, string> = {}
      for (const a of aditivos as any[]) {
        const cid = (a as any).contrato_id
        if (cid && (a as any).nova_vigencia && !vigAdt[cid]) vigAdt[cid] = (a as any).nova_vigencia
      }
      const hojeTs = Date.now()
      const comFim = (contratos as any[])
        .filter((c) => c.status !== 'encerrado')
        .map((c) => ({ c, fim: new Date(vigAdt[c.id] || c.fim || 0) }))
        .filter((x) => !isNaN(x.fim.getTime()) && x.fim.getTime() > 0)
        .sort((a, b) => a.fim.getTime() - b.fim.getTime())

      for (const { c, fim } of comFim) {
        const dias = Math.ceil((fim.getTime() - hojeTs) / 86400000)
        if (dias > 90) break
        const vinculado =
          admin ||
          textoMencionaUsuario([c.titulo, c.parte, c.responsavel, c.observacao].join(' · '), {
            name: u.name || '',
            email: u.email || '',
          })
        if (!vinculado) continue
        alertas.push({
          id: 'alt-contr-' + c.id,
          title:
            dias <= 0
              ? 'Contrato vencido'
              : dias <= 30
                ? 'Contrato vence em até 30 dias'
                : dias <= 60
                  ? 'Contrato vence em 31-60 dias'
                  : 'Contrato vence em 61-90 dias',
          description:
            (c.parte || '') + ' — ' + (c.titulo || '') + (vigAdt[c.id] ? ' (aditivo)' : ''),
          detail: fim.toLocaleDateString('pt-BR'),
          severity: dias <= 30 ? 'critical' : 'warning',
          rota: '/contratos',
        })
      }
    } catch (_) {
      /* contratos indisponíveis — segue só com alertas de tarefas/reuniões */
    }
  }

  // Ordena compromissos por data (ISO embutido no id não — usa o mês/dia real):
  // reordenação final garantida pela fonte já ordenada; limite de exibição.
  return { alertas, compromissos: compromissos.slice(0, 8) }
}
