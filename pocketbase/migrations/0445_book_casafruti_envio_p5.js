/// <reference path="../pb_data/types.d.ts" />
/**
 * BOOK CASAFRUTI — P5 · migração 0445
 *
 * `book_casafruti_envio` nasceu na P1 para o log de envio, mas sem os campos
 * que a P5 precisa: a data do book (para a idempotência por dia), a marca de
 * teste e o status do dia (gerado ou parcial). Em vez de recriar a coleção —
 * que já tem índice e relação com `book_casafruti` —, acrescento os campos.
 *
 * `teste` existe para o envio de teste NÃO bloquear o envio oficial: o
 * enfileiramento olha só as linhas com teste=false.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('book_casafruti_envio')
    if (!col.fields.getByName('data_ref')) {
      col.fields.add(
        new TextField({ name: 'data_ref', max: 10, pattern: '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' }),
      )
    }
    if (!col.fields.getByName('teste')) {
      col.fields.add(new BoolField({ name: 'teste' }))
    }
    if (!col.fields.getByName('status_dia')) {
      col.fields.add(
        new SelectField({
          name: 'status_dia',
          maxSelect: 1,
          values: ['gerado', 'parcial', 'sem_calculo'],
        }),
      )
    }
    app.save(col)
    // índice para a consulta de idempotência: (data, destinatário, resultado)
    try {
      app
        .db()
        .newQuery(
          'CREATE INDEX IF NOT EXISTS idx_book_cf_envio_dia ON book_casafruti_envio (data_ref, destinatario, resultado)',
        )
        .execute()
    } catch (_) {}
  },
  (app) => {
    const col = app.findCollectionByNameOrId('book_casafruti_envio')
    for (const nome of ['data_ref', 'teste', 'status_dia']) {
      const f = col.fields.getByName(nome)
      if (f) col.fields.removeById(f.id)
    }
    app.save(col)
  },
)
