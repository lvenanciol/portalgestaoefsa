/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA: as 6 consultas em sequencia — alguma falha e o hook engole o erro?
 * O `rodar` do hook devolve `{erro}` e `montar` le `rAA.rows` que fica
 * undefined -> soma 0 SEM avisar. SO MEDICAO.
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
      const t0 = Date.now()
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
          timeout: 180,
        })
        if (res.statusCode !== 200)
          return { ms: Date.now() - t0, erro: 'edge HTTP ' + res.statusCode }
        const d = res.json || {}
        const rb = (d.data && d.data.responseBody) || {}
        if (rb.rows === undefined) {
          return {
            ms: Date.now() - t0,
            erro: (d.data && (d.data.statusMessage || d.data.erro)) || 'sem rows',
            status: d.data && d.data.status,
          }
        }
        return { ms: Date.now() - t0, n: rb.rows.length }
      } catch (err) {
        return { ms: Date.now() - t0, erro: 'excecao: ' + String(err).slice(0, 120) }
      }
    }
    const sqlPorEmpresa = function (tops, iniD, fimD) {
      return (
        'SELECT CAB.CODEMP, COUNT(DISTINCT CAB.NUNOTA) NOTAS, ' +
        '       ROUND(SUM(ITE.QTDNEG),2) QTD, ROUND(SUM(ITE.VLRTOT),2) VALOR ' +
        'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
        "WHERE CAB.TIPMOV = 'V' AND CAB.CODTIPOPER IN (" +
        tops +
        ') AND CAB.DTNEG >= ' +
        iniD +
        ' AND CAB.DTNEG < ' +
        fimD +
        ' GROUP BY CAB.CODEMP ORDER BY CAB.CODEMP'
      )
    }
    const ini = "TO_DATE('01/12/2026','DD/MM/YYYY')"
    const fim = "TO_DATE('01/01/2027','DD/MM/YYYY')"
    const iniAA = "TO_DATE('01/12/2025','DD/MM/YYYY')"
    const fimAA = "TO_DATE('01/01/2026','DD/MM/YYYY')"
    const iniMA = "TO_DATE('01/11/2026','DD/MM/YYYY')"
    const fimMA = "TO_DATE('01/12/2026','DD/MM/YYYY')"

    const seq = {}
    seq.perda = rodar(sqlPorEmpresa('1111', ini, fim))
    seq.consumo = rodar(sqlPorEmpresa('1109', ini, fim))
    seq.perdaAA = rodar(sqlPorEmpresa('1111', iniAA, fimAA))
    seq.consumoAA = rodar(sqlPorEmpresa('1109', iniAA, fimAA))
    seq.perdaMA = rodar(sqlPorEmpresa('1111', iniMA, fimMA))
    seq.consumoMA = rodar(sqlPorEmpresa('1109', iniMA, fimMA))
    seq.emp = rodar('SELECT CODEMP, RAZAOABREV FROM SANKHYA.TSIEMP ORDER BY CODEMP')

    throw new Error('SEQ::' + JSON.stringify(seq))
  },
  function (app) {},
)
