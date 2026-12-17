/// <reference path="../pb_data/types.d.ts" />
/** SONDA: o ERP tem perda/consumo em dez/2025? SO MEDICAO. */
migrate(
  function (app) {
    let base = ''
    try {
      const st = app.settings()
      const host = String((st.meta || {}).appURL || '').replace(/\/$/, '')
      const m = host.match(/^https?:\/\/([a-z0-9]+)\.goskip\.app$/i)
      base = m ? 'https://' + m[1] + '.shrd01.internal.goskip.dev' : host
    } catch (_) {}
    const tk = String($secrets.get('PB_SUPERUSER_TOKEN') || '').trim()

    const sql = function (tops, ini, fim) {
      return (
        'SELECT CAB.CODEMP, COUNT(DISTINCT CAB.NUNOTA) NOTAS, ' +
        'ROUND(SUM(ITE.QTDNEG),2) QTD, ROUND(SUM(ITE.VLRTOT),2) VALOR ' +
        'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
        "WHERE CAB.TIPMOV='V' AND CAB.CODTIPOPER IN (" +
        tops +
        ') AND CAB.DTNEG >= ' +
        ini +
        ' AND CAB.DTNEG < ' +
        fim +
        ' GROUP BY CAB.CODEMP ORDER BY CAB.CODEMP'
      )
    }
    const q = function (s) {
      try {
        const r = $http.send({
          url: base + '/backend/v1/sankhya/consulta',
          method: 'POST',
          headers: { Authorization: tk, 'Content-Type': 'application/json' },
          body: JSON.stringify({ sql: s }),
          timeout: 220,
        })
        return {
          http: r.statusCode,
          rows: ((r.json || {}).rows || []).length,
          dados: (r.json || {}).rows || [],
        }
      } catch (e) {
        return { err: String(e) }
      }
    }
    const dez25 = q(
      sql('1111', "TO_DATE('01/12/2025','DD/MM/YYYY')", "TO_DATE('01/01/2026','DD/MM/YYYY')"),
    )
    const dez26 = q(
      sql('1111', "TO_DATE('01/12/2026','DD/MM/YYYY')", "TO_DATE('01/01/2027','DD/MM/YYYY')"),
    )
    const out = {
      perda_dez2025: { http: dez25.http, rows: dez25.rows, dados: (dez25.dados || []).slice(0, 4) },
      perda_dez2026: { http: dez26.http, rows: dez26.rows, dados: (dez26.dados || []).slice(0, 4) },
    }
    throw new Error('AA::' + JSON.stringify(out))
  },
  function (app) {},
)
