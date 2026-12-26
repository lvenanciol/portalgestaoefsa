/// <reference path="../pb_data/types.d.ts" />
routerAdd(
  'POST',
  '/backend/v1/casafruti/book-p1/configurar',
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
    const secao = body.secao
    const dados = body.dados
    if (!justificativa || justificativa.length > 600)
      return e.badRequestError('Informe uma justificativa de até 600 caracteres.')
    if (!Number.isSafeInteger(body.revisao) || body.revisao < 0)
      return e.badRequestError('Recarregue a configuração.')
    if (!['configuracao', 'parametros', 'destinatarios'].includes(secao))
      return e.badRequestError('Seção inválida.')
    const limites = {
      cmv_pp_vermelho: 100,
      perdas_pct_vermelho: 100,
      perdas_pct_amarelo: 100,
      inventario_pct_vermelho: 100,
      cmv_meta_pct: 100,
      cobertura_ruptura_dias: 365,
      cobertura_excesso_dias: 365,
      ticket_queda_pct_amarelo: 100,
    }
    let novo = {}
    if (secao === 'configuracao') {
      if (
        !dados ||
        !['link_assinado', 'anexo'].includes(dados.modo) ||
        !Number.isInteger(dados.validade_dias) ||
        dados.validade_dias < 1 ||
        dados.validade_dias > 365 ||
        !['smtp', 'outlook'].includes(dados.provedor) ||
        typeof dados.ativo !== 'boolean' ||
        typeof dados.horario !== 'string' ||
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(dados.horario)
      ) {
        return e.badRequestError('Confira modo, validade, provedor, horário e situação.')
      }
      novo = {
        modo: dados.modo,
        validade_dias: dados.validade_dias,
        provedor: dados.provedor,
        horario: dados.horario,
        referencia: 'd_1_fechado',
        ativo: dados.ativo,
      }
    } else if (secao === 'parametros') {
      if (!dados || typeof dados !== 'object' || Array.isArray(dados))
        return e.badRequestError('Parâmetros inválidos.')
      for (const chave of Object.keys(limites)) {
        const valor = dados[chave]
        if (!Number.isFinite(valor) || valor < 0 || valor > limites[chave]) {
          return e.badRequestError('Limite inválido: ' + chave)
        }
        novo[chave] = valor
      }
      if (
        novo.perdas_pct_amarelo >= novo.perdas_pct_vermelho ||
        novo.cobertura_ruptura_dias >= novo.cobertura_excesso_dias
      ) {
        return e.badRequestError(
          'O limite de perdas amarelo deve ser menor que o vermelho, e o de ruptura menor que o de excesso.',
        )
      }
    } else {
      if (!Array.isArray(dados) || dados.length > 300)
        return e.badRequestError('Lista de destinatários inválida (máximo 300 extras).')
      const chaves = new Set()
      novo = []
      for (const d of dados) {
        if (
          !d ||
          !['usuario', 'grupo'].includes(d.tipo) ||
          typeof d.id !== 'string' ||
          !/^[a-z0-9]{15}$/.test(d.id) ||
          typeof d.ativo !== 'boolean'
        ) {
          return e.badRequestError('Destinatário inválido.')
        }
        const chave = d.tipo + ':' + d.id
        if (chaves.has(chave)) return e.badRequestError('Destinatário duplicado.')
        chaves.add(chave)
        novo.push({ chave, tipo: d.tipo, id: d.id, ativo: d.ativo })
      }
      novo.sort((a, b) => (a.chave < b.chave ? -1 : a.chave > b.chave ? 1 : 0))
    }
    let mudou = false
    let conflito = false
    let revisao = 0
    $app.runInTransaction((app) => {
      const cfg = app.findFirstRecordByFilter('book_casafruti_config', 'chave = {:chave}', {
        chave: 'casafruti',
      })
      revisao = cfg.getInt('revisao')
      if (revisao !== body.revisao) {
        conflito = true
        return
      }
      let antes
      let depois = novo
      if (secao === 'configuracao') {
        antes = {
          modo: cfg.getString('modo'),
          validade_dias: cfg.getInt('validade_dias'),
          provedor: cfg.getString('provedor'),
          horario: cfg.getString('horario'),
          referencia: cfg.getString('referencia'),
          ativo: cfg.getBool('ativo'),
        }
        if (Object.keys(novo).every((k) => novo[k] === antes[k])) return
        for (const k of Object.keys(novo)) cfg.set(k, novo[k])
      } else if (secao === 'parametros') {
        // PocketBase may expose its JSON field as raw bytes in JSVM.
        const raw = cfg.getString('parametros')
        antes = JSON.parse(raw)
        if (Object.keys(novo).every((k) => novo[k] === antes[k])) return
        cfg.set('parametros', novo)
      } else {
        const col = app.findCollectionByNameOrId('book_casafruti_destinatario')
        const existentes = app.findRecordsByFilter(col.name, '', 'chave', 301, 0)
        const porChave = {}
        for (const r of existentes) porChave[r.getString('chave')] = r
        antes = existentes.map((r) => ({
          chave: r.getString('chave'),
          tipo: r.getString('tipo'),
          id: r.getString('chave').split(':')[1],
          ativo: r.getBool('ativo'),
        }))
        const soma = existentes.length + novo.filter((d) => !porChave[d.chave]).length
        if (soma > 300) throw new BadRequestError('Limite de 300 cadastros extras alcançado.')
        const mantidos = new Set()
        for (const d of novo) {
          const anterior = porChave[d.chave]
          const alvo = app.findRecordsByFilter(
            d.tipo === 'grupo' ? 'grupos_permissao' : 'users',
            'id = {:id}',
            '',
            1,
            0,
            { id: d.id },
          )[0]
          const adminPadrao =
            alvo &&
            (d.tipo === 'grupo' ? alvo.id === grupo.id : alvo.getString('grupo_id') === grupo.id)
          if (!alvo || adminPadrao) {
            if (d.ativo || !anterior)
              throw new BadRequestError(
                'Admin já é destinatário padrão; destinatário extra ausente não pode ser ativado.',
              )
          } else if (d.tipo === 'usuario' && !alvo.getBool('ativo') && d.ativo) {
            throw new BadRequestError('Não é possível ativar um usuário inativo.')
          }
          mantidos.add(d.chave)
          if (anterior && anterior.getBool('ativo') === d.ativo) continue
          const r = anterior || new Record(col)
          r.set('tipo', d.tipo)
          r.set(d.tipo, d.id)
          r.set('chave', d.chave)
          r.set('ativo', d.ativo)
          app.save(r)
        }
        const desativados = []
        for (const r of existentes) {
          if (!mantidos.has(r.getString('chave'))) {
            if (r.getBool('ativo')) {
              r.set('ativo', false)
              app.save(r)
            }
            desativados.push({
              chave: r.getString('chave'),
              tipo: r.getString('tipo'),
              id: r.getString('chave').split(':')[1],
              ativo: false,
            })
          }
        }
        depois = novo
          .concat(desativados)
          .sort((a, b) => (a.chave < b.chave ? -1 : a.chave > b.chave ? 1 : 0))
        if (JSON.stringify(antes) === JSON.stringify(depois)) return
      }
      const audit = new Record(app.findCollectionByNameOrId('book_casafruti_auditoria'))
      audit.set('usuario', e.auth.id)
      audit.set('acao', secao)
      audit.set('justificativa', justificativa)
      audit.set('alteracoes', { antes, depois })
      app.save(audit)
      revisao += 1
      cfg.set('revisao', revisao)
      app.save(cfg)
      mudou = true
    })
    if (conflito)
      return e.json(409, {
        message: 'Outra alteração foi gravada. Recarregue antes de tentar novamente.',
      })
    return e.json(200, { ok: true, mudou, revisao })
  },
  $apis.requireAuth('users'),
)
