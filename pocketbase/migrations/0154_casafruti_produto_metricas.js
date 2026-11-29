/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// MÉTRICAS POR PRODUTO — CASAFRUTI (29/11/2026)
//
// POR QUE ESTA TABELA EXISTE
// --------------------------
// O nível de PRODUTOS dos 5 cards (Faturamento, CMV, Cupons, Ticket, Preço)
// levava 96-250 s ou estourava em 504. MEDIDO hoje:
//   faturamento  → 120 s  HTTP 504
//   cmv          →  96 s  HTTP 200
//   cupons       → 502
//
// A CAUSA MEDIDA
// A consulta monta `WITH K AS ( SELECT CODPROD, CODEMP,
//   MAX(CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY DTATUAL) FROM TGFCUS
//   GROUP BY CODPROD, CODEMP )` a CADA JANELA (mês, A.A, M.A) — 3 varreduras
// da TGFCUS inteira por consulta, e a tabela tem ~146 mil linhas × 14
// empresas. É o mesmo defeito que eu já havia corrigido no CMV por grupo.
//
// A SAÍDA (mesmo padrão de `casafruti_cmv_grupo`)
// A carga cruza quantidade vendida × custo `CUSSEMICM` UMA vez por período e
// grava o resultado por produto. A tela só LÊ (~200-1.500 linhas), sem
// tocar `TGFCUS` nem recalcular nada.
// ============================================================================

migrate(
  (app) => {
    let col = null
    try {
      col = app.findCollectionByNameOrId('casafruti_produto_metricas')
    } catch (_) {
      col = null
    }
    if (col) return

    col = new Collection({ name: 'casafruti_produto_metricas', type: 'base' })

    col.fields.add(new TextField({ name: 'periodo', required: true, max: 8 })) // AAAAMM
    col.fields.add(new NumberField({ name: 'codemp', required: true }))
    col.fields.add(new NumberField({ name: 'codprod', required: true }))
    col.fields.add(new TextField({ name: 'produto', required: false, max: 200 }))
    col.fields.add(new NumberField({ name: 'codgrupo', required: false }))
    col.fields.add(new NumberField({ name: 'codgrupai', required: false }))

    // métricas do mês
    col.fields.add(new NumberField({ name: 'fat', required: false }))
    col.fields.add(new NumberField({ name: 'custo', required: false }))
    col.fields.add(new NumberField({ name: 'qtd', required: false }))
    col.fields.add(new NumberField({ name: 'cup', required: false }))
    // métricas do ano anterior e do mês anterior
    col.fields.add(new NumberField({ name: 'fat_aa', required: false }))
    col.fields.add(new NumberField({ name: 'custo_aa', required: false }))
    col.fields.add(new NumberField({ name: 'qtd_aa', required: false }))
    col.fields.add(new NumberField({ name: 'cup_aa', required: false }))
    col.fields.add(new NumberField({ name: 'fat_ma', required: false }))
    col.fields.add(new NumberField({ name: 'custo_ma', required: false }))
    col.fields.add(new NumberField({ name: 'qtd_ma', required: false }))
    col.fields.add(new NumberField({ name: 'cup_ma', required: false }))

    col.fields.add(new AutodateField({ name: 'created', onCreate: true, onUpdate: false }))
    col.fields.add(new AutodateField({ name: 'updated', onCreate: true, onUpdate: true }))

    col.listRule = '@request.auth.id != ""'
    col.viewRule = '@request.auth.id != ""'
    col.createRule = '@request.auth.id != "" && @request.auth.grupo_id.nome = "Admin"'
    col.updateRule = '@request.auth.id != "" && @request.auth.grupo_id.nome = "Admin"'
    col.deleteRule = '@request.auth.id != "" && @request.auth.grupo_id.nome = "Admin"'

    col.indexes = [
      'CREATE UNIQUE INDEX idx_cpm_chave ON casafruti_produto_metricas (periodo, codemp, codprod)',
      'CREATE INDEX idx_cpm_busca ON casafruti_produto_metricas (periodo, codgrupo)',
      'CREATE INDEX idx_cpm_pai ON casafruti_produto_metricas (periodo, codgrupai)',
    ]

    app.save(col)
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('casafruti_produto_metricas'))
    } catch (_) {
      /* já não existe */
    }
  },
)
