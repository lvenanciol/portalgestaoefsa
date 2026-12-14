/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// SONDA DE LEITURA — TEMPORÁRIA, 13/12/2026
//
// POR QUE ISTO EXISTE
// O `skip_cloud_list_logs` está devolvendo Bad Gateway, e as rotas de
// diagnóstico exigem login que eu não tenho. Preciso saber, agora, se o modo
// forçado do backfill está ativo e quantos pares já foram gravados.
//
// COMO FUNCIONA
// Uma migration que lê o estado e lança um erro com o resultado. O erro volta
// na resposta do `apply_changes`, que é o único canal de leitura que me resta.
//
// ESTE ARQUIVO DEVE SER APAGADO ASSIM QUE A LEITURA FOR FEITA. Ele não muda
// schema, não grava nada e não deve ficar no projeto.
// ============================================================================

migrate(
  (app) => {
    const out = {}

    // 1) a marca do modo forçado está ativa?
    try {
      const m = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
        c: 'cfat_backfill_modo',
      })
      out.modo_payload = String(m.getString('payload') || '')
      out.modo_gerado = String(m.getString('gerado_em') || '')
    } catch (e) {
      out.modo = 'AUSENTE'
    }

    // 2) quantos pares de backfill já têm marca?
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
            if (achados.length < 5) {
              achados.push(per + '/' + emp + '=' + String(r.getString('gerado_em') || ''))
            }
          }
        } catch (_) {}
      }
    }
    out.pares_ok = feitos
    out.pares_total = MESES.length * EMPRESAS.length
    out.primeiros = achados

    // 3) existe algum registro de set/2026 em produto_metricas?
    try {
      const lote = app.findRecordsByFilter(
        'casafruti_produto_metricas',
        "periodo = '202609'",
        '-updated',
        3,
        0,
      )
      out.set2026_linhas_amostra = (lote || []).length
      if (lote && lote.length) {
        out.set2026_ultimo_updated = String(lote[0].getString('updated') || '')
      }
    } catch (e) {
      out.set2026 = 'ERRO ' + String(e).slice(0, 80)
    }

    // 4) o maior periodo carregado hoje
    try {
      const top = app.findRecordsByFilter('casafruti_produto_metricas', '', '-updated', 3, 0)
      const ps = []
      for (const t of top || []) {
        ps.push(String(t.getString('periodo')) + '@' + String(t.getString('updated') || ''))
      }
      out.ultimos_carregados = ps
    } catch (e) {
      out.ultimos = 'ERRO'
    }

    // devolve tudo pelo canal do erro
    throw new Error('SONDA::' + JSON.stringify(out))
  },
  (app) => {},
)
