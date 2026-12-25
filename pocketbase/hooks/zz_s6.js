routerAdd(
  'GET',
  '/backend/v1/zz_s6',
  (e) => {
    if (!e.auth) return e.unauthorizedError('auth')
    const edgeUrl = $secrets.get('PGE_EDGE_URL') || ''
    const edgeSecret = $secrets.get('PGE_PROXY_SECRET') || ''
    const rodar = function (sql, cred) {
      try {
        const body = {
          op: 'dbExplorer',
          payload: {
            requestBody: { serviceName: 'DbExplorerSP.executeQuery', requestBody: { sql: sql } },
          },
        }
        if (cred) {
          body.empresa = 'casafruti'
          body.credenciais = cred
        }
        const res = $http.send({
          url: edgeUrl,
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': edgeSecret },
          body: JSON.stringify(body),
          timeout: 150,
        })
        if (res.statusCode !== 200) return { erro: 'edge ' + res.statusCode }
        const d = res.json || {}
        const rb = (d.data && d.data.responseBody) || {}
        if (rb.rows === undefined)
          return { erro: (d.data && (d.data.statusMessage || d.data.erro)) || 'sem rows' }
        return { rows: rb.rows || [] }
      } catch (err) {
        return { erro: 'excecao: ' + String(err).slice(0, 200) }
      }
    }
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
    const out = {}
    out.ex = rodar(
      "SELECT CODPARC, NOMEPARC, CGC_CPF, NVL(AD_NOMEPARCSMJ,'-') FANT FROM TGFPAR WHERE AD_CODCENCUS >= 10105000 AND AD_CODCENCUS < 10106000 AND ROWNUM <= 5",
      null,
    )
    out.ex_cr = rodar(
      "SELECT CODPARC, NOMEPARC, CGC_CPF, NVL(AD_NOMEPARCSMJ,'-') FANT FROM TGFPAR WHERE AD_CODCENCUS >= 10106000 AND AD_CODCENCUS < 10107000 AND ROWNUM <= 4",
      null,
    )
    out.ca_par = rodar(
      'SELECT CODPARC, NOMEPARC, CGC_CPF FROM TGFPAR WHERE CODPARC IN (1,2,3,14,4652)',
      cred,
    )
    out.ca_emp = rodar(
      'SELECT CODEMP, RAZAOABREV, CGC, CODPARC FROM TSIEMP WHERE CODEMP BETWEEN 1 AND 15 ORDER BY CODEMP',
      cred,
    )
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
