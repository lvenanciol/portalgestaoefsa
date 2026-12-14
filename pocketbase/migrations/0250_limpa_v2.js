/// <reference path="../pb_data/types.d.ts" />
/**
 * LIMPEZA DEFINITIVA DOS REGISTROS SEM ORIGEM — 14/12/2026
 * =======================================================
 * RESÍDUO: R$ 636,09, todo na loja 6, em registros de `casafruti_cmv_grupo`
 * cuja soma de produtos na origem é ZERO.
 *
 * POR QUE AS TENTATIVAS ANTERIORES NÃO RESOLVERAM:
 *  1. A primeira limpeza apagava DENTRO do laço de paginação; ao remover
 *     registros a lista deslocava e alguns eram pulados. Ela funcionou em
 *     parte (o resíduo caiu de 658,30 para 636,09 — a loja 4 zerou).
 *  2. A segunda tentativa foi escrita no MESMO arquivo `0249_limpa_fantasma.js`.
 *     O Skip registra a migration aplicada pelo NOME do arquivo: reescrever o
 *     conteúdo não faz ela rodar de novo. O apply respondeu "ok" porque não
 *     havia nada novo para aplicar.
 *
 * ESTA VERSÃO: arquivo novo (0250), e a lista é COLETADA INTEIRA antes de
 * qualquer escrita — nenhuma paginação acontece durante a remoção.
 *
 * Regra: apaga `cmv_grupo` de (periodo, loja, nivel, grupo) sem NENHUM produto
 * correspondente na origem com faturamento > 0. Se houver ao menos um, fica.
 */
migrate(
  function (app) {
    const PER = '202612'

    /* ---------- 1) chaves válidas na origem ---------- */
    const validas = {}
    let pg = 0
    let prodLidos = 0
    while (pg < 80) {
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
        prodLidos++
        if (!(Number(x.getFloat('fat')) > 0)) continue
        const ce = x.getInt('codemp')
        validas['filho|' + ce + '|' + x.getInt('codgrupo')] = true
        const gp = x.getInt('codgrupai')
        if (gp && gp !== 0) validas['pai|' + ce + '|' + gp] = true
      }
      if (lote.length < 1000) break
      pg++
    }

    /* ---------- 2) coleta TUDO de cmv_grupo do período ---------- */
    const todos = []
    let pg2 = 0
    while (pg2 < 60) {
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

    /* ---------- 3) apaga, sobre a lista em memória ---------- */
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
        if (amostra.length < 15) {
          amostra.push({ loja: ce, nivel: niv, grupo: cod, custo: Math.round(valor * 100) / 100 })
        }
      } catch (_) {}
    }

    try {
      console.log(
        '[limpa3] produtos_lidos=' +
          prodLidos +
          ' chaves_origem=' +
          Object.keys(validas).length +
          ' cmv_lidos=' +
          todos.length +
          ' apagados=' +
          apagados +
          ' preservados=' +
          preservados +
          ' valor_removido=' +
          Math.round(valorRemovido * 100) / 100,
      )
    } catch (_) {}
  },
  function (app) {},
)
