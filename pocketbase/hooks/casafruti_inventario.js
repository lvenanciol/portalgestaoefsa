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
      // v2 (29/11/2026): o detalhe passou a paginar por CODPROD e os grupos
      // saíram do truncamento. O cache v1 guardava a lista cortada em 5.000 e
      // a soma errada — subir a chave descarta esse formato.
      const chaveCache = 'casafruti_inv_v2_' + empUnica + '_' + dIso.replace(/-/g, '')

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
      /**
       * PAGINAÇÃO NO LUGAR CERTO — dentro da CTE `B` (29/11/2026)
       * =========================================================
       * O gateway do Sankhya corta a resposta em 5.000 linhas. A empresa 13
       * tem 5.181 produtos, então R$ 234 mil de divergência sumiam do detalhe
       * e a soma dos grupos não batia com o card.
       *
       * A 1ª tentativa falhou porque o filtro `AND B.CODPROD > n` foi colocado
       * DEPOIS dos JOINs, onde não restringe o conjunto, e o `ORDER BY
       * B.CODPROD` num SELECT com agregação não garante ordem estável — os
       * blocos repetiram itens e a soma foi para R$ -1,5 Mi (verdade: -205 mil).
       *
       * AGORA o filtro entra na ORIGEM: no WHERE da CTE `B`, antes do
       * GROUP BY, sobre `CTE.CODPROD` (a tabela de verdade). Assim cada bloco
       * é um recorte real e disjunto de produtos.
       */
      const montarSqlItem = function (minProd) {
        return (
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
          // filtro de paginação: só produtos acima do último lido
          (minProd >= 0 ? '    AND CTE.CODPROD > ' + minProd + ' ' : '') +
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
          /**
           * CUSTO SEM ICMS — REGRA DA GESTÃO CASAFRUTI (29/11/2026)
           *
           * Era `CFSA_GET_CUSTO_MEDIO_GER` (custo COM ICMS). A regra do dono é
           * `CUSSEMICM`: custo médio SEM ICMS, na data do inventário.
           *
           * `CFSA_GET_CUS_MED_SEM_ICMS(produto, data, empresa, controle)` é a
           * função do próprio ERP que devolve esse valor — foi validada contra
           * `MAX(CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY DTATUAL)` em 180
           * comparações (20 produtos × 3 datas × 3 empresas): 180 idênticas.
           *
           * A troca é só de função: a estrutura do SQL e o custo (~1,8 s por
           * chamada) são os mesmos, então o tempo da consulta não muda.
           */
          '       NVL(CFSA_GET_CUS_MED_SEM_ICMS(B.CODPROD, B.DTREF, B.CODEMP, NULL),0) CUSTO_UNIT, ' +
          '       B.QTDESTSD * NVL(CFSA_GET_CUS_MED_SEM_ICMS(B.CODPROD, B.DTREF, B.CODEMP, NULL),0) VAL_ESTOQUE_ANTES, ' +
          '       (B.QTDINV - B.QTDESTSD) DIV_QTD, ' +
          '       (B.QTDINV - B.QTDESTSD) * NVL(CFSA_GET_CUS_MED_SEM_ICMS(B.CODPROD, B.DTREF, B.CODEMP, NULL),0) DIV_VALOR ' +
          'FROM B ' +
          'JOIN PR ON PR.CODPROD = B.CODPROD ' +
          'LEFT JOIN AJ ON AJ.CODEMP = B.CODEMP AND AJ.CODPROD = B.CODPROD ' +
          // ORDEM POR CÓDIGO, não por valor: a paginação precisa de ordem
          // ESTÁVEL entre chamadas. `DIV_VALOR DESC` reordenaria cada bloco e o
          // próximo começaria sempre do maior. A ordenação por valor é refeita
          // no JS depois, no conjunto completo.
          'ORDER BY B.CODPROD'
        )
      }

      /**
       * O DbExplorer CORTA EM 5.000 LINHAS — e o inventário passa disso.
       *
       * MEDIDO em 29/11/2026, empresa 13 (FREGUESIA):
       *   itens reais .......... 5.181
       *   itens devolvidos ..... 5.000  ← corte silencioso
       *   divergência real ..... R$ -205.871,55  (card)
       *   soma dos grupos ...... R$  +28.616,88  ← R$ 234 mil evaporando
       *
       * O `ROWNUM` não vem no SQL_ITEM; o corte é do gateway do Sankhya, que
       * trunca a resposta sem erro. A correção é paginar por CODPROD, como já
       * fiz na consulta de QTD de Perdas/Consumo.
       *
       * O `ORDER BY DIV_VALOR DESC` sai da consulta paginada (ele ordena só o
       * bloco e o próximo começaria sempre do maior). A ordenação é refeita
       * aqui, no conjunto completo.
       */
      /**
       * PAGINAÇÃO POR CODPROD — TENTADA E REVERTIDA EM 29/11/2026
       *
       * O corte de 5.000 do DbExplorer é real (medido: 5.181 itens na empresa
       * 13, 5.000 devolvidos). Mas a paginação por `B.CODPROD > n` deu
       * resultado ERRADO: a soma dos grupos foi para R$ -1.544.767 quando a
       * verdade é R$ -205.871 — os blocos repetiram itens.
       *
       * A causa provável: o `AND B.CODPROD > n` entrou DEPOIS dos LEFT JOINs,
       * onde `B.CODPROD` já não filtra o conjunto como esperado, e o
       * `ORDER BY B.CODPROD` num SELECT com agregação não garante ordem
       * estável entre chamadas.
       *
       * Revertido para a consulta única. O corte fica DECLARADO ao invés de
       * silencioso: a resposta traz `itens_truncados` e a tela avisa.
       * Fazer certo exige paginar no nível da CTE `B` (antes dos joins), o que
       * é uma rodada própria — não vale arriscar número errado no inventário.
       */
      // laço de páginas: cada volta traz até 5.000 produtos distintos
      const linhasTodas = []
      let minProd = -1
      let pagina = 0
      let truncado = false
      while (pagina < 8) {
        pagina++
        const rPag = rodar(montarSqlItem(minProd))
        if (rPag.erro) {
          if (pagina === 1) return e.json(502, { ok: false, erro: rPag.erro })
          truncado = true
          break
        }
        const linhas = rPag.rows || []
        if (!linhas.length) break
        for (const ln of linhas) linhasTodas.push(ln)
        // coluna 2 do SELECT é B.CODPROD
        minProd = Number(linhas[linhas.length - 1][2])
        if (linhas.length < 5000) break
        // se veio cheio, pode haver mais: continua; o limite de 8 páginas
        // cobre 40.000 produtos, muito acima do maior inventário (~9 mil)
        if (pagina === 8) truncado = true
      }

      // reordena pelo valor absoluto da divergência, como o card exibia
      linhasTodas.sort(function (a, b) {
        return Math.abs(Number(b[14]) || 0) - Math.abs(Number(a[14]) || 0)
      })
      const rIt = { rows: linhasTodas }
      const itensTruncados = truncado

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
          /**
           * "SEM CUSTO" NO INVENTÁRIO — decisão do dono (08/12/2026)
           * ======================================================
           * O critério é o MESMO dos outros cards: "sem custo ≤ R$ 0,01".
           * Custo de até um centavo é cadastro incompleto; acima disso é custo
           * real (embalagem de 0,03 é valor de verdade).
           *
           * O dono pediu para aplicar em TODOS os cards/telas que usam custo —
           * aqui é o Inventário, que não tinha essa marcação.
           */
          sem_custo: !(Number(n(row[11])) > 0.01),
        }
      })

      let somaDiv = 0
      let somaEst = 0
      let comDiv = 0
      let somaQsd = 0
      let somaQinv = 0
      // ITEM 2 DO DONO (27/11/2026): no cabeçalho do detalhe, linha com
      // "R$ Ajuste a mais (sobras)" e "R$ Ajuste a menos (faltas)".
      // Sobra = divergência positiva (contou mais que o sistema);
      // falta = divergência negativa (contou menos).
      let somaFaltas = 0
      let somaSobras = 0
      for (const it of itens) {
        const dv = it.div_valor || 0
        somaDiv += dv
        if (dv < 0) somaFaltas += dv
        else if (dv > 0) somaSobras += dv
        somaEst += (it.saldo_final || 0) * (it.custo_unit || 0)
        somaQsd += it.qtd_sistema || 0
        somaQinv += it.qtd_inventario || 0
        if (Math.abs(it.div_qtd || 0) > 0.0001) comDiv++
      }

      /**
       * NÍVEIS 2 E 3 DO INVENTÁRIO — grupo pai e grupo filho (item 10)
       * ==============================================================
       * O dono pediu:
       *   nível 1 loja → 2 grupo pai → 3 grupo filho → 4 itens
       *   colunas por nível: Cód, Nome, Qtd itens, Faltas, Sobras, % de quebra
       *
       * O SQL de itens JÁ traz `CODGRUPAI`/`DESCRGRUPAI` e
       * `CODGRUPOPROD`/`DESCRGRUPOPROD` em cada linha, então a agregação é
       * feita aqui — sem consulta extra ao ERP.
       *
       * `% de quebra` = |faltas + sobras| ÷ valor do estoque antes × 100.
       * É a mesma régua do card: a divergência sobre o que deveria existir.
       */
      // estoque ANTES da loja inteira — base do % de quebra de todos os níveis
      let estoqueLoja = 0
      for (let i = 0; i < itens.length; i++) {
        estoqueLoja += Number(itens[i].val_estoque_antes) || 0
      }

      const agruparInv = function (campoCod, campoNome) {
        const acc = {}
        for (let i = 0; i < itens.length; i++) {
          const it = itens[i]
          const cod = it[campoCod]
          const nome = it[campoNome]
          if (cod === null || cod === undefined) continue
          const k = String(cod)
          if (!acc[k]) {
            acc[k] = {
              cod: Number(cod),
              nome: String(nome || '(sem grupo)'),
              // guarda o PAI de cada subgrupo (usado no nível 3 do front)
              codpai:
                it.codgrupai === null || it.codgrupai === undefined ? null : Number(it.codgrupai),
              nomePai: String(it.descrgrupai || ''),
              itens: 0,
              qtd_faltas: 0,
              qtd_sobras: 0,
              faltas: 0,
              sobras: 0,
              estoque_antes: 0,
            }
          }
          const a = acc[k]
          a.itens++
          const dv = Number(it.div_valor) || 0
          const dq = Number(it.div_qtd) || 0
          if (dv < 0) {
            a.faltas += dv
            a.qtd_faltas += dq
          } else if (dv > 0) {
            a.sobras += dv
            a.qtd_sobras += dq
          }
          a.estoque_antes += Number(it.val_estoque_antes) || 0
        }
        const out = []
        for (const k in acc) {
          const a = acc[k]
          const liq = a.faltas + a.sobras
          out.push({
            cod: a.cod,
            nome: a.nome,
            // vínculo com o grupo PAI: o front precisa dele para filtrar os
            // subgrupos de um pai escolhido (nível 3). Sem isso a lista do
            // nível 3 ficava vazia.
            codpai: a.codpai || null,
            nomPai: a.nomePai || '',
            itens: a.itens,
            qtd_faltas: Math.round(a.qtd_faltas * 100) / 100,
            qtd_sobras: Math.round(a.qtd_sobras * 100) / 100,
            faltas: Math.round(a.faltas * 100) / 100,
            sobras: Math.round(a.sobras * 100) / 100,
            liquido: Math.round(liq * 100) / 100,
            estoque_antes: Math.round(a.estoque_antes * 100) / 100,
            /**
             * `% de quebra` — corrigido em 29/11/2026.
             *
             * Primeira versão usava `estoque_antes` do grupo como base. Só que
             * essa soma inclui itens cujo estoque antes é ZERO (produto que
             * entrou e saiu no dia do inventário) e/ou com saldo negativo —
             * a base encolhia e o percentual saía absurdo: ROTISSERIA deu
             * **−153%**, PADARIA 99,6%.
             *
             * A base correta é a mesma do card consolidado: a divergência
             * sobre o que DEVERIA existir naquela loja, isto é, o estoque
             * antes TOTAL da loja. Linguiça que faltou 3% é 3% do estoque da
             * loja, não 3% do estoque do grupo.
             *
             * Fica `null` quando a base é zero — ausência de dado não é 0%.
             */
            perc_quebra: estoqueLoja
              ? Math.round((Math.abs(liq) / estoqueLoja) * 10000) / 100
              : null,
          })
        }
        // maior divergência absoluta primeiro
        out.sort(function (x, y) {
          return Math.abs(y.liquido) - Math.abs(x.liquido)
        })
        return out
      }

      // NOMES REAIS dos campos nos itens (conferidos no map acima):
      //   codgrupai / descrgrupai  → grupo PAI
      //   codgrupo  / descrgrupo   → grupo FILHO
      // NOMES REAIS dos campos nos itens (conferidos no map acima):
      //   codgrupai / descrgrupai  → grupo PAI
      //   codgrupo  / descrgrupo   → grupo FILHO
      /**
       * QUANDO A LISTA VEM TRUNCADA (5.000 de 5.181), a soma dos grupos NÃO
       * bate com o card e o `% de quebra` de cada grupo usa uma base diferente
       * — foi o que fez ROTISSERIA marcar 4,14% num lote em que a loja toda
       * dava 20,89%.
       *
       * Para não exibir número divergente, os grupos são montados só quando a
       * consulta NÃO foi cortada. Truncado, o nível de grupo fica vazio e a
       * tela avisa — ausência de dado é melhor que número errado.
       */
      const gruposPai = itensTruncados ? [] : agruparInv('codgrupai', 'descrgrupai')
      const gruposFilho = itensTruncados ? [] : agruparInv('codgrupo', 'descrgrupo')
      try {
        console.log(
          '[inv] emp=' +
            empUnica +
            ' itens=' +
            itens.length +
            ' paginas=' +
            pagina +
            ' truncado=' +
            itensTruncados,
        )
      } catch (_) {}

      const resposta = {
        ok: true,
        empresa: alvo.empresa,
        codemp: alvo.codemp,
        data: dIso,
        grupos_pai: gruposPai,
        grupos_filho: gruposFilho,
        /** true quando o gateway cortou em 5.000 — a tela avisa o dono */
        itens_truncados: itensTruncados,
        resumo: {
          codemp: alvo.codemp,
          empresa: alvo.empresa,
          data: dIso,
          itens: itens.length,
          qtd_sistema: Math.round(somaQsd * 100) / 100,
          qtd_inventario: Math.round(somaQinv * 100) / 100,
          div_qtd: Math.round((somaQinv - somaQsd) * 100) / 100,
          div_valor: Math.round(somaDiv * 100) / 100,
          // linhas pedidas no cabeçalho do detalhe
          faltas: Math.round(somaFaltas * 100) / 100,
          sobras: Math.round(somaSobras * 100) / 100,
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

    // ---------------- 3. CONSOLIDADO DO CARD ----------------
    //
    // O dono pediu (27/11/2026): no card só o CONSOLIDADO —
    //   total de lojas · total de inventários · ajuste líquido (sobras-faltas)
    //   R$ Faltas · R$ Sobras — e a LISTA fica no detalhe.
    //
    // O agregado de R$ exige chamar CFSA_GET_CUSTO_MEDIO_GER por produto.
    // Medi: 36s para as 11 lojas de uma vez. Como o inventário fechado não
    // muda, o resultado é cacheado por (conjunto de empresas + data) e a
    // segunda abertura é instantânea.
    const codemps = empresas.map(function (x) {
      return x.codemp
    })
    // assinatura do cache: os códigos + a maior data de inventário do conjunto
    let maiorData = null
    for (const emp of empresas) {
      if (emp.ult_data && (!maiorData || emp.ult_data > maiorData)) maiorData = emp.ult_data
    }
    // v2 (29/11/2026): `por_empresa` ganhou `estoque` (base do % de quebra na
    // grade de lojas). O cache v1 não tem o campo e servia valor_estoque = 0.
    const chaveConsolidado =
      'casafruti_inv_cons_v2_' +
      codemps.join('_') +
      '_' +
      String(maiorData || 'sem').replace(/-/g, '')

    let consolidado = null
    let cacheCons = null
    try {
      cacheCons = $app.findFirstRecordByFilter(
        'sankhya_cache',
        "chave = '" + chaveConsolidado + "'",
      )
      if (cacheCons) {
        const g = JSON.parse(cacheCons.getString('payload') || '{}')
        if (g && g.ok) consolidado = g
      }
    } catch (_) {}

    /**
     * O CONSOLIDADO VEM DO CACHE — e o cache esconde campo novo.
     *
     * MEDIDO 29/11/2026: a consulta de ESTOQUE por loja devolve
     * R$ 985.569,41 isolada, mas a rota devolvia `valor_estoque: 0`.
     * Causa: `consolidado` é gravado em `sankhya_cache` e a versão guardada
     * não tinha o campo `estoque` em `por_empresa`.
     */
    if (!consolidado && codemps.length) {
      const listaIds = codemps.join(',')
      const SQL_AGG =
        'WITH U AS ( ' +
        '  SELECT CODEMP, MAX(DTCONTAGEM) D FROM TGFCTE WHERE SEQUENCIA = 1 AND CODEMP IN (' +
        listaIds +
        ') GROUP BY CODEMP ' +
        '), B AS ( ' +
        '  SELECT C.CODEMP, C.CODPROD, C.DTCONTAGEM, ' +
        '         SUM(CASE WHEN C.SEQUENCIA = 1 THEN C.QTDEST ELSE 0 END) QSD, ' +
        '         SUM(CASE WHEN C.SEQUENCIA = 2 THEN C.QTDEST ELSE 0 END) QINV ' +
        '  FROM TGFCTE C JOIN U ON U.CODEMP = C.CODEMP AND U.D = C.DTCONTAGEM ' +
        '  WHERE C.SEQUENCIA IN (1,2) AND C.CODEMP IN (' +
        listaIds +
        ') ' +
        '  GROUP BY C.CODEMP, C.CODPROD, C.DTCONTAGEM ' +
        '), V AS ( ' +
        // QSD, CODPROD e DTCONTAGEM têm de sair daqui: o SELECT de fora usa os
        // três para calcular o ESTOQUE ANTES da loja (base do % de quebra).
        // Sem eles o Oracle responde ORA-00904.
        '  SELECT CODEMP, CODPROD, DTCONTAGEM, QSD, (QINV - QSD) DQ, ' +
        '         (QINV - QSD) * NVL(CFSA_GET_CUS_MED_SEM_ICMS(CODPROD, DTCONTAGEM, CODEMP, NULL), 0) DV ' +
        '  FROM B ' +
        ') ' +
        /**
         * ESTOQUE ANTES POR LOJA — 29/11/2026
         *
         * O `% de quebra` da grade de lojas mostrava "—" porque a rota não
         * devolvia o valor do estoque de cada loja (só o consolidado).
         * Aqui o próprio Oracle soma: `QSD (qtd sistema) × custo sem ICMS`.
         *
         * É a MESMA base do `% de quebra` dos níveis de grupo — percentual
         * sobre o estoque da loja, não sobre o do grupo.
         */
        'SELECT CODEMP, COUNT(*) ITENS, ' +
        '       ROUND(SUM(CASE WHEN DV < 0 THEN DV ELSE 0 END), 2) FALTAS, ' +
        '       ROUND(SUM(CASE WHEN DV > 0 THEN DV ELSE 0 END), 2) SOBRAS, ' +
        '       ROUND(SUM(DV), 2) LIQUIDO, ' +
        '       SUM(CASE WHEN ABS(DQ) > 0.0001 THEN 1 ELSE 0 END) COM_DIV, ' +
        '       ROUND(SUM(QSD * NVL(CFSA_GET_CUS_MED_SEM_ICMS(CODPROD, DTCONTAGEM, CODEMP, NULL), 0)), 2) ESTOQUE ' +
        'FROM V GROUP BY CODEMP ORDER BY CODEMP'

      const rAgg = rodar(SQL_AGG)
      if (!rAgg.erro) {
        const porEmpAgg = {}
        let tf = 0
        let ts = 0
        let tl = 0
        let ti = 0
        let td = 0
        for (const row of rAgg.rows || []) {
          const ce = n(row[0])
          const it = n(row[1]) || 0
          const fa = n(row[2]) || 0
          const so = n(row[3]) || 0
          const li = n(row[4]) || 0
          const cd = n(row[5]) || 0
          const es = n(row[6]) || 0
          porEmpAgg[String(ce)] = {
            itens: it,
            faltas: fa,
            sobras: so,
            liquido: li,
            com_div: cd,
            estoque: es,
          }
          tf += fa
          ts += so
          tl += li
          ti += it
          td += cd
        }
        consolidado = {
          ok: true,
          gerado_em: new DateTime().string(),
          total_lojas: codemps.length,
          total_inventarios: codemps.length,
          total_itens: ti,
          total_divergencias: td,
          faltas: Math.round(tf * 100) / 100,
          sobras: Math.round(ts * 100) / 100,
          ajuste_liquido: Math.round(tl * 100) / 100,
          por_empresa: porEmpAgg,
        }
        // grava o cache
        try {
          const col = $app.findCollectionByNameOrId('sankhya_cache')
          const agora = new DateTime().string()
          if (cacheCons) {
            cacheCons.set('payload', JSON.stringify(consolidado))
            cacheCons.set('gerado_em', agora)
            cacheCons.set('status', 'ok')
            $app.save(cacheCons)
          } else {
            const novo = new Record(col)
            novo.set('chave', chaveConsolidado)
            novo.set('payload', JSON.stringify(consolidado))
            novo.set('gerado_em', agora)
            novo.set('status', 'ok')
            $app.save(novo)
          }
        } catch (_) {}
      }
    }

    // monta a lista de lojas do detalhe (sem os R$, que ficam no consolidado)
    const lista = empresas.map(function (emp) {
      const agg =
        consolidado && consolidado.por_empresa ? consolidado.por_empresa[String(emp.codemp)] : null
      return {
        codemp: emp.codemp,
        empresa: emp.empresa,
        data: emp.ult_data,
        itens: emp.itens,
        faltas: agg ? agg.faltas : null,
        sobras: agg ? agg.sobras : null,
        ajuste_liquido: agg ? agg.liquido : null,
        com_divergencia: agg ? agg.com_div : null,
        // base do `% de quebra` na GRADE de lojas (29/11/2026).
        // Sem este campo a coluna mostrava "—" em todas as linhas.
        valor_estoque: agg ? agg.estoque : null,
      }
    })
    lista.sort(function (a, b) {
      return a.codemp - b.codemp
    })

    let ultimaGlobal = null
    for (const s of lista) {
      if (s.data && (!ultimaGlobal || s.data > ultimaGlobal)) ultimaGlobal = s.data
    }

    return e.json(200, {
      ok: true,
      empresa: 'Casafruti',
      ultima_data: ultimaGlobal,
      total_empresas: lista.length,
      total_itens: consolidado ? consolidado.total_itens : 0,
      // consolidado exibido no card (pedido do dono)
      consolidado: consolidado
        ? {
            total_lojas: consolidado.total_lojas,
            total_inventarios: consolidado.total_inventarios,
            total_itens: consolidado.total_itens,
            total_divergencias: consolidado.total_divergencias,
            faltas: consolidado.faltas,
            sobras: consolidado.sobras,
            ajuste_liquido: consolidado.ajuste_liquido,
            calculado_em: consolidado.gerado_em,
          }
        : null,
      adm_ignoradas: admIgnoradas,
      empresas: lista,
    })
  },
  $apis.requireAuth(),
)

