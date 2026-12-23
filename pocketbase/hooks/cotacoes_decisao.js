// ============================================================================
// COTAÇÕES — rotas do servidor
// ============================================================================
//
//   POST /cotacoes/decidir            — aprovar / reprovar / devolver / cancelar
//   GET  /cotacoes/participantes      — nomes resolvidos no servidor
//   POST /cotacoes/reenviar-convite   — convite + trilha
//   GET  /cotacoes/pessoas            — usuários + parceiros/contatos
//   GET  /cotacoes/vinculos           — projeto/tarefa/ata FILTRADOS por pessoa
//   GET  /cotacoes/centros-resultado  — TSICUS do banco da empresa
//   POST /cotacoes/prazo-agora        — dispara o alerta de prazo na hora (teste)
//
// E no fim do arquivo: AUDITORIA DE COTAÇÕES (criação, alteração e exclusão).
//
// ==================== REGRA DO DONO (11/12/2026) ============================
// "Usuário [CEO] Leonardo está visualizando indevidamente tarefas, projetos e
//  atas & reuniões na caixa 'vínculos' sem ser parte deles."
//
// O defeito estava em /cotacoes/vinculos: sem ninguém escolhido, `filtrado`
// era false e a rota devolvia TUDO (3 projetos, 72 tarefas, 6 atas).
// CORREÇÃO: sem participante escolhido NÃO SE LISTA NADA.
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

    /**
     * TRANSICOES — corrigido em 22/12/2026 (item b do dono).
     * =====================================================
     * O DONO: "botão 'enviar para aprovação' não permite aprovar", com print
     * do modal mostrando SÓ "Cancelar cotação".
     *
     * CAUSA RAIZ: a cotação estava em `aberta`, e `aberta` só permitia
     * `em_analise` e `cancelada`.
     *   · `em_analise` NÃO tem ação nenhuma que leve até ele (nenhuma rota
     *     grava esse status) — então `aberta` era um BECO SEM SAÍDA;
     *   · `aprovada` também não estava permitido, logo o modal só oferecia
     *     Cancelar, exatamente como o print mostrou.
     *
     * O fluxo real do dono é curto: abrir → enviar para aprovação → decidir.
     * `em_analise` fica como estado opcional (ninguém precisa passar por ele).
     */
    /* v2 — 22/12/2026: aberta decide direto (ver comentário acima) */
    const TRANSICOES = {
      rascunho: ['aberta', 'cancelada'],
      /* de `aberta` dá para enviar (aguardando_aprovacao) e para decidir direto */
      aberta: [
        'em_analise',
        'aguardando_aprovacao',
        'aprovada',
        'reprovada',
        'devolvida',
        'cancelada',
      ],
      em_analise: ['aguardando_aprovacao', 'aprovada', 'reprovada', 'devolvida', 'cancelada'],
      aguardando_aprovacao: ['aprovada', 'reprovada', 'devolvida'],
      devolvida: ['em_analise', 'aguardando_aprovacao', 'cancelada'],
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

    if (
      (acao === 'reprovar' || acao === 'solicitar_alteracao' || acao === 'cancelar') &&
      !justificativa
    ) {
      return e.badRequestError('A justificativa é obrigatória para ' + acao.replace('_', ' ') + '.')
    }

    let isAdmin = false
    try {
      const gid = auth.getString('grupo_id')
      if (gid) {
        const g = $app.findRecordById('grupos_permissao', gid)
        isAdmin = String(g.getString('nome')).trim() === 'Admin'
      }
    } catch (_) {}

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

    /**
     * APROVAR/REPROVAR — admin também decide (22/12/2026).
     * =====================================================
     * A tela já mostrava o botão para o admin (`podeAcao('editar')`), mas o
     * servidor só aceitava o aprovador nominal — o clique dava 403. Alinhar
     * os dois é obrigatório: permissão de tela sem permissão de servidor é
     * botão que mente.
     */
    if (acao === 'aprovar' || acao === 'reprovar') {
      if (!souAprovador && !isAdmin) {
        throw new ForbiddenError(
          'Só os aprovadores definidos na cotação (ou um administrador) podem aprovar ou reprovar.',
        )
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
      if (aprovadores.length === 0) {
        return e.badRequestError(
          'A cotação não tem aprovador definido. Edite a cotação e escolha o aprovador antes de enviar.',
        )
      }
    }

    const agora = new Date().toISOString()
    cot.set('status', destino)
    if (justificativa) cot.set('justificativa', justificativa)
    if (acao === 'aprovar' || acao === 'reprovar' || acao === 'solicitar_alteracao') {
      cot.set('decidido_em', agora)
      cot.set('decidido_por', auth.id)
    }
    $app.save(cot)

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

    const emailAvisado = { enviado: false, para: '' }
    /** verdadeiro quando a notificação de sino foi gravada — item h */
    let sinoAvisado = false
    if (querNotificarEmail) {
      try {
        /**
         * QUEM RECEBE — 22/12/2026 (item d/h).
         * O envio para aprovação TEM de avisar o APROVADOR, não o
         * solicitante: é ele quem tem de decidir. Antes a lógica pegava o
         * solicitante e, quando o próprio solicitante enviava, escolhia o
         * primeiro aprovador — funcionava por acidente quando havia um
         * aprovador, mas não avisava ninguém no caso comum.
         */
        let dest = null
        if (acao === 'enviar_aprovacao') {
          for (const a of aprovadores) {
            if (a && a !== auth.id) {
              try {
                dest = $app.findRecordById('users', a)
                if (dest) break
              } catch (_) {}
            }
          }
        }
        let alvoId = String(cot.getString('solicitante_id') || '')
        if (!dest && souSolicitante) {
          alvoId = ''
          for (const a of aprovadores) {
            if (a && a !== auth.id) {
              alvoId = a
              break
            }
          }
        }
        if (!dest && alvoId && alvoId !== auth.id) dest = $app.findRecordById('users', alvoId)
        if (dest) {
          /**
           * numero/titulo ficam NESTE escopo (if (dest)), nao dentro do
           * if (para && ...): o bloco do SINO abaixo usa as duas variaveis e
           * vivia fora do escopo onde eram declaradas, o que dava
           * "ReferenceError: numero is not defined" e impedia o sino de
           * gravar. Correcao 22/12/2026.
           */
          const numero = String(cot.getString('numero') || '')
          const titulo = String(cot.getString('titulo') || '')
          const para = String(dest.getString('email') || '').trim()
          if (para && para.indexOf('@') > 0) {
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
            const colF = $app.findCollectionByNameOrId('emails_fila')
            const recF = new Record(colF)
            recF.set('para', para)
            recF.set('assunto', assunto.slice(0, 190))
            recF.set('corpo_texto', texto.slice(0, 40000))
            recF.set('status', 'pendente')
            recF.set('modelo', 'cotacao_decisao')
            recF.set('tentativas', 0)
            $app.save(recF)
            emailAvisado.enviado = true
            emailAvisado.para = para
          }

          /**
           * SINO DA DECISÃO — item h do dono, 22/12/2026 (PENDENCIA 3).
           * ========================================================
           * O DONO: "resolver sino não grava: notificacoes com 0 registros".
           *
           * CAUSA RAIZ MEDIDA: esta rota enfileirava o E-MAIL e nunca criava
           * a notificação de sino. O único lugar que gravava em
           * `notificacoes` para cotação era o aviso de PRAZO, e mesmo esse
           * depende do cron e de a cotação já ter sido avisada antes — por
           * isso a coleção seguia com 0 registros.
           *
           * Agora cada decisão grava o sino de quem recebeu o e-mail, com a
           * rota da cotação para o clique abrir o documento certo.
           */
          try {
            if (!dest.getBool('notificacoes_desativadas')) {
              const colN = $app.findCollectionByNameOrId('notificacoes')
              const n = new Record(colN)
              n.set('usuario_id', dest.id)
              n.set('usuario_email', para)
              n.set('titulo', ('Cotação ' + numero + ' — ' + ROTULO[acao]).slice(0, 190))
              n.set(
                'mensagem',
                (
                  titulo +
                  '\nDecisão: ' +
                  ROTULO[acao] +
                  '\nPor: ' +
                  autorNome +
                  (justificativa ? '\nJustificativa: ' + justificativa : '')
                ).slice(0, 900),
              )
              n.set('tipo', 'cotacao_decisao')
              n.set('rota', '/cotacoes/' + cotacaoId)
              n.set('autor_nome', autorNome.slice(0, 120))
              n.set('autor_email', String(auth.getString('email') || '').slice(0, 160))
              n.set('lida', false)
              $app.save(n)
              sinoAvisado = true
            }
          } catch (errS) {
            console.log('[cotacoes/decidir] sino falhou: ' + String(errS).slice(0, 160))
          }
        }
      } catch (errM) {
        console.log('[cotacoes/decidir] e-mail não enfileirado: ' + String(errM).slice(0, 160))
      }
    }

    return e.json(200, {
      ok: true,
      status: destino,
      acao: acao,
      email: emailAvisado,
      sino: sinoAvisado,
      whatsapp: {
        enviado: false,
        motivo: 'Canal não implementado neste projeto — só a configuração da conta existe.',
      },
    })
  },
  $apis.requireAuth(),
)

