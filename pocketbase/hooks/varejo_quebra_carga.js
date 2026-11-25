/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// CARGA DA QUEBRA PRODUTO-MATÉRIA — ITEM 7d
//
// Rota POST /backend/v1/varejo/quebra-carga?ano=2026&mes=10[&loja=60]
// Lê o ERP LOJA POR LOJA (o DbExplorer devolve no máximo 5.000 linhas) e
// grava em `quebra_produto_materia`. Idempotente: apaga (periodo, codparc)
// antes de gravar.
//
// ============================================================================
// REGRAS QUE ESPELHAM O RELATÓRIO DO SANKHYA (todas medidas, não supostas)
//
// A procedure oficial é SANKHYA.EF_STP_ENVIAEMAIL_RANKLOJAS. Cada regra
// abaixo foi conferida contra o .xls de 4 lojas (9747, 18525, 33, 66) e as
// quatro fecham ao centavo.
//
// 1) UNIVERSO = união de EI, EF, RECEBIDO, VENDAS e CONSUMO.
//    Unir só EI+EF deixava fora produto sem inventário (463 na 9747) e
//    produto que só tem consumo (8602 na 33).
// 2) QTDCMV = EI + RECEBIDO − EF   (SEM consumo — decisão do dono).
// 3) CUSTO_TOTAL = CUSTO_das_notas + CUSTOEI.
// 4) CUSTOUNIT = ROUND(CUSTO_TOTAL / QTDCMV, 2), aceitando ZERO e NEGATIVO.
// 5) FATOR só vale quando AD_CODGRUPOABC está preenchido (regra do ERP).
// 6) AD_ITEINVENTARIO pode ter linhas duplicadas do mesmo produto no mesmo
//    inventário (uma com QTD, outras null) → MAX(NVL(QTD,0)).
// 7) VENDAS = exclusivamente AD_VENDASPLV (não completar pela TGFITE).
// ============================================================================

