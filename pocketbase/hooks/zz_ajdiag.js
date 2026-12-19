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
    const out = { total: 0, divergentes: 0, estoque_com: 0, estoque_sem: 0, amostra: [] }
    let regs = []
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
        regs.push({ id: r.id, cp: r.getInt('codprod'), v: r.getFloat('cussemicm') })
    } catch (err) {
      out.erro = String(err).slice(0, 150)
    }
    /* identifica os divergentes do TGFCUS */
    const div = {}
    for (let i = 0; i < regs.length; i += 40) {
      const bloco = regs.slice(i, i + 40)
      const lista = bloco
        .map(function (x) {
          return x.cp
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
        const erp = mapa[x.cp]
        if (erp === undefined || Math.abs(erp - x.v) > 0.01) {
          div[x.cp] = x
          out.divergentes++
        }
      }
    }
    /* pega a QUANTIDADE de inventario (seq 2) de 16/12 para cada divergente e
     calcula o efeito: com o valor espurio x com o custo correto (funcao) */
    const cps = Object.keys(div)
    for (let i = 0; i < cps.length; i += 40) {
      const bloco = cps.slice(i, i + 40)
      const lista = bloco
        .map(function (x) {
          return div[x].cp
        })
        .join(',')
      const r = rodar(
        'SELECT CODPROD, SUM(QTDEST) Q FROM TGFCTE WHERE CODEMP=8 AND CODPROD IN (' +
          lista +
          ") AND DTCONTAGEM=TO_DATE('16/12/2026','DD/MM/YYYY') AND SEQUENCIA=2 GROUP BY CODPROD",
      )
      const mapaQ = {}
      for (const row of r.rows || []) mapaQ[Number(row[0])] = Number(row[1])
      const r2 = rodar(
        "SELECT CODPROD, CFSA_GET_CUS_MED_SEM_ICMS(CODPROD, TO_DATE('16/12/2026','DD/MM/YYYY'), 8, NULL) V FROM TGFPRO WHERE CODPROD IN (" +
          lista +
          ')',
      )
      const mapaV = {}
      for (const row of r2.rows || []) mapaV[Number(row[0])] = Number(row[1])
      for (const k of bloco) {
        const x = div[k]
        const q = mapaQ[x.cp] || 0
        const vReal = mapaV[x.cp] || 0
        out.estoque_com += q * x.v
        out.estoque_sem += q * (vReal > 0.01 ? vReal : x.v)
        if (out.amostra.length < 10 && q > 0)
          out.amostra.push([
            x.cp,
            q,
            x.v,
            vReal,
            Math.round(q * x.v * 100) / 100,
            Math.round(q * (vReal > 0.01 ? vReal : x.v) * 100) / 100,
          ])
      }
    }
    out.estoque_com = Math.round(out.estoque_com * 100) / 100
    out.estoque_sem = Math.round(out.estoque_sem * 100) / 100
    out.delta = Math.round((out.estoque_com - out.estoque_sem) * 100) / 100
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