// ============================================================================
// SINCRONIZA `valor_estimado` COM OS ITENS — pendência 2, 22/12/2026
// ============================================================================
// POST /backend/v1/cotacoes/sincronizar-valores
//   {} -> todas as cotações · { cotacao_id } -> uma só
//
// O DONO: "valor estimado deve assumir o valor da cotação".
//
// A tela já deriva o valor dos itens na leitura, mas o CAMPO no banco seguia
// 0 em 12 de 12 cotações — o que quebra relatório, exportação, integração e
// qualquer consulta direta ao PocketBase. Este é o passo que corrige o
// passado; daqui para frente a tela sincroniza a cada edição de item.
//
// REGRA: só grava quando a soma é > 0, para nunca zerar uma cotação antiga
// que tem valor no campo e nenhum item com preço.
// ============================================================================
routerAdd(
  'POST',
  '/backend/v1/cotacoes/sincronizar-valores',
  (e) => {
    const auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória.')

    let isAdmin = false
    try {
      const gid = auth.getString('grupo_id')
      if (gid) {
        const g = $app.findRecordById('grupos_permissao', gid)
        isAdmin = String(g.getString('nome')).trim() === 'Admin'
      }
    } catch (_) {}
    if (!isAdmin) throw new ForbiddenError('Só um administrador pode sincronizar valores.')

    const body = e.requestInfo().body || {}
    const soUma = String(body.cotacao_id || '').trim()

    let cotacoes = []
    try {
      cotacoes = soUma
        ? [$app.findRecordById('cotacoes', soUma)]
        : $app.findRecordsByFilter('cotacoes', '', '-created', 500, 0)
    } catch (errC) {
      return e.badRequestError('Cotação não encontrada: ' + String(errC).slice(0, 100))
    }

    /**
     * NOME DE QUEM DISPAROU — vai para a trilha. Falha ao ler não impede a
     * sincronização: o valor é o que importa, o nome é registro.
     */
    let nomeAutor = ''
    try {
      nomeAutor = String(auth.getString('name') || auth.getString('email') || '')
    } catch (_) {}
    try {
      if (!nomeAutor) {
        const u = $app.findRecordById('_pb_users_auth_', auth.id)
        nomeAutor = String(u.getString('name') || u.getString('email') || u.id)
      }
    } catch (_) {}

    let atualizadas = 0
    let mantidas = 0
    const detalhe = []
    for (const cot of cotacoes) {
      const id = cot.id
      let soma = 0
      try {
        const its = $app.findRecordsByFilter(
          'cotacoes_itens',
          "cotacao_id = '" + id + "'",
          'ordem',
          500,
          0,
        )
        for (const it of its) {
          soma += (it.getFloat('quantidade') || 0) * (it.getFloat('valor_estimado_unitario') || 0)
        }
      } catch (_) {}
      soma = Math.round(soma * 100) / 100
      const atual = cot.getFloat('valor_estimado') || 0
      if (soma <= 0) {
        mantidas++
        continue
      }
      if (Math.abs(atual - soma) < 0.01) {
        mantidas++
        continue
      }
      try {
        cot.set('valor_estimado', soma)
        $app.save(cot)
        atualizadas++
        detalhe.push({ numero: cot.getString('numero'), de: atual, para: soma })
        /**
         * TRILHA DO REAJUSTE — pendência 1, 22/12/2026.
         * =============================================
         * Esta rota (e o cron dela) MUDOU `valor_estimado` de 11 cotações
         * sem registrar nada. A cotação é documento de compra: valor que
         * muda sem autor e sem hora é valor que ninguém consegue defender
         * depois. A trilha já existia desde a fundação (`cotacoes_eventos`)
         * e era usada por decisão, convite e criação — só o reajuste não
         * escrevia nela.
         *
         * POR QUE `origem` = 'sistema': o cron roda sem usuário, e a rota
         * manual pode ser disparada pelo dono ou por um script. O campo diz
         * de onde veio, não quem clicou — quem clicou vai em `autor_*`.
         * Quando não há chamador autenticado (cron), `autor_id` fica vazio
         * e `autor_nome` diz "Rotina automática".
         */
        try {
          const colEv = $app.findCollectionByNameOrId('cotacoes_eventos')
          const ev = new Record(colEv)
          ev.set('cotacao_id', id)
          ev.set('tipo', 'sincronizacao_valor')
          ev.set(
            'descricao',
            'Valor estimado realinhado pela soma dos itens: ' +
              atual.toFixed(2) +
              ' -> ' +
              soma.toFixed(2) +
              ' (por ' +
              (nomeAutor || 'rotina') +
              ')',
          )
          ev.set('valor_novo', JSON.stringify({ de: atual, para: soma, origem: 'sincronizacao' }))
          if (auth && auth.id) {
            ev.set('autor_id', auth.id)
            ev.set('autor_nome', nomeAutor)
          } else {
            ev.set('autor_nome', 'Rotina automática')
          }
          ev.set('origem', 'sistema')
          $app.save(ev)
        } catch (_ev) {
          /* trilha é registro: falhar nela não desfaz o valor já gravado */
        }
      } catch (errS) {
        detalhe.push({ numero: cot.getString('numero'), erro: String(errS).slice(0, 90) })
      }
    }

    try {
      console.log(
        '[cotacoes/sincronizar-valores] total=' +
          cotacoes.length +
          ' atualizadas=' +
          atualizadas +
          ' mantidas=' +
          mantidas,
      )
    } catch (_) {}

    return e.json(200, {
      ok: true,
      total: cotacoes.length,
      atualizadas: atualizadas,
      mantidas: mantidas,
      detalhe: detalhe.slice(0, 40),
    })
  },
  $apis.requireAuth(),
)

