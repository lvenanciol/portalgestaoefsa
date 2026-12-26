/// <reference path="../pb_data/types.d.ts" />
/**
 * BOOK CASAFRUTI — separa LOJA de CD na tabela diária (26/12/2026)
 * ================================================================
 * MEDIDO em 10/11/2026, primeira execução real da P2: o CD RJ (emp 11)
 * entrou no denominador do CMV da rede com custo ZERO e derrubou o
 * indicador para 34,59% — quando a tela mostra ~47,8%. O CD fatura e NÃO
 * vende; na tela ele tem bloco próprio e não compõe os totais de loja
 * (`desempenho.js`: `ehLoja = tem nota de venda no mês`).
 *
 * A 0442 já foi aplicada quando o defeito apareceu, e migração aplicada é
 * imutável: o campo entra por esta migração nova, com guarda de existência
 * para o caso de a base já ter a coluna (replay em base vazia).
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('book_casafruti_diario')
    if (!col.fields.getByName('eh_loja')) {
      col.fields.add(new BoolField({ name: 'eh_loja', required: false }))
      app.save(col)
    }
  },
  (app) => {
    const col = app.findCollectionByNameOrId('book_casafruti_diario')
    if (col.fields.getByName('eh_loja')) {
      col.fields.removeByName('eh_loja')
      app.save(col)
    }
  },
)
