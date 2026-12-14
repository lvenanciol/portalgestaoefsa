/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA — CONTAR O QUE O BLOCO REALMENTE VÊ (14/12/2026)
 * =====================================================
 * Reproduz dentro da migration a MESMA agregação do hook, para comparar:
 * quantos grupos saem de produto_metricas em dez/2026 e com que faturamento.
 * Se aqui der 12 grupos e lá der 0, o problema é de execução no hook, não de
 * dado. Não altera nada. APAGAR DEPOIS.
 */
migrate(
  function (app) {
    const out = {}
    for (const nivel of ['pai', 'filho']) {
      const porEmp2 = {}
      let pg = 0
      let lidos = 0
      while (pg < 60) {
        let lote = []
        try {
          lote = app.findRecordsByFilter(
            'casafruti_produto_metricas',
            "periodo = '202612'",
            'id',
            1000,
            pg * 1000,
          )
        } catch (e) {
          out[nivel] = { erro: String(e).slice(0, 120), pagina: pg }
          break
        }
        if (!lote || !lote.length) break
        for (const rp of lote) {
          const chave = String(rp.getInt(nivel === 'filho' ? 'codgrupo' : 'codgrupai'))
          const ce = String(rp.getInt('codemp'))
          if (!porEmp2[chave]) porEmp2[chave] = {}
          if (!porEmp2[chave][ce]) porEmp2[chave][ce] = { fat: 0 }
          porEmp2[chave][ce].fat += Number(rp.getFloat('fat')) || 0
          lidos++
        }
        if (lote.length < 1000) break
        pg++
      }
      let grupos = 0
      let fat = 0
      for (const chave of Object.keys(porEmp2)) {
        let g = 0
        for (const ce of Object.keys(porEmp2[chave])) {
          if (porEmp2[chave][ce].fat > 0) g += porEmp2[chave][ce].fat
        }
        if (g > 0) {
          grupos++
          fat += g
        }
      }
      out[nivel] = { lidos: lidos, grupos: grupos, fat: Math.round(fat * 100) / 100 }
    }
    throw new Error('SONDA_AGG::' + JSON.stringify(out))
  },
  function (app) {},
)
