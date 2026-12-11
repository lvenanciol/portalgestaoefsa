// ============================================================================
// DECISÃO DA COTAÇÃO — aprovar / reprovar / solicitar alteração / cancelar
// POST /backend/v1/cotacoes/decidir
// { cotacao_id, acao, justificativa, notificar_email }
//
// POR QUE NO SERVIDOR E NÃO NA TELA:
// aprovador é decisão de governança. Se a regra morasse no front, qualquer
// pessoa com "editar" aprovaria a própria cotação chamando a API por fora —
// exatamente o que a matriz de permissões existe para impedir. Aqui:
//
//   · APROVAR    → só o aprovador_id da cotação (ou Admin);
//   · DEVOLVER   → aprovador OU quem solicitou;
//   · REPROVAR   → aprovador (justificativa OBRIGATÓRIA);
//   · CANCELAR   → solicitante, aprovador ou Admin (justificativa obrigatória);
//   · transição fora da máquina de estados → 400 (nunca "corrige" na mão);
//   · toda decisão grava cotacoes_eventos com autor, data e justificativa —
//     a trilha é imutável por RLS (update/delete negados).
//
// O status muda AQUI, não por update direto da coleção: o front não tem como
// pular o portão.
//
// NOMES USADOS (dicionário do projeto, não inventar):
//   cotacoes.status = rascunho|aberta|em_analise|aguardando_aprovacao|
//                     aprovada|reprovada|devolvida|concluida|cancelada
//   cotacoes_eventos.tipo = aprovacao|reprovacao|solicitacao_alteracao|
//                           envio_aprovacao|cancelamento|proposta_selecionada
// ============================================================================