// ============================================================================
// DECISÃO POR ITEM DA COTAÇÃO — item c do dono, 22/12/2026
// ============================================================================
// POST /backend/v1/cotacoes/decidir-item
//   { cotacao_id, itens: [{ id, aprovacao: 'aprovado'|'reprovado'|'pendente', motivo }] }
//
// O DONO: "permitir aprovar itens parciais da cotação".
//
// Antes só existia decisão da COTAÇÃO INTEIRA. Agora cada item tem a sua, e
// a cotação pode ser aprovada com itens recusados — o valor aprovado passa a
// ser a soma apenas dos itens aprovados.
//
// PERMISSÃO: a mesma de aprovar a cotação (aprovador ou admin). O solicitante
// NÃO decide item.
// ============================================================================
routerAdd(
  'POST',
  '/backend/v1/cotacoes/decidir-item',
  (e) => {
    const auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória.')

    const body = e.requestInfo().body || {}
    const cotacaoId = String(body.cotacao_id || '').trim()
    const itensPedido = Array.isArray(body.itens) ? body.itens : []
    if (!cotacaoId) return e.badRequestError('Informe a cotação.')
    if (!itensPedido.length) return e.badRequestError('Informe ao menos um item.')

    let cot = null
    try {
      cot = $app.findRecordById('cotacoes', cotacaoId)
    } catch (_) {
      return e.notFoundError('Cotação não encontrada.')
    }

    /* ---- permissão: aprovador ou admin ---- */
    let isAdmin = false
    try {
      const gid = auth.getString('grupo_id')
      if (gid) {
        const g = $app.findRecordById('grupos_permissao', gid)
        isAdmin = String(g.getString('nome')).trim() === 'Admin'
      }
    } catch (_) {}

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
    if (!souAprovador && !isAdmin) {
      throw new ForbiddenError('Só os aprovadores definidos na cotação podem decidir itens.')
    }

    const VALIDOS = ['aprovado', 'reprovado', 'pendente']
    const agora = new Date().toISOString()
    const autorNome = auth.getString('name') || auth.getString('email')
    const feitos = []
    const erros = []

    for (const ped of itensPedido) {
      const itemId = String(ped.id || '').trim()
      const decisao = String(ped.aprovacao || '').trim()
      const motivo = String(ped.motivo || '').trim()
      if (!itemId) continue
      if (VALIDOS.indexOf(decisao) < 0) {
        erros.push(itemId + ': decisão inválida')
        continue
      }
      try {
        const it = $app.findRecordById('cotacoes_itens', itemId)
        /* o item tem de ser DESTA cotação — evita decidir item de outra */
        if (String(it.getString('cotacao_id') || '') !== cotacaoId) {
          erros.push(itemId + ': não pertence a esta cotação')
          continue
        }
        it.set('aprovacao_item', decisao)
        if (decisao === 'pendente') {
          it.set('aprovado_em', '')
          it.set('aprovado_por', '')
          it.set('motivo_item', '')
        } else {
          it.set('aprovado_em', agora)
          it.set('aprovado_por', auth.id)
          it.set('motivo_item', motivo.slice(0, 1000))
        }
        $app.save(it)
        feitos.push({ id: itemId, descricao: it.getString('descricao'), aprovacao: decisao })
      } catch (errI) {
        erros.push(itemId + ': ' + String(errI).slice(0, 90))
      }
    }

    /* ---- trilha: um evento por decisão de item ---- */
    try {
      const colEv = $app.findCollectionByNameOrId('cotacoes_eventos')
      const resumo = feitos
        .map(function (f) {
          return f.descricao + ' → ' + f.aprovacao
        })
        .join(' · ')
      if (resumo) {
        const ev = new Record(colEv)
        ev.set('cotacao_id', cotacaoId)
        ev.set('tipo', 'aprovacao_item')
        ev.set('descricao', 'Decisão por item: ' + resumo + ' — por ' + autorNome)
        ev.set('valor_novo', JSON.stringify({ itens: feitos }))
        ev.set('autor_id', auth.id)
        ev.set('autor_nome', autorNome)
        ev.set('origem', 'web')
        $app.save(ev)
      }
    } catch (errEv) {
      console.log('[cotacoes/decidir-item] trilha falhou: ' + String(errEv).slice(0, 160))
    }

    /* ---- sino + e-mail para o solicitante ---- */
    let avisados = 0
    let detalheSino = []
    try {
      const colN = $app.findCollectionByNameOrId('notificacoes')
      const colF = $app.findCollectionByNameOrId('emails_fila')
      const numero = String(cot.getString('numero') || '')
      const destino = String(cot.getString('solicitante_id') || '')
      if (destino && destino !== auth.id) {
        let u = null
        try {
          u = $app.findRecordById('users', destino)
        } catch (_) {}
        if (u && !u.getBool('notificacoes_desativadas')) {
          const email = String(u.getString('email') || '').trim()
          const titulo = 'Cotação ' + numero + ': itens decididos'
          const msg =
            autorNome +
            ' decidiu ' +
            feitos.length +
            ' item(ns) da cotação ' +
            numero +
            '. Abra a cotação para ver quais foram aprovados.'
          try {
            const n = new Record(colN)
            n.set('usuario_id', u.id)
            n.set('usuario_email', email)
            n.set('titulo', titulo.slice(0, 190))
            n.set('mensagem', msg.slice(0, 900))
            n.set('tipo', 'cotacao_item')
            n.set('rota', '/cotacoes/' + cotacaoId)
            n.set('lida', false)
            $app.save(n)
            avisados++
          } catch (errN) {
            detalheSino.push('sino: ' + String(errN).slice(0, 80))
          }
          if (email && email.indexOf('@') > 0) {
            try {
              const f = new Record(colF)
              f.set('para', email)
              f.set('assunto', titulo.slice(0, 190))
              f.set(
                'corpo_texto',
                msg +
                  '\n\nAbrir: https://portal-de-gestao-executivo-b4d94.goskip.app/cotacoes/' +
                  cotacaoId,
              )
              f.set('status', 'pendente')
              f.set('modelo', 'cotacao_item')
              f.set('tentativas', 0)
              $app.save(f)
            } catch (errF) {
              detalheSino.push('fila: ' + String(errF).slice(0, 80))
            }
          }
        }
      }
    } catch (errA) {
      detalheSino.push('aviso: ' + String(errA).slice(0, 100))
    }

    try {
      console.log(
        '[cotacoes/decidir-item] ' +
          cotacaoId +
          ' itens=' +
          feitos.length +
          ' erros=' +
          erros.length,
      )
    } catch (_) {}

    return e.json(200, {
      ok: true,
      itens: feitos,
      erros: erros,
      avisados: avisados,
      detalhe: detalheSino,
    })
  },
  $apis.requireAuth(),
)

