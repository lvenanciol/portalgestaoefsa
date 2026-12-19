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
    /* VARREdura: quantas linhas a base tem por empresa e data, contra o TGFCUS */
    const out = { porData: [] }
    let datas = {}
    try {
      let off = 0
      while (off < 400) {
        const rs = $app.findRecordsByFilter(
          'casafruti_custo',
          "data_ref >= '2026-12-01'",
          '+codemp,+data_ref',
          1000,
          off,
        )
        if (!rs || !rs.length) break
        for (const r of rs) {
          const k = r.getInt('codemp') + '|' + String(r.get('data_ref')).slice(0, 10)
          datas[k] = (datas[k] || 0) + 1
        }
        off += rs.length
        if (rs.length < 1000) break
      }
    } catch (err) {
      out.erro = String(err).slice(0, 150)
    }
    /* compara so as datas com contagem suspeita (top 12 por volume) */
    const ks = Object.keys(datas)
    out.total_pares = ks.length
    for (const k of ks) {
      const p = k.split('|')
      const dd = p[1].split('-')
      const r = rodar(
        'SELECT COUNT(*) N FROM TGFCUS WHERE CODEMP=' +
          p[0] +
          " AND DTATUAL=TO_DATE('" +
          dd[2] +
          '/' +
          dd[1] +
          '/' +
          dd[0] +
          "','DD/MM/YYYY')",
      )
      const n = r.rows && r.rows[0] ? Number(r.rows[0][0]) : -1
      if (n >= 0 && n !== datas[k]) {
        out.porData.push([Number(p[0]), p[1], datas[k], n, datas[k] - n])
      }
    }
    out.porData.sort(function (a, b) {
      return Math.abs(b[4]) - Math.abs(a[4])
    })
    out.porData = out.porData.slice(0, 15)
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
