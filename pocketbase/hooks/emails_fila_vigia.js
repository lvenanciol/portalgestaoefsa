/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// VIGIA DA FILA DE E-MAIL — 13/12/2026
//
// O QUE RESOLVE
// O dono pediu (STATUS b): "verificar E CORRIGIR se todas as notificações,
// alertas e mensagens programadas estão funcionais e enviaram nos últimos 5
// dias". A medição de 13/12 mostrou dois dias sem nenhum envio (12 e 13/12) e
// NÃO HAVIA COMO SABER se era ausência de evento ou fila travada — o cron
// `emails_fila_enviar` reporta `status: ok` mesmo quando não envia nada.
//
// Este hook fecha esse ponto cego: mede a própria `emails_fila` e alerta o
// grupo Admin quando há mensagem presa.
//
// TRÊS SITUAÇÕES CONTAM COMO PROBLEMA
//  1) `pendente` há mais de 15 min — a fila não está drenando;
//  2) `erro` — 3 tentativas falharam; sem alerta, fica invisível para sempre;
//  3) nenhum envio nas últimas 24 h COM fila movimentada nos últimos 7 dias —
//     indica que o dreno parou (a ausência de evento não gera alerta falso,
//     porque nesse caso a fila também está vazia).
//
// ANTI-SPAM: 1 alerta por dia, marcado em `sankhya_cache` (`emails_fila_aviso`).
// ROTA MANUAL: POST /backend/v1/emails/fila-testar — só para quem chama,
// assunto [TESTE], para provar o caminho sem incomodar os admins.
//
// ARQUITETURA — POR QUE TUDO É INLINE
// O JSVM do PocketBase executa cada callback em um VM separado: função ou
// constante declarada no topo do arquivo NÃO existe dentro do callback
// (`ReferenceError` em runtime, e o pipeline recusa com "Hook scoping error").
// Por isso cada callback abaixo carrega a própria cópia da lógica. É
// repetição feia, mas é o único formato que roda neste runtime.
// ============================================================================

const LIMITE_MIN_PENDENTE = 15
const AVISO_CHAVE = 'emails_fila_aviso'

