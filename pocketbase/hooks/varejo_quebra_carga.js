/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// CARGA DA QUEBRA PRODUTO-MATÉRIA (23/11/2026) — ITEM 7d
//
// COMO FUNCIONA
// -------------
// Rota POST /backend/v1/varejo/quebra-carga?ano=2026&mes=10[&loja=60][&forcar=1]
//
// Lê o ERP LOJA POR LOJA e grava em `quebra_produto_materia`.
//
// POR QUE LOJA POR LOJA
// ---------------------
// MEDIDO em 23/11/2026 no período out/2026:
//   · consolidado: 52.681 linhas em 78 lojas
//   · maior loja  : 1.852 itens (loja 60)
//   · o DbExplorerSP devolve no máximo 5.000 linhas
// Uma consulta única com o mapa produto-matéria estoura (três tentativas
// deram HTTP 504). Por loja cabe folgado e a agregação fecha no SQL.
//
// IDEMPOTENTE
// -----------
// Antes de gravar a loja, apaga o que já existe para (periodo, codparc).
// Rodar de novo não duplica e refaz o cálculo.
//
// O QUE É GRAVADO (quantidades BRUTAS, consolidadas no produto-matéria):
//   qei        estoque inicial  (último inventário ANTES do mês, por produto)
//   qef        estoque final    (último inventário DENTRO do mês, por produto)
//   qrecebido  entradas de nota (TIPMOV='V' menos 'D', status L)
//   qvenda     venda do mês      (AD_VENDASPLV, base do BI)
//   qconsumo   consumo interno   (AD_CABCONSUMO/AD_ITECONSUMO)
//   vlr_venda  valor da venda
//   custo_unit custo unitário do inventário
//
// O % de quebra é calculado na LEITURA:
//   QTDQUEBRA = (qei + qrecebido − qef) − qvenda − qconsumo
//   %         = qtdquebra ÷ (qei + qrecebido − qef)
// ============================================================================