routerAdd(
  'POST',
  '/backend/v1/cotacoes/decidir',
  (e) => {
    const auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória.')

    const body = e.requestInfo().body || {}
    const cotacaoId = String(body.cotacao_id || '').trim()
    const acao = String(body.acao || '').trim()
    const justificativa = String(body.justificativa || '').trim()
    const querNotificarEmail = body.notificar_email !== false

    if (!cotacaoId) return e.badRequestError('Informe a cotação.')
    const ACOES = ['aprovar', 'reprovar', 'solicitar_alteracao', 'cancelar', 'enviar_aprovacao']
    if (ACOES.indexOf(acao) < 0) return e.badRequestError('Ação inválida: ' + acao)

    // TRANSIÇÕES — a MESMA tabela de `TRANSICOES` em cotacoes-service.ts.
    // Duplicada de propósito: o front decide o que MOSTRAR, o servidor decide
    // o que ACEITAR. Se divergirem, vale o servidor.
    const TRANSICOES = {
      rascunho: ['aberta', 'cancelada'],
      aberta: ['em_analise', 'cancelada'],
      em_analise: ['aguardando_aprovacao', 'cancelada'],
      aguardando_aprovacao: ['aprovada', 'reprovada', 'devolvida'],
      devolvida: ['em_analise', 'cancelada'],
      aprovada: ['concluida', 'cancelada'],
      reprovada: ['cancelada'],
      concluida: [],
      cancelada: [],
    }
    const DESTINO = {
      aprovar: 'aprovada',
      reprovar: 'reprovada',
      solicitar_alteracao: 'devolvida',
      cancelar: 'cancelada',
      enviar_aprovacao: 'aguardando_aprovacao',
    }
    const TIPO_EVENTO = {
      aprovar: 'aprovacao',
      reprovar: 'reprovacao',
      solicitar_alteracao: 'solicitacao_alteracao',
      cancelar: 'cancelamento',
      enviar_aprovacao: 'envio_aprovacao',
    }
    const ROTULO = {
      aprovar: 'Aprovada',
      reprovar: 'Reprovada',
      solicitar_alteracao: 'Devolvida para alteração',
      cancelar: 'Cancelada',
      enviar_aprovacao: 'Aguardando aprovação',
    }

    let cot = null
    try {
      cot = $app.findRecordById('cotacoes', cotacaoId)
    } catch (_) {
      return e.notFoundError('Cotação não encontrada.')
    }

    const statusAtual = String(cot.getString('status') || 'rascunho')
    const permitidas = TRANSICOES[statusAtual] || []
    const destino = DESTINO[acao]
    if (permitidas.indexOf(destino) < 0) {
      return e.badRequestError(
        'Não é possível ' +
          acao.replace('_', ' ') +
          ' uma cotação com status "' +
          statusAtual +
          '".',
      )
    }

    // justificativa obrigatória nos dois casos em que a decisão precisa de motivo
    if (
      (acao === 'reprovar' || acao === 'solicitar_alteracao' || acao === 'cancelar') &&
      !justificativa
    ) {
      return e.badRequestError('A justificativa é obrigatória para ' + acao.replace('_', ' ') + '.')
    }

    // ---- autorização por papel ----
    let isAdmin = false
    try {
      const gid = auth.getString('grupo_id')
      if (gid) {
        const g = $app.findRecordById('grupos_permissao', gid)
        isAdmin = String(g.getString('nome')).trim() === 'Admin'
      }
    } catch (_) {}
    // APROVADOR MÚLTIPLO (11/12/2026 — item f do dono): a cotação pode ter
    // MAIS DE UM aprovador; qualquer um deles decide. `aprovador_id`
    // (singular) continua valendo para as cotações anteriores, que a
    // migração 093 copiou para `aprovador_ids`.
    let aprovadores = []
    try {
      const raw = cot.get('aprovador_ids')
      if (Array.isArray(raw)) aprovadores = raw.map(String)
      else {
        const s = cot.getString('aprovador_ids')
        if (s) {
          const a = JSON.parse(s)
          if (Array.isArray(a)) aprovadores = a.map(String)
        }
      }
    } catch (_) {}
    const antigo = String(cot.getString('aprovador_id') || '')
    if (antigo && aprovadores.indexOf(antigo) < 0) aprovadores.push(antigo)

    const souAprovador = aprovadores.indexOf(auth.id) >= 0
    const souSolicitante = String(cot.getString('solicitante_id') || '') === auth.id

    if (acao === 'aprovar' || acao === 'reprovar') {
      // APROVAÇÃO ÚNICA: só um dos aprovadores definidos no cadastro (Admin não
      // substitui o aprovador para aprovar — a decisão é da alçada).
      if (!souAprovador) {
        throw new ForbiddenError('Só o aprovador definido na cotação pode aprovar ou reprovar.')
      }
    } else if (acao === 'solicitar_alteracao') {
      if (!souAprovador && !souSolicitante && !isAdmin) {
        throw new ForbiddenError('Só o aprovador ou o solicitante pode solicitar alteração.')
      }
    } else if (acao === 'cancelar') {
      if (!souSolicitante && !souAprovador && !isAdmin) {
        throw new ForbiddenError('Só o solicitante, o aprovador ou um administrador pode cancelar.')
      }
    } else if (acao === 'enviar_aprovacao') {
      if (!souSolicitante && !souAprovador && !isAdmin) {
        throw new ForbiddenError('Só o solicitante pode enviar a cotação para aprovação.')
      }
      const aprov = aprovadores.length > 0 ? aprovadores[0] : ''
      if (!aprov) {
        return e.badRequestError(
          'A cotação não tem aprovador definido. Edite a cotação e escolha o aprovador antes de enviar.',
        )
      }
    }

    // ---- grava a decisão ----
    const agora = new Date().toISOString()
    cot.set('status', destino)
    if (justificativa) cot.set('justificativa', justificativa)
    if (acao === 'aprovar' || acao === 'reprovar' || acao === 'solicitar_alteracao') {
      cot.set('decidido_em', agora)
      cot.set('decidido_por', auth.id)
    }
    $app.save(cot)

    // ---- trilha (imutável) ----
    const autorNome = auth.getString('name') || auth.getString('email')
    try {
      const colEv = $app.findCollectionByNameOrId('cotacoes_eventos')
      const ev = new Record(colEv)
      ev.set('cotacao_id', cotacaoId)
      ev.set('tipo', TIPO_EVENTO[acao])
      ev.set(
        'descricao',
        ROTULO[acao] + (justificativa ? ': ' + justificativa : '') + ' — por ' + autorNome,
      )
      ev.set('valor_novo', JSON.stringify({ de: statusAtual, para: destino, acao: acao }))
      ev.set('autor_id', auth.id)
      ev.set('autor_nome', autorNome)
      ev.set('autor_area', auth.getString('centro_resultado') || '')
      ev.set('origem', 'web')
      $app.save(ev)
    } catch (errEv) {
      console.log('[cotacoes/decidir] trilha falhou: ' + String(errEv).slice(0, 160))
    }

    // ---- notificação por e-mail (fila; o cron drena a cada minuto) ----
    // O sino NÃO é usado aqui: `notificacoes` é do módulo de tarefas.
    // WhatsApp NÃO é usado: o projeto não tem envio de mensagem implementado —
    // só a configuração da conta. Prometer WhatsApp na tela seria mentir.
    let emailPara = ''
    const emailAvisado = { enviado: false, para: '' }
    if (querNotificarEmail) {
      try {
        let dest = null
        // avisa o SOLICITANTE quando quem decide é outra pessoa
        let alvoId = String(cot.getString('solicitante_id') || '')
        if (souSolicitante) {
          // avisa os aprovadores que ainda não decidiram; se não houver, o primeiro
          alvoId = ''
          for (const a of aprovadores) {
            if (a && a !== auth.id) {
              alvoId = a
              break
            }
          }
        }
        if (alvoId && alvoId !== auth.id) dest = $app.findRecordById('users', alvoId)
        if (dest) {
          const para = String(dest.getString('email') || '').trim()
          if (para && para.indexOf('@') > 0) {
            emailPara = para
            const numero = String(cot.getString('numero') || '')
            const titulo = String(cot.getString('titulo') || '')
            const assunto = 'Cotação ' + numero + ' — ' + ROTULO[acao]
            const texto =
              'Cotação: ' +
              numero +
              ' — ' +
              titulo +
              '\nDecisão: ' +
              ROTULO[acao] +
              '\nPor: ' +
              autorNome +
              (justificativa ? '\nJustificativa: ' + justificativa : '') +
              '\n\nAbrir: https://portal-de-gestao-executivo-b4d94.goskip.app/cotacoes/' +
              cotacaoId
            const html =
              '<div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;margin:0 auto;">' +
              '<div style="background:#1B5E20;color:#fff;padding:16px 20px;border-radius:8px 8px 0 0;">' +
              '<strong style="font-size:15px;">Cotação ' +
              numero +
              '</strong></div>' +
              '<div style="padding:20px;border:1px solid #e5e7eb;border-top:0;border-radius:0 0 8px 8px;">' +
              '<p style="margin:0 0 10px;font-size:15px;color:#111827;"><strong>' +
              ROTULO[acao] +
              '</strong></p>' +
              '<p style="margin:0 0 6px;font-size:13px;color:#374151;">' +
              titulo +
              '</p>' +
              '<p style="margin:0 0 6px;font-size:12px;color:#6B7280;">Por ' +
              autorNome +
              '</p>' +
              (justificativa
                ? '<p style="margin:12px 0 0;padding:10px;background:#F9FAFB;border-left:3px solid #1B5E20;font-size:12px;color:#374151;">' +
                  justificativa +
                  '</p>'
                : '') +
              '<p style="margin:18px 0 0;"><a href="https://portal-de-gestao-executivo-b4d94.goskip.app/cotacoes/' +
              cotacaoId +
              '" style="display:inline-block;background:#1B5E20;color:#fff;text-decoration:none;padding:10px 18px;border-radius:999px;font-size:12px;font-weight:700;">Abrir a cotação</a></p>' +
              '</div></div>'
            const colF = $app.findCollectionByNameOrId('emails_fila')
            const recF = new Record(colF)
            recF.set('para', para)
            recF.set('assunto', assunto.slice(0, 190))
            recF.set('corpo_texto', texto.slice(0, 40000))
            recF.set('corpo_html', html.slice(0, 200000))
            recF.set('status', 'pendente')
            recF.set('modelo', 'cotacao_decisao')
            recF.set('tentativas', 0)
            $app.save(recF)
            emailAvisado.enviado = true
            emailAvisado.para = para
          }
        }
      } catch (errM) {
        // falha de e-mail NUNCA derruba a decisão já gravada
        console.log('[cotacoes/decidir] e-mail não enfileirado: ' + String(errM).slice(0, 160))
      }
    }

    return e.json(200, {
      ok: true,
      status: destino,
      acao: acao,
      email: emailAvisado,
      whatsapp: {
        enviado: false,
        motivo: 'Canal não implementado neste projeto — só a configuração da conta existe.',
      },
    })
  },
  $apis.requireAuth(),
)