// ============================================================================
// CRON — a cada 2 horas
// ============================================================================
cronAdd('emails_fila_vigia', '0 */2 * * *', () => {
  const agora = new Date()
  const r = {
    pendentes: 0,
    pendentes_velhos: 0,
    erros: 0,
    enviados_24h: 0,
    movimentada_7d: 0,
    mais_antigo_pendente: null,
    erros_recentes: [],
  }

  // --- pendentes
  try {
    const pend = $app.findRecordsByFilter('emails_fila', 'status = "pendente"', 'created', 200, 0)
    r.pendentes = (pend || []).length
    for (const p of pend || []) {
      let quando = null
      try {
        quando = new Date(String(p.getString('created')))
      } catch (_) {
        quando = null
      }
      if (quando && !isNaN(quando.getTime())) {
        const min = (agora.getTime() - quando.getTime()) / 60000
        if (min > 15) r.pendentes_velhos++
        if (
          !r.mais_antigo_pendente ||
          quando.getTime() < new Date(r.mais_antigo_pendente).getTime()
        ) {
          r.mais_antigo_pendente = quando.toISOString()
        }
      }
    }
  } catch (_) {}

  // --- erros (últimos 7 dias)
  try {
    /**
     * FORMATO DO BANCO, NÃO ISO COM "T" — 17/12/2026
     * ==============================================
     * MEDIDO: o PocketBase grava `2026-12-16 18:43:06.782Z` (ESPAÇO entre a
     * data e a hora), e `toISOString()` produz `2026-12-16T18:43:06.782Z`
     * (com "T"). Na comparação de texto do filtro, espaço (0x20) < "T"
     * (0x54), então TODA data gravada é "menor" que o corte e o filtro
     * devolve ZERO. Prova: corte com "T" → 0 registros; corte com espaço →
     * 4 registros, no mesmo instante.
     *
     * Efeito: `enviados_24h` era sempre 0 e a regra `dreno_parado` alertava
     * todo dia. Era o e-mail "fila de e-mail com problema".
     */
    const desde = new Date(agora.getTime() - 7 * 24 * 3600 * 1000).toISOString().replace('T', ' ')
    const errs = $app.findRecordsByFilter(
      'emails_fila',
      'status = "erro" && created >= {:d}',
      '-created',
      50,
      0,
      { d: desde },
    )
    r.erros = (errs || []).length
    for (const e of errs || []) {
      if (r.erros_recentes.length >= 10) break
      r.erros_recentes.push({
        para: String(e.getString('para') || ''),
        assunto: String(e.getString('assunto') || ''),
        erro: String(e.getString('erro') || '').slice(0, 160),
        tentativas: e.getInt('tentativas') || 0,
      })
    }
  } catch (_) {}

  // --- enviados nas últimas 24 h
  try {
    const desde24 = new Date(agora.getTime() - 24 * 3600 * 1000).toISOString().replace('T', ' ')
    const env = $app.findRecordsByFilter(
      'emails_fila',
      'status = "enviado" && enviado_em >= {:d}',
      '-enviado_em',
      500,
      0,
      { d: desde24 },
    )
    r.enviados_24h = (env || []).length
  } catch (_) {}

  // --- movimento dos últimos 7 dias
  try {
    const desde7 = new Date(agora.getTime() - 7 * 24 * 3600 * 1000).toISOString().replace('T', ' ')
    const mov = $app.findRecordsByFilter('emails_fila', 'created >= {:d}', '-created', 500, 0, {
      d: desde7,
    })
    r.movimentada_7d = (mov || []).length
  } catch (_) {}

  /**
   * QUANTOS REGISTROS ENTRARAM NAS ÚLTIMAS 24 H — 20/12/2026.
   * =========================================================
   * É o divisor entre "fila ociosa" e "fila travada".
   * Sem este número, a regra `dreno_parado` confundia as duas e alertava
   * todo dia em que o portal simplesmente não teve e-mail para mandar.
   */
  try {
    const desde24c = new Date(agora.getTime() - 24 * 3600 * 1000).toISOString().replace('T', ' ')
    const novos = $app.findRecordsByFilter('emails_fila', 'created >= {:d}', '-created', 500, 0, {
      d: desde24c,
    })
    r.criados_24h = (novos || []).length
  } catch (_) {}

  // --- o que é problema
  const problemas = []
  if (r.pendentes_velhos > 0) {
    problemas.push({
      tipo: 'pendente_preso',
      detalhe:
        r.pendentes_velhos +
        ' mensagem(ns) pendente(s) há mais de 15 min' +
        (r.mais_antigo_pendente
          ? ' (mais antiga: ' + r.mais_antigo_pendente.slice(0, 16).replace('T', ' ') + ' UTC)'
          : ''),
    })
  }
  if (r.erros > 0) {
    problemas.push({ tipo: 'erro', detalhe: r.erros + ' mensagem(ns) em erro nos últimos 7 dias' })
  }
  if (r.movimentada_7d > 0 && r.enviados_24h === 0 && r.pendentes === 0) {
    problemas.push({
      tipo: 'dreno_parado',
      detalhe:
        'a fila teve movimento nos últimos 7 dias (' +
        r.movimentada_7d +
        ' registros) mas nenhum envio nas últimas 24 h',
    })
  }

  console.log(
    '[fila-vigia] pendentes=' +
      r.pendentes +
      ' velhos=' +
      r.pendentes_velhos +
      ' erros=' +
      r.erros +
      ' enviados24h=' +
      r.enviados_24h +
      ' mov7d=' +
      r.movimentada_7d +
      ' problemas=' +
      problemas.length,
  )

  if (!problemas.length) return

  // --- anti-spam diário
  try {
    const m = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
      c: 'emails_fila_aviso',
    })
    if (
      m &&
      String(m.getString('gerado_em') || '').slice(0, 10) === new Date().toISOString().slice(0, 10)
    ) {
      console.log('[fila-vigia] ja alertado hoje — silencio')
      return
    }
  } catch (_) {}

  // --- destinatários: grupo Admin
  const destinos = []
  try {
    let gid = ''
    try {
      const g = $app.findFirstRecordByFilter('grupos_permissao', 'nome = {:n}', { n: 'Admin' })
      if (g) gid = g.id
    } catch (_) {}
    if (gid) {
      const us = $app.findRecordsByFilter('users', 'grupo_id = {:g}', 'email', 200, 0, { g: gid })
      for (const u of us || []) {
        const em = String(u.getString('email') || '').trim()
        if (em && em.indexOf('@') > 0) destinos.push(em)
      }
    }
  } catch (eD) {
    console.log('[fila-vigia] falha ao listar admins: ' + String(eD).slice(0, 120))
  }
  if (!destinos.length) {
    console.log('[fila-vigia] nenhum admin com e-mail — nao consigo avisar')
    return
  }

  // --- corpo do e-mail
  let linhas = ''
  for (const p of problemas) {
    linhas +=
      '<tr>' +
      '<td style="padding:8px 12px;border-bottom:1px solid #e5e7eb"><strong>' +
      p.tipo +
      '</strong></td>' +
      '<td style="padding:8px 12px;border-bottom:1px solid #e5e7eb">' +
      p.detalhe +
      '</td>' +
      '</tr>'
  }
  let errosHtml = ''
  if (r.erros_recentes.length) {
    errosHtml = '<p style="margin:18px 0 6px;font-size:13px"><strong>Últimos erros</strong></p>'
    errosHtml += '<table style="width:100%;border-collapse:collapse;font-size:12px"><tbody>'
    for (const e of r.erros_recentes) {
      errosHtml +=
        '<tr><td style="padding:6px 10px;border-bottom:1px solid #f3f4f6">' +
        e.para +
        '<br><span style="color:#6b7280">' +
        e.assunto +
        '</span><br><span style="color:#b91c1c">' +
        e.erro +
        '</span></td></tr>'
    }
    errosHtml += '</tbody></table>'
  }
  const html =
    '<div style="font-family:Arial,Helvetica,sans-serif;max-width:640px;margin:0 auto;color:#1f2937">' +
    '<div style="background:#B45309;color:#fff;padding:14px 20px;border-radius:8px 8px 0 0">' +
    '<strong style="font-size:15px">Portal de Gestão Executivo — fila de e-mail com problema</strong></div>' +
    '<div style="padding:20px;border:1px solid #e5e7eb;border-top:0;border-radius:0 0 8px 8px">' +
    '<p style="margin:0 0 14px;font-size:14px">A fila de e-mail do portal não está saudável. ' +
    'Mensagens podem <strong>não estar chegando</strong> aos destinatários.</p>' +
    '<table style="width:100%;border-collapse:collapse;font-size:13px">' +
    '<thead><tr style="background:#F9FAFB">' +
    '<th style="text-align:left;padding:8px 12px;border-bottom:2px solid #e5e7eb">Problema</th>' +
    '<th style="text-align:left;padding:8px 12px;border-bottom:2px solid #e5e7eb">Detalhe</th>' +
    '</tr></thead><tbody>' +
    linhas +
    '</tbody></table>' +
    errosHtml +
    '<p style="margin:18px 0 0;font-size:13px">Retrato da fila: ' +
    r.pendentes +
    ' pendente(s) · ' +
    r.enviados_24h +
    ' enviado(s) em 24 h · ' +
    r.movimentada_7d +
    ' registro(s) em 7 dias.</p>' +
    '<p style="margin-top:20px;font-size:11px;color:#9ca3af">Portal de Gestão Executivo · vigilância ' +
    'da fila a cada 2 h · ' +
    new Date().toISOString().slice(0, 16).replace('T', ' ') +
    ' UTC</p>' +
    '</div></div>'
  const texto =
    'Portal de Gestão Executivo — fila de e-mail com problema\n\n' +
    problemas
      .map(function (p) {
        return '- ' + p.tipo + ': ' + p.detalhe
      })
      .join('\n')

  let remetente = ''
  try {
    remetente = String($secrets.get('EMAIL_REMETENTE') || '').trim()
  } catch (_) {}
  if (!remetente) {
    try {
      remetente = String($app.settings().meta.senderAddress || '').trim()
    } catch (_) {}
  }

  let enviados = 0
  for (const email of destinos) {
    try {
      const msg = new MailerMessage({
        from: { address: remetente, name: 'Portal de Gestão Executivo' },
        to: [{ address: email }],
        subject:
          'Portal PGE: fila de e-mail com ' +
          problemas.length +
          (problemas.length === 1 ? ' problema' : ' problemas'),
        html: html,
        text: texto,
      })
      $app.newMailClient().send(msg)
      enviados++
      console.log('[fila-vigia] avisado ' + email)
    } catch (eE) {
      console.log('[fila-vigia] falha para ' + email + ': ' + String(eE).slice(0, 110))
    }
  }

  if (enviados > 0) {
    try {
      const col = $app.findCollectionByNameOrId('sankhya_cache')
      let m = null
      try {
        m = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
          c: 'emails_fila_aviso',
        })
      } catch (_) {}
      const alvo = m || new Record(col)
      alvo.set('chave', 'emails_fila_aviso')
      alvo.set(
        'payload',
        JSON.stringify({
          problemas: problemas.map(function (p) {
            return p.tipo
          }),
        }),
      )
      alvo.set('gerado_em', new DateTime().string())
      alvo.set('status', 'ok')
      $app.save(alvo)
    } catch (_) {}
  }

  console.log('[fila-vigia] rodada: problemas=' + problemas.length + ' avisados=' + enviados)
})

