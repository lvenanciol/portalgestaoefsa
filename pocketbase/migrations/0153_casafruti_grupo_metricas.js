/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// MÉTRICAS POR GRUPO — CASAFRUTI (29/11/2026)
//
// POR QUE ESTA TABELA EXISTE
// --------------------------
// Os cards Faturamento, Cupons, Ticket Médio e Preço Médio calculavam as 3
// janelas (mês, ano anterior, mês anterior) numa ÚNICA consulta com `CASE`.
//
// MEDIDO no ERP (out/2026, empresa 4):
//   uma janela por grupo                    →  3,2 s
//   três janelas na MESMA query com CASE    → 27,7 s
//   UNION ALL dos três ramos                → 45,0 s (502)
//
// E multiplicado por 10 empresas, o clique passava de 90 s. O `CASE` com três
// comparações de data por linha impede o Oracle de usar o índice de DTNEG.
//
// A SAÍDA (mesmo padrão do CMV, que já funcionou)
// -----------------------------------------------
// A carga calcula as três janelas SEPARADAMENTE (cada uma com o seu WHERE de
// data simples, usando índice) e grava o resultado já somado por grupo.
// A tela só LÊ: ~100 linhas por empresa/nível.
//
// ECONOMIA MEDIDA: 27,7 s por janela → 3,2 s; e a leitura passa a ser local.
// ============================================================================

migrate(
  (app) => {
    let col = null
    try {
      col = app.findCollectionByNameOrId('casafruti_grupo_metricas')
    } catch (_) {
      col = null
    }
    if (col) return

    col = new Collection({ name: 'casafruti_grupo_metricas', type: 'base' })

    col.fields.add(new TextField({ name: 'periodo', required: true, max: 8 })) // AAAAMM
    col.fields.add(new NumberField({ name: 'codemp', required: true }))
    // nivel: 'pai' (grupo de topo) ou 'filho' (subgrupo)
    col.fields.add(new TextField({ name: 'nivel', required: true, max: 8 }))
    col.fields.add(new NumberField({ name: 'codgrupo', required: true }))
    col.fields.add(new TextField({ name: 'grupo', required: false, max: 200 }))

    // faturamento por janela (1=mês, 2=ano anterior, 3=mês anterior)
    col.fields.add(new NumberField({ name: 'fat_mes', required: false }))
    col.fields.add(new NumberField({ name: 'fat_aa', required: false }))
    col.fields.add(new NumberField({ name: 'fat_ma', required: false }))

    // quantidade vendida por janela
    col.fields.add(new NumberField({ name: 'qtd_mes', required: false }))
    col.fields.add(new NumberField({ name: 'qtd_aa', required: false }))
    col.fields.add(new NumberField({ name: 'qtd_ma', required: false }))

    // cupons (notas distintas) por janela
    col.fields.add(new NumberField({ name: 'cup_mes', required: false }))
    col.fields.add(new NumberField({ name: 'cup_aa', required: false }))
    col.fields.add(new NumberField({ name: 'cup_ma', required: false }))

    col.fields.add(new AutodateField({ name: 'created', onCreate: true, onUpdate: false }))
    col.fields.add(new AutodateField({ name: 'updated', onCreate: true, onUpdate: true }))

    col.listRule = '@request.auth.id != ""'
    col.viewRule = '@request.auth.id != ""'
    col.createRule = '@request.auth.id != "" && @request.auth.grupo_id.nome = "Admin"'
    col.updateRule = '@request.auth.id != "" && @request.auth.grupo_id.nome = "Admin"'
    col.deleteRule = '@request.auth.id != "" && @request.auth.grupo_id.nome = "Admin"'

    col.indexes = [
      'CREATE UNIQUE INDEX idx_cgm_chave ON casafruti_grupo_metricas (periodo, codemp, nivel, codgrupo)',
      'CREATE INDEX idx_cgm_busca ON casafruti_grupo_metricas (periodo, nivel)',
    ]

    app.save(col)
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('casafruti_grupo_metricas'))
    } catch (_) {
      /* já não existe */
    }
  },
)
