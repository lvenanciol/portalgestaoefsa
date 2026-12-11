// ============================================================================
// NOTIFICAÇÕES DE COTAÇÕES — itens (b) e (c) da TAREFA COTAÇÃO (11/12/2026)
// ============================================================================
//
// PEDIDO DO DONO:
//   b) permitir anexar qualquer tipo de arquivo na tela de cotações;
//   c) enviar alertas/notificações aos "responsáveis" e "parceiros/contatos"
//      nos MESMOS moldes e critérios do alerta da tela "tarefas", incluindo
//      alertas de vencimento de prazos.
//
// DECISÃO DO DONO sobre o alerta de prazo:
//   · quem recebe → responsaveis_ids + aprovador_ids + contatos dos parceiros
//   · quando      → D-3, D-1 e no dia (mesmo critério de Tarefas)
//
// COMO O ALERTA DE TAREFAS FUNCIONA (e que eu repliquei aqui):
//   1. grava em `notificacoes` (o sino da Central de Controle);
//   2. enfileira em `emails_fila` (o cron `emails_fila_enviar` drena a cada
//      minuto — NÃO se envia e-mail dentro do hook, senão a transação segura o
//      request);
//   3. respeita `notificacoes_desativadas` do usuário e a matriz
//      `email_notificacoes` de Integrações.
//
// IDEMPOTÊNCIA DO PRAZO: cada alerta grava em `notificacoes` com uma
// `chave_dia` própria (cotacao:<id>:<d-3|d-1|d0>). Rodar o cron duas vezes no
// mesmo dia não duplica, porque a segunda encontra a chave.
//
// REGRA DO JSVM: tudo dentro do callback — nada declarado no topo (callbacks
// rodam em pools de VM separados e não enxergam o escopo do arquivo).
// ============================================================================