// ============================================================================
// PARTICIPANTES DA COTAÇÃO — nomes resolvidos no SERVIDOR
// GET /backend/v1/cotacoes/participantes?cotacao_id=...
//
// POR QUE EXISTE (defeito medido na Fase 4):
// `users.listRule` é `id = @request.auth.id`. O `expand` do PocketBase respeita
// a regra da coleção expandida, então expandir `aprovador_id` ou
// `decidido_por` de OUTRA pessoa VOLTA VAZIO, sem erro nenhum. Na tela isso
// aparecia como "por — em 10/12" e "Aprovador: não definido" — parecia dado
// faltando, era RLS.
//
// A correção certa NÃO é abrir a coleção de usuários: é este endpoint, que
// devolve só nome/e-mail das três pessoas ligadas a UMA cotação que o
// chamador já pode ler.
// ============================================================================
routerAdd(
  'GET',
  '/backend/v1/cotacoes/participantes',
  (e) => {
    const auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória.')

    const cotacaoId = String(e.requestInfo().query.cotacao_id || '').trim()
    if (!cotacaoId) return e.badRequestError('Informe a cotação.')

    let cot = null
    try {
      cot = $app.findRecordById('cotacoes', cotacaoId)
    } catch (_) {
      return e.notFoundError('Cotação não encontrada.')
    }

    // quem pode ver a cotação pode ver os nomes das pessoas dela
    let podeVer = false
    let isAdmin = false
    try {
      const gid = auth.getString('grupo_id')
      if (gid) {
        const g = $app.findRecordById('grupos_permissao', gid)
        isAdmin = String(g.getString('nome')).trim() === 'Admin'
        if (!isAdmin) {
          const raw = g.getString('permissoes')
          const p = raw ? JSON.parse(raw) : null
          const b = p && p['botoes']
          podeVer = !!(b && b['cotacoes']) || !!(p && p['cotacoes'] && p['cotacoes']['ver'])
        }
      }
    } catch (_) {}
    // PARTICIPANTE inclui qualquer um dos aprovadores (lista) — 11/12/2026
    let ehAprovador = String(cot.getString('aprovador_id') || '') === auth.id
    if (!ehAprovador) {
      try {
        const raw = cot.get('aprovador_ids')
        let ids = []
        if (Array.isArray(raw)) ids = raw.map(String)
        else {
          const s = cot.getString('aprovador_ids')
          if (s) {
            const a = JSON.parse(s)
            if (Array.isArray(a)) ids = a.map(String)
          }
        }
        ehAprovador = ids.indexOf(auth.id) >= 0
      } catch (_) {}
    }
    const ehParticipante = String(cot.getString('solicitante_id') || '') === auth.id || ehAprovador
    if (!isAdmin && !podeVer && !ehParticipante) {
      throw new ForbiddenError('Sem acesso a esta cotação.')
    }

    function pessoa(id) {
      const v = String(id || '')
      if (!v) return null
      try {
        const u = $app.findRecordById('users', v)
        return {
          id: u.id,
          nome: u.getString('name') || u.getString('email'),
          email: u.getString('email'),
          cargo: u.getString('cargo') || '',
        }
      } catch (_) {
        return null
      }
    }

    // APROVADORES MÚLTIPLOS (11/12/2026 — item f do dono): devolve a lista
    // resolvida no servidor, porque `expand` de users respeita
    // `users.listRule` (id = auth.id) e voltaria vazio para outra pessoa.
    const aprovadores = []
    try {
      let ids = []
      try {
        const raw = cot.get('aprovador_ids')
        if (Array.isArray(raw)) ids = raw.map(String)
        else {
          const s = cot.getString('aprovador_ids')
          if (s) {
            const a = JSON.parse(s)
            if (Array.isArray(a)) ids = a.map(String)
          }
        }
      } catch (_) {}
      const antigo = String(cot.getString('aprovador_id') || '')
      if (antigo && ids.indexOf(antigo) < 0) ids.push(antigo)
      for (const id of ids) {
        const p = pessoa(id)
        if (p) aprovadores.push(p)
      }
    } catch (_) {}

    return e.json(200, {
      ok: true,
      solicitante: pessoa(cot.getString('solicitante_id')),
      aprovador: aprovadores.length ? aprovadores[0] : pessoa(cot.getString('aprovador_id')),
      aprovadores: aprovadores,
      decidido_por: pessoa(cot.getString('decidido_por')),
    })
  },
  $apis.requireAuth(),
)

