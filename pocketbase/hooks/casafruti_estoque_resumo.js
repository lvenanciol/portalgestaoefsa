/// <reference path="../pb_data/types.d.ts" />
/**
 * RESUMO DE ESTOQUE — LÊ O AGREGADO DA CARGA · 17/12/2026
 * ======================================================
 * GET /backend/v1/casafruti/estoque-resumo?ano=2026&mes=12
 *
 * O CAMINHO
 * ---------
 * 1. A CARGA (`/estoque-carga`) roda por faixa de CODPROD, já com qtd, custo
 *    e valor de cada produto em memória. Ela grava o pedaço de cada faixa em
 *    `casafruti_estoque_agregado`.
 * 2. Esta rota soma esses pedaços — **8 por loja, ~80 linhas no total** — e
 *    grava em `casafruti_estoque_resumo`.
 *
 * Nenhuma chamada ao ERP. Nenhuma varredura de 50 mil linhas. Medido: somar
 * as linhas de produto na leitura dava HTTP 504 em 120 s; ler o agregado é
 * uma consulta por loja.
 *
 * POR QUE É CONFIAVEL
 * -------------------
 * O agregado é gravado pela MESMA passada que grava o detalhe, com os mesmos
 * `qtd × custo`. Então resumo e detalhe fecham por construção, não por
 * coincidência.
 *
 * SE O AGREGADO NÃO EXISTIR para a competência, a rota CAI PARA A SOMA LOCAL
 * linha a linha (o caminho antigo), e informa `fonte: 'local'`. Assim o card
 * nunca fica sem número.
 */