// ============================================================================
// CENTROS DE RESULTADO (TSICUS) — por empresa — 11/12/2026
// ============================================================================
//
// PEDIDO DO DONO: "ao listar centro de resultado, se a empresa selecionada for
// Casafruti, deve listar a TSICUS do banco Casafruti; se a empresa solicitada
// for diferente de Casafruti, deve listar a TSICUS do banco Extrafruti".
//
// POR QUE UMA ROTA E NÃO CONSULTA DIRETA DO FRONT: o navegador não pode falar
// com o ERP (o segredo e o X-Token ficam no servidor), e a base Oracle é
// escolhida pelo X-Token — Casafruti e Extrafruti são bancos DIFERENTES na
// mesma URL. O roteamento empresa → base tem de acontecer aqui.
//
// TABELA: `TSICUS` (confirmado no dicionário do ERP).
//   · CODCENCUS     código do centro de resultado
//   · DESCRCENCUS   descrição
//   · ATIVO         'S' / 'N'
//   · ANALITICO     'S' = folha (aceita lançamento), 'N' = agrupador
// Medido: a base Extrafruti tem centros como PRESIDENCIA (10101000) e
// EXTRABOM VILA RUBIM (10105022).
//
// CACHE: `sankhya_cache` com chave `centros_custo_<base>` (12 h). A lista muda
// raramente; bater no ERP a cada abertura de modal seria desperdício.
// `?forcar=1` ignora.
// ============================================================================

