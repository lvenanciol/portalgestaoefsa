/// <reference path="../pb_data/types.d.ts" />
/**
 * PROVA DA CORRECAO DA FILA DE E-MAIL — 17/12/2026.
 * Roda a MESMA logica do vigia, com o formato novo, e mostra o que ele ve.
 * Antes: enviados24h = 0 sempre (formato com "T").
 */
migrate(
  function (app) {
    const agora = new Date()
    const out = {}
    const d24 = new Date(agora.getTime() - 24 * 3600 * 1000).toISOString().replace('T', ' ')
    const d7 = new Date(agora.getTime() - 7 * 24 * 3600 * 1000).toISOString().replace('T', ' ')
    out.corte24 = d24
    out.corte7 = d7
    try {
      const env = app.findRecordsByFilter(
        'emails_fila',
        'status = "enviado" && enviado_em >= {:d}',
        '-enviado_em',
        500,
        0,
        { d: d24 },
      )
      out.enviados_24h_DEPOIS = (env || []).length
      out.ultimo = (env || []).length ? String(env[0].getString('enviado_em')) : null
    } catch (e) {
      out.erro = String(e).slice(0, 70)
    }
    /* o formato antigo, para contraste */
    try {
      const iso = new Date(agora.getTime() - 24 * 3600 * 1000).toISOString()
      const velho = app.findRecordsByFilter(
        'emails_fila',
        'status = "enviado" && enviado_em >= {:d}',
        '-enviado_em',
        500,
        0,
        { d: iso },
      )
      out.enviados_24h_ANTES = (velho || []).length
    } catch (_) {}
    try {
      const mov = app.findRecordsByFilter('emails_fila', 'created >= {:d}', '-created', 500, 0, {
        d: d7,
      })
      out.mov7d = (mov || []).length
    } catch (_) {}
    try {
      out.pendentes = app.countRecords('emails_fila', 'status = "pendente"')
      out.erros = app.countRecords('emails_fila', 'status = "erro" && created >= {:d}', { d: d7 })
    } catch (_) {}
    throw new Error('E::' + JSON.stringify(out))
  },
  function (app) {},
)
