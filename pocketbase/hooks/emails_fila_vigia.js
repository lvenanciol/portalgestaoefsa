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
// ============================================================================

const AVISO_CHAVE = 'emails_fila_aviso'
const LIMITE_MIN_PENDENTE = 15

/** ids do grupo Admin, sem depender de constante global entre VMs */
function adminsDoGrupo() {
  const destinos = []
  try {
    let gid = ''
    try {
      const g = $app.findFirstRecordByFilter('grupos_permissao', 'nome = {:n}', { n: 'Admin' })
      if (g) gid = g.id
    } catch (_) {}
    if (!gid) return destinos
    const us = $app.findRecordsByFilter('users', 'grupo_id = {:g}', 'email', 200, 0, { g: gid })
    for (const u of us || []) {
      const em = String(u.getString('email') || '').trim()
      if (em && em.indexOf('@') > 0) destinos.push(em)
    }
  } catch (e) {
    console.log('[fila-vigia] falha ao listar admins: ' + String(e).slice(0, 120))
  }
  return destinos
}

function remetentePadrao() {
  let r = ''
  try {
    r = String($secrets.get('EMAIL_REMETENTE') || '').trim()
  } catch (_) {}
  if (!r) {
    try {
      r = String($app.settings().meta.senderAddress || '').trim()
    } catch (_) {}
  }
  return r
}

/**
 * MEDE A FILA. Devolve o retrato que a rota e o cron usam — uma função só,
 * para o número do alerta e o número da rota nunca divergirem.
 */
function medirFila() {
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

  // pendentes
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
        if (min > LIMITE_MIN_PENDENTE) r.pendentes_velhos++
        if (
          !r.mais_antigo_pendente ||
          quando.getTime() < new Date(r.mais_antigo_pendente).getTime()
        ) {
          r.mais_antigo_pendente = quando.toISOString()
        }
      }
    }
  } catch (_) {}

  // erros (últimos 7 dias — erro antigo já resolvido não deve alertar hoje)
  try {
    const desde = new Date(agora.getTime() - 7 * 24 * 3600 * 1000).toISOString()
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

  // enviados nas últimas 24 h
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
    r.enviados_24h = (env || []).length
  } catch (_) {}

  // fila movimentada nos últimos 7 dias (para separar "sem evento" de "parada")
  try {
    const desde7 = new Date(agora.getTime() - 7 * 24 * 3600 * 1000).toISOString()
    const mov = $app.findRecordsByFilter('emails_fila', 'created >= {:d}', '-created', 500, 0, {
      d: desde7,
    })
    r.movimentada_7d = (mov || []).length
  } catch (_) {}

  return r
}

/** o que, no retrato, é problema de verdade */
function problemasDe(r) {
  const p = []
  if (r.pendentes_velhos > 0) {
    p.push({
      tipo: 'pendente_preso',
      detalhe:
        r.pendentes_velhos +
        ' mensagem(ns) pendente(s) há mais de ' +
        LIMITE_MIN_PENDENTE +
        ' min' +
        (r.mais_antigo_pendente
          ? ' (mais antiga: ' + r.mais_antigo_pendente.slice(0, 16).replace('T', ' ') + ' UTC)'
          : ''),
    })
  }
  if (r.erros > 0) {
    p.push({ tipo: 'erro', detalhe: r.erros + ' mensagem(ns) em erro nos últimos 7 dias' })
  }
  if (r.movimentada_7d > 0 && r.enviados_24h === 0 && r.pendentes === 0) {
    p.push({
      tipo: 'dreno_parado',
      detalhe:
        'a fila teve movimento nos últimos 7 dias (' +
        r.movimentada_7d +
        ' registros) mas nenhum envio nas últimas 24 h',
    })
  }
  return p
}

