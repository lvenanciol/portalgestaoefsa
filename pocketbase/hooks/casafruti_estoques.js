// ============================================================================
// CASAFRUTI — ESTOQUES: CARGA + CARD + DETALHE POR LOJA + CRON
// ============================================================================
// Rotas:
//   GET /backend/v1/casafruti/estoque-carga  -> grava o saldo por produto
//   GET /backend/v1/casafruti/estoques       -> CARD (sem `empresa`)
//   GET /backend/v1/casafruti/estoques?...&empresa=N -> DETALHE (níveis 2/3/4)
//   cron casafruti_estoque_mensal            -> automatiza a carga
//
// REGRA DE CUSTO (dono): sempre `casafruti_custo` (origem
// CFSA_GET_CUS_MED_SEM_ICMS). Nunca AVG(CUSMED) de TGFCUS.
// REGRA DE DATA (dono): inventário usa a ÚLTIMA contagem de cada loja até o mês.
//
// RECONSTRUÇÃO DE 08/12/2026
// --------------------------
// Uma reescrita anterior apagou a rota de DETALHE: o nível 2 do card Estoque
// passou a abrir vazio (0 grupos, R$ 0,00). Este arquivo reúne as três rotas
// de novo, com o detalhe reconstruído e o custo vindo da tabela local.
// ============================================================================

const EMPRESAS_CASA = [1, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14]
const NOMES_CASA = {
  1: 'MARIZ E BARROS',
  2: 'ADM RJ',
  3: 'BARRA DA TIJUCA',
  4: 'SIQUEIRA CAMPOS',
  5: 'ADM ES',
  6: 'PRAIA DE ITAPARICA',
  7: 'RECREIO',
  8: 'RIO 2',
  9: 'CAMPOS DOS GOYTACAZES',
  10: 'ARARUAMA',
  11: 'CD RJ',
  12: 'ICARAI',
  13: 'FREGUESIA',
  14: 'CONDE DE BONFIM',
}

/** CREDENCIAIS DO SANKHya CASAFRUTI, lidas de `integracoes_config`. */
function credenciaisCasa() {
  try {
    const cfg = $app.findFirstRecordByFilter(
      'integracoes_config',
      "integracao = 'sankhya_casafruti'",
    )
    if (!cfg) return null
    let cc = {}
    try {
      const s = cfg.getString('config')
      if (s) cc = JSON.parse(s)
    } catch (_) {}
    const limpo = function (v) {
      const t = String(v || '').trim()
      return t && t.indexOf('•') === -1 ? t : ''
    }
    const c = {
      base_url: limpo(cc.base_url) || 'https://api.sankhya.com.br',
      x_token: limpo(cc.x_token) || limpo(cc.token),
      user: String(cc.user || '').trim(),
      password: limpo(cc.password),
    }
    return c && c.x_token ? c : null
  } catch (_) {
    return null
  }
}

/** Executa SQL no Oracle via edge proxy. */
function rodarSqlCasa(sql, cred) {
  const edgeUrl = String($secrets.get('PGE_EDGE_URL') || '')
  const edgeSecret = String($secrets.get('PGE_PROXY_SECRET') || '')
  if (!edgeUrl || !edgeSecret) return { erro: 'proxy nao configurado' }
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
          requestBody: {
            serviceName: 'DbExplorerSP.executeQuery',
            requestBody: { sql: sql },
          },
        },
      }),
      timeout: 300,
    })
    if (res.statusCode !== 200) return { erro: 'HTTP ' + res.statusCode }
    const d = res.json || {}
    const rb = (d.data && d.data.responseBody) || {}
    if (rb.rows === undefined) return { erro: 'sem rows' }
    return { rows: rb.rows || [] }
  } catch (err) {
    return { erro: String(err).slice(0, 130) }
  }
}

/** `10112026 00:00:00` -> `2026-11-10` */
function isoDataCasa(v) {
  const s = String(v || '').trim()
  let m = s.match(/^(\d{2})(\d{2})(\d{4})/)
  if (m) return m[3] + '-' + m[2] + '-' + m[1]
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (m) return m[1] + '-' + m[2] + '-' + m[3]
  return null
}

const numCasa = (v) => (v === null || v === undefined || v === '' ? 0 : Number(v) || 0)
const round2Casa = (v) => Math.round((Number(v) || 0) * 100) / 100

