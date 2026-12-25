/// <reference path="../pb_data/types.d.ts" />
/**
 * TODOS SEM CUSTO — tela nova do card CMV (itens b, c, d do dono, 17/12/2026)
 * ==========================================================================
 * O DONO:
 *   b) o novo filtro fica dentro de "faixa de cmv", abaixo de "Mostrar só
 *      produtos sem custo"
 *   c) ao marcar, abre uma tela nova com N1 agrupado por LOJA:
 *      LOJA, R$ Mês, Custo méd. Atual, Menor/Maior/Média entrada (meses)
 *   d) ao clicar na loja, N2 com: Cód. Item, Descrição, Qtd vendida, R$ Mês,
 *      Custo méd. Atual, Menor/Maior/Média entrada (meses)
 *
 * A REGUA DE "SEM CUSTO" (decisao do dono, 17/12/2026)
 *   "se lojas = todas, exibir produtos em que PELO MENOS 1 loja tem R$ > 0 e
 *    custo médio = 0 ou sem custo médio"
 *   → conta PRODUTO distinto, nao linha. Custo <= R$ 0,01 E faturamento > 0
 *     naquela loja.
 *
 * A REGUA DE "ENTRADA DE NF" (resposta do dono, 17/12/2026)
 *   "a compra da propria loja ou qualquer entrada da loja, inclusive por
 *    transferencia do CD"
 *   → TODA entrada conta (compra e transferencia), MAS cada loja com o preco
 *     praticado NA PROPRIA loja. `CAB.CODEMP = <loja>`.
 *     Sem isso, o preco de uma empresa aparecia em outra: medido no produto
 *     862, a loja 1 mostrava menor R$ 1,20 vindo de outra empresa quando o
 *     menor real dela e R$ 2,00.
 *
 * CUSTO ATUAL
 *   `casafruti_custo.cussemicm` — a mesma base que as outras telas usam
 *   (TGFCUS.CUSSEMICM via CFSA_GET_CUS_MED_SEM_ICMS). Nunca `cusmed`.
 *
 * ROTAS
 *   GET /backend/v1/casafruti/sem-custo-lojas?ano&mes&meses
 *       → N1: uma linha por loja
 *   GET /backend/v1/casafruti/sem-custo-itens?ano&mes&empresa&meses
 *       → N2: uma linha por produto daquela loja
 */

/**
 * NOTA DE SCOPING — o JSVM do PocketBase roda cada callback numa VM separada,
 * entao `function foo()` no topo deste arquivo NAO existe dentro dos
 * handlers. O pipeline recusa com "Hook scoping error".
 *
 * Por isso cada rota leva a sua PROPRIA copia de `lerMeses`, `sqlEntradas` e
 * `custoAtual`. E o mesmo padrao do `emails_fila_vigia.js`.
 */
