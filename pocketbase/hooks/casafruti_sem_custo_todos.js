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
   *   `casafruti_custo` tem dezenas de lancamentos por produto, entao o
   *   `totalItems` de um bloco passava de 25.000 e SO A PRIMEIRA PAGINA vinha.
   *   Os produtos com menos lancamentos (custo mais antigo) nunca apareciam e
   *   o chamador, ao nao encontra-los, os classificava como SEM CUSTO.
   *   MEDIDO emp 1 dez/26: a rota dizia 26 sem custo; a leitura individual
   *   (perPage=1, que sempre acerta) mostrou que 24 TINHAM custo
   *   (prod 21510 R$ 31,47 · 15307 R$ 42,13 · 12481 R$ 14,81). Na emp 8,
   *   64 de 66 eram falsos.
   *
   * DEFEITO 2 — a consulta nao filtrava CODEMP.
   *   `casafruti_custo` tem uma linha por (produto, empresa, data). Sem
   *   `codemp` no filtro, o `-data_ref` trazia o lancamento mais recente de
   *   QUALQUER loja. MEDIDO em 15 produtos da emp 1: 13 vinham com custo de
   *   outra empresa (prod 2 trazia R$ 60,64 da emp 13 quando o custo da emp 1
   *   e R$ 70,40). E o mesmo defeito que corrigi em "Entrada de NF" (17/12) —
   *   repetido aqui.
   *
   * A CORRECAO
   *   a) PRE-FILTRO no servidor: so os produtos cujo custo na base local e
   *      <= 0,01 E que venderam precisam ser consultados. A metrica
   *      `produto_metricas.custo` (custo TOTAL do produto na loja no mes)
   *      > 0,01 implica custo unitario na base > 0,01 — propriedade
   *      verificada em 25 amostras, 0 violacoes. Isso derruba a consulta de
   *      3.490 produtos (88 blocos) para 14 na emp 1 e 181 na emp 14.
   *   b) CODEMP no filtro de custo.
   *   c) paginacao DENTRO do bloco, ate todos os produtos dele aparecerem.
   *   d) devolve tambem `temCusto` (sabidamente com custo pelo pre-filtro),
   *      porque "nao consultei" nao e a mesma coisa que "nao tem custo".
   */
  const custoAtual = function (app, cods, emp, periodo) {
    const mapa = {}
    const temCusto = {}

    /* (a) candidatos: custo na base <= 0,01 e vendeu — no servidor */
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
      console.log(
        '[tsc] candidatos=' +
          Object.keys(candidatos).length +
          ' emp=' +
          emp +
          ' periodo=' +
          periodo,
      )
    } catch (err) {
      /* sem pre-filtro: consulta todos (lento, mas correto) */
      try {
        console.log('[tsc] pre-filtro falhou: ' + String(err).slice(0, 110))
      } catch (_) {}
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

    console.log('[tsc] temMetrica=' + Object.keys(temMetrica).length + ' cods=' + cods.length)
    const alvo = []
    for (const c of cods) {
      const k = String(c)
      if (temMetrica[k] && !candidatos[k]) {
        /* a metrica afirma custo > 0,01 nesta loja: nao precisa consultar */
        temCusto[k] = 1
      } else if (candidatos[k]) {
        alvo.push(c)
      } else {
        /* sem metrica para o produto: custo desconhecido, tem de consultar */
        alvo.push(c)
      }
    }

    /* (b)+(c) consulta so os candidatos, com CODEMP, paginando no bloco */
    for (let i = 0; i < alvo.length; i += 40) {
      const bloco = alvo.slice(i, i + 40)
      const or = []
      for (const c of bloco) or.push('codprod = ' + Number(c))
      const filtro = '(' + or.join(' || ') + ') && codemp = ' + Number(emp)
      try {
        let pg = 1
        while (pg <= 10) {
          const rs = app.findRecordsByFilter(
            'casafruti_custo',
            filtro,
            '-data_ref',
            1000,
            (pg - 1) * 1000,
          )
          if (!rs || !rs.length) break
          for (const r of rs) {
            const cp = String(r.getInt('codprod'))
            /* fica com a data mais recente (ordenado desc) */
            if (mapa[cp] === undefined) mapa[cp] = r.getFloat('cussemicm') || 0
          }
          let faltam = 0
          for (const c of bloco) if (mapa[String(c)] === undefined) faltam++
          if (faltam === 0) break
          if (rs.length < 1000) break
          pg++
        }
      } catch (e) {
        try {
          console.log('[tsc] custo bloco falhou: ' + String(e).slice(0, 90))
        } catch (_) {}
      }
    }

    /**
     * Quem foi consultado e nao voltou nao tem linha na base para a loja —
     * fica fora de `mapa` e de `temCusto`, e o chamador conta como sem custo
     * (mesma semantica de antes: "custo desconhecido -> mostrar na tela").
     */
    console.log(
      '[tsc] alvo=' +
        alvo.length +
        ' mapa=' +
        Object.keys(mapa).length +
        ' temCusto=' +
        Object.keys(temCusto).length,
    )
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
   * VENDAS POR PRODUTO E LOJA no periodo. `VLRTOT` e o faturamento do item
   * `QTDNEG` a quantidade vendida. So TIPMOV='V' (venda).
   */
  const sqlV =
    'SELECT CAB.CODEMP, ITE.CODPROD, P.DESCRPROD, ' +
    '  SUM(ITE.QTDNEG) QTD, SUM(ITE.VLRTOT) FAT, COUNT(DISTINCT CAB.NUNOTA) NFS ' +
    'FROM TGFCAB CAB ' +
    'JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
    'JOIN TGFPRO P ON P.CODPROD = ITE.CODPROD ' +
    "WHERE CAB.TIPMOV = 'V' AND CAB.DTNEG >= TO_DATE('01/" +
    String(mes).padStart(2, '0') +
    '/' +
    String(ano) +
    "','DD/MM/YYYY') AND CAB.DTNEG < ADD_MONTHS(TO_DATE('01/" +
    String(mes).padStart(2, '0') +
    '/' +
    String(ano) +
    "','DD/MM/YYYY'),1) " +
    ' AND ITE.QTDNEG > 0 ' +
    'GROUP BY CAB.CODEMP, ITE.CODPROD, P.DESCRPROD'
  const rV = rodar(sqlV, 170)
  if (rV.erro) return e.json(502, { ok: false, erro: 'vendas: ' + rV.erro })

  const vendidos = []
  for (const row of rV.rows || []) {
    vendidos.push({
      codemp: Number(row[0]) || 0,
      codprod: Number(row[1]) || 0,
      produto: String(row[2] || '(sem descrição)'),
      qtd: Number(row[3]) || 0,
      fat: Number(row[4]) || 0,
      nfs: Number(row[5]) || 0,
    })
  }

  /* produtos vendidos POR LOJA — o custo e por (produto, empresa) */
  const jaCodsPorLoja = {}
  for (const v of vendidos) {
    const ce = String(v.codemp)
    if (!jaCodsPorLoja[ce]) jaCodsPorLoja[ce] = []
    if (jaCodsPorLoja[ce].indexOf(v.codprod) === -1) jaCodsPorLoja[ce].push(v.codprod)
  }
  const porLoja = {}
  for (const ce of Object.keys(jaCodsPorLoja)) {
    porLoja[ce] = custoAtual($app, jaCodsPorLoja[ce], Number(ce), periodo)
  }

  /**
   * SEM CUSTO por (loja, produto): custo <= 0,01 E faturou > 0 naquela loja.
   * Se `casafruti_custo` nao tem o produto, o custo e desconhecido — trato
   * como sem custo, porque e justamente o caso que a tela precisa mostrar.
   */
  const semCustoPorLoja = {}
  const semCustoTotal = {}
  for (const v of vendidos) {
    if (!(v.fat > 0)) continue
    const res = porLoja[String(v.codemp)]
    const cp = String(v.codprod)
    const c = res && res.mapa ? res.mapa[cp] : undefined
    const sabidamenteTem = !!(res && res.temCusto && res.temCusto[cp])
    /* sem linha na base E sem metrica de custo => desconhecido => conta sem custo */
    const semCusto = c === undefined ? !sabidamenteTem : Number(c) <= 0.01
    if (!semCusto) continue
    if (!semCustoPorLoja[v.codemp]) {
      semCustoPorLoja[v.codemp] = { qtd_produtos: 0, fat: 0, prods: {} }
    }
    const L = semCustoPorLoja[v.codemp]
    /* conjunto de CODPROD: o mesmo produto conta uma vez por loja */
    if (!L.prods[v.codprod]) {
      L.prods[v.codprod] = 1
      L.qtd_produtos++
    }
    L.fat += v.fat
    semCustoTotal[v.codprod] = 1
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

  /** custo medio atual por produto, da base local (casafruti_custo) */
  const custoAtual = function (app, cods) {
    const out = {}
    /**
     * BLOCO DE 40 — teto medido: 400 expressoes `||` no filtro estouram
     * ("max filter expressions limit reached") e devolvem NADA, sem erro
     * de sintaxe. 40 e o bloco seguro.
     */
    for (let i = 0; i < cods.length; i += 40) {
      const bloco = cods.slice(i, i + 40)
      const or = []
      for (const c of bloco) or.push('codprod = ' + Number(c))
      try {
        const rs = app.findRecordsByFilter(
          'casafruti_custo',
          '(' + or.join(' || ') + ')',
          '-data_ref',
          2000,
          0,
        )
        for (const r of rs || []) {
          const cp = String(r.getInt('codprod'))
          /* fica com a data mais recente (ordenado desc) */
          if (out[cp] === undefined) out[cp] = r.getFloat('cussemicm') || 0
        }
      } catch (e) {
        try {
          console.log('[tsc] custo bloco falhou: ' + String(e).slice(0, 90))
        } catch (_) {}
      }
    }
    return out
  }

  /**
   * ENTRADAS DE NF — DENTRO DA LOJA (resposta do dono, 17/12/2026).
   * "a compra da propria loja ou qualquer entrada da loja, inclusive por
   *  transferencia do CD"
   * → toda entrada conta, MAS com o preco praticado na PROPRIA loja:
   *   `CAB.CODEMP = <loja>`. Sem isso o preco de uma empresa aparecia em
   *   outra (medido: produto 862 na loja 1 mostrava R$ 1,20 vindo de fora,
   *   quando o menor real dela e R$ 2,00).
   */
  const sqlEntradas = function (lista, mm, ee) {
    return (
      'SELECT ITE.CODPROD, ' +
      '  ROUND(MIN(ITE.VLRTOT / NULLIF(ITE.QTDNEG,0)),4) MENOR, ' +
      '  ROUND(MAX(ITE.VLRTOT / NULLIF(ITE.QTDNEG,0)),4) MAIOR, ' +
      '  ROUND(AVG(ITE.VLRTOT / NULLIF(ITE.QTDNEG,0)),4) MEDIA, ' +
      '  COUNT(*) N ' +
      'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
      "WHERE CAB.TIPMOV = 'C' " +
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
  const chaveC = 'semcusto_itens_v3_' + periodo + '_' + meses + '_' + emp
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

  /* N2 — uma linha por PRODUTO da loja escolhida */
  const sqlV =
    'SELECT ITE.CODPROD, P.DESCRPROD, ' +
    '  SUM(ITE.QTDNEG) QTD, SUM(ITE.VLRTOT) FAT, COUNT(DISTINCT CAB.NUNOTA) NFS ' +
    'FROM TGFCAB CAB ' +
    'JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
    'JOIN TGFPRO P ON P.CODPROD = ITE.CODPROD ' +
    "WHERE CAB.TIPMOV = 'V' " +
    ' AND CAB.CODEMP = ' +
    String(emp) +
    " AND CAB.DTNEG >= TO_DATE('01/" +
    String(mes).padStart(2, '0') +
    '/' +
    String(ano) +
    "','DD/MM/YYYY') AND CAB.DTNEG < ADD_MONTHS(TO_DATE('01/" +
    String(mes).padStart(2, '0') +
    '/' +
    String(ano) +
    "','DD/MM/YYYY'),1) " +
    ' AND ITE.QTDNEG > 0 ' +
    'GROUP BY ITE.CODPROD, P.DESCRPROD'
  const rV = rodar(sqlV, 170)
  if (rV.erro) return e.json(502, { ok: false, erro: 'vendas: ' + rV.erro })

  const vendidos = []
  for (const row of rV.rows || []) {
    vendidos.push({
      codprod: Number(row[0]) || 0,
      produto: String(row[1] || '(sem descrição)'),
      qtd: Number(row[2]) || 0,
      fat: Number(row[3]) || 0,
      nfs: Number(row[4]) || 0,
    })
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
