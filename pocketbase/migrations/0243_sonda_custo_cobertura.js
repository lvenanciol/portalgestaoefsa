/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA — ATÉ ONDE `casafruti_custo` CHEGOU NO PASSADO (14/12/2026)
 * ===============================================================
 * Hipótese: a carga roda dentro de `casafruti_desempenho_aquecer` e faz, por
 * empresa, no máximo 6 blocos de 4.500 linhas a partir da data MAIS RECENTE.
 * Como ela reinicia em `offsetData = ''` a cada rodada e pula o que já existe
 * (`if (rec) continue`), ela relê sempre as mesmas ~27 mil linhas novas e
 * NUNCA avança para trás.
 *
 * Se a hipótese estiver certa, `MIN(data_ref)` por empresa fica "recente"
 * (uns poucos meses atrás) em vez de cobrir todo o histórico.
 *
 * Sonda temporária — apagar depois.
 */
migrate(
  function (app) {
    const out = { por_empresa: [], total: 0 }

    // Percorre a tabela e agrega por empresa
    let pg = 0
    const acc = {}
    while (pg < 120) {
      const lote = app.findRecordsByFilter('casafruti_custo', '', 'codemp', 2000, pg * 2000)
      if (!lote || !lote.length) break
      for (const x of lote) {
        const ce = String(x.getInt('codemp'))
        const d = String(x.getString('data_ref') || '')
        if (!acc[ce]) acc[ce] = { n: 0, min: '9999-99-99', max: '0000-00-00' }
        acc[ce].n++
        if (d && d < acc[ce].min) acc[ce].min = d
        if (d && d > acc[ce].max) acc[ce].max = d
        out.total++
      }
      if (lote.length < 2000) break
      pg++
    }

    const chaves = Object.keys(acc).sort(function (a, b) {
      return Number(a) - Number(b)
    })
    for (const k of chaves) {
      out.por_empresa.push({ emp: Number(k), n: acc[k].n, min: acc[k].min, max: acc[k].max })
    }

    throw new Error('CUSTO_COBERTURA::' + JSON.stringify(out))
  },
  function (app) {},
)