routerAdd('GET', '/backend/v1/casafruti/sem-custo-lojas', (e) => {
  const auth = e.auth
  if (!auth) return e.unauthorizedError('Autenticação obrigatória.')

  const q = e.requestInfo().query || {}
  const ano = parseInt(String(q.ano || ''), 10) || new Date().getFullYear()
  const mes = parseInt(String(q.mes || ''), 10) || new Date().getMonth() + 1

  /**
   * MESES DO SELETOR — mesma faixa do que ja existe (1 a 24, padrao 3).
   * Copia inline: o JSVM separa as VMs, entao funcao top-level nao vale
   * aqui dentro. O dono pediu "igual ao seletor de meses do Mostrar so
   * produtos sem custo", e este e o mesmo contrato.
   */
  const lerMeses = function (qq) {
    const n = parseInt(String(qq.meses || '3'), 10)
    if (isNaN(n) || n < 1) return 3
    return Math.min(24, n)
  }

  /**
   * CUSTO POR PRODUTO — REESCRITO EM 19/12/2026 (dois defeitos medidos).
   * =====================================================================
   * DEFEITO 1 — o gateway corta a resposta em 1.000 linhas.
   *   A versao anterior pedia blocos de 40 produtos com `perPage=2000`.
   *   `casafruti_custo` tem dezenas de lancamentos por produto, o `totalItems`
   *   de um bloco passava de 25.000 e SO A PRIMEIRA PAGINA vinha. Os produtos
   *   com menos lancamentos (custo mais antigo) nunca apareciam e o chamador,
   *   ao nao encontra-los, os classificava como SEM CUSTO.
   *   MEDIDO emp 1 dez/26: a rota dizia 26 sem custo; a leitura individual
   *   mostrou que 24 TINHAM custo (prod 21510 R$ 31,47 · 15307 R$ 42,13 ·
   *   12481 R$ 14,81). Na emp 8: 64 de 66 eram falsos.
   *
   * DEFEITO 2 — a consulta nao filtrava CODEMP.
   *   `casafruti_custo` tem uma linha por (produto, empresa, data). Sem
   *   `codemp` no filtro, o `-data_ref` trazia o lancamento mais recente de
   *   QUALQUER loja. MEDIDO em 15 produtos da emp 1: 13 vinham com custo de
   *   outra empresa (prod 2 trazia R$ 60,64 da emp 13 quando o custo da emp 1
   *   e R$ 70,40). E o mesmo defeito que corrigi em "Entrada de NF" (17/12).
   *
   * DEFEITO 3 — `(a || b || ...) && codemp = N` NAO funciona neste PocketBase.
   *   MEDIDO: bloco de 14 produtos com `codemp` devolveu 3 produtos; o mesmo
   *   filtro sem `codemp` devolveu 14. Testado tambem `codemp = N && (a || b)`,
   *   distribuido e com `-data_ref,-id`: todos perdiam produtos. A unica forma
   *   que devolve o certo e UM PRODUTO POR CONSULTA.
   *
   * A CORRECAO
   *   a) PRE-FILTRO no servidor: so os produtos cujo custo na base local e
   *      <= 0,01 E que venderam precisam ser consultados. A metrica
   *      `produto_metricas.custo` (custo TOTAL do produto na loja no mes)
   *      > 0,01 implica custo unitario na base > 0,01 — propriedade
   *      verificada em 25 amostras, 0 violacoes. Derruba a consulta de 3.490
   *      produtos para 14 na emp 1 e 181 na emp 14.
   *   b) UMA consulta por produto, com `codprod` E `codemp`, `perPage=1` e
   *      `-data_ref` (a mais recente). E a via que sempre acertou.
   *   c) devolve `temCusto` (sabidamente com custo pelo pre-filtro), porque
   *      "nao consultei" nao e a mesma coisa que "nao tem custo".
   */
  const custoAtual = function (app, cods, emp, periodo) {
    const mapa = {}
    const temCusto = {}

    /* (a) candidatos: custo na base <= 0,01 e vendeu — filtrado no servidor */
    const candidatos = {}
    try {
      let off = 0
      while (off < 20000) {
        const rs = app.findRecordsByFilter(
          'casafruti_produto_metricas',
          "periodo = '" + periodo + "' && codemp = " + Number(emp) + ' && custo <= 0.01 && fat > 0',
          '+codprod',
          1000,
          off,
        )
        if (!rs || !rs.length) break
        for (const r of rs) candidatos[String(r.getInt('codprod'))] = 1
        off += rs.length
        if (rs.length < 1000) break
      }
    } catch (err) {
      for (const c of cods) candidatos[String(c)] = 1
    }

    /* quem a metrica ja sabe que tem custo: nao precisa de consulta */
    const temMetrica = {}
    try {
      let off = 0
      while (off < 20000) {
        const rs = app.findRecordsByFilter(
          'casafruti_produto_metricas',
          "periodo = '" + periodo + "' && codemp = " + Number(emp) + ' && custo > 0.01',
          '+codprod',
          1000,
          off,
        )
        if (!rs || !rs.length) break
        for (const r of rs) temMetrica[String(r.getInt('codprod'))] = 1
        off += rs.length
        if (rs.length < 1000) break
      }
    } catch (_) {}

    const alvo = []
    for (const c of cods) {
      const k = String(c)
      if (temMetrica[k] && !candidatos[k]) {
        /* a metrica afirma custo > 0,01 nesta loja: nao precisa consultar */
        temCusto[k] = 1
      } else {
        /* candidato ao filtro, ou sem metrica: tem de consultar */
        alvo.push(c)
      }
    }

    /* (b) uma consulta por produto — a unica forma que devolve o certo */
    for (const c of alvo) {
      try {
        const rs = app.findRecordsByFilter(
          'casafruti_custo',
          'codprod = ' + Number(c) + ' && codemp = ' + Number(emp),
          '-data_ref',
          1,
          0,
        )
        if (rs && rs.length) mapa[String(c)] = rs[0].getFloat('cussemicm') || 0
      } catch (e) {}
    }

    return { mapa: mapa, temCusto: temCusto }
  }

  const meses = lerMeses(q)
  const periodo = String(ano) + String(mes).padStart(2, '0')

  /**
   * CACHE — item (a) do dono (18/12/2026): "melhorar performance de
   * carregamento da tela todos sem custo".
   *
   * MEDIDO antes: 11,6 s. A conta nao muda dentro do dia (o custo muda no maximo
   * uma vez por dia) nem dentro de um mes fechado (a venda nao muda mais).
   * Guardo 30 min; `?forcar=1` ignora.
   */
  const forcarC = String(q.forcar || '') === '1'
  const chaveC = 'semcusto_lojas_v3_' + periodo + '_' + meses
  if (!forcarC) {
    try {
      const regC = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chaveC })
      if (regC) {
        const idadeMin = (Date.now() - new Date(regC.getString('gerado_em') || 0).getTime()) / 60000
        if (idadeMin >= 0 && idadeMin < 30) {
          const g = JSON.parse(regC.getString('payload') || '{}')
          if (g && g.ok) {
            g.cache = { hit: true, idade_min: Math.round(idadeMin) }
            return e.json(200, g)
          }
        }
      }
    } catch (_) {
      /* sem cache: segue calculando */
    }
  }

  /**
   * N1 — uma linha por LOJA.
   *
   * A conta e feita aqui e nao no SQL do ERP porque a regua e por PRODUTO
   * distinto: o mesmo produto com custo 0 em 5 lojas conta UMA vez no total,
   * mas cada loja precisa do seu proprio numero. Trago produto x loja do
   * ERP e agrego em memoria — o volume e o recorte de sem-custo, nao a base
   * inteira.
   */
  const edge = String($secrets.get('PGE_EDGE_URL') || '')
  const sec = String($secrets.get('PGE_PROXY_SECRET') || '')
  if (!edge || !sec) return e.json(502, { ok: false, erro: 'Proxy não configurado.' })

  let cred = null
  try {
    const cfg = $app.findFirstRecordByFilter(
      'integracoes_config',
      "integracao = 'sankhya_casafruti'",
    )
    if (cfg) {
      let cc = {}
      try {
        cc = JSON.parse(cfg.getString('config') || '{}')
      } catch (_) {}
      const limpo = function (v) {
        const s = String(v || '').trim()
        return s && s.indexOf('•') === -1 ? s : ''
      }
      cred = {
        base_url: limpo(cc.base_url) || 'https://api.sankhya.com.br',
        x_token: limpo(cc.x_token) || limpo(cc.token),
        user: String(cc.user || '').trim(),
        password: limpo(cc.password),
      }
    }
  } catch (_) {}
  if (!cred || !cred.x_token) return e.json(400, { ok: false, erro: 'X-Token ausente.' })

  const rodar = function (sql, to) {
    try {
      const res = $http.send({
        url: edge,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': sec },
        body: JSON.stringify({
          op: 'dbExplorer',
          empresa: 'casafruti',
          credenciais: cred,
          payload: {
            requestBody: {
              serviceName: 'DbExplorerSP.executeQuery',
              requestBody: { sql: sql },
            },
          },
        }),
        timeout: to || 175,
      })
      if (res.statusCode !== 200) return { erro: 'HTTP ' + res.statusCode }
      const dd = res.json || {}
      const rb = (dd.data && dd.data.responseBody) || {}
      if (rb.rows === undefined) return { erro: 'sem rows' }
      return { rows: rb.rows || [] }
    } catch (err) {
      return { erro: String(err).slice(0, 120) }
    }
  }

  /**
   * N1 — uma linha por LOJA, calculada da BASE LOCAL.
   *
   * A versao anterior trazia do ERP uma linha por (loja, produto) de TODAS as
   * lojas. MEDIDO em 19/12/2026: esse resultado passa de 30.000 linhas e o
   * GATEWAY CORTA EM 5.000 — o N1 via so uma fracao dos produtos e contava
   * menos que o N2 (emp 1: 1 contra 14; 8 lojas contra 11).
   *
   * Agora a base local faz o trabalho: `casafruti_produto_metricas` tem
   * (codemp, codprod, fat, custo) do periodo e a MESMA regra do N2 se aplica —
   * candidato = metrica diz custo <= 0,01 E faturou > 0 naquela loja. Para
   * esses o custo e confirmado em `casafruti_custo` com CODEMP.
   */
  const candidatosPorLoja = {}
  try {
    let off = 0
    while (off < 60000) {
      const rs = $app.findRecordsByFilter(
        'casafruti_produto_metricas',
        "periodo = '" + periodo + "' && custo <= 0.01 && fat > 0",
        '+codemp,codprod',
        1000,
        off,
      )
      if (!rs || !rs.length) break
      for (const r of rs) {
        const ce = String(r.getInt('codemp'))
        if (!candidatosPorLoja[ce]) candidatosPorLoja[ce] = []
        candidatosPorLoja[ce].push({ codprod: r.getInt('codprod'), fat: r.getFloat('fat') || 0 })
      }
      off += rs.length
      if (rs.length < 1000) break
    }
  } catch (err) {
    return e.json(502, { ok: false, erro: 'leitura: ' + String(err).slice(0, 140) })
  }

  const semCustoPorLoja = {}
  const semCustoTotal = {}
  for (const ce of Object.keys(candidatosPorLoja)) {
    const lista = candidatosPorLoja[ce]
    const codsLoja = []
    for (const it of lista) codsLoja.push(it.codprod)
    const res = custoAtual($app, codsLoja, Number(ce), periodo)
    const L = { qtd_produtos: 0, fat: 0, prods: {} }
    for (const it of lista) {
      const cp = String(it.codprod)
      const c = res && res.mapa ? res.mapa[cp] : undefined
      const sabidamenteTem = !!(res && res.temCusto && res.temCusto[cp])
      const semCusto = c === undefined ? !sabidamenteTem : Number(c) <= 0.01
      if (!semCusto) continue
      if (!L.prods[cp]) {
        L.prods[cp] = 1
        L.qtd_produtos++
      }
      L.fat += it.fat
      semCustoTotal[cp] = 1
    }
    if (L.qtd_produtos > 0) semCustoPorLoja[ce] = L
  }

  const lojas = []
  for (const ce of Object.keys(semCustoPorLoja)) {
    const L = semCustoPorLoja[ce]
    lojas.push({
      codemp: Number(ce),
      qtd_produtos: L.qtd_produtos,
      faturamento: Math.round(L.fat * 100) / 100,
    })
  }
  lojas.sort(function (a, b) {
    return b.qtd_produtos - a.qtd_produtos
  })

  const respostaN1 = {
    ok: true,
    periodo: periodo,
    meses: meses,
    total_produtos_distintos: Object.keys(semCustoTotal).length,
    lojas: lojas,
    gerado_em: new Date().toISOString(),
  }

  try {
    const colC = $app.findCollectionByNameOrId('sankhya_cache')
    let regC2 = null
    try {
      regC2 = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chaveC })
    } catch (_) {}
    if (!regC2) regC2 = new Record(colC)
    regC2.set('chave', chaveC)
    regC2.set('payload', JSON.stringify(respostaN1))
    regC2.set('gerado_em', new Date().toISOString())
    $app.save(regC2)
  } catch (_) {
    /* cache e otimizacao, nunca bloqueio */
  }
  return e.json(200, respostaN1)
})

