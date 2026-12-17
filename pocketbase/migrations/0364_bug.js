/// <reference path="../pb_data/types.d.ts" />
/**
 * A CAUSA DO ALERTA FALSO — formato de DATA no filtro.
 *
 * O hook monta o corte com `new Date(...).toISOString()`, que produz
 *   2026-12-16T00:00:00.000Z   (com "T")
 * Mas o PocketBase grava `enviado_em` como
 *   2026-12-16 18:43:06.782Z   (com ESPACO)
 *
 * Comparacao de string: espaco (0x20) < "T" (0x54). Entao TODA data gravada
 * e "menor" que o corte e o filtro devolve ZERO — mesmo havendo envio hoje.
 * Resultado: `enviados_24h = 0` sempre, e a regra "dreno_parado" alerta todo
 * dia, para sempre.
 *
 * Prova: os dois formatos, na mesma consulta.
 */
migrate(
  function (app) {
    const out = { total_enviado: 0, com_T: 0, com_espaco: 0, amostra: [] }
    const agora = new Date()
    const iso = new Date(agora.getTime() - 24 * 3600 * 1000).toISOString()
    /* o mesmo instante, no formato que o banco usa */
    const esp = iso.replace('T', ' ')

    try {
      out.total_enviado = app.countRecords('emails_fila', 'status = "enviado"')
    } catch (_) {}

    try {
      const a = app.findRecordsByFilter(
        'emails_fila',
        'status = "enviado" && enviado_em >= {:d}',
        '-enviado_em',
        500,
        0,
        { d: iso },
      )
      out.com_T = (a || []).length
    } catch (e) {
      out.com_T = String(e).slice(0, 50)
    }

    try {
      const b = app.findRecordsByFilter(
        'emails_fila',
        'status = "enviado" && enviado_em >= {:d}',
        '-enviado_em',
        500,
        0,
        { d: esp },
      )
      out.com_espaco = (b || []).length
      out.amostra = (b || []).slice(0, 3).map(function (r) {
        return String(r.getString('enviado_em'))
      })
    } catch (e) {
      out.com_espaco = String(e).slice(0, 50)
    }

    out.corte_iso = iso
    out.corte_espaco = esp
    throw new Error('B::' + JSON.stringify(out))
  },
  function (app) {},
)
