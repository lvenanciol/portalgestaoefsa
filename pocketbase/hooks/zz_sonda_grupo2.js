/**
 * SONDA TEMPORARIA - mede o que explica cada mudanca de custo (TAREFA NOTIFY a).
 * Recebe a lista de produtos do alerta e devolve, para cada (loja, produto,
 * data do custo), as entradas de mercadoria dos 20 dias anteriores.
 * GET /backend/v1/zz-sonda-expl?periodo=202612
 */
routerAdd(
  'GET',
  '/backend/v1/zz-sonda-expl',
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
     * OS PRODUTOS DO ALERTA (da coleção local, sem consultar o ERP).
     * Uso a `casafruti_custo` para descobrir onde cada um mudou de custo no
     * mês — é o mesmo que o alerta faz.
     */
    const achados = []
    try {
      for (const emp of [1, 3, 4, 6, 8, 9, 10, 11, 12, 13, 14]) {
        const linhas = $app.findRecordsByFilter(
          'casafruti_custo',
          'codemp = ' +
            emp +
            " && data_ref >= '" +
            ini.slice(0, 4) +
            '-' +
            ini.slice(4, 6) +
            "-01' && data_ref < '" +
            fim.slice(0, 4) +
            '-' +
            fim.slice(4, 6) +
            "-01'",
          'codprod,-data_ref',
          1000,
          0,
        )
        for (const r of linhas || []) {
          achados.push({
            emp: emp,
            cp: r.getInt('codprod'),
            dt: String(r.getString('data_ref') || '').slice(0, 10),
            cu: Number(r.getFloat('cussemicm')) || 0,
          })
        }
      }
    } catch (_) {}

    /* só os que importam: um por (emp, prod, data) */
    const vistos = {}
    const alvo = []
    for (const a of achados) {
      const k = a.emp + '|' + a.cp + '|' + a.dt
      if (vistos[k]) continue
      vistos[k] = 1
      alvo.push(a)
    }

    /**
     * ENTRADAS dos produtos do alerta, com TIPO. Inclui C/P/E/F e também as
     * TRANSFERÊNCIAS, que são TIPMOV='C' com TOP 1450/1451.
     */
    const prods = {}
    for (const a of alvo) prods[a.cp] = 1
    const lista = Object.keys(prods)
    const movs = []
    for (let i = 0; i < lista.length; i += 30) {
      const bloco = lista.slice(i, i + 30).join(',')
      const r = rodar(
        'SELECT CAB.CODEMP, ITE.CODPROD, CAB.TIPMOV, CAB.CODTIPOPER, ' +
          "TO_CHAR(CAB.DTNEG,'YYYY-MM-DD') DT, CAB.NUNOTA, SUM(ITE.QTDNEG) QTD, " +
          'ROUND(SUM(ITE.VLRTOT) / NULLIF(SUM(ITE.QTDNEG),0),5) VLRUNIT ' +
          'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
          "WHERE CAB.TIPMOV IN ('C','P','E','F') " +
          '  AND ITE.CODPROD IN (' +
          bloco +
          ') ' +
          '  AND CAB.DTNEG >= TO_DATE(' +
          "'" +
          ini +
          "','YYYYMMDD') AND CAB.DTNEG < TO_DATE('" +
          fim +
          "','YYYYMMDD') " +
          'GROUP BY CAB.CODEMP, ITE.CODPROD, CAB.TIPMOV, CAB.CODTIPOPER, CAB.DTNEG, CAB.NUNOTA ' +
          'ORDER BY ITE.CODPROD, CAB.CODEMP, CAB.DTNEG',
      )
      if (r.erro) return e.json(502, { ok: false, erro: 'movimentos: ' + r.erro })
      for (const row of r.rows || []) movs.push(row)
    }

    return e.json(200, {
      ok: true,
      periodo: per,
      alvo_total: alvo.length,
      produtos: lista.length,
      movimentos_total: movs.length,
      movimentos: movs,
    })
  },
  $apis.requireAuth(),
)
