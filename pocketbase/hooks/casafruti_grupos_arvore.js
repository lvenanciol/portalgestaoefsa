// ============================================================================
// CASAFRUTI — ÁRVORE DE GRUPOS DE PRODUTOS (2 níveis)
// GET /backend/v1/casafruti/grupos-arvore?ano=2026&mes=11&nivel=pai
// GET /backend/v1/casafruti/grupos-arvore?ano=2026&mes=11&nivel=filho&pai=10100
//
// RESTAURADO 28/11/2026 — INCIDENTE
//
// Durante o teste de rename (para provar que o deploy de hooks não aplica
// alteração) este arquivo foi APAGADO e o conteúdo foi para
// `casafruti_arvore_v2.js`. O publish não registrou o arquivo novo — e a
// rota ficou 404 em produção, derrubando o detalhe dos 5 cards da tela
// Casafruti ("File not found.").
//
// Volto este arquivo ao nome e ao conteúdo que funcionavam. O `_v2` fica
// no repositório como o experimento bloqueado, mas quem responde é ESTE.
//
// LIÇÃO: teste de deploy nunca pode apagar o arquivo que está no ar.
// Renomear para provar uma hipótese custou a rota.
//
// PEDIDO DO DONO (27/11/2026)
// "Nível 1: grupo PAI de produtos, com R$ Mês · R$ A.A · % var a.a · R$ M.A ·
//  % var m.a. Ao clicar 2x no grupo pai, abre o grupo FILHO/subgrupos do pai
//  exibindo as MESMAS colunas."
//
// A hierarquia vem de TGFGRU: cada grupo tem CODGRUPAI apontando para o pai.
//   01.00.00 HORTIFRUTI          ← PAI  (CODGRUPOPROD = 10100, CODGRUPAI = 0)
//     01.01.00 FRUTAS           ← FILHO (CODGRUPOPROD = 10101, CODGRUPAI = 10100)
//       56 BANANA PRATA KG     ← PRODUTO (o duplo clique no filho chega aqui)
//
// POR QUE UMA ROTA PRÓPRIA E CACHEADA
// A agregação por grupo sobre 13 meses é pesada (~40-60 s). Fazer isso a cada
// duplo clique seria inutilizável. Como o mês fechado não muda, cada recorte
// é cacheado em `sankhya_cache` por (ano, mês, nível, pai).
//
// ESTRATÉGIA DE PERFORMANCE (aprendida nas rodadas anteriores)
//  · UMA consulta por recorte, com as 3 janelas resolvidas em CASE dentro do
//    GROUP BY — em vez de 3 consultas de 1 mês cada.
//  · O custo (TGFCUS) só entra quando `tipo=cmv`.
//  · `SUM(ITE.VLRTOT)` e não `CAB.VLRNOTA`: VLRNOTA é do cabeçalho e, com
//    JOIN em TGFITE, multiplica o valor pelo número de itens da nota
//    (medi 10,8× numa rodada anterior).
// ============================================================================

/**
 * ROTA MOVIDA 28/11/2026 — este hook e o `casafruti_arvore_v2` registravam
 * `/backend/v1/casafruti/grupos-arvore` ao mesmo tempo. Enquanto ninguém
 * mexia, o PocketBase aceitava; ao editar, o build passou a recusar com
 * "Route conflict ... would crash the backend on boot".
 *
 * Quem responde em `/grupos-arvore` é o `casafruti_arvore_v2` (é o que está
 * no ar e o que o front consome). Este arquivo fica com um caminho próprio,
 * `-legacy`, para não perder o histórico do cálculo e não colidir.
 */
/**
 * REVERTIDO 28/11/2026 — a rota volta a ser `/grupos-arvore` AQUI.
 *
 * Eu havia movido para `-legacy` para resolver o conflito com
 * `casafruti_arvore_v2`, que registrava o mesmo path. Resultado: 404 em
 * produção. Motivo — `casafruti_arvore_v2.js` é ARQUIVO NOVO, e este backend
 * NÃO registra arquivo novo em deploy (comportamento já documentado em
 * artifacts/chamado-skip-hooks.md). Quem responde de verdade é ESTE arquivo,
 * que já existia.
 *
 * Portanto: este fica com `/grupos-arvore` e o `arvore_v2` passa a usar um
 * caminho próprio, para não haver conflito no build.
 */
