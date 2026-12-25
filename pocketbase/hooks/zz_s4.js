routerAdd(
  'GET',
  '/backend/v1/zz_s4',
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
        if (res.statusCode !== 200)
          return { erro: 'edge ' + res.statusCode, bruto: String(res.body || '').slice(0, 300) }
        const d = res.json || {}
        const rb = (d.data && d.data.responseBody) || {}
        if (rb.rows === undefined)
          return { erro: (d.data && (d.data.statusMessage || d.data.erro)) || 'sem rows' }
        return { rows: rb.rows || [] }
      } catch (err) {
        return { erro: 'excecao: ' + String(err).slice(0, 250) }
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
    const out = { temCred: !!cred }
    // EXTRAFRUTI (edge cred)
    out.ex_par = rodar(
      "SELECT CODPARC, NOMEPARC, CGC, NVL(AD_NOMEFANTASIA,'-') FANT FROM TGFPAR WHERE AD_CODCENCUS >= 10105000 AND AD_CODCENCUS < 10106000 AND ROWNUM <= 3",
      null,
    )
    // CASAFRUTI (cred no body)
    out.ca_emp = rodar('SELECT CODEMP, RAZAOABREV, CGC FROM TSIEMP WHERE ROWNUM <= 5', cred)
    out.ca_par = rodar('SELECT CODPARC, NOMEPARC, CGC FROM TGFPAR WHERE CODPARC <= 5', cred)
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
