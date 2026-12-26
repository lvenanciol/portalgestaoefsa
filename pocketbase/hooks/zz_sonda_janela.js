/**
 * SONDA TEMPORARIA - casa o custo com a NF por JANELA de dias (TAREFA NOTIFY a).
 * GET /backend/v1/zz-sonda-janela?periodo=202612&dias=10
 */
routerAdd(
  'GET',
  '/backend/v1/zz-sonda-janela',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticacao obrigatoria.')
    const q = e.requestInfo().query || {}
    const per = String(q.periodo || '202612')
    const dias = Math.min(30, Math.max(0, parseInt(String(q.dias || '10'), 10) || 10))
    const ano = parseInt(per.slice(0, 4), 10)
    const mes = parseInt(per.slice(4, 6), 10)
    const ini = String(ano) + String(mes).padStart(2, '0') + '01'
    const fim =
      mes === 12 ? String(ano + 1) + '0101' : String(ano) + String(mes + 1).padStart(2, '0') + '01'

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

    /**
     * TODAS as movimentações de ENTRADA de mercadoria no período, com o tipo:
     * C = compra, P = produção, E = entrada (devolução/ajuste), F = ?
     * Trago quantidade e valor unitário para conferir com o custo de TGFCUS.
     */
    const r = rodar(
      'SELECT CAB.CODEMP, ITE.CODPROD, CAB.TIPMOV, CAB.CODTIPOPER, ' +
        "TO_CHAR(CAB.DTNEG,'YYYY-MM-DD') DT, SUM(ITE.QTDNEG) QTD, " +
        'ROUND(SUM(ITE.VLRTOT) / NULLIF(SUM(ITE.QTDNEG),0),5) VLRUNIT ' +
        'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
        "WHERE CAB.TIPMOV IN ('C','P','E','F') AND CAB.DTNEG >= TO_DATE('" +
        ini +
        "','YYYYMMDD') AND CAB.DTNEG < TO_DATE('" +
        fim +
        "','YYYYMMDD') " +
        'GROUP BY CAB.CODEMP, ITE.CODPROD, CAB.TIPMOV, CAB.CODTIPOPER, CAB.DTNEG ' +
        'ORDER BY ITE.CODPROD, CAB.CODEMP, CAB.DTNEG',
    )

    const rCus = rodar(
      'SELECT CODEMP, CODPROD, ' +
        "TO_CHAR(DTATUAL,'YYYY-MM-DD') DT, CUSSEMICM " +
        'FROM TGFCUS WHERE DTATUAL >= TO_DATE(' +
        "'" +
        ini +
        "','YYYYMMDD') AND DTATUAL < TO_DATE('" +
        fim +
        "','YYYYMMDD') ORDER BY CODPROD, CODEMP, DTATUAL",
    )

    return e.json(200, {
      ok: true,
      periodo: per,
      janela_dias: dias,
      movimentos: { erro: r.erro || null, total: (r.rows || []).length, rows: r.rows || [] },
      tgfcus: { erro: rCus.erro || null, total: (rCus.rows || []).length, rows: rCus.rows || [] },
    })
  },
  $apis.requireAuth(),
)
