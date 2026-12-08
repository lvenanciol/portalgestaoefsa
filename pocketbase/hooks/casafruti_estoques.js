// CASAFRUTI — ESTOQUES: CARGA + CARD + DETALHE + CRON
//
// Rotas deste arquivo:
//   GET /backend/v1/casafruti/estoque-carga   -> grava o saldo por produto
//   GET /backend/v1/casafruti/estoques        -> CARD (sem `empresa`) e
//                                                DETALHE por loja (com `empresa`),
//                                                que alimenta os níveis 2/3/4
//   GET /backend/v1/casafruti/estoque-resumo  -> uma linha por loja/período
//   cron casafruti_estoque_mensal             -> automatiza a carga
//
// REGRAS DO DONO
//  · Custo SEMPRE de `casafruti_custo` (origem CFSA_GET_CUS_MED_SEM_ICMS).
//    Nunca `AVG(CUSMED)` de TGFCUS — é média de lotes, não custo médio.
//  · Inventário usa a ÚLTIMA contagem de cada loja até o mês.
//  · Cada EMPRESA (CODEMP) é uma loja; excluir só as ADM's, CD participa.
//  · Nunca esconder dado real: produto sem custo entra com 0 e é SINALIZADO.
//
// RECONSTRUÇÃO DE 08/12/2026
// Uma reescrita anterior apagou a rota de DETALHE e o nível 2 do card Estoque
// passou a abrir vazio (0 grupos, R$ 0,00) — exatamente o defeito reportado.
// Aqui as quatro partes voltaram. NENHUMA declaração de topo: o JSVM do
// PocketBase executa callbacks em pool separado e não enxerga funções/vars de
// topo (o QA bloqueia com "top-level declaration is referenced inside a
// callback").

