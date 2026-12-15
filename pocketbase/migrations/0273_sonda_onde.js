/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA — onde ficam os 18 s que sobraram no N1? (15/12/2026)
 * ==========================================================
 * A leitura da derivada já está ativa (log: `derivada usada: nivel=pai
 * linhas=131 produtos_evitados=48076`), mas o tempo continua 18-20 s.
 *
 * Então o custo está em OUTRO lugar. Meço, isoladamente:
 *   1) a consulta ao ERP que a rota faz por requisição (se houver);
 *   2) a leitura de `casafruti_grupo_metricas` + `cmv_grupo` (a derivada);
 *   3) o tempo total da rota, para comparar.
 *
 * SOMENTE LEITURA.
 */
migrate(
  function (app) {
    const out = {}
    const PER = '202612'

    /* 1) derivada — quanto custa ler as 131 + 114 linhas */
    let t0 = new Date().getTime()
    let linhasG = 0
    let pg = 0
    while (pg < 8) {
      let l = []
      try {
        l = app.findRecordsByFilter(
          'casafruti_grupo_metricas',
          "periodo = '" + PER + "' && nivel = 'pai'",
          'codgrupo',
          500,
          0,
        )
      } catch (_) {
        break
      }
      linhasG += (l || []).length
      break
    }
    let linhasC = 0
    pg = 0
    while (pg < 8) {
      let l = []
      try {
        l = app.findRecordsByFilter(
          'casafruti_cmv_grupo',
          "periodo = '" + PER + "' && nivel = 'pai'",
          'codgrupo',
          500,
          0,
        )
      } catch (_) {
        break
      }
      linhasC += (l || []).length
      break
    }
    out.derivada = {
      ms: new Date().getTime() - t0,
      linhas_grupo: linhasG,
      linhas_cmv: linhasC,
    }

    /* 2) a consulta "atualizado" que o portão faz (2 leituras -updated) */
    t0 = new Date().getTime()
    try {
      app.findRecordsByFilter(
        'casafruti_grupo_metricas',
        "periodo = '" + PER + "' && nivel = 'pai'",
        '-updated',
        1,
        0,
      )
    } catch (_) {}
    try {
      app.findRecordsByFilter(
        'casafruti_produto_metricas',
        "periodo = '" + PER + "'",
        '-updated',
        1,
        0,
      )
    } catch (_) {}
    out.portao_updated = { ms: new Date().getTime() - t0 }

    /* 3) leitura do cache de árvore (o que já existe) */
    t0 = new Date().getTime()
    let cacheN = 0
    try {
      const lc = app.findRecordsByFilter('sankhya_cache', "chave ~ 'casafruti_arv_'", 'id', 10, 0)
      cacheN = (lc || []).length
    } catch (_) {}
    out.cache = { ms: new Date().getTime() - t0, registros: cacheN }

    throw new Error('ONDE::' + JSON.stringify(out))
  },
  function (app) {},
)
