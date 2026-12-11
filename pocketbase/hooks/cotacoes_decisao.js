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
    const souAprovador = String(cot.getString('aprovador_id') || '') === auth.id
    const souSolicitante = String(cot.getString('solicitante_id') || '') === auth.id

    if (acao === 'aprovar' || acao === 'reprovar') {
      // APROVAÇÃO ÚNICA: só o aprovador definido no cadastro (Admin não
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
      const aprov = String(cot.getString('aprovador_id') || '')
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
        const alvoId = souSolicitante
          ? String(cot.getString('aprovador_id') || '')
          : String(cot.getString('solicitante_id') || '')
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
    const ehParticipante =
      String(cot.getString('solicitante_id') || '') === auth.id ||
      String(cot.getString('aprovador_id') || '') === auth.id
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

    return e.json(200, {
      ok: true,
      solicitante: pessoa(cot.getString('solicitante_id')),
      aprovador: pessoa(cot.getString('aprovador_id')),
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
