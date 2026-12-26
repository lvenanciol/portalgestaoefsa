/// <reference path="../pb_data/types.d.ts" />
migrate(
  (app) => {
    const add = (name, fields, indexes) => {
      const col = new Collection({
        name,
        type: 'base',
        listRule: null,
        viewRule: null,
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
          ...fields,
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes,
      })
      app.save(col)
      return col
    }
    const text = (name, max, required = false) => ({ name, type: 'text', max, required })
    const number = (name, min, max) => ({ name, type: 'number', min, max, onlyInt: true })
    const relation = (name, collectionId, required = true) => ({
      name,
      type: 'relation',
      required,
      collectionId,
      maxSelect: 1,
      cascadeDelete: false,
    })

    const grupos = app.findCollectionByNameOrId('grupos_permissao')
    const cfgCol = add(
      'book_casafruti_config',
      [
        text('chave', 40, true),
        {
          name: 'modo',
          type: 'select',
          required: true,
          maxSelect: 1,
          values: ['link_assinado', 'anexo'],
        },
        number('validade_dias', 1, 365),
        {
          name: 'provedor',
          type: 'select',
          required: true,
          maxSelect: 1,
          values: ['smtp', 'outlook'],
        },
        text('horario', 5, true),
        {
          name: 'referencia',
          type: 'select',
          required: true,
          maxSelect: 1,
          values: ['d_1_fechado'],
        },
        { name: 'ativo', type: 'bool' },
        { name: 'parametros', type: 'json', required: true, maxSize: 8192 },
        number('revisao', 0, 2147483647),
      ],
      ['CREATE UNIQUE INDEX idx_book_cf_config ON book_casafruti_config (chave)'],
    )
    add(
      'book_casafruti_destinatario',
      [
        {
          name: 'tipo',
          type: 'select',
          required: true,
          maxSelect: 1,
          values: ['usuario', 'grupo'],
        },
        relation('usuario', '_pb_users_auth_', false),
        relation('grupo', grupos.id, false),
        { name: 'ativo', type: 'bool' },
        text('chave', 48, true),
      ],
      ['CREATE UNIQUE INDEX idx_book_cf_destino ON book_casafruti_destinatario (chave)'],
    )

    const book = add(
      'book_casafruti',
      [
        { ...text('data_referencia', 10, true), pattern: '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' },
        number('versao', 1, 2147483647),
        {
          name: 'status',
          type: 'select',
          required: true,
          maxSelect: 1,
          values: ['gerando', 'gerado', 'enviado', 'falhou', 'parcial'],
        },
        {
          name: 'modo',
          type: 'select',
          required: true,
          maxSelect: 1,
          values: ['link_assinado', 'anexo'],
        },
        number('destinatarios', 0, 2147483647),
        { name: 'enviado_em', type: 'date' },
      ],
      [
        'CREATE UNIQUE INDEX idx_book_cf_data_versao ON book_casafruti (data_referencia, versao)',
        'CREATE INDEX idx_book_cf_status_data ON book_casafruti (status, data_referencia, versao)',
      ],
    )
    add(
      'book_casafruti_envio',
      [
        relation('book', book.id),
        text('destinatario', 254, true),
        {
          name: 'provedor',
          type: 'select',
          required: true,
          maxSelect: 1,
          values: ['smtp', 'outlook'],
        },
        {
          name: 'modo',
          type: 'select',
          required: true,
          maxSelect: 1,
          values: ['link_assinado', 'anexo'],
        },
        {
          name: 'resultado',
          type: 'select',
          required: true,
          maxSelect: 1,
          values: ['enviado', 'falhou'],
        },
        text('mensagem', 600),
        { name: 'ocorrido_em', type: 'date', required: true },
      ],
      ['CREATE INDEX idx_book_cf_envio_data ON book_casafruti_envio (ocorrido_em)'],
    )
    add(
      'book_casafruti_auditoria',
      [
        relation('usuario', '_pb_users_auth_'),
        text('acao', 60, true),
        text('justificativa', 600, true),
        { name: 'alteracoes', type: 'json', required: true, maxSize: 200000 },
      ],
      ['CREATE INDEX idx_book_cf_auditoria_data ON book_casafruti_auditoria (created)'],
    )
    const cfg = new Record(cfgCol)
    cfg.set('chave', 'casafruti')
    cfg.set('modo', 'link_assinado')
    cfg.set('validade_dias', 30)
    cfg.set('provedor', 'smtp')
    cfg.set('horario', '06:00')
    cfg.set('referencia', 'd_1_fechado')
    cfg.set('ativo', false)
    cfg.set('revisao', 0)
    cfg.set('parametros', {
      cmv_pp_vermelho: 1.5,
      perdas_pct_vermelho: 2.5,
      perdas_pct_amarelo: 1.5,
      inventario_pct_vermelho: 0.5,
      cobertura_ruptura_dias: 3,
      cobertura_excesso_dias: 10,
      ticket_queda_pct_amarelo: 8,
    })
    app.save(cfg)

    const rota = '/book-casafruti'
    const existentes = app.findRecordsByFilter('menus', 'rota = {:rota}', '', 1, 0, { rota })
    if (existentes.length)
      throw new Error('A rota de menu do Book já existe. Verifique antes de prosseguir.')
    const origem = app.findRecordsByFilter('menus', 'rota = {:rota}', 'ordem,id', 1, 0, {
      rota: '/gestao-casafruti',
    })[0]
    const secoes = app.findRecordsByFilter('menus', 'secao = {:secao}', '-ordem,id', 1, 0, {
      secao: 'GESTÃO',
    })
    const menu = new Record(app.findCollectionByNameOrId('menus'))
    menu.set('titulo', 'Book Casafruti')
    menu.set('rota', rota)
    menu.set('secao', 'GESTÃO')
    menu.set('ordem', secoes.length ? secoes[0].getInt('ordem') + 1 : 1)
    menu.set('icone', 'file-text')
    menu.set('ativo', true)
    menu.set('empresas', origem ? JSON.parse(origem.getString('empresas') || '[]') || [] : [])
    app.save(menu)
  },
  (app) => {
    // Never discard user-created data in a schema rollback.
    const cfg = app.findFirstRecordByFilter('book_casafruti_config', 'chave = {:chave}', {
      chave: 'casafruti',
    })
    if (
      cfg.getInt('revisao') !== 0 ||
      app.findRecordsByFilter('book_casafruti_auditoria', '', 'id', 1, 0).length ||
      app.findRecordsByFilter('book_casafruti', '', 'id', 1, 0).length ||
      app.findRecordsByFilter('book_casafruti_destinatario', '', 'id', 1, 0).length
    ) {
      throw new Error('Book já contém dados. Preserve os registros antes de reverter a estrutura.')
    }
    for (const menu of app.findRecordsByFilter('menus', 'rota = {:rota}', '', 1, 0, {
      rota: '/book-casafruti',
    }))
      app.delete(menu)
    for (const nome of [
      'book_casafruti_auditoria',
      'book_casafruti_envio',
      'book_casafruti',
      'book_casafruti_destinatario',
      'book_casafruti_config',
    ]) {
      app.delete(app.findCollectionByNameOrId(nome))
    }
  },
)
