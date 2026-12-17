/// <reference path="../pb_data/types.d.ts" />
/** SONDA: por que cards mostram A.A vazio em dez/2026. SO MEDICAO, nao altera dado. */
migrate(
  function (app) {
    const out = {}

    /* 1) O que existe na base local para 202612 e para 202512 (ano anterior) */
    const conta = function (col, filtro) {
      let n = -1
      try {
        n = app.countRecords(col, filtro)
      } catch (e) {
        n = 'ERR'
      }
      return n
    }
    out.prod_202612 = conta('casafruti_produto_metricas', 'periodo = "202612"')
    out.prod_202512 = conta('casafruti_produto_metricas', 'periodo = "202512"')
    out.grupo_202612 = conta('casafruti_grupo_metricas', 'periodo = "202612"')
    out.grupo_202512 = conta('casafruti_grupo_metricas', 'periodo = "202512"')
    out.cmv_202612 = conta('casafruti_cmv_grupo', 'periodo = "202612"')
    out.cmv_202512 = conta('casafruti_cmv_grupo', 'periodo = "202512"')

    /* 2) Periodos disponiveis em cada tabela (os 12 ultimos) */
    const periodos = function (col) {
      const lista = []
      try {
        const regs = app.findRecordsByFilter(col, '', '-periodo', 400, 0)
        const visto = {}
        for (let i = 0; i < regs.length; i++) {
          const p = String(regs[i].getString('periodo') || '')
          if (p && !visto[p]) {
            visto[p] = 1
            lista.push(p)
          }
          if (lista.length >= 14) break
        }
      } catch (e) {
        return ['ERR']
      }
      return lista
    }
    out.periodos_produto = periodos('casafruti_produto_metricas')
    out.periodos_cmv = periodos('casafruti_cmv_grupo')

    /* 3) O campo fat_aa existe e tem valor em 202612? */
    let aa = { n: 0, com_valor: 0, soma: 0, exemplo: null }
    try {
      const regs = app.findRecordsByFilter(
        'casafruti_grupo_metricas',
        'periodo = "202612"',
        '',
        400,
        0,
      )
      for (let i = 0; i < regs.length; i++) {
        aa.n++
        const v = Number(regs[i].get('fat_aa') || 0)
        if (v > 0) {
          aa.com_valor++
          aa.soma += v
          if (!aa.exemplo) aa.exemplo = { nivel: String(regs[i].getString('nivel') || '') }
        }
      }
    } catch (e) {
      aa.err = String(e)
    }
    aa.soma = Math.round(aa.soma * 100) / 100
    out.grupo_metricas_aa = aa

    throw new Error('CADS::' + JSON.stringify(out))
  },
  function (app) {},
)
