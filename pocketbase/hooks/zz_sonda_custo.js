/**
 * SONDA TEMPORARIA - por que ha atualizacao de custo sem NF de entrada (TAREFA NOTIFY a).
 * Investiga os movimentos que NAO sao TIPMOV='C' e que mexem em TGFCUS.
 * GET /backend/v1/zz-sonda-custo
 */
routerAdd(
  'GET',
  '/backend/v1/zz-sonda-custo',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticacao obrigatoria.')
    const q = e.requestInfo().query || {}
    const per = String(q.periodo || '202612')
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
     * 1) QUAIS TIPOS DE MOVIMENTO existem em TGFITE no periodo, por CODEMP.
     *    A minha consulta de entradas so usava TIPMOV='C' (compra). Se o custo
     *    muda por TRANSFERENCIA ('T'), PRODUCAO ('P') ou outro, eu nunca via.
     */
    const rTipos = rodar(
      'SELECT CAB.TIPMOV, COUNT(*) QTD, COUNT(DISTINCT CAB.NUNOTA) NFS ' +
        'FROM TGFCAB CAB WHERE CAB.DTNEG >= TO_DATE(' +
        "'" +
        ini +
        "','YYYYMMDD') AND CAB.DTNEG < TO_DATE('" +
        fim +
        "','YYYYMMDD') " +
        'GROUP BY CAB.TIPMOV ORDER BY 2 DESC',
    )

    /**
     * 2) OS 3 CASOS DO PRINT — todos os movimentos do produto no periodo,
     *    com o tipo, a quantidade e o valor unitario. É aqui que se vê se o
     *    custo veio de uma nota que eu não estava lendo.
     */
    const rMov = rodar(
      'SELECT CAB.CODEMP, CAB.NUNOTA, CAB.CODTIPOPER, CAB.TIPMOV, ' +
        "TO_CHAR(CAB.DTNEG,'YYYY-MM-DD') DT, ITE.CODPROD, ITE.QTDNEG, " +
        'ROUND(ITE.VLRTOT / NULLIF(ITE.QTDNEG,0),5) VLRUNIT ' +
        'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
        'WHERE ITE.CODPROD IN (17357,15076,17861,1300,18709,11384) ' +
        '  AND CAB.DTNEG >= TO_DATE(' +
        "'" +
        ini +
        "','YYYYMMDD') AND CAB.DTNEG < TO_DATE('" +
        fim +
        "','YYYYMMDD') " +
        'ORDER BY ITE.CODPROD, CAB.CODEMP, CAB.DTNEG',
    )

    /**
     * 3) O HISTORICO DE TGFCUS dos mesmos produtos — para ver a data exata em
     *    que o custo mudou e comparar com os movimentos.
     */
    const rCus = rodar(
      'SELECT CODEMP, CODPROD, ' +
        "TO_CHAR(DTATUAL,'YYYY-MM-DD HH24:MI') DT, CUSSEMICM, CUSMED " +
        'FROM TGFCUS WHERE CODPROD IN (17357,15076,17861,1300,18709,11384) ' +
        '  AND DTATUAL >= TO_DATE(' +
        "'" +
        ini +
        "','YYYYMMDD') AND DTATUAL < TO_DATE('" +
        fim +
        "','YYYYMMDD') " +
        'ORDER BY CODPROD, CODEMP, DTATUAL',
    )

    return e.json(200, {
      ok: true,
      periodo: per,
      tipos_movimento: { erro: rTipos.erro || null, rows: rTipos.rows || [] },
      movimentos: { erro: rMov.erro || null, rows: rMov.rows || [] },
      tgfcus: { erro: rCus.erro || null, rows: rCus.rows || [] },
    })
  },
  $apis.requireAuth(),
)