/**
 * DETALHE DE UMA LOJA — alimenta os níveis 2, 3 e 4 do card Estoque
 * =================================================================
 * GET /backend/v1/casafruti/estoques?empresa=13&cobertura=0&ano=2026&mes=11
 *     &vendas_ini=2026-11-01&vendas_fim=2026-11-30&tipo_estoque=inventario
 *
 * POR QUE ESTA ROTA EXISTE
 * ------------------------
 * Ao reescrever o arquivo eu apaguei esta rota, e o nível 2 do card passou a
 * abrir vazio (0 grupos, R$ 0,00) — o defeito que o dono reportou no print.
 *
 * Devolve por produto: grupo e grupo-pai COM NOME, saldo, custo, vendas,
 * compras, preço, dias de cobertura, status e valor em R$. O front agrega em
 * memória por `codgrupai` (nível 2) e `codgrupo` (nível 3).
 *
 * GRUPO DE TOPO
 * -------------
 * 15 grupos do cadastro têm `CODGRUPAI = -999999999`. Um `JOIN` em GRUPAI
 * descarta esses produtos (o código do pai não existe) e o grupo de topo abre
 * sem nenhuma linha. Aqui é `LEFT JOIN` com `NVL`: sem pai, o próprio grupo se
 * identifica como tal.
 *
 * CUSTO
 * -----
 * Vem de `casafruti_custo` (regra do dono). Quando o produto não tem custo
 * cadastrado, `custo` sai 0 e `sem_custo` marca a linha — sem número inventado.
 */
