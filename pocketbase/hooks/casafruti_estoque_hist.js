/// <reference path="../pb_data/types.d.ts" />
/**
 * CARGA HISTORICA DE ESTOQUE — PENDENCIA 2, 22/12/2026.
 * Traz do ERP TODAS as datas de TGFCTE de uma loja numa janela de meses,
 * AGREGADAS por (data, sequencia). Regra do custo: a oficial do projeto
 * (MAX(CUSSEMICM) KEEP DENSE_RANK LAST ORDER BY DTATUAL com DTATUAL <= data).
 * Grava em `casafruti_estoque_hist` (unico por codemp+data_ref+tipo_estoque):
 * 'mensal' = sequencia 1 pura (fechamento) · 'contagem' = existe seq > 1.
 */
routerAdd('GET', '/backend/v1/casafruti/estoque-historico', (e) => {
  if (!e.auth) return e.unauthorizedError('Autenticacao obrigatoria.')
  const q = e.requestInfo().query || {}
  const emp = parseInt(String(q.empresa || ''), 10) || 0
  const meses = Math.min(36, Math.max(1, parseInt(String(q.meses || '12'), 10) || 12))
  if (!emp) return e.json(400, { ok: false, erro: 'informe ?empresa=<codemp>' })

  const sec = $secrets.get('PGE_PROXY_SECRET') || ''
  const edge = $secrets.get('PGE_EDGE_URL') || ''
  if (!edge) return e.json(502, { ok: false, erro: 'sem edge' })

  let cred = {}
  try {
    const cfg = $app.findFirstRecordByFilter(
      'integracoes_config',
      "integracao = 'sankhya_casafruti'",
    )
    if (cfg) {
      const s = cfg.getString('config')
      if (s) cred = JSON.parse(s)
    }
  } catch (_) {}
  const limpo = function (v) {
    const s = String(v || '').trim()
    return s && s.indexOf('\u2022') === -1 ? s : ''
  }

  const rodar = function (sql) {
    try {
      const res = $http.send({
        url: edge,
        method: 'POST',
        timeout: 300,
        headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': sec },
        body: JSON.stringify({
          op: 'dbExplorer',
          empresa: 'casafruti',
          credenciais: {
            base_url: limpo(cred.base_url) || 'https://api.sankhya.com.br',
            x_token: limpo(cred.x_token) || limpo(cred.token),
            user: String(cred.user || '').trim(),
            password: limpo(cred.password),
          },
          payload: {
            requestBody: { serviceName: 'DbExplorerSP.executeQuery', requestBody: { sql: sql } },
          },
        }),
      })
      if (res.statusCode !== 200) return { erro: 'HTTP ' + res.statusCode }
      const dd = res.json || {}
      const rb = (dd.data && dd.data.responseBody) || {}
      if (rb.rows === undefined) return { erro: 'sem rows' }
      return { rows: rb.rows || [] }
    } catch (ec) {
      return { erro: String(ec).slice(0, 140) }
    }
  }

  /**
   * PARCELAS DO INVENTARIO NA MESMA PASSADA — TAREFA INVTR a, 22/12/2026.
   * ====================================================================
   * A lista "todos" precisa mostrar as mesmas colunas do N1 do card
   * (EST. ANTES, Faltas, Sobras, % de quebra, Ajuste liquido). Essas parcelas
   * nasciam no consolidado do card, que e' OUTRA leitura; para a linha do
   * historico carregar o mesmo conteudo, o ERP soma aqui.
   *
   * O SQL continua agrupando por (data, sequencia) — o que muda e' que agora
   * ele traz, para a linha de seq = 1 de uma CONTAGEM, o que o sistema dizia
   * ter; e para a linha de seq = 2, o que a contagem achou. O par e' casado
   * depois no JS, por produto, dentro de cada data com seq > 1.
   *
   * `SEQ` continua sendo a chave, entao NADA do que ja' funciona muda: quem
   * consome `itens`/`valor` le as mesmas colunas de antes.
   */
  const sqlHist =
    "SELECT TO_CHAR(C.DTCONTAGEM,'YYYY-MM-DD') D, NVL(C.SEQUENCIA,1) SEQ, " +
    'COUNT(DISTINCT C.CODPROD) PRODS, ROUND(SUM(C.QTDEST),3) QTD, ' +
    'ROUND(SUM(C.QTDEST * NVL((SELECT MAX(TC.CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY TC.DTATUAL) ' +
    'FROM TGFCUS TC WHERE TC.CODEMP = C.CODEMP AND TC.CODPROD = C.CODPROD ' +
    'AND TC.DTATUAL <= C.DTCONTAGEM),0)),2) VALOR, ' +
    'SUM(CASE WHEN NVL(C.QTDEST,0) > 0 THEN 1 ELSE 0 END) PRODS_POS ' +
    /**
     * MESMOS GRUPOS EXCLUIDOS DO N1 E DO N2 — STOCK a, 22/12/2026.
     * ============================================================
     * MEDIDO: emp 1 em 30/11 tinha N1 R$ 853.897,91 e soma N2 R$ 687.658,20
     * (dif R$ 166.239,71); o N2 tinha 4.909 itens e o N1 5.020. Nas datas de
     * CONTAGEM a diferenca era de centavos (emp 9 R$ 184,79, emp 10 R$ 2,60).
     *
     * CAUSA: o fechamento mensal (seq = 1) carrega despesa, servico e ativo
     * fixo — e o N2 dos `?grupos=1` remove os grupos 130300, 140000, 150000
     * e 160000 desde 18/12 (decisao do dono de 09/12: nao sao mercadoria em
     * prateleira). O N1 que eu criei lia o total cru, com esses grupos dentro.
     * Enquanto isso, N1 nunca seria igual a N2.
     *
     * A exclusao entra AQUI, na carga: assim todo consumidor do historico
     * (card Estoques, lista "todos", M.A/A.A) le a mesma base do N2.
     */
    'FROM TGFCTE C ' +
    'LEFT JOIN TGFPRO PRO ON PRO.CODPROD = C.CODPROD ' +
    'LEFT JOIN TGFGRU GRU ON GRU.CODGRUPOPROD = PRO.CODGRUPOPROD ' +
    'WHERE C.CODEMP = ' +
    emp +
    ' ' +
    '  AND (GRU.CODGRUPOPROD IS NULL OR GRU.CODGRUPOPROD NOT IN ' +
    '(130300, 140000, 150000, 160000)) ' +
    '  AND (GRU.CODGRUPAI IS NULL OR GRU.CODGRUPAI NOT IN ' +
    '(140000, 150000, 160000)) ' +
    'AND C.DTCONTAGEM >= ADD_MONTHS(TRUNC(SYSDATE), -' +
    meses +
    ') ' +
    'AND NVL(C.SEQUENCIA,1) IN (1,2) ' +
    "GROUP BY TO_CHAR(C.DTCONTAGEM,'YYYY-MM-DD'), NVL(C.SEQUENCIA,1) " +
    'ORDER BY 1 DESC, 2'

  const t0 = Date.now()
  const r = rodar(sqlHist)
  if (r.erro) {
    try {
      console.log('[historico] SQL falhou emp=' + emp + ': ' + r.erro)
    } catch (_) {}
    return e.json(502, { ok: false, erro: 'historico SQL: ' + r.erro })
  }

  const porData = {}
  for (const row of r.rows || []) {
    const d = String(row[0] || '').slice(0, 10)
    if (!d) continue
    const sq = Number(row[1]) || 1
    if (!porData[d]) porData[d] = { seq1: null, seq2: null }
    const reg = { prods: Number(row[2]) || 0, qtd: Number(row[3]) || 0, valor: Number(row[4]) || 0 }
    if (sq === 1) porData[d].seq1 = reg
    else if (!porData[d].seq2) porData[d].seq2 = reg
  }

  /**
   * PARCELAS DE FALTAS/SOBRAS DA CONTAGEM — INVTR a + c, 22/12/2026.
   * ===============================================================
   * Mesma formula do consolidado do card (`casafruti_inventario.js`):
   *   QSD  = QTDEST da seq = 1 na data da contagem  (o que o sistema dizia)
   *   QINV = QTDEST da seq = 2 na mesma data        (o que a contagem achou)
   *   falta  = (QINV - QSD) quando negativo
   *   sobra  = (QINV - QSD) quando positivo
   * valorizado pelo custo oficial (KEEP DENSE_RANK com DTATUAL <= a data).
   *
   * So' roda quando a loja tem alguma data com seq > 1: loja sem contagem nao
   * tem par e nao tem faltas — nao vale gastar uma consulta de 40 s por nada.
   */
  const temContagem = Object.keys(porData).some(function (d) {
    return !!(porData[d] && porData[d].seq2)
  })

  let contagemPorData = {}
  if (temContagem) {
    const listaIds = String(emp)
    const sqlCont =
      'WITH B AS ( ' +
      '  SELECT C.CODEMP, C.CODPROD, C.DTCONTAGEM, ' +
      '         SUM(CASE WHEN C.SEQUENCIA = 1 THEN NVL(C.QTDEST,0) ELSE 0 END) QSD, ' +
      '         SUM(CASE WHEN C.SEQUENCIA = 2 THEN NVL(C.QTDEST,0) ELSE 0 END) QINV ' +
      '  FROM TGFCTE C WHERE C.SEQUENCIA IN (1,2) AND C.CODEMP = ' +
      listaIds +
      ' ' +
      '    AND C.DTCONTAGEM >= ADD_MONTHS(TRUNC(SYSDATE), -' +
      meses +
      ') ' +
      '  GROUP BY C.CODEMP, C.CODPROD, C.DTCONTAGEM ' +
      '), V AS ( ' +
      '  SELECT CODEMP, CODPROD, DTCONTAGEM, QSD, (QINV - QSD) DQ, ' +
      '    NVL((SELECT MAX(TC.CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY TC.DTATUAL) ' +
      '         FROM TGFCUS TC WHERE TC.CODEMP = B.CODEMP AND TC.CODPROD = B.CODPROD ' +
      '         AND TC.DTATUAL <= B.DTCONTAGEM), 0) CUSTO ' +
      '  FROM B ' +
      ') ' +
      "SELECT TO_CHAR(DTCONTAGEM,'YYYY-MM-DD') D, " +
      '  ROUND(SUM(CASE WHEN DQ < 0 THEN DQ * CUSTO ELSE 0 END),2) FALTAS, ' +
      '  ROUND(SUM(CASE WHEN DQ > 0 THEN DQ * CUSTO ELSE 0 END),2) SOBRAS, ' +
      '  ROUND(SUM(DQ * CUSTO),2) LIQUIDO, ' +
      '  ROUND(SUM(CASE WHEN DQ < 0 THEN DQ ELSE 0 END),3) QTD_FALTAS, ' +
      '  ROUND(SUM(CASE WHEN DQ > 0 THEN DQ ELSE 0 END),3) QTD_SOBRAS, ' +
      '  ROUND(SUM(QSD * CUSTO),2) ANTES ' +
      "FROM V GROUP BY TO_CHAR(DTCONTAGEM,'YYYY-MM-DD')"

    const rc = rodar(sqlCont)
    if (!rc.erro) {
      for (const row of rc.rows || []) {
        const d = String(row[0] || '').slice(0, 10)
        if (!d) continue
        contagemPorData[d] = {
          faltas: Number(row[1]) || 0,
          sobras: Number(row[2]) || 0,
          liquido: Number(row[3]) || 0,
          qtd_faltas: Number(row[4]) || 0,
          qtd_sobras: Number(row[5]) || 0,
          antes: Number(row[6]) || 0,
        }
      }
    } else {
      try {
        console.log('[historico] contagem falhou emp=' + emp + ': ' + rc.erro)
      } catch (_) {}
    }
  }

  let colHist = null
  try {
    colHist = $app.findCollectionByNameOrId('casafruti_estoque_hist')
  } catch (_) {}
  if (!colHist) return e.json(500, { ok: false, erro: 'colecao hist ausente' })

  const gravados = []
  const erros = []
  const removidos = []
  let nDatas = 0
  for (const d of Object.keys(porData)) {
    const g = porData[d]
    nDatas++
    const periodo = d.slice(0, 4) + d.slice(5, 7)
    /**
     * `mensal` = SEQ 1 **E SEM SEQ > 1** NA MESMA DATA — 22/12/2026.
     * =============================================================
     * REGRA DO DONO: `SEQUENCIA = 1` = estoque mensal; `SEQUENCIA > 1` =
     * contagem. Mas MEDIDO no ERP: `SEQUENCIA = 1` existe em TODA data,
     * inclusive nas de contagem (a contagem grava o par antes=1/depois=2).
     *
     * Antes esta carga gravava `mensal` sempre que `seq1` existia — e como
     * existe sempre, quase toda data virou "mensal" e o card Estoques passou a
     * mostrar data de CONTAGEM (6 de 12 lojas) e a somar contagem com
     * fechamento no R$ 13,9 Mi.
     *
     * Agora: data com `seq2` e' SO' contagem; data so' com `seq1` e' o
     * fechamento mensal de verdade.
     */
    const temSeq2 = !!g.seq2
    const par = temSeq2 ? [['contagem', g.seq2]] : [['mensal', g.seq1]]
    for (const tp of par) {
      const tipo = tp[0]
      const reg = tp[1]
      if (!reg) continue
      try {
        const f = "data_ref = '" + d + "' && codemp = " + emp + " && tipo_estoque = '" + tipo + "'"
        let rec = null
        try {
          rec = $app.findFirstRecordByFilter('casafruti_estoque_hist', f)
        } catch (_) {}
        const alvo = rec || new Record(colHist)
        alvo.set('codemp', emp)
        alvo.set('data_ref', d)
        alvo.set('periodo', periodo)
        alvo.set('tipo_estoque', tipo)
        alvo.set('itens', reg.prods)
        alvo.set('valor', reg.valor)
        /**
         * PARCELAS DO INVENTARIO — TAREFA INVTR a, 22/12/2026.
         * ==================================================
         * So' a linha de CONTAGEM recebe faltas e sobras: e' ela que tem o
         * par seq 1/2 na mesma data. A linha `mensal` guarda apenas itens e
         * valor (o fechamento nao compara com contagem nenhuma).
         *
         * `perc_quebra` sai da MESMA regua do N1 do card:
         *   |ajuste_liquido| / estoque_antes * 100
         * — para o numero da lista "todos" e o da grade nao divergirem.
         */
        if (tipo === 'contagem' && contagemPorData[d]) {
          const k = contagemPorData[d]
          alvo.set('estoque_antes', k.antes)
          alvo.set('faltas', k.faltas)
          alvo.set('sobras', k.sobras)
          alvo.set('ajuste_liquido', k.liquido)
          alvo.set('qtd_faltas', k.qtd_faltas)
          alvo.set('qtd_sobras', k.qtd_sobras)
          alvo.set(
            'perc_quebra',
            k.antes ? Math.round((Math.abs(k.liquido) / k.antes) * 10000) / 100 : 0,
          )
        }
        $app.save(alvo)
        /**
         * LIMPEZA DO `mensal` FALSO — 22/12/2026 (TAREFA STOCK b).
         * ======================================================
         * A carga antiga gravava `mensal` sempre que `seq1` existia, e como
         * `seq1` existe em toda data, as datas de CONTAGEM ficaram com uma
         * linha `mensal` — que o card Estoques passou a ler como fechamento.
         *
         * Gravar certo daqui pra frente nao apaga o errado de antes: quando a
         * data tem seq > 1, o registro `mensal` dessa mesma data e' removido
         * aqui, na mesma passada. Sem isso o card continuaria mostrando
         * contagem como fechamento (medido: emp 8 em 16/12 e 11/11).
         */
        if (tipo === 'contagem') {
          try {
            const falso = $app.findFirstRecordByFilter(
              'casafruti_estoque_hist',
              "data_ref = '" + d + "' && codemp = " + emp + " && tipo_estoque = 'mensal'",
            )
            if (falso) {
              $app.delete(falso)
              removidos.push(d)
            }
          } catch (_) {}
        }
        gravados.push({ data: d, tipo: tipo, itens: reg.prods, valor: reg.valor })
      } catch (err) {
        erros.push({ data: d, tipo: tipo, erro: String(err).slice(0, 90) })
      }
    }
  }

  try {
    console.log(
      '[historico] emp=' +
        emp +
        ' meses=' +
        meses +
        ' datas=' +
        nDatas +
        ' gravados=' +
        gravados.length +
        ' erros=' +
        erros.length +
        ' ' +
        (Date.now() - t0) +
        'ms',
    )
  } catch (_) {}

  return e.json(200, {
    ok: true,
    empresa: emp,
    meses: meses,
    datas: nDatas,
    gravados: gravados.length,
    removidos_mensal_falso: removidos.length,
    erros: erros.length,
    ms: Date.now() - t0,
    detalhe_erros: erros.slice(0, 6),
    amostra: gravados.slice(0, 4),
  })
})