// ============================================================================
// REENVIAR CONVITE AO FORNECEDOR — grava trilha e data de envio
// POST /backend/v1/cotacoes/reenviar-convite  { cotacao_id, convite_id }
//
// Existe no servidor para que o reenvio TAMBÉM deixe rastro: antes a tela
// atualizava o registro direto e a trilha não sabia que houve reenvio.
// ============================================================================
routerAdd(
  'POST',
  '/backend/v1/cotacoes/reenviar-convite',
  (e) => {
    const auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória.')
    const body = e.requestInfo().body || {}
    const cotacaoId = String(body.cotacao_id || '').trim()
    const conviteId = String(body.convite_id || '').trim()
    if (!cotacaoId || !conviteId) return e.badRequestError('Informe a cotação e o convite.')

    let conv = null
    try {
      conv = $app.findRecordById('cotacoes_fornecedores', conviteId)
    } catch (_) {
      return e.notFoundError('Convite não encontrado.')
    }
    if (String(conv.getString('cotacao_id') || '') !== cotacaoId) {
      return e.badRequestError('O convite não pertence a esta cotação.')
    }

    conv.set('status_convite', 'enviado')
    conv.set('enviado_em', new Date().toISOString())
    $app.save(conv)

    let nomeForn = 'fornecedor'
    try {
      const p = $app.findRecordById('parceiros', String(conv.getString('parceiro_id') || ''))
      nomeForn = String(p.getString('nome') || 'fornecedor')
    } catch (_) {}

    try {
      const colEv = $app.findCollectionByNameOrId('cotacoes_eventos')
      const ev = new Record(colEv)
      ev.set('cotacao_id', cotacaoId)
      ev.set('tipo', 'convite')
      ev.set('descricao', 'Convite reenviado para ' + nomeForn)
      ev.set('autor_id', auth.id)
      ev.set('autor_nome', auth.getString('name') || auth.getString('email'))
      ev.set('origem', 'web')
      $app.save(ev)
    } catch (_) {}

    return e.json(200, { ok: true, fornecedor: nomeForn })
  },
  $apis.requireAuth(),
)