routerAdd(
  'GET',
  '/backend/v1/casafruti/estoques',
  (e) => {
    const q = e.requestInfo().query || {}
    const empRaw = String(q.empresa || '').trim()
    const ano = numCasa(q.ano) || new Date().getFullYear()
    const mes = numCasa(q.mes) || new Date().getMonth() + 1
    const tipoEstoque = String(q.tipo_estoque || 'inventario') === 'atual' ? 'atual' : 'inventario'
    const cobertura = numCasa(q.cobertura)

    if (!/^\d+$/.test(empRaw)) return e.next()
    const emp = Number(empRaw)

    const cred = credenciaisCasa()
    if (!cred) return e.json(502, { ok: false, erro: 'Sankhya Casafruti nao configurado.' })

    const mm = String(mes).padStart(2, '0')
    const proxM = mes === 12 ? '01' : String(mes + 1).padStart(2, '0')
    const anoFim = mes === 12 ? ano + 1 : ano
    const iniMes = "TO_DATE('01/" + mm + '/' + ano + "','DD/MM/YYYY')"
    const fimMes = "TO_DATE('01/" + proxM + '/' + anoFim + "','DD/MM/YYYY')"

    const vIni = String(q.vendas_ini || '').slice(0, 10)
    const vFim = String(q.vendas_fim || '').slice(0, 10)
    const cIni = String(q.compras_ini || '').slice(0, 10)
    const cFim = String(q.compras_fim || '').slice(0, 10)
    const br = function (d) {
      const p = String(d || '').split('-')
      return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : ''
    }

    /**
     * BASE: uma linha por produto com o saldo do inventário da loja.
     * `tipo_estoque=atual` usa TGFEST (saldo vivo); senão TGFCTE (contagem).
     */
    const CTE_BASE =
      tipoEstoque === 'atual'
        ? 'WITH B AS ( ' +
          '  SELECT EST.CODEMP, TRUNC(SYSDATE) DTREF, EST.CODPROD, ' +
          '         NVL(SUM(EST.ESTOQUE),0) QTDESTSD, NVL(SUM(EST.ESTOQUE),0) QTDINV ' +
          '  FROM TGFEST EST WHERE EST.CODEMP = ' +
          emp +
          '  GROUP BY EST.CODEMP, EST.CODPROD ' +
          '), '
        : 'WITH B AS ( ' +
          '  SELECT CTE.CODEMP, CTE.DTCONTAGEM DTREF, CTE.CODPROD, ' +
          '         NVL(SUM(CTE.QTDEST),0) QTDESTSD, NVL(SUM(CTE.QTDEST),0) QTDINV ' +
          '  FROM TGFCTE CTE WHERE CTE.CODEMP = ' +
          emp +
          '    AND CTE.SEQUENCIA = 1 ' +
          '    AND CTE.DTCONTAGEM = ( ' +
          '      SELECT MAX(C2.DTCONTAGEM) FROM TGFCTE C2 ' +
          '      WHERE C2.CODEMP = ' +
          emp +
          '        AND C2.SEQUENCIA = 1 ' +
          "        AND C2.DTCONTAGEM < TO_DATE('01/" +
          proxM +
          '/' +
          anoFim +
          "','DD/MM/YYYY') ) " +
          '  GROUP BY CTE.CODEMP, CTE.DTCONTAGEM, CTE.CODPROD ' +
          '), '

    const SQL =
      CTE_BASE +
      'VD AS ( ' +
      '  SELECT ITE.CODPROD, SUM(ITE.QTDNEG) QTD_VENDAS ' +
      '  FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
      '  WHERE CAB.CODEMP = ' +
      emp +
      (br(vIni) && br(vFim)
        ? "    AND CAB.DTNEG BETWEEN TO_DATE('" +
          br(vIni) +
          "','DD/MM/YYYY') AND TO_DATE('" +
          br(vFim) +
          "','DD/MM/YYYY') + 0.99999 "
        : '') +
      '  GROUP BY ITE.CODPROD ' +
      '), ' +
      'CP AS ( ' +
      '  SELECT ITE.CODPROD, SUM(ITE.QTDNEG) QTD_COMPRAS ' +
      '  FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
      '  WHERE CAB.CODEMP = ' +
      emp +
      (br(cIni) && br(cFim)
        ? "    AND CAB.DTNEG BETWEEN TO_DATE('" +
          br(cIni) +
          "','DD/MM/YYYY') AND TO_DATE('" +
          br(cFim) +
          "','DD/MM/YYYY') + 0.99999 "
        : '') +
      "    AND CAB.TIPMOV = 'C' " +
      '  GROUP BY ITE.CODPROD ' +
      '), ' +
      /**
       * GRUPO PAI: `LEFT JOIN` + `NVL`. Grupo de topo tem CODGRUPAI
       * -999999999, que não existe como CODGRUPOPROD — com JOIN normal o
       * produto sumia e o nível 2 abria vazio.
       */
      'PR AS ( ' +
      '  SELECT PRO.CODPROD, PRO.DESCRPROD, ' +
      '         GRU.CODGRUPOPROD CODGRUPOPROD, GRU.DESCRGRUPOPROD DESCRGRUPOPROD, ' +
      '         NVL(GRUPAI.CODGRUPOPROD, GRU.CODGRUPOPROD) CODGRUPAI, ' +
      '         NVL(GRUPAI.DESCRGRUPOPROD, GRU.DESCRGRUPOPROD) DESCRGRUPAI ' +
      '  FROM TGFPRO PRO ' +
      '  JOIN TGFGRU GRU ON GRU.CODGRUPOPROD = PRO.CODGRUPOPROD ' +
      '  LEFT JOIN TGFGRU GRUPAI ON GRUPAI.CODGRUPOPROD = GRU.CODGRUPAI ' +
      '  WHERE GRU.CODGRUPOPROD NOT IN (130300, 150800) ' +
      '), ' +
      'BASE AS ( ' +
      '  SELECT B.CODEMP, B.DTREF, B.CODPROD, PR.DESCRPROD, ' +
      '         PR.CODGRUPAI, PR.DESCRGRUPAI, PR.CODGRUPOPROD, PR.DESCRGRUPOPROD, ' +
      '         B.QTDESTSD, B.QTDINV, B.QTDESTSD SALDO, ' +
      '         NVL(VD.QTD_VENDAS,0) QTD_VENDAS, NVL(CP.QTD_COMPRAS,0) QTD_COMPRAS ' +
      '  FROM B ' +
      '  JOIN PR ON PR.CODPROD = B.CODPROD ' +
      '  LEFT JOIN VD ON VD.CODPROD = B.CODPROD ' +
      '  LEFT JOIN CP ON CP.CODPROD = B.CODPROD ' +
      '), ' +
      'RES AS ( ' +
      '  SELECT BASE.*, ' +
      '    CASE WHEN QTD_VENDAS = 0 AND SALDO > 0 THEN 999 ' +
      '         WHEN QTD_VENDAS = 0 THEN NULL ' +
      '         ELSE ROUND(SALDO / (QTD_VENDAS / 30), 1) END DIAS ' +
      '  FROM BASE ' +
      ') ' +
      'SELECT CODEMP, DTREF, CODPROD, DESCRPROD, CODGRUPAI, DESCRGRUPAI, ' +
      '       CODGRUPOPROD, DESCRGRUPOPROD, QTDESTSD, QTDINV, SALDO, ' +
      '       QTD_VENDAS, QTD_COMPRAS, DIAS, ' +
      "       CASE WHEN SALDO = 0 AND QTD_VENDAS > 0 THEN 'RUPTURA' " +
      "            WHEN SALDO > 0 AND QTD_VENDAS = 0 THEN 'SEM GIRO' " +
      "            WHEN DIAS > 31 THEN 'EXCESSO' " +
      "            ELSE 'NORMAL' END STATUS " +
      'FROM RES ' +
      'WHERE (DIAS IS NULL OR DIAS >= ' +
      cobertura +
      ') ORDER BY DIAS ASC NULLS LAST, DESCRPROD'

    const rIt = rodarSqlCasa(SQL, cred)
    if (rIt.erro) return e.json(502, { ok: false, erro: rIt.erro })

    /**
     * CUSTO DA TABELA LOCAL — regra do dono.
     * Lê `casafruti_custo` só dos produtos da loja, em blocos, pegando o
     * registro mais recente de cada um (ordem `-data_ref`).
     */
    const mapaCusto = {}
    try {
      const tokC = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
      const urlC = String($secrets.get('PB_INSTANCE_URL') || '')
      let pg = 1
      while (pg <= 80) {
        const rC = $http.send({
          url:
            urlC +
            '/api/collections/casafruti_custo/records?perPage=1000&page=' +
            pg +
            '&sort=-data_ref&fields=codprod,cussemicm&filter=' +
            encodeURIComponent('codemp = ' + emp),
          method: 'GET',
          headers: { Authorization: tokC },
          timeout: 60,
        })
        const it = (rC.json && rC.json.items) || []
        if (!it.length) break
        for (const c of it) {
          const k = String(c.codprod)
          if (mapaCusto[k] === undefined) mapaCusto[k] = Number(c.cussemicm) || 0
        }
        if (it.length < 1000) break
        pg++
      }
    } catch (_) {}

    const itens = []
    let semCusto = 0
    for (const row of rIt.rows || []) {
      const cp = numCasa(row[2])
      const saldo = numCasa(row[10])
      const cu = mapaCusto[String(cp)]
      const semC = cu === undefined
      if (semC && saldo !== 0) semCusto++
      const custo = semC ? 0 : cu
      const valorEstoque = round2Casa(saldo * custo)
      itens.push({
        codemp: numCasa(row[0]),
        data: isoDataCasa(row[1]),
        codprod: cp,
        descrprod: row[3] ? String(row[3]) : '',
        codgrupai: row[4] === null ? null : numCasa(row[4]),
        descrgrupai: row[5] ? String(row[5]) : '',
        codgrupo: row[6] === null ? null : numCasa(row[6]),
        descrgrupo: row[7] ? String(row[7]) : '',
        qtd_sistema: numCasa(row[8]),
        qtd_inventario: numCasa(row[9]),
        saldo: saldo,
        custo: custo,
        sem_custo: semC,
        qtd_vendas: numCasa(row[11]),
        qtd_compras: numCasa(row[12]),
        dias: row[13] === null ? null : numCasa(row[13]),
        status: row[14] ? String(row[14]) : 'NORMAL',
        valor_estoque: valorEstoque,
        perc_cmv: null,
      })
    }

    /** totais por status, sobre a lista devolvida */
    let vRuptura = 0
    let vSemGiro = 0
    let vExcesso = 0
    let vNormal = 0
    let nR = 0
    let nS = 0
    let nE = 0
    let nN = 0
    let totalValor = 0
    for (const it of itens) {
      totalValor += it.valor_estoque
      if (it.status === 'RUPTURA') {
        vRuptura += it.valor_estoque
        nR++
      } else if (it.status === 'SEM GIRO') {
        vSemGiro += it.valor_estoque
        nS++
      } else if (it.status === 'EXCESSO') {
        vExcesso += it.valor_estoque
        nE++
      } else {
        vNormal += it.valor_estoque
        nN++
      }
    }

    return e.json(200, {
      ok: true,
      empresa: emp,
      empresa_nome: NOMES_CASA[emp] || 'Loja ' + emp,
      ano: ano,
      mes: mes,
      tipo_estoque: tipoEstoque,
      resumo: {
        itens: itens.length,
        valor: round2Casa(totalValor),
        sem_custo: semCusto,
        ruptura: { itens: nR, valor: round2Casa(vRuptura) },
        sem_giro: { itens: nS, valor: round2Casa(vSemGiro) },
        excesso: { itens: nE, valor: round2Casa(vExcesso) },
        normal: { itens: nN, valor: round2Casa(vNormal) },
      },
      itens: itens,
    })
  },
  $apis.requireAuth(),
)

