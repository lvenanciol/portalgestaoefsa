// ============================================================================
// CASAFRUTI — PRODUTOS DE UM GRUPO
// GET /backend/v1/casafruti/grupo-produtos?ano=2026&mes=11&grupo=10100&tipo=faturamento
//
// ITEM 3 DO DONO (27/11/2026): "Ao clicar 2x em um grupo de produtos exibir
// 'produtos do grupo' com mesmas colunas do grupo."
//
// POR QUE UMA ROTA SEPARADA
// A primeira versão colocava isso como um `?grupo=` no hook de desempenho.
// Mas aquele hook roda TODAS as agregações antes (92 grupos + A.A + M.A, ~111 s)
// e a consulta de produtos vinha depois — somando, passava dos 120 s e a tela
// recebia vazio. Aqui a rota faz SÓ o que o duplo clique precisa: três janelas
// de um mês, uma consulta cada, e devolve.
//
// O join de custo (TGFCUS) só entra quando tipo=cmv; as outras métricas não
// usam custo e não devem pagar por ele.
// ============================================================================

routerAdd(
  'GET',
  '/backend/v1/casafruti/grupo-produtos',
  (e) => {
    const auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória.')

    const q = e.requestInfo().query || {}
    const ano = parseInt(String(q.ano || ''), 10) || new Date().getFullYear()
    const mes = parseInt(String(q.mes || ''), 10) || new Date().getMonth() + 1
    const grupoRaw = String(q.grupo || '').trim()
    const tipo = String(q.tipo || 'faturamento').trim()
    const empFiltro = String(q.empresa || '').trim()

    const gid = parseInt(grupoRaw, 10)
    if (isNaN(gid)) return e.json(400, { ok: false, erro: 'Informe o grupo.' })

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

    // gid = -1 é a linha "(sem grupo)"
    const condGrupo =
      gid === -1 ? ' AND PRO.CODGRUPOPROD IS NULL ' : ' AND PRO.CODGRUPOPROD = ' + gid + ' '
    const filtroEmp = /^\d+$/.test(empFiltro) ? ' AND CAB.CODEMP = ' + empFiltro + ' ' : ''

    // ------------------------------------------------------------------
    // CACHE (item 3 do dono, 27/11/2026): "96 s é lento para uso repetido"
    //
    // A consulta de produtos leva ~96 s porque percorre quatro meses de notas
    // de um grupo inteiro. Como o mês fechado não muda, cada recorte fica
    // gravado por (ano, mês, grupo, tipo) e a segunda abertura é instantânea.
    // ------------------------------------------------------------------
    const chaveProd =
      'casafruti_gp_' + ano + '_' + mes + '_g' + gid + '_' + tipo + '_' + (empFiltro || 'todas')

    const forcarProd = String(q.forcar || '') === '1'
    if (!forcarProd) {
      try {
        const rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chaveProd })
        if (rec) {
          const g = JSON.parse(rec.getString('payload') || '{}')
          if (g && g.ok && (g.produtos || []).length) {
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
          timeout: 120,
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

    // uma consulta por janela: intervalo de UM mês (usa índice de data)
    const sqlJanela = function (iniJ, fimJ) {
      return (
        // ------------------------------------------------------------------
        // SEM RATEIO AQUI (decisão de 27/11/2026)
        //
        // O nível de GRUPO rateia o desconto de nota (VLRNOTA ÷ Σ VLRTOT) e
        // por isso fecha com o card. Neste nível isso foi tentado e a consulta
        // passou de 120 s: o CTE `NOTA` teria de rodar 3 vezes (uma por
        // janela), cada uma agregando TGFITE das notas do período.
        //
        // Trade-off assumido: os PRODUTOS usam `VLRTOT` puro e ficam ~1%
        // acima do subgrupo correspondente. É a diferença entre o valor de
        // tabela dos itens e o que a nota faturou depois do desconto de
        // fechamento. Preferi entregar rápido e cacheado a travar a tela.
        // ------------------------------------------------------------------
        (precisoCusto
          ? 'WITH K AS ( SELECT CODPROD, CODEMP, AVG(CUSMED) CUSMED FROM TGFCUS GROUP BY CODPROD, CODEMP ) '
          : '') +
        'SELECT PRO.CODPROD, PRO.DESCRPROD, ROUND(SUM(ITE.VLRTOT),2) FAT, ' +
        (precisoCusto ? 'ROUND(SUM(ITE.QTDNEG * NVL(K.CUSMED,0)),2) CUSTO, ' : '0 CUSTO, ') +
        'ROUND(SUM(ITE.QTDNEG),2) QTD, COUNT(DISTINCT CAB.NUNOTA) CUP ' +
        'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
        (precisoCusto ? 'LEFT JOIN K ON K.CODPROD = ITE.CODPROD AND K.CODEMP = CAB.CODEMP ' : '') +
        'LEFT JOIN TGFPRO PRO ON PRO.CODPROD = ITE.CODPROD ' +
        "WHERE CAB.TIPMOV = 'V' AND CAB.CODTIPOPER = 1154 " +
        '  AND CAB.DTNEG >= ' +
        iniJ +
        ' AND CAB.DTNEG < ' +
        fimJ +
        condGrupo +
        filtroEmp +
        'GROUP BY PRO.CODPROD, PRO.DESCRPROD'
      )
    }

    const j1 = rodar(sqlJanela(ini, fim))
    if (j1.erro) return e.json(502, { ok: false, erro: 'produtos do mes: ' + j1.erro })
    const j2 = rodar(sqlJanela(iniAA, fimAA))
    const j3 = rodar(sqlJanela(iniMA, fimMA))

    const mapa = {}
    const absorver = function (res, sufixo) {
      if (res.erro || !res.rows) return
      for (const row of res.rows) {
        const cp = String(n(row[0]))
        if (!mapa[cp]) {
          mapa[cp] = {
            codprod: n(row[0]),
            produto: row[1] ? String(row[1]) : '(sem descricao)',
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
        const p = mapa[cp]
        p['fat_' + sufixo] = n(row[2]) || 0
        p['custo_' + sufixo] = n(row[3]) || 0
        p['qtd_' + sufixo] = n(row[4]) || 0
        p['cup_' + sufixo] = n(row[5]) || 0
      }
    }
    absorver(j1, 'mes')
    absorver(j2, 'aa')
    absorver(j3, 'ma')

    const produtos = []
    for (const cp of Object.keys(mapa)) {
      const p = mapa[cp]
      const mesF = p.fat_mes
      const aaF = p.fat_aa
      const maF = p.fat_ma
      const cmvMes = mesF ? (p.custo_mes / mesF) * 100 : null
      const cmvAA = aaF ? (p.custo_aa / aaF) * 100 : null
      const cmvMA = maF ? (p.custo_ma / maF) * 100 : null
      const prMes = p.qtd_mes ? mesF / p.qtd_mes : null
      const prAA = p.qtd_aa ? aaF / p.qtd_aa : null
      const prMA = p.qtd_ma ? maF / p.qtd_ma : null
      const tkMes = p.cup_mes ? mesF / p.cup_mes : null
      const tkAA = p.cup_aa ? aaF / p.cup_aa : null
      const tkMA = p.cup_ma ? maF / p.cup_ma : null
      produtos.push({
        codprod: p.codprod,
        produto: p.produto,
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
        cupons_mes: p.cup_mes,
        cupons_aa: p.cup_aa,
        cupons_ma: p.cup_ma,
        cupons_var_aa: varPct(p.cup_mes, p.cup_aa),
        cupons_var_ma: varPct(p.cup_mes, p.cup_ma),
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
    produtos.sort(function (a, b) {
      return (b.faturamento_mes || 0) - (a.faturamento_mes || 0)
    })

    const outProd = {
      ok: true,
      empresa: 'Casafruti',
      grupo: gid,
      tipo: tipo,
      periodo: 'Mês ' + mm + '/' + ano,
      comparativos: { aa: 'mesmo mês de ' + (ano - 1), ma: mmMA + '/' + anoMA },
      total: produtos.length,
      produtos: produtos,
      cache: { hit: false },
    }

    // só cacheia quando há produto — resultado vazio é sintoma de falha
    if (produtos.length) {
      try {
        const col = $app.findCollectionByNameOrId('sankhya_cache')
        let rec = null
        try {
          rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chaveProd })
        } catch (_) {}
        if (rec) {
          rec.set('payload', JSON.stringify(outProd))
          rec.set('gerado_em', new DateTime().string())
          rec.set('status', 'ok')
          $app.save(rec)
        } else {
          const novo = new Record(col)
          novo.set('chave', chaveProd)
          novo.set('payload', JSON.stringify(outProd))
          novo.set('gerado_em', new DateTime().string())
          novo.set('status', 'ok')
          $app.save(novo)
        }
      } catch (_) {}
    }

    return e.json(200, outProd)
  },
  $apis.requireAuth(),
)

// ============================================================================
// GATILHO MANUAL DO CUSTO CFSA — uma empresa por chamada
// GET /backend/v1/casafruti/cmv-aquecer?ano=2026&mes=11[&empresa=1]
//
// POR QUE AQUI E NÃO EM ARQUIVO PRÓPRIO (28/11/2026)
// Criei antes um `casafruti_cmv_aquecer.js`, o build e o publish passaram, o
// arquivo aparece na árvore do projeto — e a rota devolvia 404 "File not
// found". Não é problema de código: este PocketBase não passou a carregar o
// arquivo novo. Colocar a rota num arquivo que já está registrado resolve.
//
// O CFSA custa ~24 s por empresa, então cada chamada faz UMA. O cron
// `casafruti_cmv_cfsa` faz o mesmo em segundo plano; esta rota existe para
// provar a coleta sem esperar a hora do cron.
// ============================================================================
routerAdd(
  'GET',
  '/backend/v1/casafruti/cmv-aquecer',
  (e) => {
    const auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória.')

    const q = e.requestInfo().query || {}
    const anoAq = parseInt(String(q.ano || ''), 10) || new Date().getFullYear()
    const mesAq = parseInt(String(q.mes || ''), 10) || new Date().getMonth() + 1
    const empQ = String(q.empresa || '').trim()

    const edgeUrl = $secrets.get('PGE_EDGE_URL') || ''
    const edgeSecret = $secrets.get('PGE_PROXY_SECRET') || ''
    if (!edgeUrl || !edgeSecret) return e.json(502, { ok: false, erro: 'Proxy não configurado.' })

    let credAq = null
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
        credAq = {
          base_url: limpo(cc.base_url) || 'https://api.sankhya.com.br',
          x_token: limpo(cc.x_token) || limpo(cc.token),
          user: String(cc.user || '').trim(),
          password: limpo(cc.password),
        }
      }
    } catch (_) {}
    if (!credAq || !credAq.x_token) {
      return e.json(400, { ok: false, erro: 'X-Token da Casafruti não configurado.' })
    }

    const mmA = String(mesAq).padStart(2, '0')
    const proxA = mesAq === 12 ? '01' : String(mesAq + 1).padStart(2, '0')
    const anoFimA = mesAq === 12 ? anoAq + 1 : anoAq
    const iniA = "TO_DATE('01/" + mmA + '/' + anoAq + "','DD/MM/YYYY')"
    const fimA = "TO_DATE('01/" + proxA + '/' + anoFimA + "','DD/MM/YYYY')"

    const rodarAq = function (sql) {
      try {
        const res = $http.send({
          url: edgeUrl,
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': edgeSecret },
          body: JSON.stringify({
            op: 'dbExplorer',
            empresa: 'casafruti',
            credenciais: credAq,
            payload: {
              requestBody: { serviceName: 'DbExplorerSP.executeQuery', requestBody: { sql: sql } },
            },
          }),
          timeout: 175,
        })
        if (res.statusCode !== 200) return { erro: 'HTTP ' + res.statusCode }
        const d = res.json || {}
        const rb = (d.data && d.data.responseBody) || {}
        if (rb.rows === undefined) return { erro: 'sem rows' }
        return { rows: rb.rows || [] }
      } catch (err) {
        return { erro: String(err).slice(0, 120) }
      }
    }

    let alvo = null
    if (/^\d+$/.test(empQ)) {
      alvo = { codemp: parseInt(empQ, 10), nome: 'empresa ' + empQ }
    } else {
      const rEmp = rodarAq('SELECT CODEMP, RAZAOABREV FROM SANKHYA.TSIEMP ORDER BY CODEMP')
      for (const row of rEmp.rows || []) {
        const ce = Number(row[0])
        const nome = String(row[1] || '')
        const up = nome.toUpperCase().trim()
        if (up === 'ADM' || up.indexOf('ADM ') === 0 || up.indexOf('ADMINISTRAT') === 0) continue
        const ch = 'casafruti_cmv_' + anoAq + '_' + mesAq + '_' + ce
        let existe = false
        try {
          const rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: ch })
          const idadeMin =
            (Date.now() - new Date(rec.getString('gerado_em') || 0).getTime()) / 60000
          existe = idadeMin < 720
        } catch (_) {}
        if (!existe) {
          alvo = { codemp: ce, nome: nome }
          break
        }
      }
    }

    if (!alvo) {
      return e.json(200, { ok: true, mensagem: 'Todos os custos do período já estão em cache.' })
    }

    const sqlAq =
      'SELECT ROUND(SUM(ITE.QTDNEG * NVL(CFSA_GET_CUSTO_MEDIO_GER(ITE.CODPROD, CAB.DTNEG, CAB.CODEMP, ITE.CONTROLE),0)),2) CUSTO ' +
      'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
      "WHERE CAB.TIPMOV = 'V' AND CAB.DTNEG >= " +
      iniA +
      ' AND CAB.DTNEG < ' +
      fimA +
      '  AND CAB.CODEMP = ' +
      alvo.codemp +
      '  AND ( CAB.CODTIPOPER IN (1101, 1154, 1156) ' +
      '        OR ( CAB.CODTIPOPER IN (1150, 1557, 1109) ' +
      '             AND NOT EXISTS (SELECT 1 FROM TGFCAB X WHERE X.CODEMP = CAB.CODEMP ' +
      "                               AND X.TIPMOV = 'V' AND X.CODTIPOPER IN (1101, 1154, 1156) " +
      '                               AND X.DTNEG >= ' +
      iniA +
      '                               AND X.DTNEG < ' +
      fimA +
      ' ) ) )'

    const rAq = rodarAq(sqlAq)
    if (rAq.erro || !rAq.rows || !rAq.rows.length) {
      return e.json(502, {
        ok: false,
        erro: 'cfsa: ' + (rAq.erro || 'sem linha'),
        empresa: alvo.nome,
      })
    }

    const custoAq = Number(rAq.rows[0][0]) || 0
    const chaveAq = 'casafruti_cmv_' + anoAq + '_' + mesAq + '_' + alvo.codemp
    try {
      const col = $app.findCollectionByNameOrId('sankhya_cache')
      let rec = null
      try {
        rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chaveAq })
      } catch (_) {}
      const payloadAq = JSON.stringify({
        ok: true,
        codemp: alvo.codemp,
        empresa: alvo.nome,
        ano: anoAq,
        mes: mesAq,
        custo: custoAq,
        fonte: 'CFSA_GET_CUSTO_MEDIO_GER na data do movimento',
      })
      if (rec) {
        rec.set('payload', payloadAq)
        rec.set('gerado_em', new DateTime().string())
        rec.set('status', 'ok')
        $app.save(rec)
      } else {
        const novo = new Record(col)
        novo.set('chave', chaveAq)
        novo.set('payload', payloadAq)
        novo.set('gerado_em', new DateTime().string())
        novo.set('status', 'ok')
        $app.save(novo)
      }
    } catch (errC) {
      return e.json(500, { ok: false, erro: 'cache: ' + String(errC).slice(0, 120) })
    }

    return e.json(200, { ok: true, chave: chaveAq, empresa: alvo.nome, custo: custoAq })
  },
  $apis.requireAuth(),
)
