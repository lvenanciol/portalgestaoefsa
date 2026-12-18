/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA FINAL: replica o `montar` do hook, linha por linha, para achar onde
 * o total_valor_aa se perde. SO MEDICAO.
 */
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
        return { rows: rb.rows || [] }
      } catch (e) {
        return { rows: [], err: String(e) }
      }
    }
    const n = function (v) {
      if (v === null || v === undefined || v === '') return null
      const x = Number(v)
      return isNaN(x) ? null : x
    }
    const sqlPorEmpresa = function (tops, iniD, fimD) {
      return (
        'SELECT CAB.CODEMP, COUNT(DISTINCT CAB.NUNOTA) NOTAS, ' +
        '       ROUND(SUM(ITE.QTDNEG),2) QTD, ' +
        '       ROUND(SUM(ITE.VLRTOT),2) VALOR ' +
        'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
        "WHERE CAB.TIPMOV = 'V' AND CAB.CODTIPOPER IN (" +
        tops +
        ') ' +
        '  AND CAB.DTNEG >= ' +
        iniD +
        ' AND CAB.DTNEG < ' +
        fimD +
        'GROUP BY CAB.CODEMP ORDER BY CAB.CODEMP'
      )
    }
    const rEmp = rodar('SELECT CODEMP, RAZAOABREV FROM SANKHYA.TSIEMP ORDER BY CODEMP')
    const nomeEmp = {}
    for (let i = 0; i < (rEmp.rows || []).length; i++) {
      const row = rEmp.rows[i]
      const ce = n(row[0])
      const nome = row[1] ? String(row[1]) : ''
      if (ce === null) continue
      const t = nome.toUpperCase().trim()
      if (t === 'ADM' || t.indexOf('ADM ') === 0 || t.indexOf('ADMINISTRAT') === 0) continue
      nomeEmp[String(ce)] = nome
    }
    const rAA = rodar(
      sqlPorEmpresa(
        '1111',
        "TO_DATE('01/12/2025','DD/MM/YYYY')",
        "TO_DATE('01/01/2026','DD/MM/YYYY')",
      ),
    )
    let tValorAA = 0
    let tQtdAA = 0
    const det = []
    for (let i = 0; i < (rAA.rows || []).length; i++) {
      const row = rAA.rows[i]
      const ce = n(row[0])
      if (ce === null) continue
      const temNome = !!nomeEmp[String(ce)]
      const v = n(row[3]) || 0
      if (det.length < 12) det.push({ ce: ce, temNome: temNome, valor: v })
      if (!temNome) continue
      tValorAA += v
      tQtdAA += n(row[2]) || 0
    }
    throw new Error(
      'FIM::rows=' +
        (rAA.rows || []).length +
        ' tValorAA=' +
        Math.round(tValorAA * 100) / 100 +
        ' tQtdAA=' +
        Math.round(tQtdAA * 100) / 100 +
        ' det=' +
        JSON.stringify(det),
    )
  },
  function (app) {},
)
