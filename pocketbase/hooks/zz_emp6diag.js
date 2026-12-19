/// <reference path="../pb_data/types.d.ts" />
routerAdd(
  'GET',
  '/backend/v1/casafruti/emp6diag',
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

    /* Para CADA produto do inventario da emp 6, o custo do ERP (funcao).
     Devolve os que NAO tem custo — esses e que o detalhe deixa em zero. */
    const sql =
      'WITH U AS (SELECT CODEMP, MAX(DTCONTAGEM) D FROM TGFCTE WHERE SEQUENCIA=1 AND CODEMP=6 GROUP BY CODEMP), ' +
      'B1 AS (SELECT C.CODPROD, MAX(C.DTCONTAGEM) DT, SUM(CASE WHEN C.SEQUENCIA=1 THEN C.QTDEST ELSE 0 END) QSD ' +
      ' FROM TGFCTE C JOIN U ON U.CODEMP=C.CODEMP AND U.D=C.DTCONTAGEM ' +
      ' WHERE C.SEQUENCIA IN (1,2) AND C.CODEMP=6 GROUP BY C.CODPROD) ' +
      'SELECT COUNT(*) TOTAL, ' +
      ' SUM(CASE WHEN NVL(CFSA_GET_CUS_MED_SEM_ICMS(CODPROD,DT,6,NULL),0) <= 0.01 THEN 1 ELSE 0 END) SEM_CUSTO, ' +
      ' ROUND(SUM(CASE WHEN NVL(CFSA_GET_CUS_MED_SEM_ICMS(CODPROD,DT,6,NULL),0) <= 0.01 THEN QSD ELSE 0 END),3) QSD_SEM, ' +
      ' ROUND(SUM(QSD*NVL(CFSA_GET_CUS_MED_SEM_ICMS(CODPROD,DT,6,NULL),0)),2) V ' +
      'FROM B1'
    const a = rodar(sql)
    const out = { resumo: a.erro ? a.erro : a.rows }

    /* agora: quais produtos o ERP NAO custeia mas a base local custeia?
     Esses entram no detalhe pela base (complemento) e podem diferir do agregado
     se o agregado nao tem esse mesmo complemento. */
    const b = rodar(
      'WITH U AS (SELECT CODEMP, MAX(DTCONTAGEM) D FROM TGFCTE WHERE SEQUENCIA=1 AND CODEMP=6 GROUP BY CODEMP), ' +
        'B1 AS (SELECT C.CODPROD, MAX(C.DTCONTAGEM) DT, SUM(CASE WHEN C.SEQUENCIA=1 THEN C.QTDEST ELSE 0 END) QSD ' +
        ' FROM TGFCTE C JOIN U ON U.CODEMP=C.CODEMP AND U.D=C.DTCONTAGEM ' +
        ' WHERE C.SEQUENCIA IN (1,2) AND C.CODEMP=6 GROUP BY C.CODPROD) ' +
        'SELECT B1.CODPROD, ROUND(B1.QSD,3) QSD ' +
        'FROM B1 WHERE ABS(B1.QSD) > 0.001 AND NVL(CFSA_GET_CUS_MED_SEM_ICMS(B1.CODPROD,B1.DT,6,NULL),0) <= 0.01 ' +
        'ORDER BY ABS(B1.QSD) DESC',
    )
    out.sem_custo_erp = b.erro ? b.erro : (b.rows || []).slice(0, 25)
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
