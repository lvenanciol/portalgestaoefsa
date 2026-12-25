/**
 * 5) QTD DE ENTRADA POR (LOJA, PRODUTO, DATA) NO PERIODO — a coluna Qtd
 *    do e-mail. Vem de TGFITE das notas de ENTRADA (TIPMOV='C'), que é o
 *    que o dono chama de "quantidade de entrada do item na NF".
 */
const entradas = {}
const errosEnt = []
for (const empQ of [1, 3, 4, 6, 8, 9, 10, 11, 12, 13, 14]) {
  const rQ = rodar(
    'SELECT ITE.CODPROD, TO_CHAR(CAB.DTNEG,' +
      "'YYYY-MM-DD'" +
      ') DT, SUM(ITE.QTDNEG) QTDE, MAX(CAB.CODTIPOPER) TOP ' +
      'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
      "WHERE CAB.TIPMOV = 'C' AND CAB.CODEMP = " +
      empQ +
      ' AND CAB.DTNEG >= TO_DATE(' +
      "'" +
      ini +
      "','YYYYMMDD') AND CAB.DTNEG < TO_DATE('" +
      fim +
      "','YYYYMMDD') " +
      'GROUP BY ITE.CODPROD, CAB.DTNEG',
  )
  if (rQ.erro) {
    errosEnt.push(empQ + ': ' + rQ.erro)
    continue
  }
  for (const row of rQ.rows || []) {
    const k = String(empQ) + '|' + String(Number(row[0])) + '|' + String(row[1])
    entradas[k] = { qtd: Number(row[2]) || 0, top: Number(row[3]) || 0 }
  }
}

/**
 * SONDA TEMPORARIA - apagar depois.
 * Responde por que existem linhas de custo com qtdneg = 0 nos saltos.
 * GET /backend/v1/zz-sonda-qtd?periodo=202612
 */
