/// <reference path="../pb_data/types.d.ts" />
// SONDA TEMPORÁRIA — cobertura final. APAGAR após ler.
migrate(
  (app) => {
    const out = { periodos: [], ok: 0, vazio: 0, total: 0 }

    const MESES = [
      [2026, 12],
      [2026, 11],
      [2026, 10],
      [2026, 9],
      [2026, 8],
      [2026, 7],
      [2026, 6],
      [2026, 5],
      [2026, 4],
      [2026, 3],
      [2026, 2],
      [2026, 1],
      [2025, 12],
      [2025, 11],
      [2025, 10],
      [2025, 9],
      [2025, 8],
      [2025, 7],
    ]
    const EMPRESAS = [1, 3, 4, 6, 7, 8, 9, 10, 12, 13]

    for (const mm of MESES) {
      const per = String(mm[0]) + String(mm[1]).padStart(2, '0')
      const lojasOk = []
      const vazios = []
      const faltando = []
      let ultima = ''

      for (const emp of EMPRESAS) {
        out.total++
        let tem = false
        let st = 'ok'
        if (per === '202610' || per === '202611') {
          tem = true
        } else {
          try {
            const m = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
              c: 'cfat_per_' + per + '_' + emp,
            })
            if (m) {
              tem = true
              st = String(m.getString('status') || 'ok')
              const g = String(m.getString('gerado_em') || '')
              if (g > ultima) ultima = g
            }
          } catch (_) {}
        }
        if (tem) {
          if (st === 'vazio') {
            vazios.push(emp)
            out.vazio++
          } else {
            lojasOk.push(emp)
            out.ok++
          }
        } else {
          faltando.push(emp)
        }
      }

      out.periodos.push({
        p: per,
        ok: lojasOk.length,
        vazio: vazios,
        falta: faltando,
        ult: ultima,
      })
    }

    throw new Error('SONDA::' + JSON.stringify(out))
  },
  (app) => {},
)
