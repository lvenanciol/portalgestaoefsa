/// <reference path="../pb_data/types.d.ts" />
// SONDA TEMPORÁRIA — cobertura do backfill. APAGAR após ler.
migrate(
  (app) => {
    const out = { periodos: [], total_pares: 0, ok: 0 }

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
      const faltando = []
      let ultimaCarga = ''

      for (const emp of EMPRESAS) {
        out.total_pares++
        let tem = false
        // out/nov 2026 foram carregados em 13/12 pela carga provada
        if (per === '202610' || per === '202611') {
          tem = true
        } else {
          try {
            const m = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
              c: 'cfat_per_' + per + '_' + emp,
            })
            if (m) {
              tem = true
              const g = String(m.getString('gerado_em') || '')
              if (g > ultimaCarga) ultimaCarga = g
            }
          } catch (_) {}
        }
        if (tem) {
          lojasOk.push(emp)
          out.ok++
        } else {
          faltando.push(emp)
        }
      }

      // quantos produtos gravados no período (todas as lojas)
      let linhas = 0
      try {
        const c = app.countRecords('casafruti_produto_metricas', "periodo = '" + per + "'")
        linhas = c || 0
      } catch (_) {}

      out.periodos.push({
        periodo: per,
        lojas_ok: lojasOk.length,
        lojas_total: EMPRESAS.length,
        faltando: faltando,
        linhas_produto: linhas,
        ultima_carga: ultimaCarga,
      })
    }

    throw new Error('SONDA::' + JSON.stringify(out))
  },
  (app) => {},
)
