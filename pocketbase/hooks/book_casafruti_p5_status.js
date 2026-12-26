// P5 · STATUS E LOG — v2 (redeploy 26/12/2026)
// ============================================================================
// P5 · STATUS E LOG DO ENVIO — o que a tela mostra
// GET /backend/v1/casafruti/book-p5/status?data=AAAA-MM-DD
// GET /backend/v1/casafruti/book-p5/log?data=AAAA-MM-DD
//
// Status responde três coisas, e nada mais:
//  · o dia foi calculado?           (existe linha em book_casafruti_diario)
//  · o dia está completo ou parcial? (sem custo em loja com venda = parcial)
//  · já foi enviado? para quem?      (linhas de book_casafruti_envio)
// Log é a lista crua dos envios daquele dia, com resultado e motivo.
// ============================================================================
routerAdd(
  'GET',
  '/backend/v1/casafruti/book-p5/status',
  (e) => {
    if (e.hasSuperuserAuth()) return e.forbiddenError('Use um usuário Admin do PGE.')
    if (!e.auth || !e.auth.getBool('ativo'))
      return e.forbiddenError('Acesso restrito ao grupo Admin.')
    const grupo = $app.findRecordsByFilter('grupos_permissao', 'nome = {:nome}', '', 1, 0, {
      nome: 'Admin',
    })[0]
    if (!grupo || e.auth.getString('grupo_id') !== grupo.id)
      return e.forbiddenError('Acesso restrito ao grupo Admin.')

    const q = e.requestInfo().query || {}
    const data = String(q.data || '').trim()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return e.badRequestError('Informe data=AAAA-MM-DD.')

    const diario = []
    for (let off = 0; ; off += 200) {
      const lote = $app.findRecordsByFilter(
        'book_casafruti_diario',
        'data_ref = {:d}',
        'codemp',
        200,
        off,
        { d: data },
      )
      for (const r of lote) diario.push(r)
      if (lote.length < 200) break
    }
    let semCusto = []
    let fat = 0
    let temCusto = false
    for (const r of diario) {
      if (!r.getBool('eh_loja')) continue
      fat += r.getFloat('faturamento') || 0
      const bruto = r.getRaw('cmv_custo')
      const cv = bruto === null || bruto === undefined || bruto === '' ? null : Number(bruto)
      // régua do projeto: sem custo = custo ≤ R$ 0,01 com venda > 0
      if (cv === null || isNaN(cv) || cv <= 0.01) semCusto.push(r.getString('loja'))
      else temCusto = true
    }
    const calculado = diario.length > 0
    const statusDia = !calculado
      ? 'sem_calculo'
      : semCusto.length || !temCusto || fat <= 0
        ? 'parcial'
        : 'gerado'

    const envios = []
    for (let off = 0; ; off += 200) {
      const lote = $app.findRecordsByFilter(
        'book_casafruti_envio',
        'data_ref = {:d}',
        '-ocorrido_em',
        200,
        off,
        { d: data },
      )
      for (const r of lote) {
        envios.push({
          destinatario: r.getString('destinatario'),
          resultado: r.getString('resultado'),
          mensagem: r.getString('mensagem'),
          ocorrido_em: r.getString('ocorrido_em'),
          teste: r.getBool('teste'),
          status_dia: r.getString('status_dia'),
          modo: r.getString('modo'),
        })
      }
      if (lote.length < 200) break
    }
    const oficiais = envios.filter((x) => x.resultado === 'enviado' && !x.teste)
    const destinos = {}
    for (const x of oficiais) destinos[x.destinatario] = true

    let cfg = null
    try {
      cfg = $app.findFirstRecordByFilter('book_casafruti_config', 'chave = {:chave}', {
        chave: 'casafruti',
      })
    } catch (_) {}
    return e.json(200, {
      ok: true,
      data_ref: data,
      calculado,
      status_dia: statusDia,
      sem_custo: semCusto,
      faturamento: fat,
      enviado: oficiais.length > 0,
      destinatarios_enviados: Object.keys(destinos).length,
      envios: envios.length,
      teste: envios.filter((x) => x.teste).length,
      config: cfg
        ? {
            ativo: cfg.getBool('ativo'),
            modo: cfg.getString('modo'),
            provedor: cfg.getString('provedor'),
            horario: cfg.getString('horario'),
          }
        : null,
    })
  },
  $apis.requireAuth('users'),
)

routerAdd(
  'GET',
  '/backend/v1/casafruti/book-p5/log',
  (e) => {
    if (e.hasSuperuserAuth()) return e.forbiddenError('Use um usuário Admin do PGE.')
    if (!e.auth || !e.auth.getBool('ativo'))
      return e.forbiddenError('Acesso restrito ao grupo Admin.')
    const grupo = $app.findRecordsByFilter('grupos_permissao', 'nome = {:nome}', '', 1, 0, {
      nome: 'Admin',
    })[0]
    if (!grupo || e.auth.getString('grupo_id') !== grupo.id)
      return e.forbiddenError('Acesso restrito ao grupo Admin.')
    const q = e.requestInfo().query || {}
    const data = String(q.data || '').trim()
    const filtro = /^\d{4}-\d{2}-\d{2}$/.test(data) ? 'data_ref = {:d}' : 'id != ""'
    const params = /^\d{4}-\d{2}-\d{2}$/.test(data) ? { d: data } : {}
    const itens = []
    for (let off = 0; off < 200; off += 200) {
      const lote = $app.findRecordsByFilter(
        'book_casafruti_envio',
        filtro,
        '-ocorrido_em',
        200,
        off,
        params,
      )
      for (const r of lote) {
        itens.push({
          data_ref: r.getString('data_ref'),
          destinatario: r.getString('destinatario'),
          resultado: r.getString('resultado'),
          mensagem: r.getString('mensagem'),
          ocorrido_em: r.getString('ocorrido_em'),
          teste: r.getBool('teste'),
          status_dia: r.getString('status_dia'),
          modo: r.getString('modo'),
          provedor: r.getString('provedor'),
        })
      }
      if (lote.length < 200) break
    }
    return e.json(200, { ok: true, total: itens.length, itens })
  },
  $apis.requireAuth('users'),
)