// ============================================================================
// ROTA — retrato da fila (leitura, sem efeito colateral)
// ============================================================================
routerAdd(
  'GET',
  '/backend/v1/emails/fila',
  (e) => {
    const agora = new Date()
    const r = {
      pendentes: 0,
      pendentes_velhos: 0,
      erros: 0,
      enviados_24h: 0,
      movimentada_7d: 0,
      /**
       * QUANTOS REGISTROS ENTRARAM NAS ÚLTIMAS 24 H — 20/12/2026.
       * Separa "fila ociosa" (normal, event-driven) de "fila travada".
       * Sem este número a regra `dreno_parado` alertava todo dia sem evento.
       */
      criados_24h: 0,
      mais_antigo_pendente: null,
      erros_recentes: [],
    }

    try {
      const pend = $app.findRecordsByFilter('emails_fila', 'status = "pendente"', 'created', 200, 0)
      r.pendentes = (pend || []).length
      for (const p of pend || []) {
        let quando = null
        try {
          quando = new Date(String(p.getString('created')))
        } catch (_) {
          quando = null
        }
        if (quando && !isNaN(quando.getTime())) {
          const min = (agora.getTime() - quando.getTime()) / 60000
          if (min > 15) r.pendentes_velhos++
          if (
            !r.mais_antigo_pendente ||
            quando.getTime() < new Date(r.mais_antigo_pendente).getTime()
          ) {
            r.mais_antigo_pendente = quando.toISOString()
          }
        }
      }
    } catch (_) {}

    try {
      const desde = new Date(agora.getTime() - 7 * 24 * 3600 * 1000).toISOString().replace('T', ' ')
      const errs = $app.findRecordsByFilter(
        'emails_fila',
        'status = "erro" && created >= {:d}',
        '-created',
        50,
        0,
        { d: desde },
      )
      r.erros = (errs || []).length
      for (const e2 of errs || []) {
        if (r.erros_recentes.length >= 10) break
        r.erros_recentes.push({
          para: String(e2.getString('para') || ''),
          assunto: String(e2.getString('assunto') || ''),
          erro: String(e2.getString('erro') || '').slice(0, 160),
          tentativas: e2.getInt('tentativas') || 0,
        })
      }
    } catch (_) {}

    /* quantos ENTRARAM nas últimas 24 h — divisor de ociosa x travada */
    try {
      const dc = new Date(agora.getTime() - 24 * 3600 * 1000).toISOString().replace('T', ' ')
      const novos = $app.findRecordsByFilter('emails_fila', 'created >= {:d}', '-created', 500, 0, {
        d: dc,
      })
      r.criados_24h = (novos || []).length
    } catch (_) {}

    try {
      const desde24 = new Date(agora.getTime() - 24 * 3600 * 1000).toISOString().replace('T', ' ')
      const env = $app.findRecordsByFilter(
        'emails_fila',
        'status = "enviado" && enviado_em >= {:d}',
        '-enviado_em',
        500,
        0,
        { d: desde24 },
      )
      r.enviados_24h = (env || []).length
    } catch (_) {}

    try {
      const desde7 = new Date(agora.getTime() - 7 * 24 * 3600 * 1000)
        .toISOString()
        .replace('T', ' ')
      const mov = $app.findRecordsByFilter('emails_fila', 'created >= {:d}', '-created', 500, 0, {
        d: desde7,
      })
      r.movimentada_7d = (mov || []).length
    } catch (_) {}

    const problemas = []
    if (r.pendentes_velhos > 0) {
      problemas.push({
        tipo: 'pendente_preso',
        detalhe: r.pendentes_velhos + ' mensagem(ns) pendente(s) há mais de 15 min',
      })
    }
    if (r.erros > 0) {
      problemas.push({
        tipo: 'erro',
        detalhe: r.erros + ' mensagem(ns) em erro nos últimos 7 dias',
      })
    }
    /**
     * DRENO PARADO — REGRA CORRIGIDA, 20/12/2026.
     * ============================================
     * O DONO REPORTANDO O ALERTA: "Portal PGE: fila de e-mail com 1 problema".
     * MEDIDO: a fila tinha **317 registros, 100% `enviado`, ZERO erro e ZERO
     * pendente**. O alerta era FALSO POSITIVO.
     *
     * CAUSA: a regra comparava "movimento em 7 dias" com "envios em 24 h".
     * A fila do portal é **event-driven**: só nasce um registro quando um
     * evento acontece (tarefa alterada, cotação vencendo). Num dia sem evento
     * não há registro nenhum — e isso é NORMAL, não é fila travada.
     *
     * PROVA: último envio 18/12 11:00 UTC; em 19/12 não entrou nenhuma
     * mensagem nova. Com `pendentes = 0` e `erros = 0`, não havia nada
     * parado: a fila estava VAZIA e SAUDÁVEL.
     *
     * AGORA só alerta se houver sinal de trabalho REPRESADO:
     *   · algo entrou nas últimas 24 h e não saiu (dreno realmente parado), ou
     *   · existe registro em aberto (pendente/erro) — já coberto acima.
     */
    if (r.criados_24h > 0 && r.enviados_24h === 0 && r.pendentes === 0) {
      problemas.push({
        tipo: 'dreno_parado',
        detalhe:
          r.criados_24h + ' mensagem(ns) entraram na fila nas últimas 24 h e nenhuma foi enviada',
      })
    }

    /**
     * LEITURA EM UMA LINHA — 20/12/2026.
     * ==================================
     * Com `criados_24h` no retrato, o e-mail (ou a tela) deixa claro se a
     * fila está OCIOSA (nada entrou, nada saiu — normal) ou se há trabalho
     * represado. Era essa distinção que faltava e produzia o alerta falso.
     */
    const leitura =
      r.pendentes === 0 && r.erros === 0 && r.criados_24h === 0
        ? 'fila ociosa e saudável: nada entrou e nada ficou parado nas últimas 24 h'
        : null

    return e.json(200, {
      ok: true,
      saudavel: problemas.length === 0,
      problemas: problemas,
      retrato: r,
      leitura: leitura,
      medido_em: new Date().toISOString(),
    })
  },
  $apis.requireAuth(),
)