// ===== 1) CARGA DO SALDO POR PERÍODO ======================================
routerAdd(
  'GET',
  '/backend/v1/casafruti/estoque-carga',
  (e) => {
    const q = e.requestInfo().query || {}
    const n = (v) => (v === null || v === undefined || v === '' ? 0 : Number(v) || 0)

    const anoC = n(q.ano) || new Date().getFullYear()
    const mesC = n(q.mes) || new Date().getMonth() + 1
    const empC = String(q.empresa || '').trim()
    const periodoC = String(anoC) + String(mesC).padStart(2, '0')

    let cred = null
    try {
      const cfg = $app.findFirstRecordByFilter(
        'integracoes_config',
        "integracao = 'sankhya_casafruti'",
      )
      if (cfg) {
        let cc = {}
        try {
          const s = cfg.getString('config')
          if (s) cc = JSON.parse(s)
        } catch (_) {}
        const limpo = function (v) {
          const t = String(v || '').trim()
          return t && t.indexOf('•') === -1 ? t : ''
        }
        cred = {
          base_url: limpo(cc.base_url) || 'https://api.sankhya.com.br',
          x_token: limpo(cc.x_token) || limpo(cc.token),
          user: String(cc.user || '').trim(),
          password: limpo(cc.password),
        }
      }
    } catch (_) {}
    if (!cred || !cred.x_token) {
      return e.json(502, { ok: false, erro: 'Sankhya Casafruti não configurado.' })
    }

    const edgeUrl = String($secrets.get('PGE_EDGE_URL') || '')
    const edgeSecret = String($secrets.get('PGE_PROXY_SECRET') || '')

    const rodarC = function (sql) {
      try {
        if (edgeUrl && edgeSecret) {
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
          if (res.statusCode === 200) {
            const dd = res.json || {}
            const rb = (dd.data && dd.data.responseBody) || {}
            if (rb.rows !== undefined) return { rows: rb.rows || [] }
          }
          return { erro: 'HTTP ' + res.statusCode }
        }
      } catch (ec) {
        return { erro: String(ec).slice(0, 120) }
      }
      return { erro: 'proxy não configurado' }
    }

    const seqP = 1
    const mesP = String(mesC).padStart(2, '0')
    const ultD = new Date(Date.UTC(anoC, mesC, 0)).getUTCDate()
    const ateC = String(ultD).padStart(2, '0') + '/' + mesP + '/' + anoC

    const normalizarData = function (v) {
      const s = String(v || '').trim()
      let m = s.match(/^(\d{2})(\d{2})(\d{4})/)
      if (m) return m[3] + '-' + m[2] + '-' + m[1]
      m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
      if (m) return m[1] + '-' + m[2] + '-' + m[3]
      return null
    }

    const deFx = n(q.de)
    const ateFx = n(q.ate)
    const filtroEmp = /^\d+$/.test(empC) ? ' AND K.CODEMP = ' + empC : ''
    const faixaSql = ateFx > 0 ? ' AND K.CODPROD > ' + deFx + ' AND K.CODPROD <= ' + ateFx : ''

    const sqlCarga =
      'SELECT C.CODEMP, C.DTCONTAGEM, C.CODPROD, ' +
      '       NVL(SUM(C.QTDEST),0) QTD, ' +
      '       NVL(CFSA_GET_CUS_MED_SEM_ICMS(C.CODPROD, C.DTCONTAGEM, C.CODEMP, NULL),0) CUSTO ' +
      'FROM ( SELECT K.*, DENSE_RANK() OVER ( ' +
      '         PARTITION BY K.CODEMP ' +
      '         ORDER BY CASE WHEN K.SEQUENCIA = ' +
      seqP +
      ' THEN 0 ELSE 1 END, K.DTCONTAGEM DESC ) RN ' +
      '       FROM TGFCTE K ' +
      "       WHERE K.DTCONTAGEM <= TO_DATE('" +
      ateC +
      "','DD/MM/YYYY') " +
      filtroEmp +
      faixaSql +
      ' ) C ' +
      'WHERE C.RN = 1 ' +
      'GROUP BY C.CODEMP, C.DTCONTAGEM, C.CODPROD'

    if (ateFx > 0) {
      let apagadosFx = 0
      try {
        const fDel =
          "periodo = '" +
          periodoC +
          "'" +
          (/^\d+$/.test(empC) ? ' && codemp = ' + empC : '') +
          ' && codprod > ' +
          deFx +
          ' && codprod <= ' +
          ateFx
        for (let v = 0; v < 20; v++) {
          let lote = []
          try {
            lote = $app.findRecordsByFilter('casafruti_estoque_periodo', fDel, '', 500, 0)
          } catch (_) {
            break
          }
          if (!lote || !lote.length) break
          let ap = 0
          for (const rec of lote) {
            try {
              $app.delete(rec)
              ap++
              apagadosFx++
            } catch (_) {}
          }
          if (!ap) break
        }
      } catch (_) {}

      const rFx = rodarC(sqlCarga)
      if (rFx.erro) return e.json(502, { ok: false, erro: 'carga: ' + rFx.erro })
      const colFx = $app.findCollectionByNameOrId('casafruti_estoque_periodo')
      let gravFx = 0
      let valFx = 0
      let semCustoFx = 0
      let erroFx = null
      for (const row of rFx.rows || []) {
        const ce = n(row[0])
        const dtIso = normalizarData(row[1])
        const cp = n(row[2])
        const qtd = n(row[3])
        const custo = n(row[4])
        if (qtd !== 0 && custo === 0) semCustoFx++
        const valor = Math.round(qtd * custo * 100) / 100
        valFx += valor
        try {
          const rec = new Record(colFx)
          rec.set('codemp', ce)
          rec.set('periodo', periodoC)
          rec.set('data_ref', dtIso || '')
          rec.set('codprod', cp)
          rec.set('qtd', qtd)
          rec.set('custo', custo)
          rec.set('valor', valor)
          rec.set('tipo_estoque', 'inventario')
          rec.set('sequencia', seqP)
          $app.save(rec)
          gravFx++
        } catch (ef) {
          if (!erroFx) erroFx = String(ef).slice(0, 160)
        }
      }
      return e.json(200, {
        ok: true,
        periodo: periodoC,
        empresa: empC,
        faixa: deFx + '-' + ateFx,
        apagados: apagadosFx,
        linhas: (rFx.rows || []).length,
        gravados: gravFx,
        linhas_sem_custo: semCustoFx,
        valor_total: Math.round(valFx * 100) / 100,
        erro_gravacao: erroFx,
      })
    }

    const LARGURA = 20000
    let maxCod = 0
    try {
      const rMax = rodarC(
        'SELECT MAX(C.CODPROD) FROM ( ' +
          'SELECT K.CODPROD, DENSE_RANK() OVER ( ' +
          '  PARTITION BY K.CODEMP ' +
          '  ORDER BY CASE WHEN K.SEQUENCIA = ' +
          seqP +
          ' THEN 0 ELSE 1 END, K.DTCONTAGEM DESC ) RN ' +
          'FROM TGFCTE K ' +
          "WHERE K.DTCONTAGEM <= TO_DATE('" +
          ateC +
          "','DD/MM/YYYY') " +
          filtroEmp +
          ' ) C WHERE C.RN = 1',
      )
      if (rMax && !rMax.erro && rMax.rows && rMax.rows[0]) maxCod = n(rMax.rows[0][0])
    } catch (_) {}
    if (!maxCod) maxCod = 25000000

    const col = $app.findCollectionByNameOrId('casafruti_estoque_periodo')
    let gravados = 0
    let valorTotal = 0
    let semCusto = 0
    let erroGravacao = null
    let deProd = 0
    let volta = 0
    while (volta < 60) {
      const sqlFaixa =
        deProd > 0
          ? sqlCarga.replace(
              'WHERE C.RN = 1',
              'WHERE C.RN = 1 AND C.CODPROD > ' +
                deProd +
                ' AND C.CODPROD <= ' +
                (deProd + LARGURA),
            )
          : sqlCarga
      const rFaixa = rodarC(sqlFaixa)
      if (rFaixa.erro) return e.json(502, { ok: false, erro: 'carga: ' + rFaixa.erro })
      const lote = rFaixa.rows || []
      if (!lote.length) {
        deProd = deProd === 0 ? LARGURA : deProd + LARGURA
        if (deProd > maxCod) break
        volta++
        continue
      }
      for (const row of lote) {
        const ce = n(row[0])
        const dtIso = normalizarData(row[1])
        const cp = n(row[2])
        const qtd = n(row[3])
        const custo = n(row[4])
        if (qtd !== 0 && custo === 0) semCusto++
        const valor = Math.round(qtd * custo * 100) / 100
        valorTotal += valor
        try {
          const filtro = 'codemp = ' + ce + " && periodo = '" + periodoC + "' && codprod = " + cp
          let rec = null
          try {
            rec = $app.findFirstRecordByFilter('casafruti_estoque_periodo', filtro)
          } catch (_) {}
          const alvo = rec || new Record(col)
          alvo.set('codemp', ce)
          alvo.set('periodo', periodoC)
          alvo.set('data_ref', dtIso || '')
          alvo.set('codprod', cp)
          alvo.set('qtd', qtd)
          alvo.set('custo', custo)
          alvo.set('valor', valor)
          alvo.set('tipo_estoque', 'inventario')
          alvo.set('sequencia', seqP)
          $app.save(alvo)
          gravados++
        } catch (eg) {
          if (!erroGravacao) erroGravacao = String(eg).slice(0, 200)
        }
      }
      deProd = deProd === 0 ? LARGURA : deProd + LARGURA
      if (deProd > maxCod) break
      volta++
    }

    return e.json(200, {
      ok: true,
      periodo: periodoC,
      empresa: empC || 'todas',
      gravados: gravados,
      linhas_sem_custo: semCusto,
      valor_total: Math.round(valorTotal * 100) / 100,
      erro_gravacao: erroGravacao,
    })
  },
  $apis.requireAuth(),
)

