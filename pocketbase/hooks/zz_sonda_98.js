/**
 * SONDA TEMPORARIA - movimentos e TGFCUS EXATOS dos produtos do alerta.
 * GET /backend/v1/zz-sonda-98?periodo=202612
 */
routerAdd(
  'GET',
  '/backend/v1/zz-sonda-98',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticacao obrigatoria.')
    const q = e.requestInfo().query || {}
    const per = String(q.periodo || '202612')
    const ano = parseInt(per.slice(0, 4), 10)
    const mes = parseInt(per.slice(4, 6), 10)
    /* janela de 3 meses para trás: o custo pode vir de entrada anterior */
    const mesesAtras = 3
    const dtFim = new Date(Date.UTC(ano, mes, 1))
    const dtIni = new Date(Date.UTC(ano, mes - mesesAtras, 1))
    const ini = dtIni.toISOString().slice(0, 10).replace(/-/g, '')
    const fim = dtFim.toISOString().slice(0, 10).replace(/-/g, '')

    const edgeP = $secrets.get('PGE_EDGE_URL') || ''
    const secP = $secrets.get('PGE_PROXY_SECRET') || ''
    if (!edgeP || !secP) return e.json(502, { ok: false, erro: 'Proxy nao configurado.' })
    let credP = null
    try {
      const cfgP = $app.findFirstRecordByFilter(
        'integracoes_config',
        "integracao = 'sankhya_casafruti'",
      )
      if (cfgP) {
        let ccP = {}
        try {
          const sP = cfgP.getString('config')
          if (sP) ccP = JSON.parse(sP)
        } catch (_) {}
        const limpoP = function (v) {
          const s = String(v || '').trim()
          return s && s.indexOf('\u00e2\u20ac\u00a2') === -1 ? s : ''
        }
        credP = {
          base_url: limpoP(ccP.base_url) || 'https://api.sankhya.com.br',
          x_token: limpoP(ccP.x_token) || limpoP(ccP.token),
          user: String(ccP.user || '').trim(),
          password: limpoP(ccP.password),
        }
      }
    } catch (_) {}
    if (!credP || !credP.x_token) return e.json(400, { ok: false, erro: 'X-Token ausente.' })

    const rodar = function (sql) {
      try {
        const res = $http.send({
          url: edgeP,
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': secP },
          body: JSON.stringify({
            op: 'dbExplorer',
            empresa: 'casafruti',
            credenciais: credP,
            payload: {
              requestBody: {
                serviceName: 'DbExplorerSP.executeQuery',
                requestBody: { sql: sql },
              },
            },
          }),
          timeout: 170,
        })
        if (res.statusCode !== 200) return { erro: 'HTTP ' + res.statusCode }
        const dd = res.json || {}
        const rb = (dd.data && dd.data.responseBody) || {}
        if (rb.rows === undefined) return { erro: 'sem rows' }
        return { rows: rb.rows || [] }
      } catch (errP) {
        return { erro: String(errP).slice(0, 140) }
      }
    }

    /* a lista dos 98 vem do proprio alerta, mas aqui basta o cache local */
    const pares = []
    try {
      const snap = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
        c: 'casafruti_saltos_custo_' + per,
      })
      if (snap) {
        const arr = JSON.parse(String(snap.getString('payload') || '[]'))
        const visto = {}
        for (const a of arr) {
          const k = a.codemp + '|' + a.codprod
          if (!visto[k]) {
            visto[k] = 1
            pares.push([Number(a.codemp), Number(a.codprod)])
          }
        }
      }
    } catch (_) {}

    const cods = []
    const vistos = {}
    for (const p of pares) {
      if (!vistos[p[1]]) {
        vistos[p[1]] = 1
        cods.push(p[1])
      }
    }
    if (!cods.length) return e.json(400, { ok: false, erro: 'Cache de saltos vazio.' })

    /* movimentos: TODOS os tipos, 3 meses */
    const movs = []
    const erros = []
    for (let i = 0; i < cods.length; i += 25) {
      const bloco = cods.slice(i, i + 25).join(',')
      const r = rodar(
        'SELECT CAB.CODEMP, ITE.CODPROD, CAB.TIPMOV, CAB.CODTIPOPER, ' +
          "TO_CHAR(CAB.DTNEG,'YYYY-MM-DD') DT, CAB.NUNOTA, " +
          'SUM(ITE.QTDNEG) QTD, ROUND(SUM(ITE.VLRTOT),2) VLRTOT, ' +
          'ROUND(SUM(ITE.VLRTOT) / NULLIF(SUM(ITE.QTDNEG),0),6) VLRUNIT ' +
          'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
          'WHERE ITE.CODPROD IN (' +
          bloco +
          ') AND CAB.DTNEG >= TO_DATE(' +
          "'" +
          ini +
          "','YYYYMMDD') AND CAB.DTNEG < TO_DATE('" +
          fim +
          "','YYYYMMDD') " +
          'GROUP BY CAB.CODEMP, ITE.CODPROD, CAB.TIPMOV, CAB.CODTIPOPER, CAB.DTNEG, CAB.NUNOTA ' +
          'ORDER BY ITE.CODPROD, CAB.CODEMP, CAB.DTNEG',
      )
      if (r.erro) erros.push('bloco ' + i + ': ' + r.erro)
      for (const row of r.rows || []) movs.push(row)
    }

    /* TGFCUS: 3 meses */
    const cus = []
    for (let i = 0; i < cods.length; i += 25) {
      const bloco = cods.slice(i, i + 25).join(',')
      const r = rodar(
        'SELECT CODEMP, CODPROD, ' +
          "TO_CHAR(DTATUAL,'YYYY-MM-DD') DT, CUSSEMICM " +
          'FROM TGFCUS WHERE CODPROD IN (' +
          bloco +
          ') AND DTATUAL >= TO_DATE(' +
          "'" +
          ini +
          "','YYYYMMDD') AND DTATUAL < TO_DATE('" +
          fim +
          "','YYYYMMDD') ORDER BY CODPROD, CODEMP, DTATUAL",
      )
      if (r.erro) erros.push('cus bloco ' + i + ': ' + r.erro)
      for (const row of r.rows || []) cus.push(row)
    }

    return e.json(200, {
      ok: true,
      periodo: per,
      janela: ini + ' a ' + fim,
      produtos: cods.length,
      pares: pares.length,
      movimentos: movs,
      tgfcus: cus,
      erros: erros,
    })
  },
  $apis.requireAuth(),
)
