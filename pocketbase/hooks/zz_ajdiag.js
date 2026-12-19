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
    const out = { cmp: [], tgfte: null, n1500_itens: null }
    let ids = []
    try {
      const rs = $app.findRecordsByFilter(
        'casafruti_custo',
        "codemp = 8 && data_ref = '2026-12-16'",
        '+codprod',
        1000,
        0,
      )
      for (const r of rs || [])
        ids.push({ cp: r.getInt('codprod'), v: r.getFloat('cussemicm'), q: r.getFloat('qtdneg') })
    } catch (_) {}
    /* para 5 produtos divergentes conhecidos: qtd da TGFCTE seq1 e valor da NF */
    for (const a of [
      { cp: 11265, q: 0 },
      { cp: 11820, q: 0 },
      { cp: 11835, q: 0 },
      { cp: 12475, q: 0 },
      { cp: 13188, q: 0 },
    ]) {
      const achou = ids.filter(function (x) {
        return x.cp === a.cp
      })[0]
      if (!achou) continue
      const r1 = rodar(
        'SELECT SEQUENCIA, SUM(QTDEST) Q FROM TGFCTE WHERE CODEMP=8 AND CODPROD=' +
          a.cp +
          " AND DTCONTAGEM = TO_DATE('16/12/2026','DD/MM/YYYY') GROUP BY SEQUENCIA ORDER BY SEQUENCIA",
      )
      out.cmp.push([
        a.cp,
        'base qtdneg=' + achou.q,
        'base custo=' + achou.v,
        r1.erro ? r1.erro : JSON.stringify(r1.rows),
      ])
    }
    /* a NF 7144696: TODOS os itens dela estao entre os 60? */
    out.n1500_itens = rodar(
      'SELECT COUNT(*) N FROM TGFITE I JOIN TGFCAB C ON C.NUNOTA=I.NUNOTA WHERE C.NUNOTA=7144696',
    ).rows
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