/** SONDA TEMPORARIA — 24/12/2026 08:05. Por que 91 produtos sem CMC. REMOVER. */
routerAdd('GET', '/backend/v1/casafruti/_sonda_cmc2', (e) => {
  if (!e.auth) return e.unauthorizedError('auth')
  const q = e.requestInfo().query || {}
  const sec = $secrets.get('PGE_PROXY_SECRET') || ''
  const edge = $secrets.get('PGE_EDGE_URL') || ''
  let cred = {}
  try {
    const cfg = $app.findFirstRecordByFilter(
      'integracoes_config',
      "integracao = 'sankhya_casafruti'",
    )
    if (cfg) {
      const s = cfg.getString('config')
      if (s) cred = JSON.parse(s)
    }
  } catch (_) {}
  const limpo = function (v) {
    const s = String(v || '').trim()
    return s && s.indexOf('\u2022') === -1 ? s : ''
  }
  const rodar = function (sql) {
    try {
      const res = $http.send({
        url: edge,
        method: 'POST',
        timeout: 170,
        headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': sec },
        body: JSON.stringify({
          op: 'dbExplorer',
          empresa: 'casafruti',
          credenciais: {
            base_url: limpo(cred.base_url) || 'https://api.sankhya.com.br',
            x_token: limpo(cred.x_token) || limpo(cred.token),
            user: String(cred.user || '').trim(),
            password: limpo(cred.password),
          },
          payload: {
            requestBody: { serviceName: 'DbExplorerSP.executeQuery', requestBody: { sql: sql } },
          },
        }),
      })
      const dd = res.json || {}
      const rb = (dd.data && dd.data.responseBody) || {}
      return { rows: rb.rows || [], erro: rb.error || null }
    } catch (ec) {
      return { rows: [], erro: String(ec).slice(0, 160) }
    }
  }
  const ini = "TO_DATE('01/11/2026','DD/MM/YYYY')"
  const fim = "TO_DATE('01/12/2026','DD/MM/YYYY')"
  const LISTA = String(q.prods || '')
    .split(',')
    .filter(function (x) {
      return /^\d+$/.test(x.trim())
    })
  const out = {}
  /* 1) esses produtos tem entrada em nov? */
  if (LISTA.length) {
    out.entradas = rodar(
      'SELECT ITE.CODPROD, ROUND(SUM(NVL(ITE.VLRTOT,0)),2) CMC, COUNT(DISTINCT CAB.NUNOTA) NFS ' +
        'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA=CAB.NUNOTA ' +
        "WHERE CAB.TIPMOV='C' AND ITE.QTDNEG>0 " +
        'AND CAB.DTNEG>=' +
        ini +
        ' AND CAB.DTNEG<' +
        fim +
        ' AND ITE.CODPROD IN (' +
        LISTA.join(',') +
        ') GROUP BY ITE.CODPROD',
    )
    /* 2) e o grupo/subgrupo desses produtos */
    out.grupos = rodar(
      'SELECT P.CODPROD, P.CODGRUPOPROD, G.CODGRUPAI, G.DESCRGRUPOPROD ' +
        'FROM TGFPRO P LEFT JOIN TGFGRU G ON G.CODGRUPOPROD=P.CODGRUPOPROD ' +
        'WHERE P.CODPROD IN (' +
        LISTA.join(',') +
        ')',
    )
  }
  /* 3) quantos produtos do subgrupo 10100 TEM entrada em nov (qualquer loja) */
  out.entradas_subgrupo = rodar(
    'SELECT COUNT(DISTINCT ITE.CODPROD) PRODS, ROUND(SUM(NVL(ITE.VLRTOT,0)),2) CMC ' +
      'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA=CAB.NUNOTA ' +
      'JOIN TGFPRO P ON P.CODPROD=ITE.CODPROD ' +
      'JOIN TGFGRU G ON G.CODGRUPOPROD=P.CODGRUPOPROD ' +
      "WHERE CAB.TIPMOV='C' AND ITE.QTDNEG>0 " +
      'AND CAB.DTNEG>=' +
      ini +
      ' AND CAB.DTNEG<' +
      fim +
      ' AND G.CODGRUPOPROD = 10100',
  )
  return e.json(200, out)
})

