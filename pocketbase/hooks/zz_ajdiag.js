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
    const out = { total: 0, divergentes: 0, tsDiv: {}, tsOk: {}, lista: [] }
    let ids = []
    try {
      const rs = $app.findRecordsByFilter(
        'casafruti_custo',
        "codemp = 8 && data_ref = '2026-12-16'",
        '+codprod',
        1000,
        0,
      )
      out.total = rs ? rs.length : 0
      for (const r of rs || [])
        ids.push([r.getInt('codprod'), r.getFloat('cussemicm'), String(r.get('created'))])
    } catch (err) {
      out.erro = String(err).slice(0, 150)
    }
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
        const erp = mapa[x[0]]
        const div = erp === undefined || Math.abs(erp - x[1]) > 0.01
        const h = String(x[2]).slice(0, 16)
        if (div) {
          out.divergentes++
          out.tsDiv[h] = (out.tsDiv[h] || 0) + 1
          if (out.lista.length < 8)
            out.lista.push([x[0], x[1], erp === undefined ? 'AUSENTE' : erp, x[2]])
        } else {
          out.tsOk[h] = (out.tsOk[h] || 0) + 1
        }
      }
    }
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