// ---------------------------------------------------------------------------
// ALERTA DE MUDANÇA NA COTAÇÃO (criação, alteração, decisão)
// Dispara quando responsável, aprovadores, status ou prazo mudam.
// ---------------------------------------------------------------------------
onRecordAfterUpdateSuccess((e) => {
  try {
    const antes = e.record.original()
    const agora = e.record
    if (!antes || !agora) return e.next()

    const statusAntes = String(antes.getString('status') || '')
    const statusAgora = String(agora.getString('status') || '')

    function listaIds(rec, campo) {
      const out = []
      try {
        const raw = rec.get(campo)
        if (Array.isArray(raw)) return raw.map(String).filter(Boolean)
        const s = rec.getString(campo)
        if (s) {
          const a = JSON.parse(s)
          if (Array.isArray(a)) return a.map(String).filter(Boolean)
        }
      } catch (_) {}
      return out
    }

    const respAntes = listaIds(antes, 'responsaveis_ids')
    const respAgora = listaIds(agora, 'responsaveis_ids')
    const aprovAntes = listaIds(antes, 'aprovador_ids')
    const aprovAgora = listaIds(agora, 'aprovador_ids')
    const prazoAntes = String(antes.getString('prazo_resposta') || '')
    const prazoAgora = String(agora.getString('prazo_resposta') || '')
    const tituloAntes = String(antes.getString('titulo') || '')
    const tituloAgora = String(agora.getString('titulo') || '')

    const mudouStatus = statusAntes !== statusAgora
    const mudouPrazo = prazoAntes !== prazoAgora
    const mudouTitulo = tituloAntes !== tituloAgora

    const novos = []
    for (const id of respAgora) if (respAntes.indexOf(id) < 0) novos.push(id)
    for (const id of aprovAgora) if (aprovAntes.indexOf(id) < 0) novos.push(id)

    if (!mudouStatus && !mudouPrazo && !mudouTitulo && novos.length === 0) return e.next()

    const cotacaoId = agora.id
    const numero = String(agora.getString('numero') || '')
    const titulo = String(agora.getString('titulo') || '')
    const empresa = String(agora.getString('empresa') || '')

    let assunto = ''
    let corpo = ''
    if (novos.length > 0 && !mudouStatus) {
      assunto = 'Você foi incluído na cotação ' + numero
      corpo = 'A cotação ' + numero + ' — ' + titulo + ' agora inclui você como responsável.'
    } else if (mudouStatus) {
      const ROT = {
        aberta: 'Aberta',
        em_analise: 'Em análise',
        aguardando_aprovacao: 'Aguardando aprovação',
        aprovada: 'Aprovada',
        reprovada: 'Reprovada',
        devolvida: 'Devolvida',
        concluida: 'Concluída',
        cancelada: 'Cancelada',
        rascunho: 'Rascunho',
      }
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

    // ---- destinatários: responsáveis + aprovadores + contatos dos parceiros ----
    const destinos = {}
    function addUsuario(id) {
      const v = String(id || '')
      if (!v) return
      try {
        const u = $app.findRecordById('users', v)
        if (u.getBool('notificacoes_desativadas')) return
        const email = String(u.getString('email') || '').trim()
        if (!email || email.indexOf('@') < 0) return
        destinos[u.id] = {
          id: u.id,
          nome: u.getString('name') || email,
          email: email,
        }
      } catch (_) {}
    }

    for (const id of respAgora) addUsuario(id)
    for (const id of aprovAgora) addUsuario(id)

    // contatos dos parceiros: usuário ligado ao parceiro e, se não houver,
    // o e-mail do próprio parceiro
    let parceirosIds = []
    try {
      const raw = agora.get('parceiros')
      if (Array.isArray(raw)) parceirosIds = raw.map(String)
      else {
        const s = agora.getString('parceiros')
        if (s) {
          const a = JSON.parse(s)
          if (Array.isArray(a)) parceirosIds = a.map(String)
        }
      }
    } catch (_) {}

    const extrasParceiro = []
    for (const pid of parceirosIds) {
      let achou = false
      try {
        const us = $app.findRecordsByFilter('users', 'parceiro_id = {:p}', '', 20, 0, { p: pid })
        for (const u of us) {
          achou = true
          addUsuario(u.id)
        }
      } catch (_) {}
      if (!achou) {
        try {
          const p = $app.findRecordById('parceiros', pid)
          const email = String(p.getString('email') || '').trim()
          if (email && email.indexOf('@') > 0) {
            extrasParceiro.push({ nome: p.getString('nome'), email: email })
          }
        } catch (_) {}
      }
    }

    const autores = {}
    try {
      autores[e.auth ? e.auth.id : ''] = 1
    } catch (_) {}

    // ---- grava sino + fila ----
    const link = 'https://portal-de-gestao-executivo-b4d94.goskip.app/cotacoes/' + cotacaoId

    for (const id of Object.keys(destinos)) {
      const d = destinos[id]
      if (autores[d.id]) continue
      try {
        const colN = $app.findCollectionByNameOrId('notificacoes')
        const n = new Record(colN)
        n.set('usuario_id', d.id)
        n.set('usuario_email', d.email)
        n.set('titulo', assunto.slice(0, 190))
        n.set('mensagem', corpo.slice(0, 900) + ' (' + empresa + ')')
        n.set('tipo', 'cotacao')
        n.set('rota', '/cotacoes/' + cotacaoId)
        n.set('lida', false)
        $app.save(n)
      } catch (errN) {
        console.log('[cotacoes_notif] sino falhou: ' + String(errN).slice(0, 140))
      }

      try {
        const colF = $app.findCollectionByNameOrId('emails_fila')
        const f = new Record(colF)
        f.set('para', d.email)
        f.set('assunto', assunto.slice(0, 190))
        f.set(
          'corpo_texto',
          corpo + '\n\nAbrir: ' + link + '\n\nSistema corporativo de uso restrito.',
        )
        f.set(
          'corpo_html',
          '<div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;margin:0 auto;">' +
            '<div style="background:#1B5E20;color:#fff;padding:16px 20px;border-radius:8px 8px 0 0;">' +
            '<strong style="font-size:15px;">' +
            assunto +
            '</strong></div>' +
            '<div style="padding:20px;border:1px solid #e5e7eb;border-top:0;border-radius:0 0 8px 8px;">' +
            '<p style="margin:0 0 12px;font-size:14px;color:#111827;">Olá, ' +
            d.nome +
            '.</p>' +
            '<p style="margin:0 0 16px;font-size:13px;color:#374151;">' +
            corpo +
            '</p>' +
            '<p style="margin:18px 0 0;"><a href="' +
            link +
            '" style="display:inline-block;background:#1B5E20;color:#fff;text-decoration:none;padding:10px 18px;border-radius:999px;font-size:12px;font-weight:700;">Abrir a cotação</a></p>' +
            '<p style="margin:16px 0 0;font-size:11px;color:#6B7280;">Sistema corporativo de uso restrito.</p>' +
            '</div></div>',
        )
        f.set('status', 'pendente')
        f.set('modelo', 'cotacao_atualizacao')
        f.set('tentativas', 0)
        $app.save(f)
      } catch (errF) {
        console.log('[cotacoes_notif] fila falhou: ' + String(errF).slice(0, 140))
      }
    }

    // parceiro sem usuário do portal: e-mail vai direto para ele
    for (const p of extrasParceiro) {
      try {
        const colF = $app.findCollectionByNameOrId('emails_fila')
        const f = new Record(colF)
        f.set('para', p.email)
        f.set('assunto', assunto.slice(0, 190))
        f.set('corpo_texto', corpo + '\n\nAbrir: ' + link)
        f.set('status', 'pendente')
        f.set('modelo', 'cotacao_atualizacao_parceiro')
        f.set('tentativas', 0)
        $app.save(f)
      } catch (_) {}
    }

    console.log(
      '[cotacoes_notif] ' +
        cotacaoId +
        ' status=' +
        statusAgora +
        ' novos=' +
        novos.length +
        ' destinos=' +
        (Object.keys(destinos).length + extrasParceiro.length),
    )
  } catch (err) {
    console.warn('[cotacoes_notif] erro: ' + String(err).slice(0, 200))
  }
  return e.next()
})

// ---------------------------------------------------------------------------
// CRON — ALERTA DE VENCIMENTO (D-3, D-1 e no dia)
// Roda 08:00 BRT = 11:00 UTC.
// ---------------------------------------------------------------------------
cronAdd('cotacoes_prazo_diario', '0 11 * * *', () => {
  try {
    const base = 'https://portal-de-gestao-executivo-b4d94.goskip.app'
    const hoje = new Date()
    const ymd = function (d) {
      const p = function (n) {
        return String(n).padStart(2, '0')
      }
      return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate())
    }

    const marcos = [
      { dias: 3, chave: 'd3', texto: 'vence em 3 dias' },
      { dias: 1, chave: 'd1', texto: 'vence amanhã' },
      { dias: 0, chave: 'd0', texto: 'vence hoje' },
    ]

    let enviados = 0
    let pulados = 0

    for (const m of marcos) {
      const alvo = new Date(hoje.getTime() + m.dias * 24 * 3600 * 1000)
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
      } catch (err) {
        console.log('[cotacoes_prazo] consulta falhou: ' + String(err).slice(0, 140))
        continue
      }

      for (const cot of rows) {
        const cotacaoId = cot.id
        const chaveDia = 'cotacao:' + cotacaoId + ':' + m.chave

        // idempotência: já avisou hoje?
        let jaAvisou = false
        try {
          const existentes = $app.findRecordsByFilter(
            'notificacoes',
            'rota = {:r} && tipo = "cotacao_prazo"',
            '',
            200,
            0,
            { r: '/cotacoes/' + cotacaoId + '?aviso=' + chaveDia },
          )
          jaAvisou = existentes.length > 0
        } catch (_) {}
        if (jaAvisou) {
          pulados++
          continue
        }

        const numero = String(cot.getString('numero') || '')
        const titulo = String(cot.getString('titulo') || '')
        const assunto = 'Cotação ' + numero + ' ' + m.texto
        const corpo =
          'A cotação ' +
          numero +
          ' — ' +
          titulo +
          ' ' +
          m.texto +
          '. Providencie a resposta ou atualize o prazo.'

        // destinatários: responsáveis + aprovadores + contatos dos parceiros
        const destinos = {}
        function addU(id) {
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
        function listaIds(rec, campo) {
          try {
            const raw = rec.get(campo)
            if (Array.isArray(raw)) return raw.map(String).filter(Boolean)
            const s = rec.getString(campo)
            if (s) {
              const a = JSON.parse(s)
              if (Array.isArray(a)) return a.map(String).filter(Boolean)
            }
          } catch (_) {}
          return []
        }

        for (const id of listaIds(cot, 'responsaveis_ids')) addU(id)
        for (const id of listaIds(cot, 'aprovador_ids')) addU(id)
        addU(cot.getString('aprovador_id'))
        addU(cot.getString('solicitante_id'))

        const extras = []
        for (const pid of listaIds(cot, 'parceiros')) {
          let achou = false
          try {
            const us = $app.findRecordsByFilter('users', 'parceiro_id = {:p}', '', 20, 0, {
              p: pid,
            })
            for (const u of us) {
              achou = true
              addU(u.id)
            }
          } catch (_) {}
          if (!achou) {
            try {
              const p = $app.findRecordById('parceiros', pid)
              const email = String(p.getString('email') || '').trim()
              if (email && email.indexOf('@') > 0)
                extras.push({ nome: p.getString('nome'), email: email })
            } catch (_) {}
          }
        }

        if (Object.keys(destinos).length === 0 && extras.length === 0) continue

        const link = base + '/cotacoes/' + cotacaoId

        for (const id of Object.keys(destinos)) {
          const d = destinos[id]
          try {
            const colN = $app.findCollectionByNameOrId('notificacoes')
            const n = new Record(colN)
            n.set('usuario_id', d.id)
            n.set('usuario_email', d.email)
            n.set('titulo', assunto.slice(0, 190))
            n.set('mensagem', corpo.slice(0, 900))
            n.set('tipo', 'cotacao_prazo')
            // a rota carrega a chave do aviso: é o que impede duplicar no dia
            n.set('rota', '/cotacoes/' + cotacaoId + '?aviso=' + chaveDia)
            n.set('lida', false)
            $app.save(n)
          } catch (errN) {
            console.log('[cotacoes_prazo] sino falhou: ' + String(errN).slice(0, 140))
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
            console.log('[cotacoes_prazo] fila falhou: ' + String(errF).slice(0, 140))
          }
        }

        for (const p of extras) {
          try {
            const colF = $app.findCollectionByNameOrId('emails_fila')
            const f = new Record(colF)
            f.set('para', p.email)
            f.set('assunto', assunto.slice(0, 190))
            f.set('corpo_texto', corpo + '\n\nAbrir: ' + link)
            f.set('status', 'pendente')
            f.set('modelo', 'cotacao_prazo_parceiro')
            f.set('tentativas', 0)
            $app.save(f)
            enviados++
          } catch (_) {}
        }
      }
    }

    console.log('[cotacoes_prazo] enviados=' + enviados + ' jaAvisados=' + pulados)
  } catch (err) {
    console.warn('[cotacoes_prazo] erro geral: ' + String(err).slice(0, 200))
  }
})