routerAdd('GET', '/backend/v1/casafruti/sem-custo-itens', (e) => {
  const auth = e.auth
  if (!auth) return e.unauthorizedError('Autenticação obrigatória.')

  const q = e.requestInfo().query || {}
  const ano = parseInt(String(q.ano || ''), 10) || new Date().getFullYear()
  const mes = parseInt(String(q.mes || ''), 10) || new Date().getMonth() + 1

  /**
   * MESES DO SELETOR — mesma faixa do que ja existe (1 a 24, padrao 3).
   * Copia inline: o JSVM separa as VMs, entao funcao top-level nao vale
   * aqui dentro. O dono pediu "igual ao seletor de meses do Mostrar so
   * produtos sem custo", e este e o mesmo contrato.
   */
  const lerMeses = function (qq) {
    const n = parseInt(String(qq.meses || '3'), 10)
    if (isNaN(n) || n < 1) return 3
    return Math.min(24, n)
  }

  const custoAtual = function (app, cods, emp, periodo) {
    const mapa = {}
    const temCusto = {}

    /* (a) candidatos: custo na base <= 0,01 e vendeu — filtrado no servidor */
    const candidatos = {}
    try {
      let off = 0
      while (off < 20000) {
        const rs = app.findRecordsByFilter(
          'casafruti_produto_metricas',
          "periodo = '" + periodo + "' && codemp = " + Number(emp) + ' && custo <= 0.01 && fat > 0',
          '+codprod',
          1000,
          off,
        )
        if (!rs || !rs.length) break
        for (const r of rs) candidatos[String(r.getInt('codprod'))] = 1
        off += rs.length
        if (rs.length < 1000) break
      }
    } catch (err) {
      for (const c of cods) candidatos[String(c)] = 1
    }

    /* quem a metrica ja sabe que tem custo: nao precisa de consulta */
    const temMetrica = {}
    try {
      let off = 0
      while (off < 20000) {
        const rs = app.findRecordsByFilter(
          'casafruti_produto_metricas',
          "periodo = '" + periodo + "' && codemp = " + Number(emp) + ' && custo > 0.01',
          '+codprod',
          1000,
          off,
        )
        if (!rs || !rs.length) break
        for (const r of rs) temMetrica[String(r.getInt('codprod'))] = 1
        off += rs.length
        if (rs.length < 1000) break
      }
    } catch (_) {}

    const alvo = []
    for (const c of cods) {
      const k = String(c)
      if (temMetrica[k] && !candidatos[k]) {
        /* a metrica afirma custo > 0,01 nesta loja: nao precisa consultar */
        temCusto[k] = 1
      } else {
        /* candidato ao filtro, ou sem metrica: tem de consultar */
        alvo.push(c)
      }
    }

    /* (b) uma consulta por produto — a unica forma que devolve o certo */
    for (const c of alvo) {
      try {
        const rs = app.findRecordsByFilter(
          'casafruti_custo',
          'codprod = ' + Number(c) + ' && codemp = ' + Number(emp),
          '-data_ref',
          1,
          0,
        )
        if (rs && rs.length) mapa[String(c)] = rs[0].getFloat('cussemicm') || 0
      } catch (e) {}
    }

    return { mapa: mapa, temCusto: temCusto }
  }

  /**
   * CUSTO DAS ENTRADAS POR CONJUNTO DE EMPRESAS — itens a1 e a2, 25/12/2026.
   * ======================================================================
   * O DONO:
   *   a1) "Custo CD" = custo medio das entradas na empresa CD, no mesmo
   *       periodo do seletor "meses de busca nas entradas";
   *   a2) "Custo frequente" = custo medio das entradas nas empresas que
   *       possuem CUSSEMICM > 0, mesmo periodo.
   *
   * REGUA: a MESMA da coluna "Media entrada" que ja existe (`VLRTOT/QTDNEG`
   * por item de NF, media simples), para nao criar dois numeros para o mesmo
   * dado. A unica diferenca e' o conjunto de empresas: aqui `CODEMP IN (...)`
   * em vez de `CODEMP = <loja>`.
   *
   * Exclui as mesmas TOPs da `sqlEntradas` de uma loja: 1500 (ajuste de
   * estoque, sem preco real) e a 1502 (decisao do dono de 24/12: ajuste de
   * estoque nao e' compra nem venda).
   */
  const sqlEntradasEmpresas = function (lista, mm, emps, excluirEmp) {
    const IN = emps.join(',')
    return (
      'SELECT ITE.CODPROD, ' +
      '  ROUND(AVG(ITE.VLRTOT / NULLIF(ITE.QTDNEG,0)),4) MEDIA, ' +
      '  COUNT(*) N ' +
      'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
      "WHERE CAB.TIPMOV = 'C' " +
      ' AND NVL(CAB.CODTIPOPER,0) NOT IN (1500,1502) ' +
      ' AND CAB.DTNEG >= ADD_MONTHS(TRUNC(SYSDATE),-' +
      String(mm) +
      ') ' +
      ' AND CAB.CODEMP IN (' +
      IN +
      ') ' +
      (excluirEmp > 0 ? ' AND CAB.CODEMP <> ' + String(excluirEmp) + ' ' : '') +
      ' AND ITE.QTDNEG > 0 ' +
      ' AND ITE.VLRTOT > 0 ' +
      ' AND ITE.CODPROD IN (' +
      lista +
      ') ' +
      'GROUP BY ITE.CODPROD'
    )
  }

  const sqlEntradas = function (lista, mm, ee) {
    return (
      'SELECT ITE.CODPROD, ' +
      '  ROUND(MIN(ITE.VLRTOT / NULLIF(ITE.QTDNEG,0)),4) MENOR, ' +
      '  ROUND(MAX(ITE.VLRTOT / NULLIF(ITE.QTDNEG,0)),4) MAIOR, ' +
      '  ROUND(AVG(ITE.VLRTOT / NULLIF(ITE.QTDNEG,0)),4) MEDIA, ' +
      '  COUNT(*) N ' +
      'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
      "WHERE CAB.TIPMOV = 'C' " +
      /**
       * NF DE AJUSTE DE INVENTARIO (CODTIPOPER 1500) NAO TEM PRECO — 19/12/2026.
       * ===================================================================
       * REGRA DO DONO: ajuste de estoque nao altera custo e por isso nao
       * gera linha em `TGFCUS`. Usar `VLRTOT/QTDNEG` dessa nota inventa
       * preco: o produto 18421 (emp 8) aparecia com R$ 102,7085 (NF 7144696,
       * 1.626 itens) quando o custo real e R$ 9,49033.
       */
      /* 1500 e 1502: ajuste de estoque nao tem preco real (24/12/2026) */
      ' AND NVL(CAB.CODTIPOPER,0) NOT IN (1500,1502) ' +
      ' AND CAB.DTNEG >= ADD_MONTHS(TRUNC(SYSDATE),-' +
      String(mm) +
      ') ' +
      ' AND CAB.CODEMP = ' +
      String(ee) +
      ' AND ITE.QTDNEG > 0 ' +
      ' AND ITE.VLRTOT > 0 ' +
      ' AND ITE.CODPROD IN (' +
      lista +
      ') ' +
      'GROUP BY ITE.CODPROD'
    )
  }

  const meses = lerMeses(q)
  const emp = parseInt(String(q.empresa || ''), 10)
  if (!/^\d+$/.test(String(emp))) {
    return e.json(400, { ok: false, erro: 'Informe empresa=<codemp>.' })
  }
  const periodo = String(ano) + String(mes).padStart(2, '0')

  /**
   * CACHE — item (a) do dono (18/12/2026): "melhorar performance de
   * carregamento da tela todos sem custo".
   *
   * MEDIDO antes: 10,5 s. A conta nao muda dentro do dia (o custo muda no maximo
   * uma vez por dia) nem dentro de um mes fechado (a venda nao muda mais).
   * Guardo 30 min; `?forcar=1` ignora.
   */
  const forcarC = String(q.forcar || '') === '1'
  /**
   * v4 -> v5 — 25/12/2026: o CONTEÚDO mudou (o rótulo da empresa passou a ser
   * o nome curto da loja). Sem subir a versão, o payload antigo — gravado com
   * "LOJA 8", "LOJA 12" e "CASAFRUTI" — continuaria sendo servido por 30 min e
   * a correção "não pegaria" na tela. Regra do projeto: mudou o conteúdo,
   * sobe a chave na MESMA entrega.
   */
  const chaveC = 'semcusto_itens_v6_' + periodo + '_' + meses + '_' + emp
  if (!forcarC) {
    try {
      const regC = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chaveC })
      if (regC) {
        const idadeMin = (Date.now() - new Date(regC.getString('gerado_em') || 0).getTime()) / 60000
        if (idadeMin >= 0 && idadeMin < 30) {
          const g = JSON.parse(regC.getString('payload') || '{}')
          if (g && g.ok) {
            g.cache = { hit: true, idade_min: Math.round(idadeMin) }
            return e.json(200, g)
          }
        }
      }
    } catch (_) {
      /* sem cache: segue calculando */
    }
  }

  const edge = String($secrets.get('PGE_EDGE_URL') || '')
  const sec = String($secrets.get('PGE_PROXY_SECRET') || '')
  if (!edge || !sec) return e.json(502, { ok: false, erro: 'Proxy não configurado.' })

  let cred = null
  try {
    const cfg = $app.findFirstRecordByFilter(
      'integracoes_config',
      "integracao = 'sankhya_casafruti'",
    )
    if (cfg) {
      let cc = {}
      try {
        cc = JSON.parse(cfg.getString('config') || '{}')
      } catch (_) {}
      const limpo = function (v) {
        const s = String(v || '').trim()
        return s && s.indexOf('•') === -1 ? s : ''
      }
      cred = {
        base_url: limpo(cc.base_url) || 'https://api.sankhya.com.br',
        x_token: limpo(cc.x_token) || limpo(cc.token),
        user: String(cc.user || '').trim(),
        password: limpo(cc.password),
      }
    }
  } catch (_) {}
  if (!cred || !cred.x_token) return e.json(400, { ok: false, erro: 'X-Token ausente.' })

  const rodar = function (sql, to) {
    try {
      const res = $http.send({
        url: edge,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': sec },
        body: JSON.stringify({
          op: 'dbExplorer',
          empresa: 'casafruti',
          credenciais: cred,
          payload: {
            requestBody: {
              serviceName: 'DbExplorerSP.executeQuery',
              requestBody: { sql: sql },
            },
          },
        }),
        timeout: to || 175,
      })
      if (res.statusCode !== 200) return { erro: 'HTTP ' + res.statusCode }
      const dd = res.json || {}
      const rb = (dd.data && dd.data.responseBody) || {}
      if (rb.rows === undefined) return { erro: 'sem rows' }
      return { rows: rb.rows || [] }
    } catch (err) {
      return { erro: String(err).slice(0, 120) }
    }
  }

  /**
   * N2 — uma linha por PRODUTO da loja, da BASE LOCAL.
   *
   * Antes vinha do ERP (TGFCAB/TGFITE). MEDIDO em 19/12/2026: o ERP devolve
   * 3.462 produtos vendidos na emp 8 e a base local 3.452 — a diferenca sao
   * produtos que venderam mas nao tem linha em `casafruti_produto_metricas`.
   * Como o N1 passou a ler a base local (o ERP corta em 5.000 linhas), as duas
   * telas mostravam numeros diferentes para a MESMA pergunta (N1 271 x N2 307).
   * Agora o N2 le a MESMA fonte do N1, e os dois batem por construcao.
   */
  const vendidos = []
  try {
    let off = 0
    while (off < 20000) {
      const rs = $app.findRecordsByFilter(
        'casafruti_produto_metricas',
        "periodo = '" + periodo + "' && codemp = " + Number(emp) + ' && fat > 0',
        '+codprod',
        1000,
        off,
      )
      if (!rs || !rs.length) break
      for (const r of rs) {
        vendidos.push({
          codprod: r.getInt('codprod'),
          produto: r.getString('produto') || '(sem descrição)',
          qtd: r.getFloat('qtd') || 0,
          fat: r.getFloat('fat') || 0,
          nfs: 0,
        })
      }
      off += rs.length
      if (rs.length < 1000) break
    }
  } catch (err) {
    return e.json(502, { ok: false, erro: 'vendas: ' + String(err).slice(0, 140) })
  }

  const cods = []
  for (const v of vendidos) cods.push(v.codprod)
  const resCusto = custoAtual($app, cods, emp, periodo)
  const mapaCusto = resCusto.mapa

  /* so os sem custo */
  const semCusto = []
  for (const v of vendidos) {
    if (!(v.fat > 0)) continue
    const cp = String(v.codprod)
    const c = mapaCusto[cp]
    const sabidamenteTem = !!(resCusto.temCusto && resCusto.temCusto[cp])
    if (c !== undefined && Number(c) > 0.01) continue
    if (c === undefined && sabidamenteTem) continue
    semCusto.push(v)
  }

  /* entradas de NF — DESTA loja, com o criterio do dono */
  const faixa = {}
  if (semCusto.length) {
    const lista = semCusto.map(function (p) {
      return String(p.codprod)
    })
    /* blocos de 200 no IN, para a consulta nao virar um texto gigante */
    for (let i = 0; i < lista.length; i += 200) {
      const bloco = lista.slice(i, i + 200)
      const rE = rodar(sqlEntradas(bloco.join(','), meses, emp), 175)
      if (!rE.erro) {
        for (const row of rE.rows || []) {
          faixa[String(Number(row[0]))] = {
            menor_entrada: row[1] === null ? null : Number(row[1]),
            maior_entrada: row[2] === null ? null : Number(row[2]),
            media_entrada: row[3] === null ? null : Number(row[3]),
            entradas: Number(row[4]) || 0,
          }
        }
      } else {
        try {
          console.log('[tsc] entrada bloco ' + i + ': ' + rE.erro)
        } catch (_) {}
      }
    }
  }

  /**
   * CUSTO CD E CUSTO FREQUENTE — itens a1/a2, 25/12/2026.
   * ====================================================
   * "Custo CD" = media das entradas na EMPRESA CD.
   * "Custo frequente" = media das entradas nas DEMAIS empresas, restrita
   * aquelas que tem CUSSEMICM > 0 na base.
   *
   * As duas usam a mesma regua da "Media entrada" (VLRTOT/QTDNEG, media
   * simples) e a mesma janela `meses` do seletor.
   */
  const EMP_CD = 11
  /**
   * EMPRESAS COM CUSSEMICM > 0 — o dono disse "empresas que possuem
   * CUSSEMICM > 0". Leio `casafruti_custo` (a base local, regua oficial) e
   * considero a empresa que tem QUALQUER produto com custo > 0,01 no
   * periodo mais recente. E' a leitura fiel da frase e nao depende do ERP.
   */
  const empresasComCusto = []
  try {
    const vistos = {}
    const rsC = $app.findRecordsByFilter(
      'casafruti_custo',
      'cussemicm > 0.01',
      '-data_ref',
      4000,
      0,
    )
    for (const rC of rsC || []) {
      const ce = rC.getInt('codemp')
      if (ce > 0) vistos[ce] = 1
    }
    for (const k of Object.keys(vistos)) empresasComCusto.push(Number(k))
  } catch (_ec) {
    try {
      console.log('[tsc] empresasComCusto falhou: ' + String(_ec).slice(0, 110))
    } catch (_) {}
  }
  if (!empresasComCusto.length) {
    for (let cE = 1; cE <= 15; cE++) if (cE !== 7) empresasComCusto.push(cE)
  }

  const custoCd = {}
  const custoFreq = {}
  if (semCusto.length) {
    const lista = semCusto.map(function (p) {
      return String(p.codprod)
    })
    for (let i = 0; i < lista.length; i += 200) {
      const bloco = lista.slice(i, i + 200)
      /* custo CD: so' a empresa do CD */
      const rCd = rodar(sqlEntradasEmpresas(bloco.join(','), meses, [EMP_CD], 0), 175)
      if (!rCd.erro) {
        for (const row of rCd.rows || []) custoCd[String(Number(row[0]))] = Number(row[1]) || 0
      } else {
        try {
          console.log('[tsc] custo cd bloco ' + i + ': ' + rCd.erro)
        } catch (_) {}
      }
      /* custo frequente: as demais empresas com custo > 0, sem o CD nem a loja aberta */
      const rFr = rodar(
        sqlEntradasEmpresas(bloco.join(','), meses, empresasComCusto, Number(emp)),
        175,
      )
      if (!rFr.erro) {
        for (const row of rFr.rows || []) custoFreq[String(Number(row[0]))] = Number(row[1]) || 0
      } else {
        try {
          console.log('[tsc] custo freq bloco ' + i + ': ' + rFr.erro)
        } catch (_) {}
      }
    }
  }

  /**
   * LOJAS SEM CUSTO POR PRODUTO — item a3, 25/12/2026.
   * =================================================
   * O DONO: "nome das empresas (separadas por ';') com custo med. atual
   * vazio ou <= 0,01".
   *
   * REGUA: a MESMA do N1 desta tela (`custo <= 0.01` E `fat > 0` na loja),
   * confirmada em `casafruti_custo`. Sai da base local, que e' a fonte do N1
   * e do N2 — os tres numeros contam a mesma historia.
   */
  /**
   * NOME DA EMPRESA — VEM DA COLEÇÃO, NÃO DE MAPA FIXO (25/12/2026).
   * ==============================================================
   * O DONO: "'LOJA 8' deve ser RIO 2; 'LOJA 9' deve ser CAMPOS…; 'LOJA 12'
   * deve ser ICARAÍ e assim sucessivamente".
   *
   * Ele está certo: o mapa fixo que eu havia escrito repetia o CÓDIGO na
   * frente ("LOJA 8") em vez do NOME DA LOJA. A fonte oficial é
   * `casafruti_loja_tipo.loja`, que já era lida logo abaixo — mas o campo
   * era guardado como string VAZIA e nunca usado.
   *
   * Agora o nome vem da coleção. O mapa fixo fica só como reserva, para o
   * caso de a coleção falhar — e mesmo a reserva usa os nomes reais.
   */
  const nomesEmp = {}
  try {
    const rEmp = $app.findRecordsByFilter('casafruti_loja_tipo', 'codemp > 0', 'codemp', 100, 0)
    for (const rE2 of rEmp || []) {
      const ce2 = String(rE2.getInt('codemp'))
      const no2 = String(rE2.getString('loja') || '').trim()
      if (ce2 && no2) nomesEmp[ce2] = no2
    }
  } catch (_eNE) {
    try {
      console.log('[tsc] nomesEmp falhou: ' + String(_eNE).slice(0, 110))
    } catch (_) {}
  }
  /**
   * NOME CURTO NA COLUNA — 25/12/2026.
   * ==================================
   * O DONO: "quero nomes mais curtos na coluna (por exemplo 'ITAPARICA' em
   * vez de 'P. ITAPARICA')".
   *
   * `casafruti_loja_tipo.loja` é a fonte oficial, mas traz nomes longos
   * ("P. ITAPARICA", "CAMPOS DOS GOYT", "CONDE DE BONFIM") que estouram a
   * coluna quando o produto está sem custo em 5 lojas. Aqui só o RÓTULO é
   * encurtado — o cadastro no ERP não é tocado, e o filtro por código
   * continua igual.
   *
   * O mapa abaixo tem PRIORIDADE sobre a coleção de propósito: é ele que
   * define o nome que aparece. Se uma loja nova aparecer (fora do mapa), cai
   * no nome da coleção — nunca no código.
   */
  const mapaNomes = {
    1: 'MARIZ E BARROS',
    2: 'ADM RJ',
    3: 'BARRA DA TIJUCA',
    4: 'SIQUEIRA CAMPOS',
    5: 'ADM ES',
    6: 'ITAPARICA',
    7: 'RECREIO',
    8: 'RIO 2',
    9: 'CAMPOS',
    10: 'ARARUAMA',
    11: 'CD RJ',
    12: 'ICARAI',
    13: 'FREGUESIA',
    14: 'BONFIM',
    15: 'TIJUCA',
  }
  /**
   * NOME ABREVIADO — item (a2) do dono, 25/12/2026:
   * "O campo 'lojas sem custo' na tela 'itens sem custo' deve exibir o nome
   *  da loja na coluna 'abreviado'".
   *
   * FONTE: coleção `loja_abreviado`, o apelido digitado em Cadastro de Lojas.
   * Precedência: apelido → nome da loja (coleção) → nome curto de reserva.
   * Nunca o código.
   */
  const apelidosEmp = {}
  try {
    const rsAp = $app.findRecordsByFilter(
      'loja_abreviado',
      "empresa = 'casafruti' && bandeira = 'CASAFRUTI'",
      '',
      500,
      0,
    )
    for (const rAp of rsAp || []) {
      apelidosEmp[String(rAp.getInt('codigo'))] = String(rAp.getString('abreviado') || '')
    }
  } catch (_eAp) {
    try {
      console.log('[tsc] apelidos falhou: ' + String(_eAp).slice(0, 120))
    } catch (_) {}
  }
  const rotuloEmp = function (cod) {
    const k = String(Number(cod))
    return apelidosEmp[k] || nomesEmp[k] || mapaNomes[Number(cod)] || 'EMPRESA ' + k
  }
  const lojasSemCustoPorProd = {}
  try {
    let offL = 0
    while (offL < 60000) {
      const rsL = $app.findRecordsByFilter(
        'casafruti_produto_metricas',
        "periodo = '" + periodo + "' && custo <= 0.01 && fat > 0",
        '+codemp,codprod',
        1000,
        offL,
      )
      if (!rsL || !rsL.length) break
      for (const rL of rsL) {
        const cpL = String(rL.getInt('codprod'))
        const ceL = rL.getInt('codemp')
        /* confirma em casafruti_custo, igual ao N1 */
        let cReal
        try {
          const rcL = $app.findRecordsByFilter(
            'casafruti_custo',
            'codprod = ' + Number(cpL) + ' && codemp = ' + Number(ceL),
            '-data_ref',
            1,
            0,
          )
          if (rcL && rcL.length) cReal = rcL[0].getFloat('cussemicm')
        } catch (_) {}
        if (cReal !== undefined && Number(cReal) > 0.01) continue
        if (!lojasSemCustoPorProd[cpL]) lojasSemCustoPorProd[cpL] = []
        if (lojasSemCustoPorProd[cpL].indexOf(ceL) < 0) lojasSemCustoPorProd[cpL].push(ceL)
      }
      offL += rsL.length
      if (rsL.length < 1000) break
    }
  } catch (_lsc) {
    try {
      console.log('[tsc] lojas sem custo falhou: ' + String(_lsc).slice(0, 110))
    } catch (_) {}
  }

  const itens = []
  for (const p of semCusto) {
    const f = faixa[String(p.codprod)] || {}
    const c = mapaCusto[String(p.codprod)]
    itens.push({
      codprod: p.codprod,
      produto: p.produto,
      qtd: Math.round(p.qtd * 1000) / 1000,
      faturamento: Math.round(p.fat * 100) / 100,
      custo_atual: c === undefined ? 0 : Math.round(Number(c) * 10000) / 10000,
      menor_entrada: f.menor_entrada === undefined ? null : f.menor_entrada,
      maior_entrada: f.maior_entrada === undefined ? null : f.maior_entrada,
      media_entrada: f.media_entrada === undefined ? null : f.media_entrada,
      entradas: f.entradas || 0,
      /**
       * COLUNAS NOVAS — itens a1, a2 e a3 do dono (25/12/2026).
       */
      custo_cd:
        custoCd[String(p.codprod)] === undefined
          ? null
          : Math.round(Number(custoCd[String(p.codprod)]) * 10000) / 10000,
      custo_frequente:
        custoFreq[String(p.codprod)] === undefined
          ? null
          : Math.round(Number(custoFreq[String(p.codprod)]) * 10000) / 10000,
      lojas_sem_custo: (lojasSemCustoPorProd[String(p.codprod)] || [])
        .slice()
        .sort(function (a, b) {
          return a - b
        })
        .map(rotuloEmp)
        .join('; '),
    })
  }
  itens.sort(function (a, b) {
    return b.faturamento - a.faturamento
  })

  const respostaN2 = {
    ok: true,
    periodo: periodo,
    empresa: emp,
    meses: meses,
    qtd: itens.length,
    itens: itens,
    gerado_em: new Date().toISOString(),
  }

  try {
    const colC = $app.findCollectionByNameOrId('sankhya_cache')
    let regC2 = null
    try {
      regC2 = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chaveC })
    } catch (_) {}
    if (!regC2) regC2 = new Record(colC)
    regC2.set('chave', chaveC)
    regC2.set('payload', JSON.stringify(respostaN2))
    regC2.set('gerado_em', new Date().toISOString())
    $app.save(regC2)
  } catch (_) {
    /* cache e otimizacao, nunca bloqueio */
  }
  return e.json(200, respostaN2)
})
