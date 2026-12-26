/**
 * SONDA TEMPORARIA - as datas impossiveis ocupam o topo do ORDER BY DTATUAL DESC?
 */
routerAdd(
  'GET',
  '/backend/v1/zz-custo-max',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticacao obrigatoria.')
    const edge = $secrets.get('PGE_EDGE_URL') || ''
    const sec = $secrets.get('PGE_PROXY_SECRET') || ''
    const cfg = $app.findFirstRecordByFilter(
      'integracoes_config',
      "integracao = 'sankhya_casafruti'",
    )
    let cc = {}
    try {
      cc = JSON.parse(cfg.getString('config') || '{}')
    } catch (_) {}
    const limpo = function (v) {
      const s = String(v || '').trim()
      return s && s.indexOf('\u00e2\u20ac\u00a2') === -1 ? s : ''
    }
    const cred = {
      base_url: limpo(cc.base_url) || 'https://api.sankhya.com.br',
      x_token: limpo(cc.x_token) || limpo(cc.token),
      user: String(cc.user || '').trim(),
      password: limpo(cc.password),
    }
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
              requestBody: {
                serviceName: 'DbExplorerSP.executeQuery',
                requestBody: { sql: sql },
              },
            },
          }),
          timeout: 170,
        })
        const dd = res.json || {}
        const rb = (dd.data && dd.data.responseBody) || {}
        return rb.rows || []
      } catch (err) {
        return [{ e: String(err).slice(0, 120) }]
      }
    }
    /* a MESMA consulta da rota, sem filtro de data, para ver o topo */
    const topo = rodar(
      'SELECT * FROM ( SELECT CODPROD, CODEMP, ' +
        "TO_CHAR(DTATUAL,'YYYY-MM-DD') D FROM TGFCUS " +
        'WHERE CODEMP = 1 AND DHALTER >= TRUNC(SYSDATE) - 45 AND DHALTER IS NOT NULL ' +
        'AND DTATUAL <= TRUNC(SYSDATE) ' +
        'ORDER BY DTATUAL DESC, CODPROD DESC ) WHERE ROWNUM <= 12',
    )
    /* quantas linhas de emp 1 estao no FUTURO ou em data impossivel */
    const futuras = rodar(
      'SELECT COUNT(*) QTD FROM TGFCUS WHERE CODEMP = 1 ' +
        'AND DHALTER >= TRUNC(SYSDATE) - 45 AND DHALTER IS NOT NULL ' +
        "AND (DTATUAL > TRUNC(SYSDATE) OR DTATUAL < TO_DATE('2000-01-01','YYYY-MM-DD'))",
    )
    /* e as datas suspeitas por loja */
    const suspeitas = rodar(
      "SELECT CODEMP, TO_CHAR(DTATUAL,'YYYY-MM-DD') D, COUNT(*) QTD FROM TGFCUS " +
        "WHERE DTATUAL > TRUNC(SYSDATE) OR DTATUAL < TO_DATE('2000-01-01','YYYY-MM-DD') " +
        'GROUP BY CODEMP, DTATUAL ORDER BY CODEMP, 3 DESC',
    )
    return e.json(200, { ok: true, topo_emp1: topo, futuras_emp1: futuras, suspeitas: suspeitas })
  },
  $apis.requireAuth(),
)
