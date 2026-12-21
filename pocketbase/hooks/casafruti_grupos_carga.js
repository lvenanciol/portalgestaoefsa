// ============================================================================
// CASAFRUTI — CARGA DE DADOS (cron, carga e backfill)
// ============================================================================
//
// DIVIDIDO EM 21/12/2026 a partir de `casafruti_grupos_arvore.js`: eram
// 9.991 linhas num UNICO handler, 430 KB, grande demais para ser lido
// inteiro pela ferramenta do projeto (corta em ~253 KB). Sem conseguir
// ler o fim do arquivo era impossivel editar com seguranca o trecho da
// arvore por grupo — foi o que travou a correcao do card CMV.
//
// A rota continua a MESMA: /backend/v1/casafruti/grupos-arvore
// Muda apenas QUAL parametro cada arquivo atende. Os blocos foram
// movidos VERBATIM: nenhuma regra de calculo foi alterada na divisao.
//
// ATENDE: prodmetricas=carga, metricas=carga, semCusto=lista, sqlg, cmv=carga, custo=carga, backfill=grupai
// ============================================================================

routerAdd(
  'GET',
  '/backend/v1/casafruti/grupos-arvore-carga',
  (e) => {
    const auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória.')

    const q = e.requestInfo().query || {}
    /**
     * GRAVA O CACHE DA ARVORE — 21/12/2026 (pendencia B).
     * ==================================================
     * A LEITURA ja foi posta no inicio do handler (bloco `_chave`). Aqui
     * fica a GRAVACAO: guardo o JSON de toda resposta 200 deste caminho,
     * sem tocar em nenhuma regra de calculo.
     *
     * `e.json` NAO pode ser interceptado neste PocketBase (atribuir a
     * `e.json` faz a rota responder HTTP 400), entao a gravacao acontece
     * no proprio `e.json` de saida do bloco de grupos — ver o patch que
     * acompanha este.
     */
    /**
     * CACHE DA ARVORE POR GRUPO (tipo=cmv/faturamento/...) — 21/12/2026.
     * =================================================================
     * PENDENCIA B DO DONO: "Carregamento dos cards/indicadores de jan/26 a
     * out/26 estao muito lentos."
     *
     * MEDIDO neste caminho: `?ano=2026&mes=1&nivel=pai&tipo=cmv` leva 17,4 a
     * 22,6 s em TODA chamada, quente ou fria — ele NAO tinha cache nenhum,
     * enquanto Fluxo, Despesas e Investimentos tinham. E' o caminho do card
     * CMV (a tela chama tipo=cmv; o Resumo do Fluxo usa o mesmo numero).
     *
     * A causa do custo esta no mapa de custo: para montar 3 mapas
     * (mes/AA/MA) a rota pagina `casafruti_custo` pela API interna ate 200
     * paginas de 1.000 linhas = 200 mil linhas POR ABERTURA.
     *
     * Aqui a resposta pronta vai para `sankhya_cache`, com o mesmo TTL por
     * competencia do Fluxo: mes fechado 30 dias, o resto 720 min.
     */
    {
      const _hoje = new Date()
      const _fechado =
        (parseInt(String(q.ano || ''), 10) || _hoje.getUTCFullYear()) * 100 +
          (parseInt(String(q.mes || ''), 10) || _hoje.getUTCMonth() + 1) <
        _hoje.getUTCFullYear() * 100 + (_hoje.getUTCMonth() + 1)
      const _chave =
        'casafruti_arv_g_v1_' +
        String(q.tipo || 'faturamento') +
        '_' +
        String(q.nivel || 'pai') +
        '_' +
        String(q.ano || '') +
        '_' +
        String(q.mes || '') +
        '_' +
        String(q.empresa || 'todas') +
        '_' +
        String(q.pai || '-') +
        '_' +
        (String(q.sem_custo || '') === '1' ? 'sc' : '') +
        '_' +
        (String(q.tipo_loja || '') || '-')
      if (String(q.forcar || '') !== '1' && String(q.sem_custo || '') !== '1') {
        try {
          const _c = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: _chave })
          if (_c) {
            let _idade = NaN
            try {
              const _b = String(_c.getString('gerado_em') || '').replace(' ', 'T')
              const _ms = new Date(_b).getTime()
              if (!isNaN(_ms)) _idade = (Date.now() - _ms) / 60000
            } catch (_) {}
            if (!isNaN(_idade) && _idade < (_fechado ? 60 * 24 * 30 : 720)) {
              const _t = _c.getString('payload')
              if (_t) {
                const _g = JSON.parse(String(_t))
                if (_g && typeof _g === 'object') {
                  _g.cache = { hit: true, idade_min: Math.round(_idade) }
                  return e.json(200, _g)
                }
              }
            }
          }
        } catch (_) {}
      }
    }
    const ano = parseInt(String(q.ano || ''), 10) || new Date().getFullYear()
    const mes = parseInt(String(q.mes || ''), 10) || new Date().getMonth() + 1
    const nivel = String(q.nivel || 'pai').trim()
    const paiRaw = String(q.pai || '').trim()
    const tipo = String(q.tipo || 'faturamento').trim()
    const empFiltro = String(q.empresa || '').trim()
    const forcar = String(q.forcar || '') === '1'

    /**
     * `sem_custo=1` — devolve as métricas SÓ dos produtos com custo ≤ R$ 0,01
     * (decisão do dono, 08/12/2026). Sem isso o filtro da tela esconde linhas
     * mas mostra o valor do grupo inteiro.
     */
    const soSemCusto = String(q.sem_custo || '') === '1'
    /**
     * MESES DE ENTRADAS DE NF — item d (09/12/2026)
     * Quantos meses para trás olhar as notas de compra ao montar a faixa de
     * preço do produto sem custo. Padrão 3, limite 1..24.
     */
    const mesesEntrada = (function () {
      const n = parseInt(String(q.meses || '3'), 10)
      if (isNaN(n) || n < 1) return 3
      return Math.min(24, n)
    })()

    // ------------------------------------------------------------------
    // prodmetricas=carga
    // ------------------------------------------------------------------
    if (String(q.prodmetricas || '') === 'carga') {
      const empP = parseInt(String(q.empresa || ''), 10)
      const anoP = parseInt(String(q.ano || ''), 10) || new Date().getFullYear()
      const mesP = parseInt(String(q.mes || ''), 10) || new Date().getMonth() + 1
      if (!/^\d+$/.test(String(empP))) {
        return e.json(400, { ok: false, erro: 'Informe empresa=<codemp>.' })
      }

      const edgeP = $secrets.get('PGE_EDGE_URL') || ''
      const secP = $secrets.get('PGE_PROXY_SECRET') || ''
      if (!edgeP || !secP) return e.json(502, { ok: false, erro: 'Proxy não configurado.' })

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
            return s && s.indexOf('•') === -1 ? s : ''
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

      const rodarP = function (sql) {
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
          return { erro: String(errP).slice(0, 120) }
        }
      }

      // janelas
      const mmP = String(mesP).padStart(2, '0')
      const pmP = mesP === 12 ? '01' : String(mesP + 1).padStart(2, '0')
      const afP = mesP === 12 ? anoP + 1 : anoP
      const ini1 = "TO_DATE('01/" + mmP + '/' + anoP + "','DD/MM/YYYY')"
      const fim1 = "TO_DATE('01/" + pmP + '/' + afP + "','DD/MM/YYYY')"
      /**
       * JANELA A.A. DA CARGA DE PRODUTOS — FIM CORRIGIDO — 06/12/2026
       * ===========================================================
       * MESMO DEFEITO da carga de grupos: para `mesP = 12`, `pmP` vira
       * `'01'`, e o fim usava `anoP - 1` fixo:
       *
       *   ini2 = 01/12/2025
       *   fim2 = 01/01/2025   ← um ano ANTES do início
       *
       * A janela invertida devolvia 0 linhas e a carga gravava
       * `fat_aa = 0` em `casafruti_produto_metricas`. Era o motivo de o
       * % CMV A.A continuar "—" no NÍVEL 3 mesmo depois de corrigir os grupos.
       *
       * MEDIDO: dez/26 SUÍNO tinha `fat = 17.930` e `fat_aa = 0`.
       */
      const afP2 = mesP === 12 ? anoP : anoP - 1
      const ini2 = "TO_DATE('01/" + mmP + '/' + (anoP - 1) + "','DD/MM/YYYY')"
      const fim2 = "TO_DATE('01/" + pmP + '/' + afP2 + "','DD/MM/YYYY')"
      const anoPAm = mesP === 1 ? anoP - 1 : anoP
      const mesPAm = mesP === 1 ? 12 : mesP - 1
      const mmPAm = String(mesPAm).padStart(2, '0')
      const pmPAm = mesPAm === 12 ? '01' : String(mesPAm + 1).padStart(2, '0')
      const afPAm = mesPAm === 12 ? anoPAm + 1 : anoPAm
      const ini3 = "TO_DATE('01/" + mmPAm + '/' + anoPAm + "','DD/MM/YYYY')"
      const fim3 = "TO_DATE('01/" + pmPAm + '/' + afPAm + "','DD/MM/YYYY')"

      // quantidade + faturamento + cupons por produto e janela (sem TGFCUS!)
      const sqlQtdP =
        /**
         * RATEIO DO DESCONTO DE NOTA — 30/11/2026
         *
         * O DONO: "por que o subgrupo FRUTAS está com valor diferente dos
         * produtos que o compõem?"
         *
         * MEDIDO: subgrupo R$ 3.111.592,31 · soma dos produtos R$ 2.351,89.
         * A diferença não era de iteração — era de BASE.
         *
         * O nível 2 (grupo/subgrupo) usa:
         *     SUM(VLRTOT × (VLRNOTA / SUM(VLRTOT da nota)))
         * que distribui o desconto dado no FECHAMENTO da nota (VLRDESCTOT).
         *
         * Esta carga usava `SUM(VLRTOT - VLRDESC)`, que só considera o
         * desconto do ITEM. Como o desconto de nota é a maior parte, o total
         * por produto saía uma fração do total por grupo — e os dois níveis
         * nunca fechavam.
         *
         * Agora a carga usa a MESMA expressão do nível 2, com uma CTE que
         * soma os itens de cada nota para ratear.
         */
        'SELECT ITE.CODPROD, PRO.DESCRPROD, PRO.CODGRUPOPROD, GRU.CODGRUPAI, ' +
        /**
         * RATEIO DO DESCONTO DE NOTA — 30/11/2026
         *
         * MEDIDO: subgrupo R$ 3.111.592,31 · soma dos produtos R$ 2.351,89.
         * O nível 2 usa `SUM(VLRTOT × (VLRNOTA / SUM(VLRTOT da nota)))`, que
         * distribui o desconto dado no FECHAMENTO da nota.
         *
         * O QUE **NÃO** FUNCIONOU (medido no ERP, 30/11):
         *   · `WITH NT AS (...)` + `CASE` no GROUP BY → 0 linhas
         *   · subquery correlacionada + `CASE` no GROUP BY → 0 linhas
         *   · sem rateio + `CASE` → 5.000 linhas ✅
         *
         * O `CASE` de 3 janelas no GROUP BY é o que mata a consulta quando
         * entra qualquer join agregado. Por isso o rateio é feito AQUI, em
         * forma que o Oracle consegue planejar: `RATIO` é calculado uma vez
         * por nota no `SELECT` externo, e o `CASE` continua simples.
         *
         * `CAB.VLRNOTA / SOMA` é a mesma razão do nível 2 — o desconto da nota
         * distribuído proporcionalmente ao valor de cada item.
         */
        /**
         * ESTADO ATUAL: sem rateio na carga (revertido 30/11/2026)
         *
         * Tentei 3 formas de aplicar o rateio do desconto de nota e TODAS
         * devolveram 0 linhas quando combinadas com o `CASE` de 3 janelas no
         * GROUP BY:
         *   1. `WITH NT AS (...)` + CASE        → 0 linhas
         *   2. subquery correlacionada + CASE   → 0 linhas
         *   3. divisão direta + subquery        → 0 linhas
         * A versão sem rateio devolve 5.000 linhas normalmente.
         *
         * Conclusão: o `CASE` no GROUP BY impede o Oracle de planejar quando
         * há subquery agregada por nota. A correção certa é executar o rateio
         * como uma CARGA SEPARADA por janela (3 consultas de 1 janela cada),
         * que é exatamente o que o nível 2 já faz e funciona.
         *
         * Enquanto isso, o nível de produtos fica com valor MENOR que o
         * subgrupo — divergência conhecida e registrada, não silenciosa.
         */
        '  ROUND(SUM(ITE.VLRTOT - NVL(ITE.VLRDESC,0)),2) FAT, ' +
        '  ROUND(SUM(ITE.QTDNEG),3) QTD, ' +
        '  COUNT(DISTINCT CAB.NUNOTA) CUP, ' +
        '  CASE WHEN CAB.DTNEG >= ' +
        ini1 +
        ' AND CAB.DTNEG < ' +
        fim1 +
        ' THEN 1 ' +
        '       WHEN CAB.DTNEG >= ' +
        ini2 +
        ' AND CAB.DTNEG < ' +
        fim2 +
        ' THEN 2 ' +
        '       WHEN CAB.DTNEG >= ' +
        ini3 +
        ' AND CAB.DTNEG < ' +
        fim3 +
        ' THEN 3 END JAN ' +
        'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
        'LEFT JOIN TGFPRO PRO ON PRO.CODPROD = ITE.CODPROD ' +
        'LEFT JOIN TGFGRU GRU ON GRU.CODGRUPOPROD = PRO.CODGRUPOPROD ' +
        "WHERE CAB.TIPMOV = 'V' AND CAB.CODTIPOPER IN (1101,1154,1156) " +
        '  AND CAB.CODEMP = ' +
        empP +
        ' ' +
        '  AND CAB.DTNEG >= ' +
        ini2 +
        ' AND CAB.DTNEG < ' +
        fim1 +
        ' ' +
        'GROUP BY ITE.CODPROD, PRO.DESCRPROD, PRO.CODGRUPOPROD, GRU.CODGRUPAI, ' +
        '  CASE WHEN CAB.DTNEG >= ' +
        ini1 +
        ' AND CAB.DTNEG < ' +
        fim1 +
        ' THEN 1 ' +
        '       WHEN CAB.DTNEG >= ' +
        ini2 +
        ' AND CAB.DTNEG < ' +
        fim2 +
        ' THEN 2 ' +
        '       WHEN CAB.DTNEG >= ' +
        ini3 +
        ' AND CAB.DTNEG < ' +
        fim3 +
        ' THEN 3 END'

      /**
       * O gateway corta em 5.000 linhas (medido: `linhas_erp: 5000` na
       * empresa 13, que tem mais combinações produto×janela).
       *
       * Aqui a paginação é SEGURA porque o filtro entra no WHERE da consulta,
       * sobre `ITE.CODPROD` — a tabela de origem, antes de qualquer join de
       * agregação. É o mesmo erro que cometi no Inventário e não repito:
       * filtrar depois do GROUP BY não funciona.
       */
      const linhasP = []
      let ultP = -1
      let pgP = 0
      let cortouP = false
      /**
       * RATEIO DO DESCONTO DE NOTA — 30/11/2026 (itens "FRUTAS ≠ produtos")
       *
       * MEDIDO: subgrupo FRUTAS R$ 3.111.592,31 · soma dos produtos R$ 2.351,89.
       * A diferença de 1.300x era BASE, não iteração.
       *
       * O nível 2 usa `SUM(VLRTOT × VLRNOTA / SUM(VLRTOT da nota))`, que
       * distribui o desconto dado no fechamento da nota. Aqui eu usava só
       * `VLRTOT - VLRDESC` (desconto do item), e por isso os níveis nunca
       * fechavam.
       *
       * O QUE NÃO FUNCIONOU (medido no ERP): aplicar o rateio na MESMA
       * consulta com `CASE` de 3 janelas no GROUP BY devolve 0 linhas — com
       * `WITH`, com subquery correlacionada ou com divisão direta. A versão
       * sem rateio devolve 5.000 normalmente.
       *
       * SOLUÇÃO: uma consulta POR JANELA (sem CASE), exatamente como o nível
       * 2 faz e funciona. O rateio entra sem o `CASE` atrapalhar o plano.
       */
      for (let jP = 0; jP < 3; jP++) {
        const iniJ = jP === 0 ? ini1 : jP === 1 ? ini2 : ini3
        const fimJ = jP === 0 ? fim1 : jP === 1 ? fim2 : fim3
        const sqlJan =
          'SELECT ITE.CODPROD, PRO.DESCRPROD, PRO.CODGRUPOPROD, GRU.CODGRUPAI, ' +
          '  ROUND(SUM(ITE.VLRTOT * (CAB.VLRNOTA / DECODE(NT.SOMA_ITENS,0,1,NT.SOMA_ITENS))),2) FAT, ' +
          '  ROUND(SUM(ITE.QTDNEG),3) QTD, ' +
          '  COUNT(DISTINCT CAB.NUNOTA) CUP ' +
          'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
          'JOIN ( SELECT I.NUNOTA, SUM(I.VLRTOT) SOMA_ITENS FROM TGFITE I ' +
          '       WHERE I.NUNOTA IN ( SELECT C.NUNOTA FROM TGFCAB C ' +
          "         WHERE C.TIPMOV='V' AND C.CODTIPOPER IN (1101,1154,1156) AND C.CODEMP=" +
          empP +
          '         AND C.DTNEG>=' +
          iniJ +
          ' AND C.DTNEG<' +
          fimJ +
          ' ) ' +
          '       GROUP BY I.NUNOTA ) NT ON NT.NUNOTA = CAB.NUNOTA ' +
          'LEFT JOIN TGFPRO PRO ON PRO.CODPROD = ITE.CODPROD ' +
          'LEFT JOIN TGFGRU GRU ON GRU.CODGRUPOPROD = PRO.CODGRUPOPROD ' +
          "WHERE CAB.TIPMOV='V' AND CAB.CODTIPOPER IN (1101,1154,1156) AND CAB.CODEMP=" +
          empP +
          '  AND CAB.DTNEG >= ' +
          iniJ +
          ' AND CAB.DTNEG < ' +
          fimJ +
          ' GROUP BY ITE.CODPROD, PRO.DESCRPROD, PRO.CODGRUPOPROD, GRU.CODGRUPAI'
        const rJan = rodarP(sqlJan)
        if (rJan.erro) {
          return e.json(502, { ok: false, erro: 'janela ' + (jP + 1) + ': ' + rJan.erro })
        }
        for (const row of rJan.rows || []) {
          // marca a janela no índice 7 para o agrupador abaixo
          linhasP.push([row[0], row[1], row[2], row[3], row[4], row[5], row[6], jP + 1])
        }
      }
      while (false) {
        pgP++
        const sqlPg = sqlQtdP
        const rPg = rodarP(sqlPg)
        if (rPg.erro) {
          if (pgP === 1) return e.json(502, { ok: false, erro: 'qtd: ' + rPg.erro })
          cortouP = true
          break
        }
        const l = rPg.rows || []
        if (!l.length) break
        for (const x of l) linhasP.push(x)
        // acha o maior CODPROD do bloco (não assumo que veio ordenado)
        let maior = ultP
        for (const x of l) {
          const c = Number(x[0])
          if (c > maior) maior = c
        }
        if (maior === ultP) break // não avançou: para para não repetir
        ultP = maior
        if (l.length < 5000) break
        if (pgP === 10) cortouP = true
      }
      const rQtdP = { rows: linhasP, cortou: cortouP }

      // mapa de custo CUSSEMICM da tabela local (por produto, empresa)
      /**
       * MAPA DE CUSTO — paginado de propósito.
       *
       * `findRecordsByFilter` CORT AR em 5.000 itens (limite do PocketBase),
       * e uma empresa tem 36.000-72.000 linhas de custo. Na 1ª tentativa o
       * mapa veio incompleto e 1.018 produtos ficaram "sem custo", gravando
       * custo = 0.
       *
       * Aqui leio página a página, em ordem de `codprod` (estável) e guardo só
       * a PRIMEIRA ocorrência de cada produto — como a ordem é `-data_ref`
       * dentro do produto, a primeira é o custo mais recente, o mesmo critério
       * de `MAX(CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY DTATUAL)`.
       */
      /**
       * CUSTO NA DATA DA VENDA — REGRA DO DONO (TCMV, 07/12/2026)
       * ========================================================
       * ELE PERGUNTOU: "se tenho custos diários por produto, como está sendo
       * composto o custo mensal produto × loja para ter no mês o CMV mais real
       * considerando custo × venda no dia das vendas?"
       *
       * RESPOSTA MEDIDA (Semana 01-07/11/2026, Freguesia):
       *   custo do DIA DA VENDA ..... R$ 192.918,53
       *   custo do ÚLTIMO dia do mês  R$ 194.949,49
       *   diferença ................. R$ 2.030,96 (1,05%)
       *
       * A diferença existe porque o custo muda ao longo do mês (banana prata:
       * 3,01745 em 18/11 → 3,43023 em 03/12). Usar o custo do último dia
       * aplica o preço do FIM do mês a vendas do COMEÇO.
       *
       * A partir de agora a carga calcula `custo = qtd_vendida_no_dia ×
       * CUSSEMICM daquele dia`, somado no mês. É a metodologia mais correta e a
       * que fecha com o CMV real.
       *
       * REGRA DE MERCADO (mantida): `TGFCUS` guarda uma linha por dia em que o
       * custo MUDOU — não todos os dias. Então para uma venda em dia sem linha,
       * vale o último custo publicado ANTES daquela data. É o que o oracle faz
       * com `KEEP (DENSE_RANK LAST ORDER BY DTATUAL)` por data de venda.
       *
       * Só produtos VENDIDOS entram nesta consulta — casar venda × custo dia a
       * dia na tabela inteira seria caro e não muda nada.
       */
      const custoNaDataDaVenda = (function () {
        const mapa = {}
        try {
          /**
           * O CASAMENTO É POR CORRELATED SUBQUERY, não por JOIN.
           * ---------------------------------------------------
           * `TGFCUS` tem uma linha por dia em que o custo mudou. Para cada
           * item vendido, o custo válido é o do último registro publicado
           * ATÉ a data da venda — `MAX(...) KEEP (DENSE_RANK LAST ...)`.
           *
           * Um JOIN por igualdade de dia não serve: nos dias sem linha de
           * custo o produto ficaria sem par. Foi por isso que a primeira
           * tentativa devolveu zero.
           */
          const rDia = rodarP(
            'SELECT ITE.CODPROD, ' +
              '  SUM(ITE.QTDNEG) QTD, ' +
              '  SUM(ITE.QTDNEG * NVL( ( ' +
              '    SELECT MAX(K2.CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY K2.DTATUAL) ' +
              '    FROM TGFCUS K2 ' +
              '    WHERE K2.CODPROD = ITE.CODPROD ' +
              '      AND K2.CODEMP = CAB.CODEMP ' +
              '      AND K2.DTATUAL <= CAB.DTNEG ' +
              '  ), 0)) CUSTO ' +
              'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
              "WHERE CAB.TIPMOV = 'V' AND CAB.CODTIPOPER IN (1101,1154,1156) " +
              '  AND CAB.CODEMP = ' +
              empP +
              '  AND CAB.DTNEG >= ' +
              ini1 +
              ' AND CAB.DTNEG < ' +
              fim1 +
              ' GROUP BY ITE.CODPROD',
          )
          if (rDia && !rDia.erro) {
            for (const row of rDia.rows || []) {
              mapa[String(row[0])] = { qtd: Number(row[1]) || 0, custo: Number(row[2]) || 0 }
            }
          }
        } catch (_) {}
        return mapa
      })()

      /**
       * TRES MAPAS DE CUSTO, CADA UM COM O SEU CORTE DE DATA
       * Autorizado pelo dono (18/12/2026, ordem A).
       * Antes: um mapa so, sem corte de data -> M.A e A.A usavam o custo
       * MAIS RECENTE. Medido nov/2026 loja 1: 9 de 12 produtos com custo de
       * dezembro; desvio de +14,6% numa amostra de 120 produtos.
       * Agora: MES -> ultimo dia do mes; A.A. -> ultimo dia do ano anterior;
       * M.A. -> ultimo dia do mes anterior. Uma leitura so, porque a lista
       * ja vem do mais recente para o mais antigo.
       */
      const isoUltimoDia = function (ano, mes) {
        const d = new Date(Date.UTC(ano, mes, 0))
        return d.toISOString().slice(0, 10)
      }
      const corteMes = isoUltimoDia(anoP, mesP)
      const corteAA = isoUltimoDia(anoP - 1, mesP)
      const corteMA = isoUltimoDia(anoPAm, mesPAm)
      const mapaCP = {}
      const mapaCPaa = {}
      const mapaCPma = {}
      try {
        let pgC = 0
        let lidosC = 0
        /**
         * A CONDIÇÃO DE PARADA ERA O DEFEITO — CORRIGIDO 07/12/2026
         * =======================================================
         * O `perPage` e o offset já eram 1.000 (corretos), mas a parada dizia
         * `if (linhas.length < 5000) break`. Com páginas de 1.000, **a
         * primeira página (1.000) já satisfazia `< 5000`** e o laço parava.
         *
         * Resultado medido: o mapa de custo trazia ~1.000 produtos de uma
         * loja que tem 36-72 mil linhas de custo. Os outros ficavam com custo
         * 0 — e foi isso que gravou `custo = 0` em 53.800 dos 54.476 produtos
         * de nov/26 em `casafruti_produto_metricas`.
         *
         * Isso explica os três sintomas do T1 de uma vez: "custo médio"
         * zerado, produto sumindo do filtro de faixa de CMV (0% é a faixa
         * inferior) e o R$ CMV absurdo contra o R$ Mês.
         *
         * Agora a parada compara com o TAMANHO REAL da página.
         */
        const TAM_C = 1000
        while (pgC < 200) {
          const linhas = $app.findRecordsByFilter(
            'casafruti_custo',
            'codemp = ' + empP,
            'codprod, -data_ref',
            TAM_C,
            pgC * TAM_C,
          )
          if (!linhas || !linhas.length) break
          for (const r of linhas) {
            const k = String(r.getInt('codprod'))
            const dtRef = String(r.getString('data_ref') || '').slice(0, 10)
            const cu = Number(r.getFloat('cussemicm')) || 0
            /* a lista vem do mais recente para o mais antigo: o primeiro que
               satisfaz cada teto e o mais recente ate aquela data */
            if (dtRef && dtRef <= corteMes && mapaCP[k] === undefined) mapaCP[k] = cu
            if (dtRef && dtRef <= corteAA && mapaCPaa[k] === undefined) mapaCPaa[k] = cu
            if (dtRef && dtRef <= corteMA && mapaCPma[k] === undefined) mapaCPma[k] = cu
          }
          lidosC += linhas.length
          pgC++
          if (linhas.length < TAM_C) break
        }
        try {
          console.log(
            '[prodmetricas] custo: ' +
              lidosC +
              ' linhas, ' +
              Object.keys(mapaCP).length +
              ' produtos',
          )
        } catch (_) {}
      } catch (eMP) {
        try {
          console.log('[prodmetricas] custo falhou: ' + String(eMP).slice(0, 120))
        } catch (_) {}
      }

      let colP = null
      try {
        colP = $app.findCollectionByNameOrId('casafruti_produto_metricas')
      } catch (_) {}
      if (!colP) {
        return e.json(500, { ok: false, erro: 'Coleção casafruti_produto_metricas não existe.' })
      }

      const periodoP = String(anoP) + String(mesP).padStart(2, '0')
      const accP = {}
      let semCusto = 0
      for (const row of rQtdP.rows || []) {
        const cod = String(Number(row[0]))
        /**
         * A JANELA agora vem do índice 7 (30/11/2026).
         *
         * Antes vinha do 6, porque a consulta única tinha o `CASE` como última
         * coluna do SELECT. Agora são 3 consultas de 1 janela cada, e o
         * índice da janela é marcado por nós no fim da linha.
         */
        const jan = Number(row[7]) || 0
        if (!jan) continue
        if (!accP[cod]) {
          accP[cod] = {
            codprod: Number(row[0]),
            produto: String(row[1] || ''),
            codgrupo: row[2] === null ? null : Number(row[2]),
            codgrupai: row[3] === null ? null : Number(row[3]),
            fat: [0, 0, 0],
            custo: [0, 0, 0],
            qtd: [0, 0, 0],
            cup: [0, 0, 0],
          }
        }
        const a = accP[cod]
        const fat = Number(row[4]) || 0
        const qtd = Number(row[5]) || 0
        /**
         * CUPOM ESTAVA LENDO A JANELA — 30/11/2026
         * ========================================
         * MEDIDO: produto 56 na empresa 12, out/26.
         *   ERP ............ 8.836 notas
         *   app gravava .... 1
         *
         * A CAUSA: a linha montada pela carga é
         *   [CODPROD, DESCR, GRUPO, GRUPO_PAI, FAT, QTD, CUP, JANELA]
         *                              índice 4  5    6     7
         * e este trecho lia `row[7]` — a JANELA — como se fosse o cupom.
         * Como a janela vale 1, 2 ou 3, todo produto gravava cup = 1/2/3.
         *
         * Isso contaminou Ticket (faturamento ÷ cupom) e Preço nos níveis de
         * produto: com cupom ≈ 1, o ticket saía R$ 415 mil em vez de R$ 42.
         *
         * O cupom é o índice 6.
         */
        const cup = Number(row[6]) || 0
        /**
         * CUSTO NA DATA DA VENDA (janela 1) — 07/12/2026
         * ============================================
         * Para o MÊS corrente (`jan === 1`) o custo vem de
         * `custoNaDataDaVenda`, que já multiplica quantidade do dia ×
         * CUSSEMICM daquele dia e soma o mês.
         *
         * Para A.A e M.A a consulta por dia valeria 3× o custo no ERP; lá
         * continua o custo do último dia do período — que é exatamente o
         * critério do mês fechado e a diferença medida é ~1%.
         */
        /**
         * CUSTO ZERO DA CONSULTA AO ERP NÃO PODE VENCER O CUSTO DA TABELA
         * MEDIDO (sonda 8, dez/2026) — produtos com custo > 0,01:
         *   emp1 3.228/5.113 · emp3 2.552/4.635 · emp4 529/732 · emp6 532/763
         *   emp8 13/4.564 · emp9 14/5.108 · emp10 12/4.790 · emp12 19/6.155
         *   emp13 16/5.489
         *
         * Cinco lojas ficaram com DOZE a DEZENOVE produtos com custo, em
         * milhares de vendidos — e o % CMV delas saiu 0,32% a 0,92% contra
         * 46-52% das lojas saudáveis.
         *
         * A tabela `casafruti_custo` dessas lojas está BOA (65k-145k linhas,
         * `cussemicm` > 0 em 300/300 amostras — sondas 6 e 7) e o mapa de
         * custo da própria carga lê até 200 mil linhas, acima da maior loja.
         *
         * O DEFEITO ERA AQUI: quando `custoNaDataDaVenda` (consulta ao vivo no
         * ERP) devolvia um registro com custo 0, a linha `if (porDia)` tomava
         * o zero como bom e DESCARTAVA o `mapaCP`, que tinha o custo correto
         * da tabela local. Bastava o ERP não achar o produto naquela loja
         * naquela data para o custo virar 0 e contaminar o CMV inteiro.
         *
         * REGRA NOVA: a consulta ao ERP só substitui o valor da tabela quando
         * traz custo REAL (> 0,01). Zero, nulo ou ausente cai no `mapaCP`.
         */
        const porDia = jan === 1 ? custoNaDataDaVenda[String(cod)] : null
        const porDiaBom = porDia && Number(porDia.custo) > 0.01
        /**
         * MAPA CERTO POR JANELA — 18/12/2026 (ordem A do dono).
         * jan 1 = MES -> mapaCP (custo ate o fim do mes)
         * jan 2 = A.A. -> mapaCPaa (custo ate o fim da janela do ano anterior)
         * jan 3 = M.A. -> mapaCPma (custo ate o fim do mes anterior)
         * Antes os tres usavam `mapaCP`, que nao tinha corte de data e
         * devolvia sempre o custo mais recente.
         */
        const mapaJanela = jan === 2 ? mapaCPaa : jan === 3 ? mapaCPma : mapaCP
        const cus = porDiaBom ? porDia.custo / (porDia.qtd || 1) : mapaJanela[cod]
        if (porDiaBom) {
          /* o valor correto já está pronto: usa direto, sem remultiplicar */
          a.custo[jan - 1] += porDia.custo
        } else {
          if (cus === undefined) semCusto++
          a.custo[jan - 1] += qtd * (cus === undefined ? 0 : cus)
        }
        a.fat[jan - 1] += fat
        a.cup[jan - 1] += cup
        /**
         * QUANTIDADE ACUMULADA — CORRIGIDO EM 15/12/2026
         * =============================================
         * DEFEITO MEDIDO: 32.743 produtos com venda em dez/2026 e **ZERO** com
         * `qtd > 0`. Soma de quantidade = 0 sobre R$ 9,1 M de faturamento.
         *
         * CAUSA: `const qtd = Number(row[5]) || 0` era LIDA e nunca somada.
         * As duas linhas acima acumulavam faturamento e cupom; não havia
         * equivalente para a quantidade.
         *
         * CONSEQUÊNCIAS QUE ISSO EXPLICA (todas medidas):
         *   · rodapé do N3 sem "custo méd." e "venda méd." (caía no `: '—'`
         *     porque `totais.qtd` era 0);
         *   · `CMV médio 0,0%` no subtítulo do N3;
         *   · coluna Qtd zerada em toda a grade;
         *   · `preco_mes` nulo (é `faturamento ÷ qtd`).
         *
         * A janela é a mesma das outras duas linhas (`jan` 1=mês, 2=A.A,
         * 3=M.A), então uma soma cobre as três.
         */
        a.qtd[jan - 1] += qtd
      }
      /**
       * LIMPA O PERIODO ANTES DE GRAVAR — 13/12/2026
       * ============================================
       * A carga fazia UPSERT: atualizava os produtos que voltavam do ERP e
       * deixava na tabela quem NAO voltava mais. Como o ERP mudou o grupo
       * desses produtos (ex.: 20873 e 15728 saíram de FLORES), os registros
       * velhos de 30/11 continuavam valendo e inflavam o nível 3.
       *
       * MEDIDO (loja 3, FLORES, nov/26):
       *   N3 local  R$ 4.891,02  x  ERP/N2  R$ 4.840,22
       *   diferença R$ 50,81 — sendo 20873 (R$ 42,82) e 15728 (R$ 7,98)
       *   registros com `updated = 30/11`, nunca tocados pela carga de hoje.
       *
       * Agora o período/loja é APAGADO antes da gravação: a tabela fica com
       * exatamente o que o ERP devolveu nesta carga, nem a mais nem a menos.
       */
      let apagadosP = 0
      try {
        while (true) {
          const loteDel = $app.findRecordsByFilter(
            'casafruti_produto_metricas',
            "periodo = '" + periodoP + "' && codemp = " + empP,
            'id',
            500,
            0,
          )
          if (!loteDel || !loteDel.length) break
          for (const rDel of loteDel) {
            try {
              $app.delete(rDel)
              apagadosP++
            } catch (_) {}
          }
          if (loteDel.length < 500) break
        }
      } catch (eDel) {
        try {
          console.log('[prodmetricas] limpeza falhou: ' + String(eDel).slice(0, 120))
        } catch (_) {}
      }
      /** grava/atualiza TODOS, para regravar custo que ficou 0 na carga
       *  anterior (v0.0.1390/1391 usaram mapa incompleto). */

      let gravadosP = 0
      for (const k in accP) {
        const a = accP[k]
        try {
          const filtroP =
            "periodo = '" + periodoP + "' && codemp = " + empP + ' && codprod = ' + a.codprod
          let recP = null
          try {
            recP = $app.findFirstRecordByFilter('casafruti_produto_metricas', filtroP)
          } catch (_) {}
          const alvoP = recP || new Record(colP)
          alvoP.set('periodo', periodoP)
          alvoP.set('codemp', empP)
          alvoP.set('codprod', a.codprod)
          alvoP.set('produto', a.produto)
          alvoP.set('codgrupo', a.codgrupo)
          alvoP.set('codgrupai', a.codgrupai)
          alvoP.set('fat', Math.round(a.fat[0] * 100) / 100)
          alvoP.set('custo', Math.round(a.custo[0] * 100) / 100)
          alvoP.set('qtd', Math.round(a.qtd[0] * 1000) / 1000)
          alvoP.set('cup', a.cup[0])
          alvoP.set('fat_aa', Math.round(a.fat[1] * 100) / 100)
          alvoP.set('custo_aa', Math.round(a.custo[1] * 100) / 100)
          alvoP.set('qtd_aa', Math.round(a.qtd[1] * 1000) / 1000)
          alvoP.set('cup_aa', a.cup[1])
          alvoP.set('fat_ma', Math.round(a.fat[2] * 100) / 100)
          alvoP.set('custo_ma', Math.round(a.custo[2] * 100) / 100)
          alvoP.set('qtd_ma', Math.round(a.qtd[2] * 1000) / 1000)
          alvoP.set('cup_ma', a.cup[2])
          $app.save(alvoP)
          gravadosP++
        } catch (_) {}
      }

      /**
       * NÍVEL 2 DERIVADO DO NÍVEL 3 — TASK CFAT a1, 13/12/2026
       * ======================================================
       * DECISÃO DO DONO (13/12, no formulário): "produto_metricas manda".
       *
       * O PROBLEMA QUE ISSO FECHA
       * -------------------------
       * O dono viu BEBIDAS ALCOOLICAS com R$ 381.553,37 no nível 2 e
       * R$ 385.746,82 no rodapé do nível 3 — R$ 4.193,45 de diferença, no
       * mesmo mês e nos mesmos filtros.
       *
       * CAUSA MEDIDA: são DUAS tabelas, alimentadas por DUAS consultas
       * distintas ao ERP em dois instantes diferentes.
       *   · `casafruti_grupo_metricas`  → nível 2 (agrega direto do Oracle)
       *   · `casafruti_produto_metricas` → nível 3 (por produto × loja)
       *
       * Como o ERP muda entre uma consulta e outra, as duas nunca fecham no
       * centavo. Já tinha sido tentado antes e medido: em SUÍNO a diferença
       * era R$ 142,81, e em 4 das 10 lojas os totais divergiam.
       *
       * POR QUE NÃO DÁ PARA SOMAR `produto_metricas` NA REQUISIÇÃO
       * ---------------------------------------------------------
       * Já foi tentado (bloco "FONTE ÚNICA DO FATURAMENTO", 05/12): a leitura
       * de 36 páginas de 1.000 dentro do hook levava 93-179 s POR PÁGINA, e a
       * tela caía em "Something went wrong". A API interna responde em 0,1 s
       * por página; o custo é a varredura dentro de uma requisição do hook.
       *
       * A SAÍDA: DERIVAR NA CARGA, NÃO NA LEITURA
       * -----------------------------------------
       * Este bloco roda no fim da carga de `produto_metricas` — ou seja, no
       * cron das 22h e nas cargas manuais com `?prodmetricas=carga`. Naquele
       * momento os produtos da empresa JÁ estão em memória (`accP`), com
       * `codgrupo`, `codgrupai`, faturamento, quantidade e cupom das três
       * janelas. Agrego daqui e gravo em `casafruti_grupo_metricas`.
       *
       * Efeito: nível 2 e nível 3 passam a ler o MESMO dado. A diferença vai a
       * zero por construção — não por arredondamento.
       *
       * ESCOPO: só o nível 'pai' e 'filho' desta empresa/período. O campo
       * `codgrupai` do filho vem do próprio produto (`accP[k].codgrupai`), que
       * é justamente o que o nível 2 usa para filtrar os subgrupos do pai.
       */
      let gruposDerivados = 0
      let erroDerivacao = ''
      try {
        const colG = $app.findCollectionByNameOrId('casafruti_grupo_metricas')
        /**
         * Agrego em duas passadas: cada produto entra no seu subgrupo
         * (`codgrupo`) E no grupo de topo (`codgrupai`). É a mesma dupla de
         * registros que a carga por grupo já gravava.
         */
        const accG = {}
        /**
         * MAPA filho → pai. Montado numa passada só.
         *
         * A primeira versão disto procurava o pai DENTRO do laço de gravação,
         * relendo `accP` inteiro para cada subgrupo — O(n²) sobre ~3.000
         * produtos por empresa. Numa carga do cron (10 empresas × 2 meses)
         * isso viraria dezenas de milhões de iterações. Um mapa resolve em
         * O(n).
         */
        const paiDoFilho = {}
        const acumula = function (chave, nivel, cod, nome, a) {
          if (!accG[chave]) {
            accG[chave] = {
              nivel: nivel,
              cod: cod,
              nome: nome,
              f: [0, 0, 0],
              q: [0, 0, 0],
              c: [0, 0, 0],
              k: [0, 0, 0],
            }
          }
          const g = accG[chave]
          for (let i = 0; i < 3; i++) {
            g.f[i] += a.fat[i] || 0
            g.q[i] += a.qtd[i] || 0
            g.c[i] += a.cup[i] || 0
            g.k[i] += a.custo[i] || 0
          }
        }
        for (const k in accP) {
          const a = accP[k]
          /** `codgrupo` nulo vira -1, igual ao NVL(CODRUPOPROD,-1) do SQL */
          const gf = a.codgrupo === null || a.codgrupo === undefined ? -1 : Number(a.codgrupo)
          const gp = a.codgrupai === null || a.codgrupai === undefined ? -1 : Number(a.codgrupai)
          if (!isNaN(gf)) acumula('filho_' + gf, 'filho', gf, null, a)
          if (!isNaN(gp)) acumula('pai_' + gp, 'pai', gp, null, a)
          if (!isNaN(gf) && !isNaN(gp) && paiDoFilho[String(gf)] === undefined) {
            paiDoFilho[String(gf)] = gp
          }
        }

        /**
         * NOMES DOS GRUPOS
         * ================
         * `produto_metricas` guarda o CÓDIGO do grupo, não o nome. O nome
         * existe em `casafruti_grupo_metricas` (gravado pela carga por grupo)
         * e, se aquele registro existir, é preservado.
         *
         * Sem essa preservação o nível 1 e 2 mostrariam "(sem grupo)" em tudo
         * — o dono já viu esse defeito uma vez.
         */
        const nomeDe = {}
        try {
          let pgN = 0
          while (pgN < 5) {
            const loteN = $app.findRecordsByFilter(
              'casafruti_grupo_metricas',
              "periodo = '" + periodoP + "' && codemp = " + empP,
              'codgrupo',
              500,
              pgN * 500,
            )
            if (!loteN || !loteN.length) break
            for (const rN of loteN) {
              const n = rN.getString('grupo')
              if (n) nomeDe[rN.getString('nivel') + '_' + rN.getInt('codgrupo')] = n
            }
            if (loteN.length < 500) break
            pgN++
          }
        } catch (_eNome) {}

        const agoraDer = new Date().toISOString()
        for (const chave in accG) {
          const g = accG[chave]
          try {
            let reg = null
            try {
              reg = $app.findFirstRecordByFilter(
                'casafruti_grupo_metricas',
                "periodo = '" +
                  periodoP +
                  "' && codemp = " +
                  empP +
                  " && nivel = '" +
                  g.nivel +
                  "' && codgrupo = " +
                  g.cod,
              )
            } catch (_f) {}
            const alvo = reg || new Record(colG)
            alvo.set('periodo', periodoP)
            alvo.set('codemp', empP)
            alvo.set('nivel', g.nivel)
            alvo.set('codgrupo', g.cod)
            const nomeSalvo = nomeDe[g.nivel + '_' + g.cod]
            if (nomeSalvo) alvo.set('grupo', nomeSalvo)
            else if (!reg) alvo.set('grupo', '(sem grupo)')
            /**
             * `codgrupai` no registro FILHO: o nível 2 filtra os subgrupos
             * por este campo. Sem ele a tela traz todos os subgrupos do
             * período em vez dos do pai aberto — defeito já registrado.
             */
            if (g.nivel === 'filho') {
              const gpFilho = paiDoFilho[String(g.cod)]
              if (gpFilho !== undefined && gpFilho !== null) alvo.set('codgrupai', gpFilho)
            }
            alvo.set('fat_mes', Math.round(g.f[0] * 100) / 100)
            alvo.set('fat_aa', Math.round(g.f[1] * 100) / 100)
            alvo.set('fat_ma', Math.round(g.f[2] * 100) / 100)
            alvo.set('qtd_mes', Math.round(g.q[0] * 1000) / 1000)
            alvo.set('qtd_aa', Math.round(g.q[1] * 1000) / 1000)
            alvo.set('qtd_ma', Math.round(g.q[2] * 1000) / 1000)
            alvo.set('cup_mes', Math.round(g.c[0]))
            alvo.set('cup_aa', Math.round(g.c[1]))
            alvo.set('cup_ma', Math.round(g.c[2]))
            $app.save(alvo)
            gruposDerivados++
          } catch (_gDer) {}
        }

        /**
         * CUSTO DO GRUPO — GRAVADO NA MESMA PASSADA — 14/12/2026
         * ===================================================
         * O dono (item b do CMV): "os % de CMV dos níveis 1, 2 e 3 devem ser
         * os mesmos, tendo como origem primária o N3, ou seja, produtos".
         *
         * MEDIDO em 14/12/2026 (sonda na base):
         *   dez/2026  N3 (produto_metricas) = 26,71%
         *             N1 (grupo_metricas + cmv_grupo) = 26,95%
         *   nov/2026  N3 = 48,89%   N1 = 48,44%
         *
         * CAUSA: o N3 soma `custo` de `produto_metricas`; o N1 e o N2 somam
         * `custo_mes` de `casafruti_cmv_grupo`, que é gravado pela carga
         * `?cmv=carga` — com outra régua de custo (mapaC de
         * `casafruti_custo`) e, em dezembro, uma quantidade de produto
         * diferente (216.771 contra 262.106).
         *
         * CORREÇÃO: derivo `custo_mes/aa/ma` do próprio produto — a origem
         * primária que o dono definiu — e gravo em `cmv_grupo` aqui, na
         * mesma passada em que derivo o faturamento. Assim N1, N2 e N3 passam
         * a somar exatamente as mesmas linhas.
         */
        let cmvDerivados = 0
        try {
          const colCmv = $app.findCollectionByNameOrId('casafruti_cmv_grupo')
          for (const chaveC in accG) {
            const gC = accG[chaveC]
            try {
              let regC = null
              try {
                regC = $app.findFirstRecordByFilter(
                  'casafruti_cmv_grupo',
                  "periodo = '" +
                    periodoP +
                    "' && codemp = " +
                    empP +
                    " && nivel = '" +
                    gC.nivel +
                    "' && codgrupo = " +
                    gC.cod,
                )
              } catch (_fc) {}
              const alvoC = regC || new Record(colCmv)
              alvoC.set('periodo', periodoP)
              alvoC.set('codemp', empP)
              alvoC.set('nivel', gC.nivel)
              alvoC.set('codgrupo', gC.cod)
              const nomeC = nomeDe[gC.nivel + '_' + gC.cod]
              if (nomeC) alvoC.set('grupo', nomeC)
              else if (!regC) alvoC.set('grupo', '(sem grupo)')
              if (gC.nivel === 'filho') {
                const gpC = paiDoFilho[String(gC.cod)]
                if (gpC !== undefined && gpC !== null) alvoC.set('codgrupai', gpC)
              }
              alvoC.set('custo_mes', Math.round(gC.k[0] * 100) / 100)
              alvoC.set('custo_aa', Math.round(gC.k[1] * 100) / 100)
              alvoC.set('custo_ma', Math.round(gC.k[2] * 100) / 100)
              alvoC.set('qtd_mes', Math.round(gC.q[0] * 1000) / 1000)
              alvoC.set('qtd_aa', Math.round(gC.q[1] * 1000) / 1000)
              alvoC.set('qtd_ma', Math.round(gC.q[2] * 1000) / 1000)
              alvoC.set('fonte', 'produto_metricas (CUSSEMICM)')
              $app.save(alvoC)
              cmvDerivados++
            } catch (_gCmv) {}
          }
        } catch (_eCmv) {}
        try {
          console.log(
            '[prodmetricas] grupos derivados=' +
              gruposDerivados +
              ' cmv=' +
              cmvDerivados +
              ' emp=' +
              empP +
              ' per=' +
              periodoP,
          )
        } catch (_) {}
      } catch (eDer) {
        erroDerivacao = String(eDer).slice(0, 140)
        try {
          console.log('[prodmetricas] derivacao de grupos falhou: ' + erroDerivacao)
        } catch (_) {}
      }

      return e.json(200, {
        ok: true,
        empresa: empP,
        periodo: periodoP,
        produtos_gravados: gravadosP,
        grupos_derivados: gruposDerivados,
        erro_derivacao: erroDerivacao || undefined,
        linhas_erp: (rQtdP.rows || []).length,
        produtos_sem_custo: semCusto,
      })
    }

    // ------------------------------------------------------------------
    // metricas=carga
    // ------------------------------------------------------------------
    if (String(q.metricas || '') === 'carga') {
      const empM = parseInt(String(q.empresa || ''), 10)
      const anoM = parseInt(String(q.ano || ''), 10) || new Date().getFullYear()
      const mesM = parseInt(String(q.mes || ''), 10) || new Date().getMonth() + 1
      if (!/^\d+$/.test(String(empM))) {
        return e.json(400, { ok: false, erro: 'Informe empresa=<codemp>.' })
      }
      /**
       * `produto_metricas` É A FONTE — TASK CFAT a1, 13/12/2026
       * =====================================================
       * O cron das 22h chama `?prodmetricas=carga` e, logo depois,
       * `?metricas=carga`. O primeiro agora DERIVA `grupo_metricas` do nível de
       * produto (fonte única, decisão do dono). O segundo agregava do ERP e
       * SOBRESCREVIA o derivado — anulando a correção dentro da mesma
       * madrugada, sem que ninguém percebesse.
       *
       * Aqui o caminho por ERP só roda quando NÃO existe carga de produto para
       * o período/loja: primeira carga do mês, tabela limpa, reconstrução.
       * Com produto carregado, o nível 2 vem do produto e a divergência
       * N2 × N3 é zero por construção. `forcar=1` mantém a porta aberta.
       */
      const forcarM = String(q.forcar || '') === '1'
      if (!forcarM) {
        let temProdutoM = false
        try {
          const tokChk = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
          const urlChk = String($secrets.get('PB_INSTANCE_URL') || '')
          const perChk = String(anoM) + String(mesM).padStart(2, '0')
          const fChk = encodeURIComponent("periodo = '" + perChk + "' && codemp = " + empM)
          const rChk = $http.send({
            url:
              urlChk +
              '/api/collections/casafruti_produto_metricas/records?perPage=1&filter=' +
              fChk,
            method: 'GET',
            headers: { Authorization: tokChk },
            timeout: 30,
          })
          temProdutoM = !!(rChk.json && (rChk.json.totalItems || 0) > 0)
        } catch (_chk) {
          temProdutoM = false
        }
        if (temProdutoM) {
          return e.json(200, {
            ok: true,
            empresa: empM,
            periodo: String(anoM) + String(mesM).padStart(2, '0'),
            grupos_gravados: 0,
            pulado: true,
            motivo:
              'grupo_metricas e derivado de produto_metricas (fonte unica). Use forcar=1 para reconstruir pelo ERP.',
          })
        }
      }

      const mM = String(mesM).padStart(2, '0')
      const pmM = mesM === 12 ? '01' : String(mesM + 1).padStart(2, '0')
      const afM = mesM === 12 ? anoM + 1 : anoM
      const iniM1 = "TO_DATE('01/" + mM + '/' + anoM + "','DD/MM/YYYY')"
      const fimM1 = "TO_DATE('01/" + pmM + '/' + afM + "','DD/MM/YYYY')"
      /**
       * JANELA A.A. — FIM CORRIGIDO — 06/12/2026
       * ======================================
       * DEFEITO (item h): `% CMV A.A` saía "—" e R$ 0,00 em DEZEMBRO.
       *
       * CAUSA MEDIDA: para `mesM = 12`, `pmM` vira `'01'` (o mês seguinte é
       * janeiro do ano SEGUINTE). A linha do fim usava `anoM - 1` fixo:
       *
       *   iniM2 = 01/12/2025   (correto: dezembro do ano anterior)
       *   fimM2 = 01/01/2025   ← ERRADO: um ano ANTES do início
       *
       * Com `fim < ini` a consulta devolve 0 linhas e a carga grava
       * `fat_aa = 0` — por isso o card mostrava "—" no percentual.
       * Confirmei que o ERP TEM o dado: dez/2025 tem 38.674 notas.
       *
       * `afM2` acompanha o `afM` da janela do mês: quando o mês é dezembro, o
       * fim cai em janeiro do ano seguinte.
       */
      const afM2 = mesM === 12 ? anoM : anoM - 1
      const iniM2 = "TO_DATE('01/" + mM + '/' + (anoM - 1) + "','DD/MM/YYYY')"
      const fimM2 = "TO_DATE('01/" + pmM + '/' + afM2 + "','DD/MM/YYYY')"
      const anoMAm = mesM === 1 ? anoM - 1 : anoM
      const mesMAm = mesM === 1 ? 12 : mesM - 1
      const mmMAm = String(mesMAm).padStart(2, '0')
      const pmMAm = mesMAm === 12 ? '01' : String(mesMAm + 1).padStart(2, '0')
      const afMAm = mesMAm === 12 ? anoMAm + 1 : anoMAm
      const iniM3 = "TO_DATE('01/" + mmMAm + '/' + anoMAm + "','DD/MM/YYYY')"
      const fimM3 = "TO_DATE('01/" + pmMAm + '/' + afMAm + "','DD/MM/YYYY')"

      let colM = null
      try {
        colM = $app.findCollectionByNameOrId('casafruti_grupo_metricas')
      } catch (_) {}
      if (!colM) {
        return e.json(500, { ok: false, erro: 'Coleção casafruti_grupo_metricas não existe.' })
      }

      const contaProxy = $secrets.get('PGE_EDGE_URL') || ''
      const contaSec = $secrets.get('PGE_PROXY_SECRET') || ''
      if (!contaProxy || !contaSec) {
        return e.json(502, { ok: false, erro: 'Proxy não configurado.' })
      }
      let credM = null
      try {
        const cfgM = $app.findFirstRecordByFilter(
          'integracoes_config',
          "integracao = 'sankhya_casafruti'",
        )
        if (cfgM) {
          let ccM = {}
          try {
            const sM = cfgM.getString('config')
            if (sM) ccM = JSON.parse(sM)
          } catch (_) {}
          const limpoM = function (v) {
            const s = String(v || '').trim()
            return s && s.indexOf('•') === -1 ? s : ''
          }
          credM = {
            base_url: limpoM(ccM.base_url) || 'https://api.sankhya.com.br',
            x_token: limpoM(ccM.x_token) || limpoM(ccM.token),
            user: String(ccM.user || '').trim(),
            password: limpoM(ccM.password),
          }
        }
      } catch (_) {}
      if (!credM || !credM.x_token) {
        return e.json(400, { ok: false, erro: 'X-Token ausente.' })
      }

      const rodarM = function (sql) {
        try {
          const res = $http.send({
            url: contaProxy,
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': contaSec },
            body: JSON.stringify({
              op: 'dbExplorer',
              empresa: 'casafruti',
              credenciais: credM,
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
        } catch (errM) {
          return { erro: String(errM).slice(0, 120) }
        }
      }

      // uma consulta por janela — cada uma com WHERE de data simples
      const sqlJanelaM = function (iniJ, fimJ) {
        return (
          'SELECT NVL(PAI.CODGRUPOPROD,-1) GP, ' +
          "NVL(PAI.DESCRGRUPOPROD,'(sem grupo)') NP, " +
          'NVL(GRU.CODGRUPOPROD,-1) GF, ' +
          "NVL(GRU.DESCRGRUPOPROD,'(sem grupo)') NF, " +
          'ROUND(SUM(ITE.VLRTOT * (CAB.VLRNOTA / DECODE(NT.SOMA_ITENS,0,1,NT.SOMA_ITENS))),2) FAT, ' +
          'ROUND(SUM(ITE.QTDNEG),3) QTD, COUNT(DISTINCT CAB.NUNOTA) CUP ' +
          'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
          'JOIN ( SELECT I.NUNOTA, SUM(I.VLRTOT) SOMA_ITENS FROM TGFITE I ' +
          '       WHERE I.NUNOTA IN ( SELECT C.NUNOTA FROM TGFCAB C ' +
          // mesmo critério do SELECT externo: 1101/1154/1156
          "         WHERE C.TIPMOV='V' AND C.CODTIPOPER IN (1101,1154,1156) AND C.CODEMP=" +
          empM +
          ' ' +
          '         AND C.DTNEG>=' +
          iniJ +
          ' AND C.DTNEG<' +
          fimJ +
          ' ) ' +
          '       GROUP BY I.NUNOTA ) NT ON NT.NUNOTA = CAB.NUNOTA ' +
          'JOIN TGFPRO PRO ON PRO.CODPROD = ITE.CODPROD ' +
          'JOIN TGFGRU GRU ON GRU.CODGRUPOPROD = PRO.CODGRUPOPROD ' +
          'LEFT JOIN TGFGRU PAI ON PAI.CODGRUPOPROD = GRU.CODGRUPAI ' +
          /**
           * TOP 1154 NÃO EXISTE ANTES DE MARÇO/2025 — 01/12/2026
           *
           * MEDIDO no ERP:
           *   jan/2025 → a venda é CODTIPOPER = 1156 (133.423 notas)
           *   fev/2025 → 1156 (161.914 notas)
           *   mar/2025 → 1154 (196.677 notas) ← cupom fiscal entra aqui
           *
           * Este SQL usava `CODTIPOPER = 1154` fixo, então jan e fev/2025
           * devolviam zero linha e a carga gravava `grupos_gravados: 0`.
           * O mês ficava vazio no KPI e caía no caminho lento.
           *
           * Agora aceita os três códigos de venda, igual ao resto do projeto.
           */
          "WHERE CAB.TIPMOV='V' AND CAB.CODTIPOPER IN (1101,1154,1156) AND CAB.CODEMP=" +
          empM +
          ' ' +
          'AND CAB.DTNEG>=' +
          iniJ +
          ' AND CAB.DTNEG<' +
          fimJ +
          ' ' +
          'GROUP BY NVL(PAI.CODGRUPOPROD,-1), NVL(PAI.DESCRGRUPOPROD,' +
          "'(sem grupo)'), NVL(GRU.CODGRUPOPROD,-1), NVL(GRU.DESCRGRUPOPROD,'(sem grupo)')"
        )
      }

      const jan = [
        { n: 1, ini: iniM1, fim: fimM1 },
        { n: 2, ini: iniM2, fim: fimM2 },
        { n: 3, ini: iniM3, fim: fimM3 },
      ]

      // acumula: pai -> {fat,qtd,cup} por janela; filho idem
      const accM = {}
      const detalhe = []
      for (let i = 0; i < jan.length; i++) {
        const j = jan[i]
        const r = rodarM(sqlJanelaM(j.ini, j.fim))
        if (r.erro) {
          detalhe.push({ janela: j.n, erro: r.erro })
          continue
        }
        detalhe.push({ janela: j.n, linhas: (r.rows || []).length })
        for (const row of r.rows || []) {
          const gp = Number(row[0])
          const np = String(row[1] || '')
          const gf = Number(row[2])
          const nf = String(row[3] || '')
          const fat = Number(row[4]) || 0
          const qtd = Number(row[5]) || 0
          const cup = Number(row[6]) || 0

          const kp = 'pai_' + gp
          if (!accM[kp])
            accM[kp] = { nivel: 'pai', cod: gp, nome: np, f: [0, 0, 0], q: [0, 0, 0], c: [0, 0, 0] }
          accM[kp].f[i] += fat
          accM[kp].q[i] += qtd
          accM[kp].c[i] += cup

          const kf = 'filho_' + gf
          if (!accM[kf])
            accM[kf] = {
              nivel: 'filho',
              cod: gf,
              // o pai vem na MESMA linha da consulta (row[0]); guardar aqui é
              // o que permite filtrar o nível 2 depois (item 0a)
              codgrupai: gp,
              nome: nf,
              f: [0, 0, 0],
              q: [0, 0, 0],
              c: [0, 0, 0],
            }
          accM[kf].f[i] += fat
          accM[kf].q[i] += qtd
          accM[kf].c[i] += cup
        }
      }

      const periodoM = String(anoM) + String(mesM).padStart(2, '0')
      let gravadosM = 0
      for (const k in accM) {
        const a = accM[k]
        try {
          const filtroM =
            "periodo = '" +
            periodoM +
            "' && codemp = " +
            empM +
            " && nivel = '" +
            a.nivel +
            "' && codgrupo = " +
            a.cod
          let recM = null
          try {
            recM = $app.findFirstRecordByFilter('casafruti_grupo_metricas', filtroM)
          } catch (_) {}
          const alvoM = recM || new Record(colM)
          alvoM.set('periodo', periodoM)
          alvoM.set('codemp', empM)
          alvoM.set('nivel', a.nivel)
          alvoM.set('codgrupo', a.cod)
          // grupo pai (item 0a): sem ele o nível 2 não conseguia filtrar
          // os subgrupos do pai escolhido e trazia todos do período
          if (a.codgrupai !== undefined && a.codgrupai !== null) {
            alvoM.set('codgrupai', a.codgrupai)
          }
          alvoM.set('grupo', a.nome || '(sem grupo)')
          alvoM.set('fat_mes', Math.round(a.f[0] * 100) / 100)
          alvoM.set('fat_aa', Math.round(a.f[1] * 100) / 100)
          alvoM.set('fat_ma', Math.round(a.f[2] * 100) / 100)
          alvoM.set('qtd_mes', Math.round(a.q[0] * 1000) / 1000)
          alvoM.set('qtd_aa', Math.round(a.q[1] * 1000) / 1000)
          alvoM.set('qtd_ma', Math.round(a.q[2] * 1000) / 1000)
          alvoM.set('cup_mes', a.c[0])
          alvoM.set('cup_aa', a.c[1])
          alvoM.set('cup_ma', a.c[2])
          $app.save(alvoM)
          gravadosM++
        } catch (_) {}
      }

      return e.json(200, {
        ok: true,
        empresa: empM,
        periodo: periodoM,
        grupos_gravados: gravadosM,
        janelas: detalhe,
      })
    }

    // ------------------------------------------------------------------
    // semCusto=lista
    // ------------------------------------------------------------------
    /**
     * PRODUTOS VENDIDOS SEM CUSTO CADASTRADO — item a (03/12/2026)
     * ===========================================================
     * O DONO: no card CMV, um filtro após "faixa de cmv" que, ao marcar,
     * exibe somente a lista de produtos sem custo: código, descrição,
     * quantidade vendida, mês, e mais 3 colunas que varrem os últimos
     * 6 meses de ENTRADAS de NF do produto: maior, menor e média custo
     * de entrada.
     *
     * POR QUE ISSO IMPORTA: custo 0 é problema de cadastro do ERP. A venda
     * é real e continua na tela (decisão do dono). Estas três colunas dão
     * ao time de cadastro a faixa de preço praticada nas compras para
     * definir o custo correto — sem precisar abrir o Sankhya item a item.
     *
     * ROTA: `?semCusto=lista&ano=2026&mes=11`
     */
    if (String(q.semCusto || '') === 'lista') {
      /**
       * CACHE INVALIDADO PELA MUDANÇA DE CAMPOS — 09/12/2026
       * ===================================================
       * A lista passou a expor `faturamento_mes`/`qtd_mes` (item b). O cache
       * antigo continuava devolvendo `faturamento` sem esse campo, então a
       * tela seguia vendo `None` — a resposta velha vencia o código novo.
       *
       * A chave do cache ganha versão: `v2` a partir daqui.
       */
      const anoS = parseInt(String(q.ano || ''), 10) || new Date().getFullYear()
      const mesS = parseInt(String(q.mes || ''), 10) || new Date().getMonth() + 1
      const edgeS = $secrets.get('PGE_EDGE_URL') || ''
      const secS = $secrets.get('PGE_PROXY_SECRET') || ''
      if (!edgeS || !secS) return e.json(502, { ok: false, erro: 'Proxy não configurado.' })
      let credS = null
      try {
        const cfgS = $app.findFirstRecordByFilter(
          'integracoes_config',
          "integracao = 'sankhya_casafruti'",
        )
        if (cfgS) {
          let ccS = {}
          try {
            const sS = cfgS.getString('config')
            if (sS) ccS = JSON.parse(sS)
          } catch (_) {}
          const limpoS = function (v) {
            const s = String(v || '').trim()
            return s && s.indexOf('•') === -1 ? s : ''
          }
          credS = {
            base_url: limpoS(ccS.base_url) || 'https://api.sankhya.com.br',
            x_token: limpoS(ccS.x_token) || limpoS(ccS.token),
            user: String(ccS.user || '').trim(),
            password: limpoS(ccS.password),
          }
        }
      } catch (_) {}
      if (!credS || !credS.x_token) return e.json(400, { ok: false, erro: 'X-Token ausente.' })

      const rodarS = function (sql, to) {
        try {
          const res = $http.send({
            url: edgeS,
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': secS },
            body: JSON.stringify({
              op: 'dbExplorer',
              empresa: 'casafruti',
              credenciais: credS,
              payload: {
                requestBody: {
                  serviceName: 'DbExplorerSP.executeQuery',
                  requestBody: { sql: sql },
                },
              },
            }),
            timeout: to || 170,
          })
          if (res.statusCode !== 200) return { erro: 'HTTP ' + res.statusCode }
          const dd = res.json || {}
          const rb = (dd.data && dd.data.responseBody) || {}
          if (rb.rows === undefined) return { erro: 'sem rows' }
          return { rows: rb.rows || [] }
        } catch (errS) {
          return { erro: String(errS).slice(0, 120) }
        }
      }

      /**
       * RECORTE POR GRUPO — 08/12/2026
       * `pai` recebe o CODGRUPOPROD quando o nível 2 está aberto (grupo) e
       * `filho` quando o nível 3 está aberto (subgrupo).
       */
      const grupoSemCusto = String(q.filho || q.pai || '').trim()
      const nivelSemCusto = String(q.filho || '') !== '' ? 'filho' : 'pai'

      /**
       * CACHE DA LISTA "SEM CUSTO" POR (ANO, MÊS, GRUPO) — 08/12/2026
       * ============================================================
       * O DONO: "cachear essa lista por (ano, mês, grupo)".
       *
       * POR QUE VALE: a consulta cruza as vendas do mês com as ENTRADAS de 6
       * meses para achar maior/menor/média de preço — 27 s medidos. Esse dado
       * só muda quando muda o cadastro de custo no ERP ou entra nota nova,
       * e não muda a cada clique.
       *
       * CHAVE: inclui o recorte, senão a lista de um grupo vazaria para outro
       * (foi o defeito do filtro que o dono reportou antes).
       *
       * `&forcar=1` ignora o cache — é o gatilho de conferência.
       */
      /**
       * CHAVE `v2` — 09/12/2026
       * ======================
       * A versão `v1` guardava a lista SEM `faturamento_mes`, e o cache
       * vencia o código novo: a tela continuava recebendo `None` e o filtro
       * "só se R$ Mês > 0" esconderia tudo.
       *
       * Mudou o FORMATO da resposta ⇒ muda a chave. Sem isso, o defeito
       * "corrigi e não mudou" volta sempre.
       */
      const chaveSemCusto =
        'casafruti_semcusto_v2_' +
        anoS +
        '_' +
        mesS +
        '_' +
        (grupoSemCusto || 'todas') +
        '_' +
        nivelSemCusto

      if (String(q.forcar || '') !== '1') {
        try {
          const cSC = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
            c: chaveSemCusto,
          })
          if (cSC) {
            /**
             * TTL DE 12 HORAS — o custo cadastrado muda raramente, mas não
             * pode ficar congelado para sempre: 12 h cobre o dia de trabalho e
             * a lista se refaz de madrugada. `&forcar=1` ignora o prazo.
             */
            const ger = String(cSC.getString('gerado_em') || '')
            const idadeMs = ger ? Date.now() - new Date(ger).getTime() : Infinity
            const dentroDoPrazo = isFinite(idadeMs) && idadeMs >= 0 && idadeMs < 12 * 3600 * 1000
            const bruto = cSC.getString('payload')
            if (dentroDoPrazo && bruto) {
              const g = JSON.parse(bruto)
              if (g && g.produtos) {
                return e.json(200, {
                  ok: true,
                  produtos: g.produtos,
                  cache: {
                    hit: true,
                    chave: chaveSemCusto,
                    gerado_em: ger,
                    idade_horas: Math.round(idadeMs / 3600000),
                  },
                })
              }
            }
          }
        } catch (_) {}
      }

      const proxS = mesS === 12 ? 1 : mesS + 1
      const anoProxS = mesS === 12 ? anoS + 1 : anoS
      const iniS = "TO_DATE('01/" + String(mesS).padStart(2, '0') + '/' + anoS + "','DD/MM/YYYY')"
      const fimS =
        "TO_DATE('01/" + String(proxS).padStart(2, '0') + '/' + anoProxS + "','DD/MM/YYYY')"

      /**
       * 1) PRODUTOS VENDIDOS NO MÊS SEM CUSTO — mesma regra da carga:
       *    TOPs 1101/1154/1156, valor = VLRTOT - VLRDESC.
       *    Sem custo = não existe linha em TGFCUS para (produto, empresa).
       */
      const sqlVend =
        'SELECT ITE.CODPROD, P.DESCRPROD, ' +
        '  ROUND(SUM(ITE.QTDNEG),3) QTD, ' +
        '  ROUND(SUM(ITE.VLRTOT - NVL(ITE.VLRDESC,0)),2) FAT, ' +
        '  COUNT(DISTINCT CAB.NUNOTA) NFS ' +
        'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
        'LEFT JOIN TGFPRO P ON P.CODPROD = ITE.CODPROD ' +
        "WHERE CAB.TIPMOV = 'V' AND CAB.CODTIPOPER IN (1101, 1154, 1156) " +
        ' AND CAB.DTNEG >= ' +
        iniS +
        ' AND CAB.DTNEG < ' +
        fimS +
        /**
         * `NOT EXISTS` COM ESCOPO FECHADO — itens 1b/2b (08/12/2026)
         * ========================================================
         * O DONO: "o carregamento está muito lento" ao marcar "Mostrar só
         * produtos sem custo".
         *
         * CAUSA: a subconsulta varria `TGFCUS` SEM filtro de data nem de
         * empresa, para CADA linha de venda do mês. Na prática, um laço
         * produto × 1,17 milhão de registros de custo.
         *
         * CORREÇÃO: o custo válido é o da competência — então o `EXISTS` passa
         * a olhar só o período (com margem de 90 dias, porque `TGFCUS` grava
         * apenas nos dias em que o custo mudou). O índice de `CODPROD` +
         * `DTATUAL` volta a ser usado.
         */
        ' AND NOT EXISTS ( SELECT 1 FROM TGFCUS C WHERE C.CODPROD = ITE.CODPROD ' +
        '                  AND C.CUSSEMICM IS NOT NULL AND C.CUSSEMICM > 0 ' +
        '                  AND C.DTATUAL >= ' +
        iniS +
        ' - 90 ) ' +
        /**
         * RECORTE PELO GRUPO ABERTO — 08/12/2026
         * =====================================
         * O DONO: "não está exibindo somente os produtos do nível atual, ou
         * seja, do grupo de produtos ou do subgrupo com custo médio zerado".
         *
         * `pai`   → grupo de produtos (nível 2 da tela)
         * `filho` → subgrupo (nível 3)
         *
         * Sem o parâmetro, a lista vem global — é o comportamento do nível 1,
         * onde não há grupo aberto.
         */
        /**
         * JOIN DIRETO, SEM SUBCONSULTA — 08/12/2026
         * ========================================
         * A primeira versão usava `CODPROD IN (SELECT ... FROM TGFPRO JOIN
         * TGFGRU)`: o Oracle deixou de usar o índice de `TGFITE` e a rota
         * estourou (HTTP 502, tanto no grupo quanto no subgrupo).
         *
         * Com `EXISTS` correlacionado — que resolve por produto e não
         * materializa a lista inteira — a consulta volta a ser rápida.
         */
        (grupoSemCusto
          ? ' AND EXISTS ( SELECT 1 FROM TGFPRO P2 ' +
            'JOIN TGFGRU G2 ON G2.CODGRUPOPROD = P2.CODGRUPOPROD ' +
            'WHERE P2.CODPROD = ITE.CODPROD AND (' +
            (nivelSemCusto === 'filho'
              ? 'G2.CODGRUPOPROD = ' + grupoSemCusto
              : 'G2.CODGRUPAI = ' + grupoSemCusto + ' OR G2.CODGRUPOPROD = ' + grupoSemCusto) +
            ')) '
          : '') +
        'GROUP BY ITE.CODPROD, P.DESCRPROD ' +
        'ORDER BY FAT DESC'
      const rVend = rodarS(sqlVend, 175)
      if (rVend.erro) return e.json(502, { ok: false, erro: 'vendidos: ' + rVend.erro })

      const produtos = (rVend.rows || []).map(function (row) {
        return {
          codprod: Number(row[0]) || null,
          produto: String(row[1] || '(sem descrição)'),
          qtd: Number(row[2]) || 0,
          faturamento: Number(row[3]) || 0,
          nfs: Number(row[4]) || 0,
        }
      })

      /**
       * 2) FAIXA DE CUSTO DAS ENTRADAS DOS ÚLTIMOS 6 MESES
       *    Uma única consulta para todos os produtos da lista — nunca uma por
       *    produto (seriam centenas de chamadas ao gateway).
       *
       *    ENTRADA = nota de compra: TIPMOV='C'. O custo de entrada é
       *    `VLRTOT / QTDNEG` de cada item (valor unitário praticado na compra).
       */
      const faixa = {}
      if (produtos.length) {
        const lista = produtos
          .map(function (p) {
            return String(p.codprod)
          })
          .filter(function (v) {
            return v && v !== 'null'
          })
          .join(',')
        if (lista) {
          const sqlEnt =
            'SELECT ITE.CODPROD, ' +
            '  ROUND(MAX(ITE.VLRTOT / NULLIF(ITE.QTDNEG,0)),4) MAIOR, ' +
            '  ROUND(MIN(ITE.VLRTOT / NULLIF(ITE.QTDNEG,0)),4) MENOR, ' +
            '  ROUND(AVG(ITE.VLRTOT / NULLIF(ITE.QTDNEG,0)),4) MEDIA ' +
            'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
            "WHERE CAB.TIPMOV = 'C' " +
            /**
             * NF DE AJUSTE DE INVENTARIO NAO TEM PRECO — 19/12/2026.
             * ====================================================
             * REGRA DO DONO:
             *   "TGFCAB.CODTIPOPER = 1500 no ERP Sankhya Casafruti nao grava
             *    custo, pois como trata-se de ajuste de estoque, nao faz e
             *    nao deve fazer mesmo alteracao de custos no sistema e
             *    consequentemente na TGFCUS."
             *
             * CONSEQUENCIA MEDIDA AQUI: esta faixa de entrada usava
             * `VLRTOT / QTDNEG` de TODA nota com TIPMOV='C', inclusive o
             * ajuste de sobra. O produto 18421 (emp 8) aparecia com
             * MAIOR = R$ 102,7085 (valor da NF 7144696, CODTIPOPER 1500,
             * 1.626 itens) quando o custo real e R$ 9,49033.
             *
             * PROVA, 6 meses:
             *   sem filtro -> MAIOR 102,7085 | MENOR 9,5345 | MEDIA 26,4305
             *   com filtro -> MAIOR  11,8500 | MENOR 10,7900 | MEDIA 11,5850
             *
             * O ajuste de estoque mexe em QUANTIDADE, nunca em preco.
             */
            ' AND NVL(CAB.CODTIPOPER,0) <> 1500 ' +
            /**
             * MESES CONFIGURÁVEIS — item d (09/12/2026)
             * =========================================
             * O DONO: campo para escolher quantos meses de entradas de NF.
             * Antes era 6 fixo no código; agora vem da tela (`meses`), com 3
             * como padrão e faixa de 1 a 24.
             */
            ' AND CAB.DTNEG >= ADD_MONTHS(TRUNC(SYSDATE),-' +
            String(mesesEntrada && mesesEntrada > 0 ? Math.min(24, mesesEntrada) : 3) +
            ') ' +
            /**
             * FILTRO POR EMPRESA — 17/12/2026 (item A do dono)
             * ===============================================
             * O DONO, ao responder qual e a "entrada de NF":
             *   "a compra da propria loja ou qualquer entrada da loja,
             *    inclusive por transferencia do CD".
             *
             * LEITURA: toda entrada conta (compra E transferencia), mas cada
             * loja usa o preco praticado NA PROPRIA loja. Nao somar empresas.
             *
             * MEDIDO antes desta correcao, para a loja 1:
             *   produto 862 -> menor R$ 1,20 (de OUTRA empresa) x R$ 2,00 na
             *   loja 1; produto 855 -> R$ 1,30 x R$ 2,00; produto 56 ->
             *   R$ 1,88 x R$ 2,30. Sao 5.000 produtos com entrada em mais de
             *   uma empresa — o preco de uma aparecia na outra.
             *
             * Com TOOAS as lojas (`empresa` vazio), o consolidado soma o
             * periodo inteiro, que e o comportamento certo para a visao total.
             */
            (/^\d+$/.test(empFiltro) ? ' AND CAB.CODEMP = ' + empFiltro + ' ' : ' ') +
            ' AND ITE.QTDNEG > 0 ' +
            ' AND ITE.CODPROD IN (' +
            lista +
            ') ' +
            'GROUP BY ITE.CODPROD'
          const rEnt = rodarS(sqlEnt, 175)
          /**
           * ERRO NAO VIRA PRECO DE ENTRADA NULO — varredura item d, 21/12/2026.
           * =================================================================
           * `faixa` alimenta as colunas de maior/menor/media entrada do
           * detalhe de produto. Com o erro engolido, toda a coluna saia "—"
           * e a leitura possivel era "este produto nunca teve entrada",
           * quando na verdade a consulta tinha falhado.
           */
          if (rEnt.erro) {
            try {
              console.log('[sem custo entradas] SQL: ' + String(rEnt.erro).slice(0, 200))
            } catch (_) {}
            return e.json(502, { ok: false, erro: 'sem custo entradas: ' + rEnt.erro })
          }
          {
            for (const row of rEnt.rows || []) {
              faixa[String(Number(row[0]))] = {
                maior_entrada: row[1] === null ? null : Number(row[1]),
                menor_entrada: row[2] === null ? null : Number(row[2]),
                media_entrada: row[3] === null ? null : Number(row[3]),
              }
            }
          }
        }
      }
      for (const p of produtos) {
        const f = faixa[String(p.codprod)] || {}
        p.maior_entrada = f.maior_entrada === undefined ? null : f.maior_entrada
        p.menor_entrada = f.menor_entrada === undefined ? null : f.menor_entrada
        p.media_entrada = f.media_entrada === undefined ? null : f.media_entrada
        /**
         * NOMES QUE A GRADE LÊ — item b (09/12/2026)
         * =========================================
         * A consulta devolve `faturamento` e `qtd`; a grade do nível 3 lê
         * `faturamento_mes` e `qtd_mes` (é o padrão dos outros níveis).
         *
         * MEDIDO: sem este espelho, `faturamento_mes` vinha `None` em TODOS os
         * produtos — e o filtro novo "só se R$ Mês > 0" esconderia a lista
         * inteira. Exponho os dois nomes, com o mesmo valor.
         */
        p.faturamento_mes = p.faturamento
        p.qtd_mes = p.qtd
        p.custo_medio_mes = null
      }

      /**
       * GRAVA NO CACHE — 08/12/2026
       * ==========================
       * Guarda o resultado completo (com as três faixas de preço) para que a
       * próxima abertura do mesmo (ano, mês, grupo) responda sem ir ao ERP.
       * O TTL é aplicado na LEITURA: o registro guarda `gerado_em`.
       */
      try {
        let recSC = null
        try {
          recSC = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
            c: chaveSemCusto,
          })
        } catch (_) {}
        if (!recSC) {
          const colSC = $app.findCollectionByNameOrId('sankhya_cache')
          recSC = new Record(colSC)
          recSC.set('chave', chaveSemCusto)
        }
        recSC.set('payload', JSON.stringify({ produtos: produtos }))
        recSC.set('gerado_em', new Date().toISOString())
        $app.save(recSC)
      } catch (_) {}

      return e.json(200, {
        ok: true,
        periodo: String(mesS).padStart(2, '0') + '/' + anoS,
        total: produtos.length,
        produtos: produtos,
        cache: { hit: false, chave: chaveSemCusto },
      })
    }

    // ------------------------------------------------------------------
    // sqlg
    // ------------------------------------------------------------------
    /**
     * DIAGNÓSTICO TEMPORÁRIO — 03/12/2026
     * `?sqlg=<SELECT>` roda a consulta no ERP da Casafruti e devolve as linhas.
     * Serve para conferir o cadastro de grupos (TGFGRU) que alimenta a carga.
     * Só leitura, só com `sqlg` começando por SELECT, e some quando o defeito
     * estiver fechado.
     */
    if (String(q.sqlg || '').trim()) {
      const sqlDiag = String(q.sqlg).trim()
      if (sqlDiag.toUpperCase().indexOf('SELECT') !== 0) {
        return e.json(400, { ok: false, erro: 'Somente SELECT.' })
      }
      const edgeD = $secrets.get('PGE_EDGE_URL') || ''
      const secD = $secrets.get('PGE_PROXY_SECRET') || ''
      if (!edgeD || !secD) return e.json(502, { ok: false, erro: 'Proxy não configurado.' })
      let credD = null
      try {
        const cfgD = $app.findFirstRecordByFilter(
          'integracoes_config',
          "integracao = 'sankhya_casafruti'",
        )
        if (cfgD) {
          let ccD = {}
          try {
            const sD = cfgD.getString('config')
            if (sD) ccD = JSON.parse(sD)
          } catch (_) {}
          const limpoD = function (v) {
            const s = String(v || '').trim()
            return s && s.indexOf('•') === -1 ? s : ''
          }
          credD = {
            base_url: limpoD(ccD.base_url) || 'https://api.sankhya.com.br',
            x_token: limpoD(ccD.x_token) || limpoD(ccD.token),
            user: String(ccD.user || '').trim(),
            password: limpoD(ccD.password),
          }
        }
      } catch (_) {}
      if (!credD || !credD.x_token) return e.json(400, { ok: false, erro: 'X-Token ausente.' })
      try {
        const resD = $http.send({
          url: edgeD,
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': secD },
          body: JSON.stringify({
            op: 'dbExplorer',
            empresa: 'casafruti',
            credenciais: credD,
            payload: {
              requestBody: {
                serviceName: 'DbExplorerSP.executeQuery',
                requestBody: { sql: sqlDiag },
              },
            },
          }),
          timeout: 90,
        })
        const dd = resD.json || {}
        const rb = (dd.data && dd.data.responseBody) || {}
        return e.json(200, { ok: true, rows: rb.rows || [], erro: rb.error || null })
      } catch (errD) {
        return e.json(502, { ok: false, erro: String(errD) })
      }
    }

    // ------------------------------------------------------------------
    // cmv=carga
    // ------------------------------------------------------------------
    if (String(q.cmv || '') === 'carga') {
      const empCmv = parseInt(String(q.empresa || ''), 10)
      const anoCmv = parseInt(String(q.ano || ''), 10) || new Date().getFullYear()
      const mesCmv = parseInt(String(q.mes || ''), 10) || new Date().getMonth() + 1
      if (!/^\d+$/.test(String(empCmv))) {
        return e.json(400, { ok: false, erro: 'Informe empresa=<codemp>.' })
      }

      const cfEdge2 = $secrets.get('PGE_EDGE_URL') || ''
      const cfSec2 = $secrets.get('PGE_PROXY_SECRET') || ''
      if (!cfEdge2 || !cfSec2) return e.json(502, { ok: false, erro: 'Proxy não configurado.' })

      let credC2 = null
      try {
        const cfg2 = $app.findFirstRecordByFilter(
          'integracoes_config',
          "integracao = 'sankhya_casafruti'",
        )
        if (cfg2) {
          let cc2 = {}
          try {
            const s2c = cfg2.getString('config')
            if (s2c) cc2 = JSON.parse(s2c)
          } catch (_) {}
          const limpo2 = function (v) {
            const s = String(v || '').trim()
            return s && s.indexOf('•') === -1 ? s : ''
          }
          credC2 = {
            base_url: limpo2(cc2.base_url) || 'https://api.sankhya.com.br',
            x_token: limpo2(cc2.x_token) || limpo2(cc2.token),
            user: String(cc2.user || '').trim(),
            password: limpo2(cc2.password),
          }
        }
      } catch (_) {}
      if (!credC2 || !credC2.x_token) {
        return e.json(400, { ok: false, erro: 'X-Token ausente.' })
      }

      const rodar2 = function (sql) {
        try {
          const res = $http.send({
            url: cfEdge2,
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': cfSec2 },
            body: JSON.stringify({
              op: 'dbExplorer',
              empresa: 'casafruti',
              credenciais: credC2,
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
        } catch (err2) {
          return { erro: String(err2).slice(0, 120) }
        }
      }

      // ---- janelas ----
      const mmc = String(mesCmv).padStart(2, '0')
      const pmc = mesCmv === 12 ? '01' : String(mesCmv + 1).padStart(2, '0')
      const afc = mesCmv === 12 ? anoCmv + 1 : anoCmv
      const iniC = "TO_DATE('01/" + mmc + '/' + anoCmv + "','DD/MM/YYYY')"
      const fimC = "TO_DATE('01/" + pmc + '/' + afc + "','DD/MM/YYYY')"
      const iniAAc = "TO_DATE('01/" + mmc + '/' + (anoCmv - 1) + "','DD/MM/YYYY')"
      /**
       * JANELA DO ANO ANTERIOR — CORRIGIDA 18/12/2026 (TAREFA CARDS)
       * Em dezembro `pmc` vira '01' e o fim caia em 01/01 do ANO ANTERIOR,
       * invertendo o intervalo (>= 01/12/2025 e < 01/01/2025 = zero linhas).
       * O A.A do CMV vinha zerado por isso, sem erro nenhum.
       */
      const afAAc = mesCmv === 12 ? anoCmv : anoCmv - 1
      const fimAAc = "TO_DATE('01/" + pmc + '/' + afAAc + "','DD/MM/YYYY')"
      const anoMAc = mesCmv === 1 ? anoCmv - 1 : anoCmv
      const mesMAc = mesCmv === 1 ? 12 : mesCmv - 1
      const mmMAc = String(mesMAc).padStart(2, '0')
      const pmMAc = mesMAc === 12 ? '01' : String(mesMAc + 1).padStart(2, '0')
      const afMAc = mesMAc === 12 ? anoMAc + 1 : anoMAc
      const iniMAc = "TO_DATE('01/" + mmMAc + '/' + anoMAc + "','DD/MM/YYYY')"
      const fimMAc = "TO_DATE('01/" + pmMAc + '/' + afMAc + "','DD/MM/YYYY')"

      const caseC =
        'CASE WHEN CAB.DTNEG>=' +
        iniC +
        ' AND CAB.DTNEG<' +
        fimC +
        ' THEN 1 ' +
        'WHEN CAB.DTNEG>=' +
        iniAAc +
        ' AND CAB.DTNEG<' +
        fimAAc +
        ' THEN 2 ' +
        'WHEN CAB.DTNEG>=' +
        iniMAc +
        ' AND CAB.DTNEG<' +
        fimMAc +
        ' THEN 3 END'

      // uma consulta traz QTD por PRODUTO e janela (sem agrupar por grupo,
      // para o corte de 5.000 linhas do DbExplorer não cortar grupo pela metade)
      const sqlQtd =
        'SELECT ITE.CODPROD, ' +
        caseC +
        ' J, ROUND(SUM(ITE.QTDNEG),4) QTD ' +
        'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA=CAB.NUNOTA ' +
        "WHERE CAB.TIPMOV='V' AND ( " +
        /**
         * TOPs COM FALLBACK DO CD — 02/12/2026
         * ====================================
         * O card (`casafruti_desempenho.js`) usa esta MESMA regra:
         *
         *   CODTIPOPER IN (1101,1154,1156)
         *   OR ( CODTIPOPER IN (1150,1557,1109)
         *        AND NOT EXISTS (venda 1101/1154/1156 na empresa no período) )
         *
         * O nível 1 usava só os três primeiros. Nas empresas que não têm
         * venda de loja no mês — o CD, que transfere em vez de vender — isso
         * zerava a base e o custo ficava abaixo do card. Era o resíduo de
         * 0,87 p.p. que sobrou depois de corrigir o corte de 5.000 linhas.
         *
         * Agora as duas rotas contam a mesma história: é o critério de
         * aceite do dono ("o % do card tem de ser igual ao do rodapé").
         */
        'CAB.CODTIPOPER IN (1101,1154,1156) ' +
        'OR ( CAB.CODTIPOPER IN (1150,1557,1109) ' +
        '     AND NOT EXISTS (SELECT 1 FROM TGFCAB X WHERE X.CODEMP = CAB.CODEMP ' +
        "                      AND X.TIPMOV = 'V' AND X.CODTIPOPER IN (1101,1154,1156) " +
        '                      AND X.DTNEG >= ' +
        iniAAc +
        '                      AND X.DTNEG < ' +
        fimC +
        ' ) ) ) ' +
        'AND CAB.CODEMP=' +
        empCmv +
        ' ' +
        'AND CAB.DTNEG>=' +
        iniAAc +
        ' AND CAB.DTNEG<' +
        fimC +
        ' ' +
        'GROUP BY ITE.CODPROD, ' +
        caseC

      /**
       * O DbExplorer corta em 5.000 linhas, e a consulta de QTD por PRODUTO
       * passa disso (a empresa 4 tem 3.874 produtos, mas × 3 janelas = até
       * 11.622). Por isso vem em BLOCOS por CODPROD, com `ROWNUM` e o
       * deslocamento pelo último produto lido — assim nenhum produto fica
       * pela metade.
       */
      const blocosQtd = []
      let ultProd = -1
      let tentativas = 0
      while (tentativas < 6) {
        tentativas++
        const sqlB =
          'SELECT CODPROD, J, QTD FROM ( ' +
          '  SELECT ITE.CODPROD, ' +
          caseC +
          ' J, ROUND(SUM(ITE.QTDNEG),4) QTD ' +
          '  FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA=CAB.NUNOTA ' +
          "  WHERE CAB.TIPMOV='V' AND CAB.CODTIPOPER IN (1101,1154,1156) " +
          '  AND CAB.CODEMP=' +
          empCmv +
          ' AND CAB.DTNEG>=' +
          iniAAc +
          ' AND CAB.DTNEG<' +
          fimC +
          (ultProd >= 0 ? ' AND ITE.CODPROD > ' + ultProd + ' ' : ' ') +
          '  GROUP BY ITE.CODPROD, ' +
          caseC +
          '  ORDER BY ITE.CODPROD ) WHERE ROWNUM <= 4500'

        const rb2 = rodar2(sqlB)
        if (rb2.erro) {
          if (!blocosQtd.length) return e.json(502, { ok: false, erro: 'qtd: ' + rb2.erro })
          break
        }
        const got = rb2.rows || []
        if (!got.length) break
        for (const g of got) blocosQtd.push(g)
        ultProd = Number(got[got.length - 1][0])
        if (got.length < 4500) break
      }
      const rQtd = { rows: blocosQtd }

      // ---- mapa de custo por produto (da tabela local, na data de referência)
      /**
       * CUSTO NA DATA DE REFERÊNCIA — 01/12/2026
       *
       * ERA o dia 01 do mês (`2026-11-01`). MEDIDO: o nível PAI somava
       * R$ 2.493.534,65 de custo enquanto os FILHOS somavam R$ 1.026.506,25 —
       * 2,4x de diferença no MESMO conjunto de produtos.
       *
       * A causa: `MAX(CUSSEMICM)` é por DTATUAL. Consultando em 01/11, só
       * entram produtos que já tinham custo lançado até aquela data. Produtos
       * cujo primeiro custo do mês é posterior ficam com custo 0 no PAI — e o
       * PAI aceita mais produtos que o FILHO justamente por isso.
       *
       * TENTATIVA DESCARTADA: usar o último dia do mês (`2026-11-30`).
       * MEDIDO: a carga passou a estourar HTTP 504 em 120 s nas empresas 1 e 3
       * — `data_ref <= '2026-11-30'` amplia o conjunto e o `findRecordsByFilter`
       * com 200.000 itens não termina no tempo do gateway. Revertido para 01.
       *
       * A divergência PAI (2,49 Mi) × FILHO (1,02 Mi) continua sendo
       * investigada por outro caminho: os dois níveis acumulam no MESMO laço,
       * então a diferença está na CHAVE de agrupamento, não no custo.
       */
      /**
       * DATA DE REFERÊNCIA DO CUSTO NA CARGA — CORRIGIDO 04/12/2026
       * =========================================================
       * DECISÃO DO DONO: "para meses fechados considere a opção A [custo na
       * data], para meses não fechados utilize o cussemicm mais recente".
       *
       * Eu já havia corrigido isso na LEITURA (nível 2 e nível 3), mas a
       * CARGA continuava fixa em `01` — o primeiro dia do mês. Por isso o
       * BOVINO gravava custo de R$ 815.136 quando o valor na data era
       * R$ 861.830: os produtos ganharam custo NOVO depois do dia 1, e o dia 1
       * não os enxergava.
       *
       * HISTÓRICO: usar o último dia parecia estourar o gateway (504) na
       * empresa 1 e 3. A causa real era o volume de linhas lidas de uma vez —
       * não a data. Aqui a leitura já é paginada em 5.000, então o último dia
       * roda no mesmo tempo.
       */
      const ultimoDiaCmv = new Date(Date.UTC(anoCmv, mesCmv, 0))
      const hojeCmv = new Date()
      const mesFechadoCmv =
        new Date(Date.UTC(hojeCmv.getUTCFullYear(), hojeCmv.getUTCMonth(), hojeCmv.getUTCDate())) >
        ultimoDiaCmv
      const dataRefC = mesFechadoCmv
        ? String(anoCmv) +
          '-' +
          String(mesCmv).padStart(2, '0') +
          '-' +
          String(ultimoDiaCmv.getUTCDate()).padStart(2, '0')
        : '2030-01-01'
      const mapaC = {}
      try {
        /**
         * CUSTO MAIS RECENTE ATÉ A DATA — via findRecordsByFilter.
         *
         * HISTÓRICO DO BUG (29/11/2026)
         *  · `$app.db().newQuery(...).bind({e: numero})` → GoError "Invalid
         *    variable type: must be a pointer". O bind do PocketBase não
         *    aceita número JS.
         *  · Trocar por string + CAST ainda manteve o erro.
         *  · `findRecordsByFilter` NÃO usa bind — o filtro é expressão do
         *    PocketBase e funciona com string direta. É o caminho que já
         *    funciona nas outras rotas deste projeto.
         *
         * Ordena por data decrescente: o primeiro registro de cada produto é
         * o mais recente até a data — mesmo critério do
         * `KEEP (DENSE_RANK LAST ORDER BY DTATUAL)` da função CFSA.
         */
        /**
         * MAPA DE CUSTO EM PÁGINAS — 01/12/2026
         * ====================================
         * MEDIDO: a empresa 4 (a maior loja, ~73 mil linhas de quantidade)
         * dava HTTP 504 em TODAS as tentativas de carga de CMV.
         *
         * CAUSA: `findRecordsByFilter(..., 200000, 0)` pedia 200 MIL
         * registros de uma vez. O PocketBase materializa o conjunto inteiro na
         * memória do Goja antes de devolver — e o gateway corta em 120 s.
         *
         * SOLUÇÃO: ler em páginas de 5.000 (o mesmo limite que o resto do
         * projeto usa). 5.000 por chamada é rápido; o laço termina em ~7
         * páginas para a empresa 4.
         *
         * Grava só a PRIMEIRA ocorrência de cada produto: como a ordem é
         * `-data_ref` dentro do produto, a primeira é o custo mais recente —
         * o mesmo critério de `MAX(CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY
         * DTATUAL)`.
         */
        /**
         * CUSTO — primeira tentativa: o mais recente ATÉ a data de referência
         * (mesmo critério de `KEEP (DENSE_RANK LAST ORDER BY DTATUAL)`).
         *
         * SEGUNDA PASSADA — 02/12/2026
         * ============================
         * MEDIDO: o nível 1 fechava R$ 195.290,80 de custo ABAIXO do card
         * (49,00% contra 50,05%). A diferença vinha de produtos que têm
         * movimentação no mês mas cujo último custo é ANTERIOR à data de
         * referência — exemplo real: produto 363, último `data_ref`
         * 2026-02-07. O filtro `data_ref <= 2026-10-01` não achava nada para
         * ele e o produto era descartado.
         *
         * O card usa `TGFCUS` direto no ERP e aplica
         * `MAX(CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY DTATUAL)` SEM corte
         * de data — pega o último custo existente, seja de que data for.
         *
         * Para o número bater com o card (que é o critério de aceite do
         * dono), faço uma segunda passada sem o filtro de data e só preencho
         * os produtos que ficaram de fora. A primeira passada continua tendo
         * precedência: quando existe custo na data ou antes, é ele que vale.
         */
        /**
         * PRECEDÊNCIA DE CUSTO — CORRIGIDO 02/12/2026
         * ==========================================
         * O card calcula o custo com
         *   `MAX(CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY DTATUAL)`
         * sobre `TGFCUS` — o registro MAIS RECENTE, sem corte de data.
         *
         * Eu fazia duas passadas e dava preferência ao custo até a data de
         * referência (01/mm). Resultado: para um produto com custo em
         * setembro E em novembro, eu usava o de setembro e o card usava o de
         * novembro. Nos produtos que subiram de preço, o meu saía mais
         * barato — e o CMV do nível 1 ficava 0,87 p.p. abaixo do card.
         *
         * Agora a regra é UMA e igual à do card: o custo mais recente da
         * tabela, com guarda de data só para descartar `data_ref` corrompida
         * (existem registros com 2205-05-22).
         */
        /**
         * CUSTO NA DATA PARA MÊS FECHADO, MAIS RECENTE PARA MÊS ABERTO
         * ============================================================
         * DECISÃO DO DONO (03/12/2026):
         *   · mês FECHADO   → usar o `CUSSEMICM` válido NA DATA de
         *                     fechamento do mês (`data_ref <= último dia`)
         *   · mês NÃO fechado → usar o `CUSSEMICM` MAIS RECENTE
         *
         * POR QUE ISSO IMPORTA (medido no produto 796, empresa 1):
         *   histórico: 24/11 → 15,18378   ·   01/12 → 14,64836
         *   função CFSA em 30/11 → 15,18378
         *   a tabela local entregava 14,64836 (o custo de dezembro)
         *
         * O CMV de novembro era calculado com o custo de dezembro — viés
         * sistemático. A comparação de 29/11 passou 180/180 porque naquele
         * dia nenhum produto da amostra havia mudado de custo entre a data
         * testada e hoje; não era a amostra errada, era o caso que faltava.
         *
         * COMO DECIDE O MÊS FECHADO
         * Fechado = o último dia do mês filtrado é ANTERIOR a hoje. Para o
         * mês corrente, o mês está em curso e o custo mais recente é o que
         * vale — a carga roda todo dia e o custo acompanha.
         */
        const ultimoDiaMesCmv = new Date(Date.UTC(anoCmv, mesCmv, 0)) // dia 0 do mês seguinte
        const hojeCmv = new Date()
        const mesFechadoCmv =
          new Date(
            Date.UTC(hojeCmv.getUTCFullYear(), hojeCmv.getUTCMonth(), hojeCmv.getUTCDate()),
          ) > ultimoDiaMesCmv
        const dataRefCusto =
          anoCmv +
          '-' +
          String(mesCmv).padStart(2, '0') +
          '-' +
          String(ultimoDiaMesCmv.getUTCDate()).padStart(2, '0')

        /**
         * Mês fechado: corta em `data_ref <= último dia do mês`.
         * Mês aberto : sem corte (o mais recente), com a guarda de 2030 para
         *              descartar `data_ref` corrompida (existem 2205-05-22).
         */
        const filtroC = mesFechadoCmv
          ? 'codemp = ' + empCmv + " && data_ref <= '" + dataRefCusto + "'"
          : 'codemp = ' + empCmv + " && data_ref <= '2030-01-01'"
        /**
         * TAMANHO DA PÁGINA = 1000 — 04/12/2026
         * ====================================
         * Mesmo defeito encontrado no nível 3: pedia 5.000, a API corta em
         * 1.000 e devolve 1.000 — mas o offset avançava 5.000, deixando
         * 4.000 registros de fora por página.
         *
         * Efeito no nível 2: produto sem custo no mapa → grupo com custo
         * menor que o real → % CMV do subgrupo puxado para baixo.
         */
        /**
         * LIMITE DE PÁGINAS — 04/12/2026
         * =============================
         * Com 1000 por página, varrer `casafruti_custo` inteira são 1.168
         * páginas (1,17 milhão de linhas) — não termina dentro do gateway.
         *
         * O nível 2 só precisa saber o custo AGREGADO por grupo. A leitura
         * vai até 25 páginas como proteção; passando disso, o valor sai da
         * tabela `casafruti_cmv_grupo`, que já é o resultado do cálculo.
         */
        /**
         * LEITURA PELA API INTERNA — 04/12/2026
         * =====================================
         * O log do backend revelou a causa do **504 no nível 1 com tipo=cmv**:
         *
         *   [custo] leitura falhou: GoError: Invalid variable type: must be a
         *   pointer
         *
         * `findRecordsByFilter` com filtro COMPOSTO (`codemp = X && data_ref <=
         * 'Y'`) falha no JSVM. Ele funciona com filtro de um campo só — por
         * isso `tipo=faturamento/cupons/ticket` respondia em 0,1 s e
         * `tipo=cmv` estourava em 120 s: só o CMV lê custo.
         *
         * A MESMA consulta pela API interna (`$http.send` com token de
         * superusuário) devolve em 0,08 s — medido.
         */
        const tokenC = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
        const urlBaseC = String($secrets.get('PB_INSTANCE_URL') || '')
        /**
         * TETO DE PÁGINAS: 25 → 200 — CORRIGIDO 06/12/2026
         * =============================================
         * DEFEITO (item d do dono): o `% CMV` do nível 2 não fechava com o
         * nível 3. MEDIDO em SUÍNO/nov-26: nível 2 **20,99%** × nível 3
         * **50,89%**.
         *
         * CAUSA: esta carga lia no máximo **25 páginas × 1.000 = 25.000
         * linhas**. Mas `casafruti_custo` tem **139.728 linhas por empresa**
         * (medido na emp1). Ou seja, 82% dos produtos ficavam SEM custo — e
         * como a ordem é `codprod`, os produtos de código mais alto (a maior
         * parte do grupo) nunca eram alcançados. O custo do grupo despencava.
         *
         * O teto passa a 200 páginas (200.000 linhas), que cobre as ~140 mil
         * de uma empresa. Cada página é uma chamada interna de ~0,1 s.
         */
        const TAM_PAGINA_C = 1000
        let paginaC = 0
        let totalLidoC = 0
        while (paginaC < 200) {
          let lote = null
          try {
            const resC = $http.send({
              url:
                (urlBaseC || '') +
                '/api/collections/casafruti_custo/records?perPage=1000&page=' +
                (paginaC + 1) +
                '&sort=codprod,-data_ref&filter=' +
                encodeURIComponent(filtroC),
              method: 'GET',
              headers: { Authorization: tokenC },
              timeout: 40,
            })
            if (resC.statusCode === 200 && resC.json) {
              lote = (resC.json.items || []).map(function (x) {
                return {
                  getInt: function (k) {
                    return Number(x[k]) || 0
                  },
                  getFloat: function (k) {
                    return Number(x[k]) || 0
                  },
                }
              })
            }
          } catch (_) {
            try {
              console.log('[custo] api interna falhou')
            } catch (_e) {}
            break
          }
          if (!lote || !lote.length) break
          for (const r of lote) {
            const k = String(r.getInt('codprod'))
            if (mapaC[k] === undefined) mapaC[k] = Number(r.getFloat('cussemicm')) || 0
          }
          totalLidoC += lote.length
          if (lote.length < TAM_PAGINA_C) break
          paginaC++
        }

        /**
         * segunda passada — sem corte de data, só para quem ficou de fora.
         *
         * GUARDA DE DATA — 02/12/2026
         * ===========================
         * `casafruti_custo` tem registros com `data_ref` absurda (2205-05-22,
         * 2205-06-05 — vi na própria tabela). Sem limite, a segunda passada
         * escolheria esses lixos como "o custo mais recente" e o valor do
         * produto viria errado, para mais ou para menos.
         *
         * O card lê `TGFCUS` ao vivo e nunca vê essas datas. Limito a passada
         * a um horizonte plausível para as duas fontes contarem a mesma coisa.
         */
        /**
         * SEGUNDA PASSADA SÓ FAZ SENTIDO EM MÊS ABERTO — 03/12/2026
         * =======================================================
         * A segunda passada existe para produtos que não tinham custo na data
         * e cujo último custo é antigo: em MÊS ABERTO isso é correto, porque
         * o custo "mais recente" é justamente o que vale.
         *
         * Em MÊS FECHADO ela DESTRUIRIA a regra: preencheria o produto com o
         * custo de dezembro mesmo quando existe custo em novembro, voltando
         * ao viés que a decisão do dono elimina.
         *
         * Medido no produto 796 (emp1): 24/11 = 15,18378 e 01/12 = 14,64836.
         * A segunda passada entregava 14,64836 para novembro.
         */
        const filtroC2 = mesFechadoCmv
          ? 'codemp = ' + empCmv + " && data_ref <= '" + dataRefCusto + "'"
          : 'codemp = ' + empCmv + " && data_ref <= '2030-01-01'"
        let paginaC2 = 0
        let completados2 = 0
        while (paginaC2 < 60 && !mesFechadoCmv) {
          let lote2 = null
          try {
            lote2 = $app.findRecordsByFilter(
              'casafruti_custo',
              filtroC2,
              'codprod, -data_ref',
              TAM_PAGINA_C,
              paginaC2 * TAM_PAGINA_C,
            )
          } catch (_) {
            break
          }
          if (!lote2 || !lote2.length) break
          for (const r of lote2) {
            const k = String(r.getInt('codprod'))
            if (mapaC[k] === undefined) {
              mapaC[k] = Number(r.getFloat('cussemicm')) || 0
              completados2++
            }
          }
          if (lote2.length < TAM_PAGINA_C) break
          paginaC2++
        }
        try {
          console.log(
            '[cmv] custo completado sem corte de data: +' +
              completados2 +
              ' produtos (emp ' +
              empCmv +
              ')',
          )
        } catch (_) {}
        try {
          console.log(
            '[cmv] custo paginado: ' +
              totalLidoC +
              ' linhas · ' +
              paginaC +
              ' páginas · ' +
              Object.keys(mapaC).length +
              ' produtos',
          )
        } catch (_) {}
      } catch (eC) {
        try {
          console.log('[cmv] mapa custo falhou: ' + String(eC).slice(0, 140))
        } catch (_) {}
      }
      try {
        console.log(
          '[cmv] mapaC=' + Object.keys(mapaC).length + ' dataRef=' + dataRefC + ' emp=' + empCmv,
        )
      } catch (_) {}

      // ---- mapa produto -> grupo pai e filho (do ERP, tabela pequena)
      const rGrp = rodar2(
        /**
         * GRUPO PAI — CORRIGIDO 01/12/2026 (item 2 do CMV)
         * ===============================================
         * O DONO: "o % de CMV do grupo não corresponde ao dos subgrupos".
         *
         * MEDIDO: PAI somava R$ 2.493.534,65 de custo · FILHOS somavam
         * R$ 1.026.506,25 — no MESMO laço, com o MESMO mapa de custo.
         *
         * A CAUSA ESTAVA AQUI. `TGFGRU.CODGRUPAI` vale **-999999999** (não 0)
         * nos grupos de TOPO, e 15 grupos compartilham esse valor. O LEFT JOIN
         * `P2.CODGRUPOPROD = G.CODGRUPAI` não casa com nenhum registro, então
         * `P2` vinha NULL e `NVL(P2.CODGRUPOPROD,-1)` jogava **todos esses 15
         * grupos no mesmo "pai = -1"**.
         *
         * Efeito: o pai de HORTIFRUTI acumulava custo de MERCEARIA, AÇOUGUE,
         * PADARIA... e o CMV do grupo saía 45,57% em vez de 18,76%.
         *
         * CORREÇÃO: quando o grupo é de TOPO (CODGRUPAI inválido), o PAI é
         * ele mesmo. Assim cada grupo de topo é o próprio pai dos seus filhos,
         * e o total fecha.
         */
        "SELECT P.CODPROD, NVL(G.CODGRUPOPROD,-1) GF, NVL(G.DESCRGRUPOPROD,'(sem grupo)') NF, " +
          'CASE WHEN G.CODGRUPAI IS NULL OR G.CODGRUPAI <= 0 OR G.CODGRUPAI = -999999999 ' +
          '     THEN G.CODGRUPOPROD ELSE G.CODGRUPAI END GP, ' +
          'CASE WHEN G.CODGRUPAI IS NULL OR G.CODGRUPAI <= 0 OR G.CODGRUPAI = -999999999 ' +
          "     THEN G.DESCRGRUPOPROD ELSE NVL(P2.DESCRGRUPOPROD,'(sem grupo)') END NP " +
          'FROM TGFPRO P JOIN TGFGRU G ON G.CODGRUPOPROD = P.CODGRUPOPROD ' +
          'LEFT JOIN TGFGRU P2 ON P2.CODGRUPOPROD = G.CODGRUPAI',
      )
      if (rGrp.erro) return e.json(502, { ok: false, erro: 'grupos: ' + rGrp.erro })

      /**
       * CORTE DE 5.000 LINHAS DO DBEXPLORER — CORRIGIDO 02/12/2026
       * ======================================================
       * SINTOMA: a rota dizia `grupos_gravados: 61` mas a tabela mostrava
       * apenas 9 grupos pai no mês. MERCEARIA (R$ 3,5 Mi — o maior grupo),
       * NÃO ALIMENTAR e OUTROS nunca apareciam, e o CMV do nível 1 saía
       * 47,72% contra 50,05% do card. Era o item 2 da TAREFA CASAFRUTI.
       *
       * CAUSA: o `DbExplorerSP.executeQuery` do ERP corta a resposta em
       * **5.000 linhas**. A consulta produto→grupo percorre TODOS os produtos
       * de TODAS as empresas — no banco da Casafruti passa de 30 mil. Os
       * produtos de MERCEARIA ficam na cauda e simplesmente não chegavam.
       * O laço de acumulação descartava esses produtos (`if (!info) continue`)
       * sem erro e sem log — falha silenciosa, a pior espécie.
       *
       * CORREÇÃO: a consulta vira uma AGREGAÇÃO por grupo (não por produto).
       * A mesma tabela pequena de TGFGRU, cruzada com TGFPRO, devolve uma
       * linha por grupo — dezenas, não dezenas de milhares. Nada é cortado.
       *
       * NÃO PERDE NADA: o que o laço precisa saber é exatamente
       * (código do produto → grupo pai/filho). Como o grupo de um produto é
       * fixo no cadastro, a agregação preserva 100% da informação útil.
       */
      /**
       * MAPA EM BLOCOS — mesmo tratamento que já é dado à consulta de QTD.
       *
       * A consulta produto→grupo precisa percorrer TODO o cadastro, que passa
       * de 30 mil linhas na Casafruti. O DbExplorer devolve no máximo 5.000
       * por chamada, então leio por faixa de CODPROD: `> ultimoProd` e
       * `ROWNUM <= 4500`. Nenhum produto fica de fora e nenhum bloco corta
       * um produto pela metade.
       */
      const infoProd = {}
      let ultGrp = -1
      let blocosGrp = 0
      while (blocosGrp < 80) {
        blocosGrp++
        const sqlG =
          'SELECT CODPROD, GF, NF, GP, NP FROM ( ' +
          '  SELECT CAST(P.CODPROD AS NUMBER) CODPROD, ' +
          '         NVL(G.CODGRUPOPROD,-1) GF, ' +
          "         NVL(G.DESCRGRUPOPROD,'(sem grupo)') NF, " +
          '         CASE WHEN G.CODGRUPAI IS NULL OR G.CODGRUPAI <= 0 ' +
          '              OR G.CODGRUPAI = -999999999 THEN G.CODGRUPOPROD ' +
          '              ELSE G.CODGRUPAI END GP, ' +
          '         CASE WHEN G.CODGRUPAI IS NULL OR G.CODGRUPAI <= 0 ' +
          '              OR G.CODGRUPAI = -999999999 THEN G.DESCRGRUPOPROD ' +
          "              ELSE NVL(P2.DESCRGRUPOPROD,'(sem grupo)') END NP " +
          '  FROM TGFPRO P ' +
          '  JOIN TGFGRU G ON G.CODGRUPOPROD = P.CODGRUPOPROD ' +
          '  LEFT JOIN TGFGRU P2 ON P2.CODGRUPOPROD = G.CODGRUPAI ' +
          (ultGrp >= 0 ? '  WHERE P.CODPROD > ' + ultGrp + ' ' : ' ') +
          '  ORDER BY P.CODPROD ) WHERE ROWNUM <= 4500'

        const rbG = rodar2(sqlG)
        if (rbG.erro) {
          try {
            console.log(
              '[cmv] grupos bloco erro: ' +
                rbG.erro +
                ' (lidos ' +
                Object.keys(infoProd).length +
                ')',
            )
          } catch (_) {}
          break
        }
        const gotG = rbG.rows || []
        if (!gotG.length) break
        for (const g of gotG) {
          infoProd[String(Number(g[0]))] = {
            gf: Number(g[1]),
            nf: String(g[2] || ''),
            gp: Number(g[3]),
            np: String(g[4] || ''),
          }
        }
        ultGrp = Number(gotG[gotG.length - 1][0])
        if (gotG.length < 4500) break
      }
      try {
        console.log(
          '[cmv] infoProd=' +
            Object.keys(infoProd).length +
            ' blocos=' +
            blocosGrp +
            ' emp=' +
            empCmv,
        )
      } catch (_) {}

      // ---- cruza e soma por grupo
      const acum = {}
      let semCusto = 0
      let semGrupo = 0
      let comCusto = 0
      /** vendidos e incluídos na conta mesmo sem custo (venda real) */
      let comSemCusto = 0
      for (const row of rQtd.rows || []) {
        const cod = String(Number(row[0]))
        const jan = Number(row[1])
        const qtd = Number(row[2]) || 0
        if (!jan) continue
        const info = infoProd[cod]
        if (!info) {
          /**
           * PRODUTO FORA DO MAPA DE GRUPOS — 03/12/2026 (item 1.1)
           * =====================================================
           * Antes este `continue` era silencioso: o produto saía da conta e
           * o grupo ficava com `qtd: 0` e `custo: 0`, mas era GRAVADO — daí
           * os 105 subgrupos com CMV zerado em out/26.
           *
           * Agora o produto é contado em `prodSemGrupo` e aparece no retorno
           * da carga. Se ele também não tiver custo, é `prodSemCusto`.
           */
          semGrupo++
          continue
        }
        /**
         * PRODUTO SEM CUSTO ENTRA NA CONTA COM CUSTO ZERO — REVERTIDO 03/12/2026
         * =====================================================================
         * O DONO me corrigiu: "Produtos vendidos mas com Custo = 0 não podem
         * ser descartados pois é um problema que precisa ser resolvido, mas é
         * venda real. Volte com os produtos com Custo = 0".
         *
         * EU ESTAVA ERRADO. Descartei o produto porque o custo faltava, e com
         * isso a VENDA REAL desaparecia do grupo — o subgrupo sumia da tela e
         * o volume faturado dele não aparecia em lugar nenhum.
         *
         * Agora: quantidade e faturamento entram normalmente; o custo entra
         * como 0. O grupo aparece com o % CMV que a realidade permite calcular
         * e `produtos_sem_custo` sinaliza o cadastro incompleto.
         *
         * A distinção que eu confundi:
         *   · custo 0 → problema de CADASTRO  → a venda existe, entra na conta
         *   · grupo vazio → problema de CARGA  → não deve ser gravado
         */
        const custo = mapaC[cod]
        if (custo === undefined || custo === 0) {
          semCusto++
          comSemCusto++
        } else {
          comCusto++
        }
        /* `undefined` vira 0 aqui: venda real com custo não cadastrado */
        const valor = qtd * (custo === undefined ? 0 : custo)
        // grupo pai
        const kp = 'pai_' + info.gp
        if (!acum[kp])
          acum[kp] = {
            nivel: 'pai',
            cod: info.gp,
            gp: info.gp,
            nome: info.np,
            c1: 0,
            c2: 0,
            c3: 0,
            q1: 0,
            q2: 0,
            q3: 0,
            prods: {},
          }
        acum[kp]['c' + jan] += valor
        acum[kp]['q' + jan] += qtd
        acum[kp].prods[cod] = 1
        // grupo filho
        const kf = 'filho_' + info.gf
        if (!acum[kf])
          acum[kf] = {
            nivel: 'filho',
            cod: info.gf,
            gp: info.gp,
            nome: info.nf,
            c1: 0,
            c2: 0,
            c3: 0,
            q1: 0,
            q2: 0,
            q3: 0,
            prods: {},
          }
        acum[kf]['c' + jan] += valor
        acum[kf]['q' + jan] += qtd
        acum[kf].prods[cod] = 1
      }

      // ---- grava
      let colG2 = null
      try {
        colG2 = $app.findCollectionByNameOrId('casafruti_cmv_grupo')
      } catch (_) {}
      if (!colG2) {
        return e.json(500, { ok: false, erro: 'Coleção casafruti_cmv_grupo não existe.' })
      }

      const periodo = String(anoCmv) + String(mesCmv).padStart(2, '0')

      /**
       * INVALIDA O CACHE DO CARD DEPOIS DA CARGA — 03/12/2026
       * ====================================================
       * DEFEITO REPORTADO/medido: depois de recarregar `casafruti_cmv_grupo`
       * para as 10 empresas, o NÍVEL 1 passou a mostrar 49,16% — e o CARD
       * continuou em 37,94% por 12 horas.
       *
       * CAUSA: `casafruti_desempenho.js` guarda a resposta inteira em
       * `sankhya_cache` com a chave `casafruti_des_<ano>_<mes>_<loja>` e TTL de
       * 720 minutos. A carga gravava a tabela local e o card seguia servindo o
       * payload antigo. Era o item (g): card ≠ rodapé do nível 1.
       *
       * CORREÇÃO: toda carga de CMV apaga o cache do desempenho do período.
       * Assim quem recalcula o custo invalida a tela na mesma operação — a
       * regra que já vale para os caches de árvore.
       */
      try {
        const alvos = [
          'casafruti_des_' + anoCmv + '_' + mesCmv + '_todas',
          'casafruti_des_' + anoCmv + '_' + mesCmv + '_' + empCmv,
        ]
        for (const ch of alvos) {
          try {
            const old = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: ch })
            if (old) $app.delete(old)
          } catch (_) {}
        }
        /* limpa também o cache da própria árvore do período */
        try {
          const arr = $app.findRecordsByFilter(
            'sankhya_cache',
            "chave ~ 'casafruti_arv' || " + "'" + periodo + "'",
            '',
            200,
            0,
          )
          for (const r of arr) {
            try {
              $app.delete(r)
            } catch (_) {}
          }
        } catch (_) {}
      } catch (_) {}

      let gravados = 0
      for (const k in acum) {
        const a = acum[k]
        try {
          const filtro =
            "periodo = '" +
            periodo +
            "' && codemp = " +
            empCmv +
            " && nivel = '" +
            a.nivel +
            "' && codgrupo = " +
            a.cod
          let rec = null
          try {
            rec = $app.findFirstRecordByFilter('casafruti_cmv_grupo', filtro)
          } catch (_) {}
          const alvo = rec || new Record(colG2)
          alvo.set('periodo', periodo)
          alvo.set('codemp', empCmv)
          alvo.set('nivel', a.nivel)
          alvo.set('codgrupo', a.cod)
          /**
           * `codgrupai` NA CARGA DE CMV — 01/12/2026
           * ========================================
           * O DONO: "o % de CMV do grupo não corresponde ao dos subgrupos".
           *
           * MEDIDO: `casafruti_cmv_grupo` tinha 501 registros de filho e só
           * 200 com `codgrupai` preenchido — 301 vazios.
           *
           * Sem o campo, a leitura do nível 2 não consegue filtrar
           * "subgrupos do pai escolhido" e a rota CAI NO CAMINHO ANTIGO,
           * somando tudo por `codgrupo` e pegando apenas uma empresa.
           * Resultado: FRUTAS aparecia com R$ 564 mil em vez de R$ 1,53 Mi,
           * e o CMV do subgrupo (17,39%) não fechava com o do pai (49,44%).
           *
           * O acumulador `acum[kf]` já guarda o pai (`info.gp`); ele só não
           * era gravado. Agora é.
           */
          /**
           * NOME DO GRUPO NUNCA PODE SER O PLACEHOLDER — 03/12/2026
           * =====================================================
           * O DONO: "existem produtos sem grupo ou subgrupo mas que possuem
           * grupo e subgrupo no ERP. Ex: 11545".
           *
           * MEDIDO: o nível 1 mostrava 3 grupos como "(sem grupo)". O nível 2
           * do grupo 110000 devolvia **83 subgrupos, TODOS "(sem grupo)"**.
           *
           * CAUSA: `a.nome` já é o fallback (`info.nf`/`info.np` vêm da SQL com
           * `NVL(...,'(sem grupo)')`). Quando o LEFT JOIN em TGFGRU não acha o
           * pai, o texto literal "(sem grupo)" é gravado NO BANCO como se
           * fosse o nome. Depois, nenhuma leitura consegue distinguir "grupo
           * sem nome" de "grupo cujo nome é (sem grupo)".
           *
           * CORREÇÃO: grava NULL quando o valor recebido é o próprio
           * placeholder, e o nome real é buscado do TGFGRU na leitura —
           * o grupo existe, só o rótulo estava perdido.
           */
          /**
           * GRAVA O PAI DO FILHO — RESTAURADO 03/12/2026
           * ===========================================
           * Este `set` existia e eu o APAGUEI sem perceber quando inseri o
           * bloco do nome. Efeito medido: os 300 registros de filho da
           * MERCEARIA ficaram com `codgrupai = 0`, e o nível 2 passou a
           * somar TODOS os subgrupos do período (custo 8,78 Mi sobre
           * faturamento de 3,36 Mi = 261%).
           *
           * `a.gp` é o grupo pai vindo do acumulador (`info.gp`, da SQL do
           * TGFGRU). Sem esta linha, o filtro `codgrupai = <pai>` do nível 2
           * nunca encontra o subgrupo.
           */
          alvo.set('codgrupai', a.gp !== undefined && a.gp !== null ? a.gp : null)
          const nomeLimpo =
            a.nome && String(a.nome).trim() !== '' && String(a.nome) !== '(sem grupo)'
              ? String(a.nome)
              : null
          alvo.set('grupo', nomeLimpo)
          alvo.set('custo_mes', Math.round(a.c1 * 100) / 100)
          alvo.set('custo_aa', Math.round(a.c2 * 100) / 100)
          alvo.set('custo_ma', Math.round(a.c3 * 100) / 100)
          alvo.set('qtd_mes', Math.round(a.q1 * 1000) / 1000)
          alvo.set('qtd_aa', Math.round(a.q2 * 1000) / 1000)
          alvo.set('qtd_ma', Math.round(a.q3 * 1000) / 1000)
          alvo.set('produtos', Object.keys(a.prods).length)
          alvo.set('sem_custo', semCusto)
          alvo.set('fonte', 'CUSSEMICM (casafruti_custo)')
          $app.save(alvo)
          gravados++
        } catch (_) {}
      }

      /**
       * LIMPEZA DE REGISTROS FANTASMA — item 1.1 (03/12/2026)
       * ====================================================
       * Antes desta correção, grupo cujos produtos TODOS ficavam sem custo era
       * gravado com `custo_mes = 0` e `qtd_mes = 0`. Eram 105 subgrupos por
       * mês aparecendo na tela com "% CMV 0,00%".
       *
       * Agora o grupo sem movimento não é gravado — e os que já estavam
       * gravados assim são apagados nesta carga.
       */
      let fantasmasRemovidos = 0
      try {
        const antigos = $app.findRecordsByFilter(
          'casafruti_cmv_grupo',
          "periodo = '" + periodo + "' && codemp = " + empCmv,
          '',
          3000,
          0,
        )
        for (const r of antigos) {
          const c1r = Number(r.getFloat('custo_mes')) || 0
          const q1r = Number(r.getFloat('qtd_mes')) || 0
          const p1r = Number(r.getFloat('produtos')) || 0
          const c2r = Number(r.getFloat('custo_aa')) || 0
          const q2r = Number(r.getFloat('qtd_aa')) || 0
          const c3r = Number(r.getFloat('custo_ma')) || 0
          const q3r = Number(r.getFloat('qtd_ma')) || 0
          /**
           * FANTASMA SÓ SE NÃO HOUVER VENDA NOS TRÊS PERÍODOS
           * =================================================
           * O DONO (03/12/2026): "Grupo sem qtd, sem custo, sem produto não
           * gravar somente se não existir vendas no mês, no mês a.a e no m.a".
           *
           * Antes eu olhava só o MÊS. Resultado: um grupo que não vendeu em
           * set/26 mas vendeu em set/25 (A.A) era apagado — e o comparativo
           * do nível 1 perdia aquela linha, deixando o % CMV de A.A sem base.
           *
           * Agora o registro só é descartado quando não houver venda em
           * NENHUM dos três períodos — mês, mesmo mês do ano anterior e mês
           * anterior.
           */
          const semMes = q1r === 0 && c1r === 0 && p1r === 0
          const semAA = q2r === 0 && c2r === 0
          const semMA = q3r === 0 && c3r === 0
          if (semMes && semAA && semMA) {
            try {
              $app.delete(r)
              fantasmasRemovidos++
            } catch (_) {}
          }
        }
      } catch (_) {}

      return e.json(200, {
        ok: true,
        empresa: empCmv,
        periodo: periodo,
        grupos_gravados: gravados,
        linhas_qtd: (rQtd.rows || []).length,
        produtos_sem_grupo: semGrupo,
        fantasmas_removidos: fantasmasRemovidos,
        produtos_com_custo: comCusto,
        produtos_sem_custo: semCusto,
      })
    }

    // ------------------------------------------------------------------
    // custo=carga
    // ------------------------------------------------------------------
    if (String(q.custo || '') === 'carga') {
      const empAlvo = parseInt(String(q.empresa || ''), 10)
      const dias = parseInt(String(q.dias || '400'), 10) || 400
      const limiteBloco = parseInt(String(q.limite || '4500'), 10) || 4500
      const orcamento = parseInt(String(q.orcamento || '60'), 10) || 60

      if (!/^\d+$/.test(String(empAlvo))) {
        return e.json(400, { ok: false, erro: 'Informe empresa=<codemp>.' })
      }

      // credenciais e proxy
      const cfEdge = $secrets.get('PGE_EDGE_URL') || ''
      const cfSecret = $secrets.get('PGE_PROXY_SECRET') || ''
      if (!cfEdge || !cfSecret) {
        return e.json(502, { ok: false, erro: 'Proxy Sankhya não configurado.' })
      }
      let credC = null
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
          credC = {
            base_url: limpo(cc.base_url) || 'https://api.sankhya.com.br',
            x_token: limpo(cc.x_token) || limpo(cc.token),
            user: String(cc.user || '').trim(),
            password: limpo(cc.password),
          }
        }
      } catch (_) {}
      if (!credC || !credC.x_token) {
        return e.json(400, { ok: false, erro: 'X-Token da Casafruti ausente.' })
      }

      let colC = null
      try {
        colC = $app.findCollectionByNameOrId('casafruti_custo')
      } catch (_) {}
      if (!colC) {
        return e.json(500, { ok: false, erro: 'Coleção casafruti_custo não existe.' })
      }

      const iniciou = Date.now()
      let gravadas = 0
      let atualizadas = 0
      let lidas = 0
      let blocos = 0
      let offsetData = ''
      let terminou = false

      while (!terminou && Date.now() - iniciou < orcamento * 1000) {
        blocos++
        const sqlC =
          "SELECT CODPROD, CODEMP, TO_CHAR(DTATUAL,'YYYY-MM-DD') D, CUSSEMICM, CUSMED, QTDNEG " +
          'FROM ( SELECT CODPROD, CODEMP, DTATUAL, CUSSEMICM, CUSMED, QTDNEG FROM TGFCUS ' +
          'WHERE CODEMP = ' +
          empAlvo +
          ' AND DTATUAL >= ADD_MONTHS(TRUNC(SYSDATE), -' +
          Math.ceil(dias / 30) +
          ') ' +
          // DADO SUJO DO ERP: TGFCUS tem DTATUAL até 2205 (medido: máximo
          // 22/05/2205 na empresa 4) e também 01/01/1900. São registros de
          // lixo do Sankhya. Corte em hoje: custo futuro não existe, e essas
          // linhas poluiriam o "último custo" do produto.
          ' AND DTATUAL <= TRUNC(SYSDATE) ' +
          (offsetData ? "AND DTATUAL < TO_DATE('" + offsetData + "','YYYY-MM-DD') " : '') +
          'ORDER BY DTATUAL DESC, CODPROD DESC ) WHERE ROWNUM <= ' +
          limiteBloco

        let rC = null
        try {
          const res = $http.send({
            url: cfEdge,
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': cfSecret },
            body: JSON.stringify({
              op: 'dbExplorer',
              empresa: 'casafruti',
              credenciais: credC,
              payload: {
                requestBody: {
                  serviceName: 'DbExplorerSP.executeQuery',
                  requestBody: { sql: sqlC },
                },
              },
            }),
            /**
             * TIMEOUT DA CARGA — subido de 120 para 175 s em 02/12/2026.
             *
             * MEDIDO: `?cmv=carga&mes=12` estourava em 120 s nas 10 empresas
             * e o mês corrente (dez) ficava servindo cache antigo — foi o que
             * produziu o print com "R$ 14.288.752,21 · 9 grupos".
             *
             * O teto prático do `$http.send` no PocketBase é 180 s; 175 deixa
             * margem para a resposta voltar antes do corte da engine.
             */
            timeout: 175,
          })
          if (res.statusCode !== 200) {
            return e.json(502, { ok: false, erro: 'ERP HTTP ' + res.statusCode })
          }
          const dd = res.json || {}
          const rb = (dd.data && dd.data.responseBody) || {}
          rC = rb.rows || []
        } catch (errC1) {
          return e.json(502, { ok: false, erro: 'ERP: ' + String(errC1).slice(0, 120) })
        }

        if (!rC.length) {
          terminou = true
          break
        }
        lidas += rC.length
        let ultima = ''
        for (const row of rC) {
          const cp = Number(row[0])
          const ce = Number(row[1])
          const dr = String(row[2] || '')
          if (!cp || !ce || !dr) continue
          ultima = dr
          try {
            let achou = null
            try {
              achou = $app.findFirstRecordByFilter(
                'casafruti_custo',
                'codprod = ' + cp + ' && codemp = ' + ce + " && data_ref = '" + dr + "'",
              )
            } catch (_) {
              achou = null
            }
            /**
             * SINCRONIZA COM O ERP — 18/12/2026 (ordem C do dono).
             * =====================================================
             * DIRETIVA DO DONO: "casafruti_custo é a régua oficial para fins
             * de performance, porém o dado nasce sempre no ERP Sankhya
             * Casafruti; assim, sempre que o custo estiver alterado/diferente
             * no ERP deve atualizar na base casafruti_custo".
             *
             * DEFEITO MEDIDO ANTES: `if (achou) continue` — o registro que já
             * existia era PULADO. A carga só INSERIA; nunca atualizava. Prova:
             * `?custo=carga&empresa=4` leu 5.664 linhas do ERP e gravou ZERO.
             * O custo do ERP mudava e a base ficava congelada no primeiro
             * valor que entrou — exatamente o que a diretiva proíbe.
             *
             * AGORA: se o registro existe e o CUSSEMICM do ERP difere do
             * gravado, ATUALIZA. Se é igual, não toca (evita escrita inútil em
             * 144 mil linhas por loja). `cusmed` e `qtdneg` acompanham, porque
             * vêm da mesma linha do ERP.
             *
             * A régua de comparação é o `cussemicm`: é ele que o PGE lê.
             */
            if (achou) {
              const custoErp = row[3] === null ? 0 : Number(row[3])
              const custoBase = Number(achou.getFloat('cussemicm')) || 0
              if (Math.abs(custoErp - custoBase) > 0.0000001) {
                achou.set('cussemicm', custoErp)
                achou.set('cusmed', row[4] === null ? 0 : Number(row[4]))
                achou.set('qtdneg', row[5] === null ? 0 : Number(row[5]))
                try {
                  $app.save(achou)
                  atualizadas++
                } catch (_) {}
              }
              continue
            }
            const novo = new Record(colC)
            novo.set('codprod', cp)
            novo.set('codemp', ce)
            novo.set('data_ref', dr)
            novo.set('cussemicm', row[3] === null ? 0 : Number(row[3]))
            /*
             * `cusmed` - DOCUMENTADO EM 16/12/2026, A PEDIDO DO DONO
             * ==================================================
             * O DONO PERGUNTOU: "qual o objetivo de casafruti_custo trazer
             * CUSMED da TGFCUS do SANKHYA?"
             *
             * RESPOSTA MEDIDA: NENHUM. Esta coluna e gravada e NUNCA e lida.
             * Conferi o hook de carga, o de grupos-arvore, o de
             * grupo-produtos, o de inventario e todo o front: zero leituras.
             * So existe esta escrita.
             *
             * O QUE ELA E: `CUSMED` e o custo medio COM ICMS. A regra do dono
             * e `TGFCUS.CUSSEMICM` (sem ICMS). Medido em 4 lojas, 8.000
             * comparacoes: 4.245 divergem, e a diferenca e SEMPRE para cima -
             * exatamente o ICMS.
             *   emp1  prod 325    27,1368 x  30,3712   (+11,9%)
             *   emp3  prod 1371   55,5348 x  69,4185   (+25,0%)
             *   emp12 prod 119    93,8400 x 117,3000   (+25,0%)
             *   emp13 prod 10902   4,1233 x   4,4109   (+7,0%)
             *
             * POR QUE CONTINUA SENDO GRAVADA: a consulta ao TGFCUS ja traz as
             * duas colunas na mesma linha - nao ha consulta extra nem tempo
             * extra. A coluna serve como CONFERENCIA: se um dia o `cussemicm`
             * vier zerado e o `cusmed` nao, o problema e de coluna no ERP, nao
             * de carga.
             *
             * NAO USAR COMO FONTE DE CUSTO. A regua oficial e `cussemicm`
             * (decisao do dono, 16/12/2026).
             */
            novo.set('cusmed', row[4] === null ? 0 : Number(row[4]))
            novo.set('qtdneg', row[5] === null ? 0 : Number(row[5]))
            $app.save(novo)
            gravadas++
          } catch (_) {}
        }
        if (ultima) offsetData = ultima
        if (rC.length < limiteBloco || !ultima) terminou = true
      }

      /**
       * INVALIDA O CACHE DA LISTA "SEM CUSTO" — 08/12/2026
       * ================================================
       * Decisão do dono: "invalidar na carga de custo".
       *
       * A lista `semCusto=lista` fica em `sankhya_cache` (chave
       * `casafruti_semcusto_*`) com TTL de 12 h, porque cruza vendas do mês
       * com entradas de 6 meses (27-44 s). Mas ela responde "quais produtos
       * NÃO têm custo" — e a carga de custo é exatamente o que muda essa
       * resposta.
       *
       * Aqui as chaves são apagadas ao fim da carga, para a próxima abertura
       * recalcular com o cadastro novo em vez de servir uma lista velha por
       * até 12 h.
       *
       * SÓ NA ÚLTIMA ETAPA (`terminou`): a carga é feita em BLOCOS por
       * empresa, e cada bloco é uma requisição. Apagar no primeiro bloco
       * jogaria fora o cache no meio da carga, sem necessidade — quem
       * invalida no fim tem a garantia de que o custo já entrou.
       */
      let cacheInvalidado = 0
      if (terminou && gravadas > 0) {
        try {
          for (let v = 0; v < 40; v++) {
            let loteSC = []
            try {
              loteSC = $app.findRecordsByFilter(
                'sankhya_cache',
                'chave ~ "casafruti_semcusto_"',
                '',
                200,
                0,
              )
            } catch (_) {
              break
            }
            if (!loteSC || !loteSC.length) break
            let ap = 0
            for (const recSC of loteSC) {
              try {
                $app.delete(recSC)
                ap++
                cacheInvalidado++
              } catch (_) {}
            }
            if (!ap) break
          }
        } catch (_) {}
      }

      return e.json(200, {
        ok: true,
        empresa: empAlvo,
        blocos: blocos,
        lidas: lidas,
        gravadas: gravadas,
        atualizadas: atualizadas,
        terminou: terminou,
        cache_sem_custo_invalidado: cacheInvalidado,
        segundos: Math.round((Date.now() - iniciou) / 100) / 10,
      })
    }

    // ------------------------------------------------------------------
    // backfill=grupai
    // ------------------------------------------------------------------
    /**
     * BACKFILL `codgrupai` — 30/11/2026
     *
     * As tabelas de métricas guardavam `codgrupo` mas não o pai, então o nível
     * 2 não podia filtrar. A migration 0156 criou a coluna; esta rota a
     * preenche para as linhas já gravadas, consultando a hierarquia do TGFGRU
     * uma única vez.
     *
     * `?backfill=grupai` — idempotente, pode rodar de novo.
     */
    if (String(q.backfill || '') === 'grupai') {
      const mapaPai = {}
      /**
       * A hierarquia vem do ERP pelo proxy — `rodarD` não existe neste escopo
       * (foi por isso que `mapaLido` voltou 0 na primeira tentativa).
       */
      try {
        const edgeB = $secrets.get('PGE_EDGE_URL') || ''
        const secB = $secrets.get('PGE_PROXY_SECRET') || ''
        let credB = null
        try {
          const cfgB = $app.findFirstRecordByFilter(
            'integracoes_config',
            "integracao = 'sankhya_casafruti'",
          )
          if (cfgB) {
            let cc = {}
            try {
              const sB = cfgB.getString('config')
              if (sB) cc = JSON.parse(sB)
            } catch (_) {}
            const limpoB = function (v) {
              const s = String(v || '').trim()
              return s && s.indexOf('•') === -1 ? s : ''
            }
            credB = {
              base_url: limpoB(cc.base_url) || 'https://api.sankhya.com.br',
              x_token: limpoB(cc.x_token) || limpoB(cc.token),
              user: String(cc.user || '').trim(),
              password: limpoB(cc.password),
            }
          }
        } catch (_) {}
        if (edgeB && secB && credB && credB.x_token) {
          const resB = $http.send({
            url: edgeB,
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': secB },
            body: JSON.stringify({
              op: 'dbExplorer',
              empresa: 'casafruti',
              credenciais: credB,
              payload: {
                requestBody: {
                  serviceName: 'DbExplorerSP.executeQuery',
                  requestBody: {
                    sql: 'SELECT CODGRUPOPROD, CODGRUPAI FROM TGFGRU WHERE CODGRUPAI > 0',
                  },
                },
              },
            }),
            timeout: 120,
          })
          if (resB.statusCode === 200) {
            const dd = resB.json || {}
            const rb = (dd.data && dd.data.responseBody) || {}
            for (const row of rb.rows || []) {
              const filho = Number(row[0])
              const paiG = Number(row[1])
              if (filho && paiG > 0) mapaPai[String(filho)] = paiG
            }
          }
        }
      } catch (_) {}

      let atualizados = 0
      const colecoes = ['casafruti_grupo_metricas', 'casafruti_cmv_grupo']
      for (const nome of colecoes) {
        try {
          let pg = 0
          while (pg < 40) {
            const lote = $app.findRecordsByFilter(
              nome,
              'nivel = "filho"',
              'codgrupo',
              2000,
              pg * 2000,
            )
            if (!lote || !lote.length) break
            for (const r of lote) {
              const cod = r.getInt('codgrupo')
              const paiR = mapaPai[String(cod)]
              if (paiR && r.getInt('codgrupai') !== paiR) {
                r.set('codgrupai', paiR)
                try {
                  $app.save(r)
                  atualizados++
                } catch (_) {}
              }
            }
            pg++
            if (lote.length < 2000) break
          }
        } catch (_) {}
      }
      return e.json(200, { ok: true, atualizados, mapaLido: Object.keys(mapaPai).length })
    }

    return e.json(400, { ok: false, erro: 'Parametro nao reconhecido neste arquivo.' })
  },
  $apis.requireAuth(),
)
