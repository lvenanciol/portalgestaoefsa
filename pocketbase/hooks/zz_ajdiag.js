/// <reference path="../pb_data/types.d.ts" />
routerAdd(
  'GET',
  '/backend/v1/casafruti/ajdiag',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Auth.')
    const edge = String($secrets.get('PGE_EDGE_URL') || '')
    const sec = String($secrets.get('PGE_PROXY_SECRET') || '')
    let cred = null
    try {
      const cfg = $app.findFirstRecordByFilter(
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
    const rodar = function (sql) {
      try {
        const res = $http.send({
          url: edge,
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': sec },
          body: JSON.stringify({
            op: 'dbExplorer',
            empresa: 'casafruti',
            credenciais: cred,
            payload: {
              requestBody: { serviceName: 'DbExplorerSP.executeQuery', requestBody: { sql: sql } },
            },
          }),
          timeout: 175,
        })
        if (res.statusCode !== 200) return { erro: 'HTTP ' + res.statusCode }
        const dd = res.json || {}
        const rb = (dd.data && dd.data.responseBody) || {}
        if (rb.rows === undefined) return { erro: 'sem rows' }
        return { rows: rb.rows || [] }
      } catch (err) {
        return { erro: String(err).slice(0, 140) }
      }
    }
    /* a consulta EXATA do hook, com e sem o filtro novo, para os 60 produtos divergentes */
    const cps = [11265, 11820, 11835, 11837, 12472, 12473, 12474, 12475, 12639, 13188]
    const lista = cps.join(',')
    const base =
      "FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA WHERE CAB.TIPMOV = 'C' AND CAB.CODEMP=8 AND ITE.QTDNEG>0 AND CAB.DTNEG >= ADD_MONTHS(TRUNC(SYSDATE),-6) AND ITE.CODPROD IN (" +
      lista +
      ')'
    return e.json(200, {
      sem: rodar(
        'SELECT ITE.CODPROD, ROUND(MAX(ITE.VLRTOT/NULLIF(ITE.QTDNEG,0)),4) MAIOR ' +
          base +
          ' GROUP BY ITE.CODPROD ORDER BY ITE.CODPROD',
      ).rows,
      com: rodar(
        'SELECT ITE.CODPROD, ROUND(MAX(ITE.VLRTOT/NULLIF(ITE.QTDNEG,0)),4) MAIOR ' +
          base +
          ' AND NVL(CAB.CODTIPOPER,0) <> 1500 GROUP BY ITE.CODPROD ORDER BY ITE.CODPROD',
      ).rows,
      qtd1500_itens: rodar(
        'SELECT COUNT(*) N FROM TGFITE I JOIN TGFCAB C ON C.NUNOTA=I.NUNOTA WHERE C.CODEMP=8 AND C.CODTIPOPER=1500 AND C.DTNEG >= ADD_MONTHS(TRUNC(SYSDATE),-6)',
      ).rows,
    })
  },
  $apis.requireAuth(),
)