/** SONDA TEMPORARIA — 24/12/2026 08:20. Quantas linhas o ERP devolve sem filtro de loja. REMOVER. */
routerAdd('GET', '/backend/v1/casafruti/_sonda_linhas', (e) => {
  if (!e.auth) return e.unauthorizedError('auth')
  const q = e.requestInfo().query || {}
  const emp = String(q.empresa || '')
  const sec = $secrets.get('PGE_PROXY_SECRET') || ''
  const edge = $secrets.get('PGE_EDGE_URL') || ''
  let cred = {}
  try {
    const cfg = $app.findFirstRecordByFilter(
      'integracoes_config',
      "integracao = 'sankhya_casafruti'",
    )
    if (cfg) {
      const s = cfg.getString('config')
      if (s) cred = JSON.parse(s)
    }
  } catch (_) {}
  const limpo = function (v) {
    const s = String(v || '').trim()
    return s && s.indexOf('\u2022') === -1 ? s : ''
  }
  const rodar = function (sql) {
    const t0 = Date.now()
    try {
      const res = $http.send({
        url: edge,
        method: 'POST',
        timeout: 175,
        headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': sec },
        body: JSON.stringify({
          op: 'dbExplorer',
          empresa: 'casafruti',
          credenciais: {
            base_url: limpo(cred.base_url) || 'https://api.sankhya.com.br',
            x_token: limpo(cred.x_token) || limpo(cred.token),
            user: String(cred.user || '').trim(),
            password: limpo(cred.password),
          },
          payload: {
            requestBody: { serviceName: 'DbExplorerSP.executeQuery', requestBody: { sql: sql } },
          },
        }),
      })
      const dd = res.json || {}
      const rb = (dd.data && dd.data.responseBody) || {}
      return { rows: rb.rows || [], erro: rb.error || null, ms: Date.now() - t0 }
    } catch (ec) {
      return { rows: [], erro: String(ec).slice(0, 160), ms: Date.now() - t0 }
    }
  }
  const ini = "TO_DATE('01/11/2026','DD/MM/YYYY')"
  const fim = "TO_DATE('01/12/2026','DD/MM/YYYY')"
  const flt = emp ? ' AND CAB.CODEMP = ' + emp + ' ' : ' AND CAB.CODEMP BETWEEN 1 AND 15 '
  const base =
    'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA=CAB.NUNOTA ' +
    "WHERE CAB.TIPMOV='C' AND ITE.QTDNEG>0 " +
    flt +
    'AND CAB.DTNEG>=' +
    ini +
    ' AND CAB.DTNEG<' +
    fim
  const r1 = rodar('SELECT COUNT(*) QTD, COUNT(DISTINCT ITE.CODPROD) PRODS ' + base)
  const r2 = rodar(
    'SELECT ITE.CODPROD, ROUND(SUM(NVL(ITE.VLRTOT,0)),2) CMC ' + base + ' GROUP BY ITE.CODPROD',
  )
  let soma = 0
  for (const row of r2.rows || []) soma += Number(row[1]) || 0
  return e.json(200, {
    empresa: emp || 'todas',
    contagem: r1.rows,
    ms_contagem: r1.ms,
    linhas_grupadas: (r2.rows || []).length,
    ms_grupo: r2.ms,
    soma_cmc: Math.round(soma * 100) / 100,
    erro: r2.erro || r1.erro,
  })
})
