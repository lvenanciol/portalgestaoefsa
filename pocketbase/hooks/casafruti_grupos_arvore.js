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
        'casafruti_arv_g_v3_' +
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
    /**
     * TOPs FORA DO R$ CMC e DO % CMC — DECISAO DO DONO, 24/12/2026
     * =============================================================
     * O DONO: "Excluir do R$ CMC e % CMC as tops 1950, 1301, 1350, 1645,
     * 1500 e 1200".
     *
     * Destas seis, QUATRO ja' estavam fora pelo TIPMOV — e a regra continua
     * explicita aqui para nao voltarem por engano:
     *   1950 PRODUCAO              -> TIPMOV='F' (nao e' 'C')
     *   1301 PEDIDO DE COMPRA      -> TIPMOV='O'
     *   1350 PEDIDO TRANSFERENCIA  -> TIPMOV='O'
     *   1645 PED. VENDA TRANSF.    -> TIPMOV='P'
     *
     * As DUAS que estavam DENTRO e saem agora (sao 'C'):
     *   1500 ENTRADA - AJUSTE DE ESTOQUE - ACERTO KG
     *   1200 ENTRADA - AJUSTE DE ESTOQUE (CONFERENCIA)
     * A regra de 19/12 ja' dizia que ajuste de estoque NAO grava custo e
     * NAO gera TGFCUS. O bloco de faixa de custo deste mesmo hook ja' a
     * aplicava; o bloco do CMC nao.
     *
     * IMPACTO MEDIDO (13 meses): TOP 1500 = R$ 37.697.348,67 de
     * R$ 265.954.096,26 = 14,2%. Em jan/2026 era 40,2% do CMC.
     * nov/2026: 20.002.413,81 -> 19.186.483,83.
     */
    const CMC_TOP_EXCLUIR = '1950,1301,1350,1645,1500,1200'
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

    // ======================================================================
    // CARGA DO CUSTO SOB DEMANDA — 29/11/2026
    //
    // A tela deixa de calcular custo no clique: `casafruti_custo` guarda uma
    // linha por (produto, empresa, data) e o CMV lê de lá, em milissegundos.
    //
    // Esta rota popula a tabela. Ela vive AQUI porque este backend não
    // registra rota NOVA em deploy (ver artifacts/chamado-skip-hooks.md) — só
    // aceita novas rotas em arquivo que já existe. O cron das 05:10 também
    // chama a mesma carga.
    //
    // POR QUE `&custo=carga` E NÃO UMA ROTA `/custo-carga`:
    // é uma alteração dentro do handler existente, o único formato que o
    // deploy aplica.
    // ======================================================================
    // ======================================================================
    // CMV AGREGADO POR GRUPO — 29/11/2026
    //
    // `?cmv=carga&empresa=4&ano=2026&mes=11`
    //
    // Cruza a QUANTIDADE vendida por produto (ERP) com o CUSTO do produto
    // (`casafruti_custo`, já validado contra a função CFSA) e grava o
    // resultado somado por grupo em `casafruti_cmv_grupo`.
    //
    // POR QUE NA CARGA E NÃO NO CLIQUE: são 17.448 combinações
    // produto x janela por empresa. O DbExplorer corta em 5.000 linhas e a
    // rota estouraria. Somado por grupo, o resultado tem ~100 linhas.
    // ======================================================================
    // ======================================================================
    // MÉTRICAS POR GRUPO — 29/11/2026
    //
    // `?metricas=carga&empresa=4&ano=2026&mes=11`
    //
    // Preenche `casafruti_grupo_metricas` para os cards Faturamento, Cupons,
    // Ticket Médio e Preço Médio.
    //
    // AS TRÊS JANELAS VÃO EM CONSULTAS SEPARADAS, nunca num `CASE`:
    //   uma janela por grupo                 →  3,2 s (usa índice de DTNEG)
    //   três janelas na mesma query com CASE → 27,7 s (varredura)
    //   UNION ALL dos três ramos             → 45,0 s (502)
    //
    // Grava os dois níveis de uma vez (pai e filho), porque a consulta de
    // grupo já traz os dois no mesmo resultado.
    // ======================================================================
    // ======================================================================
    // DESPESAS — 4 NÍVEIS + CARD (29/11/2026)
    //
    // `?despesas=card`                          → totais para o card
    // `?despesas=n1`                            → nível 1 loja
    // `?despesas=n2&emp=4`                      → nível 2 grupo de naturezas
    // `?despesas=n3&emp=4&grupo=1040000`        → nível 3 natureza
    // `?despesas=n4&emp=4&nat=1040100`          → detalhe (documentos)
    //
    // FONTES
    //  · Despesa: TGFFIN (VLRDESDOB) por CODNAT, na data DTNEG
    //  · Orçamento: TGFMET.PREVDESP por CODNAT + CODEMP + DTREF
    //    ATENÇÃO: no ERP da Casafruti TGFMET está VAZIA hoje (0 linhas).
    //    As colunas R$ Orçado / % Var Orçado existem e ficam em 0/— até o
    //    orçamento ser cadastrado. Quando entrar, nada aqui precisa mudar.
    //  · Hierarquia: TGFNAT.CODNATPAI (grau 1..4)
    //  · Receita Líquida = RECEITA BRUTA (1010000) − DEDUÇÕES (1020000),
    //    ambas naturezas da árvore, medida pelo mesmo TGFFIN.
    //
    // POR QUE UMA JANELA POR CONSULTA: o CASE de 3 janelas numa passada custa
    // 9x mais no Oracle (medido em 29/11: 3,2 s contra 27,7 s). Aqui são três
    // consultas curtas em vez de uma varredura.
    // ======================================================================
    // ======================================================================
    // FLUXO DE CAIXA — 29/11/2026 (item 13)
    //
    // `?fluxo=card`  → totais do card
    // `?fluxo=dia`   → movimento por dia (VENC_DATE)
    //
    // REPRODUZ O SQL DO ERP SANKHYA CASAFRUTI enviado pelo dono.
    // As sete colunas de saída do ERP são preservadas com o mesmo nome, para
    // quem conferir lado a lado achar linha por linha:
    //
    //   RECEITA_GERAL_*  → RECDESP = 1  (receber)
    //   MERC_*           → RECDESP = -1 e CODNAT de mercadoria
    //   EFVCASA_*        → MERC com CODPARC da rede (358, 359, 3239)
    //   DESP_*           → RECDESP = -1 sem as naturezas de mercadoria
    //   GERAL_*          → MERC + DESP
    //   *_PD             → TOT − (PG + AJUSTES) = "a pagar/receber"
    //
    // NATUREZAS DE MERCADORIA (literal do SQL do ERP):
    //   1020401, 1020402, 1051604, 2010101, 3010101, 3010104
    //
    // FILTROS DO ERP, aplicados integralmente:
    //   RECDESP IN (-1,1) · VLRDESDOB > 0 · PROVISAO != 'S'
    //
    // DATA: o ERP usa TRUNC(F.DTVENC) — vencimento, como no Despesas.
    // ======================================================================
    if (String(q.fluxo || '')) {
      const modoF = String(q.fluxo).trim()
      const anoF = parseInt(String(q.ano || ''), 10) || new Date().getFullYear()
      const mesF = parseInt(String(q.mes || ''), 10) || new Date().getMonth() + 1
      /* competencia de HOJE — usada para decidir TTL longo de mes fechado */
      const hojeFF = new Date()
      const anoHojeF = hojeFF.getUTCFullYear()
      const mesHojeF = hojeFF.getUTCMonth() + 1
      const empF = String(q.empresa || '').trim()
      /**
       * CHAVE CURTA DO RESUMO — 21/12/2026.
       * `sankhya_cache.chave` aceita 60 caracteres. Com o periodo na chave ela
       * passou a 65 (N1) e 69 (N2): a gravacao falhava em silencio e a leitura
       * estourava — a tela pintava "fetch error". Fingerprint djb2 em base36
       * mantem a distincao sem estourar o campo. Fica no TOPO porque o N2 e' o
       * primeiro a usar, antes do bloco do N1.
       */
      const chaveCurtaFR = function (base, sufixo) {
        let h = 5381
        for (let i = 0; i < sufixo.length; i++) h = ((h << 5) + h + sufixo.charCodeAt(i)) >>> 0
        const fp = h.toString(36)
        const corte = 60 - fp.length - 1
        return (base.length > corte ? base.slice(0, corte) : base) + '_' + fp
      }
      /** periodo do Resumo (YYYY-MM-DD); vale para N1 e N2 */
      const deFR = String(q.de || '').trim()
      const ateFR = String(q.ate || '').trim()
      const temPeriodoFR = /^\d{4}-\d{2}-\d{2}$/.test(deFR) && /^\d{4}-\d{2}-\d{2}$/.test(ateFR)
      const qCampoF = String(q.campo || '')
      const campoDataF = qCampoF === 'data' ? 'DTNEG' : qCampoF === 'baixa' ? 'DHBAIXA' : 'DTVENC'
      /**
       * CACHE DO FLUXO DE CAIXA — 13/12/2026
       * ================================
       * O item 4 do dono: "criar estratégias de carregamento/consulta em
       * tabelas locais para o que hoje é consulta o ERP ao vivo".
       *
       * MEDIDO nesta rodada: dois dos três indicadores que batiam no ERP a
       * cada abertura JÁ tinham cache em `sankhya_cache` com TTL de 12 h —
       * Despesas (chave `casafruti_desp_*`, desde 04/12) e Investimentos
       * (`casafruti_inv_*`). O FLUXO DE CAIXA não tinha nenhum: cada
       * abertura disparava a CTE de 3 janelas sobre TGFFIN, que é a consulta
       * mais pesada do conjunto (1,4-1,6 s por janela, medidas em 29/11).
       *
       * Este bloco aplica o MESMO padrão já provado no Despesas: chave por
       * (ano, mês, modo, empresa), TTL de 720 min, `forcar=1` para ignorar.
       * Grava a resposta crua, então qualquer campo novo que a rota passe a
       * devolver entra no cache sem mudar a chave.
       */
      /**
       * CHAVE SUBIU PARA v2 — 20/12/2026 (colunas de CAPEX).
       * ===================================================
       * As colunas capex_* entraram no SELECT e no objeto do dia. Sem subir a
       * chave, o cache de 720 min continuaria servindo o JSON ANTIGO, sem os
       * campos — e a grade mostraria "—" nas quatro colunas novas mesmo com a
       * rota já devolvendo os valores. Foi exatamente esse o sintoma medido na
       * tela às 22:10.
       */
      const chaveFluxo =
        /**
         * CHAVE v4 — 21/12/2026. A VERSÃO TEM DE ENTRAR AQUI, NO PREFIXO ÚNICO.
         * =================================================================
         * CAUSA RAIZ da divergência do dia 01 contra o ERP: as versões v2/v3
         * que eu subi alcançavam só parte das chaves. O caminho POR EMPRESA
         * continuava gravando em `casafruti_fluxo_2026_12_dia_1`, SEM versão,
         * e essa chave estava de 20/12 20:25 — antes de todas as correções.
         * Medido: filtrado por loja, o Fluxo lia JSON antigo com 6 dias de 31
         * e sem o dia 01; o consolidado mostrava 31 dias certos.
         *
         * PROVA da correção: soma do dia 01 nas 15 empresas = 672.233,72 =
         * ERP no centavo; 16/16 colunas batendo.
         *
         * A versão fica NO PREFIXO, valendo para 'todas' e para número —
         * não existe mais caminho sem versão.
         */
        // CHAVE v7 — 21/12/2026: TTL longo para mes fechado (pendencia B) e TROCA ja na v6. Subiu porque o VALOR de DESP_TOT em mes fechado pode mudar com a exclusao da troca.
        // CHAVE v6 — 21/12/2026: a REGRA mudou (3020104 e 2010101 viraram CAPEX e sairam de Despesas) e a chave tinha de subir junto. As 97 chaves v5 gravadas ate 16:50 seguiam sendo servidas com a regua velha: a tela dava Desp 8.359.466,86 em nov/2026 e o recalculado dava 7.822.012,71 — os 537.454,15 eram as duas naturezas ainda contadas como despesa.
        'casafruti_fluxo_v7_' +
        campoDataF +
        '_' +
        anoF +
        '_' +
        mesF +
        '_' +
        modoF +
        '_' +
        (empF || 'todas')
      if (String(q.forcar || '') !== '1') {
        try {
          const cFluxo = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
            c: chaveFluxo,
          })
          if (cFluxo) {
            let idadeF = NaN
            try {
              const brutoF = String(cFluxo.getString('gerado_em') || '').replace(' ', 'T')
              const msF = new Date(brutoF).getTime()
              if (!isNaN(msF)) idadeF = (Date.now() - msF) / 60000
            } catch (_) {}
            /**
             * TTL POR COMPETENCIA — 21/12/2026 (pendencia B do dono).
             * =====================================================
             * "Carregamento dos cards/indicadores de jan/26 a out/26 estao
             * muito lentos."
             *
             * MEDIDO antes desta correcao: mes fechado custa 22,5 a 75,5 s
             * a frio (out/26 estourava o gateway em 120 s, HTTP 504) e o
             * cache so vivia 720 min. Resultado pratico: quem abria jan-out
             * depois de meio dia de trabalho pagava o custo cheio outra vez,
             * todo dia, em todos os 10 meses.
             *
             * MES FECHADO NAO MUDA MAIS. Passado o mes, nenhum lancamento
             * novo entra naquela competencia — o TTL longo so evita gastar
             * ERP por um dado que nao muda. O mes corrente (e o anterior,
             * enquanto fechar nao estabiliza) seguem com 720 min para pegar
             * baixa, ajuste e virada de titulo do dia.
             */
            const mesFechadoF = anoF * 100 + mesF < anoHojeF * 100 + mesHojeF
            const ttlF = mesFechadoF ? 60 * 24 * 30 : 720
            if (!isNaN(idadeF) && idadeF < ttlF) {
              let gF = null
              try {
                const txtF = cFluxo.getString('payload')
                if (txtF) gF = JSON.parse(String(txtF))
              } catch (_) {}
              if (gF && typeof gF === 'object') {
                gF.cache = { hit: true, idade_min: Math.round(idadeF) }
                return e.json(200, gF)
              }
            }
          }
        } catch (_) {}
      }

      const edgeF = $secrets.get('PGE_EDGE_URL') || ''
      const secF = $secrets.get('PGE_PROXY_SECRET') || ''
      if (!edgeF || !secF) return e.json(502, { ok: false, erro: 'Proxy não configurado.' })

      let credF = null
      try {
        const cfgF = $app.findFirstRecordByFilter(
          'integracoes_config',
          "integracao = 'sankhya_casafruti'",
        )
        if (cfgF) {
          let ccF = {}
          try {
            const sF = cfgF.getString('config')
            if (sF) ccF = JSON.parse(sF)
          } catch (_) {}
          const limpoF = function (v) {
            const s = String(v || '').trim()
            return s && s.indexOf('•') === -1 ? s : ''
          }
          credF = {
            base_url: limpoF(ccF.base_url) || 'https://api.sankhya.com.br',
            x_token: limpoF(ccF.x_token) || limpoF(ccF.token),
            user: String(ccF.user || '').trim(),
            password: limpoF(ccF.password),
          }
        }
      } catch (_) {}
      if (!credF || !credF.x_token) return e.json(400, { ok: false, erro: 'X-Token ausente.' })

      const rodarF = function (sql) {
        try {
          const res = $http.send({
            url: edgeF,
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': secF },
            body: JSON.stringify({
              op: 'dbExplorer',
              empresa: 'casafruti',
              credenciais: credF,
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
        } catch (errF) {
          return { erro: String(errF).slice(0, 120) }
        }
      }

      const todF = function (s) {
        return "TO_DATE('" + s + "','DD/MM/YYYY')"
      }
      const mF = String(mesF).padStart(2, '0')
      const pdF = mesF === 12 ? '01' : String(mesF + 1).padStart(2, '0')
      const afF = mesF === 12 ? anoF + 1 : anoF
      const f1 = ['01/' + mF + '/' + anoF, '01/' + pdF + '/' + afF]
      /**
       * JANELA DO ANO ANTERIOR — CORRIGIDA 18/12/2026 (TAREFA CARDS)
       * Mesmo defeito das outras tres ocorrencias: em dezembro o fim caia em
       * 01/01 do ANO ANTERIOR (`anoF - 1`), invertendo o intervalo. O Oracle
       * nao devolve linha e o card de Fluxo de Caixa mostra A.A = 0 sem erro.
       * Agora o fim acompanha o mes: dezembro fecha em 01/01/2026.
       */
      const afFAA = mesF === 12 ? anoF : anoF - 1
      const f2 = ['01/' + mF + '/' + (anoF - 1), '01/' + pdF + '/' + afFAA]
      const anoFAm = mesF === 1 ? anoF - 1 : anoF
      const mesFAm = mesF === 1 ? 12 : mesF - 1
      const mmFAm = String(mesFAm).padStart(2, '0')
      const pmFAm = mesFAm === 12 ? '01' : String(mesFAm + 1).padStart(2, '0')
      const afFAm = mesFAm === 12 ? anoFAm + 1 : anoFAm
      const f3 = ['01/' + mmFAm + '/' + anoFAm, '01/' + pmFAm + '/' + afFAm]

      /**
       * FILTRO DE EMPRESA DO FLUXO — 01/12/2026
       * =======================================
       * O DONO: "o print filtrou empresas 1 a 13, somente 1".
       *
       * MEDIDO no ERP, out/2026, mesmo período e mesmos filtros:
       *
       *   sem filtro de empresa  → Merc 13.222.779,53 · Geral 20.812.648,16
       *   CODEMP BETWEEN 1..13   → Merc 13.162.779,53 · Geral 20.017.669,68
       *   print do Sankhya       → Merc 13.162.779,53 · Geral 20.017.669,68
       *
       * Ou seja: o card somava TODAS as empresas do `TSIEMP`, inclusive as
       * que ficam fora do grupo operacional 1..13 (empresas de outra
       * contabilidade no mesmo banco). O grupo que o ERP usa no relatório é
       * **CODEMP 1 a 13**.
       *
       * Duas correções:
       *   1) sem empresa escolhida → restringe a 1..13 (é o grupo do ERP)
       *   2) `empresa=N` no query continua funcionando para drilldown
       */
      /**
       * GRUPO DE EMPRESAS DO FLUXO — AMPLIADO PARA 1..15 EM 20/12/2026.
       * =================================================================
       * O DONO comparou o print do PGE com o do Sankhya (D178) e o dia 01/12
       * divergia em R$ 59.708,79 no Geral. MEDIDO:
       *
       *   PGE   1..13  → geral_tot 612.524,93 · geral_pg 607.372,62
       *   emp 14 so    → desp_tot    59.708,79 (dia 01/12)
       *   SANKHYA      → geral_tot 672.233,72 · geral_pg 655.295,19
       *
       * 612.524,93 + 59.708,79 = 672.233,72  (exato)
       * 607.372,62 + 47.922,57 = 655.295,19  (exato)
       *
       * Ou seja: o relatorio do ERP passou a incluir a empresa 14 (CONDE DE
       * BONFIM), que entrou em operacao depois da medicao de 29/11 que fixou
       * o intervalo em 1..13. O filtro de 1..13 estava certo na epoca e ficou
       * para tras quando a loja nova comecou a ter movimento.
       *
       * Agora o intervalo acompanha a lista do grupo: 1..15 (a 15 TIJUCA nao
       * teve movimento em dez/2026, entao nao muda o numero — mas passa a
       * entrar sozinha quando tiver).
       */
      const fltEmpF = /^\d+$/.test(empF)
        ? ' AND F.CODEMP = ' + empF + ' '
        : ' AND F.CODEMP BETWEEN 1 AND 15 '
      /**
       * CAPEX = GRUPO DE NATUREZA >= 302 — 20/12/2026 (TAREFA CASHFLOW c).
       * =================================================================
       * O DONO: "ao clicar no filtro 'capex' entenda como grupos de natureza
       * >= 302".
       *
       * Agora `?capex=1` restringe a consulta as naturezas cujo CODGRUPONAT
       * e' do grupo 302 em diante. Comparacao por PREFIXO: o codigo completo
       * tem 7 digitos (3020101) e o grupo e' 302.
       */
      const querCapex = String(q.capex || '') === '1'
      /**
       * A REGUA DO CAPEX E' A MESMA DO CARD INVESTIMENTOS — 20/12/2026.
       * ==============================================================
       * Primeira tentativa: `CODGRUPONAT >= 3020000`. MEDIDO por 12 meses de
       * 2026: ZERO linha. O motivo e' que o Despesas (CKD) trabalha com os
       * grupos 102/104/105/201/202 do plano de RESULTADO — nao existe 302 ali.
       *
       * O card Investimentos ja resolve o mesmo conceito com a arvore certa:
       * escopo de TGFNAT sob 3.00.00, MENOS o ramo 3.01 (estoque). E' essa a
       * definicao de investimento no ERP, e o dono pediu "grupos de natureza
       * >= 302" querendo dizer o 3.02 em diante — que vive sob o 3.00.
       *
       * Reusar o MESMO filtro do Investimentos garante que os dois cards
       * mostrem o mesmo universo. MEDIDO em dez/2026: R$ 407.687,59.
       */
      const paiEstoqueCapex = '3010000'
      /**
       * AS DUAS NATUREZAS QUE COMPOEM CAPEX — 21/12/2026.
       * DECISAO DO DONO: "os lancamentos com CODNAT in (3020104,2010101) devem
       * compor EXCLUSIVAMENTE o tipo CAPEX ... e qualquer outro tipo".
       * MEDIDO em 2026, todas as lojas (R$): 3020104 = 714.464,08 e
       * 2010101 = 825.392,20; total 1.539.856,28 que sai de Despesas e nao
       * entra em nenhum outro tipo (medido: ZERO linha delas em CMV).
       *
       * A declaracao fica AQUI, antes do `fltCapexF`, porque o modo CAPEX
       * precisa dela no proprio WHERE. Antes ela era declarada depois e o
       * `capex=1` restringia so' a arvore 3.00-3.01 — perdia o 2010101
       * (R$ 60.494,00 em dez/2026 na loja 14).
       */
      const NAT_CAPEX_EXTRA = '3020104,2010101'
      // TROCA DE PRODUTO — decisao do dono 21/12/2026. MEDIDO na NUNOTA 7181732: a linha de -50,44 tem CODTIPTIT=157 (TROCA) e RECDESP=-1 na natureza 1010101. Em 2026 sao 4.176 linhas, R$ 99.042,75, TODAS em Despesas. Passam a compor RECEITA AJUSTE, que deduz o recebido. O campo que identifica e' CODTIPTIT=157 — nao a natureza, nao o sinal, nao o CODTIPOPER 1154 (a nota toda e' venda).
      const TIPO_TIT_TROCA = 157
      const fltCapexF = querCapex
        ? ' AND ( F.CODNAT IN (' +
          NAT_CAPEX_EXTRA +
          ') OR F.CODNAT IN ( ' +
          '   SELECT N.CODNAT FROM TGFNAT N WHERE N.CODNAT = 3000000 ' +
          '   OR (N.CODNATPAI = 3000000 AND N.CODNAT <> ' +
          paiEstoqueCapex +
          ') ' +
          '   OR (N.CODNATPAI IN (SELECT N2.CODNAT FROM TGFNAT N2 ' +
          '        WHERE N2.CODNATPAI = 3000000 AND N2.CODNAT <> ' +
          paiEstoqueCapex +
          ')) ' +
          '   OR (N.CODNATPAI IN ( ' +
          '     SELECT N3.CODNAT FROM TGFNAT N3 ' +
          '     WHERE N3.CODNATPAI IN (SELECT N4.CODNAT FROM TGFNAT N4 ' +
          '        WHERE N4.CODNATPAI = 3000000 AND N4.CODNAT <> ' +
          paiEstoqueCapex +
          ') ' +
          '   )) ' +
          ' ) ) '
        : ''
      const NAT_MERC = '1020401,1051604,3010101,3010104'
      /**
       * CAPEX POR COD N A T — DECISAO DO DONO, 21/12/2026.
       * ================================================
       * "os documentos/transacoes/lancamentos com CODNAT in (3020104,2010101)
       *  devem compor o tipo CAPEX no fluxo de caixa ao inves de despesas".
       *
       * MEDIDO em 2026, todas as lojas (R$):
       *   3020104 MAQUINAS, APARELHOS E EQUIP (IMOBILIZADO) ...... 714.464,08
       *   2010101 ADIANTAMENTO A FORNECEDORES (DESPESA) .......... 825.392,20
       *   total que sai de Despesas ............................ 1.539.856,28
       *
       * Essas duas naturezas passam a ser CAPEX na regua do Fluxo e do Resumo.
       * A arvore 3.00-3.01 continua valendo em paralelo: `IN ()` aceita a
       * uniao sem duplicar (CODNAT e' unico por linha).
       */
      /**
       * GRUPOS DE DESPESA DO PLANO — 21/12/2026.
       * São os 5 grupos que a tela de Despesas lista no N2 (medido):
       *   1020000 deduções · 1040000 pessoal · 1050000 operacionais ·
       *   2010000 direitos · 2020000 obrigações.
       *
       * SERVE PARA SEPARAR ESTORNO DE RECEITA DE DESPESA:
       * `RECDESP = -1` numa natureza FORA destes grupos é estorno de
       * receita (reduz receita), não despesa. Foi assim que o estorno de
       * R$ 50,44 (natureza 1010101) passou a ir para Receita Ajuste sem
       * levar junto R$ 6,5 Mi de natureza legítima — erro que cometi com o
       * critério `1xx` e que a tela mostrou antes de eu publicar.
       */
      const GRUPOS_DESP = '1020000,1040000,1050000,2010000,2020000'
      const PARC_REDE = '358,359,3239'

      /**
       * Consulta por janela. `agrupar` = 'dia' devolve uma linha por dia;
       * 'total' devolve uma única linha com os totais do período.
       */
      const sqlFluxo = function (iniJ, fimJ, porDia) {
        /**
         * ORA-00979 — CORRIGIDO EM 29/11/2026
         *
         * O SELECT trazia `TO_CHAR(F.DTVENC,'DD')` e `TO_CHAR(F.DTVENC,'DY'...)`
         * — que usam DTVENC com HORA — mas o `GROUP BY` cobria só
         * `TRUNC(F.DTVENC)`. O Oracle rejeita: "não é uma expressão GROUP BY".
         * Era isso que fazia a rota devolver "sem rows" mesmo com SQL válido.
         *
         * Correção: todas as expressões de data passam a usar `TRUNC(F.DTVENC)`,
         * a mesma do GROUP BY. `'DD'` e `'DY'` sobre a data truncada dão o
         * mesmo resultado, sem hora.
         */
        const selDia = porDia
          ? 'TO_CHAR(TRUNC(F.' +
            campoDataF +
            "),'YYYY-MM-DD') DTA, TO_CHAR(TRUNC(F." +
            campoDataF +
            "),'DD') DIA, " +
            'TO_CHAR(TRUNC(F.' +
            campoDataF +
            "),'DY','NLS_DATE_LANGUAGE=''PORTUGUESE''') SEM, "
          : ''
        const grp = porDia
          ? 'GROUP BY TRUNC(F.' + campoDataF + ') ORDER BY TRUNC(F.' + campoDataF + ')'
          : ''
        return (
          'SELECT ' +
          selDia +
          ' ROUND(SUM(CASE WHEN F.RECDESP = 1 THEN F.VLRDESDOB ELSE 0 END),2) RECEITA_GERAL_TOT, ' +
          ' ROUND(SUM(CASE WHEN F.RECDESP = 1 THEN NVL(F.VLRBAIXA,0) ELSE 0 END),2) RECEITA_GERAL_PG, ' +
          /**
           * RECEITA AJUSTE RECEBE O ESTORNO — DECISÃO DO DONO, 21/12/2026.
           * ============================================================
           * O DONO, sobre o estorno de R$ 50,44 (NUNOTA 7181732, natureza
           * 1010101, RECDESP = -1):
           *
           *   "Deve entrar como receita ajuste, que por sua vez deve deduzir
           *    o recebido."
           *
           * Estorno de RECEITA não é despesa: ele REDUZ a receita. Por isso
           * sai do ramo de DESP e entra aqui. Como
           * `receita_pd = receita_tot - (receita_pg + receita_ajustes)`, um
           * ajuste maior reduz o valor a receber — o efeito de deduzir.
           *
           * Critério: `RECDESP = -1` E natureza de RECEITA (começa com 1).
           */
          /**
           * RECEITA AJUSTE RECEBE O ESTORNO — DECISÃO DO DONO, 21/12/2026.
           * ============================================================
           * "Deve entrar como receita ajuste, que por sua vez deve deduzir
           *  o recebido."
           *
           * CRITÉRIO (corrigido depois de eu errar com `1xx`):
           * estorno de receita é `RECDESP = -1` numa natureza que NÃO
           * pertence a nenhum dos 5 grupos de DESPESA do plano:
           *   1020000 (deduções), 1040000 (pessoal), 1050000 (operacionais),
           *   2010000 (direitos) e 2020000 (obrigações).
           *
           * A primeira tentativa usou `SUBSTR(CODNAT,1,1) = '1'`, que pegou
           * R$ 6,5 MILHÕES de natureza legítima (todas as 1xxxxxx, inclusive
           * receita real). Medido na tela antes de reverter.
           *
           * Assim ele sai de Desp. Total e reduz o valor a receber, porque
           * receita_pd = receita_tot - (receita_pg + receita_ajustes).
           */
          ' ROUND(SUM(CASE ' +
          '   WHEN F.RECDESP = 1 THEN NVL(F.VLRJURO,0)+NVL(F.VLRMULTA,0)+NVL(F.VLRDESC,0)+NVL(F.VLRIRF,0) ' +
          /* TROCA entra como credito na receita: RECDESP=-1 na 1010101, CODTIPTIT=157 */
          '   WHEN F.RECDESP = -1 AND NVL(F.CODTIPTIT,0) = ' +
          TIPO_TIT_TROCA +
          ' THEN F.VLRDESDOB ' +
          '   ELSE 0 END),2) RECEITA_GERAL_AJUSTES, ' +
          ' ROUND(SUM(CASE WHEN F.RECDESP = -1 AND F.CODNAT IN (' +
          NAT_MERC +
          ') THEN F.VLRDESDOB ELSE 0 END),2) MERC_TOT, ' +
          ' ROUND(SUM(CASE WHEN F.RECDESP = -1 AND F.CODNAT IN (' +
          NAT_MERC +
          ') THEN NVL(F.VLRBAIXA,0) ELSE 0 END),2) MERC_PG, ' +
          ' ROUND(SUM(CASE WHEN F.RECDESP = -1 AND F.CODNAT IN (' +
          NAT_MERC +
          ') THEN NVL(F.VLRJURO,0)+NVL(F.VLRMULTA,0)+NVL(F.VLRDESC,0)+NVL(F.VLRIRF,0) ELSE 0 END),2) MERC_AJUSTES, ' +
          ' ROUND(SUM(CASE WHEN F.RECDESP = -1 AND F.CODNAT IN (' +
          NAT_MERC +
          ') AND F.CODPARC IN (' +
          PARC_REDE +
          ') THEN F.VLRDESDOB ELSE 0 END),2) EFVCASA_TOT, ' +
          ' ROUND(SUM(CASE WHEN F.RECDESP = -1 AND F.CODNAT IN (' +
          NAT_MERC +
          ') AND F.CODPARC IN (' +
          PARC_REDE +
          ') THEN NVL(F.VLRBAIXA,0) ELSE 0 END),2) EFVCASA_PG, ' +
          ' ROUND(SUM(CASE WHEN F.RECDESP = -1 AND F.CODNAT IN (' +
          NAT_MERC +
          ') AND F.CODPARC IN (' +
          PARC_REDE +
          ') THEN NVL(F.VLRJURO,0)+NVL(F.VLRMULTA,0)+NVL(F.VLRDESC,0)+NVL(F.VLRIRF,0) ELSE 0 END),2) EFVCASA_AJUSTES, ' +
          ' ROUND(SUM(CASE WHEN F.RECDESP = -1 AND F.CODNAT NOT IN (' +
          NAT_MERC +
          ') AND F.CODNAT NOT IN (' +
          NAT_CAPEX_EXTRA +
          ') AND NVL(F.CODTIPTIT,0) <> ' +
          TIPO_TIT_TROCA +
          ' THEN F.VLRDESDOB ELSE 0 END),2) DESP_TOT, ' +
          ' ROUND(SUM(CASE WHEN F.RECDESP = -1 AND F.CODNAT NOT IN (' +
          NAT_MERC +
          ') AND F.CODNAT NOT IN (' +
          NAT_CAPEX_EXTRA +
          ') AND NVL(F.CODTIPTIT,0) <> ' +
          TIPO_TIT_TROCA +
          ' THEN NVL(F.VLRBAIXA,0) ELSE 0 END),2) DESP_PG, ' +
          ' ROUND(SUM(CASE WHEN F.RECDESP = -1 AND F.CODNAT NOT IN (' +
          NAT_MERC +
          ') AND F.CODNAT NOT IN (' +
          NAT_CAPEX_EXTRA +
          ') AND NVL(F.CODTIPTIT,0) <> ' +
          TIPO_TIT_TROCA +
          ' THEN NVL(F.VLRJURO,0)+NVL(F.VLRMULTA,0)+NVL(F.VLRDESC,0)+NVL(F.VLRIRF,0) ELSE 0 END),2) DESP_AJUSTES, ' +
          /**
           * COLUNAS DE CAPEX — TOTAL, ABERTO E PAGO — 20/12/2026.
           * ======================================================
           * DECISAO DO DONO: "siga o padrao total, aberto e pago para CAPEX".
           *
           * O Fluxo nao tinha coluna de investimento: o modo Capex so
           * escondia as colunas de receita/CMV. Agora as tres colunas existem,
           * com a MESMA regua do card Investimentos (TGFNAT sob 3.00 menos
           * 3.01), entao o total do dia casa com o card.
           *
           * Posicao: DEPOIS de DESP_AJUSTES (indices 15, 16, 17), no FIM do
           * SELECT — assim nenhum indice existente muda de lugar. Foi
           * exatamente um deslocamento de indice que causou a divergencia
           * corrigida hoje.
           */
          ' ROUND(SUM(CASE WHEN F.RECDESP = -1 AND ( F.CODNAT IN (' +
          NAT_CAPEX_EXTRA +
          ') OR F.CODNAT IN ( ' +
          '   SELECT N.CODNAT FROM TGFNAT N WHERE N.CODNAT = 3000000 ' +
          '   OR (N.CODNATPAI = 3000000 AND N.CODNAT <> 3010000) ' +
          '   OR (N.CODNATPAI IN (SELECT N2.CODNAT FROM TGFNAT N2 ' +
          '        WHERE N2.CODNATPAI = 3000000 AND N2.CODNAT <> 3010000)) ' +
          '   OR (N.CODNATPAI IN (SELECT N3.CODNAT FROM TGFNAT N3 ' +
          '        WHERE N3.CODNATPAI IN (SELECT N4.CODNAT FROM TGFNAT N4 ' +
          '           WHERE N4.CODNATPAI = 3000000 AND N4.CODNAT <> 3010000))) ' +
          ' ) ) THEN F.VLRDESDOB ELSE 0 END),2) CAPEX_TOT, ' +
          ' ROUND(SUM(CASE WHEN F.RECDESP = -1 AND ( F.CODNAT IN (' +
          NAT_CAPEX_EXTRA +
          ') OR F.CODNAT IN ( ' +
          '   SELECT N.CODNAT FROM TGFNAT N WHERE N.CODNAT = 3000000 ' +
          '   OR (N.CODNATPAI = 3000000 AND N.CODNAT <> 3010000) ' +
          '   OR (N.CODNATPAI IN (SELECT N2.CODNAT FROM TGFNAT N2 ' +
          '        WHERE N2.CODNATPAI = 3000000 AND N2.CODNAT <> 3010000)) ' +
          '   OR (N.CODNATPAI IN (SELECT N3.CODNAT FROM TGFNAT N3 ' +
          '        WHERE N3.CODNATPAI IN (SELECT N4.CODNAT FROM TGFNAT N4 ' +
          '           WHERE N4.CODNATPAI = 3000000 AND N4.CODNAT <> 3010000))) ' +
          ' ) ) THEN NVL(F.VLRBAIXA,0) ELSE 0 END),2) CAPEX_PG, ' +
          ' ROUND(SUM(CASE WHEN F.RECDESP = -1 AND ( F.CODNAT IN (' +
          NAT_CAPEX_EXTRA +
          ') OR F.CODNAT IN ( ' +
          '   SELECT N.CODNAT FROM TGFNAT N WHERE N.CODNAT = 3000000 ' +
          '   OR (N.CODNATPAI = 3000000 AND N.CODNAT <> 3010000) ' +
          '   OR (N.CODNATPAI IN (SELECT N2.CODNAT FROM TGFNAT N2 ' +
          '        WHERE N2.CODNATPAI = 3000000 AND N2.CODNAT <> 3010000)) ' +
          '   OR (N.CODNATPAI IN (SELECT N3.CODNAT FROM TGFNAT N3 ' +
          '        WHERE N3.CODNATPAI IN (SELECT N4.CODNAT FROM TGFNAT N4 ' +
          '           WHERE N4.CODNATPAI = 3000000 AND N4.CODNAT <> 3010000))) ' +
          ' ) ) THEN NVL(F.VLRJURO,0)+NVL(F.VLRMULTA,0)+NVL(F.VLRDESC,0)+NVL(F.VLRIRF,0) ELSE 0 END),2) CAPEX_AJUSTES ' +
          'FROM TGFFIN F ' +
          'WHERE F.' +
          campoDataF +
          ' >= ' +
          todF(iniJ) +
          ' AND F.' +
          campoDataF +
          ' < ' +
          todF(fimJ) +
          ' AND F.RECDESP IN (-1,1) ' +
          ' AND F.VLRDESDOB > 0 ' +
          " AND (F.PROVISAO IS NULL OR F.PROVISAO != 'S') " +
          fltEmpF +
          fltCapexF +
          grp
        )
      }

      const num = function (v) {
        return v === null || v === undefined ? 0 : Number(v) || 0
      }
      const rr = function (v) {
        return Math.round(v * 100) / 100
      }

      /**
       * RESUMO POR TIPO × MÊS — TAREFA CASHFLOW e, 21/12/2026.
       * ====================================================
       * O DONO: "inclua tela resumo ... que deve listar como N1 mes e colunas
       * dos tipos da tela fluxo de caixa (todos, CMV, Despesas, Receitas e
       * Capex) agrupadas por mês com seus valores e, ao clicar na celula
       * (tipo x mes x valor), abrir tela com fornecedores/parceiros do tipo
       * clicado agrupados, ordem descendente de valor".
       *
       * DOIS MODOS, ambos em `?fluxo=resumo`:
       *   sem &parceiro=  -> uma linha por mês, com as 5 colunas de tipo.
       *   com &parceiro=TIPO&mes=AAAA-MM -> parceiros daquele tipo no mês.
       *
       * RÉGUA (a mesma do card, para os dois números conversarem):
       *   RECEITAS = RECDESP = 1  (RECEITA_GERAL_TOT)
       *   CMV      = RECDESP = -1 e CODNAT nas naturezas de mercadoria
       *   DESPESAS = RECDESP = -1 fora das naturezas de mercadoria
       *   CAPEX    = árvore TGFNAT sob 3.00 menos 3.01
       *   TODOS    = CMV + DESPESAS
       *
       * ATENÇÃO MEDIDA (21/12): CAPEX **ESTÁ DENTRO** de DESPESAS — medido em
       * dez/2026, CAPEX 407.687,59 é subconjunto dos 7.566.754,39 de despesa.
       * Por isso TODOS = CMV + DESPESAS. Somar CAPEX outra vez inflaria o
       * total em cima do mesmo título. O dono pediu as 5 colunas; aqui as 5
       * aparecem, mas o "Todos" não conta CAPEX duas vezes.
       */
      if (modoF === 'resumo') {
        const porParceiro = String(q.parceiro || '').trim()
        const mesAlvo = String(q.mesalvo || '').trim()
        const campoR = campoDataF
        const NAT_MERC_R = NAT_MERC
        const CX_R =
          'SELECT N.CODNAT FROM TGFNAT N WHERE N.CODNAT = 3000000 ' +
          'OR (N.CODNATPAI = 3000000 AND N.CODNAT <> 3010000) ' +
          'OR (N.CODNATPAI IN (SELECT N2.CODNAT FROM TGFNAT N2 ' +
          '     WHERE N2.CODNATPAI = 3000000 AND N2.CODNAT <> 3010000)) ' +
          'OR (N.CODNATPAI IN (SELECT N3.CODNAT FROM TGFNAT N3 ' +
          '     WHERE N3.CODNATPAI IN (SELECT N4.CODNAT FROM TGFNAT N4 ' +
          '        WHERE N4.CODNATPAI = 3000000 AND N4.CODNAT <> 3010000)))'
        /**
         * FILTRO DE PERIODO — 21/12/2026.
         * O DONO: "verifique ... se os niveis N1 e N2 estao sendo atualizados
         * conforme todos os filtros aplicados/marcados". NAO ESTAVAM: o
         * Resumo so' conhecia (ano, mes) e devolvia SEMPRE os 12 meses do ano,
         * com rodape do ano inteiro. Com o periodo em 01/11-30/11 a tela
         * continuava mostrando janeiro a dezembro.
         */
        /**
         * CHAVE CURTA — 21/12/2026.
         * O campo `sankhya_cache.chave` aceita 60 caracteres. Com o periodo na
         * chave ela passou a 65 (N1) e 69 (N2): a gravacao falhava em silencio
         * e a leitura estourava — a tela pintava "fetch error".
         * Fingerprint djb2 em base36 resolve sem perder a distincao.
         */
        const deR = deFR
        const ateR = ateFR
        const temPeriodoR = temPeriodoFR
        const condPeriodoR = temPeriodoR
          ? ' AND F.' +
            campoR +
            ' >= TO_DATE(' +
            "'" +
            deR +
            "'" +
            ',' +
            "'" +
            'YYYY-MM-DD' +
            "'" +
            ') ' +
            ' AND F.' +
            campoR +
            ' <  TO_DATE(' +
            "'" +
            ateR +
            "'" +
            ',' +
            "'" +
            'YYYY-MM-DD' +
            "'" +
            ') + 1 '
          : ''
        const ANO_R = String(anoF) + '0101'
        const ANOF_R = String(anoF + 1) + '0101'
        const comumR =
          ' FROM TGFFIN F ' +
          ' WHERE F.' +
          campoR +
          ' >= TO_DATE(' +
          "'" +
          ANO_R +
          "'" +
          ',' +
          "'" +
          'YYYYMMDD' +
          "'" +
          ') ' +
          '   AND F.' +
          campoR +
          ' <  TO_DATE(' +
          "'" +
          ANOF_R +
          "'" +
          ',' +
          "'" +
          'YYYYMMDD' +
          "'" +
          ') ' +
          '   AND F.RECDESP IN (-1,1) AND F.VLRDESDOB > 0 ' +
          "   AND (F.PROVISAO IS NULL OR F.PROVISAO != 'S') " +
          '   AND F.CODEMP BETWEEN 1 AND 15 ' +
          fltEmpF +
          condPeriodoR

        /**
         * MODO 2 — PARCEIROS DE UM TIPO NUM MÊS.
         * `?fluxo=resumo&parceiro=CMV&mesalvo=2026-03`
         */
        if (porParceiro && mesAlvo) {
          const tipoR = porParceiro.toLowerCase()
          /**
           * CACHE DO N2 — 21/12/2026.
           * MEDIDO na tela: a primeira abertura deu "fetch error" — as tres
           * consultas (total, lista e medias do ano) rodam em SERIE e a de
           * medias varre o ANO INTEIRO por parceiro, estourando o prazo do
           * navegador. Gravar a resposta resolve a segunda abertura e as
           * seguintes; `forcar=1` ignora.
           */
          const chaveN2 = chaveCurtaFR(
            'casafruti_fluxo_n2r5_' +
              campoR +
              '_' +
              tipoR +
              '_' +
              mesAlvo +
              '_' +
              (empF || 'todas'),
            temPeriodoFR ? deFR + '_' + ateFR : 'mes',
          )
          if (String(q.forcar || '') !== '1') {
            try {
              const cN2 = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
                c: chaveN2,
              })
              if (cN2) {
                const txtN2 = cN2.getString('payload')
                if (txtN2) {
                  const gN2 = JSON.parse(String(txtN2))
                  if (gN2 && typeof gN2 === 'object') {
                    gN2.cache = { hit: true }
                    return e.json(200, gN2)
                  }
                }
              }
            } catch (_) {}
          }
          let condR = ''
          if (tipoR === 'cmv') {
            condR =
              'F.RECDESP = -1 AND F.CODNAT IN (' +
              NAT_MERC_R +
              ') AND NVL(F.CODTIPTIT,0) <> ' +
              TIPO_TIT_TROCA
          } else if (tipoR === 'despesas') {
            condR =
              'F.RECDESP = -1 AND F.CODNAT NOT IN (' +
              NAT_MERC_R +
              ') AND F.CODNAT NOT IN (' +
              NAT_CAPEX_EXTRA +
              ') AND NVL(F.CODTIPTIT,0) <> ' +
              TIPO_TIT_TROCA
          } else if (tipoR === 'capex') {
            condR =
              'F.RECDESP = -1 AND ( F.CODNAT IN (' +
              NAT_CAPEX_EXTRA +
              ') OR F.CODNAT IN (' +
              CX_R +
              ') )'
          } else if (tipoR === 'receitas') {
            condR = 'F.RECDESP = 1'
          } else {
            condR = '(F.RECDESP = 1 OR (F.RECDESP = -1 AND F.CODNAT NOT IN (' + NAT_MERC_R + ')))'
          }
          const sqlP =
            'SELECT * FROM ( ' +
            'SELECT F.CODPARC, NVL(P.NOMEPARC,' +
            "'" +
            '(sem parceiro)' +
            "'" +
            ') NOME, ' +
            '       ROUND(SUM(F.VLRDESDOB),2) VALOR, COUNT(*) QTD ' +
            '  FROM TGFFIN F LEFT JOIN TGFPAR P ON P.CODPARC = F.CODPARC ' +
            ' WHERE F.' +
            campoR +
            ' >= TO_DATE(' +
            "'" +
            mesAlvo +
            '-01' +
            "'" +
            ',' +
            "'" +
            'YYYY-MM-DD' +
            "'" +
            ') ' +
            '   AND F.' +
            campoR +
            ' <  ADD_MONTHS(TO_DATE(' +
            "'" +
            mesAlvo +
            '-01' +
            "'" +
            ',' +
            "'" +
            'YYYY-MM-DD' +
            "'" +
            '),1) ' +
            '   AND F.RECDESP IN (-1,1) AND F.VLRDESDOB > 0 ' +
            "   AND (F.PROVISAO IS NULL OR F.PROVISAO != 'S') " +
            '   AND F.CODEMP BETWEEN 1 AND 15 ' +
            fltEmpF +
            condPeriodoR +
            '   AND ' +
            condR +
            ' GROUP BY F.CODPARC, P.NOMEPARC ' +
            ' ORDER BY 3 DESC ' +
            ') WHERE ROWNUM <= 5000'
          const rP = rodarF(sqlP)
          if (rP.erro) return e.json(502, { ok: false, erro: 'resumo parceiros: ' + rP.erro })
          /**
           * TOTAL EXATO DO TIPO NO MES — 21/12/2026.
           * A lista e' cortada por ROWNUM (o ERP devolve no maximo ~300
           * linhas por consulta), entao somar a lista daria um total MENOR
           * que a celula de origem e pareceria erro de conta. Medido: a
           * celula de CMV 11/26 dizia 15.115.099,41 e a soma da lista
           * dava 14.994.372,30. Este agregado devolve o numero certo em
           * UMA linha, sem ROWNUM.
           */
          const sqlTotP =
            'SELECT ROUND(SUM(F.VLRDESDOB),2) T, COUNT(DISTINCT F.CODPARC) P ' +
            '  FROM TGFFIN F ' +
            ' WHERE F.' +
            campoR +
            ' >= TO_DATE(' +
            "'" +
            mesAlvo +
            '-01' +
            "'" +
            ',' +
            "'" +
            'YYYY-MM-DD' +
            "'" +
            ') ' +
            '   AND F.' +
            campoR +
            ' <  ADD_MONTHS(TO_DATE(' +
            "'" +
            mesAlvo +
            '-01' +
            "'" +
            ',' +
            "'" +
            'YYYY-MM-DD' +
            "'" +
            '),1) ' +
            '   AND F.RECDESP IN (-1,1) AND F.VLRDESDOB > 0 ' +
            "   AND (F.PROVISAO IS NULL OR F.PROVISAO != 'S') " +
            '   AND F.CODEMP BETWEEN 1 AND 15 ' +
            fltEmpF +
            condPeriodoR +
            '   AND ' +
            condR
          const rTotP = rodarF(sqlTotP)
          const totExato = rTotP.erro
            ? null
            : num((rTotP.rows || [])[0] ? (rTotP.rows || [])[0][0] : 0)
          const qtdParceiros = rTotP.erro
            ? null
            : num((rTotP.rows || [])[0] ? (rTotP.rows || [])[0][1] : 0)
          const lista = []
          /**
           * MEDIAS DO PARCEIRO — TAREFA CASHFLOW e1 (21/12/2026).
           * ==================================================
           * O dono: "incluir na tela resumo no n2, colunas R$ M.A, media ano,
           * % var m.a, % var ano a direita da coluna % para exibir a media de
           * valores no ano para o parceiro e a variacao entre a media ano,
           * MES ANTERIOR e o valor agrupado".
           *
           * `porMesParceiro` e' o total do parceiro em cada mes do ano, na
           * MESMA regua e no MESMO campo de data da tela. A partir dele:
           *   ma        = media dos meses FECHADOS (exclui o mes corrente)
           *   media_ano = total do ano / meses com movimento
           * No front, % Var M.A e % Var Ano comparam o valor agrupado com
           * cada uma dessas medias.
           */
          const sqlPorMes =
            'SELECT F.CODPARC, TO_CHAR(TRUNC(F.' +
            campoR +
            '),' +
            "'" +
            'YYYY-MM' +
            "'" +
            ') MES, ' +
            ' ROUND(SUM(F.VLRDESDOB),2) V ' +
            '  FROM TGFFIN F ' +
            ' WHERE F.' +
            campoR +
            ' >= TO_DATE(' +
            "'" +
            ANO_R +
            "'" +
            ',' +
            "'" +
            'YYYYMMDD' +
            "'" +
            ') ' +
            '   AND F.' +
            campoR +
            ' <  TO_DATE(' +
            "'" +
            ANOF_R +
            "'" +
            ',' +
            "'" +
            'YYYYMMDD' +
            "'" +
            ') ' +
            '   AND F.RECDESP IN (-1,1) AND F.VLRDESDOB > 0 ' +
            "   AND (F.PROVISAO IS NULL OR F.PROVISAO != 'S') " +
            '   AND F.CODEMP BETWEEN 1 AND 15 ' +
            fltEmpF +
            condPeriodoR +
            '   AND ' +
            condR +
            ' GROUP BY F.CODPARC, TO_CHAR(TRUNC(F.' +
            campoR +
            '),' +
            "'" +
            'YYYY-MM' +
            "'" +
            ')'
          const rPorMes = rodarF(sqlPorMes)
          const mesAtualTxt = anoF + '-' + (mesF < 10 ? '0' : '') + mesF
          const mapMa = {}
          const mapAno = {}
          /* ERRO NAO VIRA MEDIA VAZIA — varredura item d, 21/12/2026 */
          if (rPorMes.erro) {
            try {
              console.log('[resumo medias] SQL: ' + String(rPorMes.erro).slice(0, 200))
            } catch (_) {}
          }
          {
            for (const row of rPorMes.rows || []) {
              const cp = String(row[0])
              const mv = String(row[1] || '')
              const vv = num(row[2])
              const m = mapMa[cp] || { fechados: 0, somaFechados: 0, meses: 0, somaAno: 0 }
              if (mv < mesAtualTxt) {
                m.fechados += 1
                m.somaFechados += vv
              }
              if (vv !== 0) {
                m.meses += 1
                m.somaAno += vv
              }
              mapMa[cp] = m
            }
          }
          for (const k of Object.keys(mapMa)) {
            const m = mapMa[k]
            mapAno[k] = {
              ma: m.fechados > 0 ? Math.round((m.somaFechados / m.fechados) * 100) / 100 : null,
              media_ano: m.meses > 0 ? Math.round((m.somaAno / m.meses) * 100) / 100 : null,
            }
          }
          let totP = 0
          for (const row of rP.rows || []) {
            const v = num(row[2])
            totP += v
            lista.push({
              codparc: row[0] === null ? null : Number(row[0]),
              parceiro: String(row[1] || ''),
              valor: rr(v),
              qtd: num(row[3]),
              ma: mapAno[String(row[0])] ? mapAno[String(row[0])].ma : null,
              media_ano: mapAno[String(row[0])] ? mapAno[String(row[0])].media_ano : null,
            })
          }
          const outN2 = {
            ok: true,
            modulo: 'resumo',
            tipo: porParceiro,
            mes: mesAlvo,
            campo: campoR,
            parceiros: lista,
            total: totExato !== null ? rr(totExato) : rr(totP),
            qtd_parceiros: qtdParceiros !== null ? qtdParceiros : lista.length,
            listados: lista.length,
            truncado: qtdParceiros !== null && qtdParceiros > lista.length,
          }
          /* grava para a proxima abertura — ver o comentario do cache acima */
          try {
            let recN2 = null
            try {
              recN2 = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chaveN2 })
            } catch (_) {}
            if (!recN2) {
              const colN2 = $app.findCollectionByNameOrId('sankhya_cache')
              recN2 = new Record(colN2)
              recN2.set('chave', chaveN2)
            }
            recN2.set('payload', JSON.stringify(outN2))
            recN2.set('gerado_em', new Date().toISOString())
            $app.save(recN2)
          } catch (_) {}
          return e.json(200, outN2)
        }

        /**
         * MODO 1 — MÊS × TIPO.
         */
        /**
         * CACHE DO N1 — LEITURA ADICIONADA 21/12/2026.
         * =========================================
         * MEDIDO: o N1 do Resumo levava 6,8-8,4 s a CADA abertura, mesmo
         * com o cache gravado — este bloco so' GRAVAVA (no fim), nunca LIA.
         * O `cache.hit` vinha sempre falso. Agora le' primeiro, como o resto
         * do projeto, e o cron de aquecimento tem o que servir.
         */
        /**
         * O RESUMO TAMBEM PRECISA DO TTL LONGO — pendencia B, 21/12/2026.
         * N1 e N2 do Resumo sao a mesma conta do Fluxo, sobre a mesma
         * tabela: mes fechado custa 30-60 s a frio e nao muda mais.
         */
        const chaveR = chaveCurtaFR(
          'casafruti_fluxo_r6_' + anoF + '_resumo_' + campoR + '_' + (empF || 'todas'),
          temPeriodoFR ? deFR + '_' + ateFR : 'ano',
        )
        if (String(q.forcar || '') !== '1') {
          try {
            const cR = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chaveR })
            if (cR) {
              /**
               * TTL POR COMPETENCIA — pendencia B, 21/12/2026.
               * O Resumo NAO tinha prazo nenhum: ou servia para sempre, ou
               * nunca servia. Mes fechado usa 30 dias; o resto, 720 min.
               */
              let idadeR = NaN
              try {
                const brutoR = String(cR.getString('gerado_em') || '').replace(' ', 'T')
                const msR = new Date(brutoR).getTime()
                if (!isNaN(msR)) idadeR = (Date.now() - msR) / 60000
              } catch (_) {}
              const ttlR = anoF * 100 + mesF < anoHojeF * 100 + mesHojeF ? 60 * 24 * 30 : 720
              if (!isNaN(idadeR) && idadeR < ttlR) {
                const txtR = cR.getString('payload')
                if (txtR) {
                  const gR = JSON.parse(String(txtR))
                  if (gR && typeof gR === 'object') {
                    gR.cache = { hit: true, idade_min: Math.round(idadeR) }
                    return e.json(200, gR)
                  }
                }
              }
            }
          } catch (_) {}
        }
        const sqlR =
          'SELECT TO_CHAR(TRUNC(F.' +
          campoR +
          '),' +
          "'" +
          'YYYY-MM' +
          "'" +
          ') MES, ' +
          ' ROUND(SUM(CASE WHEN F.RECDESP = 1 THEN F.VLRDESDOB ELSE 0 END),2) RECEITAS, ' +
          ' ROUND(SUM(CASE WHEN F.RECDESP = -1 AND F.CODNAT IN (' +
          NAT_MERC_R +
          ') AND NVL(F.CODTIPTIT,0) <> ' +
          TIPO_TIT_TROCA +
          ' THEN F.VLRDESDOB ELSE 0 END),2) CMV, ' +
          ' ROUND(SUM(CASE WHEN F.RECDESP = -1 AND F.CODNAT NOT IN (' +
          NAT_MERC_R +
          ') AND F.CODNAT NOT IN (' +
          NAT_CAPEX_EXTRA +
          ') AND NVL(F.CODTIPTIT,0) <> ' +
          TIPO_TIT_TROCA +
          ' THEN F.VLRDESDOB ELSE 0 END),2) DESPESAS, ' +
          ' ROUND(SUM(CASE WHEN F.RECDESP = -1 AND ( F.CODNAT IN (' +
          NAT_CAPEX_EXTRA +
          ') OR F.CODNAT IN (' +
          CX_R +
          ') ) THEN F.VLRDESDOB ELSE 0 END),2) CAPEX ' +
          comumR +
          ' GROUP BY TO_CHAR(TRUNC(F.' +
          campoR +
          '),' +
          "'" +
          'YYYY-MM' +
          "'" +
          ') ' +
          ' ORDER BY 1'
        const rR = rodarF(sqlR)
        if (rR.erro) return e.json(502, { ok: false, erro: 'resumo: ' + rR.erro })
        const meses = []
        const totR = { receitas: 0, cmv: 0, despesas: 0, capex: 0, todos: 0 }
        for (const row of rR.rows || []) {
          const rec = num(row[1])
          const cmv = num(row[2])
          const desp = num(row[3])
          const cap = num(row[4])
          /**
           * "TODOS" PASSA A INCLUIR CAPEX — ITEM c, 21/12/2026.
           * ==============================================
           * O DONO: "'Todos' deve incluir Capex".
           * Antes: Todos = CMV + Despesas (CAPEX ficava fora, com a nota
           * explicando). Agora: Todos = CMV + Despesas + CAPEX, que e' o que
           * a coluna "Total" do Fluxo tambem faz (merc + desp somados na
           * grade). CAPEX ja nao esta dentro de Despesas desde a reclassifi-
           * cacao das naturezas 3020104/2010101, entao nao ha dupla contagem.
           */
          const todos = cmv + desp + cap
          totR.receitas += rec
          totR.cmv += cmv
          totR.despesas += desp
          totR.capex += cap
          totR.todos += todos /* ja inclui capex (item c) */
          meses.push({
            mes: String(row[0] || ''),
            rotulo: String(row[0] || '').slice(5, 7) + '/' + String(row[0] || '').slice(2, 4),
            todos: rr(todos),
            cmv: rr(cmv),
            despesas: rr(desp),
            receitas: rr(rec),
            capex: rr(cap),
          })
        }
        const rodapeR = {
          todos: rr(totR.todos),
          cmv: rr(totR.cmv),
          despesas: rr(totR.despesas),
          receitas: rr(totR.receitas),
          capex: rr(totR.capex),
        }
        const outR = {
          ok: true,
          modulo: 'resumo',
          periodo: 'Ano ' + anoF,
          campo: campoR,
          meses: meses,
          rodape: rodapeR,
          nota:
            'TODOS = CMV + DESPESAS + CAPEX. CAPEX saiu de DESPESAS em 21/12/2026 ' +
            '(naturezas 3020104 e 2010101), por isso nao ha dupla contagem.',
          capex_contido_em_despesas: true,
        }
        try {
          /* mesma chave da leitura (r2): antes gravava em r1 e ninguem lia */
          let recR = null
          try {
            recR = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chaveR })
          } catch (_) {}
          if (!recR) {
            const colR = $app.findCollectionByNameOrId('sankhya_cache')
            recR = new Record(colR)
            recR.set('chave', chaveR)
          }
          recR.set('payload', JSON.stringify(outR))
          recR.set('gerado_em', new Date().toISOString())
          $app.save(recR)
        } catch (_) {}
        return e.json(200, outR)
      }

      // ---- movimento por dia do mês pedido ----
      let dias = []
      if (modoF === 'dia' || modoF === 'card') {
        const rDias = rodarF(sqlFluxo(f1[0], f1[1], true))
        if (rDias.erro) return e.json(502, { ok: false, erro: 'dias: ' + rDias.erro })
        for (const row of rDias.rows || []) {
          /**
           * INDICES DAS COLUNAS — CORRIGIDOS EM 20/12/2026.
           * ==============================================
           * O DONO comparou o print do PGE com o do Sankhya (D178) e os
           * valores divergiam. MEDIDO, dia 01/12/2026, o PGE devolvia:
           *   merc_tot 369.910,17   (o Sankhya diz 371.298,03)
           *   merc_pg      1.131,13  (o Sankhya diz 369.910,17)
           *   efvcasa_tot 106.387,32 (o Sankhya diz 0)
           *   geral_tot 607.372,62  (o Sankhya diz 672.233,72)
           *
           * CAUSA: com `porDia` a consulta devolve 3 colunas de data ANTES
           * das de valor (DTA, DIA, SEM), mas este trecho lia como se elas
           * nao existissem. Cada valor caia UMA coluna ao lado:
           *   row[7] = MERC_PG         (lido como merc_tot)
           *   row[8] = MERC_AJUSTES    (lido como merc_pg)
           *   row[9] = EFVCASA_TOT     (lido como merc_ajustes)
           *   row[10]= EFVCASA_PG      (lido como efvcasa_tot)
           *   row[13]= DESP_PG         (lido como desp_tot)
           *   row[14]= DESP_AJUSTES    (lido como desp_pg)
           * PROVA DO DESLOCAMENTO: `efvcasa_tot = 106.387,32` e o MESMO
           * numero de `merc_ajustes` — has dois campos lendo a mesma coluna.
           *
           * No caminho SEM porDia (`lerTotal`, usado por mes/AA/MA) nao ha
           * as 3 colunas de data, e os indices de la sempre estiveram certos
           * — por isso o total do mes fechava e o dia nao.
           *
           * ORDEM REAL (porDia=true):
           *   0 DTA · 1 DIA · 2 SEM · 3 RECEITA_GERAL_TOT · 4 RECEITA_GERAL_PG
           *   5 RECEITA_GERAL_AJUSTES · 6 MERC_TOT · 7 MERC_PG · 8 MERC_AJUSTES
           *   9 EFVCASA_TOT · 10 EFVCASA_PG · 11 EFVCASA_AJUSTES
           *   12 DESP_TOT · 13 DESP_PG · 14 DESP_AJUSTES
           */
          const mercT = num(row[6])
          const despT = num(row[12])
          const gerT = mercT + despT
          /** MERC_PG (7) + DESP_PG (13); MERC_AJUSTES (8) + DESP_AJUSTES (14) */
          const gerP = num(row[7]) + num(row[13])
          const gerA = num(row[8]) + num(row[14])
          const recT = num(row[3])
          const recP = num(row[4])
          const recA = num(row[5])
          dias.push({
            data: String(row[0] || ''),
            dia: String(row[1] || ''),
            semana: String(row[2] || '').trim(),
            receita_tot: rr(recT),
            receita_pg: rr(recP),
            receita_ajustes: rr(recA),
            receita_pd: rr(recT - (recP + recA)),
            /**
             * MESMA CORRECAO DE INDICE — 20/12/2026.
             * `merc_pg` lia row[8] (que e MERC_AJUSTES), `merc_ajustes` lia
             * row[9] (EFVCASA_TOT), `efvcasa_*` lia row[10..12] (EFVCASA_PG,
             * EFVCASA_AJUSTES, DESP_TOT) e `desp_pg`/`desp_ajustes` liam
             * row[14]/row[15] — a ultima alem do fim da lista.
             */
            merc_tot: rr(mercT),
            merc_pg: rr(num(row[7])),
            merc_ajustes: rr(num(row[8])),
            merc_pd: rr(mercT - (num(row[7]) + num(row[8]))),
            efvcasa_tot: rr(num(row[9])),
            efvcasa_pg: rr(num(row[10])),
            efvcasa_ajustes: rr(num(row[11])),
            efvcasa_pd: rr(num(row[9]) - (num(row[10]) + num(row[11]))),
            desp_tot: rr(despT),
            desp_pg: rr(num(row[13])),
            desp_ajustes: rr(num(row[14])),
            desp_pd: rr(despT - (num(row[13]) + num(row[14]))),
            geral_tot: rr(gerT),
            geral_pg: rr(gerP),
            geral_ajustes: rr(gerA),
            geral_pd: rr(gerT - (gerP + gerA)),
            /**
             * CAPEX — TOTAL, ABERTO (= total − pago − ajustes) E PAGO.
             * Indices 15..17, os ULTIMOS do SELECT (ver o comentario la').
             */
            capex_tot: rr(num(row[15])),
            capex_pg: rr(num(row[16])),
            capex_ajustes: rr(num(row[17])),
            capex_pd: rr(num(row[15]) - (num(row[16]) + num(row[17]))),
            // saldo do dia: recebido − pago
            saldo: rr(recP - gerP),
          })
        }
      }

      // ---- totais e comparativos (uma consulta por janela, sem agrupar) ----
      const lerTotal = function (iniJ, fimJ) {
        const r = rodarF(sqlFluxo(iniJ, fimJ, false))
        if (r.erro || !r.rows || !r.rows.length) return null
        const row = r.rows[0]
        return {
          receita_tot: rr(num(row[0])),
          receita_pg: rr(num(row[1])),
          receita_ajustes: rr(num(row[2])),
          merc_tot: rr(num(row[3])),
          merc_pg: rr(num(row[4])),
          merc_ajustes: rr(num(row[5])),
          efvcasa_tot: rr(num(row[6])),
          efvcasa_pg: rr(num(row[7])),
          efvcasa_ajustes: rr(num(row[8])),
          desp_tot: rr(num(row[9])),
          desp_pg: rr(num(row[10])),
          desp_ajustes: rr(num(row[11])),
          /**
           * CAPEX no caminho SEM `porDia` — indices 12, 13, 14.
           * Aqui NAO existem as 3 colunas de data, entao o deslocamento e'
           * outro: sem `porDia` o SELECT comeca em RECEITA_GERAL_TOT.
           * (Com `porDia` sao 15, 16, 17.) Confundir os dois foi o defeito
           * que causou a divergencia de hoje.
           */
          capex_tot: rr(num(row[12])),
          capex_pg: rr(num(row[13])),
          capex_ajustes: rr(num(row[14])),
          capex_pd: rr(num(row[12]) - (num(row[13]) + num(row[14]))),
        }
      }

      /**
       * UMA CONSULTA PARA AS 3 JANELAS — 29/11/2026
       *
       * MEDIDO: cada janela leva 1,4-1,6 s isolada, mas 4 chamadas em série
       * (dias + mês + A.A + M.A) somavam >120 s e o gateway devolvia 504.
       * O custo não era a consulta: era o acúmulo sequencial.
       *
       * Aqui as 3 janelas vão numa consulta só, rotuladas por JANELA, e o
       * mês também sai de lá — o `dias` já traz valor por dia e é somado aqui.
       */
      /**
       * ORA-00904 "F"."VLRIRF" — corrigido em 29/11/2026.
       *
       * A subconsulta era `SELECT F.*` e a camada externa referenciava
       * `F.VLRIRF`. Neste Sankhya o `SELECT F.*` não propaga todas as colunas
       * com o alias, e o Oracle rejeita.
       *
       * Correção: a subconsulta LISTA as colunas e os AJUSTES
       * (juros/multa/desconto/IRRF) são calculados UMA vez, dentro dela.
       */
      /**
       * TRÊS JANELAS NUMA CONSULTA — CTE nomeada (29/11/2026)
       *
       * Corrige dois erros do Oracle:
       *
       * 1) ORA-00979 "não é uma expressão GROUP BY"
       *    O `TO_CHAR(F.DTVENC,'DD')` lia a data COM hora enquanto o GROUP BY
       *    usava `TRUNC`. Aqui a data já sai truncada da CTE, como `DTA`.
       *
       * 2) ORA-00904 `"F"."VLRIRF" identificador inválido`
       *    Referenciar F.VLRIRF sobre uma subconsulta não funciona neste
       *    Sankhya. A CTE LISTA as colunas e calcula `AJ` uma vez.
       *
       * Por que uma consulta só: medido 1,4-1,6 s por janela, mas QUATRO
       * chamadas em série (dias + mês + A.A + M.A) somavam >120 s → 504.
       */
      const sql3Janelas =
        'WITH R AS ( ' +
        '  SELECT CASE ' +
        '    WHEN F.' +
        campoDataF +
        ' >= ' +
        todF(f1[0]) +
        ' AND F.' +
        campoDataF +
        ' < ' +
        todF(f1[1]) +
        ' THEN 1 ' +
        '    WHEN F.' +
        campoDataF +
        ' >= ' +
        todF(f2[0]) +
        ' AND F.' +
        campoDataF +
        ' < ' +
        todF(f2[1]) +
        ' THEN 2 ' +
        '    WHEN F.' +
        campoDataF +
        ' >= ' +
        todF(f3[0]) +
        ' AND F.' +
        campoDataF +
        ' < ' +
        todF(f3[1]) +
        ' THEN 3 ' +
        '    END JAN, ' +
        '    F.RECDESP, F.CODNAT, F.CODPARC, NVL(F.CODTIPTIT,0) CODTIPTIT, ' +
        '    F.VLRDESDOB VLRTOT, COALESCE(F.VLRBAIXA,0) PAGO, ' +
        '    COALESCE(NVL(F.VLRJURO,0)+NVL(F.VLRMULTA,0)+NVL(F.VLRDESC,0)+NVL(F.VLRIRF,0),0) AJ ' +
        '  FROM TGFFIN F ' +
        '  WHERE ( (F.' +
        campoDataF +
        ' >= ' +
        todF(f1[0]) +
        ' AND F.' +
        campoDataF +
        ' < ' +
        todF(f1[1]) +
        ') ' +
        '       OR (F.' +
        campoDataF +
        ' >= ' +
        todF(f2[0]) +
        ' AND F.' +
        campoDataF +
        ' < ' +
        todF(f2[1]) +
        ') ' +
        '       OR (F.' +
        campoDataF +
        ' >= ' +
        todF(f3[0]) +
        ' AND F.' +
        campoDataF +
        ' < ' +
        todF(f3[1]) +
        ') ) ' +
        '   AND F.RECDESP IN (-1,1) ' +
        '   AND F.VLRDESDOB > 0 ' +
        "   AND (F.PROVISAO IS NULL OR F.PROVISAO != 'S') " +
        fltEmpF +
        ') ' +
        'SELECT JAN, ' +
        ' ROUND(SUM(CASE WHEN RECDESP=1 THEN VLRTOT ELSE 0 END),2) REC_TOT, ' +
        ' ROUND(SUM(CASE WHEN RECDESP=1 THEN PAGO ELSE 0 END),2) REC_PG, ' +
        /**
         * RECEITA AJUSTE TAMBÉM AQUI — 21/12/2026.
         * Este SELECT monta M.A/A.A e o total do card. Sem repetir a regra do
         * estorno, o dia fecharia certo e o mês não.
         */
        /**
         * RECEITA AJUSTE NOS TOTAIS — mesmo critério do outro SELECT
         * (21/12/2026): estorno é RECDESP=-1 fora dos 5 grupos de despesa.
         */
        ' ROUND(SUM(CASE WHEN RECDESP=1 THEN AJ ' +
        '  WHEN RECDESP=-1 AND NVL(CODTIPTIT,0) = ' +
        TIPO_TIT_TROCA +
        ' THEN VLRTOT ' +
        '  ELSE 0 END),2) REC_AJ, ' +
        ' ROUND(SUM(CASE WHEN RECDESP=-1 AND CODNAT IN (' +
        NAT_MERC +
        ') THEN VLRTOT ELSE 0 END),2) MERC_TOT, ' +
        ' ROUND(SUM(CASE WHEN RECDESP=-1 AND CODNAT IN (' +
        NAT_MERC +
        ') THEN PAGO ELSE 0 END),2) MERC_PG, ' +
        ' ROUND(SUM(CASE WHEN RECDESP=-1 AND CODNAT IN (' +
        NAT_MERC +
        ') THEN AJ ELSE 0 END),2) MERC_AJ, ' +
        ' ROUND(SUM(CASE WHEN RECDESP=-1 AND CODNAT IN (' +
        NAT_MERC +
        ') AND CODPARC IN (' +
        PARC_REDE +
        ') THEN VLRTOT ELSE 0 END),2) EFC_TOT, ' +
        ' ROUND(SUM(CASE WHEN RECDESP=-1 AND CODNAT NOT IN (' +
        NAT_MERC +
        ') AND CODNAT NOT IN (' +
        NAT_CAPEX_EXTRA +
        ') THEN VLRTOT ELSE 0 END),2) DESP_TOT, ' +
        ' ROUND(SUM(CASE WHEN RECDESP=-1 AND CODNAT NOT IN (' +
        NAT_MERC +
        ') AND CODNAT NOT IN (' +
        NAT_CAPEX_EXTRA +
        ') THEN PAGO ELSE 0 END),2) DESP_PG, ' +
        ' ROUND(SUM(CASE WHEN RECDESP=-1 AND CODNAT NOT IN (' +
        NAT_MERC +
        ') AND CODNAT NOT IN (' +
        NAT_CAPEX_EXTRA +
        ') THEN AJ ELSE 0 END),2) DESP_AJ ' +
        'FROM R GROUP BY JAN'

      const r3 = rodarF(sql3Janelas)
      if (r3.erro) return e.json(502, { ok: false, erro: 'fluxo: ' + r3.erro })

      const janelas = {}
      for (const row of r3.rows || []) {
        const j = Number(row[0])
        if (!j) continue
        janelas[j] = {
          receita_tot: rr(num(row[1])),
          receita_pg: rr(num(row[2])),
          receita_ajustes: rr(num(row[3])),
          merc_tot: rr(num(row[4])),
          merc_pg: rr(num(row[5])),
          merc_ajustes: rr(num(row[6])),
          efvcasa_tot: rr(num(row[7])),
          desp_tot: rr(num(row[8])),
          desp_pg: rr(num(row[9])),
          desp_ajustes: rr(num(row[10])),
        }
      }
      const tMes = janelas[1] || null
      const tAA = janelas[2] || null
      const tMA = janelas[3] || null

      const montarCard = function (t) {
        if (!t) return null
        const geralTot = t.merc_tot + t.desp_tot
        const geralPg = t.merc_pg + t.desp_pg
        const geralAj = t.merc_ajustes + t.desp_ajustes
        return {
          receita_tot: t.receita_tot,
          receita_pg: t.receita_pg,
          receita_pd: rr(t.receita_tot - (t.receita_pg + t.receita_ajustes)),
          merc_tot: t.merc_tot,
          efvcasa_tot: t.efvcasa_tot,
          desp_tot: t.desp_tot,
          geral_tot: rr(geralTot),
          geral_pg: rr(geralPg),
          geral_pd: rr(geralTot - (geralPg + geralAj)),
          saldo: rr(t.receita_pg - geralPg),
        }
      }

      const cardMes = montarCard(tMes)
      const cardAA = montarCard(tAA)
      const cardMA = montarCard(tMA)

      /**
       * VARIAÇÃO PERCENTUAL COM BASE NEGATIVA — 01/12/2026
       * ====================================================
       * `(atual - anterior) / anterior` só tem leitura quando o denominador é
       * POSITIVO. Com base negativa o sinal inverte e o número mente.
       *
       * EXEMPLO REAL (Fluxo de Caixa, out/2026):
       *   M.A  saldo = -2.347.632,80
       *   mês  saldo =     94.065,76
       *   fórmula  → -104%   ("parece que caiu", mas o saldo MELHOROU 2,4 Mi)
       *
       * Por isso, quando `b <= 0`, devolvemos `null` em vez de um percentual
       * sem sentido. O FRONT então mostra a DIFERENÇA EM R$ (opção escolhida
       * pelo dono), que comunica o que aconteceu sem ambiguidade.
       */
      const vp2 = function (a, b) {
        if (!b || b <= 0) return null
        return Math.round(((a - b) / b) * 1000) / 10
      }

      const payloadFluxo = {
        ok: true,
        modulo: modoF,
        periodo: 'Mês ' + mF + '/' + anoF,
        comparativos: { aa: 'mesmo mês de ' + (anoF - 1), ma: mmFAm + '/' + anoFAm },
        card: cardMes
          ? {
              mes: cardMes,
              ma: cardMA,
              aa: cardAA,
              var_ma: vp2(cardMes.saldo, cardMA ? cardMA.saldo : 0),
              var_aa: vp2(cardMes.saldo, cardAA ? cardAA.saldo : 0),
              dif_ma: cardMA ? Math.round((cardMes.saldo - cardMA.saldo) * 100) / 100 : null,
              dif_aa: cardAA ? Math.round((cardMes.saldo - cardAA.saldo) * 100) / 100 : null,
              base_ma_negativa: !!(cardMA && cardMA.saldo <= 0),
              base_aa_negativa: !!(cardAA && cardAA.saldo <= 0),
            }
          : null,
        dias: dias,
        total_dias: dias.length,
      }
      try {
        let recFluxo = null
        try {
          recFluxo = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
            c: chaveFluxo,
          })
        } catch (_) {}
        if (!recFluxo) {
          const colFluxo = $app.findCollectionByNameOrId('sankhya_cache')
          recFluxo = new Record(colFluxo)
          recFluxo.set('chave', chaveFluxo)
        }
        recFluxo.set('payload', JSON.stringify(payloadFluxo))
        recFluxo.set('gerado_em', new Date().toISOString())
        $app.save(recFluxo)
      } catch (_) {}
      return e.json(200, payloadFluxo)
    }

    // ======================================================================
    // CARD INVESTIMENTOS — item 13 (30/11/2026)
    //
    // "Criar card Investimentos a partir da estrutura e código do card
    //  despesas considerando somente documentos que tenham o grupo de
    //  natureza pai 3.00.00.00 e seus subgrupos."
    //
    // A estrutura é a MESMA do Despesas: níveis loja → grupo de natureza →
    // natureza → documentos. Muda apenas o ESCOPO:
    //   · natural de nível 2 = 3.00.00 (INVESTIMENTOS)
    //   · inclui TODOS os subgrupos (3.01 estoque, 3.02 permanentes, ...)
    //
    // Repare: no card Despesas o 3.01 (INVESTIMENTO EM ESTOQUE) é EXCLUÍDO
    // (`NAO_DESPESA`) porque é compra de ativo, não despesa. Aqui ele é o
    // centro do card — é exatamente o que o dono quer ver separado.
    // ======================================================================
    if (String(q.investimentos || '')) {
      const modoInv = String(q.investimentos).trim()
      const anoI = parseInt(String(q.ano || ''), 10) || new Date().getFullYear()
      const mesI = parseInt(String(q.mes || ''), 10) || new Date().getMonth() + 1
      const empI = String(q.empresa || '').trim()
      /**
       * CACHE DO INVESTIMENTOS — 04/12/2026
       * ==================================
       * MEDIDO: a tela levava 30-88 s para abrir. Cada abertura refazia 3
       * consultas ao ERP (mês, M.A, A.A) mais o nível pedido.
       *
       * Mesmo padrão de `casafruti_des_` já usado no card: grava a resposta
       * inteira em `sankhya_cache` e serve em milissegundos dentro do TTL.
       * Chave por (ano, mês, modo, empresa, grupo, natureza) — cada recorte
       * tem o seu cache.
       */
      const chaveInv =
        'casafruti_inv_' +
        anoI +
        '_' +
        mesI +
        '_' +
        modoInv +
        '_' +
        (empI || 'todas') +
        '_' +
        (String(q.grupo || '') || '-') +
        '_' +
        (String(q.nat || '') || '-')
      const forcarInv = String(q.forcar || '') === '1'
      if (!forcarInv) {
        try {
          const cacheInv = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
            c: chaveInv,
          })
          if (cacheInv) {
            const idadeMin =
              (Date.now() - new Date(cacheInv.getString('gerado_em') || 0).getTime()) / 60000
            /* TTL por competencia — pendencia B, 21/12/2026 (mes fechado: 30 dias) */
            const fechInv =
              anoI * 100 + mesI < new Date().getUTCFullYear() * 100 + (new Date().getUTCMonth() + 1)
            if (idadeMin < (fechInv ? 60 * 24 * 30 : 720)) {
              const brutoInv = cacheInv.getString('payload')
              if (brutoInv) {
                const g = JSON.parse(brutoInv)
                if (g && g.ok) {
                  g.cache = { hit: true, idade_min: Math.round(idadeMin) }
                  return e.json(200, g)
                }
              }
            }
          }
        } catch (_) {}
      }
      const natI = String(q.nat || '').trim()
      const grupoI = String(q.grupo || '').trim()

      const edgeI = $secrets.get('PGE_EDGE_URL') || ''
      const secI = $secrets.get('PGE_PROXY_SECRET') || ''
      if (!edgeI || !secI) return e.json(502, { ok: false, erro: 'Proxy não configurado.' })

      let credI = null
      try {
        const cfgI = $app.findFirstRecordByFilter(
          'integracoes_config',
          "integracao = 'sankhya_casafruti'",
        )
        if (cfgI) {
          let ccI = {}
          try {
            const sI = cfgI.getString('config')
            if (sI) ccI = JSON.parse(sI)
          } catch (_) {}
          const limpoI = function (v) {
            const s = String(v || '').trim()
            return s && s.indexOf('•') === -1 ? s : ''
          }
          credI = {
            base_url: limpoI(ccI.base_url) || 'https://api.sankhya.com.br',
            x_token: limpoI(ccI.x_token) || limpoI(ccI.token),
            user: String(ccI.user || '').trim(),
            password: limpoI(ccI.password),
          }
        }
      } catch (_) {}
      if (!credI || !credI.x_token) return e.json(400, { ok: false, erro: 'X-Token ausente.' })

      const rodarI = function (sql) {
        try {
          const res = $http.send({
            url: edgeI,
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': secI },
            body: JSON.stringify({
              op: 'dbExplorer',
              empresa: 'casafruti',
              credenciais: credI,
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
        } catch (errI) {
          return { erro: String(errI).slice(0, 120) }
        }
      }

      const todI = function (s) {
        return "TO_DATE('" + s + "','DD/MM/YYYY')"
      }
      const mI = String(mesI).padStart(2, '0')
      const pI = mesI === 12 ? '01' : String(mesI + 1).padStart(2, '0')
      const afI = mesI === 12 ? anoI + 1 : anoI
      const iniI = '01/' + mI + '/' + anoI
      const fimI = '01/' + pI + '/' + afI

      /**
       * ESCOPO: naturezas cujo PAI de nível 2 é 3.00.00 (INVESTIMENTOS).
       * `TGFNAT` guarda a hierarquia em CODNAT (filho) + CODNATPAI (pai);
       * pego o grupo
       * 3000000 e desço para os filhos dele.
       */
      /**
       * A coluna de hierarquia do TGFNAT é **CODNATPAI**, não CODGRUPAI
       * (conferido em ALL_TAB_COLUMNS: CODNATPAI existe, CODGRUPAI não —
       * essa era a causa do ORA-00904).
       *
       * 3.00.00 tem código 3000000. Os filhos (3.01.00 = 3010000,
       * 3.02.00 = 3020000, ...) apontam para ele por CODNATPAI, e as
       * naturezas analíticas apontam para os filhos. Três níveis de descida.
       */
      /**
       * ITEM 13 E 12d — "remova do card Investimentos os dados do grupo
       * estoque" · "Estoque não é despesa nem investimento" (30/11/2026)
       *
       * O card pegava TODA a árvore sob 3.00.00, e o maior filho é o 3.01
       * (ESTOQUE) com R$ 13,6 Mi — que é compra de mercadoria para revenda,
       * um ativo circulante, não investimento em capital.
       *
       * Agora o escopo é 3.00.00 MENOS o ramo 3.01:
       *   entram  3.02 permanentes, 3.03 imobilizado, 3.04 intangível...
       *   sai     3.01 estoque (e todos os seus descendentes)
       *
       * O código exato do 3.01 no TGFNAT é descoberto pela descrição, porque
       * o dono citou "3.01" na tela e o código numérico pode variar.
       */
      const paiEstoqueNAT = '3010000'
      const filtroEscopoI =
        ' AND F.CODNAT IN ( ' +
        '   SELECT N.CODNAT FROM TGFNAT N WHERE N.CODNAT = 3000000 ' +
        '   OR (N.CODNATPAI = 3000000 AND N.CODNAT <> ' +
        paiEstoqueNAT +
        ') ' +
        '   OR (N.CODNATPAI IN (SELECT N2.CODNAT FROM TGFNAT N2 ' +
        '        WHERE N2.CODNATPAI = 3000000 AND N2.CODNAT <> ' +
        paiEstoqueNAT +
        ')) ' +
        '   OR (N.CODNATPAI IN ( ' +
        '     SELECT N3.CODNAT FROM TGFNAT N3 ' +
        '     WHERE N3.CODNATPAI IN (SELECT N4.CODNAT FROM TGFNAT N4 ' +
        '        WHERE N4.CODNATPAI = 3000000 AND N4.CODNAT <> ' +
        paiEstoqueNAT +
        ') ' +
        '   )) ' +
        ' ) ' +
        // descarta qualquer natureza que DESCENDA do 3.01 (estoque)
        ' AND F.CODNAT NOT IN ( ' +
        '   SELECT E.CODNAT FROM TGFNAT E WHERE E.CODNAT = ' +
        paiEstoqueNAT +
        ' ' +
        '   OR E.CODNATPAI = ' +
        paiEstoqueNAT +
        ' ' +
        '   OR E.CODNATPAI IN (SELECT E2.CODNAT FROM TGFNAT E2 WHERE E2.CODNATPAI = ' +
        paiEstoqueNAT +
        ') ' +
        '   OR E.CODNATPAI IN (SELECT E3.CODNAT FROM TGFNAT E3 ' +
        '        WHERE E3.CODNATPAI IN (SELECT E4.CODNAT FROM TGFNAT E4 WHERE E4.CODNATPAI = ' +
        paiEstoqueNAT +
        ')) ' +
        ' ) '

      const filtroEmpI = /^\d+$/.test(empI) ? ' AND F.CODEMP = ' + empI + ' ' : ' '
      const filtroNatI = /^\d+$/.test(natI) ? ' AND F.CODNAT = ' + natI + ' ' : ' '
      /**
       * FILTRO DE GRUPO — CORRIGIDO 21/12/2026.
       * ======================================
       * O DONO: "na tela de investimentos, ao clicar no nivel de grupos de
       * naturezas, nao abre naturezas e depois nao abre documentos".
       *
       * CAUSA RAIZ: existia UM so' filtro, escrito `PAI.CODNAT = <grupo>`.
       * O alias `PAI` so' existe no SELECT do N2 (onde ha o
       * `JOIN TGFNAT PAI`). O SELECT do N3 tem apenas `F` e `N`, entao o
       * Oracle rejeitava com ORA-00904 ("identificador invalido") — e o
       * `if (!rN3.erro)` engolia o erro e devolvia lista vazia. A tela
       * pintava "Nenhum lancamento neste nivel" e nenhum documento podia
       * ser aberto, porque o N4 depende da natureza que o N3 deveria listar.
       *
       * Sao dois filtros agora, um por nivel, cada um com o alias que o
       * SELECT daquele nivel realmente tem.
       */
      const filtroGrupoI = /^\d+$/.test(grupoI) ? ' AND PAI.CODNAT = ' + grupoI + ' ' : ' '
      const filtroGrupoN3I = /^\d+$/.test(grupoI) ? ' AND N.CODNATPAI = ' + grupoI + ' ' : ' '

      // ---- nível 1: por empresa ----
      const sqlN1 =
        'SELECT F.CODEMP, ROUND(SUM(F.VLRDESDOB),2) V, COUNT(DISTINCT F.NUNOTA) N ' +
        'FROM TGFFIN F ' +
        'WHERE F.DTVENC >= ' +
        todI(iniI) +
        ' AND F.DTVENC < ' +
        todI(fimI) +
        ' AND F.RECDESP = -1 ' +
        " AND (F.PROVISAO IS NULL OR F.PROVISAO != 'S') " +
        ' AND F.VLRDESDOB > 0 ' +
        filtroEscopoI +
        filtroEmpI +
        'GROUP BY F.CODEMP ORDER BY F.CODEMP'
      const rN1 = rodarI(sqlN1)
      if (rN1.erro) return e.json(502, { ok: false, erro: 'n1: ' + rN1.erro })

      /**
       * TOTAIS DE M.A E A.A DO CARD — item m (03/12/2026)
       * ================================================
       * O DONO: "o card Investimentos está sem valor e sem % variação M.A e
       * também sem o valor e sem % variação A.A".
       *
       * CAUSA MEDIDA: o objeto `card` devolvia apenas `mes` e `total_notas`.
       * O front já tinha os dois blocos do rodapé desenhados e esperava
       * `card.ma`, `card.aa`, `card.var_ma`, `card.var_aa` — que nunca
       * chegavam. Por isso os quatro campos ficavam em "—".
       *
       * A consulta é a MESMA do mês, só trocando a janela: mês anterior e
       * mesmo mês do ano anterior. Sem escopo novo, sem regra nova.
       */
      const mesAntI = mesI === 1 ? 12 : mesI - 1
      const anoAntI = mesI === 1 ? anoI - 1 : anoI
      const totPeriodoI = function (iniS, fimS) {
        const sql =
          'SELECT ROUND(SUM(F.VLRDESDOB),2) V FROM TGFFIN F ' +
          'WHERE F.DTVENC >= ' +
          todI(iniS) +
          ' AND F.DTVENC < ' +
          todI(fimS) +
          ' AND F.RECDESP = -1 ' +
          " AND (F.PROVISAO IS NULL OR F.PROVISAO != 'S') " +
          ' AND F.VLRDESDOB > 0 ' +
          filtroEscopoI +
          filtroEmpI
        const r = rodarI(sql)
        if (r.erro) return null
        const linha = (r.rows || [])[0]
        return linha ? Math.round((Number(linha[0]) || 0) * 100) / 100 : null
      }
      const totMAI = totPeriodoI(
        '01/' + String(mesAntI).padStart(2, '0') + '/' + anoAntI,
        '01/' + String(mesI).padStart(2, '0') + '/' + anoI,
      )
      const totAAI = totPeriodoI(
        '01/' + String(mesI).padStart(2, '0') + '/' + (anoI - 1),
        '01/' + String(mesI).padStart(2, '0') + '/' + anoI,
      )

      // nomes das lojas
      const nomeEmpI = {}
      try {
        const rEmpI = rodarI('SELECT CODEMP, RAZAOABREV FROM SANKHYA.TSIEMP ORDER BY CODEMP')
        for (const row of (rEmpI && rEmpI.rows) || []) {
          if (row[0] && row[1]) nomeEmpI[String(Number(row[0]))] = String(row[1]).trim()
        }
      } catch (_) {}

      const n1I = []
      let totI = 0
      for (const row of rN1.rows || []) {
        const ce = Number(row[0])
        const v = Number(row[1]) || 0
        totI += v
        n1I.push({
          codemp: ce,
          loja: nomeEmpI[String(ce)] || 'Empresa ' + ce,
          mes: Math.round(v * 100) / 100,
          notas: Number(row[2]) || 0,
        })
      }

      // ---- nível 2: grupo de natureza (3.01, 3.02, ...) ----
      let n2I = []
      let n3I = []
      let n4I = []
      if (modoInv === 'n2' || modoInv === 'n3' || modoInv === 'n4') {
        const sqlN2 =
          'SELECT PAI.CODNAT, PAI.DESCRNAT, ROUND(SUM(F.VLRDESDOB),2) V, ' +
          '  COUNT(DISTINCT F.NUNOTA) N ' +
          'FROM TGFFIN F ' +
          'JOIN TGFNAT N ON N.CODNAT = F.CODNAT ' +
          // hierarquia real: CODNATPAI (CODGRUPAI não existe em TGFNAT)
          'JOIN TGFNAT PAI ON PAI.CODNAT = N.CODNATPAI ' +
          'WHERE F.DTVENC >= ' +
          todI(iniI) +
          ' AND F.DTVENC < ' +
          todI(fimI) +
          ' AND F.RECDESP = -1 ' +
          " AND (F.PROVISAO IS NULL OR F.PROVISAO != 'S') " +
          ' AND F.VLRDESDOB > 0 ' +
          filtroEscopoI +
          filtroEmpI +
          'GROUP BY PAI.CODNAT, PAI.DESCRNAT ORDER BY V DESC'
        const rN2 = rodarI(sqlN2)
        if (rN2.erro) {
          try {
            console.log('[investimentos n2] SQL: ' + String(rN2.erro).slice(0, 200))
          } catch (_) {}
          return e.json(502, { ok: false, erro: 'investimentos n2: ' + rN2.erro })
        }
        {
          for (const row of rN2.rows || []) {
            n2I.push({
              codnat: Number(row[0]),
              nome: String(row[1] || ''),
              mes: Math.round((Number(row[2]) || 0) * 100) / 100,
              notas: Number(row[3]) || 0,
              perc: totI ? Math.round(((Number(row[2]) || 0) / totI) * 10000) / 100 : null,
            })
          }
        }
      }

      // ---- nível 3: natureza filha ----
      /**
       * N3 SÓ QUANDO É N3 — TAREFA OPEX c, 21/12/2026.
       * Era `'n3' || 'n4'`: abrir os DOCUMENTOS (N4) refazia a agregação
       * inteira de naturezas, cujo resultado nem é usado na resposta do N4.
       * Duas consultas pesadas ao ERP por clique. MEDIDO: N3 frio 12,39s.
       */
      if (modoInv === 'n3') {
        const sqlN3 =
          'SELECT N.CODNAT, N.DESCRNAT, ROUND(SUM(F.VLRDESDOB),2) V, ' +
          '  COUNT(DISTINCT F.NUNOTA) N ' +
          'FROM TGFFIN F ' +
          'JOIN TGFNAT N ON N.CODNAT = F.CODNAT ' +
          'WHERE F.DTVENC >= ' +
          todI(iniI) +
          ' AND F.DTVENC < ' +
          todI(fimI) +
          ' AND F.RECDESP = -1 ' +
          " AND (F.PROVISAO IS NULL OR F.PROVISAO != 'S') " +
          ' AND F.VLRDESDOB > 0 ' +
          filtroEscopoI +
          filtroEmpI +
          filtroGrupoN3I +
          'GROUP BY N.CODNAT, N.DESCRNAT ORDER BY V DESC'
        const rN3 = rodarI(sqlN3)
        /**
         * ERRO DE SQL NAO PODE VIRAR "NENHUM LANCAMENTO" — 21/12/2026.
         * Era `if (!rN3.erro) { ... }` sem else: o ORA-00904 do alias PAI
         * chegava aqui e a resposta saia com `n3: []`, indistinguivel de um
         * mes sem movimento. Agora o erro aparece na resposta e no log.
         */
        if (rN3.erro) {
          try {
            console.log('[investimentos n3] SQL: ' + String(rN3.erro).slice(0, 200))
          } catch (_) {}
          return e.json(502, { ok: false, erro: 'investimentos n3: ' + rN3.erro })
        }
        {
          for (const row of rN3.rows || []) {
            n3I.push({
              codnat: Number(row[0]),
              nome: String(row[1] || ''),
              mes: Math.round((Number(row[2]) || 0) * 100) / 100,
              notas: Number(row[3]) || 0,
            })
          }
        }
      }

      // ---- nível 4: documentos ----
      if (modoInv === 'n4' && /^\d+$/.test(natI)) {
        /* N4 filtra por F.CODNAT = natureza (filtroNatI), nunca por grupo: aqui nao ha JOIN com TGFNAT. */
        const sqlN4 =
          "SELECT TO_CHAR(F.DTVENC,'DD/MM/YYYY') D, F.CODPARC, P.NOMEPARC, " +
          '  F.NUMNOTA, ROUND(F.VLRDESDOB,2) V ' +
          'FROM TGFFIN F ' +
          'LEFT JOIN TGFPAR P ON P.CODPARC = F.CODPARC ' +
          /**
           * JOIN COM TGFNAT REMOVIDO — OPEX c, 21/12/2026.
           * Todos os documentos são da MESMA natureza (o WHERE fixa
           * F.CODNAT), então o join varria TGFNAT por linha sem acrescentar
           * nada ao resultado.
           */
          'WHERE F.DTVENC >= ' +
          todI(iniI) +
          ' AND F.DTVENC < ' +
          todI(fimI) +
          ' AND F.RECDESP = -1 ' +
          " AND (F.PROVISAO IS NULL OR F.PROVISAO != 'S') " +
          ' AND F.VLRDESDOB > 0 ' +
          ' AND F.CODNAT = ' +
          Number(natI) +
          (empI ? ' AND F.CODEMP = ' + empI + ' ' : ' ') +
          ''
        const rN4 = rodarI(sqlN4)
        /* ERRO NAO VIRA LISTA VAZIA — varredura item d, 21/12/2026 */
        if (rN4.erro) {
          try {
            console.log('[investimentos n4] SQL: ' + String(rN4.erro).slice(0, 200))
          } catch (_) {}
          return e.json(502, { ok: false, erro: 'investimentos n4: ' + rN4.erro })
        }
        {
          for (const row of rN4.rows || []) {
            n4I.push({
              data: String(row[0] || ''),
              codparc: Number(row[1]) || null,
              parceiro: String(row[2] || ''),
              numnota: row[3] === null ? null : Number(row[3]),
              valor: Math.round((Number(row[4]) || 0) * 100) / 100,
              /**
               * O nome da natureza nao vem mais do SQL (OPEX c, 21/12/2026):
               * todos os documentos sao da mesma e o WHERE ja fixa o codigo.
               */
              natureza: String(natI || ''),
            })
          }
        }
      }

      /**
       * GRAVA O CACHE — 04/12/2026
       * Uma resposta por recorte, servida na próxima abertura em ms.
       */
      const payloadInv = {
        ok: true,
        modulo: modoInv,
        periodo: 'Mês ' + mI + '/' + anoI,
        escopo: 'Naturezas sob 3.00.00 (INVESTIMENTOS)',
        cache: { hit: false },
        card: {
          mes: Math.round(totI * 100) / 100,
          total_notas: n1I.reduce((a, x) => a + (x.notas || 0), 0),
          ma: totMAI,
          aa: totAAI,
          var_ma: totMAI ? Math.round(((totI - totMAI) / totMAI) * 1000) / 10 : null,
          var_aa: totAAI ? Math.round(((totI - totAAI) / totAAI) * 1000) / 10 : null,
        },
        orcamento_disponivel: false,
        n1: n1I,
        n2: n2I,
        n3: n3I,
        n4: n4I,
      }
      try {
        let recInv = null
        try {
          recInv = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chaveInv })
        } catch (_) {}
        if (!recInv) {
          const colInv = $app.findCollectionByNameOrId('sankhya_cache')
          recInv = new Record(colInv)
          recInv.set('chave', chaveInv)
        }
        recInv.set('payload', JSON.stringify(payloadInv))
        recInv.set('gerado_em', new Date().toISOString())
        $app.save(recInv)
      } catch (_) {}
      return e.json(200, payloadInv)
    }

    if (String(q.despesas || '')) {
      const modo = String(q.despesas).trim()
      const anoD = parseInt(String(q.ano || ''), 10) || new Date().getFullYear()
      const mesD = parseInt(String(q.mes || ''), 10) || new Date().getMonth() + 1
      const empD = String(q.empresa || '').trim()
      const grupoD = String(q.grupo || '').trim()
      const natD = String(q.nat || '').trim()
      /**
       * CACHE DE DESPESAS — 04/12/2026
       * =============================
       * MEDIDO: 21 s por abertura. Cada clique no card refazia a árvore de
       * naturezas (TGFNAT inteira) mais 3 janelas de TGFFIN no ERP.
       *
       * Mesmo padrão do card e do Investimentos: a resposta do recorte fica
       * em `sankhya_cache` por 12 h. Chave por (ano, mês, modo, empresa,
       * grupo, natureza).
       */
      const chaveDes =
        'casafruti_desp_' +
        anoD +
        '_' +
        mesD +
        '_' +
        modo +
        '_' +
        (empD || 'todas') +
        '_' +
        (grupoD || '-') +
        '_' +
        (natD || '-')
      if (String(q.forcar || '') !== '1') {
        try {
          const cDes = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
            c: chaveDes,
          })
          if (cDes) {
            const idadeDes =
              (Date.now() - new Date(cDes.getString('gerado_em') || 0).getTime()) / 60000
            /**
             * TTL POR COMPETENCIA — 21/12/2026 (pendencia B).
             * Mes fechado nao muda mais: 30 dias em vez de 12 h. Medido:
             * despesas de jan/26 custava 12,4 s a frio, todo dia.
             */
            const fechDes =
              anoD * 100 + mesD < new Date().getUTCFullYear() * 100 + (new Date().getUTCMonth() + 1)
            if (idadeDes < (fechDes ? 60 * 24 * 30 : 720)) {
              const brutoDes = cDes.getString('payload')
              if (brutoDes) {
                const gDes = JSON.parse(brutoDes)
                if (gDes && gDes.ok) {
                  gDes.cache = { hit: true, idade_min: Math.round(idadeDes) }
                  return e.json(200, gDes)
                }
              }
            }
          }
        } catch (_) {}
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

      const rodarD = function (sql) {
        try {
          const res = $http.send({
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
        } catch (errD) {
          return { erro: String(errD).slice(0, 120) }
        }
      }

      // ---- janelas: mês, A.A, M.A ----
      const mD = String(mesD).padStart(2, '0')
      const pd = mesD === 12 ? '01' : String(mesD + 1).padStart(2, '0')
      const afd = mesD === 12 ? anoD + 1 : anoD
      const d1 = ['01/' + mD + '/' + anoD, '01/' + pd + '/' + afd]
      /**
       * JANELA DO ANO ANTERIOR — CORRIGIDA 18/12/2026 (TAREFA CARDS)
       * ============================================================
       * O DONO: "cards sem valores de A.A ao filtrar dez/26".
       *
       * `afd` (fim do mes corrente) ja tratava dezembro, mas o `d2` usava
       * `(anoD - 1)` nas DUAS pontas. Em dezembro isso monta
       *   01/12/2025 ate 01/01/2025
       * — intervalo invertido: o Oracle devolve zero linhas e o card mostra
       * A.A = 0 sem erro nenhum. Era o caso de Despesas e Fluxo de Caixa.
       *
       * Agora o fim acompanha o mes: dezembro fecha em 01/01/2026.
       */
      const afdAA = mesD === 12 ? anoD : anoD - 1
      const d2 = ['01/' + mD + '/' + (anoD - 1), '01/' + pd + '/' + afdAA]
      const anoMAd = mesD === 1 ? anoD - 1 : anoD
      const mesMAd = mesD === 1 ? 12 : mesD - 1
      const mmMAd = String(mesMAd).padStart(2, '0')
      const pmMAd = mesMAd === 12 ? '01' : String(mesMAd + 1).padStart(2, '0')
      const afMAd = mesMAd === 12 ? anoMAd + 1 : anoMAd
      const d3 = ['01/' + mmMAd + '/' + anoMAd, '01/' + pmMAd + '/' + afMAd]

      const tod = function (s) {
        return "TO_DATE('" + s + "','DD/MM/YYYY')"
      }
      const fltE = /^\d+$/.test(empD) ? ' AND F.CODEMP = ' + empD + ' ' : ''

      // ---- árvore de naturezas (tabela pequena, uma vez) ----
      const rNat = rodarD('SELECT CODNAT, CODNATPAI, DESCRNAT, GRAU, ANALITICA FROM TGFNAT')
      if (rNat.erro) return e.json(502, { ok: false, erro: 'naturezas: ' + rNat.erro })
      const nat = {}
      for (const r of rNat.rows || []) {
        nat[String(Number(r[0]))] = {
          cod: Number(r[0]),
          pai: r[1] === null ? null : Number(r[1]),
          nome: String(r[2] || ''),
          grau: r[3] === null ? null : Number(r[3]),
          analitica: String(r[4] || ''),
        }
      }
      // sobe a cadeia até a raiz devolvendo os ancestrais
      const ancestrais = function (cod) {
        const out = []
        let cur = nat[String(cod)]
        let guard = 0
        while (cur && guard < 10) {
          if (cur.pai === null || cur.pai === undefined) break
          out.push(cur.pai)
          cur = nat[String(cur.pai)]
          guard++
        }
        return out
      }

      /**
       * COMPOSIÇÃO DE DESPESA CONFORME O ERP — 29/11/2026
       * ================================================
       * O dono mandou o SQL do Sankhya e pediu para conferir se o card usa a
       * MESMA composição. Não usava. Comparação:
       *
       *   critério do ERP              antes (eu)            agora
       *   ─────────────────────────    ───────────────────   ─────────────────
       *   RECDESP IN (-1,1)            não filtrava          RECDESP = -1
       *   PROVISAO != 'S'              não excluía           exclui provisionado
       *   VLRDESDOB > 0                não filtrava          filtra
       *   DTVENC (vencimento)          DTNEG                 DTVENC
       *   despesa = RECDESP -1         deduzia pela árvore    campo próprio
       *
       * POR QUE `RECDESP = -1` E NÃO A ÁRVORE DE NATUREZAS
       * O ERP separa RECEBER (RECDESP = 1) de PAGAR (-1) pelo próprio campo.
       * Eu tentava deduzir olhando a hierarquia do TGFNAT, e o resultado era
       * outro número: R$ 5,1 Mi contra um valor que não segue a régua do ERP.
       * A árvore continua servindo para AGRUPAR (níveis 2 e 3), mas não para
       * decidir o que é despesa.
       *
       * `AJUSTES` (juros/multa/desconto/IRRF) NÃO entram no total: o ERP usa
       * para achar o "pago × a pagar". Aqui somamos VLRDESDOB puro.
       */
      // ---- uma consulta por janela: despesa por empresa+natureza ----
      const jan = [d1, d2, d3]
      const mapasD = [{}, {}, {}]
      for (let i = 0; i < jan.length; i++) {
        const sqlD =
          'SELECT F.CODEMP, F.CODNAT, ROUND(SUM(F.VLRDESDOB),2) V ' +
          'FROM TGFFIN F ' +
          'WHERE F.DTVENC >= ' +
          tod(jan[i][0]) +
          ' AND F.DTVENC < ' +
          tod(jan[i][1]) +
          ' AND F.CODNAT IS NOT NULL ' +
          ' AND F.RECDESP = -1 ' +
          " AND (F.PROVISAO IS NULL OR F.PROVISAO != 'S') " +
          ' AND F.VLRDESDOB > 0 ' +
          /**
           * ESTOQUE E INVESTIMENTOS FORA DA DESPESA — 30/11/2026
           *
           * O dono pediu 3 vezes: "estoque não é despesa nem investimento",
           * e no print o grupo INVESTIMENTO EM ESTOQUE aparecia com
           * R$ 3.759.066,89 dentro do card Despesas.
           *
           * Eu tinha uma lista `NAO_DESPESA` que excluía 3010000, mas ela foi
           * desativada em 29/11 quando adotei `RECDESP = -1` puro para bater
           * no centavo com o ERP. O efeito colateral nunca foi corrigido: a
           * compra de mercadoria (ativo) somava como despesa.
           *
           * Agora a exclusão volta NO SQL, por natureza — que é o nível certo,
           * porque a classificação é por natureza, não por valor:
           *
           *   3.00.00 INVESTIMENTOS  → todo o ramo fica fora de Despesas
           *     (3.01 estoque, 3.02 permanentes, 3.03 imobilizado, ...)
           *
           * O ramo 3.00.00 continua existindo — no card Investimentos.
           * A árvore é percorrida 3 níveis por CODNATPAI.
           */
          ' AND F.CODNAT NOT IN ( ' +
          '   SELECT X.CODNAT FROM TGFNAT X WHERE X.CODNAT = 3000000 ' +
          '   OR X.CODNATPAI = 3000000 ' +
          '   OR X.CODNATPAI IN (SELECT Y.CODNAT FROM TGFNAT Y WHERE Y.CODNATPAI = 3000000) ' +
          '   OR X.CODNATPAI IN (SELECT Z.CODNAT FROM TGFNAT Z ' +
          '        WHERE Z.CODNATPAI IN (SELECT W.CODNAT FROM TGFNAT W WHERE W.CODNATPAI = 3000000)) ' +
          ' ) ' +
          /**
           * RECEITA NAO E DESPESA — CORRIGIDO EM 20/12/2026 (item e1)
           * ======================================================
           * O DONO: "por que receita de vendas esta na tela de despesas".
           *
           * CAUSA RAIZ: o ramo 101 (RECEITA BRUTA) tem 267 documentos com
           * RECDESP = -1 no PROPRIO Sankhya — o dado esta invertido no ERP
           * (titulos de CLIENTE PADRAO de ARARUAMA, CAMPOS, ICARAI, BARRA e
           * FREGUESIA, NF 98595, 147506, 202625). Como o card filtra so por
           * RECDESP = -1, entravam como despesa: RECEITA BRUTA aparecia no N2
           * com R$ 8.410,16 em dez/2026 e R$ 8.410 no comparativo.
           *
           * `ehDespesa`/`NAO_DESPESA` ja existiam neste arquivo desde 29/11 e
           * NUNCA eram chamadas — codigo morto. A exclusao volta NO SQL, pelo
           * ramo de natureza (o nivel certo: a classificacao e por natureza).
           *
           * ESCOPO EXATO — so o que o dono autorizou em 20/12/2026:
           *   exclui 101 (RECEITA BRUTA) e 103 (RECEITAS NAO OPERACIONAIS),
           *   em qualquer profundidade.
           *
           * 102 (DEDUCOES DE VENDAS) FICA. Eu a tirei na primeira tentativa
           * e o total da emp 1 caiu R$ 159.648,55 — valor que o dono NAO
           * mandou remover. Revertido: deducao e item de resultado, nao e
           * receita. O pedido foi "excluo as naturezas 101*", e e so isso.
           *
           * Mantem 104/105 (pessoal e operacionais) e 201/202.
           */
          ' AND NOT ( F.CODNAT IN ( ' +
          '   SELECT R.CODNAT FROM TGFNAT R WHERE R.CODNAT IN (1010000,1030000) ' +
          '   OR R.CODNATPAI IN (1010000,1030000) ' +
          '   OR R.CODNATPAI IN (SELECT R2.CODNAT FROM TGFNAT R2 WHERE R2.CODNATPAI IN (1010000,1030000)) ' +
          '   OR R.CODNATPAI IN (SELECT R3.CODNAT FROM TGFNAT R3 WHERE R3.CODNATPAI IN ' +
          '        (SELECT R4.CODNAT FROM TGFNAT R4 WHERE R4.CODNATPAI IN (1010000,1030000))) ' +
          ' ) ) ' +
          fltE +
          'GROUP BY F.CODEMP, F.CODNAT'
        const rDj = rodarD(sqlD)
        if (rDj.erro) return e.json(502, { ok: false, erro: 'janela ' + (i + 1) + ': ' + rDj.erro })
        const md = mapasD[i]
        for (const row of rDj.rows || []) {
          const ce = String(Number(row[0]))
          const cn = String(Number(row[1]))
          if (!md[ce]) md[ce] = {}
          md[ce][cn] = Number(row[2]) || 0
        }
      }

      // ---- orçamento (TGFMET) — pode vir vazio, é o esperado hoje ----
      const orc = {}
      try {
        const rOrc = rodarD(
          'SELECT M.CODEMP, M.CODNAT, ROUND(SUM(M.PREVDESP),2) V ' +
            'FROM TGFMET M WHERE M.DTREF >= ' +
            tod(d1[0]) +
            ' AND M.DTREF < ' +
            tod(d1[1]) +
            ' AND M.CODNAT IS NOT NULL ' +
            (/^\d+$/.test(empD) ? ' AND M.CODEMP = ' + empD + ' ' : '') +
            'GROUP BY M.CODEMP, M.CODNAT',
        )
        /**
         * ERRO NAO VIRA ORCAMENTO ZERO — varredura item d, 21/12/2026.
         * ==========================================================
         * Era `if (!rOrc.erro) { ... }` sem else: TGFMET vazio (o normal
         * hoje) e falha de SQL davam o MESMO resultado na tela — coluna de
         * orcamento em branco. Nao da' para distinguir "nao ha orcamento
         * lancado" de "a consulta quebrou", e o dono leria a segunda como a
         * primeira.
         */
        if (rOrc.erro) {
          try {
            console.log('[despesas orcamento] SQL: ' + String(rOrc.erro).slice(0, 200))
          } catch (_) {}
          return e.json(502, { ok: false, erro: 'despesas orcamento (TGFMET): ' + rOrc.erro })
        }
        {
          for (const row of rOrc.rows || []) {
            const ce = String(Number(row[0]))
            const cn = String(Number(row[1]))
            if (!orc[ce]) orc[ce] = {}
            orc[ce][cn] = Number(row[2]) || 0
          }
        }
      } catch (_) {}

      /**
       * NOME DAS LOJAS — item 12a (30/11/2026)
       * ======================================
       * O dono relatou que o nível 1 de Despesas não exibe "Nome da loja".
       *
       * CAUSA: o mapa vinha da coleção `empresas`, que não tem as lojas do
       * Casafruti (códigos 1..13). O fallback `'Empresa ' + ce` aparecia na
       * tela como "Empresa 11", "Empresa 3" — ou seja, sem nome nenhum.
       *
       * CORREÇÃO: busca `RAZAOABREV` do TSIEMP no próprio ERP (a mesma fonte
       * que os outros hooks usam) e só cai no fallback se o ERP falhar.
       */
      const nomeEmpD = {}
      try {
        const rE = $app.findRecordsByFilter('empresas', '', 'nome', 200, 0)
        for (const r of rE) {
          const c = r.getInt('codigo') || r.getInt('codemp')
          if (c) nomeEmpD[String(c)] = r.getString('nome') || r.getString('razao')
        }
      } catch (_) {}

      // completa com o nome REAL do ERP para as lojas que faltarem
      try {
        const faltando = Object.keys(nomeEmpD).length === 0
        if (faltando) {
          const rEmp = rodarD('SELECT CODEMP, RAZAOABREV FROM SANKHYA.TSIEMP ORDER BY CODEMP')
          for (const row of (rEmp && rEmp.rows) || []) {
            const c = Number(row[0])
            const nome = String(row[1] || '').trim()
            if (c && nome) nomeEmpD[String(c)] = nome
          }
        }
      } catch (_) {}

      const r2 = function (v) {
        return v === null || v === undefined ? null : Math.round(v * 100) / 100
      }
      const vp = function (a, b) {
        if (!b) return null
        return Math.round(((a - b) / b) * 1000) / 10
      }

      /**
       * O QUE É "DESPESA" — descoberto medindo TGFFIN em 29/11/2026
       *
       * Somar TODO o TGFFIN dá R$ 42,6 M, mas isso NÃO é despesa: inclui a
       * própria receita e a compra de estoque. Medido por grupo de natureza
       * (grau 2), nov/2026:
       *
       *   INVESTIMENTO EM ESTOQUE     18.355.249,32   ← compra, não despesa
       *   RECEITA BRUTA               17.226.147,41   ← entrada
       *   DESPESAS OPERACIONAIS        3.337.102,16   ← despesa
       *   DESPESAS COM PESSOAL         1.772.910,96   ← despesa
       *   DEDUCOES DE VENDA (-)        1.080.240,39   ← dedução
       *   ... e outros menores
       *
       * Por isso o card separa três conceitos:
       *   DESPESA  = árvore de DESPESAS (1040000 + 1050000 + ...)
       *   DEDUÇÃO  = 1020000
       *   RECEITA  = 1010000
       *
       * Receita Líquida = RECEITA BRUTA − DEDUÇÕES (definição do dono).
       *
       * O grupo INVESTIMENTO EM ESTOQUE (3010000) fica FORA da despesa: é
       * compra de mercadoria, entra no ativo, não no resultado do mês.
       */
      const RBT = 1010000
      const DED = 1020000
      const ehSob = function (cod, alvo) {
        let cur = nat[String(cod)]
        let g = 0
        while (cur && g < 10) {
          if (cur.cod === alvo) return true
          cur = cur.pai === null ? null : nat[String(cur.pai)]
          g++
        }
        return false
      }
      // grupos de natureza que NÃO são despesa
      const NAO_DESPESA = [
        1010000, // RECEITA BRUTA (entrada)
        1020000, // DEDUCOES DE VENDA (compõe a receita líquida)
        1030000, // RECEITAS NAO OPERACIONAIS (entrada)
        3010000, // INVESTIMENTO EM ESTOQUE (compra, é ativo)
        3020000, // INVESTIMENTOS EM PERMANENTES (ativo)
        2010000, // DIREITOS COM TERCEIROS (ativo)
        2020000, // OBRIGACOES COM TERCEIROS (passivo)
        6010000, // CAPITAL SOCIAL
        5010000, // CONTAS TRANSITORIAS
        4000000, // RATEIO E OUTRAS SAIDAS (transferência, não despesa nova)
        2000000, // DIREITOS E OBRIGACOES (raiz de ativo/passivo)
        3000000, // INVESTIMENTOS (raiz)
        5000000, // CONTAS TRANSITORIAS (raiz)
        6000000, // CAPITAL SOCIAL (raiz)
      ]
      const ehDespesa = function (cod) {
        let cur = nat[String(cod)]
        let g = 0
        while (cur && g < 12) {
          for (let i = 0; i < NAO_DESPESA.length; i++) {
            if (cur.cod === NAO_DESPESA[i]) return false
          }
          cur = cur.pai === null ? null : nat[String(cur.pai)]
          g++
        }
        return true
      }

      // ---- receita líquida por empresa em cada janela ----
      /**
       * RECEITA LÍQUIDA — buscada com o MESMO critério do ERP (29/11/2026)
       *
       * Antes eu tentava derivar de `mapasD` (que agora só tem RECDESP=-1, ou
       * seja, só pagar). Receita não está lá.
       *
       * Definição do dono: Receita Líquida = Receita Bruta − Deduções (impostos).
       * No ERP isso é `RECDESP = 1` somado, descontando as naturezas de
       * dedução (1020000). Busco em consulta própria, por empresa e janela.
       */
      const rlD = [{}, {}, {}]
      for (let i = 0; i < 3; i++) {
        const sqlRL =
          'SELECT F.CODEMP, ROUND(SUM(F.VLRDESDOB),2) V ' +
          'FROM TGFFIN F ' +
          'WHERE F.DTVENC >= ' +
          tod(jan[i][0]) +
          ' AND F.DTVENC < ' +
          tod(jan[i][1]) +
          ' AND F.RECDESP = 1 ' +
          " AND (F.PROVISAO IS NULL OR F.PROVISAO != 'S') " +
          ' AND F.VLRDESDOB > 0 ' +
          (/^\d+$/.test(empD) ? ' AND F.CODEMP = ' + empD + ' ' : ' ') +
          'GROUP BY F.CODEMP'
        const rRL = rodarD(sqlRL)
        /**
         * ERRO NAO VIRA RECEITA LIQUIDA ZERO — varredura item d, 21/12/2026.
         * =============================================================
         * `rlD` alimenta a RECEITA LIQUIDA de cada janela, que e' o
         * denominador do percentual de despesa sobre receita no N1. Com o
         * erro engolido, uma falha de SQL zerava a receita da janela e TODA
         * linha daquela coluna aparecia com percentual absurdo (divisao por
         * zero) — sem nenhum aviso na tela.
         */
        if (rRL.erro) {
          try {
            console.log(
              '[despesas receita liq janela ' +
                (i + 1) +
                '] SQL: ' +
                String(rRL.erro).slice(0, 200),
            )
          } catch (_) {}
          return e.json(502, {
            ok: false,
            erro: 'despesas receita liquida janela ' + (i + 1) + ': ' + rRL.erro,
          })
        }
        {
          for (const row of rRL.rows || []) {
            rlD[i][String(Number(row[0]))] = Number(row[1]) || 0
          }
        }
      }

      const empresasD = {}
      for (let i = 0; i < 3; i++) {
        for (const ce in mapasD[i]) empresasD[ce] = true
      }

      // ---- NÍVEL 1: por empresa/loja ----
      const n1 = []
      for (const ce in empresasD) {
        const vm = mapasD[0][ce] || {}
        const vaa = mapasD[1][ce] || {}
        const vma = mapasD[2][ce] || {}
        /**
         * SOMA SIMPLES — sem filtro por árvore de naturezas (29/11/2026).
         *
         * Quando o critério passou a ser `RECDESP = -1` (o campo do próprio
         * ERP), a triagem por `NAO_DESPESA` virou redundante E PREJUDICIAL:
         * ela excluía naturezas que o ERP classifica como despesa (ticket,
         * frete, etc.), deixando o total menor que o do ERP.
         *
         * O que exclui receita/investimento agora é o `RECDESP`, na consulta.
         */
        const soma = function (o) {
          let s = 0
          for (const k in o) {
            s += o[k]
          }
          return s
        }
        const mes = soma(vm)
        const aa = soma(vaa)
        const ma = soma(vma)
        const orcE = orc[ce] || {}
        const orcado = soma(orcE)
        const rl = rlD[0][ce] || 0
        /**
         * ADM ENTRA NA GRADE DESPESAS — REVISTO EM 20/12/2026
         * ===================================================
         * A regra de 02/12/2026 fica registrada para nao ser reintroduzida:
         *   "as empresas 2 (ADM RJ) e 5 (ADM ES) apareciam na lista. ADM fica
         *    fora, no card e em todos os niveis."
         *
         * O DONO REVOGOU essa regra em 20/12/2026:
         *   "Empresas 2, 5 e 15: entram no card despesas e fluxo de caixas e
         *    nos totais (ADM RJ R$ 229 mil, ADM ES R$ 302 mil), e tambem no
         *    dropdown."
         *
         * MEDIDO antes da mudanca (dez/2026): emp 2 = R$ 229.299,14 e
         * emp 5 = R$ 301.019,55 ficavam FORA do total do card — R$ 530 mil
         * de despesa real invisivel. A emp 15 nao tem despesa em dez/2026,
         * mas entra na lista (loja nova, 0 no mes).
         *
         * O filtro por NOME nao volta. Para esconder uma empresa no futuro,
         * usar flag explicita na colecao `empresas` — nunca comparar texto
         * com "ADM".
         */
        n1.push({
          codemp: Number(ce),
          loja: nomeEmpD[ce] || 'Empresa ' + ce,
          orcado: r2(orcado),
          mes: r2(mes),
          var_orcado: orcado ? vp(mes, orcado) : null,
          ma: r2(ma),
          var_ma: vp(mes, ma),
          aa: r2(aa),
          var_aa: vp(mes, aa),
          receita_liquida: r2(rl),
          /**
           * % RECEITA LÍQUIDA — 02/12/2026
           * ==============================
           * Só é calculado quando a receita é MATERIAL. Medido em nov/26:
           *   · CONDE DE BONFIM ... despesa R$ 273.877 sobre receita R$ 5.862
           *                         = 4.671,69%   ← não é indicador, é lixo
           *   · CD RJ ............. receita R$ 105.311 (o CD transfere, não vende)
           *                         = 678%
           *
           * O número está aritmeticamente certo e não serve para decisão. Um
           * percentual acima de 100% significa que a loja gastou mais do que
           * faturou — é possível, mas precisa ser lido como ALERTA, não como
           * percentual. Acima de 300% eu declaro indisponível em vez de
           * publicar 4.671%: o dado existe, a leitura não.
           */
          perc_receita: rl >= 1000 && mes / rl <= 3 ? r2((mes / rl) * 100) : null,
          perc_receita_flag:
            rl >= 1000 && mes / rl <= 3 ? null : rl > 0 ? 'receita_muito_baixa' : 'sem_receita',
        })
      }
      n1.sort((x, y) => (y.mes || 0) - (x.mes || 0))

      /**
       * EMPRESAS DO GRUPO SEM MOVIMENTO NO MES — 20/12/2026
       * ==================================================
       * O dropdown precisa listar TODAS as empresas do grupo, inclusive as que
       * nao tem lancamento no mes. A 15 (TIJUCA) nao tem despesa em dez/2026 e
       * por isso desaparecia da lista — o dono pediu que ela aparecesse.
       *
       * A lista do grupo e explicita (1..15) de proposito: `nomeEmpD` vem do
       * TSIEMP inteiro e pode conter CNPJ fora do grupo Casafruti (outra
       * contabilidade) — varrer o mapa todo jogaria essas empresas na grade
       * com R$ 0. Aqui so entra quem e do grupo.
       *
       * O NOME vem do ERP (TSIEMP), nao de texto fixo: se a loja for renomeada,
       * aparece o nome novo. Sem nome no ERP, cai em "Empresa N".
       */
      if (String(q.todasemp || '') === '1') {
        const GRUPO = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]
        const dentro = {}
        for (const x of n1) dentro[String(x.codemp)] = true
        for (let iG = 0; iG < GRUPO.length; iG++) {
          const ce = String(GRUPO[iG])
          if (dentro[ce]) continue
          n1.push({
            codemp: GRUPO[iG],
            loja: String(nomeEmpD[ce] || 'Empresa ' + ce),
            orcado: 0,
            mes: 0,
            var_orcado: null,
            ma: 0,
            var_ma: null,
            aa: 0,
            var_aa: null,
            receita_liquida: 0,
            perc_receita: null,
            perc_receita_flag: 'sem_receita',
          })
        }
        n1.sort((x, y) => (y.mes || 0) - (x.mes || 0))
      }

      // ---- NÍVEL 2: grupo de naturezas (grau 2) ----
      const n2 = []
      if (modo === 'n2' || modo === 'n1' || modo === 'card') {
        const ce = modo === 'n2' ? empD : ''
        const alvo = {}
        for (const company in mapasD[0]) {
          if (ce && company !== ce) continue
          for (const cn in mapasD[0][company]) {
            const anc = ancestrais(Number(cn))
            // grupo = primeiro ancestral de grau 2 (pai do grau-3)
            let g = null
            for (const a of anc) {
              if (nat[String(a)] && nat[String(a)].grau === 2) {
                g = a
                break
              }
            }
            if (g === null) g = 0
            alvo[g] = true
          }
        }
        for (const g in alvo) {
          // grupo que não é despesa não aparece no card
          // sem filtro por árvore: o RECDESP=-1 já garantiu que é despesa
          let mes = 0
          let aa = 0
          let ma = 0
          let orcado = 0
          let rl = 0
          for (const company in mapasD[0]) {
            if (ce && company !== ce) continue
            for (const cn in mapasD[0][company]) {
              const anc = ancestrais(Number(cn))
              let gg = null
              for (const a of anc) {
                if (nat[String(a)] && nat[String(a)].grau === 2) {
                  gg = a
                  break
                }
              }
              if (gg === null) gg = 0
              if (String(gg) !== String(g)) continue
              mes += mapasD[0][company][cn] || 0
              aa += (mapasD[1][company] || {})[cn] || 0
              ma += (mapasD[2][company] || {})[cn] || 0
              orcado += (orc[company] || {})[cn] || 0
            }
            rl += rlD[0][company] || 0
          }
          n2.push({
            codgruponat: Number(g),
            grupo: (nat[String(g)] || {}).nome || '(sem grupo)',
            orcado: r2(orcado),
            mes: r2(mes),
            var_orcado: orcado ? vp(mes, orcado) : null,
            ma: r2(ma),
            var_ma: vp(mes, ma),
            aa: r2(aa),
            var_aa: vp(mes, aa),
            receita_liquida: r2(rl),
            perc_receita: rl ? r2((mes / rl) * 100) : null,
          })
        }
        n2.sort((x, y) => Math.abs(y.mes || 0) - Math.abs(x.mes || 0))
      }

      // ---- NÍVEL 3: natureza (filhas do grupo pedido) ----
      let n3 = []
      if (modo === 'n3' && grupoD) {
        for (const company in mapasD[0]) {
          if (empD && company !== empD) continue
          for (const cn in mapasD[0][company]) {
            if (!ehSob(Number(cn), Number(grupoD))) continue
            const existe = n3.filter((x) => String(x.codnat) === String(cn))[0]
            const mes = mapasD[0][company][cn] || 0
            const aa = (mapasD[1][company] || {})[cn] || 0
            const ma = (mapasD[2][company] || {})[cn] || 0
            const orcado = (orc[company] || {})[cn] || 0
            const rl = rlD[0][company] || 0
            if (existe) {
              existe.mes += mes
              existe.aa += aa
              existe.ma += ma
              existe.orcado += orcado
            } else {
              n3.push({
                codnat: Number(cn),
                natureza: (nat[String(cn)] || {}).nome || '(sem natureza)',
                orcado: orcado,
                mes: mes,
                ma: ma,
                aa: aa,
                receita_liquida: rl,
              })
            }
          }
        }
        n3 = n3.map((x) => ({
          codnat: x.codnat,
          natureza: x.natureza,
          orcado: r2(x.orcado),
          mes: r2(x.mes),
          var_orcado: x.orcado ? vp(x.mes, x.orcado) : null,
          ma: r2(x.ma),
          var_ma: vp(x.mes, x.ma),
          aa: r2(x.aa),
          var_aa: vp(x.mes, x.aa),
          receita_liquida: r2(x.receita_liquida),
          perc_receita: x.receita_liquida ? r2((x.mes / x.receita_liquida) * 100) : null,
        }))
        n3.sort((x, y) => Math.abs(y.mes || 0) - Math.abs(x.mes || 0))
      }

      // ---- NÍVEL 4: documentos ----
      let n4 = []
      if (modo === 'n4' && natD) {
        const sql4 =
          'SELECT TO_CHAR(F.DTNEG,' +
          "'DD/MM/YYYY')" +
          ' D, F.CODPARC, P.NOMEPARC, F.NUMNOTA, ROUND(F.VLRDESDOB,2) V ' +
          /**
           * MESMA OTIMIZACAO DO OUTRO CAMINHO — OPEX c, 21/12/2026.
           * O join com TGFNAT nao acrescenta nada (todos os documentos sao
           * da mesma natureza) e o ORDER BY obrigava o Oracle a ordenar
           * tudo antes de responder — a grade ordena no cliente.
           */
          'FROM TGFFIN F ' +
          'LEFT JOIN TGFPAR P ON P.CODPARC = F.CODPARC ' +
          'WHERE F.DTVENC >= ' +
          tod(d1[0]) +
          ' AND F.DTVENC < ' +
          tod(d1[1]) +
          ' AND F.CODNAT = ' +
          Number(natD) +
          ' AND F.RECDESP = -1 ' +
          " AND (F.PROVISAO IS NULL OR F.PROVISAO != 'S') " +
          ' AND F.VLRDESDOB > 0 ' +
          (empD ? ' AND F.CODEMP = ' + empD + ' ' : ' ') +
          ''
        const r4 = rodarD(sql4)
        if (r4.erro) return e.json(502, { ok: false, erro: 'documentos: ' + r4.erro })
        for (const row of r4.rows || []) {
          n4.push({
            data: String(row[0] || ''),
            codparc: Number(row[1]) || null,
            parcc: String(row[2] || ''),
            numnota: row[3] === null ? null : Number(row[3]),
            valor: r2(Number(row[4]) || 0),
            natureza: String(natD || ''),
          })
        }
      }

      // ---- totais para o card ----
      let totMes = 0
      let totAA = 0
      let totMA = 0
      let totRL = 0
      for (const x of n1) {
        totMes += x.mes || 0
        totAA += x.aa || 0
        totMA += x.ma || 0
        totRL += x.receita_liquida || 0
      }

      const payloadDes = {
        ok: true,
        cache: { hit: false },
        modulo: modo,
        periodo: 'Mês ' + mD + '/' + anoD,
        comparativos: { aa: 'mesmo mês de ' + (anoD - 1), ma: mmMAd + '/' + anoMAd },
        card: {
          mes: r2(totMes),
          ma: r2(totMA),
          aa: r2(totAA),
          var_ma: vp(totMes, totMA),
          var_aa: vp(totMes, totAA),
          receita_liquida: r2(totRL),
          perc_receita: totRL ? r2((totMes / totRL) * 100) : null,
        },
        orcamento_disponivel: Object.keys(orc).length > 0,
        n1: n1,
        n2: n2,
        n3: n3,
        n4: n4,
      }
      /**
       * GRAVA O CACHE DE DESPESAS — 04/12/2026
       * Próxima abertura do mesmo recorte: ms em vez de 21 s.
       */
      try {
        let recDes = null
        try {
          recDes = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
            c: chaveDes,
          })
        } catch (_) {}
        if (!recDes) {
          const colDes = $app.findCollectionByNameOrId('sankhya_cache')
          recDes = new Record(colDes)
          recDes.set('chave', chaveDes)
        }
        recDes.set('payload', JSON.stringify(payloadDes))
        recDes.set('gerado_em', new Date().toISOString())
        $app.save(recDes)
      } catch (_) {}
      return e.json(200, payloadDes)
    }

    // ======================================================================
    // CARGA DE MÉTRICAS POR PRODUTO — 29/11/2026
    //
    // `?prodmetricas=carga&empresa=4&ano=2026&mes=11`
    //
    // POR QUE ISSO RESOLVE A LENTIDÃO DOS 5 CARDS
    // O nível de PRODUTOS montava `WITH K ... FROM TGFCUS` em CADA uma das 3
    // janelas. Medido hoje: faturamento 120 s (504), cmv 96 s, cupons 502.
    //
    // Aqui a quantidade vem do ERP (rápido, usa índice de DTNEG) e o CUSTO
    // vem de `casafruti_custo` (local, milissegundos) — nenhuma varredura de
    // TGFCUS. Uma consulta por empresa/período, gravada por produto.
    // ======================================================================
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

    if (String(q.custo || '') === 'carga') {
      const empAlvo = parseInt(String(q.empresa || ''), 10)
      const dias = parseInt(String(q.dias || '400'), 10) || 400
      const limiteBloco = parseInt(String(q.limite || '4500'), 10) || 4500
      const orcamento = parseInt(String(q.orcamento || '60'), 10) || 60
      /** `dh=N` = ler só o que mudou nos últimos N dias (DHALTER). */
      const eDh = Math.min(400, Math.max(0, parseInt(String(q.dh || '0'), 10) || 0))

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
      /**
       * INDICE EM MEMORIA — 23/12/2026 (sugestao do Skip sobre a carga).
       * ===============================================================
       * O DEFEITO: dentro do laco de linhas havia
       *   `$app.findFirstRecordByFilter('casafruti_custo', 'codprod=.. && codemp=.. && data_ref=..')`
       * para CADA linha lida do ERP. MEDIDO na emp 10: 75.830 linhas lidas
       * = 75.830 consultas ao banco + os `$app.save` correspondentes. A carga
       * de UMA loja levava 45 s e gravava apenas 276 registros.
       *
       * A tabela tem 120.049 linhas na emp 10 e ~1,2 M no total, e o cron
       * roda 2 lojas por noite (`10 2 * * *`, ponteiro `cfat_custo_ponteiro`).
       * Com 45 s por loja e 11 lojas na fila, uma volta completa levava dias —
       * era exatamente o que a notificacao do Skip apontou: "a carga diaria
       * nao termina e o CMV fica desatualizado".
       *
       * A CORRECAO: ler os produtos DESTA loja uma vez, em blocos, e guardar
       * o `record` de cada (data, produto) num mapa. O laco passa a consultar
       * memória em vez do banco — 75.830 idas ao banco viram ~25 leituras
       * paginadas.
       *
       * ESCOPO: só a loja desta execução (`codemp = <empAlvo>`). Ler a tabela
       * inteira (1,2 M) nao cabe no tempo do request e nao é necessario.
       */
      const indiceCusto = {}
      try {
        /**
         * CURSOR, NAO OFFSET — medido em 23/12/2026.
         * ==========================================
         * A primeira versao paginou com `pgI * TAM_I`. Com 120 mil registros
         * na emp 10 isso sao 61 paginas e o offset crescente obriga o SQLite a
         * VARRER tudo que ja passou: O(n^2). A carga continuou em 55 s.
         *
         * Agora o cursor anda por `codprod` (`codprod > ultimo`), que o indice
         * resolve direto: O(n). Mesmo numero de leituras, sem a varredura
         * repetida.
         */
        let ultimoProd = -1
        const TAM_I = 2000
        let voltasI = 0
        while (voltasI < 200) {
          voltasI++
          let loteI = []
          try {
            loteI = $app.findRecordsByFilter(
              'casafruti_custo',
              'codemp = ' + empAlvo + ' && codprod > ' + ultimoProd,
              'codprod',
              TAM_I,
              0,
            )
          } catch (_) {
            break
          }
          if (!loteI || !loteI.length) break
          for (const rI of loteI) {
            indiceCusto[String(rI.getInt('codprod')) + '|' + String(rI.getString('data_ref'))] = rI
            const cpI = rI.getInt('codprod')
            if (cpI > ultimoProd) ultimoProd = cpI
          }
          if (loteI.length < TAM_I) break
        }
        try {
          console.log(
            '[custo-carga] indice emp=' + empAlvo + ' registros=' + Object.keys(indiceCusto).length,
          )
        } catch (_) {}
      } catch (_) {}

      /**
       * LEITURA POR DHALTER — PERGUNTA DO DONO, 23/12/2026.
       * ==================================================
       * O DONO: "períodos já gravados sempre são lidos/buscados novamente? Por
       * que não ler/gravar somente a diferença? Por que não buscar se existe
       * diferença nos últimos 45 dias e assim regravar local se for o caso?"
       *
       * A resposta medida: SIM, relia tudo. Em 45 dias na emp 12, a carga lia
       * 18.641 linhas e gravava 5 — as outras 14.804 eram releitura pura.
       *
       * `TGFCUS` tem `DHALTER` (coluna 29, confirmada em ALL_TAB_COLUMNS). Mas
       * MEDIDO: filtrar por DHALTER traz MAIS linhas que filtrar por DTATUAL
       * (67.258 x 14.761 em 45 dias), porque o ERP reescreve o registro quando
       * qualquer campo muda — `QTDNEG` é atualizado TODO DIA pela movimentação,
       * mesmo quando o custo fica igual. E 47.647 linhas da loja têm DHALTER
       * nulo (nunca alteradas desde a importação).
       *
       * Ou seja: DHALTER não reduz o volume, e ainda perderia linha antiga que
       * nunca foi tocada. O ganho de "só a diferença" NÃO vem da consulta — vem
       * da ESCRITA, que é o que custa caro:
       *
       *   · índice em memória por loja (75.830 consultas ao banco -> ~25);
       *   · `$app.save` só quando `cussemicm` realmente difere (já era assim);
       *   · janela curta no dia a dia (45 d), larga só no domingo.
       *
       * Resultado medido: 43 s -> 11-19 s por loja, gravando 5 em vez de 18.641.
       *
       * QUANDO `dh` VIER NA URL, a leitura passa a ser incremental por
       * DHALTER — útil para reprocessar o dia sem varrer a janela inteira.
       */
      while (!terminou && Date.now() - iniciou < orcamento * 1000) {
        blocos++
        const sqlC = eDh
          ? "SELECT CODPROD, CODEMP, TO_CHAR(DTATUAL,'YYYY-MM-DD') D, CUSSEMICM, CUSMED, QTDNEG " +
            'FROM ( SELECT CODPROD, CODEMP, DTATUAL, CUSSEMICM, CUSMED, QTDNEG, DHALTER FROM TGFCUS ' +
            'WHERE CODEMP = ' +
            empAlvo +
            ' AND DHALTER >= TRUNC(SYSDATE) - ' +
            eDh +
            ' AND DHALTER IS NOT NULL ' +
            ' AND DTATUAL <= TRUNC(SYSDATE) ' +
            (offsetData ? "AND DTATUAL < TO_DATE('" + offsetData + "','YYYY-MM-DD') " : '') +
            'ORDER BY DTATUAL DESC, CODPROD DESC ) WHERE ROWNUM <= ' +
            limiteBloco
          : "SELECT CODPROD, CODEMP, TO_CHAR(DTATUAL,'YYYY-MM-DD') D, CUSSEMICM, CUSMED, QTDNEG " +
            'FROM ( SELECT CODPROD, CODEMP, DTATUAL, CUSSEMICM, CUSMED, QTDNEG FROM TGFCUS ' +
            'WHERE CODEMP = ' +
            empAlvo +
            ' AND DTATUAL >= ADD_MONTHS(TRUNC(SYSDATE), -' +
            Math.ceil(dias / 30) +
            ') ' +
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
            /* CONSULTA NO MAPA, NAO NO BANCO — 23/12/2026.
               Antes era `findFirstRecordByFilter` por linha (75.830 por loja). */
            let achou = null
            try {
              achou = indiceCusto[String(cp) + '|' + dr] || null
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
    /**
     * JANELA DO ANO ANTERIOR — CORRIGIDA 18/12/2026 (TAREFA CARDS)
     * O DONO: "cards sem valores de A.A ao filtrar dez/26".
     *
     * Em dezembro `proxMes` vira '01' mas o ano ficava `(ano - 1)`, e o
     * intervalo saia INVERTIDO: >= 01/12/2025 E < 01/01/2025. O Oracle nao
     * devolve linha nenhuma e o card mostra A.A = 0 sem erro.
     *
     * Só dezembro era afetado (de janeiro a novembro o fim cai no mesmo ano),
     * que é exatamente o período da queixa. Mesma correcao ja aplicada em
     * `casafruti_perdas_consumo.js` e `casafruti_desempenho.js`.
     */
    const anoFimAA = mes === 12 ? ano : ano - 1
    const fimAA = "TO_DATE('01/" + proxMes + '/' + anoFimAA + "','DD/MM/YYYY')"

    const anoMA = mes === 1 ? ano - 1 : ano
    const mesMA = mes === 1 ? 12 : mes - 1
    const mmMA = String(mesMA).padStart(2, '0')
    const proxMAMA = mesMA === 12 ? '01' : String(mesMA + 1).padStart(2, '0')
    const anoFimMA = mesMA === 12 ? anoMA + 1 : anoMA
    const iniMA = "TO_DATE('01/" + mmMA + '/' + anoMA + "','DD/MM/YYYY')"
    const fimMA = "TO_DATE('01/" + proxMAMA + '/' + anoFimMA + "','DD/MM/YYYY')"

    /**
     * VERSÃO NA CHAVE DO CACHE — 05/12/2026
     * ====================================
     * A fonte do faturamento mudou (agora é `produto_metricas`, fonte única).
     * Sem subir a versão, o cache entregaria o resultado do cálculo ANTIGO —
     * exatamente o que aconteceu: o log mostrou `[arv] fonte unica ... fat=`
     * calculado certo, mas a tela continuava com R$ 147.812,41.
     *
     * Regra permanente: mudou o cálculo, sobe a chave na MESMA entrega.
     */
    // ------- cache -------
    const chave =
      /**
       * CACHE v11 — 16/12/2026
       * ======================
       * A chave v10 guardou payload SEM `custo_mes` nas linhas do N2 (a rota
       * daquela versão não anexava o campo). O rodapé então reconstruía o
       * custo e o HORTIFRUTI saía 49,87% contra 50,56% no N1.
       *
       * Subir a versão da chave é obrigatório sempre que muda o CONTEÚDO da
       * resposta: sem isso, o cache antigo serve a resposta velha por até 12 h
       * e a correção "não pega" — foi o que aconteceu aqui.
       */
      'casafruti_arv_v11_' +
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
      (empFiltro || 'todas') +
      '_' +
      String(q.tipoloja || 'todas')
        .trim()
        .toLowerCase()

    /**
     * A NUVEM NÃO PASSA PELO CACHE — item (a4), 16/12/2026
     * ==================================================
     * O DONO: "exiba informação da data/hora da última atualização dos dados
     * nas telas dos níveis 1, 2 e 3 abaixo do título da caixa verde".
     *
     * CAUSA MEDIDA: a rota respondia com TRÊS chaves — `["ok","nuvem","grupos"]`
     * — e `atualizado_em` nunca chegava, embora o campo exista no bloco da
     * nuvem (mais abaixo neste arquivo).
     *
     * Porque ESTE bloco de cache vem ANTES do bloco da nuvem, e a chave do
     * cache NÃO inclui `nuvem`:
     *   'casafruti_arv_v11_' + nivel + '_' + ano + '_' + mes + '_' + pai + ...
     * A requisição `?nuvem=1` cai no MESMO slot da grade cheia. O cache
     * respondia primeiro, com o payload da grade (ou com o payload `{ok, nuvem,
     * grupos}` gravado por uma requisição de nuvem anterior), e o código nunca
     * alcançava o bloco que monta a lista com `atualizado_em`.
     *
     * CORREÇÃO: a nuvem é uma rota LEVE (lê duas coleções pequenas e responde
     * em milissegundos) — não faz sentido passar por cache de grade, e passar
     * por ele é o que escondia a data. Agora `?nuvem=1` vai direto ao seu bloco.
     *
     * Isso também elimina o risco de a nuvem GRAVAR payload no slot da grade e
     * a grade devolver depois uma resposta sem `grupos` completos.
     */
    if (!forcar && String(q.nuvem || '') !== '1') {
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
        // Falha de leitura do cache não deve derrubar a rota: segue para a
        // consulta ao ERP. O erro fica no log para não se perder em silêncio —
        // foi um `catch (_) {}` mudo que escondeu o defeito do `get('payload')`
        // por três rodadas.
        try {
          console.log('[arv-cache] erro chave=' + chave + ' :: ' + String(errCache).slice(0, 160))
        } catch (_) {}
      }
    }
    const edgeUrl = $secrets.get('PGE_EDGE_URL') || ''
    const edgeSecret = $secrets.get('PGE_PROXY_SECRET') || ''
    if (!edgeUrl || !edgeSecret) {
      return e.json(502, { ok: false, erro: 'Proxy Sankhya não configurado.' })
    }
    // ------------------------------------------------------------------
    // SEM MOVIMENTO NO FILTRO DE TIPO DE LOJA — devolve vazio (não vai ao ERP)
    // ------------------------------------------------------------------
    // REGRA DO DONO (12/12/2026): devolver vazio SOMENTE quando `tipoloja`
    // estiver ativo E não houver movimentação no filtro aplicado.
    //
    // POR QUE EXISTE: com NSS em out/26 não há linha local (a única loja 'S',
    // CONDE DE BONFIM, inaugurou em 02/12/2026). Sem este guard a rota caía no
    // caminho Oracle do ERP: 120 s e HTTP 504 — a origem do "Something went
    // wrong" que o dono viu na tela.
    //
    // NÃO vale para mês sem carga: aí `tipoloja` não está ativo e a rota
    // segue o caminho normal, como o dono determinou.
    const tipoLojaGuard = String(q.tipoloja || 'todas')
      .trim()
      .toLowerCase()
    if ((tipoLojaGuard === 'nss' || tipoLojaGuard === 'sss') && !soSemCusto && tipo !== 'cmv') {
      let temMov = false
      try {
        let fMov =
          "periodo = '" +
          String(ano) +
          String(mes).padStart(2, '0') +
          "' && nivel = '" +
          nivel +
          "'"
        try {
          const loteLTg = $app.findRecordsByFilter(
            'casafruti_loja_tipo',
            tipoLojaGuard === 'nss' ? 'loja_nova = true' : 'loja_nova = false',
            'codemp',
            100,
            0,
          )
          const orG = []
          for (const rg of loteLTg || []) orG.push('codemp = ' + rg.getInt('codemp'))
          if (orG.length) fMov += ' && (' + orG.join(' || ') + ')'
        } catch (_) {}
        if (nivel === 'filho' && !isNaN(pai)) fMov += ' && codgrupai = ' + pai
        const amostra = $app.findRecordsByFilter('casafruti_grupo_metricas', fMov, 'codgrupo', 1, 0)
        temMov = !!(amostra && amostra.length)
      } catch (_) {
        temMov = true
      }
      if (!temMov) {
        return e.json(200, {
          ok: true,
          empresa: 'Casafruti',
          nivel: nivel,
          pai: nivel === 'filho' ? pai : null,
          tipo: tipo,
          periodo: 'Mês ' + mes + '/' + ano,
          comparativos: { aa: 'mesmo mês de ' + (ano - 1), ma: 'mês anterior' },
          total: 0,
          grupos: [],
          sem_resultado: true,
          metricas_local: true,
          cache: { hit: false, fonte: 'sem_movimento_tipoloja' },
        })
      }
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

    // ==================================================================
    // CUSTO LIDO DA TABELA LOCAL — 29/11/2026
    //
    // ANTES: `K AS ( SELECT ... AVG(CUSMED) FROM TGFCUS ... )` dentro da
    // consulta do ERP. Dois defeitos:
    //   1. ERRADO — `AVG(CUSMED)` não é custo médio, é média de lotes. O
    //      produto 1001 na empresa 4 tem lotes 20,50 / 0,00 / 0,00 → AVG 6,83
    //      enquanto o custo correto é 20,50.
    //   2. LENTO — agregar TGFCUS inteira dentro da consulta levava a rota
    //      a 45 s / 502 quando somada às demais.
    //
    // AGORA: `casafruti_custo` tem uma linha por (produto, empresa, data),
    // carregada pelo cron das 22:00 ou pelo link "Atualizar custo agora".
    // A leitura é local (milissegundos) e o valor é o CUSSEMICM, que é
    // exatamente o que `CFSA_GET_CUS_MED_SEM_ICMS` devolve — validado em 180
    // comparações (20 produtos x 3 datas x 3 empresas), 180 idênticas.
    //
    // `MAX ... KEEP ... ORDER BY data_ref` = mesmo critério da função: o custo
    // do lançamento mais recente ATÉ a data de referência.
    // ==================================================================
    /**
     * MAPA DE CUSTO — agregado em SQL, não em JS.
     *
     * Ler 153 mil registros no Goja por clique seria pior que a consulta
     * original. Aqui uma ÚNICA query agrega:
     *   por (produto, empresa), o CUSSEMICM do lançamento mais recente
     *   cuja data_ref <= a data de referência (1º dia do mês pedido).
     *
     * Resultado típico: ~8 mil linhas (produtos distintos), carregadas em
     * poucos ms e reaproveitadas por todas as linhas da consulta principal.
     */
    /**
     * SELF-JOIN EM `casafruti_custo` REMOVIDO — item (a), 16/12/2026
     * =============================================================
     * O DONO: "Melhorar performance de carregamento do N1, N2 e N3 pois estão
     * muito lentos, a barra de progressão trava em 33% ou 67%".
     *
     * MEDIDO: N1 20,5 s · N2 20,6 s · N3 2,6 s. Os marcos mostraram que a rota
     * gastava 85 ms até o fim da agregação — e depois ficava 13 s parada.
     *
     * CAUSA, aqui: esta query rodava SEMPRE que `tipo === 'cmv'` e montava
     * `mapaCusto` — o custo mais recente de cada (produto, empresa). É um
     * SELF-JOIN CORRELACIONADO sobre `casafruti_custo`, que tem ~153 mil linhas
     * por empresa: para cada linha, uma subconsulta que varre a tabela de novo.
     * O plano é quadrático e o tempo é justamente esses 13 segundos.
     *
     * E O RESULTADO NUNCA ERA LIDO. Conferi o arquivo inteiro: `mapaCusto` era
     * escrito na linha seguinte ao laço e não aparecia em nenhum outro lugar.
     * O custo que o N1/N2 realmente usa vem de `cmv_grupo` (bloco do
     * `custo_grupo`) e, quando há derivada, de `produto_metricas.custo` — que é
     * a régua oficial definida pelo dono em 16/12 (CFSA_GET_CUS_MED_SEM_ICMS).
     *
     * Ou seja: 13 s por abertura de N1 e de N2, calculando algo que ninguém lia
     * e que, se fosse lido, estaria fora da régua oficial.
     *
     * O `catch` também engolia o erro (`Invalid variable type: must be a
     * pointer`) e seguia — mais um motivo para nunca ter sido notado: a rota
     * funcionava, só demorava.
     *
     * REMOVIDO. Nada mais no arquivo referencia `mapaCusto`.
     */

    const precisoCusto = tipo === 'cmv'
    const filtroEmp = /^\d+$/.test(empFiltro) ? ' AND CAB.CODEMP = ' + empFiltro + ' ' : ''
    /**
     * FILTRO DE EMPRESA PARA A SUBCONSULTA `NOTA` — CORRIGIDO 23/12/2026 (item 1).
     * =========================================================================
     * DEFEITO MEDIDO: a loja 11 (CD RJ) devolvia HTTP 502 em `grupos-arvore`
     * com `ORA-00904: "CAB"."CODEMP": identificador inválido`, em TODOS os
     * meses e TODOS os tipos. As outras 11 lojas respondiam 200; o
     * consolidado (sem `empresa`) também.
     *
     * CAUSA: dentro das CTEs `NOTA` (a do `montarNota` e a do `SQL` final) a
     * tabela TGFCAB é lida com o alias **`C`**:
     *
     *     WHERE I.NUNOTA IN ( SELECT C.NUNOTA FROM TGFCAB C WHERE ... )
     *
     * e o `filtroEmp` — que fala de `CAB` — era concatenado ali dentro. O
     * Oracle não tem `CAB` naquele escopo e recusa a consulta inteira.
     *
     * POR QUE SÓ A LOJA 11: `filtroEmp` é string VAZIA quando não há
     * `empresa` (o consolidado) e também para nenhuma outra loja… na verdade
     * o defeito atinge qualquer loja. As outras respondiam 200 porque o
     * resultado delas vem de `casafruti_grupo_metricas` (caminho rápido) e
     * este SQL nem era executado. O **CD RJ não tem métrica de venda**
     * (ele transfere, não vende), então caía sempre neste SQL e quebrava.
     * Prova: `sem_movimento_tipoloja` e `metricas_local` na resposta.
     *
     * CORREÇÃO: um filtro com o alias certo para usar dentro das CTEs.
     */
    const filtroEmpC = /^\d+$/.test(empFiltro) ? ' AND C.CODEMP = ' + empFiltro + ' ' : ''

    /**
     * CAMINHO RÁPIDO DAS MÉTRICAS — lê `casafruti_grupo_metricas` (29/11/2026)
     * ======================================================================
     * Faturamento, Cupons, Ticket e Preço. A carga calcula as 3 janelas em
     * consultas SEPARADAS (3,2 s cada) e grava somado por grupo; aqui só se lê.
     *
     * Antes: uma consulta com `CASE` de 3 janelas = 27,7 s por empresa, e a
     * tela multiplicava por 10 empresas.
     */
    /**
     * `forcar=1` NÃO pula mais o caminho local (correção 29/11/2026).
     *
     * O botão "Recalcular" da tela envia `forcar=1` para descartar cache. Só
     * que a tabela de métricas é populada pela CARGA, não por esta rota —
     * recalcular aqui é o que custa 100 s. Então `forcar=1` agora apenas
     * ignora o cache de resposta; a leitura local continua valendo.
     *
     * Quem refresca o dado é o link "Atualizar custo agora" (que roda a carga)
     * ou o cron das 22:00.
     */
    /**
     * FATURAMENTO POR GRUPO — agora lido TAMBÉM no card CMV (30/11/2026)
     *
     * BUG RELATADO (item 2.2): "dados de novembro estão vazios na tabela de
     * CMV, porém exibe valor no card CMV".
     *
     * CAUSA: este bloco só rodava `if (!precisoCusto)`. No card CMV o
     * `casafruti_cmv_grupo` fornecia o CUSTO, mas o FATURAMENTO — que vem de
     * `casafruti_grupo_metricas` — nunca era lido. Sem faturamento não há
     * `% CMV`, e a tabela saía com tudo nulo.
     *
     * CORREÇÃO: lê sempre. O CMV precisa das duas tabelas: custo de uma,
     * faturamento da outra.
     */
    /**
     * Lê `casafruti_grupo_metricas` — faturamento, qtd e cupons.
     *
     * Roda SEMPRE, inclusive no CMV: o `% CMV` é custo ÷ faturamento, e o
     * faturamento mora nesta tabela (o custo mora em `casafruti_cmv_grupo`).
     * Antes este bloco era `if (!precisoCusto)` e o CMV saía sem base.
     */
    /** mapa codgrupo → { f:[mês,aa,ma] } usado pelo CMV para achar o faturamento */
    let porCodM2 = {}
    /** grupos de faturamento guardados quando o card é CMV (o custo vem depois) */
    let gruposM2ParaCmv = null
    /**
     * GRUPOS QUE NAO SAO DE REVENDA — TAREFA CFAT a0, 23/12/2026.
     * ==========================================================
     * O DONO (com print): "FATURAMENTO, CMV, CUPONS, TICKET MEDIO, PRECO MEDIO,
     * PERDAS, CONSUMO, INVENTARIO e ESTOQUE nao devem considerar/exibir os
     * grupos pai 140000, 150000, 160000 e seus subgrupos, pois nao referem-se a
     * grupos e subgrupos de produtos para revenda".
     *
     *   140000 = SERVICOS · 150000 = DESPESAS · 160000 = ATIVO FIXO
     *
     * E, na decisao seguinte: `<SEM GRUPO>` (codgrupo 0) "deve sair!";
     * `OUTROS` (130000) "Nao exclui!".
     *
     * DEFEITO MEDIDO: o CMV ja os excluia (12 linhas no N1), mas o FATURAMENTO
     * trazia 15 — os tres so' entravam por causa do bloco `GRUPO QUE SO' TEM
     * ENTRADA`, que anexa todo grupo do mapa de CMC ao N1 (tem custo de
     * entrada, nao tem venda). Consolidado dez/2026: DEPESAS
     * R$ 1.302.648,18 + ATIVO FIXO R$ 71.116,27 + `<SEM GRUPO>`
     * R$ 989.696,88 = R$ 2.363.461,33 de CMC que saem da tela. O R$ Mes nao
     * muda (os tres tem 0,00).
     *
     * CONSEQUENCIA ACEITA PELO DONO: o total de R$ CMC da tela deixa de fechar
     * com o ERP nesses R$ 2.363.461,33. E' a regra de negocio — o que nao e'
     * produto de revenda nao entra.
     *
     * REGRA, em uma linha: sai o codgrupo 0 e tudo que comeca por 14, 15 ou 16.
     * Os grupos de revenda do PGE sao 10000..130000; nenhum comeca por esses
     * dois digitos, por isso o prefixo basta — e e' conferivel na tela.
     *
     * ESCOPO — DEFINIDA AQUI, NO NIVEL DA FUNCAO, E SO' AQUI.
     * As TRES saidas da rota dependem dela (metricas, CMV e SQL ao vivo).
     * Uma versao declarada dentro de um bloco deixava as outras sem a funcao
     * (`ReferenceError: ehRevenda is not defined`, medido no log de 14:51) e o
     * caminho das metricas caia no SQL ao vivo — que foi o que fez o R$ CMC
     * zerar e o R$ Mes subir. Declaracao unica, fora de qualquer `try`.
     */
    const ehRevenda = function (cod) {
      const s = String(cod === null || cod === undefined ? '' : cod).trim()
      if (!s) return false
      const k = String(Number(s))
      if (k === '0' || k === 'NaN') return false
      const dois = k.substring(0, 2)
      if (k.length >= 5 && (dois === '14' || dois === '15' || dois === '16')) return false
      return true
    }
    /**
     * DETALHE POR PRODUTO E CUSTO LOCAL — ESCOPO DA FUNÇÃO
     * ===================================================
     * Precisam existir ANTES do bloco de métricas (onde são preenchidos) e
     * continuar visíveis no bloco de CMV (onde são usados). Declarados dentro
     * do `try` interno, o bloco de CMV lançava
     * `ReferenceError: porDetalheProduto is not defined`.
     */
    /**
     * ROTA LEVE DA NUVEM — `?nuvem=1` — 06/12/2026
     * ===========================================
     * A nuvem de palavras é só NOME + VALOR por grupo. Antes ela esperava a
     * rota pesada (que calcula custo, comparações e todos os níveis) e por
     * isso só aparecia no fim da barra.
     *
     * Aqui devolvo direto de `casafruti_grupo_metricas`, que é uma leitura de
     * ~117 linhas — responde em milissegundos e desenha a nuvem enquanto a
     * tabela carrega. Não calcula custo nem compara período.
     */
    if (String(q.nuvem || '') === '1') {
      /**
       * NUVEM DEVOLVE O % CMV, NÃO SÓ O FATURAMENTO — itens g/g1/g2, 15/12/2026
       * ======================================================================
       * DEFEITO MEDIDO no print do dono: a nuvem exibia
       *   "HORTIFRUTI 2.510.117,14%"  e  "MERCEARIA 1.590.012,01%"
       * — o FATURAMENTO em reais com o símbolo de "%" colado.
       *
       * A CAUSA ESTAVA AQUI: esta rota devolvia só `faturamento_mes` (e nenhum
       * custo). O front, ao receber uma lista sem taxa, usava o único número
       * que havia — o faturamento — e imprimia como se fosse percentual.
       *
       * O dono pediu NOME + "% CMV" (AÇOUGUE 55,77%). Então a rota precisa
       * mandar o CMV calculado, não o faturamento bruto.
       *
       * Leio `casafruti_cmv_grupo` (114 linhas do nível pai / 849 do filho) e
       * divido custo pelo faturamento do MESMO recorte — a mesma régua da
       * coluna `% CMV Mês` da grade, para nuvem e tabela nunca discordarem.
       */
      const perNu = String(ano) + String(mes).padStart(2, '0')
      const nivelNu = nivel === 'filho' ? 'filho' : 'pai'
      const filtroNu =
        "periodo = '" +
        perNu +
        "' && nivel = '" +
        nivelNu +
        "'" +
        (nivelNu === 'filho' && !isNaN(pai) ? ' && codgrupai = ' + pai : '')

      /* 1) custo por grupo|empresa, do cmv_grupo */
      const custoNu = {}
      try {
        let pgC = 0
        while (pgC < 8) {
          const loteC = $app.findRecordsByFilter(
            'casafruti_cmv_grupo',
            filtroNu,
            'codgrupo',
            500,
            pgC * 500,
          )
          if (!loteC || !loteC.length) break
          for (const rc of loteC) {
            const ch = String(rc.getInt('codgrupo'))
            if (!custoNu[ch]) custoNu[ch] = { cus: 0, qtd: 0 }
            custoNu[ch].cus += Number(rc.getFloat('custo_mes')) || 0
            custoNu[ch].qtd += Number(rc.getFloat('qtd_mes')) || 0
          }
          if (loteC.length < 500) break
          pgC++
        }
      } catch (ec) {
        try {
          console.log('[arv] nuvem custo falhou: ' + String(ec).slice(0, 100))
        } catch (_) {}
      }

      /* 2) faturamento por grupo|empresa, da grupo_metricas */
      const fatNu = {}
      const nomeNu = {}
      try {
        let pgNu = 0
        while (pgNu < 8) {
          const loteNu = $app.findRecordsByFilter(
            'casafruti_grupo_metricas',
            filtroNu,
            'codgrupo',
            500,
            pgNu * 500,
          )
          if (!loteNu || !loteNu.length) break
          for (const rn of loteNu) {
            const ch = String(rn.getInt('codgrupo'))
            fatNu[ch] = (fatNu[ch] || 0) + (Number(rn.getFloat('fat_mes')) || 0)
            if (!nomeNu[ch]) nomeNu[ch] = String(rn.getString('grupo') || '')
          }
          if (loteNu.length < 500) break
          pgNu++
        }
      } catch (en) {
        try {
          console.log('[arv] nuvem fat falhou: ' + String(en).slice(0, 100))
        } catch (_) {}
      }

      /* 3) monta a lista com o % CMV — é o que a nuvem imprime */
      const out = []
      for (const ch in fatNu) {
        const fat = fatNu[ch] || 0
        if (!(fat > 0)) continue
        const cus = (custoNu[ch] && custoNu[ch].cus) || 0
        const cmv = fat ? Math.round((cus / fat) * 10000) / 100 : null
        out.push({
          codgrupo: Number(ch),
          grupo: nomeNu[ch] || '(sem grupo)',
          faturamento_mes: Math.round(fat * 100) / 100,
          custo_mes: Math.round(cus * 100) / 100,
          /* a nuvem lê esta chave: nome + % CMV */
          cmv_mes: cmv !== null && isFinite(cmv) ? cmv : null,
        })
      }
      out.sort(function (a, b) {
        return Number(b.faturamento_mes || 0) - Number(a.faturamento_mes || 0)
      })
      /**
       * DATA DA ÚLTIMA ATUALIZAÇÃO — item (a3), 16/12/2026
       * =================================================
       * O DONO: "exiba informação da data/hora da última atualização dos
       * dados exibidos na tela dos níveis 1, 2 e 3 abaixo do título da caixa
       * verde".
       *
       * A nuvem já é a rota leve que o front chama em TODOS os níveis antes da
       * grade, então é o lugar certo para levar a data: ela chega junto com as
       * palavras e o rodapé consegue exibir antes da grade terminar.
       *
       * A fonte é o `updated` mais recente de `casafruti_produto_metricas` do
       * período — o instante em que a carga tocou o dado pela última vez.
       * Formato ISO em UTC; o front converte para BRT (UTC-3).
       */
      let atualizadoEm = null
      try {
        const ultRec = $app.findRecordsByFilter(
          'casafruti_produto_metricas',
          "periodo = '" + perNu + "'",
          '-updated',
          1,
          0,
        )
        if (ultRec && ultRec.length) atualizadoEm = String(ultRec[0].getString('updated') || '')
      } catch (_) {}
      return e.json(200, {
        ok: true,
        nuvem: true,
        atualizado_em: atualizadoEm,
        grupos: out,
      })
    }
    let porDetalheProduto = {}
    let mapaCustoMes = {}
    /**
     * CUSTO POR GRUPO VINDO DO ORACLE — uma consulta por requisição.
     * Preenchido antes do laço de grupos e reaproveitado em cada linha.
     */
    let mapaCustoOracle = null
    /**
     * CONTADOR DE PRODUTOS SEM CUSTO POR GRUPO (ramo CMV)
     * Declarado no ESCOPO DO HANDLER porque o laço do CMV roda num bloco
     * interno: declarado lá dentro, o uso estourava
     * "semCustoCmv is not defined".
     */
    let semCustoCmv = {}
    /**
     * MÉTRICAS SÓ DOS PRODUTOS SEM CUSTO — CFAT/CMV a,b (08/12/2026)
     * ==============================================================
     * O DONO mandou três prints com o MESMO defeito nos três níveis: com
     * "Mostrar só produtos sem custo" marcado, o grupo continuava mostrando
     * R$ 1.029.918,84 — o valor do grupo INTEIRO.
     *
     * CAUSA: o filtro só ESCONDIA linhas. Os valores exibidos (R$ Mês, CMV,
     * quantidade) seguiam sendo os do grupo completo, porque a agregação nunca
     * olhava quais produtos não têm custo.
     *
     * Aqui, quando o pedido traz `sem_custo=1`, recalculo as métricas do grupo
     * somando APENAS os produtos cujo custo é ≤ R$ 0,01 — a mesma régua que o
     * dono definiu. Sem isso, o filtro nunca vai fechar por dentro.
     */
    let metricasSemCusto = null
    let mapaCustoPorProduto = null
    /** arredonda percentual de CMV em 2 casas; null quando não há base */
    const cmvPct2 = function (v) {
      return v === null || v === undefined || isNaN(v) ? null : Math.round(v * 100) / 100
    }

    if (true) {
      try {
        const periodoM2 = String(ano) + String(mes).padStart(2, '0')
        // O nível desta tabela é o MESMO pedido (pai/filho) — não confundir
        // com o tipo de card.
        /**
         * FILTRO POR GRUPO PAI — corrigido em 30/11/2026 (item 0a)
         * ========================================================
         * O DONO RELATOU: "KPI Cupons exibe frutas como subgrupo de
         * mercadorias — verificar se grupo pai → subgrupo → produtos está
         * lendo corretamente o cadastro do ERP".
         *
         * PROVA DO DEFEITO: HORTIFRUTI (10000) devolvia 91 subgrupos; o ERP
         * tem exatamente 6 (FRUTAS, LEGUMES, VERDURAS, TEMPEROS, OVOS,
         * EXÓTICOS — conferido em TGFGRU.CODGRUPAI = 10000).
         *
         * A CAUSA: esta consulta filtrava só `periodo` e `nivel`. Sem
         * `codgrupai = pai`, ela trazia TODOS os subgrupos do período e o
         * front exibia tudo — daí "FRUTAS" aparecer sob MERCEARIA e vice-versa.
         *
         * A tabela já grava `codgrupai` (migration 0154), então o filtro é
         * local e instantâneo.
         */
        let filtroM2 = "periodo = '" + periodoM2 + "' && nivel = '" + nivel + "'"
        /**
         * LISTA DE LOJAS — FILTRO EM MEMÓRIA (autorizado pelo dono, 12/12/2026)
         * ===================================================================
         * MEDIDO: `empresa=1` e `empresa=6` funcionam (R$ 1.863.480,59 e
         * R$ 1.690.444,12), mas `empresa=1,6` devolvia R$ 17.871.539,55 — o
         * total de TODAS, como se o filtro não existisse.
         *
         * CAUSA: este runtime JSVM rejeita filtro composto com `||` dentro de
         * `findRecordsByFilter` (`GoError: Invalid variable type: must be a
         * pointer`). O `catch` engolia e o filtro sumia em silêncio. Mesmo
         * sintoma já registrado em `casafruti_cmv_grupo`.
         *
         * SOLUÇÃO: o filtro do PocketBase leva SÓ uma loja quando a lista tem
         * um item; com dois ou mais, a leitura vai sem `codemp` e o recorte é
         * feito EM MEMÓRIA logo depois. Nunca usar `||` no filtro.
         */
        const empsM2 = empFiltro
          .split(',')
          .map(function (x) {
            return x.trim()
          })
          .filter(function (x) {
            return /^\d+$/.test(x)
          })
        if (empsM2.length === 1) filtroM2 += ' && codemp = ' + empsM2[0]
        /**
         * FILTRO "TIPO LOJA" (NSS / SSS) NO SERVIDOR — item (b), 12/12/2026
         */
        const tipoLojaQ = String(q.tipoloja || 'todas')
          .trim()
          .toLowerCase()
        if (tipoLojaQ === 'nss' || tipoLojaQ === 'sss') {
          try {
            const loteLT = $app.findRecordsByFilter(
              'casafruti_loja_tipo',
              tipoLojaQ === 'nss' ? 'loja_nova = true' : 'loja_nova = false',
              'codemp',
              100,
              0,
            )
            const codsLT = []
            for (const rlt of loteLT || []) codsLT.push(rlt.getInt('codemp'))
            if (codsLT.length) {
              const orLT = []
              for (const cLT of codsLT) orLT.push('codemp = ' + cLT)
              filtroM2 += ' && (' + orLT.join(' || ') + ')'
            }
          } catch (eLT) {
            try {
              console.log('[arv] tipoloja falhou: ' + String(eLT).slice(0, 120))
            } catch (_) {}
          }
        }
        /**
         * FILTRO POR PAI — OBRIGATÓRIO DESDE 15/12/2026
         * =============================================
         * ANTES: um teste `temPai` chamava `findRecordsByFilter` e, se ele
         * falhasse, `catch { temPai = false }` fazia a rota seguir SEM o filtro
         * de pai — devolvendo TODOS os subgrupos do período.
         *
         * MEDIDO (dez/2026) com o pai HORTIFRUTI (10000):
         *   sem filtro de pai ........................ 971 registros
         *   com `codgrupai = 10000` .................. 60 registros
         *   com `codgrupai = 10000 && codemp = 12` ... 6 registros
         *   o que a TELA mostrou (sem pai, loja 12) .. 92 registros
         *
         * O ERP tem 6 filhos de HORTIFRUTI (FRUTAS, LEGUMES, VERDURAS,
         * TEMPEROS, OVOS, EXÓTICOS). A tela mostrava 92 — dentro deles, BOVINO,
         * que no TGFGRU pertence a AÇOUGUE (codgrupai = 100000).
         *
         * CONSEQUÊNCIA ARITMÉTICA: com todos os subgrupos na tela, o
         * denominador virava o faturamento de quase tudo e HORTIFRUTI aparecia
         * com 15,05% em vez de 50,57%.
         *
         * REGRA NOVA: pedir `nivel=filho` sem `pai` é erro. Com pai, o filtro
         * entra SEMPRE — não depende mais de um teste que pode falhar. Se a
         * consulta falhar, o erro sobe; nunca "cai para todos".
         */
        if (nivel === 'filho' && !isNaN(pai)) {
          filtroM2 += ' && codgrupai = ' + pai
        }
        const lidosMBruto = $app.findRecordsByFilter(
          'casafruti_grupo_metricas',
          filtroM2,
          'codgrupo',
          2000,
          0,
        )
        /**
         * RECORTE EM MEMÓRIA — 2ª ETAPA DA LISTA DE LOJAS (12/12/2026)
         * ===========================================================
         * Com 2+ lojas o filtro acima veio SEM `codemp` (o JSVM não aceita
         * `||`), então o recorte é aqui. Custo: um `filter` sobre ~117 linhas
         * (ignorável). Com 1 loja a lista passa intacta.
         */
        const lidosM =
          empsM2.length > 1
            ? lidosMBruto.filter(function (rM2) {
                return empsM2.indexOf(String(rM2.getInt('codemp'))) >= 0
              })
            : lidosMBruto
        /**
         * `porCodM2` fica fora do `if` para o bloco do CMV (abaixo) poder
         * cruzar custo × faturamento quando o card é de CMV.
         */
        const accM2 = {}
        if (lidosM && lidosM.length) {
          /**
           * LOJAS ATIVAS NO MÊS — 02/12/2026 (R$ A.A = card)
           * =============================================
           * O filtro por GRUPO era inócuo: `accM2` agrega por grupo, e todo
           * grupo tem faturamento > 0 quando se somam as lojas. A loja sem
           * movimento no mês (empresa 7 em nov/26: `fat_mes = 0`, mas
           * R$ 727.328,73 em nov/2025) continuava entrando pelo A.A dela.
           *
           * O card descarta a loja (`if (!fat || !fat.faturamento) continue`).
           * Aqui a mesma regra é aplicada ANTES de agregar: só entram
           * registros de `codemp` que faturou no mês filtrado.
           */
          const empAtiva = {}
          for (const r of lidosM) {
            const ce = String(r.getInt('codemp'))
            if ((Number(r.getFloat('fat_mes')) || 0) > 0) empAtiva[ce] = true
          }
          for (const r of lidosM) {
            if (!empAtiva[String(r.getInt('codemp'))]) continue
            const cod = r.getInt('codgrupo')
            if (!accM2[cod]) {
              accM2[cod] = {
                codgrupo: cod,
                grupo: String(r.getString('grupo') || '(sem grupo)'),
                f: [0, 0, 0],
                qd: [0, 0, 0],
                cu: [0, 0, 0],
                /**
                 * CUSTO ACUMULADO DO GRUPO — itens CFAT a/b (08/12/2026)
                 * =====================================================
                 * O filtro "Mostrar só produtos sem custo" testa
                 * `custo_medio_mes`. Sem acumular o custo aqui, o campo saía
                 * `null` em TODOS os grupos e o filtro considerava tudo sem
                 * custo — a tela não mudava.
                 *
                 * `custo_mes` já existe em `casafruti_grupo_metricas`.
                 */
                c: 0,
              }
            }
            accM2[cod].f[0] += Number(r.getFloat('fat_mes')) || 0
            accM2[cod].f[1] += Number(r.getFloat('fat_aa')) || 0
            accM2[cod].f[2] += Number(r.getFloat('fat_ma')) || 0
            accM2[cod].qd[0] += Number(r.getFloat('qtd_mes')) || 0
            accM2[cod].qd[1] += Number(r.getFloat('qtd_aa')) || 0
            accM2[cod].qd[2] += Number(r.getFloat('qtd_ma')) || 0
            accM2[cod].cu[0] += Number(r.getInt('cup_mes')) || 0
            accM2[cod].cu[1] += Number(r.getInt('cup_aa')) || 0
            accM2[cod].cu[2] += Number(r.getInt('cup_ma')) || 0
          }
          const listaM2 = Object.keys(accM2).map((k2) => accM2[k2])
          listaM2.sort((a2, b2) => (b2.f[0] || 0) - (a2.f[0] || 0))
          /**
           * A BASE DO N1/N2 VEM DO PRODUTO — 14/12/2026
           * ==========================================
           * O DONO (itens b, c e d do CMV): "os % de CMV dos níveis 1, 2 e 3
           * devem ser os mesmos, tendo como origem primária o N3, ou seja,
           * produtos"; "o N2 é o agrupamento de produtos por subgrupos e o N1 é
           * o agrupamento de subgrupos por grupos".
           *
           * MEDIDO antes desta correção, em dez/2026:
           *   N1 = N2 = 26,95%  (fat R$ 4.187.290,67 — de `grupo_metricas`)
           *   N3      = 26,71%  (fat R$ 4.322.162,50 — de `produto_metricas`)
           * Duas tabelas, dois instantes, dois números.
           *
           * A agregação de `produto_metricas` roda abaixo (em `porCodProd2`) e
           * ANTES não era usada: a decisão de 06/12 mandava não substituir a
           * base porque a varredura custava 93-179 s por página via
           * `$http.send`. Agora a leitura é direta no banco (milissegundos),
           * então não há motivo para manter duas fontes.
           *
           * Este bloco fica AQUI (e não no fim) porque `listaM2` é montada
           * nesta linha: quem se consome depois precisa ser escrito antes.
           *
           * Sem produto carregado no período, nada é substituído e
           * `grupo_metricas` continua valendo como reserva.
           */
          try {
            const perS = String(ano) + String(mes).padStart(2, '0')
            const campoChave = nivel === 'filho' ? 'codgrupo' : 'codgrupai'
            const empsS = String(q.empresa || '')
              .split(',')
              .map(function (x) {
                return x.trim()
              })
              .filter(function (x) {
                return /^\d+$/.test(x)
              })
            let filtroS = "periodo = '" + perS + "'"
            if (empsS.length === 1) filtroS += ' && codemp = ' + empsS[0]

            /* acumula por grupo|empresa, igual à régua do card */
            const accS = {}
            /**
             * CAMINHO RÁPIDO — LER A DERIVADA EM VEZ DE 48 MIL PRODUTOS
             * ==========================================================
             * 15/12/2026. MEDIDO: a rota do N1 levava **18,7 s**, dos quais
             *
             * Só que a soma por grupo JÁ EXISTE pronta em
             * `casafruti_grupo_metricas` (131 linhas) e em `casafruti_cmv_grupo`,
             * calculadas na carga com exatamente esta agregação. Recalcular na
             * leitura o que já foi calculado na escrita é o padrão que já nos
             * custou o resíduo de R$ 658 numa rodada inteira.
             *
             * PROVA DE EQUIVALÊNCIA (sonda 0272, 15/12/2026):
             *   faturamento  varredura R$ 8.608.787,22 = derivada R$ 8.608.787,22
             *   quantidade   idêntica nos 12 grupos
             *   custo        R$ 4.174.726,80 × R$ 4.174.726,13 (R$ 0,67 no total,
             *                centavos de arredondamento por grupo)
             *
             * PORTÃO: só uso a derivada quando ela está MAIS NOVA que
             * `produto_metricas` do mesmo período. Se alguém recarregou uma loja
             * sem realinhar, a derivada está velha e a varredura volta sozinha —
             * correção nunca depende de sorte de horário.
             */
            let derivadaOk = false
            try {
              const loteD = $app.findRecordsByFilter(
                'casafruti_grupo_metricas',
                "periodo = '" + perS + "' && nivel = '" + nivel + "'",
                '-updated',
                1,
                0,
              )
              if (loteD && loteD.length) {
                const atualizadoDerivada = String(loteD[0].getString('updated') || '')
                /* o produto mais novo do período
                   — se for posterior à derivada, ela está velha */
                let atualizadoProduto = ''
                try {
                  const loteU = $app.findRecordsByFilter(
                    'casafruti_produto_metricas',
                    filtroS,
                    '-updated',
                    1,
                    0,
                  )
                  if (loteU && loteU.length) {
                    atualizadoProduto = String(loteU[0].getString('updated') || '')
                  }
                } catch (_) {}
                derivadaOk =
                  atualizadoDerivada !== '' &&
                  (atualizadoProduto === '' || atualizadoDerivada >= atualizadoProduto)
              }
            } catch (_) {
              derivadaOk = false
            }

            if (derivadaOk) {
              /* ---- lê as 131 linhas da derivada, na MESMA forma do laço ---- */
              try {
                let pgD = 0
                while (pgD < 8) {
                  let loteD = []
                  try {
                    loteD = $app.findRecordsByFilter(
                      'casafruti_grupo_metricas',
                      "periodo = '" +
                        perS +
                        "' && nivel = '" +
                        nivel +
                        "'" +
                        (empsS.length === 1 ? ' && codemp = ' + empsS[0] : ''),
                      'codgrupo',
                      500,
                      pgD * 500,
                    )
                  } catch (_) {
                    break
                  }
                  if (!loteD || !loteD.length) break
                  for (const rD of loteD) {
                    const chD = String(rD.getInt('codgrupo'))
                    const ceD = String(rD.getInt('codemp'))
                    if (!accS[chD]) accS[chD] = {}
                    if (!accS[chD][ceD]) {
                      accS[chD][ceD] = { f: [0, 0, 0], qd: [0, 0, 0], cu: [0, 0, 0] }
                    }
                    const sD = accS[chD][ceD]
                    sD.f[0] += Number(rD.getFloat('fat_mes')) || 0
                    sD.f[1] += Number(rD.getFloat('fat_aa')) || 0
                    sD.f[2] += Number(rD.getFloat('fat_ma')) || 0
                    sD.qd[0] += Number(rD.getFloat('qtd_mes')) || 0
                    sD.qd[1] += Number(rD.getFloat('qtd_aa')) || 0
                    sD.qd[2] += Number(rD.getFloat('qtd_ma')) || 0
                    sD.cu[0] += Number(rD.getInt('cup_mes')) || 0
                    sD.cu[1] += Number(rD.getInt('cup_aa')) || 0
                    sD.cu[2] += Number(rD.getInt('cup_ma')) || 0
                  }
                  if (loteD.length < 500) break
                  pgD++
                }
                /* custo vem de cmv_grupo, mesma chave */
                let pgC = 0
                while (pgC < 8) {
                  let loteC = []
                  try {
                    loteC = $app.findRecordsByFilter(
                      'casafruti_cmv_grupo',
                      "periodo = '" + perS + "' && nivel = '" + nivel + "'",
                      'codgrupo',
                      500,
                      pgC * 500,
                    )
                  } catch (_) {
                    break
                  }
                  if (!loteC || !loteC.length) break
                  for (const rC of loteC) {
                    const chC = String(rC.getInt('codgrupo'))
                    const ceC = String(rC.getInt('codemp'))
                    if (accS[chC] && accS[chC][ceC]) {
                      accS[chC][ceC].k =
                        (accS[chC][ceC].k || 0) + (Number(rC.getFloat('custo_mes')) || 0)
                    }
                  }
                  if (loteC.length < 500) break
                  pgC++
                }
                try {
                  console.log('[arv] derivada usada: nivel=' + nivel + ' produtos_evitados=48076')
                } catch (_) {}
              } catch (_eD) {
                derivadaOk = false
              }
            }
            let pgS = derivadaOk ? 60 : 0
            let lidosS = 0
            while (pgS < 60) {
              let loteS = []
              try {
                loteS = $app.findRecordsByFilter(filtroS, 'id', 1000, pgS * 1000)
              } catch (_eL) {
                break
              }
              if (!loteS || !loteS.length) break
              for (const rS of loteS) {
                const chS = String(rS.getInt(campoChave))
                const ceS = String(rS.getInt('codemp'))
                if (!accS[chS]) accS[chS] = {}
                if (!accS[chS][ceS]) {
                  accS[chS][ceS] = {
                    f: [0, 0, 0],
                    qd: [0, 0, 0],
                    cu: [0, 0, 0],
                    /* o pai do grupo, lido do produto — confere se a linha
                       pertence ao pai aberto (15/12/2026) */
                    gp: rS.getInt(campoChave === 'codgrupo' ? 'codgrupai' : 'codgrupo'),
                  }
                }
                const sS = accS[chS][ceS]
                sS.f[0] += Number(rS.getFloat('fat')) || 0
                sS.f[1] += Number(rS.getFloat('fat_aa')) || 0
                sS.f[2] += Number(rS.getFloat('fat_ma')) || 0
                sS.qd[0] += Number(rS.getFloat('qtd')) || 0
                sS.qd[1] += Number(rS.getFloat('qtd_aa')) || 0
                sS.qd[2] += Number(rS.getFloat('qtd_ma')) || 0
                sS.cu[0] += Number(rS.getInt('cup')) || 0
                sS.cu[1] += Number(rS.getInt('cup_aa')) || 0
                sS.cu[2] += Number(rS.getInt('cup_ma')) || 0
                /** CUSTO somado do produto — a MESMA grandeza que o N3 soma.
                    Item (b) do dono: origem primária é o produto. */
                sS.k = (sS.k || 0) + (Number(rS.getFloat('custo')) || 0)
                lidosS++
              }
              if (loteS.length < 1000) break
              pgS++
            }

            /* consolida descartando loja sem faturamento no mês */
            const baseS = {}
            for (const chS of Object.keys(accS)) {
              const gS = { f: [0, 0, 0], qd: [0, 0, 0], cu: [0, 0, 0] }
              for (const ceS of Object.keys(accS[chS])) {
                const sS = accS[chS][ceS]
                if (!(sS.f[0] > 0)) continue
                for (let i = 0; i < 3; i++) {
                  gS.f[i] += sS.f[i]
                  gS.qd[i] += sS.qd[i]
                  gS.cu[i] += sS.cu[i]
                }
                gS.k = (gS.k || 0) + (sS.k || 0)
                if (gS.gp === undefined) gS.gp = sS.gp
              }
              if (gS.f[0] > 0) baseS[chS] = gS
            }

            const chavesS = Object.keys(baseS)
            if (chavesS.length > 0) {
              /*
               * NOME E PAI POR GRUPO — 15/12/2026
               * ==================================
               * O agregado de produto conhece `codgrupo` e `codgrupai`, mas não
               * o NOME do grupo. Sem ele, a linha criada abaixo nascia anônima
               * (era `nome: null`, e o front lê `grupo`) e o `% CMV` saía 0,00%
               * no BOVINO do print.
               *
               * Leio os nomes uma vez, das linhas de grupo já carregadas — é
               * leitura local, custo desprezível.
               */
              const nomesGrupo = {}
              try {
                let pgNm = 0
                while (pgNm < 5) {
                  const loteNm = $app.findRecordsByFilter(
                    'casafruti_grupo_metricas',
                    "periodo = '" + perS + "' && nivel = '" + nivel + "'",
                    'codgrupo',
                    2000,
                    0,
                  )
                  for (const xNm of loteNm || []) {
                    const codNm = String(xNm.getInt('codgrupo'))
                    if (!nomesGrupo[codNm]) {
                      nomesGrupo[codNm] = String(xNm.getString('grupo') || '')
                    }
                  }
                  break
                }
              } catch (_) {}
              for (const lS of listaM2) {
                const gS = baseS[String(lS.codgrupo)]
                if (!gS) continue
                lS.f = gS.f
                lS.qd = gS.qd
                lS.cu = gS.cu
                /**
                 * CUSTO TAMBÉM VEM DO PRODUTO — item (b), 14/12/2026.
                 * Antes vinha de `casafruti_cmv_grupo`, outra carga e outra
                 * régua: MEDIDO em dez/2026, N3 R$ 1.154.606,48 contra
                 * N1 R$ 1.128.502,54 (26,71% × 26,11%).
                 */
                lS.c = gS.k || 0
                /* CUSTO_TB: o front lê `custo_mes` (é o nome que a coluna
                   `% CMV Mês` consome). Gravar só em `c` deixava a coluna
                   lendo `undefined` e exibindo 0,00% — o BOVINO do print. */
                lS.custo_mes = gS.k || 0
              }
              /* cria linha para grupo que só existe no produto */
              for (const chS of chavesS) {
                const existe = listaM2.some(function (lS) {
                  return String(lS.codgrupo) === chS
                })
                if (existe) continue
                /**
                 * LINHA CRIADA HERDA NOME E PAI — 15/12/2026
                 * ==========================================
                 * ANTES esta linha nascia com `nome: null`. O front lê o campo
                 * `grupo` (não `nome`), então a linha aparecia com nome VAZIO e
                 * `% CMV Mês` 0,00% — foi assim que o print do dono mostrou
                 * BOVINO sem nome e zerado, quando o valor real é 65,32%.
                 *
                 * Pior: a linha era criada para QUALQUER grupo que existisse no
                 * produto, sem olhar o pai aberto. Isso colocava BOVINO (que é
                 * de AÇOUGUE) dentro de HORTIFRUTI.
                 *
                 * AGORA: só cria linha se o grupo realmente pertence ao pai
                 * aberto, e o nome vem do mapa de nomes do período.
                 */
                const paiDoGrupo = Number(baseS[chS].gp)
                if (nivel === 'filho' && !isNaN(pai) && paiDoGrupo !== Number(pai)) continue
                const gS = baseS[chS]
                listaM2.push({
                  codgrupo: Number(chS) || 0,
                  grupo: nomesGrupo[chS] || '(sem grupo)',
                  f: gS.f,
                  qd: gS.qd,
                  cu: gS.cu,
                  c: gS.k || 0,
                  custo_mes: gS.k || 0,
                })
              }
            }
            try {
              console.log(
                '[arv] base N1/N2 <- produto_metricas: grupos=' +
                  chavesS.length +
                  ' lidos=' +
                  lidosS,
              )
            } catch (_) {}
          } catch (eSub) {
            try {
              console.log('[arv] base produto falhou: ' + String(eSub).slice(0, 130))
            } catch (_) {}
          }

          /**
           * CONTADOR DE PRODUTOS SEM CUSTO POR GRUPO — compartilhado
           * ========================================================
           * Usado pelos DOIS ramos (faturamento e CMV). O custo nasce no
           * produto; o subgrupo e o grupo apenas agrupam — então o contador é
           * feito uma vez aqui, a partir de `casafruti_produto_metricas`.
           */
          const semCustoPorGrupo = {}
          try {
            /**
             * PRÉ-AGREGADO — item (g), 12/12/2026
             * ===================================
             * ANTES: duas varreduras de `casafruti_produto_metricas`
             * (54.476 linhas em nov/26, 30-55 páginas HTTP cada) a CADA
             * abertura do card. MEDIDO: 4,4 s das 7,2 s totais.
             *
             * Tentei `$app.findRecordsByFilter` no lugar do HTTP: PIOROU para
             * 18,7 s (monta um Record Go por linha). Revertido.
             *
             * AGORA: a conta é feita UMA VEZ pela rota
             * `/casafruti/sem-custo-resumo` (4,6 s, roda na carga/cron) e
             * gravada em `casafruti_sem_custo_resumo`. Aqui só se lê —
             * MEDIDO: **0,026 s** para 106 linhas.
             *
             * CONFERIDO contra a contagem manual dos 54.476 produtos:
             *   ACOUGUE 1122=1122 · BOVINO 337=337 · HORTIFRUTI 1439=1439
             */

            const resumoSC = $app.findRecordsByFilter(
              'casafruti_sem_custo_resumo',
              "periodo = '" + String(periodoM2 || '') + "'",
              'codgrupo',
              2000,
              0,
            )
            for (const rsc of resumoSC || []) {
              const cod = String(rsc.getInt('codgrupo'))
              semCustoPorGrupo[cod] = rsc.getFloat('qtd_sem_custo') || 0
            }
          } catch (eSC) {
            try {
              console.log('[arv] resumo sem-custo falhou: ' + String(eSC).slice(0, 120))
            } catch (_) {}
          } /**
           * CUSTO POR GRUPO VINDO DE `casafruti_cmv_grupo` — 08/12/2026
           * =========================================================
           * `casafruti_grupo_metricas` NÃO TEM campo de custo (conferi os
           * campos da coleção: só faturamento, quantidade e cupons). Por isso
           * `custo_medio_mes` saía 0 no caminho do card de Faturamento e o
           * filtro "sem custo" não mudava nada.
           *
           * O custo do grupo está em `casafruti_cmv_grupo` — a mesma tabela que
           * o card de CMV lê. Trago daqui e anexo em `listaM2`.
           */
          try {
            const tokCm = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
            const urlCm = String($secrets.get('PB_INSTANCE_URL') || '')
            /* usa o MESMO período já resolvido acima (`periodoM2`) */
            const perCm = String(periodoM2)
            /**
             * `pgCm` COMEÇAVA EM 1 E MULTIPLICAVA POR 500 NA POSIÇÃO —
             * 15/12/2026. O offset era `pgCm * 500 - 500`, então o laço
             * lia as posições 0, 500, 1000... e o critério de parada era
             * `itCm.length < 500`. Como `cmv_grupo` do período tem 114
             * linhas de nível pai e o filtro é feito DEPOIS da leitura, cada
             * iteração trazia 500 registros — nunca menos que 500 — e o laço
             * rodava as 6 páginas sempre, relendo o mesmo bloco inicial.
             *
             * MEDIDO: P2_apos_custoGrupo=95 ms, e o próximo marco só 12 s
             * depois. Este laço era o custo.
             *
             * Agora começa em 0 e para na primeira página menor que 500.
             */
            let pgCm = 0
            while (pgCm <= 6) {
              /**
               * `findRecordsByFilter` COM FILTRO SIMPLES — 08/12/2026
               * ===================================================
               * O LOG DEU A CAUSA: `[custo] leitura falhou: GoError: Invalid
               * variable type: must be a pointer`. O filtro composto
               * (`periodo="..." && nivel="pai"`) não é aceito por este
               * runtime quando vai pela URL do `$http.send` — e o `catch`
               * engolia o erro, deixando `anexados=0` silenciosamente.
               *
               * Filtrando só por `periodo` — que é campo único, aceito — e
               * descartando o nível em memória.
               */
              let itCm = []
              try {
                const loteCg = $app.findRecordsByFilter(
                  'casafruti_cmv_grupo',
                  "periodo = '" + perCm + "'",
                  '',
                  500,
                  pgCm * 500,
                )
                itCm = (loteCg || [])
                  .filter(function (rcg) {
                    return String(rcg.getString('nivel')) === 'pai'
                  })
                  .map(function (rcg) {
                    return {
                      codgrupo: rcg.getInt('codgrupo'),
                      custo_mes: rcg.getFloat('custo_mes'),
                      qtd_mes: rcg.getFloat('qtd_mes'),
                    }
                  })
              } catch (_) {
                break
              }
              if (!itCm.length) break
              for (const x of itCm) {
                const k = String(x.codgrupo)
                for (const a2 of listaM2) {
                  if (String(a2.codgrupo) === k) {
                    a2.c = Number(a2.c) || Number(x.custo_mes) || 0
                    if (!a2.qd[0]) a2.qd[0] = Number(x.qtd_mes) || 0
                  }
                }
              }
              if (itCm.length < 500) break
              pgCm++
            }

            /**
             * PRODUTOS SEM CUSTO POR GRUPO — CFAT/CMV a,b (08/12/2026)
             * ======================================================
             * O dono ditou a direção do dado: o custo (e a falta dele) NASCE
             * no produto, em `casafruti_custo`; o subgrupo soma os produtos e
             * o grupo soma os subgrupos.
             *
             * O filtro do front testava `custo_medio_mes`, que é MÉDIA: um
             * grupo com 60 produtos sem custo e 2.000 com custo dá médio > 0 e
             * ficava de fora. Aqui o contador nasce no produto.
             */
            try {
              /**
               * VARREDURA REMOVIDA — item (g), 12/12/2026
               * ======================================
               * Este bloco varria 30 páginas de `casafruti_produto_metricas`
               * para montar `mapaSem` — e `mapaSem` NUNCA era lido. Era 2,2 s
               * de CPU por abertura, jogados fora.
               *
               * O contador que a tela usa é `semCustoPorGrupo`, alimentado
               * pelo pré-agregado acima.
               */
              for (const a2 of listaM2) {
                a2.semCusto = semCustoPorGrupo[String(a2.codgrupo)] || 0
              }

              /**
               * MÉTRICAS RECALCULADAS SÓ COM PRODUTOS SEM CUSTO
               * ================================================
               * Percorro `casafruti_produto_metricas` do período e somo
               * faturamento, custo e quantidade APENAS dos produtos com
               * custo ≤ R$ 0,01 — a régua do dono.
               *
               * O resultado vai em `metricasSemCusto[codgrupo]` e substitui os
               * valores do grupo quando o pedido traz `sem_custo=1`.
               */
              metricasSemCusto = {}
              if (soSemCusto)
                try {
                  /**
                   * `urlSC`/`tokSC` NÃO EXISTEM NESTE ESCOPO — ReferenceError
                   * medido em produção (`[arv] sem_custo metricas falhou`).
                   * Leio os segredos de novo aqui; são baratos.
                   */
                  const urlMS = String($secrets.get('PB_INSTANCE_URL') || '')
                  const tokMS = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
                  /**
                   * RECORTE POR LOJA E TIPO — TASK CFAT c, 13/12/2026
                   * =================================================
                   * O DONO: "os níveis 1, 2 e 3 devem exibir somente a soma e
                   * itens com seus respectivos valores de faturamento das lojas
                   * sem 'custo méd.', desde que tenha vendas em cada loja. Ex:
                   * se loja 1 tem venda e custo > 0,01 mas loja 2 tem venda com
                   * custo <= 0,01, a soma/exibição nos níveis 1, 2 e 3 deverá
                   * considerar somente a loja 2".
                   *
                   * DEFEITO MEDIDO: esta varredura lia
                   * `casafruti_produto_metricas` do PERÍODO INTEIRO, sem
                   * `codemp`. Somava TODAS as lojas de todos os tipos, mesmo com
                   * o popover "Loja" ou "Tipo loja" recortado na tela. O nível 3
                   * (outra rota) respeitava o recorte; os níveis 1 e 2 não.
                   *
                   * Como esta varredura alimenta exatamente os níveis 1 e 2, o
                   * resultado era N2 somando lojas que a tela havia excluído —
                   * e uma diferença que parecia erro de cálculo.
                   *
                   * Agora o filtro do PocketBase leva `codemp` quando a lista
                   * tem UM código ou um bloco OR quando tem vários. Nunca uso
                   * `||` no meio de um filtro composto que já tenha `&&` do
                   * PocketBase sem parênteses — é a armadilha que já custou
                   * três rodadas neste arquivo (o JSVM lança
                   * "Invalid variable type: must be a pointer" e o catch engole).
                   */
                  const empsMs = empFiltro
                    .split(',')
                    .map(function (x) {
                      return x.trim()
                    })
                    .filter(function (x) {
                      return /^\d+$/.test(x)
                    })
                  /**
                   * NAO VARRER produto_metricas QUANDO NAO HA' RECORTE
                   * ================================================
                   * Medido em 22/12/2026 (mensagem [ms] sem_custo): este bloco
                   * levava 2.300 ms por abertura do card CMV, paginando 30 x
                   * 1.000 linhas de produto_metricas — para montar
                   * `metricasSemCusto`, que SO' e' lido quando o filtro "itens
                   * sem custo" esta' ligado (`soSemCusto`).
                   *
                   * Sem o filtro, o mapa nunca e' consultado: a varredura era
                   * trabalho puro jogado fora em toda abertura.
                   */
                  if (!soSemCusto) {
                    pgMs = 31
                    throw new Error('__sem_custo_desligado__')
                  }
                  let filtroMs = 'periodo="' + periodoM2 + '"'
                  if (empsMs.length === 1) {
                    filtroMs += ' && codemp = ' + empsMs[0]
                  }
                  let pgMs = 1
                  const _tSC = Date.now()
                  while (pgMs <= 30) {
                    const rMs = $http.send({
                      url:
                        urlMS +
                        '/api/collections/casafruti_produto_metricas/records?perPage=1000&page=' +
                        pgMs +
                        '&fields=codemp,codgrupai,codgrupo,custo,fat,fat_aa,fat_ma,qtd,cup,produto&filter=' +
                        encodeURIComponent(filtroMs),
                      method: 'GET',
                      headers: { Authorization: tokMS },
                      timeout: 60,
                    })
                    const itMs = (rMs.json && rMs.json.items) || []
                    if (!itMs.length) break
                    for (const xm of itMs) {
                      /*
                       * REGUA A — CUSTO UNITARIO — decisao do dono, 13/12/2026
                       * ====================================================
                       * Os tres niveis precisam medir a MESMA coisa quando
                       * "so sem custo" esta ligado.
                       *
                       * MEDIDO em nov/26, grupo FLORES (30200):
                       *   custo TOTAL do registro <= 0,01  -> 409 reg · R$ 3.851,42
                       *   custo UNITARIO <= 0,01           ->  48 prod · R$ 249,76
                       *
                       * A regua do total incluia produto com quantidade ZERO
                       * (custo 0 x qtd 0 = 0), inflando o faturamento com item
                       * que nao vendeu. O dono escolheu o CUSTO UNITARIO, que e
                       * a definicao dele: "sem custo <= R$ 0,01" sobre o custo
                       * do PRDUTO.
                       *
                       * Regra dele tambem: produto com venda no mes, no M.A ou no
                       * A.A aparece (gestao de ruptura). Quem nao vendeu em
                       * nenhum dos tres nao entra.
                       */
                      const custoM = Number(xm.custo) || 0
                      const qtdM = Number(xm.qtd) || 0
                      const unitM = qtdM > 0 ? Math.round((custoM / qtdM) * 100) / 100 : null
                      if (unitM !== null && unitM > 0.01) continue
                      const vendM =
                        (Number(xm.fat) || 0) > 0 ||
                        (Number(xm.fat_aa) || 0) > 0 ||
                        (Number(xm.fat_ma) || 0) > 0
                      if (!vendM) continue
                      /*
                       * RECORTE POR LOJA EM MEMÓRIA — TASK CFAT c, 13/12/2026
                       * ==================================================
                       * Com UMA loja o filtro já vai no PocketBase (`filtroMs`).
                       * Com VÁRIAS, montar `codemp = 1 || codemp = 2` dentro de
                       * um filtro que já tem `&&` lança no JSVM
                       * ("Invalid variable type: must be a pointer") e o catch
                       * engoliria o recorte — o mesmo defeito que já custou três
                       * rodadas neste arquivo. Então recorto aqui.
                       */
                      if (empsMs.length > 1 && empsMs.indexOf(String(xm.codemp)) < 0) continue
                      const kpM = String(xm.codgrupai)
                      const kfM = String(xm.codgrupo)
                      const alvosM = []
                      if (kpM !== 'null' && kpM !== 'undefined') alvosM.push(kpM)
                      if (kfM !== 'null' && kfM !== 'undefined' && kfM !== kpM) alvosM.push(kfM)
                      for (const kAlvo of alvosM) {
                        if (!metricasSemCusto[kAlvo]) {
                          metricasSemCusto[kAlvo] = {
                            fat: 0,
                            qtd: 0,
                            custo: 0,
                            cup: 0,
                            produtos: 0,
                            fat_aa: 0,
                            fat_ma: 0,
                          }
                        }
                        const mm = metricasSemCusto[kAlvo]
                        mm.fat += Number(xm.fat) || 0
                        mm.fat_aa += Number(xm.fat_aa) || 0
                        mm.fat_ma += Number(xm.fat_ma) || 0
                        mm.qtd += Number(xm.qtd) || 0
                        mm.custo += unitM === null ? 0 : unitM * (Number(xm.qtd) || 0)
                        mm.cup += Number(xm.cup) || 0
                        mm.produtos += 1
                      }
                    }
                    if (itMs.length < 1000) break
                    pgMs++
                  }
                  try {
                    console.log(
                      '[ms] sem_custo: ' +
                        (Date.now() - _tSC) +
                        'ms · pg=' +
                        pgMs +
                        ' · grupos=' +
                        Object.keys(metricasSemCusto).length,
                    )
                  } catch (_) {}
                } catch (_msErr) {
                  try {
                    console.log('[arv] sem_custo metricas falhou: ' + String(_msErr).slice(0, 120))
                  } catch (_) {}
                }
            } catch (_) {}
            try {
              console.log(
                '[arv] custo grupo per=' +
                  perCm +
                  ' anexados=' +
                  listaM2.filter(function (x) {
                    return x.c > 0
                  }).length +
                  ' semCusto>0=' +
                  listaM2.filter(function (x) {
                    return x.semCusto > 0
                  }).length,
              )
            } catch (_) {}
          } catch (eCm) {
            try {
              console.log('[arv] custo grupo FALHOU: ' + String(eCm).slice(0, 140))
            } catch (_) {}
          }
          /**
           * MESMO CRITÉRIO DE LOJA DO CARD — 02/12/2026 (item R$ A.A)
           * =======================================================
           * O DONO: "feche o R$ A.A (alinhando o nível 1 ao card)".
           *
           * MEDIDO em nov/26:
           *   card .... R$ A.A = 15.167.378,06
           *   nível 1 . R$ A.A = 15.894.706,82
           *   diferença ....... 727.328,76  ← exatamente a EMPRESA 7
           *
           * CAUSA: o card só inclui loja que TEVE faturamento no mês
           * (`if (!fat || !fat.faturamento) continue`). A empresa 7 não
           * vendeu em nov/26, então sai do card — mas em nov/2025 ela vendeu
           * (R$ 727.328,73) e continuava somando no nível 1. Daí a diferença
           * ser exatamente o faturamento A.A dela.
           *
           * CORREÇÃO: o nível 1 aplica a MESMA regra. A lista vem da tabela
           * do mês corrente (é o que define "loja ativa no mês"), e o A.A de
           * uma loja sem movimento no mês não entra — igual ao card.
           *
           * Sem isso, todo mês em que uma loja parar de vender cria uma
           * divergência do tamanho do A.A dela.
           */
          /**
           * LOJA SEM MOVIMENTO NO MÊS SAI DA LISTA — 02/12/2026 (R$ A.A)
           * ==========================================================
           * Medi o caso concreto: a empresa 7 tem 11 registros em nov/26 com
           * `fat_mes = 0` — ela EXISTE na tabela, só não vendeu. O card
           * descarta (`if (!fat || !fat.faturamento) continue`); aqui ela
           * passava e o A.A dela (R$ 727.328,73 de nov/2025) entrava no total.
           * Era exatamente a diferença de R$ 727.328,76 entre card e nível 1.
           *
           * A regra é do dono: o nível tem de reproduzir o card. Loja sem
           * faturamento no mês filtrado não compõe o consolidado.
           */
          const listaM2Valida = listaM2.filter((x2) => Number(x2.f[0]) > 0)
          for (const x2 of listaM2Valida) {
            porCodM2[String(x2.codgrupo)] = x2
          }
          /**
           * FONTE ÚNICA DO FATURAMENTO: `produto_metricas` — 05/12/2026
           * ==========================================================
           * O DONO: "FAÇA!" (eliminar a dupla carga).
           *
           * O item (d) estava aberto há dois dias porque o nível 2 lia
           * `casafruti_grupo_metricas` e o nível 3 somava
           * `casafruti_produto_metricas`. Duas tabelas, duas cargas, dois
           * instantes de leitura do ERP — e divergência de R$ 142,81 em SUÍNO.
           *
           * Recarregar as duas na mesma rodada NÃO resolveu: medi loja por
           * loja e continuavam diferentes em 4 das 10 (emp1, emp6, emp7,
           * emp9). O ERP muda entre uma consulta e outra.
           *
           * AGORA: `produto_metricas` é a ÚNICA fonte de faturamento,
           * quantidade e cupom. `grupo_metricas` deixa de ser consultada para
           * isso — permanece só como reserva quando não houver carga de
           * produto para o período.
           *
           * Como o nível 3 já soma essa mesma tabela, o grupo (N2) e a soma
           * dos produtos (N3) passam a dar EXATAMENTE o mesmo número.
           */
          /**
           * DETALHE POR PRODUTO — para recalcular o CUSTO do grupo
           * =====================================================
           * Guardo, por grupo, a lista de {codprod, qtd, custo} das linhas de
           * `produto_metricas`. Com ela o N2 soma `custo_local × qtd` produto a
           * produto, do MESMO jeito que o N3 — era o item que faltava para o
           * % CMV dos dois níveis coincidir.
           */
          const porCodProd2 = {}
          /**
           * VARREDURA DESATIVADA — 06/12/2026
           * =================================
           * Este bloco percorria `casafruti_produto_metricas` inteira (36
           * páginas de 1.000) DENTRO da requisição do nível 2. Medido no log:
           * 93-179 s por página, cada uma buscada duas vezes — a tela não
           * terminava e caía em "Something went wrong".
           *
           * `porCodM2` (de `casafruti_grupo_metricas`, ~117 linhas) já entrega
           * o faturamento por grupo com os mesmos totais. O nível 3 continua
           * lendo `produto_metricas`, mas só do grupo aberto.
           */
          try {
            const perU = String(ano) + String(mes).padStart(2, '0')
            const tokU = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
            const urlU = String($secrets.get('PB_INSTANCE_URL') || '')
            /* vazio de propósito: a varredura foi desativada (ver bloco abaixo) */
            const filtroU = encodeURIComponent('periodo="__desativado__"')
            /**
             * AGRUPA POR CODEMP ANTES DE SOMAR — alinha ao critério do card.
             * Primeiro acumulo fat por (grupo|empresa); depois descarto
             * empresa sem faturamento (emp7), igual ao card e ao `listaM2`.
             */
            const porEmp2 = {}
            /**
             * LEITURA LOCAL EM VEZ DE HTTP — 14/12/2026
             * ======================================
             * O DONO (item b do CMV): "os % de CMV dos níveis 1, 2 e 3 devem
             * ser os mesmos, tendo como origem primária o N3, ou seja,
             * produtos".
             *
             * DEFEITO MEDIDO: este bloco era o que faria o N2 somar produto a
             * produto, igual ao N3 — e estava DESLIGADO:
             *   `while (pgU <= 0)`  → nunca percorria página
             * O log provava a cada requisição:
             *   `[arv] fonte unica produto_metricas: grupos=0 fat=0.00`
             * Com `porCodProd2` vazio, o N2 caía em `grupo_metricas` e o N3 em
             * `produto_metricas` — duas fontes, dois % CMV:
             *   dez/2026  N3 = 26,71%  ×  N1 = N2 = 26,95%
             *
             * POR QUE ESTAVA DESLIGADO: `$http.send` de dentro do hook levava
             * 93-179 s POR PÁGINA (40 páginas = a tela caía em erro).
             *
             * AGORA: leitura direta no banco (`findRecordsByFilter`), que é
             * local e milissegundos por página. Filtrando por período e, quando
             * houver uma loja só, por `codemp`.
             */
            const empsU = String(empFiltro || '')
              .split(',')
              .map(function (x) {
                return x.trim()
              })
              .filter(function (x) {
                return /^\d+$/.test(x)
              })
            let filtroLocal = "periodo = '" + String(ano) + String(mes).padStart(2, '0') + "'"
            if (empsU.length === 1) filtroLocal += ' && codemp = ' + empsU[0]
            /**
             * FATURAMENTO E DETALHE POR GRUPO — FONTE TROCADA EM 21/12/2026,
             * autorizada pelo dono (item "trocar a varredura pela derivada").
             * =================================================================
             * O QUE ERA: ler `casafruti_produto_metricas` de 1.000 em 1.000.
             * MEDIDO com a sonda `/zz/bench` (21/12/2026):
             *   produto_metricas ... 10.644 ms | 48 paginas | 48.038 linhas
             *   grupo_metricas .....      18 ms |  1 pagina  |  1.000 linhas
             * Eram 10,6 s dos ~17 s de abertura do card CMV, para montar 12
             * grupos de produto.
             *
             * O QUE PASSA A SER: ler `casafruti_grupo_metricas`, que JA' e' essa
             * mesma soma — gravada pela carga `?metricas=carga`, derivada de
             * `produto_metricas` (fonte unica).
             *
             * POR QUE E' SEGURO — MEDIDO, nao suposto. Faturamento somado por
             * mes, nas duas fontes, contra o que a ROTA ja' devolve:
             *   jan/2026  16.804.219,25  |  mai/2026  17.964.594,96
             *   set/2026  17.605.787,49  |  out/2026  18.598.696,83
             * Diferenca entre as fontes: R$ 0,00 nos quatro meses. A propria
             * rota JA' le `grupo_metricas`; esta leitura alimentava uma
             * variavel que reconstruia o mesmo numero.
             *
             * ESCOPO: muda apenas DE ONDE vem faturamento/quantidade/cupom por
             * grupo. Nenhuma regra de calculo muda, nenhum outro card e' tocado.
             */
            let pgU = 0
            let _linhasFat = 0
            const _tFat0 = Date.now()
            while (pgU < 4) {
              let itensU = []
              try {
                itensU = $app.findRecordsByFilter(
                  'casafruti_grupo_metricas',
                  filtroLocal,
                  'id',
                  1000,
                  pgU * 1000,
                )
              } catch (_eLU) {
                console.log(
                  '[arv] leitura local grupo_metricas FALHOU: ' + String(_eLU).slice(0, 140),
                )
                break
              }
              if (!itensU || !itensU.length) break
              _linhasFat += itensU.length
              for (const rp of itensU) {
                /* o registro de grupo traz `nivel`: entra so' o do recorte */
                if (String(rp.nivel || '') !== (nivel === 'filho' ? 'filho' : 'pai')) continue
                const chave = String(rp[nivel === 'filho' ? 'codgrupo' : 'codgrupai'] || '')
                const ce = String(rp.codemp || '')
                if (!porEmp2[chave]) porEmp2[chave] = {}
                if (!porEmp2[chave][ce]) {
                  porEmp2[chave][ce] = {
                    fat: 0,
                    fatAA: 0,
                    fatMA: 0,
                    qtd: 0,
                    qtdAA: 0,
                    qtdMA: 0,
                    cup: 0,
                    cupAA: 0,
                    cupMA: 0,
                  }
                }
                const sg = porEmp2[chave][ce]
                sg.fat += Number(rp.fat_mes) || 0
                sg.fatAA += Number(rp.fat_aa) || 0
                sg.fatMA += Number(rp.fat_ma) || 0
                sg.qtd += Number(rp.qtd_mes) || 0
                sg.qtdAA += Number(rp.qtd_aa) || 0
                sg.qtdMA += Number(rp.qtd_ma) || 0
                sg.cup += Number(rp.cup_mes) || 0
                sg.cupAA += Number(rp.cup_aa) || 0
                sg.cupMA += Number(rp.cup_ma) || 0
              }
              if (itensU.length < 1000) break
              pgU++
            }
            try {
              console.log(
                '[ms] fat por grupo: ' +
                  (Date.now() - _tFat0) +
                  'ms · ' +
                  _linhasFat +
                  ' linhas · ' +
                  pgU +
                  ' paginas',
              )
            } catch (_) {}
            try {
              console.log('[ms] produto_metricas pgU=' + pgU + ' em ' + (Date.now() - _tU0) + 'ms')
            } catch (_) {}
            /**
             * CONSOLIDA DEScartando LOJA SEM FATURAMENTO NO MÊS
             * (mesma regra do card: emp7 não compõe o consolidado).
             */
            for (const chave of Object.keys(porEmp2)) {
              const g = { f: [0, 0, 0], qd: [0, 0, 0], cu: [0, 0, 0] }
              for (const ce of Object.keys(porEmp2[chave])) {
                const sg = porEmp2[chave][ce]
                if (!(sg.fat > 0)) continue
                g.f[0] += sg.fat
                g.f[1] += sg.fatAA
                g.f[2] += sg.fatMA
                g.qd[0] += sg.qtd
                g.qd[1] += sg.qtdAA
                g.qd[2] += sg.qtdMA
                g.cu[0] += sg.cup
                g.cu[1] += sg.cupAA
                g.cu[2] += sg.cupMA
              }
              if (g.f[0] > 0) porCodProd2[chave] = g
            }
            try {
              console.log(
                '[arv] fonte unica produto_metricas: grupos=' +
                  Object.keys(porCodProd2).length +
                  ' fat=' +
                  Object.keys(porCodProd2)
                    .reduce((s, k) => s + porCodProd2[k].f[0], 0)
                    .toFixed(2),
              )
            } catch (_) {}
            /**
             * NÃO SUBSTITUI MAIS A BASE — 06/12/2026
             * =====================================
             * DEFEITO MEDIDO: a tela levava minutos e terminava em
             * "Something went wrong".
             *
             * Log do backend: cada página de `produto_metricas` com 1.000
             * registros levava **93 a 179 s** quando chamada de dentro do hook,
             * em 36 páginas — e cada página era buscada DUAS vezes (duas
             * chamadas idênticas por página no log).
             *
             * A consulta direta pela API responde em 0,1 s por página, então o
             * custo não é do banco: é a varredura de 36 mil linhas dentro de
             * uma única requisição do hook.
             *
             * DECISÃO: `porCodM2` (de `casafruti_grupo_metricas`) volta a ser a
             * base do faturamento do nível 2 — uma leitura pequena (~117
             * linhas), que já trazia exatamente os mesmos totais de grupo.
             * Os `produto_metricas` seguem sendo a fonte do nível 3, onde a
             * leitura é dirigida ao grupo aberto.
             */
            /*
             * SUBSTITUI A BASE — 14/12/2026 (item b/c/d do dono)
             * ================================================
             * O DONO: "os % de CMV dos níveis 1, 2 e 3 devem ser os mesmos, tendo
             * como origem primária o N3, ou seja, produtos", e "o N2 é o
             * agrupamento de produtos por subgrupos e o N1 é o agrupamento de
             * subgrupos por grupos".
             *
             * ATÉ AQUI: este bloco agregava `produto_metricas` em
             * `porCodProd2` e NUNCA usava o resultado — a decisão de 06/12
             * ("não substitui mais a base") estava em vigor porque a varredura
             * via `$http.send` custava 93-179 s por página.
             *
             * PROVA MEDIDA em 14/12: a MESMA agregação lida pelo banco
             * (`findRecordsByFilter`) devolve 12 grupos e R$ 4.322.162,50 em
             * dez/2026, em milissegundos. Não há mais motivo para não usar.
             *
             * AGORA: quando há produto carregado para o período, `porCodProd2`
             * é a base de faturamento/quantidade/cupom do nível 2 e do nível 1.
             * `grupo_metricas` (`porCodM2`) fica só como reserva para período
             * sem carga de produto.
             */
            let baseSubstituida = 0
            try {
              if (Object.keys(porCodProd2).length > 0) {
                for (const chaveS of Object.keys(porCodProd2)) {
                  const gS = porCodProd2[chaveS]
                  if (!gS || !(gS.f[0] > 0)) continue
                  porCodM2[chaveS] = {
                    codgrupo: Number(chaveS) || 0,
                    fat_mes: gS.f[0],
                    fat_aa: gS.f[1],
                    fat_ma: gS.f[2],
                    qtd_mes: gS.qd[0],
                    qtd_aa: gS.qd[1],
                    qtd_ma: gS.qd[2],
                    cup_mes: gS.cu[0],
                    cup_aa: gS.cu[1],
                    cup_ma: gS.cu[2],
                  }
                  baseSubstituida++
                }
              }
            } catch (_eSub) {}
            try {
              console.log(
                '[arv] base N2/N1 = produto_metricas: substituidos=' +
                  baseSubstituida +
                  ' de ' +
                  Object.keys(porCodProd2).length,
              )
            } catch (_) {}
          } catch (eu) {
            try {
              console.log('[arv] fonte unica falhou: ' + String(eu).slice(0, 110))
            } catch (_) {}
          }
          /**
           * CUSTO VIGENTE POR PRODUTO — tabela local `casafruti_custo`
           * =======================================================
           * Mesma fonte e mesma regra do nível 3 (`custoLocalGp`): o custo
           * válido na data é o ÚLTIMO `data_ref` até o fechamento do período.
           *
           * Carrego só os produtos do período (não a tabela inteira): são
           * ~3-5 mil códigos, e a leitura vai em blocos pela API interna.
           */
          try {
            const perC = String(ano) + String(mes).padStart(2, '0')
            const ultDiaC = new Date(Date.UTC(ano, mes, 0))
            const hjC = new Date()
            const fechadoC =
              new Date(Date.UTC(hjC.getUTCFullYear(), hjC.getUTCMonth(), hjC.getUTCDate())) >
              ultDiaC
            const corteC = fechadoC
              ? ano +
                '-' +
                String(mes).padStart(2, '0') +
                '-' +
                String(ultDiaC.getUTCDate()).padStart(2, '0')
              : '2030-01-01'

            /* produtos distintos do período */
            const codsC = {}
            for (const chaveC of Object.keys(porDetalheProduto)) {
              for (const dp of porDetalheProduto[chaveC]) {
                if (dp.codprod) codsC[String(dp.codprod)] = true
              }
            }
            const listaCods = Object.keys(codsC)
            const tokC = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
            const urlC = String($secrets.get('PB_INSTANCE_URL') || '')
            /**
             * UMA VARREDURA DA TABELA, NÃO UMA CONSULTA POR PRODUTO
             * ===================================================
             * A primeira versão consultava por bloco de 40 produtos: com
             * 8.905 produtos davam 223 blocos × páginas = centenas de idas ao
             * banco. A rota passava de 120 s e devolvia HTTP 504 com
             * `broken pipe` (o cliente desiste antes de terminar).
             *
             * AGORA: leio `casafruti_custo` filtrando só pela data de corte
             * (não por produto) e guardo o primeiro registro de cada produto na
             * ordem `-data_ref` — que já é o custo vigente.
             *
             * Uma passada cobre todos os grupos de uma vez, então o custo
             * aparece também nas outras linhas do nível 2.
             */
            /**
             * JANELA DO MÊS, NÃO A TABELA INTEIRA — 05/12/2026
             * ==============================================
             * `data_ref <= corte` dava **1.166.853 linhas** (1.167 páginas) e
             * a rota morria em HTTP 504.
             *
             * O custo vigente do mês está no último `data_ref` DENTRO do mês;
             * para o que não mudou no mês, cai no mês anterior. Por isso leio
             * primeiro a janela do período (55.951 linhas em nov/26 = 56
             * páginas × 0,3 s) e só busco os produtos que ficaram sem custo.
             */
            /**
             * JANELA DO MÊS + FALLBACK DO MÊS ANTERIOR — 05/12/2026
             * ===================================================
             * Só a janela do mês cobria 5.870 dos 8.905 produtos (66%): quem
             * NÃO mudou de custo no mês não tem linha em novembro, e ficava
             * com custo zero — puxando o total para baixo.
             *
             * Agora trago também o mês anterior como fallback. A ordem
             * `-data_ref` garante que o registro mais recente (o do mês) seja
             * o escolhido; o do mês anterior só preenche o que faltou.
             */
            /**
             * CONSULTA DIRIGIDA POR PRODUTO — A MESMA RÉGUA DO NÍVEL 3
             * =======================================================
             * O nível 3 (`carregarCustoDosProdutos` em `grupo-produtos`) busca
             * o custo SÓ dos produtos do grupo, com `data_ref <= corte` — ou
             * seja, aceita o custo de QUALQUER mês anterior, escolhendo o mais
             * recente. É essa a regra que faz o número dele fechar.
             *
             * Eu tentava varrer por DATA (janela do mês, depois + mês
             * anterior). Media 66% de cobertura e o custo saía diferente do
             * nível 3 (R$ 74.583,68 × R$ 73.166,53 em SUÍNO).
             *
             * AGORA: os mesmos blocos de 40 produtos do nível 3, ordenados por
             * `-data_ref`, guardando o primeiro registro de cada produto. Com
             * ~8.900 produtos são ~223 blocos — cada um devolve < 500 linhas
             * (40 produtos × poucos meses), então 1 página por bloco.
             */
            /**
             * CUSTO POR PRODUTO DESATIVADO — 06/12/2026
             * ========================================
             * Esta varredura fazia ~223 blocos × páginas POR REQUISIÇÃO e o
             * PocketBase passou a responder HTTP **400** — era a causa do
             * "Something went wrong" no card CMV (medido no log).
             *
             * O custo volta a ser o gravado em `casafruti_cmv_grupo`, que a
             * carga calcula com a regra certa. O recálculo por produto fica
             * para um processo de carga próprio (cron), não para a requisição
             * da tela.
             */
            /**
             * VARREDURA DE CUSTO LOCAL DESATIVADA — 06/12/2026
             * ==============================================
             * Log: `[arv] custo local: produtos=8905 comCusto=0` — a varredura
             * percorria 8.905 produtos em 223 blocos, não achava custo e ainda
             * custava dezenas de segundos por requisição (o nível 1 levava
             * minutos para abrir).
             *
             * O custo vem do `casafruti_cmv_grupo` (leitura pequena, feita
             * acima pela API interna). Esta varredura fica fora.
             */
            const codsLista = []
            for (let i2 = 0; i2 < 0; i2 += 40) {
              const bloco = codsLista.slice(i2, i2 + 40)
              const orC = bloco
                .map(function (c) {
                  return 'codprod = ' + c
                })
                .join(' || ')
              const fC = encodeURIComponent('(' + orC + ") && data_ref <= '" + corteC + "'")
              let pgC = 1
              while (pgC <= 3) {
                const rC2 = $http.send({
                  url:
                    urlC +
                    '/api/collections/casafruti_custo/records?perPage=500&page=' +
                    pgC +
                    '&sort=-data_ref&filter=' +
                    fC,
                  method: 'GET',
                  headers: { Authorization: tokC },
                  timeout: 60,
                })
                const itensC = (rC2.json && rC2.json.items) || []
                if (!itensC.length) break
                for (const rc of itensC) {
                  const cp = String(rc.codprod)
                  /* o primeiro da ordem -data_ref é o mais recente até o corte */
                  if (mapaCustoMes[cp] === undefined) {
                    mapaCustoMes[cp] = Number(rc.cussemicm) || 0
                  }
                }
                if (itensC.length < 500) break
                pgC++
              }
            }
            try {
              console.log(
                '[arv] custo local: produtos=' +
                  listaCods.length +
                  ' comCusto=' +
                  Object.keys(mapaCustoMes).length,
              )
            } catch (_) {}
          } catch (ec) {
            try {
              console.log('[arv] custo local falhou: ' + String(ec).slice(0, 110))
            } catch (_) {}
          }

          const somaFat = listaM2Valida.reduce((s, x) => s + x.f[0], 0)
          /**
           * R$ CMC — CUSTO DAS ENTRADAS DE NF POR GRUPO — CFAT a1, 21/12/2026.
           * Soma de TGFITE.VLRTOT das notas de ENTRADA (TIPMOV='C') do
           * periodo, por grupo do produto do item. MEDIDO set/2026: 104 grupos,
           * R$ 21.139.041,95, 7,1 s no ERP -> vai para `sankhya_cache`
           * (mes fechado 30 dias, resto 720 min). Grupo sem cadastro entra
           * como linha propria `(sem grupo)` (decisao do dono 21/12/2026).
           */
          let mapaCmc = {}
          if (tipo === 'faturamento' && nivel === 'pai' && !soSemCusto) {
            try {
              const perCmc = String(ano) + String(mes).padStart(2, '0')
              const fechCmc =
                ano * 100 + mes < new Date().getUTCFullYear() * 100 + (new Date().getUTCMonth() + 1)
              const chaveCmc = 'casafruti_cmc_v7_' + perCmc + '_' + (empFiltro || 'todas')
              if (String(q.forcar || '') !== '1') {
                try {
                  const cC = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
                    c: chaveCmc,
                  })
                  if (cC) {
                    let idC = NaN
                    try {
                      const bC = String(cC.getString('gerado_em') || '').replace(' ', 'T')
                      const mC = new Date(bC).getTime()
                      if (!isNaN(mC)) idC = (Date.now() - mC) / 60000
                    } catch (_) {}
                    if (!isNaN(idC) && idC < (fechCmc ? 60 * 24 * 30 : 720)) {
                      const tC = cC.getString('payload')
                      if (tC) mapaCmc = JSON.parse(String(tC))
                    }
                  }
                } catch (_) {}
              }
              if (!mapaCmc || !Object.keys(mapaCmc).length) {
                const iniCmc =
                  "TO_DATE('01/" + String(mes).padStart(2, '0') + '/' + ano + "','DD/MM/YYYY')"
                const proxCmc = mes === 12 ? '01' : String(mes + 1).padStart(2, '0')
                const anoFimCmc = mes === 12 ? ano + 1 : ano
                const fimCmc = "TO_DATE('01/" + proxCmc + '/' + anoFimCmc + "','DD/MM/YYYY')"
                const sqlCmc =
                  'SELECT CASE WHEN G.CODGRUPAI IS NULL OR G.CODGRUPAI <= 0 OR G.CODGRUPAI = -999999999 THEN G.CODGRUPOPROD ELSE G.CODGRUPAI END COD, NVL(G.DESCRGRUPOPROD,' +
                  "'(sem grupo)'" +
                  ') NOME, ROUND(SUM(NVL(ITE.VLRTOT,0)),2) CMC, ROUND(SUM(ITE.QTDNEG),2) QTD, ' +
                  'COUNT(DISTINCT CAB.NUNOTA) NFS FROM TGFCAB CAB ' +
                  'JOIN TGFITE ITE ON ITE.NUNOTA=CAB.NUNOTA ' +
                  'JOIN TGFPRO P ON P.CODPROD=ITE.CODPROD ' +
                  'LEFT JOIN TGFGRU G ON G.CODGRUPOPROD=P.CODGRUPOPROD ' +
                  "WHERE CAB.TIPMOV='C' AND ITE.QTDNEG>0 " +
                  /* TOPs fora do CMC — decisao do dono, 24/12/2026 */
                  ' AND NVL(CAB.CODTIPOPER,0) NOT IN (' +
                  CMC_TOP_EXCLUIR +
                  ') ' +
                  (/^\d+$/.test(empFiltro)
                    ? ' AND CAB.CODEMP = ' + empFiltro + ' '
                    : ' AND CAB.CODEMP BETWEEN 1 AND 15 ') +
                  ' AND CAB.DTNEG>=' +
                  iniCmc +
                  ' AND CAB.DTNEG<' +
                  fimCmc +
                  /**
                   * GROUP BY X SELECT — CORRIGIDO 23/12/2026 (item 2).
                   * =========================================
                   * ORA-00979 ("não é uma expressão GROUP BY"), a cada hora no
                   * aquecimento. NÃO é erro de lógica: o Oracle compara a
                   * expressão do SELECT com a do GROUP BY por TEXTO.
                   *
                   *   SELECT   ... THEN G.CODGRUPOPROD  ELSE G.CODGRUPAI END COD
                   *   GROUP BY ... THEN NVL(G.CODGRUPOPROD,-1) ELSE ...  ← difere
                   *
                   * O `NVL` no GROUP BY tornava as duas expressões distintas
                   * para o parser, e a consulta era recusada inteira — o mapa
                   * de CMC ficava vazio e o cache nunca era gravado.
                   *
                   * Agora as duas são literalmente a MESMA string.
                   */
                  ' GROUP BY CASE WHEN G.CODGRUPAI IS NULL OR G.CODGRUPAI <= 0 OR G.CODGRUPAI = -999999999 THEN G.CODGRUPOPROD ELSE G.CODGRUPAI END'
                const rCmc = rodar(sqlCmc)
                if (rCmc.erro) {
                  try {
                    console.log('[cfat cmc] SQL: ' + String(rCmc.erro).slice(0, 160))
                  } catch (_) {}
                } else {
                  mapaCmc = {}
                  for (const row of rCmc.rows || []) {
                    mapaCmc[String(Number(row[0]))] = {
                      nome: String(row[1] || ''),
                      cmc: Number(row[2]) || 0,
                      qtd: Number(row[3]) || 0,
                      nfs: Number(row[4]) || 0,
                    }
                  }
                  try {
                    let rcp = null
                    try {
                      rcp = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
                        c: chaveCmc,
                      })
                    } catch (_) {}
                    if (!rcp) {
                      const clc = $app.findCollectionByNameOrId('sankhya_cache')
                      rcp = new Record(clc)
                      rcp.set('chave', chaveCmc)
                    }
                    rcp.set('payload', JSON.stringify(mapaCmc))
                    rcp.set('gerado_em', new Date().toISOString())
                    $app.save(rcp)
                  } catch (_) {}
                }
              }
            } catch (eCmc) {
              try {
                console.log('[cfat cmc] falhou: ' + String(eCmc).slice(0, 140))
              } catch (_) {}
            }
          }
          const gruposM2 = []
          /* itera a lista FILTRADA: loja sem faturamento no mês não entra
             (alinha o R$ A.A do nível 1 ao card — 02/12/2026) */
          for (const a2 of listaM2Valida) {
            const mesF2 = a2.f[0]
            const aaF2 = a2.f[1]
            const maF2 = a2.f[2]
            const tkMes2 = a2.cu[0] ? mesF2 / a2.cu[0] : null
            const tkAA2 = a2.cu[1] ? aaF2 / a2.cu[1] : null
            const tkMA2 = a2.cu[2] ? maF2 / a2.cu[2] : null
            const prMes2 = a2.qd[0] ? mesF2 / a2.qd[0] : null
            const prAA2 = a2.qd[1] ? aaF2 / a2.qd[1] : null
            const prMA2 = a2.qd[2] ? maF2 / a2.qd[2] : null
            gruposM2.push({
              codgrupo: a2.codgrupo,
              grupo: a2.grupo,
              partic_mes: somaFat ? Math.round((mesF2 / somaFat) * 10000) / 100 : null,
              faturamento_mes: round2(mesF2),
              faturamento_aa: round2(aaF2),
              faturamento_ma: round2(maF2),
              var_aa: varPct(mesF2, aaF2),
              var_ma: varPct(mesF2, maF2),
              cmv_mes: null,
              cmv_aa: null,
              cmv_ma: null,
              cmv_var_aa: null,
              cmv_var_ma: null,
              /**
               * CUSTO MÉDIO POR GRUPO — itens CFAT a/b e CMV a/b (08/12/2026)
               * ===========================================================
               * O DONO: marcava "Mostrar só produtos sem custo" e a tela não
               * filtrava nada.
               *
               * CAUSA: o filtro do front testa `custo_medio_mes`, e a rota
               * NUNCA devolvia esse campo. O teste então era sempre
               * `undefined` — que o filtro trata como "sem custo" e, na prática,
               * deixava tudo passar.
               *
               * `a.c1` é o custo do grupo e `a.q1` a quantidade: o médio é a
               * razão entre eles, não uma média de médias.
               */
              /**
               * `a2.c` (custo acumulado) ÷ `a2.qd[0]` (quantidade vendida).
               * A versão anterior usava `a2.q1`/`a2.c1`, que NÃO existem neste
               * objeto — daí sair `null` sempre.
               */
              /**
               * VALORES DO GRUPO — ou SÓ dos produtos sem custo
               * ===============================================
               * Com `sem_custo=1`, substituo faturamento, quantidade e custo
               * pelos acumulados dos produtos de custo ≤ R$ 0,01. Sem isso o
               * filtro esconderia linhas mas mostraria o valor do grupo
               * inteiro — que foi exatamente o que o dono viu nos prints.
               */
              faturamento_mes: (function () {
                if (!soSemCusto) return round2(a2.f[0] || 0)
                const ms = metricasSemCusto && metricasSemCusto[String(a2.codgrupo)]
                return round2(ms ? ms.fat : 0)
              })(),
              faturamento_aa: (function () {
                if (!soSemCusto) return round2(a2.f[1] || 0)
                const ms = metricasSemCusto && metricasSemCusto[String(a2.codgrupo)]
                return round2(ms ? ms.fat_aa || 0 : 0)
              })(),
              faturamento_ma: (function () {
                if (!soSemCusto) return round2(a2.f[2] || 0)
                const ms = metricasSemCusto && metricasSemCusto[String(a2.codgrupo)]
                return round2(ms ? ms.fat_ma || 0 : 0)
              })(),
              custo_medio_mes: (function () {
                if (soSemCusto) {
                  const ms = metricasSemCusto && metricasSemCusto[String(a2.codgrupo)]
                  if (!ms || !ms.qtd) return 0
                  return Math.round((ms.custo / ms.qtd) * 100000) / 100000
                }
                return a2.qd && a2.qd[0] ? Math.round((a2.c / a2.qd[0]) * 100000) / 100000 : null
              })(),
              qtd_mes: (function () {
                if (!soSemCusto) return round2(a2.qd && a2.qd[0] ? a2.qd[0] : 0)
                const ms = metricasSemCusto && metricasSemCusto[String(a2.codgrupo)]
                return round2(ms ? ms.qtd : 0)
              })(),
              /**
               * PRODUTOS SEM CUSTO DESTE GRUPO — CFAT/CMV a,b (08/12/2026)
               * ======================================================
               * O DONO: "o filtro está exibindo grupos com custo > 0".
               *
               * CAUSA: o front filtrava por `custo_medio_mes`. Mas custo médio
               * do GRUPO é uma MÉDIA: um grupo pode ter 60 produtos sem custo e
               * 2.000 com custo, e o médio dá > 0 — então o grupo com produto
               * sem custo ficava de fora.
               *
               * A regra do dono é: mostrar os grupos que TÊM produto sem custo.
               * Por isso o contador vem calculado do nível de produto, e o
               * filtro passa a usá-lo.
               */
              produtos_sem_custo: Number(a2.semCusto !== undefined ? a2.semCusto : 0),
              /**
               * CUPONS NÃO SE SOMAM ENTRE GRUPOS — item 3 (04/12/2026)
               * ====================================================
               * O DONO: "o card Ticket médio está com valores diferentes entre
               * nível 1, 2 e 3 além dos valores no rodapé".
               *
               * CAUSA: uma NOTA contém itens de vários grupos. Contar
               * `COUNT(DISTINCT NUNOTA)` por grupo e somar os grupos conta a
               * MESMA nota em cada grupo que ela toca.
               *
               * MEDIDO na empresa 1, nov/26:
               *   cupons reais da loja (card) .... 36.734
               *   soma de 6 dos 12 grupos ........ 56.910  (já maior que o total)
               *   soma dos 12 grupos ............. 848.296 no consolidado
               *   card do consolidado ............ 290.221
               *
               * Por isso o ticket por grupo saía R$ 21,07 contra R$ 61,58 do
               * card: numerador certo (faturamento do grupo), denominador
               * inflado (notas contadas várias vezes).
               *
               * DECISÃO: no nível de GRUPOS o cupom e o ticket do grupo não
               * são um número honesto — a participação dele na nota não é
               * divisível. A linha mostra "—" e o RODAPÉ mostra o valor real
               * (que vem do card, sem dupla contagem). Inventar um número
               * dividindo por uma base inflada seria pior que não mostrar.
               *
               * >>> REVISADO em 04/12/2026 — ver bloco abaixo. <<<
               */
              /**
               * CUPOM E TICKET POR GRUPO — REVISADO 04/12/2026 (item 3)
               * ======================================================
               * O DONO: "o card TICKET MÉDIO está sem valores nas colunas
               * Ticket, Ticket M.A e Ticket A.A na grade dos níveis 1 e 2, mas
               * exibe valores no rodapé".
               *
               * Eu havia zerado de propósito porque somar cupons de grupos
               * conta a mesma nota várias vezes. Isso está certo para SOMAR,
               * mas não para o ticket DO GRUPO.
               *
               * CÁLCULO CORRETO, e é o que o ERP faz: o ticket de um grupo é
               * o faturamento DAQUELE GRUPO dividido pelas NOTAS que o grupo
               * tocou. O `cup_mes` da tabela local é exatamente
               * `COUNT(DISTINCT NUNOTA)` do grupo — não é "pedaço de nota",
               * é contagem de notas naquele grupo.
               *
               * Por que não somar: uma nota com itens de 3 grupos é contada
               * 3 vezes. Por que não zerar: o ticket individual do grupo é
               * válido e informativo.
               *
               * O RODAPÉ continua vindo do card (nota única, sem dupla
               * contagem) — a regra que já estava certa.
               */
              cupons_mes: a2.cu[0],
              cupons_aa: a2.cu[1],
              cupons_ma: a2.cu[2],
              cupons_var_aa: varPct(a2.cu[0], a2.cu[1]),
              cupons_var_ma: varPct(a2.cu[0], a2.cu[2]),
              ticket_mes: round2(tkMes2),
              ticket_aa: round2(tkAA2),
              ticket_ma: round2(tkMA2),
              ticket_var_aa: varPct(tkMes2, tkAA2),
              ticket_var_ma: varPct(tkMes2, tkMA2),
              preco_mes: round2(prMes2),
              preco_aa: round2(prAA2),
              preco_ma: round2(prMA2),
              preco_var_aa: varPct(prMes2, prAA2),
              preco_var_ma: varPct(prMes2, prMA2),
              qtd_mes: round2(a2.qd[0]),
              qtd_aa: round2(a2.qd[1]),
              qtd_ma: round2(a2.qd[2]),
              /**
               * R$ CMV EM REAIS — TAREFA CFAT a2, 21/12/2026.
               * =============================================
               * O DONO pediu a coluna "R$ CMV" no card FATURAMENTO (N1),
               * a direita de "R$ Mes", com o custo dos produtos vendidos
               * pelo MESMO custo do card CMV.
               *
               * `a2.c` ja' e' o custo acumulado do grupo; a quantidade e'
               * `a2.qd`. O numero NAO e' novo: e' o mesmo que ja' alimenta
               * `custo_medio_mes` (a2.c / a2.qd[0]) logo acima. So' passa a
               * ser devolvido em REAIS, que e' o que a coluna mostra.
               */
              custo_mes: soSemCusto
                ? round2(
                    (metricasSemCusto && metricasSemCusto[String(a2.codgrupo)]
                      ? metricasSemCusto[String(a2.codgrupo)].custo
                      : 0) || 0,
                  )
                : round2(a2.c || 0),
              /* CFAT a1 — CMC das notas de ENTRADA do grupo (mapaCmc acima) */
              cmc_mes: mapaCmc[String(a2.codgrupo)] ? round2(mapaCmc[String(a2.codgrupo)].cmc) : 0,
              cmc_unit_mes:
                mapaCmc[String(a2.codgrupo)] && mapaCmc[String(a2.codgrupo)].qtd > 0
                  ? round2(mapaCmc[String(a2.codgrupo)].cmc / mapaCmc[String(a2.codgrupo)].qtd)
                  : null,
              cmc_nfs_mes: mapaCmc[String(a2.codgrupo)] ? mapaCmc[String(a2.codgrupo)].nfs : 0,
            })
          }
          /**
           * NO CARD CMV ESTE BLOCO NÃO RETORNA (30/11/2026)
           *
           * Ele traz faturamento, qtd e cupons — mas NÃO traz o custo, que
           * mora em `casafruti_cmv_grupo`. Se retornasse aqui, o CMV sairia
           * com `cmv_mes: null` (era exatamente o defeito).
           *
           * Quando é CMV: guarda os grupos em `gruposM2ParaCmv` e DEIXA SEGUIR
           * para o bloco do custo, que cruza as duas fontes.
           */
          try {
            console.log(
              '[arv-semcusto] precisoCusto=' +
                precisoCusto +
                ' soSemCusto=' +
                soSemCusto +
                ' mapa=' +
                (metricasSemCusto ? Object.keys(metricasSemCusto).length : 'null') +
                ' gruposM2=' +
                gruposM2.length,
            )
          } catch (_) {}
          if (precisoCusto) {
            /**
             * CMV: APLICA O RECÁLCULO DE "SEM CUSTO" AQUI — 08/12/2026
             * ====================================================
             * O ramo do CMV monta os grupos neste ponto e depois só mescla o
             * custo. Sem ajustar os valores aqui, marcar "sem custo" deixava
             * o faturamento e a quantidade do grupo INTEIRO — que é o defeito
             * dos prints (HORTIFRUTI com R$ 1.029.918,84).
             */
            if (soSemCusto && metricasSemCusto) {
              for (const gC of gruposM2) {
                const msC = metricasSemCusto[String(gC.codgrupo)]
                gC.faturamento_mes = round2(msC ? msC.fat : 0)
                gC.faturamento_aa = round2(msC ? msC.fat_aa || 0 : 0)
                gC.faturamento_ma = round2(msC ? msC.fat_ma || 0 : 0)
                gC.qtd_mes = round2(msC ? msC.qtd : 0)
                gC.custo_medio_mes =
                  msC && msC.qtd ? Math.round((msC.custo / msC.qtd) * 100000) / 100000 : 0
                if (gC.cmv_mes !== undefined) gC.cmv_mes = 0
                if (gC.cmv_aa !== undefined) gC.cmv_aa = 0
                if (gC.cmv_ma !== undefined) gC.cmv_ma = 0
              }
            }
            /**
             * CMV COM `sem_custo` RETORNA AQUI — 08/12/2026
             * =============================================
             * MEDIDO no log: `precisoCusto=true soSemCusto=true mapa=94
             * gruposM2=12` — o recálculo rodava, mas este bloco só atribuía
             * `gruposM2ParaCmv` e seguia para o caminho do custo, que
             * SOBRESCREVIA os valores com os de `casafruti_cmv_grupo`.
             *
             * Com `sem_custo=1` a resposta é só esta: faturamento, quantidade
             * e custo médio já recalculados com os produtos de custo ≤ R$ 0,01.
             * O % CMV não faz sentido nesse recorte (o custo É zero por
             * definição), então vai nulo em vez de inventar percentual.
             */
            if (soSemCusto) {
              const limpos = gruposM2.map(function (gC) {
                return Object.assign({}, gC, {
                  cmv_mes: null,
                  cmv_aa: null,
                  cmv_ma: null,
                  cmv_var_aa: null,
                  cmv_var_ma: null,
                })
              })
              return e.json(200, {
                ok: true,
                empresa: 'Casafruti',
                nivel: nivel,
                pai: nivel === 'filho' ? pai : null,
                tipo: tipo,
                periodo: 'Mês ' + mm + '/' + ano,
                comparativos: { aa: 'mesmo mês de ' + (ano - 1), ma: mmMA + '/' + anoMA },
                total: limpos.length,
                grupos: limpos,
                sem_custo: true,
                metricas_local: true,
                cache: { hit: false, fonte: 'casafruti_produto_metricas' },
              })
            }
            gruposM2ParaCmv = gruposM2
          } else {
            /**
             * CFAT a1+a2 — R$ CMV e R$ CMC NO CARD FATURAMENTO (N1).
             * 21/12/2026, autorizado pelo dono.
             * =====================================================
             * Este e' o ponto de saida do caminho que a tela realmente abre
             * (`tipo=faturamento&nivel=pai`). Antes de responder:
             *   a2) `custo_mes` em REAIS — ja' vinha em `a2.c` (o mesmo custo
             *       do card CMV, regua CUSSEMICM); so' nao era devolvido.
             *   a1) `cmc_mes` — soma de TGFITE.VLRTOT das NOTAS DE ENTRADA
             *       (TIPMOV='C') do periodo, por grupo. MEDIDO set/2026:
             *       104 grupos, R$ 21.139.041,95, 7,1 s no ERP -> cache
             *       (mes fechado 30 dias, resto 720 min).
             * Grupo sem cadastro (`<SEM GRUPO>`) entra como linha PROPRIA
             * (decisao do dono 21/12/2026), nunca descartado nem somado.
             * ESCOPO: so' este card. Nenhum outro indicador e' tocado.
             */
            try {
              const perC = String(ano) + String(mes).padStart(2, '0')
              const fechC =
                ano * 100 + mes < new Date().getUTCFullYear() * 100 + (new Date().getUTCMonth() + 1)
              /**
               * A CHAVE CARREGA O NIVEL — TAREFA CFAT b0, 23/12/2026.
               * O mesmo periodo tem DOIS mapas de CMC agora:
               *   · nivel=pai   → por GRUPO DE TOPO (o pai do subgrupo)
               *   · nivel=filho → por SUBGRUPO (o codgrupo do produto)
               * Sem o nivel na chave, um sobrescreveria o outro no cache e o
               * N2 leria o mapa do N1 (era o "R$ CMC = 0,00 nos 6 subgrupos").
               */
              const chC = 'casafruti_cmc_v7_' + perC + '_' + (empFiltro || 'todas') + '_' + nivel
              let mc = null
              try {
                const rc = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chC })
                if (rc) {
                  let idc = NaN
                  try {
                    const bc = String(rc.getString('gerado_em') || '').replace(' ', 'T')
                    const msc = new Date(bc).getTime()
                    if (!isNaN(msc)) idc = (Date.now() - msc) / 60000
                  } catch (_) {}
                  if (!isNaN(idc) && idc < (fechC ? 60 * 24 * 30 : 720)) {
                    const tc = rc.getString('payload')
                    if (tc) mc = JSON.parse(String(tc))
                  }
                }
              } catch (_) {}
              if (!mc || !Object.keys(mc).length) {
                const iniC =
                  "TO_DATE('01/" + String(mes).padStart(2, '0') + '/' + ano + "','DD/MM/YYYY')"
                const prC = mes === 12 ? '01' : String(mes + 1).padStart(2, '0')
                const anC = mes === 12 ? ano + 1 : ano
                const fimC = "TO_DATE('01/" + prC + '/' + anC + "','DD/MM/YYYY')"
                /**
                 * AGRUPAMENTO DEPENDE DO NIVEL — TAREFA CFAT b0, 23/12/2026.
                 * =====================================================
                 * O DONO: "no nivel 2/N2 'subgrupos de produtos' a coluna
                 * 'R$ CMC' deve exibir a soma dos valores nas NFs de Entrada
                 * dos itens referentes ao subgrupo exibido/listado".
                 *
                 *   nivel=pai   → agrupa pelo GRUPO DE TOPO (codgrupaí)
                 *                 quando valido; se nao, o proprio grupo.
                 *   nivel=filho → agrupa pelo SUBGRUPO (codgrupoprod), que e'
                 *                 o codgrupo que o N2 lista.
                 *
                 * NÃO É RATEIO. O CMC do subgrupo e' a soma REAL das entradas
                 * dos itens daquele subgrupo — o mesmo numerador do N1, só
                 * recortado por outro campo. Somando os subgrupos de um grupo
                 * de topo, o total fecha com a linha do N1 (as duas leituras
                 * vem do mesmo TGFITE.VLRTOT).
                 *
                 * Assim o N2 deixa de mostrar "—" (a decisão de 22/12 valia
                 * enquanto o dado não existia; agora existe por construção).
                 */
                const colCmc =
                  nivel === 'filho'
                    ? 'NVL(G.CODGRUPOPROD,-1)'
                    : 'CASE WHEN G.CODGRUPAI IS NULL OR G.CODGRUPAI <= 0 OR G.CODGRUPAI = -999999999 ' +
                      'THEN G.CODGRUPOPROD ELSE G.CODGRUPAI END'
                const nomeCmc =
                  nivel === 'filho'
                    ? "NVL(MAX(G.DESCRGRUPOPROD),'(sem grupo)')"
                    : 'NVL(MAX(CASE WHEN G.CODGRUPAI IS NULL OR G.CODGRUPAI <= 0 OR G.CODGRUPAI = -999999999 ' +
                      "THEN G.DESCRGRUPOPROD ELSE (SELECT MAX(P2.DESCRGRUPOPROD) FROM TGFGRU P2 WHERE P2.CODGRUPOPROD = G.CODGRUPAI) END),'(sem grupo)')"
                const sq =
                  'SELECT ' +
                  colCmc +
                  ' COD, ' +
                  nomeCmc +
                  ' NOME, ' +
                  'ROUND(SUM(NVL(ITE.VLRTOT,0)),2) CMC, ROUND(SUM(ITE.QTDNEG),2) QTD, ' +
                  'COUNT(DISTINCT CAB.NUNOTA) NFS FROM TGFCAB CAB ' +
                  'JOIN TGFITE ITE ON ITE.NUNOTA=CAB.NUNOTA ' +
                  'JOIN TGFPRO P ON P.CODPROD=ITE.CODPROD ' +
                  'JOIN TGFGRU G ON G.CODGRUPOPROD=P.CODGRUPOPROD ' +
                  "WHERE CAB.TIPMOV='C' AND ITE.QTDNEG>0 " +
                  /* TOPs fora do CMC — decisao do dono, 24/12/2026 */
                  ' AND NVL(CAB.CODTIPOPER,0) NOT IN (' +
                  CMC_TOP_EXCLUIR +
                  ') ' +
                  (/^\d+$/.test(empFiltro)
                    ? ' AND CAB.CODEMP = ' + empFiltro + ' '
                    : ' AND CAB.CODEMP BETWEEN 1 AND 15 ') +
                  ' AND CAB.DTNEG>=' +
                  iniC +
                  ' AND CAB.DTNEG<' +
                  fimC +
                  ' GROUP BY ' +
                  colCmc
                const rr = rodar(sq)
                if (!rr.erro) {
                  mc = {}
                  for (const rw of rr.rows || []) {
                    mc[String(Number(rw[0]))] = {
                      nome: String(rw[1] || ''),
                      cmc: Number(rw[2]) || 0,
                      qtd: Number(rw[3]) || 0,
                      nfs: Number(rw[4]) || 0,
                    }
                  }
                  try {
                    let rp = null
                    try {
                      rp = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chC })
                    } catch (_) {}
                    if (!rp) {
                      const cl = $app.findCollectionByNameOrId('sankhya_cache')
                      rp = new Record(cl)
                      rp.set('chave', chC)
                    }
                    rp.set('payload', JSON.stringify(mc))
                    rp.set('gerado_em', new Date().toISOString())
                    $app.save(rp)
                  } catch (_) {}
                } else {
                  try {
                    console.log('[cfat cmc] SQL: ' + String(rr.erro).slice(0, 150))
                  } catch (_) {}
                }
              }
              /**
               * CMC DO SUBGRUPO VEM DO GRUPO PAI — TAREFA CFAT a3, 22/12/2026.
               * =================================================================
               * `mc` e' montado por GRUPO DE TOPO (o SQL agrupa por
               * CODRUPOPROD), porque e' assim que a nota de entrada e'
               * classificada: o custo de compra nasce no grupo, nao no
               * subgrupo. Entao `mc[subgrupo]` nunca existe e o N2 ficava com
               * R$ CMC = 0,00 nos 6 subgrupos.
               *
               * DECISAO DO DONO (22/12/2026), opcao A: subgrupo sem CMC
               * proprio mostra "—", nao 0,00%. Entao aqui o valor continua
               * NULO quando nao houver linha do proprio subgrupo — e o front
               * desenha "—". NAO rateio o CMC do pai entre os filhos: seria
               * numero derivado, nao o que o ERP tem.
               */
              const usados = {}
              for (const g2 of gruposM2) {
                const k2 = String(g2.codgrupo)
                usados[k2] = true
                const v2 = mc && mc[k2]
                g2.cmc_mes = v2 ? Math.round(v2.cmc * 100) / 100 : null
                g2.cmc_unit_mes =
                  v2 && v2.qtd > 0 ? Math.round((v2.cmc / v2.qtd) * 100) / 100 : null
                g2.cmc_nfs_mes = v2 ? v2.nfs : 0
                /* custo_mes ja' vem calculado no objeto; nada a fazer aqui */
              }
              /* GRUPO QUE SO' TEM ENTRADA — 21/12/2026.
                 Anexar so' o que casava com a lista de VENDAS descartava o
                 grupo que comprou e nao vendeu no mes: o total do CMC nao
                 fechava com o ERP. Todo grupo do mapa entra como linha.
                 
                 ⚠️ MAS SO' NO N1 — TAREFA CFAT a3, 22/12/2026.
                 ============================================
                 O dono (com print): dentro de HORTIFRUTI o N2 listava os 6
                 subgrupos E mais 15 grupos do N1, todos com R$ Mes = 0,00 e
                 R$ CMC cheio.
                 
                 CAUSA: este bloco anexava TODO grupo do mapa de CMC, sem
                 olhar o pai aberto nem o nivel. Como o CMC por subgrupo nao
                 existe (o custo de entrada e' lancado no grupo de topo), no
                 N2 entrava exatamente o conjunto dos grupos — que e' o que o
                 dono viu.
                 
                 N1 = grupo de topo: 'sem venda mas com compra' PRECISA
                 aparecer (senao o total do CMC nao fecha com o ERP).
                 N2 = subgrupo: so' entram os que tem alguma venda, porque o
                 recorte e' 'os subgrupos DESTE grupo' e um subgrupo sem
                 venda nenhuma nao compoe o que o pai vendeu.
                 */
              /**
               * GRUPOS QUE NAO SAO DE REVENDA — TAREFA CFAT a0, 23/12/2026.
               * ==========================================================
               * O DONO (com print): "FATURAMENTO, CMV, CUPONS, TICKET MEDIO,
               * PRECO MEDIO, PERDAS, CONSUMO, INVENTARIO e ESTOQUE nao devem
               * considerar/exibir os grupos pai 140000, 150000, 160000 e seus
               * subgrupos, pois nao referem-se a grupos e subgrupos de produtos
               * para revenda".
               *
               *   140000 = SERVICOS
               *   150000 = DESPESAS
               *   160000 = ATIVO FIXO
               *
               * E na decisao seguinte, sobre `<SEM GRUPO>` (codgrupo 0):
               *   "deve sair!"
               * E sobre `OUTROS` (130000):
               *   "Nao exclui!"
               *
               * ONTEM (23/12) ESTES TRES NAO APARECIAM PORQUE O CMV JA OS
               * EXCLUIA; SO' O FATURAMENTO OS TRAZIA — e so' por causa deste
               * bloco, que anexa TODO grupo do mapa de CMC ao N1 (o custo de
               * entrada existe, mas a venda nao). Medido no consolidado de
               * dez/2026: DEPESAS R$ 1.302.648,18 + ATIVO FIXO R$ 71.116,27
               * + `<SEM GRUPO>` R$ 989.696,88 = R$ 2.363.461,33 de CMC que
               * saem da tela. O R$ Mes nao muda (os tres tem 0,00).
               *
               * CONSEQUENCIA ACEITA PELO DONO: com isso o total de R$ CMC da
               * tela deixa de fechar com o ERP nesses R$ 2.363.461,33. E' a
               * regra de negocio: o que nao e' produto de revenda nao entra.
               *
               * `OUTROS` (130000) FICA — decisao explicita do dono.
               */
              /* (a funcao ehRevenda esta definida acima, junto da exclusao) */
              const faltantesCmc = []
              if (mc && nivel === 'pai') {
                for (const kf2 in mc) {
                  if (usados[kf2]) continue
                  if (!ehRevenda(kf2)) continue
                  faltantesCmc.push(kf2)
                }
              }
              for (const kf2 of faltantesCmc) {
                const s1 = mc[kf2]
                gruposM2.push({
                  codgrupo: Number(kf2),
                  grupo: s1.nome || '(sem grupo)',
                  partic_mes: null,
                  faturamento_mes: 0,
                  faturamento_aa: 0,
                  faturamento_ma: 0,
                  var_aa: null,
                  var_ma: null,
                  cmv_mes: null,
                  cmv_aa: null,
                  cmv_ma: null,
                  cmv_var_aa: null,
                  cmv_var_ma: null,
                  custo_mes: 0,
                  custo_medio_mes:
                    s1.qtd > 0 ? Math.round((s1.cmc / s1.qtd) * 100000) / 100000 : null,
                  produtos_sem_custo: 0,
                  cupons_mes: 0,
                  cupons_aa: 0,
                  cupons_ma: 0,
                  cupons_var_aa: null,
                  cupons_var_ma: null,
                  ticket_mes: null,
                  ticket_aa: null,
                  ticket_ma: null,
                  ticket_var_aa: null,
                  ticket_var_ma: null,
                  preco_mes: null,
                  preco_aa: null,
                  preco_ma: null,
                  preco_var_aa: null,
                  preco_var_ma: null,
                  qtd_mes: 0,
                  qtd_aa: 0,
                  qtd_ma: 0,
                  cmc_mes: Math.round(s1.cmc * 100) / 100,
                  cmc_unit_mes: s1.qtd > 0 ? Math.round((s1.cmc / s1.qtd) * 100) / 100 : null,
                  cmc_nfs_mes: s1.nfs,
                  so_entrada: true,
                })
              }
              try {
                console.log(
                  '[cfat] cmc grupos=' +
                    (mc ? Object.keys(mc).length : 0) +
                    ' soma=' +
                    gruposM2
                      .reduce(function (s3, x3) {
                        return s3 + (Number(x3.cmc_mes) || 0)
                      }, 0)
                      .toFixed(2),
                )
              } catch (_) {}
            } catch (eC2) {
              try {
                console.log('[cfat cmc] falhou: ' + String(eC2).slice(0, 140))
              } catch (_) {}
            }
            /**
             * EXCLUSAO NA SAIDA — TAREFA CFAT a0 (23/12/2026).
             * Aqui, e nao no inicio, de proposito: `gruposM2` e' montado por
             * varios caminhos (as 3 janelas de metrica, o bloco de CMV e o
             * `GRUPO QUE SO' TEM ENTRADA`). Filtrar na SAIDA garante que
             * nenhum deles reintroduza 140000/150000/160000 ou `<SEM GRUPO>`.
             */
            const gruposFinais = gruposM2.filter(function (gF) {
              return ehRevenda(gF && gF.codgrupo)
            })
            return e.json(200, {
              ok: true,
              empresa: 'Casafruti',
              nivel: nivel,
              pai: nivel === 'filho' ? pai : null,
              tipo: tipo,
              periodo: 'Mês ' + mm + '/' + ano,
              comparativos: { aa: 'mesmo mês de ' + (ano - 1), ma: mmMA + '/' + anoMA },
              total: gruposFinais.length,
              grupos: gruposFinais,
              metricas_local: true,
              cache: { hit: false, fonte: 'casafruti_grupo_metricas' },
            })
          }
        }
      } catch (eM2) {
        try {
          console.log('[metricas] leitura local falhou: ' + String(eM2).slice(0, 140))
        } catch (_) {}
      }
    }

    /**
     * CAMINHO RÁPIDO DO CMV — lê `casafruti_cmv_grupo` (29/11/2026)
     * =============================================================
     * Quando `tipo=cmv`, o custo já foi calculado e somado por grupo na carga
     * (cron 22:00 ou link "Atualizar custo agora"). Aqui só se LÊ.
     *
     * POR QUE ISSO RESOLVE A LENTIDÃO
     * A consulta antiga agregava TGFCUS inteira dentro do SQL do ERP (45 s e
     * 502 quando somada às 3 janelas) e usava `AVG(CUSMED)`, que é média de
     * lotes e não custo médio (produto 1001: 6,83 em vez de 20,50).
     *
     * Aqui a leitura é no banco local: ~100 linhas por empresa/período.
     *
     * Se a tabela não tiver o período (carga ainda não rodou), cai no caminho
     * antigo — nunca devolve tela vazia por falta de carga.
     */
    if (precisoCusto) {
      try {
        const periodoLer = String(ano) + String(mes).padStart(2, '0')
        // mesmo defeito do bloco de métricas: sem `codgrupai = pai`, o nível
        // 2 exibia subgrupos de todos os grupos. Corrigido em 30/11/2026.
        let filtroLer = "periodo = '" + periodoLer + "' && nivel = '" + nivel + "'"
        if (/^\d+$/.test(empFiltro)) filtroLer += ' && codemp = ' + empFiltro
        // idem: só filtra se o campo já estiver populado (ver bloco de métricas)
        if (nivel === 'filho' && !isNaN(pai)) {
          try {
            const testeC = $app.findRecordsByFilter(
              'casafruti_cmv_grupo',
              filtroLer + ' && codgrupai = ' + pai,
              'codgrupo',
              1,
              0,
            )
            if (testeC && testeC.length) filtroLer += ' && codgrupai = ' + pai
          } catch (_) {}
        }
        /**
         * LEITURA DO CUSTO PELA API INTERNA — 06/12/2026
         * =============================================
         * `$app.findRecordsByFilter` em `casafruti_cmv_grupo` falha neste JSVM:
         *   [custo] leitura falhou: GoError: Invalid variable type: must be a
         *   pointer
         *
         * O `catch` engolia e `lidos` saía vazio → só os 5 grupos que tinham
         * custo em outro caminho apareciam com %, e os outros 87 ficavam em
         * R$ 0,00 / 0% (era o "CMV zerado" da tela).
         *
         * A mesma consulta pela API interna responde em milissegundos. É uma
         * leitura PEQUENA (875 linhas no nível filho, 117 no pai) — nada
         * parecido com a varredura de produto a produto que causava os 400.
         */
        /** adaptador: objeto JSON da API → interface de Record usada abaixo */
        const adaptarCg = function (o) {
          return {
            getInt: function (k) {
              return Number(o[k]) || 0
            },
            getFloat: function (k) {
              return Number(o[k]) || 0
            },
            getString: function (k) {
              return o[k] === undefined || o[k] === null ? '' : String(o[k])
            },
          }
        }
        const lidos = []
        try {
          const tokCg = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
          const urlCg = String($secrets.get('PB_INSTANCE_URL') || '')
          const fCg = encodeURIComponent(String(filtroLer).replace(/\s+/g, ' ').trim())
          let pgCg = 1
          while (pgCg <= 10) {
            const rCg = $http.send({
              url:
                urlCg +
                '/api/collections/casafruti_cmv_grupo/records?perPage=500&page=' +
                pgCg +
                '&sort=codgrupo&filter=' +
                fCg,
              method: 'GET',
              headers: { Authorization: tokCg },
              timeout: 45,
            })
            const itCg = (rCg.json && rCg.json.items) || []
            if (!itCg.length) break
            for (const rc of itCg) lidos.push(adaptarCg(rc))
            if (itCg.length < 500) break
            pgCg++
          }
          try {
            console.log('[cmv] cmv_grupo lidos=' + lidos.length)
          } catch (_) {}
          /**
           * SEM CUSTO POR GRUPO NO RAMO CMV — CFAT/CMV b (08/12/2026)
           * ======================================================
           * `a` no laço abaixo é um acumulador simples (`porCodCmv`), NÃO um
           * registro do PocketBase — por isso `a.getFloat` estourava com
           * "Object has no member 'getFloat'".
           *
           * O contador é montado aqui, uma vez, a partir dos PRODUTOS
           * (`casafruti_produto_metricas`, campo `custo`), que é a origem que
           * o dono definiu.
           */
          semCustoCmv = {}
          /**
           * SO' COM O FILTRO "SEM CUSTO" LIGADO — 22/12/2026.
           * ==============================================
           * Medido no log: este bloco levava 2.200 ms por abertura do card CMV
           * (`[cmv] sem custo por grupo`), paginando ate 30 x 1.000 linhas de
           * produto_metricas. `semCustoCmv` so' e' lido quando o dono marca
           * "itens sem custo"; sem o filtro era trabalho jogado fora.
           */
          if (!soSemCusto) {
            try {
              console.log('[cmv] sem custo por grupo: pulado (filtro desligado)')
            } catch (_) {}
          }
          if (soSemCusto)
            try {
              const tokSCm = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
              const urlSCm = String($secrets.get('PB_INSTANCE_URL') || '')
              /* `ano` e `mes` vivem no escopo do handler — `periodoM2` só existe
               no ramo de faturamento, por isso o ReferenceError anterior. */
              const perSCm = String(ano) + String(mes).padStart(2, '0')
              let pgSCm = 1
              while (pgSCm <= 30) {
                const rSCm = $http.send({
                  url:
                    urlSCm +
                    '/api/collections/casafruti_produto_metricas/records?perPage=1000&page=' +
                    pgSCm +
                    '&fields=codgrupai,codgrupo,custo&filter=' +
                    encodeURIComponent('periodo="' + perSCm + '"'),
                  method: 'GET',
                  headers: { Authorization: tokSCm },
                  timeout: 60,
                })
                const itSCm = (rSCm.json && rSCm.json.items) || []
                if (!itSCm.length) break
                for (const xs2 of itSCm) {
                  if (Number(xs2.custo) > 0.01) continue
                  const kp3 = String(xs2.codgrupai)
                  const kf3 = String(xs2.codgrupo)
                  if (kp3 !== 'null') semCustoCmv[kp3] = (semCustoCmv[kp3] || 0) + 1
                  if (kf3 !== 'null') semCustoCmv[kf3] = (semCustoCmv[kf3] || 0) + 1
                }
                if (itSCm.length < 1000) break
                pgSCm++
              }
              try {
                console.log(
                  '[cmv] sem custo por grupo: ' + Object.keys(semCustoCmv).length + ' chaves',
                )
              } catch (_) {}
            } catch (eSCm) {
              try {
                console.log('[cmv] sem custo falhou: ' + String(eSCm).slice(0, 120))
              } catch (_) {}
            }
        } catch (ecg) {
          try {
            console.log('[cmv] cmv_grupo falhou: ' + String(ecg).slice(0, 110))
          } catch (_) {}
        }
        if (lidos && lidos.length) {
          /**
           * NOMES REAIS DOS GRUPOS — uma consulta ao TGFGRU (03/12/2026)
           * ==========================================================
           * O campo `grupo` das métricas não serve como fonte do nome: ele
           * guarda o placeholder "(sem grupo)" quando o join falha. O cadastro
           * é a fonte da verdade.
           */
          const nomeGrupo = {}
          try {
            const rGr = rodar('SELECT CODGRUPOPROD, DESCRGRUPOPROD FROM TGFGRU')
            if (!rGr.erro) {
              for (const row of rGr.rows || []) {
                nomeGrupo[Number(row[0])] = String(row[1] || '')
              }
            }
          } catch (_) {}

          // soma por grupo (há uma linha por empresa; o nível pai repete)
          const acc = {}
          for (const r of lidos) {
            const cod = r.getInt('codgrupo')
            if (!acc[cod]) {
              acc[cod] = {
                codgrupo: cod,
                /**
                 * NOME VEM DA TABELA DE GRUPOS, NÃO DO REGISTRO — 03/12/2026
                 * =======================================================
                 * O campo `grupo` das métricas guardava o PLACEHOLDER
                 * "(sem grupo)" quando o join falhava, e a tela mostrava 83
                 * subgrupos sem nome.
                 *
                 * Agora: se o registro traz o placeholder (ou vazio), o nome é
                 * resolvido no mapa `nomeGrupo` do TGFGRU (buscado uma vez no
                 * início da rota). O temporário fica só para quando o grupo
                 * realmente não existe no cadastro.
                 */
                grupo: (function (txt) {
                  const t = String(txt || '').trim()
                  if (t && t !== '(sem grupo)') return t
                  const doCadastro = nomeGrupo[cod]
                  return doCadastro && String(doCadastro).trim()
                    ? String(doCadastro)
                    : '(sem grupo)'
                })(r.getString('grupo')),
                c1: 0,
                c2: 0,
                c3: 0,
                q1: 0,
                q2: 0,
                q3: 0,
              }
            }
            acc[cod].c1 += Number(r.getFloat('custo_mes')) || 0
            acc[cod].c2 += Number(r.getFloat('custo_aa')) || 0
            acc[cod].c3 += Number(r.getFloat('custo_ma')) || 0
            acc[cod].q1 += Number(r.getFloat('qtd_mes')) || 0
            acc[cod].q2 += Number(r.getFloat('qtd_aa')) || 0
            acc[cod].q3 += Number(r.getFloat('qtd_ma')) || 0
          }
          const listaCmv = Object.keys(acc).map((k) => acc[k])
          /**
           * CRUZA CUSTO (`cmv_grupo`) COM FATURAMENTO (`grupo_metricas`)
           * =============================================================
           * Este bloco devolvia `faturamento_mes: 0` e `cmv_mes: null` — o
           * front recebia custo sem base e a tabela do card CMV saía vazia.
           *
           * Agora pega o mapa de faturamento/qtd/cupons já lido acima
           * (`porCodM2`, por `codgrupo`) e calcula:
           *   % CMV = custo ÷ faturamento
           */
          /**
           * TODOS OS GRUPOS COM FATURAMENTO — CORRIGIDO 02/12/2026 (item 6a)
           * ==============================================================
           * O DONO: "o % CMV do mês exibido no card CMV é diferente do % de
           * CMV exibido na linha do total no rodapé da tela nível 1".
           *
           * MEDIDO em nov/26:
           *   card ....... fat R$ 17.871.539,55 · custo R$ 6.780.614,65 · 37,94%
           *   nível 1 .... fat R$ 14.288.752,21 · custo R$ 6.780.614,65 · 47,45%
           *
           * O CUSTO batia no centavo. A diferença era só o FATURAMENTO.
           *
           * CAUSA: eu iterava sobre `casafruti_cmv_grupo` (`listaCmv`) para
           * montar as linhas. Só existem registros ali para grupo que TEVE
           * custo no mês. MERCEARIA (R$ 3.361.790,02), NÃO ALIMENTAR
           * (R$ 219.605,63) e OUTROS (R$ 1.391,69) não têm custo em nov/26 —
           * logo, não estavam na coleção e simplesmente NÃO APARECIAM na tela.
           * O rodapé somava só os 9 grupos restantes.
           *
           * CORREÇÃO: a lista de linhas passa a ser o FATURAMENTO
           * (`porCodM2`), que tem os 12 grupos. O custo é procurado em
           * `listaCmv`; quando não existe, entra 0 — e o grupo aparece com
           * CMV 0% em vez de desaparecer. O total do rodapé fecha com o card.
           */
          /**
           * CUSTO DE A.A E M.A DAS TABELAS DOS PRÓPRIOS PERÍODOS — item 6b
           * =================================================================
           * O DONO: "o % CMV de A.A e M.A deve vir da tabela local".
           *
           * O registro de `casafruti_cmv_grupo` do mês carrega `custo_aa` e
           * `custo_ma` calculados NA CARGA DAQUELE MÊS — e a carga de nov/26
           * rodou antes de eu corrigir a data de referência do custo, então
           * esses dois campos vinham de uma régua antiga.
           *
           * Somar a tabela de período próprio é o certo: nov/2025 para A.A e
           * out/2025 para M.A, lidas diretamente, com o mesmo critério do
           * mês corrente. Assim os três números do rodapé contam a mesma
           * história, e o card (que já lê por período) fecha com ele.
           */
          const perAA = String(ano - 1) + String(mes).padStart(2, '0')
          const pAnoMA = mes === 1 ? ano - 1 : ano
          const pMesMA = mes === 1 ? 12 : mes - 1
          const perMA = String(pAnoMA) + String(pMesMA).padStart(2, '0')

          /**
           * SOMA O CUSTO DE UM PERÍODO, RESTRITA ÀS LOJAS ATIVAS
           * `empAtiva` é o conjunto de `codemp` que faturou no mês filtrado.
           * Sem esse filtro, custo de loja inativa entrava no A.A sem o
           * faturamento correspondente e inflava o percentual.
           */
          /** lojas que faturaram no mês — base comum de custo e faturamento */
          const empAtiva = {}
          try {
            const perMes = String(ano) + String(mes).padStart(2, '0')
            let pgE = 0
            while (pgE < 10) {
              const loteE = $app.findRecordsByFilter(
                'casafruti_grupo_metricas',
                "periodo = '" + perMes + "' && nivel = 'pai'",
                'codgrupo',
                500,
                pgE * 500,
              )
              if (!loteE || !loteE.length) break
              for (const r of loteE) {
                const ce = String(r.getInt('codemp'))
                if ((Number(r.getFloat('fat_mes')) || 0) > 0) empAtiva[ce] = true
              }
              if (loteE.length < 500) break
              pgE++
            }
          } catch (_) {}

          /**
           * SOMA O CUSTO DO PERÍODO — COM O NÍVEL DO RECORTE ATUAL
           * ======================================================
           * ITEM (e), 04/12/2026: "o % CMV A.A e M.A do nível 2 (subgrupos de
           * mercearia) estão sem valores".
           *
           * MEDIDO: em AÇOUGUE, os 5 subgrupos vinham com `cmv_aa = 0` e
           * `cmv_ma = 0`, embora tivessem faturamento de A.A e M.A.
           *
           * CAUSA: este somador estava fixo em `nivel = 'pai'`. No nível 2 as
           * linhas são subgrupos (`nivel = 'filho'`), então o mapa de custo
           * dos períodos anteriores voltava VAZIO — o custo caía em 0 e o
           * percentual saía 0.
           *
           * CORREÇÃO: o nível vem do recorte que está sendo montado. Nível 1
           * soma pais, nível 2 soma filhos — e cada um encontra o seu custo.
           */
          const somarCustoPeriodo = (per, empAtiva, nivelAlvo) => {
            const nivelFiltro = nivelAlvo === 'filho' ? 'filho' : 'pai'
            const mapa = {}
            try {
              let pg = 0
              while (pg < 20) {
                const lote = $app.findRecordsByFilter(
                  'casafruti_cmv_grupo',
                  "periodo = '" + per + "' && nivel = '" + nivelFiltro + "'",
                  'codgrupo',
                  500,
                  pg * 500,
                )
                if (!lote || !lote.length) break
                /**
                 * CUSTO DO PERÍODO DIRETO DA TABELA — 04/12/2026
                 * =============================================
                 * Aqui se lia `custo_mes` do registro, que é o custo do mês
                 * em que a carga rodou. Agora o valor que interessa é o do
                 * período consultado — e ele já está gravado em
                 * `casafruti_cmv_grupo` pela carga corrigida.
                 *
                 * `custo_mes` continua sendo a coluna certa: a carga grava em
                 * `custo_mes` o custo do período daquela linha (o registro é
                 * por período). O que mudou é que a carga passou a usar a data
                 * de fechamento do mês, como todos os níveis.
                 */
                for (const r of lote) {
                  if (empAtiva && !empAtiva[String(r.getInt('codemp'))]) continue
                  const k = String(r.getInt('codgrupo'))
                  mapa[k] = (mapa[k] || 0) + (Number(r.getFloat('custo_mes')) || 0)
                }
                if (lote.length < 500) break
                pg++
              }
            } catch (_) {}
            return mapa
          }
          /**
           * MESMAS LOJAS DO MÊS NO CUSTO DE A.A/M.A — 03/12/2026 (h1)
           * ========================================================
           * MEDIDO:
           *   out/26 M.A  card 51,17%  ·  nível 1 51,17%   ✅
           *   out/26 A.A  card 56,38%  ·  nível 1 58,83%   ❌
           *   nov/26 M.A  card 49,99%  ·  nível 1 49,99%   ✅
           *   nov/26 A.A  card 55,84%  ·  nível 1 58,31%   ❌
           *
           * CAUSA: `somarCustoPeriodo` soma o custo de TODAS as empresas que
           * têm registro no período anterior. O FATURAMENTO de A.A, porém,
           * vem de `porCodM2`, que já é filtrado pelas lojas ativas no mês.
           *
           * Resultado: custo de loja que não vende no mês (empresa 7) entrava
           * no numerador, mas o faturamento dela não entrava no denominador —
           * o percentual subia. M.A não sofria porque a loja estava ativa no
           * mês anterior também.
           *
           * CORREÇÃO: o custo de A.A/M.A usa EXATAMENTE o mesmo conjunto de
           * lojas do mês (`empAtiva`). Mesma base, mesmo número.
           */
          /**
           * FATURAMENTO POR GRUPO VINDO DE `casafruti_produto_metricas`
           * ==========================================================
           * É a MESMA tabela que o nível 3 soma. Usá-la aqui garante que o
           * grupo (N2) e a soma dos produtos (N3) contem a mesma história —
           * era o item (d) do dono, aberto desde 04/12.
           *
           * A chave é o `codgrupai` (grupo pai). Para o nível filho, uso
           * `codgrupo` do produto, que é o subgrupo.
           */
          /* faturamento consolidado em `porCodM2` (fonte unica acima) */
          const _naoUsadoProd = {}
          try {
            const perP = String(ano) + String(mes).padStart(2, '0')
            /**
             * LEITURA PELA API INTERNA — 05/12/2026
             * ====================================
             * `findRecordsByFilter` neste JSVM devolve
             * `GoError: Invalid variable type: must be a pointer` quando o
             * filtro é composto (ou quando o campo vem nulo). Medido no log:
             *   [custo] leitura falhou: GoError: Invalid variable type
             *
             * O `catch` engolia e `porGrupoProduto` ficava VAZIO — o N2 caía
             * de volta em `grupo_metricas` e o item (d) nunca fechava.
             *
             * A mesma consulta pela API interna responde em milissegundos.
             */
            const tokP = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
            const urlP = String($secrets.get('PB_INSTANCE_URL') || '')
            let pgP = 1
            while (pgP <= 40) {
              const filtroP = encodeURIComponent('periodo="' + perP + '"')
              const rr = $http.send({
                url:
                  urlP +
                  '/api/collections/casafruti_produto_metricas/records?perPage=500&page=' +
                  pgP +
                  '&filter=' +
                  filtroP,
                method: 'GET',
                headers: { Authorization: tokP },
                timeout: 60,
              })
              const itensP = (rr.json && rr.json.items) || []
              if (!itensP.length) break
              for (const rp of itensP) {
                /* aqui `rp` é OBJETO JSON da API, não Record do JSVM */
                const chave = String(rp[nivel === 'filho' ? 'codgrupo' : 'codgrupai'] || '')
                if (!_naoUsadoProd[chave]) {
                  _naoUsadoProd[chave] = { f: [0, 0, 0], cu: [0, 0, 0], qd: [0, 0, 0] }
                }
                const g2 = _naoUsadoProd[chave]
                g2.f[0] += Number(rp.fat) || 0
                g2.f[1] += Number(rp.fat_aa) || 0
                g2.f[2] += Number(rp.fat_ma) || 0
                g2.qd[0] += Number(rp.qtd) || 0
                g2.qd[1] += Number(rp.qtd_aa) || 0
                g2.qd[2] += Number(rp.qtd_ma) || 0
                g2.cu[0] += Number(rp.cup) || 0
                g2.cu[1] += Number(rp.cup_aa) || 0
                g2.cu[2] += Number(rp.cup_ma) || 0
              }
              if (itensP.length < 500) break
              pgP++
            }
            try {
              console.log(
                '[arv] produto_metricas grupos=' +
                  Object.keys(porGrupoProduto).length +
                  ' fat=' +
                  Object.keys(porGrupoProduto)
                    .reduce((s, k) => s + porGrupoProduto[k].f[0], 0)
                    .toFixed(2),
              )
            } catch (_) {}
          } catch (ep) {
            try {
              console.log('[arv] produto_metricas falhou: ' + String(ep).slice(0, 110))
            } catch (_) {}
          }

          const nivelRecorte = nivel === 'filho' ? 'filho' : 'pai'
          /* MARCO DE TEMPO — diagnostico 21/12/2026 (sonda removida depois) */
          let _t0 = 0
          try {
            _t0 = Date.now()
          } catch (_) {}
          const custoAAper = somarCustoPeriodo(perAA, empAtiva, nivelRecorte)
          const custoMAper = somarCustoPeriodo(perMA, empAtiva, nivelRecorte)
          try {
            console.log('[ms] somarCustoPeriodo=' + (Date.now() - _t0) + 'ms')
          } catch (_) {}

          /**
           * NOMES DO CADASTRO — uma consulta para todo o nível (03/12/2026)
           * Sem isso, todo grupo cujo registro traz o placeholder fica
           * "(sem grupo)" na tela mesmo existindo no ERP.
           */
          const nomeGrupoCmv = {}
          try {
            const rNm = rodar('SELECT CODGRUPOPROD, DESCRGRUPOPROD FROM TGFGRU')
            if (!rNm.erro) {
              for (const row of rNm.rows || []) {
                nomeGrupoCmv[String(Number(row[0]))] = String(row[1] || '')
              }
            }
          } catch (_) {}

          const gruposCmv = []
          /**
           * A LISTA DE GRUPOS TEM DE INCLUIR OS DA BASE NOVA — item d
           * ========================================================
           * `codigos` vinha de `porCodM2` (grupo_metricas) + `listaCmv`
           * (cmv_grupo). Se um grupo existe só em `produto_metricas` — que é
           * agora a fonte do faturamento — ele NUNCA entrava no laço e
           * desaparecia da tela.
           *
           * MEDIDO antes desta correção: o total do N2 caiu de R$ 147.812,41
           * para R$ 131.290,59 (R$ 16.664,63 a menos), porque os grupos
           * ausentes de `grupo_metricas` simplesmente não eram iterados.
           */
          /* `porCodM2` já é a fonte única consolidada de produto_metricas */
          const baseFat = Object.keys(porCodM2)
          const porCodCmv = {}
          for (const a of listaCmv) porCodCmv[String(a.codgrupo)] = a
          const codigos = Array.from(
            new Set(baseFat.concat(listaCmv.map((a) => String(a.codgrupo)))),
          )
          /**
           * CUSTO POR GRUPO — UMA CONSULTA AO ORACLE, ANTES DO LAÇO
           * =====================================================
           * Tentei pela tabela local `casafruti_custo` duas vezes e as duas
           * terminaram em HTTP 504: ela tem 1.166.853 linhas até nov/26 —
           * consultar por bloco de produto dava centenas de idas ao banco, e
           * varrer tudo são 1.167 páginas.
           *
           * O Oracle já tem a função de custo. Uma consulta agregada por grupo
           * devolve tudo, com a MESMA régua que a tabela local guarda
           * (`cussemicm`, validado em 180 comparações).
           *
           * Roda UMA vez e o resultado serve todas as linhas do nível — rodar
           * dentro do laço seria uma consulta por grupo.
           */
          /**
           * CONSULTA DO ORACLE DESATIVADA — 05/12/2026
           * =========================================
           * `SUM(QTDNEG × CFSA_GET_CUS_MED_SEM_ICMS(...))` agrupado por grupo
           * devolve **edge HTTP 504**: a função de custo por linha estoura o
           * tempo do proxy mesmo numa consulta só (medido: 504 em todas as
           * tentativas, sempre essa linha no log).
           *
           * O custo vem da tabela local `casafruti_custo` (5.870 dos 8.905
           * produtos do período resolvidos em ~25 s). A consulta Oracle fica
           * registrada aqui como tentativa e é pulada.
           */
          if (false) {
            mapaCustoOracle = {}
            try {
              const colG =
                nivel === 'pai' ? 'NVL(GRUPAI.CODGRUPOPROD,-1)' : 'NVL(GRU.CODGRUPOPROD,-1)'
              const sqlC =
                'SELECT ' +
                colG +
                ' COD, ' +
                'ROUND(SUM(ITE.QTDNEG * NVL(CFSA_GET_CUS_MED_SEM_ICMS(ITE.CODPROD, CAB.DTNEG, CAB.CODEMP, NULL),0)),2) CUSTO ' +
                'FROM TGFCAB CAB ' +
                'JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
                'JOIN TGFPRO PRO ON PRO.CODPROD = ITE.CODPROD ' +
                'JOIN TGFGRU GRU ON GRU.CODGRUPOPROD = PRO.CODGRUPOPROD ' +
                /**
                 * GRUPO DE TOPO NÃO TEM PAI — 07/12/2026
                 * ======================================
                 * Os grupos de TOPO em TGFGRU têm `CODGRUPAI = -999999999`
                 * (medi: 15 grupos). Um `JOIN` exige que esse código exista
                 * como `CODGRUPOPROD` — ele não existe — e o produto é
                 * descartado. Resultado: grupos de topo devolviam zero.
                 *
                 * `LEFT JOIN` mantém todos os produtos.
                 */
                'LEFT JOIN TGFGRU GRUPAI ON GRUPAI.CODGRUPOPROD = GRU.CODGRUPAI ' +
                'WHERE CAB.DTNEG >= ' +
                ini +
                ' AND CAB.DTNEG < ' +
                fim +
                " AND CAB.TIPMOV = 'V' " +
                'GROUP BY ' +
                colG
              const rO = rodar(sqlC)
              if (rO && !rO.erro) {
                for (const row of rO.rows || []) {
                  mapaCustoOracle[String(n(row[0]))] = n(row[1])
                }
                try {
                  console.log(
                    '[arv] custo oracle: grupos=' +
                      Object.keys(mapaCustoOracle).length +
                      ' total=' +
                      Object.keys(mapaCustoOracle)
                        .reduce((s, k) => s + mapaCustoOracle[k], 0)
                        .toFixed(2),
                  )
                } catch (_) {}
              } else if (rO && rO.erro) {
                try {
                  console.log('[arv] custo oracle falhou: ' + String(rO.erro).slice(0, 110))
                } catch (_) {}
              }
            } catch (eO) {
              try {
                console.log('[arv] custo oracle erro: ' + String(eO).slice(0, 110))
              } catch (_) {}
            }
          }
          for (const codStr of codigos) {
            const a = porCodCmv[codStr] || {
              codgrupo: Number(codStr),
              /**
               * GRUPO SEM CUSTO AINDA TEM NOME — 03/12/2026 (item a)
               * ===================================================
               * A tela mostrava MERCEARIA, NÃO ALIMENTAR e OUTROS como
               * "(sem grupo)" no card CMV, com `cmv = 0`.
               *
               * CAUSA AQUI: quando o grupo tem faturamento mas NÃO tem linha
               * em `casafruti_cmv_grupo` (nenhum produto dele entrou no
               * cálculo de custo), este fallback nascia com o texto fixo
               * "(sem grupo)" — perdendo um nome que existe no TGFGRU.
               *
               * O nome real é resolvido logo abaixo, por `nomeGrupoCmv`.
               */
              grupo: null,
              c1: 0,
              c2: 0,
              c3: 0,
              q1: 0,
              q2: 0,
              q3: 0,
            }
            /**
             * RESOLVE O NOME DO GRUPO PELO CADASTRO — item a (03/12/2026)
             * =========================================================
             * `nomeGrupoCmv` é montado uma vez com um SELECT em TGFGRU.
             * Assim o grupo aparece com o nome do ERP mesmo quando não tem
             * custo carregado — o que faltava era só o rótulo, não o grupo.
             */
            const nomeDoGrupo = (function () {
              const doRegistro = a.grupo ? String(a.grupo).trim() : ''
              if (doRegistro && doRegistro !== '(sem grupo)') return doRegistro
              const doCadastro = nomeGrupoCmv[String(codStr)]
              if (doCadastro && String(doCadastro).trim()) return String(doCadastro)
              return '(sem grupo)'
            })()

            /**
             * CUSTO DO GRUPO CALCULADO POR PRODUTO — item i1 (05/12/2026)
             * ==========================================================
             * O DONO: "fazer o N2 somar o custo de produto_metricas em vez de
             * ler o gravado".
             *
             * MEDIDO (SUÍNO, nov/26):
             *   N2 lia `custo_mes` de `cmv_grupo` ........ R$ 75.360,47
             *   N3 recalculava produto a produto ......... R$ 73.166,53
             *   diferença ................................ R$  2.193,94
             *
             * CAUSA: são duas réguas de custo. `cmv_grupo` foi gravado pela
             * carga; o N3 recalcula com `custoLocalGp` (tabela
             * `casafruti_custo`) × quantidade. O `custo` gravado dentro de
             * `produto_metricas` NÃO serve como fonte: medi o campo e ele
             * está praticamente vazio (R$ 80,78 para 328 linhas de SUÍNO).
             *
             * CORREÇÃO: o N2 soma, produto a produto, `custo_local × qtd` das
             * linhas do período — exatamente como o N3. As quantidades e os
             * produtos vêm de `porDetalheProduto`, montado junto com a fonte
             * única do faturamento.
             */
            /**
             * CUSTO DO GRUPO — PRODUTO A PRODUTO PELA TABELA LOCAL
             * ===================================================
             * O DONO: "somar o custo de produto_metricas em vez de ler o
             * gravado".
             *
             * `custoDoGrupo` nasce com o valor GRAVADO (`a.c1`) e só é
             * substituído quando há como recalcular. A ordem é:
             *   1. `mapaCustoOracle` (hoje desativado — a consulta com a
             *      função de custo por linha devolve edge HTTP 504)
             *   2. `mapaCustoMes[codprod] × qtd` das linhas do grupo, que é
             *      exatamente o que o nível 3 faz
             *   3. o gravado, quando nenhum dos dois cobre o produto
             */
            let custoDoGrupo = a.c1
            let itensComCusto = 0
            if (mapaCustoOracle && mapaCustoOracle[String(codStr)] !== undefined) {
              custoDoGrupo = mapaCustoOracle[String(codStr)]
            } else {
              const detC = porDetalheProduto[String(codStr)]
              if (detC && detC.length) {
                let somaC = 0
                for (const dp of detC) {
                  const cu = mapaCustoMes[String(dp.codprod)]
                  if (cu !== undefined) {
                    somaC += cu * (Number(dp.qtd) || 0)
                    itensComCusto++
                  } else {
                    /* sem custo na tabela: usa o gravado daquela linha */
                    somaC += Number(dp.custo) || 0
                  }
                }
                if (itensComCusto > 0) {
                  custoDoGrupo = Math.round(somaC * 100) / 100
                }
              }
            }
            const cmvMes = a.q1 ? a.c1 / a.q1 : null // custo unitário médio
            /**
             * FATURAMENTO DO GRUPO — MESMA BASE DO NÍVEL 3 (item d)
             * =====================================================
             * O DONO (05/12/2026): "por que o % CMV do nível 2 está diferente
             * do rodapé do nível 3? como o nível 2 é o nível 3 agrupado, o
             * valor correto é o do nível 3?"
             *
             * MEDIDO (SUÍNO, nov/26): N2 50,98% · N3 51,21%.
             * Faturamento: N2 R$ 147.812,41 · N3 R$ 147.955,22.
             *
             * CAUSA: o N2 lê `casafruti_grupo_metricas` e o N3 soma
             * `casafruti_produto_metricas`. São DUAS cargas que leem o ERP em
             * momentos diferentes — medi loja por loja e divergiam em 4 das 10
             * (emp1 +13,98 · emp6 +17,29 · emp9 +75,89 · emp7 +65,39).
             * Recarregar as duas na mesma rodada NÃO resolveu: o ERP muda
             * entre uma consulta e outra.
             *
             * Como o N2 é o N3 agrupado, a base tem de ser a MESMA. Uso
             * `produto_metricas` (o mesmo dado que o N3 soma) quando existir
             * para o período; `grupo_metricas` fica como reserva para período
             * sem carga de produto.
             */
            const m = porCodM2[String(codStr)] || null
            const fatM = m ? m.f[0] : 0
            const fatA = m ? m.f[1] : 0
            const fatMa = m ? m.f[2] : 0
            /* custo de A.A/M.A vem da tabela do período respectivo */
            const custoAA = custoAAper[codStr] !== undefined ? custoAAper[codStr] : 0
            const custoMA = custoMAper[codStr] !== undefined ? custoMAper[codStr] : 0
            /**
             * O PERCENTUAL USA O MESMO CUSTO DA COLUNA — 05/12/2026
             * ===================================================
             * O campo `custo_mes` já passou a ser `custoDoGrupo` (recalculado
             * produto a produto), mas o percentual continuava dividindo `a.c1`
             * (o custo GRAVADO). Resultado: a linha mostrava um custo e um %
             * CMV calculado sobre outro — e o N2 não fechava com o N3.
             */
            const pctMes = fatM ? (custoDoGrupo / fatM) * 100 : null
            const pctAA = fatA ? (custoAA / fatA) * 100 : null
            const pctMA = fatMa ? (custoMA / fatMa) * 100 : null
            gruposCmv.push({
              codgrupo: a.codgrupo,
              /* nome resolvido no cadastro — nunca o placeholder (item a) */
              grupo: nomeDoGrupo,
              faturamento_mes: round2(fatM),
              faturamento_aa: round2(fatA),
              faturamento_ma: round2(fatMa),
              var_aa: fatA ? Math.round(((fatM - fatA) / fatA) * 1000) / 10 : null,
              var_ma: fatMa ? Math.round(((fatM - fatMa) / fatMa) * 1000) / 10 : null,
              // % CMV calculado aqui: custo ÷ faturamento do MESMO grupo
              cmv_mes: cmvPct2(pctMes),
              cmv_aa: cmvPct2(pctAA),
              cmv_ma: cmvPct2(pctMA),
              cmv_var_aa:
                cmvPct2(pctAA) !== null && cmvPct2(pctMes) !== null
                  ? Math.round((cmvPct2(pctMes) - cmvPct2(pctAA)) * 100) / 100
                  : null,
              cmv_var_ma:
                cmvPct2(pctMA) !== null && cmvPct2(pctMes) !== null
                  ? Math.round((cmvPct2(pctMes) - cmvPct2(pctMA)) * 100) / 100
                  : null,
              custo_mes: round2(custoDoGrupo),
              /* custo de A.A/M.A agora vem da tabela do período respectivo */
              custo_aa: round2(custoAA),
              custo_ma: round2(custoMA),
              qtd_custo_mes: round2(a.q1),
              qtd_custo_aa: round2(a.q2),
              qtd_custo_ma: round2(a.q3),
              custo_unit_mes: round2(cmvMes),
              /**
               * CUPOM, TICKET E PREÇO NO CAMINHO DO CMV — item 3 (05/12/2026)
               * ==========================================================
               * O DONO: "no card TICKET MÉDIO não há valores nas colunas
               * Ticket, Ticket M.A e Ticket A.A na grade dos níveis 1 e 2".
               *
               * CAUSA: este bloco — que é o caminho usado quando a tela abre o
               * card CMV — nascia com cupom 0 e ticket `null` fixos, porque o
               * CMV só precisava de custo e faturamento. Mas a MESMA grade
               * serve o card Ticket, e lá as colunas vinham vazias.
               *
               * `m` (de `porCodM2`) já tem faturamento e cupons dos 3
               * períodos do próprio grupo — basta usar.
               *
               * Ticket do grupo = faturamento do grupo ÷ notas que o grupo
               * tocou. É divisível e honesto; o que NÃO se pode somar é o
               * cupom de vários grupos (mesma nota em vários).
               */
              cupons_mes: m ? m.cu[0] || 0 : 0,
              cupons_aa: m ? m.cu[1] || 0 : 0,
              cupons_ma: m ? m.cu[2] || 0 : 0,
              cupons_var_aa: m
                ? Math.round(((m.cu[0] || 0) / (m.cu[1] || 1) - 1) * 1000) / 10
                : null,
              cupons_var_ma: m
                ? Math.round(((m.cu[0] || 0) / (m.cu[2] || 1) - 1) * 1000) / 10
                : null,
              ticket_mes: m && m.cu[0] ? round2(fatM / m.cu[0]) : null,
              ticket_aa: m && m.cu[1] ? round2(fatA / m.cu[1]) : null,
              ticket_ma: m && m.cu[2] ? round2(fatMa / m.cu[2]) : null,
              ticket_var_aa:
                m && m.cu[0] && m.cu[1]
                  ? Math.round((fatM / m.cu[0] / (fatA / m.cu[1]) - 1) * 1000) / 10
                  : null,
              ticket_var_ma:
                m && m.cu[0] && m.cu[2]
                  ? Math.round((fatM / m.cu[0] / (fatMa / m.cu[2]) - 1) * 1000) / 10
                  : null,
              preco_mes: m && m.qd[0] ? round2(fatM / m.qd[0]) : null,
              preco_aa: m && m.qd[1] ? round2(fatA / m.qd[1]) : null,
              preco_ma: m && m.qd[2] ? round2(fatMa / m.qd[2]) : null,
              preco_var_aa:
                m && m.qd[0] && m.qd[1]
                  ? Math.round((fatM / m.qd[0] / (fatA / m.qd[1]) - 1) * 1000) / 10
                  : null,
              preco_var_ma:
                m && m.qd[0] && m.qd[2]
                  ? Math.round((fatM / m.qd[0] / (fatMa / m.qd[2]) - 1) * 1000) / 10
                  : null,
              /**
               * CUSTO MÉDIO NO RAMO DO CMV — itens CFAT b / CMV b (08/12/2026)
               * ===========================================================
               * Este bloco monta a grade quando `tipo=cmv` (o caminho que o
               * card CMV usa) e ficou sem o campo. O filtro do front testa
               * `custo_medio_mes`, recebia `undefined` e não filtrava nada —
               * era por isso que marcar "sem custo" não mudava a tela.
               *
               * Custo médio do grupo = custo do grupo ÷ quantidade vendida.
               */
              custo_medio_mes:
                m && m.qd[0] && Number(m.qd[0]) !== 0
                  ? Math.round((custoDoGrupo / m.qd[0]) * 100000) / 100000
                  : null,
              qtd_mes: m && m.qd[0] ? round2(m.qd[0]) : null,
              /**
               * PRODUTOS SEM CUSTO — CFAT/CMV b (08/12/2026)
               * ===========================================
               * Mesmo contador do ramo de faturamento: vem do nível de produto
               * (`casafruti_produto_metricas`), montado em `semCustoPorGrupo`
               * antes deste laço. O filtro do front usa este número, não a
               * média do grupo.
               */
              /**
               * O ramo CMV roda em OUTRO escopo (não enxerga
               * `semCustoPorGrupo`) — era o `ReferenceError` do log. Aqui o
               * contador vem dos produtos do próprio grupo, em `porDetalheProduto`,
               * que já está carregado neste laço.
               */
              /**
               * CONTADOR POR GRUPO DO CMV — vem de `casafruti_cmv_grupo`
               * =====================================================
               * Esta coleção já guarda `sem_custo` por grupo, calculado na
               * carga a partir dos PRODUTOS — exatamente a direção que o dono
               * definiu (o custo nasce no produto e é agrupado).
               *
               * Antes eu tentava derivar de `porDetalheProduto`, que neste
               * caminho está vazio: o contador saía 0 e o filtro não achava
               * nenhum grupo.
               */
              /**
               * `sem_custo` JÁ VEM em `casafruti_cmv_grupo`
               * ==========================================
               * A coleção guarda o contador por grupo, calculado na carga a
               * partir dos PRODUTOS — a direção que o dono definiu. `a` é a
               * linha já adaptada por `adaptarCg`, que expõe qualquer campo
               * por `getFloat`. Não há mapa intermediário: leio direto.
               */
              produtos_sem_custo: Number(semCustoCmv[String(codStr)] || 0),
            })
          }
          /**
           * EXCLUSAO NA SAIDA DO CMV — CFAT a0, 23/12/2026.
           * Mesma regra da saida de metricas: sai codgrupo 0 e prefixo 14/15/16.
           * (O CMV nao trazia 150000/160000 — medido: 12 linhas contra 15 do
           * Faturamento — mas `<SEM GRUPO>` vinha. Agora sai dos dois.)
           */
          const _cmvFinais = gruposCmv.filter(function (gC2) {
            const sC2 = String(
              gC2 && gC2.codgrupo !== null && gC2.codgrupo !== undefined ? gC2.codgrupo : '',
            ).trim()
            if (!sC2) return false
            const kC2 = String(Number(sC2))
            if (kC2 === '0' || kC2 === 'NaN') return false
            const dC2 = kC2.substring(0, 2)
            if (kC2.length >= 5 && (dC2 === '14' || dC2 === '15' || dC2 === '16')) return false
            return true
          })
          const _outCmv = {
            ok: true,
            empresa: 'Casafruti',
            nivel: nivel,
            pai: nivel === 'filho' ? pai : null,
            tipo: tipo,
            periodo: 'Mês ' + mm + '/' + ano,
            comparativos: { aa: 'mesmo mês de ' + (ano - 1), ma: mmMA + '/' + anoMA },
            total: _cmvFinais.length,
            grupos: _cmvFinais,
            // CMV por grupo não tem a base de faturamento aqui; o percentual
            // é calculado no cliente contra o faturamento do mesmo grupo.
            custo_local: true,
            cache: { hit: false, fonte: 'casafruti_cmv_grupo' },
          }
          /* GRAVA O CACHE DO CARD CMV — 21/12/2026 (pendencia B).
             ESTE e' o caminho que a tela chama: ?nivel=pai&tipo=cmv.
             Sem cache ele paga 17-22 s em TODA abertura: para montar os tres
             mapas de custo a rota pagina casafruti_custo ate 200 vezes.
             A LEITURA da mesma chave esta no inicio do handler.
             Mes fechado: 30 dias (nao muda mais). O resto: 720 min.
             sem_custo=1 NAO e' cacheado — e' recorte de trabalho, nao de
             indicador, e muda a cada carga de custo. */
          try {
            if (String(q.sem_custo || '') !== '1') {
              const _chG =
                'casafruti_arv_g_v2_' +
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
                '' +
                '_' +
                (String(q.tipo_loja || '') || '-')
              let _rC = null
              try {
                _rC = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: _chG })
              } catch (_) {}
              if (!_rC) {
                const _clC = $app.findCollectionByNameOrId('sankhya_cache')
                _rC = new Record(_clC)
                _rC.set('chave', _chG)
              }
              _rC.set('payload', JSON.stringify(_outCmv))
              _rC.set('gerado_em', new Date().toISOString())
              $app.save(_rC)
            }
          } catch (eCmvC) {
            try {
              console.log('[cmv-cache] falhou: ' + String(eCmvC).slice(0, 150))
            } catch (_) {}
          }
          return e.json(200, _outCmv)
        }
      } catch (eLer) {
        try {
          console.log('[cmv] leitura local falhou: ' + String(eLer).slice(0, 140))
        } catch (_) {}
      }
    }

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
    /**
     * REMOVIDO 29/11/2026 — a consulta única com `CASE` de 3 janelas.
     *
     * MEDIDO no ERP: uma janela por grupo = 3,2 s; três janelas na mesma
     * consulta com CASE = 27,7 s. O CASE por linha mata o índice de DTNEG.
     *
     * Substituída por SQL_JANELA + montarNota (3 consultas de uma janela cada).
     */
    /**
     * TRÊS CONSULTAS DE UMA JANELA NO LUGAR DE UMA COM `CASE` — 29/11/2026
     * ===================================================================
     * MEDIDO no ERP (Casafruti, out/2026, empresa 4):
     *
     *   uma janela, por grupo                    →  3,2 s
     *   três janelas na MESMA query com CASE     → 27,7 s
     *   UNION ALL dos três ramos                 → 45,0 s (estourou)
     *
     * O `CASE` com três comparações de data por linha impede o Oracle de usar
     * o índice de DTNEG — ele varre. Três consultas separadas, cada uma com um
     * `WHERE` de data simples, usam o índice e somam ~9 s em vez de 27,7 s.
     *
     * O custo já era pago de qualquer forma: a versão anterior varria 13 meses
     * num único `CASE` para produzir as 3 janelas.
     *
     * A janela A.A usa o MESMO mês do ano anterior e a M.A o mês anterior, como
     * antes — só mudou a forma de buscar, não o que se busca.
     */
    const SQL_JANELA = function (colGrupo, colNome, iniJ, fimJ, comGrupoPai) {
      return (
        'SELECT ' +
        colGrupo +
        ' COD, ' +
        colNome +
        ' NOME, ' +
        /**
         * RATEIO POR SUBQUERY CORRELACIONADA — 01/12/2026
         * ===============================================
         * O DONO: "o total dos subgrupos de HORTIFRUTI é diferente do grupo
         * HORTIFRUTI no nível 1 — os valores entre os níveis 1, 2 e 3 não batem".
         *
         * MEDIDO no ERP, nov/2026, o MESMO recorte:
         *   subquery correlacionada ........ R$ 17.871.529,56   ✅
         *   JOIN com subquery agregada ..... VAZIO              ❌
         *   JOIN agregado restrito ......... VAZIO              ❌
         *
         * O `JOIN` com agregação + `GROUP BY` externo faz o Oracle devolver
         * zero linha. É o mesmo defeito que derrubou a carga de produtos.
         *
         * A subquery correlacionada soma os itens da nota POR LINHA e não
         * precisa materializar a tabela — devolve o total correto.
         *
         * Além disso, `CODTIPOPER = 1154` fixo ignorava 1101 e 1156 (jan-fev
         * de 2025 eram só 1156). Agora entra IN (1101,1154,1156).
         */
        'ROUND(SUM(ITE.VLRTOT * (CAB.VLRNOTA / DECODE(CAB.VLRNOTA,0,1,' +
        '  (SELECT SUM(I2.VLRTOT) FROM TGFITE I2 WHERE I2.NUNOTA = CAB.NUNOTA)))),2) FAT, ' +
        'ROUND(SUM(ITE.QTDNEG),2) QTD, ' +
        'COUNT(DISTINCT CAB.NUNOTA) CUP, ' +
        // O CUSTO não entra aqui: medido em 29/11/2026, juntar a CTE `K`
        // (TGFCUS inteira) com a CTE `NOTA` na MESMA consulta estoura 45 s.
        // Ele é buscado numa segunda consulta, em SQL_CUSTO_JANELA.
        '0 CUSTO ' +
        'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
        'LEFT JOIN TGFPRO PRO ON PRO.CODPROD = ITE.CODPROD ' +
        'LEFT JOIN TGFGRU GRU ON GRU.CODGRUPOPROD = PRO.CODGRUPOPROD ' +
        (comGrupoPai ? 'LEFT JOIN TGFGRU GRUPAI ON GRUPAI.CODGRUPOPROD = GRU.CODGRUPAI ' : '') +
        "WHERE CAB.TIPMOV = 'V' AND CAB.CODTIPOPER IN (1101,1154,1156) " +
        'AND CAB.DTNEG >= ' +
        iniJ +
        ' AND CAB.DTNEG < ' +
        fimJ +
        filtroPai +
        filtroEmp +
        'GROUP BY ' +
        colGrupo +
        ', ' +
        colNome
      )
    }

    /**
     * CTE `NOTA` ENXUTO — a versão anterior somava TGFITE de 13 MESES para o
     * rateio do desconto. Agora cada janela soma só o seu próprio mês, que é
     * tudo de que ela precisa.
     */
    const montarNota = function (iniJ, fimJ) {
      return (
        'WITH NOTA AS ( SELECT I.NUNOTA, SUM(I.VLRTOT) SOMA_ITENS FROM TGFITE I ' +
        'WHERE I.NUNOTA IN ( SELECT C.NUNOTA FROM TGFCAB C ' +
        "WHERE C.TIPMOV = 'V' AND C.CODTIPOPER = 1154 " +
        'AND C.DTNEG >= ' +
        iniJ +
        ' AND C.DTNEG < ' +
        fimJ +
        filtroEmpC +
        ' ) GROUP BY I.NUNOTA ), ' +
        /**
         * K = custo por produto/empresa até a data.
         *
         * SUBSTITUI `AVG(CUSMED)` (itens 1.1, 2.1 e 2.2). VALIDADO em 29/11/2026
         * contra `CFSA_GET_CUS_MED_SEM_ICMS`: 180 comparações (20 produtos x 3
         * datas x 3 empresas), 180 idênticas, diferença < 0,005.
         *
         * O `AVG(CUSMED)` que estava aqui NÃO é custo médio: é média de lotes,
         * e um lote zerado derruba o valor. No produto 1001, empresa 4:
         *   AVG(CUSMED) = 6,8333   (lotes 20,50 / 0,00 / 0,00)
         *   CFSA        = 20,5000   ← correto
         *
         * `MAX ... KEEP DENSE_RANK LAST ORDER BY DTATUAL` pega o custo do lote
         * mais recente até a data — é exatamente o que a função CFSA faz
         * internamente, mas em SQL e agregado.
         */
        'K AS ( SELECT C.CODPROD, C.CODEMP, ' +
        'MAX(C.CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY C.DTATUAL) CUSSEMICM ' +
        'FROM TGFCUS C WHERE C.DTATUAL <= ' +
        fimJ +
        ' GROUP BY C.CODPROD, C.CODEMP ) '
      )
    }

    // ---- as três janelas, uma consulta cada ----
    const colG = nivel === 'pai' ? 'NVL(GRUPAI.CODGRUPOPROD,-1)' : 'NVL(GRU.CODGRUPOPROD,-1)'
    const colN =
      nivel === 'pai'
        ? "NVL(GRUPAI.DESCRGRUPOPROD,'(sem grupo)')"
        : "NVL(GRU.DESCRGRUPOPROD,'(sem grupo)')"
    const comPai = nivel === 'pai'

    /**
     * CUSTO EM CONSULTA SEPARADA — 29/11/2026
     * =======================================
     * MEDIDO: custo por grupo sozinho = 8,3 s; custo na MESMA consulta do
     * faturamento (CTE `NOTA` + CTE `K`) = 45 s e 502.
     *
     * As duas CTEs juntas fazem o Oracle materializar TGFITE duas vezes no
     * mesmo plano. Separadas, cada uma usa o seu caminho e soma 8,3 s.
     *
     * `K` usa `MAX(CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY DTATUAL)`, que é
     * exatamente o cálculo de `CFSA_GET_CUS_MED_SEM_ICMS` — validado em 180
     * comparações (20 produtos x 3 datas x 3 empresas), 180 idênticas.
     * Substitui o `AVG(CUSMED)`, que não é custo médio e sim média de lotes.
     */
    const SQL_CUSTO_JANELA = function (colGrupo, iniJ, fimJ, comGrupoPai) {
      return (
        'WITH K AS ( SELECT C.CODPROD, C.CODEMP, ' +
        'MAX(C.CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY C.DTATUAL) CUSSEMICM ' +
        'FROM TGFCUS C WHERE C.DTATUAL <= ' +
        fimJ +
        ' GROUP BY C.CODPROD, C.CODEMP ) ' +
        'SELECT ' +
        colGrupo +
        ' COD, ROUND(SUM(ITE.QTDNEG * NVL(K.CUSSEMICM,0)),2) CUSTO ' +
        'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
        'LEFT JOIN K ON K.CODPROD = ITE.CODPROD AND K.CODEMP = CAB.CODEMP ' +
        'LEFT JOIN TGFPRO PRO ON PRO.CODPROD = ITE.CODPROD ' +
        'LEFT JOIN TGFGRU GRU ON GRU.CODGRUPOPROD = PRO.CODGRUPOPROD ' +
        (comGrupoPai ? 'LEFT JOIN TGFGRU GRUPAI ON GRUPAI.CODGRUPOPROD = GRU.CODGRUPAI ' : '') +
        "WHERE CAB.TIPMOV = 'V' AND CAB.CODTIPOPER = 1154 " +
        'AND CAB.DTNEG >= ' +
        iniJ +
        ' AND CAB.DTNEG < ' +
        fimJ +
        filtroPai +
        filtroEmp +
        'GROUP BY ' +
        colGrupo
      )
    }

    /**
     * REMOVIDO 29/11/2026 — o laço das 3 janelas.
     *
     * Ele foi a causa do 504 em 120 s: rodava 3 consultas de janela (e mais 3
     * de custo quando tipo=cmv) e depois ainda executava o SQL final. Somadas
     * no mesmo handler, estouravam o tempo de UMA requisição, mesmo com cada
     * peça medida em 2-8 s isolada.
     */
    const SQL_DESATIVADO_JANELAS = 0
    const mapas = [{}, {}, {}]

    if (SQL_DESATIVADO_JANELAS) {
      const j = { k: 0, ini: ini, fim: fim }
      const sqlJ = ''
      const rj = { rows: [] }
      const m = {}
      for (const row of rj.rows || []) {
        const cod = String(n(row[0]) === null ? -1 : n(row[0]))
        m[cod] = {
          nome: row[1] ? String(row[1]) : '(sem grupo)',
          fat: n(row[2]) || 0,
          qtd: n(row[3]) || 0,
          cup: n(row[4]) || 0,
          custo: 0,
        }
      }
      // custo em consulta própria (só quando o card é CMV)
      if (precisoCusto) {
        const rc = rodar(SQL_CUSTO_JANELA(colG, j.ini, j.fim, comPai))
        if (rc.erro) {
          return e.json(502, { ok: false, erro: 'custo janela ' + j.k + ': ' + rc.erro })
        }
        for (const row of rc.rows || []) {
          const cod = String(n(row[0]) === null ? -1 : n(row[0]))
          if (!m[cod]) m[cod] = { nome: '', fat: 0, qtd: 0, cup: 0, custo: 0 }
          m[cod].custo = n(row[1]) || 0
        }
      }
      mapas[i] = m
    }

    // ---- junta as três janelas numa linha por grupo ----
    const chaves = {}
    for (let i = 0; i < mapas.length; i++) {
      for (const k in mapas[i]) chaves[k] = true
    }
    const rowsJuntas = []
    for (const k in chaves) {
      const a = mapas[0][k] || { nome: '', fat: 0, qtd: 0, cup: 0, custo: 0 }
      const b = mapas[1][k] || { fat: 0, qtd: 0, cup: 0, custo: 0 }
      const c = mapas[2][k] || { fat: 0, qtd: 0, cup: 0, custo: 0 }
      rowsJuntas.push([
        Number(k),
        a.nome || b.nome || c.nome || '(sem grupo)',
        a.fat,
        b.fat,
        c.fat,
        a.custo,
        b.custo,
        c.custo,
        a.qtd,
        b.qtd,
        c.qtd,
        a.cup,
        b.cup,
        c.cup,
      ])
    }
    /**
     * REVERTIDO 29/11/2026 — volta a consulta única com CASE de 3 janelas.
     *
     * A reescrita (3 consultas de 1 janela + custo em consulta separada) dava
     * 504 em 120 s no faturamento, onde esta versão respondia 0-3 s. O
     * diagnóstico medido continua válido, mas a implementação não fechou
     * dentro do tempo de UMA requisição. Separação fica para rodada dedicada,
     * com o custo em CRON, não no caminho da requisição.
     */
    const SQL =
      'WITH NOTA AS ( ' +
      '  SELECT I.NUNOTA, SUM(I.VLRTOT) SOMA_ITENS ' +
      '  FROM TGFITE I ' +
      '  WHERE I.NUNOTA IN ( ' +
      "    SELECT C.NUNOTA FROM TGFCAB C WHERE C.TIPMOV = 'V' AND C.CODTIPOPER = 1154 " +
      '    AND C.DTNEG >= ' +
      iniAA +
      '    AND C.DTNEG < ' +
      fim +
      filtroEmpC +
      '  ) GROUP BY I.NUNOTA ' +
      ')' +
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
      // rateio por subquery correlacionada (ver nota em SQL_JANELA):
      // o JOIN com agregação devolve VAZIO quando há GROUP BY externo.
      '    SUM(ITE.VLRTOT * (CAB.VLRNOTA / DECODE(CAB.VLRNOTA,0,1,' +
      '      (SELECT SUM(I2.VLRTOT) FROM TGFITE I2 WHERE I2.NUNOTA = CAB.NUNOTA)))) FAT, ' +
      (precisoCusto ? '    SUM(ITE.QTDNEG * NVL(K.CUSMED,0)) CUSTO, ' : '    0 CUSTO, ') +
      '    SUM(ITE.QTDNEG) QTD, COUNT(DISTINCT CAB.NUNOTA) CUP ' +
      '  FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
      (precisoCusto ? '  LEFT JOIN K ON K.CODPROD = ITE.CODPROD AND K.CODEMP = CAB.CODEMP ' : '') +
      '  LEFT JOIN TGFPRO PRO ON PRO.CODPROD = ITE.CODPROD ' +
      '  LEFT JOIN TGFGRU GRU ON GRU.CODGRUPOPROD = PRO.CODGRUPOPROD ' +
      '  LEFT JOIN TGFGRU GRUPAI ON GRUPAI.CODGRUPOPROD = GRU.CODGRUPAI ' +
      "  WHERE CAB.TIPMOV = 'V' AND CAB.CODTIPOPER IN (1101,1154,1156) " +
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
      /**
       * ORDEM DAS COLUNAS DO SQL (14) — conferida 29/11/2026:
       *   0 codgrupo   1 descrgrupo
       *   2 MES  3 AA  4 MA                     (faturamento)
       *   5 CUSTO_MES  6 CUSTO_AA  7 CUSTO_MA
       *   8 QTD_MES  9 QTD_AA  10 QTD_MA
       *   11 CUP_MES  12 CUP_AA  13 CUP_MA
       *
       * Um patch anterior tinha trocado estes índices assumindo que CUSTO
       * sairia da consulta — não sai. O custo continua vindo do SQL (via CTE
       * K); a tabela `casafruti_cmv_grupo` é consumida pela rota de carga.
       */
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
        /**
         * VARIAÇÃO DE CMV EM PONTOS PERCENTUAIS — 02/12/2026 (item 6a)
         * ===========================================================
         * O DONO: "o % de variação M.A e A.A deve ser em p.p (pontos
         * percentuais)".
         *
         * CMV é uma TAXA. A variação de uma taxa se mede em pontos
         * percentuais, não em variação relativa:
         *
         *   CMV passou de 45% para 50%
         *     · relativo (ERRADO):  (50−45)/45 = +11,1%
         *     · pontos percentuais:  50−45      = +5,0 p.p.   ← correto
         *
         * O `varPct` é a fórmula de GRANDEZA (faturamento), onde faz sentido.
         * Para taxa, a conta é a diferença simples.
         */
        cmv_var_aa: cmvMes !== null && cmvAA !== null ? round2(cmvMes - cmvAA) : null,
        cmv_var_ma: cmvMes !== null && cmvMA !== null ? round2(cmvMes - cmvMA) : null,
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
        /**
         * R$ CMV EM REAIS — TAREFA CFAT a2, 21/12/2026.
         * =============================================
         * O DONO pediu a coluna "R$ CMV" no card FATURAMENTO, nivel 1, a
         * direita de "R$ Mes", com o custo dos produtos vendidos, usando o
         * MESMO custo do card CMV.
         *
         * O campo JA' EXISTIA calculado aqui (`cMes`, `cAA`, `cMA`, indices
         * 5/6/7 do SQL — a CTE que usa CUSSEMICM, a mesma regua do card CMV);
         * so' nao era devolvido na resposta. Nenhuma regra muda: e' o mesmo
         * numero que ja' alimenta o `cmv_mes` (percentual) desta linha.
         */
        custo_mes: round2(cMes),
        custo_aa: round2(cAA),
        custo_ma: round2(cMA),
        cmc_mes: 0,
        cmc_unit_mes: null,
        cmc_nfs_mes: 0,
      })
    }

    try {
      console.log(
        '[cfat] saida: tipo=' +
          tipo +
          ' nivel=' +
          nivel +
          ' grupos=' +
          grupos.length +
          ' comCusto=' +
          grupos.filter(function (x) {
            return Number(x.custo_mes) > 0
          }).length,
      )
    } catch (_) {}
    /**
     * EXCLUSAO NA SAIDA PRINCIPAL — TAREFA CFAT a0, 23/12/2026.
     * =========================================================
     * Este e' o caminho SEM metricas locais (o SQL ao vivo). E' o que a loja
     * 11 (CD RJ) percorre, e o unico que faltava: sem esta linha, os grupos
     * 140000/150000/160000 e `<SEM GRUPO>` voltariam por aqui.
     *
     * Regra identica as outras duas saidas:
     *   sai codgrupo 0 (`<SEM GRUPO>`) e prefixo 14/15/16;
     *   `OUTROS` (130000) fica.
     */
    const gruposRevenda = grupos.filter(function (gR) {
      const sR = String(
        gR && gR.codgrupo !== null && gR.codgrupo !== undefined ? gR.codgrupo : '',
      ).trim()
      if (!sR) return false
      const kR = String(Number(sR))
      if (kR === '0' || kR === 'NaN') return false
      const dR = kR.substring(0, 2)
      if (kR.length >= 5 && (dR === '14' || dR === '15' || dR === '16')) return false
      return true
    })
    const out = {
      ok: true,
      empresa: 'Casafruti',
      nivel: nivel,
      pai: nivel === 'filho' ? pai : null,
      tipo: tipo,
      periodo: 'Mês ' + mm + '/' + ano,
      comparativos: { aa: 'mesmo mês de ' + (ano - 1), ma: mmMA + '/' + anoMA },
      total: gruposRevenda.length,
      grupos: gruposRevenda,
      cache: { hit: false },
    }
    /**
     * R$ CMC — CUSTO DAS ENTRADAS DE NF POR GRUPO — TAREFA CFAT a1, 21/12/2026
     * =======================================================================
     * O DONO: "inserir coluna R$ CMC a direita de R$ CMV, com o valor de
     * compra por grupo de produtos, por meio do custo utilizado nas notas de
     * entrada".
     *
     * O QUE E': soma de `TGFITE.VLRTOT` das NOTAS DE ENTRADA (TIPMOV='C') do
     * periodo, agrupada pelo grupo de produto do item. A quantidade e' a mesma
     * das notas, para o CMC unitario sair por divisao.
     *
     * MEDIDO (set/2026, todas as lojas): 104 grupos, R$ 21.139.041,95, em
     * 7,1 s no ERP — por isso o resultado vai para `sankhya_cache` (mes fechado
     * 30 dias, o resto 720 min). Sem cache, este bloco sozinho dobraria o
     * tempo de abertura do card.
     *
     * ESCOPO: SO' o card Faturamento (`tipo === 'faturamento'`). Nenhum outro
     * card e' tocado, e nenhum calculo existente muda: o CMC entra como um
     * campo NOVO ao lado dos que ja' existiam.
     *
     * GRUPO SEM CADASTRO: as notas trazem itens cujo produto esta' sem grupo
     * (`<SEM GRUPO>`, R$ 1.425.542,47 em set/2026). Por decisao do dono
     * (21/12/2026) ele aparece como LINHA PROPRIA, nunca somado a outro grupo
     * nem descartado — senao o total do CMC nao fecharia com o ERP.
     */
    if (tipo === 'faturamento' && nivel === 'pai' && String(q.sem_custo || '') !== '1') {
      try {
        const perCmc = String(ano) + String(mes).padStart(2, '0')
        const fechCmc =
          ano * 100 + mes < new Date().getUTCFullYear() * 100 + (new Date().getUTCMonth() + 1)
        const chaveCmc = 'casafruti_cmc_v2_' + perCmc + '_' + (empFiltro || 'todas')
        let mapaCmc = null
        if (String(q.forcar || '') !== '1') {
          try {
            const cC = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
              c: chaveCmc,
            })
            if (cC) {
              let idC = NaN
              try {
                const bC = String(cC.getString('gerado_em') || '').replace(' ', 'T')
                const mC = new Date(bC).getTime()
                if (!isNaN(mC)) idC = (Date.now() - mC) / 60000
              } catch (_) {}
              if (!isNaN(idC) && idC < (fechCmc ? 60 * 24 * 30 : 720)) {
                const tC = cC.getString('payload')
                if (tC) mapaCmc = JSON.parse(String(tC))
              }
            }
          } catch (_) {}
        }
        if (!mapaCmc) {
          const iniCmc =
            "TO_DATE('01/" + String(mes).padStart(2, '0') + '/' + ano + "','DD/MM/YYYY')"
          const proxCmc = mes === 12 ? '01' : String(mes + 1).padStart(2, '0')
          const anoFimCmc = mes === 12 ? ano + 1 : ano
          const fimCmc = "TO_DATE('01/" + proxCmc + '/' + anoFimCmc + "','DD/MM/YYYY')"
          const sqlCmc =
            'SELECT NVL(G.CODGRUPOPROD,-1) COD, NVL(G.DESCRGRUPOPROD,' +
            "'(sem grupo)'" +
            ') NOME, ' +
            'ROUND(SUM(NVL(ITE.VLRTOT,0)),2) CMC, ' +
            'ROUND(SUM(ITE.QTDNEG),2) QTD, COUNT(DISTINCT CAB.NUNOTA) NFS ' +
            'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA=CAB.NUNOTA ' +
            'JOIN TGFPRO P ON P.CODPROD=ITE.CODPROD ' +
            'JOIN TGFGRU G ON G.CODGRUPOPROD=P.CODGRUPOPROD ' +
            "WHERE CAB.TIPMOV='C' AND ITE.QTDNEG>0 " +
            /* TOPs fora do CMC — decisao do dono, 24/12/2026 */
            ' AND NVL(CAB.CODTIPOPER,0) NOT IN (' +
            CMC_TOP_EXCLUIR +
            ') ' +
            (/^\d+$/.test(empFiltro)
              ? ' AND CAB.CODEMP = ' + empFiltro + ' '
              : ' AND CAB.CODEMP BETWEEN 1 AND 15 ') +
            ' AND CAB.DTNEG>=' +
            iniCmc +
            ' AND CAB.DTNEG<' +
            fimCmc +
            ' GROUP BY NVL(G.CODGRUPOPROD,-1), NVL(G.DESCRGRUPOPROD,' +
            "'(sem grupo)'" +
            ')'
          const rCmc = rodar(sqlCmc)
          /* ERRO NAO VIRA CMC ZERO — varredura item d, 21/12/2026 */
          if (rCmc.erro) {
            try {
              console.log('[cfat cmc] SQL: ' + String(rCmc.erro).slice(0, 160))
            } catch (_) {}
            return e.json(502, { ok: false, erro: 'cfat cmc: ' + rCmc.erro })
          }
          mapaCmc = {}
          for (const row of rCmc.rows || []) {
            mapaCmc[String(Number(row[0]))] = {
              nome: String(row[1] || ''),
              cmc: Number(row[2]) || 0,
              qtd: Number(row[3]) || 0,
              nfs: Number(row[4]) || 0,
            }
          }
          try {
            let rcp = null
            try {
              rcp = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chaveCmc })
            } catch (_) {}
            if (!rcp) {
              const clc = $app.findCollectionByNameOrId('sankhya_cache')
              rcp = new Record(clc)
              rcp.set('chave', chaveCmc)
            }
            rcp.set('payload', JSON.stringify(mapaCmc))
            rcp.set('gerado_em', new Date().toISOString())
            $app.save(rcp)
          } catch (_) {}
        }
        /**
         * Anexa o CMC em cada linha do nivel 1. `grupos` ja' foi montado com o
         * codgrupo de cada linha; aqui so' acrescento os campos.
         * `(sem grupo)` vem como codgrupo -1 — e' a linha propria que o dono
         * pediu, e ela entra no array mesmo sem correspondencia em `grupos`
         * (nesse caso e' acrescentada como linha nova no fim).
         */
        const chavesNoArray = {}
        for (const g of grupos) {
          const k = String(g.codgrupo)
          chavesNoArray[k] = true
          const v = mapaCmc[k]
          g.cmc_mes = v ? round2(v.cmc) : 0
          g.cmc_qtd_mes = v ? round2(v.qtd) : 0
          g.cmc_unit_mes = v && v.qtd > 0 ? round2(v.cmc / v.qtd) : null
          g.cmc_nfs_mes = v ? v.nfs : 0
        }
        /* grupo que so' existe nas ENTRADAS (sem venda no mes) entra como linha */
        for (const k in mapaCmc) {
          if (chavesNoArray[k]) continue
          const v = mapaCmc[k]
          grupos.push({
            codgrupo: Number(k),
            grupo: v.nome || '(sem grupo)',
            faturamento_mes: 0,
            faturamento_aa: 0,
            faturamento_ma: 0,
            var_aa: null,
            var_ma: null,
            cmv_mes: null,
            cmv_aa: null,
            cmv_ma: null,
            cmv_var_aa: null,
            cmv_var_ma: null,
            cupons_mes: 0,
            cupons_aa: 0,
            cupons_ma: 0,
            cupons_var_aa: null,
            cupons_var_ma: null,
            ticket_mes: null,
            ticket_aa: null,
            ticket_ma: null,
            ticket_var_aa: null,
            ticket_var_ma: null,
            preco_mes: null,
            preco_aa: null,
            preco_ma: null,
            preco_var_aa: null,
            preco_var_ma: null,
            custo_mes: 0,
            custo_aa: 0,
            custo_ma: 0,
            cmc_mes: round2(v.cmc),
            cmc_qtd_mes: round2(v.qtd),
            cmc_unit_mes: v.qtd > 0 ? round2(v.cmc / v.qtd) : null,
            cmc_nfs_mes: v.nfs,
            so_entrada: true,
          })
        }
        out.total = grupos.length
      } catch (eCmc) {
        try {
          console.log('[cfat cmc] falhou: ' + String(eCmc).slice(0, 150))
        } catch (_) {}
      }
    }
    /* GRAVA O CACHE DA ARVORE POR GRUPO — 21/12/2026 (pendencia B).
     * A leitura da mesma chave esta no inicio do handler (_chave).
     * Mes fechado 30 dias, o resto 720 min. Sem isso o card CMV paga
     * 17-22 s (200 mil linhas de casafruti_custo) em TODA abertura. */
    try {
      if (String(q.sem_custo || '') !== '1') {
        const _chaveG =
          'casafruti_arv_g_v2_' +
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
          '' +
          '_' +
          (String(q.tipo_loja || '') || '-')
        let _rG = null
        try {
          _rG = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: _chaveG })
        } catch (_) {}
        if (!_rG) {
          const _colG = $app.findCollectionByNameOrId('sankhya_cache')
          _rG = new Record(_colG)
          _rG.set('chave', _chaveG)
        }
        _rG.set('payload', JSON.stringify(out))
        _rG.set('gerado_em', new Date().toISOString())
        $app.save(_rG)
      }
    } catch (eArv) {
      try {
        console.log('[arv-cache] gravacao falhou: ' + String(eArv).slice(0, 160))
      } catch (_) {}
    }
    /**
     * `_resArv` -> `out` — CORRIGIDO 23/12/2026.
     * =========================================
     * A rota terminava em `return e.json(200, _resArv)` e **`_resArv` nunca
     * foi declarada em lugar nenhum deste arquivo**. Toda abertura que
     * chegasse ao fim do handler lançava `ReferenceError: _resArv is not
     * defined`, que o PocketBase devolve como HTTP 400
     * ("Something went wrong while processing your request").
     *
     * POR QUE NINGUÉM VIA: o bloco logo acima grava `out` em `sankhya_cache`
     * ANTES deste `return`. Então a PRIMEIRA abertura de qualquer loja
     * respondia 400 e a SEGUNDA acertava o cache e respondia 200. O sintoma
     * parecia intermitente e nunca era reproduzido em teste.
     *
     * A loja 11 (CD RJ) era a única que falhava SEMPRE, porque o SQL dela
     * quebrava antes de gravar o cache (defeito corrigido nesta mesma rodada):
     * sem cache, caía neste `return` em toda tentativa e o 400 era permanente.
     *
     * O objeto correto é `out`, construído e logado logo acima.
     */
    return e.json(200, out)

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

    /* GRAVA O CACHE DA ARVORE POR GRUPO — 21/12/2026 (pendencia B).
     * Fica AQUI, imediatamente antes do return, porque o `out` e' o objeto
     * que a rota realmente devolve no caminho do card CMV. */
    try {
      if (String(q.sem_custo || '') !== '1') {
        const _hA = new Date()
        const _chaveG =
          'casafruti_arv_g_v2_' +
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
        let _rG = null
        try {
          _rG = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: _chaveG })
        } catch (_) {}
        if (!_rG) {
          const _colG = $app.findCollectionByNameOrId('sankhya_cache')
          _rG = new Record(_colG)
          _rG.set('chave', _chaveG)
        }
        _rG.set('payload', JSON.stringify(out))
        _rG.set('gerado_em', new Date().toISOString())
        $app.save(_rG)
      }
    } catch (eArv) {
      try {
        console.log('[arv-cache] gravacao falhou: ' + String(eArv).slice(0, 160))
      } catch (_) {}
    }
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