function htmlDoAlerta(r, problemas) {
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
    errosHtml =
      '<p style="margin:18px 0 6px;font-size:13px"><strong>Últimos erros</strong></p>' +
      '<table style="width:100%;border-collapse:collapse;font-size:12px"><tbody>' +
      r.erros_recentes
        .map(function (e) {
          return (
            '<tr><td style="padding:6px 10px;border-bottom:1px solid #f3f4f6">' +
            e.para +
            '<br><span style="color:#6b7280">' +
            e.assunto +
            '</span><br><span style="color:#b91c1c">' +
            e.erro +
            '</span></td></tr>'
          )
        })
        .join('') +
      '</tbody></table>'
  }
  return (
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
  )
}

function jaAlertouHoje() {
  try {
    const m = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: AVISO_CHAVE })
    if (!m) return false
    return (
      String(m.getString('gerado_em') || '').slice(0, 10) === new Date().toISOString().slice(0, 10)
    )
  } catch (_) {
    return false
  }
}

function marcarAlerta(problemas) {
  try {
    const col = $app.findCollectionByNameOrId('sankhya_cache')
    let m = null
    try {
      m = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: AVISO_CHAVE })
    } catch (_) {}
    const alvo = m || new Record(col)
    alvo.set('chave', AVISO_CHAVE)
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

// ============================================================================
// CRON — a cada 2 horas
// ============================================================================
cronAdd('emails_fila_vigia', '0 */2 * * *', () => {
  const r = medirFila()
  const problemas = problemasDe(r)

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

  if (jaAlertouHoje()) {
    console.log('[fila-vigia] ja alertado hoje — silencio')
    return
  }

  const destinos = adminsDoGrupo()
  if (!destinos.length) {
    console.log('[fila-vigia] nenhum admin com e-mail — nao consigo avisar')
    return
  }

  const html = htmlDoAlerta(r, problemas)
  const texto =
    'Portal de Gestão Executivo — fila de e-mail com problema\n\n' +
    problemas
      .map(function (p) {
        return '- ' + p.tipo + ': ' + p.detalhe
      })
      .join('\n')

  const remetente = remetentePadrao()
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

  if (enviados > 0) marcarAlerta(problemas)
  console.log('[fila-vigia] rodada: problemas=' + problemas.length + ' avisados=' + enviados)
})

// ============================================================================
// ROTA — retrato da fila (leitura, sem efeito colateral)
// ============================================================================
routerAdd(
  'GET',
  '/backend/v1/emails/fila',
  (e) => {
    const r = medirFila()
    const problemas = problemasDe(r)
    return e.json(200, {
      ok: true,
      saudavel: problemas.length === 0,
      problemas: problemas,
      retrato: r,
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

    const r = medirFila()
    const problemas = problemasDe(r)
    const remetente = remetentePadrao()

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
          r.pendentes +
          '</strong> (' +
          r.pendentes_velhos +
          ' acima de ' +
          LIMITE_MIN_PENDENTE +
          ' min)</li>' +
          '<li>em erro (7 dias): <strong>' +
          r.erros +
          '</strong></li>' +
          '<li>enviados em 24 h: <strong>' +
          r.enviados_24h +
          '</strong></li>' +
          '<li>registros em 7 dias: <strong>' +
          r.movimentada_7d +
          '</strong></li>' +
          '</ul>' +
          '<p>Problemas detectados: <strong>' +
          (problemas.length || 'nenhum') +
          '</strong></p>' +
          '<p>Recebendo este e-mail, o caminho de envio está funcional.</p>' +
          '<p style="font-size:11px;color:#9ca3af">' +
          new Date().toISOString().slice(0, 16).replace('T', ' ') +
          ' UTC</p></div>',
        text:
          'Teste do vigia da fila de e-mail. pendentes=' +
          r.pendentes +
          ' erros=' +
          r.erros +
          ' enviados24h=' +
          r.enviados_24h +
          ' problemas=' +
          problemas.length,
      })
      $app.newMailClient().send(msg)
      console.log('[fila-vigia] autoteste ENVIADO para ' + email)
      return e.json(200, { ok: true, enviado_para: email, retrato: r, problemas: problemas })
    } catch (err) {
      console.log('[fila-vigia] autoteste FALHOU: ' + String(err).slice(0, 160))
      return e.json(500, { ok: false, erro: String(err).slice(0, 300) })
    }
  },
  $apis.requireAuth(),
)