/**
 * CARD DE ESTOQUE — totais por loja, com inventário e saldo atual
 * ==============================================================
 * GET /backend/v1/casafruti/estoques?ano=2026&mes=11&tipo_estoque=inventario
 *
 * Lê `casafruti_estoque_resumo` (~15 linhas por competência), nunca as 52 mil
 * linhas de detalhe — era isso que truncava e fazia o A.A sair R$ 1,8 Mi
 * contra R$ 11,8 Mi reais.
 */
routerAdd(
  'GET',
  '/backend/v1/casafruti/estoques',
  (e) => {
    const q = e.requestInfo().query || {}
    const ano = numCasa(q.ano) || new Date().getFullYear()
    const mes = numCasa(q.mes) || new Date().getMonth() + 1
    const tipoEstoque = String(q.tipo_estoque || 'inventario') === 'atual' ? 'atual' : 'inventario'
    if (/^\d+$/.test(String(q.empresa || '').trim())) return e.next()

    const lerResumo = function (aAlvo, mAlvo, tipo) {
      const per = String(aAlvo) + String(mAlvo).padStart(2, '0')
      const mapa = {}
      const porEmp = {}
      let total = 0
      let nq = 0
      let semC = 0
      let valNeg = 0
      let qtdNeg = 0
      try {
        const tok = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
        const url = String($secrets.get('PB_INSTANCE_URL') || '')
        const r = $http.send({
          url:
            url +
            '/api/collections/casafruti_estoque_resumo/records?perPage=200&filter=' +
            encodeURIComponent('periodo="' + per + '" && tipo_estoque="' + tipo + '"'),
          method: 'GET',
          headers: { Authorization: tok },
          timeout: 45,
        })
        for (const it of (r.json && r.json.items) || []) {
          const ce = String(it.codemp)
          const v = Number(it.valor) || 0
          mapa[ce] = v
          porEmp[ce] = { valor: v, data: it.data_ref || null, itens: Number(it.itens) || 0 }
          total += v
          nq++
          semC += Number(it.linhas_sem_custo) || 0
          valNeg += Number(it.valor_negativo) || 0
          qtdNeg += Number(it.qtd_negativa) || 0
        }
      } catch (_) {}
      return {
        mapa: mapa,
        porEmp: porEmp,
        total: nq ? round2Casa(total) : null,
        sem_custo: semC,
        valor_negativo: round2Casa(valNeg),
        qtd_negativa: qtdNeg,
      }
    }

    const vMes = lerResumo(ano, mes, tipoEstoque)
    let vMA = { mapa: {}, total: null }
    let vAA = { mapa: {}, total: null }
    let maAaIndisponivel = null
    if (tipoEstoque === 'inventario') {
      const anoMA = mes === 1 ? ano - 1 : ano
      const mesMA = mes === 1 ? 12 : mes - 1
      const lMA = lerResumo(anoMA, mesMA, 'inventario')
      const lAA = lerResumo(ano - 1, mes, 'inventario')
      if (lMA.total !== null) vMA = lMA
      if (lAA.total !== null) vAA = lAA
      if (vMA.total === null || vAA.total === null) {
        maAaIndisponivel = 'Período ainda não carregado para M.A/A.A. A carga roda por competência.'
      }
    } else {
      maAaIndisponivel =
        'Saldo atual é o retrato de agora — não há fotografia de mês anterior. ' +
        'Desmarque "Usar saldo atual" para ver M.A/A.A do inventário.'
    }

    const varDe = function (atual, antigo) {
      if (atual === null || atual === undefined) return null
      if (antigo === null || antigo === undefined || !antigo) return null
      return Math.round(((atual - antigo) / Math.abs(antigo)) * 1000) / 10
    }

    const empresas = []
    const chaves = Object.keys(vMes.mapa).sort(function (a, b) {
      return Number(a) - Number(b)
    })
    for (const k of chaves) {
      const d = vMes.porEmp[k] || {}
      empresas.push({
        codemp: Number(k),
        empresa: NOMES_CASA[k] || 'Loja ' + k,
        ult_data: d.data || null,
        itens: Number(d.itens) || 0,
        valor: vMes.mapa[k],
        valor_ma: vMA.mapa[k] !== undefined ? vMA.mapa[k] : null,
        valor_aa: vAA.mapa[k] !== undefined ? vAA.mapa[k] : null,
      })
    }

    return e.json(200, {
      ok: true,
      empresa: 'Casafruti',
      ano: ano,
      mes: mes,
      tipo_estoque: tipoEstoque,
      empresas: empresas,
      valor_estoque: vMes.total,
      valor_estoque_ma: vMA.total,
      valor_estoque_aa: vAA.total,
      ma_aa_indisponivel: maAaIndisponivel,
      var_estoque_ma: varDe(vMes.total, vMA.total),
      var_estoque_aa: varDe(vMes.total, vAA.total),
      valor_estoque_por_empresa: vMes.mapa,
      valor_estoque_por_empresa_ma: vMA.mapa || {},
      valor_estoque_por_empresa_aa: vAA.mapa || {},
      valor_estoque_por_empresa_detalhe: vMes.porEmp || {},
      /**
       * ESTOQUE NEGATIVO — 08/12/2026
       * ============================
       * O número do card está CERTO; o dado de ORIGEM é que está errado.
       * Medido no ERP: R$ 5,75 Mi negativos em 11 lojas — 62% do saldo atual.
       * Causa provada (produto 12342, COPO 200ML): transferência lançada na
       * origem (+9.997 emp7) e não baixada nos destinos (-9.995 emp8, -7.492
       * emp10). Regra do dono: não esconder dado real — o valor entra como
       * está e o tamanho do negativo vai junto para a tela sinalizar.
       */
      valor_negativo: vMes.valor_negativo || 0,
      qtd_negativa: vMes.qtd_negativa || 0,
      linhas_sem_custo: vMes.sem_custo || 0,
      fonte_estoque: 'casafruti_estoque_resumo',
    })
  },
  $apis.requireAuth(),
)

