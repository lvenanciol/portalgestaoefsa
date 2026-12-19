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
    /* DESCOBERTA: a base tem 768 linhas em 16/12 e o TGFCUS tem 708. Quais
     das 768 NAO existem no TGFCUS com aquele valor? Essa e a lista a limpar. */
    const out = { n: 0, amostra: [] }
    let ids = []
    try {
      const rs = $app.findRecordsByFilter(
        'casafruti_custo',
        "codemp = 8 && data_ref = '2026-12-16'",
        '+codprod',
        1000,
        0,
      )
      out.n = rs ? rs.length : 0
      for (const r of rs || []) {
        ids.push([r.getInt('codprod'), r.getFloat('cussemicm')])
      }
    } catch (err) {
      out.erro = String(err).slice(0, 150)
    }
    /* confere no ERP em blocos */
    let semErp = 0
    for (let i = 0; i < ids.length; i += 40) {
      const bloco = ids.slice(i, i + 40)
      const lista = bloco
        .map(function (x) {
          return x[0]
        })
        .join(',')
      const r = rodar(
        "SELECT CODPROD, CUSSEMICM FROM TGFCUS WHERE CODEMP=8 AND DTATUAL=TO_DATE('16/12/2026','DD/MM/YYYY') AND CODPROD IN (" +
          lista +
          ')',
      )
      const mapa = {}
      for (const row of r.rows || []) mapa[Number(row[0])] = Number(row[1])
      for (const x of bloco) {
        if (mapa[x[0]] === undefined) {
          semErp++
          if (out.amostra.length < 15) out.amostra.push([x[0], x[1], 'AUSENTE'])
        } else if (Math.abs(mapa[x[0]] - x[1]) > 0.01) {
          semErp++
          if (out.amostra.length < 15) out.amostra.push([x[0], x[1], mapa[x[0]]])
        }
      }
    }
    out.divergentes = semErp
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
