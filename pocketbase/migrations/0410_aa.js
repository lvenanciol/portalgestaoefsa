/// <reference path="../pb_data/types.d.ts" />
/** SONDA: perda/consumo em dez/2025 x dez/2026 no ERP. SO MEDICAO. */
migrate(
  function (app) {
    const edgeUrl = $secrets.get('PGE_EDGE_URL') || ''
    const edgeSecret = $secrets.get('PGE_PROXY_SECRET') || ''
    let credCasa = null
    try {
      const reg = app.findFirstRecordByFilter('sankhya_config', 'empresa = "casafruti"')
      const cc = reg.get('credenciais') || {}
      const limpo = function (v) {
        return String(v || '').trim()
      }
      credCasa = {
        base_url: limpo(cc.base_url) || 'https://api.sankhya.com.br',
        x_token: limpo(cc.x_token) || limpo(cc.token),
        user: String(cc.user || '').trim(),
        password: limpo(cc.password),
      }
    } catch (_) {}
    if (!credCasa || !credCasa.x_token) throw new Error('AA::SEM CREDENCIAL CASAFRUTI')

    const rodar = function (sql) {
      try {
        const res = $http.send({
          url: edgeUrl,
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': edgeSecret },
          body: JSON.stringify({
            op: 'dbExplorer',
            empresa: 'casafruti',
            credenciais: credCasa,
            payload: {
              requestBody: { serviceName: 'DbExplorerSP.executeQuery', requestBody: { sql: sql } },
            },
          }),
          timeout: 200,
        })
        if (res.statusCode !== 200) return { erro: 'edge HTTP ' + res.statusCode }
        const j = res.json || {}
        const corpo =
          (j.responseBody || j.body || j || {}).responseBody || (j.responseBody || {}).body || j
        const linhas = (corpo && (corpo.registros || corpo.rows)) || []
        return { n: linhas.length, linhas: linhas.slice(0, 3) }
      } catch (e) {
        return { err: String(e) }
      }
    }

    const sql = function (tops, ini, fim) {
      return (
        'SELECT CAB.CODEMP, COUNT(DISTINCT CAB.NUNOTA) NOTAS, ' +
        'ROUND(SUM(ITE.VLRTOT),2) VALOR ' +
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
    const out = {
      perda_dez2025: rodar(
        sql('1111', "TO_DATE('01/12/2025','DD/MM/YYYY')", "TO_DATE('01/01/2026','DD/MM/YYYY')"),
      ),
      perda_dez2026: rodar(
        sql('1111', "TO_DATE('01/12/2026','DD/MM/YYYY')", "TO_DATE('01/01/2027','DD/MM/YYYY')"),
      ),
    }
    throw new Error('AA::' + JSON.stringify(out))
  },
  function (app) {},
)