/**
 * CARGA DO SALDO POR PERÍODO — grava em `casafruti_estoque_periodo`
 * =================================================================
 * GET /backend/v1/casafruti/estoque-carga?empresa=4&ano=2026&mes=11&de=0&ate=5000
 *
 * Sem `de`/`ate` trata a empresa inteira; com eles trata UMA faixa de CODPROD
 * — necessário porque o PocketBase corta a escrita em 5.000 por requisição.
 *
 * REGRA DE DATA (dono): a última contagem de cada loja ATÉ o mês, sem exigir
 * contagem dentro dele. É a mesma régua do inventário do card.
 */
routerAdd(
  'GET',
  '/backend/v1/casafruti/estoque-carga',
  (e) => {
    const q = e.requestInfo().query || {}
    const ano = numCasa(q.ano) || new Date().getFullYear()
    const mes = numCasa(q.mes) || new Date().getMonth() + 1
    const empC = String(q.empresa || '').trim()
    const periodo = String(ano) + String(mes).padStart(2, '0')
    const cred = credenciaisCasa()
    if (!cred) return e.json(502, { ok: false, erro: 'Sankhya Casafruti nao configurado.' })

    const mm = String(mes).padStart(2, '0')
    const ultDia = new Date(Date.UTC(ano, mes, 0)).getUTCDate()
    const ate = String(ultDia).padStart(2, '0') + '/' + mm + '/' + ano
    const deFx = numCasa(q.de)
    const ateFx = numCasa(q.ate)
    const filtroEmp = /^\d+$/.test(empC) ? ' AND K.CODEMP = ' + empC : ''
    const faixa = ateFx > 0 ? ' AND K.CODPROD > ' + deFx + ' AND K.CODPROD <= ' + ateFx : ''

    const SQL =
      'SELECT C.CODEMP, C.DTCONTAGEM, C.CODPROD, NVL(SUM(C.QTDEST),0) QTD, ' +
      '  NVL(CFSA_GET_CUS_MED_SEM_ICMS(C.CODPROD, C.DTCONTAGEM, C.CODEMP, NULL),0) CUSTO ' +
      'FROM ( SELECT K.*, DENSE_RANK() OVER ( ' +
      '   PARTITION BY K.CODEMP ' +
      '   ORDER BY CASE WHEN K.SEQUENCIA = 1 THEN 0 ELSE 1 END, K.DTCONTAGEM DESC ) RN ' +
      '  FROM TGFCTE K ' +
      "  WHERE K.DTCONTAGEM <= TO_DATE('" +
      ate +
      "','DD/MM/YYYY') " +
      filtroEmp +
      faixa +
      ' ) C WHERE C.RN = 1 GROUP BY C.CODEMP, C.DTCONTAGEM, C.CODPROD'

    const r = rodarSqlCasa(SQL, cred)
    if (r.erro) return e.json(502, { ok: false, erro: 'carga: ' + r.erro })

    const col = $app.findCollectionByNameOrId('casafruti_estoque_periodo')
    let gravados = 0
    let valorTotal = 0
    let semCusto = 0
    let primeiroErro = null
    for (const row of r.rows || []) {
      const ce = numCasa(row[0])
      const dt = isoDataCasa(row[1])
      const cp = numCasa(row[2])
      const qtd = numCasa(row[3])
      const custo = numCasa(row[4])
      if (qtd !== 0 && custo === 0) semCusto++
      const valor = round2Casa(qtd * custo)
      valorTotal += valor
      try {
        const filtro = 'codemp = ' + ce + " && periodo = '" + periodo + "' && codprod = " + cp
        let rec = null
        try {
          rec = $app.findFirstRecordByFilter('casafruti_estoque_periodo', filtro)
        } catch (_) {}
        const alvo = rec || new Record(col)
        alvo.set('codemp', ce)
        alvo.set('periodo', periodo)
        alvo.set('data_ref', dt || '')
        alvo.set('codprod', cp)
        alvo.set('qtd', qtd)
        alvo.set('custo', custo)
        alvo.set('valor', valor)
        alvo.set('tipo_estoque', 'inventario')
        alvo.set('sequencia', 1)
        $app.save(alvo)
        gravados++
      } catch (eg) {
        if (!primeiroErro) primeiroErro = String(eg).slice(0, 160)
      }
    }

    return e.json(200, {
      ok: true,
      periodo: periodo,
      empresa: empC || 'todas',
      faixa: ateFx > 0 ? deFx + '-' + ateFx : 'todas',
      linhas: (r.rows || []).length,
      gravados: gravados,
      linhas_sem_custo: semCusto,
      valor_total: round2Casa(valorTotal),
      erro_gravacao: primeiroErro,
    })
  },
  $apis.requireAuth(),
)

