/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA — a HIERARQUIA de grupos está correta? (15/12/2026)
 * =========================================================
 * O print mostra BOVINO como subgrupo de HORTIFRUTI. Mas na tabela,
 * BOVINO (codgrupo 100200) tem `codgrupai = 100000` — e 100000 é AÇOUGUE.
 *
 * Duas leituras possíveis, e a diferença é tudo:
 *   (a) o pai real é AÇOUGUE (100000) → a TELA está agrupando errado;
 *   (b) o campo `codgrupai` está preenchido de um jeito que a tela lê como
 *       "prefixo" e não como id → a BASE está ambígua.
 *
 * O que preciso saber:
 *   1) todos os grupos PAI com codgrupo e nome;
 *   2) para cada subgrupo, o codgrupai e o nome desse pai;
 *   3) quantos subgrupos caem em cada pai;
 *   4) se existe grupo cujo codgrupo seja 100000 e nome AÇOUGUE;
 *   5) o faturamento de HORTIFRUTI e AÇOUGUE no mês.
 *
 * SOMENTE LEITURA.
 */
migrate(
  function (app) {
    const PER = '202612'
    const out = { pais: {}, filhos_por_pai: {}, amostra_filhos: [], orfaos: [] }

    /* 1) pais + faturamento de faturamento (grupo_metricas tem fat) */
    const paiFat = {}
    let pg = 0
    while (pg < 10) {
      let lote = []
      try {
        lote = app.findRecordsByFilter(
          'casafruti_grupo_metricas',
          "periodo = '" + PER + "' && nivel = 'pai'",
          'codgrupo',
          200,
          0,
        )
      } catch (_) {
        break
      }
      for (const x of lote || []) {
        const cod = String(x.getInt('codgrupo'))
        if (!out.pais[cod]) out.pais[cod] = { nome: String(x.getString('grupo')), fat: 0, cmv: 0 }
        out.pais[cod].fat += Number(x.getFloat('fat_mes')) || 0
      }
      break
    }
    pg = 0
    while (pg < 10) {
      let lote = []
      try {
        lote = app.findRecordsByFilter(
          'casafruti_cmv_grupo',
          "periodo = '" + PER + "' && nivel = 'pai'",
          'codgrupo',
          200,
          0,
        )
      } catch (_) {
        break
      }
      for (const x of lote || []) {
        const cod = String(x.getInt('codgrupo'))
        if (!out.pais[cod]) out.pais[cod] = { nome: String(x.getString('grupo')), fat: 0, cmv: 0 }
        out.pais[cod].cmv += Number(x.getFloat('custo_mes')) || 0
      }
      break
    }

    /* 2) filhos: codgrupai → quantos, e o nome do pai segundo o id */
    pg = 0
    while (pg < 10) {
      let lote = []
      try {
        lote = app.findRecordsByFilter(
          'casafruti_grupo_metricas',
          "periodo = '" + PER + "' && nivel = 'filho'",
          'codgrupo',
          500,
          0,
        )
      } catch (_) {
        break
      }
      for (const x of lote || []) {
        const cod = x.getInt('codgrupo')
        const cp = String(x.getInt('codgrupai'))
        if (!out.filhos_por_pai[cp]) out.filhos_por_pai[cp] = { nome_pai: '', qtd: 0, exemplos: [] }
        out.filhos_por_pai[cp].qtd++
        if (out.filhos_por_pai[cp].exemplos.length < 4) {
          out.filhos_por_pai[cp].exemplos.push(String(x.getString('grupo')) + '(' + cod + ')')
        }
        if (out.amostra_filhos.length < 25) {
          out.amostra_filhos.push({
            cod: cod,
            nome: String(x.getString('grupo')),
            codgrupai: x.getInt('codgrupai'),
            fat: Math.round((Number(x.getFloat('fat_mes')) || 0) * 100) / 100,
          })
        }
      }
      break
    }

    /* 3) nome do pai para cada codgrupai que aparece */
    for (const cp in out.filhos_por_pai) {
      const p = out.pais[cp]
      out.filhos_por_pai[cp].nome_pai = p ? p.nome : 'NAO_EXISTE_COMO_PAI'
    }

    /* 4) arredonda os pais */
    for (const k in out.pais) {
      out.pais[k].fat = Math.round(out.pais[k].fat * 100) / 100
      out.pais[k].cmv = Math.round(out.pais[k].cmv * 100) / 100
      out.pais[k].pct = out.pais[k].fat
        ? Math.round((out.pais[k].cmv / out.pais[k].fat) * 10000) / 100
        : null
    }

    throw new Error('ARVORE::' + JSON.stringify(out))
  },
  function (app) {},
)