// ============================================================================
// PARTICIPANTES DA COTAÇÃO — nomes resolvidos no SERVIDOR
// GET /backend/v1/cotacoes/participantes?cotacao_id=...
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
      const antigoId = String(cot.getString('aprovador_id') || '')
      if (antigoId && ids.indexOf(antigoId) < 0) ids.push(antigoId)
      for (const id of ids) {
        const p = pessoa(id)
        if (p) aprovadores.push(p)
      }
    } catch (_) {}

    return e.json(200, {
      ok: true,
      solicitante: pessoa(cot.getString('solicitante_id')),
      aprovador: aprovadores.length ? aprovadores[0] : null,
      aprovadores: aprovadores,
      decidido_por: pessoa(cot.getString('decidido_por')),
    })
  },
  $apis.requireAuth(),
)

// ============================================================================
// REENVIAR CONVITE AO FORNECEDOR
// POST /backend/v1/cotacoes/reenviar-convite  { cotacao_id, convite_id }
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
// PESSOAS — usuários do portal + parceiros/contatos
// GET /backend/v1/cotacoes/pessoas
// ============================================================================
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

    // parceiros/contatos: exclui o que veio do TGFPAR (item e do dono)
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

// ============================================================================
// VÍNCULOS FILTRADOS PELAS PESSOAS ENVOLVIDAS
// GET /backend/v1/cotacoes/vinculos?pessoas=<ids>&responsavel=<texto>
//
// REGRA: sem participante escolhido NÃO SE LISTA NADA (correção do item d).
// ============================================================================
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
    if (!filtrado) {
      return e.json(200, {
        ok: true,
        filtrado: false,
        motivo: 'Sem participante escolhido: escolha responsável, parceiro ou aprovador.',
        pessoas: [],
        projetos: [],
        tarefas: [],
        atas: [],
      })
    }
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
        if (!casaNome(p.getString('responsavel'))) continue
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
        let ok = false
        for (const pid of parseIds(t.getString('parceiros'))) {
          if (idSet[pid]) {
            ok = true
            break
          }
        }
        if (!ok) ok = casaNome(t.getString('responsavel'))
        if (!ok) continue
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
      filtrado: true,
      pessoas: Object.keys(nomes),
      projetos: projetos,
      tarefas: tarefas,
      atas: atas,
    })
  },
  $apis.requireAuth(),
)

// ============================================================================
// CENTROS DE RESULTADO — TSICUS DO BANCO DA EMPRESA
// GET /backend/v1/cotacoes/centros-resultado?empresa=Casafruti&busca=
//
//   · empresa = Casafruti -> TSICUS do banco CASAFRUTI (33 centros)
//   · qualquer outra      -> TSICUS do banco EXTRAFRUTI (204 centros)
// ============================================================================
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

    const empTxt = String(q.empresa || '')
      .trim()
      .toLowerCase()
    const ehCasa = empTxt.indexOf('casafruti') >= 0
    const chaveCache = ehCasa ? 'centros_resultado_casafruti_v1' : 'centros_resultado_extrafruti_v1'

    let itens = []
    let fonte = 'cache'

    try {
      const rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
        c: chaveCache,
      })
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
      const edgeUrl = String($secrets.get('PGE_EDGE_URL') || '')
      const edgeSecret = String($secrets.get('PGE_PROXY_SECRET') || '')
      if (!edgeUrl || !edgeSecret) {
        return e.json(200, { ok: false, erro: 'Proxy não configurado.', itens: [] })
      }

      let cred = null
      if (ehCasa) {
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
              return t && t.indexOf('\u2022') === -1 ? t : ''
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
      }

      const rodarSql = function (sql) {
        try {
          const corpo = ehCasa
            ? {
                op: 'dbExplorer',
                empresa: 'casafruti',
                credenciais: cred,
                payload: {
                  requestBody: {
                    serviceName: 'DbExplorerSP.executeQuery',
                    requestBody: { sql: sql },
                  },
                },
              }
            : {
                op: 'dbExplorer',
                empresa: 'extrafruti',
                payload: {
                  requestBody: {
                    serviceName: 'DbExplorerSP.executeQuery',
                    requestBody: { sql: sql },
                  },
                },
              }
          const res = $http.send({
            url: edgeUrl,
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': edgeSecret },
            body: JSON.stringify(corpo),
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
        return e.json(200, {
          ok: false,
          empresa: ehCasa ? 'Casafruti' : 'Extrafruti',
          erro: 'TSICUS: ' + r.erro,
          itens: [],
        })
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
          rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chaveCache })
        } catch (_) {}
        if (!rec) {
          const col = $app.findCollectionByNameOrId('sankhya_cache')
          rec = new Record(col)
          rec.set('chave', chaveCache)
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

    return e.json(200, {
      ok: true,
      empresa: ehCasa ? 'Casafruti' : 'Extrafruti',
      banco: ehCasa ? 'casafruti' : 'extrafruti',
      fonte: fonte,
      total: out.length,
      itens: out,
    })
  },
  $apis.requireAuth(),
)

