// ============================================================================
// CASAFRUTI — DESEMPENHO POR UNIDADE (Sankhya nativo)
// GET /backend/v1/casafruti/desempenho?ano=2026&mes=11[&loja=11]
//
// DIRETRIZ DO DONO (27/11/2026)
//   "Banco Casafruti não deve ter ad_vendasplv mas, ainda que tenha, a origem
//    faturamento, CMV, cupons, ticket deve vir de TGFCAB e TGFITE."
//
// Portanto este hook NÃO usa nenhuma tabela AD_*. Tudo sai de:
//   · TGFCAB  → cabeçalho da nota (data, empresa, TOP, valor do documento)
//   · TGFITE  → itens (quantidade e valor por produto)
//   · TGFCUS  → custo médio por produto/empresa (CMV)
//   · SANKHYA.TSIEMP → nome da empresa (= loja nesta base)
//
// REGRAS DESTA BASE (confirmadas com o dono)
//  · Cada EMPRESA (CODEMP) é uma LOJA. Não existe rede/bandeira/supervisor.
//  · ADM's ficam fora; CD's participam.
//  · FATURAMENTO = venda por CUPOM FISCAL (CODTIPOPER 1154) nas lojas.
//    O CD não vende: transfere (1150/1557) e consome (1109) — quando a
//    empresa não tem 1154, esses TOPs formam o "giro" dela.
//  · CUPONS = quantidade de NOTAS (TGFCAB) no mesmo recorte.
//  · TICKET = faturamento ÷ cupons.
//  · CMV = custo (TGFCUS.CUSMED) ÷ faturamento.
//
// ARMADILHA MEDIDA: `SUM(C.VLRNOTA)` com JOIN em TGFITE multiplica o valor do
// cabeçalho pelo número de itens da nota. Por isso o faturamento é somado em
// DUAS consultas separadas: uma no cabeçalho (VLRNOTA) e outra nos itens
// (VLRTOT/QTDNEG), e cruzadas por CODEMP em memória. Nunca no mesmo SELECT.
// ============================================================================