// ===== 2) DETALHE DE UMA LOJA (níveis 2, 3 e 4) ============================
// Sem esta rota o nível 2 abre vazio. É o que devolve, por produto: grupo e
// grupo-pai COM NOME, saldo, custo, vendas, compras, dias e status.
// Custo de `casafruti_custo`; grupo de topo (CODGRUPAI=-999999999) entra por
// LEFT JOIN + NVL, senão o produto era descartado e o grupo abria sem linhas.
routerAdd(
  'GET',
  '/backend/v1/casafruti/estoques',
  (e) => {
    const q = e.requestInfo().query || {}
    const n = (v) => (v === null || v === undefined || v === '' ? 0 : Number(v) || 0)
    const empRaw = String(q.empresa || '').trim()
    if (!/^\d+$/.test(empRaw)) return e.next()
    const emp = Number(empRaw)

    const ano = n(q.ano) || new Date().getFullYear()
    const mes = n(q.mes) || new Date().getMonth() + 1
    const tipoEstoque = String(q.tipo_estoque || 'inventario') === 'atual' ? 'atual' : 'inventario'
    const cobertura = n(q.cobertura)

    let cred = null
    try {
      const cfg = $app.findFirstRecordByFilter(
        'integracoes_config',
        "integracao = 'sankhya_casafruti'",
      )
      if (cfg) {
        let cc = {}
        try {
          const s = cfg.getString('config')
          if (s) cc = JSON.parse(s)
        } catch (_) {}
        const limpo = function (v) {
          const t = String(v || '').trim()
          return t && t.indexOf('•') === -1 ? t : ''
        }
        cred = {
          base_url: limpo(cc.base_url) || 'https://api.sankhya.com.br',
          x_token: limpo(cc.x_token) || limpo(cc.token),
          user: String(cc.user || '').trim(),
          password: limpo(cc.password),
        }
      }
    } catch (_) {}
    if (!cred || !cred.x_token) {
      return e.json(502, { ok: false, erro: 'Sankhya Casafruti não configurado.' })
    }

    const edgeUrl = String($secrets.get('PGE_EDGE_URL') || '')
    const edgeSecret = String($secrets.get('PGE_PROXY_SECRET') || '')
    const rodar = function (sql) {
      try {
        if (!edgeUrl || !edgeSecret) return { erro: 'proxy não configurado' }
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

    const isoData = function (v) {
      const s = String(v || '').trim()
      let m = s.match(/^(\d{2})(\d{2})(\d{4})/)
      if (m) return m[3] + '-' + m[2] + '-' + m[1]
      m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
      if (m) return m[1] + '-' + m[2] + '-' + m[3]
      return null
    }
    const br = function (d) {
      const p = String(d || '')
        .slice(0, 10)
        .split('-')
      return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : ''
    }

    const mm = String(mes).padStart(2, '0')
    const proxM = mes === 12 ? '01' : String(mes + 1).padStart(2, '0')
    const anoFim = mes === 12 ? ano + 1 : ano

    const vIni = br(q.vendas_ini)
    const vFim = br(q.vendas_fim)
    const cIni = br(q.compras_ini)
    const cFim = br(q.compras_fim)
    const fV =
      vIni && vFim
        ? " AND CAB.DTNEG BETWEEN TO_DATE('" +
          vIni +
          "','DD/MM/YYYY') AND TO_DATE('" +
          vFim +
          "','DD/MM/YYYY') + 0.99999 "
        : ''
    const fC =
      cIni && cFim
        ? " AND CAB.DTNEG BETWEEN TO_DATE('" +
          cIni +
          "','DD/MM/YYYY') AND TO_DATE('" +
          cFim +
          "','DD/MM/YYYY') + 0.99999 "
        : ''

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
          '    AND CTE.DTCONTAGEM = ( SELECT MAX(C2.DTCONTAGEM) FROM TGFCTE C2 ' +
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
      'VD AS ( SELECT ITE.CODPROD, SUM(ITE.QTDNEG) QTD_VENDAS ' +
      '  FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
      '  WHERE CAB.CODEMP = ' +
      emp +
      fV +
      '  GROUP BY ITE.CODPROD ), ' +
      'CP AS ( SELECT ITE.CODPROD, SUM(ITE.QTDNEG) QTD_COMPRAS ' +
      '  FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
      '  WHERE CAB.CODEMP = ' +
      emp +
      fC +
      "    AND CAB.TIPMOV = 'C' " +
      '  GROUP BY ITE.CODPROD ), ' +
      'PR AS ( ' +
      '  SELECT PRO.CODPROD, PRO.DESCRPROD, ' +
      '         GRU.CODGRUPOPROD CODGRUPOPROD, GRU.DESCRGRUPOPROD DESCRGRUPOPROD, ' +
      '         NVL(GRUPAI.CODGRUPOPROD, GRU.CODGRUPOPROD) CODGRUPAI, ' +
      '         NVL(GRUPAI.DESCRGRUPOPROD, GRU.DESCRGRUPOPROD) DESCRGRUPAI ' +
      '  FROM TGFPRO PRO ' +
      '  JOIN TGFGRU GRU ON GRU.CODGRUPOPROD = PRO.CODGRUPOPROD ' +
      '  LEFT JOIN TGFGRU GRUPAI ON GRUPAI.CODGRUPOPROD = GRU.CODGRUPAI ' +
      '  WHERE GRU.CODGRUPOPROD NOT IN (130300, 150800) ), ' +
      'BASE AS ( ' +
      '  SELECT B.CODEMP, B.DTREF, B.CODPROD, PR.DESCRPROD, ' +
      '         PR.CODGRUPAI, PR.DESCRGRUPAI, PR.CODGRUPOPROD, PR.DESCRGRUPOPROD, ' +
      '         B.QTDESTSD, B.QTDINV, B.QTDESTSD SALDO, ' +
      '         NVL(VD.QTD_VENDAS,0) QTD_VENDAS, NVL(CP.QTD_COMPRAS,0) QTD_COMPRAS ' +
      '  FROM B JOIN PR ON PR.CODPROD = B.CODPROD ' +
      '  LEFT JOIN VD ON VD.CODPROD = B.CODPROD ' +
      '  LEFT JOIN CP ON CP.CODPROD = B.CODPROD ), ' +
      'RES AS ( ' +
      '  SELECT BASE.*, ' +
      '    CASE WHEN QTD_VENDAS = 0 AND SALDO > 0 THEN 999 ' +
      '         WHEN QTD_VENDAS = 0 THEN NULL ' +
      '         ELSE ROUND(SALDO / (QTD_VENDAS / 30), 1) END DIAS ' +
      '  FROM BASE ) ' +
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

    const rIt = rodar(SQL)
    if (rIt.erro) return e.json(502, { ok: false, erro: rIt.erro })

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
      const cp = n(row[2])
      const saldo = n(row[10])
      const cu = mapaCusto[String(cp)]
      const semC = cu === undefined
      if (semC && saldo !== 0) semCusto++
      const custo = semC ? 0 : cu
      itens.push({
        codemp: n(row[0]),
        data: isoData(row[1]),
        codprod: cp,
        descrprod: row[3] ? String(row[3]) : '',
        codgrupai: row[4] === null ? null : n(row[4]),
        descrgrupai: row[5] ? String(row[5]) : '',
        codgrupo: row[6] === null ? null : n(row[6]),
        descrgrupo: row[7] ? String(row[7]) : '',
        qtd_sistema: n(row[8]),
        qtd_inventario: n(row[9]),
        saldo: saldo,
        custo: custo,
        sem_custo: semC,
        qtd_vendas: n(row[11]),
        qtd_compras: n(row[12]),
        dias: row[13] === null ? null : n(row[13]),
        status: row[14] ? String(row[14]) : 'NORMAL',
        valor_estoque: Math.round(saldo * custo * 100) / 100,
        perc_cmv: null,
      })
    }

    let vR = 0
    let vS = 0
    let vE = 0
    let vN = 0
    let nR = 0
    let nS = 0
    let nE = 0
    let nN = 0
    let totalValor = 0
    for (const it of itens) {
      totalValor += it.valor_estoque
      if (it.status === 'RUPTURA') {
        vR += it.valor_estoque
        nR++
      } else if (it.status === 'SEM GIRO') {
        vS += it.valor_estoque
        nS++
      } else if (it.status === 'EXCESSO') {
        vE += it.valor_estoque
        nE++
      } else {
        vN += it.valor_estoque
        nN++
      }
    }
    const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100

    return e.json(200, {
      ok: true,
      empresa: emp,
      ano: ano,
      mes: mes,
      tipo_estoque: tipoEstoque,
      resumo: {
        itens: itens.length,
        valor: r2(totalValor),
        sem_custo: semCusto,
        ruptura: { itens: nR, valor: r2(vR) },
        sem_giro: { itens: nS, valor: r2(vS) },
        excesso: { itens: nE, valor: r2(vE) },
        normal: { itens: nN, valor: r2(vN) },
      },
      itens: itens,
    })
  },
  $apis.requireAuth(),
)

// ===== 3) CARD DE ESTOQUE ==================================================
// Lê `casafruti_estoque_resumo` (~15 linhas por competência), nunca as 52 mil
// de detalhe: somar o detalhe a cada abertura truncava e fazia o A.A sair
// R$ 1,8 Mi contra R$ 11,8 Mi reais.
routerAdd(
  'GET',
  '/backend/v1/casafruti/estoques',
  (e) => {
    const q = e.requestInfo().query || {}
    const n = (v) => (v === null || v === undefined || v === '' ? 0 : Number(v) || 0)
    if (/^\d+$/.test(String(q.empresa || '').trim())) return e.next()

    const ano = n(q.ano) || new Date().getFullYear()
    const mes = n(q.mes) || new Date().getMonth() + 1
    const tipoEstoque = String(q.tipo_estoque || 'inventario') === 'atual' ? 'atual' : 'inventario'
    const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100

    const NOMES = {
      1: 'MARIZ E BARROS',
      3: 'BARRA DA TIJUCA',
      4: 'SIQUEIRA CAMPOS',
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
        total: nq ? r2(total) : null,
        sem_custo: semC,
        valor_negativo: r2(valNeg),
        qtd_negativa: qtdNeg,
      }
    }

    const vMes = lerResumo(ano, mes, tipoEstoque)
    let vMA = { mapa: {}, total: null }
    let vAA = { mapa: {}, total: null }
    let motivo = null
    if (tipoEstoque === 'inventario') {
      const anoMA = mes === 1 ? ano - 1 : ano
      const mesMA = mes === 1 ? 12 : mes - 1
      const lMA = lerResumo(anoMA, mesMA, 'inventario')
      const lAA = lerResumo(ano - 1, mes, 'inventario')
      if (lMA.total !== null) vMA = lMA
      if (lAA.total !== null) vAA = lAA
      if (vMA.total === null || vAA.total === null) {
        motivo = 'Período ainda não carregado para M.A/A.A. A carga roda por competência.'
      }
    } else {
      motivo =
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
        empresa: NOMES[k] || 'Loja ' + k,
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
      ma_aa_indisponivel: motivo,
      var_estoque_ma: varDe(vMes.total, vMA.total),
      var_estoque_aa: varDe(vMes.total, vAA.total),
      valor_estoque_por_empresa: vMes.mapa,
      valor_estoque_por_empresa_ma: vMA.mapa || {},
      valor_estoque_por_empresa_aa: vAA.mapa || {},
      valor_estoque_por_empresa_detalhe: vMes.porEmp || {},
      valor_negativo: vMes.valor_negativo || 0,
      qtd_negativa: vMes.qtd_negativa || 0,
      linhas_sem_custo: vMes.sem_custo || 0,
      fonte_estoque: 'casafruti_estoque_resumo',
    })
  },
  $apis.requireAuth(),
)