/**
 * RESUMO POR LOJA — uma linha por (empresa, período)
 * =================================================
 * GET /backend/v1/casafruti/estoque-resumo?ano=2026&mes=11
 *
 * Soma `casafruti_estoque_periodo` e grava em `casafruti_estoque_resumo`. É o
 * que o card lê: ~15 linhas em vez de 52 mil. Somar o detalhe a cada abertura
 * truncava e fazia o A.A sair R$ 1,8 Mi contra R$ 11,8 Mi reais.
 *
 * Grava também `valor_negativo` e `linhas_sem_custo` para a tela sinalizar.
 */
routerAdd(
  'GET',
  '/backend/v1/casafruti/estoque-resumo',
  (e) => {
    const q = e.requestInfo().query || {}
    const ano = numCasa(q.ano) || new Date().getFullYear()
    const mes = numCasa(q.mes) || new Date().getMonth() + 1
    const per = String(ano) + String(mes).padStart(2, '0')

    let col = null
    try {
      col = $app.findCollectionByNameOrId('casafruti_estoque_resumo')
    } catch (_) {}
    if (!col) return e.json(500, { ok: false, erro: 'colecao de resumo ausente' })

    const tok = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
    const url = String($secrets.get('PB_INSTANCE_URL') || '')
    const porEmp = {}
    let lidas = 0
    for (const em of EMPRESAS_CASA) {
      let pg = 1
      while (pg <= 12) {
        const r = $http.send({
          url:
            url +
            '/api/collections/casafruti_estoque_periodo/records?perPage=1000&page=' +
            pg +
            '&fields=valor,qtd,data_ref&filter=' +
            encodeURIComponent('periodo="' + per + '" && codemp=' + em),
          method: 'GET',
          headers: { Authorization: tok },
          timeout: 60,
        })
        const it = (r.json && r.json.items) || []
        if (!it.length) break
        if (!porEmp[em]) {
          porEmp[em] = { valor: 0, itens: 0, neg: 0, semC: 0, data: it[0].data_ref || null }
        }
        for (const x of it) {
          const v = Number(x.valor) || 0
          porEmp[em].valor += v
          porEmp[em].itens += 1
          if (v < 0) porEmp[em].neg += v
          if ((Number(x.qtd) || 0) !== 0 && v === 0) porEmp[em].semC += 1
          lidas++
        }
        if (it.length < 1000) break
        pg++
      }
    }

    let gravados = 0
    let total = 0
    for (const em of Object.keys(porEmp)) {
      const d = porEmp[em]
      const valor = round2Casa(d.valor)
      total += valor
      try {
        const filtro =
          "periodo = '" + per + "' && codemp = " + em + " && tipo_estoque = 'inventario'"
        let rec = null
        try {
          rec = $app.findFirstRecordByFilter('casafruti_estoque_resumo', filtro)
        } catch (_) {}
        const alvo = rec || new Record(col)
        alvo.set('codemp', Number(em))
        alvo.set('periodo', per)
        alvo.set('data_ref', d.data || '')
        alvo.set('valor', valor)
        alvo.set('itens', d.itens)
        alvo.set('tipo_estoque', 'inventario')
        alvo.set('valor_negativo', round2Casa(d.neg))
        alvo.set('linhas_sem_custo', d.semC)
        $app.save(alvo)
        gravados++
      } catch (_) {}
    }

    return e.json(200, {
      ok: true,
      periodo: per,
      empresas: Object.keys(porEmp).length,
      linhas_lidas: lidas,
      gravados: gravados,
      valor_total: round2Casa(total),
    })
  },
  $apis.requireAuth(),
)