routerAdd(
  'GET',
  '/backend/v1/casafruti/desempenho',
  (e) => {
    const auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória.')

    const q = e.requestInfo().query || {}
    const ano = parseInt(String(q.ano || ''), 10) || new Date().getFullYear()
    const mes = parseInt(String(q.mes || ''), 10) || new Date().getMonth() + 1
    const lojaFiltro = String(q.loja || '').trim()
    const forcar = String(q.forcar || '') === '1'

    // ------------------------------------------------------------------
    // CACHE — 27/11/2026
    //
    // A consulta leva ~61 s (quatro SQLs, uma delas agregando TGFCUS
    // inteira). O dono pediu "A + B": cache na consulta E cron diário para
    // aquecer. A chave inclui ano, mês e loja, então cada recorte tem o seu.
    // ------------------------------------------------------------------
    // BUG CORRIGIDO 27/11/2026: a chave ignorava `grupo`, então a chamada que
    // pede os PRODUTOS de um grupo recebia o cache do resumo (sem produtos).
    // Agora o grupo faz parte da chave — cada recorte tem o seu cache.
    const grupoChave = String(q.grupo || '').trim()
    const chaveCacheDes =
      'casafruti_des_' +
      ano +
      '_' +
      mes +
      '_' +
      (lojaFiltro || 'todas') +
      (grupoChave ? '_g' + grupoChave + '_t' + String(q.tipo || 'x') : '')

    if (!forcar) {
      try {
        const cacheRec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
          c: chaveCacheDes,
        })
        if (cacheRec) {
          const g = JSON.parse(cacheRec.getString('payload') || '{}')
          if (g && g.ok) {
            const idadeMin =
              (Date.now() - new Date(cacheRec.getString('gerado_em') || 0).getTime()) / 60000
            // cache válido por 12 h: o mês fechado não muda, o mês corrente
            // muda durante o dia — 12 h equilibra frescor e custo
            if (idadeMin < 720) {
              g.cache = { hit: true, idade_min: Math.round(idadeMin) }
              return e.json(200, g)
            }
          }
        }
      } catch (_) {}
    }

    const mm = String(mes).padStart(2, '0')
    const proxMes = mes === 12 ? '01' : String(mes + 1).padStart(2, '0')
    const anoFim = mes === 12 ? ano + 1 : ano
    const ini = "TO_DATE('01/" + mm + '/' + ano + "','DD/MM/YYYY')"
    const fim = "TO_DATE('01/" + proxMes + '/' + anoFim + "','DD/MM/YYYY')"
    // mesmo mês do ano anterior
    const iniAA = "TO_DATE('01/" + mm + '/' + (ano - 1) + "','DD/MM/YYYY')"
    const fimAA = "TO_DATE('01/" + proxMes + '/' + (ano - 1) + "','DD/MM/YYYY')"

    const ehAdm = function (razao) {
      const t = String(razao || '')
        .toUpperCase()
        .trim()
      return t === 'ADM' || t.indexOf('ADM ') === 0 || t.indexOf('ADMINISTRAT') === 0
    }
    const isoData = function (v) {
      if (!v) return null
      const s = String(v).trim()
      if (s.indexOf('-') > 0) return s.slice(0, 10)
      const so = s.replace(/[^0-9]/g, '')
      if (so.length >= 8) return so.slice(4, 8) + '-' + so.slice(2, 4) + '-' + so.slice(0, 2)
      return null
    }

    const edgeUrl = $secrets.get('PGE_EDGE_URL') || ''
    const edgeSecret = $secrets.get('PGE_PROXY_SECRET') || ''
    if (!edgeUrl || !edgeSecret) {
      return e.json(502, { ok: false, erro: 'Proxy Sankhya não configurado.' })
    }

    // credenciais da Casafruti (X-Token aponta a base)
    let credCasa = null
    try {
      const cfgRec = $app.findFirstRecordByFilter(
        'integracoes_config',
        "integracao = 'sankhya_casafruti'",
      )
      if (cfgRec) {
        let cc = {}
        try {
          const s1 = cfgRec.getString('config')
          if (s1) cc = JSON.parse(s1)
        } catch (_) {}
        if (!cc || !Object.keys(cc).length) {
          try {
            const o1 = cfgRec.get('config')
            if (o1 && typeof o1 === 'object') cc = o1
            else if (typeof o1 === 'string' && o1) JSON.parse(o1)
          } catch (_) {}
        }
        const limpo = function (v) {
          const s = String(v || '').trim()
          return s && s.indexOf('•') === -1 ? s : ''
        }
        credCasa = {
          base_url: limpo(cc.base_url) || 'https://api.sankhya.com.br',
          x_token: limpo(cc.x_token) || limpo(cc.token),
          user: String(cc.user || '').trim(),
          password: limpo(cc.password),
        }
      }
    } catch (_) {
      credCasa = null
    }
    if (!credCasa || !credCasa.x_token) {
      return e.json(400, {
        ok: false,
        erro: 'X-Token da Casafruti não configurado (Integrações → Sankhya → aba CASAFRUTI).',
      })
    }

    const rodar = function (sql) {
      try {
        const res = $http.send({
          url: edgeUrl,
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': edgeSecret },
          body: JSON.stringify({
            op: 'dbExplorer',
            empresa: 'casafruti',
            credenciais: credCasa,
            payload: {
              requestBody: { serviceName: 'DbExplorerSP.executeQuery', requestBody: { sql: sql } },
            },
          }),
          timeout: 180,
        })
        if (res.statusCode !== 200) return { erro: 'edge HTTP ' + res.statusCode }
        const d = res.json || {}
        const rb = (d.data && d.data.responseBody) || {}
        if (rb.rows === undefined) {
          return { erro: (d.data && (d.data.statusMessage || d.data.erro)) || 'sem rows' }
        }
        return { rows: rb.rows || [] }
      } catch (err) {
        return { erro: 'excecao: ' + String(err).slice(0, 150) }
      }
    }

    const n = function (v) {
      if (v === null || v === undefined || v === '') return null
      const x = Number(v)
      return isNaN(x) ? null : x
    }
    const round2 = function (v) {
      return v === null || v === undefined ? null : Math.round(v * 100) / 100
    }
    const varPct = function (atual, anterior) {
      if (atual === null || atual === undefined) return null
      if (!anterior) return null
      return Math.round(((atual - anterior) / anterior) * 1000) / 10
    }

    // filtro de empresa (loja) — só numérico
    const filtroLoja = /^\d+$/.test(lojaFiltro) ? ' AND CAB.CODEMP = ' + lojaFiltro + ' ' : ''

    // ---------------- 1. EMPRESAS ----------------
    const rEmp = rodar('SELECT CODEMP, RAZAOABREV FROM SANKHYA.TSIEMP ORDER BY CODEMP')
    if (rEmp.erro) return e.json(502, { ok: false, erro: 'empresas: ' + rEmp.erro })
    const nomeEmp = {}
    const admIgnoradas = []
    for (const row of rEmp.rows || []) {
      const ce = n(row[0])
      const nome = row[1] ? String(row[1]) : ''
      if (ce === null) continue
      if (ehAdm(nome)) {
        admIgnoradas.push(nome)
        continue
      }
      nomeEmp[String(ce)] = nome
    }

    // ---------------- 2. FATURAMENTO (CABEÇALHO) ----------------
    // VLRNOTA é do cabeçalho: somar aqui NÃO multiplica por item.
    // Regra do giro: 1154 nas lojas; 1150/1557/1109 no CD (que não tem 1154).
    const SQL_FAT =
      'SELECT CAB.CODEMP, COUNT(*) CUPONS, ROUND(SUM(CAB.VLRNOTA),2) FATURAMENTO ' +
      'FROM TGFCAB CAB ' +
      "WHERE CAB.TIPMOV = 'V' AND CAB.DTNEG >= " +
      ini +
      ' AND CAB.DTNEG < ' +
      fim +
      '  AND ( CAB.CODTIPOPER = 1154 ' +
      '        OR ( CAB.CODTIPOPER IN (1150, 1557, 1109) ' +
      '             AND NOT EXISTS (SELECT 1 FROM TGFCAB X WHERE X.CODEMP = CAB.CODEMP ' +
      "                               AND X.TIPMOV = 'V' AND X.CODTIPOPER = 1154 " +
      '                               AND X.DTNEG >= ' +
      ini +
      '                               AND X.DTNEG < ' +
      fim +
      ' ) ) ) ' +
      filtroLoja +
      'GROUP BY CAB.CODEMP ORDER BY CAB.CODEMP'

    const rFat = rodar(SQL_FAT)
    if (rFat.erro) return e.json(502, { ok: false, erro: 'faturamento: ' + rFat.erro })

    // ---------------- 3. QUANTIDADE (ITENS) ----------------
    // QTDNEG/VLRTOT são do ITEM: o join com TGFITE é obrigatório aqui.
    const SQL_QTD =
      'SELECT CAB.CODEMP, ROUND(SUM(ITE.QTDNEG),2) QTD, ROUND(SUM(ITE.VLRTOT),2) VLR_ITENS ' +
      'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
      "WHERE CAB.TIPMOV = 'V' AND CAB.DTNEG >= " +
      ini +
      ' AND CAB.DTNEG < ' +
      fim +
      '  AND ( CAB.CODTIPOPER = 1154 ' +
      '        OR ( CAB.CODTIPOPER IN (1150, 1557, 1109) ' +
      '             AND NOT EXISTS (SELECT 1 FROM TGFCAB X WHERE X.CODEMP = CAB.CODEMP ' +
      "                               AND X.TIPMOV = 'V' AND X.CODTIPOPER = 1154 " +
      '                               AND X.DTNEG >= ' +
      ini +
      '                               AND X.DTNEG < ' +
      fim +
      ' ) ) ) ' +
      filtroLoja +
      'GROUP BY CAB.CODEMP ORDER BY CAB.CODEMP'

    const rQtd = rodar(SQL_QTD)
    if (rQtd.erro) return e.json(502, { ok: false, erro: 'quantidade: ' + rQtd.erro })

    // ---------------- 4. CMV (CUSTO MÉDIO) ----------------
    // TGFCUS tem histórico: até 566 linhas por produto+empresa. O join cru
    // multiplicaria o valor. Agrupo ANTES de juntar (1 linha por chave).
    const SQL_CMV =
      'WITH K AS ( SELECT CODPROD, CODEMP, AVG(CUSMED) CUSMED FROM TGFCUS GROUP BY CODPROD, CODEMP ) ' +
      'SELECT CAB.CODEMP, ROUND(SUM(ITE.QTDNEG * NVL(K.CUSMED,0)),2) CUSTO ' +
      'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
      'LEFT JOIN K ON K.CODPROD = ITE.CODPROD AND K.CODEMP = CAB.CODEMP ' +
      "WHERE CAB.TIPMOV = 'V' AND CAB.DTNEG >= " +
      ini +
      ' AND CAB.DTNEG < ' +
      fim +
      '  AND ( CAB.CODTIPOPER = 1154 ' +
      '        OR ( CAB.CODTIPOPER IN (1150, 1557, 1109) ' +
      '             AND NOT EXISTS (SELECT 1 FROM TGFCAB X WHERE X.CODEMP = CAB.CODEMP ' +
      "                               AND X.TIPMOV = 'V' AND X.CODTIPOPER = 1154 " +
      '                               AND X.DTNEG >= ' +
      ini +
      '                               AND X.DTNEG < ' +
      fim +
      ' ) ) ) ' +
      filtroLoja +
      'GROUP BY CAB.CODEMP ORDER BY CAB.CODEMP'

    const rCmv = rodar(SQL_CMV)
    if (rCmv.erro) return e.json(502, { ok: false, erro: 'cmv: ' + rCmv.erro })

    // ---------------- 5. ANO ANTERIOR (mesmo mês) ----------------
    const SQL_AA =
      'SELECT CAB.CODEMP, COUNT(*) CUPONS, ROUND(SUM(CAB.VLRNOTA),2) FATURAMENTO ' +
      'FROM TGFCAB CAB ' +
      "WHERE CAB.TIPMOV = 'V' AND CAB.DTNEG >= " +
      iniAA +
      ' AND CAB.DTNEG < ' +
      fimAA +
      '  AND ( CAB.CODTIPOPER = 1154 ' +
      '        OR ( CAB.CODTIPOPER IN (1150, 1557, 1109) ' +
      '             AND NOT EXISTS (SELECT 1 FROM TGFCAB X WHERE X.CODEMP = CAB.CODEMP ' +
      "                               AND X.TIPMOV = 'V' AND X.CODTIPOPER = 1154 " +
      '                               AND X.DTNEG >= ' +
      iniAA +
      '                               AND X.DTNEG < ' +
      fimAA +
      ' ) ) ) ' +
      filtroLoja +
      'GROUP BY CAB.CODEMP ORDER BY CAB.CODEMP'

    const rAA = rodar(SQL_AA)

    // ---------------- 6. MÊS ANTERIOR ----------------
    // Item 6a do dono (27/11/2026): a grade precisa da coluna "M.A" (mês
    // anterior). Para 1º de janeiro o mês anterior é dezembro do ano anterior.
    const anoMA = mes === 1 ? ano - 1 : ano
    const mesMA = mes === 1 ? 12 : mes - 1
    const mmMA = String(mesMA).padStart(2, '0')
    const proxMesMA = mesMA === 12 ? '01' : String(mesMA + 1).padStart(2, '0')
    const anoFimMA = mesMA === 12 ? anoMA + 1 : anoMA
    const iniMA = "TO_DATE('01/" + mmMA + '/' + anoMA + "','DD/MM/YYYY')"
    const fimMA = "TO_DATE('01/" + proxMesMA + '/' + anoFimMA + "','DD/MM/YYYY')"

    const SQL_MA =
      'SELECT CAB.CODEMP, COUNT(*) CUPONS, ROUND(SUM(CAB.VLRNOTA),2) FATURAMENTO ' +
      'FROM TGFCAB CAB ' +
      "WHERE CAB.TIPMOV = 'V' AND CAB.DTNEG >= " +
      iniMA +
      ' AND CAB.DTNEG < ' +
      fimMA +
      '  AND ( CAB.CODTIPOPER = 1154 ' +
      '        OR ( CAB.CODTIPOPER IN (1150, 1557, 1109) ' +
      '             AND NOT EXISTS (SELECT 1 FROM TGFCAB X WHERE X.CODEMP = CAB.CODEMP ' +
      "                               AND X.TIPMOV = 'V' AND X.CODTIPOPER = 1154 " +
      '                               AND X.DTNEG >= ' +
      iniMA +
      '                               AND X.DTNEG < ' +
      fimMA +
      ' ) ) ) ' +
      filtroLoja +
      'GROUP BY CAB.CODEMP ORDER BY CAB.CODEMP'

    const rMA = rodar(SQL_MA)

    // custo do mês anterior (para o CMV M.A)
    const SQL_CMV_MA =
      'WITH K AS ( SELECT CODPROD, CODEMP, AVG(CUSMED) CUSMED FROM TGFCUS GROUP BY CODPROD, CODEMP ) ' +
      'SELECT CAB.CODEMP, ROUND(SUM(ITE.QTDNEG * NVL(K.CUSMED,0)),2) CUSTO ' +
      'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
      'LEFT JOIN K ON K.CODPROD = ITE.CODPROD AND K.CODEMP = CAB.CODEMP ' +
      "WHERE CAB.TIPMOV = 'V' AND CAB.DTNEG >= " +
      iniMA +
      ' AND CAB.DTNEG < ' +
      fimMA +
      '  AND ( CAB.CODTIPOPER = 1154 ' +
      '        OR ( CAB.CODTIPOPER IN (1150, 1557, 1109) ' +
      '             AND NOT EXISTS (SELECT 1 FROM TGFCAB X WHERE X.CODEMP = CAB.CODEMP ' +
      "                               AND X.TIPMOV = 'V' AND X.CODTIPOPER = 1154 " +
      '                               AND X.DTNEG >= ' +
      iniMA +
      '                               AND X.DTNEG < ' +
      fimMA +
      ' ) ) ) ' +
      filtroLoja +
      'GROUP BY CAB.CODEMP ORDER BY CAB.CODEMP'

    const rCmvMA = rodar(SQL_CMV_MA)

    // quantidade do mês anterior (para preço/ticket M.A)
    const SQL_QTD_MA =
      'SELECT CAB.CODEMP, ROUND(SUM(ITE.QTDNEG),2) QTD ' +
      'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
      "WHERE CAB.TIPMOV = 'V' AND CAB.DTNEG >= " +
      iniMA +
      ' AND CAB.DTNEG < ' +
      fimMA +
      '  AND ( CAB.CODTIPOPER = 1154 ' +
      '        OR ( CAB.CODTIPOPER IN (1150, 1557, 1109) ' +
      '             AND NOT EXISTS (SELECT 1 FROM TGFCAB X WHERE X.CODEMP = CAB.CODEMP ' +
      "                               AND X.TIPMOV = 'V' AND X.CODTIPOPER = 1154 " +
      '                               AND X.DTNEG >= ' +
      iniMA +
      '                               AND X.DTNEG < ' +
      fimMA +
      ' ) ) ) ' +
      filtroLoja +
      'GROUP BY CAB.CODEMP ORDER BY CAB.CODEMP'

    const rQtdMA = rodar(SQL_QTD_MA)

    // ---------------- cruzamento ----------------
    const mapaFat = {}
    for (const row of rFat.rows || []) {
      const ce = String(n(row[0]))
      mapaFat[ce] = { cupons: n(row[1]) || 0, faturamento: n(row[2]) || 0 }
    }
    const mapaQtd = {}
    for (const row of rQtd.rows || []) {
      mapaQtd[String(n(row[0]))] = { qtd: n(row[1]) || 0, vlrItens: n(row[2]) || 0 }
    }
    const mapaCmv = {}
    for (const row of rCmv.rows || []) {
      mapaCmv[String(n(row[0]))] = n(row[1]) || 0
    }
    const mapaAA = {}
    if (!rAA.erro) {
      for (const row of rAA.rows || []) {
        mapaAA[String(n(row[0]))] = { cupons: n(row[1]) || 0, faturamento: n(row[2]) || 0 }
      }
    }
    const mapaMA = {}
    if (!rMA.erro) {
      for (const row of rMA.rows || []) {
        mapaMA[String(n(row[0]))] = { cupons: n(row[1]) || 0, faturamento: n(row[2]) || 0 }
      }
    }
    const mapaCmvMA = {}
    if (!rCmvMA.erro) {
      for (const row of rCmvMA.rows || []) {
        mapaCmvMA[String(n(row[0]))] = n(row[1]) || 0
      }
    }
    const mapaQtdMA = {}
    if (!rQtdMA.erro) {
      for (const row of rQtdMA.rows || []) {
        mapaQtdMA[String(n(row[0]))] = n(row[1]) || 0
      }
    }

    const lojas = []
    const chaves = Object.keys(nomeEmp).sort(function (a, b) {
      return Number(a) - Number(b)
    })
    for (const k of chaves) {
      const fat = mapaFat[k]
      // loja sem movimento no período não entra (evita linha zerada)
      if (!fat || !fat.faturamento) continue
      const qd = mapaQtd[k] || { qtd: 0, vlrItens: 0 }
      const custo = mapaCmv[k] || 0
      const aa = mapaAA[k] || { cupons: 0, faturamento: 0 }
      const cmvPct = fat.faturamento ? round2((custo / fat.faturamento) * 100) : null
      const cmvAA = aa.faturamento ? round2((custo / aa.faturamento) * 100) : null

      // ---- MÊS ANTERIOR (item 6a) ----
      // O custo do mês anterior vem de `mapaCmvMA`, não do custo atual: usar o
      // custo de hoje para dividir a venda de ontem inventaria uma margem que
      // nunca existiu.
      const ma = mapaMA[k] || { cupons: 0, faturamento: 0 }
      const custoMA = mapaCmvMA[k] || 0
      const qtdMA = mapaQtdMA[k] || 0
      const cmvMA = ma.faturamento ? round2((custoMA / ma.faturamento) * 100) : null
      const precoMA = qtdMA ? round2(ma.faturamento / qtdMA) : null
      const ticketMA = ma.cupons ? round2(ma.faturamento / ma.cupons) : null
      lojas.push({
        codemp: Number(k),
        loja: nomeEmp[k],
        // nomes que a tela herdada já usa
        codparc: Number(k),
        rede: 'CASAFRUTI',
        bandeira: 'CASAFRUTI',
        cupons: fat.cupons,
        faturamento: round2(fat.faturamento),
        quantidade: qd.qtd,
        valor_itens: round2(qd.vlrItens),
        preco_medio: qd.qtd ? round2(fat.faturamento / qd.qtd) : null,
        ticket_medio: fat.cupons ? round2(fat.faturamento / fat.cupons) : null,
        custo: round2(custo),
        cmv_parcial: cmvPct,
        cmv_orcado: null,
        cmv_aa: cmvAA,
        cresc_aa: varPct(fat.faturamento, aa.faturamento),
        cupons_aa: varPct(fat.cupons, aa.cupons),
        // ---- M.A: mês anterior (item 6a) ----
        faturamento_ma: round2(ma.faturamento),
        cupons_ma: ma.cupons,
        cmv_ma: cmvMA,
        ticket_ma: ticketMA,
        preco_ma: precoMA,
        cresc_ma: varPct(fat.faturamento, ma.faturamento),
        cupons_var_ma: varPct(fat.cupons, ma.cupons),
        limite_quebra: null,
        meta: null,
        ating_venda: null,
        tipoloja: 'Loja',
        loja_nova: false,
        funcionarios: 0,
      })
    }

    // ------------------------------------------------------------------
    // CONSOLIDADO = SÓ AS LOJAS (decisão do dono, 27/11/2026)
    //
    // "O consolidado do card deve considerar só as lojas, e o CD aparece na
    //  lista como linha própria."
    //
    // Por que: o CD não vende a consumidor, ele TRANSFERE. Uma nota de
    // transferência tem milhares de itens e valor igual ao custo, então
    // entra com ticket de R$ 3.200 e CMV 113% — somá-lo ao varejo destorcia
    // o ticket médio e o CMV da rede.
    //
    // Critério: a empresa é LOJA quando tem movimento de venda por cupom
    // fiscal (1154). Sem 1154, ela é CD/transferência e fica fora dos totais.
    // ------------------------------------------------------------------
    const ehCd = {}
    for (const k of chaves) {
      const f = mapaFat[k]
      // tem faturamento mas o giro dela veio de 1150/1557/1109 → não é loja
      ehCd[k] = !!f
    }
    // refina: consulta leve só para saber quem tem 1154 no período
    const SQL_LOJAS1154 =
      'SELECT DISTINCT CAB.CODEMP FROM TGFCAB CAB ' +
      "WHERE CAB.TIPMOV = 'V' AND CAB.CODTIPOPER = 1154 AND CAB.DTNEG >= " +
      ini +
      ' AND CAB.DTNEG < ' +
      fim +
      (filtroLoja ? filtroLoja : '') +
      ' ORDER BY CAB.CODEMP'
    const rLojas = rodar(SQL_LOJAS1154)
    const tem1154 = {}
    if (!rLojas.erro) {
      for (const row of rLojas.rows || []) tem1154[String(n(row[0]))] = true
    }

    let tFat = 0
    let tQtd = 0
    let tCup = 0
    let tCusto = 0
    let tFatAA = 0
    let tCupAA = 0
    let tFatMA = 0
    let tCupMA = 0
    let tCustoMA = 0
    let tQtdMA = 0
    let qtdLojas = 0
    let qtdCds = 0
    for (const l of lojas) {
      const k = String(l.codemp)
      const ehLoja = !!tem1154[k]
      l.tipo = ehLoja ? 'LOJA' : 'CD'
      if (ehLoja) {
        qtdLojas++
        tFat += l.faturamento || 0
        tQtd += l.quantidade || 0
        tCup += l.cupons || 0
        tCusto += l.custo || 0
        const aa = mapaAA[k]
        if (aa) {
          tFatAA += aa.faturamento || 0
          tCupAA += aa.cupons || 0
        }
        const ma = mapaMA[k]
        if (ma) {
          tFatMA += ma.faturamento || 0
          tCupMA += ma.cupons || 0
        }
        tCustoMA += mapaCmvMA[k] || 0
        tQtdMA += mapaQtdMA[k] || 0
      } else {
        qtdCds++
      }
    }

    // CD somado à parte, para a tela poder mostrar em bloco próprio
    let cdFat = 0
    let cdCup = 0
    let cdCusto = 0
    for (const l of lojas) {
      if (l.tipo === 'CD') {
        cdFat += l.faturamento || 0
        cdCup += l.cupons || 0
        cdCusto += l.custo || 0
      }
    }

    // ------------------------------------------------------------------
    // DETALHE POR GRUPO DE PRODUTOS (itens 1 a 5 do dono, 27/11/2026)
    //
    // Cada card abre uma tela com o grupo de produtos e as cinco colunas:
    //   R$ Mês · R$ A.A · % var a.a · R$ M.A · % var m.a
    //
    // Só LOJAS entram (TOP 1154) — o CD distorceria o grupo, como distorce o
    // consolidado. O recorte é o mesmo dos cards, para os números baterem.
    // ------------------------------------------------------------------
    const SQL_GRUPO =
      'WITH K AS ( SELECT CODPROD, CODEMP, AVG(CUSMED) CUSMED FROM TGFCUS GROUP BY CODPROD, CODEMP ) ' +
      'SELECT GRU.CODGRUPOPROD, GRU.DESCRGRUPOPROD, ' +
      '  ROUND(SUM(CASE WHEN CAB.DTNEG >= ' +
      ini +
      ' AND CAB.DTNEG < ' +
      fim +
      ' THEN CAB.VLRNOTA ELSE 0 END),2) MES, ' +
      '  ROUND(SUM(CASE WHEN CAB.DTNEG >= ' +
      iniAA +
      ' AND CAB.DTNEG < ' +
      fimAA +
      ' THEN CAB.VLRNOTA ELSE 0 END),2) AA, ' +
      '  ROUND(SUM(CASE WHEN CAB.DTNEG >= ' +
      iniMA +
      ' AND CAB.DTNEG < ' +
      fimMA +
      ' THEN CAB.VLRNOTA ELSE 0 END),2) MA, ' +
      '  ROUND(SUM(CASE WHEN CAB.DTNEG >= ' +
      ini +
      ' AND CAB.DTNEG < ' +
      fim +
      ' THEN ITE.QTDNEG * NVL(K.CUSMED,0) ELSE 0 END),2) CUSTO_MES, ' +
      '  ROUND(SUM(CASE WHEN CAB.DTNEG >= ' +
      iniAA +
      ' AND CAB.DTNEG < ' +
      fimAA +
      ' THEN ITE.QTDNEG * NVL(K.CUSMED,0) ELSE 0 END),2) CUSTO_AA, ' +
      '  ROUND(SUM(CASE WHEN CAB.DTNEG >= ' +
      iniMA +
      ' AND CAB.DTNEG < ' +
      fimMA +
      ' THEN ITE.QTDNEG * NVL(K.CUSMED,0) ELSE 0 END),2) CUSTO_MA, ' +
      '  ROUND(SUM(CASE WHEN CAB.DTNEG >= ' +
      ini +
      ' AND CAB.DTNEG < ' +
      fim +
      ' THEN ITE.QTDNEG ELSE 0 END),2) QTD_MES, ' +
      '  ROUND(SUM(CASE WHEN CAB.DTNEG >= ' +
      iniAA +
      ' AND CAB.DTNEG < ' +
      fimAA +
      ' THEN ITE.QTDNEG ELSE 0 END),2) QTD_AA, ' +
      '  ROUND(SUM(CASE WHEN CAB.DTNEG >= ' +
      iniMA +
      ' AND CAB.DTNEG < ' +
      fimMA +
      ' THEN ITE.QTDNEG ELSE 0 END),2) QTD_MA, ' +
      // CUPONS por grupo: COUNT(DISTINCT NUNOTA) daquele grupo no período.
      // É a contagem honesta — a nota pode ter vários grupos, então a soma
      // entre grupos É MAIOR que o total de cupons da loja. A tela avisa isso.
      '  COUNT(DISTINCT CASE WHEN CAB.DTNEG >= ' +
      ini +
      ' AND CAB.DTNEG < ' +
      fim +
      ' THEN CAB.NUNOTA END) CUP_MES, ' +
      '  COUNT(DISTINCT CASE WHEN CAB.DTNEG >= ' +
      iniAA +
      ' AND CAB.DTNEG < ' +
      fimAA +
      ' THEN CAB.NUNOTA END) CUP_AA, ' +
      '  COUNT(DISTINCT CASE WHEN CAB.DTNEG >= ' +
      iniMA +
      ' AND CAB.DTNEG < ' +
      fimMA +
      ' THEN CAB.NUNOTA END) CUP_MA ' +
      'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
      'LEFT JOIN K ON K.CODPROD = ITE.CODPROD AND K.CODEMP = CAB.CODEMP ' +
      'LEFT JOIN TGFPRO PRO ON PRO.CODPROD = ITE.CODPROD ' +
      'LEFT JOIN TGFGRU GRU ON GRU.CODGRUPOPROD = PRO.CODGRUPOPROD ' +
      "WHERE CAB.TIPMOV = 'V' AND CAB.CODTIPOPER = 1154 " +
      '  AND CAB.DTNEG >= ' +
      iniAA +
      ' AND CAB.DTNEG < ' +
      fim +
      filtroLoja +
      'GROUP BY GRU.CODGRUPOPROD, GRU.DESCRGRUPOPROD ' +
      'ORDER BY MES DESC NULLS LAST'

    // ------------------------------------------------------------------
    // AGRUPAMENTO NA ORIGEM (otimização 27/11/2026)
    //
    // A primeira versão agrupava por DIA e depois somava por período dentro
    // de um CASE — pesado o bastante para estourar o timeout de 120 s junto
    // com as outras consultas. Como aqui só interessa o TOTAL de cada janela
    // (mês, A.A, M.A), agrupo por GRUPO + JANELA direto no banco: o Oracle
    // devolve uma linha por grupo por janela e a soma é trivial.
    // ------------------------------------------------------------------
    // ITEM 1 DO DONO (27/11/2026): "Criar linha 'sem grupo'".
    // Uso NVL para que o produto sem TGFGRU caia numa linha própria em vez de
    // desaparecer — é isso que fazia a soma dos grupos não fechar com o KPI.
    const SQL_GRUPO_OTIM =
      'WITH K AS ( SELECT CODPROD, CODEMP, AVG(CUSMED) CUSMED FROM TGFCUS GROUP BY CODPROD, CODEMP ) ' +
      'SELECT CODGRUPO, DESCRGRUPO, ' +
      '  SUM(CASE WHEN JANELA = 1 THEN FAT ELSE 0 END) MES, ' +
      '  SUM(CASE WHEN JANELA = 2 THEN FAT ELSE 0 END) AA, ' +
      '  SUM(CASE WHEN JANELA = 3 THEN FAT ELSE 0 END) MA, ' +
      '  SUM(CASE WHEN JANELA = 1 THEN CUSTO ELSE 0 END) CUSTO_MES, ' +
      '  SUM(CASE WHEN JANELA = 2 THEN CUSTO ELSE 0 END) CUSTO_AA, ' +
      '  SUM(CASE WHEN JANELA = 3 THEN CUSTO ELSE 0 END) CUSTO_MA, ' +
      '  SUM(CASE WHEN JANELA = 1 THEN QTD ELSE 0 END) QTD_MES, ' +
      '  SUM(CASE WHEN JANELA = 2 THEN QTD ELSE 0 END) QTD_AA, ' +
      '  SUM(CASE WHEN JANELA = 3 THEN QTD ELSE 0 END) QTD_MA, ' +
      '  MAX(CASE WHEN JANELA = 1 THEN CUP ELSE 0 END) CUP_MES, ' +
      '  MAX(CASE WHEN JANELA = 2 THEN CUP ELSE 0 END) CUP_AA, ' +
      '  MAX(CASE WHEN JANELA = 3 THEN CUP ELSE 0 END) CUP_MA ' +
      'FROM ( ' +
      '  SELECT NVL(GRU.CODGRUPOPROD, -1) CODGRUPO, ' +
      "         NVL(GRU.DESCRGRUPOPROD, '(sem grupo)') DESCRGRUPO, " +
      '    CASE WHEN CAB.DTNEG >= ' +
      ini +
      ' AND CAB.DTNEG < ' +
      fim +
      ' THEN 1 ' +
      '         WHEN CAB.DTNEG >= ' +
      iniAA +
      ' AND CAB.DTNEG < ' +
      fimAA +
      ' THEN 2 ' +
      '         WHEN CAB.DTNEG >= ' +
      iniMA +
      ' AND CAB.DTNEG < ' +
      fimMA +
      ' THEN 3 END JANELA, ' +
      // ARMADILHA CORRIGIDA 27/11/2026:
      // `VLRNOTA` é do CABEÇALHO. Somá-lo num SELECT que tem JOIN com TGFITE
      // multiplica o valor pelo número de itens da nota — a soma dos grupos
      // deu R$ 169,6 Mi contra R$ 15,7 Mi do KPI (10,8x, exatamente a média de
      // itens por nota). Aqui o valor do grupo vem de `ITE.VLRTOT`, que é do
      // ITEM e portanto soma corretamente.
      '    SUM(ITE.VLRTOT) FAT, SUM(ITE.QTDNEG * NVL(K.CUSMED,0)) CUSTO, ' +
      '    SUM(ITE.QTDNEG) QTD, COUNT(DISTINCT CAB.NUNOTA) CUP ' +
      '  FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
      '  LEFT JOIN K ON K.CODPROD = ITE.CODPROD AND K.CODEMP = CAB.CODEMP ' +
      '  LEFT JOIN TGFPRO PRO ON PRO.CODPROD = ITE.CODPROD ' +
      '  LEFT JOIN TGFGRU GRU ON GRU.CODGRUPOPROD = PRO.CODGRUPOPROD ' +
      "  WHERE CAB.TIPMOV = 'V' AND CAB.CODTIPOPER = 1154 " +
      '    AND CAB.DTNEG >= ' +
      iniAA +
      '    AND CAB.DTNEG < ' +
      fim +
      filtroLoja +
      "  GROUP BY NVL(GRU.CODGRUPOPROD, -1), NVL(GRU.DESCRGRUPOPROD, '(sem grupo)'), " +
      '    CASE WHEN CAB.DTNEG >= ' +
      ini +
      ' AND CAB.DTNEG < ' +
      fim +
      ' THEN 1 ' +
      '         WHEN CAB.DTNEG >= ' +
      iniAA +
      ' AND CAB.DTNEG < ' +
      fimAA +
      ' THEN 2 ' +
      '         WHEN CAB.DTNEG >= ' +
      iniMA +
      ' AND CAB.DTNEG < ' +
      fimMA +
      ' THEN 3 END ' +
      ') WHERE JANELA IS NOT NULL GROUP BY CODGRUPO, DESCRGRUPO ORDER BY MES DESC NULLS LAST'

    const rGrupo = rodar(SQL_GRUPO_OTIM)
    const grupos = []
    if (!rGrupo.erro) {
      for (const row of rGrupo.rows || []) {
        const mesF = n(row[2]) || 0
        const aaF = n(row[3]) || 0
        const maF = n(row[4]) || 0
        const cMes = n(row[5]) || 0
        const cAA = n(row[6]) || 0
        const cMA = n(row[7]) || 0
        const qMes = n(row[8]) || 0
        const qAA = n(row[9]) || 0
        const qMA = n(row[10]) || 0
        const cmvMes = mesF ? (cMes / mesF) * 100 : null
        const cmvAA = aaF ? (cAA / aaF) * 100 : null
        const cmvMA = maF ? (cMA / maF) * 100 : null
        const prMes = qMes ? mesF / qMes : null
        const prAA = qAA ? aaF / qAA : null
        const prMA = qMA ? maF / qMA : null
        grupos.push({
          codgrupo: n(row[0]),
          grupo: row[1] ? String(row[1]) : '(sem grupo)',
          faturamento_mes: round2(mesF),
          faturamento_aa: round2(aaF),
          faturamento_ma: round2(maF),
          var_aa: varPct(mesF, aaF),
          var_ma: varPct(mesF, maF),
          cmv_mes: round2(cmvMes),
          cmv_aa: round2(cmvAA),
          cmv_ma: round2(cmvMA),
          cmv_var_aa: varPct(cmvMes, cmvAA),
          cmv_var_ma: varPct(cmvMes, cmvMA),
          qtd_mes: round2(qMes),
          qtd_aa: round2(qAA),
          qtd_ma: round2(qMA),
          preco_mes: round2(prMes),
          preco_aa: round2(prAA),
          preco_ma: round2(prMA),
          preco_var_aa: varPct(prMes, prAA),
          preco_var_ma: varPct(prMes, prMA),
          // cupons do grupo (notas distintas que contêm o grupo)
          cupons_mes: n(row[11]) || 0,
          cupons_aa: n(row[12]) || 0,
          cupons_ma: n(row[13]) || 0,
          cupons_var_aa: varPct(n(row[11]) || 0, n(row[12]) || 0),
          cupons_var_ma: varPct(n(row[11]) || 0, n(row[13]) || 0),
          // ticket do grupo = faturamento do grupo ÷ cupons do grupo
          ticket_mes: n(row[11]) ? round2(mesF / n(row[11])) : null,
          ticket_aa: n(row[12]) ? round2(aaF / n(row[12])) : null,
          ticket_ma: n(row[13]) ? round2(maF / n(row[13])) : null,
          ticket_var_aa: varPct(
            n(row[11]) ? mesF / n(row[11]) : null,
            n(row[12]) ? aaF / n(row[12]) : null,
          ),
          ticket_var_ma: varPct(
            n(row[11]) ? mesF / n(row[11]) : null,
            n(row[13]) ? maF / n(row[13]) : null,
          ),
        })
      }
    }

    // ------------------------------------------------------------------
    // PRODUTOS DE UM GRUPO (item 3 do dono, 27/11/2026)
    //
    // "Ao clicar 2x em um grupo de produtos exibir 'produtos do grupo' com
    //  mesmas colunas do grupo."
    //
    // Só roda quando `grupo` vem na query — assim o carregamento normal da
    // tela não paga esse custo.
    // ------------------------------------------------------------------
    const grupoPedido = String(q.grupo || '').trim()
    if (grupoPedido) {
      const gid = parseInt(grupoPedido, 10)
      if (isNaN(gid)) {
        return e.json(400, { ok: false, erro: 'grupo inválido.' })
      }
      // gid = -1 é a linha "(sem grupo)"
      const condGrupo =
        gid === -1 ? ' AND PRO.CODGRUPOPROD IS NULL ' : ' AND PRO.CODGRUPOPROD = ' + gid + ' '

      // ------------------------------------------------------------------
      // PERFORMANCE (27/11/2026)
      //
      // A versão anterior juntava `TGFCUS` (AVG por produto+empresa) SEMPRE,
      // mesmo quando a métrica pedida era faturamento/cupons/ticket/preço —
      // que não usam custo. Esse join sobre a tabela inteira levava a consulta
      // a estourar o tempo e a tela recebia lista vazia.
      //
      // Agora o join de custo só entra quando `tipo=cmv`. As demais métricas
      // respondem em segundos.
      // ------------------------------------------------------------------
      // ------------------------------------------------------------------
      // POR QUE UMA CONSULTA POR JANELA (27/11/2026)
      //
      // Uma única consulta cobrindo 12 meses (nov/2025 → dez/2026) não usa o
      // índice de data e estourava 120 s, devolvendo vazio. Com o intervalo
      // de UM mês cada, cada chamada é leve e rápida. São no máximo 3
      // chamadas (mês, A.A, M.A) — e só a de CMV junta o custo.
      // ------------------------------------------------------------------
      const precisoCusto = String(q.tipo || '') === 'cmv'
      const sqlUmaJanela = function (iniJ, fimJ) {
        return (
          (precisoCusto
            ? 'WITH K AS ( SELECT CODPROD, CODEMP, AVG(CUSMED) CUSMED FROM TGFCUS GROUP BY CODPROD, CODEMP ) '
            : '') +
          'SELECT PRO.CODPROD, PRO.DESCRPROD, ' +
          '  ROUND(SUM(ITE.VLRTOT),2) FAT, ' +
          (precisoCusto
            ? '  ROUND(SUM(ITE.QTDNEG * NVL(K.CUSMED,0)),2) CUSTO, '
            : '  0 CUSTO, ') +
          '  ROUND(SUM(ITE.QTDNEG),2) QTD, COUNT(DISTINCT CAB.NUNOTA) CUP ' +
          'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
          (precisoCusto
            ? 'LEFT JOIN K ON K.CODPROD = ITE.CODPROD AND K.CODEMP = CAB.CODEMP '
            : '') +
          'LEFT JOIN TGFPRO PRO ON PRO.CODPROD = ITE.CODPROD ' +
          "WHERE CAB.TIPMOV = 'V' AND CAB.CODTIPOPER = 1154 " +
          '  AND CAB.DTNEG >= ' +
          iniJ +
          ' AND CAB.DTNEG < ' +
          fimJ +
          condGrupo +
          filtroLoja +
          'GROUP BY PRO.CODPROD, PRO.DESCRPROD'
        )
      }

      const SQL_PROD_LEGADO =
        'SELECT 1 X FROM DUAL WHERE 1=0' +
        ' AND 1=' +
<<<<<FIM>>>
        '  SUM(CASE WHEN JANELA = 1 THEN FAT ELSE 0 END) MES, ' +
        '  SUM(CASE WHEN JANELA = 2 THEN FAT ELSE 0 END) AA, ' +
        '  SUM(CASE WHEN JANELA = 3 THEN FAT ELSE 0 END) MA, ' +
        '  SUM(CASE WHEN JANELA = 1 THEN CUSTO ELSE 0 END) CUSTO_MES, ' +
        '  SUM(CASE WHEN JANELA = 2 THEN CUSTO ELSE 0 END) CUSTO_AA, ' +
        '  SUM(CASE WHEN JANELA = 3 THEN CUSTO ELSE 0 END) CUSTO_MA, ' +
        '  SUM(CASE WHEN JANELA = 1 THEN QTD ELSE 0 END) QTD_MES, ' +
        '  SUM(CASE WHEN JANELA = 2 THEN QTD ELSE 0 END) QTD_AA, ' +
        '  SUM(CASE WHEN JANELA = 3 THEN QTD ELSE 0 END) QTD_MA, ' +
        '  MAX(CASE WHEN JANELA = 1 THEN CUP ELSE 0 END) CUP_MES, ' +
        '  MAX(CASE WHEN JANELA = 2 THEN CUP ELSE 0 END) CUP_AA, ' +
        '  MAX(CASE WHEN JANELA = 3 THEN CUP ELSE 0 END) CUP_MA ' +
        'FROM ( ' +
        '  SELECT PRO.CODPROD, PRO.DESCRPROD, ' +
        '    CASE WHEN CAB.DTNEG >= ' +
        ini +
        ' AND CAB.DTNEG < ' +
        fim +
        ' THEN 1 ' +
        '         WHEN CAB.DTNEG >= ' +
        iniAA +
        ' AND CAB.DTNEG < ' +
        fimAA +
        ' THEN 2 ' +
        '         WHEN CAB.DTNEG >= ' +
        iniMA +
        ' AND CAB.DTNEG < ' +
        fimMA +
        ' THEN 3 END JANELA, ' +
        '    SUM(ITE.VLRTOT) FAT, ' +
        (precisoCusto
          ? '    SUM(ITE.QTDNEG * NVL(K.CUSMED,0)) CUSTO, '
          : '    SUM(ITE.QTDNEG * 0) CUSTO, ') +
        '    SUM(ITE.QTDNEG) QTD, COUNT(DISTINCT CAB.NUNOTA) CUP ' +
        '  FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
        (precisoCusto
          ? '  LEFT JOIN K ON K.CODPROD = ITE.CODPROD AND K.CODEMP = CAB.CODEMP '
          : '') +
        '  LEFT JOIN TGFPRO PRO ON PRO.CODPROD = ITE.CODPROD ' +
        "  WHERE CAB.TIPMOV = 'V' AND CAB.CODTIPOPER = 1154 " +
        '    AND CAB.DTNEG >= ' +
        iniAA +
        '    AND CAB.DTNEG < ' +
        fim +
        condGrupo +
        filtroLoja +
        '  GROUP BY PRO.CODPROD, PRO.DESCRPROD, ' +
        '    CASE WHEN CAB.DTNEG >= ' +
        ini +
        ' AND CAB.DTNEG < ' +
        fim +
        ' THEN 1 ' +
        '         WHEN CAB.DTNEG >= ' +
        iniAA +
        ' AND CAB.DTNEG < ' +
        fimAA +
        ' THEN 2 ' +
        '         WHEN CAB.DTNEG >= ' +
        iniMA +
        ' AND CAB.DTNEG < ' +
        fimMA +
        ' THEN 3 END ' +
        ') WHERE JANELA IS NOT NULL ' +
        'GROUP BY CODPROD, DESCRPROD ORDER BY MES DESC NULLS LAST'

      // ------------------------------------------------------------------
      // 3 JANELAS DE 1 MÊS (correção 27/11/2026)
      //
      // Uma consulta cobrindo 12 meses (nov/2025 → dez/2026) não usa o índice
      // de data e estourava o tempo, devolvendo vazio — foi por isso que o
      // duplo clique no grupo mostrava "0 produtos". Cada janela agora é uma
      // consulta de UM mês, rápida; o merge por CODPROD é feito aqui.
      // ------------------------------------------------------------------
      const sqlJanela = function (iniJ, fimJ) {
        return (
          (precisoCusto
            ? 'WITH K AS ( SELECT CODPROD, CODEMP, AVG(CUSMED) CUSMED FROM TGFCUS GROUP BY CODPROD, CODEMP ) '
            : '') +
          'SELECT PRO.CODPROD, PRO.DESCRPROD, ROUND(SUM(ITE.VLRTOT),2) FAT, ' +
          (precisoCusto ? 'ROUND(SUM(ITE.QTDNEG * NVL(K.CUSMED,0)),2) CUSTO, ' : '0 CUSTO, ') +
          'ROUND(SUM(ITE.QTDNEG),2) QTD, COUNT(DISTINCT CAB.NUNOTA) CUP ' +
          'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
          (precisoCusto
            ? 'LEFT JOIN K ON K.CODPROD = ITE.CODPROD AND K.CODEMP = CAB.CODEMP '
            : '') +
          'LEFT JOIN TGFPRO PRO ON PRO.CODPROD = ITE.CODPROD ' +
          "WHERE CAB.TIPMOV = 'V' AND CAB.CODTIPOPER = 1154 " +
          '  AND CAB.DTNEG >= ' +
          iniJ +
          ' AND CAB.DTNEG < ' +
          fimJ +
          condGrupo +
          filtroLoja +
          'GROUP BY PRO.CODPROD, PRO.DESCRPROD'
        )
      }

      const j1 = rodar(sqlJanela(ini, fim))
      const j2 = rodar(sqlJanela(iniAA, fimAA))
      const j3 = rodar(sqlJanela(iniMA, fimMA))
      if (j1.erro) return e.json(502, { ok: false, erro: 'produtos: ' + j1.erro })

      const mapaP = {}
      const absorverP = function (res, sufixo) {
        if (res.erro || !res.rows) return
        for (const row of res.rows) {
          const cp = String(n(row[0]))
          if (!mapaP[cp]) {
            mapaP[cp] = {
              codprod: n(row[0]),
              descrprod: row[1] ? String(row[1]) : '(sem descricao)',
              fat_mes: 0,
              fat_aa: 0,
              fat_ma: 0,
              custo_mes: 0,
              custo_aa: 0,
              custo_ma: 0,
              qtd_mes: 0,
              qtd_aa: 0,
              qtd_ma: 0,
              cup_mes: 0,
              cup_aa: 0,
              cup_ma: 0,
            }
          }
          const p = mapaP[cp]
          p['fat_' + sufixo] = n(row[2]) || 0
          p['custo_' + sufixo] = n(row[3]) || 0
          p['qtd_' + sufixo] = n(row[4]) || 0
          p['cup_' + sufixo] = n(row[5]) || 0
        }
      }
      absorverP(j1, 'mes')
      absorverP(j2, 'aa')
      absorverP(j3, 'ma')

      // Linhas no MESMO formato posicional que o cálculo abaixo espera,
      // para não duplicar a lógica de CMV/ticket/preço.
      const linhasProd = Object.keys(mapaP).map(function (cp) {
        const p = mapaP[cp]
        return [
          p.codprod,
          p.descrprod,
          p.fat_mes,
          p.fat_aa,
          p.fat_ma,
          p.custo_mes,
          p.custo_aa,
          p.custo_ma,
          p.qtd_mes,
          p.qtd_aa,
          p.qtd_ma,
          p.cup_mes,
          p.cup_aa,
          p.cup_ma,
        ]
      })
      linhasProd.sort(function (a, b) {
        return (b[2] || 0) - (a[2] || 0)
      })

      const produtos = []
      for (const row of linhasProd) {
        const mesF = n(row[2]) || 0
        const aaF = n(row[3]) || 0
        const maF = n(row[4]) || 0
        const cMes = n(row[5]) || 0
        const cAA = n(row[6]) || 0
        const cMA = n(row[7]) || 0
        const qMes = n(row[8]) || 0
        const qAA = n(row[9]) || 0
        const qMA = n(row[10]) || 0
        const cupMes = n(row[11]) || 0
        const cupAA = n(row[12]) || 0
        const cupMA = n(row[13]) || 0
        const cmvMes = mesF ? (cMes / mesF) * 100 : null
        const cmvAA = aaF ? (cAA / aaF) * 100 : null
        const cmvMA = maF ? (cMA / maF) * 100 : null
        const prMes = qMes ? mesF / qMes : null
        const prAA = qAA ? aaF / qAA : null
        const prMA = qMA ? maF / qMA : null
        const tkMes = cupMes ? mesF / cupMes : null
        const tkAA = cupAA ? aaF / cupAA : null
        const tkMA = cupMA ? maF / cupMA : null
        produtos.push({
          codprod: n(row[0]),
          produto: row[1] ? String(row[1]) : '(sem descrição)',
          faturamento_mes: round2(mesF),
          faturamento_aa: round2(aaF),
          faturamento_ma: round2(maF),
          var_aa: varPct(mesF, aaF),
          var_ma: varPct(mesF, maF),
          cmv_mes: round2(cmvMes),
          cmv_aa: round2(cmvAA),
          cmv_ma: round2(cmvMA),
          cmv_var_aa: varPct(cmvMes, cmvAA),
          cmv_var_ma: varPct(cmvMes, cmvMA),
          cupons_mes: cupMes,
          cupons_aa: cupAA,
          cupons_ma: cupMA,
          cupons_var_aa: varPct(cupMes, cupAA),
          cupons_var_ma: varPct(cupMes, cupMA),
          ticket_mes: round2(tkMes),
          ticket_aa: round2(tkAA),
          ticket_ma: round2(tkMA),
          ticket_var_aa: varPct(tkMes, tkAA),
          ticket_var_ma: varPct(tkMes, tkMA),
          preco_mes: round2(prMes),
          preco_aa: round2(prAA),
          preco_ma: round2(prMA),
          preco_var_aa: varPct(prMes, prAA),
          preco_var_ma: varPct(prMes, prMA),
        })
      }

      return e.json(200, {
        ok: true,
        empresa: 'Casafruti',
        grupo: gid,
        periodo: 'Mês ' + mm + '/' + ano,
        comparativos: { aa: 'mesmo mes de ' + (ano - 1), ma: mmMA + '/' + anoMA },
        produtos: produtos,
      })
    }

    const out = {
      ok: true,
      schema_v: 2,
      empresa: 'Casafruti',
      comparativos: {
        aa: 'mesmo mes de ' + (ano - 1),
        ma: mmMA + '/' + anoMA,
      },
      grupos: grupos,
      fonte: 'TGFCAB + TGFITE + TGFCUS (sem AD_*)',
      periodo: 'Mês ' + mm + '/' + ano,
      filtros_aplicados: { ano: ano, mes: mes, loja: lojaFiltro || null },
      adm_ignoradas: admIgnoradas,
      // KPIs = SÓ LOJAS (decisão do dono). O CD vem em `cd_resumo`.
      kpis: {
        faturamento: round2(tFat),
        quantidade_kg: round2(tQtd),
        preco_medio: tQtd ? round2(tFat / tQtd) : null,
        cupons: tCup,
        ticket_medio: tCup ? round2(tFat / tCup) : null,
        cmv_valor: round2(tCusto),
        cmv_parcial: tFat ? round2((tCusto / tFat) * 100) : null,
        faturamento_aa: round2(tFatAA),
        cresc_aa: varPct(tFat, tFatAA),
        cupons_aa: varPct(tCup, tCupAA),
        // ---- M.A: mês anterior (item 6a) ----
        faturamento_ma: round2(tFatMA),
        cresc_ma: varPct(tFat, tFatMA),
        cupons_ma: tCupMA,
        cupons_var_ma: varPct(tCup, tCupMA),
        cmv_ma: tFatMA ? round2((tCustoMA / tFatMA) * 100) : null,
        ticket_ma: tCupMA ? round2(tFatMA / tCupMA) : null,
        preco_ma: tQtdMA ? round2(tFatMA / tQtdMA) : null,
        lojas: qtdLojas,
        cds: qtdCds,
        // aviso explícito para a tela não "esconder" a exclusão
        escopo: 'Somente lojas. O CD aparece em bloco próprio, fora da grade.',
      },
      cd_resumo: qtdCds
        ? {
            faturamento: round2(cdFat),
            cupons: cdCup,
            cmv_valor: round2(cdCusto),
            cmv_parcial: cdFat ? round2((cdCusto / cdFat) * 100) : null,
            ticket_medio: cdCup ? round2(cdFat / cdCup) : null,
          }
        : null,
      // ITEM 6c DO DONO: "remover o CD da grade e da composição dos cards".
      // A grade recebe SÓ as lojas. O resumo do CD continua em `cd_resumo`,
      // que a tela usa apenas em faixa informativa — nunca somado aos cards.
      lojas: lojas.filter(function (l) {
        return l.tipo === 'LOJA'
      }),
      fontes: {
        faturamento: 'TGFCAB.VLRNOTA · TOP 1154 (lojas) / 1150-1557-1109 (CD)',
        quantidade: 'TGFITE.QTDNEG',
        cupons: 'COUNT(*) de notas em TGFCAB',
        cmv: 'TGFITE.QTDNEG × TGFCUS.CUSMED ÷ TGFCAB.VLRNOTA',
      },
      cache: { hit: false },
    }

    // ---------------- grava o cache ----------------
    try {
      const col = $app.findCollectionByNameOrId('sankhya_cache')
      let rec = null
      try {
        rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chaveCacheDes })
      } catch (_) {}
      if (rec) {
        rec.set('payload', JSON.stringify(out))
        rec.set('gerado_em', new DateTime().string())
        rec.set('status', 'ok')
        $app.save(rec)
      } else {
        const novo = new Record(col)
        novo.set('chave', chaveCacheDes)
        novo.set('payload', JSON.stringify(out))
        novo.set('gerado_em', new DateTime().string())
        novo.set('status', 'ok')
        $app.save(novo)
      }
    } catch (errC) {
      try {
        console.log('[casafruti/des] cache: ' + String(errC).slice(0, 120))
      } catch (_) {}
    }

    return e.json(200, out)
  },
  $apis.requireAuth(),
)
