/// <reference path="../pb_data/types.d.ts" />
/**
 * ESTADO REAL DA FILA DE E-MAIL — 17/12/2026.
 * O alerta disse: "dreno_parado — 0 pendentes, 0 enviados em 24h, 69 na fila em 7 dias".
 * Preciso saber: os 69 sao ENVIADOS (ok) ou ficaram parados?
 */
migrate(
  function (app) {
    const agora = new Date()
    const out = { por_status: {}, recentes: [], mais_antigo: null, ultimo_envio: null }
    for (const st of ['pendente', 'enviado', 'erro', 'cancelado']) {
      try {
        const lote = app.findRecordsByFilter('emails_fila', 'status = {:s}', '-created', 1, 0, {
          s: st,
        })
        out.por_status[st] = (lote || []).length
      } catch (_) {
        out.por_status[st] = 'erro'
      }
    }
    /* conta de verdade por status */
    try {
      const todos = app.findRecordsByFilter('emails_fila', '', '-created', 400, 0)
      const cnt = {}
      let ult = null
      let antigo = null
      for (const r of todos || []) {
        const s = String(r.getString('status') || 'vazio')
        cnt[s] = (cnt[s] || 0) + 1
        const c = String(r.getString('created'))
        if (!ult || c > ult) ult = c
        if (!antigo || c < antigo) antigo = c
        if ((todos || []).indexOf(r) < 8) {
          out.recentes.push({
            s: s,
            cr: c,
            dest: String(r.getString('destinatario') || r.getString('para') || '').slice(0, 30),
          })
        }
      }
      out.contagem = cnt
      out.total = (todos || []).length
      out.mais_antigo = antigo
      out.ultimo_registro = ult
    } catch (e) {
      out.erro = String(e).slice(0, 90)
    }
    throw new Error('EM::' + JSON.stringify(out))
  },
  function (app) {},
)
