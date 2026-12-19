/// <reference path="../pb_data/types.d.ts" />
routerAdd(
  'POST',
  '/backend/v1/casafruti/ajlimpar',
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
    const out = { total: 0, divergentes: 0, apagados: 0, erros: [], apagados_ids: [] }
    /* 1) coleta TUDO em memoria (regra: apagar dentro do laco de paginacao pula itens) */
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
      out.erros.push('leitura: ' + String(err).slice(0, 120))
    }
    /* 2) marca os que NAO existem no TGFCUS (ou divergem > 0,01) */
    const apagar = []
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
      if (r.erro) {
        out.erros.push('consulta: ' + r.erro)
        continue
      }
      const mapa = {}
      for (const row of r.rows || []) mapa[Number(row[0])] = Number(row[1])
      for (const x of bloco) {
        const erp = mapa[x.cp]
        if (erp === undefined || Math.abs(erp - x.v) > 0.01) apagar.push(x)
      }
    }
    out.divergentes = apagar.length
    /* 3) apaga DEPOIS, fora do laco */
    for (const x of apagar) {
      try {
        $app.delete($app.findRecordById('casafruti_custo', x.id))
        out.apagados++
        if (out.apagados_ids.length < 10) out.apagados_ids.push([x.cp, x.v])
      } catch (eg) {
        if (out.erros.length < 5) out.erros.push('del ' + x.cp + ': ' + String(eg).slice(0, 100))
      }
    }
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