// ============================================================================
// GATILHO MANUAL DO ALERTA DE PRAZO — D-3, D-1 e no dia
// POST /backend/v1/cotacoes/prazo-agora     (Admin)
//
// POR QUE EXISTE (11/12/2026): o cron `cotacoes_prazo_diario` roda às 11:00
// UTC (08:00 BRT). Sem um gatilho manual, a correção ficaria "não provada" até
// o dia seguinte — e o dono cobra prova, não promessa.
//
// O CORPO É CÓPIA DELIBERADA do cron. No JSVM cada callback roda em pool de VM
// próprio e NÃO enxerga função declarada no escopo do arquivo: importar
// quebraria em produção (mesmo defeito do MODULOS_EXPLICITOS no api_gate).
// Ao mexer na regra aqui, mudar TAMBÉM em `tarefas_notificacoes.js`.
//
// Quem recebe: responsaveis_ids + aprovador_ids + contatos dos parceiros.
// Idempotente: a chave do dia fica na rota da notificação, então rodar duas
// vezes no mesmo dia não duplica.
// ============================================================================
routerAdd(
  'POST',
  '/backend/v1/cotacoes/prazo-agora',
  (e) => {
    const auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória.')

    let isAdmin = false
    try {
      const gid = auth.getString('grupo_id')
      if (gid) {
        const g = $app.findRecordById('grupos_permissao', gid)
        isAdmin = String(g.getString('nome')).trim() === 'Admin'
      }
    } catch (_) {}
    if (!isAdmin) throw new ForbiddenError('Somente administradores podem disparar este alerta.')

    function ymd(d) {
      function p(n) {
        return String(n).padStart(2, '0')
      }
      return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate())
    }
    function listaIds(rec, campo) {
      const out = []
      try {
        const raw = rec.get(campo)
        if (Array.isArray(raw)) {
          for (let i = 0; i < raw.length; i++) if (raw[i]) out.push(String(raw[i]))
          return out
        }
        const s = rec.getString(campo)
        if (s) {
          const a = JSON.parse(s)
          if (Array.isArray(a)) {
            for (let j = 0; j < a.length; j++) if (a[j]) out.push(String(a[j]))
          }
        }
      } catch (_) {}
      return out
    }

    const hoje = new Date()
    const marcos = [
      { dias: 3, chave: 'd3', texto: 'vence em 3 dias' },
      { dias: 1, chave: 'd1', texto: 'vence amanhã' },
      { dias: 0, chave: 'd0', texto: 'vence hoje' },
    ]

    let enviados = 0
    let jaAvisados = 0
    const detalhe = []

    for (const marco of marcos) {
      const alvo = new Date(hoje.getTime() + marco.dias * 24 * 3600 * 1000)
      const dia = ymd(alvo)

      let rows = []
      try {
        rows = $app.findRecordsByFilter(
          'cotacoes',
          'prazo_resposta >= {:a} && prazo_resposta <= {:b} && status != "concluida" && status != "cancelada" && status != "reprovada"',
          '',
          500,
          0,
          { a: dia + ' 00:00:00.000Z', b: dia + ' 23:59:59.999Z' },
        )
      } catch (errC) {
        detalhe.push(marco.chave + ': consulta falhou — ' + String(errC).slice(0, 80))
        continue
      }

      detalhe.push(marco.chave + ' (' + dia + '): ' + rows.length + ' cotação(ões)')

      for (const cot of rows) {
        const cotacaoId = cot.id
        const chaveDia = 'cotacao:' + cotacaoId + ':' + marco.chave
        const rotaAviso = '/cotacoes/' + cotacaoId + '?aviso=' + chaveDia

        let jaTem = false
        try {
          const ex = $app.findRecordsByFilter('notificacoes', 'rota = {:r}', '', 5, 0, {
            r: rotaAviso,
          })
          jaTem = ex.length > 0
        } catch (_) {}
        if (jaTem) {
          jaAvisados++
          detalhe.push(marco.chave + ': "' + cot.getString('numero') + '" já avisada hoje')
          continue
        }

        const numero = String(cot.getString('numero') || '')
        const titulo = String(cot.getString('titulo') || '')
        const assunto = 'Cotação ' + numero + ' ' + marco.texto
        const corpo =
          'A cotação ' +
          numero +
          ' — ' +
          titulo +
          ' ' +
          marco.texto +
          '. Providencie a resposta ou atualize o prazo.'
        const link = 'https://portal-de-gestao-executivo-b4d94.goskip.app/cotacoes/' + cotacaoId

        const destinos = {}
        const addU = function (id) {
          const v = String(id || '')
          if (!v) return
          try {
            const u = $app.findRecordById('users', v)
            if (u.getBool('notificacoes_desativadas')) return
            const email = String(u.getString('email') || '').trim()
            if (!email || email.indexOf('@') < 0) return
            destinos[u.id] = { id: u.id, nome: u.getString('name') || email, email: email }
          } catch (_) {}
        }

        for (const a of listaIds(cot, 'responsaveis_ids')) addU(a)
        for (const a of listaIds(cot, 'aprovador_ids')) addU(a)
        addU(cot.getString('aprovador_id'))
        addU(cot.getString('solicitante_id'))

        const extras = []
        for (const pid of listaIds(cot, 'parceiros')) {
          let tem = false
          try {
            const usc = $app.findRecordsByFilter('users', 'parceiro_id = {:p}', '', 20, 0, {
              p: pid,
            })
            for (const u2 of usc) {
              tem = true
              addU(u2.id)
            }
          } catch (_) {}
          if (!tem) {
            try {
              const prc = $app.findRecordById('parceiros', pid)
              const mailc = String(prc.getString('email') || '').trim()
              if (mailc && mailc.indexOf('@') > 0) {
                extras.push({ nome: prc.getString('nome'), email: mailc })
              }
            } catch (_) {}
          }
        }

        const chavesDestino = Object.keys(destinos)
        if (chavesDestino.length === 0 && extras.length === 0) {
          detalhe.push(marco.chave + ': "' + numero + '" sem destinatário — pulada')
          continue
        }

        for (const idu of chavesDestino) {
          const d = destinos[idu]

          try {
            const colN = $app.findCollectionByNameOrId('notificacoes')
            const n = new Record(colN)
            n.set('usuario_id', d.id)
            n.set('usuario_email', d.email)
            n.set('titulo', assunto.slice(0, 190))
            n.set('mensagem', corpo.slice(0, 900))
            n.set('tipo', 'cotacao_prazo')
            n.set('rota', rotaAviso)
            n.set('lida', false)
            $app.save(n)
          } catch (errN) {
            detalhe.push('sino falhou (' + d.email + '): ' + String(errN).slice(0, 80))
          }

          try {
            const colF = $app.findCollectionByNameOrId('emails_fila')
            const f = new Record(colF)
            f.set('para', d.email)
            f.set('assunto', assunto.slice(0, 190))
            f.set('corpo_texto', corpo + '\n\nAbrir: ' + link)
            f.set('status', 'pendente')
            f.set('modelo', 'cotacao_prazo')
            f.set('tentativas', 0)
            $app.save(f)
            enviados++
          } catch (errF) {
            detalhe.push('fila falhou (' + d.email + '): ' + String(errF).slice(0, 80))
          }
        }

        for (const ep of extras) {
          try {
            const colPE = $app.findCollectionByNameOrId('emails_fila')
            const fe = new Record(colPE)
            fe.set('para', ep.email)
            fe.set('assunto', assunto.slice(0, 190))
            fe.set('corpo_texto', corpo + '\n\nAbrir: ' + link)
            fe.set('status', 'pendente')
            fe.set('modelo', 'cotacao_prazo_parceiro')
            fe.set('tentativas', 0)
            $app.save(fe)
            enviados++
          } catch (_) {}
        }
      }
    }

    console.log('[cotacoes_prazo] manual: enviados=' + enviados + ' jaAvisados=' + jaAvisados)

    return e.json(200, {
      ok: true,
      enviados: enviados,
      jaAvisados: jaAvisados,
      detalhe: detalhe,
    })
  },
  $apis.requireAuth(),
)