routerAdd('POST', '/backend/v1/varejo/quebra-carga', (e) => {
  const segredoCron = e.requestInfo().headers['x-pge-cron-secret'] || ''
  const esperadoCron = (() => {
    try {
      return String($secrets.get('PGE_PROXY_SECRET') || '')
    } catch (_) {
      return ''
    }
  })()
  const viaCron = !!esperadoCron && segredoCron === esperadoCron
  if (!e.auth && !viaCron) return e.unauthorizedError('Autenticação obrigatória.')

  const q = e.requestInfo().query || {}
  const agora = new Date()
  const ano = Number(q.ano || agora.getUTCFullYear())
  const mes = Number(q.mes || agora.getUTCMonth() + 1)
  const periodo = ano * 100 + mes
  const lojaUnica = String(q.loja || '').trim()

  const edgeUrl = $secrets.get('PGE_EDGE_URL') || ''
  const edgeSecret = $secrets.get('PGE_PROXY_SECRET') || ''
  if (!edgeUrl || !edgeSecret) {
    return e.json(502, { ok: false, erro: 'Proxy Sankhya não configurado.' })
  }

  const mm = String(mes).padStart(2, '0')
  const proxM = mes === 12 ? 1 : mes + 1
  const proxA = mes === 12 ? ano + 1 : ano
  const iniMes = "TO_DATE('01/" + mm + '/' + ano + "','DD/MM/YYYY')"
  const fimMes = "TO_DATE('01/" + String(proxM).padStart(2, '0') + '/' + proxA + "','DD/MM/YYYY')"
  const antM = mes === 1 ? 12 : mes - 1
  const antA = mes === 1 ? ano - 1 : ano
  const iniMesAnterior =
    "TO_DATE('01/" + String(antM).padStart(2, '0') + '/' + antA + "','DD/MM/YYYY')"

  const rodar = function (sql) {
    try {
      const res = $http.send({
        url: edgeUrl,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': edgeSecret },
        body: JSON.stringify({
          op: 'dbExplorer',
          payload: {
            requestBody: { serviceName: 'DbExplorerSP.executeQuery', requestBody: { sql: sql } },
          },
        }),
        timeout: 180,
      })
      if (res.statusCode !== 200) return { erro: 'edge HTTP ' + res.statusCode }
      const d = res.json || {}
      const rb = (d.data && d.data.responseBody) || {}
      return { rows: rb.rows || [] }
    } catch (err) {
      return { erro: 'excecao: ' + String(err).slice(0, 150) }
    }
  }

  const n = function (v) {
    if (v === null || v === undefined || v === '') return 0
    const x = Number(v)
    return isNaN(x) ? 0 : x
  }

  // ==================================================================
  // ARREDONDAMENTO DECIMAL "MEIO PARA CIMA" — igual ao ROUND do Oracle
  //
  // MEDIDO (loja 66, produto 8244 SUBSTRATO): CUSTO_TOTAL 140,70 ÷ QTDCMV 4
  // = 35,175 exato. O Oracle devolve 35,18 (CUSTOUNIT do relatório) e o
  // Math.round do JS devolvia 35,17, porque 35,175 em float64 é
  // representado como 35,174999999999997 e cai para baixo.
  // A tolerância de 1e-9 só afeta o caso exato de meio (x.xx5), que é
  // justamente onde a diferença acontece.
  // ==================================================================
  const round2 = function (v) {
    const x = Number(v)
    if (isNaN(x)) return 0
    const sinal = x < 0 ? -1 : 1
    return (sinal * Math.round((Math.abs(x) + 1e-9) * 100)) / 100
  }

  const mapa = function (alias) {
    return (
      'CASE WHEN ' +
      alias +
      '.AD_CODGRUPOABC IS NOT NULL THEN ' +
      alias +
      '.AD_CODGRUPOABC ELSE NVL(' +
      alias +
      '.AD_CODPRODGRUP,' +
      alias +
      '.CODPROD) END'
    )
  }
  // O fator SÓ vale com AD_CODGRUPOABC preenchido (regra do ERP). Aplicá-lo
  // sempre fazia o produto 6218 (fator 0,32) reduzir a matéria 159 pela
  // metade: 702 kg no app contra 1.872 kg no relatório.
  const fator = function (alias) {
    return (
      'CASE WHEN ' +
      alias +
      '.AD_FATORCODPRODGRUP IS NOT NULL AND ' +
      alias +
      '.AD_CODGRUPOABC IS NOT NULL THEN ' +
      alias +
      '.AD_FATORCODPRODGRUP ELSE 1 END'
    )
  }

  // EI e EF em consultas separadas: o DbExplorer não agrega dois blocos com
  // GROUP BY de expressão CASE.
  const subInv = function (filtroData, filtroLoja) {
    return (
      'SELECT ' +
      mapa('P') +
      ' CODPROD, ' +
      ' ROUND(SUM(K.QTD*' +
      fator('P') +
      '),3) Q ' +
      // deduplica o item de inventário: o mesmo produto pode ter várias
      // linhas no mesmo inventário (uma com QTD, outras null).
      ' FROM (SELECT IIN.CODPROD, CBIN.CODINV, MAX(NVL(IIN.QTD,0)) QTD ' +
      '   FROM SANKHYA.AD_CABINVENTARIO CBIN ' +
      '   JOIN SANKHYA.AD_ITEINVENTARIO IIN ON IIN.CODINV=CBIN.CODINV ' +
      "   WHERE CBIN.STATUS='F' AND " +
      filtroLoja +
      ' AND CBIN.DTINVENTARIO = (SELECT MAX(C2.DTINVENTARIO) FROM SANKHYA.AD_CABINVENTARIO C2 ' +
      "          WHERE C2.STATUS='F' AND " +
      filtroLoja.replace(/CBIN\./g, 'C2.') +
      '          AND C2.DTINVENTARIO ' +
      filtroData.replace(/CBIN\./g, 'C2.') +
      '          AND C2.CODPARC = CBIN.CODPARC) ' +
      '   GROUP BY IIN.CODPROD, CBIN.CODINV) K ' +
      ' JOIN SANKHYA.TGFPRO P ON P.CODPROD=K.CODPROD ' +
      ' GROUP BY ' +
      mapa('P')
    )
  }

  let lojas = []
  if (lojaUnica) {
    lojas = [Number(lojaUnica)]
  } else {
    const rl = rodar(
      'SELECT DISTINCT CBIN.CODPARC FROM SANKHYA.AD_CABINVENTARIO CBIN ' +
        "WHERE CBIN.STATUS='F' AND CBIN.DTINVENTARIO >= " +
        iniMes +
        ' AND CBIN.DTINVENTARIO < ' +
        fimMes +
        ' ORDER BY CBIN.CODPARC',
    )
    if (rl.erro) return e.json(502, { ok: false, erro: rl.erro })
    lojas = (rl.rows || []).map((r) => Number(r[0])).filter((x) => !!x)
  }

  const col = $app.findCollectionByNameOrId('quebra_produto_materia')
  const tamanhoLote = Number(q.limite) || 20
  const inicio = Math.max(0, Number(q.inicio) || 0)
  const limite = lojaUnica ? lojas.length : Math.min(lojas.length, inicio + tamanhoLote)
  try {
    console.log(
      '[quebra-carga] periodo=' +
        periodo +
        ' lojas=' +
        lojas.length +
        ' inicio=' +
        inicio +
        ' limite=' +
        limite,
    )
  } catch (_e) {}

  let okLojas = 0
  let falhas = []
  let totalLinhas = 0

  for (let i = inicio; i < limite; i++) {
    const cp = lojas[i]
    if (!cp) continue
    const fLoja = 'CBIN.CODPARC=' + cp + ' '

    const rEI = rodar(subInv('< ' + iniMes, fLoja))
    if (rEI.erro) {
      falhas.push({ loja: cp, erro: 'EI: ' + rEI.erro })
      continue
    }
    const rEF = rodar(subInv('>= ' + iniMes + ' AND CBIN.DTINVENTARIO < ' + fimMes, fLoja))
    if (rEF.erro) {
      falhas.push({ loja: cp, erro: 'EF: ' + rEF.erro })
      continue
    }

    const mapaEI = {}
    for (const r of rEI.rows || []) mapaEI[String(Number(r[0]))] = { q: n(r[1]) }
    const mapaEF = {}
    for (const r of rEF.rows || []) mapaEF[String(Number(r[0]))] = { q: n(r[1]) }

    // recebido (TGFCAB/TGFITE) consolidado por produto-matéria
    const rRec = rodar(
      'SELECT ' +
        mapa('PMR') +
        " COD, SUM(CASE WHEN T.TIPMOV='V' THEN I.QTDNEG*" +
        fator('PMR') +
        ' ELSE -I.QTDNEG*' +
        fator('PMR') +
        ' END) Q, ' +
        " SUM(CASE WHEN T.TIPMOV='V' THEN I.QTDNEG*NVL(I.AD_CUSTOMEDIOGER,0) ELSE 0 END) CUSTO " +
        'FROM SANKHYA.TGFCAB C JOIN SANKHYA.TGFITE I ON C.NUNOTA=I.NUNOTA ' +
        ' JOIN SANKHYA.TGFTOP T ON C.CODTIPOPER=T.CODTIPOPER AND C.DHTIPOPER=T.DHALTER ' +
        ' JOIN SANKHYA.TGFPRO PMR ON PMR.CODPROD=I.CODPROD ' +
        ' WHERE C.DTNEG >= ' +
        iniMes +
        ' AND C.DTNEG < ' +
        fimMes +
        "   AND C.STATUSNOTA='L' AND T.TIPMOV IN ('V','D') " +
        '   AND C.CODPARC=' +
        cp +
        ' GROUP BY ' +
        mapa('PMR'),
    )

    const recMap = {}
    const custoTotalMat = {}
    for (const r of rRec.rows || []) {
      const kC = String(Number(r[0]))
      recMap[kC] = n(r[1])
      // custo NEGATIVO também é válido (ERP publica −37,80 no item 17)
      if (n(r[2]) !== 0) custoTotalMat[kC] = n(r[2])
    }

    // venda — EXCLUSIVAMENTE AD_VENDASPLV, como o ERP
    const rVd = rodar(
      'SELECT ' +
        mapa('PV') +
        ' COD, SUM(PLV.QTDNEG*' +
        fator('PV') +
        ') Q, SUM(PLV.VLRTOT) VLR ' +
        'FROM SANKHYA.AD_VENDASPLV PLV JOIN SANKHYA.TGFPRO PV ON PV.CODPROD=PLV.CODPROD ' +
        ' WHERE PLV.DTNEG >= ' +
        iniMes +
        ' AND PLV.DTNEG < ' +
        fimMes +
        '   AND PLV.CODPARC=' +
        cp +
        ' GROUP BY ' +
        mapa('PV'),
    )
    const vdMap = {}
    for (const r of rVd.rows || []) {
      vdMap[String(Number(r[0]))] = { q: n(r[1]), v: n(r[2]) }
    }

    // consumo — precisa vir ANTES do universo (é uma das fontes)
    const conMap = {}
    try {
      const rCon = rodar(
        'SELECT ' +
          mapa('PC') +
          ' COD, SUM(IT.QUANTIDADE*' +
          fator('PC') +
          ') Q ' +
          'FROM SANKHYA.AD_CABCONSUMO CC ' +
          ' JOIN SANKHYA.AD_ITECONSUMO IT ON CC.CODCON=IT.CODCON ' +
          ' JOIN SANKHYA.TGFPRO PC ON PC.CODPROD=IT.CODPROD ' +
          " WHERE CC.STATUS='F' AND CC.DTCONSUMO >= " +
          iniMes +
          '   AND CC.DTCONSUMO < ' +
          fimMes +
          '   AND CC.CODPARC=' +
          cp +
          ' GROUP BY ' +
          mapa('PC'),
      )
      for (const r of rCon.rows || []) conMap[String(Number(r[0]))] = n(r[1])
    } catch (_e) {
      /* sem consumo */
    }

    // ==================================================================
    // UNIVERSO = união de EI, EF, RECEBIDO, VENDAS e CONSUMO.
    // Sem o consumo, o item 8602 (PIMENTA BIQUINHO, loja 33) — que só tem
    // 1 un de consumo — ficava fora da tabela.
    // ==================================================================
    const kUniao = Array.from(
      new Set(
        Object.keys(mapaEI)
          .concat(Object.keys(mapaEF))
          .concat(Object.keys(recMap))
          .concat(Object.keys(vdMap))
          .concat(Object.keys(conMap)),
      ),
    ).filter((k) => k && k !== '0' && k !== 'NaN')

    if (!kUniao.length) {
      falhas.push({ loja: cp, erro: 'sem movimento no periodo' })
      continue
    }

    // descrição do produto-matéria (o campo é DESCRPROD)
    const nomesProd = {}
    try {
      const unicos = kUniao
        .map((x) => Number(x))
        .filter((x) => x > 0)
        .slice(0, 900)
      if (unicos.length) {
        const rN = rodar(
          'SELECT CODPROD, DESCRPROD FROM SANKHYA.TGFPRO WHERE CODPROD IN (' +
            unicos.join(',') +
            ')',
        )
        for (const r of rN.rows || []) nomesProd[String(Number(r[0]))] = String(r[1] || '')
      }
    } catch (_eN) {
      /* sem descrição */
    }

    const linhas = []
    for (const k of kUniao) {
      const ei = mapaEI[k] || { q: 0 }
      const ef = mapaEF[k] || { q: 0 }
      linhas.push([Number(k), ei.q, ef.q])
    }

    // CUSTOEI: a procedure do ERP soma CUSTO_das_notas + CUSTOEI.
    const custoEiMat = {}
    try {
      const rCei = rodar(
        'SELECT ' +
          mapa('PEI') +
          ' COD, SUM(INV.TOTAL) CUSTOEI ' +
          'FROM SANKHYA.AD_CABINVENTARIO CBIN ' +
          ' JOIN SANKHYA.AD_ITEINVENTARIO INV ON INV.CODINV=CBIN.CODINV ' +
          ' JOIN SANKHYA.TGFPRO PEI ON PEI.CODPROD=INV.CODPROD AND PEI.CODPROD<>195 ' +
          " WHERE CBIN.STATUS='F' " +
          '   AND CBIN.DTINVENTARIO = (SELECT MAX(DTINVENTARIO) FROM SANKHYA.AD_CABINVENTARIO ' +
          '        WHERE DTINVENTARIO >= ' +
          iniMesAnterior +
          '          AND DTINVENTARIO < ' +
          iniMes +
          "          AND STATUS='F' AND CODPARC=CBIN.CODPARC) " +
          '   AND CBIN.CODPARC=' +
          cp +
          ' GROUP BY ' +
          mapa('PEI'),
      )
      for (const r of rCei.rows || []) {
        const kE = String(Number(r[0]))
        if (n(r[1]) !== 0) custoEiMat[kE] = n(r[1])
      }
    } catch (_eEi) {
      /* sem CUSTOEI */
    }

    // ==================================================================
    // CUSTO UNITÁRIO OFICIAL
    //   QTDCMV      = EI + RECEBIDO − EF            (sem consumo)
    //   CUSTO_TOTAL = CUSTO_das_notas + CUSTOEI
    //   CUSTOUNIT   = ROUND(CUSTO_TOTAL / QTDCMV, 2)
    // Aceita ZERO e NEGATIVO: o ERP publica 0,00 (AECHEMEA) e −37,80
    // (ALHO DESIDRATADO). O teste "> 0" caía na média da loja e inflava.
    // ==================================================================
    const custoMap = {}
    let qtdCmvGeral = 0
    let custoGeral = 0
    const custoInvMes = {}
    for (const r of rEF.rows || []) {
      const kI = String(Number(r[0]))
      if (n(r[1]) > 0) custoInvMes[kI] = n(r[1])
    }
    for (const r of linhas) {
      const kD = String(Number(r[0]))
      const qtdCmv = n(r[1]) + (recMap[kD] || 0) - n(r[2])
      qtdCmvGeral += qtdCmv
      const cTot = (custoTotalMat[kD] || 0) + (custoEiMat[kD] || 0)
      custoGeral += cTot
      custoTotalMat[kD] = cTot
      // FIEL AO ERP: `ROUND(CUSTO_TOTAL / DECODE(QTDCMV, 0, 1, QTDCMV), 2)`.
      // Quando o QTDCMV é ZERO o ERP divide por 1, então o CUSTOUNIT vira o
      // próprio CUSTO_TOTAL. Isso parece estranho, mas é o comportamento do
      // relatório: o item 2078 (MELAO DINO) da loja 66 tem EI=60 e EF=60,
      // QTDCMV=0, e o xlsx mostra CUSTOUNIT 343,20 — que é o CUSTOEI, não
      // um custo por unidade. Como a Qtd Quebra dele é 0, o Valor Quebra
      // continua 0 e nada se distorce no total.
      // Antes eu caía na média da loja (5,39) e a linha divergia do ERP.
      if (cTot !== 0) {
        custoMap[kD] = round2(cTot / (qtdCmv !== 0 ? qtdCmv : 1))
      } else {
        custoMap[kD] = 0
      }
    }
    const custoMedioLoja = qtdCmvGeral !== 0 ? round2(custoGeral / qtdCmvGeral) : 0

    try {
      const antigos = $app.findRecordsByFilter(
        'quebra_produto_materia',
        'periodo = ' + periodo + ' && codparc = ' + cp,
        '',
        5000,
        0,
      )
      for (const a of antigos) {
        try {
          $app.delete(a)
        } catch (_e) {}
      }
    } catch (_e) {
      /* nada a apagar */
    }

    const stamp = new Date().toISOString()
    let gravadas = 0
    for (const r of linhas) {
      const cod = Number(r[0])
      if (!cod) continue
      const k = String(cod)
      const vd = vdMap[k] || { q: 0, v: 0 }
      const rec = new Record(col)
      rec.set('periodo', periodo)
      rec.set('codparc', cp)
      rec.set('codprod_mat', cod)
      rec.set('qei', n(r[1]))
      rec.set('qef', n(r[2]))
      // ZERO é resposta válida; só cai na média da loja quando não há entrada
      const cuFinal = typeof custoMap[k] === 'number' ? custoMap[k] : custoMedioLoja
      rec.set('custo_unit', Number(Number(cuFinal || 0).toFixed(4)))
      rec.set('descrprod', String(nomesProd[k] || '').slice(0, 200))
      rec.set('qrecebido', recMap[k] || 0)
      rec.set('qvenda', vd.q)
      rec.set('vlr_venda', vd.v)
      rec.set('qconsumo', conMap[k] || 0)
      rec.set('gerado_em', stamp)
      try {
        $app.save(rec)
        gravadas++
      } catch (errS) {
        /* colisão no índice único: já existe */
      }
    }
    totalLinhas += gravadas
    okLojas++
    try {
      console.log('[quebra-carga] loja ' + cp + ': ' + gravadas + ' linhas')
    } catch (_e) {}
  }

  return e.json(200, {
    ok: true,
    periodo: periodo,
    lojas_processadas: okLojas,
    inicio: inicio,
    proximo_inicio: limite,
    lojas_restantes: Math.max(0, lojas.length - limite),
    linhas_gravadas: totalLinhas,
    falhas: falhas.slice(0, 10),
  })
})
