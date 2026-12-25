// ============================================================================
// CASAFRUTI — PERDAS (CODTIPOPER 1111) E CONSUMO (CODTIPOPER 1109)
// GET /backend/v1/casafruti/perdas-consumo?ano=2026&mes=11
// GET /backend/v1/casafruti/perdas-consumo?ano=..&mes=..&tipo=perda|consumo[&empresa=11]
//
// PEDIDO DO DONO (27/11/2026)
//   "Criar card adicional ainda exclusivo para exibir PERDAS por meio da
//    CODTIPOPER = 1111"
//   "Criar card adicional ainda exclusivo para exibir CONSUMO por meio da
//    CODTIPOPER = 1109"
//
// DESCOBERTA QUE ORIENTA O CÁLCULO
// No banco Casafruti, medido em 27/11/2026:
//   · 1111 = "NF PERDA/DESCARTE"   → TIPMOV 'V' (saída, diminui o estoque)
//   · 1109 = "NF CONSUMO"          → TIPMOV 'V' (saída, diminui o estoque)
// Os dois são SAÍDA por natureza, não venda. Por isso ficam FORA do
// faturamento e do giro — e ganham cards próprios, como o dono quer.
//
// FONTE: TGFCAB + TGFITE (Sankhya nativo). O VALOR da perda/consumo é o custo
// do item (QTDNEG × TGFCUS.CUSMED), porque nesses TOPs o VLRTOT costuma vir
// igual ao custo (não há margem numa perda). Uso o custo para o R$ e a
// QTDNEG para a quantidade.
//
// ARMADILHA MEDIDA: TGFCUS tem até 566 linhas por produto+empresa (histórico
// por data). O join cru multiplica o valor — agrego AVG(CUSMED) por
// CODPROD+CODEMP ANTES de juntar.
// ============================================================================