routerAdd(
  'GET',
  '/backend/v1/casafruti/estoque-resumo',
  (e) => {
    let ehAdmin = e.hasSuperuserAuth()
    if (!ehAdmin && e.auth) {
      try {
        const gid = e.auth.getString('grupo_id')
        if (gid) {
          const grupos = $app.findRecordsByFilter('grupos_permissao', 'id = {:gid}', '', 1, 0, {
            gid: gid,
          })
          if (grupos && grupos.length)
            ehAdmin = String(grupos[0].getString('nome')).trim() === 'Admin'
        }
      } catch (_) {}
    }
    if (!ehAdmin) throw new ForbiddenError('Acesso restrito ao Admin.')

    const q = e.requestInfo().query || {}
    const n = (v) => (v === null || v === undefined || v === '' ? 0 : Number(v) || 0)
    const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100
    const ano = n(q.ano) || new Date().getFullYear()
    const mes = n(q.mes) || new Date().getMonth() + 1
    const per = String(ano) + String(mes).padStart(2, '0')
    const __t0 = new Date().getTime()
    /**
     * ESTA ROTA COBRE O INVENTÁRIO — 17/12/2026
     * ========================================
     * A fonte dela é o agregado que a CARGA grava, e a carga grava somente o
     * inventário. O saldo ATUAL vem de TGFEST ao vivo e é responsabilidade de
     * `estoque-resumo-v2` (SQL agregado, 1 linha por loja, segundos).
     *
     * Sem esta guarda, o cron do saldo atual escreveria o resumo de 'atual' a
     * partir de linhas que não existem.
     */
    const tipo = String(q.tipo_estoque || 'inventario') === 'atual' ? 'atual' : 'inventario'
    if (tipo !== 'inventario') {
      return e.json(409, {
        ok: false,
        erro: 'esta rota cobre o inventario; o saldo atual usa estoque-resumo-v2',
        tipo_pedido: tipo,
      })
    }

    let col = null
    try {
      col = $app.findCollectionByNameOrId('casafruti_estoque_resumo')
    } catch (_) {}
    if (!col) return e.json(500, { ok: false, erro: 'colecao de resumo ausente' })

    /**
     * A LOJA 14 ESTAVA FORA — corrigido 23/12/2026.
     * =============================================
     * MEDIDO: `casafruti_grupo_metricas` tem 93 registros da emp 14 e
     * `casafruti_estoque_resumo` tem 4 — o dado existe e a tela exibe a loja.
     * Mas esta lista, que decide QUEM É CARREGADO, não a incluía: a loja aparecia
     * nos indicadores e nunca era recarregada. É a terceira ocorrência do mesmo
     * defeito neste projeto (a primeira foi `cfEmpresasMetrica`), por isso o
     * comentário fica colado na lista: toda lista de empresas inclui a 14.
     */
    const EMPRESAS = [1, 3, 4, 6, 7, 8, 9, 10, 12, 13, 14]
    let gravados = 0
    let doAgregado = 0
    let doLocal = 0
    let total = 0
    const porLoja = {}

    for (const emp of EMPRESAS) {
      let valor = 0
      let itens = 0
      let semC = 0
      let dataRef = ''
      let fonte = 'agregado'
      let achou = false

      /* 1) caminho preferido: o agregado gravado pela carga */
      try {
        const ag = $app.findFirstRecordByFilter(
          'casafruti_estoque_agregado',
          "periodo = '" + per + "' && codemp = " + emp + " && tipo_estoque = '" + tipo + "'",
        )
        valor = Number(ag.getFloat('valor')) || 0
        itens = ag.getInt('itens') || 0
        semC = ag.getInt('linhas_sem_custo') || 0
        dataRef = String(ag.getString('data_ref') || '')
        achou = itens > 0
        if (achou) doAgregado++
      } catch (_) {}

      /* 2) reserva: soma local linha a linha */
      if (!achou) {
        fonte = 'local'
        let soma = 0
        let it = 0
        let s = 0
        let pg = 0
        while (pg < 12) {
          let lote = []
          try {
            lote = $app.findRecordsByFilter(
              'casafruti_estoque_periodo',
              "periodo = '" + per + "' && codemp = " + emp + " && tipo_estoque = '" + tipo + "'",
              'codprod',
              1000,
              pg * 1000,
            )
          } catch (_) {
            break
          }
          if (!lote || !lote.length) break
          for (const r of lote) {
            soma += Number(r.getFloat('valor')) || 0
            it++
            const qd = Number(r.getFloat('qtd')) || 0
            const cs = Number(r.getFloat('custo')) || 0
            if (qd !== 0 && cs <= 0.01) s++
            if (!dataRef) dataRef = String(r.getString('data_ref') || '')
          }
          if (lote.length < 1000) break
          pg++
        }
        valor = soma
        itens = it
        semC = s
        if (it > 0) doLocal++
      }

      if (itens === 0) continue

      porLoja[emp] = { valor: r2(valor), itens: itens, sem: semC, fonte: fonte }
      total += r2(valor)

      try {
        const fRes =
          "periodo = '" + per + "' && codemp = " + emp + " && tipo_estoque = '" + tipo + "'"
        let rec = null
        try {
          rec = $app.findFirstRecordByFilter('casafruti_estoque_resumo', fRes)
        } catch (_) {}
        const alvo = rec || new Record(col)
        alvo.set('codemp', emp)
        alvo.set('periodo', per)
        alvo.set('data_ref', dataRef || '')
        alvo.set('valor', r2(valor))
        alvo.set('itens', itens)
        alvo.set('tipo_estoque', 'inventario')
        alvo.set('linhas_sem_custo', semC)
        $app.save(alvo)
        gravados++
      } catch (_) {}
    }

    try {
      console.log(
        '[resumo] inventario gravado=' +
          gravados +
          ' agregado=' +
          doAgregado +
          ' local=' +
          doLocal +
          ' total=' +
          r2(total) +
          ' per=' +
          per +
          ' ms=' +
          (new Date().getTime() - __t0),
      )
    } catch (_) {}

    return e.json(200, {
      ok: true,
      periodo: per,
      gravados: gravados,
      do_agregado: doAgregado,
      do_local: doLocal,
      valor_total: r2(total),
      lojas: porLoja,
    })
  },
  $apis.requireAuth(),
)