// ============================================================================
// COTAÇÕES — PESSOAS, VÍNCULOS FILTRADOS E CENTROS DE RESULTADO (11/12/2026)
// ============================================================================
//
// PEDIDO DO DONO (TAREFA COTAÇÃO):
//   a) o campo "centro de resultado" busca a lista no Sankhya Casafruti;
//   d) só listar projetos/tarefas/atas cujos envolvidos sejam parte da cotação;
//   f) o aprovador lista todos os parceiros/contatos responsáveis, com
//      multisseleção.
//
// POR QUE ESTAS ROTAS EXISTEM (e não uma consulta direta da tela):
//   · `users.listRule` é `id = @request.auth.id` — a tela NÃO consegue listar
//     as pessoas do portal nem expandir o nome de outra pessoa. Sem este
//     endpoint o seletor viria vazio (defeito já medido na Fase 4).
//   · os centros de resultado vêm de OUTRO banco Sankhya (Casafruti), cuja
//     credencial mora em `integracoes_config` e só o servidor lê.
//
// REGRA DO JSVM: nenhuma declaração no topo — os callbacks rodam em pools de
// VM separados. Todo auxiliar é declarado DENTRO de cada callback.
// ============================================================================

// ---------------------------------------------------------------------------
// PESSOAS — usuários do portal + parceiros/contatos
// GET /backend/v1/cotacoes/pessoas
// ---------------------------------------------------------------------------
routerAdd(
  'GET',
  '/backend/v1/cotacoes/pessoas',
  (e) => {
    const auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória.')

    function limparTag(s) {
      return String(s || '')
        .replace(/^\[[^\]]+\]\s*/, '')
        .trim()
    }

    const usuarios = []
    try {
      const rows = $app.findRecordsByFilter('users', "id != ''", 'name', 500, 0)
      for (const u of rows) {
        const nome = u.getString('name') || u.getString('email')
        if (!nome) continue
        usuarios.push({
          id: u.id,
          nome: nome,
          nome_limpo: limparTag(nome),
          email: u.getString('email'),
          cargo: u.getString('cargo'),
          parceiro_id: String(u.getString('parceiro_id') || ''),
          ativo: u.getBool('ativo'),
        })
      }
    } catch (err) {
      console.log('[cotacoes/pessoas] users: ' + String(err).slice(0, 140))
    }

    const parceiros = []
    try {
      const rows = $app.findRecordsByFilter(
        'parceiros',
        'ativo = true && tipo != "Fornecedor"',
        'nome',
        800,
        0,
      )
      for (const p of rows) {
        parceiros.push({
          id: p.id,
          nome: p.getString('nome'),
          nome_limpo: limparTag(p.getString('nome')),
          tipo: p.getString('tipo'),
          empresa: p.getString('empresa'),
          cargo: p.getString('cargo'),
          email: p.getString('email'),
        })
      }
    } catch (err) {
      console.log('[cotacoes/pessoas] parceiros: ' + String(err).slice(0, 140))
    }

    // mapa parceiro -> usuários do portal (é o que permite aprovar de fato)
    const usuariosPorParceiro = {}
    for (const u of usuarios) {
      if (!u.parceiro_id) continue
      if (!usuariosPorParceiro[u.parceiro_id]) usuariosPorParceiro[u.parceiro_id] = []
      usuariosPorParceiro[u.parceiro_id].push({ id: u.id, nome: u.nome, email: u.email })
    }

    return e.json(200, {
      ok: true,
      usuarios: usuarios,
      parceiros: parceiros,
      usuarios_por_parceiro: usuariosPorParceiro,
    })
  },
  $apis.requireAuth(),
)

