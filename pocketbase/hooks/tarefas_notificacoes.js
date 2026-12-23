// Hook centralizado de notificações — Tarefas & Agenda + Cotações
// Em PocketBase JSVM, todas as funções auxiliares precisam estar declaradas
// DENTRO de cada callback para evitar escopo compartilhado/ReferenceError.

// Disparador ao CRIAR tarefa
onRecordAfterCreateSuccess(function (e) {
  function normalizarStatus(s) {
    if (!s) return 'triagem'
    var val = String(s).toLowerCase().trim()
    if (val === 'concluida') return 'concluido'
    return val
  }

  function labelStatus(s) {
    var k = normalizarStatus(s)
    if (k === 'triagem') return 'Triagem'
    if (k === 'a_fazer') return 'A Fazer'
    if (k === 'em_andamento') return 'Em Andamento'
    if (k === 'bloqueado') return 'Bloqueado'
    if (k === 'concluido') return 'Concluído'
    return s || 'Triagem'
  }

  function parseParceiroIds(raw) {
    if (!raw) return []
    try {
      var p = typeof raw === 'string' ? JSON.parse(raw) : raw
      if (Array.isArray(p)) {
        return p
          .map(function (x) {
            return String(x).trim()
          })
          .filter(Boolean)
      }
    } catch (_) {}
    return []
  }

  function resolverEnvolvidos(tarefa) {
    var envolvidos = []
    var vistos = {}
    var respNome = (tarefa.getString ? tarefa.getString('responsavel') : tarefa.responsavel) || ''
    respNome = String(respNome).trim()

    var parceiroIds = parseParceiroIds(
      tarefa.getString ? tarefa.getString('parceiros') : tarefa.parceiros,
    )

    var emailsParceiros = []
    var nomesParceiros = []
    for (var i = 0; i < parceiroIds.length; i++) {
      try {
        var pRecord = $app.findRecordById('parceiros', parceiroIds[i])
        if (pRecord) {
          var em = pRecord.getString('email')
          if (em && em.trim()) emailsParceiros.push(em.trim().toLowerCase())
          var nm = pRecord.getString('nome')
          if (nm && nm.trim()) nomesParceiros.push(nm.trim())
        }
      } catch (_) {}
    }

    for (var j = 0; j < emailsParceiros.length; j++) {
      var emailBusca = emailsParceiros[j]
      try {
        var uRecord = $app.findAuthRecordByEmail('users', emailBusca)
        if (uRecord && !vistos[uRecord.id]) {
          vistos[uRecord.id] = true
          envolvidos.push({
            id: uRecord.id,
            email: uRecord.getString('email'),
            nome: uRecord.getString('name') || uRecord.getString('email'),
            desativadas: !!uRecord.getBool('notificacoes_desativadas'),
          })
        }
      } catch (_) {}
    }

    // 18/11/2026 — CASAMENTO ESTRITO POR NOME.
    // A busca por primeiro nome fazia "Leonardo Lourenço" casar também com
    // "[ CEO ] Leonardo". Agora: nome completo primeiro; primeiro nome só se
    // houver um único candidato na base.
    function normNome(v) {
      return String(v || '')
        .replace(/^\[[^\]]+\]\s*/, '')
        .replace(/\[[^\]]*\]/g, ' ')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9 ]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase()
    }

    var todosNomes = [respNome].concat(nomesParceiros).filter(Boolean)
    for (var k = 0; k < todosNomes.length; k++) {
      var n = todosNomes[k]
      var alvoNorm = normNome(n)
      if (!alvoNorm) continue

      try {
        var exatos = []
        var candidatos = $app.findRecordsByFilter('users', "id != ''", '', 500, 0)
        for (var c = 0; c < candidatos.length; c++) {
          if (normNome(candidatos[c].getString('name')) === alvoNorm) exatos.push(candidatos[c])
        }
        if (exatos.length === 0) {
          var primeiroNome = alvoNorm.split(' ')[0]
          if (primeiroNome && primeiroNome.length >= 3) {
            var porPrimeiro = []
            for (var c2 = 0; c2 < candidatos.length; c2++) {
              if (normNome(candidatos[c2].getString('name')).split(' ')[0] === primeiroNome)
                porPrimeiro.push(candidatos[c2])
            }
            if (porPrimeiro.length === 1) exatos = porPrimeiro
          }
        }
        for (var u = 0; u < exatos.length; u++) {
          var usr = exatos[u]
          if (!vistos[usr.id]) {
            vistos[usr.id] = true
            envolvidos.push({
              id: usr.id,
              email: usr.getString('email'),
              nome: usr.getString('name') || usr.getString('email'),
              desativadas: !!usr.getBool('notificacoes_desativadas'),
            })
          }
        }
      } catch (_) {}
    }

    return envolvidos
  }

  function registrarNoChat(tarefaId, texto, autorNome) {
    var tid = String(tarefaId || '').trim()
    if (!tid) return
    try {
      var col = $app.findCollectionByNameOrId('tarefas_chat')
      var reg = new Record(col)
      reg.set('tarefa_id', tid)
      reg.set('autor', autorNome || 'Sistema')
      reg.set('autor_tipo', 'portal')
      reg.set('texto', texto)
      $app.save(reg)
    } catch (err) {
      console.warn('Erro ao registrar histórico no tarefas_chat:', err)
    }
  }

  function criarNotificacao(destinatario, dados) {
    // 18/11/2026 — INSERT DIRETO: `$app.save(new Record())` dentro do
    // callback de CREATE não persistia e nenhum erro aparecia.
    try {
      var nid = $security.randomString(15)
      var agora = new DateTime().string()
      $app
        .db()
        .newQuery(
          'INSERT INTO notificacoes (id, usuario_id, usuario_email, titulo, mensagem, tipo, tarefa_id, rota, autor_nome, autor_email, lida, created, updated) ' +
            'VALUES ({:id}, {:uid}, {:uemail}, {:tit}, {:msg}, {:tipo}, {:tarefa}, {:rota}, {:anome}, {:aemail}, false, {:now}, {:now})',
        )
        .bind({
          id: nid,
          uid: String(destinatario.id || ''),
          uemail: String(destinatario.email || ''),
          tit: String(dados.titulo || '').slice(0, 250),
          msg: String(dados.mensagem || '').slice(0, 2000),
          tipo: String(dados.tipo || 'sistema'),
          tarefa: String(dados.tarefa_id || ''),
          rota: String(dados.rota || '/tarefas'),
          anome: String(dados.autor_nome || ''),
          aemail: String(dados.autor_email || ''),
          now: agora,
        })
        .execute()
      console.log(
        '[notif-sino] GRAVOU via SQL: ' +
          String(destinatario.email) +
          ' tipo=' +
          String(dados.tipo),
      )
    } catch (errSql) {
      console.log('[notif-sino] FALHA SQL: ' + String(errSql))
    }
  }

  try {
    var t = e.record
    if (!t) return e.next()

    var status = normalizarStatus(t.getString('status_kanban') || t.getString('status'))
    var resp = (t.getString('responsavel') || '').trim()
    var parceiros = parseParceiroIds(t.getString('parceiros'))
    var autor = { id: '', email: '', nome: '' }
    try {
      if (e && e.auth) {
        autor.id = String(e.auth.id || '')
        autor.email = String(e.auth.getString('email') || '')
        autor.nome =
          String(e.auth.getString('name') || '') ||
          String(e.auth.getString('nome') || '') ||
          autor.email
      }
    } catch (_ae) {}
    if (!autor.id) {
      try {
        var riA = e && e.requestInfo ? e.requestInfo() : null
        var regA = riA ? riA.auth || riA.authRecord : null
        if (regA) {
          autor.id = String(regA.id || '')
          autor.email = String(regA.getString('email') || '')
          autor.nome =
            String(regA.getString('name') || '') ||
            String(regA.getString('nome') || '') ||
            autor.email
        }
      } catch (_ae2) {}
    }
    if (!autor.nome || autor.nome === 'Sistema') {
      try {
        const evsC = $app.findRecordsByFilter(
          'tarefas_eventos',
          'tarefa_id = "' + String(t.id) + '"',
          '-created',
          1,
          0,
        )
        if (evsC && evsC.length) {
          const nomeC = String(evsC[0].getString('autor_nome') || '')
          const idC = String(evsC[0].getString('autor_id') || '')
          if (nomeC && nomeC !== 'Sistema') {
            autor.nome = nomeC
            if (!autor.id) autor.id = idC
          }
        }
      } catch (_acEv) {}
    }
    if (!autor.nome) autor.nome = 'Sistema'

    var estaNaTriagem = status === 'triagem'
    var temAtribuicao = resp.length > 0 || parceiros.length > 0
    var saiuDaTriagem = !estaNaTriagem

    if (estaNaTriagem && !temAtribuicao) return e.next()

    var tituloTarefa = t.getString('titulo') || 'Sem título'

    if (saiuDaTriagem || temAtribuicao) {
      var tipoEvento = saiuDaTriagem ? 'tarefa_triagem' : 'tarefa_atribuicao'
      var textoMudanca = saiuDaTriagem
        ? 'Tarefa iniciada diretamente na fase "' + labelStatus(status) + '"'
        : 'Tarefa criada com atribuição de responsável'

      registrarNoChat(t.id, '📌 ' + textoMudanca + ' por ' + autor.nome + '.', autor.nome)

      var envolvidos = resolverEnvolvidos(t)
      for (var i = 0; i < envolvidos.length; i++) {
        var env = envolvidos[i]
        if (env.id && autor.id && env.id === autor.id) continue
        if (env.email && autor.email && env.email.toLowerCase() === autor.email.toLowerCase())
          continue

        if (!env.desativadas) {
          criarNotificacao(env, {
            titulo: 'Nova tarefa atribuída: ' + tituloTarefa,
            mensagem:
              autor.nome +
              ' atribuiu a tarefa "' +
              tituloTarefa +
              '" na fase "' +
              labelStatus(status) +
              '".',
            tipo: tipoEvento,
            tarefa_id: t.id,
            rota: '/tarefas',
            autor_nome: autor.nome,
            autor_email: autor.email,
          })
        }
      }
    }
  } catch (err) {
    console.warn('Erro no hook onRecordAfterCreateSuccess de tarefas:', err)
  } finally {
    return e.next()
  }
}, 'tarefas')

