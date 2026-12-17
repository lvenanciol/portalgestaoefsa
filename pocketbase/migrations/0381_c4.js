/// <reference path="../pb_data/types.d.ts" />
/**
 * CFAT c4 — quantos produtos de FRUTAS (nov/26) tem venda e custo zerado?
 * A tela mostra 5 desmarcado e 8 marcado. Meço o universo real.
 * `nivel` nao e 0..3 aqui; agrupo por codgrupo e comparo com o total.
 */
migrate(
  function (app) {
    const out = { por_grupo: [], total: 0, com_venda: 0, c_zero: 0, c_baixo: 0 }
    /* descobre o codgrupo das FRUTAS pelo proprio produto_metricas + grupo_metricas */
    let codF = null
    let nomeF = ''
    try {
      const g = app.findRecordsByFilter(
        'casafruti_grupo_metricas',
        "periodo = '202611'",
        'grupo',
        2000,
        0,
      )
      const cand = {}
      for (const r of g || []) {
        const nome = String(r.getString('grupo')).toUpperCase()
        if (nome.indexOf('FRUTA') >= 0) cand[String(r.getInt('codgrupo'))] = nome
      }
      const chaves = Object.keys(cand)
      if (chaves.length) {
        codF = Number(chaves[0])
        nomeF = cand[chaves[0]]
      }
      out.candidatos_frutas = cand
    } catch (e) {
      out.erro = String(e).slice(0, 60)
    }
    out.cod = codF
    out.nome = nomeF

    if (codF !== null) {
      let pg = 0
      const zeros = []
      while (pg < 20) {
        let lote = []
        try {
          lote = app.findRecordsByFilter(
            'casafruti_produto_metricas',
            "periodo = '202611' && codgrupo = " + codF,
            'codprod',
            500,
            pg * 500,
          )
        } catch (_) {
          break
        }
        if (!lote || !lote.length) break
        for (const p of lote) {
          out.total++
          const fat = Number(p.getFloat('fat')) || 0
          const cus = Number(p.getFloat('custo')) || 0
          if (fat > 0) {
            out.com_venda++
            if (cus === 0) {
              out.c_zero++
              if (zeros.length < 20) {
                zeros.push({ cod: p.getInt('codprod'), fat: Math.round(fat * 100) / 100 })
              }
            } else if (cus <= 0.01) out.c_baixo++
          }
        }
        if (lote.length < 500) break
        pg++
      }
      out.ids_custo_zero = zeros
      out.RESPOSTA_total_sem_custo = out.c_zero + out.c_baixo
    }
    throw new Error('F::' + JSON.stringify(out))
  },
  function (app) {},
)