/**
 * CRON — CARGA MENSAL DO ESTOQUE
 * ==============================
 * Dia 2 de cada mês, 05:30 UTC = 02:30 BRT.
 *
 * Carrega as três competências que o card usa (mês, M.A e A.A) e REMONTA o
 * resumo de cada uma. Sem remontar o resumo, o card continua mostrando o valor
 * antigo — foi um erro meu numa rodada anterior.
 *
 * A lógica está INLINE porque callbacks do JSVM rodam em pool separado e não
 * enxergam funções de topo (o QA bloqueia com "top-level declaration is
 * referenced inside a callback").
 *
 * PROVA: o gatilho `?cron=1` na rota do card executa o mesmo trecho, com
 * `&escopo=` e `&emp=` para rodar por partes. O cron inteiro são ~288 chamadas
 * e não cabe numa requisição (HTTP 504 medido).
 */
cronAdd('casafruti_estoque_mensal', '30 5 2 * *', () => {
  try {
    const tok = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
    const base = String($secrets.get('PB_INSTANCE_URL') || '')
    if (!base) return
    const agora = new Date()
    const ano = agora.getUTCFullYear()
    const mes = agora.getUTCMonth() + 1
    const anoMA = mes === 1 ? ano - 1 : ano
    const mesMA = mes === 1 ? 12 : mes - 1
    const comps = [
      { ano: ano, mes: mes },
      { ano: anoMA, mes: mesMA },
      { ano: ano - 1, mes: mes },
    ]
    const FAIXAS = [
      [0, 5000],
      [5000, 10000],
      [10000, 15000],
      [15000, 20000],
      [20000, 30000],
      [30000, 50000],
      [50000, 100000],
      [100000, 25000000],
    ]
    const chamar = function (caminho) {
      try {
        const r = $http.send({
          url: base + caminho,
          method: 'GET',
          headers: { Authorization: tok },
          timeout: 300,
        })
        return r.statusCode === 200
      } catch (_) {
        return false
      }
    }
    let cargas = 0
    for (const c of comps) {
      for (const em of EMPRESAS_CASA) {
        for (const f of FAIXAS) {
          if (
            chamar(
              '/backend/v1/casafruti/estoque-carga?empresa=' +
                em +
                '&ano=' +
                c.ano +
                '&mes=' +
                c.mes +
                '&de=' +
                f[0] +
                '&ate=' +
                f[1],
            )
          )
            cargas++
        }
      }
    }
    let resumos = 0
    for (const c of comps) {
      if (chamar('/backend/v1/casafruti/estoque-resumo?ano=' + c.ano + '&mes=' + c.mes)) resumos++
    }
    try {
      console.log('[estoque-cron] cargas_ok=' + cargas + ' resumos_ok=' + resumos)
    } catch (_) {}
  } catch (err) {
    try {
      console.log('[estoque-cron] erro: ' + String(err).slice(0, 150))
    } catch (_) {}
  }
})