// Disparador ao ATUALIZAR tarefa (mudança de status, atribuição ou saída de triagem)
onRecordAfterUpdateSuccess(function (e) {
  function normalizarStatus(s) {
    if (!s) return 'triagem'
    var val = String(s).toLowerCase().trim()
    if (val === 'concluida') return 'concluido'
    return val
  }

  function labelStatus(s) {
    var k = normalizarStatus(s)
    if (k === 'triagem') return 'Triagem'
    if (k === 'a_fazer') return 'A Fazer'
    if (k === 'em_andamento') return 'Em Andamento'
    if (k === 'bloqueado') return 'Bloqueado'
    if (k === 'concluido') return 'Concluído'
    return s || 'Triagem'
  }

  function parseParceiroIds(raw) {
    if (!raw) return []
    try {
      var p = typeof raw === 'string' ? JSON.parse(raw) : raw
      if (Array.isArray(p)) {
        return p
          .map(function (x) {
            return String(x).trim()
          })
          .filter(Boolean)
      }
    } catch (_) {}
    return []
  }

  function resolverEnvolvidos(tarefa) {
    var envolvidos = []
    var vistos = {}
    var respNome = (tarefa.getString ? tarefa.getString('responsavel') : tarefa.responsavel) || ''
    respNome = String(respNome).trim()

    var parceiroIds = parseParceiroIds(
      tarefa.getString ? tarefa.getString('parceiros') : tarefa.parceiros,
    )

    var emailsParceiros = []
    var nomesParceiros = []
    for (var i = 0; i < parceiroIds.length; i++) {
      try {
        var pRecord = $app.findRecordById('parceiros', parceiroIds[i])
        if (pRecord) {
          var em = pRecord.getString('email')
          if (em && em.trim()) emailsParceiros.push(em.trim().toLowerCase())
          var nm = pRecord.getString('nome')
          if (nm && nm.trim()) nomesParceiros.push(nm.trim())
        }
      } catch (_) {}
    }

    for (var j = 0; j < emailsParceiros.length; j++) {
      var emailBusca = emailsParceiros[j]
      try {
        var uRecord = $app.findAuthRecordByEmail('users', emailBusca)
        if (uRecord && !vistos[uRecord.id]) {
          vistos[uRecord.id] = true
          envolvidos.push({
            id: uRecord.id,
            email: uRecord.getString('email'),
            nome: uRecord.getString('name') || uRecord.getString('email'),
            desativadas: !!uRecord.getBool('notificacoes_desativadas'),
          })
        }
      } catch (_) {}
    }

    function normNome(v) {
      return String(v || '')
        .replace(/^\[[^\]]+\]\s*/, '')
        .replace(/\[[^\]]*\]/g, ' ')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9 ]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase()
    }

    var todosNomes = [respNome].concat(nomesParceiros).filter(Boolean)
    for (var k = 0; k < todosNomes.length; k++) {
      var alvoNorm = normNome(todosNomes[k])
      if (!alvoNorm) continue

      try {
        var exatos = []
        var candidatos = $app.findRecordsByFilter('users', "id != ''", '', 500, 0)
        for (var c = 0; c < candidatos.length; c++) {
          if (normNome(candidatos[c].getString('name')) === alvoNorm) exatos.push(candidatos[c])
        }
        if (exatos.length === 0) {
          var primeiroNome = alvoNorm.split(' ')[0]
          if (primeiroNome && primeiroNome.length >= 3) {
            var porPrimeiro = []
            for (var c2 = 0; c2 < candidatos.length; c2++) {
              if (normNome(candidatos[c2].getString('name')).split(' ')[0] === primeiroNome)
                porPrimeiro.push(candidatos[c2])
            }
            if (porPrimeiro.length === 1) exatos = porPrimeiro
          }
        }
        for (var u = 0; u < exatos.length; u++) {
          var usr = exatos[u]
          if (!vistos[usr.id]) {
            vistos[usr.id] = true
            envolvidos.push({
              id: usr.id,
              email: usr.getString('email'),
              nome: usr.getString('name') || usr.getString('email'),
              desativadas: !!usr.getBool('notificacoes_desativadas'),
            })
          }
        }
      } catch (_) {}
    }

    return envolvidos
  }

  function registrarNoChat(tarefaId, texto, autorNome) {
    var tid = String(tarefaId || '').trim()
    if (!tid) return
    try {
      var col = $app.findCollectionByNameOrId('tarefas_chat')
      var reg = new Record(col)
      reg.set('tarefa_id', tid)
      reg.set('autor', String(autorNome || '') || 'Sistema')
      reg.set('autor_tipo', 'portal')
      reg.set('texto', texto)
      $app.save(reg)
    } catch (err) {
      console.warn('Erro ao registrar histórico no tarefas_chat:', err)
    }
  }

  function criarNotificacao(destinatario, dados) {
    try {
      var col = $app.findCollectionByNameOrId('notificacoes')
      var reg = new Record(col)
      reg.set('usuario_id', destinatario.id || '')
      reg.set('usuario_email', destinatario.email || '')
      reg.set('titulo', dados.titulo)
      reg.set('mensagem', dados.mensagem)
      reg.set('tipo', dados.tipo)
      reg.set('tarefa_id', dados.tarefa_id)
      reg.set('rota', dados.rota || '/tarefas')
      reg.set('autor_nome', dados.autor_nome)
      reg.set('autor_email', dados.autor_email)
      reg.set('lida', false)
      $app.save(reg)
    } catch (err) {
      console.warn('Erro ao criar registro em notificacoes:', err)
    }
  }

  try {
    var t = e.record
    if (!t) return e.next()
    var orig = e.record.original()
    if (!orig) return e.next()

    var statusAntigo = normalizarStatus(orig.getString('status_kanban') || orig.getString('status'))
    var statusNovo = normalizarStatus(t.getString('status_kanban') || t.getString('status'))

    var respAntigo = (orig.getString('responsavel') || '').trim()
    var respNovo = (t.getString('responsavel') || '').trim()

    var parcAntigos = parseParceiroIds(orig.getString('parceiros'))
    var parcNovos = parseParceiroIds(t.getString('parceiros'))

    var statusMudou = statusAntigo !== statusNovo
    var respMudou = respAntigo !== respNovo
    var parceirosMudou = JSON.stringify(parcAntigos.sort()) !== JSON.stringify(parcNovos.sort())

    function txt(reg, campo) {
      try {
        var v = reg.getString ? reg.getString(campo) : reg[campo]
        return v === null || v === undefined ? '' : String(v).trim()
      } catch (_) {
        return ''
      }
    }

    // 18/11/2026 — subtarefa e anexo não disparam e-mail (custo de 7 s por clique)
    var camposVigiados = [
      ['titulo', 'título'],
      ['descricao', 'descrição'],
      ['prazo', 'prazo'],
      ['prioridade_p', 'prioridade'],
      ['recorrencia', 'recorrência'],
      ['empresa', 'empresa'],
    ]

    var mudancas = []
    for (var ci = 0; ci < camposVigiados.length; ci++) {
      var campoC = camposVigiados[ci][0]
      var rotuloC = camposVigiados[ci][1]
      var aC = txt(orig, campoC)
      var bC = txt(t, campoC)
      if (aC !== bC) {
        if (!aC && bC) mudancas.push(rotuloC + ' definido')
        else if (aC && !bC) mudancas.push(rotuloC + ' removido')
        else mudancas.push(rotuloC + ' alterado')
      }
    }

    if (!statusMudou && !respMudou && !parceirosMudou && !mudancas.length) {
      return e.next()
    }

    var autor = { id: '', email: '', nome: '' }
    try {
      if (e && e.auth) {
        autor.id = String(e.auth.id || '')
        autor.email = String(e.auth.getString('email') || '')
        autor.nome =
          String(e.auth.getString('name') || '') ||
          String(e.auth.getString('nome') || '') ||
          autor.email
      }
    } catch (_au) {}
    if (!autor.id) {
      try {
        var riU2 = e && e.requestInfo ? e.requestInfo() : null
        var regU = riU2 ? riU2.auth || riU2.authRecord : null
        if (regU) {
          autor.id = String(regU.id || '')
          autor.email = String(regU.getString('email') || '')
          autor.nome =
            String(regU.getString('name') || '') ||
            String(regU.getString('nome') || '') ||
            autor.email
        }
      } catch (_au2) {}
    }
    if (!autor.nome || autor.nome === 'Sistema') {
      try {
        const evs = $app.findRecordsByFilter(
          'tarefas_eventos',
          'tarefa_id = "' + String(t.id) + '"',
          '-created',
          1,
          0,
        )
        if (evs && evs.length) {
          const nomeEv = String(evs[0].getString('autor_nome') || '')
          const idEv = String(evs[0].getString('autor_id') || '')
          if (nomeEv && nomeEv !== 'Sistema') {
            autor.nome = nomeEv
            if (!autor.id) autor.id = idEv
          }
        }
      } catch (_auEv) {}
    }
    if (!autor.nome) autor.nome = 'Sistema'

    var tituloTarefa = t.getString('titulo') || 'Sem título'

    var saiuDaTriagem = statusAntigo === 'triagem' && statusNovo !== 'triagem'

    var partesMudanca = []
    if (saiuDaTriagem) {
      partesMudanca.push('saiu da Triagem e entrou em "' + labelStatus(statusNovo) + '"')
    } else if (statusMudou) {
      partesMudanca.push(
        'status alterado de "' +
          labelStatus(statusAntigo) +
          '" para "' +
          labelStatus(statusNovo) +
          '"',
      )
    }

    if (respMudou) {
      if (respNovo) partesMudanca.push('responsável definido como "' + respNovo + '"')
      else partesMudanca.push('responsável removido')
    }

    if (parceirosMudou) {
      partesMudanca.push(
        'parceiros/contatos responsáveis atualizados (' + parcNovos.length + ' vinculados)',
      )
    }

    for (var mi = 0; mi < mudancas.length; mi++) partesMudanca.push(mudancas[mi])

    var resumoMudanca = partesMudanca.join('; ')

    registrarNoChat(t.id, '⚡ ' + resumoMudanca + ' por ' + autor.nome + '.', autor.nome)

    var envolvidos = resolverEnvolvidos(t)
    var notificados = {}

    var tipoNotif = statusMudou ? 'tarefa_status' : 'tarefa_atribuicao'
    var tituloNotif = statusMudou
      ? 'Mudança de status: ' + tituloTarefa
      : 'Atribuição atualizada: ' + tituloTarefa

    var corpoMensagem =
      autor.nome + ' alterou a tarefa "' + tituloTarefa + '": ' + resumoMudanca + '.'

    for (var i = 0; i < envolvidos.length; i++) {
      var env = envolvidos[i]
      var chave = env.id || env.email
      if (!chave || notificados[chave]) continue

      if (env.id && autor.id && env.id === autor.id) continue
      if (env.email && autor.email && env.email.toLowerCase() === autor.email.toLowerCase())
        continue

      notificados[chave] = true

      if (!env.desativadas) {
        criarNotificacao(env, {
          titulo: tituloNotif,
          mensagem: corpoMensagem,
          tipo: tipoNotif,
          tarefa_id: t.id,
          rota: '/tarefas',
          autor_nome: autor.nome,
          autor_email: autor.email,
        })
      }
    }
  } catch (err) {
    console.warn('Erro no hook onRecordAfterUpdateSuccess de tarefas:', err)
  } finally {
    return e.next()
  }
}, 'tarefas')