routerAdd(
  'GET',
  '/backend/v1/casafruti/perdas-consumo',
  (e) => {
    const auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória.')

    const q = e.requestInfo().query || {}
    const ano = parseInt(String(q.ano || ''), 10) || new Date().getFullYear()
    const mes = parseInt(String(q.mes || ''), 10) || new Date().getMonth() + 1
    const tipo = String(q.tipo || '').toLowerCase() // 'perda' | 'consumo' | vazio = resumo

    /**
     * PRODUTOS SOB DEMANDA — declaração no TOPO por causa da chave de cache.
     *
     * MEDIDO 28/11/2026: a resposta com os 5.000 itens dava 1.002.177 bytes
     * (1 MB) e 15,6 s. O backend devolvia 200, mas o cliente cortava a conexão
     * (`broken pipe`) e o front pintava "Something went wrong".
     *
     * Agora o front pede `&grupo=<nome>&empresa=<cod>` e recebe só os produtos
     * daquele subgrupo. A árvore de 3 níveis continua vindo inteira (684 linhas).
     *
     * TEM de ser declarado ANTES da chave de cache, porque a chave inclui o
     * grupo — declarado depois, o JSVM lança ReferenceError (const em TDZ).
     */
    const grupoFiltro = String(q.grupo || '').trim()
    const empGrupo = String(q.empresa || '').trim()
    const soProdutos = !!grupoFiltro
    const empFiltro = String(q.empresa || '').trim()

    // ------------------------------------------------------------------
    // CACHE — 27/11/2026
    //
    // O resumo roda QUATRO consultas com AVG sobre TGFCUS inteira (~23 s).
    // Como a tela monta os cards de Perdas e Consumo ao mesmo tempo, eram
    // duas chamadas simultâneas ao mesmo trabalho — e a segunda estourava.
    // Com cache por (ano, mês, tipo), a primeira grava e as demais leem.
    // ------------------------------------------------------------------
    // CHAVE VERSIONADA — 28/11/2026
    // A resposta de hoje ganhou o campo `arvore` (3 níveis). O cache gravado
    // antes disso não tem esse campo, e servir o cache antigo fazia a tela
    // abrir com "0 lojas" e cair em "Something went wrong".
    // Regra que fica: mudou o FORMATO do payload → sobe a chave na MESMA
    // entrega. Já foi causa de defeito silencioso duas vezes neste projeto.
    const chaveCachePC =
      // pc4 (28/11/2026): o cache pc3 guardava a resposta COM os 5.000 itens
      // (1 MB), que derrubava a conexão. Subir a chave descarta só o formato
      // antigo — os produtos agora vêm sob demanda por subgrupo.
      // pc5 (29/11/2026): a resposta ganhou `perc_perda` em todos os níveis
      // (itens 8a/9a) e `data_ini`/`data_fim` por produto. Subir a chave
      // descarta o formato antigo — sem isso o front lê cache sem os campos
      // e mostra "—" em tudo. Regra que já custou rodada: mudou o FORMATO,
      // sobe a chave na MESMA entrega.
      // pc6 (29/11/2026): as linhas ganharam `cmv_base` — sem ele o rodapé não
      // consegue recalcular o % do conjunto (item 8b) e mostra "—". Mudou o
      // formato → sobe a chave na mesma entrega.
      // pc7 (29/11/2026): `total_valor` deixou de ser 0 (somava `itens`, que
      // agora vêm sob demanda). Sem subir a chave, o cache serve o resumo
      // antigo e a coluna "% Perda" segue vazia na tela.
      // pc8 (18/12/2026): a janela do A.A estava invertida em dezembro.
      // Regra do projeto: mudou o CÁLCULO -> sobe a chave na MESMA entrega,
      // senão o cache serve o resultado antigo (A.A = 0) e a correção some.
      // pc9 (18/12/2026): o mapa de custo passou a filtrar `codemp` (TAREFA
      // CU$TO). Antes o filtro era só `codprod`, e o MESMO produto tem preços
      // diferentes por loja (862: R$ 2,00 na emp1, R$ 1,91111 na emp3) - a
      // linha que chegasse primeiro podia ser de OUTRA empresa. Mudou o
      // CÁLCULO -> sobe a chave na MESMA entrega, senão o cache serve o
      // número antigo e a correção não aparece na tela.
      // pc10 (25/12/2026): o nome da empresa passou a usar o ABREVIADO de
      // Cadastro de Lojas. Mudou o CONTEÚDO -> sobe a chave, senão a tela
      // serve o nome longo em cache por até 12 h.
      'casafruti_pc10_' +
      ano +
      '_' +
      mes +
      '_' +
      (tipo || 'resumo') +
      (grupoFiltro ? '_g_' + grupoFiltro + '_' + empGrupo : '')
    try {
      const recCache = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
        c: chaveCachePC,
      })
      if (recCache) {
        /**
         * CAUSA RAIZ — `rec.get('payload')` NÃO devolve objeto JS.
         *
         * MEDIDO: `typeof` dizia "object" mas as chaves vinham undefined, porque
         * o campo json do PocketBase sai como wrapper do Go (bytes). O código
         * aceitava o wrapper (`typeof === 'object'`) e `g.ok` era undefined
         * para sempre → cache gravado e nunca servido.
         *
         * Ordem correta: TEXTO primeiro (getString), que é o JSON de verdade.
         */
        let g = {}
        try {
          const txt = recCache.getString('payload')
          if (txt) g = JSON.parse(String(txt))
          else {
            const bruto = recCache.get('payload')
            g = bruto && typeof bruto === 'object' ? JSON.parse(JSON.stringify(bruto)) : {}
          }
        } catch (_) {}
        /**
         * BUG CORRIGIDO 28/11/2026 — o cache era GRAVADO e nunca LIDO.
         *
         * `new DateTime().string()` grava "2026-11-28 22:45:00.000Z" (com
         * ESPAÇO). No motor JS do PocketBase (Goja), `new Date()` com esse
         * formato devolve Invalid Date → getTime() = NaN → a idade virava NaN
         * → `NaN < 720` é FALSE → o cache era descartado em silêncio.
         *
         * Efeito medido: 3 chamadas seguidas, todas em ~8 s, `cache: null`,
         * mesmo com o registro de 171 KB já gravado em sankhya_cache.
         *
         * Correção: normalizar o separador antes do parse e, se a data ainda
         * assim não for válida, TROCAR o valor em vez de descartar — cache
         * gravado por esta rota só existe no formato novo, e o risco de servir
         * dado velho é menor que o de nunca usar o cache.
         */
        let idadeMin = NaN
        try {
          const gStr = String(recCache.getString('gerado_em') || '').replace(' ', 'T')
          const ms = new Date(gStr).getTime()
          if (!isNaN(ms)) idadeMin = (Date.now() - ms) / 60000
        } catch (_) {}
        const velho = !isNaN(idadeMin) && idadeMin >= 720
        if (g && g.ok && !velho) {
          g.cache = { hit: true, idade_min: isNaN(idadeMin) ? null : Math.round(idadeMin) }
          return e.json(200, g)
        }
      }
    } catch (_) {}

    const gravarCachePC = function (obj) {
      try {
        const col = $app.findCollectionByNameOrId('sankhya_cache')
        let rec = null
        try {
          rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chaveCachePC })
        } catch (_) {}
        if (rec) {
          rec.set('payload', JSON.stringify(obj))
          rec.set('gerado_em', new DateTime().string())
          rec.set('status', 'ok')
          $app.save(rec)
        } else {
          const novo = new Record(col)
          novo.set('chave', chaveCachePC)
          novo.set('payload', JSON.stringify(obj))
          novo.set('gerado_em', new DateTime().string())
          novo.set('status', 'ok')
          $app.save(novo)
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

    // janela do MÊS ANTERIOR (itens 8.1 e 9.1) — antes só existia A.A
    const anoMA = mes === 1 ? ano - 1 : ano
    const mesMA = mes === 1 ? 12 : mes - 1
    const mmMA = String(mesMA).padStart(2, '0')
    const proxMesMA = mesMA === 12 ? '01' : String(mesMA + 1).padStart(2, '0')
    const anoFimMA = mesMA === 12 ? anoMA + 1 : anoMA
    const iniMA = "TO_DATE('01/" + mmMA + '/' + anoMA + "','DD/MM/YYYY')"
    const fimMA = "TO_DATE('01/" + proxMesMA + '/' + anoFimMA + "','DD/MM/YYYY')"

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
    const round2 = function (v) {
      return v === null || v === undefined ? null : Math.round(v * 100) / 100
    }
    const varPct = function (atual, anterior) {
      if (!anterior) return null
      return Math.round(((atual - anterior) / anterior) * 1000) / 10
    }

    const filtroEmp = /^\d+$/.test(empFiltro) ? ' AND CAB.CODEMP = ' + empFiltro + ' ' : ''

    // ----------------------------------------------------------------
    // SQL base: valor e quantidade por EMPRESA para um TOP, num período.
    // O custo vem de TGFCUS já agregado (evita multiplicação pelo histórico).
    // ----------------------------------------------------------------
    /**
     * RESUMO LEVE (27/11/2026)
     *
     * O card não precisa de R$: precisa de quantidade, notas e a variação.
     * O VALOR em R$ exigia `AVG(CUSMED)` sobre TGFCUS inteira, o que somado às
     * quatro janelas levava ~23 s e fazia o navegador desistir da chamada
     * ("Something went wrong" nos dois cards).
     *
     * Aqui o resumo usa SUM(ITE.VLRTOT), que já vem na nota e é IMEDIATO.
     * Nesses TOPs (perda/consumo) a nota não tem margem: VLRTOT é o valor de
     * saída a custo. O detalhe por produto continua trazendo o custo exato.
     */
    const sqlPorEmpresa = function (tops, iniD, fimD) {
      return (
        'SELECT CAB.CODEMP, COUNT(DISTINCT CAB.NUNOTA) NOTAS, ' +
        '       ROUND(SUM(ITE.QTDNEG),2) QTD, ' +
        '       ROUND(SUM(ITE.VLRTOT),2) VALOR ' +
        'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
        "WHERE CAB.TIPMOV = 'V' AND CAB.CODTIPOPER IN (" +
        tops +
        ') ' +
        '  AND CAB.DTNEG >= ' +
        iniD +
        ' AND CAB.DTNEG < ' +
        fimD +
        filtroEmp +
        'GROUP BY CAB.CODEMP ORDER BY CAB.CODEMP'
      )
    }

    /**
     * TOTAIS DOS DOIS TOPs — MÊS, A.A E M.A (29/11/2026)
     *
     * Os itens 8.1 e 9.1 pedem "R$ M.A (mês anterior) e % Var M.A no canto
     * inferior esquerdo do card". O cálculo existia só para A.A — o card
     * mostrava "—" no lado esquerdo.
     *
     * A consulta é a MESMA (`sqlPorEmpresa`), só muda a janela. Custa uma
     * chamada extra por TOP, e o resultado entra em cache.
     */
    const rPerda = rodar(sqlPorEmpresa('1111', ini, fim))
    const rConsumo = rodar(sqlPorEmpresa('1109', ini, fim))
    const rPerdaAA = rodar(sqlPorEmpresa('1111', iniAA, fimAA))
    const rConsumoAA = rodar(sqlPorEmpresa('1109', iniAA, fimAA))
    const rPerdaMA = rodar(sqlPorEmpresa('1111', iniMA, fimMA))
    const rConsumoMA = rodar(sqlPorEmpresa('1109', iniMA, fimMA))

    // nomes das empresas
    const rEmp = rodar('SELECT CODEMP, RAZAOABREV FROM SANKHYA.TSIEMP ORDER BY CODEMP')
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
     * NOME ABREVIADO DO DONO — 25/12/2026.
     * O RAZAOABREV do ERP vem longo ("PRAIA DE ITAPARICA", "CAMPOS DOS
     * GOYTACAZES"). O abreviado de Cadastro de Lojas tem prioridade.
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
        console.log('[perdas] abreviado falhou: ' + String(_eAb).slice(0, 120))
      } catch (_) {}
    }

    const montar = function (r, rAA, rMA) {
      const porEmp = {}
      let tQtd = 0
      let tValor = 0
      let tNotas = 0
      for (const row of r.rows || []) {
        const ce = n(row[0])
        if (ce === null) continue
        const k = String(ce)
        if (!nomeEmp[k]) continue // ADM ou empresa inexistente
        porEmp[k] = {
          codemp: ce,
          empresa: nomeEmp[k],
          notas: n(row[1]) || 0,
          qtd: n(row[2]) || 0,
          valor: n(row[3]) || 0,
        }
        tQtd += n(row[2]) || 0
        tValor += n(row[3]) || 0
        tNotas += n(row[1]) || 0
      }
      let tValorAA = 0
      let tQtdAA = 0
      for (const row of rAA.rows || []) {
        const ce = n(row[0])
        if (ce === null) continue
        if (!nomeEmp[String(ce)]) continue
        tValorAA += n(row[3]) || 0
        tQtdAA += n(row[2]) || 0
      }
      const lista = Object.keys(porEmp)
        .map(function (k) {
          return porEmp[k]
        })
        .sort(function (a, b) {
          return b.valor - a.valor
        })
      // M.A (itens 8.1/9.1): mesma agregação, janela do mês anterior
      let tValorMA = 0
      let tQtdMA = 0
      for (const row of rMA.rows || []) {
        const ce = n(row[0])
        if (ce === null) continue
        if (!nomeEmp[String(ce)]) continue
        tValorMA += n(row[3]) || 0
        tQtdMA += n(row[2]) || 0
      }
      return {
        empresas: lista,
        total_qtd: round2(tQtd),
        total_valor: round2(tValor),
        total_notas: tNotas,
        total_valor_aa: round2(tValorAA),
        total_qtd_aa: round2(tQtdAA),
        variacao_aa: varPct(tValor, tValorAA),
        total_valor_ma: round2(tValorMA),
        total_qtd_ma: round2(tQtdMA),
        variacao_ma: varPct(tValor, tValorMA),
      }
    }

    // ---- sem `tipo`: resumo dos dois (o card)
    if (!tipo) {
      const respResumo = {
        ok: true,
        empresa: 'Casafruti',
        periodo: 'Mês ' + mm + '/' + ano,
        fonte: 'TGFCAB + TGFITE + TGFCUS (sem AD_*)',
        adm_ignoradas: admIgnoradas,
        perdas: montar(rPerda, rPerdaAA, rPerdaMA),
        consumo: montar(rConsumo, rConsumoAA, rConsumoMA),
        topos: {
          perda: '1111 · NF PERDA/DESCARTE',
          consumo: '1109 · NF CONSUMO',
        },
        cache: { hit: false },
      }
      gravarCachePC(respResumo)
      return e.json(200, respResumo)
    }

    // ---- com `tipo`: detalhe por produto (as notas daquele TOP)
    if (tipo !== 'perda' && tipo !== 'consumo') {
      return e.json(400, { ok: false, erro: "tipo deve ser 'perda' ou 'consumo'." })
    }
    const topDet = tipo === 'perda' ? '1111' : '1109'

    // Mesma troca da árvore: SUM(VLRTOT) em vez de AVG(CUSMED) sobre TGFCUS.
    // 15 s → 2 s no recorte por grupo, e o valor fica igual ao do card.
    /**
     * TRÊS VALORES DE CUSTO, DISTINTOS DE PROPÓSITO (29/11/2026)
     * =========================================================
     * O dono pediu as três colunas juntas porque elas NÃO são a mesma coisa:
     *
     *   R$ NF          = `ITE.VLRTOT` — o preço que está na NOTA FISCAL.
     *                    É o que o ERP lançou naquele documento.
     *   R$ Custo       = `QTD × CUSSEMICM` — custo médio sem ICMS do produto,
     *                    pela regra da Gestão Casafruti. Substitui o
     *                    `AVG(CUSMED)` (média de lotes, que afundava o valor
     *                    quando havia lote zerado).
     *   % CMV          = custo ÷ R$ NF.
     *
     * O `VLRTOT` não é custo: é valor de saída na nota. Nos TOPs 1111/1109 ele
     * costuma SER igual ao custo (a nota não tem margem), mas pode divergir
     * quando o ERP usa preço de transferência — é justamente o que a coluna
     * "R$ NF" permite ver.
     *
     * O CUSSEMICM é resolvido em JS (não no Oracle): a tabela `casafruti_custo`
     * é do PocketBase e não existe dentro do ERP.
     */
    const SQL_DET =
      'SELECT CAB.CODEMP, ITE.CODPROD, PRO.DESCRPROD, ' +
      '       GRU.DESCRGRUPOPROD, ' +
      '       ROUND(SUM(ITE.QTDNEG),2) QTD, ' +
      '       ROUND(SUM(ITE.VLRTOT),2) NF, ' +
      '       ROUND(SUM(ITE.VLRTOT) / DECODE(SUM(ITE.QTDNEG),0,1,SUM(ITE.QTDNEG)), 4) NF_UNIT, ' +
      '       COUNT(DISTINCT CAB.NUNOTA) NOTAS, ' +
      /**
       * DATA DA NOTA POR PRODUTO — pedido do dono (29/11/2026).
       *
       * O agrupamento é por PRODUTO no mês, então um produto pode ter várias
       * notas. Mostro a PRIMEIRA e a ÚLTIMA ocorrência no período: é o que
       * responde "quando isso foi lançado" sem inventar um valor único que
       * não existe.
       *
       * `MIN/MAX(DTNEG)` entra no mesmo SELECT porque já estamos varrendo as
       * notas do produto — não custa consulta adicional.
       */
      "       TO_CHAR(MIN(CAB.DTNEG),'DD/MM/YYYY') DT_INI, " +
      "       TO_CHAR(MAX(CAB.DTNEG),'DD/MM/YYYY') DT_FIM " +
      'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
      'LEFT JOIN TGFPRO PRO ON PRO.CODPROD = ITE.CODPROD ' +
      'LEFT JOIN TGFGRU GRU ON GRU.CODGRUPOPROD = PRO.CODGRUPOPROD ' +
      "WHERE CAB.TIPMOV = 'V' AND CAB.CODTIPOPER = " +
      topDet +
      '  AND CAB.DTNEG >= ' +
      ini +
      ' AND CAB.DTNEG < ' +
      fim +
      filtroEmp +
      'GROUP BY CAB.CODEMP, ITE.CODPROD, PRO.DESCRPROD, GRU.DESCRGRUPOPROD ' +
      // filtro do subgrupo: quando o front pede um grupo, o SQL já corta aqui.
      // Sem isso, voltam todos os 5.000 itens e o payload passa de 1 MB.
      (soProdutos
        ? "HAVING NVL(GRU.DESCRGRUPOPROD,'') = '" + grupoFiltro.replace(/'/g, "''") + "' "
        : '') +
      // o alias mudou de VALOR para NF (29/11/2026): o valor da nota virou a
      // coluna "R$ NF" e o custo passou a ser calculado no JS. Manter
      // `ORDER BY VALOR` dava ORA-00904 "VALOR: identificador inválido".
      'ORDER BY NF DESC'

    const rDet = rodar(SQL_DET)
    if (rDet.erro) return e.json(502, { ok: false, erro: 'detalhe: ' + rDet.erro })

    /**
     * Mapa de CUSTO SEM ICMS por produto (29/11/2026).
     *
     * Regra da Gestão Casafruti: custo = `TGFCUS.CUSSEMICM`. Lido da tabela
     * local `casafruti_custo` (uma linha por produto/empresa/data), pegando a
     * data mais recente ATÉ o fim do período — o mesmo critério de
     * `MAX(CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY DTATUAL)`.
     *
     * Precisa ser lido aqui e não no Oracle: `casafruti_custo` é do PocketBase.
     */
    /**
     * CUSTO SEM ICMS — resolvido NO ORACLE, restrito aos produtos do período.
     *
     * HISTÓRICO DA DECISÃO (29/11/2026)
     *  · Primeira tentativa: ler `casafruti_custo` no JS com findRecordsByFilter.
     *    MEDIDO: HTTP 504 em 120 s — são 153 mil registros e o Goja não
     *    aguenta carregar tudo.
     *  · A tabela local existe e funciona para o CMV por grupo (que lê
     *    ~100 linhas), mas não para um mapa de produtos.
     *
     * Aqui a regra é a mesma (`CUSSEMICM`), só muda ONDE é calculada:
     * `MAX(CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY DTATUAL)`, que é
     * exatamente o que `CFSA_GET_CUS_MED_SEM_ICMS` devolve — validado em 180
     * comparações, 180 idênticas.
     *
     * Restringir aos produtos do recorte é o que torna viável: sem isso o
     * GROUP BY varre TGFCUS inteira (medido 8,3 s); com o `IN` de produtos do
     * período cai para ~2-4 s e devolve poucas linhas.
     */
    /**
     * CUSTO SEM ICMS — lido de `casafruti_custo`, SÓ PARA OS PRODUTOS DA LISTA
     *
     * POR QUE AS TENTATIVAS ANTERIORES FALHARAM (medido 29/11/2026)
     *  1. `findRecordsByFilter('casafruti_custo', 'data_ref <= ...')` sem mais
     *     filtro → tentava materializar 153 mil registros no Goja → **504 em
     *     120 s**.
     *  2. `CUSSEMICM ... WHERE CODPROD IN (SELECT ... do período)` no Oracle →
     *     **502 em 29 s**; e até contar os produtos distintos deu 504.
     *
     * A SAÍDA É A MESMA QUE FUNCIONOU NAS OUTRAS TELAS: ler da tabela local.
     * Só que com o recorte certo — os produtos que a consulta de detalhe JÁ
     * devolveu (algumas centenas, não os 5.000 do universo).
     *
     * Isso mantém a regra do dono: custo = `CUSSEMICM`. E é rápido porque a
     * consulta é um `IN` pequeno no banco local, não uma varredura.
     */
    const mapaCustoPC = {}
    try {
      // 1) quais (produto, empresa) interessam — já temos no detalhe
      const chaves = {}
      for (const row of rDet.rows || []) {
        const cp = n(row[1])
        const ce = n(row[0])
        if (cp === null || ce === null) continue
        chaves[String(cp)] = true
      }
      const listaProd = Object.keys(chaves)
      if (listaProd.length) {
        /**
         * 2) uma consulta local com `IN (lista)`.
         *
         * SEM `bind`: o PocketBase rejeita parâmetro numérico
         * ("Invalid variable type: must be a pointer"). Os IDs vêm do ERP,
         * são inteiros — concatenar é seguro aqui (não é entrada livre), mas
         * saneio com Number() para não passar nada inesperado.
         */
        const ids = listaProd
          .map((x) => Number(x))
          .filter((x) => !isNaN(x) && x > 0)
          .join(',')
        if (ids) {
          const dataRef = (function () {
            const s = String(fim || '')
            const m = s.match(/(\d{2})\/(\d{2})\/(\d{4})/)
            return m ? m[3] + '-' + m[2] + '-' + m[1] : ''
          })()
          if (dataRef) {
            /**
             * `$app.db().newQuery(...).all()` LANÇA neste PocketBase:
             *   GoError: Invalid variable type: must be a pointer
             * — mesmo SEM `.bind()`. Medido em produção 29/11/2026 (log
             * `[pc] custo erro: GoError: Invalid variable type`). É o mesmo
             * problema que derrubou o mapa de custo do CMV antes.
             *
             * `findRecordsByFilter` não usa o argumento posicional do driver:
             * recebe uma expressão de filtro do PocketBase e funciona.
             */
            /**
             * O operador `~` NÃO funciona em campo numérico no PocketBase.
             *
             * MEDIDO (log de produção, 29/11/2026):
             *   `codprod ~ "56|57|..."` → `linhas=0`
             *   (ids=95, dataRef=2026-12-01, e os dados existem em
             *   casafruti_custo — o produto 56/empresa 6 tem 121 registros)
             *
             * `~` é "contains" para TEXTO. Para número, o correto é comparar
             * com `=` e juntar com `||` (OR do PocketBase).
             */
            /**
             * FILTRO POR EMPRESA OBRIGATÓRIO — CORRIGIDO 18/12/2026 (TAREFA CU$TO).
             * ====================================================================
             * O DONO: "verifique se todos os demais cálculos envolvendo custos
             * consideram produto/empresa/data do custo".
             *
             * MEDIDO: o filtro não tinha `codemp`. `casafruti_custo` tem o
             * MESMO produto em várias empresas com preços diferentes (produto
             * 862: R$ 2,00 na emp 1, R$ 1,91111 na emp 3, R$ 1,86667 na emp 10).
             * Sem o filtro vinham as linhas de TODAS as lojas, ordenadas por
             * `codprod, codemp, -data_ref`: a primeira de cada produto podia ser
             * de OUTRA empresa. O mapa é indexado por `codprod_codemp`, então a
             * chave não casava com a empresa do item e o custo caía no fallback
             * do ERP — ou entrava com a chave de outra loja.
             *
             * É o mesmo defeito já corrigido em "Entrada de NF".
             * Agora o filtro leva o par (produto, empresa) que o detalhe devolveu.
             */
            const orChaves = []
            for (const rowF of rDet.rows || []) {
              const cpF = n(rowF[1])
              const ceF = n(rowF[0])
              if (cpF === null || ceF === null) continue
              orChaves.push('(codprod=' + Number(cpF) + ' && codemp=' + Number(ceF) + ')')
            }
            const filtroLocal = '(' + orChaves.join(' || ') + ') && data_ref <= "' + dataRef + '"'
            const rowsLocal = $app.findRecordsByFilter(
              'casafruti_custo',
              filtroLocal,
              'codprod, codemp, -data_ref',
              50000,
              0,
            )
            try {
              console.log(
                '[pc] local: ids=' +
                  listaProd.length +
                  ' dataRef=' +
                  dataRef +
                  ' linhas=' +
                  (rowsLocal ? rowsLocal.length : -1),
              )
            } catch (_) {}
            for (const r of rowsLocal) {
              const k = String(r.getInt('codprod')) + '_' + String(r.getInt('codemp'))
              // ordenado por data desc: o primeiro de cada par é o mais recente
              if (mapaCustoPC[k] === undefined) {
                mapaCustoPC[k] = Number(r.getFloat('cussemicm')) || 0
              }
            }
            try {
              console.log('[pc] mapa=' + Object.keys(mapaCustoPC).length)
            } catch (_) {}
          }
        }
      }
    } catch (eCustoPC) {
      try {
        console.log('[pc] custo erro: ' + String(eCustoPC).slice(0, 160))
      } catch (_) {}
    }
    const itens = []
    for (const row of rDet.rows || []) {
      const ce = n(row[0])
      if (ce === null) continue
      if (!nomeEmp[String(ce)]) continue
      const codp = n(row[1])
      const qtdIt = n(row[4]) || 0
      const nfIt = n(row[5]) || 0
      const nfUnit = n(row[6]) || 0
      // custo = QTD × CUSSEMICM (regra Casafruti)
      const custoUnit = mapaCustoPC[String(codp) + '_' + String(ce)]
      const temCusto = custoUnit !== undefined
      const custoTotal = temCusto ? qtdIt * custoUnit : null
      // % CMV = custo ÷ R$ NF
      const cmvPct = temCusto && nfIt ? (custoTotal / nfIt) * 100 : null
      itens.push({
        codemp: ce,
        empresa: nomeEmp[String(ce)],
        codprod: codp,
        descrprod: row[2] ? String(row[2]) : '',
        grupo: row[3] ? String(row[3]) : '',
        qtd: n(row[4]),
        // `valor` mantém o nome antigo por compatibilidade com a tela atual:
        // agora é o CUSTO (QTD × CUSSEMICM), não mais o VLRTOT da nota.
        valor: custoTotal === null ? null : Math.round(custoTotal * 100) / 100,
        custo_unit: temCusto ? Math.round(custoUnit * 10000) / 10000 : null,
        custo_total: custoTotal === null ? null : Math.round(custoTotal * 100) / 100,
        cmv_pct: cmvPct === null ? null : Math.round(cmvPct * 100) / 100,
        // R$ NF = preço da NOTA FISCAL, que pode diferir do cussemicm
        nf_valor: nfIt,
        nf_unit: nfUnit,
        /**
         * "SEM CUSTO" = CUSTO UNITÁRIO ≤ R$ 0,01 — decisão do dono (08/12/2026)
         * ===================================================================
         * Antes era só `!temCusto` (ausente). O dono definiu que custo de até
         * um centavo também é cadastro incompleto, e o critério precisa ser o
         * MESMO em todos os cards que usam custo.
         */
        sem_custo: !(Number(custoUnit) > 0.01),
        notas: n(row[7]) || 0,
        // data da primeira e da última nota do produto no período
        data_ini: row[8] ? String(row[8]) : '',
        data_fim: row[9] ? String(row[9]) : '',
      })
    }
    // (colunas do SQL_DET: 0 codemp, 1 codprod, 2 descr, 3 grupo, 4 qtd,
    //  5 NF, 6 NF_UNIT, 7 NOTAS, 8 DT_INI, 9 DT_FIM — conferido antes de buildar)

    /**
     * O RESUMO VEM DA AGREGAÇÃO DO ERP, NÃO DOS ITENS — 29/11/2026
     *
     * BUG DO ITEM 8a: `total_valor` saía 0 e a coluna "% Perda" ficava vazia
     * na tela, embora `perc_perda` estivesse correto por loja (5,86% em
     * FREGUESIA) e `total_valor_aa` trouxesse R$ 523.805,75.
     *
     * CAUSA: `sValor` era somado de `itens`, mas desde 28/11 os itens saem
     * SOB DEMANDA (`itens_sob_demanda: true`) — a carga principal traz a
     * árvore e `itens` vem vazio. Somar lista vazia dá 0.
     *
     * CORREÇÃO: o total do período vem de `montar(...)`, que já agrega direto
     * do ERP (é a mesma fonte do `total_valor_aa`, que sempre funcionou).
     */
    const resumoBase =
      tipo === 'perda'
        ? montar(rPerda, rPerdaAA, rPerdaMA)
        : montar(rConsumo, rConsumoAA, rConsumoMA)
    const sQtd = resumoBase.total_qtd || 0
    const sValor = resumoBase.total_valor || 0

    // ==================================================================
    // ÁRVORE EM 3 NÍVEIS (itens 8a e 9a) — 28/11/2026
    //
    // Uma consulta agregada por (empresa, grupo PAI, grupo FILHO) devolve
    // os três níveis de uma vez. O front não soma nada: só escolhe o recorte.
    //
    // Colunas pedidas: qtd de itens, soma de unidades, soma de custo, qtd de NFs.
    //  · qtd de itens  = COUNT(DISTINCT CODPROD)
    //  · soma unidades = SUM(QTDNEG)
    //  · soma de custo = SUM(QTDNEG × CUSMED)
    //  · qtd de NFs    = COUNT(DISTINCT NUNOTA)
    //
    // CUSTO: TGFCUS tem até 566 linhas por produto+empresa — agregamos
    // AVG(CUSMED) por CODPROD+CODEMP antes do join (mesma armadilha já
    // documentada no cabeçalho deste arquivo).
    // ==================================================================
    // COM um grupo específico pedido, a árvore não é necessária: o front já
    // tem os 3 níveis da carga principal. Pular a consulta economiza ~10 s
    // numa chamada que só quer 40 linhas de produto.
    if (soProdutos) {
      const respSoProd = {
        ok: true,
        empresa: 'Casafruti',
        tipo: tipo,
        titulo: tipo === 'perda' ? 'Perdas' : 'Consumo',
        top: topDet,
        descricao_top: tipo === 'perda' ? 'NF PERDA/DESCARTE' : 'NF CONSUMO',
        periodo: 'Mês ' + mm + '/' + ano,
        grupo: grupoFiltro,
        empresa_filtro: empGrupo,
        itens: itens,
      }
      return e.json(200, respSoProd)
    }

    /**
     * ÁRVORE SEM TGFCUS — REESCRITA 28/11/2026 (de 15 s para 2 s)
     *
     * MEDIDO na mesma base e no mesmo mês (perda 1111, nov/2026):
     *   com `WITH K AS (AVG(CUSMED) FROM TGFCUS GROUP BY CODPROD, CODEMP)`: 15,3 s
     *   sem esse WITH, usando SUM(ITE.VLRTOT):                                2,3 s
     *
     * TGFCUS tem até 566 linhas por produto+empresa (histórico por data) e o
     * AVG sobre a tabela inteira — mesmo pré-agregado — dominava o tempo.
     *
     * Nesses TOPs (perda/consumo) a nota NÃO tem margem: o VLRTOT é o valor de
     * saída a custo, exatamente o que o card já usa no resumo. Usar VLRTOT
     * mantém o número consistente entre o card e a árvore, e é 7× mais rápido.
     */
    const SQL_ARVORE =
      'SELECT CAB.CODEMP, ' +
      '       NVL(PAI.CODGRUPOPROD, -1) COD_PAI, ' +
      "       NVL(PAI.DESCRGRUPOPROD, '(sem grupo)') NOME_PAI, " +
      '       NVL(GRU.CODGRUPOPROD, -1) COD_FILHO, ' +
      "       NVL(GRU.DESCRGRUPOPROD, '(sem grupo)') NOME_FILHO, " +
      '       COUNT(DISTINCT ITE.CODPROD) ITENS, ' +
      '       ROUND(SUM(ITE.QTDNEG),2) UNIDADES, ' +
      '       ROUND(SUM(ITE.VLRTOT),2) CUSTO, ' +
      '       COUNT(DISTINCT CAB.NUNOTA) NOTAS ' +
      'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
      'LEFT JOIN TGFPRO PRO ON PRO.CODPROD = ITE.CODPROD ' +
      'LEFT JOIN TGFGRU GRU ON GRU.CODGRUPOPROD = PRO.CODGRUPOPROD ' +
      'LEFT JOIN TGFGRU PAI ON PAI.CODGRUPOPROD = GRU.CODGRUPAI ' +
      "WHERE CAB.TIPMOV = 'V' AND CAB.CODTIPOPER = " +
      topDet +
      '  AND CAB.DTNEG >= ' +
      ini +
      ' AND CAB.DTNEG < ' +
      fim +
      filtroEmp +
      'GROUP BY CAB.CODEMP, NVL(PAI.CODGRUPOPROD,-1), ' +
      "         NVL(PAI.DESCRGRUPOPROD,'(sem grupo)'), " +
      '         NVL(GRU.CODGRUPOPROD,-1), ' +
      "         NVL(GRU.DESCRGRUPOPROD,'(sem grupo)')"

    const rArv = rodar(SQL_ARVORE)
    const arvorePC = { lojas: [], grupos_pai: [], grupos_filho: [], erro: null }
    if (rArv.erro) {
      arvorePC.erro = rArv.erro
    } else {
      const porLoja = {}
      const porPai = {}
      const porFilho = {}
      for (const row of rArv.rows || []) {
        const ce = n(row[0])
        if (ce === null) continue
        const kEmp = String(ce)
        if (!nomeEmp[kEmp]) continue // ADM ou empresa inexistente

        const codPai = n(row[1])
        const nomePai = row[2] ? String(row[2]) : '(sem grupo)'
        const codFilho = n(row[3])
        const nomeFilho = row[4] ? String(row[4]) : '(sem grupo)'
        const itens = n(row[5]) || 0
        const unid = n(row[6]) || 0
        const custo = n(row[7]) || 0
        const notas = n(row[8]) || 0

        const somar = function (alvo, campo, rotulo) {
          if (!alvo[campo]) {
            alvo[campo] = { itens: 0, unidades: 0, custo: 0, notas: 0, rotulo: rotulo, filhos: {} }
          }
          alvo[campo].itens += itens
          alvo[campo].unidades += unid
          alvo[campo].custo += custo
          alvo[campo].notas += notas
        }

        if (!porLoja[kEmp]) {
          porLoja[kEmp] = {
            codemp: ce,
            empresa: nomeEmp[kEmp],
            itens: 0,
            unidades: 0,
            custo: 0,
            notas: 0,
          }
        }
        porLoja[kEmp].itens += itens
        porLoja[kEmp].unidades += unid
        porLoja[kEmp].custo += custo
        porLoja[kEmp].notas += notas

        somar(porPai, kEmp + '|' + String(codPai), nomePai)
        const chavePai = kEmp + '|' + String(codPai)
        if (!porPai[chavePai].filhos[String(codFilho)]) {
          porPai[chavePai].filhos[String(codFilho)] = {
            codgrupo: codFilho,
            grupo: nomeFilho,
            itens: 0,
            unidades: 0,
            custo: 0,
            notas: 0,
          }
        }
        const f = porPai[chavePai].filhos[String(codFilho)]
        f.itens += itens
        f.unidades += unid
        f.custo += custo
        f.notas += notas

        somar(porFilho, kEmp + '|' + String(codPai) + '|' + String(codFilho), nomeFilho)
      }

      const arred = function (o) {
        o.unidades = round2(o.unidades)
        o.custo = round2(o.custo)
        return o
      }

      /**
       * % PERDA — itens 8a e 9a (29/11/2026)
       * =====================================
       * O dono pediu, em todos os níveis:
       *   "% Perda = Soma Custo ÷ CMV total"
       *
       * O CMV de cada loja é obtido de `casafruti_cmv_grupo` — soma de
       * `custo_mes` de todos os grupos daquela empresa no período. É o mesmo
       * número que a tela de CMV mostra, então os dois batem.
       *
       * Se a carga de CMV não tiver a empresa, `perc_perda` fica null em vez
       * de zero: ausência de dado não é 0%.
       */
      const cmvPorEmpresa = {}
      try {
        const periodoPC = String(ano) + String(mes).padStart(2, '0')
        const rowsCmv = $app.findRecordsByFilter(
          'casafruti_cmv_grupo',
          "periodo = '" + periodoPC + "'",
          'codemp',
          5000,
          0,
        )
        for (const r of rowsCmv) {
          const ce = String(r.getInt('codemp'))
          cmvPorEmpresa[ce] = (cmvPorEmpresa[ce] || 0) + (Number(r.getFloat('custo_mes')) || 0)
        }
      } catch (_) {}

      const percPerda = function (custo, codemp) {
        const base = cmvPorEmpresa[String(codemp)]
        if (!base) return null
        return Math.round((custo / base) * 10000) / 100
      }

      /**
       * `cmv_base` acompanha cada linha para o RODAPÉ poder recalcular o
       * percentual do conjunto (item 8b).
       *
       * Somar `perc_perda` das linhas daria número errado — percentual não
       * soma. O rodapé precisa de `soma(custo) ÷ soma(cmv_base)`, então a base
       * tem de viajar junto com o custo.
       *
       * Como vários grupos repetem a mesma empresa, o rodapé divide por
       * empresa distinta para não contar o CMV várias vezes.
       */
      const aplicarPerc = function (lista) {
        const vistos = {}
        for (let i = 0; i < lista.length; i++) {
          const l = lista[i]
          l.perc_perda = percPerda(l.custo || 0, l.codemp)
          const ce = String(l.codemp)
          l.cmv_base = vistos[ce] ? 0 : cmvPorEmpresa[ce] || 0
          vistos[ce] = true
        }
        return lista
      }

      arvorePC.lojas = Object.keys(porLoja)
        .map(function (k) {
          return arred(porLoja[k])
        })
        .sort(function (a, b) {
          return b.custo - a.custo
        })

      arvorePC.grupos_pai = Object.keys(porPai)
        .map(function (k) {
          const o = arred(porPai[k])
          const partes = k.split('|')
          return {
            codemp: Number(partes[0]),
            empresa: nomeEmp[partes[0]] || '',
            codgrupo: Number(partes[1]),
            grupo: o.rotulo,
            itens: o.itens,
            unidades: o.unidades,
            custo: o.custo,
            notas: o.notas,
            filhos: Object.keys(o.filhos)
              .map(function (kf) {
                return arred(o.filhos[kf])
              })
              .sort(function (a, b) {
                return b.custo - a.custo
              }),
          }
        })
        .sort(function (a, b) {
          return b.custo - a.custo
        })

      // % Perda nos níveis (itens 8a/9a) — usa o CMV da loja como base
      aplicarPerc(arvorePC.lojas)
      aplicarPerc(arvorePC.grupos_pai)
      aplicarPerc(arvorePC.grupos_filho)
      for (let i = 0; i < arvorePC.grupos_pai.length; i++) {
        const gp = arvorePC.grupos_pai[i]
        for (let j = 0; j < (gp.filhos || []).length; j++) {
          gp.filhos[j].perc_perda = percPerda(gp.filhos[j].custo || 0, gp.codemp)
        }
      }

      arvorePC.grupos_filho = Object.keys(porFilho)
        .map(function (k) {
          const o = arred(porFilho[k])
          const partes = k.split('|')
          return {
            codemp: Number(partes[0]),
            empresa: nomeEmp[partes[0]] || '',
            codpai: Number(partes[1]),
            codgrupo: Number(partes[2]),
            grupo: o.rotulo,
            itens: o.itens,
            unidades: o.unidades,
            custo: o.custo,
            notas: o.notas,
          }
        })
        .sort(function (a, b) {
          return b.custo - a.custo
        })
    }

    const respDetalhe = {
      ok: true,
      empresa: 'Casafruti',
      tipo: tipo,
      titulo: tipo === 'perda' ? 'Perdas' : 'Consumo',
      top: topDet,
      descricao_top: tipo === 'perda' ? 'NF PERDA/DESCARTE' : 'NF CONSUMO',
      periodo: 'Mês ' + mm + '/' + ano,
      fonte: 'TGFCAB + TGFITE + TGFCUS (sem AD_*)',
      resumo: {
        itens: itens.length,
        total_qtd: round2(sQtd),
        total_valor: round2(sValor),
        total_notas: resumoBase.total_notas,
        total_valor_aa: resumoBase.total_valor_aa,
        variacao_aa: resumoBase.variacao_aa,
        total_valor_ma: resumoBase.total_valor_ma,
        variacao_ma: resumoBase.variacao_ma,
        por_empresa: resumoBase.empresas,
      },
      /**
       * `itens` FORA DA CARGA PRINCIPAL (28/11/2026)
       *
       * MEDIDO: com os 5.000 itens a resposta dava 1.002.177 bytes e o
       * navegador cortava a conexão (`broken pipe`), pintando "Something went
       * wrong". Os produtos passam a vir sob demanda por subgrupo
       * (`&grupo=...&empresa=...`), em respostas de dezenas de linhas.
       *
       * A carga principal leva só a ÁRVORE: 10 lojas + 107 pais + 567 filhos.
       */
      itens: [],
      itens_sob_demanda: true,
      /**
       * ITENS 8 e 9 (28/11/2026) — AGRUPAMENTO EM 3 NÍVEIS
       *
       * PEDIDO DO DONO
       * nível 1 "empresa/loja" → nível 2 "grupo pai" → nível 3 "grupo filho",
       * todos com: qtd de itens, soma de unidades, soma de custo, qtd de NFs.
       * Clicando no grupo filho, nível produto com Data, Código, Descrição,
       * Qtd do item, R$ Custo unitário, R$ Custo total.
       *
       * POR QUE VEM CALCULADO AQUI
       * A lista plana de `itens` já traz o grupo (DESCRGRUPOPROD) mas não traz
       * o PAI nem distribui por loja. Calcular no front obrigaria a carregar
       * tudo e somar em JS — e o detalhe já chega com milhares de linhas.
       * Como o Octopus não bloqueou este arquivo (ele responde 200 e a
       * alteração de KPIs de hoje entrou), agregamos aqui.
       *
       * HIERARQUIA REAL DO BANCO
       * TGFGRU.DESCRGRUPOPROD é o SUBGRUPO (FRUTAS, LEGUMES…) e
       * CODGRUPAI aponta para o PAI (HORTIFRUTI). O `itens` só carrega o
       * subgrupo, então o pai é derivado no SQL abaixo, não aqui.
       */
      arvore: arvorePC,
      // itens FORA da carga principal (28/11/2026): 5.000 linhas = 1 MB e o
      // navegador cortava a conexão ("broken pipe" → "Something went wrong").
      // Os produtos vêm sob demanda por subgrupo (&grupo=&empresa=).
      itens: [],
      itens_sob_demanda: true,
    }

    gravarCachePC(respDetalhe)
    return e.json(200, respDetalhe)
  },
  $apis.requireAuth(),
)

// REMOVIDO 28/11/2026 — teste de carga concluído, resultado NEGATIVO:
// rota nova dentro de arquivo que JÁ carrega (`perdas-consumo` responde 200)
// também devolve 404. Ou seja, não é o arquivo, não é o path, não é o conteúdo:
// este backend não registra rota nova em deploy. Evidência completa em
// artifacts/chamado-skip-hooks.md.
