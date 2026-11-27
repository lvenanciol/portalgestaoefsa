// ============================================================================
// CASAFRUTI — GRUPOS DE PRODUTOS (2 níveis)
// GET /backend/v1/casafruti/grupos-arvore?ano=2026&mes=11&nivel=pai
// GET /backend/v1/casafruti/grupos-arvore?ano=2026&mes=11&nivel=filho&pai=10100
// GET /backend/v1/casafruti/grupo-produtos?ano=..&mes=..&grupo=10100&tipo=faturamento
//
// REGRAS CONFORME AS SQLs OFICIAIS DO ERP (verificado 27/11/2026)
//
// 1) TOPs de venda: `CODTIPOPER IN (1101, 1154, 1156)`
//    Eu usava só 1154. Medido em 11/2026 nas 9 lojas:
//      · com os 3 TOPs: 262.628 notas · R$ 16.058.080,13
//      · só 1154:       262.571 notas · R$ 15.970.884,90
//
// 2) Valor: `SUM(ITE.VLRTOT) - SUM(ITE.VLRDESC)` — desconto do ITEM.
//    Esse resultado é IDÊNTICO ao SUM(CAB.VLRNOTA) do cabeçalho
//    (R$ 16.058.080,13 nos dois caminhos). O rateio por VLRNOTA que eu tinha
//    aplicado era remendo para compensar (1) e (2); com a regra certa ele é
//    desnecessário — os dois caminhos fecham sem rateio.
//
// 3) Custo: `CFSA_GET_CUSTO_MEDIO_GER(CODPROD, CAB.DTNEG, CODEMP, CONTROLE)`
//    — custo NA DATA DO MOVIMENTO. Eu usava AVG(TGFCUS.CUSMED), que é o
//    custo médio histórico, e por isso o CMV saía diferente do ERP.
//    A função custa ~24 s por empresa, então só roda quando tipo=cmv.
//
// 4) Participação: `VLRTOT do grupo ÷ TOTALGERAL × 100`.
//    No nível filho a SQL do ERP usa `OVER ()` sobre o subconjunto do pai,
//    ou seja: participação do subgrupo DENTRO do pai. É o que fazemos.
//
// ESTRATÉGIA DE PERFORMANCE
//  · Agregação por grupo+janela em UMA consulta, com as 3 janelas resolvidas
//    em CASE (mês, mesmo mês do ano anterior, mês anterior).
//  · Cache em `sankhya_cache` por (ano, mês, nível, pai, tipo). Mês fechado
//    não muda — a segunda abertura é instantânea.
//  · SÓ GRAVA CACHE COM LINHA. Um resultado vazio já foi gravado com
//    ok:true numa rodada anterior e travou a tela em "0 grupos" para sempre.
//  · Filtro do pai por `PRO.CODGRUPOPROD IN (subgrupos)`: filtrar por
//    `GRU.CODGRUPAI` sobre o LEFT JOIN não usava índice e levava >120 s.
// ============================================================================