// ============================================================================
// NOTIFICAÇÕES DE COTAÇÕES — item (c) da TAREFA COTAÇÃO (11/12/2026)
// ============================================================================
//
// POR QUE ESTE BLOCO VIVE AQUI E NÃO EM `cotacoes_notificacoes.js`:
// o arquivo novo não foi carregado pelo deploy — medi com um PATCH de status
// em cotação real e não houve sino, nem e-mail, nem linha de log. Anexar a um
// arquivo que JÁ está carregado (este) é o caminho que funcionou duas vezes
// hoje (a rota de centros de resultado e a de vínculos).
//
// O QUE FAZ: replica o alerta de `tarefas` para `cotacoes`.
//   · destinatários: responsaveis_ids + aprovador_ids + contatos dos parceiros
//   · canais: sino (`notificacoes`) + fila (`emails_fila`, drenada pelo cron
//     `emails_fila_enviar` a cada minuto)
//   · gatilhos: inclusão de responsável, mudança de status, mudança de prazo
//   · respeita `notificacoes_desativadas` do usuário
//
// O ALERTA DE PRAZO (D-3, D-1 e no dia) está no cron no fim deste arquivo.
// ============================================================================

onRecordAfterUpdateSuccess(function (e) {
  try {
    var antes = e.record.original()
    var agora = e.record
    if (!antes || !agora) return e.next()

    function listaIds(rec, campo) {
      var out = []
      try {
        var raw = rec.get(campo)
        if (Array.isArray(raw)) {
          for (var i = 0; i < raw.length; i++) if (raw[i]) out.push(String(raw[i]))
          return out
        }
        var s = rec.getString(campo)
        if (s) {
          var a = JSON.parse(s)
          if (Array.isArray(a)) {
            for (var j = 0; j < a.length; j++) if (a[j]) out.push(String(a[j]))
          }
        }
      } catch (_) {}
      return out
    }

    var statusAntes = String(antes.getString('status') || '')
    var statusAgora = String(agora.getString('status') || '')
    var respAntes = listaIds(antes, 'responsaveis_ids')
    var respAgora = listaIds(agora, 'responsaveis_ids')
    var aprovAntes = listaIds(antes, 'aprovador_ids')
    var aprovAgora = listaIds(agora, 'aprovador_ids')
    var prazoAntes = String(antes.getString('prazo_resposta') || '')
    var prazoAgora = String(agora.getString('prazo_resposta') || '')

    var mudouStatus = statusAntes !== statusAgora
    var mudouPrazo = prazoAntes !== prazoAgora

    var novos = []
    var i
    for (i = 0; i < respAgora.length; i++)
      if (respAntes.indexOf(respAgora[i]) < 0) novos.push(respAgora[i])
    for (i = 0; i < aprovAgora.length; i++)
      if (aprovAntes.indexOf(aprovAgora[i]) < 0) novos.push(aprovAgora[i])

    if (!mudouStatus && !mudouPrazo && novos.length === 0) return e.next()

    var cotacaoId = agora.id
    var numero = String(agora.getString('numero') || '')
    var titulo = String(agora.getString('titulo') || '')
    var empresa = String(agora.getString('empresa') || '')

    var ROT = {
      rascunho: 'Rascunho',
      aberta: 'Aberta',
      em_analise: 'Em análise',
      aguardando_aprovacao: 'Aguardando aprovação',
      aprovada: 'Aprovada',
      reprovada: 'Reprovada',
      devolvida: 'Devolvida',
      concluida: 'Concluída',
      cancelada: 'Cancelada',
    }

    var assunto = ''
    var corpo = ''
    if (novos.length > 0 && !mudouStatus) {
      assunto = 'Você foi incluído na cotação ' + numero
      corpo = 'A cotação ' + numero + ' — ' + titulo + ' agora inclui você como responsável.'
    } else if (mudouStatus) {
      assunto = 'Cotação ' + numero + ' — ' + (ROT[statusAgora] || statusAgora)
      corpo =
        'O status da cotação ' +
        numero +
        ' — ' +
        titulo +
        ' mudou para ' +
        (ROT[statusAgora] || statusAgora) +
        '.'
    } else if (mudouPrazo) {
      assunto = 'Prazo da cotação ' + numero + ' alterado'
      corpo = 'O prazo da cotação ' + numero + ' — ' + titulo + ' foi alterado.'
    } else {
      assunto = 'Cotação ' + numero + ' atualizada'
      corpo = 'A cotação ' + numero + ' — ' + titulo + ' foi atualizada.'
    }

    var destinos = {}
    function addUsuario(id) {
      var v = String(id || '')
      if (!v) return
      try {
        var u = $app.findRecordById('users', v)
        if (u.getBool('notificacoes_desativadas')) return
        var email = String(u.getString('email') || '').trim()
        if (!email || email.indexOf('@') < 0) return
        destinos[u.id] = { id: u.id, nome: u.getString('name') || email, email: email }
      } catch (_) {}
    }

    for (i = 0; i < respAgora.length; i++) addUsuario(respAgora[i])
    for (i = 0; i < aprovAgora.length; i++) addUsuario(aprovAgora[i])
    addUsuario(agora.getString('solicitante_id'))

    var extrasParceiro = []
    var parceirosIds = listaIds(agora, 'parceiros')
    for (i = 0; i < parceirosIds.length; i++) {
      var pid = parceirosIds[i]
      var achou = false
      try {
        var us = $app.findRecordsByFilter('users', 'parceiro_id = {:p}', '', 20, 0, { p: pid })
        for (var k = 0; k < us.length; k++) {
          achou = true
          addUsuario(us[k].id)
        }
      } catch (_) {}
      if (!achou) {
        try {
          var pr = $app.findRecordById('parceiros', pid)
          var mail = String(pr.getString('email') || '').trim()
          if (mail && mail.indexOf('@') > 0) {
            extrasParceiro.push({ nome: pr.getString('nome'), email: mail })
          }
        } catch (_) {}
      }
    }

    var autorId = ''
    try {
      autorId = e.auth ? e.auth.id : ''
    } catch (_) {}

    var link = 'https://portal-de-gestao-executivo-b4d94.goskip.app/cotacoes/' + cotacaoId
    var htmlBase =
      '<div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;margin:0 auto;">' +
      '<div style="background:#1B5E20;color:#fff;padding:16px 20px;border-radius:8px 8px 0 0;">' +
      '<strong style="font-size:15px;">' +
      assunto +
      '</strong></div>' +
      '<div style="padding:20px;border:1px solid #e5e7eb;border-top:0;border-radius:0 0 8px 8px;">' +
      '<p style="margin:0 0 12px;font-size:14px;color:#111827;">Olá, __NOME__.</p>' +
      '<p style="margin:0 0 16px;font-size:13px;color:#374151;">' +
      corpo +
      '</p>' +
      '<p style="margin:18px 0 0;"><a href="' +
      link +
      '" style="display:inline-block;background:#1B5E20;color:#fff;text-decoration:none;padding:10px 18px;border-radius:999px;font-size:12px;font-weight:700;">Abrir a cotação</a></p>' +
      '<p style="margin:16px 0 0;font-size:11px;color:#6B7280;">Sistema corporativo de uso restrito.</p>' +
      '</div></div>'

    var enviados = 0
    for (var idu in destinos) {
      if (!Object.prototype.hasOwnProperty.call(destinos, idu)) continue
      var d = destinos[idu]
      if (d.id === autorId) continue

      try {
        var colN = $app.findCollectionByNameOrId('notificacoes')
        var n = new Record(colN)
        n.set('usuario_id', d.id)
        n.set('usuario_email', d.email)
        n.set('titulo', assunto.slice(0, 190))
        n.set('mensagem', (corpo + (empresa ? ' (' + empresa + ')' : '')).slice(0, 900))
        n.set('tipo', 'cotacao')
        n.set('rota', '/cotacoes/' + cotacaoId)
        n.set('lida', false)
        $app.save(n)
      } catch (errN) {
        console.log('[cotacoes_notif] sino falhou: ' + String(errN).slice(0, 140))
      }

      try {
        var colF = $app.findCollectionByNameOrId('emails_fila')
        var f = new Record(colF)
        f.set('para', d.email)
        f.set('assunto', assunto.slice(0, 190))
        f.set('corpo_texto', corpo + '\n\nAbrir: ' + link)
        f.set('corpo_html', htmlBase.replace('__NOME__', d.nome))
        f.set('status', 'pendente')
        f.set('modelo', 'cotacao_atualizacao')
        f.set('tentativas', 0)
        $app.save(f)
        enviados++
      } catch (errF) {
        console.log('[cotacoes_notif] fila falhou: ' + String(errF).slice(0, 140))
      }
    }

    for (i = 0; i < extrasParceiro.length; i++) {
      var ep = extrasParceiro[i]
      try {
        var colP = $app.findCollectionByNameOrId('emails_fila')
        var fp = new Record(colP)
        fp.set('para', ep.email)
        fp.set('assunto', assunto.slice(0, 190))
        fp.set('corpo_texto', corpo + '\n\nAbrir: ' + link)
        fp.set('status', 'pendente')
        fp.set('modelo', 'cotacao_atualizacao_parceiro')
        fp.set('tentativas', 0)
        $app.save(fp)
        enviados++
      } catch (_) {}
    }

    console.log(
      '[cotacoes_notif] ' +
        cotacaoId +
        ' status=' +
        statusAgora +
        ' novos=' +
        novos.length +
        ' enviados=' +
        enviados,
    )
  } catch (err) {
    console.warn('[cotacoes_notif] erro: ' + String(err).slice(0, 200))
  }
  return e.next()
}, 'cotacoes')

