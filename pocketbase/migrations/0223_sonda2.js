/// <reference path="../pb_data/types.d.ts" />
// SONDA TEMPORÁRIA — leitura do estado do backfill. APAGAR após ler.
migrate(
  (app) => {
    const out = {}

    try {
      const m = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
        c: 'cfat_backfill_modo',
      })
      out.modo = String(m.getString('payload') || '').slice(0, 120)
    } catch (e) {
      out.modo = 'AUSENTE'
    }

    const MESES = [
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
    let feitos = 0
    const achados = []
    for (const mm of MESES) {
      const per = String(mm[0]) + String(mm[1]).padStart(2, '0')
      for (const emp of EMPRESAS) {
        try {
          const r = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
            c: 'cfat_per_' + per + '_' + emp,
          })
          if (r) {
            feitos++
            if (achados.length < 8) achados.push(per + '/' + emp)
          }
        } catch (_) {}
      }
    }
    out.pares_ok = feitos
    out.pares_total = MESES.length * EMPRESAS.length
    out.marcados = achados

    // quantos periodos distintos existem em produto_metricas e o updated recente
    try {
      const top = app.findRecordsByFilter('casafruti_produto_metricas', '', '-updated', 5, 0)
      const ps = []
      for (const t of top || []) {
        ps.push(String(t.getString('periodo')) + '@' + String(t.getString('updated') || ''))
      }
      out.ultimos = ps
    } catch (e) {
      out.ultimos = 'ERRO'
    }

    throw new Error('SONDA::' + JSON.stringify(out))
  },
  (app) => {},
)
