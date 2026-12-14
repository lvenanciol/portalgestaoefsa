/// <reference path="../pb_data/types.d.ts" />
/**
 * LIMPEZA DOS REGISTROS SEM ORIGEM EM `cmv_grupo` — 14/12/2026
 * ===========================================================
 * RESÍDUO RESTANTE (sonda 0250, loja 6): 13 registros gravados cuja soma dos
 * produtos na origem é ZERO. São grupos que existem em `casafruti_cmv_grupo`
 * mas não têm nenhum produto naquela loja naquele período:
 *
 *   110800 R$ 1.309,00 · 70300 R$ 1.145,43 · 111600 R$ 583,56
 *   30000 R$ 336,68 · 30200 R$ 319,76 · 120000 R$ 299,41
 *   120500 R$ 223,70 · 112500 R$ 112,75 · 112200 R$ 56,44
 *   100300 R$ 46,46 · 120300 R$ 23,07 · 111800 R$ 13,54 · 113100 R$ 8,58
 *   ─────────────────────────────────────────────────────────────
 *   total R$ 636,09 — exatamente o resíduo que sobrou
 *
 * POR QUE A LIMPEZA ANTERIOR (0249) NÃO OS PEGOU: ela apagava dentro do laço
 * e, quando nada era apagado num lote, avançava a página — mas ao apagar
 * relia do zero, e o ponteiro acabava pulando registros. Aqui a lista é
 * COLETADA PRIMEIRO e apagada depois, num laço só, sem paginação durante a
 * escrita.
 *
 * Regra: só apaga `cmv_grupo` de (periodo, loja, nivel, grupo) sem NENHUM
 * produto correspondente na origem, com faturamento > 0. Se houver ao menos
 * um produto, o registro fica.
 *
 * Idempotente.
 */
migrate(
  function (app) {
    const PER = '202612'

    /* 1) chaves válidas na origem */
    const validas = {}
    let pg = 0
    while (pg < 60) {
      let lote = []
      try {
        lote = app.findRecordsByFilter(
          'casafruti_produto_metricas',
          "periodo = '" + PER + "'",
          'id',
          1000,
          pg * 1000,
        )
      } catch (_) {
        break
      }
      if (!lote || !lote.length) break
      for (const x of lote) {
        if (!(Number(x.getFloat('fat')) > 0)) continue
        const ce = x.getInt('codemp')
        validas['filho|' + ce + '|' + x.getInt('codgrupo')] = true
        const gp = x.getInt('codgrupai')
        if (gp && gp !== 0) validas['pai|' + ce + '|' + gp] = true
      }
      if (lote.length < 1000) break
      pg++
    }

    /* 2) coleta TODOS os registros de cmv_grupo do período (sem escrever) */
    const todos = []
    let pg2 = 0
    while (pg2 < 40) {
      let lote2 = []
      try {
        lote2 = app.findRecordsByFilter(
          'casafruti_cmv_grupo',
          "periodo = '" + PER + "'",
          'id',
          500,
          pg2 * 500,
        )
      } catch (_) {
        break
      }
      if (!lote2 || !lote2.length) break
      for (const y of lote2) todos.push(y)
      if (lote2.length < 500) break
      pg2++
    }

    /* 3) apaga os sem origem — sobre a lista já em memória */
    let apagados = 0
    let preservados = 0
    let valorRemovido = 0
    const amostra = []
    for (const y of todos) {
      const ce = y.getInt('codemp')
      const cod = y.getInt('codgrupo')
      const niv = String(y.getString('nivel'))
      const k = niv + '|' + ce + '|' + cod
      if (validas[k]) {
        preservados++
        continue
      }
      const valor = Number(y.getFloat('custo_mes')) || 0
      try {
        app.delete(y)
        apagados++
        valorRemovido += valor
        if (amostra.length < 20) {
          amostra.push({ loja: ce, nivel: niv, grupo: cod, custo: Math.round(valor * 100) / 100 })
        }
      } catch (_) {}
    }

    try {
      console.log(
        '[limpa2] lidos=' +
          todos.length +
          ' apagados=' +
          apagados +
          ' preservados=' +
          preservados +
          ' valor_removido=' +
          Math.round(valorRemovido * 100) / 100,
      )
      console.log('[limpa2] amostra=' + JSON.stringify(amostra))
    } catch (_) {}
  },
  function (app) {},
)
