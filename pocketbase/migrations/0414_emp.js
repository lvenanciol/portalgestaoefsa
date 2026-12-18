/// <reference path="../pb_data/types.d.ts" />
/** SONDA: TSIEMP tem nome para as empresas que aparecem em dez/2025? SO MEDICAO. */
migrate(
  function (app) {
    const edgeUrl = $secrets.get('PGE_EDGE_URL') || ''
    const edgeSecret = $secrets.get('PGE_PROXY_SECRET') || ''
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
    const cred = {
      base_url: limpo(cc.base_url) || 'https://api.sankhya.com.br',
      x_token: limpo(cc.x_token) || limpo(cc.token),
      user: String(cc.user || '').trim(),
      password: limpo(cc.password),
    }
    const rodar = function (sql) {
      try {
        const res = $http.send({
          url: edgeUrl,
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': edgeSecret },
          body: JSON.stringify({
            op: 'dbExplorer',
            empresa: 'casafruti',
            credenciais: cred,
            payload: {
              requestBody: { serviceName: 'DbExplorerSP.executeQuery', requestBody: { sql: sql } },
            },
          }),
          timeout: 200,
        })
        const d = res.json || {}
        const rb = (d.data && d.data.responseBody) || {}
        return rb.rows || []
      } catch (e) {
        return []
      }
    }
    const emp = rodar('SELECT CODEMP, RAZAOABREV FROM SANKHYA.TSIEMP ORDER BY CODEMP')
    const out = { tsiemp_n: emp.length, empresas: [] }
    for (let i = 0; i < emp.length; i++) {
      const ce = emp[i][0]
      const nome = String(emp[i][1] || '')
      const t = nome.toUpperCase().trim()
      const adm = t === 'ADM' || t.indexOf('ADM ') === 0 || t.indexOf('ADMINISTRAT') === 0
      out.empresas.push({ codemp: ce, nome: nome.slice(0, 18), adm: adm })
    }
    throw new Error('EMP::' + JSON.stringify(out))
  },
  function (app) {},
)
