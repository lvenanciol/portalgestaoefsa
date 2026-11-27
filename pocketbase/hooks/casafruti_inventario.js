// ============================================================================
// CASAFRUTI — INVENTÁRIO (divergência por produto e dia)
// GET /backend/v1/casafruti/inventario?ano=2026&mes=11[&empresa=1]
//
// REGRAS DEFINIDAS PELO DONO (26/11/2026)
//  1) No banco CASAFRUTI cada EMPRESA (CODEMP) é uma loja. Não existe a
//     hierarquia rede/bandeira/supervisor do banco Extrafruti.
//  2) A Casafruti faz UM inventário por mês. Portanto o card e a tela de
//     detalhe mostram SEMPRE O ÚLTIMO INVENTÁRIO EXISTENTE — mesmo que ele
//     esteja fora do mês filtrado. O mês filtrado serve para os demais
//     números, não para escolher o inventário.
//  3) Custo por CFSA_GET_CUSTO_MEDIO_GER (mesma função do ERP).
//
// A SQL é a do ERP, obtida do dono. Aqui ela recebe os parâmetros por
// interpolação segura (datas montadas por nós, nunca vindas cruas do request;
// IDs numéricos validados por Number()).
// ============================================================================

routerAdd(
  'GET',
  '/backend/v1/casafruti/inventario',
  (e) => {
    const auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória.')

    const q = e.requestInfo().query || {}
    const ano = parseInt(String(q.ano || ''), 10)
    const mes = parseInt(String(q.mes || ''), 10)
    if (!ano || !mes || mes < 1 || mes > 12) {
      return e.badRequestError('Informe ano e mes (1-12).')
    }
    // CODEMP: no banco Casafruti cada empresa é uma loja. Vazio = todas.
    const empRaw = String(q.empresa || '').trim()
    const empresas = empRaw
      ? empRaw
          .split(',')
          .map((x) => parseInt(x, 10))
          .filter((x) => !isNaN(x) && x > 0)
      : []
    const filtroEmp = empresas.length
      ? empresas.join(',')
      : '1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30'

    // ------------------------------------------------------------------
    // PERÍODO: a SQL recebe :PERIODO mas a REGRA é "último inventário".
    // Em vez de filtrar por mês (que devolveria vazio quando o inventário
    // não caiu no mês), abro a janela para 24 meses atrás e deixo a SQL
    // pegar o que existir; depois seleciono as linhas da ÚLTIMA DATA
    // (DTCONTAGEM máxima) por empresa. É isso que "sempre o último
    // inventário" significa na prática.
    // ------------------------------------------------------------------
    const mm = String(mes).padStart(2, '0')
    const mmFim = mes === 12 ? '01' : String(mes + 1).padStart(2, '0')
    const anoFim = mes === 12 ? ano + 1 : ano
    // janela ampla para trás: garante achar o último inventário mesmo que
    // tenha sido feito meses antes do filtro
    const iniJanela = "TO_DATE('01/" + mm + '/' + (ano - 2) + "','DD/MM/YYYY')"
    const fimJanela = "TO_DATE('01/" + mmFim + '/' + anoFim + "','DD/MM/YYYY')"

    const edgeUrl = $secrets.get('PGE_EDGE_URL') || ''
    const edgeSecret = $secrets.get('PGE_PROXY_SECRET') || ''
    if (!edgeUrl || !edgeSecret) {
      return e.json(502, { ok: false, erro: 'Proxy Sankhya não configurado.' })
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
            payload: {
              requestBody: { serviceName: 'DbExplorerSP.executeQuery', requestBody: { sql: sql } },
            },
          }),
          timeout: 150,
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

    // ------------------------------------------------------------------
    // SQL DO ERP — com o recorte do ÚLTIMO INVENTÁRIO aplicado.
    //
    // Mantive a estrutura original (CTEs MATERIALIZE, FULL OUTER JOIN das
    // sequências 1 e 2, ajustes 1500/1502, custo por CFSA_GET_CUSTO_MEDIO_GER)
    // e acrescentei apenas a lista fechada de episódios de inventário:
    // MAX(DTCONTAGEM) por empresa dentro da janela.
    // ------------------------------------------------------------------
    const SQL =
      'WITH BASE_CTE AS ( ' +
      '  SELECT S.CODEMP, S.DTREF, S.CODPROD, NVL(S.QTDEST,0) AS QTDESTSD, NVL(I.QTDEST,0) AS QTDINV ' +
      '  FROM ( ' +
      '    SELECT CTE.CODEMP, CTE.DTCONTAGEM AS DTREF, CTE.CODPROD, SUM(CTE.QTDEST) AS QTDEST ' +
      '    FROM TGFCTE CTE ' +
      '    WHERE CTE.CODEMP IN (' +
      filtroEmp +
      ') ' +
      '      AND CTE.DTCONTAGEM BETWEEN ' +
      iniJanela +
      ' AND ' +
      fimJanela +
      ' ' +
      '      AND CTE.SEQUENCIA = 1 ' +
      '    GROUP BY CTE.CODEMP, CTE.DTCONTAGEM, CTE.CODPROD ' +
      '  ) S ' +
      '  FULL OUTER JOIN ( ' +
      '    SELECT CTE.CODEMP, CTE.DTCONTAGEM AS DTREF, CTE.CODPROD, SUM(CTE.QTDEST) AS QTDEST ' +
      '    FROM TGFCTE CTE ' +
      '    WHERE CTE.CODEMP IN (' +
      filtroEmp +
      ') ' +
      '      AND CTE.DTCONTAGEM BETWEEN ' +
      iniJanela +
      ' AND ' +
      fimJanela +
      ' ' +
      '      AND CTE.SEQUENCIA = 2 ' +
      '    GROUP BY CTE.CODEMP, CTE.DTCONTAGEM, CTE.CODPROD ' +
      '  ) I ON I.CODEMP = S.CODEMP AND I.DTREF = S.DTREF AND I.CODPROD = S.CODPROD ' +
      '), ' +
      // só a ÚLTIMA data de contagem por empresa
      // CADA EMPRESA TEM SUA PRÓPRIA DATA (dono, 27/11/2026): o MAX é por
      // CODEMP, então cada loja mostra o último inventário dela — não uma
      // data única para todo o grupo.
      'ULT AS ( ' +
      '  SELECT CODEMP, MAX(DTREF) AS DTULT FROM BASE_CTE GROUP BY CODEMP ' +
      '), ' +
      'BASE_FILTRADA AS ( ' +
      '  SELECT B.* FROM BASE_CTE B JOIN ULT U ON U.CODEMP = B.CODEMP AND U.DTULT = B.DTREF ' +
      '), ' +
      'MOV_AJUSTE AS ( ' +
      '  SELECT CAB.CODEMP, CAB.DTNEG AS DTREF, ITE.CODPROD, ' +
      "         SUM(CASE CAB.TIPMOV WHEN 'C' THEN ITE.QTDNEG WHEN 'V' THEN ITE.QTDNEG * -1 ELSE 0 END) AS AJUSTE_QTD " +
      '  FROM TGFCAB CAB ' +
      '  JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
      '  JOIN BASE_FILTRADA B ON B.CODEMP = CAB.CODEMP AND B.DTREF = CAB.DTNEG AND B.CODPROD = ITE.CODPROD ' +
      '  WHERE CAB.CODEMP IN (' +
      filtroEmp +
      ') ' +
      '    AND CAB.CODTIPOPER IN (1500, 1502) ' +
      "    AND CAB.TIPMOV IN ('C', 'V') " +
      '    AND ITE.CODPROD NOT IN (2002479) ' +
      '  GROUP BY CAB.CODEMP, CAB.DTNEG, ITE.CODPROD ' +
      '), ' +
      'DADOS_PROD AS ( ' +
      '  SELECT B.CODEMP, B.DTREF, B.CODPROD, PRO.DESCRPROD, ' +
      '         GRUPAI.CODGRUPOPROD AS CODGRUPAI, GRUPAI.DESCRGRUPOPROD AS DESCRGRUPAI, ' +
      '         GRU.CODGRUPOPROD, GRU.DESCRGRUPOPROD ' +
      '  FROM BASE_FILTRADA B ' +
      '  JOIN TGFPRO PRO ON PRO.CODPROD = B.CODPROD ' +
      '  JOIN TGFGRU GRU ON GRU.CODGRUPOPROD = PRO.CODGRUPOPROD ' +
      '  JOIN TGFGRU GRUPAI ON GRUPAI.CODGRUPOPROD = GRU.CODGRUPAI ' +
      '  WHERE GRU.CODGRUPOPROD NOT IN (130300, 150800) ' +
      '), ' +
      'CUSTO_DIA AS ( ' +
      '  SELECT B.CODEMP, B.DTREF, B.CODPROD, ' +
      '         CFSA_GET_CUSTO_MEDIO_GER(B.CODPROD, B.DTREF, B.CODEMP, NULL) AS CUSTO_UNIT ' +
      '  FROM BASE_FILTRADA B ' +
      ') ' +
      'SELECT B.CODEMP, B.DTREF AS DTNEG, B.CODPROD, DP.DESCRPROD, ' +
      // RAZAOABREV vem do TSIEMP: é o nome que identifica ADM/CD/loja.
      '       (SELECT RAZAOABREV FROM SANKHYA.TSIEMP E WHERE E.CODEMP = B.CODEMP) AS EMPRESA_NOME, ' +
      '       DP.CODGRUPAI, DP.DESCRGRUPAI, DP.CODGRUPOPROD, DP.DESCRGRUPOPROD, ' +
      '       B.QTDESTSD, B.QTDINV, ' +
      '       (B.QTDESTSD + NVL(MA.AJUSTE_QTD,0)) AS SALDO_FINAL_QTD, ' +
      '       NVL(CD.CUSTO_UNIT,0) AS CUSTO_UNIT, ' +
      '       B.QTDESTSD * NVL(CD.CUSTO_UNIT,0) AS VAL_ESTOQUE_ANTES_AJUSTE, ' +
      '       (B.QTDINV - B.QTDESTSD) AS DIV_QTD, ' +
      '       (B.QTDINV - B.QTDESTSD) * NVL(CD.CUSTO_UNIT,0) AS DIV_VALOR, ' +
      '       (B.QTDESTSD + NVL(MA.AJUSTE_QTD,0)) * NVL(CD.CUSTO_UNIT,0) AS VAL_ESTOQUE_APOS_AJUSTE ' +
      'FROM BASE_FILTRADA B ' +
      'JOIN DADOS_PROD DP ON DP.CODEMP = B.CODEMP AND DP.DTREF = B.DTREF AND DP.CODPROD = B.CODPROD ' +
      'LEFT JOIN MOV_AJUSTE MA ON MA.CODEMP = B.CODEMP AND MA.DTREF = B.DTREF AND MA.CODPROD = B.CODPROD ' +
      'LEFT JOIN CUSTO_DIA CD ON CD.CODEMP = B.CODEMP AND CD.DTREF = B.DTREF AND CD.CODPROD = B.CODPROD ' +
      'ORDER BY B.CODEMP, B.DTREF, DIV_VALOR DESC, DP.DESCRPROD'

    const r = rodar(SQL)
    if (r.erro) return e.json(502, { ok: false, erro: r.erro })

    // ------------------------------------------------------------------
    // EXCLUIR AS ADMINISTRATIVAS (dono, 27/11/2026):
    // "Para fins de inventários exclua somente os ADM's. CD's possuem
    //  inventários também."
    //
    // O critério é o NOME da empresa (TSIEMP.RAZAOABREV), não uma lista de
    // códigos: assim, se abrirem uma nova ADM, ela sai do card sem mexer
    // no código. CD, loja e qualquer outra entram normalmente.
    // ------------------------------------------------------------------
    const ehAdm = function (razao) {
      const t = String(razao || '')
        .toUpperCase()
        .trim()
      // pega "ADM RJ", "ADM ES", "ADMINISTRATIVA", "ADM" etc.
      return t === 'ADM' || t.indexOf('ADM ') === 0 || t.indexOf('ADMINISTRAT') === 0
    }

    const linhas = (r.rows || []).map(function (row) {
      return {
        codemp: n(row[0]),
        dtnneg: row[1] ? String(row[1]).slice(0, 10) : null,
        codprod: n(row[2]),
        descrprod: row[3] ? String(row[3]) : '',
        empresa_nome: row[4] ? String(row[4]) : '', // RAZAOABREV
        codgrupai: n(row[5]),
        descrgrupai: row[6] ? String(row[6]) : '',
        codgrupo: n(row[7]),
        descrgrupo: row[8] ? String(row[8]) : '',
        qtd_sistema: n(row[9]),
        qtd_inventario: n(row[10]),
        saldo_final: n(row[11]),
        custo_unit: n(row[12]),
        val_estoque_antes: n(row[13]),
        div_qtd: n(row[14]),
        div_valor: n(row[15]),
        val_estoque_apos: n(row[16]),
      }
    })

    // resumo por empresa (cada empresa = uma loja)
    // As ADM's são descartadas AQUI (critério do dono); CD's entram normalmente.
    const porEmp = {}
    let admIgnoradas = []
    for (const l of linhas) {
      if (ehAdm(l.empresa_nome)) {
        if (admIgnoradas.indexOf(l.empresa_nome) < 0) admIgnoradas.push(l.empresa_nome)
        continue
      }
      const k = String(l.codemp)
      if (!porEmp[k]) {
        porEmp[k] = {
          codemp: l.codemp,
          empresa: l.empresa_nome,
          data: l.dtnneg,
          itens: 0,
          qtd_sistema: 0,
          qtd_inventario: 0,
          div_qtd: 0,
          div_valor: 0,
          val_estoque: 0,
          com_divergencia: 0,
        }
      }
      const s = porEmp[k]
      s.itens++
      s.qtd_sistema += l.qtd_sistema || 0
      s.qtd_inventario += l.qtd_inventario || 0
      s.div_qtd += l.div_qtd || 0
      s.div_valor += l.div_valor || 0
      s.val_estoque += l.val_estoque_apos || 0
      if (Math.abs(l.div_qtd || 0) > 0.0001) s.com_divergencia++
    }
    const resumo = Object.keys(porEmp).map(function (k) {
      const s = porEmp[k]
      s.div_valor = Math.round(s.div_valor * 100) / 100
      s.val_estoque = Math.round(s.val_estoque * 100) / 100
      return s
    })

    // cada empresa tem a própria data: a "última" global é só referência
    let ultimaGlobal = null
    for (const s of resumo) {
      if (s.data && (!ultimaGlobal || s.data > ultimaGlobal)) ultimaGlobal = s.data
    }

    // linhas efetivamente exibidas (sem ADM)
    const linhasOk = linhas.filter(function (l) {
      return !ehAdm(l.empresa_nome)
    })

    return e.json(200, {
      ok: true,
      empresa: 'Casafruti',
      // a maior data entre as empresas (cada uma tem a sua)
      ultima_data: ultimaGlobal,
      total_empresas: resumo.length,
      total_linhas: linhasOk.length,
      adm_ignoradas: admIgnoradas,
      resumo: resumo,
      linhas: linhasOk,
    })
  },
  $apis.requireAuth(),
)