// ============================================================================
// AUDITORIA DE COTAÇÕES (11/12/2026)
// ============================================================================
//
// POR QUE EXISTE: em 11/12 eu apaguei a COT-2026-0001 por engano e NÃO havia
// como recuperar. A trilha `cotacoes_eventos` guarda só descrições de negócio e
// a `auditoria` central registrava tarefas/atas/configurações — não cotações.
// Sem registro, o conteúdo desapareceu sem rastro.
//
// O QUE GRAVA: criação, alteração e EXCLUSÃO de cotação na `auditoria`, com
// autor, campos alterados (antes/depois) e, na exclusão, o REGISTRO INTEIRO
// mais os itens e os fornecedores convidados — material suficiente para
// reconstruir a cotação.
//
// ARQUITETURA (medida): `onRecord*Request` DISPARAM, `onRecordAfter*Success`
// NÃO. O global no callback é `$app`. Lógica INLINE (função fora do callback
// não é visível neste runtime). Fica NESTE arquivo porque arquivo novo não é
// carregado pelo deploy — medido duas vezes em 11/12.
// ============================================================================

onRecordCreateRequest((e) => {
  try {
    const rec = e.record

    let autorId = ''
    let autorEmail = ''
    let autorNome = ''
    try {
      if (e.auth) {
        autorId = String(e.auth.id || '')
        autorEmail = String(e.auth.getString('email') || '')
        autorNome =
          String(e.auth.getString('name') || '') ||
          String(e.auth.getString('nome') || '') ||
          autorEmail
      }
    } catch (_a1) {}
    if (!autorId) {
      try {
        const info = e.requestInfo()
        const reg = info ? info.auth || info.authRecord : null
        if (reg) {
          autorId = String(reg.id || '')
          autorEmail = String(reg.getString('email') || '')
          autorNome =
            String(reg.getString('name') || '') || String(reg.getString('nome') || '') || autorEmail
        }
      } catch (_a2) {}
    }
    if (!autorNome) autorNome = 'Sistema'

    const snapshot = {
      numero: rec.getString('numero'),
      titulo: rec.getString('titulo'),
      status: rec.getString('status'),
      empresa: rec.getString('empresa'),
      centro_resultado: rec.getString('centro_resultado'),
      centro_resultado_codigo: rec.getString('centro_resultado_codigo'),
      solicitante_id: rec.getString('solicitante_id'),
      prioridade: rec.getString('prioridade'),
      valor_estimado: rec.get('valor_estimado'),
      prazo_resposta: rec.getString('prazo_resposta'),
      data_necessidade: rec.getString('data_necessidade'),
      descricao: rec.getString('descricao'),
      observacoes: rec.getString('observacoes'),
      projeto_id: rec.getString('projeto_id'),
      tarefa_id: rec.getString('tarefa_id'),
      ata_id: rec.getString('ata_id'),
      anexos: rec.get('anexos'),
    }

    const col = $app.findCollectionByNameOrId('auditoria')
    const ev = new Record(col)
    ev.set('acao', 'cotacao_criada')
    ev.set('modulo', 'cotacoes')
    ev.set('usuario_id', autorId || null)
    ev.set('usuario_email', autorEmail || '')
    ev.set('detalhe', {
      cotacao_id: String(rec.id),
      numero: snapshot.numero,
      titulo: snapshot.titulo,
      empresa: snapshot.empresa,
      snapshot: snapshot,
    })
    $app.save(ev)
    console.log('[audit-cot] criada ' + String(rec.getString('numero')))
  } catch (err) {
    console.log('[audit-cot] erro ao auditar criação: ' + String(err).slice(0, 160))
  }
  return e.next()
}, 'cotacoes')

onRecordUpdateRequest((e) => {
  try {
    const rec = e.record
    const orig = rec.original()

    let autorId = ''
    let autorEmail = ''
    let autorNome = ''
    try {
      if (e.auth) {
        autorId = String(e.auth.id || '')
        autorEmail = String(e.auth.getString('email') || '')
        autorNome =
          String(e.auth.getString('name') || '') ||
          String(e.auth.getString('nome') || '') ||
          autorEmail
      }
    } catch (_a1) {}
    if (!autorId) {
      try {
        const info = e.requestInfo()
        const reg = info ? info.auth || info.authRecord : null
        if (reg) {
          autorId = String(reg.id || '')
          autorEmail = String(reg.getString('email') || '')
          autorNome =
            String(reg.getString('name') || '') || String(reg.getString('nome') || '') || autorEmail
        }
      } catch (_a2) {}
    }
    if (!autorNome) autorNome = 'Sistema'

    const CAMPOS = [
      'numero',
      'titulo',
      'status',
      'empresa',
      'centro_resultado',
      'centro_resultado_codigo',
      'solicitante_id',
      'prioridade',
      'valor_estimado',
      'prazo_resposta',
      'prazo_aprovacao',
      'data_necessidade',
      'descricao',
      'observacoes',
      'justificativa',
      'projeto_id',
      'tarefa_id',
      'ata_id',
      'decidido_por',
    ]

    const antes = {}
    const depois = {}
    const mudou = []
    if (orig) {
      for (let i = 0; i < CAMPOS.length; i++) {
        const k = CAMPOS[i]
        let a = ''
        let b = ''
        try {
          a = orig.getString(k)
        } catch (_o) {}
        try {
          b = rec.getString(k)
        } catch (_n) {}
        if (a !== b) {
          antes[k] = a
          depois[k] = b
          mudou.push(k)
        }
      }
    }

    if (mudou.length === 0) return e.next()

    const col = $app.findCollectionByNameOrId('auditoria')
    const ev = new Record(col)
    ev.set('acao', 'cotacao_alterada')
    ev.set('modulo', 'cotacoes')
    ev.set('usuario_id', autorId || null)
    ev.set('usuario_email', autorEmail || '')
    ev.set('detalhe', {
      cotacao_id: String(rec.id),
      numero: rec.getString('numero'),
      titulo: rec.getString('titulo'),
      campos: mudou,
      antes: antes,
      depois: depois,
    })
    $app.save(ev)
    console.log(
      '[audit-cot] alterada ' + String(rec.getString('numero')) + ' campos=' + mudou.join(','),
    )
  } catch (err) {
    console.log('[audit-cot] erro ao auditar alteração: ' + String(err).slice(0, 160))
  }
  return e.next()
}, 'cotacoes')