// ---------------------------------------------------------------------------
// VÍNCULOS FILTRADOS PELAS PESSOAS ENVOLVIDAS
// GET /backend/v1/cotacoes/vinculos?pessoas=<ids>&responsavel=<texto>
//
// REGRA (item d do dono): só listar projeto/tarefa/ata cujos envolvidos sejam
// parte da cotação. A régua é a mesma de `tarefas`:
//   · tarefa  → parceiros (JSON) ∩ pessoas  OU  nome do responsável
//   · projeto → nome do responsável
//   · ata     → participantes (texto) contém um dos nomes
// Sem ninguém escolhido não há como filtrar: devolve a lista completa com
// `filtrado: false`, para a tela avisar em vez de sumir com tudo.
// ---------------------------------------------------------------------------
routerAdd(
  'GET',
  '/backend/v1/cotacoes/vinculos',
  (e) => {
    const auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória.')

    const q = e.requestInfo().query || {}
    const idsPessoas = String(q.pessoas || '')
      .split(',')
      .map((x) => String(x).trim())
      .filter(Boolean)
    const responsavelTxt = String(q.responsavel || '').trim()

    function norm(s) {
      return String(s || '')
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
    }
    function limparTag(s) {
      return String(s || '')
        .replace(/^\[[^\]]+\]\s*/, '')
        .trim()
    }
    function parseIds(raw) {
      if (!raw) return []
      try {
        const p = typeof raw === 'string' ? JSON.parse(raw) : raw
        if (Array.isArray(p)) return p.map((x) => String(x).trim()).filter(Boolean)
      } catch (_) {}
      return []
    }

    const nomes = {}
    for (const id of idsPessoas) {
      let achou = false
      try {
        const p = $app.findRecordById('parceiros', id)
        const n = limparTag(p.getString('nome'))
        if (n) nomes[norm(n)] = 1
        achou = true
      } catch (_) {}
      if (!achou) {
        try {
          const u = $app.findRecordById('users', id)
          const n = limparTag(u.getString('name'))
          if (n) nomes[norm(n)] = 1
        } catch (_) {}
      }
    }
    const nomeResp = norm(limparTag(responsavelTxt))
    if (nomeResp) nomes[nomeResp] = 1

    const filtrado = Object.keys(nomes).length > 0
    const idSet = {}
    for (const id of idsPessoas) idSet[id] = 1

    function casaNome(valor) {
      const n = norm(limparTag(valor))
      if (!n) return false
      if (nomes[n]) return true
      for (const k of Object.keys(nomes)) {
        if (k.length >= 3 && (n.indexOf(k) >= 0 || k.indexOf(n) >= 0)) return true
      }
      return false
    }

    const projetos = []
    try {
      const rows = $app.findRecordsByFilter('projetos', 'status != "concluido"', '-created', 400, 0)
      for (const p of rows) {
        if (filtrado && !casaNome(p.getString('responsavel'))) continue
        projetos.push({
          id: p.id,
          nome: p.getString('nome'),
          empresa: p.getString('empresa'),
          responsavel: p.getString('responsavel'),
        })
      }
    } catch (err) {
      console.log('[cotacoes/vinculos] projetos: ' + String(err).slice(0, 140))
    }

    const tarefas = []
    try {
      const rows = $app.findRecordsByFilter(
        'tarefas',
        'status_kanban != "concluido"',
        '-created',
        600,
        0,
      )
      for (const t of rows) {
        if (filtrado) {
          let ok = false
          for (const pid of parseIds(t.getString('parceiros'))) {
            if (idSet[pid]) {
              ok = true
              break
            }
          }
          if (!ok) ok = casaNome(t.getString('responsavel'))
          if (!ok) continue
        }
        tarefas.push({
          id: t.id,
          titulo: t.getString('titulo'),
          empresa: t.getString('empresa'),
          responsavel: t.getString('responsavel'),
        })
      }
    } catch (err) {
      console.log('[cotacoes/vinculos] tarefas: ' + String(err).slice(0, 140))
    }

    const atas = []
    try {
      const rows = $app.findRecordsByFilter('atas_reunioes', "id != ''", '-data', 400, 0)
      for (const a of rows) {
        if (filtrado) {
          const part = a.getString('participantes')
          const listaPart = String(part || '')
            .split(/[;,]/)
            .map((x) => x.trim())
            .filter(Boolean)
          let ok = false
          for (const nome of listaPart) {
            if (casaNome(nome)) {
              ok = true
              break
            }
          }
          if (!ok && !casaNome(part)) continue
        }
        atas.push({
          id: a.id,
          titulo: a.getString('titulo'),
          data: a.getString('data'),
          empresa: a.getString('empresa'),
          participantes: a.getString('participantes'),
        })
      }
    } catch (err) {
      console.log('[cotacoes/vinculos] atas: ' + String(err).slice(0, 140))
    }

    return e.json(200, {
      ok: true,
      filtrado: filtrado,
      pessoas: Object.keys(nomes),
      projetos: projetos,
      tarefas: tarefas,
      atas: atas,
    })
  },
  $apis.requireAuth(),
)

