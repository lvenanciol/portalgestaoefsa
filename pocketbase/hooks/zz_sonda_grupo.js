/**
 * SONDA TEMPORARIA - apagar depois (placeholder).
 * Mede o grupo (pai e folha) de cada produto no ERP, para definir
 * "revenda e embalagens" da TAREFA NOTIFY e.
 * GET /backend/v1/zz-sonda-grupo?periodo=202612
 */
routerAdd(
  'GET',
  '/backend/v1/zz-sonda-grupo',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticacao obrigatoria.')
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
     * GRUPO DE CADA PRODUTO — TGFPRO guarda o grupo folha (CODGRUPOPROD) e
     * TGFGRUPROD guarda a hierarquia (CODGRUPOPROD -> CODGRUPAI). O nome de
     * cada nível vem de TGFGRU (DESCRGRUPO).
     *
     * A árvore é: pai (10.000 HORTIFRUTI) -> folha (10.100 FRUTAS).
     */
    const r1 = rodar(
      'SELECT P.CODPROD, P.DESCRPROD, P.CODGRUPOPROD, ' +
        'NVL(GP.CODGRUPAI, -1) PAI, GF.DESCRGRUPO FOLHA, GA.DESCRGRUPO PAI_NOME ' +
        'FROM TGFPRO P ' +
        'LEFT JOIN TGFGRUPROD GP ON GP.CODGRUPOPROD = P.CODGRUPOPROD ' +
        'LEFT JOIN TGFGRU GF ON GF.CODGRUPO = P.CODGRUPOPROD ' +
        'LEFT JOIN TGFGRU GA ON GA.CODGRUPO = GP.CODGRUPAI ' +
        'ORDER BY P.CODPROD',
    )

    /**
     * A ARVORE DE GRUPOS INTEIRA — para eu ver qual folha é "embalagens" e
     * quais pais são revenda.
     */
    const r2 = rodar(
      'SELECT G.CODGRUPO, G.DESCRGRUPO, NVL(GP.CODGRUPAI,-1) PAI, GA.DESCRGRUPO PAI_NOME ' +
        'FROM TGFGRU G LEFT JOIN TGFGRUPROD GP ON GP.CODGRUPOPROD = G.CODGRUPO ' +
        'LEFT JOIN TGFGRU GA ON GA.CODGRUPO = GP.CODGRUPAI ORDER BY G.CODGRUPO',
    )

    return e.json(200, {
      ok: true,
      produtos: { erro: r1.erro || null, total: (r1.rows || []).length, rows: r1.rows || [] },
      grupos: { erro: r2.erro || null, total: (r2.rows || []).length, rows: r2.rows || [] },
    })
  },
  $apis.requireAuth(),
)