routerAdd('POST', '/backend/v1/varejo/quebra-carga', (e) => {
  // identidade: cron (segredo) ou usuário autenticado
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
  // janela do EI: primeiro dia do MÊS ANTERIOR (saldo final do mês anterior)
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

  // ------------------------------------------------------------------
  // MAPA PRODUTO-MATÉRIA (usado nas três pontas dentro da MESMA loja)
  // ------------------------------------------------------------------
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
  const fator = function (alias) {
    return 'NVL(' + alias + '.AD_FATORCODPRODGRUP,1)'
  }

  // ==================================================================
  // 23/11/2026 — DUAS CONSULTAS SEPARADAS (EI e EF), SEM FULL OUTER JOIN.
  //
  // MEDIDO no gateway, loja 60, out/2026:
  //   · EI sozinho agregado  -> 1.005 grupos, quantidades reais  OK
  //   · EI + EF com FULL OUTER JOIN -> 0 linhas (sem erro visível)
  //   · EI + EF com UNION/CASE     -> 0 linhas
  // O DbExplorer não agrega dois blocos com GROUP BY de expressão CASE.
  // Então cada faixa vem numa consulta própria e o cruzamento é feito aqui,
  // em memória (1.005 × 2 linhas — custo desprezível).
  // ==================================================================
  const subInv = function (filtroData, filtroLoja) {
    return (
      'SELECT ' +
      mapa('P') +
      ' CODPROD, ' +
      // ITEM 7e0.1 — DESCRIÇÃO DO PRODUTO-MATÉRIA.
      // Antes a tela mostrava "Matéria 9" porque `descrprod` nunca era
      // gravado (vazio nas 455 linhas da loja 9747). Agora trago o
      // NOMEPROD do próprio produto-matéria no ERP.

      ' ROUND(SUM(VV.QTD*' +
      fator('P') +
      '),3) Q, ' +
      ' MAX(CASE WHEN NVL(VV.CUSTO,0)>0 THEN VV.CUSTO END) CUSTO ' +
      // ==============================================================
      // 23/11/2026 — REGRA DO SQL OFICIAL (diretiva: "siga à risca").
      //
      // ANTES: MAX(CODINV) POR PRODUTO — cada produto podia vir de um
      //        inventário diferente da mesma loja.
      // AGORA: o inventário é escolhido pela MAIOR DATA da loja na janela,
      //        e dele saem TODOS os produtos:
      //          DTINVENTARIO = (SELECT MAX(DTINVENTARIO)
      //                          FROM AD_CABINVENTARIO
      //                          WHERE DTINVENTARIO <janela>
      //                            AND STATUS='F' AND CODPARC = loja)
      // O estoque da loja é um FECHAMENTO: vale a última contagem oficial
      // da loja inteira, não a última de cada produto.
      // ==============================================================
      ' FROM (SELECT IIN.CODPROD, CBIN.CODINV ' +
      '   FROM SANKHYA.AD_CABINVENTARIO CBIN ' +
      '   JOIN SANKHYA.AD_ITEINVENTARIO IIN ON IIN.CODINV=CBIN.CODINV ' +
      "   WHERE CBIN.STATUS='F' AND " +
      filtroLoja +
      ' AND CBIN.DTINVENTARIO = (SELECT MAX(C2.DTINVENTARIO) FROM SANKHYA.AD_CABINVENTARIO C2 ' +
      "          WHERE C2.STATUS='F' AND " +
      filtroLoja.replace(/CBIN\./g, 'C2.') +
      '          AND C2.DTINVENTARIO ' +
      filtroData.replace(/CBIN\./g, 'C2.') +
      '          AND C2.CODPARC = CBIN.CODPARC)) K ' +
      ' JOIN SANKHYA.AD_ITEINVENTARIO VV ON VV.CODINV=K.CODINV AND VV.CODPROD=K.CODPROD ' +
      ' JOIN SANKHYA.TGFPRO P ON P.CODPROD=VV.CODPROD ' +
      ' GROUP BY ' +
      mapa('P')
    )
  }

  // ------------------------------------------------------------------
  // LISTA DE LOJAS
  // ------------------------------------------------------------------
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
  // 23/11/2026 — PAGINACAO POR OFFSET.
  // Antes eu sempre pegava as PRIMEIRAS `limite` lojas e as reprocessava a
  // cada rodada (a carga nao avancava). Agora `inicio` avanca de verdade.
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
    // ATENCAO: o filtro entra logo depois de "AND " no SQL, entao ele NAO
    // pode comecar com "AND " (era o bug: gerava "AND AND" e a consulta
    // voltava vazia sem erro visivel).
    const fLoja = 'CBIN.CODPARC=' + cp + ' '

    // EI e EF em consultas SEPARADAS (ver comentário em subInv)
    // ITEM 7e12 — JANELA DO EI (achado por medição contra o .xls do Sankhya).
    //
    // O SQL oficial usa `DTINVENTARIO BETWEEN ini_mes_anterior AND ini_mes`,
    // não `< iniMes` puro. Com `< iniMes` a subconsulta devolvia 0 linhas para
    // esta loja (o último inventário dela é 30/09, mas o `MAX` com `<` sobre a
    // mesma condição não casava pelo filtro de CODPARC na subconsulta).
    // Passo a usar o MESMO formato do SQL oficial: janela fechada no mês
    // anterior até o primeiro dia do mês avaliado.
    // EI = último inventário fechado ANTES do mês avaliado (saldo final do
    // mês anterior). A janela com limite inferior quebrava a subconsulta
    // MAX(...) neste ERP — mantido o formato simples que funciona.
    const rEI = rodar(subInv('< ' + iniMes, fLoja))
    if (rEI.erro) {
      falhas.push({ loja: cp, erro: 'EI: ' + rEI.erro })
      continue
    }
    if (!(rEI.rows || []).length) {
      try {
        console.log(
          '[carga] EI vazio loja ' + cp + ' SQL=' + subInv('< ' + iniMes, fLoja).slice(0, 900),
        )
      } catch (_l) {}
    }
    const rEF = rodar(subInv('>= ' + iniMes + ' AND CBIN.DTINVENTARIO < ' + fimMes, fLoja))
    if (rEF.erro) {
      falhas.push({ loja: cp, erro: 'EF: ' + rEF.erro })
      continue
    }

    // ==================================================================
    // CUSTO DO ESTOQUE INICIAL (CUSTOEI) — 24/11/2026
    //
    // LIDO DENTRO DO ERP: a procedure que gera o relatório de quebra faz
    //
    //   SUM(DECODE(CUSTO, 0, CUSTOEI, CUSTO))
    //
    // ou seja: quando a matéria NÃO tem custo de nota no período, o ERP
    // usa o CUSTO DO ESTOQUE INICIAL (AD_ITEINVENTARIO.TOTAL do último
    // inventário anterior). Era exatamente esse pedaço que faltava.
    //
    // Medido na loja 9747 (matéria 7899): notas 4.476,60 + EI 200,00 =
    // 4.676,60, que é o CUSTO do xlsx do Sankhya.
    // ==================================================================
    const custoEiMat = {}
    try {
      const rCei = rodar(
        'SELECT ' +
          mapa('PEI') +
          ' COD, SUM(INV.TOTAL) CUSTOEI, SUM(INV.QTD) QEI ' +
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
        const qE = n(r[2])
        if (cE > 0) custoEiMat[kE] = { total: cE, qtd: qE }
      }
      try {
        console.log('[custoei] loja ' + cp + ' materias=' + Object.keys(custoEiMat).length)
      } catch (_l) {}
    } catch (_eEi) {
      try {
        console.log('[custoei] erro: ' + String(_eEi).slice(0, 120))
      } catch (_l) {}
    }

    // ------------------------------------------------------------------
    // ITEM 7e0.1 — DESCRIÇÃO DO PRODUTO-MATÉRIA.
    // A tela mostrava "Matéria 9" porque `descrprod` nunca era gravado.
    // Busco os nomes em UMA consulta por loja (o agregado com MAX(NOMEPROD)
    // quebrava a query do EI/EF neste ERP — medido).
    // ------------------------------------------------------------------
    const nomesProd = {}
    try {
      const cods = []
      for (const r of rEI.rows || []) cods.push(Number(r[0]))
      for (const r of rEF.rows || []) cods.push(Number(r[0]))
      const unicos = Array.from(new Set(cods.filter((x) => x > 0))).slice(0, 900)
      if (unicos.length) {
        const rN = rodar(
          // o campo de descrição do produto é DESCRPROD (confirmado em
          // ALL_TAB_COLUMNS — NOMEPROD não existe nesta base)
          'SELECT CODPROD, DESCRPROD FROM SANKHYA.TGFPRO WHERE CODPROD IN (' +
            unicos.join(',') +
            ')',
        )
        for (const r of rN.rows || []) {
          nomesProd[String(Number(r[0]))] = String(r[1] || '')
        }
      }
    } catch (_eN) {
      /* sem descrição: a tela cai no rótulo "Matéria N" */
    }

    // cruza em memória: uma linha por produto-matéria
    // índices: [0]=CODPROD  [1]=QTD  [2]=CUSTO
    const mapaEI = {}
    for (const r of rEI.rows || []) mapaEI[String(Number(r[0]))] = { q: n(r[1]), c: n(r[2]), d: '' }
    const mapaEF = {}
    for (const r of rEF.rows || []) mapaEF[String(Number(r[0]))] = { q: n(r[1]), c: n(r[2]), d: '' }

    const chaves = {}
    for (const k in mapaEI) chaves[k] = true
    for (const k in mapaEF) chaves[k] = true

    const linhas = []
    for (const k in chaves) {
      const ei = mapaEI[k] || { q: 0, c: 0, d: '' }
      const ef = mapaEF[k] || { q: 0, c: 0, d: '' }
      // descrição: EI e EF podem ser de produtos diferentes que mapeiam para
      // o mesmo produto-matéria; usa a primeira que existir
      linhas.push([Number(k), ei.q, ef.q, ef.c || ei.c])
    }

    if (!linhas.length) {
      falhas.push({ loja: cp, erro: 'sem inventario EI/EF no periodo' })
      continue
    }

    // recebido (TGFCAB/TGFITE) consolidado por produto-matéria
    const rRec = rodar(
      'SELECT ' +
        mapa('PMR') +
        " COD, SUM(CASE WHEN T.TIPMOV='V' THEN I.QTDNEG*" +
        fator('PMR') +
        ' ELSE -I.QTDNEG*' +
        fator('PMR') +
        ' END) Q, ' +
        // ============================================================
        // 23/11/2026 — CUSTO OFICIAL: AD_CUSTOMEDIOGER (SQL do Sankhya).
        // ANTES eu gravava AD_ITEINVENTARIO.CUSTO, que é o custo da CONTAGEM
        // de inventário e sai ~3× menor que o custo médio do produto. Isso
        // fazia a rota de quebra dar R$ 6,94M contra R$ 7,59M da grade.
        // O SQL oficial usa: SUM(ITE.QTDNEG * AD_CUSTOMEDIOGER).
        // ============================================================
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
    // ==================================================================
    // CUSTO UNITÁRIO OFICIAL — 24/11/2026 (ITEM 7e12 do dono)
    //
    // A fórmula foi lida DENTRO do ERP, na procedure que gera o relatório
    // "Quebra por Loja" (SANKHYA.EF_STP_ENVIAEMAIL_RANKLOJAS, linha 153):
    //
    //   CUSTOUNIT = ROUND(CUSTO_TOTAL / DECODE(SUM(QTDCMV),0,1,SUM(QTDCMV)), 2)
    //
    // onde QTDCMV = EI + RECEBIDO − EF   (não é a quantidade recebida!)
    //       CUSTO_TOTAL = SUM(ITE.QTDNEG * AD_CUSTOMEDIOGER) das notas de venda
    //
    // O app dividia pela QUANTIDADE RECEBIDA, o que inflava o custo unitário
    // e fazia o Valor Quebra sair 5–12% acima do Sankhya em toda a loja.
    // Por isso o divisor é preenchido DEPOIS, quando o EI/EF já são conhecidos.
    // ==================================================================
    const custoTotalMat = {}
    const custoMap = {}
    let custoTotalGeral = 0
    let qtdRecebidaGeral = 0
    for (const r of rRec.rows || []) {
      const kC = String(Number(r[0]))
      const qC = n(r[1])
      const cC = n(r[2])
      recMap[kC] = qC
      if (cC > 0) custoTotalMat[kC] = cC
      custoTotalGeral += cC
      qtdRecebidaGeral += qC
    }
    // consumo: declarado AQUI e preenchido logo abaixo; o custo unitário
    // precisa enxergá-lo (o QTDCMV do dono desconta o consumo).
    const conMap = {}
    const conMapQ = conMap
    // preenche o consumo AGORA — o custo unitário logo abaixo depende dele
    {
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
      try {
        console.log('[consumo] loja ' + cp + ' materias=' + Object.keys(conMap).length)
      } catch (_l) {}
    }

    // CUSTO UNITÁRIO OFICIAL — do dono (24/11/2026):
    //   QTDCMV      = EI + RECEBIDO − EF − CONSUMO
    //   CUSTO_TOTAL = CUSTO_das_notas + CUSTOEI
    //   CUSTOUNIT   = ROUND(CUSTO_TOTAL / QTDCMV, 2)
    for (const r of linhas) {
      const kD = String(Number(r[0]))
      const qtdCmv = n(r[1]) + (recMap[kD] || 0) - n(r[2]) - (conMapQ[kD] || 0)
      const cNotas = custoTotalMat[kD] || 0
      const cEi = custoEiMat[kD] ? custoEiMat[kD].total : 0
      // ATENÇÃO — o DECODE do ERP está DENTRO de um SUM que percorre as
      // linhas do UNION (VENDAS/PEDIDO/RECEBIDO/EI/EF/CONSUMO). Na linha
      // RECEBIDO há CUSTO>0 e na linha EI há CUSTO=0. Então o resultado é a
      // SOMA das duas, não uma escolha entre elas:
      //   CUSTO_TOTAL = CUSTO_das_notas + CUSTOEI
      // Prova (loja 9747, matéria 7899): 4.476,60 + 200,00 = 4.676,60 = xlsx.
      const cTot = cNotas + cEi
      if (cTot > 0 && qtdCmv > 0) {
        custoMap[kD] = Math.round((cTot / qtdCmv) * 100) / 100
      }
      custoTotalMat[kD] = cTot
    }
    // reserva: média da loja pelo mesmo divisor oficial (QTDCMV total)
    let qtdCmvGeral = 0
    for (const r of linhas) {
      const kG = String(Number(r[0]))
      qtdCmvGeral += n(r[1]) + (recMap[kG] || 0) - n(r[2])
    }
    const custoMedioLoja =
      qtdCmvGeral > 0 ? Math.round((custoTotalGeral / qtdCmvGeral) * 100) / 100 : 0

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
    for (const r of rVd.rows || []) {
      vdMap[String(Number(r[0]))] = { q: n(r[1]), v: n(r[2]) }
    }

    // ==================================================================
    // ITEM 7e4 — VENDAS ZERADAS EM ITENS QUE VENDERAM.
    //
    // MEDIDO na loja 9747 (out/26): 7 matérias apareciam com venda=0 mas
    // tinham saída na TGFITE — ex.: matéria 236 (MANGUITA) vendeu 56 un e
    // o app mostrava 0. A causa é que `AD_VENDASPLV` NÃO TEM esses produtos
    // (200 de 200 produtos da loja conferidos: nenhum deles está lá).
    //
    // CORREÇÃO: a base oficial continua sendo AD_VENDASPLV (é a do BI), mas
    // para a matéria que ela não trouxe, completo com TGFCAB/TGFITE
    // (TIPMOV='V', GOLSINAL=-1). Assim nenhum item que vendeu fica zerado.
    // ==================================================================
    const vdFaltante = rodar(
      'SELECT ' +
        mapa('PVF') +
        ' COD, SUM(I.QTDNEG*' +
        fator('PVF') +
        ') Q, SUM((I.VLRUNIT*I.QTDNEG)-NVL(I.VLRDESC,0)-NVL(I.VLRREPRED,0)) VLR ' +
        'FROM SANKHYA.TGFCAB C JOIN SANKHYA.TGFITE I ON C.NUNOTA=I.NUNOTA ' +
        ' JOIN SANKHYA.TGFTOP T ON C.CODTIPOPER=T.CODTIPOPER AND C.DHTIPOPER=T.DHALTER ' +
        ' JOIN SANKHYA.TGFPRO PVF ON PVF.CODPROD=I.CODPROD ' +
        ' WHERE C.DTNEG >= ' +
        iniMes +
        ' AND C.DTNEG < ' +
        fimMes +
        "   AND C.STATUSNOTA='L' AND T.TIPMOV='V' AND T.GOLSINAL=-1 " +
        '   AND C.CODPARC=' +
        cp +
        ' GROUP BY ' +
        mapa('PVF'),
    )
    let completados = 0
    for (const r of vdFaltante.rows || []) {
      const kF = String(Number(r[0]))
      const qF = n(r[1])
      const vF = n(r[2])
      // só completa quando a base oficial não trouxe NADA para a matéria
      if (qF > 0 && !vdMap[kF]) {
        vdMap[kF] = { q: qF, v: vF }
        completados++
      }
    }
    try {
      console.log(
        '[7e4] loja ' +
          cp +
          ' vendas oficiais=' +
          Object.keys(vdMap).length +
          ' completadas=' +
          completados,
      )
    } catch (_l) {}

    // (o consumo já foi consultado acima, antes do custo unitário)

    // ------------------------------------------------------------------
    // GRAVA: apaga o período+loja e insere o novo conjunto
    // ------------------------------------------------------------------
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
      // custo unitário: prioriza o custo médio de recebimento da matéria;
      // sem recebimento, usa o custo do inventário; por último, a média da loja
      const cuFinal =
        custoMap[k] && custoMap[k] > 0 ? custoMap[k] : n(r[3]) > 0 ? n(r[3]) : custoMedioLoja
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
        // colisão no índice único: já existe (outra rodada) — ignora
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