// ---------------------------------------------------------------------------
// ALERTA DE VENCIMENTO DE PRAZO — D-3, D-1 e no dia (critério de Tarefas)
// Roda 08:00 BRT = 11:00 UTC.
//
// IDEMPOTÊNCIA: cada aviso grava a chave do dia na rota da notificação
// (`?aviso=cotacao:<id>:d3`). Rodar de novo no mesmo dia encontra a chave e
// não duplica — a régua é a própria notificação gravada, não uma variável em
// memória (que se perde quando o processo reinicia).
// ---------------------------------------------------------------------------
cronAdd('cotacoes_prazo_diario', '0 11 * * *', () => {
  try {
    function ymd(d) {
      function p(n) {
        return String(n).padStart(2, '0')
      }
      return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate())
    }
    function listaIds(rec, campo) {
      var out = []
      try {
        var raw = rec.get(campo)
        if (Array.isArray(raw)) {
          for (var i = 0; i < raw.length; i++) if (raw[i]) out.push(String(raw[i]))
          return out
        }
        var s = rec.getString(campo)
        if (s) {
          var a = JSON.parse(s)
          if (Array.isArray(a)) {
            for (var j = 0; j < a.length; j++) if (a[j]) out.push(String(a[j]))
          }
        }
      } catch (_) {}
      return out
    }

    var hoje = new Date()
    var marcos = [
      { dias: 3, chave: 'd3', texto: 'vence em 3 dias' },
      { dias: 1, chave: 'd1', texto: 'vence amanhã' },
      { dias: 0, chave: 'd0', texto: 'vence hoje' },
    ]

    var enviadosTotal = 0
    var jaAvisados = 0

    for (var m = 0; m < marcos.length; m++) {
      var marco = marcos[m]
      var alvo = new Date(hoje.getTime() + marco.dias * 24 * 3600 * 1000)
      var dia = ymd(alvo)

      var rows = []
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
        console.log('[cotacoes_prazo] consulta falhou: ' + String(errC).slice(0, 140))
        continue
      }

      for (var r = 0; r < rows.length; r++) {
        var cot = rows[r]
        var cotacaoId = cot.id
        var chaveDia = 'cotacao:' + cotacaoId + ':' + marco.chave
        var rotaAviso = '/cotacoes/' + cotacaoId + '?aviso=' + chaveDia

        var jaTem = false
        try {
          var ex = $app.findRecordsByFilter('notificacoes', 'rota = {:r}', '', 5, 0, {
            r: rotaAviso,
          })
          jaTem = ex.length > 0
        } catch (_) {}
        if (jaTem) {
          jaAvisados++
          continue
        }

        var numero = String(cot.getString('numero') || '')
        var titulo = String(cot.getString('titulo') || '')
        var assunto = 'Cotação ' + numero + ' ' + marco.texto
        var corpo =
          'A cotação ' +
          numero +
          ' — ' +
          titulo +
          ' ' +
          marco.texto +
          '. Providencie a resposta ou atualize o prazo.'
        var link = 'https://portal-de-gestao-executivo-b4d94.goskip.app/cotacoes/' + cotacaoId

        var destinos = {}
        function addU(id) {
          var v = String(id || '')
          if (!v) return
          try {
            var u = $app.findRecordById('users', v)
            if (u.getBool('notificacoes_desativadas')) return
            var email = String(u.getString('email') || '').trim()
            if (!email || email.indexOf('@') < 0) return
            destinos[u.id] = { id: u.id, nome: u.getString('name') || email, email: email }
          } catch (_) {}
        }

        var resp = listaIds(cot, 'responsaveis_ids')
        var aprov = listaIds(cot, 'aprovador_ids')
        for (var a1 = 0; a1 < resp.length; a1++) addU(resp[a1])
        for (var a2 = 0; a2 < aprov.length; a2++) addU(aprov[a2])
        addU(cot.getString('aprovador_id'))
        addU(cot.getString('solicitante_id'))

        var extras = []
        var pids = listaIds(cot, 'parceiros')
        for (var p1 = 0; p1 < pids.length; p1++) {
          var pidc = pids[p1]
          var tem = false
          try {
            var usc = $app.findRecordsByFilter('users', 'parceiro_id = {:p}', '', 20, 0, {
              p: pidc,
            })
            for (var u2 = 0; u2 < usc.length; u2++) {
              tem = true
              addU(usc[u2].id)
            }
          } catch (_) {}
          if (!tem) {
            try {
              var prc = $app.findRecordById('parceiros', pidc)
              var mailc = String(prc.getString('email') || '').trim()
              if (mailc && mailc.indexOf('@') > 0) {
                extras.push({ nome: prc.getString('nome'), email: mailc })
              }
            } catch (_) {}
          }
        }

        var temDestino = false
        for (var kk in destinos) {
          if (Object.prototype.hasOwnProperty.call(destinos, kk)) {
            temDestino = true
            break
          }
        }
        if (!temDestino && extras.length === 0) continue

        for (var idu in destinos) {
          if (!Object.prototype.hasOwnProperty.call(destinos, idu)) continue
          var d = destinos[idu]
          try {
            var colN = $app.findCollectionByNameOrId('notificacoes')
            var n = new Record(colN)
            n.set('usuario_id', d.id)
            n.set('usuario_email', d.email)
            n.set('titulo', assunto.slice(0, 190))
            n.set('mensagem', corpo.slice(0, 900))
            n.set('tipo', 'cotacao_prazo')
            n.set('rota', rotaAviso)
            n.set('lida', false)
            $app.save(n)
          } catch (errN) {
            console.log('[cotacoes_prazo] sino falhou: ' + String(errN).slice(0, 140))
          }

          try {
            var colF = $app.findCollectionByNameOrId('emails_fila')
            var f = new Record(colF)
            f.set('para', d.email)
            f.set('assunto', assunto.slice(0, 190))
            f.set('corpo_texto', corpo + '\n\nAbrir: ' + link)
            f.set('status', 'pendente')
            f.set('modelo', 'cotacao_prazo')
            f.set('tentativas', 0)
            $app.save(f)
            enviadosTotal++
          } catch (errF) {
            console.log('[cotacoes_prazo] fila falhou: ' + String(errF).slice(0, 140))
          }
        }

        for (var e2 = 0; e2 < extras.length; e2++) {
          try {
            var colPE = $app.findCollectionByNameOrId('emails_fila')
            var fe = new Record(colPE)
            fe.set('para', extras[e2].email)
            fe.set('assunto', assunto.slice(0, 190))
            fe.set('corpo_texto', corpo + '\n\nAbrir: ' + link)
            fe.set('status', 'pendente')
            fe.set('modelo', 'cotacao_prazo_parceiro')
            fe.set('tentativas', 0)
            $app.save(fe)
            enviadosTotal++
          } catch (_) {}
        }
      }
    }

    console.log('[cotacoes_prazo] enviados=' + enviadosTotal + ' jaAvisados=' + jaAvisados)
  } catch (err) {
    console.warn('[cotacoes_prazo] erro geral: ' + String(err).slice(0, 200))
  }
})

