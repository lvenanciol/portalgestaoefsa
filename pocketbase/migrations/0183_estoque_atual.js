/// <reference path="../pb_data/types.d.ts" />
/**
 * CASAFRUTI — SALDO ATUAL DE ESTOQUE (TGFEST) — 07/12/2026
 * =======================================================
 * POR QUE ESTA TABELA EXISTE
 * --------------------------
 * AUDITORIA DE FONTE DE CUSTO (07/12/2026) achou um buraco: o checkbox
 * "Usar saldo atual (TGFEST)" existia na tela, eu o restaurei hoje — e o
 * backend **nunca leu TGFEST em lugar nenhum**. Marcado ou não, o número
 * vinha do inventário. A tela prometia algo que não existia.
 *
 * Ler `TGFEST` ao vivo estoura o tempo da requisição (uma linha por produto
 * por empresa em 12 lojas). Então a carga faz uma fotografia e o card lê
 * ~12 linhas somadas.
 *
 * REGRA (dono): saldo atual = `TGFEST.ESTATUAL` × custo de `casafruti_custo`
 * — o custo mais recente, porque saldo atual é o retrato de agora, não de um
 * mês fechado.
 */

migrate(
  (app) => {
    const colecao = new Collection({
      type: 'base',
      name: 'casafruti_estoque_atual',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        { name: 'codemp', type: 'number', required: true, min: 0 },
        { name: 'codprod', type: 'number', required: true, min: 0 },
        { name: 'qtd', type: 'number' },
        { name: 'custo', type: 'number' },
        { name: 'valor', type: 'number' },
        { name: 'data_ref', type: 'text', max: 10 },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_cfsa_est_atual_unico ON casafruti_estoque_atual (codemp, codprod)',
        'CREATE INDEX idx_cfsa_est_atual_emp ON casafruti_estoque_atual (codemp)',
      ],
    })
    app.save(colecao)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('casafruti_estoque_atual')
      app.delete(col)
    } catch (_) {
      // já não existe
    }
  },
)
