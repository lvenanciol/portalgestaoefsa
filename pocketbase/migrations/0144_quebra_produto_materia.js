/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// QUEBRA PRODUTO-MATÉRIA (23/11/2026) — ITEM 7d "itens sem venda"
//
// PROBLEMA QUE ESTA TABELA RESOLVE
// --------------------------------
// A quebra por inventário soma (EI + RECEBIDO − EF) e compara com a venda.
// Mas o ERP registra a TRANSFERÊNCIA num CODPROD e a VENDA em outro:
//   entra 8080 (BANANA PRATA 4A), vende 8079
// Sem consolidar, o recebimento inteiro vira "quebra" e o % infla.
//
// A consolidação existe no ERP: cada CODPROD vai para o seu "produto-matéria"
// via TGFPRO.AD_CODGRUPOABC (quando preenchido) senão AD_CODPRODGRUP, com a
// quantidade multiplicada por AD_FATORCODPRODGRUP.
//
// POR QUE NÃO FAZER NA QUERY
// --------------------------
// MEDIDO em 23/11: só o bloco de estoque inicial com o mapa gera 46.168
// grupos, e o DbExplorerSP devolve no máximo 5.000 linhas. Três tentativas
// deram HTTP 504. Por loja, porém, cabem ~1.000 linhas (máximo 1.241 de 78
// lojas) — então a tabela é preenchida LOJA POR LOJA.
//
// ESTRUTURA
// ---------
// Uma linha por (período, loja, produto-matéria) com as quantidades brutas.
// O % de quebra é calculado na LEITURA, com a mesma régua da rota:
//   QTDQUEBRA = (EI + RECEBIDO − EF) − VENDAS − CONSUMO
// ============================================================================

migrate(
  (app) => {
    let col = null
    try {
      col = app.findCollectionByNameOrId('quebra_produto_materia')
    } catch (_) {
      col = null
    }
    if (col) return

    col = new Collection({ name: 'quebra_produto_materia', type: 'base' })

    // período: AAAAMM (integer, 202611) — ordena e filtra rápido
    col.fields.add(new NumberField({ name: 'periodo', required: true }))
    col.fields.add(new NumberField({ name: 'codparc', required: true }))
    col.fields.add(new NumberField({ name: 'codprod_mat', required: true }))
    col.fields.add(new TextField({ name: 'descrprod', required: false, max: 200 }))

    // quantidades brutas consolidadas no produto-matéria
    col.fields.add(new NumberField({ name: 'qei', required: false }))
    col.fields.add(new NumberField({ name: 'qef', required: false }))
    col.fields.add(new NumberField({ name: 'qrecebido', required: false }))
    col.fields.add(new NumberField({ name: 'qvenda', required: false }))
    col.fields.add(new NumberField({ name: 'qconsumo', required: false }))
    col.fields.add(new NumberField({ name: 'vlr_venda', required: false }))
    col.fields.add(new NumberField({ name: 'custo_unit', required: false }))

    // marca de quando a loja foi carregada (auditoria e retomada)
    col.fields.add(new DateField({ name: 'gerado_em', required: false }))
    col.fields.add(new AutodateField({ name: 'created', onCreate: true, onUpdate: false }))
    col.fields.add(new AutodateField({ name: 'updated', onCreate: true, onUpdate: true }))

    // leitura para qualquer autenticado (a tela precisa); escrita só Admin
    col.listRule = '@request.auth.id != ""'
    col.viewRule = '@request.auth.id != ""'
    col.createRule = '@request.auth.id != "" && @request.auth.grupo_id.nome = "Admin"'
    col.updateRule = '@request.auth.id != "" && @request.auth.grupo_id.nome = "Admin"'
    col.deleteRule = '@request.auth.id != "" && @request.auth.grupo_id.nome = "Admin"'

    col.indexes = [
      'CREATE UNIQUE INDEX idx_qpm_chave ON quebra_produto_materia (periodo, codparc, codprod_mat)',
      'CREATE INDEX idx_qpm_periodo ON quebra_produto_materia (periodo)',
    ]

    app.save(col)
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('quebra_produto_materia'))
    } catch (_) {
      /* já não existe */
    }
  },
)
