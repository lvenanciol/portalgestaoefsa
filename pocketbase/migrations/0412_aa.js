/// <reference path="../pb_data/types.d.ts" />
/** SONDA: o ERP tem perdas/consumo em dez/2025? Testa as DUAS janelas. SO MEDICAO. */
migrate(
  function (app) {
    const edgeUrl = $secrets.get('PGE_EDGE_URL') || ''
    const edgeSecret = $secrets.get('PGE_PROXY_SECRET') || ''
    let credCasa = null
    try {
      const cfgRec = app.findFirstRecordByFilter(
        'integracoes_config',
        "integracao = 'sankhya_casafruti'",
      )
      let cc = {}
      try {
        const s1 = cfgRec.getString('config')
        if (s1) cc = JSON.parse(s1)
      } catch (_) {}
      if (!cc || !Object.keys(cc).length) {
        try {
          const o1 = cfgRec.get('config')
          if (o1 && typeof o1 === 'object') cc = o1
        } catch (_) {}
      }
      const limpo = function (v) {
        const s = String(v || '').trim()
        return s && s.indexOf('•') === -1 ? s : ''
      }
      credCasa = {
        base_url: limpo(cc.base_url) || 'https://api.sankhya.com.br',
        x_token: limpo(cc.x_token) || limpo(cc.token),
        user: String(cc.user || '').trim(),
        password: limpo(cc.password),
      }
    } catch (e) {
      throw new Error('AA::CFG ' + String(e))
    }
    if (!credCasa || !credCasa.x_token) throw new Error('AA::SEM XTOKEN')

    /* devolve o corpo CRU para eu ver a estrutura da resposta */
    const cru = function (sql) {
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
        const j = res.json || {}
        return {
          http: res.statusCode,
          topo: Object.keys(j).join(','),
          amostra: JSON.stringify(j).slice(0, 700),
        }
      } catch (e) {
        return { err: String(e) }
      }
    }

    const sqlPerda = function (ini, fim) {
      return (
        'SELECT CAB.CODEMP, COUNT(DISTINCT CAB.NUNOTA) NOTAS, ROUND(SUM(ITE.VLRTOT),2) VALOR ' +
        'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
        "WHERE CAB.TIPMOV='V' AND CAB.CODTIPOPER IN (1111) AND CAB.DTNEG >= " +
        ini +
        ' AND CAB.DTNEG < ' +
        fim +
        ' GROUP BY CAB.CODEMP ORDER BY CAB.CODEMP'
      )
    }
    const out = {
      dez2025: cru(
        sqlPerda("TO_DATE('01/12/2025','DD/MM/YYYY')", "TO_DATE('01/01/2026','DD/MM/YYYY')"),
      ),
      dez2026: cru(
        sqlPerda("TO_DATE('01/12/2026','DD/MM/YYYY')", "TO_DATE('01/01/2027','DD/MM/YYYY')"),
      ),
    }
    throw new Error('AA::' + JSON.stringify(out))
  },
  function (app) {},
)
