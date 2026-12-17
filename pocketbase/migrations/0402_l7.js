/// <reference path="../pb_data/types.d.ts" />
/**
 * A loja 7 tem custo para tras no ERP? SO LEITURA.
 * Se o ERP TEM e a base nao, e problema da rota (nao pagina para tras).
 * Se o ERP NAO tem, e dado do ERP e nao ha o que carregar.
 */
migrate(
  function (app) {
    let cred = null
    try {
      const cfg = app.findFirstRecordByFilter(
        'integracoes_config',
        "integracao = 'sankhya_casafruti'",
      )
      if (cfg) {
        let cc = {}
        try {
          cc = JSON.parse(cfg.getString('config') || '{}')
        } catch (_) {}
        const limpo = function (v) {
          const s = String(v || '').trim()
          return s && s.indexOf('•') === -1 ? s : ''
        }
        cred = {
          base_url: limpo(cc.base_url) || 'https://api.sankhya.com.br',
          x_token: limpo(cc.x_token) || limpo(cc.token),
          user: String(cc.user || '').trim(),
          password: limpo(cc.password),
        }
      }
    } catch (_) {}
    const edge = String($secrets.get('PGE_EDGE_URL') || '')
    const sec = String($secrets.get('PGE_PROXY_SECRET') || '')
    const rodar = function (sql) {
      try {
        const r = $http.send({
          url: edge,
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': sec },
          body: JSON.stringify({
            op: 'dbExplorer',
            empresa: 'casafruti',
            credenciais: cred,
            payload: {
              requestBody: {
                serviceName: 'DbExplorerSP.executeQuery',
                requestBody: { sql: sql },
              },
            },
          }),
          timeout: 180,
        })
        if (r.statusCode !== 200) return { erro: 'HTTP ' + r.statusCode }
        const dd = r.json || {}
        const rb = (dd.data && dd.data.responseBody) || {}
        if (rb.rows === undefined) return { erro: 'sem rows' }
        return { rows: rb.rows || [] }
      } catch (e) {
        return { erro: String(e).slice(0, 100) }
      }
    }

    const out = {}
    /* ultimas datas de custo da empresa 7 no ERP */
    const r1 = rodar(
      'SELECT CODEMP, MAX(DTATUAL) ULTIMA, COUNT(*) QTD FROM TGFCUS ' +
        'WHERE CODEMP = 7 GROUP BY CODEMP',
    )
    out.erp_emp7 = r1.rows || r1.erro
    /* distribuicao por mes, ultimos 4 meses */
    const r2 = rodar(
      "SELECT TO_CHAR(DTATUAL,'YYYY-MM') MES, COUNT(*) QTD FROM TGFCUS " +
        'WHERE CODEMP = 7 AND DTATUAL >= TRUNC(SYSDATE)-120 ' +
        "GROUP BY TO_CHAR(DTATUAL,'YYYY-MM') ORDER BY 1 DESC",
    )
    out.erp_emp7_meses = r2.rows || r2.erro
    /* o que a base local tem */
    let nLocal = 0
    try {
      let pg = 0
      while (pg < 20) {
        const lote = app.findRecordsByFilter('casafruti_custo', 'codemp = 7', 'id', 1000, pg * 1000)
        if (!lote || !lote.length) break
        nLocal += lote.length
        if (lote.length < 1000) break
        pg++
      }
    } catch (_) {}
    out.local_emp7 = nLocal
    throw new Error('L7::' + JSON.stringify(out))
  },
  function (app) {},
)
