/// <reference path="../pb_data/types.d.ts" />
/**
 * RECARGA DIRETA DO CD RJ (emp 11) — via TGFCUS, sem passar pela rota HTTP.
 * A rota deu exceção de rede; aqui falo direto com o ERP pelo proxy.
 * Termina sem throw (grava, não pode dar rollback).
 */
migrate(
  function (app) {
    /* credenciais do proxy Sankhya Casafruti */
    const edgeUrl = $secrets.get('PGE_EDGE_URL') || ''
    const edgeSecret = $secrets.get('PGE_PROXY_SECRET') || ''
    if (!edgeUrl || !edgeSecret) {
      console.log('[rec11] sem proxy configurado')
      return
    }

    let cred = null
    try {
      const cfgRec = app.findFirstRecordByFilter(
        'integracoes_config',
        "integracao = 'sankhya_casafruti'",
      )
      if (cfgRec) {
        let cc = {}
        try {
          const s1 = cfgRec.getString('config')
          if (s1) cc = JSON.parse(s1)
        } catch (_) {}
        if (!cc || !Object.keys(cc).length) {
          try {
            const o1 = cfgRec.get('config')
            if (o1 && typeof o1 === 'object') cc = o1
            else if (typeof o1 === 'string' && o1) cc = JSON.parse(o1)
          } catch (_) {}
        }
        const limpo = function (v) {
          const s = String(v || '').trim()
          return s && s.indexOf('\u2022') === -1 ? s : ''
        }
        cred = {
          base_url: limpo(cc.base_url) || 'https://api.sankhya.com.br',
          x_token: limpo(cc.x_token) || limpo(cc.token),
          user: String(cc.user || '').trim(),
          password: limpo(cc.password),
        }
      }
    } catch (_) {}
    if (!cred || !cred.x_token) {
      console.log('[rec11] sem credencial Casafruti')
      return
    }

    const EMP = 11
    let col = null
    try {
      col = app.findCollectionByNameOrId('casafruti_custo')
    } catch (_) {
      console.log('[rec11] colecao casafruti_custo ausente')
      return
    }

    /* a MESMA consulta da rota: TGFCUS, custo sem ICMS, janela de 1200 dias */
    const sql =
      'SELECT CODPROD, CODEMP, TO_CHAR(DTATUAL,' +
      "'YYYY-MM-DD') D, CUSSEMICM, CUSMED, QTDNEG " +
      'FROM ( SELECT CODPROD, CODEMP, DTATUAL, CUSSEMICM, CUSMED, QTDNEG FROM TGFCUS ' +
      'WHERE CODEMP = ' +
      EMP +
      ' AND DTATUAL >= TRUNC(SYSDATE) - 1200 ' +
      'AND DTATUAL <= TRUNC(SYSDATE) ORDER BY DTATUAL DESC ) ' +
      'WHERE ROWNUM <= 20000'

    let rows = []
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
            requestBody: {
              serviceName: 'DbExplorerSP.executeQuery',
              requestBody: { sql: sql },
            },
          },
        }),
        timeout: 120,
      })
      const dd = res.json || {}
      const rb = (dd.data && dd.data.responseBody) || {}
      rows = rb.rows || []
      if (rb.error) console.log('[rec11] ERP erro: ' + String(rb.error).slice(0, 100))
    } catch (e) {
      console.log('[rec11] EXCECAO: ' + String(e).slice(0, 120))
      return
    }

    let novas = 0
    let upd = 0
    for (const row of rows) {
      try {
        const cp = Number(row[0])
        const ce = Number(row[1])
        const dr = String(row[2] || '')
        if (!cp || !ce || !dr) continue
        let achou = null
        try {
          achou = app.findFirstRecordByFilter(
            'casafruti_custo',
            'codprod = ' + cp + ' && codemp = ' + ce + " && data_ref = '" + dr + "'",
          )
        } catch (_) {}
        if (achou) continue
        const novo = new Record(col)
        novo.set('codprod', cp)
        novo.set('codemp', ce)
        novo.set('data_ref', dr)
        novo.set('cussemicm', row[3] === null ? 0 : Number(row[3]))
        novo.set('cusmed', row[4] === null ? 0 : Number(row[4]))
        novo.set('qtdneg', row[5] === null ? 0 : Number(row[5]))
        app.save(novo)
        novas++
      } catch (_) {}
    }

    console.log('[rec11] lidas=' + rows.length + ' novas=' + novas)
  },
  function (app) {},
)
