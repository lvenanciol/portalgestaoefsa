/// <reference path="../pb_data/types.d.ts" />
routerAdd(
  'POST',
  '/backend/v1/casafruti/book-p1/gerar',
  (e) => {
    if (e.hasSuperuserAuth()) return e.forbiddenError('Use um usuário Admin do PGE.')
    if (!e.auth || !e.auth.getBool('ativo'))
      return e.forbiddenError('Acesso restrito ao grupo Admin.')
    const grupo = $app.findRecordsByFilter('grupos_permissao', 'nome = {:nome}', '', 1, 0, {
      nome: 'Admin',
    })[0]
    if (!grupo || e.auth.getString('grupo_id') !== grupo.id)
      return e.forbiddenError('Acesso restrito ao grupo Admin.')
    const body = e.requestInfo().body || {}
    const justificativa = typeof body.justificativa === 'string' ? body.justificativa.trim() : ''
    const data = body.data_referencia
    if (!justificativa || justificativa.length > 600)
      return e.badRequestError('Informe uma justificativa de até 600 caracteres.')
    if (typeof data !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(data))
      return e.badRequestError('Data de referência inválida.')
    const partes = data.split('-').map(Number)
    const alvo = new Date(Date.UTC(partes[0], partes[1] - 1, partes[2]))
    if (
      alvo.getUTCFullYear() !== partes[0] ||
      alvo.getUTCMonth() !== partes[1] - 1 ||
      alvo.getUTCDate() !== partes[2]
    ) {
      return e.badRequestError('Data de referência inexistente.')
    }
    const agora = new Date(Date.now() - 3 * 3600 * 1000)
    const hoje = new Date(Date.UTC(agora.getUTCFullYear(), agora.getUTCMonth(), agora.getUTCDate()))
    if (alvo >= hoje)
      return e.badRequestError('Só é possível gerar book de data já encerrada (D-1 ou anterior).')
    let livro
    let versao
    let total
    $app.runInTransaction((app) => {
      const cfg = app.findFirstRecordByFilter('book_casafruti_config', 'chave = {:chave}', {
        chave: 'casafruti',
      })
      const destinos = app.findRecordsByFilter(
        'book_casafruti_destinatario',
        'ativo = true',
        '',
        300,
        0,
      )
      const grupoExtra = new Set(
        destinos.filter((r) => r.getString('tipo') === 'grupo').map((r) => r.getString('grupo')),
      )
      const usuarioExtra = new Set(
        destinos
          .filter((r) => r.getString('tipo') === 'usuario')
          .map((r) => r.getString('usuario')),
      )
      const emails = new Set()
      for (let off = 0; ; off += 250) {
        const lote = app.findRecordsByFilter('users', 'ativo = true', 'id', 250, off)
        for (const r of lote) {
          const email = r.getString('email').trim().toLowerCase()
          if (
            email &&
            (r.getString('grupo_id') === grupo.id ||
              grupoExtra.has(r.getString('grupo_id')) ||
              usuarioExtra.has(r.id))
          )
            emails.add(email)
        }
        if (lote.length < 250) break
      }
      total = emails.size
      // PRÓXIMA VERSÃO: soma 1 sobre a maior versão já existente da data.
      versao = 1
      for (const anterior of app.findRecordsByFilter(
        'book_casafruti',
        'data_referencia = {:d}',
        '-versao',
        1,
        0,
        { d: data },
      )) {
        versao = anterior.getInt('versao') + 1
      }
      livro = new Record(app.findCollectionByNameOrId('book_casafruti'))
      livro.set('data_referencia', data)
      livro.set('versao', versao)
      livro.set('status', 'gerando')
      livro.set('modo', cfg.getString('modo'))
      livro.set('destinatarios', emails.size)
      app.save(livro)
      const audit = new Record(app.findCollectionByNameOrId('book_casafruti_auditoria'))
      audit.set('usuario', e.auth.id)
      audit.set('acao', 'gerar')
      audit.set('justificativa', justificativa)
      audit.set('alteracoes', {
        antes: null,
        depois: {
          book: livro.id,
          data_referencia: data,
          versao: versao,
          status: 'gerando',
          destinatarios: total,
          modo: cfg.getString('modo'),
        },
      })
      app.save(audit)
    })
    return e.json(201, {
      ok: true,
      book: livro.id,
      data_referencia: data,
      versao: versao,
      status: 'gerando',
      destinatarios: total,
      aviso: 'Book registrado como GERANDO. O cálculo e o PDF ainda não estão habilitados (P2/P3).',
    })
  },
  $apis.requireAuth('users'),
)
