/**
 * SONDA TEMPORARIA - nome do parceiro e numero da nota nas entradas.
 */
routerAdd(
  'GET',
  '/backend/v1/zz-part',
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
        return { rows: rb.rows || [], erro: rb.rows ? null : 'sem rows' }
      } catch (err) {
        return { rows: [], erro: String(err).slice(0, 130) }
      }
    }

    /* 1) colunas de nome em TGFPAR */
    const c1 = rodar(
      "SELECT COLUMN_NAME FROM ALL_TAB_COLUMNS WHERE TABLE_NAME = 'TGFPAR' " +
        "AND (COLUMN_NAME LIKE '%NOME%' OR COLUMN_NAME LIKE '%FANTAS%' OR COLUMN_NAME LIKE '%APELID%') ORDER BY COLUMN_ID",
    )

    /* 2) as notas dos casos do alerta, com o parceiro */
    const produtos = [
      15076, 17861, 20009701, 21057, 18450, 21074, 14607, 21075, 17358, 17371, 16084, 20009231,
      18330, 11964, 19354, 17923, 18101,
    ]
    const lista = produtos.join(',')
    const c2 = rodar(
      'SELECT CAB.CODEMP, ITE.CODPROD, CAB.NUNOTA, CAB.NUMNOTA, ' +
        "TO_CHAR(CAB.DTNEG,'YYYY-MM-DD') DT, CAB.CODPARC, P.NOMEPARC, " +
        'SUM(ITE.QTDNEG) QTD, CAB.CODTIPOPER ' +
        'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
        'LEFT JOIN TGFPAR P ON P.CODPARC = CAB.CODPARC ' +
        'WHERE ITE.CODPROD IN (' +
        lista +
        ') AND CAB.CODEMP IN (1,3,8,12,13,10,14,9,11) ' +
        "AND CAB.DTNEG >= TO_DATE('20261201','YYYYMMDD') AND CAB.DTNEG < TO_DATE('20270101','YYYYMMDD') " +
        "AND CAB.TIPMOV IN ('C','P','E') " +
        'GROUP BY CAB.CODEMP, ITE.CODPROD, CAB.NUNOTA, CAB.NUMNOTA, CAB.DTNEG, CAB.CODPARC, P.NOMEPARC, CAB.CODTIPOPER ' +
        'ORDER BY ITE.CODPROD, CAB.CODEMP, CAB.DTNEG',
    )

    return e.json(200, {
      ok: true,
      colunas_nome: c1,
      notas: { erro: c2.erro, total: c2.rows.length, rows: c2.rows.slice(0, 40) },
    })
  },
  $apis.requireAuth(),
)
