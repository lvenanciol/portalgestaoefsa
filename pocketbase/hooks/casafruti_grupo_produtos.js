// ============================================================================
// CASAFRUTI — PRODUTOS DE UM GRUPO
// GET /backend/v1/casafruti/grupo-produtos?ano=2026&mes=11&grupo=10100&tipo=faturamento
//
// REGRA DO GUIA DE HOOKS DO SKIP
//   "One routerAdd per file — never multiple routerAdd calls in one file."
//   Este arquivo tem EXATAMENTE uma rota. Se precisar de outra, outro arquivo.
//
// ITEM 3 DO DONO: "Ao clicar 2x em um grupo de produtos exibir 'produtos do
// grupo' com mesmas colunas do grupo."
//
// POR QUE UMA ROTA SEPARADA DO DESEMPENHO
// O hook de desempenho roda TODAS as agregações antes (grupos + A.A + M.A,
// ~100 s) e a consulta de produtos vinha depois — somando, passava dos 120 s e
// a tela recebia vazio. Aqui a rota faz SÓ as 3 janelas de um mês.
//
// VALOR CONFORME O ERP: SUM(ITE.VLRTOT) − SUM(ITE.VLRDESC) por janela.
//
// CACHE 12 h por (ano, mês, grupo, tipo): a primeira abertura leva ~96 s, as
// seguintes são instantâneas. Só grava quando há produto — resultado vazio é
// sintoma de falha, não de ausência de dado.
// ============================================================================