// ---------------------------------------------------------------------------
// CENTROS DE RESULTADO — SANKHYA CASAFRUTI (TSICUS)
// GET /backend/v1/cotacoes/centros-resultado?busca=
//
// FONTE: TSICUS do banco da CASAFRUTI (CODCENCUS / DESCRCENCUS / ATIVO).
// Só os ativos entram (ATIVO = 'S'), com o código na frente — é o que amarra
// a despesa ao centro certo. Cache 24 h em `sankhya_cache`
// (chave centros_resultado_casafruti_v1); a coleção só aceita escrita pelo
// servidor, por isso a gravação é via $app.
// ---------------------------------------------------------------------------
routerAdd(
  'GET',
  '/backend/v1/cotacoes/centros-resultado',
  (e) => {
    const auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória.')

    const q = e.requestInfo().query || {}
    const busca = String(q.busca || '')
      .trim()
      .toLowerCase()

    let itens = []
    let fonte = 'cache'

    try {
      const rec = $app.findFirstRecordByFilter(
        'sankhya_cache',
        "chave = 'centros_resultado_casafruti_v1'",
      )
      if (rec) {
        const gerado = new Date(rec.getString('gerado_em').replace(' ', 'T') + 'Z').getTime()
        if (Date.now() - gerado < 24 * 3600 * 1000) {
          const txt = rec.getString('payload')
          if (txt) itens = JSON.parse(txt)
        }
      }
    } catch (_) {
      itens = []
    }

    if (!itens || itens.length === 0) {
      let cred = null
      try {
        const cfg = $app.findFirstRecordByFilter(
          'integracoes_config',
          "integracao = 'sankhya_casafruti'",
        )
        if (cfg) {
          let cc = {}
          try {
            const s = cfg.getString('config')
            if (s) cc = JSON.parse(s)
          } catch (_) {}
          const limpo = function (v) {
            const t = String(v || '').trim()
            return t && t.indexOf('•') === -1 ? t : ''
          }
          cred = {
            x_token: limpo(cc.x_token) || limpo(cc.token),
            user: String(cc.user || '').trim(),
            password: limpo(cc.password),
          }
        }
      } catch (_) {}
      if (!cred || !cred.x_token) {
        return e.json(200, { ok: false, erro: 'Sankhya Casafruti não configurado.', itens: [] })
      }

      const edgeUrl = String($secrets.get('PGE_EDGE_URL') || '')
      const edgeSecret = String($secrets.get('PGE_PROXY_SECRET') || '')
      if (!edgeUrl || !edgeSecret) {
        return e.json(200, { ok: false, erro: 'Proxy não configurado.', itens: [] })
      }

      const rodarSql = function (sql) {
        try {
          const res = $http.send({
            url: edgeUrl,
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': edgeSecret },
            body: JSON.stringify({
              op: 'dbExplorer',
              empresa: 'casafruti',
              credenciais: cred,
              payload: {
                requestBody: {
                  serviceName: 'DbExplorerSP.executeQuery',
                  requestBody: { sql: sql },
                },
              },
            }),
            timeout: 60,
          })
          if (res.statusCode !== 200) return { erro: 'edge ' + res.statusCode }
          const d = res.json || {}
          const rb = (d.data && d.data.responseBody) || {}
          if (rb.rows === undefined) return { erro: (d.data && d.data.statusMessage) || 'sem rows' }
          return { rows: rb.rows || [] }
        } catch (err) {
          return { erro: String(err).slice(0, 160) }
        }
      }

      const r = rodarSql(
        'SELECT CODCENCUS, DESCRCENCUS FROM TSICUS ' +
          "WHERE NVL(ATIVO,'S') = 'S' ORDER BY DESCRCENCUS",
      )
      if (r.erro) {
        return e.json(200, { ok: false, erro: 'TSICUS: ' + r.erro, itens: [] })
      }
      itens = []
      for (const row of r.rows) {
        itens.push({
          codigo: String(row[0] === null || row[0] === undefined ? '' : row[0]),
          descricao: String(row[1] === null || row[1] === undefined ? '' : row[1]),
        })
      }
      fonte = 'sankhya'

      try {
        let rec = null
        try {
          rec = $app.findFirstRecordByFilter(
            'sankhya_cache',
            "chave = 'centros_resultado_casafruti_v1'",
          )
        } catch (_) {}
        if (!rec) {
          const col = $app.findCollectionByNameOrId('sankhya_cache')
          rec = new Record(col)
          rec.set('chave', 'centros_resultado_casafruti_v1')
        }
        rec.set('payload', JSON.stringify(itens))
        rec.set('gerado_em', new DateTime().string())
        rec.set('status', 'ok')
        $app.save(rec)
      } catch (err) {
        console.log('[cotacoes/centros] cache: ' + String(err).slice(0, 140))
      }
    }

    let out = itens
    if (busca) {
      out = itens.filter(function (i) {
        return (
          String(i.descricao).toLowerCase().indexOf(busca) >= 0 ||
          String(i.codigo).toLowerCase().indexOf(busca) >= 0
        )
      })
    }

    return e.json(200, { ok: true, fonte: fonte, total: out.length, itens: out })
  },
  $apis.requireAuth(),
)
