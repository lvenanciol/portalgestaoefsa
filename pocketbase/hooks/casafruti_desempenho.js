// CASAFRUTI — DESEMPENHO POR UNIDADE (Sankhya nativo)
// GET /backend/v1/casafruti/desempenho?ano=&mes=[&loja=][&forcar=1]
// Correcoes 07/12/2026: cmv_fonte 'sem_carga' (o 'medio' era um if(false));
// cmv_aa da LOJA com custo do ANO ANTERIOR; cupons_aa como VALOR (a tela
// soma) e cupons_var_aa com a variacao; cmv_aa_valor/cupons_ma/ticket_ma/
// limite_quebra por loja. Custo: fonte unica casafruti_cmv_grupo (CUSSEMICM).

routerAdd(
  'GET',
  '/backend/v1/casafruti/desempenho',
  (e) => {
    const auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória.')

    const q = e.requestInfo().query || {}
    const ano = parseInt(String(q.ano || ''), 10) || new Date().getFullYear()
    const mes = parseInt(String(q.mes || ''), 10) || new Date().getMonth() + 1
    const lojaFiltro = String(q.loja || '').trim()
    const forcar = String(q.forcar || '') === '1'
    /**
     * CACHE des10 — 16/12/2026
     * ========================
     * O `cmv_parcial` do card passou a dividir pelo faturamento TOTAL (`tFat`)
     * em vez do faturamento só das lojas com CMV carregado (`tFatCmv`), para o
     * card fechar com o rodapé do N1 (item a do dono: 48,49% → 48,55%).
     *
     * Subir a chave é OBRIGATÓRIO e não é cosmético: o cache des9 guardava o
     * payload calculado com a régua antiga e tem validade de 720 min. Sem a
     * troca, a correção não apareceria na tela por até 12 h e o dono veria o
     * mesmo 48,49% — exatamente a armadilha que já custou uma rodada neste
     * projeto ("mudou cálculo → sobe a chave na MESMA entrega").
     */
    // des11 (18/12/2026): a janela do A.A estava invertida em dezembro
    // (fim caia em 01/01 do ANO ANTERIOR). Mudou o CALCULO -> sobe a chave,
    // senao o cache serve o A.A zerado e a correcao nao aparece na tela.
    // des12 (25/12/2026): o nome da loja passou a ser o ABREVIADO de Cadastro de
    // Lojas. Mudou o conteúdo -> sobe a chave, senão a grade do Faturamento e
    // o filtro do N1 servem o nome longo por até 6 h.
    const chaveCacheDes = 'casafruti_des12_' + ano + '_' + mes + '_' + (lojaFiltro || 'todas')

    if (!forcar) {
      try {
        const cacheRec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
          c: chaveCacheDes,
        })
        if (cacheRec) {
          const g = JSON.parse(cacheRec.getString('payload') || '{}')
          if (g && g.ok) {
            const idadeMin =
              (Date.now() - new Date(cacheRec.getString('gerado_em') || 0).getTime()) / 60000
            if (idadeMin < 720) {
              g.cache = { hit: true, idade_min: Math.round(idadeMin) }
              return e.json(200, g)
            }
          }
        }
      } catch (_) {}
    }

    const mm = String(mes).padStart(2, '0')
    const proxMes = mes === 12 ? '01' : String(mes + 1).padStart(2, '0')
    const anoFim = mes === 12 ? ano + 1 : ano
    const ini = "TO_DATE('01/" + mm + '/' + ano + "','DD/MM/YYYY')"
    const fim = "TO_DATE('01/" + proxMes + '/' + anoFim + "','DD/MM/YYYY')"
    /**
     * JANELA DO ANO ANTERIOR — CORRIGIDA 18/12/2026 (TAREFA CARDS)
     * ============================================================
     * O DONO: "verificar e corrigir por que existem cards sem valores de A.A,
     * ao filtrar dez/26 como período".
     *
     * CAUSA RAIZ MEDIDA: em DEZEMBRO o fim da janela caía no ANO ERRADO.
     *   mes = 12, ano = 2026
     *     iniAA = 01/12/2025
     *     fimAA = 01/01/2025   <-- proxMes vira '01', mas o ANO ficou (ano-1)
     *   Intervalo ">= 01/12/2025 E < 01/01/2025" é INVERTIDO: o Oracle não
     *   devolve linha nenhuma e o card mostra A.A = 0 sem erro algum.
     *
     * PROVA (sonda no ERP, 18/12/2026): a MESMA consulta com a janela certa
     * devolve 11 lojas e R$ 527.548,19 de perda em dez/2025. O dado sempre
     * existiu — o intervalo é que estava vazio.
     *
     * Só dezembro era afetado: de janeiro a novembro o fim cai no mesmo ano.
     * É por isso que a grade de lojas funcionava (lá o A.A vem da base local)
     * e estes cards não.
     */
    const iniAA = "TO_DATE('01/" + mm + '/' + (ano - 1) + "','DD/MM/YYYY')"
    const anoFimAA = mes === 12 ? ano : ano - 1
    const fimAA = "TO_DATE('01/" + proxMes + '/' + anoFimAA + "','DD/MM/YYYY')"
    const anoMA = mes === 1 ? ano - 1 : ano
    const mesMA = mes === 1 ? 12 : mes - 1
    const mmMA = String(mesMA).padStart(2, '0')
    const proxMAMA = mesMA === 12 ? '01' : String(mesMA + 1).padStart(2, '0')
    const anoFimMA = mesMA === 12 ? anoMA + 1 : anoMA
    const iniMA = "TO_DATE('01/" + mmMA + '/' + anoMA + "','DD/MM/YYYY')"
    const fimMA = "TO_DATE('01/" + proxMAMA + '/' + anoFimMA + "','DD/MM/YYYY')"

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

    let credCasa = null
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
        erro: 'X-Token da Casafruti não configurado (Integrações → Sankhya → aba CASAFRUTI).',
      })
    }

    /**
     * PROGRESSO REAL DO RECALCULO — 16/12/2026 (TAREFA LINKS, autorizada)
     * =================================================================
     * O DONO: "ao clicar/rodar os links Recalcular ou atualizar custo agora,
     * exibir barra de progressao real do recalculo/atualizacao somente durante
     * a execucao com % de evolucao dentro da barra".
     *
     * ANTES: a tela mostrava `segundos` com `% = segundos/75` — um numero
     * INVENTADO, que nao media nada. Em 75 s dizia 100% mesmo faltando metade.
     *
     * AGORA: esta rota tem 8 consultas ao ERP em sequencia. Cada uma vale um
     * peso (as de faturamento/quantidade sao as mais caras) e o andamento vai
     * sendo gravado em `sankhya_cache`, na chave `casafruti_des_prog_<ano>_<mes>`.
     * O front le essa chave a cada 700 ms enquanto o botao esta ativo.
     *
     * ESCRITA SO QUANDO PEDIDO (`&progresso=1`), para nao custar nada na
     * abertura normal da tela.
     */
    const chaveProg = 'casafruti_des_prog_' + ano + '_' + mes
    const gravaProg = function (pct, etapa) {
      if (String(q.progresso || '') !== '1') return
      try {
        const colP = $app.findCollectionByNameOrId('sankhya_cache')
        let recP = null
        try {
          recP = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chaveProg })
        } catch (_) {}
        if (!recP) {
          recP = new Record(colP)
          recP.set('chave', chaveProg)
        }
        recP.set('payload', JSON.stringify({ pct: pct, etapa: etapa }))
        recP.set('gerado_em', new Date().toISOString())
        $app.save(recP)
      } catch (_) {}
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
          timeout: 178,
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
    const round2 = function (v) {
      return v === null || v === undefined ? null : Math.round(v * 100) / 100
    }
    const varPct = function (atual, anterior) {
      if (atual === null || atual === undefined) return null
      if (!anterior) return null
      return Math.round(((atual - anterior) / anterior) * 1000) / 10
    }

    const filtroLoja = /^\d+$/.test(lojaFiltro) ? ' AND CAB.CODEMP = ' + lojaFiltro + ' ' : ''

    // TOPs de venda + fallback do CD (mesma condicao nas 5 janelas)
    const condTop = function (iA, fA) {
      return (
        '  AND ( CAB.CODTIPOPER IN (1101, 1154, 1156) ' +
        '        OR ( CAB.CODTIPOPER IN (1150, 1557, 1109) ' +
        '             AND NOT EXISTS (SELECT 1 FROM TGFCAB X WHERE X.CODEMP = CAB.CODEMP ' +
        "                               AND X.TIPMOV = 'V' AND X.CODTIPOPER IN (1101, 1154, 1156) " +
        '                               AND X.DTNEG >= ' +
        iA +
        '                               AND X.DTNEG < ' +
        fA +
        ' ) ) ) '
      )
    }
    const sqlFat = function (iA, fA) {
      return (
        'SELECT CAB.CODEMP, COUNT(*) CUPONS, ROUND(SUM(CAB.VLRNOTA),2) FATURAMENTO ' +
        'FROM TGFCAB CAB ' +
        "WHERE CAB.TIPMOV = 'V' AND CAB.DTNEG >= " +
        iA +
        ' AND CAB.DTNEG < ' +
        fA +
        condTop(iA, fA) +
        filtroLoja +
        'GROUP BY CAB.CODEMP ORDER BY CAB.CODEMP'
      )
    }
    const sqlQtd = function (iA, fA) {
      return (
        'SELECT CAB.CODEMP, ROUND(SUM(ITE.QTDNEG),2) QTD, ROUND(SUM(ITE.VLRTOT),2) VLR_ITENS ' +
        'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
        "WHERE CAB.TIPMOV = 'V' AND CAB.DTNEG >= " +
        iA +
        ' AND CAB.DTNEG < ' +
        fA +
        condTop(iA, fA) +
        filtroLoja +
        'GROUP BY CAB.CODEMP ORDER BY CAB.CODEMP'
      )
    }

    let rEmp = rodar('SELECT CODEMP, RAZAOABREV FROM TSIEMP ORDER BY CODEMP')
    if (rEmp.erro || !(rEmp.rows || []).length) {
      rEmp = rodar('SELECT CODEMP, RAZAOABREV FROM SANKHYA.TSIEMP ORDER BY CODEMP')
    }
    if (rEmp.erro) return e.json(502, { ok: false, erro: 'empresas: ' + rEmp.erro })
    const nomeEmp = {}
    const admIgnoradas = []
    for (const row of rEmp.rows || []) {
      const ce = n(row[0])
      const nome = row[1] ? String(row[1]) : ''
      if (ce === null) continue
      if (ehAdm(nome)) {
        admIgnoradas.push(nome)
        continue
      }
      nomeEmp[String(ce)] = nome
    }

    /**
     * NOME ABREVIADO DO DONO — 25/12/2026 (pedido b do Léo).
     * =====================================================
     * "Nome das lojas na grade de lojas da tela 'gestão casafruti' e no filtro
     *  de lojas no N1 do card 'faturamento' não estão com o nome abreviado".
     *
     * A grade de lojas do card Faturamento e o seletor de loja do N1 saem
     * DESTA rota, pelo campo `loja`/`empresa` de cada item. Ela lia só o
     * RAZAOABREV do ERP, então vinha "MARIZ E BARROS", "P. ITAPARICA",
     * "CAMPOS DOS GOYT". O abreviado de Cadastro de Lojas passa a mandar.
     */
    try {
      const rsAb = $app.findRecordsByFilter(
        'loja_abreviado',
        "empresa = 'casafruti' && bandeira = 'CASAFRUTI'",
        'codigo',
        200,
        0,
      )
      for (const rAb of rsAb || []) {
        const ceAb = String(rAb.getInt('codigo'))
        const abAb = String(rAb.getString('abreviado') || '').trim()
        if (ceAb && abAb && nomeEmp[ceAb]) nomeEmp[ceAb] = abAb
      }
    } catch (_eAb) {
      try {
        console.log('[desempenho] abreviado falhou: ' + String(_eAb).slice(0, 120))
      } catch (_) {}
    }

    gravaProg(15, 'faturamento do mês')
    const rFat = rodar(sqlFat(ini, fim))
    if (rFat.erro) return e.json(502, { ok: false, erro: 'faturamento: ' + rFat.erro })
    gravaProg(32, 'quantidade vendida')
    const rQtd = rodar(sqlQtd(ini, fim))
    gravaProg(50, 'faturamento do ano anterior')
    const rAA = rodar(sqlFat(iniAA, fimAA))
    gravaProg(66, 'faturamento do mês anterior')
    const rMA = rodar(sqlFat(iniMA, fimMA))
    gravaProg(80, 'quantidade do mês anterior')
    const rQtdMA = rodar(sqlQtd(iniMA, fimMA))
    gravaProg(90, 'quantidade do ano anterior')
    const rQtdAA = rodar(sqlQtd(iniAA, fimAA))

    // CUSTO — fonte unica: casafruti_cmv_grupo (CUSSEMICM)
    const somaCmv = function (periodo) {
      const out = {}
      for (const ce of Object.keys(nomeEmp)) {
        try {
          const regs = $app.findRecordsByFilter(
            'casafruti_cmv_grupo',
            "periodo = '" + periodo + "' && codemp = " + ce + " && nivel = 'pai'",
            '',
            2000,
            0,
          )
          if (regs && regs.length) {
            let soma = 0
            for (const r of regs) soma += Number(r.getFloat('custo_mes')) || 0
            out[ce] = soma
          }
        } catch (_) {}
      }
      return out
    }
    const periodoMes = String(ano) + String(mes).padStart(2, '0')
    /*
     * FONTE ÚNICA DO CMV — 14/12/2026 (item a do dono)
     * =============================================
     * O card dividia o custo LOCAL (`casafruti_cmv_grupo`) pelo faturamento do
     * ERP AO VIVO (`TGFITE`): duas fontes, dois instantes. MEDIDO:
     *   dez/2026  card = 8.390.930,20 de fat.  | local = 4.187.290,67  → 13,45% × 26,95%
     * O custo é o MESMO (1.128.502,54); o denominador é que dobrava.
     *
     * Agora o CMV do card lê custo E faturamento de `casafruti_produto_metricas`
     * — a origem primária N3 que o dono definiu —, a mesma tabela que o nível 3
     * soma e que já alimenta `grupo_metricas` e `cmv_grupo`.
     *
     * O faturamento do card de FATURAMENTO continua vindo do ERP: aqui só se
     * troca a base do indicador CMV, como pedido (item 2: não alterar outros
     * indicadores).
     */
    const somaProd = function (periodo) {
      const out = {}
      for (const ce of Object.keys(nomeEmp)) {
        try {
          let cus = 0
          let fat = 0
          let pag = 0
          while (pag < 40) {
            const lote = $app.findRecordsByFilter(
              'casafruti_produto_metricas',
              "periodo = '" + periodo + "' && codemp = " + ce,
              'id',
              1000,
              pag * 1000,
            )
            if (!lote || !lote.length) break
            for (const r of lote) {
              cus += Number(r.getFloat('custo')) || 0
              fat += Number(r.getFloat('fat')) || 0
            }
            if (lote.length < 1000) break
            pag++
          }
          if (fat || cus) out[ce] = { custo: cus, fat: fat }
        } catch (_eSP) {}
      }
      return out
    }
    /**
     * FATURAMENTO POR LOJA, DE `casafruti_grupo_metricas` — 23/12/2026.
     * ==================================================================
     * É a base COMPLETA e a mesma que o rodapé do N1 do detalhamento soma.
     * Lê `nivel='pai'` (grupo de topo) do período, uma linha por grupo, e soma
     * por `codemp`. Medido no período 202612: 131 registros, 12 por loja,
     * R$ 13.680.665,10 no total — fecha com o detalhamento no centavo.
     *
     * Fica aqui, e não junto de `somaProd`, porque é a fonte do FATURAMENTO do
     * card; `somaProd` continua sendo a fonte do CUSTO do CMV.
     */
    const somaGrupoFat = function (periodo) {
      const out = {}
      try {
        let pag = 0
        while (pag < 40) {
          const lote = $app.findRecordsByFilter(
            'casafruti_grupo_metricas',
            "periodo = '" + periodo + "' && nivel = 'pai'",
            'codemp',
            500,
            pag * 500,
          )
          if (!lote || !lote.length) break
          for (const r of lote) {
            const ce = String(r.getInt('codemp'))
            out[ce] = (out[ce] || 0) + (Number(r.getFloat('fat_mes')) || 0)
          }
          if (lote.length < 500) break
          pag++
        }
      } catch (_eGF) {}
      return out
    }
    const periodoMA =
      String(mes === 1 ? ano - 1 : ano) + String(mes === 1 ? 12 : mes - 1).padStart(2, '0')
    const periodoAA = String(ano - 1) + String(mes).padStart(2, '0')
    const cmvCache = somaCmv(periodoMes)
    /** faturamento e custo da BASE LOCAL (N3/produtos) — base do % CMV do card */
    const prodMes = somaProd(periodoMes)
    /** faturamento por loja da base COMPLETA (grupo_metricas) — fonte da opção A */
    const grupoMes = somaGrupoFat(periodoMes)
    const mapaCmvMA = somaCmv(periodoMA)
    const mapaCmvAA = somaCmv(periodoAA)
    let cmvFaltando = 0
    for (const ce of Object.keys(nomeEmp)) if (cmvCache[ce] === undefined) cmvFaltando++

    const map = function (r, chave) {
      const o = {}
      if (!r || r.erro) return o
      for (const row of r.rows || []) {
        const k = String(n(row[0]))
        if (chave === 'qtd') o[k] = n(row[1]) || 0
        else o[k] = { cupons: n(row[1]) || 0, faturamento: n(row[2]) || 0 }
      }
      return o
    }
    const mapaFat = map(rFat, 'fat')
    const mapaAA = map(rAA, 'fat')
    const mapaMA = map(rMA, 'fat')

    /**
     * COMPLETA O A.A COM A BASE LOCAL — 17/12/2026 (GRADE9)
     * =====================================================
     * O DONO: "ao filtrar dez/26 a coluna R$ A.A na grade de lojas está com
     * valores zerados".
     *
     * MEDIDO: `casafruti_grupo_metricas` tem `fat_aa` = **R$ 36.954.894,40**
     * para 202612 (993 de 1.102 registros). A tela mostrava R$ 0,00 porque o
     * A.A vinha SÓ da consulta ao vivo ao ERP (`rAA`), no intervalo de
     * dez/2025 — e dez/2025 não está carregado, então a consulta não tem o
     * que devolver.
     *
     * Aqui completo o mapa com a base local APENAS onde o ERP não trouxe
     * valor: o ERP continua tendo prioridade quando responde, e a loja que
     * ele cobriu nunca é sobrescrita.
     */
    let aaDaBaseLocal = 0
    try {
      /**
       * SOMA POR LOJA — corrigido em 17/12/2026 (rodada da tarde)
       * =======================================================
       * A versao anterior ATRIBUIA a cada linha, e a loja ficava com o valor
       * de UM grupo. MEDIDO: loja 12 tem 12 linhas de nivel pai somando
       * R$ 4.143.973,79; a primeira linha sozinha da R$ 1.049.498,14 — e era
       * esse valor errado que ia para a grade, fazendo o "R$ A.A" parecer
       * igual ao proprio mes.
       *
       * Aqui acumulo em `somaAA` (fora do mapaAA, para nao misturar com o
       * que veio do ERP) e so aplico depois.
       *
       * NIVEL: `grupo_metricas` guarda `pai` e `filho` na MESMA tabela.
       * Somar os dois dobraria o valor — uso so `pai`, que e o nivel da
       * grade de lojas. Conferido: soma(pai) por loja = soma(filho) por
       * loja (1.862.806,09 nas duas), entao qualquer um dos dois serve;
       * `pai` tem menos linhas e e mais rapido.
       */
      const somaAA = {}
      /* cupons do ano anterior, mesma fonte e mesmo laco (18/12/2026) */
      const somaCupAA = {}
      let pgAA = 0
      while (pgAA < 12) {
        const loteAA = $app.findRecordsByFilter(
          'casafruti_grupo_metricas',
          "periodo = '" + periodoMes + "' && nivel = 'pai'",
          'codemp',
          500,
          pgAA * 500,
        )
        if (!loteAA || !loteAA.length) break
        for (const rAA2 of loteAA) {
          const ceAA = String(rAA2.getInt('codemp'))
          const vAA = Number(rAA2.getFloat('fat_aa')) || 0
          /**
           * CUPONS DO ANO ANTERIOR — 18/12/2026 (TAREFA CARDS)
           * ==================================================
           * O DONO: "cards sem valores de A.A ao filtrar dez/26".
           *
           * MEDIDO: `cupons_aa` saia 0 porque este laco completava SO o
           * faturamento. A coluna `cup_aa` existe em
           * `casafruti_grupo_metricas` (junto de fat_aa/qtd_aa) e nunca era
           * lida — os cupons vinham apenas do ERP ao vivo, que nao tem a
           * competencia anterior carregada.
           *
           * Agora os dois andam juntos: se a linha tem fat_aa, o cup_aa dela
           * entra no acumulador da mesma loja.
           */
          const cAA = Number(rAA2.getFloat('cup_aa')) || 0
          if (vAA <= 0 && cAA <= 0) continue
          somaAA[ceAA] = (somaAA[ceAA] || 0) + vAA
          somaCupAA[ceAA] = (somaCupAA[ceAA] || 0) + cAA
        }
        if (loteAA.length < 500) break
        pgAA++
      }
      /* aplica a soma, so onde o ERP nao trouxe valor */
      for (const ceAA of Object.keys(somaAA)) {
        const atual = mapaAA[ceAA]
        /**
         * COMPLETA FATURAMENTO **E** CUPONS — 18/12/2026 (TAREFA CARDS).
         * Antes so o faturamento era completado; `cupons` continuava 0 e o
         * card de Cupons exibia A.A vazio mesmo com a base tendo `cup_aa`.
         * O ERP continua tendo prioridade: so preencho o que veio zero.
         */
        const erpFat = atual ? Number(atual.faturamento) || 0 : 0
        const erpCup = atual ? Number(atual.cupons) || 0 : 0
        const cupLocal = Number(somaCupAA[ceAA]) || 0
        if (!(erpFat > 0) || !(erpCup > 0)) {
          mapaAA[ceAA] = {
            cupons: erpCup > 0 ? erpCup : cupLocal,
            faturamento: erpFat > 0 ? erpFat : somaAA[ceAA],
            fonte: 'base_local',
          }
          aaDaBaseLocal++
        }
      }
      try {
        console.log(
          '[des] A.A da base local: lojas=' +
            Object.keys(somaAA).length +
            ' aplicadas=' +
            aaDaBaseLocal +
            ' total=' +
            Math.round(
              Object.keys(somaAA).reduce(function (s, k) {
                return s + somaAA[k]
              }, 0) * 100,
            ) /
              100,
        )
      } catch (_) {}
    } catch (eAA2) {
      try {
        console.log('[des] A.A da base local falhou: ' + String(eAA2).slice(0, 90))
      } catch (_) {}
    }
    const mapaQtd = {}
    for (const row of rQtd.rows || []) {
      mapaQtd[String(n(row[0]))] = { qtd: n(row[1]) || 0, vlrItens: n(row[2]) || 0 }
    }
    const mapaQtdMA = map(rQtdMA, 'qtd')
    const mapaQtdAA = map(rQtdAA, 'qtd')

    const lojas = []
    const chaves = Object.keys(nomeEmp).sort(function (a, b) {
      return Number(a) - Number(b)
    })
    for (const k of chaves) {
      const fat = mapaFat[k]
      if (!fat || !fat.faturamento) continue
      const qd = mapaQtd[k] || { qtd: 0, vlrItens: 0 }
      const temExato = typeof cmvCache[k] === 'number'
      /**
       * BASE DO % CMV = N3 (produtos) — item (a) do dono, 14/12/2026.
       * Custo E denominador da MESMA tabela que o nível 3 soma. Fallback:
       * custo de `cmv_grupo` ÷ faturamento do ERP, só para loja sem carga.
       */
      const pLocal = prodMes[k]
      const custo = pLocal ? Number(pLocal.custo) || 0 : temExato ? cmvCache[k] : 0
      const cmvFat =
        pLocal && Number(pLocal.fat) > 0 ? Number(pLocal.fat) : Number(fat.faturamento) || 0
      /**
       * O FATURAMENTO QUE A LINHA EXIBE — 23/12/2026 (opção A do dono).
       * Uma variável só, usada por `faturamento`, `preco_medio`, `ticket_medio`,
       * `cresc_aa` e `cresc_ma`. Antes era o mesmo ternário repetido em 5
       * lugares — e bastava um ficar para trás para a linha se contradizer.
       */
      /**
       * ORIGEM DO FATURAMENTO DA LINHA — MEDIDO, NÃO SUPOSTO (23/12/2026).
       * ==================================================================
       * Primeira tentativa da opção A usou `prodMes` (produto_metricas). MEDIDO
       * e rejeitado: `casafruti_produto_metricas` do período 202612 está
       * INCOMPLETA — lojas 12, 13 e 14 com ZERO registros e a loja 10 truncada
       * em 3.000 de 5.248. Somando, dava R$ 6,96 Mi contra os R$ 13,68 Mi reais.
       * Usá-la faria o card mentir para 4 das 10 lojas.
       *
       * `casafruti_grupo_metricas` (nível pai) está COMPLETA: 131 registros,
       * 12 por loja, soma R$ 13.680.665,10 — exatamente o rodapé do N1 do
       * detalhamento. É a MESMA base que a grade por grupo soma, e é a única
       * que fecha loja por loja.
       *
       * Confronto por loja (grupo_metricas × produto_metricas):
       *   1 → 1.291.831,41 × 1.291.831,41   8 → 1.205.075,51 × 1.205.075,51
       *   3 →   679.750,69 ×   679.750,69   9 → 1.048.859,50 × 1.048.859,50
       *   4 → 1.592.380,82 × 1.592.380,82  10 →   691.546,34 ×   550.128,66 ⚠
       *   6 → 1.225.517,11 × 1.225.517,11  12 → 3.634.543,99 ×         0,00 ⚠
       *                                   13 → 1.214.016,56 ×         0,00 ⚠
       *                                   14 → 1.097.143,17 ×         0,00 ⚠
       * Onde produto_metricas tem dado, as duas batem no centavo — é a mesma
       * conta. A diferença é só COBERTURA.
       */
      /**
       * `grupoMes[loja]` é o NÚMERO já somado (não um objeto com `.fat`).
       * A primeira versão testava `gLocal.fat`, que em número é `undefined`,
       * e o ternário caía sempre no fallback — a opção A não fazia efeito.
       */
      const gLocal = Number(grupoMes[k] || 0)
      const fatLinha =
        gLocal > 0 ? gLocal : pLocal && Number(pLocal.fat) > 0 ? Number(pLocal.fat) : cmvFat
      const aa = mapaAA[k] || { cupons: 0, faturamento: 0 }
      const ma = mapaMA[k] || { cupons: 0, faturamento: 0 }
      const cmvPct = cmvFat ? round2((custo / cmvFat) * 100) : null
      // CMV A.A da LOJA: custo do ANO ANTERIOR / faturamento do ano anterior.
      // Antes usava o custo do MES — base trocada contra o consolidado.
      const custoAA2 = typeof mapaCmvAA[k] === 'number' ? mapaCmvAA[k] : null
      const cmvAA =
        custoAA2 !== null && aa.faturamento ? round2((custoAA2 / aa.faturamento) * 100) : null
      const custoMA = mapaCmvMA[k] || 0
      const qtdMA = mapaQtdMA[k] || 0
      const cmvMA = ma.faturamento ? round2((custoMA / ma.faturamento) * 100) : null
      const precoMA = qtdMA ? round2(ma.faturamento / qtdMA) : null
      const ticketMA = ma.cupons ? round2(ma.faturamento / ma.cupons) : null

      lojas.push({
        codemp: Number(k),
        empresa: nomeEmp[k],
        loja: nomeEmp[k],
        codparc: Number(k),
        rede: 'CASAFRUTI',
        bandeira: 'CASAFRUTI',
        cupons: fat.cupons,
        /**
         * FATURAMENTO DA LOJA = BASE LOCAL (N3), NÃO O VLRNOTA — 23/12/2026.
         * ================================================================
         * O DONO (opção A autorizada nesta data): o card e o detalhamento
         * tinham DUAS contas de faturamento.
         *
         *   card (aqui)     : SUM(TGFCAB.VLRNOTA) por loja   → R$ 14.771.783,27
         *   detalhamento N1 : SUM(TGFITE.VLRTOT rateado)     → R$ 13.680.665,10
         *
         * MEDIDO: VLRNOTA da nota inteira = R$ 21.361.466,70; o valor por item,
         * só nas operações de venda (1101/1154/1156), = R$ 14.824.063,57; a
         * base local `casafruti_grupo_metricas` = R$ 13.680.665,10. A diferença
         * de R$ 1.143.398,47 entre os dois últimos é itens de operações que o
         * detalhamento exclui — o card não podia continuar somando o que o
         * próprio detalhamento descarta.
         *
         * `pLocal.fat` é a soma de `casafruti_produto_metricas.fat` da loja no
         * período — a MESMA base que já alimenta o custo do CMV nesta linha
         * (linha acima) e a mesma que o rodapé do N1 soma. Custos e receita
         * passam a vir do MESMO conjunto, que é a regra do projeto.
         *
         * FALLBACK: loja sem carga local usa o ERP (`fat.faturamento`), como já
         * acontecia com o denominador do CMV.
         */
        faturamento: round2(fatLinha),
        quantidade: qd.qtd,
        valor_itens: round2(qd.vlrItens),
        preco_medio: qd.qtd ? round2(fatLinha / qd.qtd) : null,
        ticket_medio: fat.cupons ? round2(fatLinha / fat.cupons) : null,
        custo: round2(custo),
        cmv_fonte: temExato ? 'cfsa' : 'sem_carga',
        cmv_aa_valor: custoAA2 === null ? null : round2(custoAA2),
        cmv_parcial: cmvPct,
        cmv_orcado: null,
        cmv_aa: cmvAA,
        faturamento_aa: round2(aa.faturamento),
        /**
         * CRESCIMENTO CONTRA A MESMA BASE — 23/12/2026 (opção A).
         * Se o faturamento do mês passa a vir da base local, comparar com o
         * A.A/M.A do ERP seria crescimento entre fontes diferentes. O A.A e o
         * M.A continuam vindo do ERP (é o que existe para período fechado),
         * mas a variação passa a ser calculada sobre o MESMO número que a
         * linha exibe — o `faturamentoLocal`.
         */
        cresc_aa: varPct(fatLinha, aa.faturamento),
        cupons_aa: aa.cupons,
        cupons_var_aa: varPct(fat.cupons, aa.cupons),
        faturamento_ma: round2(ma.faturamento),
        cupons_ma: ma.cupons,
        cmv_ma: cmvMA,
        ticket_ma: ticketMA,
        preco_ma: precoMA,
        cresc_ma: varPct(fatLinha, ma.faturamento),
        cupons_var_ma: varPct(fat.cupons, ma.cupons),
        limite_quebra: null,
        meta: null,
        ating_venda: null,
        tipoloja: 'Loja',
        loja_nova: false,
        funcionarios: 0,
      })
    }

    const rLojas = rodar(
      'SELECT DISTINCT CAB.CODEMP FROM TGFCAB CAB ' +
        "WHERE CAB.TIPMOV = 'V' AND CAB.CODTIPOPER IN (1101, 1154, 1156) AND CAB.DTNEG >= " +
        ini +
        ' AND CAB.DTNEG < ' +
        fim +
        (filtroLoja ? filtroLoja : '') +
        ' ORDER BY CAB.CODEMP',
    )
    const tem1154 = {}
    if (!rLojas.erro) {
      for (const row of rLojas.rows || []) tem1154[String(n(row[0]))] = true
    }

    let tFat = 0
    let tFatCmv = 0
    let tQtd = 0
    let tCup = 0
    let tCusto = 0
    let tFatAA = 0
    let tCupAA = 0
    let tCustoAA = 0
    let tQtdAA = 0
    let tFatMA = 0
    let tCupMA = 0
    let tCustoMA = 0
    let tQtdMA = 0
    let qtdLojas = 0
    let qtdCds = 0
    let lojasSemCarga = 0
    for (const l of lojas) {
      const k = String(l.codemp)
      const ehLoja = !!tem1154[k]
      l.tipo = ehLoja ? 'LOJA' : 'CD'
      if (!ehLoja) {
        qtdCds++
        continue
      }
      qtdLojas++
      if (l.cmv_fonte !== 'cfsa') lojasSemCarga++
      tFat += l.faturamento || 0
      tFatCmv += (prodMes[k] && Number(prodMes[k].fat)) || 0
      tQtd += l.quantidade || 0
      tCup += l.cupons || 0
      tCusto += l.custo || 0
      tFatAA += l.faturamento_aa || 0
      tFatMA += l.faturamento_ma || 0
      const aa = mapaAA[k]
      if (aa) tCupAA += aa.cupons || 0
      const ma = mapaMA[k]
      if (ma) tCupMA += ma.cupons || 0
      if (mapaCmvAA[k] !== undefined) tCustoAA += mapaCmvAA[k]
      if (mapaCmvMA[k] !== undefined) tCustoMA += mapaCmvMA[k]
      tQtdMA += mapaQtdMA[k] || 0
      tQtdAA += mapaQtdAA[k] || 0
    }
    let cdFat = 0
    let cdCup = 0
    let cdCusto = 0
    for (const l of lojas) {
      if (l.tipo !== 'CD') continue
      cdFat += l.faturamento || 0
      cdCup += l.cupons || 0
      cdCusto += l.custo || 0
    }

    const out = {
      ok: true,
      schema_v: 4,
      empresa: 'Casafruti',
      fonte: 'TGFCAB + TGFITE · TOPs 1101/1154/1156 · custo de casafruti_cmv_grupo (CUSSEMICM)',
      periodo: 'Mês ' + mm + '/' + ano,
      comparativos: { aa: 'mesmo mês de ' + (ano - 1), ma: mmMA + '/' + anoMA },
      filtros_aplicados: { ano: ano, mes: mes, loja: lojaFiltro || null },
      adm_ignoradas: admIgnoradas,
      kpis: {
        faturamento: round2(tFat),
        quantidade_kg: round2(tQtd),
        preco_medio: tQtd ? round2(tFat / tQtd) : null,
        cupons: tCup,
        ticket_medio: tCup ? round2(tFat / tCup) : null,
        cmv_valor: round2(tCusto),
        /**
         * CARD = RODAPÉ DO N1 — item (a), 16/12/2026
         * =========================================
         * O DONO: "ao filtrar período dez/26, o valor no card CMV = 48,49%
         * está diferente do exibido no rodapé da tela do card CMV no N1 =
         * 48,55%, sendo que o card deve exibir o total do rodapé do N1".
         *
         * CAUSA MEDIDA: o numerador somava o custo de TODAS as lojas
         * (R$ 4.460.057,51), mas o denominador `tFatCmv` somava o faturamento
         * apenas das lojas COM carga de CMV (R$ 8.608.787,15). O faturamento
         * das outras lojas (R$ 578.622,79) ficava de fora da conta e derrubava
         * a taxa: 48,49% em vez de 48,55%.
         *
         * O campo `cmv_faltando` do próprio payload denunciava: 8 lojas sem
         * carga. O card sabia que faltavam lojas e dividia pelas que tinha.
         *
         * AGORA: o denominador é o faturamento TOTAL (`tFat`) — a mesma base
         * que o rodapé do N1 e o N3 usam. Custo e faturamento passam a ser
         * grandezas do MESMO conjunto, e o card fecha com o N1 por construção.
         *
         * `tFatCmv` continua calculado porque `cmv_exato_lojas` e
         * `cmv_faltando` o usam como diagnóstico de cobertura da carga.
         */
        cmv_parcial: tFat ? round2((tCusto / tFat) * 100) : null,
        cmv_exato_lojas: qtdLojas - lojasSemCarga,
        cmv_faltando: cmvFaltando,
        faturamento_aa: round2(tFatAA),
        cresc_aa: varPct(tFat, tFatAA),
        cupons_aa: tCupAA,
        cupons_var_aa: varPct(tCup, tCupAA),
        faturamento_ma: round2(tFatMA),
        cresc_ma: varPct(tFat, tFatMA),
        cupons_ma: tCupMA,
        cupons_var_ma: varPct(tCup, tCupMA),
        cmv_ma: tFatMA ? round2((tCustoMA / tFatMA) * 100) : null,
        cmv_ma_valor: round2(tCustoMA),
        cmv_aa_valor: round2(tCustoAA),
        cmv_aa: tFatAA ? round2((tCustoAA / tFatAA) * 100) : null,
        ticket_ma: tCupMA ? round2(tFatMA / tCupMA) : null,
        ticket_aa: tCupAA ? round2(tFatAA / tCupAA) : null,
        preco_ma: tQtdMA ? round2(tFatMA / tQtdMA) : null,
        preco_aa: tQtdAA ? round2(tFatAA / tQtdAA) : null,
        lojas: qtdLojas,
        cds: qtdCds,
        escopo: 'Somente lojas. O CD aparece em bloco próprio, fora da grade.',
      },
      cd_resumo: qtdCds
        ? {
            faturamento: round2(cdFat),
            cupons: cdCup,
            cmv_valor: round2(cdCusto),
            cmv_parcial: cdFat ? round2((cdCusto / cdFat) * 100) : null,
            ticket_medio: cdCup ? round2(cdFat / cdCup) : null,
          }
        : null,
      lojas: lojas.filter(function (l) {
        return l.tipo === 'LOJA'
      }),
      cache: { hit: false },
    }

    try {
      const col = $app.findCollectionByNameOrId('sankhya_cache')
      let rec = null
      try {
        rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chaveCacheDes })
      } catch (_) {}
      if (!rec) rec = new Record(col)
      rec.set('chave', chaveCacheDes)
      rec.set('payload', JSON.stringify(out))
      rec.set('gerado_em', new DateTime().string())
      rec.set('status', 'ok')
      $app.save(rec)
    } catch (errC) {
      try {
        console.log('[casafruti/des] cache: ' + String(errC).slice(0, 120))
      } catch (_) {}
    }

    return e.json(200, out)
  },
  $apis.requireAuth(),
)
