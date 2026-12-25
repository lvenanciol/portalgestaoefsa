/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// QUANTIDADE DE ENTRADA DE NF — CASAFRUTI (25/12/2026)
//
// POR QUE ESTA TABELA EXISTE
// --------------------------
// O dono, item e da TAREFA NOTIFY: "Por que foram listados itens com qtd
// zerada? (Print anexo) Como houve salto sem entrada de NF?"
//
// A pergunta tem duas partes e as duas têm resposta medida:
//
// 1) A COLUNA Qtd SAIZERADA. A coluna lia `casafruti_custo.qtdneg`, que é o
//    campo da linha de TGFCUS — e **TGFCUS não tem quantidade**: ele guarda
//    (produto, empresa, data em que o custo mudou, custo). Medido: 81.409 das
//    1.227.411 linhas vêm com 0, e são justamente as de atualização de custo.
//    Ou seja: não era "entrada com qtd zero", era "linha de custo sem qtd".
//
// 2) COMO HOUVE SALTO SEM ENTRADA DE NF. Houve entrada em alguns casos
//    (produto 16859 loja 1: NF 7106978 de 03/12, QTDNEG 10, VLRTOT 220,
//    custo 22,00) e em outros o custo foi reajustado direto no ERP, sem nota
//    (produto 16859 loja 1 passou a 3.642,13 em 18/12 sem NF).
//
// DECISÃO: a quantidade exibida passa a ser a da ENTRADA DE NF de verdade,
// lida de TGFCAB/TGFITE (TIPMOV='C'), por (loja, produto, data). Quando não
// existe entrada naquele dia, a linha mostra 0,00 E a origem "atualização de
// custo" — a explicação vai junto, em vez de um zero mudo.
//
// POR QUE CACHEAR EM VEZ DE CONSULTAR O ERP NO E-MAIL
// ---------------------------------------------------
// O cron do alerta roda às 08:20 e tem orçamento curto; a varredura já leva
// 12,3 s. Uma consulta a mais ao ERP por produto estouraria. A tabela é
// preenchida pela rota de manutenção e lida em milissegundos.
// ============================================================================

migrate(
  (app) => {
    let col = null
    try {
      col = app.findCollectionByNameOrId('casafruti_entrada_nf')
    } catch (_) {
      col = null
    }
    if (col) return

    col = new Collection({ name: 'casafruti_entrada_nf', type: 'base' })

    // período AAAAMM — a carga e a leitura são sempre por mês
    col.fields.add(new TextField({ name: 'periodo', required: true, max: 6 }))
    col.fields.add(new NumberField({ name: 'codemp', required: true }))
    col.fields.add(new NumberField({ name: 'codprod', required: true }))
    col.fields.add(new TextField({ name: 'data_ref', required: true, max: 10 }))
    // SUM(TGFITE.QTDNEG) das notas de entrada (TIPMOV='C') naquele dia
    col.fields.add(new NumberField({ name: 'qtd', required: false }))
    // SUM(TGFITE.VLRTOT) — permite conferir o custo unitário da entrada
    col.fields.add(new NumberField({ name: 'vlrtot', required: false }))
    // TOP da nota (1406 = entrada de NF; 1500 = ajuste de estoque, fora do custo)
    col.fields.add(new NumberField({ name: 'codtipoper', required: false }))
    col.fields.add(new NumberField({ name: 'nunotas', required: false }))

    col.fields.add(new AutodateField({ name: 'created', onCreate: true }))
    col.fields.add(new AutodateField({ name: 'updated', onCreate: true, onUpdate: true }))

    col.indexes = [
      'CREATE UNIQUE INDEX idx_casafruti_entrada_nf ON casafruti_entrada_nf (periodo, codemp, codprod, data_ref)',
      'CREATE INDEX idx_casafruti_entrada_nf_per ON casafruti_entrada_nf (periodo, codemp)',
    ]

    col.listRule = "@request.auth.id != ''"
    col.viewRule = "@request.auth.id != ''"
    col.createRule = null
    col.updateRule = null
    col.deleteRule = null

    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('casafruti_entrada_nf')
      if (col) app.delete(col)
    } catch (_) {}
  },
)