/**
 * BACKFILL DO AGREGADO — monta o agregado a partir da tabela local para as
 * competências que já têm o detalhe carregado, sem depender de recarregar do
 * ERP. Roda uma vez por competência; o cron da carga mantém daqui em diante.
 */
routerAdd(
  'GET',
  '/backend/v1/casafruti/estoque-agregado-backfill',
  (e) => {
    let ehAdmin = e.hasSuperuserAuth()
    if (!ehAdmin && e.auth) {
      try {
        const gid = e.auth.getString('grupo_id')
        if (gid) {
          const grupos = $app.findRecordsByFilter('grupos_permissao', 'id = {:gid}', '', 1, 0, {
            gid: gid,
          })
          if (grupos && grupos.length)
            ehAdmin = String(grupos[0].getString('nome')).trim() === 'Admin'
        }
      } catch (_) {}
    }
    if (!ehAdmin) throw new ForbiddenError('Acesso restrito ao Admin.')

    const q = e.requestInfo().query || {}
    const n = (v) => (v === null || v === undefined || v === '' ? 0 : Number(v) || 0)
    const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100
    const ano = n(q.ano) || new Date().getFullYear()
    const mes = n(q.mes) || new Date().getMonth() + 1
    const per = String(ano) + String(mes).padStart(2, '0')
    /* uma loja por chamada: a leitura de 7 mil linhas cabe no tempo */
    const emp = n(q.empresa)
    if (!emp) return e.json(400, { ok: false, erro: 'informe empresa' })

    let colAg = null
    try {
      colAg = $app.findCollectionByNameOrId('casafruti_estoque_agregado')
    } catch (_) {}
    if (!colAg) return e.json(500, { ok: false, erro: 'colecao de agregado ausente' })

    let soma = 0
    let itens = 0
    let semC = 0
    let dataRef = ''
    let pg = 0
    while (pg < 12) {
      let lote = []
      try {
        lote = $app.findRecordsByFilter(
          'casafruti_estoque_periodo',
          "periodo = '" + per + "' && codemp = " + emp + " && tipo_estoque = 'inventario'",
          'codprod',
          1000,
          pg * 1000,
        )
      } catch (_) {
        break
      }
      if (!lote || !lote.length) break
      for (const r of lote) {
        soma += Number(r.getFloat('valor')) || 0
        itens++
        const qd = Number(r.getFloat('qtd')) || 0
        const cs = Number(r.getFloat('custo')) || 0
        if (qd !== 0 && cs <= 0.01) semC++
        if (!dataRef) dataRef = String(r.getString('data_ref') || '')
      }
      if (lote.length < 1000) break
      pg++
    }
    if (itens === 0) return e.json(200, { ok: true, empresa: emp, itens: 0, pulado: true })

    let rec = null
    try {
      rec = $app.findFirstRecordByFilter(
        'casafruti_estoque_agregado',
        "periodo = '" + per + "' && codemp = " + emp + " && tipo_estoque = 'inventario'",
      )
    } catch (_) {}
    const alvo = rec || new Record(colAg)
    alvo.set('periodo', per)
    alvo.set('codemp', emp)
    alvo.set('tipo_estoque', 'inventario')
    alvo.set('valor', r2(soma))
    alvo.set('itens', itens)
    alvo.set('linhas_sem_custo', semC)
    alvo.set('data_ref', dataRef)
    alvo.set('faixas', 'backfill')
    alvo.set('por_faixa', JSON.stringify({ backfill: { v: r2(soma), i: itens, s: semC } }))
    $app.save(alvo)

    return e.json(200, {
      ok: true,
      periodo: per,
      empresa: emp,
      valor: r2(soma),
      itens: itens,
      sem_custo: semC,
    })
  },
  $apis.requireAuth(),
)