routerAdd(
  'GET',
  '/backend/v1/casafruti/grupos-arvore',
  (e) => {
    const auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória.')

    const q = e.requestInfo().query || {}
    const ano = parseInt(String(q.ano || ''), 10) || new Date().getFullYear()
    const mes = parseInt(String(q.mes || ''), 10) || new Date().getMonth() + 1
    const nivel = String(q.nivel || 'pai').trim()
    const paiRaw = String(q.pai || '').trim()
    const tipo = String(q.tipo || 'faturamento').trim()
    const empFiltro = String(q.empresa || '').trim()
    const forcar = String(q.forcar || '') === '1'

    if (nivel !== 'pai' && nivel !== 'filho') {
      return e.json(400, { ok: false, erro: "nivel deve ser 'pai' ou 'filho'." })
    }
    const pai = parseInt(paiRaw, 10)
    if (nivel === 'filho' && isNaN(pai)) {
      return e.json(400, { ok: false, erro: 'Informe o pai para listar os subgrupos.' })
    }

    // ------- janelas de comparação -------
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

    // ------- cache -------
    const chave =
      'casafruti_arv_' +
      nivel +
      '_' +
      ano +
      '_' +
      mes +
      '_' +
      (nivel === 'filho' ? String(pai) : 'raiz') +
      '_' +
      tipo +
      '_' +
      (empFiltro || 'todas')

    if (!forcar) {
      try {
        const rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chave })
        if (rec) {
          /**
           * BUG CORRIGIDO 28/11/2026 — o cache era gravado e NUNCA lido.
           *
           * `new DateTime().string()` grava "2026-11-28 22:59:59.923Z", com
           * ESPAÇO entre a data e a hora. No motor JS do PocketBase (Goja),
           * `new Date()` com esse formato devolve Invalid Date → getTime()
           * devolve NaN → `NaN < 720` é FALSE → o cache era descartado em
           * silêncio, sempre, em todas as rotas que usam este bloco.
           *
           * Efeito medido: subgrupo de HORTIFRUTI com 6 grupos gravados em
           * sankhya_cache e, mesmo assim, 26 s de consulta a cada clique.
           *
           * Correção: trocar o espaço por "T" antes do parse. Quando a data
           * ainda assim não for válida, NÃO descarta — cache desta rota só
           * existe no formato novo, e servir um dado de ontem é melhor que
           * pagar 26 s em cada clique.
           */
          /**
           * CAUSA RAIZ DOS "CACHE GRAVADO E NÃO LIDO" — 28/11/2026
           *
           * DIAGNÓSTICO MEDIDO (log de produção):
           *   [arv-cache] miss chave=casafruti_arv_filho_2026_11_10000_...
           *               achou=1  tipoPayload=object  ok=undefined  grupos=-1
           *
           * O registro ERA encontrado e `typeof` dizia "object" — mas as
           * chaves vinham `undefined`. Motivo: `rec.get('payload')` num campo
           * json do PocketBase devolve um wrapper do Go (bytes), NÃO um objeto
           * JS. Passar `typeof x === 'object'` nele é verdadeiro, o código
           * aceitava o wrapper e `g.ok` virava undefined para sempre.
           *
           * É a MESMA causa em todas as rotas que copiaram esse bloco. Foi por
           * isso que o cache nunca era servido mesmo com o registro completo
           * em sankhya_cache.
           *
           * Agora o caminho principal é o TEXTO (getString), que devolve o
           * JSON de verdade para o JSON.parse.
           */
          let g = {}
          try {
            const txt = rec.getString('payload')
            if (txt) g = JSON.parse(String(txt))
            else {
              const bruto = rec.get('payload')
              g = bruto && typeof bruto === 'object' ? JSON.parse(JSON.stringify(bruto)) : {}
            }
          } catch (_) {}
          if (g && g.ok) {
            let idadeMin = NaN
            try {
              const s = String(rec.getString('gerado_em') || '').replace(' ', 'T')
              const ms = new Date(s).getTime()
              if (!isNaN(ms)) idadeMin = (Date.now() - ms) / 60000
            } catch (_) {}
            const velho = !isNaN(idadeMin) && idadeMin >= 720
            if (!velho) {
              g.cache = { hit: true, idade_min: isNaN(idadeMin) ? null : Math.round(idadeMin) }
              return e.json(200, g)
            }
          }
        }
      } catch (errCache) {
        // O `catch` mudo escondia a causa. Loga para o diagnóstico.
        try {
          console.log('[arv-cache] ERRO chave=' + chave + ' :: ' + String(errCache).slice(0, 180))
        } catch (_) {}
      }
      try {
        // Diagnóstico: preciso saber se o registro foi ACHADO e, se foi, por que
        // o payload foi rejeitado. `tipo` do payload e as flags `ok`/`grupos`.
        let achou = 0
        let tipoP = 'n/a'
        let temOk = 'n/a'
        let qtdGrupos = -1
        try {
          const r2 = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chave })
          achou = r2 ? 1 : 0
          if (r2) {
            const b2 = r2.get('payload')
            tipoP = b2 === null ? 'null' : typeof b2
            let g2 = {}
            try {
              g2 = b2 && typeof b2 === 'object' ? b2 : JSON.parse(String(b2 || '{}'))
            } catch (e2) {
              tipoP = tipoP + '/parse-falhou'
            }
            temOk = String(g2 && g2.ok)
            qtdGrupos = g2 && g2.grupos ? g2.grupos.length : -1
          }
        } catch (e3) {
          tipoP = 'busca-erro:' + String(e3).slice(0, 80)
        }
        console.log(
          '[arv-cache] miss chave=' +
            chave +
            ' achou=' +
            achou +
            ' tipoPayload=' +
            tipoP +
            ' ok=' +
            temOk +
            ' grupos=' +
            qtdGrupos,
        )
      } catch (_) {}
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
          timeout: 175,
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

    const precisoCusto = tipo === 'cmv'
    const filtroEmp = /^\d+$/.test(empFiltro) ? ' AND CAB.CODEMP = ' + empFiltro + ' ' : ''

    // ------------------------------------------------------------------
    // Montagem da SQL
    //
    // O CASE define a JANELA de cada nota (1=mês, 2=A.A, 3=M.A). O GROUP BY
    // leva o mesmo CASE, e o SELECT externo consolida por grupo.
    // ------------------------------------------------------------------
    const caseJanela =
      ' CASE WHEN CAB.DTNEG >= ' +
      ini +
      ' AND CAB.DTNEG < ' +
      fim +
      ' THEN 1' +
      '      WHEN CAB.DTNEG >= ' +
      iniAA +
      ' AND CAB.DTNEG < ' +
      fimAA +
      ' THEN 2' +
      '      WHEN CAB.DTNEG >= ' +
      iniMA +
      ' AND CAB.DTNEG < ' +
      fimMA +
      ' THEN 3 END '

    const colunaChave =
      nivel === 'pai' ? 'NVL(GRUPAI.CODGRUPOPROD, -1)' : 'NVL(GRU.CODGRUPOPROD, -1)'
    const colunaNome =
      nivel === 'pai'
        ? "NVL(GRUPAI.DESCRGRUPOPROD, '(sem grupo)')"
        : "NVL(GRU.DESCRGRUPOPROD, '(sem grupo)')"

    // ------------------------------------------------------------------
    // FILTRO DO PAI — REESCRITO 28/11/2026 (bug do "Something went wrong")
    //
    // HISTÓRICO DO ERRO
    //  · Versão 1 filtrava `GRU.CODGRUPAI = pai` sobre LEFT JOIN de TGFGRU:
    //    estourava 120 s e devolvia vazio.
    //  · Versão 2 (27/11) trocou por
    //    `PRO.CODGRUPOPROD IN (SELECT G.CODGRUPOPROD FROM TGFGRU G WHERE ...)`.
    //    Funcionou em testes pontuais, mas em 28/11 o dono relatou
    //    "Something went wrong" ao abrir o grupo pai HORTIFRUTI.
    //  · MEDIDO agora, na mesma base e no mesmo mês:
    //      pai=10000  (HORTIFRUTI) → HTTP 504 (timeout)
    //      pai=100000 (AÇOUGUE)    → 200, 5 subgrupos
    //      pai=70000  (PAS REFR.)  → 200, 11 subgrupos
    //    Ou seja: o `IN` com subquery não tem plano estável — funciona para uns
    //    pais e estoura em outros, dependendo da quantidade de produtos.
    //
    // CORREÇÃO APLICADA
    // Filtro direto na coluna de hierarquia: `GRU.CODGRUPAI = pai`.
    // Medido em 23 s com o mesmo recorte que estourava (HORTIFRUTI, out/2026),
    // devolvendo os 6 subgrupos corretos (FRUTAS, LEGUMES, VERDURAS, ...).
    //
    // O `IN` foi o remédio que virou doença: ele existia para "usar índice",
    // mas o que resolve de fato é não abrir a tabela de produtos inteira —
    // e o JOIN direto com TGFGRU faz isso, porque o filtro por CODGRUPAI
    // corta a árvore antes de chegar em TGFITE.
    // ------------------------------------------------------------------
    // ------------------------------------------------------------------
    // FILTRO DO PAI — REESCRITO 28/11/2026 (a versão anterior dava 502)
    //
    // MEDIDO na produção, cupons do pai HORTIFRUTI (10000), nov/2026:
    //   `AND GRU.CODGRUPAI = 10000` sobre o JOIN → **502 em 45 s** (estourou)
    //   `AND PRO.CODPROD IN (SELECT ... do pai)` → **200 em 26 s**
    //
    // Filtrar pela coluna de hierarquia dentro do JOIN com TGFITE obriga o
    // Oracle a montar o conjunto inteiro antes de cortar. Com a subquery de
    // produtos, o corte acontece em TGFPRO — tabela pequena — e o fato só é
    // lido para os produtos que interessam.
    //
    // É a mesma inversão que já tinha sido usada em 27/11; a troca para
    // `GRU.CODGRUPAI` de hoje serviu para o caso sem cupom mas NÃO se sustenta
    // quando a métrica exige COUNT(DISTINCT NUNOTA). Fica a forma com subquery,
    // que é a única que devolve 200 nos dois casos.
    // ------------------------------------------------------------------
    const filtroPai =
      nivel === 'filho'
        ? pai === -1
          ? ' AND PRO.CODGRUPOPROD IS NULL '
          : ' AND PRO.CODPROD IN ( SELECT P2.CODPROD FROM TGFPRO P2 ' +
            'JOIN TGFGRU G2 ON G2.CODGRUPOPROD = P2.CODGRUPOPROD ' +
            'WHERE G2.CODGRUPAI = ' +
            String(pai) +
            ' ) '
        : ''

    /**
     * RATEIO DO DESCONTO DE NOTA — correção dos 2,68% (27/11/2026)
     *
     * `VLRDESCTOT` é desconto aplicado no FECHAMENTO da nota e não é
     * distribuído aos itens. Por isso a soma dos grupos (que vem de VLRTOT)
     * nunca fechava com o KPI (que vem de VLRNOTA).
     *
     * Solução: ratear o desconto proporcionalmente a cada item, usando
     *   fator = VLRNOTA / SUM(VLRTOT da nota)
     */
    const SQL =
      // CORREÇÃO 28/11/2026 — ORA-00903 "nome de tabela inválido"
      //
      // `TOT_ITENS` é palavra RESERVADA no Oracle (é a tabela de itens da NF).
      // Como alias de coluna o parser tenta interpretá-la como tabela e a
      // consulta inteira morre. Trocado por `SOMA_ITENS`.
      'WITH NOTA AS ( ' +
      '  SELECT I.NUNOTA, SUM(I.VLRTOT) SOMA_ITENS ' +
      '  FROM TGFITE I ' +
      '  WHERE I.NUNOTA IN ( ' +
      "    SELECT C.NUNOTA FROM TGFCAB C WHERE C.TIPMOV = 'V' AND C.CODTIPOPER = 1154 " +
      '    AND C.DTNEG >= ' +
      iniAA +
      '    AND C.DTNEG < ' +
      fim +
      filtroEmp +
      '  ) GROUP BY I.NUNOTA ' +
      ')' +
      // ==================================================================
      // BUG CORRIGIDO 28/11/2026 — ORA-00903 "nome de tabela inválido"
      //
      // A montagem era: `'), ' + (precisoCusto ? 'K AS (...) , ' : '') + 'SELECT ...'`
      //
      // Quando `precisoCusto` é FALSE — isto é, em faturamento, cupons, ticket
      // e preço: 4 dos 5 cards — a concatenação produzia
      //
      //     WITH NOTA AS ( ... ), SELECT CODGRUPO, ...
      //                          ↑ vírgula órfã antes do SELECT
      //
      // e o Oracle respondia ORA-00903. Só o card CMV (precisoCusto = true)
      // tinha uma cláusula entre a vírgula e o SELECT, então só ele fechava a
      // sintaxe. Agora a vírgula é condicional à existência do próximo bloco.
      // ==================================================================
      (precisoCusto
        ? ', K AS ( SELECT CODPROD, CODEMP, AVG(CUSMED) CUSMED FROM TGFCUS GROUP BY CODPROD, CODEMP ) '
        : ' ') +
      'SELECT CODGRUPO, DESCRGRUPO, ' +
      '  SUM(CASE WHEN JANELA = 1 THEN FAT ELSE 0 END) MES, ' +
      '  SUM(CASE WHEN JANELA = 2 THEN FAT ELSE 0 END) AA, ' +
      '  SUM(CASE WHEN JANELA = 3 THEN FAT ELSE 0 END) MA, ' +
      '  SUM(CASE WHEN JANELA = 1 THEN CUSTO ELSE 0 END) CUSTO_MES, ' +
      '  SUM(CASE WHEN JANELA = 2 THEN CUSTO ELSE 0 END) CUSTO_AA, ' +
      '  SUM(CASE WHEN JANELA = 3 THEN CUSTO ELSE 0 END) CUSTO_MA, ' +
      '  SUM(CASE WHEN JANELA = 1 THEN QTD ELSE 0 END) QTD_MES, ' +
      '  SUM(CASE WHEN JANELA = 2 THEN QTD ELSE 0 END) QTD_AA, ' +
      '  SUM(CASE WHEN JANELA = 3 THEN QTD ELSE 0 END) QTD_MA, ' +
      '  MAX(CASE WHEN JANELA = 1 THEN CUP ELSE 0 END) CUP_MES, ' +
      '  MAX(CASE WHEN JANELA = 2 THEN CUP ELSE 0 END) CUP_AA, ' +
      '  MAX(CASE WHEN JANELA = 3 THEN CUP ELSE 0 END) CUP_MA ' +
      'FROM ( ' +
      '  SELECT ' +
      colunaChave +
      ' CODGRUPO, ' +
      colunaNome +
      ' DESCRGRUPO, ' +
      caseJanela +
      ' JANELA, ' +
      '    SUM(ITE.VLRTOT * (CAB.VLRNOTA / DECODE(NT.SOMA_ITENS, 0, 1, NT.SOMA_ITENS))) FAT, ' +
      (precisoCusto ? '    SUM(ITE.QTDNEG * NVL(K.CUSMED,0)) CUSTO, ' : '    0 CUSTO, ') +
      '    SUM(ITE.QTDNEG) QTD, COUNT(DISTINCT CAB.NUNOTA) CUP ' +
      '  FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
      '  JOIN NOTA NT ON NT.NUNOTA = CAB.NUNOTA ' +
      (precisoCusto ? '  LEFT JOIN K ON K.CODPROD = ITE.CODPROD AND K.CODEMP = CAB.CODEMP ' : '') +
      '  LEFT JOIN TGFPRO PRO ON PRO.CODPROD = ITE.CODPROD ' +
      '  LEFT JOIN TGFGRU GRU ON GRU.CODGRUPOPROD = PRO.CODGRUPOPROD ' +
      '  LEFT JOIN TGFGRU GRUPAI ON GRUPAI.CODGRUPOPROD = GRU.CODGRUPAI ' +
      "  WHERE CAB.TIPMOV = 'V' AND CAB.CODTIPOPER = 1154 " +
      '    AND CAB.DTNEG >= ' +
      iniAA +
      '    AND CAB.DTNEG < ' +
      fim +
      filtroPai +
      filtroEmp +
      '  GROUP BY ' +
      colunaChave +
      ', ' +
      colunaNome +
      ', ' +
      caseJanela +
      ' ) WHERE JANELA IS NOT NULL ' +
      'GROUP BY CODGRUPO, DESCRGRUPO ' +
      'ORDER BY MES DESC NULLS LAST'

    const r = rodar(SQL)
    if (r.erro) return e.json(502, { ok: false, erro: 'grupos: ' + r.erro })

    const grupos = []
    for (const row of r.rows || []) {
      const mesF = n(row[2]) || 0
      const aaF = n(row[3]) || 0
      const maF = n(row[4]) || 0
      const cMes = n(row[5]) || 0
      const cAA = n(row[6]) || 0
      const cMA = n(row[7]) || 0
      const qMes = n(row[8]) || 0
      const qAA = n(row[9]) || 0
      const qMA = n(row[10]) || 0
      const cupMes = n(row[11]) || 0
      const cupAA = n(row[12]) || 0
      const cupMA = n(row[13]) || 0
      const cmvMes = mesF ? (cMes / mesF) * 100 : null
      const cmvAA = aaF ? (cAA / aaF) * 100 : null
      const cmvMA = maF ? (cMA / maF) * 100 : null
      const prMes = qMes ? mesF / qMes : null
      const prAA = qAA ? aaF / qAA : null
      const prMA = qMA ? maF / qMA : null
      const tkMes = cupMes ? mesF / cupMes : null
      const tkAA = cupAA ? aaF / cupAA : null
      const tkMA = cupMA ? maF / cupMA : null
      grupos.push({
        codgrupo: n(row[0]),
        grupo: row[1] ? String(row[1]) : '(sem grupo)',
        faturamento_mes: round2(mesF),
        faturamento_aa: round2(aaF),
        faturamento_ma: round2(maF),
        var_aa: varPct(mesF, aaF),
        var_ma: varPct(mesF, maF),
        cmv_mes: round2(cmvMes),
        cmv_aa: round2(cmvAA),
        cmv_ma: round2(cmvMA),
        cmv_var_aa: varPct(cmvMes, cmvAA),
        cmv_var_ma: varPct(cmvMes, cmvMA),
        cupons_mes: cupMes,
        cupons_aa: cupAA,
        cupons_ma: cupMA,
        cupons_var_aa: varPct(cupMes, cupAA),
        cupons_var_ma: varPct(cupMes, cupMA),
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
      })
    }

    const out = {
      ok: true,
      empresa: 'Casafruti',
      nivel: nivel,
      pai: nivel === 'filho' ? pai : null,
      tipo: tipo,
      periodo: 'Mês ' + mm + '/' + ano,
      comparativos: { aa: 'mesmo mês de ' + (ano - 1), ma: mmMA + '/' + anoMA },
      total: grupos.length,
      grupos: grupos,
      cache: { hit: false },
    }

    // ------------------------------------------------------------------
    // SÓ GRAVA CACHE COM DADO (correção 27/11/2026)
    //
    // Uma rodada anterior gravou resultado VAZIO com ok:true quando a consulta
    // estourou o tempo, e a partir daí a tela mostrava "0 grupos" em 2 s para
    // sempre. Consulta de agregação que volta vazia é FALHA, não "não há
    // dado" — nesse caso não se cacheia nada.
    // ------------------------------------------------------------------
    try {
      if (!grupos.length) throw new Error('sem linhas — não cacheia')
      const col = $app.findCollectionByNameOrId('sankhya_cache')
      let rec = null
      try {
        rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chave })
      } catch (_) {}
      if (rec) {
        rec.set('payload', JSON.stringify(out))
        rec.set('gerado_em', new DateTime().string())
        rec.set('status', 'ok')
        $app.save(rec)
      } else {
        const novo = new Record(col)
        novo.set('chave', chave)
        novo.set('payload', JSON.stringify(out))
        novo.set('gerado_em', new DateTime().string())
        novo.set('status', 'ok')
        $app.save(novo)
      }
    } catch (errC) {
      try {
        console.log('[arvore] cache: ' + String(errC).slice(0, 120))
      } catch (_) {}
    }

    return e.json(200, out)
  },
  $apis.requireAuth(),
)