routerAdd(
  'GET',
  '/backend/v1/casafruti/grupo-produtos',
  (e) => {
    const auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória.')

    const q = e.requestInfo().query || {}
    const ano = parseInt(String(q.ano || ''), 10) || new Date().getFullYear()
    const mes = parseInt(String(q.mes || ''), 10) || new Date().getMonth() + 1
    const grupoRaw = String(q.grupo || '').trim()
    const tipo = String(q.tipo || 'faturamento').trim()
    /**
     * LISTA DE LOJAS E TIPO DE LOJA — item (a), 12/12/2026
     * ==================================================
     * O DONO: "resultado não está filtrando loja selecionada no filtro tipo
     * loja no nível 2 — out/26 não existe NSS e está exibindo valores".
     *
     * MEDIDO nesta rota (`grupo-produtos`, BISCOITOS out/26):
     *   empresa=1     → 120 produtos · R$ 10.486,66   ✓
     *   empresa=6     → 172 produtos · R$ 24.617,66   ✓
     *   empresa=1,6   → 258 produtos · R$ 151.393,59  ✗ IGNORAVA a lista
     *   tipoloja=nss  → 258 produtos · R$ 151.393,59  ✗ IGNORAVA o tipo
     *
     * CAUSA: os filtros abaixo só entendiam UM `codemp` (`/^\d+$/`). Com
     * vírgula, a regex falhava, o trecho era OMITIDO em silêncio e a rota
     * devolvia todas as lojas. `tipoloja` nem era lido.
     *
     * AGORA:
     *   · `empLista` — códigos válidos de `?empresa=1,2,3`
     *   · `empCod`   — o mesmo quando é UM só (caminho rápido do filtro)
     *   · `tipoLoja` — 'nss' | 'sss' | '' (vazio = todas)
     *   · `restoLojas` — restrição montada EM MEMÓRIA (o JSVM não aceita
     *     filtro composto com `||`), aplicada logo após cada leitura.
     */
    const empLista = String(q.empresa || '')
      .split(',')
      .map(function (x) {
        return x.trim()
      })
      .filter(function (x) {
        return /^\d+$/.test(x)
      })
    const empCod = empLista.length === 1 ? empLista[0] : ''
    const tipoLoja = String(q.tipoloja || '')
      .trim()
      .toLowerCase()
    let codsTipoLoja = null
    if (tipoLoja === 'nss' || tipoLoja === 'sss') {
      try {
        const loteLT = $app.findRecordsByFilter(
          'casafruti_loja_tipo',
          tipoLoja === 'nss' ? 'loja_nova = true' : 'loja_nova = false',
          'codemp',
          100,
          0,
        )
        codsTipoLoja = []
        for (const rLT of loteLT || []) codsTipoLoja.push(String(rLT.getInt('codemp')))
      } catch (_eLT) {
        try {
          console.log('[gp] tipoloja falhou: ' + String(_eLT).slice(0, 110))
        } catch (_) {}
      }
    }
    /** true quando a linha pertence às lojas pedidas (lista e/ou tipo) */
    const passa = function (codemp) {
      const ce = String(codemp)
      if (empLista.length && empLista.indexOf(ce) < 0) return false
      if (codsTipoLoja && codsTipoLoja.length && codsTipoLoja.indexOf(ce) < 0) return false
      if (codsTipoLoja && codsTipoLoja.length === 0) return false
      return true
    }
    /**
     * TIPO DE LOJA (NSS / SSS) NO SQL DO ERP — 12/12/2026
     * ===================================================
     * `tipoloja` era lido em `codsTipoLoja` (linhas acima) mas NUNCA aplicado:
     * NSS e SSS devolviam o mesmo de "Todas" — 258 produtos e
     * R$ 151.393,59 em BISCOITOS out/26.
     *
     * AGORA o cruzamento é feito aqui, uma vez:
     *   · só tipo       → usa as lojas daquele tipo
     *   · tipo + lojas  → INTERSEÇÃO
     *   · sem tipo      → usa as lojas pedidas
     *
     * Se o tipo não tiver loja, devolve vazio com `sem_resultado` — é o caso
     * de NSS em out/26 e nov/26: a loja 'S' (CONDE DE BONFIM) inaugurou em
     * 02/12/2026, conforme o dono confirmou.
     */
    if (codsTipoLoja) {
      const efetivas = empLista.length
        ? empLista.filter(function (ce) {
            return codsTipoLoja.indexOf(ce) >= 0
          })
        : codsTipoLoja.slice()
      if (!efetivas.length) {
        return e.json(200, {
          ok: true,
          empresa: 'Casafruti',
          tipo: tipo,
          periodo: 'Mês ' + mes + '/' + ano,
          total: 0,
          produtos: [],
          sem_resultado: true,
          cache: { hit: false, fonte: 'sem_movimento_tipoloja' },
        })
      }
      empLista.length = 0
      for (const ce of efetivas) empLista.push(ce)
    }
    const gid = parseInt(grupoRaw, 10)
    if (isNaN(gid)) return e.json(400, { ok: false, erro: 'Informe o grupo.' })
    /**
     * NUVEM DE PALAVRAS DO NÍVEL 3 — `?nuvem=1` — 07/12/2026
     * =====================================================
     * O DONO (item 1b): "nível 3 muito lento e nuvem só exibe depois de
     * carregar a barra de progressão inteira".
     *
     * Esta rota leve devolve SÓ nome e faturamento do mês, direto de
     * `casafruti_produto_metricas` — sem tocar em `casafruti_custo`, sem
     * Oracle, sem as três janelas. Responde em ~0,1 s, então a nuvem aparece
     * imediatamente enquanto a grade cheia continua carregando.
     */
    if (String(q.nuvem || '') === '1') {
      const perN = String(ano) + String(mes).padStart(2, '0')
      const tokN = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
      const urlN = String($secrets.get('PB_INSTANCE_URL') || '')
      const empN = /^\d+$/.test(String(q.empresa || '')) ? String(q.empresa) : ''
      const palavras = []
      try {
        /**
         * Mesmo critério de grupo do nível 3: tenta o FILHO (`codgrupo`);
         * se o grupo for de TOPO, cai para o PAI (`codgrupai`).
         */
        const montarFiltro = function (campo) {
          return (
            "periodo = '" +
            perN +
            "' && " +
            campo +
            ' = ' +
            gid +
            (empN ? ' && codemp = ' + empN : '')
          )
        }
        const testar = function (campo) {
          try {
            const r = $http.send({
              url:
                urlN +
                '/api/collections/casafruti_produto_metricas/records?perPage=1&fields=id&filter=' +
                encodeURIComponent(montarFiltro(campo)),
              method: 'GET',
              headers: { Authorization: tokN },
              timeout: 30,
            })
            return (r.json && r.json.totalItems) || 0
          } catch (_) {
            return 0
          }
        }
        let campo = 'codgrupo'
        if (!testar('codgrupo') && testar('codgrupai')) campo = 'codgrupai'

        let pgN = 1
        while (pgN <= 12) {
          /**
           * NUVEM DO N3 COM % CMV — item (g), 16/12/2026
           * ==========================================
           * O DONO: "As nuvens de palavras no N3 (Produtos) deve considerar o
           * filtro aplicado e deve substituir onde constar '% participação' por
           * '% CMV Mês' ".
           *
           * DEFEITO MEDIDO: esta rota devolvia `{palavra, valor}` com `valor` =
           * FATURAMENTO. O componente recebia `sufixoValor="%"` e imprimia
           * `3.796,98%` — faturamento em reais com "%" colado. É exatamente o
           * defeito que corrigi no N1/N2 em 15/12, que ficou faltando aqui
           * porque esta rota é outra.
           *
           * AGORA: peço também `custo` e devolvo `faturamento_mes`, `custo_mes`
           * e `cmv_mes` (custo ÷ faturamento) por produto, com as MESMAS chaves
           * do N1/N2 — assim o componente não precisa saber de onde veio.
           *
           * O filtro de recorte (`sem_custo`, loja) continua sendo aplicado
           * pelo mesmo `montarFiltro` que a grade usa, então nuvem e tabela
           * mostram a mesma população.
           */
          const rN = $http.send({
            url:
              urlN +
              '/api/collections/casafruti_produto_metricas/records?perPage=500&page=' +
              pgN +
              '&sort=-fat&fields=produto,fat,custo,qtd&filter=' +
              encodeURIComponent(montarFiltro(campo)),
            method: 'GET',
            headers: { Authorization: tokN },
            timeout: 30,
          })
          const itensN = (rN.json && rN.json.items) || []
          if (!itensN.length) break
          for (const pN of itensN) {
            const fatN = Number(pN.fat) || 0
            const cusN = Number(pN.custo) || 0
            const cmvN = fatN > 0 ? Math.round((cusN / fatN) * 10000) / 100 : null
            palavras.push({
              palavra: String(pN.produto || ''),
              valor: fatN,
              faturamento_mes: Math.round(fatN * 100) / 100,
              custo_mes: Math.round(cusN * 100) / 100,
              cmv_mes: cmvN !== null && isFinite(cmvN) ? cmvN : null,
            })
          }
          if (itensN.length < 500) break
          pgN++
        }
      } catch (_) {}
      return e.json(200, {
        ok: true,
        nuvem: true,
        grupo: gid,
        total: palavras.length,
        palavras: palavras,
      })
    }

    const mm = String(mes).padStart(2, '0')
    const proxMes = mes === 12 ? '01' : String(mes + 1).padStart(2, '0')
    const anoFim = mes === 12 ? ano + 1 : ano
    const ini = "TO_DATE('01/" + mm + '/' + ano + "','DD/MM/YYYY')"
    const fim = "TO_DATE('01/" + proxMes + '/' + anoFim + "','DD/MM/YYYY')"
    const iniAA = "TO_DATE('01/" + mm + '/' + (ano - 1) + "','DD/MM/YYYY')"
    const fimAA = "TO_DATE('01/" + proxMes + '/' + (ano - 1) + "','DD/MM/YYYY')"

    const anoMA = mes === 1 ? ano - 1 : ano
    const mesMA = mes === 1 ? 12 : mes - 1
    const mmMA = String(mesMA).padStart(2, '0')
    const proxMAMA = mesMA === 12 ? '01' : String(mesMA + 1).padStart(2, '0')
    const anoFimMA = mesMA === 12 ? anoMA + 1 : anoMA
    const iniMA = "TO_DATE('01/" + mmMA + '/' + anoMA + "','DD/MM/YYYY')"
    const fimMA = "TO_DATE('01/" + proxMAMA + '/' + anoFimMA + "','DD/MM/YYYY')"

    // gid = -1 é a linha "(sem grupo)"
    const condGrupo =
      gid === -1 ? ' AND PRO.CODGRUPOPROD IS NULL ' : ' AND PRO.CODGRUPOPROD = ' + gid + ' '
    /**
     * LISTA DE LOJAS NO SQL DO ERP — item (a), 12/12/2026
     * =================================================
     * O DONO: "resultado não está filtrando loja selecionada no filtro tipo
     * loja no nível 2 ... verificar todos os filtros e aplicar sempre em todos
     * os níveis".
     *
     * MEDIDO nesta rota (grupo-produtos, BISCOITOS out/26):
     *   empresa=1     → 120 produtos · R$ 10.486,66   ✓
     *   empresa=6     → 172 produtos · R$ 24.617,66   ✓
     *   empresa=1,6   → 258 produtos · R$ 151.393,59  ✗ vinha TUDO
     *
     * CAUSA: a condição só aceitava UM código (`empCod`, que é vazio quando a
     * lista tem 2+ lojas). Com lista, nenhum filtro era aplicado e o ERP
     * devolvia todas as lojas.
     *
     * AGORA: `CAB.CODEMP IN (1,6)` no próprio WHERE do Oracle. É mais correto
     * que filtrar depois: o banco devolve menos linhas e o `codprod` já sai
     * somado só sobre as lojas pedidas.
     */
    const filtroEmp = empLista.length ? ' AND CAB.CODEMP IN (' + empLista.join(',') + ') ' : ''
    /**
     * VERSÃO NA CHAVE — 05/12/2026
     * ===========================
     * Sem isso, o cache do nível 3 continuava servindo o resultado calculado
     * ANTES da mudança de fonte. Medi: a rota devolvia `cache.hit = true` com
     * 5 minutos de idade e faturamento R$ 0,00 para a emp7, enquanto a tabela
     * tinha R$ 65,39.
     *
     * Subir o `v` invalida o cache antigo de uma vez. Regra permanente: mudou
     * o cálculo, sobe a chave na MESMA entrega.
     */
    /**
     * `sem_custo` ENTRA NA CHAVE — TASK CFAT c, 13/12/2026
     * ====================================================
     * O DONO: com "mostrar só produtos sem custo" ligado, os níveis 1, 2 e 3
     * precisam mostrar SÓ a soma e os itens das lojas sem custo médio.
     *
     * DEFEITO MEDIDO NA LEITURA DO CÓDIGO: a chave do cache NÃO tinha
     * `sem_custo`. A MESMA combinação (ano, mês, grupo, tipo, lojas) é usada
     * com e sem o filtro. Então:
     *
     *   1. abertura normal  → grava 771 produtos no cache (chave X)
     *   2. ligar "sem custo" → busca chave X → HIT → devolve os 771 de novo
     *
     * O filtro do servidor (a régua por registro, logo abaixo) rodava, mas o
     * resultado nunca era lido: a resposta cacheada vencia. Isso explica o
     * "ligo o filtro e nada muda" — e é da mesma família do bug de cache que
     * já custou três rodadas neste projeto.
     *
     * `v3` → `v4` para descartar as chaves gravadas sem o parâmetro.
     */
    /**
     * v5 — 16/12/2026: o custo do N3 passou a vir da BASE
     * (`produto_metricas.custo`, régua CFSA_GET_CUS_MED_SEM_ICMS decidida pelo
     * dono) em vez de emprestar o unitário de `casafruti_custo`.
     *
     * Subir a versão é obrigatório: o cache v4 guardou o payload com o custo
     * antigo (BOVINO 65,73%) e continuaria servindo por até 12 h, fazendo a
     * correção "não pegar" na tela.
     */
    /**
     * v6 — 24/12/2026: COMPOSICAO N3 -> N2 -> N1 FECHADA.
     * ==================================================
     * Dois defeitos corrigidos nesta entrega:
     *
     * 1) O N3 listava SO' quem vendeu (`TIPMOV='V'` 1101/1154/1156). Produto
     *    com entrada e nenhuma venda nao aparecia e o R$ CMC dele sumia da
     *    lista — MEDIDO em OUTROS: 7 venderam, 368 tiveram entrada, 364 so'
     *    entrada. Agora o N3 completa a lista com quem tem CMC e nao vendeu.
     *
     * 2) O mapa de CMC por produto perdia **950 produtos** porque eu havia
     *    posto `JOIN TGFPRO` (INNER) para trazer grupo/descricao: produto que
     *    existe em TGFITE e nao em TGFPRO caia fora. Agora e' `LEFT JOIN`.
     *    Sintoma: HORTIFRUTI com 274 produtos vendidos e R$ CMC vazio.
     *
     * SUBIR A VERSAO E' OBRIGATORIO: sem isso a tela continua lendo o
     * payload v5 em cache (12 h) e as duas correcoes "nao pegam".
     */
    const VERSAO_GP = 'v11'
    const chaveProd =
      'casafruti_gp_' +
      VERSAO_GP +
      '_' +
      ano +
      '_' +
      mes +
      '_g' +
      gid +
      '_' +
      tipo +
      '_' +
      (empLista.join('-') || 'todas') +
      '_' +
      (tipoLoja || 'todas') +
      '_sc' +
      (String(q.sem_custo || '') === '1' ? '1' : '0') +
      /* v8 — 25/12/2026: os meses do seletor de entradas mudam a faixa de
         preço, o custo CD e o custo frequente. Sem isto, trocar de 3 para 6
         meses serviria o payload antigo por 12 h. */
      '_m' +
      String(
        (function () {
          const nn = parseInt(String(q.meses || '3'), 10)
          return isNaN(nn) || nn < 1 ? 3 : Math.min(24, nn)
        })(),
      )
    const forcarProd = String(q.forcar || '') === '1'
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
          timeout: 120,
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

    /**
     * R$ CMC POR PRODUTO — TAREFA CFAT c1/c2, 23/12/2026.
     * ================================================
     * O DONO: "no nível 3/N3 'Produtos' inserir coluna 'R$ CMC' que deve
     * exibir a soma dos valores nas NFs de Entrada do item exibido/listado"
     * e "a coluna '% CMC' à direita de 'R$ CMC' = (R$ CMC / R$ Mês)".
     *
     * MEDIDO ANTES DE IMPLEMENTAR (o dono exigiu a medição): agrupar TGFITE
     * das notas de entrada por CODPROD custa **1,5 a 2,1 s por loja**
     * (emp 1: 1.750 produtos em 1.574 ms · emp 12: 4.279 produtos em 2.146 ms).
     * Longe do HTTP 504 que derrubou o `CFSA_GET_CUS_MED_SEM_ICMS` por linha em
     * 05/12 — ali era uma FUNÇÃO por linha; aqui é SUM puro com GROUP BY, que o
     * Oracle resolve pelo índice de NUNOTA.
     *
     * GUARDA EM CACHE pelo par (período, lojas): a consulta é idêntica para
     * qualquer grupo aberto dentro do mesmo mês, e o N3 é aberto a cada clique.
     * Mes fechado 30 dias, o resto 720 min — o mesmo TTL do resto da tela.
     *
     * Devolve `{ codprod: {cmc, qtd, nfs} }`. `null` quando o produto não tem
     * entrada no período — e aí a tela desenha "—", não 0,00% (a mesma regra
     * que o dono definiu em 22/12 para o N2).
     */
    const mapaCmcProduto = function (periodo) {
      const out = {}
      const fech =
        ano * 100 + mes < new Date().getUTCFullYear() * 100 + (new Date().getUTCMonth() + 1)
      const sufixo = empLista.length ? empLista.join('-') : 'todas'
      /**
       * v1 -> v2 em 24/12/2026: a v1 guardou o payload TRUNCADO em 5.000
       * produtos (teto de linhas do DbExplorerSP). Sem subir a versão a tela
       * continuaria lendo o mapa incompleto por até 30 dias.
       */
      const chaveC = 'casafruti_cmcp_v6_' + periodo + '_' + sufixo
      if (String(q.forcar || '') !== '1') {
        try {
          const rc = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chaveC })
          if (rc) {
            let idade = NaN
            try {
              const b = String(rc.getString('gerado_em') || '').replace(' ', 'T')
              const ms = new Date(b).getTime()
              if (!isNaN(ms)) idade = (Date.now() - ms) / 60000
            } catch (_) {}
            if (!isNaN(idade) && idade < (fech ? 60 * 24 * 30 : 720)) {
              const t = rc.getString('payload')
              if (t) return JSON.parse(String(t))
            }
          }
        } catch (_) {}
      }
      const iniC = "TO_DATE('01/" + String(mes).padStart(2, '0') + '/' + ano + "','DD/MM/YYYY')"
      const prC = mes === 12 ? '01' : String(mes + 1).padStart(2, '0')
      const anC = mes === 12 ? ano + 1 : ano
      const fimC = "TO_DATE('01/" + prC + '/' + anC + "','DD/MM/YYYY')"
      const fltEmp = empLista.length
        ? ' AND CAB.CODEMP IN (' + empLista.join(',') + ') '
        : ' AND CAB.CODEMP BETWEEN 1 AND 15 '
      /**
       * O ERP CORTA A RESPOSTA EM 5.000 LINHAS — CORRIGIDO 24/12/2026.
       * =============================================================
       * O DONO: "no N3 alguns itens não exibem a soma das NFs de Entrada".
       *
       * MEDIDO com sonda no próprio ERP (nov/2026):
       *   · emp 1      → 3.097 produtos, devolve 3.097        ✓
       *   · todas      → 6.580 produtos, devolve **5.000**    ✗
       *   soma devolvida R$ 15.721.823,82 contra R$ 18.425.71 (só a emp 1)
       *   → faltavam **1.580 produtos** e **NENHUM erro**.
       *
       * CAUSA: o `DbExplorerSP.executeQuery` do Sankhya devolve no máximo
       * 5.000 linhas por chamada. Não é o PocketBase: gravei e reli 12.000
       * chaves de JSON (449 KB) sem perder uma. É o teto da API do ERP.
       *
       * CONSEQUÊNCIA NA TELA: em FRUTAS nov/2026, 229 produtos dos quais 91
       * sem R$ CMC — e o total dava R$ 1.722.959,49 contra R$ 2.141.028,87
       * do N2. Diferença R$ 418.069,38 exatamente por isso.
       *
       * CORREÇÃO: paginar por FAIXA DE CODPROD, cada página bem abaixo do
       * teto. A primeira faixa descobre o maior CODPROD; as seguintes varrem
       * em blocos de 900. Se uma faixa voltar no teto, ela é subdividida —
       * assim o código não depende de adivinhar o limite.
       *
       * A CONTA NÃO MUDA: é o mesmo SUM(...) GROUP BY CODPROD, só fatiado.
       */
      const faixaCmc = function (de, ate) {
        return (
          'SELECT ITE.CODPROD, ROUND(SUM(NVL(ITE.VLRTOT,0)),2) CMC, ' +
          'ROUND(SUM(ITE.QTDNEG),2) QTD, COUNT(DISTINCT CAB.NUNOTA) NFS, ' +
          /**
           * O GRUPO E O SUBGRUPO DO PRODUTO VEM DAQUI — 24/12/2026.
           * ====================================================
           * O N3 lista os produtos de um grupo pelo que VENDEU. Um produto
           * que so' teve ENTRADA no mes nao aparece — e o R$ CMC dele existe.
           * Era a causa de N2 R$ 1.435.403,31 x N3 R$ 1.293,82 em OUTROS
           * (364 produtos com entrada e ZERO venda, medido no ERP).
           *
           * Com o grupo no mapa, o N3 consegue completar a lista com quem so'
           * teve entrada, igual ao que ja' foi feito no N2.
           */
          /**
           * LEFT JOIN EM TGFPRO — CORRIGIDO 24/12/2026.
           * =========================================
           * Eu havia posto `JOIN TGFPRO` (INNER) para trazer o grupo e a
           * descricao do produto. Efeito MEDIDO: o mapa caiu de **6.580**
           * produtos (chave v2, sem o join) para **5.630** (v4) — 950
           * produtos que existem em TGFITE mas NAO tem registro em TGFPRO
           * foram descartados em silencio.
           *
           * Sintoma na tela: HORTIFRUTI com 274 produtos vendidos e R$ CMC
           * vazio (produtos 884, 885, 894 — abacate, manga, mamao).
           *
           * `LEFT JOIN` preserva o produto. Quando nao ha cadastro, o grupo
           * vem nulo e a linha so' nao e' usada no recorte por grupo; o CMC
           * do produto continua no mapa.
           */
          'PRO.CODGRUPOPROD CODGRUPO, NVL(GRU.CODGRUPAI, PRO.CODGRUPOPROD) CODGRUPAI, ' +
          'MAX(PRO.DESCRPROD) DESCRPROD ' +
          'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA=CAB.NUNOTA ' +
          'LEFT JOIN TGFPRO PRO ON PRO.CODPROD=ITE.CODPROD ' +
          'LEFT JOIN TGFGRU GRU ON GRU.CODGRUPOPROD=PRO.CODGRUPOPROD ' +
          "WHERE CAB.TIPMOV='C' AND ITE.QTDNEG>0 " +
          /* TOPs fora do CMC — decisao do dono, 24/12/2026 (inclui a 1502) */
          ' AND NVL(CAB.CODTIPOPER,0) NOT IN (1950,1301,1350,1645,1500,1200,1502) ' +
          fltEmp +
          'AND CAB.DTNEG>=' +
          iniC +
          ' AND CAB.DTNEG<' +
          fimC +
          ' AND ITE.CODPROD >= ' +
          de +
          (ate > 0 ? ' AND ITE.CODPROD <= ' + ate : '') +
          ' GROUP BY ITE.CODPROD, PRO.CODGRUPOPROD, NVL(GRU.CODGRUPAI, PRO.CODGRUPOPROD)'
        )
      }
      const TETO_ERP = 5000
      let blocos = 0
      let linhasLidas = 0
      let maxCod = 0
      const acumular = function (linhas) {
        linhasLidas += linhas.length
        for (const row of linhas) {
          out[String(Number(row[0]))] = {
            cmc: Number(row[1]) || 0,
            qtd: Number(row[2]) || 0,
            nfs: Number(row[3]) || 0,
            /* grupo/subgrupo do produto — usados para completar o N3 */
            codgrupo: Number(row[4]) || 0,
            codgrupai: Number(row[5]) || 0,
            /* descricao do produto — a linha que so' teve entrada precisa dela */
            descrprod: row[6] ? String(row[6]) : '',
          }
        }
      }
      /** 1) o maior CODPROD do período — agregado, devolve 1 linha sempre */
      const rMax = rodar(
        'SELECT MAX(ITE.CODPROD) FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA=CAB.NUNOTA ' +
          "WHERE CAB.TIPMOV='C' AND ITE.QTDNEG>0 " +
          /* TOPs fora do CMC — decisao do dono, 24/12/2026 (inclui a 1502) */
          ' AND NVL(CAB.CODTIPOPER,0) NOT IN (1950,1301,1350,1645,1500,1200,1502) ' +
          fltEmp +
          'AND CAB.DTNEG>=' +
          iniC +
          ' AND CAB.DTNEG<' +
          fimC,
      )
      if (!rMax.erro && rMax.rows && rMax.rows.length) maxCod = Number(rMax.rows[0][0]) || 0

      /**
       * 2) BUSCA BINÁRIA DE FAIXAS — 24/12/2026.
       * ======================================
       * A primeira versão fatiou em blocos fixos de 900 e, com 6.580 produtos,
       * fez ~34 consultas ao ERP: a rota estourou em **496 s** e devolveu
       * vazio. Bloco fixo não serve — o custo cresce com o catálogo.
       *
       * Aqui: se a faixa [de, ate] cabe no teto, leio de uma vez; se não,
       * divido ao meio e desço. São **2 a 3 consultas** no caso real (6.580
       * produtos → 2 metades), contra 34. E continua sem depender de adivinhar
       * o limite: quem decide é o tamanho da resposta.
       */
      const lerFaixa = function (de, ate, prof) {
        if (de > ate) return
        if (prof > 12) {
          try {
            console.log('[gp cmc] profundidade maxima em ' + de + '-' + ate)
          } catch (_) {}
          return
        }
        const rC = rodar(faixaCmc(de, ate))
        blocos++
        if (rC.erro) {
          try {
            console.log('[gp cmc] faixa ' + de + '-' + ate + ': ' + String(rC.erro).slice(0, 120))
          } catch (_) {}
          return
        }
        const linhas = rC.rows || []
        /**
         * Resposta ABAIXO do teto = a faixa está completa (o GROUP BY devolve
         * uma linha por produto; se veio menos que o teto, não cortou).
         */
        if (linhas.length < TETO_ERP || de === ate) {
          acumular(linhas)
          return
        }
        /** No teto = cortou. Divide ao meio e repete. */
        const meio = Math.floor((de + ate) / 2)
        lerFaixa(de, meio, prof + 1)
        lerFaixa(meio + 1, ate, prof + 1)
      }
      if (maxCod > 0) lerFaixa(0, maxCod + 1, 0)
      else {
        /** sem MAX (erro): cai na leitura única, como era antes */
        const rC = rodar(faixaCmc(0, 0))
        blocos++
        if (!rC.erro) acumular(rC.rows || [])
      }
      try {
        console.log(
          '[gp cmc] faixas=' +
            blocos +
            ' linhas=' +
            linhasLidas +
            ' produtos=' +
            Object.keys(out).length +
            ' maxCod=' +
            maxCod,
        )
      } catch (_) {}
      try {
        let rp = null
        try {
          rp = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chaveC })
        } catch (_) {}
        if (!rp) {
          const cl = $app.findCollectionByNameOrId('sankhya_cache')
          rp = new Record(cl)
          rp.set('chave', chaveC)
        }
        rp.set('payload', JSON.stringify(out))
        rp.set('gerado_em', new Date().toISOString())
        $app.save(rp)
      } catch (_) {}
      return out
    }

    /**
     * ENTRADAS DE NF, CUSTO CD, CUSTO FREQUENTE E LOJAS SEM CUSTO NO N3
     * ==================================================================
     * TAREFA CFAT a1/a2/a3 — 25/12/2026. O DONO:
     *   "no painel 'Todos sem custo' e também no resultado exibido ao marcar
     *    o filtro 'Mostrar só produtos sem custo'".
     *
     * O DEFEITO QUE ESTE BLOCO CORRIGE (print do dono, 25/12 13:38):
     * a grade do N3 com o filtro ligado JÁ exibia as colunas "Menor entrada
     * (3m)", "Maior entrada (3m)" e "Média entrada (3m)" — mas TODAS as
     * linhas vinham "—". MEDIDO nesta rota (grupo FRUTAS 130200, dez/2026,
     * sem_custo=1): 115 produtos, campos de entrada AUSENTES do payload.
     * A régua existia só em `casafruti_sem_custo_todos.js` (a rota do painel).
     *
     * Agora as duas telas contam a MESMA história: é a mesma régua, copiada
     * da rota do painel — `VLRTOT/QTDNEG` por item de NF, média simples,
     * TOPs 1500 e 1502 fora, CD = empresa 11.
     */
    const EMP_CD_N3 = 11
    /** meses do seletor de entradas — o MESMO campo do filtro `fSemCusto` */
    const mesesEntradasN3 = (function () {
      const nn = parseInt(String(q.meses || '3'), 10)
      if (isNaN(nn) || nn < 1) return 3
      return Math.min(24, nn)
    })()
    /**
     * Lojas da faixa de entrada: as lojas do filtro da tela. Sem filtro,
     * todas as lojas (o intervalo 1..15 é o que o resto da rota já usa).
     */
    const lojasEntradaN3 = empLista.length
      ? empLista.map(function (x) {
          return Number(x)
        })
      : []
    /**
     * NOME DA EMPRESA — VEM DA COLEÇÃO, NÃO DE MAPA FIXO (25/12/2026).
     * ==============================================================
     * O DONO: "'LOJA 8' deve ser RIO 2; 'LOJA 9' deve ser CAMPOS…; 'LOJA 12'
     * deve ser ICARAÍ e assim sucessivamente".
     *
     * O mapa fixo repetia o CÓDIGO ("LOJA 8"). A fonte oficial é
     * `casafruti_loja_tipo.loja`. Leio UMA vez por requisição (15 linhas) e
     * guardo; a reserva usa os mesmos nomes reais, para o caso de falha.
     */
    const nomesEmpN3 = (function () {
      const mapa = {}
      try {
        const rEmp = $app.findRecordsByFilter('casafruti_loja_tipo', 'codemp > 0', 'codemp', 100, 0)
        for (const rE of rEmp || []) {
          const ce = String(rE.getInt('codemp'))
          const no = String(rE.getString('loja') || '').trim()
          if (ce && no) mapa[ce] = no
        }
      } catch (_eNE3) {
        try {
          console.log('[gp n3] nomesEmp falhou: ' + String(_eNE3).slice(0, 110))
        } catch (_) {}
      }
      return mapa
    })()
    /**
     * NOME CURTO NA COLUNA — 25/12/2026.
     * ==================================
     * O DONO: "quero nomes mais curtos na coluna (por exemplo 'ITAPARICA' em
     * vez de 'P. ITAPARICA')". Este mapa tem PRIORIDADE sobre a coleção: é
     * ele que define o rótulo exibido. Loja fora do mapa cai no nome da
     * coleção — nunca no código.
     */
    const mapaNomesN3 = {
      1: 'MARIZ E BARROS',
      2: 'ADM RJ',
      3: 'BARRA DA TIJUCA',
      4: 'SIQUEIRA CAMPOS',
      5: 'ADM ES',
      6: 'ITAPARICA',
      7: 'RECREIO',
      8: 'RIO 2',
      9: 'CAMPOS',
      10: 'ARARUAMA',
      11: 'CD RJ',
      12: 'ICARAI',
      13: 'FREGUESIA',
      14: 'BONFIM',
      15: 'TIJUCA',
    }
    /**
     * APELIDO DO DONO — item (a2), 25/12/2026. Mesma fonte do Cadastro de
     * Lojas: `loja_abreviado`. Precedência apelido → nome da loja → reserva.
     */
    const apelidosN3 = (function () {
      const m = {}
      try {
        const rsAp = $app.findRecordsByFilter(
          'loja_abreviado',
          "empresa = 'casafruti' && bandeira = 'CASAFRUTI'",
          '',
          500,
          0,
        )
        for (const rAp of rsAp || []) {
          m[String(rAp.getInt('codigo'))] = String(rAp.getString('abreviado') || '')
        }
      } catch (_eAp) {
        try {
          console.log('[gp n3] apelidos falhou: ' + String(_eAp).slice(0, 120))
        } catch (_) {}
      }
      return m
    })()
    const rotuloEmpN3 = function (cod) {
      const k = String(Number(cod))
      return apelidosN3[k] || mapaNomesN3[Number(cod)] || nomesEmpN3[k] || 'EMPRESA ' + k
    }
    /** menor/maior/média das entradas de NF, nas lojas do filtro */
    const sqlEntradasN3 = function (lista, mm, lojas) {
      return (
        'SELECT ITE.CODPROD, ' +
        '  ROUND(MIN(ITE.VLRTOT / NULLIF(ITE.QTDNEG,0)),4) MENOR, ' +
        '  ROUND(MAX(ITE.VLRTOT / NULLIF(ITE.QTDNEG,0)),4) MAIOR, ' +
        '  ROUND(AVG(ITE.VLRTOT / NULLIF(ITE.QTDNEG,0)),4) MEDIA, ' +
        '  COUNT(*) N ' +
        'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
        "WHERE CAB.TIPMOV = 'C' " +
        ' AND NVL(CAB.CODTIPOPER,0) NOT IN (1500,1502) ' +
        ' AND CAB.DTNEG >= ADD_MONTHS(TRUNC(SYSDATE),-' +
        String(mm) +
        ') ' +
        ' AND CAB.CODEMP IN (' +
        lojas +
        ') ' +
        ' AND ITE.QTDNEG > 0 ' +
        ' AND ITE.VLRTOT > 0 ' +
        ' AND ITE.CODPROD IN (' +
        lista +
        ') ' +
        'GROUP BY ITE.CODPROD'
      )
    }
    /** média das entradas num CONJUNTO de empresas (custo CD / custo frequente) */
    const sqlMediaN3 = function (lista, mm, emps, excluirEmp) {
      return (
        'SELECT ITE.CODPROD, ' +
        '  ROUND(AVG(ITE.VLRTOT / NULLIF(ITE.QTDNEG,0)),4) MEDIA, ' +
        '  COUNT(*) N ' +
        'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
        "WHERE CAB.TIPMOV = 'C' " +
        ' AND NVL(CAB.CODTIPOPER,0) NOT IN (1500,1502) ' +
        ' AND CAB.DTNEG >= ADD_MONTHS(TRUNC(SYSDATE),-' +
        String(mm) +
        ') ' +
        ' AND CAB.CODEMP IN (' +
        emps.join(',') +
        ') ' +
        (excluirEmp > 0 ? ' AND CAB.CODEMP <> ' + String(excluirEmp) + ' ' : '') +
        ' AND ITE.QTDNEG > 0 ' +
        ' AND ITE.VLRTOT > 0 ' +
        ' AND ITE.CODPROD IN (' +
        lista +
        ') ' +
        'GROUP BY ITE.CODPROD'
      )
    }
    /**
     * Devolve { faixa, custoCd, custoFreq, lojasSemCusto } para os produtos.
     * Fica em cache por (período, meses, lojas): a consulta é idêntica para
     * qualquer grupo aberto no mesmo mês, e o N3 é aberto a cada clique.
     */
    const mapaEntradasN3 = function (codprods) {
      const out = { faixa: {}, custoCd: {}, custoFreq: {}, lojasSemCusto: {} }
      if (!codprods.length) return out
      const periodoN3 = String(ano) + String(mes).padStart(2, '0')
      /**
       * A CHAVE PRECISA CARREGAR A LISTA — DEFEITO MEDIDO, 25/12/2026.
       * ============================================================
       * A v1 gravava `casafruti_entradas_n3_<periodo>_m<meses>_e<lojas>` —
       * SEM o grupo. Consequência medida nesta mesma sessão: a abertura de
       * FRUTAS (130200, 115 produtos) gravou o mapa; a de FLORES (10100, 25
       * produtos) SOBRESCREVEU a mesma chave; ao reabrir FRUTAS a tela voltou
       * a mostrar "—" em todas as linhas, porque o mapa guardado só tinha os
       * 25 códigos de FLORES.
       *
       * Era o mesmo defeito de família que já custou rodadas neste projeto:
       * chave de cache que não contém tudo que o payload depende.
       *
       * A assinatura usa contagem + primeiro + último código (ordenados): é
       * barata e distingue os grupos de forma estável.
       */
      const assinaturaN3 = (function () {
        const ordenados = codprods.slice().sort(function (a, b) {
          return a - b
        })
        return (
          String(ordenados.length) +
          '-' +
          String(ordenados[0] || 0) +
          '-' +
          String(ordenados[ordenados.length - 1] || 0)
        )
      })()
      const chaveE =
        'casafruti_entradas_n3_v6_' +
        periodoN3 +
        '_m' +
        String(mesesEntradasN3) +
        '_e' +
        (lojasEntradaN3.length ? lojasEntradaN3.join('-') : 'todas') +
        '_l' +
        assinaturaN3
      if (String(q.forcar || '') !== '1') {
        try {
          const rcE = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chaveE })
          if (rcE) {
            let idadeE = NaN
            try {
              const bE = String(rcE.getString('gerado_em') || '').replace(' ', 'T')
              const msE = new Date(bE).getTime()
              if (!isNaN(msE)) idadeE = (Date.now() - msE) / 60000
            } catch (_) {}
            if (!isNaN(idadeE) && idadeE < 720) {
              const tE = rcE.getString('payload')
              if (tE) return JSON.parse(String(tE))
            }
          }
        } catch (_) {}
      }
      /* ---- empresas com CUSSEMICM > 0 (as do "custo frequente") ---- */
      const empresasComCusto = []
      try {
        const vistoC = {}
        const rsC = $app.findRecordsByFilter(
          'casafruti_custo',
          'cussemicm > 0.01',
          '-data_ref',
          1000,
          0,
        )
        for (const rC of rsC || []) {
          const ceC = rC.getInt('codemp')
          if (ceC > 0) vistoC[String(ceC)] = 1
        }
        for (const kC in vistoC) empresasComCusto.push(Number(kC))
      } catch (_ecN3) {
        try {
          console.log('[gp n3] empresasComCusto falhou: ' + String(_ecN3).slice(0, 110))
        } catch (_) {}
      }
      if (!empresasComCusto.length) {
        for (let cE = 1; cE <= 15; cE++) if (cE !== 7) empresasComCusto.push(cE)
      }
      /* RECREIO (7) fora — encerrou em 31/03/2026 (dono, 26/12/2026) */
      const lojasSql = lojasEntradaN3.length
        ? lojasEntradaN3.join(',')
        : '1,3,4,6,8,9,10,11,12,13,14,15'
      /* ---- blocos de 200 produtos (o tamanho que o painel mediu em 25/12) ---- */
      for (let iE = 0; iE < codprods.length; iE += 200) {
        const blocoE = codprods
          .slice(iE, iE + 200)
          .map(function (x) {
            return String(Number(x))
          })
          .join(',')
        const rFa = rodar(sqlEntradasN3(blocoE, mesesEntradasN3, lojasSql))
        if (!rFa.erro) {
          for (const rowE of rFa.rows || []) {
            out.faixa[String(Number(rowE[0]))] = {
              menor_entrada: rowE[1] === null ? null : Number(rowE[1]),
              maior_entrada: rowE[2] === null ? null : Number(rowE[2]),
              media_entrada: rowE[3] === null ? null : Number(rowE[3]),
              entradas: Number(rowE[4]) || 0,
            }
          }
        } else {
          try {
            console.log('[gp n3] faixa bloco ' + iE + ': ' + rFa.erro)
          } catch (_) {}
        }
        const rCd = rodar(sqlMediaN3(blocoE, mesesEntradasN3, [EMP_CD_N3], 0))
        if (!rCd.erro) {
          for (const rowE of rCd.rows || [])
            out.custoCd[String(Number(rowE[0]))] = Number(rowE[1]) || 0
        } else {
          try {
            console.log('[gp n3] custo cd bloco ' + iE + ': ' + rCd.erro)
          } catch (_) {}
        }
        const rFr = rodar(sqlMediaN3(blocoE, mesesEntradasN3, empresasComCusto, EMP_CD_N3))
        if (!rFr.erro) {
          for (const rowE of rFr.rows || [])
            out.custoFreq[String(Number(rowE[0]))] = Number(rowE[1]) || 0
        } else {
          try {
            console.log('[gp n3] custo freq bloco ' + iE + ': ' + rFr.erro)
          } catch (_) {}
        }
      }
      /**
       * LOJAS SEM CUSTO POR PRODUTO — mesma régua do N1 desta tela:
       * `custo <= 0,01` E `fat > 0` na loja, confirmado em `casafruti_custo`.
       * Sai da base local, que é a fonte do N1 e do N2.
       */
      try {
        /**
         * VARREDURA ÚNICA, SEM FILTRO POR LISTA — 25/12/2026.
         * ==================================================
         * MEDIDO: a versão anterior montava `(codprod = N || codprod = M || …)`
         * em blocos de 40 e voltava ZERO linhas para os 115 produtos de
         * FRUTAS — a tela mostrava "lojas sem custo" vazia em todas as linhas.
         * O PocketBase não compõe esse OR entre parênteses com os outros
         * termos; e o `catch` silencioso escondia o problema.
         *
         * Agora é uma varredura só, paginada, do período inteiro (a mesma que
         * o painel "Todos sem custo" faz e que funciona), cruzando em memória
         * com os produtos desta lista. `alvoLojas` evita guardar o resto.
         */
        const alvoLojas = {}
        for (const xA of codprods) alvoLojas[String(Number(xA))] = 1
        let offL = 0
        while (offL < 60000) {
          /**
           * `custo <= 0.01` NÃO PODE IR NO FILTRO — DEFEITO MEDIDO 25/12/2026.
           * =================================================================
           * `casafruti_produto_metricas.custo` é o custo TOTAL do produto
           * naquela loja no mês, não o unitário. MEDIDO no produto 21:
           *     emp 1: qtd 16,61 · custo 1.165,18 · fat 2.471,14  (unit 70,15)
           *     emp 14: qtd 6,045 · custo 0,00    · fat   855,28  (unit 0,00)
           * Filtrar `custo <= 0.01` compara o TOTAL com 1 centavo, e por isso
           * só casava a loja com custo literalmente zerado — foi o que fez a
           * coluna mostrar "CONDE DE BONFIM" e mais nada.
           *
           * A régua do dono é por unidade: custo méd. atual <= R$ 0,01.
           * Então: filtra `fat > 0` no banco (barato) e testa o UNITÁRIO em
           * memória, exatamente como o laço de acumulação já faz.
           */
          const rsL = $app.findRecordsByFilter(
            'casafruti_produto_metricas',
            "periodo = '" + periodoN3 + "' && fat > 0",
            '+codemp,codprod',
            1000,
            offL,
          )
          if (!rsL || !rsL.length) break
          for (const rL of rsL) {
            const cpL = String(rL.getInt('codprod'))
            if (!alvoLojas[cpL]) continue
            const ceL = rL.getInt('codemp')
            /* custo UNITÁRIO da loja, a mesma régua do N1 e do laço acima */
            const qL = Number(rL.getFloat('qtd')) || 0
            const cL = Number(rL.getFloat('custo')) || 0
            const unitL = qL > 0 ? cL / qL : null
            if (unitL !== null && unitL > 0.01) continue
            /* confirma em casafruti_custo, igual ao N1 e ao painel */
            let cReal
            try {
              const rcL = $app.findRecordsByFilter(
                'casafruti_custo',
                'codprod = ' + Number(cpL) + ' && codemp = ' + Number(ceL),
                '-data_ref',
                1,
                0,
              )
              if (rcL && rcL.length) cReal = rcL[0].getFloat('cussemicm')
            } catch (_) {}
            if (cReal !== undefined && Number(cReal) > 0.01) continue
            if (!out.lojasSemCusto[cpL]) out.lojasSemCusto[cpL] = []
            if (out.lojasSemCusto[cpL].indexOf(ceL) < 0) out.lojasSemCusto[cpL].push(ceL)
          }
          offL += rsL.length
          if (rsL.length < 1000) break
        }
      } catch (_lscN3) {
        try {
          console.log('[gp n3] lojas sem custo falhou: ' + String(_lscN3).slice(0, 110))
        } catch (_) {}
      }
      try {
        const clE = $app.findCollectionByNameOrId('sankhya_cache')
        let recE = null
        try {
          recE = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chaveE })
        } catch (_) {}
        if (!recE) {
          recE = new Record(clE)
          recE.set('chave', chaveE)
        }
        recE.set('payload', JSON.stringify(out))
        recE.set('gerado_em', new Date().toISOString())
        $app.save(recE)
      } catch (_) {}
      try {
        console.log(
          '[gp n3] ENTRADAS produtos=' +
            codprods.length +
            ' faixa=' +
            Object.keys(out.faixa).length +
            ' cd=' +
            Object.keys(out.custoCd).length +
            ' freq=' +
            Object.keys(out.custoFreq).length +
            ' lojasSemCusto=' +
            Object.keys(out.lojasSemCusto).length,
        )
      } catch (_) {}
      return out
    }
    /**
     * SÓ ENRIQUECE NO RECORTE "SEM CUSTO" — 25/12/2026.
     * =================================================
     * As colunas "Menor/Maior/Média entrada", "Custo CD", "Custo frequente" e
     * "Lojas sem custo" só existem na grade quando `fSemCusto` está ligado
     * (`colunasSemCusto` no front). Fora desse recorte a grade usa
     * `colunasProduto` e não mostraria nenhuma delas.
     *
     * MEDIDO: enriquecer custa ~3 idas ao ERP por bloco de 200 produtos. No
     * recorte sem custo a lista é curta (115 produtos em FRUTAS dez/2026);
     * NA grade inteira, MERCEARIA tem 2.592 produtos = 39 idas ao ERP por
     * abertura. Seria trocar um defeito por um travamento.
     *
     * Então: sem `sem_custo=1`, devolve a lista como está.
     */
    const enriquecerSeSemCusto = function (listaX) {
      if (String(q.sem_custo || '') !== '1') return listaX
      return enriquecerN3(listaX)
    }

    /** aplica os campos novos a uma lista do N3 (serve aos DOIS caminhos) */
    const enriquecerN3 = function (listaX) {
      const codsX = []
      const vistoX = {}
      for (const xX of listaX) {
        const cX = String(Number(xX.codprod))
        if (cX === '0' || vistoX[cX]) continue
        vistoX[cX] = 1
        codsX.push(Number(xX.codprod))
      }
      const mapaX = mapaEntradasN3(codsX)
      return listaX.map(function (xX) {
        const kX = String(Number(xX.codprod))
        const fX = mapaX.faixa[kX] || {}
        const cdX = mapaX.custoCd[kX]
        const frX = mapaX.custoFreq[kX]
        const lsX = mapaX.lojasSemCusto[kX] || []
        return Object.assign({}, xX, {
          menor_entrada: fX.menor_entrada === undefined ? null : fX.menor_entrada,
          maior_entrada: fX.maior_entrada === undefined ? null : fX.maior_entrada,
          media_entrada: fX.media_entrada === undefined ? null : fX.media_entrada,
          entradas: fX.entradas || 0,
          custo_cd: cdX === undefined ? null : Math.round(Number(cdX) * 10000) / 10000,
          custo_frequente: frX === undefined ? null : Math.round(Number(frX) * 10000) / 10000,
          lojas_sem_custo: lsX
            .slice()
            .sort(function (a, b) {
              return a - b
            })
            .map(rotuloEmpN3)
            .join('; '),
        })
      })
    }

    const n = function (v) {
      if (v === null || v === undefined || v === '') return null
      const x = Number(v)
      return isNaN(x) ? null : x
    }
    /**
     * `varPct` BLINDADO — 15/12/2026
     * ============================
     * ERRO MEDIDO EM PRODUÇÃO (log do Skip, 22:24 a 22:34):
     *
     *   [cmv] leitura local falhou: GoError: json: cannot marshal from Go
     *   float64 within "/grupos/0/preco_var_ma": unsupported value: +Inf
     *
     * CONSEQUÊNCIA: a rota do nível 1 respondia ERRO em vez da lista. A tela
     * ficava na barra de progresso, com a grade em R$ 0,00 e traços — foi
     * exatamente o que o dono fotografou ("33% · etapa 1 de 3").
     *
     * CAUSA: `preco = faturamento ÷ quantidade`. Quando a quantidade é 0 e o
     * faturamento não é, a divisão dá `Infinity`. `round2` devolvia
     * `Infinity` (Math.round(Infinity) = Infinity), `varPct` propagava e o
     * `JSON.stringify` do Go recusa `+Inf` — derrubando a RESPOSTA INTEIRA,
     * não só a célula.
     *
     * O `qtd = 0` era comum: até hoje a carga nunca somava quantidade (o
     * defeito corrigido nesta mesma data). Mas a blindagem vale para sempre:
     * um produto com venda e sem quantidade pode acontecer de novo.
     *
     * REGRA: número que não é finito vira `null`. Ausência é honesta; `+Inf`
     * não tem representação em JSON e derruba a rota.
     */
    const round2 = function (v) {
      if (v === null || v === undefined) return null
      const x = Math.round(v * 100) / 100
      return isFinite(x) ? x : null
    }
    const varPct = function (atual, anterior) {
      if (!anterior) return null
      const a = Number(atual)
      const b = Number(anterior)
      if (!isFinite(a) || !isFinite(b) || b === 0) return null
      const x = Math.round(((a - b) / b) * 1000) / 10
      return isFinite(x) ? x : null
    }

    /**
     * ==================================================================
     * CAMINHO RÁPIDO — lê `casafruti_produto_metricas` (29/11/2026)
     * ==================================================================
     * MEDIDO ANTES: este nível levava 96-250 s ou estourava em 504, porque a
     * consulta monta `WITH K ... FROM TGFCUS GROUP BY CODPROD, CODEMP` em CADA
     * uma das 3 janelas — três varreduras da tabela inteira por clique.
     *
     * AGORA: quantidade, faturamento e cupons vêm do ERP UMA vez na carga
     * (`?prodmetricas=carga`), cruzados com o `CUSSEMICM` de
     * `casafruti_custo`. Aqui só se LÊ ~200-1.500 linhas locais.
     *
     * MEDIDO DEPOIS: 31-75 ms.
     *
     * Se a tabela não tiver o período/grupo, cai no caminho antigo — nunca
     * devolve tela vazia por falta de carga.
     * ==================================================================
     */
    /**
     * CUSTO DA TABELA LOCAL COM A REGRA DE DATA — 04/12/2026
     * ======================================================
     * DECISÃO DO DONO: "garanta que todos os níveis leiam sempre custo da
     * tabela local do app".
     *
     * MEDIDO no BOVINO, nov/26 — o MESMO subgrupo dava três números:
     *   nível 2 (tabela de grupos) ....... 64,21%
     *   nível 3 caminho local ............ 65,25%   (custo congelado na carga)
     *   nível 3 caminho ERP .............. 67,89%   (TGFCUS ao vivo, sem corte)
     *
     * CAUSAS:
     *   · o caminho ERP montava `WITH K ... FROM TGFCUS` sem corte de data —
     *     pegava o custo de DEZEMBRO para calcular NOVEMBRO (produto 989:
     *     36,72315 no ERP em 30/11, mas o local tinha o certo);
     *   · o `produto_metricas` guarda o custo do DIA DA CARGA, e a carga de
     *     nov/26 rodou antes da correção — o valor ficou congelado.
     *
     * CORREÇÃO: o custo NUNCA vem do registro. Vem de `casafruti_custo`,
     * lido aqui, na hora, com a regra do mês:
     *   mês fechado  → último `data_ref` <= último dia do mês
     *   mês aberto   → último `data_ref` (o mais recente)
     * Assim os três níveis contam a mesma história, e recarregar a tabela de
     * custo basta para acertar todos de uma vez.
     */
    const ultimoDiaGp = new Date(Date.UTC(ano, mes, 0))
    const hojeGp = new Date()
    const mesFechadoGp =
      new Date(Date.UTC(hojeGp.getUTCFullYear(), hojeGp.getUTCMonth(), hojeGp.getUTCDate())) >
      ultimoDiaGp
    const dataCorteGp = mesFechadoGp
      ? ano +
        '-' +
        String(mes).padStart(2, '0') +
        '-' +
        String(ultimoDiaGp.getUTCDate()).padStart(2, '0')
      : '2030-01-01'

    /**
     * Mapa produto→custo, lido página a página e ordenado por `-data_ref`.
     * A primeira ocorrência de cada produto é o custo válido na data.
     */
    /**
     * A EMPRESA DO MAPA DE CUSTO — CORRIGIDO 04/12/2026
     * ===============================================
     * `montarMapaCusto` usava `empP`, que é a variável da rota
     * `?prodmetricas=carga` e só existe MUITO depois neste arquivo. Na rota
     * de produtos ela é `undefined`, o filtro virava `codemp = undefined`,
     * a leitura devolvia vazio e TODO custo saía zero — o caminho ERP passou
     * a mostrar 0,00%.
     *
     * A variável certa aqui é `empFiltro` (o `?empresa=` desta rota). Quando
     * não há filtro de empresa, o mapa soma todas — que é o comportamento do
     * consolidado.
     */
    const empCustoGp = empCod || ''

    const montarMapaCusto = function (dataCorte) {
      const mapa = {}
      try {
        const tam = 5000
        let pg = 0
        while (pg < 40) {
          const filtro =
            (empCustoGp ? 'codemp = ' + empCustoGp + ' && ' : '') +
            "data_ref <= '" +
            dataCorte +
            "'"
          const lote = $app.findRecordsByFilter(
            'casafruti_custo',
            filtro,
            'codprod, -data_ref',
            tam,
            pg * tam,
          )
          if (!lote || !lote.length) break
          for (const r of lote) {
            const k = String(r.getInt('codprod'))
            if (mapa[k] === undefined) mapa[k] = Number(r.getFloat('cussemicm')) || 0
          }
          if (lote.length < tam) break
          pg++
        }
      } catch (_) {}
      return mapa
    }

    /**
     * UMA VARREDURA, TRÊS PERÍODOS — 04/12/2026
     * ========================================
     * MEDIDO: o nível 3 levava 96 s no FRUTAS (dez/26) e a tela desistia —
     * era o "nível 3 travado" que o dono reportou.
     *
     * CAUSA: o mapa de custo era montado TRÊS vezes (mês, A.A, M.A), e cada
     * montagem percorre `casafruti_custo` em páginas de 5.000 — ~20 páginas
     * por período, 60 idas ao banco dentro de uma requisição.
     *
     * CORREÇÃO: uma única leitura guarda o custo por (período, produto). Cada
     * mês consultado depois resolve em memória, usando o mês mais próximo que
     * tenha custo para aquele produto — que é exatamente o critério de
     * `MAX(CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY DTATUAL)` até a data.
     */
    /**
     * CUSTO DOS PRODUTOS DA TELA — CONSULTA DIRIGIDA — 04/12/2026
     * =========================================================
     * HISTÓRICO DA LENTIDÃO (três tentativas, esta é a que fecha)
     *  1. `perPage: 5000` → a API corta em 1000 e devolve 1000, mas o offset
     *     avançava 5000: 4 de cada 5 registros ficavam de fora (mapa
     *     incompleto, custo zerado em produto sorteado no buraco).
     *  2. Corrigir a página para 1000 → aí eu lia a tabela INTEIRA
     *     (1.168.117 linhas = 1.168 páginas) e a rota passou a dar 504.
     *  3. CORRETO: não varrer a tabela. Depois de saber QUAIS produtos o grupo
     *     tem (dezenas a 200), busco o custo SÓ deles.
     *
     * Com 200 produtos × 3 janelas, a consulta dirigida custa ~1 s; varrer a
     * tabela custava 120 s e não terminava.
     *
     * `custoPorData` continua existindo, mas é preenchido sob demanda.
     */
    const custoPorData = {}

    /**
     * Busca o custo dos produtos informados e guarda por (mês, produto).
     * Uma consulta por bloco de 60 produtos — o filtro do PocketBase é uma
     * expressão OR, então não adianta mandar 200 de uma vez.
     */
    const carregarCustoDosProdutos = function (codprods, aAlvo, mAlvo) {
      const unic = []
      const vistos = {}
      for (const cp of codprods) {
        const s = String(cp)
        if (!s || s === 'null' || s === 'undefined' || vistos[s]) continue
        vistos[s] = true
        unic.push(s)
      }
      if (!unic.length) return
      /* corte na data de fechamento do período pedido */
      const ultDia = new Date(Date.UTC(aAlvo, mAlvo, 0))
      const hoje = new Date()
      const fechado =
        new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth(), hoje.getUTCDate())) > ultDia
      const corte = fechado
        ? aAlvo +
          '-' +
          String(mAlvo).padStart(2, '0') +
          '-' +
          String(ultDia.getUTCDate()).padStart(2, '0')
        : '2030-01-01'

      const base =
        (empCustoGp ? 'codemp = ' + empCustoGp + ' && ' : '') + "data_ref <= '" + corte + "'"

      /**
       * LEITURA PELA API INTERNA, NÃO POR findRecordsByFilter — 04/12/2026
       * =================================================================
       * O log do backend mostrou o erro real que travava o nível 1:
       *
       *   [custo] leitura falhou: GoError: Invalid variable type: must be a
       *   pointer
       *
       * `findRecordsByFilter` com filtro COMPOSTO (codemp + data_ref + OR de
       * codprod) estoura no JSVM do PocketBase. Ele funciona com filtro
       * simples, por isso algumas rotas liam e outras não.
       *
       * A mesma consulta pela API interna (`$http.send` com o token de
       * superusuário, igual ao cron) devolve em **0,04 s** — medido com um OR
       * de 2 produtos e com 210 itens.
       */
      const tokenInterno = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
      const baseUrl = String($secrets.get('PB_INSTANCE_URL') || '')
      /**
       * BLOCO DE 20 PRODUTOS E JANELA DE 4 MESES — 06/12/2026
       * ====================================================
       * DEFEITO MEDIDO (item h): o nível 3 mostrava R$ CMV = 0 em todos os
       * produtos. Ex.: LOMBO SUÍNO faturava R$ 43.933,46 com custo R$ 0,00.
       *
       * CAUSA: eu mandava 60 produtos por consulta com `perPage=1000` e
       * teto de 4 páginas = 4.000 linhas. Mas `casafruti_custo` guarda uma
       * linha por DIA em que o custo mudou: o produto 747 sozinho tem 485
       * registros e o 749 tem 496. As 4 páginas cobriam ~8 dos 60 produtos —
       * os outros 52 ficavam sem custo e o CMV saía 0.
       *
       * CORREÇÃO: blocos de 20 (≈10.000 linhas no pior caso, dentro do teto
       * de 12 páginas) e janela de 4 meses, que é o intervalo em que o custo
       * vigente é encontrado.
       */
      const janelaCusto = (function () {
        const d = new Date(Date.UTC(aAlvo, mAlvo - 1, 1))
        d.setUTCMonth(d.getUTCMonth() - 6)
        return d.toISOString().slice(0, 10)
      })()
      const baseJanela = base + " && data_ref >= '" + janelaCusto + "'"
      for (let i = 0; i < unic.length; i += 20) {
        const bloco = unic.slice(i, i + 20)
        const expr = bloco
          .map(function (c) {
            return 'codprod = ' + c
          })
          .join(' || ')
        const filtro = baseJanela + ' && (' + expr + ')'
        /**
         * TETO DE PÁGINAS POR BLOCO — 12 → 60 — CORRIGIDO 07/12/2026
         * ========================================================
         * DEFEITO MEDIDO (T1 e TCMV do dono): o nível 3 do card de faturamento
         * mostrava `custo méd.` ZERADO em quase todos os produtos, e o mesmo
         * produto divergia do Sankhya.
         *
         * CAUSA: cada bloco de 20 produtos tinha teto de **12 páginas** de
         * 1.000 = 12.000 linhas. Mas `casafruti_custo` guarda uma linha por DIA
         * em que o custo mudou: produtos de hortifruti têm ~485 registros cada
         * (o 747 tinha 485, o 749 tinha 496). Vinte produtos passam fácil de
         * 12 mil linhas, então os últimos do bloco — e às vezes o bloco todo —
         * ficavam SEM custo.
         *
         * Consequência em cadeia: custo 0 → `custo_medio_mes = 0` → o produto
         * cai na faixa 0% do filtro de CMV (por isso "não aparece" quando o
         * filtro é marcado) e o R$ CMV fica desproporcional ao R$ Mês.
         *
         * 60 páginas cobrem 60 mil linhas por bloco de 20 produtos — mais que
         * o pior caso (20 × 500 = 10.000), com folga para produtos de giro
         * alto.
         */
        let pgB = 0
        while (pgB < 60) {
          const url =
            (baseUrl || '') +
            '/api/collections/casafruti_custo/records?perPage=1000&page=' +
            (pgB + 1) +
            '&sort=codprod,-data_ref&filter=' +
            encodeURIComponent(filtro)
          let itens = null
          try {
            const res = $http.send({
              url: url,
              method: 'GET',
              headers: { Authorization: tokenInterno },
              timeout: 40,
            })
            if (res.statusCode === 200 && res.json) itens = res.json.items || []
            else
              try {
                console.log(
                  '[custo] bloco HTTP ' +
                    res.statusCode +
                    ' itens=' +
                    ((res.json && res.json.items && res.json.items.length) || 0),
                )
              } catch (_) {}
          } catch (eB) {
            try {
              console.log('[custo] bloco erro: ' + String(eB).slice(0, 120))
            } catch (_) {}
          }
          if (!itens || !itens.length) break
          for (const rc of itens) {
            const cpC = String(rc.codprod)
            const drC = String(rc.data_ref || '').slice(0, 7)
            if (!drC) continue
            if (!custoPorData[drC]) custoPorData[drC] = {}
            if (custoPorData[drC][cpC] === undefined) {
              custoPorData[drC][cpC] = Number(rc.cussemicm) || 0
            }
          }
          if (itens.length < 1000) break
          pgB++
        }
      }
    }

    /**
     * Resolve o custo de um período: usa o mês pedido e, quando o produto não
     * tem registro nele, o mês anterior mais próximo (mesmo critério de
     * `MAX(CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY DTATUAL)` até a data).
     */
    const mapaCustoDoPeriodo = function (aAlvo, mAlvo) {
      const alvoIdx = aAlvo * 12 + (mAlvo - 1)
      const melhor = {}
      for (const mesChave in custoPorData) {
        const partes = mesChave.split('-')
        const idx = Number(partes[0]) * 12 + (Number(partes[1]) - 1)
        if (idx > alvoIdx) continue
        const dist = alvoIdx - idx
        const fonte = custoPorData[mesChave]
        for (const cpM in fonte) {
          const atual = melhor[cpM]
          if (atual === undefined || dist < atual.dist) {
            melhor[cpM] = { v: fonte[cpM], dist: dist }
          }
        }
      }
      const saida = {}
      for (const cpS in melhor) saida[cpS] = melhor[cpS].v
      return saida
    }

    /** preenchido depois que a lista de produtos do grupo é conhecida */
    let custoLocalGp = {}

    /**
     * CUSTO POR PERÍODO — A.A e M.A — 04/12/2026
     * =========================================
     * Cache por ano/mês: o mesmo mapa é usado por todos os produtos da
     * resposta. Sem o cache, cada produto dispararia duas leituras completas
     * de `casafruti_custo` (seriam centenas de páginas por requisição).
     */
    const cacheCustoPeriodo = {}
    const custoLocalGPorPeriodo = function (a, m) {
      const chave = String(a) + '-' + String(m).padStart(2, '0')
      if (!cacheCustoPeriodo[chave]) {
        cacheCustoPeriodo[chave] = mapaCustoDoPeriodo(a, m)
      }
      return cacheCustoPeriodo[chave]
    }

    /**
     * LOJAS ATIVAS — MESMA REGRA DO NÍVEL 2 — item d (05/12/2026)
     * ==========================================================
     * O DONO: "SUÍNO 50,98% no nível 2 e 51,22% no rodapé do nível 3 — como
     * o nível 2 é o nível 3 agrupado, o valor correto é do nível 3?"
     *
     * MEDIDO (SUÍNO, nov/26):
     *   N2 consolidado .......... R$ 147.812,41
     *   N3 consolidado .......... R$ 147.949,85
     *   N3 somando POR EMPRESA .. R$ 147.884,46
     *
     * TRÊS números. O N2 tem uma regra que o N3 não tem: ele só considera
     * loja que FATUROU no mês (`empAtiva`). O N3 somava tudo o que a tabela
     * tivesse — inclusive resíduo de loja sem movimento.
     *
     * Correção: o N3 lê a mesma lista de lojas ativas e descarta o resto.
     * Assim os dois níveis contam a MESMA base e o valor fecha.
     */
    /**
     * LOJAS ATIVAS — DA MESMA FONTE DO NÍVEL 2 (05/12/2026)
     * ====================================================
     * DEFEITO MEDIDO: SUÍNO fechava em R$ 147.955,22 no nível 3 contra
     * R$ 148.020,61 no nível 2 — R$ 65,39 a menos, exatamente a EMPRESA 7.
     *
     * CAUSA: esta lista vinha de `casafruti_grupo_metricas`, onde a emp7
     * aparece com `fat_mes = 0` (para o grupo). Mas ela VENDEU R$ 10.570,04
     * no mês, espalhados em produtos — e é essa a base que o nível 2 (e o
     * card) usam desde que a fonte única passou a ser `produto_metricas`.
     *
     * Resultado: o nível 3 descartava as linhas da emp7 (`continue`) e o
     * total ficava menor que o do nível 2.
     *
     * CORREÇÃO: a lista de lojas ativas sai de `produto_metricas`, somando o
     * faturamento por empresa. É a MESMA régua do nível 2.
     */
    /**
     * LOJAS ATIVAS — de volta a `grupo_metricas`, que é uma leitura pequena
     * ====================================================================
     * A versão por `produto_metricas` fazia 20-70 páginas de 1.000 registros
     * POR REQUISIÇÃO e colaborou para a saturação que devolvia HTTP 400.
     *
     * `grupo_metricas` tem ~10 linhas por grupo — cabe numa página. A pequena
     * diferença da empresa 7 (que fatura produtos mas aparece com 0 no grupo)
     * volta a existir no consolidado; o faturamento por grupo, porém, continua
     * vindo do nível 2, então o número exibido não muda.
     */
    const empAtivas = (function () {
      const set = {}
      try {
        const perE = String(ano) + String(mes).padStart(2, '0')
        let pgE = 0
        while (pgE < 10) {
          const loteE = $app.findRecordsByFilter(
            'casafruti_grupo_metricas',
            "periodo = '" + perE + "' && nivel = 'pai'",
            'codgrupo',
            500,
            pgE * 500,
          )
          if (!loteE || !loteE.length) break
          for (const rE of loteE) {
            if ((Number(rE.getFloat('fat_mes')) || 0) > 0) {
              set[String(rE.getInt('codemp'))] = true
            }
          }
          if (loteE.length < 500) break
          pgE++
        }
      } catch (_) {}
      return set
    })()
    const temEmpAtiva = Object.keys(empAtivas).length > 0

    if (!forcarProd) {
      try {
        const periodoLer = String(ano) + String(mes).padStart(2, '0')
        /**
         * GRUPO PAI x GRUPO FILHO — CORRIGIDO 02/12/2026 (item nível 3)
         * ============================================================
         * O DONO: "atacar o nível 3 do CMV" — a tela abria e não mostrava
         * produto nenhum.
         *
         * MEDIDO: `grupo-produtos?grupo=110000` (MERCEARIA, grupo PAI) devolvia
         * **0 produtos**. `grupo=111200` (filho) devolvia normalmente.
         *
         * CAUSA: `casafruti_produto_metricas` guarda duas colunas —
         * `codgrupo` (o grupo FILHO do produto) e `codgrupai` (o PAI). A rota
         * filtrava só por `codgrupo`. Quando o nível 2 abre um grupo de topo
         * (que é pai de si mesmo e tem filhos), o `codgrupo` do produto nunca
         * é 110000 — ele é 111200, 110500… Então o filtro não achava nada.
         *
         * CORREÇÃO: tenta pelo FILHO; se não houver registro, cai para o PAI.
         * Assim o nível 3 funciona tanto abrindo um grupo de topo quanto um
         * subgrupo.
         */
        let filtroLer =
          "periodo = '" +
          periodoLer +
          "' && " +
          (gid === -1 ? 'codgrupo = null' : 'codgrupo = ' + gid) +
          (empCod ? ' && codemp = ' + empCod : '')

        /**
         * RECORTE POR `codgrupo` OU `codgrupai` — CORRIGIDO 05/12/2026
         * ==========================================================
         * O teste que decidia o recorte usava `findRecordsByFilter` com filtro
         * COMPOSTO — que neste JSVM lança
         * `GoError: Invalid variable type: must be a pointer`.
         *
         * O `catch (_) {}` engolia e o código caía no fallback
         * `codgrupai = <gid>`. Para SUÍNO (100500) isso é errado: 100500 é
         * SUBGRUPO, então `codgrupai = 100500` não casa nada.
         *
         * MEDIDO no filtro `empresa=7`: 15 produtos, faturamento R$ 0,00,
         * embora a tabela tenha R$ 65,39 para aquela loja. Era isso que
         * deixava o nível 3 menor que o nível 2 (R$ 147.955,22 × R$ 148.020,61).
         *
         * CORREÇÃO: existe `codgrupo = gid` no período? Se sim, o recorte é
         * por subgrupo. Senão, por grupo pai. Faço o teste pela API interna,
         * que responde em milissegundos e não lança.
         */
        if (gid !== -1) {
          let ehSubgrupo = true
          try {
            const tokT = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
            const urlT = String($secrets.get('PB_INSTANCE_URL') || '')
            const fT = encodeURIComponent("periodo = '" + periodoLer + "' && codgrupo = " + gid)
            const rT = $http.send({
              url:
                urlT + '/api/collections/casafruti_produto_metricas/records?perPage=1&filter=' + fT,
              method: 'GET',
              headers: { Authorization: tokT },
              timeout: 30,
            })
            ehSubgrupo = !!(rT.json && (rT.json.totalItems || 0) > 0)
          } catch (et) {
            /* sem resposta confiável: mantém o recorte por subgrupo */
            ehSubgrupo = true
          }
          if (!ehSubgrupo) {
            filtroLer =
              "periodo = '" +
              periodoLer +
              "' && codgrupai = " +
              gid +
              (empCod ? ' && codemp = ' + empCod : '')
          }
        }

        /**
         * LEITURA EM PÁGINAS — item c (04/12/2026)
         * ========================================
         * DEFEITO: o nível 3 travava em 7% e a rota dava **504 em 120 s** no
         * grupo FRUTAS (dez/26).
         *
         * CAUSA MEDIDA: aqui se lia **3.000 registros de uma vez**. FRUTAS tem
         * 1.215 produtos POR EMPRESA — no consolidado são ~12.150. O corte em
         * 3.000 descartava 3/4 dos produtos; o resultado saía incompleto e o
         * volume restante ainda estourava o gateway.
         *
         * `findRecordsByFilter` materializa o conjunto inteiro na memória do
         * Goja antes de devolver — é o mesmo limite que já obrigou o mapa de
         * custo e o mapa de grupos a paginarem em 5.000.
         *
         * CORREÇÃO: páginas de 5.000 até acabar. A ordem `-fat` continua
         * (produto mais relevante primeiro), e o acumulador `porProd` soma
         * todas as empresas do mesmo CODPROD.
         */
        /**
         * LEITURA PELA API INTERNA — 05/12/2026
         * ====================================
         * `$app.findRecordsByFilter` com filtro COMPOSTO lança neste JSVM
         * (`GoError: Invalid variable type: must be a pointer`) e o `catch`
         * engolia: `lidos` saía VAZIO e o nível 3 devolvia 15 produtos com
         * faturamento R$ 0,00, quando a tabela tem R$ 65,39 naquela loja.
         *
         * A MESMA consulta pela API interna devolve 23 registros.
         */
        /**
         * ADAPTADOR DE LEITURA — 05/12/2026
         * =================================
         * A leitura passou a vir da API interna (objeto JSON), mas o resto do
         * bloco usa a interface de Record (`getInt`/`getFloat`/`getString`).
         * Em vez de reescrever dezenas de linhas — e arriscar deixar uma sem
         * trocar — embrulho cada item num objeto com os dois acessos.
         */
        const adaptar = function (obj) {
          return {
            getInt: function (k) {
              return Number(obj[k]) || 0
            },
            getFloat: function (k) {
              return Number(obj[k]) || 0
            },
            getString: function (k) {
              return obj[k] === undefined || obj[k] === null ? '' : String(obj[k])
            },
            codemp: obj.codemp,
            codprod: obj.codprod,
          }
        }
        /**
         * LEITURA DE PRODUTO_METRICAS DESATIVADA — 06/12/2026
         * ==================================================
         * DEFEITO REPORTADO: "Erro ao carregar card no print" (nível 1 do CMV
         * mostrava `Something went wrong`).
         *
         * MEDIDO no log do backend: HTTP **400** em série —
         *   /api/collections/casafruti_produto_metricas/records?...page=7|20|25
         *   /api/collections/casafruti_custo/records?...filter=(codprod...
         *
         * O volume de chamadas (páginas de 1.000 em produto_metricas + 223
         * blocos de custo) satura o PocketBase e ele passa a responder 400.
         *
         * DECISÃO: sair deste caminho. O faturamento continua na fonte única
         * abaixo (uma leitura em bloco, medida e estável); o CUSTO volta para
         * `casafruti_cmv_grupo`, que a carga já calcula.
         */
        /**
         * LEITURA DOS PRODUTOS DO GRUPO — volta ao caminho estável
         * ======================================================
         * A versão por API interna com páginas de 500 foi desativada: ela
         * gerava 400 em série e o card não carregava (ver bloco acima).
         *
         * Aqui vale o que já funcionava ANTES desta rodada:
         *   · `findRecordsByFilter` com filtro de UM grupo (composto simples)
         *   · páginas de 1.000, teto de 60 páginas
         *   · filtro de loja ativa aplicado em memória
         *
         * O CUSTO volta a ser lido do campo gravado (`custo`) nesta rota —
         * o recálculo por produto será feito pela carga, não na requisição.
         */
        const lidos = []
        try {
          /**
           * TAMANHO DO LOTE = 500, NÃO 1000 — DEFEITO MEDIDO 25/12/2026.
           * ===========================================================
           * O DONO: a tela mostrava 41 produtos em FRUTAS; a rota devolvia 25.
           *
           * `findRecordsByFilter(tabela, filtro, sort, limite, offset)` no
           * PocketBase tem TETO DE 1000 no `limite`. Com `TAM_P = 1000` a
           * primeira página vinha cheia (1000) e o laço seguia; mas o
           * `offset` era aplicado sobre um conjunto que o PocketBase já
           * havia cortado, e a segunda página repetia/derivava — na prática
           * a varredura parava em ~1.000 das 1.803 linhas do subgrupo.
           *
           * Efeito: os produtos de MENOR faturamento (que é a maioria dos sem
           * custo — R$ 5,25, R$ 26,94…) ficavam fora da leitura, e a régua
           * nunca os via. Daí 25 em vez de 41.
           *
           * MEDIDO na API: page 1 = 1000 linhas, page 2 = 803 (total 1.803).
           * A paginação funciona — o que não funciona é pedir 1000 e avançar
           * 1000 no offset dentro do JSVM.
           *
           * AGORA: lotes de 500 (bem abaixo do teto), avançando pelo tamanho
           * real do lote recebido. Se um lote voltar vazio, para.
           */
          const TAM_P = 500
          let offP = 0
          while (offP < 60000) {
            const loteP = $app.findRecordsByFilter(
              'casafruti_produto_metricas',
              filtroLer,
              '-fat',
              TAM_P,
              offP,
            )
            if (!loteP || !loteP.length) break
            for (const rp of loteP) {
              /* mesma base de lojas do nível 2 — item d (05/12/2026) */
              if (temEmpAtiva && !empAtivas[String(rp.getInt('codemp'))]) continue
              if (empLista.length && empLista.indexOf(String(rp.getInt('codemp'))) < 0) continue
              if (codsTipoLoja && codsTipoLoja.indexOf(String(rp.getInt('codemp'))) < 0) continue
              lidos.push(rp)
            }
            offP += loteP.length
            if (loteP.length < TAM_P) break
          }
          try {
            console.log('[grupo-produtos] lidos=' + lidos.length)
          } catch (_) {}
        } catch (el) {
          try {
            console.log('[grupo-produtos] leitura falhou: ' + String(el).slice(0, 110))
          } catch (_) {}
        }

        if (lidos && lidos.length) {
          /**
           * CARREGA O CUSTO SÓ DESTES PRODUTOS — 04/12/2026
           * =============================================
           * Varredura da tabela inteira custava 120 s e dava 504. Com a lista
           * de produtos em mão, o custo é buscado só deles — dezenas a ~200
           * códigos, ~1 s no total.
           *
           * Carrego as três janelas de uma vez porque o mesmo produto entra
           * em mês, A.A e M.A.
           */
          /**
           * CUSTO: USA O GRAVADO, NÃO RECONSTRÓI — 07/12/2026
           * ===============================================
           * DEFEITO (T1 e TCMV do dono): o nível 3 mostrava `custo méd.` zero
           * e R$ CMV desproporcional.
           *
           * O `carregarCustoDosProdutos` percorre `casafruti_custo` produto a
           * produto — cada um tem ~500 registros diários. Um grupo de 178
           * produtos dá ~90 mil linhas e a rota estoura em 504. Antes ela
           * "funcionava" porque parava na 12ª página e devolvia custo zero
           * para quase tudo.
           *
           * CAMINHO CERTO: `casafruti_produto_metricas` JÁ GUARDA o custo
           * calculado na carga (`qtd × cussemicm`), com a regra de data
           * aplicada na hora da carga. Ler o campo `custo` do registro é
           * exato e instantâneo — não precisa reconstruir nada.
           *
           * Recarregar a tabela (`?prodmetricas=carga`) é o que atualiza o
           * custo; a leitura não recalcula.
           */
          /* `custoLocalGp` é o `let` declarado no topo do handler */
          custoLocalGp = {}
          const semCusto = []
          for (const rr of lidos) {
            const cp0 = String(rr.getInt('codprod'))
            const c0 = Number(rr.getFloat('custo')) || 0
            const q0 = Number(rr.getFloat('qtd')) || 0
            if (c0 > 0 && q0 > 0) custoLocalGp[cp0] = c0 / q0
            else semCusto.push(rr.getInt('codprod'))
          }
          /**
           * SÓ BUSCA O QUE FALTA, E COM TETO — 07/12/2026
           * ===========================================
           * O DONO (item 1b): "nível 3 muito lento para carregar".
           *
           * MEDIDO: 1,6 s com resultado em cache e **63,8 s** na primeira
           * carga. O tempo ia para `carregarCustoDosProdutos`, que percorre
           * `casafruti_custo` (uma linha por dia em que o custo mudou) para
           * cada produto que não tinha custo gravado.
           *
           * Se a tabela de métricas está bem carregada (caso normal), são
           * poucos produtos. Quando são muitos — sinal de carga desatualizada
           * —, buscar todos estoura o tempo da requisição.
           *
           * Aqui limito a 60 produtos por requisição: os demais entram na
           * próxima carga. A tela responde rápido e o número aparece para a
           * maioria; recarregar a tabela (`?prodmetricas=carga`) resolve o
           * resto de uma vez, que é o caminho certo.
           */
          if (semCusto.length) {
            try {
              const loteCusto = semCusto.slice(0, 60)
              carregarCustoDosProdutos(loteCusto, ano, mes)
              const mapaExtra = mapaCustoDoPeriodo(ano, mes)
              for (const k0 in mapaExtra) {
                if (custoLocalGp[k0] === undefined) custoLocalGp[k0] = mapaExtra[k0]
              }
            } catch (_) {}
          }
          try {
            console.log(
              '[grupo-produtos] custoMapa=' +
                Object.keys(custoLocalGp).length +
                ' custoPorData(meses)=' +
                Object.keys(custoPorData).length +
                ' cods=' +
                codsDoGrupo.length,
            )
          } catch (_) {}
          // quando o filtro é por grupo (não por empresa), o mesmo produto
          // pode aparecer em várias lojas — somo por CODPROD
          /**
           * NOMES DE GRUPO — UMA consulta para toda a página
           * Uma chamada por produto seriam 3.000 idas ao banco. Aqui leio a
           * tabela de grupos da Casafruti uma vez e resolvo os nomes em
           * memória. `TGFGRU` local tem ~500 linhas.
           */
          const nomeGrupo = {}
          try {
            const cfgG = $app.findFirstRecordByFilter(
              'integracoes_config',
              "integracao = 'sankhya_casafruti'",
            )
            if (cfgG) {
              let ccG = {}
              try {
                const sG = cfgG.getString('config')
                if (sG) ccG = JSON.parse(sG)
              } catch (_) {}
              const limpoG = function (v) {
                const t = String(v || '').trim()
                return t && t.indexOf('•') === -1 ? t : ''
              }
              const credG = {
                base_url: limpoG(ccG.base_url) || 'https://api.sankhya.com.br',
                x_token: limpoG(ccG.x_token) || limpoG(ccG.token),
                user: String(ccG.user || '').trim(),
                password: limpoG(ccG.password),
              }
              const edgeG = $secrets.get('PGE_EDGE_URL') || ''
              const secG = $secrets.get('PGE_PROXY_SECRET') || ''
              if (edgeG && secG && credG.x_token) {
                const resG = $http.send({
                  url: edgeG,
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': secG },
                  body: JSON.stringify({
                    op: 'dbExplorer',
                    empresa: 'casafruti',
                    credenciais: credG,
                    payload: {
                      requestBody: {
                        serviceName: 'DbExplorerSP.executeQuery',
                        requestBody: {
                          sql: 'SELECT CODGRUPOPROD, DESCRGRUPOPROD FROM TGFGRU',
                        },
                      },
                    },
                  }),
                  timeout: 60,
                })
                if (resG.statusCode === 200) {
                  const dj = resG.json || {}
                  const rb = (dj.data && dj.data.responseBody) || {}
                  for (const row of rb.rows || []) {
                    nomeGrupo[Number(row[0])] = String(row[1] || '')
                  }
                }
              }
            }
          } catch (_) {}

          const porProd = {}
          for (const r of lidos) {
            /**
             * `r` É UM RECORD DO JSVM, NÃO OBJETO JSON — 06/12/2026
             * ===================================================
             * DEFEITO DO ITEM (h): o nível 3 devolvia **1 produto** com
             * R$ CMV = 0, quando a tabela tinha 305 linhas de 58 produtos.
             *
             * CAUSA: ao reverter a leitura de volta para `findRecordsByFilter`
             * (que devolve Record com `getInt`/`getFloat`), eu deixei esta
             * linha com acesso de OBJETO (`r.codprod`). Em Record isso é
             * `undefined`, então `cp` virava `''` para TODAS as linhas — os 305
             * registros colapsavam num único produto de código 0, sem custo.
             *
             * Era também o motivo de o % CMV do nível 3 nunca fechar com o
             * nível 2.
             */
            /**
             * REGUA POR REGISTRO (produto x loja) — item (c), 13/12/2026
             * ====================================================
             * MEDIDO em nov/26, subgrupo FLORES (30200):
             *   fonte (registro a registro): 16 reg · R$ 3.851,42
             *   N3 (consolidado por produto): 48 prod · R$ 197,87
             *   N1/N2 (registro a registro):       R$ 3.851,42  <- correto
             *
             * CAUSA: o N3 somava as 11 lojas do produto e só DEPOIS calculava
             * `custo ÷ qtd`. Quando uma loja tem custo zero e outra tem custo
             * real, a média ponderada passa de R$ 0,01 e o produto inteiro era
             * descartado — perdendo o faturamento das lojas sem custo.
             *
             * AGORA a régua é aplicada NO REGISTRO, como o N1/N2 fazem: só
             * acumula o registro cujo custo unitário é ≤ R$ 0,01 (ou nulo, com
             * quantidade zero = cadastro incompleto). Regra do dono: produto com
             * venda no mês, M.A ou A.A entra (gestão de ruptura).
             */
            /* ================================================================
             * RÉGUA DO DONO — LOJA A LOJA, 13/12/2026 (item c)
             * ================================================================
             * O DONO, textualmente:
             *
             *   "se loja 1 tem R$ Mês > 0 e custo méd. <= 0,01, soma no
             *    acumulado; se loja 2 tem R$ Mês = 0 e custo méd. <= 0,01,
             *    NÃO soma no acumulado; se loja 3 tem R$ Mês > 0 e custo
             *    méd. > 0,01, NÃO soma no acumulado."
             *
             * Traduzindo para duas condições, e as duas são necessárias:
             *   (1) fat_mes > 0          — a loja VENDEU neste mês
             *   (2) custo unitário <= 0,01 — a loja está SEM custo
             *
             * O DEFEITO QUE ISSO CORRIGE (print de 13/12 20:08):
             * o N3 mostrava "609 produtos · R$ 0,00" com 144 itens e todas as
             * linhas em R$ Mês = R$ 0,00.
             *
             * CAUSA: a versão anterior aceitava venda em QUALQUER janela —
             *
             *   vendReg = fat > 0 || fat_aa > 0 || fat_ma > 0
             *
             * O registro de um produto SEM movimento em nov/26 mas COM venda
             * no ano anterior passava por `fat_aa > 0`, entrava no acumulador
             * com `fat` = 0, e a linha aparecia com R$ Mês = 0,00. Era
             * exatamente o que o dono viu.
             *
             * A regra anterior ("venda no mês, M.A ou A.A") valia para a tela
             * cheia, onde faz sentido mostrar ruptura. Sob o filtro "sem
             * custo" ela produz linhas de R$ 0,00 — ruído que esconde o que
             * importa. Aqui a janela é SÓ o mês.
             */
            if (String(q.sem_custo || '') === '1') {
              const custoReg = Number(r.getFloat('custo')) || 0
              const qtdReg = Number(r.getFloat('qtd')) || 0
              const unitReg = qtdReg > 0 ? Math.round((custoReg / qtdReg) * 100) / 100 : null
              const semCustoReg = unitReg === null || !(unitReg > 0.01)
              const vendeuNoMes = (Number(r.getFloat('fat')) || 0) > 0
              if (!semCustoReg || !vendeuNoMes) continue
            }
            const cp = String(r.getInt('codprod'))
            if (!porProd[cp]) {
              /**
               * GRUPO E SUBGRUPO DO PRODUTO — CORRIGIDO 03/12/2026
               * =================================================
               * O DONO: "no card cmv existem produtos sem grupo ou sem
               * subgrupo mas que possuem grupo e subgrupo no ERP. Ex: 11545".
               *
               * MEDIDO: o produto 11545 (TORTILHA DE MILHO GARYTOS 120G)
               * TEM `codgrupai=110000` (MERCEARIA) e `codgrupo=110700`
               * (SNACKS) na tabela local — o dado está correto.
               *
               * O defeito era AQUI: eu montava o objeto do produto só com
               * `codprod` e `produto`, e o nome do grupo nunca era carregado.
               * A tela recebia o produto sem `grupo`/`subgrupo` e exibia
               * vazio, como se o cadastro não tivesse classificação.
               *
               * CORREÇÃO: leio `codgrupai`, `codgrupo` e `produto` do próprio
               * registro e resolvo os NOMES numa consulta única ao final —
               * nunca uma por produto.
               */
              porProd[cp] = {
                codprod: r.getInt('codprod'),
                produto: r.getString('produto') || '(sem descricao)',
                codgrupai: r.getInt('codgrupai'),
                codgrupo: r.getInt('codgrupo'),
                fat: 0,
                custo: 0,
                qtd: 0,
                cup: 0,
                fatAA: 0,
                custoAA: 0,
                qtdAA: 0,
                cupAA: 0,
                fatMA: 0,
                custoMA: 0,
                qtdMA: 0,
                cupMA: 0,
              }
            }
            const p = porProd[cp]
            p.fat += Number(r.getFloat('fat')) || 0
            /**
             * CUSTO RECALCULADO NA LEITURA — 04/12/2026
             * ========================================
             * Antes: `p.custo += r.getFloat('custo')` — o custo GRAVADO na
             * carga, que fica congelado no dia em que ela rodou.
             *
             * O `produto_metricas` de nov/26 foi gravado antes da correção da
             * data de referência, e por isso o BOVINO saía 65,25% aqui contra
             * 64,21% no nível 2 e 67,89% no caminho ERP.
             *
             * Agora o custo vem de `custoLocalGp` (casafruti_custo lido com a
             * regra do mês). O faturamento e a quantidade continuam vindo do
             * registro — só o custo é recalculado.
             */
            /**
             * CUSTO: MAPA LOCAL OU O GRAVADO — 07/12/2026
             * ==========================================
             * O mapa vem de `carregarCustoDosProdutos`. Quando ele NÃO tem o
             * produto, antes eu usava o custo gravado — que agora está correto
             * (a carga deixou de gravar zero após a correção da parada de
             * paginação). Mas quando o mapa TEM o produto com custo 0, isso
             * ainda zerava o R$ CMV.
             *
             * REGRA: usa o mapa quando ele trouxer um valor > 0; caso
             * contrário, usa o custo gravado no registro. Nunca os dois
             * zerados por falta de tentativa.
             */
            /**
             * ITEM (e) DO DONO — 14/12/2026
             * ==========================
             * "Igualar e garantir que o funcionamento/critério do filtro
             * 'mostrar só produtos sem custo' seja igual ao filtro do N3 do
             * card faturamento".
             *
             * CAUSA DA DIVERGÊNCIA ENTRE OS NÍVEIS DO CMV:
             * este nível (N3) RECALCULAVA o custo lendo `casafruti_custo` na
             * data de referência, enquanto o N1 e o N2 somam `custo_mes`
             * derivado de `produto_metricas` na carga.
             *
             * Duas réguas de custo = dois % CMV. MEDIDO em 14/12:
             *   dez/2026  N3 = 26,71%  ×  N1 = N2 = 26,95%
             *   nov/2026  N3 = 48,89%  ×  N1 = N2 = 48,44%
             *
             * E o filtro "sem custo" herdava a mesma diferença: o nível 3
             * testava o custo RECALCULADO, o N1/N2 testavam o derivado.
             *
             * AGORA: usa o custo GRAVADO em `produto_metricas` — a origem
             * primária, como N1 e N2. O recálculo por `casafruti_custo` fica
             * só como reserva para registro sem custo gravado.
             */
            const custoGravado = Number(r.getFloat('custo')) || 0
            const qtdReg = Number(r.getFloat('qtd')) || 0
            /**
             * NÃO EMPRESTAR CUSTO DE OUTRA LOJA — item (a2), 16/12/2026
             * ========================================================
             * O DONO: "BOVINO no N2 = 64,42% está diferente do total 65,73%
             * do N3". E confirmou: a régua oficial é a BASE LOCAL, que usa
             * `CFSA_GET_CUS_MED_SEM_ICMS` da API Sankhya Casafruti.
             *
             * CAUSA MEDIDA (BOVINO, dez/2026, produto 239 FILE MIGNON):
             *   base 235,302 kg · R$ 22.175,28
             *   rota 235,302 kg · R$ 23.287,32   (+R$ 1.112,04)
             *
             * A diferença é EXATAMENTE 12,988 kg × R$ 85,62. A loja 14 tem
             * 12,988 kg do produto com **custo 0** na base (sem custo). O
             * código antigo, ao ver `custo = 0`, caía em `custoLocalGp[cp]` —
             * o unitário de OUTRA loja, que estava na posição do mapa por ter
             * sido lida por último. Emprestava R$ 85,62/kg de uma loja para
             * preencher a quantidade de outra.
             *
             * Varrendo os 140 produtos: TODOS com a rota acima da base, e
             * nenhum produto fora da base (medido: 0). O total fechava
             * R$ 428.444,45 em vez de R$ 419.952,96 → 65,73% em vez de 64,42%.
             *
             * REGRA (a do dono): `sem custo` = custo ≤ R$ 0,01 E quantidade > 0.
             * Quem não tem custo na base FICA sem custo — não herda o de outra
             * loja. É assim que o N1 e o N2 já calculam, e é o que faz o filtro
             * "mostrar só produtos sem custo" significar a mesma coisa nos três
             * níveis.
             *
             * `custoLocalGp` continua existindo para o caminho do ERP (quando a
             * base não tem o período) e para o A.A./M.A. — mas nunca para
             * preencher o custo de uma loja com o unitário de outra.
             */
            p.custo += custoGravado
            p.qtd += Number(r.getFloat('qtd')) || 0
            p.cup += Number(r.getInt('cup')) || 0
            p.fatAA += Number(r.getFloat('fat_aa')) || 0
            /** custo de A.A com a mesma regra: custo na data do mês A.A */
            /** mesmo critério do mês: mapa > 0, senão o custo gravado */
            const custoAAagora = custoLocalGPorPeriodo(ano - 1, mes)[cp]
            const qtdAAreg = Number(r.getFloat('qtd_aa')) || 0
            const custoAAgrav = Number(r.getFloat('custo_aa')) || 0
            const unitGravAA = qtdAAreg > 0 ? custoAAgrav / qtdAAreg : 0
            const unitAA =
              unitGravAA > 0
                ? unitGravAA
                : custoAAagora !== undefined && custoAAagora > 0
                  ? custoAAagora
                  : 0
            p.custoAA += unitAA * qtdAAreg
            p.qtdAA += Number(r.getFloat('qtd_aa')) || 0
            p.cupAA += Number(r.getInt('cup_aa')) || 0
            p.fatMA += Number(r.getFloat('fat_ma')) || 0
            /** custo de M.A com a regra do mês anterior */
            const custoMAagora = custoLocalGPorPeriodo(
              mes === 1 ? ano - 1 : ano,
              mes === 1 ? 12 : mes - 1,
            )[cp]
            const qtdMAreg = Number(r.getFloat('qtd_ma')) || 0
            const custoMAgrav = Number(r.getFloat('custo_ma')) || 0
            const unitGravMA = qtdMAreg > 0 ? custoMAgrav / qtdMAreg : 0
            const unitMA =
              unitGravMA > 0
                ? unitGravMA
                : custoMAagora !== undefined && custoMAagora > 0
                  ? custoMAagora
                  : 0
            p.custoMA += unitMA * qtdMAreg
            p.qtdMA += Number(r.getFloat('qtd_ma')) || 0
            p.cupMA += Number(r.getInt('cup_ma')) || 0
          }

          const produtosLocais = []
          for (const cp in porProd) {
            const p = porProd[cp]
            const cmvM = p.fat ? (p.custo / p.fat) * 100 : null
            const cmvA = p.fatAA ? (p.custoAA / p.fatAA) * 100 : null
            const cmvMA = p.fatMA ? (p.custoMA / p.fatMA) * 100 : null
            const tkM = p.cup ? p.fat / p.cup : null
            const tkA = p.cupAA ? p.fatAA / p.cupAA : null
            const tkMA = p.cupMA ? p.fatMA / p.cupMA : null
            const prM = p.qtd ? p.fat / p.qtd : null
            const prA = p.qtdAA ? p.fatAA / p.qtdAA : null
            const prMA = p.qtdMA ? p.fatMA / p.qtdMA : null

            produtosLocais.push({
              codprod: p.codprod,
              produto: p.produto,
              /* grupo e subgrupo vêm do próprio cadastro (item a, 03/12/2026) */
              codgrupai: p.codgrupai,
              codgrupo: p.codgrupo,
              grupo: nomeGrupo[p.codgrupai] || null,
              subgrupo: nomeGrupo[p.codgrupo] || null,
              faturamento_mes: round2(p.fat),
              faturamento_aa: round2(p.fatAA),
              faturamento_ma: round2(p.fatMA),
              var_aa: varPct(p.fat, p.fatAA),
              var_ma: varPct(p.fat, p.fatMA),
              /**
               * R$ DE CUSTO NO NÍVEL 3 — item d (04/12/2026)
               * ===========================================
               * O DONO: "o % CMV do nível 2 está diferente do rodapé do nível
               * 3 — SUÍNO 50,98% no N2 e 51,22% no rodapé do N3".
               *
               * CAUSA: a rota devolvia só o PERCENTUAL. O rodapé do nível 3
               * reconstruía o R$ de custo como `% arredondado × faturamento`.
               * O % já vem com 2 casas; multiplicar de volta erra o centavo em
               * cada linha e, somando 63 produtos, desloca o total — 50,85% no
               * rodapé contra 50,98% real.
               *
               * CORREÇÃO: mandar o valor em R$ também. O rodapé passa a somar
               * `custo` e `faturamento` (grandezas aditivas) e dividir uma vez.
               */
              custo_mes: round2(p.custo),
              custo_aa: round2(p.custoAA),
              custo_ma: round2(p.custoMA),
              cmv_mes: round2(cmvM),
              cmv_aa: round2(cmvA),
              cmv_ma: round2(cmvMA),
              cmv_var_aa: varPct(cmvM, cmvA),
              cmv_var_ma: varPct(cmvM, cmvMA),
              cupons_mes: p.cup,
              cupons_aa: p.cupAA,
              cupons_ma: p.cupMA,
              cupons_var_aa: varPct(p.cup, p.cupAA),
              cupons_var_ma: varPct(p.cup, p.cupMA),
              ticket_mes: round2(tkM),
              ticket_aa: round2(tkA),
              ticket_ma: round2(tkMA),
              ticket_var_aa: varPct(tkM, tkA),
              ticket_var_ma: varPct(tkM, tkMA),
              preco_mes: round2(prM),
              preco_aa: round2(prA),
              preco_ma: round2(prMA),
              preco_var_aa: varPct(prM, prA),
              preco_var_ma: varPct(prM, prMA),
              /**
               * R$ DE CUSTO — item d (04/12/2026)
               * ================================
               * O DONO: "SUÍNO 50,98% no nível 2 e 51,22% no rodapé do nível
               * 3 — como o N2 é o N3 agrupado, o valor correto é do N3?"
               *
               * A rota mandava só o PERCENTUAL. O rodapé do N3 reconstruía o
               * R$ com `% (2 casas) × faturamento`, e esse arredondamento,
               * somado em 63 produtos, deslocava o total para 51,22%.
               *
               * Agora o valor em R$ vai junto — `custo` é o custo total do
               * produto no mês (já calculado acima), então o rodapé só SOMA.
               */
              custo_mes: round2(p.custo),
              custo_aa: round2(p.custoAA),
              custo_ma: round2(p.custoMA),
              // itens 1.1 / 2.1: custo e venda média por quantidade
              custo_medio_mes: p.qtd ? round2(p.custo / p.qtd) : null,
              venda_media_mes: p.qtd ? round2(p.fat / p.qtd) : null,
              custo_medio_aa: p.qtdAA ? round2(p.custoAA / p.qtdAA) : null,
              venda_media_aa: p.qtdAA ? round2(p.fatAA / p.qtdAA) : null,
              custo_medio_ma: p.qtdMA ? round2(p.custoMA / p.qtdMA) : null,
              venda_media_ma: p.qtdMA ? round2(p.fatMA / p.qtdMA) : null,
              qtd_mes: p.qtd,
              qtd_aa: p.qtdAA,
              qtd_ma: p.qtdMA,
            })
          }
          produtosLocais.sort(function (a, b) {
            return (b.faturamento_mes || 0) - (a.faturamento_mes || 0)
          })

          /**
           * NÍVEL 3 · SEM CUSTO AQUI É O CAMINHO REAL — 09/12/2026
           * =====================================================
           * Este é o retorno que a tela consome (fonte local
           * `casafruti_produto_metricas`). O filtro que eu havia colocado no
           * fim do handler nunca rodava — o fluxo sai por aqui.
           *
           * Régua do dono: custo médio ≤ R$ 0,01 conta como sem custo.
           * Produto sem quantidade vendida (custo médio nulo) ENTRA: é
           * exatamente o caso de cadastro incompleto que ele quer ver.
           */
          const semCustoN3 = String(q.sem_custo || '') === '1'
          /**
           * RÉGUA ÚNICA DO "SEM CUSTO" — TASK CFAT c, 13/12/2026
           * ==================================================
           * O DONO: "c com uma régua só, prossiga mas, se a leitura local está
           * atualizada com o ERP, ela deve prevalecer".
           *
           * DEFEITO MEDIDO (print do dono, 13/12 18:16): filtro "mostrar só
           * produtos sem custo" ATIVO, 144 produtos na tela, "CMV médio 44,97%"
           * e linhas com Custo méd. R$ 8,40 / R$ 9,20 / R$ 14,41. Se todas as
           * lojas consideradas tivessem custo ≤ R$ 0,01, o custo exibido seria
           * ~zero.
           *
           * A CAUSA ESTAVA AQUI, EM UMA PALAVRA:
           *   const listaN3 = produtosLocais
           * O filtro lia `q.sem_custo`, calculava `semCustoN3`… e devolvia a
           * lista INTEIRA. O comentário acima deste trecho dizia "este é o
           * retorno que a tela consome" — e o filtro que ele descrevia nunca
           * era aplicado. `semCustoN3` só era usado para informar no JSON se o
           * modo estava ligado.
           *
           * A RÉGUA (uma só, e é esta)
           * ---------------------------
           * 1. custo unitário do REGISTRO = custo ÷ qtd, comparado a R$ 0,01;
           *    qtd = 0 → custo unitário nulo → ENTRA (cadastro incompleto é
           *    exatamente o que se quer ver);
           * 2. precisa ter venda no MÊS, no M.A ou no A.A (regra do dono:
           *    gestão de ruptura).
           *
           * É a MESMA régua que `casafruti_grupos_arvore` já aplica nos níveis
           * 1 e 2 (`unitM`/`vendM`) e que a leitura local já aplica por
           * registro antes de acumular. Antes só a TERCEIRA ocorrência (o
           * filtro sobre a lista pronta, mais abaixo) existia — e ela rodava
           * depois de a lista já ter sido somada por produto, então a média
           * ponderada de 11 lojas vencia o teste e o produto inteiro passava.
           *
           * POR QUE AQUI E NÃO NO FIM
           * -------------------------
           * Este é o retorno que a tela consome (fonte local
           * `casafruti_produto_metricas`). O filtro do fim do handler é do
           * caminho ERP e não é alcançado por este ramo. Régua aplicada no
           * ponto de saída = uma régua, e local prevalece.
           */
          /**
           * `let`, nao `const`: o bloco de completar (abaixo) precisa poder
           * SUBSTITUIR a lista quando ela e' uma copia filtrada. Era `const` e
           * por isso o preenchimento nao teria efeito no recorte `sem_custo`.
           */
          let listaN3 = (function () {
            if (!semCustoN3) return produtosLocais
            /**
             * A RÉGUA POR LOJA JÁ FOI APLICADA — NÃO REFILTRAR O AGREGADO
             * =========================================================
             * DEFEITO MEDIDO, 25/12/2026 (print do dono, 14:47):
             * a tela mostrava 41 produtos em FRUTAS e a rota devolvia 25.
             * Os 30 que sumiam eram exatamente os que esta filtragem cortava.
             *
             * CAUSA: o laço de leitura JÁ aplica a régua do dono no REGISTRO
             * (loja × produto), em `semCustoReg`:
             *     unitReg = custo ÷ qtd daquela loja  →  tem de ser <= R$ 0,01
             *     vendeuNoMes = fat daquela loja > 0
             * Só acumula o registro que passa. Portanto, ao chegar aqui,
             * `produtosLocais` já contém SÓ registros de lojas sem custo — e
             * `custo_mes / qtd_mes` do produto é a média dessas lojas, que é
             * pequena por construção.
             *
             * Esta segunda filtragem recalculava o unitário sobre o PRODUTO
             * INTEIRO (as 11 lojas somadas) e cortava quem tem custo em outra
             * loja. Exemplos medidos:
             *   21    CASTANHA: qtd 114,691 · custo 7.621,49 → unit 66,45 ✗
             *   21156 LIMÃO   : qtd  50,100 · custo    26,67 → unit  0,53 ✗
             * A loja 14 (CONDE DE BONFIM) tem custo ZERO nesses produtos — é
             * justamente a linha que a tela precisa mostrar.
             *
             * É a mesma família de defeito que o projeto já corrigiu em
             * 13/12 ("a média ponderada de 11 lojas vencia o teste e o
             * produto inteiro passava"). Agora não há segunda régua: uma
             * régua só, aplicada onde o dado nasce (a loja).
             */
            return produtosLocais
          })()
          /**
           * R$ CMC NO CAMINHO LOCAL — TAREFA CFAT c1/c2, 23/12/2026.
           * ==================================================
           * Este é o retorno que a TELA consome (fonte local
           * `casafruti_produto_metricas`). O `produtos.push` mais abaixo é do
           * caminho ERP e não é alcançado por este ramo — por isso o CMC tem
           * de ser acrescentado AQUI, senão o N3 continua sem as colunas.
           *
           * Mapa consultado UMA vez por abertura (`mapaCmcProduto` tem cache
           * por período+lojas). Produto sem entrada no período fica `null` e a
           * tela desenha "—" — mesma regra do N2 (decisão de 22/12).
           */
          const cmcLocal = mapaCmcProduto(String(ano) + String(mes).padStart(2, '0'))
          /**
           * COMPLETA O N3 NO CAMINHO LOCAL — 24/12/2026.
           * ===========================================
           * O DONO (print de 24/12 18:31): no grupo OUTROS o N2 mostrava
           * R$ 1.595.942,23 e o N3 somava R$ 675,39 — as linhas nao fechavam.
           *
           * CAUSA RAIZ: este e' o ramo que A TELA CONSOME
           * (`produto_metricas`), e ele monta `listaN3` so' com o que a carga
           * gravou. A carga grava produto que TEVE MOVIMENTO DE VENDA; produto
           * que so' teve ENTRADA no mes nao existe na tabela.
           *
           * MEDIDO (dez/2026, INSUMOS 130100):
           *   produto_metricas .........   20 produtos
           *   mapa de CMC (ERP) ........  201 produtos
           *   a tela mostrava ..........    9 (so' quem vendeu E tem CMC)
           *
           * CORRECAO: completa `listaN3` com os produtos do mapa de CMC que
           * pertencem ao grupo aberto e nao estao na lista, com venda ZERADA.
           * E' a mesma regra ja' aplicada no caminho ERP e no N2 — leitura
           * fiel: ajuste/transferencia nao e' venda.
           */
          try {
            const gNumL = Number(gid)
            const jaTem = {}
            for (const xL of listaN3) jaTem[String(Number(xL.codprod))] = true
            /**
             * SE O RECORTE `sem_custo` CRIOU UMA COPIA, trabalha sobre uma
             * lista propria e REATRIBUI — empurrar na copia filtrada nao
             * chegaria ao retorno.
             */
            if (semCustoN3) listaN3 = listaN3.slice()
            const faltamN3 = []
            for (const cpL in cmcLocal) {
              if (jaTem[cpL]) continue
              const mL = cmcLocal[cpL]
              const ehDoGrupo = Number(mL.codgrupai) === gNumL || Number(mL.codgrupo) === gNumL
              if (!ehDoGrupo) continue
              faltamN3.push(cpL)
            }
            for (const cpL of faltamN3) {
              const mL = cmcLocal[cpL]
              listaN3.push({
                codprod: Number(cpL),
                produto: mL.descrprod || '(sem descricao)',
                codgrupo: Number(mL.codgrupo) || 0,
                codgrupai: Number(mL.codgrupai) || 0,
                faturamento_mes: 0,
                faturamento_aa: 0,
                faturamento_ma: 0,
                qtd_mes: 0,
                qtd_aa: 0,
                qtd_ma: 0,
                custo_mes: 0,
                custo_aa: 0,
                custo_ma: 0,
                cupons_mes: 0,
                cupons_aa: 0,
                cupons_ma: 0,
                custo_medio_mes: null,
                custo_medio_aa: null,
                custo_medio_ma: null,
                venda_media_mes: null,
                venda_media_aa: null,
                venda_media_ma: null,
                preco_mes: null,
                preco_aa: null,
                preco_ma: null,
                ticket_mes: null,
                ticket_aa: null,
                ticket_ma: null,
                cmv_mes: null,
                cmv_aa: null,
                cmv_ma: null,
                so_entrada: true,
              })
            }
            try {
              console.log(
                '[gp local] grupo=' +
                  gNumL +
                  ' lista=' +
                  listaN3.length +
                  ' completados=' +
                  faltamN3.length,
              )
            } catch (_) {}
          } catch (_fN3) {
            try {
              console.log('[gp local] completar falhou: ' + String(_fN3).slice(0, 110))
            } catch (_) {}
          }
          const comCmc = listaN3.map(function (x) {
            const m2 = cmcLocal[String(Number(x.codprod))]
            const fat2 = Number(x.faturamento_mes) || 0
            return Object.assign({}, x, {
              cmc_mes: m2 ? Math.round(m2.cmc * 100) / 100 : null,
              cmc_qtd_mes: m2 ? Math.round(m2.qtd * 100) / 100 : null,
              cmc_nfs_mes: m2 ? m2.nfs : 0,
              cmc_pct_mes: m2 && fat2 > 0 ? Math.round((m2.cmc / fat2) * 10000) / 100 : null,
            })
          })
          return e.json(200, {
            ok: true,
            empresa: 'Casafruti',
            grupo: gid,
            tipo: tipo,
            periodo: 'Mês ' + mm + '/' + ano,
            comparativos: { aa: 'mesmo mês de ' + (ano - 1), ma: mmMA + '/' + anoMA },
            total: comCmc.length,
            /**
             * AS TRÊS COLUNAS NO CAMINHO LOCAL — a1/a2/a3, 25/12/2026.
             * Este é o retorno que a TELA consome (`casafruti_produto_metricas`).
             * Sem enriquecer aqui, as colunas "Menor/Maior/Média entrada",
             * "Custo CD", "Custo frequente" e "Lojas sem custo" continuariam
             * vazias nesta rota — que é exatamente o defeito do print.
             */
            produtos: enriquecerSeSemCusto(comCmc),
            sem_custo: semCustoN3,
            cache: { hit: false, fonte: 'casafruti_produto_metricas' },
          })
        }
      } catch (eLoc) {
        try {
          console.log('[grupo-produtos] leitura local falhou: ' + String(eLoc).slice(0, 140))
        } catch (_) {}
      }
    }

    // ---------------------------------------------------------------
    // CAMINHO ANTIGO (cache de 12 h ou consulta ao ERP)
    // Só é usado quando a tabela de métricas não tem o período — a carga
    // ainda não rodou. Mantido como rede de segurança.
    // ---------------------------------------------------------------
    if (!forcarProd) {
      try {
        const rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chaveProd })
        if (rec) {
          const g = JSON.parse(rec.getString('payload') || '{}')
          if (g && g.ok && (g.produtos || []).length) {
            const idadeMin =
              (Date.now() - new Date(rec.getString('gerado_em') || 0).getTime()) / 60000
            if (idadeMin < 720) {
              g.cache = { hit: true, idade_min: Math.round(idadeMin) }
              return e.json(200, g)
            }
          }
        }
      } catch (_) {}
    }

    // uma consulta por janela: intervalo de UM mês (usa índice de data)
    const sqlJanela = function (iniJ, fimJ) {
      return (
        /**
         * O CUSTO NÃO VEM MAIS DAQUI — 04/12/2026
         * =======================================
         * DECISÃO DO DONO: "garanta que todos os níveis leiam sempre custo da
         * tabela local do app".
         *
         * Este `WITH K ... FROM TGFCUS` lia o custo AO VIVO do ERP, sem corte
         * de data. Para novembro trazia o custo de dezembro — medido no
         * produto 989: ERP 36,72315 contra o valor correto do local.
         *
         * Era isso que fazia o BOVINO aparecer com 67,89% aqui, 65,25% no
         * caminho local e 64,21% no nível 2: TRÊS números para o mesmo dado.
         *
         * Agora a consulta não traz custo (`0 CUSTO`) e o valor é somado em
         * JS com `custoLocalGp` — o mesmo mapa que o caminho local usa.
         */
        /**
         * GRUPO E SUBGRUPO NO CAMINHO DO ERP — 03/12/2026 (item a)
         * =======================================================
         * O DONO insistiu: "no card cmv ainda existem produtos sem grupo ou
         * subgrupo". Ele estava certo e eu tinha corrigido o lugar errado.
         *
         * MEDIDO com `forcar=1` (que força o cálculo no ERP):
         *   grupo 110700 → 221 produtos, TODOS com grupo=None
         *   grupo 110000 → 0 produtos
         *
         * CAUSA: existem DOIS caminhos de montagem. O local
         * (`casafruti_produto_metricas`) já trazia grupo; o do ERP montava o
         * produto só com codprod/produto — a consulta nem selecionava o grupo.
         *
         * CORREÇÃO: trago `PRO.CODGRUPOPROD` (subgrupo) e `GRU.CODGRUPAI`
         * (grupo pai) no SELECT e no GROUP BY, e resolvo os nomes adiante.
         */
        /**
         * FATURAMENTO COM A MESMA RÉGUA DA TABELA LOCAL — item d (04/12/2026)
         * ==================================================================
         * O DONO: "o % CMV do nível 2 está diferente do agrupamento dos itens
         * do nível 3 — SUÍNO 50,98% no nível 2 e 50,85% no nível 3".
         *
         * MEDIDO no SUÍNO, nov/26:
         *   VLRTOT − VLRDESC (esta consulta) ......... R$ 150.244,34
         *   rateio de VLRNOTA (tabela local, N2) ..... R$ 147.812,41
         *   diferença ................................. R$   2.431,93
         *
         * São DUAS réguas. `VLRTOT − VLRDESC` abate só o desconto do ITEM e
         * ignora o desconto dado no FECHAMENTO da nota (`VLRDESCTOT`), então
         * SUPERESTIMA o faturamento. O `VLRNOTA` é o valor líquido da nota, e
         * rateá-lo entre os itens por `VLRTOT` distribui o desconto total do
         * jeito certo.
         *
         * O nível 2 (e o card, e o nível 1) já usam o rateio de VLRNOTA. Este
         * nível 3 era o único fora da régua — por isso o subgrupo divergia.
         *
         * Agora os três níveis contam a MESMA história.
         */
        'SELECT PRO.CODPROD, PRO.DESCRPROD, ' +
        '  ROUND(SUM(ITE.VLRTOT * CAB.VLRNOTA / DECODE(CAB.VLRNOTA,0,1,' +
        '    (SELECT SUM(I2.VLRTOT) FROM TGFITE I2 WHERE I2.NUNOTA = CAB.NUNOTA))),2) FAT, ' +
        '  0 CUSTO, ' +
        '  ROUND(SUM(ITE.QTDNEG),2) QTD, COUNT(DISTINCT CAB.NUNOTA) CUP, ' +
        '  PRO.CODGRUPOPROD CODGRUPO, ' +
        '  NVL(GRU.CODGRUPAI, PRO.CODGRUPOPROD) CODGRUPAI ' +
        'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
        'LEFT JOIN TGFPRO PRO ON PRO.CODPROD = ITE.CODPROD ' +
        'LEFT JOIN TGFGRU GRU ON GRU.CODGRUPOPROD = PRO.CODGRUPOPROD ' +
        "WHERE CAB.TIPMOV = 'V' AND CAB.CODTIPOPER IN (1101, 1154, 1156) " +
        '  AND CAB.DTNEG >= ' +
        iniJ +
        ' AND CAB.DTNEG < ' +
        fimJ +
        condGrupo +
        filtroEmp +
        'GROUP BY PRO.CODPROD, PRO.DESCRPROD, PRO.CODGRUPOPROD, ' +
        'NVL(GRU.CODGRUPAI, PRO.CODGRUPOPROD)'
      )
    }

    const j1 = rodar(sqlJanela(ini, fim))
    if (j1.erro) return e.json(502, { ok: false, erro: 'produtos do mes: ' + j1.erro })
    const j2 = rodar(sqlJanela(iniAA, fimAA))
    const j3 = rodar(sqlJanela(iniMA, fimMA))

    const mapa = {}
    const absorver = function (res, sufixo) {
      if (res.erro || !res.rows) return
      for (const row of res.rows) {
        const cp = String(n(row[0]))
        if (!mapa[cp]) {
          mapa[cp] = {
            codprod: n(row[0]),
            produto: row[1] ? String(row[1]) : '(sem descricao)',
            /* grupo e subgrupo vindos do ERP (item a, 03/12/2026) */
            codgrupo: n(row[6]),
            codgrupai: n(row[7]),
            fat_mes: 0,
            fat_aa: 0,
            fat_ma: 0,
            custo_mes: 0,
            custo_aa: 0,
            custo_ma: 0,
            qtd_mes: 0,
            qtd_aa: 0,
            qtd_ma: 0,
            cup_mes: 0,
            cup_aa: 0,
            cup_ma: 0,
          }
        }
        const p = mapa[cp]
        p['fat_' + sufixo] = n(row[2]) || 0
        /**
         * CUSTO CALCULADO EM JS, DA TABELA LOCAL — 04/12/2026
         * ==================================================
         * A SQL devolve `0 CUSTO`. O valor real vem de `custoLocalGp`, que já
         * carrega `casafruti_custo` com a regra do mês (fechado → custo na
         * data; aberto → o mais recente).
         *
         * `custo = quantidade × cussemicm`, exatamente como a consulta fazia
         * antes — só que agora com o custo CERTO, e igual ao do caminho local.
         */
        /**
         * CUSTO POR PERÍODO, SEMPRE DA TABELA LOCAL — 04/12/2026
         * ====================================================
         * O mapa do mês filtrado é `custoLocalGp`; A.A e M.A usam o mapa do
         * próprio período, com a mesma regra de data (cacheado por ano/mês,
         * para não reler a tabela a cada produto).
         */
        const mapaCustoPeriodo =
          sufixo === 'aa'
            ? custoLocalGPorPeriodo(ano - 1, mes)
            : sufixo === 'ma'
              ? custoLocalGPorPeriodo(mes === 1 ? ano - 1 : ano, mes === 1 ? 12 : mes - 1)
              : custoLocalGp
        const custoUn = mapaCustoPeriodo[cp]
        p['custo_' + sufixo] = custoUn === undefined ? 0 : (n(row[4]) || 0) * custoUn
        p['qtd_' + sufixo] = n(row[4]) || 0
        p['cup_' + sufixo] = n(row[5]) || 0
        /* guarda o unitário para o fallback do custo gravado */
        if (custoUn !== undefined) p['un_' + sufixo] = custoUn
      }
    }
    absorver(j1, 'mes')
    absorver(j2, 'aa')
    absorver(j3, 'ma')

    /**
     * NOMES DE GRUPO NO CAMINHO DO ERP — item a (03/12/2026)
     * Uma consulta ao TGFGRU resolve todos os nomes de uma vez. Fazer por
     * produto seriam ~3 mil idas ao banco.
     */
    const nomeGrupoERP = {}
    try {
      const rGr = rodar('SELECT CODGRUPOPROD, DESCRGRUPOPROD FROM TGFGRU')
      if (!rGr.erro) {
        for (const row of rGr.rows || []) {
          nomeGrupoERP[n(row[0])] = String(row[1] || '')
        }
      }
    } catch (_) {}

    /**
     * CUSTO GRAVADO COMO REDE DE SEGURANÇA — 07/12/2026
     * ===============================================
     * O caminho ERP (`?forcar=1`) monta o custo pelo mapa lido de
     * `casafruti_custo`, que sofre com o volume de registros diários. Quando o
     * mapa não tem o produto, o R$ CMV sai 0 e o item cai na faixa 0% do
     * filtro de CMV — exatamente o sintoma que o dono reportou no T1.
     *
     * `casafruti_produto_metricas` já traz `custo` calculado com a MESMA
     * regra de data. Busco o unitário dele para os produtos que ficaram sem
     * custo e preencho antes de montar a resposta.
     */
    const faltaCusto = []
    for (const cp of Object.keys(mapa)) {
      const p0 = mapa[cp]
      if ((p0.custo_mes || 0) <= 0 && (p0.qtd_mes || 0) > 0) faltaCusto.push(cp)
    }
    if (faltaCusto.length) {
      const unitGravado = {}
      try {
        const tokG = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
        const urlG = String($secrets.get('PB_INSTANCE_URL') || '')
        const perG = String(ano) + String(mes).padStart(2, '0')
        for (let i0 = 0; i0 < faltaCusto.length; i0 += 40) {
          const bloco0 = faltaCusto.slice(i0, i0 + 40)
          const expr0 = bloco0
            .map(function (c0) {
              return 'codprod = ' + c0
            })
            .join(' || ')
          const fG =
            "periodo = '" + perG + "' && (" + expr0 + ')' + (empCod ? ' && codemp = ' + empCod : '')
          let pg0 = 1
          while (pg0 <= 6) {
            const rG = $http.send({
              url:
                urlG +
                '/api/collections/casafruti_produto_metricas/records?perPage=500&page=' +
                pg0 +
                '&fields=codprod,qtd,custo,custo_aa,custo_ma,qtd_aa,qtd_ma&filter=' +
                encodeURIComponent(fG),
              method: 'GET',
              headers: { Authorization: tokG },
              timeout: 40,
            })
            const its0 = (rG.json && rG.json.items) || []
            if (!its0.length) break
            for (const it0 of its0) {
              const k0 = String(it0.codprod)
              const q0 = Number(it0.qtd) || 0
              const c0 = Number(it0.custo) || 0
              if (!unitGravado[k0] && q0 > 0 && c0 > 0) unitGravado[k0] = c0 / q0
              const qa0 = Number(it0.qtd_aa) || 0
              const ca0 = Number(it0.custo_aa) || 0
              if (!unitGravado[k0 + '_aa'] && qa0 > 0 && ca0 > 0)
                unitGravado[k0 + '_aa'] = ca0 / qa0
              const qm0 = Number(it0.qtd_ma) || 0
              const cm0 = Number(it0.custo_ma) || 0
              if (!unitGravado[k0 + '_ma'] && qm0 > 0 && cm0 > 0)
                unitGravado[k0 + '_ma'] = cm0 / qm0
            }
            if (its0.length < 500) break
            pg0++
          }
        }
      } catch (_) {}
      for (const cp of faltaCusto) {
        const p0 = mapa[cp]
        const ug = unitGravado[String(cp)]
        if (ug && (p0.qtd_mes || 0) > 0) p0.custo_mes = ug * p0.qtd_mes
        const ua = unitGravado[String(cp) + '_aa']
        if (ua && (p0.qtd_aa || 0) > 0 && (p0.custo_aa || 0) <= 0) p0.custo_aa = ua * p0.qtd_aa
        const um = unitGravado[String(cp) + '_ma']
        if (um && (p0.qtd_ma || 0) > 0 && (p0.custo_ma || 0) <= 0) p0.custo_ma = um * p0.qtd_ma
      }
    }

    /**
     * R$ CMC POR PRODUTO — leitura do mapa, TAREFA CFAT c1/c2, 23/12/2026.
     * Chamada UMA vez por abertura do N3: a consulta é a mesma para qualquer
     * grupo aberto dentro do mês, e o resultado fica em cache.
     */
    const periodoCmc = String(ano) + String(mes).padStart(2, '0')
    const cmcProd = mapaCmcProduto(periodoCmc)

    /**
     * COMPLETA O N3 COM QUEM SO' TEVE ENTRADA — 24/12/2026.
     * ====================================================
     * O DONO: "Verifique se as demais colunas conferem a composicao
     * N3 -> N2 -> N1 -> N2 -> N3".
     *
     * CAUSA RAIZ MEDIDA: a lista do N3 sai de `sqlJanela`, que so' le VENDAS
     * (`TIPMOV='V' AND CODTIPOPER IN 1101,1154,1156`). Um produto que teve
     * ENTRADA no mes e nenhuma venda NAO ENTRA na lista — e o R$ CMC dele
     * existe e ja' esta' somado no N2.
     *
     * MEDIDO no ERP (nov/2026, grupo OUTROS 130000):
     *   produtos que venderam ...........     7
     *   produtos com entrada ............   368   R$ 1.758.646,98 / 935 NFs
     *   com entrada e SEM venda .........   364   <-- sumiam do N3
     *
     * E' o MESMO defeito que o N2 tinha, e a correcao segue a mesma regra:
     * completa-se a lista com quem tem CMC e nao vendeu, com as colunas de
     * venda ZERADAS (leitura fiel — ajuste/transferencia nao e' venda).
     *
     * O recorte e' pelo GRUPO aberto: o mapa de CMC cobre TODOS os grupos do
     * periodo, entao sem recorte o N3 de OUTROS listaria a rede inteira.
     */
    try {
      const gNum = Number(gid)
      if (!isNaN(gNum) && gNum > 0) {
        for (const cpC in cmcProd) {
          if (mapa[cpC]) continue
          const mC = cmcProd[cpC]
          const ehDoGrupo = Number(mC.codgrupai) === gNum || Number(mC.codgrupo) === gNum
          if (!ehDoGrupo) continue
          /**
           * Entra com a estrutura do produto e ZERO em venda/custo: sem venda
           * nao ha faturamento, quantidade vendida nem CMV. O R$ CMC e' o do
           * mapa, que e' o mesmo numerador do N2.
           */
          mapa[cpC] = {
            codprod: Number(cpC),
            produto: mC.descrprod || '(sem descricao)',
            codgrupo: Number(mC.codgrupo) || 0,
            codgrupai: Number(mC.codgrupai) || 0,
            fat_mes: 0,
            fat_aa: 0,
            fat_ma: 0,
            custo_mes: 0,
            custo_aa: 0,
            custo_ma: 0,
            qtd_mes: 0,
            qtd_aa: 0,
            qtd_ma: 0,
            cup_mes: 0,
            cup_aa: 0,
            cup_ma: 0,
            so_entrada: true,
          }
        }
      }
    } catch (_cN3) {
      try {
        console.log('[gp] completar N3 falhou: ' + String(_cN3).slice(0, 110))
      } catch (_) {}
    }

    const produtos = []
    for (const cp of Object.keys(mapa)) {
      const p = mapa[cp]
      const mesF = p.fat_mes
      const aaF = p.fat_aa
      const maF = p.fat_ma
      const cmvMes = mesF ? (p.custo_mes / mesF) * 100 : null
      const cmvAA = aaF ? (p.custo_aa / aaF) * 100 : null
      const cmvMA = maF ? (p.custo_ma / maF) * 100 : null
      const prMes = p.qtd_mes ? mesF / p.qtd_mes : null
      const prAA = p.qtd_aa ? aaF / p.qtd_aa : null
      const prMA = p.qtd_ma ? maF / p.qtd_ma : null
      const tkMes = p.cup_mes ? mesF / p.cup_mes : null
      const tkAA = p.cup_aa ? aaF / p.cup_aa : null
      const tkMA = p.cup_ma ? maF / p.cup_ma : null
      produtos.push({
        codprod: p.codprod,
        produto: p.produto,
        /**
         * GRUPO/SUBGRUPO NO CAMINHO DO ERP — item a (03/12/2026)
         * Sem estes três campos a tela mostrava produto sem classificação,
         * mesmo com o grupo existindo no cadastro.
         */
        codgrupo: p.codgrupo,
        codgrupai: p.codgrupai,
        grupo: nomeGrupoERP[p.codgrupai] || null,
        subgrupo: nomeGrupoERP[p.codgrupo] || null,
        faturamento_mes: round2(mesF),
        faturamento_aa: round2(aaF),
        faturamento_ma: round2(maF),
        var_aa: varPct(mesF, aaF),
        var_ma: varPct(mesF, maF),
        /* R$ de custo — item d (04/12/2026): rodapé soma valor, não % */
        custo_mes: round2(p.custo_mes),
        custo_aa: round2(p.custo_aa),
        custo_ma: round2(p.custo_ma),
        cmv_mes: round2(cmvMes),
        cmv_aa: round2(cmvAA),
        cmv_ma: round2(cmvMA),
        cmv_var_aa: varPct(cmvMes, cmvAA),
        cmv_var_ma: varPct(cmvMes, cmvMA),
        /**
         * CUSTO MÉDIO DO PRODUTO — item CFAT c / CMV c (08/12/2026)
         * =======================================================
         * O filtro "Mostrar só produtos sem custo" testa este campo. A rota
         * do nível 3 não o devolvia, então o filtro nunca casava e a tela não
         * mudava.
         *
         * `p.custo_mes` é o custo do produto no mês e `p.qtd_mes` a quantidade
         * vendida — a razão é o custo unitário médio. Sem quantidade, `null`
         * (produto não vendido não tem custo médio a exibir).
         */
        /**
         * CUSTO MÉDIO DO PRODUTO — declarado UMA vez só, aqui.
         * ====================================================
         * MEDIDO em 14/12/2026: este campo aparecia DUAS vezes no mesmo
         * literal (aqui com 5 casas e 17 linhas abaixo com 2 casas). O
         * segundo vencia por sobrescrita silenciosa — os dois davam o mesmo
         * número hoje só porque ambos derivam de `custo_mes / qtd_mes`. Se
         * alguém mudasse um, nada aconteceria e ninguém entenderia.
         *
         * Fica a versão de 2 casas (`round2`), que é a que a tela exibia.
         */
        qtd_mes: p.qtd_mes,
        cupons_mes: p.cup_mes,
        cupons_aa: p.cup_aa,
        cupons_ma: p.cup_ma,
        cupons_var_aa: varPct(p.cup_mes, p.cup_aa),
        cupons_var_ma: varPct(p.cup_mes, p.cup_ma),
        ticket_mes: round2(tkMes),
        ticket_aa: round2(tkAA),
        ticket_ma: round2(tkMA),
        ticket_var_aa: varPct(tkMes, tkAA),
        ticket_var_ma: varPct(tkMes, tkMA),
        preco_mes: round2(prMes),
        preco_aa: round2(prAA),
        preco_ma: round2(prMA),
        preco_var_aa: varPct(prMes, prAA),
        preco_var_ma: varPct(prMes, prMA),
        custo_medio_mes: p.qtd_mes ? round2(p.custo_mes / p.qtd_mes) : null,
        venda_media_mes: p.qtd_mes ? round2(mesF / p.qtd_mes) : null,
        custo_medio_aa: p.qtd_aa ? round2(p.custo_aa / p.qtd_aa) : null,
        venda_media_aa: p.qtd_aa ? round2(aaF / p.qtd_aa) : null,
        custo_medio_ma: p.qtd_ma ? round2(p.custo_ma / p.qtd_ma) : null,
        venda_media_ma: p.qtd_ma ? round2(maF / p.qtd_ma) : null,
        qtd_mes: p.qtd_mes,
        qtd_aa: p.qtd_aa,
        qtd_ma: p.qtd_ma,
        /**
         * R$ CMC E % CMC NO N3 — TAREFA CFAT c1/c2, 23/12/2026.
         * =================================================
         * `cmc_mes` = soma de TGFITE.VLRTOT das notas de ENTRADA do PRODUTO
         * no período. `cmc_pct_mes` = cmc_mes / faturamento_mes (R$ Mês).
         *
         * `null` (não 0) quando o produto não tem entrada no período: a tela
         * desenha "—", a mesma regra que o dono definiu em 22/12 para o N2.
         * Zero mentiria dizendo "não comprou nada", quando pode ser produto
         * comprado em outro mês e vendido deste.
         */
        cmc_mes: cmcProd[String(p.codprod)] ? round2(cmcProd[String(p.codprod)].cmc) : null,
        cmc_qtd_mes: cmcProd[String(p.codprod)] ? round2(cmcProd[String(p.codprod)].qtd) : null,
        cmc_nfs_mes: cmcProd[String(p.codprod)] ? cmcProd[String(p.codprod)].nfs : 0,
        cmc_pct_mes:
          cmcProd[String(p.codprod)] && mesF > 0
            ? round2((cmcProd[String(p.codprod)].cmc / mesF) * 100)
            : null,
        /** marca a linha que entrou so' por ter CMC (nao vendeu no mes) */
        so_entrada: p.so_entrada === true,
      })
    }
    produtos.sort(function (a, b) {
      return (b.faturamento_mes || 0) - (a.faturamento_mes || 0)
    })

    const outProd = {
      ok: true,
      empresa: 'Casafruti',
      grupo: gid,
      tipo: tipo,
      periodo: 'Mês ' + mm + '/' + ano,
      comparativos: { aa: 'mesmo mês de ' + (ano - 1), ma: mmMA + '/' + anoMA },
      /* `total` = tamanho da lista FINAL (já filtrada quando sem_custo=1) */
      total:
        String(q.sem_custo || '') === '1'
          ? produtos.filter(function (x) {
              const cm = x && x.custo_medio_mes
              if (cm === null || cm === undefined) return true
              return !(Number(cm) > 0.01)
            }).length
          : produtos.length,
      /**
       * NÍVEL 3 · SÓ PRODUTOS SEM CUSTO — 09/12/2026
       * ===========================================
       * O DONO mandou print: no nível 3, com "Mostrar só produtos sem custo"
       * marcado, a grade continuava exibindo produtos com "custo méd." > 0
       * (BUQUE 6 HASTES, 0,42 etc.).
       *
       * CAUSA: esta rota nunca recebeu o parâmetro — o filtro existia só no
       * front e o nível 3 não o aplicava sobre a lista da rota.
       *
       * Régua do dono: custo médio ≤ R$ 0,01 conta como sem custo.
       */
      produtos: enriquecerSeSemCusto(
        (function () {
          if (String(q.sem_custo || '') !== '1') return produtos
          return produtos.filter(function (x) {
            const cm = x && x.custo_medio_mes
            if (cm === null || cm === undefined) return true
            return !(Number(cm) > 0.01)
          })
        })(),
      ),
      cache: { hit: false },
    }

    if (produtos.length) {
      try {
        const col = $app.findCollectionByNameOrId('sankhya_cache')
        let rec = null
        try {
          rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chaveProd })
        } catch (_) {}
        if (rec) {
          rec.set('payload', JSON.stringify(outProd))
          rec.set('gerado_em', new DateTime().string())
          rec.set('status', 'ok')
          $app.save(rec)
        } else {
          const novo = new Record(col)
          novo.set('chave', chaveProd)
          novo.set('payload', JSON.stringify(outProd))
          novo.set('gerado_em', new DateTime().string())
          novo.set('status', 'ok')
          $app.save(novo)
        }
      } catch (_) {}
    }

    return e.json(200, outProd)
  },
  $apis.requireAuth(),
)
