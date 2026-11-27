// ============================================================================
// CASAFRUTI — INVENTÁRIO (divergência por produto)
// GET /backend/v1/casafruti/inventario?ano=2026&mes=11[&empresas=1,3,4]
// GET /backend/v1/casafruti/inventario?empresa=4          (detalhe de UMA)
//
// REGRAS DEFINIDAS PELO DONO
//  1) No banco CASAFRUTI cada EMPRESA (CODEMP) é uma loja. Não existe
//     rede/bandeira/supervisor como na Extrafruti.
//  2) A Casafruti faz UM inventário por mês. O card e o detalhe mostram
//     SEMPRE O ÚLTIMO INVENTÁRIO de cada empresa — mesmo que ele esteja
//     FORA do mês filtrado. O mês serve aos outros números, não para
//     escolher o inventário.
//  3) Cada empresa tem a SUA data de último inventário (não é uma data
//     única para o grupo).
//  4) Excluir SOMENTE as ADM's. CD's participam (eles têm inventário).
//  5) Custo por CFSA_GET_CUSTO_MEDIO_GER.
//
// POR QUE ESTE HOOK É DIVIDIDO POR EMPRESA
// A SQL completa para 11 empresas devolve ~82 mil linhas e o custo por linha
// (CFSA_GET_CUSTO_MEDIO_GER) estoura o tempo do request. Medi:
//   · 200 produtos com CFSA  →  2 s
//   · 1 empresa inteira (4.770 produtos) → 12 s
// Rodando por empresa, cada chamada cabe com folga e o resultado é cacheado
// em `sankhya_cache` por (empresa, data do inventário) — o inventário não
// muda depois de fechado, então o cache praticamente não expira.
// ============================================================================

