/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// CRON: DRENA A FILA DE E-MAIL (19/11/2026)
//
// Roda a cada minuto e envia o que o hook gravou como 'pendente' em
// `emails_fila`. Existe porque o SMTP é SÍNCRONO e caro (3.600–4.900 ms por
// mensagem) e o JSVM do PocketBase NÃO tem `$app.go` nem `setTimeout` — não
// havia como tirar o envio do ciclo de resposta sem uma fila persistida.
//
// Regras:
//  · no máximo 20 por rodada (não estourar o tempo do cron);
//  · 3 tentativas; depois marca 'erro' com o motivo (não fica tentando para
//    sempre nem perde o registro);
//  · cada mensagem é marcada 'enviado' ANTES de seguir para a próxima, para
//    que uma falha no meio não reenvie as anteriores.
// ============================================================================

cronAdd('emails_fila_enviar', '*/5 * * * *', () => {
  /**
   * PORTAO DO CRON — decide se roda AGORA (Gestão Alertas, 19/12/2026).
   * O registro do codigo e frequente (a cada 5 min); quem manda e a tela.
   * Falha de leitura => usa o PADRAO: perder config nao desliga alerta.
   * INLINE de proposito: `require('./lib/..')` nao funciona no JSVM.
   */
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
  const _deveRodar = function (chave, padrao) {
    let cfg = null
    try {
      cfg = $app.findFirstRecordByFilter('alertas_crons', 'chave = {:c}', { c: chave })
    } catch (e) {
      return _cronBate(padrao, new Date())
    }
    if (!cfg) return _cronBate(padrao, new Date())
    if (cfg.get('ativo') === false) return false
    const ov = String(cfg.getString('cron_ativo') || '').trim()
    const usa = ov && ov.split(/\s+/).length >= 5 ? ov : padrao
    return _cronBate(usa, new Date())
  }
  if (!_deveRodar('emails_fila_enviar', '* * * * *')) return
  const _t0 = Date.now()

  let pendentes = []
  try {
    pendentes = $app.findRecordsByFilter('emails_fila', 'status = "pendente"', 'created', 20, 0)
  } catch (err) {
    // sem a coleção ainda (migração não rodou) ou erro de consulta
    console.log('[emails_fila] nada a fazer: ' + String(err).slice(0, 120))
    return
  }
  if (!pendentes || !pendentes.length) return

  let enviados = 0
  let falhas = 0
  for (let i = 0; i < pendentes.length; i++) {
    const rec = pendentes[i]
    const dest = (rec.getString('para') || '').trim()
    const assunto = rec.getString('assunto') || '(sem assunto)'
    const html = rec.getString('corpo_html') || ''
    const texto = rec.getString('corpo_texto') || ''
    const tent = rec.getInt('tentativas') || 0

    if (!dest || dest.indexOf('@') === -1) {
      rec.set('status', 'erro')
      rec.set('erro', 'destinatario invalido')
      try {
        $app.save(rec)
      } catch (_) {}
      falhas++
      continue
    }

    try {
      const remetente = (() => {
        let a = ''
        try {
          a = String($secrets.get('EMAIL_REMETENTE') || '').trim()
        } catch (_) {}
        if (!a) {
          try {
            a = String($app.settings().meta.senderAddress || '').trim()
          } catch (_) {}
        }
        return a
      })()

      const msg = new MailerMessage({
        from: { address: remetente },
        to: [{ address: dest }],
        subject: assunto,
        html: html,
        text: texto,
      })
      $app.newMailClient().send(msg)

      rec.set('status', 'enviado')
      rec.set('erro', '')
      try {
        rec.set('enviado_em', new Date().toISOString())
      } catch (_) {}
      $app.save(rec)
      enviados++
      console.log('[emails_fila] enviado para ' + dest)
    } catch (errS) {
      const n = tent + 1
      rec.set('tentativas', n)
      rec.set('status', n >= 3 ? 'erro' : 'pendente')
      rec.set('erro', String(errS).slice(0, 480))
      try {
        $app.save(rec)
      } catch (_) {}
      falhas++
      console.log(
        '[emails_fila] falha (' + n + '/3) para ' + dest + ': ' + String(errS).slice(0, 100),
      )
    }
  }

  try {
    console.log('[emails_fila] rodada: enviados=' + enviados + ' falhas=' + falhas)
  } catch (_) {}
})