routerAdd(
  'GET',
  '/backend/v1/cotacoes/centros-resultado',
  (e) => {
    const auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória.')

    const empresa = String(e.requestInfo().query['empresa'] || '').trim()
    const forcar = String(e.requestInfo().query['forcar'] || '') === '1'

    // Casafruti tem base própria; QUALQUER outra empresa usa a base padrão
    // (Extrafruti), que é a do proxy sem X-Token próprio.
    const ehCasa = /casafruti|casafrutti/i.test(empresa)
    const base = ehCasa ? 'casafruti' : 'extrafruti'
    const chave = 'centros_custo_' + base

    // ---------------- cache ----------------
    if (!forcar) {
      try {
        const rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chave })
        if (rec) {
          const txt = rec.getString('payload')
          const gerado = String(rec.getString('gerado_em') || '')
          let idadeH = 999
          try {
            const d = new Date(String(gerado).replace(' ', 'T'))
            if (!isNaN(d.getTime())) idadeH = (Date.now() - d.getTime()) / 3600000
          } catch (_) {}
          if (txt && idadeH < 12) {
            const g = JSON.parse(txt)
            if (g && g.centros && g.centros.length) {
              return e.json(200, {
                ok: true,
                base: base,
                empresa: empresa || '(nao informada)',
                cache: true,
                gerado_em: gerado,
                centros: g.centros,
              })
            }
          }
        }
      } catch (_) {
        /* cache inválido: segue para o ERP */
      }
    }

    // ---------------- credenciais ----------------
    const edgeUrl = String($secrets.get('PGE_EDGE_URL') || '')
    const edgeSecret = String($secrets.get('PGE_PROXY_SECRET') || '')
    if (!edgeUrl) return e.json(502, { ok: false, erro: 'Proxy Sankhya não configurado.' })

    let credCasa = null
    if (ehCasa) {
      try {
        const cfgRec = $app.findFirstRecordByFilter(
          'integracoes_config',
          "integracao = 'sankhya_casafruti'",
        )
        if (cfgRec) {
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
            return s && s.indexOf('\u2022') === -1 ? s : ''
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
          erro: 'X-Token da Casafruti não configurado (Integrações → Sankhya → CASAFRUTI).',
        })
      }
    }

    // ---------------- consulta ----------------
    const corpo = {
      op: 'dbExplorer',
      payload: {
        requestBody: {
          serviceName: 'DbExplorerSP.executeQuery',
          requestBody: {
            sql:
              'SELECT CODCENCUS, DESCRCENCUS, ATIVO, ANALITICO FROM TSICUS ' +
              "WHERE ATIVO = 'S' ORDER BY DESCRCENCUS",
          },
        },
      },
    }
    if (ehCasa) {
      corpo.empresa = 'casafruti'
      corpo.credenciais = credCasa
    }

    let rows = []
    let falha = ''
    try {
      const res = $http.send({
        url: edgeUrl,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': edgeSecret },
        body: JSON.stringify(corpo),
        timeout: 120,
      })
      if (res.statusCode !== 200) {
        falha = 'edge HTTP ' + res.statusCode
      } else {
        const d = res.json || {}
        const rb = (d.data && d.data.responseBody) || {}
        if (rb.rows === undefined) {
          falha = (d.data && (d.data.statusMessage || d.data.erro)) || 'sem rows'
        } else {
          rows = rb.rows || []
        }
      }
    } catch (err) {
      falha = 'excecao: ' + String(err).slice(0, 150)
    }

    if (falha) {
      // fallback: cache antigo (mesmo vencido) é melhor que campo vazio
      try {
        const rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chave })
        if (rec) {
          const txt = rec.getString('payload')
          if (txt) {
            const g = JSON.parse(txt)
            if (g && g.centros && g.centros.length) {
              return e.json(200, {
                ok: true,
                base: base,
                cache: true,
                aviso: 'ERP indisponivel (' + falha + '); usando lista anterior.',
                centros: g.centros,
              })
            }
          }
        }
      } catch (_) {}
      return e.json(502, { ok: false, erro: 'Falha ao consultar a TSICUS: ' + falha })
    }

    const centros = []
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]
      const cod = Number(r[0]) || 0
      const desc = String(r[1] || '').trim()
      if (!cod || !desc) continue
      centros.push({
        codigo: cod,
        descricao: desc,
        analitico: String(r[3] || '').toUpperCase() === 'S',
      })
    }

    // ---------------- grava cache ----------------
    try {
      const agora = new DateTime().string()
      let rec = null
      try {
        rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chave })
      } catch (_) {}
      if (!rec) {
        const col = $app.findCollectionByNameOrId('sankhya_cache')
        rec = new Record(col)
        rec.set('chave', chave)
      }
      rec.set('payload', JSON.stringify({ centros: centros }))
      rec.set('gerado_em', agora)
      rec.set('status', 'ok')
      $app.save(rec)
    } catch (_) {}

    console.log(
      '[centros-resultado] base=' + base + ' empresa=' + (empresa || '-') + ' n=' + centros.length,
    )

    return e.json(200, {
      ok: true,
      base: base,
      empresa: empresa || '(nao informada)',
      cache: false,
      centros: centros,
    })
  },
  $apis.requireAuth(),
)