routerAdd(
  'GET',
  '/backend/v1/casafruti/inventario',
  (e) => {
    const auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória.')

    const q = e.requestInfo().query || {}
    const ano = parseInt(String(q.ano || ''), 10) || new Date().getFullYear()
    const mes = parseInt(String(q.mes || ''), 10) || new Date().getMonth() + 1

    // Exclusão das ADM's — pelo NOME, para não depender de lista fixa de códigos.
    const ehAdm = function (razao) {
      const t = String(razao || '')
        .toUpperCase()
        .trim()
      return t === 'ADM' || t.indexOf('ADM ') === 0 || t.indexOf('ADMINISTRAT') === 0
    }

    const edgeUrl = $secrets.get('PGE_EDGE_URL') || ''
    const edgeSecret = $secrets.get('PGE_PROXY_SECRET') || ''
    if (!edgeUrl || !edgeSecret) {
      return e.json(502, { ok: false, erro: 'Proxy Sankhya não configurado.' })
    }

    // ------------------------------------------------------------------
    // CREDENCIAIS — 27/11/2026
    //
    // A edge exige o `credenciais.x_token` para a Casafruti (é o X-Token que
    // aponta a base Oracle). Sem isso ela responde 400 e o hook aparecia como
    // "edge HTTP 400" — foi o que aconteceu na primeira tentativa.
    // Leio o registro 'sankhya_casafruti' aqui e repasso.
    // ------------------------------------------------------------------
    let credCasa = null
    try {
      const cfgRec = $app.findFirstRecordByFilter(
        'integracoes_config',
        "integracao = 'sankhya_casafruti'",
      )
      if (cfgRec) {
        // `config` pode vir como string JSON no JSVM — tentar os dois caminhos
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
        erro: 'X-Token da Casafruti não configurado. Abra Integrações → Sankhya → aba CASAFRUTI e preencha o X-Token.',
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
          timeout: 180,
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

    // ---------------- 1. EMPRESAS E A DATA DO ÚLTIMO INVENTÁRIO ----------------
    // Uma consulta leve: por empresa, a maior DTCONTAGEM e quantos produtos.
    // É isso que alimenta o card (uma linha por loja, com a data dela).
    // DUAS CONSULTAS SIMPLES em vez de uma com subquery correlacionada.
    // A versão com subquery por linha levava a edge a devolver HTTP 400
    // (consulta pesada demais). Separadas, cada uma responde em ~2 s e o
    // cruzamento por CODEMP é feito aqui, em memória.
    const rEmp = rodar('SELECT CODEMP, RAZAOABREV FROM SANKHYA.TSIEMP ORDER BY CODEMP')
    if (rEmp.erro) return e.json(502, { ok: false, erro: 'empresas: ' + rEmp.erro })

    const rUlt = rodar(
      'SELECT CODEMP, MAX(DTCONTAGEM) ULT, COUNT(DISTINCT CODPROD) ITENS ' +
        'FROM TGFCTE WHERE SEQUENCIA IN (1,2) GROUP BY CODEMP ORDER BY CODEMP',
    )
    if (rUlt.erro) return e.json(502, { ok: false, erro: 'inventarios: ' + rUlt.erro })

    // CODEMP -> {ult_data, itens}
    //
    // A data vem do Oracle no formato de EXIBIÇÃO do gateway ("24112026" ou
    // "24112026 00:00:00"), não ISO. Normalizo para AAAA-MM-DD aqui; sem isso
    // a tela mostraria "24112026" e a comparação de datas entre empresas
    // ficaria errada.
    const isoData = function (v) {
      if (!v) return null
      const s = String(v).trim()
      // já ISO
      if (s.indexOf('-') > 0) return s.slice(0, 10)
      // DDMMYYYY
      const so = s.replace(/[^0-9]/g, '')
      if (so.length >= 8) {
        const d = so.slice(0, 2)
        const m = so.slice(2, 4)
        const a = so.slice(4, 8)
        return a + '-' + m + '-' + d
      }
      return null
    }

    const porCodemp = {}
    for (const row of rUlt.rows || []) {
      const c = n(row[0])
      if (c === null) continue
      porCodemp[String(c)] = {
        ult_data: isoData(row[1]),
        itens: n(row[2]) || 0,
      }
    }

    const empresas = []
    const admIgnoradas = []
    for (const row of rEmp.rows || []) {
      const codemp = n(row[0])
      const nome = row[1] ? String(row[1]) : ''
      if (codemp === null) continue
      if (ehAdm(nome)) {
        admIgnoradas.push(nome)
        continue
      }
      const inv = porCodemp[String(codemp)]
      // empresa sem inventário registrado não entra no card
      if (!inv || !inv.ult_data) continue
      empresas.push({
        codemp: codemp,
        empresa: nome,
        ult_data: inv.ult_data,
        itens: inv.itens,
      })
    }

    // ---------------- 2. DETALHE DE UMA EMPRESA (quando pedido) ----------------
    const empUnica = parseInt(String(q.empresa || ''), 10)

    if (empUnica) {
      // cache do detalhe: o inventário fechado não muda
      const alvo = empresas.filter(function (x) {
        return x.codemp === empUnica
      })[0]

      if (!alvo) {
        return e.json(404, { ok: false, erro: 'Empresa não encontrada ou é administrativa.' })
      }
      if (!alvo.ult_data) {
        return e.json(200, {
          ok: true,
          empresa: alvo.empresa,
          codemp: alvo.codemp,
          data: null,
          itens: [],
          resumo: null,
          aviso: 'Nenhum inventário registrado para esta empresa.',
        })
      }

      const dIso = alvo.ult_data
      const dBr = dIso.slice(8, 10) + '/' + dIso.slice(5, 7) + '/' + dIso.slice(0, 4)
      const chaveCache = 'casafruti_inv_' + empUnica + '_' + dIso.replace(/-/g, '')

      let rec = null
      try {
        rec = $app.findFirstRecordByFilter('sankhya_cache', "chave = '" + chaveCache + "'")
      } catch (_) {}
      if (rec) {
        try {
          const guardado = JSON.parse(rec.getString('payload') || '{}')
          if (guardado && guardado.codemp === empUnica) {
            return e.json(200, guardado)
          }
        } catch (_) {}
      }

      // SQL do ERP para UMA empresa. O where de data amarra a DTCONTAGEM ao
      // último inventário dela (não ao mês filtrado).
      const SQL_ITEM =
        'WITH B AS ( ' +
        '  SELECT CTE.CODEMP, CTE.DTCONTAGEM DTREF, CTE.CODPROD, ' +
        '         SUM(CASE WHEN CTE.SEQUENCIA = 1 THEN CTE.QTDEST ELSE 0 END) QTDESTSD, ' +
        '         SUM(CASE WHEN CTE.SEQUENCIA = 2 THEN CTE.QTDEST ELSE 0 END) QTDINV ' +
        '  FROM TGFCTE CTE ' +
        '  WHERE CTE.CODEMP = ' +
        empUnica +
        '    AND CTE.SEQUENCIA IN (1,2) ' +
        "    AND CTE.DTCONTAGEM = TO_DATE('" +
        dBr +
        "','DD/MM/YYYY') " +
        '  GROUP BY CTE.CODEMP, CTE.DTCONTAGEM, CTE.CODPROD ' +
        '), ' +
        'AJ AS ( ' +
        '  SELECT CAB.CODEMP, ITE.CODPROD, ' +
        "         SUM(CASE CAB.TIPMOV WHEN 'C' THEN ITE.QTDNEG WHEN 'V' THEN ITE.QTDNEG * -1 ELSE 0 END) AJUSTE_QTD " +
        '  FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
        '  WHERE CAB.CODEMP = ' +
        empUnica +
        '    AND CAB.DTNEG = ' +
        "        TO_DATE('" +
        dBr +
        "','DD/MM/YYYY') " +
        '    AND CAB.CODTIPOPER IN (1500,1502) ' +
        "    AND CAB.TIPMOV IN ('C','V') " +
        '    AND ITE.CODPROD NOT IN (2002479) ' +
        '  GROUP BY CAB.CODEMP, ITE.CODPROD ' +
        '), ' +
        'PR AS ( ' +
        '  SELECT PRO.CODPROD, PRO.DESCRPROD, GRU.CODGRUPOPROD, GRU.DESCRGRUPOPROD, ' +
        '         GRUPAI.CODGRUPOPROD CODGRUPAI, GRUPAI.DESCRGRUPOPROD DESCRGRUPAI ' +
        '  FROM TGFPRO PRO ' +
        '  JOIN TGFGRU GRU ON GRU.CODGRUPOPROD = PRO.CODGRUPOPROD ' +
        '  JOIN TGFGRU GRUPAI ON GRUPAI.CODGRUPOPROD = GRU.CODGRUPAI ' +
        '  WHERE GRU.CODGRUPOPROD NOT IN (130300, 150800) ' +
        ') ' +
        'SELECT B.CODEMP, B.DTREF, B.CODPROD, PR.DESCRPROD, ' +
        '       PR.CODGRUPAI, PR.DESCRGRUPAI, PR.CODGRUPOPROD, PR.DESCRGRUPOPROD, ' +
        '       B.QTDESTSD, B.QTDINV, ' +
        '       (B.QTDESTSD + NVL(AJ.AJUSTE_QTD,0)) SALDO_FINAL_QTD, ' +
        '       NVL(CFSA_GET_CUSTO_MEDIO_GER(B.CODPROD, B.DTREF, B.CODEMP, NULL),0) CUSTO_UNIT, ' +
        '       B.QTDESTSD * NVL(CFSA_GET_CUSTO_MEDIO_GER(B.CODPROD, B.DTREF, B.CODEMP, NULL),0) VAL_ESTOQUE_ANTES, ' +
        '       (B.QTDINV - B.QTDESTSD) DIV_QTD, ' +
        '       (B.QTDINV - B.QTDESTSD) * NVL(CFSA_GET_CUSTO_MEDIO_GER(B.CODPROD, B.DTREF, B.CODEMP, NULL),0) DIV_VALOR ' +
        'FROM B ' +
        'JOIN PR ON PR.CODPROD = B.CODPROD ' +
        'LEFT JOIN AJ ON AJ.CODEMP = B.CODEMP AND AJ.CODPROD = B.CODPROD ' +
        'ORDER BY DIV_VALOR DESC, PR.DESCRPROD'

      const rIt = rodar(SQL_ITEM)
      if (rIt.erro) return e.json(502, { ok: false, erro: rIt.erro })

      const itens = (rIt.rows || []).map(function (row) {
        return {
          codemp: n(row[0]),
          data: row[1] ? String(row[1]).slice(0, 10) : dIso,
          codprod: n(row[2]),
          descrprod: row[3] ? String(row[3]) : '',
          codgrupai: n(row[4]),
          descrgrupai: row[5] ? String(row[5]) : '',
          codgrupo: n(row[6]),
          descrgrupo: row[7] ? String(row[7]) : '',
          qtd_sistema: n(row[8]),
          qtd_inventario: n(row[9]),
          saldo_final: n(row[10]),
          custo_unit: n(row[11]),
          val_estoque_antes: n(row[12]),
          div_qtd: n(row[13]),
          div_valor: n(row[14]),
        }
      })

      let somaDiv = 0
      let somaEst = 0
      let comDiv = 0
      let somaQsd = 0
      let somaQinv = 0
      for (const it of itens) {
        somaDiv += it.div_valor || 0
        somaEst += (it.saldo_final || 0) * (it.custo_unit || 0)
        somaQsd += it.qtd_sistema || 0
        somaQinv += it.qtd_inventario || 0
        if (Math.abs(it.div_qtd || 0) > 0.0001) comDiv++
      }

      const resposta = {
        ok: true,
        empresa: alvo.empresa,
        codemp: alvo.codemp,
        data: dIso,
        resumo: {
          codemp: alvo.codemp,
          empresa: alvo.empresa,
          data: dIso,
          itens: itens.length,
          qtd_sistema: Math.round(somaQsd * 100) / 100,
          qtd_inventario: Math.round(somaQinv * 100) / 100,
          div_qtd: Math.round((somaQinv - somaQsd) * 100) / 100,
          div_valor: Math.round(somaDiv * 100) / 100,
          val_estoque: Math.round(somaEst * 100) / 100,
          com_divergencia: comDiv,
        },
        itens: itens,
      }

      // grava o cache (inventário fechado não muda)
      try {
        const col = $app.findCollectionByNameOrId('sankhya_cache')
        const agora = new DateTime().string()
        if (rec) {
          rec.set('payload', JSON.stringify(resposta))
          rec.set('gerado_em', agora)
          rec.set('status', 'ok')
          $app.save(rec)
        } else {
          const novo = new Record(col)
          novo.set('chave', chaveCache)
          novo.set('payload', JSON.stringify(resposta))
          novo.set('gerado_em', agora)
          novo.set('status', 'ok')
          $app.save(novo)
        }
      } catch (_) {}

      return e.json(200, resposta)
    }

    // ---------------- 3. RESUMO DO CARD (todas as empresas) ----------------
    // Aqui NÃO rodo o custo por linha: para o card basta a data, a data e a
    // contagem de itens de cada loja. O valor da divergência vem do detalhe
    // quando o usuário clica (assim o card abre rápido).
    const porEmp = {}
    for (const emp of empresas) {
      if (!emp.ult_data) continue
      porEmp[String(emp.codemp)] = {
        codemp: emp.codemp,
        empresa: emp.empresa,
        data: emp.ult_data,
        itens: emp.itens,
        // campos preenchidos quando o detalhe já foi carregado/cacheado
        div_valor: null,
        val_estoque: null,
        com_divergencia: null,
        detalhe_carregado: false,
      }
    }

    // se o detalhe de alguma empresa já está em cache, aproveita o número
    for (const k of Object.keys(porEmp)) {
      const emp = porEmp[k]
      const chaveCache = 'casafruti_inv_' + emp.codemp + '_' + String(emp.data).replace(/-/g, '')
      try {
        const rec = $app.findFirstRecordByFilter('sankhya_cache', "chave = '" + chaveCache + "'")
        if (rec) {
          const g = JSON.parse(rec.getString('payload') || '{}')
          if (g && g.resumo) {
            emp.div_valor = g.resumo.div_valor
            emp.val_estoque = g.resumo.val_estoque
            emp.com_divergencia = g.resumo.com_divergencia
            emp.detalhe_carregado = true
          }
        }
      } catch (_) {}
    }

    const lista = Object.keys(porEmp).map(function (k) {
      return porEmp[k]
    })
    lista.sort(function (a, b) {
      return a.codemp - b.codemp
    })

    let ultimaGlobal = null
    let somaItens = 0
    for (const s of lista) {
      if (s.data && (!ultimaGlobal || s.data > ultimaGlobal)) ultimaGlobal = s.data
      somaItens += s.itens || 0
    }

    return e.json(200, {
      ok: true,
      empresa: 'Casafruti',
      ultima_data: ultimaGlobal,
      total_empresas: lista.length,
      total_itens: somaItens,
      adm_ignoradas: admIgnoradas,
      empresas: lista,
    })
  },
  $apis.requireAuth(),
)