routerAdd(
  'GET',
  '/backend/v1/zz-sonda-qtd',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticacao obrigatoria.')
    try {
      console.log('[zz-sonda] versao entradas v2')
    } catch (_) {}
    const q = e.requestInfo().query || {}
    const per = String(q.periodo || '202612')
    const ano = parseInt(per.slice(0, 4), 10)
    const mes = parseInt(per.slice(4, 6), 10)
    const ini = String(ano) + String(mes).padStart(2, '0') + '01'
    const fim =
      mes === 12 ? String(ano + 1) + '0101' : String(ano) + String(mes + 1).padStart(2, '0') + '01'

    const edgeP = $secrets.get('PGE_EDGE_URL') || ''
    const secP = $secrets.get('PGE_PROXY_SECRET') || ''
    if (!edgeP || !secP) return e.json(502, { ok: false, erro: 'Proxy nao configurado.' })

    let credP = null
    try {
      const cfgP = $app.findFirstRecordByFilter(
        'integracoes_config',
        "integracao = 'sankhya_casafruti'",
      )
      if (cfgP) {
        let ccP = {}
        try {
          const sP = cfgP.getString('config')
          if (sP) ccP = JSON.parse(sP)
        } catch (_) {}
        const limpoP = function (v) {
          const s = String(v || '').trim()
          return s && s.indexOf('\u00e2\u20ac\u00a2') === -1 ? s : ''
        }
        credP = {
          base_url: limpoP(ccP.base_url) || 'https://api.sankhya.com.br',
          x_token: limpoP(ccP.x_token) || limpoP(ccP.token),
          user: String(ccP.user || '').trim(),
          password: limpoP(ccP.password),
        }
      }
    } catch (_) {}
    if (!credP || !credP.x_token) return e.json(400, { ok: false, erro: 'X-Token ausente.' })

    const rodar = function (sql) {
      try {
        const res = $http.send({
          url: edgeP,
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': secP },
          body: JSON.stringify({
            op: 'dbExplorer',
            empresa: 'casafruti',
            credenciais: credP,
            payload: {
              requestBody: {
                serviceName: 'DbExplorerSP.executeQuery',
                requestBody: { sql: sql },
              },
            },
          }),
          timeout: 170,
        })
        if (res.statusCode !== 200) return { erro: 'HTTP ' + res.statusCode }
        const dd = res.json || {}
        const rb = (dd.data && dd.data.responseBody) || {}
        if (rb.rows === undefined) return { erro: 'sem rows' }
        return { rows: rb.rows || [] }
      } catch (errP) {
        return { erro: String(errP).slice(0, 140) }
      }
    }

    /**
     * 1) O que ha em TGFCUS para os 3 produtos de qtd 0 do print.
     *    TGFCUS tem uma linha por dia em que o custo mudou.
     */
    const r1 = rodar(
      'SELECT CODEMP, CODPROD, TO_CHAR(DTATUAL,' +
        "'YYYY-MM-DD'" +
        ') DT, CUSSEMICM, CUSMED ' +
        'FROM TGFCUS WHERE CODEMP IN (1,6) AND CODPROD IN (16859,2000592,20007899) ' +
        "AND DTATUAL >= TO_DATE('" +
        ini +
        "','YYYYMMDD') AND DTATUAL < TO_DATE('" +
        fim +
        "','YYYYMMDD') ORDER BY CODEMP, CODPROD, DTATUAL",
    )

    /**
     * 2) O que ha em TGFITE/TGFCAB (entradas) para esses produtos no mes.
     *    Responde: houve entrada de NF? de que TOP? com que quantidade?
     */
    const r2 = rodar(
      'SELECT CAB.CODEMP, CAB.NUNOTA, CAB.CODTIPOPER, CAB.TIPMOV, ' +
        "TO_CHAR(CAB.DTNEG,'YYYY-MM-DD') DT, ITE.CODPROD, ITE.QTDNEG, ITE.VLRTOT, " +
        'ROUND(ITE.VLRTOT / NULLIF(ITE.QTDNEG,0),4) VLRUNIT ' +
        'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
        'WHERE CAB.CODEMP IN (1,6) AND ITE.CODPROD IN (16859,2000592,20007899) ' +
        "AND CAB.DTNEG >= TO_DATE('" +
        ini +
        "','YYYYMMDD') AND CAB.DTNEG < TO_DATE('" +
        fim +
        "','YYYYMMDD') " +
        'ORDER BY CAB.CODEMP, ITE.CODPROD, CAB.DTNEG',
    )

    /**
     * 3) Quantas linhas de TGFCUS no mes tem qtd "zero" por natureza:
     *    TGFCUS nunca tem QTDNEG. Isto prova a origem do 0.
     */
    const r3 = rodar(
      'SELECT COUNT(*) TOTAL, SUM(CASE WHEN CUSSEMICM IS NULL OR CUSSEMICM = 0 THEN 1 ELSE 0 END) ZERADOS ' +
        'FROM TGFCUS WHERE DTATUAL >= TO_DATE(' +
        "'" +
        ini +
        "','YYYYMMDD') AND DTATUAL < TO_DATE('" +
        fim +
        "','YYYYMMDD')",
    )

    /**
     * 4) NOME DO PRODUTO em TGFPRO — a tabela de produtos do ERP.
     *    `casafruti_custo.descrprod` existe mas está VAZIA (0 de 1,2 M linhas)
     *    e `produto_metricas` só tem quem VENDEU no mês — os produtos sem venda
     *    (justamente os de qtd 0) ficam sem nome. TGFPRO cobre todos.
     */
    /**
     * 4) NOME DO PRODUTO em TGFPRO, POR FAIXAS DE CODPROD.
     *    O DbExplorerSP corta a resposta em 5.000 LINHAS (medido 24/12) — com
     *    um SELECT só, os produtos de código alto ficavam de fora sem erro.
     *    Faixas de 4.000 cobrem cada bloco com folga.
     */
    const nomes = {}
    const faixas = [
      [0, 4000],
      [4001, 8000],
      [8001, 12000],
      [12001, 16000],
      [16001, 20000],
      [20001, 24000],
      [24000, 99999999],
    ]
    const errosFaixa = []
    for (const fx of faixas) {
      const rF = rodar(
        'SELECT CODPROD, DESCRPROD FROM TGFPRO WHERE CODPROD >= ' +
          fx[0] +
          ' AND CODPROD <= ' +
          fx[1] +
          ' ORDER BY CODPROD',
      )
      if (rF.erro) {
        errosFaixa.push(fx[0] + '-' + fx[1] + ': ' + rF.erro)
        continue
      }
      for (const row of rF.rows || []) {
        const cp = Number(row[0])
        if (cp) nomes[cp] = String(row[1] || '').trim()
      }
    }
    const r4 = { erro: errosFaixa.length ? errosFaixa.join(' | ') : null, rows: [] }

    /**
     * GRAVAR OS NOMES na colecao `casafruti_produto_nome` — upsert por codprod.
     * `&gravar=1` porque isso custa ~15 mil escritas e nao deve rodar a cada
     * leitura da sonda.
     */
    let gravados = 0
    let gravadosErro = 0
    if (String(q.gravar || '') === '1') {
      let colN = null
      try {
        colN = $app.findCollectionByNameOrId('casafruti_produto_nome')
      } catch (_) {}
      if (!colN)
        return e.json(500, { ok: false, erro: 'Colecao casafruti_produto_nome nao existe.' })
      /* indice em memoria do que ja existe, para nao consultar por linha */
      const jaTem = {}
      try {
        let pN = 0
        while (pN < 40) {
          const lotesN = $app.findRecordsByFilter(
            'casafruti_produto_nome',
            '',
            'codprod',
            1000,
            pN * 1000,
          )
          if (!lotesN || !lotesN.length) break
          for (const rN of lotesN) jaTem[String(rN.getInt('codprod'))] = rN
          if (lotesN.length < 1000) break
          pN++
        }
      } catch (_) {}
      for (const k in nomes) {
        const nm = String(nomes[k] || '').trim()
        if (!nm) continue
        try {
          const reg = jaTem[k] || new Record(colN)
          if (!jaTem[k]) reg.set('codprod', Number(k))
          reg.set('descrprod', nm)
          reg.set('origem', 'TGFPRO')
          $app.save(reg)
          gravados++
        } catch (_) {
          gravadosErro++
        }
      }
    }

    return e.json(200, {
      gravacao: { gravados: gravados, erros: gravadosErro },
      entradas: { total: Object.keys(entradas).length, erros: errosEnt },
      mapaEntradas: entradas,
      ok: true,
      periodo: per,
      tgfcus_3produtos: { erro: r1.erro || null, rows: r1.rows || [] },
      tgfite_entradas_3produtos: { erro: r2.erro || null, rows: r2.rows || [] },
      tgfcus_resumo_mes: { erro: r3.erro || null, rows: r3.rows || [] },
    })
  },
  $apis.requireAuth(),
)