// ---------------------------------------------------------------------------
// EXCLUSÃO — o caso que motivou tudo.
// `onRecordDeleteRequest` roda ANTES do delete: o registro ainda existe e pode
// ser lido inteiro. É a ÚNICA janela para salvar o conteúdo.
// ---------------------------------------------------------------------------
onRecordDeleteRequest((e) => {
  try {
    const rec = e.record

    let autorId = ''
    let autorEmail = ''
    let autorNome = ''
    try {
      if (e.auth) {
        autorId = String(e.auth.id || '')
        autorEmail = String(e.auth.getString('email') || '')
        autorNome =
          String(e.auth.getString('name') || '') ||
          String(e.auth.getString('nome') || '') ||
          autorEmail
      }
    } catch (_a1) {}
    if (!autorId) {
      try {
        const info = e.requestInfo()
        const reg = info ? info.auth || info.authRecord : null
        if (reg) {
          autorId = String(reg.id || '')
          autorEmail = String(reg.getString('email') || '')
          autorNome =
            String(reg.getString('name') || '') || String(reg.getString('nome') || '') || autorEmail
        }
      } catch (_a2) {}
    }
    if (!autorNome) autorNome = 'Sistema'

    const cotacaoId = String(rec.id)

    const snapshot = {
      id: cotacaoId,
      numero: rec.getString('numero'),
      titulo: rec.getString('titulo'),
      status: rec.getString('status'),
      empresa: rec.getString('empresa'),
      centro_resultado: rec.getString('centro_resultado'),
      centro_resultado_codigo: rec.getString('centro_resultado_codigo'),
      solicitante_id: rec.getString('solicitante_id'),
      aprovador_id: rec.getString('aprovador_id'),
      aprovador_ids: rec.get('aprovador_ids'),
      responsaveis_ids: rec.get('responsaveis_ids'),
      prioridade: rec.getString('prioridade'),
      valor_estimado: rec.get('valor_estimado'),
      prazo_resposta: rec.getString('prazo_resposta'),
      prazo_aprovacao: rec.getString('prazo_aprovacao'),
      data_necessidade: rec.getString('data_necessidade'),
      descricao: rec.getString('descricao'),
      observacoes: rec.getString('observacoes'),
      justificativa: rec.getString('justificativa'),
      projeto_id: rec.getString('projeto_id'),
      tarefa_id: rec.getString('tarefa_id'),
      ata_id: rec.getString('ata_id'),
      parceiros: rec.get('parceiros'),
      anexos: rec.get('anexos'),
      created: rec.getString('created'),
      updated: rec.getString('updated'),
    }

    const itens = []
    try {
      const rows = $app.findRecordsByFilter(
        'cotacoes_itens',
        'cotacao_id = {:c}',
        'ordem',
        200,
        0,
        { c: cotacaoId },
      )
      for (let i = 0; i < rows.length; i++) {
        const it = rows[i]
        itens.push({
          ordem: it.get('ordem'),
          descricao: it.getString('descricao'),
          especificacao: it.getString('especificacao'),
          quantidade: it.get('quantidade'),
          unidade: it.getString('unidade'),
          valor_estimado_unitario: it.get('valor_estimado_unitario'),
        })
      }
    } catch (_it) {}

    const fornecedores = []
    try {
      const rows = $app.findRecordsByFilter(
        'cotacoes_fornecedores',
        'cotacao_id = {:c}',
        '',
        200,
        0,
        { c: cotacaoId },
      )
      for (let i = 0; i < rows.length; i++) {
        fornecedores.push({
          parceiro_id: rows[i].getString('parceiro_id'),
          status_convite: rows[i].getString('status_convite'),
        })
      }
    } catch (_f) {}

    const col = $app.findCollectionByNameOrId('auditoria')
    const ev = new Record(col)
    ev.set('acao', 'cotacao_excluida')
    ev.set('modulo', 'cotacoes')
    ev.set('usuario_id', autorId || null)
    ev.set('usuario_email', autorEmail || '')
    ev.set('detalhe', {
      cotacao_id: cotacaoId,
      numero: snapshot.numero,
      titulo: snapshot.titulo,
      empresa: snapshot.empresa,
      snapshot: snapshot,
      itens: itens,
      fornecedores: fornecedores,
    })
    $app.save(ev)
    console.log(
      '[audit-cot] EXCLUIDA ' +
        String(snapshot.numero) +
        ' itens=' +
        itens.length +
        ' fornecedores=' +
        fornecedores.length,
    )
  } catch (err) {
    console.log('[audit-cot] erro ao auditar exclusão: ' + String(err).slice(0, 160))
  }
  return e.next()
}, 'cotacoes')
// ============================================================================
// CRON: SINCRONIZA `valor_estimado` DAS COTAÇÕES — pendência 3, 22/12/2026
// ============================================================================
// O campo `cotacoes.valor_estimado` é derivado dos itens. A tela o regrava a
// cada edição de item, mas:
//   · item criado por API/integração não passa pela tela;
//   · cotação antiga ficou com 0 (corrigido uma vez pela rota manual);
//   · se alguém apagar itens direto no banco, o campo fica para trás.
//
// Este cron roda 1x por dia de madrugada e realinha tudo. É barato: uma
// consulta de itens por cotação (12 hoje) e só grava o que divergir.
//
// GUARDA: nunca grava 0 — cotação sem item com preço mantém o valor atual.
// ============================================================================
cronAdd('cotacoes_sincronizar_valores', '30 6 * * *', () => {
  const _cronBate = function (expr, d) {
    const p = String(expr || '')
      .trim()
      .split(/\s+/)
    if (p.length < 5) return false
    const bate = function (campo, valor, minV, maxV) {
      if (campo === '*' || campo === '?') return true
      const partes = String(campo).split(',')
      for (let i = 0; i < partes.length; i++) {
        let faixa = partes[i]
        let passo = 1
        const barra = faixa.indexOf('/')
        if (barra >= 0) {
          passo = parseInt(faixa.slice(barra + 1), 10)
          if (isNaN(passo) || passo < 1) passo = 1
          faixa = faixa.slice(0, barra)
        }
        let ini = 0
        let fim = 0
        if (faixa === '*' || faixa === '') {
          ini = minV
          fim = maxV
        } else if (faixa.indexOf('-') > 0) {
          const ab = faixa.split('-')
          ini = parseInt(ab[0], 10)
          fim = parseInt(ab[1], 10)
        } else {
          ini = parseInt(faixa, 10)
          fim = barra >= 0 ? maxV : ini
        }
        if (isNaN(ini) || isNaN(fim)) continue
        if (valor < ini || valor > fim) continue
        if (passo <= 1) return true
        if ((valor - ini) % passo === 0) return true
      }
      return false
    }
    /**
     * DIA DO MES E DIA DA SEMANA — ALINHADO AO PADRAO DO PROJETO, 23/12/2026.
     * =======================================================================
     * MEDIDO ANTES DE MUDAR: 9 hooks carregam este matcher e existiam 3
     * versoes. Esta (a antiga) exigia que dia-do-mes E dia-da-semana
     * batessem ao mesmo tempo; a dos outros 7 hooks aceita QUALQUER um dos
     * dois, que e' a regra do cron do Unix.
     *
     * A diferenca e' material: `0 0 15 * 3` ("dia 15 ou toda quarta")
     *   · versao nova (7 hooks)  → 5 disparos por mes
     *   · versao antiga (aqui)   → 1 disparo (so o dia 15 que cai na quarta)
     * Varri janeiro/2026 minuto a minuto: 5 de 44.640 contra 1.
     *
     * POR QUE MUDAR: um job que "para" por causa disso nao da erro — ele
     * simplesmente deixa de rodar, e ninguem descobre. Perder config e' pior
     * que rodar a mais.
     *
     * HOJE O EFEITO E' ZERO nestes dois hooks (os padroes em uso sao
     * `30 6 * * *`, `20 7 * * *` e `0 11 * * *`, sem restricao de dia nas
     * duas pontas), mas a divergencia ficava armada para quando alguem
     * configurasse um padrao assim na tela da Gestao Alertas.
     */
    const domRestrito = p[2] !== '*'
    const dowRestrito = p[4] !== '*'
    if (!bate(p[0], d.getUTCMinutes(), 0, 59)) return false
    if (!bate(p[1], d.getUTCHours(), 0, 23)) return false
    if (!bate(p[3], d.getUTCMonth() + 1, 1, 12)) return false
    if (domRestrito && dowRestrito) {
      return bate(p[2], d.getUTCDate(), 1, 31) || bate(p[4], d.getUTCDay(), 0, 6)
    }
    if (!bate(p[4], d.getUTCDay(), 0, 6)) return false
    return bate(p[2], d.getUTCDate(), 1, 31)
  }
  /**
   * PORTAO DA TELA (Gestão Alertas). O registro é diário; quem manda é a
   * configuração. Falha de leitura => PADRÃO (perder config não desliga).
   */
  const _deveRodar = function (nome, padrao) {
    let expr = padrao
    try {
      let cfg = null
      try {
        cfg = $app.findFirstRecordByFilter('alertas_crons', 'chave = {:c}', { c: nome })
      } catch (_) {}
      if (cfg) {
        if (cfg.getBool && cfg.getBool('ativo') === false) return false
        const ex = String(cfg.getString('expressao') || '')
        if (ex) expr = ex
      }
    } catch (_) {}
    return _cronBate(expr, new Date())
  }
  if (!_deveRodar('cotacoes_sincronizar_valores', '30 6 * * *')) return

  const t0 = Date.now()
  let atualizadas = 0
  let mantidas = 0
  let total = 0
  /**
   * TETO DE EVENTOS DA TRILHA POR RODADA — pendência 2, 22/12/2026.
   * 100 é folgado para o volume real (12 cotações) e baixo o bastante para
   * uma importação em massa não despejar centenas de linhas de rotina na
   * linha do tempo. O valor gravado NUNCA é limitado — só o evento.
   */
  const TETO_EVENTOS_CRON = 100
  let eventosCron = 0
  let consolidadosCron = 0
  try {
    const cotacoes = $app.findRecordsByFilter('cotacoes', '', '-created', 500, 0)
    total = cotacoes.length
    for (const cot of cotacoes) {
      let soma = 0
      try {
        const its = $app.findRecordsByFilter(
          'cotacoes_itens',
          "cotacao_id = '" + cot.id + "'",
          'ordem',
          500,
          0,
        )
        for (const it of its) {
          soma += (it.getFloat('quantidade') || 0) * (it.getFloat('valor_estimado_unitario') || 0)
        }
      } catch (_) {}
      soma = Math.round(soma * 100) / 100
      const atual = cot.getFloat('valor_estimado') || 0
      if (soma <= 0 || Math.abs(atual - soma) < 0.01) {
        mantidas++
        continue
      }
      try {
        cot.set('valor_estimado', soma)
        $app.save(cot)
        atualizadas++
        /**
         * TRILHA NO CRON — mesma pendência 1. Sem isto, o reajuste
         * automático das 03:30 BRT mudaria valores toda madrugada e a
         * trilha nunca saberia. Cron não tem usuário: `autor_nome` diz
         * que foi rotina, e `origem` = 'sistema' separa do clique humano.
         *
         * TETO DE EVENTOS — pendência 2, 22/12/2026.
         * ===========================================
         * Um evento por cotação alterada. Hoje são 12 cotações e cabe; mas se
         * um dia a rotina realinhar 300 (importação, mudança de regra de
         * item), são 300 linhas de "rotina diária" na trilha de uma cotação
         * cada — e a linha do tempo de um documento de compra vira diário de
         * máquina.
         *
         * TETO_EVENTOS_CRON por rodada preserva o registro do que importa: o
         * valor GRAVADO é sempre atualizado em TODAS as cotações; a trilha
         * registra as primeiras 100 alterações da rodada.
         *
         * O que passa do teto não fica em silêncio: a rodada LOGA
         * `consolidados=N` no console do Cloud, que é o registro operacional
         * da rotina. Escolha consciente: evento de rotina em massa na trilha
         * de um documento de compra prejudica mais a leitura do que ajuda —
         * quem precisa do total sabe onde procurar (o log), e quem lê a
         * trilha vê as decisões, não o diário da máquina.
         */
        try {
          if (eventosCron < TETO_EVENTOS_CRON) {
            const colEvC = $app.findCollectionByNameOrId('cotacoes_eventos')
            const evC = new Record(colEvC)
            evC.set('cotacao_id', cot.id)
            evC.set('tipo', 'sincronizacao_valor')
            evC.set(
              'descricao',
              'Valor estimado realinhado pela soma dos itens (rotina diária): ' +
                atual.toFixed(2) +
                ' -> ' +
                soma.toFixed(2),
            )
            evC.set(
              'valor_novo',
              JSON.stringify({ de: atual, para: soma, origem: 'sincronizacao_cron' }),
            )
            evC.set('autor_nome', 'Rotina automática')
            evC.set('origem', 'sistema')
            $app.save(evC)
            eventosCron++
          } else {
            consolidadosCron++
          }
        } catch (_evC) {}
      } catch (_) {}
    }
  } catch (err) {
    try {
      console.log('[cotacoes_sincronizar] erro: ' + String(err).slice(0, 150))
    } catch (_) {}
  }
  try {
    console.log(
      '[cotacoes_sincronizar] total=' +
        total +
        ' atualizadas=' +
        atualizadas +
        ' mantidas=' +
        mantidas +
        ' eventos=' +
        eventosCron +
        (consolidadosCron ? ' consolidados=' + consolidadosCron : '') +
        ' ' +
        (Date.now() - t0) +
        'ms',
    )
  } catch (_) {}
})
