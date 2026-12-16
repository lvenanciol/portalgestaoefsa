/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA 33 — custo do mapaCusto atual (HTTP paginado) vs findRecordsByFilter.
 * A rota /estoques monta `mapaCusto` com ate 80 paginas de 1000 via $http.
 * Aqui comparo com a leitura local que usei no inventario.
 */
migrate(
  function (app) {
    const out = {}
    const EMP = 1
    const DT = '2026-11-10'

    /* 1) como a rota faz hoje: HTTP paginado */
    let msHttp = 0
    let nHttp = 0
    try {
      const tokC = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
      const urlC = String($secrets.get('PB_INSTANCE_URL') || '')
      const t = new Date().getTime()
      let pg = 1
      while (pg <= 80) {
        const rC = $http.send({
          url:
            urlC +
            '/api/collections/casafruti_custo/records?perPage=1000&page=' +
            pg +
            '&sort=-data_ref&fields=codprod,cussemicm,data_ref&filter=' +
            encodeURIComponent('codemp = ' + EMP + " && data_ref <= '" + DT + "'"),
          method: 'GET',
          headers: { Authorization: tokC },
          timeout: 60,
        })
        const it = (rC.json && rC.json.items) || []
        if (!it.length) break
        nHttp += it.length
        if (it.length < 1000) break
        pg++
      }
      msHttp = new Date().getTime() - t
    } catch (e) {
      out.http = { erro: String(e).slice(0, 60) }
    }
    out.http = { ms: msHttp, linhas: nHttp }

    /* 2) a alternativa: query agregada no SQLite, 1 linha por produto */
    let msLocal = 0
    let nLocal = 0
    try {
      const t = new Date().getTime()
      /* GROUP BY com MAX(data_ref) no SELECT: o SQLite devolve as colunas da
         linha que tem o maior data_ref */
      const sql =
        'SELECT codprod, cussemicm, MAX(data_ref) AS dr FROM casafruti_custo ' +
        'WHERE codemp = ' +
        EMP +
        " AND data_ref <= '" +
        DT +
        "' GROUP BY codprod"
      const rows = app.db().newQuery(sql).all()
      nLocal = rows ? rows.length : 0
      msLocal = new Date().getTime() - t
    } catch (e) {
      out.local = { erro: String(e).slice(0, 80) }
    }
    out.local = { ms: msLocal, produtos: nLocal }

    throw new Error('S33::' + JSON.stringify(out))
  },
  function (app) {},
)