routerAdd(
  'GET',
  '/backend/v1/casafruti/grupos-arvore',
  (e) => {
    const auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória.')

    const q = e.requestInfo().query || {}
    const ano = parseInt(String(q.ano || ''), 10) || new Date().getFullYear()
    const mes = parseInt(String(q.mes || ''), 10) || new Date().getMonth() + 1
    const nivel = String(q.nivel || 'pai').trim()
    const paiRaw = String(q.pai || '').trim()
    const tipo = String(q.tipo || 'faturamento').trim()
    const empFiltro = String(q.empresa || '').trim()
    const forcar = String(q.forcar || '') === '1'

    if (nivel !== 'pai' && nivel !== 'filho') {
      return e.json(400, { ok: false, erro: "nivel deve ser 'pai' ou 'filho'." })
    }
    const pai = parseInt(paiRaw, 10)
    if (nivel === 'filho' && isNaN(pai)) {
      return e.json(400, { ok: false, erro: 'Informe o pai para listar os subgrupos.' })
    }

    const mm = String(mes).padStart(2, '0')
    const proxMes = mes === 12 ? '01' : String(mes + 1).padStart(2, '0')
    const anoFim = mes === 12 ? ano + 1 : ano
    const ini = "TO_DATE('01/" + mm + '/' + ano + "','DD/MM/YYYY')"
    const fim = "TO_DATE('01/" + proxMes + '/' + anoFim + "','DD/MM/YYYY')"
    const iniAA = "TO_DATE('01/" + mm + '/' + (ano - 1) + "','DD/MM/YYYY')"
    const fimAA = "TO_DATE('01/" + proxMes + '/' + (ano - 1) + "','DD/MM/YYYY')"

    const anoMA = mes === 1 ? ano - 1 : ano
    const mesMA = mes === 1 ? 12 : mes - 1
    const mmMA = String(mesMA).padStart(2, '0')
    const proxMAMA = mesMA === 12 ? '01' : String(mesMA + 1).padStart(2, '0')
    const anoFimMA = mesMA === 12 ? anoMA + 1 : anoMA
    const iniMA = "TO_DATE('01/" + mmMA + '/' + anoMA + "','DD/MM/YYYY')"
    const fimMA = "TO_DATE('01/" + proxMAMA + '/' + anoFimMA + "','DD/MM/YYYY')"

    const chave =
      'casafruti_arv_' +
      nivel +
      '_' +
      ano +
      '_' +
      mes +
      '_' +
      (nivel === 'filho' ? String(pai) : 'raiz') +
      '_' +
      tipo +
      '_' +
      (empFiltro || 'todas')

    if (!forcar) {
      try {
        const rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chave })
        if (rec) {
          const g = JSON.parse(rec.getString('payload') || '{}')
          if (g && g.ok && (g.grupos || []).length) {
            const idadeMin =
              (Date.now() - new Date(rec.getString('gerado_em') || 0).getTime()) / 60000
            if (idadeMin < 720) {
              g.cache = { hit: true, idade_min: Math.round(idadeMin) }
              return e.json(200, g)
            }
          }
        }
      } catch (_) {}
    }

    const edgeUrl = $secrets.get('PGE_EDGE_URL') || ''
    const edgeSecret = $secrets.get('PGE_PROXY_SECRET') || ''
    if (!edgeUrl || !edgeSecret) {
      return e.json(502, { ok: false, erro: 'Proxy Sankhya não configurado.' })
    }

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
            else if (typeof o1 === 'string' && o1) cc = JSON.parse(o1)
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
          timeout: 178,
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
      if (!anterior) return null
      return Math.round(((atual - anterior) / anterior) * 1000) / 10
    }

    const precisoCusto = tipo === 'cmv'
    const filtroEmp = /^\d+$/.test(empFiltro) ? ' AND CAB.CODEMP = ' + empFiltro + ' ' : ''

    const caseJanela =
      ' CASE WHEN CAB.DTNEG >= ' +
      ini +
      ' AND CAB.DTNEG < ' +
      fim +
      ' THEN 1' +
      '      WHEN CAB.DTNEG >= ' +
      iniAA +
      ' AND CAB.DTNEG < ' +
      fimAA +
      ' THEN 2' +
      '      WHEN CAB.DTNEG >= ' +
      iniMA +
      ' AND CAB.DTNEG < ' +
      fimMA +
      ' THEN 3 END '

    const colunaChave =
      nivel === 'pai' ? 'NVL(GRUPAI.CODGRUPOPROD, -1)' : 'NVL(GRU.CODGRUPOPROD, -1)'
    const colunaNome =
      nivel === 'pai'
        ? "NVL(GRUPAI.DESCRGRUPOPROD, '(sem grupo)')"
        : "NVL(GRU.DESCRGRUPOPROD, '(sem grupo)')"

    // FILTRO DO PAI: subquery em TGFGRU (tabela pequena) e filtro indexado em
    // TGFPRO.CODGRUPOPROD. Filtrar por GRU.CODGRUPAI no LEFT JOIN estourava.
    const filtroPai =
      nivel === 'filho'
        ? pai === -1
          ? ' AND PRO.CODGRUPOPROD IS NULL '
          : ' AND PRO.CODGRUPOPROD IN (SELECT G.CODGRUPOPROD FROM TGFGRU G WHERE G.CODGRUPAI = ' +
            pai +
            ') '
        : ''

    const SQL =
      'SELECT CODGRUPO, DESCRGRUPO, ' +
      '  ROUND(SUM(CASE WHEN JANELA = 1 THEN FAT ELSE 0 END),2) MES, ' +
      '  ROUND(SUM(CASE WHEN JANELA = 2 THEN FAT ELSE 0 END),2) AA, ' +
      '  ROUND(SUM(CASE WHEN JANELA = 3 THEN FAT ELSE 0 END),2) MA, ' +
      '  ROUND(SUM(CASE WHEN JANELA = 1 THEN CUSTO ELSE 0 END),2) CUSTO_MES, ' +
      '  ROUND(SUM(CASE WHEN JANELA = 2 THEN CUSTO ELSE 0 END),2) CUSTO_AA, ' +
      '  ROUND(SUM(CASE WHEN JANELA = 3 THEN CUSTO ELSE 0 END),2) CUSTO_MA, ' +
      '  ROUND(SUM(CASE WHEN JANELA = 1 THEN QTD ELSE 0 END),2) QTD_MES, ' +
      '  ROUND(SUM(CASE WHEN JANELA = 2 THEN QTD ELSE 0 END),2) QTD_AA, ' +
      '  ROUND(SUM(CASE WHEN JANELA = 3 THEN QTD ELSE 0 END),2) QTD_MA, ' +
      '  MAX(CASE WHEN JANELA = 1 THEN CUP ELSE 0 END) CUP_MES, ' +
      '  MAX(CASE WHEN JANELA = 2 THEN CUP ELSE 0 END) CUP_AA, ' +
      '  MAX(CASE WHEN JANELA = 3 THEN CUP ELSE 0 END) CUP_MA ' +
      'FROM ( ' +
      '  SELECT ' +
      colunaChave +
      ' CODGRUPO, ' +
      colunaNome +
      ' DESCRGRUPO, ' +
      caseJanela +
      ' JANELA, ' +
      // Valor conforme o ERP: valor de tabela menos o desconto do item.
      '    SUM(ITE.VLRTOT - NVL(ITE.VLRDESC,0)) FAT, ' +
      (precisoCusto
        ? '    SUM(ITE.QTDNEG * NVL(CFSA_GET_CUSTO_MEDIO_GER(ITE.CODPROD, CAB.DTNEG, CAB.CODEMP, ITE.CONTROLE),0)) CUSTO, '
        : '    0 CUSTO, ') +
      '    SUM(ITE.QTDNEG) QTD, COUNT(DISTINCT CAB.NUNOTA) CUP ' +
      '  FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
      '  LEFT JOIN TGFPRO PRO ON PRO.CODPROD = ITE.CODPROD ' +
      '  LEFT JOIN TGFGRU GRU ON GRU.CODGRUPOPROD = PRO.CODGRUPOPROD ' +
      '  LEFT JOIN TGFGRU GRUPAI ON GRUPAI.CODGRUPOPROD = GRU.CODGRUPAI ' +
      "  WHERE CAB.TIPMOV = 'V' AND CAB.CODTIPOPER IN (1101, 1154, 1156) " +
      '    AND CAB.DTNEG >= ' +
      iniAA +
      '    AND CAB.DTNEG < ' +
      fim +
      filtroPai +
      filtroEmp +
      '  GROUP BY ' +
      colunaChave +
      ', ' +
      colunaNome +
      ', ' +
      caseJanela +
      ' ) WHERE JANELA IS NOT NULL ' +
      'GROUP BY CODGRUPO, DESCRGRUPO ' +
      'ORDER BY MES DESC NULLS LAST'

    const r = rodar(SQL)
    if (r.erro) return e.json(502, { ok: false, erro: 'grupos: ' + r.erro })

    const grupos = []
    let totalMes = 0
    for (const row of r.rows || []) {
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
      totalMes += mesF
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
        // PARTICIPA — calculada aqui, igual à SQL do ERP:
        // VLRTOT do grupo ÷ TOTALGERAL × 100. No filho, o total é o do pai.
        partic_mes: totalMes ? null : null,
      })
    }
    // preenche a participação depois de conhecer o total
    for (const g of grupos) {
      g.partic_mes = totalMes ? round2(((g.faturamento_mes || 0) / totalMes) * 100) : null
    }

    const out = {
      ok: true,
      empresa: 'Casafruti',
      nivel: nivel,
      pai: nivel === 'filho' ? pai : null,
      tipo: tipo,
      periodo: 'Mês ' + mm + '/' + ano,
      comparativos: { aa: 'mesmo mês de ' + (ano - 1), ma: mmMA + '/' + anoMA },
      total: grupos.length,
      total_faturamento: round2(totalMes),
      grupos: grupos,
      fonte: 'TGFCAB + TGFITE · TOPs 1101/1154/1156 · VLRTOT−VLRDESC · CFSA na data',
      cache: { hit: false },
    }

    if (grupos.length) {
      try {
        const col = $app.findCollectionByNameOrId('sankhya_cache')
        let rec = null
        try {
          rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chave })
        } catch (_) {}
        if (rec) {
          rec.set('payload', JSON.stringify(out))
          rec.set('gerado_em', new DateTime().string())
          rec.set('status', 'ok')
          $app.save(rec)
        } else {
          const novo = new Record(col)
          novo.set('chave', chave)
          novo.set('payload', JSON.stringify(out))
          novo.set('gerado_em', new DateTime().string())
          novo.set('status', 'ok')
          $app.save(novo)
        }
      } catch (errC) {
        try {
          console.log('[arvore] cache: ' + String(errC).slice(0, 120))
        } catch (_) {}
      }
    }

    return e.json(200, out)
  },
  $apis.requireAuth(),
)
