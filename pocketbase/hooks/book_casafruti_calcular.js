/// <reference path="../pb_data/types.d.ts" />
// BOOK CASAFRUTI — P2
// POST /backend/v1/casafruti/book-p2/calcular  { data, justificativa, forcar }
//
// Grava, para UM dia, uma linha por loja em `book_casafruti_diario`.
//
// REGRAS QUE NÃO PODEM SER AFROUXADAS
//  · só Admin (grupo "Admin" + usuário ativo) e nunca superusuário;
//  · se QUALQUER consulta ao ERP falhar, nada é gravado (sem carga parcial);
//  · a regravação do dia acontece dentro de UMA transação (apaga e insere);
//  · cada KPI usa a MESMA régua da tela "Gestão Casafruti" — conferido em
//    26/12/2026 contra as rotas de leitura:
//      faturamento  SUM(TGFCAB.VLRNOTA), TIPMOV='V', TOPs 1101/1154/1156
//                   (com o fallback do CD: 1150/1557/1109 só quando a loja
//                   não tem nota de venda no dia) — MEDIDO: 17.871.539,55
//                   contra 17.871.539,76 do card (diferença de arredondamento
//                   por loja, 0,21 no total);
//      cupons       COUNT(*) das notas da mesma régua — MEDIDO: 290.221 = card;
//      custo        SUM(QTDNEG × CUSSEMICM na data da venda); quando não há
//                   registro até a venda, o PRIMEIRO custo do mês (a régua
//                   da carga, provada produto a produto) — MEDIDO: 48,90%
//                   contra 48,90% do card;
//      perdas       1111 · SUM(TGFITE.VLRTOT) — MEDIDO: 567.537,56 = card;
//      consumo      1109 · SUM(TGFITE.VLRTOT) — MEDIDO: 131.601,27 = card;
//      despesas     TGFFIN RECDESP=-1, fora 3.00 e receitas 101/103 —
//                   MEDIDO: 7.687.040,64 = card;
//      capex        TGFFIN sob 3.00 menos 3.01 — MEDIDO: 605.674,75 = card.
//
// ARMADILHA MEDIDA AQUI: juntar TGFITE para somar VLRNOTA multiplica o valor
// do cabeçalho pelo número de itens (medi 406,7 Mi em vez de 17,8 Mi). Por
// isso faturamento/cupons saem de TGFCAB SOZINHO e a quantidade sai de uma
// consulta própria — exatamente como a rota do card faz.
routerAdd(
  'POST',
  '/backend/v1/casafruti/book-p2/calcular',
  (e) => {
    if (e.hasSuperuserAuth()) return e.forbiddenError('Use um usuário Admin do PGE.')
    if (!e.auth || !e.auth.getBool('ativo'))
      return e.forbiddenError('Acesso restrito ao grupo Admin.')
    const grupo = $app.findRecordsByFilter('grupos_permissao', 'nome = {:nome}', '', 1, 0, {
      nome: 'Admin',
    })[0]
    if (!grupo || e.auth.getString('grupo_id') !== grupo.id) {
      return e.forbiddenError('Acesso restrito ao grupo Admin.')
    }

    const body = e.requestInfo().body || {}
    const data = String(body.data || '').trim()
    const forcar = body.forcar === true || String(body.forcar || '') === '1'
    const justificativa = typeof body.justificativa === 'string' ? body.justificativa.trim() : ''
    if (!justificativa || justificativa.length > 600) {
      return e.badRequestError('Informe uma justificativa de até 600 caracteres.')
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return e.badRequestError('Informe data=AAAA-MM-DD.')
    const p = data.split('-').map(Number)
    const alvo = new Date(Date.UTC(p[0], p[1] - 1, p[2]))
    if (
      alvo.getUTCFullYear() !== p[0] ||
      alvo.getUTCMonth() !== p[1] - 1 ||
      alvo.getUTCDate() !== p[2]
    ) {
      return e.badRequestError('Data inexistente.')
    }
    const agora = new Date(Date.now() - 3 * 3600 * 1000)
    const hoje = new Date(Date.UTC(agora.getUTCFullYear(), agora.getUTCMonth(), agora.getUTCDate()))
    if (alvo >= hoje)
      return e.badRequestError('O Book só calcula dia já encerrado (D-1 ou anterior).')

    const existentes = []
    for (let off = 0; ; off += 200) {
      const lote = $app.findRecordsByFilter(
        'book_casafruti_diario',
        'data_ref = {:d}',
        'codemp',
        200,
        off,
        {
          d: data,
        },
      )
      for (const r of lote) existentes.push(r)
      if (lote.length < 200) break
    }
    if (existentes.length && !forcar) {
      return e.json(200, {
        ok: true,
        data_ref: data,
        ja_calculado: true,
        linhas: existentes.length,
        aviso: 'O dia já está calculado. Use forcar=1 para recalcular.',
      })
    }

    const edgeUrl = $secrets.get('PGE_EDGE_URL') || ''
    const edgeSecret = $secrets.get('PGE_PROXY_SECRET') || ''
    if (!edgeUrl || !edgeSecret)
      return e.json(502, { ok: false, erro: 'Proxy Sankhya não configurado.' })
    let cred = null
    try {
      const cfg = $app.findFirstRecordByFilter(
        'integracoes_config',
        "integracao = 'sankhya_casafruti'",
      )
      if (cfg) {
        let cc = {}
        const sCfg = cfg.getString('config')
        if (sCfg) cc = JSON.parse(sCfg)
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
    } catch (_) {
      cred = null
    }
    if (!cred || !cred.x_token) {
      return e.json(400, { ok: false, erro: 'X-Token da Casafruti não configurado.' })
    }

    const nTipo = function (v) {
      if (v === null || v === undefined || v === '') return null
      const x = Number(v)
      return isNaN(x) ? null : x
    }
    const t0 = Date.now()
    const rodar = function (sql) {
      try {
        const res = $http.send({
          url: edgeUrl,
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': edgeSecret },
          body: JSON.stringify({
            op: 'dbExplorer',
            empresa: 'casafruti',
            credenciais: cred,
            payload: {
              requestBody: { serviceName: 'DbExplorerSP.executeQuery', requestBody: { sql: sql } },
            },
          }),
          timeout: 165,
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

    const prox = new Date(Date.UTC(p[0], p[1] - 1, p[2] + 1)).toISOString().slice(0, 10)
    // janela por ALIAS: cada subconsulta compara a coluna do SEU alias.
    const janC =
      " >= TO_DATE('" + data + "','YYYY-MM-DD') AND C.DTNEG < TO_DATE('" + prox + "','YYYY-MM-DD') "
    const janF =
      " >= TO_DATE('" +
      data +
      "','YYYY-MM-DD') AND F.DTVENC < TO_DATE('" +
      prox +
      "','YYYY-MM-DD') "
    const janX =
      " >= TO_DATE('" + data + "','YYYY-MM-DD') AND X.DTNEG < TO_DATE('" + prox + "','YYYY-MM-DD') "

    // 1) FATURAMENTO E CUPONS — TGFCAB sozinho, régua do card com fallback do CD
    const condTop =
      '  AND ( C.CODTIPOPER IN (1101, 1154, 1156) ' +
      '        OR ( C.CODTIPOPER IN (1150, 1557, 1109) ' +
      '             AND NOT EXISTS (SELECT 1 FROM TGFCAB X WHERE X.CODEMP = C.CODEMP ' +
      "                               AND X.TIPMOV = 'V' AND X.CODTIPOPER IN (1101, 1154, 1156) " +
      '                               AND X.DTNEG' +
      janX +
      ' ) ) ) '
    const rFat = rodar(
      'SELECT C.CODEMP, COUNT(*) CUP, ROUND(SUM(C.VLRNOTA),2) FAT ' +
        'FROM TGFCAB C ' +
        "WHERE C.TIPMOV = 'V' AND C.DTNEG" +
        janC +
        condTop +
        'GROUP BY C.CODEMP ORDER BY C.CODEMP',
    )
    if (rFat.erro) return e.json(502, { ok: false, erro: 'faturamento do dia: ' + rFat.erro })

    // 1b) TIPO DA EMPRESA — a tela separa LOJA de CD por este critério:
    //     LOJA = emitiu nota de venda (TOP 1101/1154/1156) no mês;
    //     CD   = fatura, mas não vende. O CD NUNCA entra no denominador do
    //            CMV nem no total de lojas — na tela ele tem bloco próprio.
    //     (desempenho.js: `ehLoja = !!tem1154[k]`, medido 26/12.)
    const mesRef = data.slice(0, 7)
    const rLoja = rodar(
      'SELECT DISTINCT C.CODEMP FROM TGFCAB C ' +
        "WHERE C.TIPMOV = 'V' AND C.CODTIPOPER IN (1101,1154,1156) " +
        "  AND C.DTNEG >= TO_DATE('" +
        mesRef +
        "-01','YYYY-MM-DD') " +
        "  AND C.DTNEG < ADD_MONTHS(TO_DATE('" +
        mesRef +
        "-01','YYYY-MM-DD'),1) " +
        'ORDER BY 1',
    )
    if (rLoja.erro) return e.json(502, { ok: false, erro: 'tipo da empresa: ' + rLoja.erro })
    const ehLoja = {}
    for (const row of rLoja.rows || []) {
      const ce = nTipo(row[0])
      if (ce !== null) ehLoja[String(ce)] = true
    }

    // 2) QUANTIDADE — mesma régua, agora com TGFITE (só QTDNEG é somado)
    const rQtd = rodar(
      'SELECT C.CODEMP, ROUND(SUM(I.QTDNEG),3) QTD ' +
        'FROM TGFCAB C JOIN TGFITE I ON I.NUNOTA = C.NUNOTA ' +
        "WHERE C.TIPMOV = 'V' AND C.DTNEG" +
        janC +
        condTop +
        'GROUP BY C.CODEMP ORDER BY C.CODEMP',
    )
    if (rQtd.erro) return e.json(502, { ok: false, erro: 'quantidade do dia: ' + rQtd.erro })

    // 3) CUSTO DO DIA — QTDNEG × CUSSEMICM válido na data da venda
    //
    // VENDA ANTES DO PRIMEIRO CUSTO (corrigido em 26/12/2026, autorizado pelo dono)
    // =====================================================================
    // O `NVL(..., 0)` transformava AUSÊNCIA DE CUSTO em ZERO. Medido em
    // nov/2026: 1.168 itens na rede sem custo na data, e na loja 8 dois
    // produtos explicavam 99,6% da diferença —
    //   produto 1079 vendeu em 14 e 16/11, primeiro TGFCUS em 18/11
    //   produto 20860 vendeu em 28/11, primeiro TGFCUS em 30/11
    // O card lia R$ 129,65 e R$ 12,90; o Book gravava R$ 0,00 para os dois.
    //
    // A FUNÇÃO DO ERP NÃO SERVE PARA ISSO — medido, não suposto:
    // `CFSA_GET_CUS_MED_SEM_ICMS(P_CODROD, P_DATA, P_CODEMP, P_CONTROLE)`
    // (assinatura lida de USER_ARGUMENTS) devolve NULL para o produto 1079 em
    // qualquer data do evento, com 'S', 'N' e NULL no controle. Não é o
    // caminho.
    //
    // O QUE A CARGA REALMENTE FAZ, provado pelo valor: o unitário que ela
    // gravou para 1079 (R$ 64,43984) é EXATAMENTE o custo de 18/11 — o
    // primeiro registro do produto NAQUELE MÊS. Ou seja: quando não há custo
    // até a venda, ela usa o primeiro custo do mês, para frente, e não zero.
    // Reproduzido em SQL e conferido na loja 8: R$ 914.148,67 com a regra
    // contra R$ 914.082,92 gravados pela carga (o resto é arredondamento por
    // produto); o Book dava R$ 913.940,18.
    const rCusto = rodar(
      'SELECT C.CODEMP, ROUND(SUM(I.QTDNEG * NVL( ( ' +
        '   SELECT MAX(K.CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY K.DTATUAL) FROM TGFCUS K ' +
        '   WHERE K.CODPROD = I.CODPROD AND K.CODEMP = C.CODEMP AND K.DTATUAL <= C.DTNEG ), ( ' +
        '   SELECT MIN(K.CUSSEMICM) KEEP (DENSE_RANK FIRST ORDER BY K.DTATUAL) FROM TGFCUS K ' +
        '   WHERE K.CODPROD = I.CODPROD AND K.CODEMP = C.CODEMP AND K.DTATUAL > C.DTNEG ' +
        '   AND K.DTATUAL <= LAST_DAY(C.DTNEG) ) )),2) CUSTO ' +
        'FROM TGFCAB C JOIN TGFITE I ON I.NUNOTA = C.NUNOTA ' +
        "WHERE C.TIPMOV = 'V' AND C.CODTIPOPER IN (1101,1154,1156) AND C.DTNEG" +
        janC +
        'GROUP BY C.CODEMP ORDER BY C.CODEMP',
    )
    if (rCusto.erro) return e.json(502, { ok: false, erro: 'custo do dia: ' + rCusto.erro })

    // 4) PERDAS (1111) E CONSUMO (1109) — SUM(VLRTOT), a régua do card
    const rPC = rodar(
      'SELECT C.CODEMP, C.CODTIPOPER, ROUND(SUM(I.VLRTOT),2) V ' +
        'FROM TGFCAB C JOIN TGFITE I ON I.NUNOTA = C.NUNOTA ' +
        "WHERE C.TIPMOV = 'V' AND C.CODTIPOPER IN (1109,1111) AND C.DTNEG" +
        janC +
        'GROUP BY C.CODEMP, C.CODTIPOPER ORDER BY C.CODEMP',
    )
    if (rPC.erro) return e.json(502, { ok: false, erro: 'perdas/consumo do dia: ' + rPC.erro })

    // 5) DESPESAS — composição idêntica à do card (fora 3.00 e receitas 101/103)
    const rDesp = rodar(
      'SELECT F.CODEMP, ROUND(SUM(F.VLRDESDOB),2) V FROM TGFFIN F ' +
        'WHERE F.DTVENC' +
        janF +
        ' AND F.CODNAT IS NOT NULL AND F.RECDESP = -1 ' +
        " AND (F.PROVISAO IS NULL OR F.PROVISAO != 'S') AND F.VLRDESDOB > 0 " +
        ' AND F.CODNAT NOT IN ( SELECT X.CODNAT FROM TGFNAT X WHERE X.CODNAT = 3000000 ' +
        '   OR X.CODNATPAI = 3000000 ' +
        '   OR X.CODNATPAI IN (SELECT Y.CODNAT FROM TGFNAT Y WHERE Y.CODNATPAI = 3000000) ' +
        '   OR X.CODNATPAI IN (SELECT Z.CODNAT FROM TGFNAT Z WHERE Z.CODNATPAI IN ' +
        '        (SELECT W.CODNAT FROM TGFNAT W WHERE W.CODNATPAI = 3000000)) ) ' +
        ' AND NOT ( F.CODNAT IN ( SELECT R.CODNAT FROM TGFNAT R WHERE R.CODNAT IN (1010000,1030000) ' +
        '   OR R.CODNATPAI IN (1010000,1030000) ' +
        '   OR R.CODNATPAI IN (SELECT R2.CODNAT FROM TGFNAT R2 WHERE R2.CODNATPAI IN (1010000,1030000)) ' +
        '   OR R.CODNATPAI IN (SELECT R3.CODNAT FROM TGFNAT R3 WHERE R3.CODNATPAI IN ' +
        '        (SELECT R4.CODNAT FROM TGFNAT R4 WHERE R4.CODNATPAI IN (1010000,1030000))) ) ) ' +
        'GROUP BY F.CODEMP ORDER BY F.CODEMP',
    )
    if (rDesp.erro) return e.json(502, { ok: false, erro: 'despesas do dia: ' + rDesp.erro })

    // 6) CAPEX — escopo exato do card Investimentos (3.00 menos 3.01)
    const rCapex = rodar(
      'SELECT F.CODEMP, ROUND(SUM(F.VLRDESDOB),2) V FROM TGFFIN F ' +
        'WHERE F.DTVENC' +
        janF +
        ' AND F.RECDESP = -1 ' +
        " AND (F.PROVISAO IS NULL OR F.PROVISAO != 'S') AND F.VLRDESDOB > 0 " +
        ' AND F.CODNAT IN ( SELECT N.CODNAT FROM TGFNAT N WHERE N.CODNAT = 3000000 ' +
        '   OR (N.CODNATPAI = 3000000 AND N.CODNAT <> 3010000) ' +
        '   OR (N.CODNATPAI IN (SELECT N2.CODNAT FROM TGFNAT N2 WHERE N2.CODNATPAI = 3000000 AND N2.CODNAT <> 3010000)) ' +
        '   OR (N.CODNATPAI IN ( SELECT N3.CODNAT FROM TGFNAT N3 WHERE N3.CODNATPAI IN ' +
        '        (SELECT N4.CODNAT FROM TGFNAT N4 WHERE N4.CODNATPAI = 3000000 AND N4.CODNAT <> 3010000))) ) ' +
        'GROUP BY F.CODEMP ORDER BY F.CODEMP',
    )
    if (rCapex.erro) return e.json(502, { ok: false, erro: 'capex do dia: ' + rCapex.erro })

    const n = function (v) {
      if (v === null || v === undefined || v === '') return null
      const x = Number(v)
      return isNaN(x) ? null : x
    }
    const r2 = function (v) {
      return v === null || v === undefined ? null : Math.round(v * 100) / 100
    }
    const fat = {}
    for (const row of rFat.rows || []) {
      const ce = n(row[0])
      if (ce === null) continue
      fat[String(ce)] = { cupons: n(row[1]) || 0, fat: n(row[2]) || 0 }
    }
    const qtd = {}
    for (const row of rQtd.rows || []) {
      const ce = n(row[0])
      if (ce !== null) qtd[String(ce)] = n(row[1]) || 0
    }
    const custo = {}
    for (const row of rCusto.rows || []) {
      const ce = n(row[0])
      if (ce !== null) custo[String(ce)] = n(row[1]) || 0
    }
    const perdas = {}
    const consumo = {}
    for (const row of rPC.rows || []) {
      const ce = n(row[0])
      if (ce === null) continue
      const v = n(row[2]) || 0
      if (String(n(row[1])) === '1111') perdas[String(ce)] = v
      else consumo[String(ce)] = v
    }
    const despesas = {}
    for (const row of rDesp.rows || []) {
      const ce = n(row[0])
      if (ce !== null) despesas[String(ce)] = n(row[1]) || 0
    }
    const capex = {}
    for (const row of rCapex.rows || []) {
      const ce = n(row[0])
      if (ce !== null) capex[String(ce)] = n(row[1]) || 0
    }

    // nome abreviado — a fonte única do sistema (Cadastro de Lojas)
    const nomes = {}
    try {
      for (const r of $app.findRecordsByFilter(
        'loja_abreviado',
        "empresa = 'casafruti'",
        'codigo',
        200,
        0,
      )) {
        const ce = String(r.getInt('codigo'))
        const ab = String(r.getString('abreviado') || '').trim()
        if (ce && ab) nomes[ce] = ab
      }
    } catch (_) {}
    try {
      for (const r of $app.findRecordsByFilter('casafruti_loja_tipo', '', 'codemp', 100, 0)) {
        const ce = String(r.getInt('codemp'))
        if (ce && !nomes[ce]) nomes[ce] = String(r.getString('loja') || '').trim() || 'LOJA ' + ce
      }
    } catch (_) {}

    const lojas = {}
    for (const k of Object.keys(fat)) lojas[k] = true
    for (const k of Object.keys(perdas)) lojas[k] = true
    for (const k of Object.keys(consumo)) lojas[k] = true
    for (const k of Object.keys(despesas)) lojas[k] = true
    for (const k of Object.keys(capex)) lojas[k] = true
    const linhas = []
    const fecha = new Date().toISOString()
    for (const ce of Object.keys(lojas)) {
      const f = fat[ce] || { cupons: 0, fat: 0 }
      const cu = custo[ce] === undefined ? null : custo[ce]
      const fatDia = f.fat || 0
      // Loja sem venda no dia não tem CMV %: é N/D, nunca 0%.
      const cmvPct = fatDia > 0 && cu !== null ? r2((cu / fatDia) * 100) : null
      linhas.push({
        data_ref: data,
        codemp: Number(ce),
        loja: nomes[ce] || 'LOJA ' + ce,
        /**
         * VALOR EXATO, SEM ARREDONDAR NO DIA — 26/12/2026.
         * MEDIDO: arredondar por (dia × loja) fazia a soma do mês divergir
         * R$ 0,21 do card, que arredonda por (mês × loja). Guardando o exato e
         * arredondando só na leitura, a soma fecha no centavo. O percentual
         * (cmv_pct) continua arredondado porque é exibição, não soma.
         */
        faturamento: f.fat,
        cupons: f.cupons,
        qtd: qtd[ce] || 0,
        cmv_custo: cu,
        cmv_pct: cmvPct,
        perdas: perdas[ce] || 0,
        consumo: consumo[ce] || 0,
        despesas: despesas[ce] || 0,
        capex: capex[ce] || 0,
        eh_loja: ehLoja[ce] === true,
        fonte: 'TGFCAB/TGFITE/TGFCUS/TGFFIN · mesma régua da tela Gestão Casafruti',
        calculado_em: fecha,
      })
    }
    linhas.sort(function (a, b) {
      return a.codemp - b.codemp
    })

    let gravadas = 0
    $app.runInTransaction((app) => {
      const antigos = []
      for (let off = 0; ; off += 200) {
        const lote = app.findRecordsByFilter(
          'book_casafruti_diario',
          'data_ref = {:d}',
          'id',
          200,
          off,
          {
            d: data,
          },
        )
        for (const r of lote) antigos.push(r)
        if (lote.length < 200) break
      }
      for (const r of antigos) app.delete(r)
      const col = app.findCollectionByNameOrId('book_casafruti_diario')
      for (const l of linhas) {
        const rec = new Record(col)
        for (const k of Object.keys(l)) rec.set(k, l[k])
        app.save(rec)
        gravadas++
      }
      const audit = new Record(app.findCollectionByNameOrId('book_casafruti_auditoria'))
      audit.set('usuario', e.auth.id)
      audit.set('acao', 'calcular_dia')
      audit.set('justificativa', justificativa)
      audit.set('alteracoes', {
        antes: null,
        depois: { data_ref: data, linhas: gravadas, forcar: forcar },
      })
      app.save(audit)
    })

    return e.json(200, {
      ok: true,
      data_ref: data,
      ja_calculado: false,
      linhas: gravadas,
      tempo_ms: Date.now() - t0,
    })
  },
  $apis.requireAuth('users'),
)
