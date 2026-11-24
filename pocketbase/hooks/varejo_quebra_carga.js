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
// 24/11/2026 — UNIVERSO DE PRODUTOS: UNIÃO DE TODAS AS FONTES
//
// O relatório do Sankhya monta o produto-matéria a partir de um UNION ALL de
// SEIS blocos: VENDAS, PEDIDO, RECEBIDO, ESTOQUE INICIAL, ESTOQUE FINAL e
// CONSUMO. Um produto entra na lista se aparecer em QUALQUER um deles.
//
// A carga antiga unia apenas EI + EF. Consequência medida (loja 9747, out/26):
// o produto 463 (ALHO EXTRAFRUTI EMB 500GR) teve recebido 20 e venda 20, mas
// não estava em nenhum inventário — ficava FORA da tabela e o app perdia
// R$ 78,00 de quebra que o ERP mostra.
//
// Agora a união inclui EI, EF, RECEBIDO e VENDAS.
// ============================================================================
//
// O que é gravado (consolidadas no produto-matéria):
//   qei, qef, qrecebido, qvenda, qconsumo, vlr_venda, custo_unit
//
// Na leitura: QTDQUEBRA = (qei + qrecebido − qef) − qvenda − qconsumo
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
  // ==================================================================
  // FATOR — REGRA EXATA DO ERP (24/11/2026)
  //
  // A procedure oficial escreve:
  //   CASE WHEN pro.AD_FATORCODPRODGRUP IS NOT NULL
  //          AND PRO.AD_CODGRUPOABC IS NOT NULL
  //        THEN SUM(QTDNEG * pro.AD_FATORCODPRODGRUP)
  //        ELSE SUM(QTDNEG) END
  //
  // Ou seja: o fator SÓ vale quando `AD_CODGRUPOABC` está preenchido. Eu
  // aplicava `NVL(AD_FATORCODPRODGRUP,1)` sempre.
  //
  // MEDIDO (loja 66, matéria 159 TOMATE HOLANDES): o produto 6218
  // (TOMATE HOLANDES 320G) tem AD_FATORCODPRODGRUP = 0,32 e
  // AD_CODGRUPOABC = NULL. O ERP soma a quantidade CRUA; eu multiplicava por
  // 0,32 e recebia 702,4 kg contra os 1.872 kg do relatório.
  // ==================================================================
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
  // GROUP BY de expressão CASE (medido: FULL OUTER JOIN e UNION dão 0 linhas).
  const subInv = function (filtroData, filtroLoja) {
    return (
      'SELECT ' +
      mapa('P') +
      ' CODPROD, ' +
      ' ROUND(SUM(K.QTD*' +
      fator('P') +
      '),3) Q ' +
      ' FROM (SELECT IIN.CODPROD, CBIN.CODINV, MAX(NVL(IIN.QTD,0)) QTD ' +
      // ==============================================================
      // DEDUPLICAÇÃO DO ITEM DE INVENTÁRIO (24/11/2026)
      //
      // O AD_ITEINVENTARIO pode ter VÁRIAS linhas para o MESMO produto no
      // MESMO inventário (uma com quantidade e as outras com QTD null).
      // MEDIDO na loja 66, produto 152 (PITAYA): 4 linhas — 20, null,
      // null, 20 — e o SUM ingênuo dava EF=40 contra os 20 do relatório.
      //
      // O ERP agrega por produto/inventário. Aqui o MAX(NVL(QTD,0)) faz o
      // mesmo papel: pega a linha com quantidade e ignora as nulas.
      // ==============================================================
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

    // agora a consulta devolve só [0]=CODPROD e [1]=QTD (o custo vem do CUSTOEI)
    const mapaEI = {}
    for (const r of rEI.rows || []) mapaEI[String(Number(r[0]))] = { q: n(r[1]), c: 0 }
    const mapaEF = {}
    for (const r of rEF.rows || []) mapaEF[String(Number(r[0]))] = { q: n(r[1]), c: 0 }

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
    let custoTotalGeral = 0
    for (const r of rRec.rows || []) {
      const kC = String(Number(r[0]))
      const qC = n(r[1])
      const cC = n(r[2])
      recMap[kC] = qC
      // custo NEGATIVO também é válido: o ERP publica CUSTOUNIT -37,80 para
      // o item 17 (ALHO ROXAO DESIDRATADO) na loja 9747. Descartar o negativo
      // fazia a linha cair na média da loja e divergir.
      if (cC !== 0) custoTotalMat[kC] = cC
      custoTotalGeral += cC
    }

    // venda (AD_VENDASPLV) consolidada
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
    // `vdOficial` guarda o que veio da AD_VENDASPLV (a base do ERP) para
    // distinguir "produto sem venda" de "produto que o ERP nem lista".
    const vdOficial = {}
    for (const r of rVd.rows || []) {
      const kOf = String(Number(r[0]))
      vdMap[kOf] = { q: n(r[1]), v: n(r[2]) }
      vdOficial[kOf] = true
    }

    // ==================================================================
    // VENDAS: exclusivamente AD_VENDASPLV, como na procedure do ERP.
    //
    // MEDIDO (loja 9747, out/26): o Excel do Sankhya mostra Venda Realizada
    // 0,00 para MELAO MATISSE (9272), MAMAO FORMOSA (9176), MANGUITA (236),
    // BERINJELA (5625) e AGRIAO HIDRO (7727), embora essas vendas EXISTAM na
    // TGFITE — essas matérias não estão na AD_VENDASPLV.
    // O complemento pela TGFITE (antigo item 7e4) criava venda onde o ERP vê
    // zero, tornava a quebra negativa e levava o total a R$ 3 mil abaixo.
    // ==================================================================
    // ==================================================================
    // CUIDADO — este complemento NÃO pode reintroduzir venda que o ERP zerou.
    //
    // MEDIDO (loja 9747, out/26): o Excel do Sankhya mostra Venda Realizada
    // 0,00 para MELAO MATISSE (9272), MAMAO FORMOSA (9176), MANGUITA (236),
    // BERINJELA (5625) e AGRIAO HIDRO (7727) — mas essas vendas EXISTEM na
    // TGFITE. Se eu completar, a quebra desses itens vira negativa e o total
    // cai R$ 3 mil abaixo do ERP.
    //
    // O complemento existe para o caso do item 7e4 original: produto que a
    // AD_VENDASPLV simplesmente não lista e que ficaria com venda 0 sem
    // motivo. A distinção é a presença do produto na AD_VENDASPLV: se ele
    // aparece lá (mesmo com soma 0), a venda 0 é decisão do ERP e eu
    // RESPEITO; se não aparece, completo.
    // ==================================================================

    // ------------------------------------------------------------------
    // UNIVERSO: UNIÃO de EI + EF + RECEBIDO + VENDAS (como o ERP faz).
    // Sem isso, produto que teve movimento mas nenhum inventário (caso do
    // 463 na loja 9747) ficava fora da tabela.
    // ------------------------------------------------------------------
    const kUniao = Array.from(
      new Set(
        Object.keys(mapaEI)
          .concat(Object.keys(mapaEF))
          .concat(Object.keys(recMap))
          .concat(Object.keys(vdMap)),
      ),
    ).filter((k) => k && k !== '0' && k !== 'NaN')

    if (!kUniao.length) {
      falhas.push({ loja: cp, erro: 'sem movimento EI/EF/recebido/venda no periodo' })
      continue
    }

    // descrição do produto-matéria (item 7e0.1) — o campo é DESCRPROD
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
      const ei = mapaEI[k] || { q: 0, c: 0 }
      const ef = mapaEF[k] || { q: 0, c: 0 }
      linhas.push([Number(k), ei.q, ef.q, ef.c || ei.c])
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
        const cE = n(r[1])
        if (cE > 0) custoEiMat[kE] = cE
      }
    } catch (_eEi) {
      /* sem CUSTOEI */
    }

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
    // CUSTO UNITÁRIO OFICIAL — espelha o relatório do Sankhya:
    //   QTDCMV      = EI + RECEBIDO − EF            (SEM consumo — opção B)
    //   CUSTO_TOTAL = CUSTO_das_notas + CUSTOEI
    //   CUSTOUNIT   = ROUND(CUSTO_TOTAL / QTDCMV, 2)
    //
    // Quando o CUSTO_TOTAL é zero (item sem nota de venda nem estoque
    // inicial), o ERP ainda publica um CUSTOUNIT (ex.: AECHEMEA com 14,50 e
    // quebra negativa). A reserva vem do custo do inventário dentro do mês.
    // ==================================================================
    const custoMap = {}
    let qtdCmvGeral = 0
    const custoInvMes = {}
    for (const r of rEF.rows || []) {
      const kI = String(Number(r[0]))
      if (n(r[2]) > 0) custoInvMes[kI] = n(r[2])
    }
    for (const r of linhas) {
      const kD = String(Number(r[0]))
      const qtdCmv = n(r[1]) + (recMap[kD] || 0) - n(r[2])
      qtdCmvGeral += qtdCmv
      const cTot = (custoTotalMat[kD] || 0) + (custoEiMat[kD] || 0)
      custoTotalMat[kD] = cTot
      // O ERP faz ROUND(CUSTO_TOTAL / DECODE(QTDCMV,0,1,QTDCMV), 2) SEM exigir
      // que os dois sejam positivos. Medido na loja 9747:
      //   · item 3775 (AECHEMEA): CUSTO 0 e QTDCMV -5 → CUSTOUNIT 0,00
      //     (meu fallback dava 14,50 e criava -174,00 de quebra inexistente)
      //   · item 17 (ALHO DESIDRAT.): CUSTO negativo → CUSTOUNIT -37,80
      //     (o ERP publica custo negativo; ignorar isso zerava a linha)
      // Por isso a condição é "diferente de zero", não "maior que zero".
      if (cTot !== 0 && qtdCmv !== 0) {
        custoMap[kD] = Math.round((cTot / qtdCmv) * 100) / 100
      } else if (cTot === 0) {
        custoMap[kD] = 0
      } else if (custoInvMes[kD] > 0) {
        custoMap[kD] = Math.round(custoInvMes[kD] * 100) / 100
      } else if (n(r[3]) > 0) {
        custoMap[kD] = Math.round(n(r[3]) * 100) / 100
      }
    }
    const custoMedioLoja =
      qtdCmvGeral > 0 ? Math.round((custoTotalGeral / qtdCmvGeral) * 100) / 100 : 0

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
      // O ERP publica CUSTOUNIT 0,00 para item sem custo de nota e sem
      // estoque inicial (ex.: AECHEMEA 3775, MELAO DINO 9238). O teste
      // "> 0" descartava esse zero e caía na média da loja (R$ 4,12),
      // criando quebra negativa de R$ 1 mil que o relatório não tem.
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
