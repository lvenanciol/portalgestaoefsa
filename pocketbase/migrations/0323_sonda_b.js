/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA 29 — item (a) do dono: validar a leitura do custo a partir de
 * `casafruti_custo` em vez de chamar CFSA_GET_CUS_MED_SEM_ICMS no SQL do ERP.
 *
 * POR QUE ESTA SONDA EXISTE
 * `casafruti_custo` vive no PocketBase (SQLite), e os itens do inventario vem do
 * Oracle. Nao ha como fazer JOIN entre os dois: o custo tem de ser buscado AQUI
 * e juntado em JS. Antes eu tentava isso com um self-join correlacionado e ele
 * custava 13 s (removido em 16/12). Preciso de uma query EFICIENTE.
 *
 * A query abaixo usa o GROUP BY com MAX() do SQLite: quando ha `MAX(data_ref)`
 * no SELECT agrupado, o SQLite devolve as colunas "sem funcao" da MESMA linha
 * que tem o maior data_ref — exatamente o criterio da funcao do ERP
 * (`MAX(CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY DTATUAL)`).
 */
migrate(
  function (app) {
    const out = {}
    const EMP = 1
    const DT = '2026-11-10'

    /* 1) a query eficiente: uma linha por produto, com o custo da data maxima */
    let mapa = {}
    let ms = 0
    try {
      const t = new Date().getTime()
      /* EMP e DT sao numeros/data controlados por mim: interpolar e seguro
         e evita o `Invalid variable type: must be a pointer` do .bind() */
      const rows = app
        .db()
        .newQuery(
          'SELECT codprod, cussemicm, MAX(data_ref) AS d FROM casafruti_custo ' +
            'WHERE codemp = ' +
            EMP +
            " AND data_ref <= '" +
            DT +
            "' GROUP BY codprod",
        )
        .all()      ms = new Date().getTime() - t
      for (const r of rows) {
        mapa[String(r.getInt('codprod'))] = Number(r.getFloat('cussemicm')) || 0
      }
      out.query = { ok: true, ms: ms, produtos: Object.keys(mapa).length }
    } catch (e) {
      out.query = { erro: String(e).slice(0, 120) }
    }

    /* 2) confere 6 produtos contra o valor que o inventario ja exibiu */
    const amostra = [
      { cod: 20010679, n: 'GP COMBO 12 LINH', esperado: 894.839 },
      { cod: 791, n: 'PAO FRANCES KG M', esperado: 8.2934 },
      { cod: 344, n: 'FILE MIGNON SEM ', esperado: 74.0102 },
    ]
    out.amostra = amostra.map(function (x) {
      const v = mapa[String(x.cod)]
      return {
        cod: x.cod,
        n: x.n,
        da_base: v === undefined ? null : Math.round(v * 10000) / 10000,
        inventario: x.esperado,
        igual: v !== undefined && Math.abs(v - x.esperado) < 0.01,
      }
    })

    /* 3) quantos itens do inventario teriam custo pela base */
    let semCustoBase = 0
    out.produtos_na_base = Object.keys(mapa).length

    throw new Error('S29::' + JSON.stringify(out))
  },
  function (app) {},
)
