/// <reference path="../pb_data/types.d.ts" />
routerAdd(
  'GET',
  '/backend/v1/casafruti/book-p1',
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
    const mes = String(q.periodo || '')
    const status = String(q.status || '')
    const pagina = String(q.pagina || '1')
    const paginaLog = String(q.pagina_log || '1')
    if (
      (mes && !/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) ||
      (status && !['gerando', 'gerado', 'enviado', 'falhou', 'parcial'].includes(status)) ||
      !/^[1-9]\d{0,4}$/.test(pagina) ||
      !/^[1-9]\d{0,4}$/.test(paginaLog)
    ) {
      return e.badRequestError('Filtro ou página inválida.')
    }
    const listar = (col, filtro) => {
      const itens = []
      for (let offset = 0; ; offset += 250) {
        const lote = $app.findRecordsByFilter(col, filtro, 'id', 250, offset)
        for (const r of lote) itens.push(r)
        if (lote.length < 250) return itens
      }
    }
    const cfg = $app.findFirstRecordByFilter('book_casafruti_config', 'chave = {:chave}', {
      chave: 'casafruti',
    })
    const destinos = listar('book_casafruti_destinatario', '').map((r) => ({
      tipo: r.getString('tipo'),
      id: r.getString('chave').split(':')[1],
      ativo: r.getBool('ativo'),
    }))
    const grupoExtra = new Set(
      destinos.filter((r) => r.ativo && r.tipo === 'grupo').map((r) => r.id),
    )
    const usuarioExtra = new Set(
      destinos.filter((r) => r.ativo && r.tipo === 'usuario').map((r) => r.id),
    )
    const pessoas = listar('users', 'ativo = true')
    const usuarios = []
    const efetivos = new Set()
    const padrao = new Set()
    for (const r of pessoas) {
      const gid = r.getString('grupo_id')
      const email = r.getString('email').trim().toLowerCase()
      if (!email) continue
      if (gid === grupo.id) padrao.add(email)
      if (gid === grupo.id || grupoExtra.has(gid) || usuarioExtra.has(r.id)) efetivos.add(email)
      if (gid !== grupo.id) usuarios.push({ id: r.id, nome: r.getString('name') || email })
    }
    const grupos = listar('grupos_permissao', '')
      .filter((r) => r.id !== grupo.id)
      .map((r) => ({ id: r.id, nome: r.getString('nome') }))
    const condicoes = []
    const args = {}
    if (mes) {
      const a = Number(mes.slice(0, 4))
      const m = Number(mes.slice(5))
      args.inicio = mes + '-01'
      args.fim =
        String(m === 12 ? a + 1 : a).padStart(4, '0') +
        '-' +
        String(m === 12 ? 1 : m + 1).padStart(2, '0') +
        '-01'
      condicoes.push('data_referencia >= {:inicio} && data_referencia < {:fim}')
    }
    if (status) {
      args.status = status
      condicoes.push('status = {:status}')
    }
    const lista = $app.findRecordsByFilter(
      'book_casafruti',
      condicoes.join(' && '),
      '-data_referencia,-versao,-id',
      26,
      (Number(pagina) - 1) * 25,
      args,
    )
    const envios = $app.findRecordsByFilter(
      'book_casafruti_envio',
      '',
      '-ocorrido_em,-id',
      26,
      (Number(paginaLog) - 1) * 25,
    )
    const auditoria = $app.findRecordsByFilter(
      'book_casafruti_auditoria',
      '',
      '-created,-id',
      51,
      0,
    )
    const nomes = {}
    for (const r of pessoas) nomes[r.id] = r.getString('name') || r.getString('email')
    return e.json(200, {
      configuracao: {
        modo: cfg.getString('modo'),
        validade_dias: cfg.getInt('validade_dias'),
        provedor: cfg.getString('provedor'),
        horario: cfg.getString('horario'),
        referencia: cfg.getString('referencia'),
        ativo: cfg.getBool('ativo'),
        revisao: cfg.getInt('revisao'),
        parametros: JSON.parse(cfg.getString('parametros')),
      },
      catalogo: { usuarios, grupos },
      destinos,
      destinatarios_efetivos: efetivos.size,
      admins_padrao: padrao.size,
      livros: lista
        .slice(0, 25)
        .map((r) => ({
          id: r.id,
          data_referencia: r.getString('data_referencia'),
          versao: r.getInt('versao'),
          status: r.getString('status'),
          modo: r.getString('modo'),
          destinatarios: r.getInt('destinatarios'),
          enviado_em: r.getString('enviado_em'),
        })),
      mais_livros: lista.length > 25,
      envios: envios
        .slice(0, 25)
        .map((r) => ({
          id: r.id,
          ocorrido_em: r.getString('ocorrido_em'),
          destinatario: r.getString('destinatario'),
          provedor: r.getString('provedor'),
          modo: r.getString('modo'),
          resultado: r.getString('resultado'),
          mensagem: r.getString('mensagem'),
        })),
      mais_envios: envios.length > 25,
      auditoria: auditoria
        .slice(0, 50)
        .map((r) => ({
          id: r.id,
          quando: r.getString('created'),
          usuario: nomes[r.getString('usuario')] || r.getString('usuario'),
          acao: r.getString('acao'),
          justificativa: r.getString('justificativa'),
          alteracoes: JSON.parse(r.getString('alteracoes')),
        })),
      mais_auditoria: auditoria.length > 50,
    })
  },
  $apis.requireAuth('users'),
)