// ============================================================================
// EXPURGO DE NOTIFICAÇÕES — pendência 4, 22/12/2026
// ============================================================================
// O DONO: "sinos antigos de tarefa acumulados, sem expurgo".
//
// MEDIDO ANTES DE ESCREVER (rota de sync, 22/12): 1.100 registros, 245 lidos,
// 855 NÃO lidos, 497 em dez/2026 e 603 em nov/2026, ZERO acima de 90 dias.
// Então não é um problema de dado velho: é um problema de NÃO TER REGRA. A
// coleção só cresce, e sem expurgo em algum momento a lista do sino (que o
// sino do topo carrega em toda sessão) fica pesada.
//
// REGRA (conservadora, em duas partes):
//
//  1. LIDA e com mais de 90 dias -> apaga. É o caso seguro: alguém já viu e
//     o fato não é mais notícia.
//  2. NÃO lida e com mais de 180 dias -> apaga. Um sino que ninguém abriu em
//     seis meses não vai ser aberto; manter só engorda a coleção. O prazo é
//     o dobro do primeiro justamente porque não houve leitura.
//
// NUNCA apaga: registro dos últimos 90 dias (lido) ou 180 dias (não lido),
// seja qual for o tipo. Cotação e tarefa seguem a mesma regra — separar por
// tipo criaria exceção sem motivo e a tela não distingue.
//
// SEGURANÇA: teto por rodada (500) para a rodada nunca estourar o tempo do
// cron; o que sobrar fica para o dia seguinte. Contagem logada sempre, mesmo
// quando não apaga nada — sem log, "não apagou" e "não rodou" são iguais.
// ============================================================================
cronAdd('notificacoes_expurgo', '20 7 * * *', () => {
  /** mesmo portão de configuração das outras rotinas (Gestão Alertas). */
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
  if (!_deveRodar('notificacoes_expurgo', '20 7 * * *')) return

  const TETO = 500
  const DIA = 86400000
  const corteLida = new Date(Date.now() - 90 * DIA).toISOString().replace('T', ' ')
  const corteNaoLida = new Date(Date.now() - 180 * DIA).toISOString().replace('T', ' ')
  let apagadasLidas = 0
  let apagadasNaoLidas = 0
  let sobrou = 0
  try {
    // A) lidas com mais de 90 dias
    try {
      const velhasLidas = $app.findRecordsByFilter(
        'notificacoes',
        'lida = true && created < {:c}',
        'created',
        TETO,
        0,
        { c: corteLida },
      )
      if (velhasLidas.length >= TETO) sobrou = 1
      for (const r of velhasLidas) {
        try {
          $app.delete(r)
          apagadasLidas++
        } catch (_) {}
      }
    } catch (e1) {
      console.log('[notificacoes_expurgo] lidas falhou: ' + String(e1).slice(0, 120))
    }
    // B) não lidas com mais de 180 dias — teto restante
    const resta = TETO - apagadasLidas
    if (resta > 0) {
      try {
        const velhasNao = $app.findRecordsByFilter(
          'notificacoes',
          'lida != true && created < {:c}',
          'created',
          resta,
          0,
          { c: corteNaoLida },
        )
        if (velhasNao.length >= resta) sobrou = 1
        for (const r of velhasNao) {
          try {
            $app.delete(r)
            apagadasNaoLidas++
          } catch (_) {}
        }
      } catch (e2) {
        console.log('[notificacoes_expurgo] nao lidas falhou: ' + String(e2).slice(0, 120))
      }
    }
    console.log(
      '[notificacoes_expurgo] lidas>90d=' +
        apagadasLidas +
        ' naoLidas>180d=' +
        apagadasNaoLidas +
        ' restam=' +
        ($app.countRecords('notificacoes') || 0) +
        (sobrou ? ' (teto atingido, segue amanha)' : ''),
    )
  } catch (err) {
    console.log('[notificacoes_expurgo] erro geral: ' + String(err).slice(0, 180))
  }
})