// ===== 4) RESUMO POR LOJA (uma linha por empresa/período) ==================
routerAdd(
  'GET',
  '/backend/v1/casafruti/estoque-resumo',
  (e) => {
    const q = e.requestInfo().query || {}
    const n = (v) => (v === null || v === undefined || v === '' ? 0 : Number(v) || 0)
    const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100
    const ano = n(q.ano) || new Date().getFullYear()
    const mes = n(q.mes) || new Date().getMonth() + 1
    const per = String(ano) + String(mes).padStart(2, '0')

    let col = null
    try {
      col = $app.findCollectionByNameOrId('casafruti_estoque_resumo')
    } catch (_) {}
    if (!col) return e.json(500, { ok: false, erro: 'colecao de resumo ausente' })

    const tok = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
    const url = String($secrets.get('PB_INSTANCE_URL') || '')
    const EMPS = [1, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14]
    const porEmp = {}
    let lidas = 0
    for (const em of EMPS) {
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
      const valor = r2(d.valor)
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
        alvo.set('valor_negativo', r2(d.neg))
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
      valor_total: r2(total),
    })
  },
  $apis.requireAuth(),
)

// ===== 5) CRON MENSAL =====================================================
// Dia 2, 05:30 UTC (02:30 BRT). Carrega as três competências do card e REMONTA
// o resumo de cada uma — sem remontar, o card segura o valor antigo.
// Lógica INLINE: callbacks do JSVM não enxergam declarações de topo.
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
    const EMPS = [1, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14]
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
      for (const em of EMPS) {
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
