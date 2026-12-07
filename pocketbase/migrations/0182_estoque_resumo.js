/// <reference path="../pb_data/types.d.ts" />
/**
 * CASAFRUTI — RESUMO DE ESTOQUE POR PERÍODO — 07/12/2026
 * =====================================================
 * POR QUE ESTA TABELA EXISTE
 * --------------------------
 * `casafruti_estoque_periodo` guarda o saldo de CADA produto (~52 mil linhas
 * por competência). Somar isso a cada abertura do card exigia dezenas de
 * chamadas paginadas e, passado um limite da instância, a soma parava pela
 * metade — foi o que fez o A.A sair R$ 1,8 Mi contra R$ 11,8 Mi reais.
 *
 * Aqui fica o TOTAL JÁ SOMADO por (empresa, período). São ~15 linhas por
 * competência, e o card passa a ler isso em milissegundos, sem paginação.
 *
 * A tabela é alimentada pela rota `/casafruti/estoque-resumo`, que soma a
 * tabela de detalhe UMA vez por competência.
 */

migrate(
  (app) => {
    const colecao = new Collection({
      type: 'base',
      name: 'casafruti_estoque_resumo',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        { name: 'codemp', type: 'number', required: true, min: 0 },
        { name: 'periodo', type: 'text', required: true, max: 6 },
        { name: 'data_ref', type: 'text', max: 10 },
        { name: 'valor', type: 'number' },
        { name: 'itens', type: 'number', min: 0 },
        { name: 'tipo_estoque', type: 'text', max: 20 },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_cfsa_est_resumo_unico ON casafruti_estoque_resumo (codemp, periodo, tipo_estoque)',
        'CREATE INDEX idx_cfsa_est_resumo_busca ON casafruti_estoque_resumo (periodo)',
      ],
    })
    app.save(colecao)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('casafruti_estoque_resumo')
      app.delete(col)
    } catch (_) {
      // já não existe
    }
  },
)