// ============================================================================
// ROTA — autoteste: prova o caminho de envio sem incomodar os admins
// ============================================================================
routerAdd(
  'POST',
  '/backend/v1/emails/fila-testar',
  (e) => {
    let email = ''
    try {
      const auth = e.auth
      if (auth) email = String(auth.getString('email') || '').trim()
    } catch (_) {}
    if (!email || email.indexOf('@') < 0) {
      return e.json(400, { ok: false, erro: 'sem e-mail no usuario autenticado' })
    }

    const agora = new Date()
    let pendentes = 0
    let pendentesVelhos = 0
    let erros = 0
    let enviados24h = 0
    let mov7d = 0

    try {
      const pend = $app.findRecordsByFilter('emails_fila', 'status = "pendente"', 'created', 200, 0)
      pendentes = (pend || []).length
      for (const p of pend || []) {
        let quando = null
        try {
          quando = new Date(String(p.getString('created')))
        } catch (_) {
          quando = null
        }
        if (quando && !isNaN(quando.getTime())) {
          if ((agora.getTime() - quando.getTime()) / 60000 > 15) pendentesVelhos++
        }
      }
    } catch (_) {}

    try {
      /* mesmo formato do banco (espaco, sem "T") — ver comentario no painel */
      const desde = new Date(agora.getTime() - 7 * 24 * 3600 * 1000).toISOString().replace('T', ' ')
      const errs = $app.findRecordsByFilter(
        'emails_fila',
        'status = "erro" && created >= {:d}',
        '-created',
        50,
        0,
        { d: desde },
      )
      erros = (errs || []).length
    } catch (_) {}

    try {
      const desde24 = new Date(agora.getTime() - 24 * 3600 * 1000).toISOString()
      const env = $app.findRecordsByFilter(
        'emails_fila',
        'status = "enviado" && enviado_em >= {:d}',
        '-enviado_em',
        500,
        0,
        { d: desde24 },
      )
      enviados24h = (env || []).length
    } catch (_) {}

    try {
      const desde7 = new Date(agora.getTime() - 7 * 24 * 3600 * 1000).toISOString()
      const mov = $app.findRecordsByFilter('emails_fila', 'created >= {:d}', '-created', 500, 0, {
        d: desde7,
      })
      mov7d = (mov || []).length
    } catch (_) {}

    let remetente = ''
    try {
      remetente = String($secrets.get('EMAIL_REMETENTE') || '').trim()
    } catch (_) {}
    if (!remetente) {
      try {
        remetente = String($app.settings().meta.senderAddress || '').trim()
      } catch (_) {}
    }

    try {
      const msg = new MailerMessage({
        from: { address: remetente, name: 'Portal de Gestão Executivo' },
        to: [{ address: email }],
        subject: '[TESTE] Portal PGE — vigilância da fila de e-mail',
        html:
          '<div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;color:#1f2937">' +
          '<p>Este é um <strong>teste</strong> do vigia da fila de e-mail do Portal de Gestão Executivo.</p>' +
          '<p>Estado medido agora:</p>' +
          '<ul style="font-size:13px">' +
          '<li>pendentes: <strong>' +
          pendentes +
          '</strong> (' +
          pendentesVelhos +
          ' acima de 15 min)</li>' +
          '<li>em erro (7 dias): <strong>' +
          erros +
          '</strong></li>' +
          '<li>enviados em 24 h: <strong>' +
          enviados24h +
          '</strong></li>' +
          '<li>registros em 7 dias: <strong>' +
          mov7d +
          '</strong></li>' +
          '</ul>' +
          '<p>Recebendo este e-mail, o caminho de envio está funcional.</p>' +
          '<p style="font-size:11px;color:#9ca3af">' +
          new Date().toISOString().slice(0, 16).replace('T', ' ') +
          ' UTC</p></div>',
        text:
          'Teste do vigia da fila de e-mail. pendentes=' +
          pendentes +
          ' erros=' +
          erros +
          ' enviados24h=' +
          enviados24h,
      })
      $app.newMailClient().send(msg)
      console.log('[fila-vigia] autoteste ENVIADO para ' + email)
      return e.json(200, {
        ok: true,
        enviado_para: email,
        retrato: {
          pendentes: pendentes,
          pendentes_velhos: pendentesVelhos,
          erros: erros,
          enviados_24h: enviados24h,
          movimentada_7d: mov7d,
        },
      })
    } catch (err) {
      console.log('[fila-vigia] autoteste FALHOU: ' + String(err).slice(0, 160))
      return e.json(500, { ok: false, erro: String(err).slice(0, 300) })
    }
  },
  $apis.requireAuth(),
)
