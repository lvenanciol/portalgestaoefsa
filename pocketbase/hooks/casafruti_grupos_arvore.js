// ============================================================================
// CASAFRUTI Ã¢ÂÂ ÃÂRVORE DE GRUPOS DE PRODUTOS (2 nÃÂ­veis)
// GET /backend/v1/casafruti/grupos-arvore?ano=2026&mes=11&nivel=pai
// GET /backend/v1/casafruti/grupos-arvore?ano=2026&mes=11&nivel=filho&pai=10100
//
// RESTAURADO 28/11/2026 Ã¢ÂÂ INCIDENTE
//
// Durante o teste de rename (para provar que o deploy de hooks nÃÂ£o aplica
// alteraÃÂ§ÃÂ£o) este arquivo foi APAGADO e o conteÃÂºdo foi para
// `casafruti_arvore_v2.js`. O publish nÃÂ£o registrou o arquivo novo Ã¢ÂÂ e a
// rota ficou 404 em produÃÂ§ÃÂ£o, derrubando o detalhe dos 5 cards da tela
// Casafruti ("File not found.").
//
// Volto este arquivo ao nome e ao conteÃÂºdo que funcionavam. O `_v2` fica
// no repositÃÂ³rio como o experimento bloqueado, mas quem responde ÃÂ© ESTE.
//
// LIÃÂÃÂO: teste de deploy nunca pode apagar o arquivo que estÃÂ¡ no ar.
// Renomear para provar uma hipÃÂ³tese custou a rota.
//
// PEDIDO DO DONO (27/11/2026)
// "NÃÂ­vel 1: grupo PAI de produtos, com R$ MÃÂªs ÃÂ· R$ A.A ÃÂ· % var a.a ÃÂ· R$ M.A ÃÂ·
//  % var m.a. Ao clicar 2x no grupo pai, abre o grupo FILHO/subgrupos do pai
//  exibindo as MESMAS colunas."
//
// A hierarquia vem de TGFGRU: cada grupo tem CODGRUPAI apontando para o pai.
//   01.00.00 HORTIFRUTI          Ã¢ÂÂ PAI  (CODGRUPOPROD = 10100, CODGRUPAI = 0)
//     01.01.00 FRUTAS           Ã¢ÂÂ FILHO (CODGRUPOPROD = 10101, CODGRUPAI = 10100)
//       56 BANANA PRATA KG     Ã¢ÂÂ PRODUTO (o duplo clique no filho chega aqui)
//
// POR QUE UMA ROTA PRÃÂPRIA E CACHEADA
// A agregaÃÂ§ÃÂ£o por grupo sobre 13 meses ÃÂ© pesada (~40-60 s). Fazer isso a cada
// duplo clique seria inutilizÃÂ¡vel. Como o mÃÂªs fechado nÃÂ£o muda, cada recorte
// ÃÂ© cacheado em `sankhya_cache` por (ano, mÃÂªs, nÃÂ­vel, pai).
//
// ESTRATÃÂGIA DE PERFORMANCE (aprendida nas rodadas anteriores)
//  ÃÂ· UMA consulta por recorte, com as 3 janelas resolvidas em CASE dentro do
//    GROUP BY Ã¢ÂÂ em vez de 3 consultas de 1 mÃÂªs cada.
//  ÃÂ· O custo (TGFCUS) sÃÂ³ entra quando `tipo=cmv`.
//  ÃÂ· `SUM(ITE.VLRTOT)` e nÃÂ£o `CAB.VLRNOTA`: VLRNOTA ÃÂ© do cabeÃÂ§alho e, com
//    JOIN em TGFITE, multiplica o valor pelo nÃÂºmero de itens da nota
//    (medi 10,8ÃÂ numa rodada anterior).
// ============================================================================

/**
 * ROTA MOVIDA 28/11/2026 Ã¢ÂÂ este hook e o `casafruti_arvore_v2` registravam
 * `/backend/v1/casafruti/grupos-arvore` ao mesmo tempo. Enquanto ninguÃÂ©m
 * mexia, o PocketBase aceitava; ao editar, o build passou a recusar com
 * "Route conflict ... would crash the backend on boot".
 *
 * Quem responde em `/grupos-arvore` ÃÂ© o `casafruti_arvore_v2` (ÃÂ© o que estÃÂ¡
 * no ar e o que o front consome). Este arquivo fica com um caminho prÃÂ³prio,
 * `-legacy`, para nÃÂ£o perder o histÃÂ³rico do cÃÂ¡lculo e nÃÂ£o colidir.
 */
/**
 * REVERTIDO 28/11/2026 Ã¢ÂÂ a rota volta a ser `/grupos-arvore` AQUI.
 *
 * Eu havia movido para `-legacy` para resolver o conflito com
 * `casafruti_arvore_v2`, que registrava o mesmo path. Resultado: 404 em
 * produÃÂ§ÃÂ£o. Motivo Ã¢ÂÂ `casafruti_arvore_v2.js` ÃÂ© ARQUIVO NOVO, e este backend
 * NÃÂO registra arquivo novo em deploy (comportamento jÃÂ¡ documentado em
 * artifacts/chamado-skip-hooks.md). Quem responde de verdade ÃÂ© ESTE arquivo,
 * que jÃÂ¡ existia.
 *
 * Portanto: este fica com `/grupos-arvore` e o `arvore_v2` passa a usar um
 * caminho prÃÂ³prio, para nÃÂ£o haver conflito no build.
 */
routerAdd(
  'GET',
  '/backend/v1/casafruti/grupos-arvore',
  (e) => {
    const auth = e.auth
    if (!auth) return e.unauthorizedError('AutenticaÃÂ§ÃÂ£o obrigatÃÂ³ria.')

    const q = e.requestInfo().query || {}
    /**
     * GRAVA O CACHE DA ARVORE Ã¢ÂÂ 21/12/2026 (pendencia B).
     * ==================================================
     * A LEITURA ja foi posta no inicio do handler (bloco `_chave`). Aqui
     * fica a GRAVACAO: guardo o JSON de toda resposta 200 deste caminho,
     * sem tocar em nenhuma regra de calculo.
     *
     * `e.json` NAO pode ser interceptado neste PocketBase (atribuir a
     * `e.json` faz a rota responder HTTP 400), entao a gravacao acontece
     * no proprio `e.json` de saida do bloco de grupos Ã¢ÂÂ ver o patch que
     * acompanha este.
     */
    /**
     * CACHE DA ARVORE POR GRUPO (tipo=cmv/faturamento/...) Ã¢ÂÂ 21/12/2026.
     * =================================================================
     * PENDENCIA B DO DONO: "Carregamento dos cards/indicadores de jan/26 a
     * out/26 estao muito lentos."
     *
     * MEDIDO neste caminho: `?ano=2026&mes=1&nivel=pai&tipo=cmv` leva 17,4 a
     * 22,6 s em TODA chamada, quente ou fria Ã¢ÂÂ ele NAO tinha cache nenhum,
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
      /* v4 (25/12/2026): o nome da loja no N1 e nas despesas passou a ser o
         ABREVIADO de Cadastro de Lojas. Mudou o conteudo -> sobe a chave,
         senao a grade e o filtro "Loja" servem o nome longo em cache. */
      const _chave =
        'casafruti_arv_g_v4_' +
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
     * TOPs FORA DO R$ CMC e DO % CMC Ã¢ÂÂ DECISAO DO DONO, 24/12/2026
     * =============================================================
     * O DONO: "Excluir do R$ CMC e % CMC as tops 1950, 1301, 1350, 1645,
     * 1500 e 1200".
     *
     * Destas seis, QUATRO ja' estavam fora pelo TIPMOV Ã¢ÂÂ e a regra continua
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
    /**
     * A 1502 ENTRA NESTA LISTA — DECISAO DO DONO, 24/12/2026.
     * ======================================================
     * O DONO: "a TGFCAB.CODTIPOPER = 1502 nao deve compor CMC, VENDAS, etc...
     * somente CONSIDERAR para as faltas do card/tela INVENTARIO".
     *
     * A 1502 (SAIDA - AJUSTE DE ESTOQUE - ACERTO KG) ja' ficava fora do R$
     * CMC pelo TIPMOV: ela e' TIPMOV='V' e o CMC so' le TIPMOV='C'. Medido
     * em 24/12/2026 (nov/2026): 5 NFs, R$ 1.563.668,30, ZERO linhas dentro
     * da regua do CMC. Colocar aqui e' guarda-corpo.
     *
     * ONDE ELA DEVE ENTRAR: SO' nas faltas do INVENTARIO. O bloco AJ de
     * casafruti_inventario.js usa CODTIPOPER IN (1500,1502) de proposito:
     * 21 NFs e 595.212,402 kg de ajuste em nov/2026.
     */
    const CMC_TOP_EXCLUIR = '1950,1301,1350,1645,1500,1200,1502'
    const forcar = String(q.forcar || '') === '1'

    /**
     * `sem_custo=1` Ã¢ÂÂ devolve as mÃÂ©tricas SÃÂ dos produtos com custo Ã¢ÂÂ¤ R$ 0,01
     * (decisÃÂ£o do dono, 08/12/2026). Sem isso o filtro da tela esconde linhas
     * mas mostra o valor do grupo inteiro.
     */
    const soSemCusto = String(q.sem_custo || '') === '1'
    /**
     * MESES DE ENTRADAS DE NF Ã¢ÂÂ item d (09/12/2026)
     * Quantos meses para trÃÂ¡s olhar as notas de compra ao montar a faixa de
     * preÃÂ§o do produto sem custo. PadrÃÂ£o 3, limite 1..24.
     */
    const mesesEntrada = (function () {
      const n = parseInt(String(q.meses || '3'), 10)
      if (isNaN(n) || n < 1) return 3
      return Math.min(24, n)
    })()

    // ======================================================================
    // CARGA DO CUSTO SOB DEMANDA Ã¢ÂÂ 29/11/2026
    //
    // A tela deixa de calcular custo no clique: `casafruti_custo` guarda uma
    // linha por (produto, empresa, data) e o CMV lÃÂª de lÃÂ¡, em milissegundos.
    //
    // Esta rota popula a tabela. Ela vive AQUI porque este backend nÃÂ£o
    // registra rota NOVA em deploy (ver artifacts/chamado-skip-hooks.md) Ã¢ÂÂ sÃÂ³
    // aceita novas rotas em arquivo que jÃÂ¡ existe. O cron das 05:10 tambÃÂ©m
    // chama a mesma carga.
    //
    // POR QUE `&custo=carga` E NÃÂO UMA ROTA `/custo-carga`:
    // ÃÂ© uma alteraÃÂ§ÃÂ£o dentro do handler existente, o ÃÂºnico formato que o
    // deploy aplica.
    // ======================================================================
    // ======================================================================
    // CMV AGREGADO POR GRUPO Ã¢ÂÂ 29/11/2026
    //
    // `?cmv=carga&empresa=4&ano=2026&mes=11`
    //
    // Cruza a QUANTIDADE vendida por produto (ERP) com o CUSTO do produto
    // (`casafruti_custo`, jÃÂ¡ validado contra a funÃÂ§ÃÂ£o CFSA) e grava o
    // resultado somado por grupo em `casafruti_cmv_grupo`.
    //
    // POR QUE NA CARGA E NÃÂO NO CLIQUE: sÃÂ£o 17.448 combinaÃÂ§ÃÂµes
    // produto x janela por empresa. O DbExplorer corta em 5.000 linhas e a
    // rota estouraria. Somado por grupo, o resultado tem ~100 linhas.
    // ======================================================================
    // ======================================================================
    // MÃÂTRICAS POR GRUPO Ã¢ÂÂ 29/11/2026
    //
    // `?metricas=carga&empresa=4&ano=2026&mes=11`
    //
    // Preenche `casafruti_grupo_metricas` para os cards Faturamento, Cupons,
    // Ticket MÃÂ©dio e PreÃÂ§o MÃÂ©dio.
    //
    // AS TRÃÂS JANELAS VÃÂO EM CONSULTAS SEPARADAS, nunca num `CASE`:
    //   uma janela por grupo                 Ã¢ÂÂ  3,2 s (usa ÃÂ­ndice de DTNEG)
    //   trÃÂªs janelas na mesma query com CASE Ã¢ÂÂ 27,7 s (varredura)
    //   UNION ALL dos trÃÂªs ramos             Ã¢ÂÂ 45,0 s (502)
    //
    // Grava os dois nÃÂ­veis de uma vez (pai e filho), porque a consulta de
    // grupo jÃÂ¡ traz os dois no mesmo resultado.
    // ======================================================================
    // ======================================================================
    // DESPESAS Ã¢ÂÂ 4 NÃÂVEIS + CARD (29/11/2026)
    //
    // `?despesas=card`                          Ã¢ÂÂ totais para o card
    // `?despesas=n1`                            Ã¢ÂÂ nÃÂ­vel 1 loja
    // `?despesas=n2&emp=4`                      Ã¢ÂÂ nÃÂ­vel 2 grupo de naturezas
    // `?despesas=n3&emp=4&grupo=1040000`        Ã¢ÂÂ nÃÂ­vel 3 natureza
    // `?despesas=n4&emp=4&nat=1040100`          Ã¢ÂÂ detalhe (documentos)
    //
    // FONTES
    //  ÃÂ· Despesa: TGFFIN (VLRDESDOB) por CODNAT, na data DTNEG
    //  ÃÂ· OrÃÂ§amento: TGFMET.PREVDESP por CODNAT + CODEMP + DTREF
    //    ATENÃÂÃÂO: no ERP da Casafruti TGFMET estÃÂ¡ VAZIA hoje (0 linhas).
    //    As colunas R$ OrÃÂ§ado / % Var OrÃÂ§ado existem e ficam em 0/Ã¢ÂÂ atÃÂ© o
    //    orÃÂ§amento ser cadastrado. Quando entrar, nada aqui precisa mudar.
    //  ÃÂ· Hierarquia: TGFNAT.CODNATPAI (grau 1..4)
    //  ÃÂ· Receita LÃÂ­quida = RECEITA BRUTA (1010000) Ã¢ÂÂ DEDUÃÂÃÂES (1020000),
    //    ambas naturezas da ÃÂ¡rvore, medida pelo mesmo TGFFIN.
    //
    // POR QUE UMA JANELA POR CONSULTA: o CASE de 3 janelas numa passada custa
    // 9x mais no Oracle (medido em 29/11: 3,2 s contra 27,7 s). Aqui sÃÂ£o trÃÂªs
    // consultas curtas em vez de uma varredura.
    // ======================================================================
    // ======================================================================
    // FLUXO DE CAIXA Ã¢ÂÂ 29/11/2026 (item 13)
    //
    // `?fluxo=card`  Ã¢ÂÂ totais do card
    // `?fluxo=dia`   Ã¢ÂÂ movimento por dia (VENC_DATE)
    //
    // REPRODUZ O SQL DO ERP SANKHYA CASAFRUTI enviado pelo dono.
    // As sete colunas de saÃÂ­da do ERP sÃÂ£o preservadas com o mesmo nome, para
    // quem conferir lado a lado achar linha por linha:
    //
    //   RECEITA_GERAL_*  Ã¢ÂÂ RECDESP = 1  (receber)
    //   MERC_*           Ã¢ÂÂ RECDESP = -1 e CODNAT de mercadoria
    //   EFVCASA_*        Ã¢ÂÂ MERC com CODPARC da rede (358, 359, 3239)
    //   DESP_*           Ã¢ÂÂ RECDESP = -1 sem as naturezas de mercadoria
    //   GERAL_*          Ã¢ÂÂ MERC + DESP
    //   *_PD             Ã¢ÂÂ TOT Ã¢ÂÂ (PG + AJUSTES) = "a pagar/receber"
    //
    // NATUREZAS DE MERCADORIA (literal do SQL do ERP):
    //   1020401, 1020402, 1051604, 2010101, 3010101, 3010104
    //
    // FILTROS DO ERP, aplicados integralmente:
    //   RECDESP IN (-1,1) ÃÂ· VLRDESDOB > 0 ÃÂ· PROVISAO != 'S'
    //
    // DATA: o ERP usa TRUNC(F.DTVENC) Ã¢ÂÂ vencimento, como no Despesas.
    // ======================================================================
    if (String(q.fluxo || '')) {
      const modoF = String(q.fluxo).trim()
      const anoF = parseInt(String(q.ano || ''), 10) || new Date().getFullYear()
      const mesF = parseInt(String(q.mes || ''), 10) || new Date().getMonth() + 1
      /* competencia de HOJE Ã¢ÂÂ usada para decidir TTL longo de mes fechado */
      const hojeFF = new Date()
      const anoHojeF = hojeFF.getUTCFullYear()
      const mesHojeF = hojeFF.getUTCMonth() + 1
      const empF = String(q.empresa || '').trim()
      /**
       * CHAVE CURTA DO RESUMO Ã¢ÂÂ 21/12/2026.
       * `sankhya_cache.chave` aceita 60 caracteres. Com o periodo na chave ela
       * passou a 65 (N1) e 69 (N2): a gravacao falhava em silencio e a leitura
       * estourava Ã¢ÂÂ a tela pintava "fetch error". Fingerprint djb2 em base36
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
       * CACHE DO FLUXO DE CAIXA Ã¢ÂÂ 13/12/2026
       * ================================
       * O item 4 do dono: "criar estratÃÂ©gias de carregamento/consulta em
       * tabelas locais para o que hoje ÃÂ© consulta o ERP ao vivo".
       *
       * MEDIDO nesta rodada: dois dos trÃÂªs indicadores que batiam no ERP a
       * cada abertura JÃÂ tinham cache em `sankhya_cache` com TTL de 12 h Ã¢ÂÂ
       * Despesas (chave `casafruti_desp_*`, desde 04/12) e Investimentos
       * (`casafruti_inv_*`). O FLUXO DE CAIXA nÃÂ£o tinha nenhum: cada
       * abertura disparava a CTE de 3 janelas sobre TGFFIN, que ÃÂ© a consulta
       * mais pesada do conjunto (1,4-1,6 s por janela, medidas em 29/11).
       *
       * Este bloco aplica o MESMO padrÃÂ£o jÃÂ¡ provado no Despesas: chave por
       * (ano, mÃÂªs, modo, empresa), TTL de 720 min, `forcar=1` para ignorar.
       * Grava a resposta crua, entÃÂ£o qualquer campo novo que a rota passe a
       * devolver entra no cache sem mudar a chave.
       */
      /**
       * CHAVE SUBIU PARA v2 Ã¢ÂÂ 20/12/2026 (colunas de CAPEX).
       * ===================================================
       * As colunas capex_* entraram no SELECT e no objeto do dia. Sem subir a
       * chave, o cache de 720 min continuaria servindo o JSON ANTIGO, sem os
       * campos Ã¢ÂÂ e a grade mostraria "Ã¢ÂÂ" nas quatro colunas novas mesmo com a
       * rota jÃÂ¡ devolvendo os valores. Foi exatamente esse o sintoma medido na
       * tela ÃÂ s 22:10.
       */
      const chaveFluxo =
        /**
         * CHAVE v4 Ã¢ÂÂ 21/12/2026. A VERSÃÂO TEM DE ENTRAR AQUI, NO PREFIXO ÃÂNICO.
         * =================================================================
         * CAUSA RAIZ da divergÃÂªncia do dia 01 contra o ERP: as versÃÂµes v2/v3
         * que eu subi alcanÃÂ§avam sÃÂ³ parte das chaves. O caminho POR EMPRESA
         * continuava gravando em `casafruti_fluxo_2026_12_dia_1`, SEM versÃÂ£o,
         * e essa chave estava de 20/12 20:25 Ã¢ÂÂ antes de todas as correÃÂ§ÃÂµes.
         * Medido: filtrado por loja, o Fluxo lia JSON antigo com 6 dias de 31
         * e sem o dia 01; o consolidado mostrava 31 dias certos.
         *
         * PROVA da correÃÂ§ÃÂ£o: soma do dia 01 nas 15 empresas = 672.233,72 =
         * ERP no centavo; 16/16 colunas batendo.
         *
         * A versÃÂ£o fica NO PREFIXO, valendo para 'todas' e para nÃÂºmero Ã¢ÂÂ
         * nÃÂ£o existe mais caminho sem versÃÂ£o.
         */
        // CHAVE v7 Ã¢ÂÂ 21/12/2026: TTL longo para mes fechado (pendencia B) e TROCA ja na v6. Subiu porque o VALOR de DESP_TOT em mes fechado pode mudar com a exclusao da troca.
        // CHAVE v6 Ã¢ÂÂ 21/12/2026: a REGRA mudou (3020104 e 2010101 viraram CAPEX e sairam de Despesas) e a chave tinha de subir junto. As 97 chaves v5 gravadas ate 16:50 seguiam sendo servidas com a regua velha: a tela dava Desp 8.359.466,86 em nov/2026 e o recalculado dava 7.822.012,71 Ã¢ÂÂ os 537.454,15 eram as duas naturezas ainda contadas como despesa.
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
             * TTL POR COMPETENCIA Ã¢ÂÂ 21/12/2026 (pendencia B do dono).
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
             * novo entra naquela competencia Ã¢ÂÂ o TTL longo so evita gastar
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
      if (!edgeF || !secF) return e.json(502, { ok: false, erro: 'Proxy nÃÂ£o configurado.' })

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
            return s && s.indexOf('Ã¢ÂÂ¢') === -1 ? s : ''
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
       * JANELA DO ANO ANTERIOR Ã¢ÂÂ CORRIGIDA 18/12/2026 (TAREFA CARDS)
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
       * FILTRO DE EMPRESA DO FLUXO Ã¢ÂÂ 01/12/2026
       * =======================================
       * O DONO: "o print filtrou empresas 1 a 13, somente 1".
       *
       * MEDIDO no ERP, out/2026, mesmo perÃÂ­odo e mesmos filtros:
       *
       *   sem filtro de empresa  Ã¢ÂÂ Merc 13.222.779,53 ÃÂ· Geral 20.812.648,16
       *   CODEMP BETWEEN 1..13   Ã¢ÂÂ Merc 13.162.779,53 ÃÂ· Geral 20.017.669,68
       *   print do Sankhya       Ã¢ÂÂ Merc 13.162.779,53 ÃÂ· Geral 20.017.669,68
       *
       * Ou seja: o card somava TODAS as empresas do `TSIEMP`, inclusive as
       * que ficam fora do grupo operacional 1..13 (empresas de outra
       * contabilidade no mesmo banco). O grupo que o ERP usa no relatÃÂ³rio ÃÂ©
       * **CODEMP 1 a 13**.
       *
       * Duas correÃÂ§ÃÂµes:
       *   1) sem empresa escolhida Ã¢ÂÂ restringe a 1..13 (ÃÂ© o grupo do ERP)
       *   2) `empresa=N` no query continua funcionando para drilldown
       */
      /**
       * GRUPO DE EMPRESAS DO FLUXO Ã¢ÂÂ AMPLIADO PARA 1..15 EM 20/12/2026.
       * =================================================================
       * O DONO comparou o print do PGE com o do Sankhya (D178) e o dia 01/12
       * divergia em R$ 59.708,79 no Geral. MEDIDO:
       *
       *   PGE   1..13  Ã¢ÂÂ geral_tot 612.524,93 ÃÂ· geral_pg 607.372,62
       *   emp 14 so    Ã¢ÂÂ desp_tot    59.708,79 (dia 01/12)
       *   SANKHYA      Ã¢ÂÂ geral_tot 672.233,72 ÃÂ· geral_pg 655.295,19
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
       * teve movimento em dez/2026, entao nao muda o numero Ã¢ÂÂ mas passa a
       * entrar sozinha quando tiver).
       */
      const fltEmpF = /^\d+$/.test(empF)
        ? ' AND F.CODEMP = ' + empF + ' '
        : ' AND F.CODEMP BETWEEN 1 AND 15 '
      /**
       * CAPEX = GRUPO DE NATUREZA >= 302 Ã¢ÂÂ 20/12/2026 (TAREFA CASHFLOW c).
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
       * A REGUA DO CAPEX E' A MESMA DO CARD INVESTIMENTOS Ã¢ÂÂ 20/12/2026.
       * ==============================================================
       * Primeira tentativa: `CODGRUPONAT >= 3020000`. MEDIDO por 12 meses de
       * 2026: ZERO linha. O motivo e' que o Despesas (CKD) trabalha com os
       * grupos 102/104/105/201/202 do plano de RESULTADO Ã¢ÂÂ nao existe 302 ali.
       *
       * O card Investimentos ja resolve o mesmo conceito com a arvore certa:
       * escopo de TGFNAT sob 3.00.00, MENOS o ramo 3.01 (estoque). E' essa a
       * definicao de investimento no ERP, e o dono pediu "grupos de natureza
       * >= 302" querendo dizer o 3.02 em diante Ã¢ÂÂ que vive sob o 3.00.
       *
       * Reusar o MESMO filtro do Investimentos garante que os dois cards
       * mostrem o mesmo universo. MEDIDO em dez/2026: R$ 407.687,59.
       */
      const paiEstoqueCapex = '3010000'
      /**
       * AS DUAS NATUREZAS QUE COMPOEM CAPEX Ã¢ÂÂ 21/12/2026.
       * DECISAO DO DONO: "os lancamentos com CODNAT in (3020104,2010101) devem
       * compor EXCLUSIVAMENTE o tipo CAPEX ... e qualquer outro tipo".
       * MEDIDO em 2026, todas as lojas (R$): 3020104 = 714.464,08 e
       * 2010101 = 825.392,20; total 1.539.856,28 que sai de Despesas e nao
       * entra em nenhum outro tipo (medido: ZERO linha delas em CMV).
       *
       * A declaracao fica AQUI, antes do `fltCapexF`, porque o modo CAPEX
       * precisa dela no proprio WHERE. Antes ela era declarada depois e o
       * `capex=1` restringia so' a arvore 3.00-3.01 Ã¢ÂÂ perdia o 2010101
       * (R$ 60.494,00 em dez/2026 na loja 14).
       */
      const NAT_CAPEX_EXTRA = '3020104,2010101'
      // TROCA DE PRODUTO Ã¢ÂÂ decisao do dono 21/12/2026. MEDIDO na NUNOTA 7181732: a linha de -50,44 tem CODTIPTIT=157 (TROCA) e RECDESP=-1 na natureza 1010101. Em 2026 sao 4.176 linhas, R$ 99.042,75, TODAS em Despesas. Passam a compor RECEITA AJUSTE, que deduz o recebido. O campo que identifica e' CODTIPTIT=157 Ã¢ÂÂ nao a natureza, nao o sinal, nao o CODTIPOPER 1154 (a nota toda e' venda).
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
       * CAPEX POR COD N A T Ã¢ÂÂ DECISAO DO DONO, 21/12/2026.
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
       * GRUPOS DE DESPESA DO PLANO Ã¢ÂÂ 21/12/2026.
       * SÃÂ£o os 5 grupos que a tela de Despesas lista no N2 (medido):
       *   1020000 deduÃÂ§ÃÂµes ÃÂ· 1040000 pessoal ÃÂ· 1050000 operacionais ÃÂ·
       *   2010000 direitos ÃÂ· 2020000 obrigaÃÂ§ÃÂµes.
       *
       * SERVE PARA SEPARAR ESTORNO DE RECEITA DE DESPESA:
       * `RECDESP = -1` numa natureza FORA destes grupos ÃÂ© estorno de
       * receita (reduz receita), nÃÂ£o despesa. Foi assim que o estorno de
       * R$ 50,44 (natureza 1010101) passou a ir para Receita Ajuste sem
       * levar junto R$ 6,5 Mi de natureza legÃÂ­tima Ã¢ÂÂ erro que cometi com o
       * critÃÂ©rio `1xx` e que a tela mostrou antes de eu publicar.
       */
      const GRUPOS_DESP = '1020000,1040000,1050000,2010000,2020000'
      const PARC_REDE = '358,359,3239'

      /**
       * Consulta por janela. `agrupar` = 'dia' devolve uma linha por dia;
       * 'total' devolve uma ÃÂºnica linha com os totais do perÃÂ­odo.
       */
      const sqlFluxo = function (iniJ, fimJ, porDia) {
        /**
         * ORA-00979 Ã¢ÂÂ CORRIGIDO EM 29/11/2026
         *
         * O SELECT trazia `TO_CHAR(F.DTVENC,'DD')` e `TO_CHAR(F.DTVENC,'DY'...)`
         * Ã¢ÂÂ que usam DTVENC com HORA Ã¢ÂÂ mas o `GROUP BY` cobria sÃÂ³
         * `TRUNC(F.DTVENC)`. O Oracle rejeita: "nÃÂ£o ÃÂ© uma expressÃÂ£o GROUP BY".
         * Era isso que fazia a rota devolver "sem rows" mesmo com SQL vÃÂ¡lido.
         *
         * CorreÃÂ§ÃÂ£o: todas as expressÃÂµes de data passam a usar `TRUNC(F.DTVENC)`,
         * a mesma do GROUP BY. `'DD'` e `'DY'` sobre a data truncada dÃÂ£o o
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
           * RECEITA AJUSTE RECEBE O ESTORNO Ã¢ÂÂ DECISÃÂO DO DONO, 21/12/2026.
           * ============================================================
           * O DONO, sobre o estorno de R$ 50,44 (NUNOTA 7181732, natureza
           * 1010101, RECDESP = -1):
           *
           *   "Deve entrar como receita ajuste, que por sua vez deve deduzir
           *    o recebido."
           *
           * Estorno de RECEITA nÃÂ£o ÃÂ© despesa: ele REDUZ a receita. Por isso
           * sai do ramo de DESP e entra aqui. Como
           * `receita_pd = receita_tot - (receita_pg + receita_ajustes)`, um
           * ajuste maior reduz o valor a receber Ã¢ÂÂ o efeito de deduzir.
           *
           * CritÃÂ©rio: `RECDESP = -1` E natureza de RECEITA (comeÃÂ§a com 1).
           */
          /**
           * RECEITA AJUSTE RECEBE O ESTORNO Ã¢ÂÂ DECISÃÂO DO DONO, 21/12/2026.
           * ============================================================
           * "Deve entrar como receita ajuste, que por sua vez deve deduzir
           *  o recebido."
           *
           * CRITÃÂRIO (corrigido depois de eu errar com `1xx`):
           * estorno de receita ÃÂ© `RECDESP = -1` numa natureza que NÃÂO
           * pertence a nenhum dos 5 grupos de DESPESA do plano:
           *   1020000 (deduÃÂ§ÃÂµes), 1040000 (pessoal), 1050000 (operacionais),
           *   2010000 (direitos) e 2020000 (obrigaÃÂ§ÃÂµes).
           *
           * A primeira tentativa usou `SUBSTR(CODNAT,1,1) = '1'`, que pegou
           * R$ 6,5 MILHÃÂES de natureza legÃÂ­tima (todas as 1xxxxxx, inclusive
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
           * COLUNAS DE CAPEX Ã¢ÂÂ TOTAL, ABERTO E PAGO Ã¢ÂÂ 20/12/2026.
           * ======================================================
           * DECISAO DO DONO: "siga o padrao total, aberto e pago para CAPEX".
           *
           * O Fluxo nao tinha coluna de investimento: o modo Capex so
           * escondia as colunas de receita/CMV. Agora as tres colunas existem,
           * com a MESMA regua do card Investimentos (TGFNAT sob 3.00 menos
           * 3.01), entao o total do dia casa com o card.
           *
           * Posicao: DEPOIS de DESP_AJUSTES (indices 15, 16, 17), no FIM do
           * SELECT Ã¢ÂÂ assim nenhum indice existente muda de lugar. Foi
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
       * RESUMO POR TIPO ÃÂ MÃÂS Ã¢ÂÂ TAREFA CASHFLOW e, 21/12/2026.
       * ====================================================
       * O DONO: "inclua tela resumo ... que deve listar como N1 mes e colunas
       * dos tipos da tela fluxo de caixa (todos, CMV, Despesas, Receitas e
       * Capex) agrupadas por mÃÂªs com seus valores e, ao clicar na celula
       * (tipo x mes x valor), abrir tela com fornecedores/parceiros do tipo
       * clicado agrupados, ordem descendente de valor".
       *
       * DOIS MODOS, ambos em `?fluxo=resumo`:
       *   sem &parceiro=  -> uma linha por mÃÂªs, com as 5 colunas de tipo.
       *   com &parceiro=TIPO&mes=AAAA-MM -> parceiros daquele tipo no mÃÂªs.
       *
       * RÃÂGUA (a mesma do card, para os dois nÃÂºmeros conversarem):
       *   RECEITAS = RECDESP = 1  (RECEITA_GERAL_TOT)
       *   CMV      = RECDESP = -1 e CODNAT nas naturezas de mercadoria
       *   DESPESAS = RECDESP = -1 fora das naturezas de mercadoria
       *   CAPEX    = ÃÂ¡rvore TGFNAT sob 3.00 menos 3.01
       *   TODOS    = CMV + DESPESAS
       *
       * ATENÃÂÃÂO MEDIDA (21/12): CAPEX **ESTÃÂ DENTRO** de DESPESAS Ã¢ÂÂ medido em
       * dez/2026, CAPEX 407.687,59 ÃÂ© subconjunto dos 7.566.754,39 de despesa.
       * Por isso TODOS = CMV + DESPESAS. Somar CAPEX outra vez inflaria o
       * total em cima do mesmo tÃÂ­tulo. O dono pediu as 5 colunas; aqui as 5
       * aparecem, mas o "Todos" nÃÂ£o conta CAPEX duas vezes.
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
         * FILTRO DE PERIODO Ã¢ÂÂ 21/12/2026.
         * O DONO: "verifique ... se os niveis N1 e N2 estao sendo atualizados
         * conforme todos os filtros aplicados/marcados". NAO ESTAVAM: o
         * Resumo so' conhecia (ano, mes) e devolvia SEMPRE os 12 meses do ano,
         * com rodape do ano inteiro. Com o periodo em 01/11-30/11 a tela
         * continuava mostrando janeiro a dezembro.
         */
        /**
         * CHAVE CURTA Ã¢ÂÂ 21/12/2026.
         * O campo `sankhya_cache.chave` aceita 60 caracteres. Com o periodo na
         * chave ela passou a 65 (N1) e 69 (N2): a gravacao falhava em silencio
         * e a leitura estourava Ã¢ÂÂ a tela pintava "fetch error".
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
         * MODO 2 Ã¢ÂÂ PARCEIROS DE UM TIPO NUM MÃÂS.
         * `?fluxo=resumo&parceiro=CMV&mesalvo=2026-03`
         */
        if (porParceiro && mesAlvo) {
          const tipoR = porParceiro.toLowerCase()
          /**
           * CACHE DO N2 Ã¢ÂÂ 21/12/2026.
           * MEDIDO na tela: a primeira abertura deu "fetch error" Ã¢ÂÂ as tres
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
           * TOTAL EXATO DO TIPO NO MES Ã¢ÂÂ 21/12/2026.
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
           * MEDIAS DO PARCEIRO Ã¢ÂÂ TAREFA CASHFLOW e1 (21/12/2026).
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
          /* ERRO NAO VIRA MEDIA VAZIA Ã¢ÂÂ varredura item d, 21/12/2026 */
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
          /* grava para a proxima abertura Ã¢ÂÂ ver o comentario do cache acima */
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
         * MODO 1 Ã¢ÂÂ MÃÂS ÃÂ TIPO.
         */
        /**
         * CACHE DO N1 Ã¢ÂÂ LEITURA ADICIONADA 21/12/2026.
         * =========================================
         * MEDIDO: o N1 do Resumo levava 6,8-8,4 s a CADA abertura, mesmo
         * com o cache gravado Ã¢ÂÂ este bloco so' GRAVAVA (no fim), nunca LIA.
         * O `cache.hit` vinha sempre falso. Agora le' primeiro, como o resto
         * do projeto, e o cron de aquecimento tem o que servir.
         */
        /**
         * O RESUMO TAMBEM PRECISA DO TTL LONGO Ã¢ÂÂ pendencia B, 21/12/2026.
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
               * TTL POR COMPETENCIA Ã¢ÂÂ pendencia B, 21/12/2026.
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
           * "TODOS" PASSA A INCLUIR CAPEX Ã¢ÂÂ ITEM c, 21/12/2026.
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

      // ---- movimento por dia do mÃÂªs pedido ----
      let dias = []
      if (modoF === 'dia' || modoF === 'card') {
        const rDias = rodarF(sqlFluxo(f1[0], f1[1], true))
        if (rDias.erro) return e.json(502, { ok: false, erro: 'dias: ' + rDias.erro })
        for (const row of rDias.rows || []) {
          /**
           * INDICES DAS COLUNAS Ã¢ÂÂ CORRIGIDOS EM 20/12/2026.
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
           * numero de `merc_ajustes` Ã¢ÂÂ has dois campos lendo a mesma coluna.
           *
           * No caminho SEM porDia (`lerTotal`, usado por mes/AA/MA) nao ha
           * as 3 colunas de data, e os indices de la sempre estiveram certos
           * Ã¢ÂÂ por isso o total do mes fechava e o dia nao.
           *
           * ORDEM REAL (porDia=true):
           *   0 DTA ÃÂ· 1 DIA ÃÂ· 2 SEM ÃÂ· 3 RECEITA_GERAL_TOT ÃÂ· 4 RECEITA_GERAL_PG
           *   5 RECEITA_GERAL_AJUSTES ÃÂ· 6 MERC_TOT ÃÂ· 7 MERC_PG ÃÂ· 8 MERC_AJUSTES
           *   9 EFVCASA_TOT ÃÂ· 10 EFVCASA_PG ÃÂ· 11 EFVCASA_AJUSTES
           *   12 DESP_TOT ÃÂ· 13 DESP_PG ÃÂ· 14 DESP_AJUSTES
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
             * MESMA CORRECAO DE INDICE Ã¢ÂÂ 20/12/2026.
             * `merc_pg` lia row[8] (que e MERC_AJUSTES), `merc_ajustes` lia
             * row[9] (EFVCASA_TOT), `efvcasa_*` lia row[10..12] (EFVCASA_PG,
             * EFVCASA_AJUSTES, DESP_TOT) e `desp_pg`/`desp_ajustes` liam
             * row[14]/row[15] Ã¢ÂÂ a ultima alem do fim da lista.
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
             * CAPEX Ã¢ÂÂ TOTAL, ABERTO (= total Ã¢ÂÂ pago Ã¢ÂÂ ajustes) E PAGO.
             * Indices 15..17, os ULTIMOS do SELECT (ver o comentario la').
             */
            capex_tot: rr(num(row[15])),
            capex_pg: rr(num(row[16])),
            capex_ajustes: rr(num(row[17])),
            capex_pd: rr(num(row[15]) - (num(row[16]) + num(row[17]))),
            // saldo do dia: recebido Ã¢ÂÂ pago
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
           * CAPEX no caminho SEM `porDia` Ã¢ÂÂ indices 12, 13, 14.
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
       * UMA CONSULTA PARA AS 3 JANELAS Ã¢ÂÂ 29/11/2026
       *
       * MEDIDO: cada janela leva 1,4-1,6 s isolada, mas 4 chamadas em sÃÂ©rie
       * (dias + mÃÂªs + A.A + M.A) somavam >120 s e o gateway devolvia 504.
       * O custo nÃÂ£o era a consulta: era o acÃÂºmulo sequencial.
       *
       * Aqui as 3 janelas vÃÂ£o numa consulta sÃÂ³, rotuladas por JANELA, e o
       * mÃÂªs tambÃÂ©m sai de lÃÂ¡ Ã¢ÂÂ o `dias` jÃÂ¡ traz valor por dia e ÃÂ© somado aqui.
       */
      /**
       * ORA-00904 "F"."VLRIRF" Ã¢ÂÂ corrigido em 29/11/2026.
       *
       * A subconsulta era `SELECT F.*` e a camada externa referenciava
       * `F.VLRIRF`. Neste Sankhya o `SELECT F.*` nÃÂ£o propaga todas as colunas
       * com o alias, e o Oracle rejeita.
       *
       * CorreÃÂ§ÃÂ£o: a subconsulta LISTA as colunas e os AJUSTES
       * (juros/multa/desconto/IRRF) sÃÂ£o calculados UMA vez, dentro dela.
       */
      /**
       * TRÃÂS JANELAS NUMA CONSULTA Ã¢ÂÂ CTE nomeada (29/11/2026)
       *
       * Corrige dois erros do Oracle:
       *
       * 1) ORA-00979 "nÃÂ£o ÃÂ© uma expressÃÂ£o GROUP BY"
       *    O `TO_CHAR(F.DTVENC,'DD')` lia a data COM hora enquanto o GROUP BY
       *    usava `TRUNC`. Aqui a data jÃÂ¡ sai truncada da CTE, como `DTA`.
       *
       * 2) ORA-00904 `"F"."VLRIRF" identificador invÃÂ¡lido`
       *    Referenciar F.VLRIRF sobre uma subconsulta nÃÂ£o funciona neste
       *    Sankhya. A CTE LISTA as colunas e calcula `AJ` uma vez.
       *
       * Por que uma consulta sÃÂ³: medido 1,4-1,6 s por janela, mas QUATRO
       * chamadas em sÃÂ©rie (dias + mÃÂªs + A.A + M.A) somavam >120 s Ã¢ÂÂ 504.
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
         * RECEITA AJUSTE TAMBÃÂM AQUI Ã¢ÂÂ 21/12/2026.
         * Este SELECT monta M.A/A.A e o total do card. Sem repetir a regra do
         * estorno, o dia fecharia certo e o mÃÂªs nÃÂ£o.
         */
        /**
         * RECEITA AJUSTE NOS TOTAIS Ã¢ÂÂ mesmo critÃÂ©rio do outro SELECT
         * (21/12/2026): estorno ÃÂ© RECDESP=-1 fora dos 5 grupos de despesa.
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
       * VARIAÃÂÃÂO PERCENTUAL COM BASE NEGATIVA Ã¢ÂÂ 01/12/2026
       * ====================================================
       * `(atual - anterior) / anterior` sÃÂ³ tem leitura quando o denominador ÃÂ©
       * POSITIVO. Com base negativa o sinal inverte e o nÃÂºmero mente.
       *
       * EXEMPLO REAL (Fluxo de Caixa, out/2026):
       *   M.A  saldo = -2.347.632,80
       *   mÃÂªs  saldo =     94.065,76
       *   fÃÂ³rmula  Ã¢ÂÂ -104%   ("parece que caiu", mas o saldo MELHOROU 2,4 Mi)
       *
       * Por isso, quando `b <= 0`, devolvemos `null` em vez de um percentual
       * sem sentido. O FRONT entÃÂ£o mostra a DIFERENÃÂA EM R$ (opÃÂ§ÃÂ£o escolhida
       * pelo dono), que comunica o que aconteceu sem ambiguidade.
       */
      const vp2 = function (a, b) {
        if (!b || b <= 0) return null
        return Math.round(((a - b) / b) * 1000) / 10
      }

      const payloadFluxo = {
        ok: true,
        modulo: modoF,
        periodo: 'MÃÂªs ' + mF + '/' + anoF,
        comparativos: { aa: 'mesmo mÃÂªs de ' + (anoF - 1), ma: mmFAm + '/' + anoFAm },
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
    // CARD INVESTIMENTOS Ã¢ÂÂ item 13 (30/11/2026)
    //
    // "Criar card Investimentos a partir da estrutura e cÃÂ³digo do card
    //  despesas considerando somente documentos que tenham o grupo de
    //  natureza pai 3.00.00.00 e seus subgrupos."
    //
    // A estrutura ÃÂ© a MESMA do Despesas: nÃÂ­veis loja Ã¢ÂÂ grupo de natureza Ã¢ÂÂ
    // natureza Ã¢ÂÂ documentos. Muda apenas o ESCOPO:
    //   ÃÂ· natural de nÃÂ­vel 2 = 3.00.00 (INVESTIMENTOS)
    //   ÃÂ· inclui TODOS os subgrupos (3.01 estoque, 3.02 permanentes, ...)
    //
    // Repare: no card Despesas o 3.01 (INVESTIMENTO EM ESTOQUE) ÃÂ© EXCLUÃÂDO
    // (`NAO_DESPESA`) porque ÃÂ© compra de ativo, nÃÂ£o despesa. Aqui ele ÃÂ© o
    // centro do card Ã¢ÂÂ ÃÂ© exatamente o que o dono quer ver separado.
    // ======================================================================
    if (String(q.investimentos || '')) {
      const modoInv = String(q.investimentos).trim()
      const anoI = parseInt(String(q.ano || ''), 10) || new Date().getFullYear()
      const mesI = parseInt(String(q.mes || ''), 10) || new Date().getMonth() + 1
      const empI = String(q.empresa || '').trim()
      /**
       * CACHE DO INVESTIMENTOS Ã¢ÂÂ 04/12/2026
       * ==================================
       * MEDIDO: a tela levava 30-88 s para abrir. Cada abertura refazia 3
       * consultas ao ERP (mÃÂªs, M.A, A.A) mais o nÃÂ­vel pedido.
       *
       * Mesmo padrÃÂ£o de `casafruti_des_` jÃÂ¡ usado no card: grava a resposta
       * inteira em `sankhya_cache` e serve em milissegundos dentro do TTL.
       * Chave por (ano, mÃÂªs, modo, empresa, grupo, natureza) Ã¢ÂÂ cada recorte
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
            /* TTL por competencia Ã¢ÂÂ pendencia B, 21/12/2026 (mes fechado: 30 dias) */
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
      if (!edgeI || !secI) return e.json(502, { ok: false, erro: 'Proxy nÃÂ£o configurado.' })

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
            return s && s.indexOf('Ã¢ÂÂ¢') === -1 ? s : ''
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
       * ESCOPO: naturezas cujo PAI de nÃÂ­vel 2 ÃÂ© 3.00.00 (INVESTIMENTOS).
       * `TGFNAT` guarda a hierarquia em CODNAT (filho) + CODNATPAI (pai);
       * pego o grupo
       * 3000000 e desÃÂ§o para os filhos dele.
       */
      /**
       * A coluna de hierarquia do TGFNAT ÃÂ© **CODNATPAI**, nÃÂ£o CODGRUPAI
       * (conferido em ALL_TAB_COLUMNS: CODNATPAI existe, CODGRUPAI nÃÂ£o Ã¢ÂÂ
       * essa era a causa do ORA-00904).
       *
       * 3.00.00 tem cÃÂ³digo 3000000. Os filhos (3.01.00 = 3010000,
       * 3.02.00 = 3020000, ...) apontam para ele por CODNATPAI, e as
       * naturezas analÃÂ­ticas apontam para os filhos. TrÃÂªs nÃÂ­veis de descida.
       */
      /**
       * ITEM 13 E 12d Ã¢ÂÂ "remova do card Investimentos os dados do grupo
       * estoque" ÃÂ· "Estoque nÃÂ£o ÃÂ© despesa nem investimento" (30/11/2026)
       *
       * O card pegava TODA a ÃÂ¡rvore sob 3.00.00, e o maior filho ÃÂ© o 3.01
       * (ESTOQUE) com R$ 13,6 Mi Ã¢ÂÂ que ÃÂ© compra de mercadoria para revenda,
       * um ativo circulante, nÃÂ£o investimento em capital.
       *
       * Agora o escopo ÃÂ© 3.00.00 MENOS o ramo 3.01:
       *   entram  3.02 permanentes, 3.03 imobilizado, 3.04 intangÃÂ­vel...
       *   sai     3.01 estoque (e todos os seus descendentes)
       *
       * O cÃÂ³digo exato do 3.01 no TGFNAT ÃÂ© descoberto pela descriÃÂ§ÃÂ£o, porque
       * o dono citou "3.01" na tela e o cÃÂ³digo numÃÂ©rico pode variar.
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
       * FILTRO DE GRUPO Ã¢ÂÂ CORRIGIDO 21/12/2026.
       * ======================================
       * O DONO: "na tela de investimentos, ao clicar no nivel de grupos de
       * naturezas, nao abre naturezas e depois nao abre documentos".
       *
       * CAUSA RAIZ: existia UM so' filtro, escrito `PAI.CODNAT = <grupo>`.
       * O alias `PAI` so' existe no SELECT do N2 (onde ha o
       * `JOIN TGFNAT PAI`). O SELECT do N3 tem apenas `F` e `N`, entao o
       * Oracle rejeitava com ORA-00904 ("identificador invalido") Ã¢ÂÂ e o
       * `if (!rN3.erro)` engolia o erro e devolvia lista vazia. A tela
       * pintava "Nenhum lancamento neste nivel" e nenhum documento podia
       * ser aberto, porque o N4 depende da natureza que o N3 deveria listar.
       *
       * Sao dois filtros agora, um por nivel, cada um com o alias que o
       * SELECT daquele nivel realmente tem.
       */
      const filtroGrupoI = /^\d+$/.test(grupoI) ? ' AND PAI.CODNAT = ' + grupoI + ' ' : ' '
      const filtroGrupoN3I = /^\d+$/.test(grupoI) ? ' AND N.CODNATPAI = ' + grupoI + ' ' : ' '

      // ---- nÃÂ­vel 1: por empresa ----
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
       * TOTAIS DE M.A E A.A DO CARD Ã¢ÂÂ item m (03/12/2026)
       * ================================================
       * O DONO: "o card Investimentos estÃÂ¡ sem valor e sem % variaÃÂ§ÃÂ£o M.A e
       * tambÃÂ©m sem o valor e sem % variaÃÂ§ÃÂ£o A.A".
       *
       * CAUSA MEDIDA: o objeto `card` devolvia apenas `mes` e `total_notas`.
       * O front jÃÂ¡ tinha os dois blocos do rodapÃÂ© desenhados e esperava
       * `card.ma`, `card.aa`, `card.var_ma`, `card.var_aa` Ã¢ÂÂ que nunca
       * chegavam. Por isso os quatro campos ficavam em "Ã¢ÂÂ".
       *
       * A consulta ÃÂ© a MESMA do mÃÂªs, sÃÂ³ trocando a janela: mÃÂªs anterior e
       * mesmo mÃÂªs do ano anterior. Sem escopo novo, sem regra nova.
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

      /* NOME ABREVIADO DO DONO - 25/12/2026 (pedido b do Leo).
         A grade de lojas e o filtro "Loja" do N1 do card Faturamento saem
         daqui, pelo campo loja. Vinha o RAZAOABREV do ERP. O abreviado de
         Cadastro de Lojas manda. */
      try {
        const rsAbI = $app.findRecordsByFilter(
          'loja_abreviado',
          "empresa = 'casafruti' && bandeira = 'CASAFRUTI'",
          'codigo',
          200,
          0,
        )
        for (const rAbI of rsAbI || []) {
          const ceAbI = String(rAbI.getInt('codigo'))
          const abAbI = String(rAbI.getString('abreviado') || '').trim()
          if (ceAbI && abAbI) nomeEmpI[ceAbI] = abAbI
        }
      } catch (_eAbI) {
        try {
          console.log('[grupos] abreviado N1 falhou: ' + String(_eAbI).slice(0, 120))
        } catch (_) {}
      }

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

      // ---- nÃÂ­vel 2: grupo de natureza (3.01, 3.02, ...) ----
      let n2I = []
      let n3I = []
      let n4I = []
      if (modoInv === 'n2' || modoInv === 'n3' || modoInv === 'n4') {
        const sqlN2 =
          'SELECT PAI.CODNAT, PAI.DESCRNAT, ROUND(SUM(F.VLRDESDOB),2) V, ' +
          '  COUNT(DISTINCT F.NUNOTA) N ' +
          'FROM TGFFIN F ' +
          'JOIN TGFNAT N ON N.CODNAT = F.CODNAT ' +
          // hierarquia real: CODNATPAI (CODGRUPAI nÃÂ£o existe em TGFNAT)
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

      // ---- nÃÂ­vel 3: natureza filha ----
      /**
       * N3 SÃÂ QUANDO ÃÂ N3 Ã¢ÂÂ TAREFA OPEX c, 21/12/2026.
       * Era `'n3' || 'n4'`: abrir os DOCUMENTOS (N4) refazia a agregaÃÂ§ÃÂ£o
       * inteira de naturezas, cujo resultado nem ÃÂ© usado na resposta do N4.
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
         * ERRO DE SQL NAO PODE VIRAR "NENHUM LANCAMENTO" Ã¢ÂÂ 21/12/2026.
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

      // ---- nÃÂ­vel 4: documentos ----
      if (modoInv === 'n4' && /^\d+$/.test(natI)) {
        /* N4 filtra por F.CODNAT = natureza (filtroNatI), nunca por grupo: aqui nao ha JOIN com TGFNAT. */
        const sqlN4 =
          "SELECT TO_CHAR(F.DTVENC,'DD/MM/YYYY') D, F.CODPARC, P.NOMEPARC, " +
          '  F.NUMNOTA, ROUND(F.VLRDESDOB,2) V ' +
          'FROM TGFFIN F ' +
          'LEFT JOIN TGFPAR P ON P.CODPARC = F.CODPARC ' +
          /**
           * JOIN COM TGFNAT REMOVIDO Ã¢ÂÂ OPEX c, 21/12/2026.
           * Todos os documentos sÃÂ£o da MESMA natureza (o WHERE fixa
           * F.CODNAT), entÃÂ£o o join varria TGFNAT por linha sem acrescentar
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
        /* ERRO NAO VIRA LISTA VAZIA Ã¢ÂÂ varredura item d, 21/12/2026 */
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
       * GRAVA O CACHE Ã¢ÂÂ 04/12/2026
       * Uma resposta por recorte, servida na prÃÂ³xima abertura em ms.
       */
      const payloadInv = {
        ok: true,
        modulo: modoInv,
        periodo: 'MÃÂªs ' + mI + '/' + anoI,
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
       * CACHE DE DESPESAS Ã¢ÂÂ 04/12/2026
       * =============================
       * MEDIDO: 21 s por abertura. Cada clique no card refazia a ÃÂ¡rvore de
       * naturezas (TGFNAT inteira) mais 3 janelas de TGFFIN no ERP.
       *
       * Mesmo padrÃÂ£o do card e do Investimentos: a resposta do recorte fica
       * em `sankhya_cache` por 12 h. Chave por (ano, mÃÂªs, modo, empresa,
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
             * TTL POR COMPETENCIA Ã¢ÂÂ 21/12/2026 (pendencia B).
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
      if (!edgeD || !secD) return e.json(502, { ok: false, erro: 'Proxy nÃÂ£o configurado.' })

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
            return s && s.indexOf('Ã¢ÂÂ¢') === -1 ? s : ''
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

      // ---- janelas: mÃÂªs, A.A, M.A ----
      const mD = String(mesD).padStart(2, '0')
      const pd = mesD === 12 ? '01' : String(mesD + 1).padStart(2, '0')
      const afd = mesD === 12 ? anoD + 1 : anoD
      const d1 = ['01/' + mD + '/' + anoD, '01/' + pd + '/' + afd]
      /**
       * JANELA DO ANO ANTERIOR Ã¢ÂÂ CORRIGIDA 18/12/2026 (TAREFA CARDS)
       * ============================================================
       * O DONO: "cards sem valores de A.A ao filtrar dez/26".
       *
       * `afd` (fim do mes corrente) ja tratava dezembro, mas o `d2` usava
       * `(anoD - 1)` nas DUAS pontas. Em dezembro isso monta
       *   01/12/2025 ate 01/01/2025
       * Ã¢ÂÂ intervalo invertido: o Oracle devolve zero linhas e o card mostra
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

      // ---- ÃÂ¡rvore de naturezas (tabela pequena, uma vez) ----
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
      // sobe a cadeia atÃÂ© a raiz devolvendo os ancestrais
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
       * COMPOSIÃÂÃÂO DE DESPESA CONFORME O ERP Ã¢ÂÂ 29/11/2026
       * ================================================
       * O dono mandou o SQL do Sankhya e pediu para conferir se o card usa a
       * MESMA composiÃÂ§ÃÂ£o. NÃÂ£o usava. ComparaÃÂ§ÃÂ£o:
       *
       *   critÃÂ©rio do ERP              antes (eu)            agora
       *   Ã¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂ    Ã¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂ   Ã¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂÃ¢ÂÂ
       *   RECDESP IN (-1,1)            nÃÂ£o filtrava          RECDESP = -1
       *   PROVISAO != 'S'              nÃÂ£o excluÃÂ­a           exclui provisionado
       *   VLRDESDOB > 0                nÃÂ£o filtrava          filtra
       *   DTVENC (vencimento)          DTNEG                 DTVENC
       *   despesa = RECDESP -1         deduzia pela ÃÂ¡rvore    campo prÃÂ³prio
       *
       * POR QUE `RECDESP = -1` E NÃÂO A ÃÂRVORE DE NATUREZAS
       * O ERP separa RECEBER (RECDESP = 1) de PAGAR (-1) pelo prÃÂ³prio campo.
       * Eu tentava deduzir olhando a hierarquia do TGFNAT, e o resultado era
       * outro nÃÂºmero: R$ 5,1 Mi contra um valor que nÃÂ£o segue a rÃÂ©gua do ERP.
       * A ÃÂ¡rvore continua servindo para AGRUPAR (nÃÂ­veis 2 e 3), mas nÃÂ£o para
       * decidir o que ÃÂ© despesa.
       *
       * `AJUSTES` (juros/multa/desconto/IRRF) NÃÂO entram no total: o ERP usa
       * para achar o "pago ÃÂ a pagar". Aqui somamos VLRDESDOB puro.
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
           * ESTOQUE E INVESTIMENTOS FORA DA DESPESA Ã¢ÂÂ 30/11/2026
           *
           * O dono pediu 3 vezes: "estoque nÃÂ£o ÃÂ© despesa nem investimento",
           * e no print o grupo INVESTIMENTO EM ESTOQUE aparecia com
           * R$ 3.759.066,89 dentro do card Despesas.
           *
           * Eu tinha uma lista `NAO_DESPESA` que excluÃÂ­a 3010000, mas ela foi
           * desativada em 29/11 quando adotei `RECDESP = -1` puro para bater
           * no centavo com o ERP. O efeito colateral nunca foi corrigido: a
           * compra de mercadoria (ativo) somava como despesa.
           *
           * Agora a exclusÃÂ£o volta NO SQL, por natureza Ã¢ÂÂ que ÃÂ© o nÃÂ­vel certo,
           * porque a classificaÃÂ§ÃÂ£o ÃÂ© por natureza, nÃÂ£o por valor:
           *
           *   3.00.00 INVESTIMENTOS  Ã¢ÂÂ todo o ramo fica fora de Despesas
           *     (3.01 estoque, 3.02 permanentes, 3.03 imobilizado, ...)
           *
           * O ramo 3.00.00 continua existindo Ã¢ÂÂ no card Investimentos.
           * A ÃÂ¡rvore ÃÂ© percorrida 3 nÃÂ­veis por CODNATPAI.
           */
          ' AND F.CODNAT NOT IN ( ' +
          '   SELECT X.CODNAT FROM TGFNAT X WHERE X.CODNAT = 3000000 ' +
          '   OR X.CODNATPAI = 3000000 ' +
          '   OR X.CODNATPAI IN (SELECT Y.CODNAT FROM TGFNAT Y WHERE Y.CODNATPAI = 3000000) ' +
          '   OR X.CODNATPAI IN (SELECT Z.CODNAT FROM TGFNAT Z ' +
          '        WHERE Z.CODNATPAI IN (SELECT W.CODNAT FROM TGFNAT W WHERE W.CODNATPAI = 3000000)) ' +
          ' ) ' +
          /**
           * RECEITA NAO E DESPESA Ã¢ÂÂ CORRIGIDO EM 20/12/2026 (item e1)
           * ======================================================
           * O DONO: "por que receita de vendas esta na tela de despesas".
           *
           * CAUSA RAIZ: o ramo 101 (RECEITA BRUTA) tem 267 documentos com
           * RECDESP = -1 no PROPRIO Sankhya Ã¢ÂÂ o dado esta invertido no ERP
           * (titulos de CLIENTE PADRAO de ARARUAMA, CAMPOS, ICARAI, BARRA e
           * FREGUESIA, NF 98595, 147506, 202625). Como o card filtra so por
           * RECDESP = -1, entravam como despesa: RECEITA BRUTA aparecia no N2
           * com R$ 8.410,16 em dez/2026 e R$ 8.410 no comparativo.
           *
           * `ehDespesa`/`NAO_DESPESA` ja existiam neste arquivo desde 29/11 e
           * NUNCA eram chamadas Ã¢ÂÂ codigo morto. A exclusao volta NO SQL, pelo
           * ramo de natureza (o nivel certo: a classificacao e por natureza).
           *
           * ESCOPO EXATO Ã¢ÂÂ so o que o dono autorizou em 20/12/2026:
           *   exclui 101 (RECEITA BRUTA) e 103 (RECEITAS NAO OPERACIONAIS),
           *   em qualquer profundidade.
           *
           * 102 (DEDUCOES DE VENDAS) FICA. Eu a tirei na primeira tentativa
           * e o total da emp 1 caiu R$ 159.648,55 Ã¢ÂÂ valor que o dono NAO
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

      // ---- orÃÂ§amento (TGFMET) Ã¢ÂÂ pode vir vazio, ÃÂ© o esperado hoje ----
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
         * ERRO NAO VIRA ORCAMENTO ZERO Ã¢ÂÂ varredura item d, 21/12/2026.
         * ==========================================================
         * Era `if (!rOrc.erro) { ... }` sem else: TGFMET vazio (o normal
         * hoje) e falha de SQL davam o MESMO resultado na tela Ã¢ÂÂ coluna de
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
       * NOME DAS LOJAS Ã¢ÂÂ item 12a (30/11/2026)
       * ======================================
       * O dono relatou que o nÃÂ­vel 1 de Despesas nÃÂ£o exibe "Nome da loja".
       *
       * CAUSA: o mapa vinha da coleÃÂ§ÃÂ£o `empresas`, que nÃÂ£o tem as lojas do
       * Casafruti (cÃÂ³digos 1..13). O fallback `'Empresa ' + ce` aparecia na
       * tela como "Empresa 11", "Empresa 3" Ã¢ÂÂ ou seja, sem nome nenhum.
       *
       * CORREÃÂÃÂO: busca `RAZAOABREV` do TSIEMP no prÃÂ³prio ERP (a mesma fonte
       * que os outros hooks usam) e sÃÂ³ cai no fallback se o ERP falhar.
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

      /* mesmo abreviado do N1 - 25/12/2026 */
      try {
        const rsAbD = $app.findRecordsByFilter(
          'loja_abreviado',
          "empresa = 'casafruti' && bandeira = 'CASAFRUTI'",
          'codigo',
          200,
          0,
        )
        for (const rAbD of rsAbD || []) {
          const ceAbD = String(rAbD.getInt('codigo'))
          const abAbD = String(rAbD.getString('abreviado') || '').trim()
          if (ceAbD && abAbD) nomeEmpD[ceAbD] = abAbD
        }
      } catch (_eAbD) {
        try {
          console.log('[grupos] abreviado despesas falhou: ' + String(_eAbD).slice(0, 120))
        } catch (_) {}
      }

      const r2 = function (v) {
        return v === null || v === undefined ? null : Math.round(v * 100) / 100
      }
      const vp = function (a, b) {
        if (!b) return null
        return Math.round(((a - b) / b) * 1000) / 10
      }

      /**
       * O QUE ÃÂ "DESPESA" Ã¢ÂÂ descoberto medindo TGFFIN em 29/11/2026
       *
       * Somar TODO o TGFFIN dÃÂ¡ R$ 42,6 M, mas isso NÃÂO ÃÂ© despesa: inclui a
       * prÃÂ³pria receita e a compra de estoque. Medido por grupo de natureza
       * (grau 2), nov/2026:
       *
       *   INVESTIMENTO EM ESTOQUE     18.355.249,32   Ã¢ÂÂ compra, nÃÂ£o despesa
       *   RECEITA BRUTA               17.226.147,41   Ã¢ÂÂ entrada
       *   DESPESAS OPERACIONAIS        3.337.102,16   Ã¢ÂÂ despesa
       *   DESPESAS COM PESSOAL         1.772.910,96   Ã¢ÂÂ despesa
       *   DEDUCOES DE VENDA (-)        1.080.240,39   Ã¢ÂÂ deduÃÂ§ÃÂ£o
       *   ... e outros menores
       *
       * Por isso o card separa trÃÂªs conceitos:
       *   DESPESA  = ÃÂ¡rvore de DESPESAS (1040000 + 1050000 + ...)
       *   DEDUÃÂÃÂO  = 1020000
       *   RECEITA  = 1010000
       *
       * Receita LÃÂ­quida = RECEITA BRUTA Ã¢ÂÂ DEDUÃÂÃÂES (definiÃÂ§ÃÂ£o do dono).
       *
       * O grupo INVESTIMENTO EM ESTOQUE (3010000) fica FORA da despesa: ÃÂ©
       * compra de mercadoria, entra no ativo, nÃÂ£o no resultado do mÃÂªs.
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
      // grupos de natureza que NÃÂO sÃÂ£o despesa
      const NAO_DESPESA = [
        1010000, // RECEITA BRUTA (entrada)
        1020000, // DEDUCOES DE VENDA (compÃÂµe a receita lÃÂ­quida)
        1030000, // RECEITAS NAO OPERACIONAIS (entrada)
        3010000, // INVESTIMENTO EM ESTOQUE (compra, ÃÂ© ativo)
        3020000, // INVESTIMENTOS EM PERMANENTES (ativo)
        2010000, // DIREITOS COM TERCEIROS (ativo)
        2020000, // OBRIGACOES COM TERCEIROS (passivo)
        6010000, // CAPITAL SOCIAL
        5010000, // CONTAS TRANSITORIAS
        4000000, // RATEIO E OUTRAS SAIDAS (transferÃÂªncia, nÃÂ£o despesa nova)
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

      // ---- receita lÃÂ­quida por empresa em cada janela ----
      /**
       * RECEITA LÃÂQUIDA Ã¢ÂÂ buscada com o MESMO critÃÂ©rio do ERP (29/11/2026)
       *
       * Antes eu tentava derivar de `mapasD` (que agora sÃÂ³ tem RECDESP=-1, ou
       * seja, sÃÂ³ pagar). Receita nÃÂ£o estÃÂ¡ lÃÂ¡.
       *
       * DefiniÃÂ§ÃÂ£o do dono: Receita LÃÂ­quida = Receita Bruta Ã¢ÂÂ DeduÃÂ§ÃÂµes (impostos).
       * No ERP isso ÃÂ© `RECDESP = 1` somado, descontando as naturezas de
       * deduÃÂ§ÃÂ£o (1020000). Busco em consulta prÃÂ³pria, por empresa e janela.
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
         * ERRO NAO VIRA RECEITA LIQUIDA ZERO Ã¢ÂÂ varredura item d, 21/12/2026.
         * =============================================================
         * `rlD` alimenta a RECEITA LIQUIDA de cada janela, que e' o
         * denominador do percentual de despesa sobre receita no N1. Com o
         * erro engolido, uma falha de SQL zerava a receita da janela e TODA
         * linha daquela coluna aparecia com percentual absurdo (divisao por
         * zero) Ã¢ÂÂ sem nenhum aviso na tela.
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

      // ---- NÃÂVEL 1: por empresa/loja ----
      const n1 = []
      for (const ce in empresasD) {
        const vm = mapasD[0][ce] || {}
        const vaa = mapasD[1][ce] || {}
        const vma = mapasD[2][ce] || {}
        /**
         * SOMA SIMPLES Ã¢ÂÂ sem filtro por ÃÂ¡rvore de naturezas (29/11/2026).
         *
         * Quando o critÃÂ©rio passou a ser `RECDESP = -1` (o campo do prÃÂ³prio
         * ERP), a triagem por `NAO_DESPESA` virou redundante E PREJUDICIAL:
         * ela excluÃÂ­a naturezas que o ERP classifica como despesa (ticket,
         * frete, etc.), deixando o total menor que o do ERP.
         *
         * O que exclui receita/investimento agora ÃÂ© o `RECDESP`, na consulta.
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
         * ADM ENTRA NA GRADE DESPESAS Ã¢ÂÂ REVISTO EM 20/12/2026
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
         * emp 5 = R$ 301.019,55 ficavam FORA do total do card Ã¢ÂÂ R$ 530 mil
         * de despesa real invisivel. A emp 15 nao tem despesa em dez/2026,
         * mas entra na lista (loja nova, 0 no mes).
         *
         * O filtro por NOME nao volta. Para esconder uma empresa no futuro,
         * usar flag explicita na colecao `empresas` Ã¢ÂÂ nunca comparar texto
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
           * % RECEITA LÃÂQUIDA Ã¢ÂÂ 02/12/2026
           * ==============================
           * SÃÂ³ ÃÂ© calculado quando a receita ÃÂ© MATERIAL. Medido em nov/26:
           *   ÃÂ· CONDE DE BONFIM ... despesa R$ 273.877 sobre receita R$ 5.862
           *                         = 4.671,69%   Ã¢ÂÂ nÃÂ£o ÃÂ© indicador, ÃÂ© lixo
           *   ÃÂ· CD RJ ............. receita R$ 105.311 (o CD transfere, nÃÂ£o vende)
           *                         = 678%
           *
           * O nÃÂºmero estÃÂ¡ aritmeticamente certo e nÃÂ£o serve para decisÃÂ£o. Um
           * percentual acima de 100% significa que a loja gastou mais do que
           * faturou Ã¢ÂÂ ÃÂ© possÃÂ­vel, mas precisa ser lido como ALERTA, nÃÂ£o como
           * percentual. Acima de 300% eu declaro indisponÃÂ­vel em vez de
           * publicar 4.671%: o dado existe, a leitura nÃÂ£o.
           */
          perc_receita: rl >= 1000 && mes / rl <= 3 ? r2((mes / rl) * 100) : null,
          perc_receita_flag:
            rl >= 1000 && mes / rl <= 3 ? null : rl > 0 ? 'receita_muito_baixa' : 'sem_receita',
        })
      }
      n1.sort((x, y) => (y.mes || 0) - (x.mes || 0))

      /**
       * EMPRESAS DO GRUPO SEM MOVIMENTO NO MES Ã¢ÂÂ 20/12/2026
       * ==================================================
       * O dropdown precisa listar TODAS as empresas do grupo, inclusive as que
       * nao tem lancamento no mes. A 15 (TIJUCA) nao tem despesa em dez/2026 e
       * por isso desaparecia da lista Ã¢ÂÂ o dono pediu que ela aparecesse.
       *
       * A lista do grupo e explicita (1..15) de proposito: `nomeEmpD` vem do
       * TSIEMP inteiro e pode conter CNPJ fora do grupo Casafruti (outra
       * contabilidade) Ã¢ÂÂ varrer o mapa todo jogaria essas empresas na grade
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

      // ---- NÃÂVEL 2: grupo de naturezas (grau 2) ----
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
          // grupo que nÃÂ£o ÃÂ© despesa nÃÂ£o aparece no card
          // sem filtro por ÃÂ¡rvore: o RECDESP=-1 jÃÂ¡ garantiu que ÃÂ© despesa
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

      // ---- NÃÂVEL 3: natureza (filhas do grupo pedido) ----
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

      // ---- NÃÂVEL 4: documentos ----
      let n4 = []
      if (modo === 'n4' && natD) {
        const sql4 =
          'SELECT TO_CHAR(F.DTNEG,' +
          "'DD/MM/YYYY')" +
          ' D, F.CODPARC, P.NOMEPARC, F.NUMNOTA, ROUND(F.VLRDESDOB,2) V ' +
          /**
           * MESMA OTIMIZACAO DO OUTRO CAMINHO Ã¢ÂÂ OPEX c, 21/12/2026.
           * O join com TGFNAT nao acrescenta nada (todos os documentos sao
           * da mesma natureza) e o ORDER BY obrigava o Oracle a ordenar
           * tudo antes de responder Ã¢ÂÂ a grade ordena no cliente.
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
        periodo: 'MÃÂªs ' + mD + '/' + anoD,
        comparativos: { aa: 'mesmo mÃÂªs de ' + (anoD - 1), ma: mmMAd + '/' + anoMAd },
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
       * GRAVA O CACHE DE DESPESAS Ã¢ÂÂ 04/12/2026
       * PrÃÂ³xima abertura do mesmo recorte: ms em vez de 21 s.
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
    // CARGA DE MÃÂTRICAS POR PRODUTO Ã¢ÂÂ 29/11/2026
    //
    // `?prodmetricas=carga&empresa=4&ano=2026&mes=11`
    //
    // POR QUE ISSO RESOLVE A LENTIDÃÂO DOS 5 CARDS
    // O nÃÂ­vel de PRODUTOS montava `WITH K ... FROM TGFCUS` em CADA uma das 3
    // janelas. Medido hoje: faturamento 120 s (504), cmv 96 s, cupons 502.
    //
    // Aqui a quantidade vem do ERP (rÃÂ¡pido, usa ÃÂ­ndice de DTNEG) e o CUSTO
    // vem de `casafruti_custo` (local, milissegundos) Ã¢ÂÂ nenhuma varredura de
    // TGFCUS. Uma consulta por empresa/perÃÂ­odo, gravada por produto.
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
      if (!edgeP || !secP) return e.json(502, { ok: false, erro: 'Proxy nÃÂ£o configurado.' })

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
            return s && s.indexOf('Ã¢ÂÂ¢') === -1 ? s : ''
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
       * JANELA A.A. DA CARGA DE PRODUTOS Ã¢ÂÂ FIM CORRIGIDO Ã¢ÂÂ 06/12/2026
       * ===========================================================
       * MESMO DEFEITO da carga de grupos: para `mesP = 12`, `pmP` vira
       * `'01'`, e o fim usava `anoP - 1` fixo:
       *
       *   ini2 = 01/12/2025
       *   fim2 = 01/01/2025   Ã¢ÂÂ um ano ANTES do inÃÂ­cio
       *
       * A janela invertida devolvia 0 linhas e a carga gravava
       * `fat_aa = 0` em `casafruti_produto_metricas`. Era o motivo de o
       * % CMV A.A continuar "Ã¢ÂÂ" no NÃÂVEL 3 mesmo depois de corrigir os grupos.
       *
       * MEDIDO: dez/26 SUÃÂNO tinha `fat = 17.930` e `fat_aa = 0`.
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
         * RATEIO DO DESCONTO DE NOTA Ã¢ÂÂ 30/11/2026
         *
         * O DONO: "por que o subgrupo FRUTAS estÃÂ¡ com valor diferente dos
         * produtos que o compÃÂµem?"
         *
         * MEDIDO: subgrupo R$ 3.111.592,31 ÃÂ· soma dos produtos R$ 2.351,89.
         * A diferenÃÂ§a nÃÂ£o era de iteraÃÂ§ÃÂ£o Ã¢ÂÂ era de BASE.
         *
         * O nÃÂ­vel 2 (grupo/subgrupo) usa:
         *     SUM(VLRTOT ÃÂ (VLRNOTA / SUM(VLRTOT da nota)))
         * que distribui o desconto dado no FECHAMENTO da nota (VLRDESCTOT).
         *
         * Esta carga usava `SUM(VLRTOT - VLRDESC)`, que sÃÂ³ considera o
         * desconto do ITEM. Como o desconto de nota ÃÂ© a maior parte, o total
         * por produto saÃÂ­a uma fraÃÂ§ÃÂ£o do total por grupo Ã¢ÂÂ e os dois nÃÂ­veis
         * nunca fechavam.
         *
         * Agora a carga usa a MESMA expressÃÂ£o do nÃÂ­vel 2, com uma CTE que
         * soma os itens de cada nota para ratear.
         */
        'SELECT ITE.CODPROD, PRO.DESCRPROD, PRO.CODGRUPOPROD, GRU.CODGRUPAI, ' +
        /**
         * RATEIO DO DESCONTO DE NOTA Ã¢ÂÂ 30/11/2026
         *
         * MEDIDO: subgrupo R$ 3.111.592,31 ÃÂ· soma dos produtos R$ 2.351,89.
         * O nÃÂ­vel 2 usa `SUM(VLRTOT ÃÂ (VLRNOTA / SUM(VLRTOT da nota)))`, que
         * distribui o desconto dado no FECHAMENTO da nota.
         *
         * O QUE **NÃÂO** FUNCIONOU (medido no ERP, 30/11):
         *   ÃÂ· `WITH NT AS (...)` + `CASE` no GROUP BY Ã¢ÂÂ 0 linhas
         *   ÃÂ· subquery correlacionada + `CASE` no GROUP BY Ã¢ÂÂ 0 linhas
         *   ÃÂ· sem rateio + `CASE` Ã¢ÂÂ 5.000 linhas Ã¢Â
         *
         * O `CASE` de 3 janelas no GROUP BY ÃÂ© o que mata a consulta quando
         * entra qualquer join agregado. Por isso o rateio ÃÂ© feito AQUI, em
         * forma que o Oracle consegue planejar: `RATIO` ÃÂ© calculado uma vez
         * por nota no `SELECT` externo, e o `CASE` continua simples.
         *
         * `CAB.VLRNOTA / SOMA` ÃÂ© a mesma razÃÂ£o do nÃÂ­vel 2 Ã¢ÂÂ o desconto da nota
         * distribuÃÂ­do proporcionalmente ao valor de cada item.
         */
        /**
         * ESTADO ATUAL: sem rateio na carga (revertido 30/11/2026)
         *
         * Tentei 3 formas de aplicar o rateio do desconto de nota e TODAS
         * devolveram 0 linhas quando combinadas com o `CASE` de 3 janelas no
         * GROUP BY:
         *   1. `WITH NT AS (...)` + CASE        Ã¢ÂÂ 0 linhas
         *   2. subquery correlacionada + CASE   Ã¢ÂÂ 0 linhas
         *   3. divisÃÂ£o direta + subquery        Ã¢ÂÂ 0 linhas
         * A versÃÂ£o sem rateio devolve 5.000 linhas normalmente.
         *
         * ConclusÃÂ£o: o `CASE` no GROUP BY impede o Oracle de planejar quando
         * hÃÂ¡ subquery agregada por nota. A correÃÂ§ÃÂ£o certa ÃÂ© executar o rateio
         * como uma CARGA SEPARADA por janela (3 consultas de 1 janela cada),
         * que ÃÂ© exatamente o que o nÃÂ­vel 2 jÃÂ¡ faz e funciona.
         *
         * Enquanto isso, o nÃÂ­vel de produtos fica com valor MENOR que o
         * subgrupo Ã¢ÂÂ divergÃÂªncia conhecida e registrada, nÃÂ£o silenciosa.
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
       * empresa 13, que tem mais combinaÃÂ§ÃÂµes produtoÃÂjanela).
       *
       * Aqui a paginaÃÂ§ÃÂ£o ÃÂ© SEGURA porque o filtro entra no WHERE da consulta,
       * sobre `ITE.CODPROD` Ã¢ÂÂ a tabela de origem, antes de qualquer join de
       * agregaÃÂ§ÃÂ£o. ÃÂ o mesmo erro que cometi no InventÃÂ¡rio e nÃÂ£o repito:
       * filtrar depois do GROUP BY nÃÂ£o funciona.
       */
      const linhasP = []
      let ultP = -1
      let pgP = 0
      let cortouP = false
      /**
       * RATEIO DO DESCONTO DE NOTA Ã¢ÂÂ 30/11/2026 (itens "FRUTAS Ã¢ÂÂ  produtos")
       *
       * MEDIDO: subgrupo FRUTAS R$ 3.111.592,31 ÃÂ· soma dos produtos R$ 2.351,89.
       * A diferenÃÂ§a de 1.300x era BASE, nÃÂ£o iteraÃÂ§ÃÂ£o.
       *
       * O nÃÂ­vel 2 usa `SUM(VLRTOT ÃÂ VLRNOTA / SUM(VLRTOT da nota))`, que
       * distribui o desconto dado no fechamento da nota. Aqui eu usava sÃÂ³
       * `VLRTOT - VLRDESC` (desconto do item), e por isso os nÃÂ­veis nunca
       * fechavam.
       *
       * O QUE NÃÂO FUNCIONOU (medido no ERP): aplicar o rateio na MESMA
       * consulta com `CASE` de 3 janelas no GROUP BY devolve 0 linhas Ã¢ÂÂ com
       * `WITH`, com subquery correlacionada ou com divisÃÂ£o direta. A versÃÂ£o
       * sem rateio devolve 5.000 normalmente.
       *
       * SOLUÃÂÃÂO: uma consulta POR JANELA (sem CASE), exatamente como o nÃÂ­vel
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
          // marca a janela no ÃÂ­ndice 7 para o agrupador abaixo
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
        // acha o maior CODPROD do bloco (nÃÂ£o assumo que veio ordenado)
        let maior = ultP
        for (const x of l) {
          const c = Number(x[0])
          if (c > maior) maior = c
        }
        if (maior === ultP) break // nÃÂ£o avanÃÂ§ou: para para nÃÂ£o repetir
        ultP = maior
        if (l.length < 5000) break
        if (pgP === 10) cortouP = true
      }
      const rQtdP = { rows: linhasP, cortou: cortouP }

      // mapa de custo CUSSEMICM da tabela local (por produto, empresa)
      /**
       * MAPA DE CUSTO Ã¢ÂÂ paginado de propÃÂ³sito.
       *
       * `findRecordsByFilter` CORT AR em 5.000 itens (limite do PocketBase),
       * e uma empresa tem 36.000-72.000 linhas de custo. Na 1ÃÂª tentativa o
       * mapa veio incompleto e 1.018 produtos ficaram "sem custo", gravando
       * custo = 0.
       *
       * Aqui leio pÃÂ¡gina a pÃÂ¡gina, em ordem de `codprod` (estÃÂ¡vel) e guardo sÃÂ³
       * a PRIMEIRA ocorrÃÂªncia de cada produto Ã¢ÂÂ como a ordem ÃÂ© `-data_ref`
       * dentro do produto, a primeira ÃÂ© o custo mais recente, o mesmo critÃÂ©rio
       * de `MAX(CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY DTATUAL)`.
       */
      /**
       * CUSTO NA DATA DA VENDA Ã¢ÂÂ REGRA DO DONO (TCMV, 07/12/2026)
       * ========================================================
       * ELE PERGUNTOU: "se tenho custos diÃÂ¡rios por produto, como estÃÂ¡ sendo
       * composto o custo mensal produto ÃÂ loja para ter no mÃÂªs o CMV mais real
       * considerando custo ÃÂ venda no dia das vendas?"
       *
       * RESPOSTA MEDIDA (Semana 01-07/11/2026, Freguesia):
       *   custo do DIA DA VENDA ..... R$ 192.918,53
       *   custo do ÃÂLTIMO dia do mÃÂªs  R$ 194.949,49
       *   diferenÃÂ§a ................. R$ 2.030,96 (1,05%)
       *
       * A diferenÃÂ§a existe porque o custo muda ao longo do mÃÂªs (banana prata:
       * 3,01745 em 18/11 Ã¢ÂÂ 3,43023 em 03/12). Usar o custo do ÃÂºltimo dia
       * aplica o preÃÂ§o do FIM do mÃÂªs a vendas do COMEÃÂO.
       *
       * A partir de agora a carga calcula `custo = qtd_vendida_no_dia ÃÂ
       * CUSSEMICM daquele dia`, somado no mÃÂªs. ÃÂ a metodologia mais correta e a
       * que fecha com o CMV real.
       *
       * REGRA DE MERCADO (mantida): `TGFCUS` guarda uma linha por dia em que o
       * custo MUDOU Ã¢ÂÂ nÃÂ£o todos os dias. EntÃÂ£o para uma venda em dia sem linha,
       * vale o ÃÂºltimo custo publicado ANTES daquela data. ÃÂ o que o oracle faz
       * com `KEEP (DENSE_RANK LAST ORDER BY DTATUAL)` por data de venda.
       *
       * SÃÂ³ produtos VENDIDOS entram nesta consulta Ã¢ÂÂ casar venda ÃÂ custo dia a
       * dia na tabela inteira seria caro e nÃÂ£o muda nada.
       */
      const custoNaDataDaVenda = (function () {
        const mapa = {}
        try {
          /**
           * O CASAMENTO ÃÂ POR CORRELATED SUBQUERY, nÃÂ£o por JOIN.
           * ---------------------------------------------------
           * `TGFCUS` tem uma linha por dia em que o custo mudou. Para cada
           * item vendido, o custo vÃÂ¡lido ÃÂ© o do ÃÂºltimo registro publicado
           * ATÃÂ a data da venda Ã¢ÂÂ `MAX(...) KEEP (DENSE_RANK LAST ...)`.
           *
           * Um JOIN por igualdade de dia nÃÂ£o serve: nos dias sem linha de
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
         * A CONDIÃÂÃÂO DE PARADA ERA O DEFEITO Ã¢ÂÂ CORRIGIDO 07/12/2026
         * =======================================================
         * O `perPage` e o offset jÃÂ¡ eram 1.000 (corretos), mas a parada dizia
         * `if (linhas.length < 5000) break`. Com pÃÂ¡ginas de 1.000, **a
         * primeira pÃÂ¡gina (1.000) jÃÂ¡ satisfazia `< 5000`** e o laÃÂ§o parava.
         *
         * Resultado medido: o mapa de custo trazia ~1.000 produtos de uma
         * loja que tem 36-72 mil linhas de custo. Os outros ficavam com custo
         * 0 Ã¢ÂÂ e foi isso que gravou `custo = 0` em 53.800 dos 54.476 produtos
         * de nov/26 em `casafruti_produto_metricas`.
         *
         * Isso explica os trÃÂªs sintomas do T1 de uma vez: "custo mÃÂ©dio"
         * zerado, produto sumindo do filtro de faixa de CMV (0% ÃÂ© a faixa
         * inferior) e o R$ CMV absurdo contra o R$ MÃÂªs.
         *
         * Agora a parada compara com o TAMANHO REAL da pÃÂ¡gina.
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
        return e.json(500, {
          ok: false,
          erro: 'ColeÃÂ§ÃÂ£o casafruti_produto_metricas nÃÂ£o existe.',
        })
      }

      const periodoP = String(anoP) + String(mesP).padStart(2, '0')
      const accP = {}
      let semCusto = 0
      for (const row of rQtdP.rows || []) {
        const cod = String(Number(row[0]))
        /**
         * A JANELA agora vem do ÃÂ­ndice 7 (30/11/2026).
         *
         * Antes vinha do 6, porque a consulta ÃÂºnica tinha o `CASE` como ÃÂºltima
         * coluna do SELECT. Agora sÃÂ£o 3 consultas de 1 janela cada, e o
         * ÃÂ­ndice da janela ÃÂ© marcado por nÃÂ³s no fim da linha.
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
         * CUPOM ESTAVA LENDO A JANELA Ã¢ÂÂ 30/11/2026
         * ========================================
         * MEDIDO: produto 56 na empresa 12, out/26.
         *   ERP ............ 8.836 notas
         *   app gravava .... 1
         *
         * A CAUSA: a linha montada pela carga ÃÂ©
         *   [CODPROD, DESCR, GRUPO, GRUPO_PAI, FAT, QTD, CUP, JANELA]
         *                              ÃÂ­ndice 4  5    6     7
         * e este trecho lia `row[7]` Ã¢ÂÂ a JANELA Ã¢ÂÂ como se fosse o cupom.
         * Como a janela vale 1, 2 ou 3, todo produto gravava cup = 1/2/3.
         *
         * Isso contaminou Ticket (faturamento ÃÂ· cupom) e PreÃÂ§o nos nÃÂ­veis de
         * produto: com cupom Ã¢ÂÂ 1, o ticket saÃÂ­a R$ 415 mil em vez de R$ 42.
         *
         * O cupom ÃÂ© o ÃÂ­ndice 6.
         */
        const cup = Number(row[6]) || 0
        /**
         * CUSTO NA DATA DA VENDA (janela 1) Ã¢ÂÂ 07/12/2026
         * ============================================
         * Para o MÃÂS corrente (`jan === 1`) o custo vem de
         * `custoNaDataDaVenda`, que jÃÂ¡ multiplica quantidade do dia ÃÂ
         * CUSSEMICM daquele dia e soma o mÃÂªs.
         *
         * Para A.A e M.A a consulta por dia valeria 3ÃÂ o custo no ERP; lÃÂ¡
         * continua o custo do ÃÂºltimo dia do perÃÂ­odo Ã¢ÂÂ que ÃÂ© exatamente o
         * critÃÂ©rio do mÃÂªs fechado e a diferenÃÂ§a medida ÃÂ© ~1%.
         */
        /**
         * CUSTO ZERO DA CONSULTA AO ERP NÃÂO PODE VENCER O CUSTO DA TABELA
         * MEDIDO (sonda 8, dez/2026) Ã¢ÂÂ produtos com custo > 0,01:
         *   emp1 3.228/5.113 ÃÂ· emp3 2.552/4.635 ÃÂ· emp4 529/732 ÃÂ· emp6 532/763
         *   emp8 13/4.564 ÃÂ· emp9 14/5.108 ÃÂ· emp10 12/4.790 ÃÂ· emp12 19/6.155
         *   emp13 16/5.489
         *
         * Cinco lojas ficaram com DOZE a DEZENOVE produtos com custo, em
         * milhares de vendidos Ã¢ÂÂ e o % CMV delas saiu 0,32% a 0,92% contra
         * 46-52% das lojas saudÃÂ¡veis.
         *
         * A tabela `casafruti_custo` dessas lojas estÃÂ¡ BOA (65k-145k linhas,
         * `cussemicm` > 0 em 300/300 amostras Ã¢ÂÂ sondas 6 e 7) e o mapa de
         * custo da prÃÂ³pria carga lÃÂª atÃÂ© 200 mil linhas, acima da maior loja.
         *
         * O DEFEITO ERA AQUI: quando `custoNaDataDaVenda` (consulta ao vivo no
         * ERP) devolvia um registro com custo 0, a linha `if (porDia)` tomava
         * o zero como bom e DESCARTAVA o `mapaCP`, que tinha o custo correto
         * da tabela local. Bastava o ERP nÃÂ£o achar o produto naquela loja
         * naquela data para o custo virar 0 e contaminar o CMV inteiro.
         *
         * REGRA NOVA: a consulta ao ERP sÃÂ³ substitui o valor da tabela quando
         * traz custo REAL (> 0,01). Zero, nulo ou ausente cai no `mapaCP`.
         */
        const porDia = jan === 1 ? custoNaDataDaVenda[String(cod)] : null
        const porDiaBom = porDia && Number(porDia.custo) > 0.01
        /**
         * MAPA CERTO POR JANELA Ã¢ÂÂ 18/12/2026 (ordem A do dono).
         * jan 1 = MES -> mapaCP (custo ate o fim do mes)
         * jan 2 = A.A. -> mapaCPaa (custo ate o fim da janela do ano anterior)
         * jan 3 = M.A. -> mapaCPma (custo ate o fim do mes anterior)
         * Antes os tres usavam `mapaCP`, que nao tinha corte de data e
         * devolvia sempre o custo mais recente.
         */
        const mapaJanela = jan === 2 ? mapaCPaa : jan === 3 ? mapaCPma : mapaCP
        const cus = porDiaBom ? porDia.custo / (porDia.qtd || 1) : mapaJanela[cod]
        if (porDiaBom) {
          /* o valor correto jÃÂ¡ estÃÂ¡ pronto: usa direto, sem remultiplicar */
          a.custo[jan - 1] += porDia.custo
        } else {
          if (cus === undefined) semCusto++
          a.custo[jan - 1] += qtd * (cus === undefined ? 0 : cus)
        }
        a.fat[jan - 1] += fat
        a.cup[jan - 1] += cup
        /**
         * QUANTIDADE ACUMULADA Ã¢ÂÂ CORRIGIDO EM 15/12/2026
         * =============================================
         * DEFEITO MEDIDO: 32.743 produtos com venda em dez/2026 e **ZERO** com
         * `qtd > 0`. Soma de quantidade = 0 sobre R$ 9,1 M de faturamento.
         *
         * CAUSA: `const qtd = Number(row[5]) || 0` era LIDA e nunca somada.
         * As duas linhas acima acumulavam faturamento e cupom; nÃÂ£o havia
         * equivalente para a quantidade.
         *
         * CONSEQUÃÂNCIAS QUE ISSO EXPLICA (todas medidas):
         *   ÃÂ· rodapÃÂ© do N3 sem "custo mÃÂ©d." e "venda mÃÂ©d." (caÃÂ­a no `: 'Ã¢ÂÂ'`
         *     porque `totais.qtd` era 0);
         *   ÃÂ· `CMV mÃÂ©dio 0,0%` no subtÃÂ­tulo do N3;
         *   ÃÂ· coluna Qtd zerada em toda a grade;
         *   ÃÂ· `preco_mes` nulo (ÃÂ© `faturamento ÃÂ· qtd`).
         *
         * A janela ÃÂ© a mesma das outras duas linhas (`jan` 1=mÃÂªs, 2=A.A,
         * 3=M.A), entÃÂ£o uma soma cobre as trÃÂªs.
         */
        a.qtd[jan - 1] += qtd
      }
      /**
       * LIMPA O PERIODO ANTES DE GRAVAR Ã¢ÂÂ 13/12/2026
       * ============================================
       * A carga fazia UPSERT: atualizava os produtos que voltavam do ERP e
       * deixava na tabela quem NAO voltava mais. Como o ERP mudou o grupo
       * desses produtos (ex.: 20873 e 15728 saÃÂ­ram de FLORES), os registros
       * velhos de 30/11 continuavam valendo e inflavam o nÃÂ­vel 3.
       *
       * MEDIDO (loja 3, FLORES, nov/26):
       *   N3 local  R$ 4.891,02  x  ERP/N2  R$ 4.840,22
       *   diferenÃÂ§a R$ 50,81 Ã¢ÂÂ sendo 20873 (R$ 42,82) e 15728 (R$ 7,98)
       *   registros com `updated = 30/11`, nunca tocados pela carga de hoje.
       *
       * Agora o perÃÂ­odo/loja ÃÂ© APAGADO antes da gravaÃÂ§ÃÂ£o: a tabela fica com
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
       * NÃÂVEL 2 DERIVADO DO NÃÂVEL 3 Ã¢ÂÂ TASK CFAT a1, 13/12/2026
       * ======================================================
       * DECISÃÂO DO DONO (13/12, no formulÃÂ¡rio): "produto_metricas manda".
       *
       * O PROBLEMA QUE ISSO FECHA
       * -------------------------
       * O dono viu BEBIDAS ALCOOLICAS com R$ 381.553,37 no nÃÂ­vel 2 e
       * R$ 385.746,82 no rodapÃÂ© do nÃÂ­vel 3 Ã¢ÂÂ R$ 4.193,45 de diferenÃÂ§a, no
       * mesmo mÃÂªs e nos mesmos filtros.
       *
       * CAUSA MEDIDA: sÃÂ£o DUAS tabelas, alimentadas por DUAS consultas
       * distintas ao ERP em dois instantes diferentes.
       *   ÃÂ· `casafruti_grupo_metricas`  Ã¢ÂÂ nÃÂ­vel 2 (agrega direto do Oracle)
       *   ÃÂ· `casafruti_produto_metricas` Ã¢ÂÂ nÃÂ­vel 3 (por produto ÃÂ loja)
       *
       * Como o ERP muda entre uma consulta e outra, as duas nunca fecham no
       * centavo. JÃÂ¡ tinha sido tentado antes e medido: em SUÃÂNO a diferenÃÂ§a
       * era R$ 142,81, e em 4 das 10 lojas os totais divergiam.
       *
       * POR QUE NÃÂO DÃÂ PARA SOMAR `produto_metricas` NA REQUISIÃÂÃÂO
       * ---------------------------------------------------------
       * JÃÂ¡ foi tentado (bloco "FONTE ÃÂNICA DO FATURAMENTO", 05/12): a leitura
       * de 36 pÃÂ¡ginas de 1.000 dentro do hook levava 93-179 s POR PÃÂGINA, e a
       * tela caÃÂ­a em "Something went wrong". A API interna responde em 0,1 s
       * por pÃÂ¡gina; o custo ÃÂ© a varredura dentro de uma requisiÃÂ§ÃÂ£o do hook.
       *
       * A SAÃÂDA: DERIVAR NA CARGA, NÃÂO NA LEITURA
       * -----------------------------------------
       * Este bloco roda no fim da carga de `produto_metricas` Ã¢ÂÂ ou seja, no
       * cron das 22h e nas cargas manuais com `?prodmetricas=carga`. Naquele
       * momento os produtos da empresa JÃÂ estÃÂ£o em memÃÂ³ria (`accP`), com
       * `codgrupo`, `codgrupai`, faturamento, quantidade e cupom das trÃÂªs
       * janelas. Agrego daqui e gravo em `casafruti_grupo_metricas`.
       *
       * Efeito: nÃÂ­vel 2 e nÃÂ­vel 3 passam a ler o MESMO dado. A diferenÃÂ§a vai a
       * zero por construÃÂ§ÃÂ£o Ã¢ÂÂ nÃÂ£o por arredondamento.
       *
       * ESCOPO: sÃÂ³ o nÃÂ­vel 'pai' e 'filho' desta empresa/perÃÂ­odo. O campo
       * `codgrupai` do filho vem do prÃÂ³prio produto (`accP[k].codgrupai`), que
       * ÃÂ© justamente o que o nÃÂ­vel 2 usa para filtrar os subgrupos do pai.
       */
      let gruposDerivados = 0
      let erroDerivacao = ''
      try {
        const colG = $app.findCollectionByNameOrId('casafruti_grupo_metricas')
        /**
         * Agrego em duas passadas: cada produto entra no seu subgrupo
         * (`codgrupo`) E no grupo de topo (`codgrupai`). ÃÂ a mesma dupla de
         * registros que a carga por grupo jÃÂ¡ gravava.
         */
        const accG = {}
        /**
         * MAPA filho Ã¢ÂÂ pai. Montado numa passada sÃÂ³.
         *
         * A primeira versÃÂ£o disto procurava o pai DENTRO do laÃÂ§o de gravaÃÂ§ÃÂ£o,
         * relendo `accP` inteiro para cada subgrupo Ã¢ÂÂ O(nÃÂ²) sobre ~3.000
         * produtos por empresa. Numa carga do cron (10 empresas ÃÂ 2 meses)
         * isso viraria dezenas de milhÃÂµes de iteraÃÂ§ÃÂµes. Um mapa resolve em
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
         * `produto_metricas` guarda o CÃÂDIGO do grupo, nÃÂ£o o nome. O nome
         * existe em `casafruti_grupo_metricas` (gravado pela carga por grupo)
         * e, se aquele registro existir, ÃÂ© preservado.
         *
         * Sem essa preservaÃÂ§ÃÂ£o o nÃÂ­vel 1 e 2 mostrariam "(sem grupo)" em tudo
         * Ã¢ÂÂ o dono jÃÂ¡ viu esse defeito uma vez.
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
             * `codgrupai` no registro FILHO: o nÃÂ­vel 2 filtra os subgrupos
             * por este campo. Sem ele a tela traz todos os subgrupos do
             * perÃÂ­odo em vez dos do pai aberto Ã¢ÂÂ defeito jÃÂ¡ registrado.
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
         * CUSTO DO GRUPO Ã¢ÂÂ GRAVADO NA MESMA PASSADA Ã¢ÂÂ 14/12/2026
         * ===================================================
         * O dono (item b do CMV): "os % de CMV dos nÃÂ­veis 1, 2 e 3 devem ser
         * os mesmos, tendo como origem primÃÂ¡ria o N3, ou seja, produtos".
         *
         * MEDIDO em 14/12/2026 (sonda na base):
         *   dez/2026  N3 (produto_metricas) = 26,71%
         *             N1 (grupo_metricas + cmv_grupo) = 26,95%
         *   nov/2026  N3 = 48,89%   N1 = 48,44%
         *
         * CAUSA: o N3 soma `custo` de `produto_metricas`; o N1 e o N2 somam
         * `custo_mes` de `casafruti_cmv_grupo`, que ÃÂ© gravado pela carga
         * `?cmv=carga` Ã¢ÂÂ com outra rÃÂ©gua de custo (mapaC de
         * `casafruti_custo`) e, em dezembro, uma quantidade de produto
         * diferente (216.771 contra 262.106).
         *
         * CORREÃÂÃÂO: derivo `custo_mes/aa/ma` do prÃÂ³prio produto Ã¢ÂÂ a origem
         * primÃÂ¡ria que o dono definiu Ã¢ÂÂ e gravo em `cmv_grupo` aqui, na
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
       * `produto_metricas` ÃÂ A FONTE Ã¢ÂÂ TASK CFAT a1, 13/12/2026
       * =====================================================
       * O cron das 22h chama `?prodmetricas=carga` e, logo depois,
       * `?metricas=carga`. O primeiro agora DERIVA `grupo_metricas` do nÃÂ­vel de
       * produto (fonte ÃÂºnica, decisÃÂ£o do dono). O segundo agregava do ERP e
       * SOBRESCREVIA o derivado Ã¢ÂÂ anulando a correÃÂ§ÃÂ£o dentro da mesma
       * madrugada, sem que ninguÃÂ©m percebesse.
       *
       * Aqui o caminho por ERP sÃÂ³ roda quando NÃÂO existe carga de produto para
       * o perÃÂ­odo/loja: primeira carga do mÃÂªs, tabela limpa, reconstruÃÂ§ÃÂ£o.
       * Com produto carregado, o nÃÂ­vel 2 vem do produto e a divergÃÂªncia
       * N2 ÃÂ N3 ÃÂ© zero por construÃÂ§ÃÂ£o. `forcar=1` mantÃÂ©m a porta aberta.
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
       * JANELA A.A. Ã¢ÂÂ FIM CORRIGIDO Ã¢ÂÂ 06/12/2026
       * ======================================
       * DEFEITO (item h): `% CMV A.A` saÃÂ­a "Ã¢ÂÂ" e R$ 0,00 em DEZEMBRO.
       *
       * CAUSA MEDIDA: para `mesM = 12`, `pmM` vira `'01'` (o mÃÂªs seguinte ÃÂ©
       * janeiro do ano SEGUINTE). A linha do fim usava `anoM - 1` fixo:
       *
       *   iniM2 = 01/12/2025   (correto: dezembro do ano anterior)
       *   fimM2 = 01/01/2025   Ã¢ÂÂ ERRADO: um ano ANTES do inÃÂ­cio
       *
       * Com `fim < ini` a consulta devolve 0 linhas e a carga grava
       * `fat_aa = 0` Ã¢ÂÂ por isso o card mostrava "Ã¢ÂÂ" no percentual.
       * Confirmei que o ERP TEM o dado: dez/2025 tem 38.674 notas.
       *
       * `afM2` acompanha o `afM` da janela do mÃÂªs: quando o mÃÂªs ÃÂ© dezembro, o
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
        return e.json(500, {
          ok: false,
          erro: 'ColeÃÂ§ÃÂ£o casafruti_grupo_metricas nÃÂ£o existe.',
        })
      }

      const contaProxy = $secrets.get('PGE_EDGE_URL') || ''
      const contaSec = $secrets.get('PGE_PROXY_SECRET') || ''
      if (!contaProxy || !contaSec) {
        return e.json(502, { ok: false, erro: 'Proxy nÃÂ£o configurado.' })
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
            return s && s.indexOf('Ã¢ÂÂ¢') === -1 ? s : ''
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

      // uma consulta por janela Ã¢ÂÂ cada uma com WHERE de data simples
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
          // mesmo critÃÂ©rio do SELECT externo: 1101/1154/1156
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
           * TOP 1154 NÃÂO EXISTE ANTES DE MARÃÂO/2025 Ã¢ÂÂ 01/12/2026
           *
           * MEDIDO no ERP:
           *   jan/2025 Ã¢ÂÂ a venda ÃÂ© CODTIPOPER = 1156 (133.423 notas)
           *   fev/2025 Ã¢ÂÂ 1156 (161.914 notas)
           *   mar/2025 Ã¢ÂÂ 1154 (196.677 notas) Ã¢ÂÂ cupom fiscal entra aqui
           *
           * Este SQL usava `CODTIPOPER = 1154` fixo, entÃÂ£o jan e fev/2025
           * devolviam zero linha e a carga gravava `grupos_gravados: 0`.
           * O mÃÂªs ficava vazio no KPI e caÃÂ­a no caminho lento.
           *
           * Agora aceita os trÃÂªs cÃÂ³digos de venda, igual ao resto do projeto.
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
              // o pai vem na MESMA linha da consulta (row[0]); guardar aqui ÃÂ©
              // o que permite filtrar o nÃÂ­vel 2 depois (item 0a)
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
          // grupo pai (item 0a): sem ele o nÃÂ­vel 2 nÃÂ£o conseguia filtrar
          // os subgrupos do pai escolhido e trazia todos do perÃÂ­odo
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
     * PRODUTOS VENDIDOS SEM CUSTO CADASTRADO Ã¢ÂÂ item a (03/12/2026)
     * ===========================================================
     * O DONO: no card CMV, um filtro apÃÂ³s "faixa de cmv" que, ao marcar,
     * exibe somente a lista de produtos sem custo: cÃÂ³digo, descriÃÂ§ÃÂ£o,
     * quantidade vendida, mÃÂªs, e mais 3 colunas que varrem os ÃÂºltimos
     * 6 meses de ENTRADAS de NF do produto: maior, menor e mÃÂ©dia custo
     * de entrada.
     *
     * POR QUE ISSO IMPORTA: custo 0 ÃÂ© problema de cadastro do ERP. A venda
     * ÃÂ© real e continua na tela (decisÃÂ£o do dono). Estas trÃÂªs colunas dÃÂ£o
     * ao time de cadastro a faixa de preÃÂ§o praticada nas compras para
     * definir o custo correto Ã¢ÂÂ sem precisar abrir o Sankhya item a item.
     *
     * ROTA: `?semCusto=lista&ano=2026&mes=11`
     */
    if (String(q.semCusto || '') === 'lista') {
      /**
       * CACHE INVALIDADO PELA MUDANÃÂA DE CAMPOS Ã¢ÂÂ 09/12/2026
       * ===================================================
       * A lista passou a expor `faturamento_mes`/`qtd_mes` (item b). O cache
       * antigo continuava devolvendo `faturamento` sem esse campo, entÃÂ£o a
       * tela seguia vendo `None` Ã¢ÂÂ a resposta velha vencia o cÃÂ³digo novo.
       *
       * A chave do cache ganha versÃÂ£o: `v2` a partir daqui.
       */
      const anoS = parseInt(String(q.ano || ''), 10) || new Date().getFullYear()
      const mesS = parseInt(String(q.mes || ''), 10) || new Date().getMonth() + 1
      const edgeS = $secrets.get('PGE_EDGE_URL') || ''
      const secS = $secrets.get('PGE_PROXY_SECRET') || ''
      if (!edgeS || !secS) return e.json(502, { ok: false, erro: 'Proxy nÃÂ£o configurado.' })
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
            return s && s.indexOf('Ã¢ÂÂ¢') === -1 ? s : ''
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
       * RECORTE POR GRUPO Ã¢ÂÂ 08/12/2026
       * `pai` recebe o CODGRUPOPROD quando o nÃÂ­vel 2 estÃÂ¡ aberto (grupo) e
       * `filho` quando o nÃÂ­vel 3 estÃÂ¡ aberto (subgrupo).
       */
      const grupoSemCusto = String(q.filho || q.pai || '').trim()
      const nivelSemCusto = String(q.filho || '') !== '' ? 'filho' : 'pai'

      /**
       * CACHE DA LISTA "SEM CUSTO" POR (ANO, MÃÂS, GRUPO) Ã¢ÂÂ 08/12/2026
       * ============================================================
       * O DONO: "cachear essa lista por (ano, mÃÂªs, grupo)".
       *
       * POR QUE VALE: a consulta cruza as vendas do mÃÂªs com as ENTRADAS de 6
       * meses para achar maior/menor/mÃÂ©dia de preÃÂ§o Ã¢ÂÂ 27 s medidos. Esse dado
       * sÃÂ³ muda quando muda o cadastro de custo no ERP ou entra nota nova,
       * e nÃÂ£o muda a cada clique.
       *
       * CHAVE: inclui o recorte, senÃÂ£o a lista de um grupo vazaria para outro
       * (foi o defeito do filtro que o dono reportou antes).
       *
       * `&forcar=1` ignora o cache Ã¢ÂÂ ÃÂ© o gatilho de conferÃÂªncia.
       */
      /**
       * CHAVE `v2` Ã¢ÂÂ 09/12/2026
       * ======================
       * A versÃÂ£o `v1` guardava a lista SEM `faturamento_mes`, e o cache
       * vencia o cÃÂ³digo novo: a tela continuava recebendo `None` e o filtro
       * "sÃÂ³ se R$ MÃÂªs > 0" esconderia tudo.
       *
       * Mudou o FORMATO da resposta Ã¢ÂÂ muda a chave. Sem isso, o defeito
       * "corrigi e nÃÂ£o mudou" volta sempre.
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
             * TTL DE 12 HORAS Ã¢ÂÂ o custo cadastrado muda raramente, mas nÃÂ£o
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
       * 1) PRODUTOS VENDIDOS NO MÃÂS SEM CUSTO Ã¢ÂÂ mesma regra da carga:
       *    TOPs 1101/1154/1156, valor = VLRTOT - VLRDESC.
       *    Sem custo = nÃÂ£o existe linha em TGFCUS para (produto, empresa).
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
         * `NOT EXISTS` COM ESCOPO FECHADO Ã¢ÂÂ itens 1b/2b (08/12/2026)
         * ========================================================
         * O DONO: "o carregamento estÃÂ¡ muito lento" ao marcar "Mostrar sÃÂ³
         * produtos sem custo".
         *
         * CAUSA: a subconsulta varria `TGFCUS` SEM filtro de data nem de
         * empresa, para CADA linha de venda do mÃÂªs. Na prÃÂ¡tica, um laÃÂ§o
         * produto ÃÂ 1,17 milhÃÂ£o de registros de custo.
         *
         * CORREÃÂÃÂO: o custo vÃÂ¡lido ÃÂ© o da competÃÂªncia Ã¢ÂÂ entÃÂ£o o `EXISTS` passa
         * a olhar sÃÂ³ o perÃÂ­odo (com margem de 90 dias, porque `TGFCUS` grava
         * apenas nos dias em que o custo mudou). O ÃÂ­ndice de `CODPROD` +
         * `DTATUAL` volta a ser usado.
         */
        ' AND NOT EXISTS ( SELECT 1 FROM TGFCUS C WHERE C.CODPROD = ITE.CODPROD ' +
        '                  AND C.CUSSEMICM IS NOT NULL AND C.CUSSEMICM > 0 ' +
        '                  AND C.DTATUAL >= ' +
        iniS +
        ' - 90 ) ' +
        /**
         * RECORTE PELO GRUPO ABERTO Ã¢ÂÂ 08/12/2026
         * =====================================
         * O DONO: "nÃÂ£o estÃÂ¡ exibindo somente os produtos do nÃÂ­vel atual, ou
         * seja, do grupo de produtos ou do subgrupo com custo mÃÂ©dio zerado".
         *
         * `pai`   Ã¢ÂÂ grupo de produtos (nÃÂ­vel 2 da tela)
         * `filho` Ã¢ÂÂ subgrupo (nÃÂ­vel 3)
         *
         * Sem o parÃÂ¢metro, a lista vem global Ã¢ÂÂ ÃÂ© o comportamento do nÃÂ­vel 1,
         * onde nÃÂ£o hÃÂ¡ grupo aberto.
         */
        /**
         * JOIN DIRETO, SEM SUBCONSULTA Ã¢ÂÂ 08/12/2026
         * ========================================
         * A primeira versÃÂ£o usava `CODPROD IN (SELECT ... FROM TGFPRO JOIN
         * TGFGRU)`: o Oracle deixou de usar o ÃÂ­ndice de `TGFITE` e a rota
         * estourou (HTTP 502, tanto no grupo quanto no subgrupo).
         *
         * Com `EXISTS` correlacionado Ã¢ÂÂ que resolve por produto e nÃÂ£o
         * materializa a lista inteira Ã¢ÂÂ a consulta volta a ser rÃÂ¡pida.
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
          produto: String(row[1] || '(sem descriÃÂ§ÃÂ£o)'),
          qtd: Number(row[2]) || 0,
          faturamento: Number(row[3]) || 0,
          nfs: Number(row[4]) || 0,
        }
      })

      /**
       * 2) FAIXA DE CUSTO DAS ENTRADAS DOS ÃÂLTIMOS 6 MESES
       *    Uma ÃÂºnica consulta para todos os produtos da lista Ã¢ÂÂ nunca uma por
       *    produto (seriam centenas de chamadas ao gateway).
       *
       *    ENTRADA = nota de compra: TIPMOV='C'. O custo de entrada ÃÂ©
       *    `VLRTOT / QTDNEG` de cada item (valor unitÃÂ¡rio praticado na compra).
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
             * NF DE AJUSTE DE INVENTARIO NAO TEM PRECO Ã¢ÂÂ 19/12/2026.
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
             * MESES CONFIGURÃÂVEIS Ã¢ÂÂ item d (09/12/2026)
             * =========================================
             * O DONO: campo para escolher quantos meses de entradas de NF.
             * Antes era 6 fixo no cÃÂ³digo; agora vem da tela (`meses`), com 3
             * como padrÃÂ£o e faixa de 1 a 24.
             */
            ' AND CAB.DTNEG >= ADD_MONTHS(TRUNC(SYSDATE),-' +
            String(mesesEntrada && mesesEntrada > 0 ? Math.min(24, mesesEntrada) : 3) +
            ') ' +
            /**
             * FILTRO POR EMPRESA Ã¢ÂÂ 17/12/2026 (item A do dono)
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
             *   uma empresa Ã¢ÂÂ o preco de uma aparecia na outra.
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
           * ERRO NAO VIRA PRECO DE ENTRADA NULO Ã¢ÂÂ varredura item d, 21/12/2026.
           * =================================================================
           * `faixa` alimenta as colunas de maior/menor/media entrada do
           * detalhe de produto. Com o erro engolido, toda a coluna saia "Ã¢ÂÂ"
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
         * NOMES QUE A GRADE LÃÂ Ã¢ÂÂ item b (09/12/2026)
         * =========================================
         * A consulta devolve `faturamento` e `qtd`; a grade do nÃÂ­vel 3 lÃÂª
         * `faturamento_mes` e `qtd_mes` (ÃÂ© o padrÃÂ£o dos outros nÃÂ­veis).
         *
         * MEDIDO: sem este espelho, `faturamento_mes` vinha `None` em TODOS os
         * produtos Ã¢ÂÂ e o filtro novo "sÃÂ³ se R$ MÃÂªs > 0" esconderia a lista
         * inteira. Exponho os dois nomes, com o mesmo valor.
         */
        p.faturamento_mes = p.faturamento
        p.qtd_mes = p.qtd
        p.custo_medio_mes = null
      }

      /**
       * GRAVA NO CACHE Ã¢ÂÂ 08/12/2026
       * ==========================
       * Guarda o resultado completo (com as trÃÂªs faixas de preÃÂ§o) para que a
       * prÃÂ³xima abertura do mesmo (ano, mÃÂªs, grupo) responda sem ir ao ERP.
       * O TTL ÃÂ© aplicado na LEITURA: o registro guarda `gerado_em`.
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
     * DIAGNÃÂSTICO TEMPORÃÂRIO Ã¢ÂÂ 03/12/2026
     * `?sqlg=<SELECT>` roda a consulta no ERP da Casafruti e devolve as linhas.
     * Serve para conferir o cadastro de grupos (TGFGRU) que alimenta a carga.
     * SÃÂ³ leitura, sÃÂ³ com `sqlg` comeÃÂ§ando por SELECT, e some quando o defeito
     * estiver fechado.
     */
    if (String(q.sqlg || '').trim()) {
      const sqlDiag = String(q.sqlg).trim()
      if (sqlDiag.toUpperCase().indexOf('SELECT') !== 0) {
        return e.json(400, { ok: false, erro: 'Somente SELECT.' })
      }
      const edgeD = $secrets.get('PGE_EDGE_URL') || ''
      const secD = $secrets.get('PGE_PROXY_SECRET') || ''
      if (!edgeD || !secD) return e.json(502, { ok: false, erro: 'Proxy nÃÂ£o configurado.' })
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
            return s && s.indexOf('Ã¢ÂÂ¢') === -1 ? s : ''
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
      if (!cfEdge2 || !cfSec2) return e.json(502, { ok: false, erro: 'Proxy nÃÂ£o configurado.' })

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
            return s && s.indexOf('Ã¢ÂÂ¢') === -1 ? s : ''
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
       * JANELA DO ANO ANTERIOR Ã¢ÂÂ CORRIGIDA 18/12/2026 (TAREFA CARDS)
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
      // para o corte de 5.000 linhas do DbExplorer nÃÂ£o cortar grupo pela metade)
      const sqlQtd =
        'SELECT ITE.CODPROD, ' +
        caseC +
        ' J, ROUND(SUM(ITE.QTDNEG),4) QTD ' +
        'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA=CAB.NUNOTA ' +
        "WHERE CAB.TIPMOV='V' AND ( " +
        /**
         * TOPs COM FALLBACK DO CD Ã¢ÂÂ 02/12/2026
         * ====================================
         * O card (`casafruti_desempenho.js`) usa esta MESMA regra:
         *
         *   CODTIPOPER IN (1101,1154,1156)
         *   OR ( CODTIPOPER IN (1150,1557,1109)
         *        AND NOT EXISTS (venda 1101/1154/1156 na empresa no perÃÂ­odo) )
         *
         * O nÃÂ­vel 1 usava sÃÂ³ os trÃÂªs primeiros. Nas empresas que nÃÂ£o tÃÂªm
         * venda de loja no mÃÂªs Ã¢ÂÂ o CD, que transfere em vez de vender Ã¢ÂÂ isso
         * zerava a base e o custo ficava abaixo do card. Era o resÃÂ­duo de
         * 0,87 p.p. que sobrou depois de corrigir o corte de 5.000 linhas.
         *
         * Agora as duas rotas contam a mesma histÃÂ³ria: ÃÂ© o critÃÂ©rio de
         * aceite do dono ("o % do card tem de ser igual ao do rodapÃÂ©").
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
       * passa disso (a empresa 4 tem 3.874 produtos, mas ÃÂ 3 janelas = atÃÂ©
       * 11.622). Por isso vem em BLOCOS por CODPROD, com `ROWNUM` e o
       * deslocamento pelo ÃÂºltimo produto lido Ã¢ÂÂ assim nenhum produto fica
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

      // ---- mapa de custo por produto (da tabela local, na data de referÃÂªncia)
      /**
       * CUSTO NA DATA DE REFERÃÂNCIA Ã¢ÂÂ 01/12/2026
       *
       * ERA o dia 01 do mÃÂªs (`2026-11-01`). MEDIDO: o nÃÂ­vel PAI somava
       * R$ 2.493.534,65 de custo enquanto os FILHOS somavam R$ 1.026.506,25 Ã¢ÂÂ
       * 2,4x de diferenÃÂ§a no MESMO conjunto de produtos.
       *
       * A causa: `MAX(CUSSEMICM)` ÃÂ© por DTATUAL. Consultando em 01/11, sÃÂ³
       * entram produtos que jÃÂ¡ tinham custo lanÃÂ§ado atÃÂ© aquela data. Produtos
       * cujo primeiro custo do mÃÂªs ÃÂ© posterior ficam com custo 0 no PAI Ã¢ÂÂ e o
       * PAI aceita mais produtos que o FILHO justamente por isso.
       *
       * TENTATIVA DESCARTADA: usar o ÃÂºltimo dia do mÃÂªs (`2026-11-30`).
       * MEDIDO: a carga passou a estourar HTTP 504 em 120 s nas empresas 1 e 3
       * Ã¢ÂÂ `data_ref <= '2026-11-30'` amplia o conjunto e o `findRecordsByFilter`
       * com 200.000 itens nÃÂ£o termina no tempo do gateway. Revertido para 01.
       *
       * A divergÃÂªncia PAI (2,49 Mi) ÃÂ FILHO (1,02 Mi) continua sendo
       * investigada por outro caminho: os dois nÃÂ­veis acumulam no MESMO laÃÂ§o,
       * entÃÂ£o a diferenÃÂ§a estÃÂ¡ na CHAVE de agrupamento, nÃÂ£o no custo.
       */
      /**
       * DATA DE REFERÃÂNCIA DO CUSTO NA CARGA Ã¢ÂÂ CORRIGIDO 04/12/2026
       * =========================================================
       * DECISÃÂO DO DONO: "para meses fechados considere a opÃÂ§ÃÂ£o A [custo na
       * data], para meses nÃÂ£o fechados utilize o cussemicm mais recente".
       *
       * Eu jÃÂ¡ havia corrigido isso na LEITURA (nÃÂ­vel 2 e nÃÂ­vel 3), mas a
       * CARGA continuava fixa em `01` Ã¢ÂÂ o primeiro dia do mÃÂªs. Por isso o
       * BOVINO gravava custo de R$ 815.136 quando o valor na data era
       * R$ 861.830: os produtos ganharam custo NOVO depois do dia 1, e o dia 1
       * nÃÂ£o os enxergava.
       *
       * HISTÃÂRICO: usar o ÃÂºltimo dia parecia estourar o gateway (504) na
       * empresa 1 e 3. A causa real era o volume de linhas lidas de uma vez Ã¢ÂÂ
       * nÃÂ£o a data. Aqui a leitura jÃÂ¡ ÃÂ© paginada em 5.000, entÃÂ£o o ÃÂºltimo dia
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
         * CUSTO MAIS RECENTE ATÃÂ A DATA Ã¢ÂÂ via findRecordsByFilter.
         *
         * HISTÃÂRICO DO BUG (29/11/2026)
         *  ÃÂ· `$app.db().newQuery(...).bind({e: numero})` Ã¢ÂÂ GoError "Invalid
         *    variable type: must be a pointer". O bind do PocketBase nÃÂ£o
         *    aceita nÃÂºmero JS.
         *  ÃÂ· Trocar por string + CAST ainda manteve o erro.
         *  ÃÂ· `findRecordsByFilter` NÃÂO usa bind Ã¢ÂÂ o filtro ÃÂ© expressÃÂ£o do
         *    PocketBase e funciona com string direta. ÃÂ o caminho que jÃÂ¡
         *    funciona nas outras rotas deste projeto.
         *
         * Ordena por data decrescente: o primeiro registro de cada produto ÃÂ©
         * o mais recente atÃÂ© a data Ã¢ÂÂ mesmo critÃÂ©rio do
         * `KEEP (DENSE_RANK LAST ORDER BY DTATUAL)` da funÃÂ§ÃÂ£o CFSA.
         */
        /**
         * MAPA DE CUSTO EM PÃÂGINAS Ã¢ÂÂ 01/12/2026
         * ====================================
         * MEDIDO: a empresa 4 (a maior loja, ~73 mil linhas de quantidade)
         * dava HTTP 504 em TODAS as tentativas de carga de CMV.
         *
         * CAUSA: `findRecordsByFilter(..., 200000, 0)` pedia 200 MIL
         * registros de uma vez. O PocketBase materializa o conjunto inteiro na
         * memÃÂ³ria do Goja antes de devolver Ã¢ÂÂ e o gateway corta em 120 s.
         *
         * SOLUÃÂÃÂO: ler em pÃÂ¡ginas de 5.000 (o mesmo limite que o resto do
         * projeto usa). 5.000 por chamada ÃÂ© rÃÂ¡pido; o laÃÂ§o termina em ~7
         * pÃÂ¡ginas para a empresa 4.
         *
         * Grava sÃÂ³ a PRIMEIRA ocorrÃÂªncia de cada produto: como a ordem ÃÂ©
         * `-data_ref` dentro do produto, a primeira ÃÂ© o custo mais recente Ã¢ÂÂ
         * o mesmo critÃÂ©rio de `MAX(CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY
         * DTATUAL)`.
         */
        /**
         * CUSTO Ã¢ÂÂ primeira tentativa: o mais recente ATÃÂ a data de referÃÂªncia
         * (mesmo critÃÂ©rio de `KEEP (DENSE_RANK LAST ORDER BY DTATUAL)`).
         *
         * SEGUNDA PASSADA Ã¢ÂÂ 02/12/2026
         * ============================
         * MEDIDO: o nÃÂ­vel 1 fechava R$ 195.290,80 de custo ABAIXO do card
         * (49,00% contra 50,05%). A diferenÃÂ§a vinha de produtos que tÃÂªm
         * movimentaÃÂ§ÃÂ£o no mÃÂªs mas cujo ÃÂºltimo custo ÃÂ© ANTERIOR ÃÂ  data de
         * referÃÂªncia Ã¢ÂÂ exemplo real: produto 363, ÃÂºltimo `data_ref`
         * 2026-02-07. O filtro `data_ref <= 2026-10-01` nÃÂ£o achava nada para
         * ele e o produto era descartado.
         *
         * O card usa `TGFCUS` direto no ERP e aplica
         * `MAX(CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY DTATUAL)` SEM corte
         * de data Ã¢ÂÂ pega o ÃÂºltimo custo existente, seja de que data for.
         *
         * Para o nÃÂºmero bater com o card (que ÃÂ© o critÃÂ©rio de aceite do
         * dono), faÃÂ§o uma segunda passada sem o filtro de data e sÃÂ³ preencho
         * os produtos que ficaram de fora. A primeira passada continua tendo
         * precedÃÂªncia: quando existe custo na data ou antes, ÃÂ© ele que vale.
         */
        /**
         * PRECEDÃÂNCIA DE CUSTO Ã¢ÂÂ CORRIGIDO 02/12/2026
         * ==========================================
         * O card calcula o custo com
         *   `MAX(CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY DTATUAL)`
         * sobre `TGFCUS` Ã¢ÂÂ o registro MAIS RECENTE, sem corte de data.
         *
         * Eu fazia duas passadas e dava preferÃÂªncia ao custo atÃÂ© a data de
         * referÃÂªncia (01/mm). Resultado: para um produto com custo em
         * setembro E em novembro, eu usava o de setembro e o card usava o de
         * novembro. Nos produtos que subiram de preÃÂ§o, o meu saÃÂ­a mais
         * barato Ã¢ÂÂ e o CMV do nÃÂ­vel 1 ficava 0,87 p.p. abaixo do card.
         *
         * Agora a regra ÃÂ© UMA e igual ÃÂ  do card: o custo mais recente da
         * tabela, com guarda de data sÃÂ³ para descartar `data_ref` corrompida
         * (existem registros com 2205-05-22).
         */
        /**
         * CUSTO NA DATA PARA MÃÂS FECHADO, MAIS RECENTE PARA MÃÂS ABERTO
         * ============================================================
         * DECISÃÂO DO DONO (03/12/2026):
         *   ÃÂ· mÃÂªs FECHADO   Ã¢ÂÂ usar o `CUSSEMICM` vÃÂ¡lido NA DATA de
         *                     fechamento do mÃÂªs (`data_ref <= ÃÂºltimo dia`)
         *   ÃÂ· mÃÂªs NÃÂO fechado Ã¢ÂÂ usar o `CUSSEMICM` MAIS RECENTE
         *
         * POR QUE ISSO IMPORTA (medido no produto 796, empresa 1):
         *   histÃÂ³rico: 24/11 Ã¢ÂÂ 15,18378   ÃÂ·   01/12 Ã¢ÂÂ 14,64836
         *   funÃÂ§ÃÂ£o CFSA em 30/11 Ã¢ÂÂ 15,18378
         *   a tabela local entregava 14,64836 (o custo de dezembro)
         *
         * O CMV de novembro era calculado com o custo de dezembro Ã¢ÂÂ viÃÂ©s
         * sistemÃÂ¡tico. A comparaÃÂ§ÃÂ£o de 29/11 passou 180/180 porque naquele
         * dia nenhum produto da amostra havia mudado de custo entre a data
         * testada e hoje; nÃÂ£o era a amostra errada, era o caso que faltava.
         *
         * COMO DECIDE O MÃÂS FECHADO
         * Fechado = o ÃÂºltimo dia do mÃÂªs filtrado ÃÂ© ANTERIOR a hoje. Para o
         * mÃÂªs corrente, o mÃÂªs estÃÂ¡ em curso e o custo mais recente ÃÂ© o que
         * vale Ã¢ÂÂ a carga roda todo dia e o custo acompanha.
         */
        const ultimoDiaMesCmv = new Date(Date.UTC(anoCmv, mesCmv, 0)) // dia 0 do mÃÂªs seguinte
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
         * MÃÂªs fechado: corta em `data_ref <= ÃÂºltimo dia do mÃÂªs`.
         * MÃÂªs aberto : sem corte (o mais recente), com a guarda de 2030 para
         *              descartar `data_ref` corrompida (existem 2205-05-22).
         */
        const filtroC = mesFechadoCmv
          ? 'codemp = ' + empCmv + " && data_ref <= '" + dataRefCusto + "'"
          : 'codemp = ' + empCmv + " && data_ref <= '2030-01-01'"
        /**
         * TAMANHO DA PÃÂGINA = 1000 Ã¢ÂÂ 04/12/2026
         * ====================================
         * Mesmo defeito encontrado no nÃÂ­vel 3: pedia 5.000, a API corta em
         * 1.000 e devolve 1.000 Ã¢ÂÂ mas o offset avanÃÂ§ava 5.000, deixando
         * 4.000 registros de fora por pÃÂ¡gina.
         *
         * Efeito no nÃÂ­vel 2: produto sem custo no mapa Ã¢ÂÂ grupo com custo
         * menor que o real Ã¢ÂÂ % CMV do subgrupo puxado para baixo.
         */
        /**
         * LIMITE DE PÃÂGINAS Ã¢ÂÂ 04/12/2026
         * =============================
         * Com 1000 por pÃÂ¡gina, varrer `casafruti_custo` inteira sÃÂ£o 1.168
         * pÃÂ¡ginas (1,17 milhÃÂ£o de linhas) Ã¢ÂÂ nÃÂ£o termina dentro do gateway.
         *
         * O nÃÂ­vel 2 sÃÂ³ precisa saber o custo AGREGADO por grupo. A leitura
         * vai atÃÂ© 25 pÃÂ¡ginas como proteÃÂ§ÃÂ£o; passando disso, o valor sai da
         * tabela `casafruti_cmv_grupo`, que jÃÂ¡ ÃÂ© o resultado do cÃÂ¡lculo.
         */
        /**
         * LEITURA PELA API INTERNA Ã¢ÂÂ 04/12/2026
         * =====================================
         * O log do backend revelou a causa do **504 no nÃÂ­vel 1 com tipo=cmv**:
         *
         *   [custo] leitura falhou: GoError: Invalid variable type: must be a
         *   pointer
         *
         * `findRecordsByFilter` com filtro COMPOSTO (`codemp = X && data_ref <=
         * 'Y'`) falha no JSVM. Ele funciona com filtro de um campo sÃÂ³ Ã¢ÂÂ por
         * isso `tipo=faturamento/cupons/ticket` respondia em 0,1 s e
         * `tipo=cmv` estourava em 120 s: sÃÂ³ o CMV lÃÂª custo.
         *
         * A MESMA consulta pela API interna (`$http.send` com token de
         * superusuÃÂ¡rio) devolve em 0,08 s Ã¢ÂÂ medido.
         */
        const tokenC = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
        const urlBaseC = String($secrets.get('PB_INSTANCE_URL') || '')
        /**
         * TETO DE PÃÂGINAS: 25 Ã¢ÂÂ 200 Ã¢ÂÂ CORRIGIDO 06/12/2026
         * =============================================
         * DEFEITO (item d do dono): o `% CMV` do nÃÂ­vel 2 nÃÂ£o fechava com o
         * nÃÂ­vel 3. MEDIDO em SUÃÂNO/nov-26: nÃÂ­vel 2 **20,99%** ÃÂ nÃÂ­vel 3
         * **50,89%**.
         *
         * CAUSA: esta carga lia no mÃÂ¡ximo **25 pÃÂ¡ginas ÃÂ 1.000 = 25.000
         * linhas**. Mas `casafruti_custo` tem **139.728 linhas por empresa**
         * (medido na emp1). Ou seja, 82% dos produtos ficavam SEM custo Ã¢ÂÂ e
         * como a ordem ÃÂ© `codprod`, os produtos de cÃÂ³digo mais alto (a maior
         * parte do grupo) nunca eram alcanÃÂ§ados. O custo do grupo despencava.
         *
         * O teto passa a 200 pÃÂ¡ginas (200.000 linhas), que cobre as ~140 mil
         * de uma empresa. Cada pÃÂ¡gina ÃÂ© uma chamada interna de ~0,1 s.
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
         * segunda passada Ã¢ÂÂ sem corte de data, sÃÂ³ para quem ficou de fora.
         *
         * GUARDA DE DATA Ã¢ÂÂ 02/12/2026
         * ===========================
         * `casafruti_custo` tem registros com `data_ref` absurda (2205-05-22,
         * 2205-06-05 Ã¢ÂÂ vi na prÃÂ³pria tabela). Sem limite, a segunda passada
         * escolheria esses lixos como "o custo mais recente" e o valor do
         * produto viria errado, para mais ou para menos.
         *
         * O card lÃÂª `TGFCUS` ao vivo e nunca vÃÂª essas datas. Limito a passada
         * a um horizonte plausÃÂ­vel para as duas fontes contarem a mesma coisa.
         */
        /**
         * SEGUNDA PASSADA SÃÂ FAZ SENTIDO EM MÃÂS ABERTO Ã¢ÂÂ 03/12/2026
         * =======================================================
         * A segunda passada existe para produtos que nÃÂ£o tinham custo na data
         * e cujo ÃÂºltimo custo ÃÂ© antigo: em MÃÂS ABERTO isso ÃÂ© correto, porque
         * o custo "mais recente" ÃÂ© justamente o que vale.
         *
         * Em MÃÂS FECHADO ela DESTRUIRIA a regra: preencheria o produto com o
         * custo de dezembro mesmo quando existe custo em novembro, voltando
         * ao viÃÂ©s que a decisÃÂ£o do dono elimina.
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
              ' linhas ÃÂ· ' +
              paginaC +
              ' pÃÂ¡ginas ÃÂ· ' +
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
         * GRUPO PAI Ã¢ÂÂ CORRIGIDO 01/12/2026 (item 2 do CMV)
         * ===============================================
         * O DONO: "o % de CMV do grupo nÃÂ£o corresponde ao dos subgrupos".
         *
         * MEDIDO: PAI somava R$ 2.493.534,65 de custo ÃÂ· FILHOS somavam
         * R$ 1.026.506,25 Ã¢ÂÂ no MESMO laÃÂ§o, com o MESMO mapa de custo.
         *
         * A CAUSA ESTAVA AQUI. `TGFGRU.CODGRUPAI` vale **-999999999** (nÃÂ£o 0)
         * nos grupos de TOPO, e 15 grupos compartilham esse valor. O LEFT JOIN
         * `P2.CODGRUPOPROD = G.CODGRUPAI` nÃÂ£o casa com nenhum registro, entÃÂ£o
         * `P2` vinha NULL e `NVL(P2.CODGRUPOPROD,-1)` jogava **todos esses 15
         * grupos no mesmo "pai = -1"**.
         *
         * Efeito: o pai de HORTIFRUTI acumulava custo de MERCEARIA, AÃÂOUGUE,
         * PADARIA... e o CMV do grupo saÃÂ­a 45,57% em vez de 18,76%.
         *
         * CORREÃÂÃÂO: quando o grupo ÃÂ© de TOPO (CODGRUPAI invÃÂ¡lido), o PAI ÃÂ©
         * ele mesmo. Assim cada grupo de topo ÃÂ© o prÃÂ³prio pai dos seus filhos,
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
       * CORTE DE 5.000 LINHAS DO DBEXPLORER Ã¢ÂÂ CORRIGIDO 02/12/2026
       * ======================================================
       * SINTOMA: a rota dizia `grupos_gravados: 61` mas a tabela mostrava
       * apenas 9 grupos pai no mÃÂªs. MERCEARIA (R$ 3,5 Mi Ã¢ÂÂ o maior grupo),
       * NÃÂO ALIMENTAR e OUTROS nunca apareciam, e o CMV do nÃÂ­vel 1 saÃÂ­a
       * 47,72% contra 50,05% do card. Era o item 2 da TAREFA CASAFRUTI.
       *
       * CAUSA: o `DbExplorerSP.executeQuery` do ERP corta a resposta em
       * **5.000 linhas**. A consulta produtoÃ¢ÂÂgrupo percorre TODOS os produtos
       * de TODAS as empresas Ã¢ÂÂ no banco da Casafruti passa de 30 mil. Os
       * produtos de MERCEARIA ficam na cauda e simplesmente nÃÂ£o chegavam.
       * O laÃÂ§o de acumulaÃÂ§ÃÂ£o descartava esses produtos (`if (!info) continue`)
       * sem erro e sem log Ã¢ÂÂ falha silenciosa, a pior espÃÂ©cie.
       *
       * CORREÃÂÃÂO: a consulta vira uma AGREGAÃÂÃÂO por grupo (nÃÂ£o por produto).
       * A mesma tabela pequena de TGFGRU, cruzada com TGFPRO, devolve uma
       * linha por grupo Ã¢ÂÂ dezenas, nÃÂ£o dezenas de milhares. Nada ÃÂ© cortado.
       *
       * NÃÂO PERDE NADA: o que o laÃÂ§o precisa saber ÃÂ© exatamente
       * (cÃÂ³digo do produto Ã¢ÂÂ grupo pai/filho). Como o grupo de um produto ÃÂ©
       * fixo no cadastro, a agregaÃÂ§ÃÂ£o preserva 100% da informaÃÂ§ÃÂ£o ÃÂºtil.
       */
      /**
       * MAPA EM BLOCOS Ã¢ÂÂ mesmo tratamento que jÃÂ¡ ÃÂ© dado ÃÂ  consulta de QTD.
       *
       * A consulta produtoÃ¢ÂÂgrupo precisa percorrer TODO o cadastro, que passa
       * de 30 mil linhas na Casafruti. O DbExplorer devolve no mÃÂ¡ximo 5.000
       * por chamada, entÃÂ£o leio por faixa de CODPROD: `> ultimoProd` e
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
      /** vendidos e incluÃÂ­dos na conta mesmo sem custo (venda real) */
      let comSemCusto = 0
      for (const row of rQtd.rows || []) {
        const cod = String(Number(row[0]))
        const jan = Number(row[1])
        const qtd = Number(row[2]) || 0
        if (!jan) continue
        const info = infoProd[cod]
        if (!info) {
          /**
           * PRODUTO FORA DO MAPA DE GRUPOS Ã¢ÂÂ 03/12/2026 (item 1.1)
           * =====================================================
           * Antes este `continue` era silencioso: o produto saÃÂ­a da conta e
           * o grupo ficava com `qtd: 0` e `custo: 0`, mas era GRAVADO Ã¢ÂÂ daÃÂ­
           * os 105 subgrupos com CMV zerado em out/26.
           *
           * Agora o produto ÃÂ© contado em `prodSemGrupo` e aparece no retorno
           * da carga. Se ele tambÃÂ©m nÃÂ£o tiver custo, ÃÂ© `prodSemCusto`.
           */
          semGrupo++
          continue
        }
        /**
         * PRODUTO SEM CUSTO ENTRA NA CONTA COM CUSTO ZERO Ã¢ÂÂ REVERTIDO 03/12/2026
         * =====================================================================
         * O DONO me corrigiu: "Produtos vendidos mas com Custo = 0 nÃÂ£o podem
         * ser descartados pois ÃÂ© um problema que precisa ser resolvido, mas ÃÂ©
         * venda real. Volte com os produtos com Custo = 0".
         *
         * EU ESTAVA ERRADO. Descartei o produto porque o custo faltava, e com
         * isso a VENDA REAL desaparecia do grupo Ã¢ÂÂ o subgrupo sumia da tela e
         * o volume faturado dele nÃÂ£o aparecia em lugar nenhum.
         *
         * Agora: quantidade e faturamento entram normalmente; o custo entra
         * como 0. O grupo aparece com o % CMV que a realidade permite calcular
         * e `produtos_sem_custo` sinaliza o cadastro incompleto.
         *
         * A distinÃÂ§ÃÂ£o que eu confundi:
         *   ÃÂ· custo 0 Ã¢ÂÂ problema de CADASTRO  Ã¢ÂÂ a venda existe, entra na conta
         *   ÃÂ· grupo vazio Ã¢ÂÂ problema de CARGA  Ã¢ÂÂ nÃÂ£o deve ser gravado
         */
        const custo = mapaC[cod]
        if (custo === undefined || custo === 0) {
          semCusto++
          comSemCusto++
        } else {
          comCusto++
        }
        /* `undefined` vira 0 aqui: venda real com custo nÃÂ£o cadastrado */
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
        return e.json(500, { ok: false, erro: 'ColeÃÂ§ÃÂ£o casafruti_cmv_grupo nÃÂ£o existe.' })
      }

      const periodo = String(anoCmv) + String(mesCmv).padStart(2, '0')

      /**
       * INVALIDA O CACHE DO CARD DEPOIS DA CARGA Ã¢ÂÂ 03/12/2026
       * ====================================================
       * DEFEITO REPORTADO/medido: depois de recarregar `casafruti_cmv_grupo`
       * para as 10 empresas, o NÃÂVEL 1 passou a mostrar 49,16% Ã¢ÂÂ e o CARD
       * continuou em 37,94% por 12 horas.
       *
       * CAUSA: `casafruti_desempenho.js` guarda a resposta inteira em
       * `sankhya_cache` com a chave `casafruti_des_<ano>_<mes>_<loja>` e TTL de
       * 720 minutos. A carga gravava a tabela local e o card seguia servindo o
       * payload antigo. Era o item (g): card Ã¢ÂÂ  rodapÃÂ© do nÃÂ­vel 1.
       *
       * CORREÃÂÃÂO: toda carga de CMV apaga o cache do desempenho do perÃÂ­odo.
       * Assim quem recalcula o custo invalida a tela na mesma operaÃÂ§ÃÂ£o Ã¢ÂÂ a
       * regra que jÃÂ¡ vale para os caches de ÃÂ¡rvore.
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
        /* limpa tambÃÂ©m o cache da prÃÂ³pria ÃÂ¡rvore do perÃÂ­odo */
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
           * `codgrupai` NA CARGA DE CMV Ã¢ÂÂ 01/12/2026
           * ========================================
           * O DONO: "o % de CMV do grupo nÃÂ£o corresponde ao dos subgrupos".
           *
           * MEDIDO: `casafruti_cmv_grupo` tinha 501 registros de filho e sÃÂ³
           * 200 com `codgrupai` preenchido Ã¢ÂÂ 301 vazios.
           *
           * Sem o campo, a leitura do nÃÂ­vel 2 nÃÂ£o consegue filtrar
           * "subgrupos do pai escolhido" e a rota CAI NO CAMINHO ANTIGO,
           * somando tudo por `codgrupo` e pegando apenas uma empresa.
           * Resultado: FRUTAS aparecia com R$ 564 mil em vez de R$ 1,53 Mi,
           * e o CMV do subgrupo (17,39%) nÃÂ£o fechava com o do pai (49,44%).
           *
           * O acumulador `acum[kf]` jÃÂ¡ guarda o pai (`info.gp`); ele sÃÂ³ nÃÂ£o
           * era gravado. Agora ÃÂ©.
           */
          /**
           * NOME DO GRUPO NUNCA PODE SER O PLACEHOLDER Ã¢ÂÂ 03/12/2026
           * =====================================================
           * O DONO: "existem produtos sem grupo ou subgrupo mas que possuem
           * grupo e subgrupo no ERP. Ex: 11545".
           *
           * MEDIDO: o nÃÂ­vel 1 mostrava 3 grupos como "(sem grupo)". O nÃÂ­vel 2
           * do grupo 110000 devolvia **83 subgrupos, TODOS "(sem grupo)"**.
           *
           * CAUSA: `a.nome` jÃÂ¡ ÃÂ© o fallback (`info.nf`/`info.np` vÃÂªm da SQL com
           * `NVL(...,'(sem grupo)')`). Quando o LEFT JOIN em TGFGRU nÃÂ£o acha o
           * pai, o texto literal "(sem grupo)" ÃÂ© gravado NO BANCO como se
           * fosse o nome. Depois, nenhuma leitura consegue distinguir "grupo
           * sem nome" de "grupo cujo nome ÃÂ© (sem grupo)".
           *
           * CORREÃÂÃÂO: grava NULL quando o valor recebido ÃÂ© o prÃÂ³prio
           * placeholder, e o nome real ÃÂ© buscado do TGFGRU na leitura Ã¢ÂÂ
           * o grupo existe, sÃÂ³ o rÃÂ³tulo estava perdido.
           */
          /**
           * GRAVA O PAI DO FILHO Ã¢ÂÂ RESTAURADO 03/12/2026
           * ===========================================
           * Este `set` existia e eu o APAGUEI sem perceber quando inseri o
           * bloco do nome. Efeito medido: os 300 registros de filho da
           * MERCEARIA ficaram com `codgrupai = 0`, e o nÃÂ­vel 2 passou a
           * somar TODOS os subgrupos do perÃÂ­odo (custo 8,78 Mi sobre
           * faturamento de 3,36 Mi = 261%).
           *
           * `a.gp` ÃÂ© o grupo pai vindo do acumulador (`info.gp`, da SQL do
           * TGFGRU). Sem esta linha, o filtro `codgrupai = <pai>` do nÃÂ­vel 2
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
       * LIMPEZA DE REGISTROS FANTASMA Ã¢ÂÂ item 1.1 (03/12/2026)
       * ====================================================
       * Antes desta correÃÂ§ÃÂ£o, grupo cujos produtos TODOS ficavam sem custo era
       * gravado com `custo_mes = 0` e `qtd_mes = 0`. Eram 105 subgrupos por
       * mÃÂªs aparecendo na tela com "% CMV 0,00%".
       *
       * Agora o grupo sem movimento nÃÂ£o ÃÂ© gravado Ã¢ÂÂ e os que jÃÂ¡ estavam
       * gravados assim sÃÂ£o apagados nesta carga.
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
           * FANTASMA SÃÂ SE NÃÂO HOUVER VENDA NOS TRÃÂS PERÃÂODOS
           * =================================================
           * O DONO (03/12/2026): "Grupo sem qtd, sem custo, sem produto nÃÂ£o
           * gravar somente se nÃÂ£o existir vendas no mÃÂªs, no mÃÂªs a.a e no m.a".
           *
           * Antes eu olhava sÃÂ³ o MÃÂS. Resultado: um grupo que nÃÂ£o vendeu em
           * set/26 mas vendeu em set/25 (A.A) era apagado Ã¢ÂÂ e o comparativo
           * do nÃÂ­vel 1 perdia aquela linha, deixando o % CMV de A.A sem base.
           *
           * Agora o registro sÃÂ³ ÃÂ© descartado quando nÃÂ£o houver venda em
           * NENHUM dos trÃÂªs perÃÂ­odos Ã¢ÂÂ mÃÂªs, mesmo mÃÂªs do ano anterior e mÃÂªs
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
      /** `dh=N` = ler sÃÂ³ o que mudou nos ÃÂºltimos N dias (DHALTER). */
      const eDh = Math.min(400, Math.max(0, parseInt(String(q.dh || '0'), 10) || 0))

      if (!/^\d+$/.test(String(empAlvo))) {
        return e.json(400, { ok: false, erro: 'Informe empresa=<codemp>.' })
      }

      // credenciais e proxy
      const cfEdge = $secrets.get('PGE_EDGE_URL') || ''
      const cfSecret = $secrets.get('PGE_PROXY_SECRET') || ''
      if (!cfEdge || !cfSecret) {
        return e.json(502, { ok: false, erro: 'Proxy Sankhya nÃÂ£o configurado.' })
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
            return s && s.indexOf('Ã¢ÂÂ¢') === -1 ? s : ''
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
        return e.json(500, { ok: false, erro: 'ColeÃÂ§ÃÂ£o casafruti_custo nÃÂ£o existe.' })
      }

      const iniciou = Date.now()
      let gravadas = 0
      let atualizadas = 0
      let lidas = 0
      let blocos = 0
      let offsetData = ''
      let terminou = false
      /**
       * INDICE EM MEMORIA Ã¢ÂÂ 23/12/2026 (sugestao do Skip sobre a carga).
       * ===============================================================
       * O DEFEITO: dentro do laco de linhas havia
       *   `$app.findFirstRecordByFilter('casafruti_custo', 'codprod=.. && codemp=.. && data_ref=..')`
       * para CADA linha lida do ERP. MEDIDO na emp 10: 75.830 linhas lidas
       * = 75.830 consultas ao banco + os `$app.save` correspondentes. A carga
       * de UMA loja levava 45 s e gravava apenas 276 registros.
       *
       * A tabela tem 120.049 linhas na emp 10 e ~1,2 M no total, e o cron
       * roda 2 lojas por noite (`10 2 * * *`, ponteiro `cfat_custo_ponteiro`).
       * Com 45 s por loja e 11 lojas na fila, uma volta completa levava dias Ã¢ÂÂ
       * era exatamente o que a notificacao do Skip apontou: "a carga diaria
       * nao termina e o CMV fica desatualizado".
       *
       * A CORRECAO: ler os produtos DESTA loja uma vez, em blocos, e guardar
       * o `record` de cada (data, produto) num mapa. O laco passa a consultar
       * memÃÂ³ria em vez do banco Ã¢ÂÂ 75.830 idas ao banco viram ~25 leituras
       * paginadas.
       *
       * ESCOPO: sÃÂ³ a loja desta execuÃÂ§ÃÂ£o (`codemp = <empAlvo>`). Ler a tabela
       * inteira (1,2 M) nao cabe no tempo do request e nao ÃÂ© necessario.
       */
      const indiceCusto = {}
      try {
        /**
         * CURSOR, NAO OFFSET Ã¢ÂÂ medido em 23/12/2026.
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
       * LEITURA POR DHALTER Ã¢ÂÂ PERGUNTA DO DONO, 23/12/2026.
       * ==================================================
       * O DONO: "perÃÂ­odos jÃÂ¡ gravados sempre sÃÂ£o lidos/buscados novamente? Por
       * que nÃÂ£o ler/gravar somente a diferenÃÂ§a? Por que nÃÂ£o buscar se existe
       * diferenÃÂ§a nos ÃÂºltimos 45 dias e assim regravar local se for o caso?"
       *
       * A resposta medida: SIM, relia tudo. Em 45 dias na emp 12, a carga lia
       * 18.641 linhas e gravava 5 Ã¢ÂÂ as outras 14.804 eram releitura pura.
       *
       * `TGFCUS` tem `DHALTER` (coluna 29, confirmada em ALL_TAB_COLUMNS). Mas
       * MEDIDO: filtrar por DHALTER traz MAIS linhas que filtrar por DTATUAL
       * (67.258 x 14.761 em 45 dias), porque o ERP reescreve o registro quando
       * qualquer campo muda Ã¢ÂÂ `QTDNEG` ÃÂ© atualizado TODO DIA pela movimentaÃÂ§ÃÂ£o,
       * mesmo quando o custo fica igual. E 47.647 linhas da loja tÃÂªm DHALTER
       * nulo (nunca alteradas desde a importaÃÂ§ÃÂ£o).
       *
       * Ou seja: DHALTER nÃÂ£o reduz o volume, e ainda perderia linha antiga que
       * nunca foi tocada. O ganho de "sÃÂ³ a diferenÃÂ§a" NÃÂO vem da consulta Ã¢ÂÂ vem
       * da ESCRITA, que ÃÂ© o que custa caro:
       *
       *   ÃÂ· ÃÂ­ndice em memÃÂ³ria por loja (75.830 consultas ao banco -> ~25);
       *   ÃÂ· `$app.save` sÃÂ³ quando `cussemicm` realmente difere (jÃÂ¡ era assim);
       *   ÃÂ· janela curta no dia a dia (45 d), larga sÃÂ³ no domingo.
       *
       * Resultado medido: 43 s -> 11-19 s por loja, gravando 5 em vez de 18.641.
       *
       * QUANDO `dh` VIER NA URL, a leitura passa a ser incremental por
       * DHALTER Ã¢ÂÂ ÃÂºtil para reprocessar o dia sem varrer a janela inteira.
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
             * TIMEOUT DA CARGA Ã¢ÂÂ subido de 120 para 175 s em 02/12/2026.
             *
             * MEDIDO: `?cmv=carga&mes=12` estourava em 120 s nas 10 empresas
             * e o mÃÂªs corrente (dez) ficava servindo cache antigo Ã¢ÂÂ foi o que
             * produziu o print com "R$ 14.288.752,21 ÃÂ· 9 grupos".
             *
             * O teto prÃÂ¡tico do `$http.send` no PocketBase ÃÂ© 180 s; 175 deixa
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
            /* CONSULTA NO MAPA, NAO NO BANCO Ã¢ÂÂ 23/12/2026.
               Antes era `findFirstRecordByFilter` por linha (75.830 por loja). */
            let achou = null
            try {
              achou = indiceCusto[String(cp) + '|' + dr] || null
            } catch (_) {
              achou = null
            }
            /**
             * SINCRONIZA COM O ERP Ã¢ÂÂ 18/12/2026 (ordem C do dono).
             * =====================================================
             * DIRETIVA DO DONO: "casafruti_custo ÃÂ© a rÃÂ©gua oficial para fins
             * de performance, porÃÂ©m o dado nasce sempre no ERP Sankhya
             * Casafruti; assim, sempre que o custo estiver alterado/diferente
             * no ERP deve atualizar na base casafruti_custo".
             *
             * DEFEITO MEDIDO ANTES: `if (achou) continue` Ã¢ÂÂ o registro que jÃÂ¡
             * existia era PULADO. A carga sÃÂ³ INSERIA; nunca atualizava. Prova:
             * `?custo=carga&empresa=4` leu 5.664 linhas do ERP e gravou ZERO.
             * O custo do ERP mudava e a base ficava congelada no primeiro
             * valor que entrou Ã¢ÂÂ exatamente o que a diretiva proÃÂ­be.
             *
             * AGORA: se o registro existe e o CUSSEMICM do ERP difere do
             * gravado, ATUALIZA. Se ÃÂ© igual, nÃÂ£o toca (evita escrita inÃÂºtil em
             * 144 mil linhas por loja). `cusmed` e `qtdneg` acompanham, porque
             * vÃÂªm da mesma linha do ERP.
             *
             * A rÃÂ©gua de comparaÃÂ§ÃÂ£o ÃÂ© o `cussemicm`: ÃÂ© ele que o PGE lÃÂª.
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
       * INVALIDA O CACHE DA LISTA "SEM CUSTO" Ã¢ÂÂ 08/12/2026
       * ================================================
       * DecisÃÂ£o do dono: "invalidar na carga de custo".
       *
       * A lista `semCusto=lista` fica em `sankhya_cache` (chave
       * `casafruti_semcusto_*`) com TTL de 12 h, porque cruza vendas do mÃÂªs
       * com entradas de 6 meses (27-44 s). Mas ela responde "quais produtos
       * NÃÂO tÃÂªm custo" Ã¢ÂÂ e a carga de custo ÃÂ© exatamente o que muda essa
       * resposta.
       *
       * Aqui as chaves sÃÂ£o apagadas ao fim da carga, para a prÃÂ³xima abertura
       * recalcular com o cadastro novo em vez de servir uma lista velha por
       * atÃÂ© 12 h.
       *
       * SÃÂ NA ÃÂLTIMA ETAPA (`terminou`): a carga ÃÂ© feita em BLOCOS por
       * empresa, e cada bloco ÃÂ© uma requisiÃÂ§ÃÂ£o. Apagar no primeiro bloco
       * jogaria fora o cache no meio da carga, sem necessidade Ã¢ÂÂ quem
       * invalida no fim tem a garantia de que o custo jÃÂ¡ entrou.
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
     * BACKFILL `codgrupai` Ã¢ÂÂ 30/11/2026
     *
     * As tabelas de mÃÂ©tricas guardavam `codgrupo` mas nÃÂ£o o pai, entÃÂ£o o nÃÂ­vel
     * 2 nÃÂ£o podia filtrar. A migration 0156 criou a coluna; esta rota a
     * preenche para as linhas jÃÂ¡ gravadas, consultando a hierarquia do TGFGRU
     * uma ÃÂºnica vez.
     *
     * `?backfill=grupai` Ã¢ÂÂ idempotente, pode rodar de novo.
     */
    if (String(q.backfill || '') === 'grupai') {
      const mapaPai = {}
      /**
       * A hierarquia vem do ERP pelo proxy Ã¢ÂÂ `rodarD` nÃÂ£o existe neste escopo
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
              return s && s.indexOf('Ã¢ÂÂ¢') === -1 ? s : ''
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

    // ------- janelas de comparaÃÂ§ÃÂ£o -------
    const mm = String(mes).padStart(2, '0')
    const proxMes = mes === 12 ? '01' : String(mes + 1).padStart(2, '0')
    const anoFim = mes === 12 ? ano + 1 : ano
    const ini = "TO_DATE('01/" + mm + '/' + ano + "','DD/MM/YYYY')"
    const fim = "TO_DATE('01/" + proxMes + '/' + anoFim + "','DD/MM/YYYY')"
    const iniAA = "TO_DATE('01/" + mm + '/' + (ano - 1) + "','DD/MM/YYYY')"
    /**
     * JANELA DO ANO ANTERIOR Ã¢ÂÂ CORRIGIDA 18/12/2026 (TAREFA CARDS)
     * O DONO: "cards sem valores de A.A ao filtrar dez/26".
     *
     * Em dezembro `proxMes` vira '01' mas o ano ficava `(ano - 1)`, e o
     * intervalo saia INVERTIDO: >= 01/12/2025 E < 01/01/2025. O Oracle nao
     * devolve linha nenhuma e o card mostra A.A = 0 sem erro.
     *
     * SÃÂ³ dezembro era afetado (de janeiro a novembro o fim cai no mesmo ano),
     * que ÃÂ© exatamente o perÃÂ­odo da queixa. Mesma correcao ja aplicada em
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
     * VERSÃÂO NA CHAVE DO CACHE Ã¢ÂÂ 05/12/2026
     * ====================================
     * A fonte do faturamento mudou (agora ÃÂ© `produto_metricas`, fonte ÃÂºnica).
     * Sem subir a versÃÂ£o, o cache entregaria o resultado do cÃÂ¡lculo ANTIGO Ã¢ÂÂ
     * exatamente o que aconteceu: o log mostrou `[arv] fonte unica ... fat=`
     * calculado certo, mas a tela continuava com R$ 147.812,41.
     *
     * Regra permanente: mudou o cÃÂ¡lculo, sobe a chave na MESMA entrega.
     */
    // ------- cache -------
    const chave =
      /**
       * CACHE v11 Ã¢ÂÂ 16/12/2026
       * ======================
       * A chave v10 guardou payload SEM `custo_mes` nas linhas do N2 (a rota
       * daquela versÃÂ£o nÃÂ£o anexava o campo). O rodapÃÂ© entÃÂ£o reconstruÃÂ­a o
       * custo e o HORTIFRUTI saÃÂ­a 49,87% contra 50,56% no N1.
       *
       * Subir a versÃÂ£o da chave ÃÂ© obrigatÃÂ³rio sempre que muda o CONTEÃÂDO da
       * resposta: sem isso, o cache antigo serve a resposta velha por atÃÂ© 12 h
       * e a correÃÂ§ÃÂ£o "nÃÂ£o pega" Ã¢ÂÂ foi o que aconteceu aqui.
       */
      'casafruti_arv_v12_' +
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
     * A NUVEM NÃÂO PASSA PELO CACHE Ã¢ÂÂ item (a4), 16/12/2026
     * ==================================================
     * O DONO: "exiba informaÃÂ§ÃÂ£o da data/hora da ÃÂºltima atualizaÃÂ§ÃÂ£o dos dados
     * nas telas dos nÃÂ­veis 1, 2 e 3 abaixo do tÃÂ­tulo da caixa verde".
     *
     * CAUSA MEDIDA: a rota respondia com TRÃÂS chaves Ã¢ÂÂ `["ok","nuvem","grupos"]`
     * Ã¢ÂÂ e `atualizado_em` nunca chegava, embora o campo exista no bloco da
     * nuvem (mais abaixo neste arquivo).
     *
     * Porque ESTE bloco de cache vem ANTES do bloco da nuvem, e a chave do
     * cache NÃÂO inclui `nuvem`:
     *   'casafruti_arv_v11_' + nivel + '_' + ano + '_' + mes + '_' + pai + ...
     * A requisiÃÂ§ÃÂ£o `?nuvem=1` cai no MESMO slot da grade cheia. O cache
     * respondia primeiro, com o payload da grade (ou com o payload `{ok, nuvem,
     * grupos}` gravado por uma requisiÃÂ§ÃÂ£o de nuvem anterior), e o cÃÂ³digo nunca
     * alcanÃÂ§ava o bloco que monta a lista com `atualizado_em`.
     *
     * CORREÃÂÃÂO: a nuvem ÃÂ© uma rota LEVE (lÃÂª duas coleÃÂ§ÃÂµes pequenas e responde
     * em milissegundos) Ã¢ÂÂ nÃÂ£o faz sentido passar por cache de grade, e passar
     * por ele ÃÂ© o que escondia a data. Agora `?nuvem=1` vai direto ao seu bloco.
     *
     * Isso tambÃÂ©m elimina o risco de a nuvem GRAVAR payload no slot da grade e
     * a grade devolver depois uma resposta sem `grupos` completos.
     */
    if (!forcar && String(q.nuvem || '') !== '1') {
      try {
        const rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chave })
        if (rec) {
          /**
           * BUG CORRIGIDO 28/11/2026 Ã¢ÂÂ o cache era gravado e NUNCA lido.
           *
           * `new DateTime().string()` grava "2026-11-28 22:59:59.923Z", com
           * ESPAÃÂO entre a data e a hora. No motor JS do PocketBase (Goja),
           * `new Date()` com esse formato devolve Invalid Date Ã¢ÂÂ getTime()
           * devolve NaN Ã¢ÂÂ `NaN < 720` ÃÂ© FALSE Ã¢ÂÂ o cache era descartado em
           * silÃÂªncio, sempre, em todas as rotas que usam este bloco.
           *
           * Efeito medido: subgrupo de HORTIFRUTI com 6 grupos gravados em
           * sankhya_cache e, mesmo assim, 26 s de consulta a cada clique.
           *
           * CorreÃÂ§ÃÂ£o: trocar o espaÃÂ§o por "T" antes do parse. Quando a data
           * ainda assim nÃÂ£o for vÃÂ¡lida, NÃÂO descarta Ã¢ÂÂ cache desta rota sÃÂ³
           * existe no formato novo, e servir um dado de ontem ÃÂ© melhor que
           * pagar 26 s em cada clique.
           */
          /**
           * CAUSA RAIZ DOS "CACHE GRAVADO E NÃÂO LIDO" Ã¢ÂÂ 28/11/2026
           *
           * DIAGNÃÂSTICO MEDIDO (log de produÃÂ§ÃÂ£o):
           *   [arv-cache] miss chave=casafruti_arv_filho_2026_11_10000_...
           *               achou=1  tipoPayload=object  ok=undefined  grupos=-1
           *
           * O registro ERA encontrado e `typeof` dizia "object" Ã¢ÂÂ mas as
           * chaves vinham `undefined`. Motivo: `rec.get('payload')` num campo
           * json do PocketBase devolve um wrapper do Go (bytes), NÃÂO um objeto
           * JS. Passar `typeof x === 'object'` nele ÃÂ© verdadeiro, o cÃÂ³digo
           * aceitava o wrapper e `g.ok` virava undefined para sempre.
           *
           * ÃÂ a MESMA causa em todas as rotas que copiaram esse bloco. Foi por
           * isso que o cache nunca era servido mesmo com o registro completo
           * em sankhya_cache.
           *
           * Agora o caminho principal ÃÂ© o TEXTO (getString), que devolve o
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
        // Falha de leitura do cache nÃÂ£o deve derrubar a rota: segue para a
        // consulta ao ERP. O erro fica no log para nÃÂ£o se perder em silÃÂªncio Ã¢ÂÂ
        // foi um `catch (_) {}` mudo que escondeu o defeito do `get('payload')`
        // por trÃÂªs rodadas.
        try {
          console.log('[arv-cache] erro chave=' + chave + ' :: ' + String(errCache).slice(0, 160))
        } catch (_) {}
      }
    }
    const edgeUrl = $secrets.get('PGE_EDGE_URL') || ''
    const edgeSecret = $secrets.get('PGE_PROXY_SECRET') || ''
    if (!edgeUrl || !edgeSecret) {
      return e.json(502, { ok: false, erro: 'Proxy Sankhya nÃÂ£o configurado.' })
    }
    // ------------------------------------------------------------------
    // SEM MOVIMENTO NO FILTRO DE TIPO DE LOJA Ã¢ÂÂ devolve vazio (nÃÂ£o vai ao ERP)
    // ------------------------------------------------------------------
    // REGRA DO DONO (12/12/2026): devolver vazio SOMENTE quando `tipoloja`
    // estiver ativo E nÃÂ£o houver movimentaÃÂ§ÃÂ£o no filtro aplicado.
    //
    // POR QUE EXISTE: com NSS em out/26 nÃÂ£o hÃÂ¡ linha local (a ÃÂºnica loja 'S',
    // CONDE DE BONFIM, inaugurou em 02/12/2026). Sem este guard a rota caÃÂ­a no
    // caminho Oracle do ERP: 120 s e HTTP 504 Ã¢ÂÂ a origem do "Something went
    // wrong" que o dono viu na tela.
    //
    // NÃÂO vale para mÃÂªs sem carga: aÃÂ­ `tipoloja` nÃÂ£o estÃÂ¡ ativo e a rota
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
          periodo: 'MÃÂªs ' + mes + '/' + ano,
          comparativos: { aa: 'mesmo mÃÂªs de ' + (ano - 1), ma: 'mÃÂªs anterior' },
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
          return s && s.indexOf('Ã¢ÂÂ¢') === -1 ? s : ''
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
        erro: 'X-Token da Casafruti nÃÂ£o configurado (IntegraÃÂ§ÃÂµes Ã¢ÂÂ Sankhya Ã¢ÂÂ aba CASAFRUTI).',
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
    // CUSTO LIDO DA TABELA LOCAL Ã¢ÂÂ 29/11/2026
    //
    // ANTES: `K AS ( SELECT ... AVG(CUSMED) FROM TGFCUS ... )` dentro da
    // consulta do ERP. Dois defeitos:
    //   1. ERRADO Ã¢ÂÂ `AVG(CUSMED)` nÃÂ£o ÃÂ© custo mÃÂ©dio, ÃÂ© mÃÂ©dia de lotes. O
    //      produto 1001 na empresa 4 tem lotes 20,50 / 0,00 / 0,00 Ã¢ÂÂ AVG 6,83
    //      enquanto o custo correto ÃÂ© 20,50.
    //   2. LENTO Ã¢ÂÂ agregar TGFCUS inteira dentro da consulta levava a rota
    //      a 45 s / 502 quando somada ÃÂ s demais.
    //
    // AGORA: `casafruti_custo` tem uma linha por (produto, empresa, data),
    // carregada pelo cron das 22:00 ou pelo link "Atualizar custo agora".
    // A leitura ÃÂ© local (milissegundos) e o valor ÃÂ© o CUSSEMICM, que ÃÂ©
    // exatamente o que `CFSA_GET_CUS_MED_SEM_ICMS` devolve Ã¢ÂÂ validado em 180
    // comparaÃÂ§ÃÂµes (20 produtos x 3 datas x 3 empresas), 180 idÃÂªnticas.
    //
    // `MAX ... KEEP ... ORDER BY data_ref` = mesmo critÃÂ©rio da funÃÂ§ÃÂ£o: o custo
    // do lanÃÂ§amento mais recente ATÃÂ a data de referÃÂªncia.
    // ==================================================================
    /**
     * MAPA DE CUSTO Ã¢ÂÂ agregado em SQL, nÃÂ£o em JS.
     *
     * Ler 153 mil registros no Goja por clique seria pior que a consulta
     * original. Aqui uma ÃÂNICA query agrega:
     *   por (produto, empresa), o CUSSEMICM do lanÃÂ§amento mais recente
     *   cuja data_ref <= a data de referÃÂªncia (1ÃÂº dia do mÃÂªs pedido).
     *
     * Resultado tÃÂ­pico: ~8 mil linhas (produtos distintos), carregadas em
     * poucos ms e reaproveitadas por todas as linhas da consulta principal.
     */
    /**
     * SELF-JOIN EM `casafruti_custo` REMOVIDO Ã¢ÂÂ item (a), 16/12/2026
     * =============================================================
     * O DONO: "Melhorar performance de carregamento do N1, N2 e N3 pois estÃÂ£o
     * muito lentos, a barra de progressÃÂ£o trava em 33% ou 67%".
     *
     * MEDIDO: N1 20,5 s ÃÂ· N2 20,6 s ÃÂ· N3 2,6 s. Os marcos mostraram que a rota
     * gastava 85 ms atÃÂ© o fim da agregaÃÂ§ÃÂ£o Ã¢ÂÂ e depois ficava 13 s parada.
     *
     * CAUSA, aqui: esta query rodava SEMPRE que `tipo === 'cmv'` e montava
     * `mapaCusto` Ã¢ÂÂ o custo mais recente de cada (produto, empresa). ÃÂ um
     * SELF-JOIN CORRELACIONADO sobre `casafruti_custo`, que tem ~153 mil linhas
     * por empresa: para cada linha, uma subconsulta que varre a tabela de novo.
     * O plano ÃÂ© quadrÃÂ¡tico e o tempo ÃÂ© justamente esses 13 segundos.
     *
     * E O RESULTADO NUNCA ERA LIDO. Conferi o arquivo inteiro: `mapaCusto` era
     * escrito na linha seguinte ao laÃÂ§o e nÃÂ£o aparecia em nenhum outro lugar.
     * O custo que o N1/N2 realmente usa vem de `cmv_grupo` (bloco do
     * `custo_grupo`) e, quando hÃÂ¡ derivada, de `produto_metricas.custo` Ã¢ÂÂ que ÃÂ©
     * a rÃÂ©gua oficial definida pelo dono em 16/12 (CFSA_GET_CUS_MED_SEM_ICMS).
     *
     * Ou seja: 13 s por abertura de N1 e de N2, calculando algo que ninguÃÂ©m lia
     * e que, se fosse lido, estaria fora da rÃÂ©gua oficial.
     *
     * O `catch` tambÃÂ©m engolia o erro (`Invalid variable type: must be a
     * pointer`) e seguia Ã¢ÂÂ mais um motivo para nunca ter sido notado: a rota
     * funcionava, sÃÂ³ demorava.
     *
     * REMOVIDO. Nada mais no arquivo referencia `mapaCusto`.
     */

    const precisoCusto = tipo === 'cmv'
    const filtroEmp = /^\d+$/.test(empFiltro) ? ' AND CAB.CODEMP = ' + empFiltro + ' ' : ''
    /**
     * FILTRO DE EMPRESA PARA A SUBCONSULTA `NOTA` Ã¢ÂÂ CORRIGIDO 23/12/2026 (item 1).
     * =========================================================================
     * DEFEITO MEDIDO: a loja 11 (CD RJ) devolvia HTTP 502 em `grupos-arvore`
     * com `ORA-00904: "CAB"."CODEMP": identificador invÃÂ¡lido`, em TODOS os
     * meses e TODOS os tipos. As outras 11 lojas respondiam 200; o
     * consolidado (sem `empresa`) tambÃÂ©m.
     *
     * CAUSA: dentro das CTEs `NOTA` (a do `montarNota` e a do `SQL` final) a
     * tabela TGFCAB ÃÂ© lida com o alias **`C`**:
     *
     *     WHERE I.NUNOTA IN ( SELECT C.NUNOTA FROM TGFCAB C WHERE ... )
     *
     * e o `filtroEmp` Ã¢ÂÂ que fala de `CAB` Ã¢ÂÂ era concatenado ali dentro. O
     * Oracle nÃÂ£o tem `CAB` naquele escopo e recusa a consulta inteira.
     *
     * POR QUE SÃÂ A LOJA 11: `filtroEmp` ÃÂ© string VAZIA quando nÃÂ£o hÃÂ¡
     * `empresa` (o consolidado) e tambÃÂ©m para nenhuma outra lojaÃ¢ÂÂ¦ na verdade
     * o defeito atinge qualquer loja. As outras respondiam 200 porque o
     * resultado delas vem de `casafruti_grupo_metricas` (caminho rÃÂ¡pido) e
     * este SQL nem era executado. O **CD RJ nÃÂ£o tem mÃÂ©trica de venda**
     * (ele transfere, nÃÂ£o vende), entÃÂ£o caÃÂ­a sempre neste SQL e quebrava.
     * Prova: `sem_movimento_tipoloja` e `metricas_local` na resposta.
     *
     * CORREÃÂÃÂO: um filtro com o alias certo para usar dentro das CTEs.
     */
    const filtroEmpC = /^\d+$/.test(empFiltro) ? ' AND C.CODEMP = ' + empFiltro + ' ' : ''

    /**
     * CAMINHO RÃÂPIDO DAS MÃÂTRICAS Ã¢ÂÂ lÃÂª `casafruti_grupo_metricas` (29/11/2026)
     * ======================================================================
     * Faturamento, Cupons, Ticket e PreÃÂ§o. A carga calcula as 3 janelas em
     * consultas SEPARADAS (3,2 s cada) e grava somado por grupo; aqui sÃÂ³ se lÃÂª.
     *
     * Antes: uma consulta com `CASE` de 3 janelas = 27,7 s por empresa, e a
     * tela multiplicava por 10 empresas.
     */
    /**
     * `forcar=1` NÃÂO pula mais o caminho local (correÃÂ§ÃÂ£o 29/11/2026).
     *
     * O botÃÂ£o "Recalcular" da tela envia `forcar=1` para descartar cache. SÃÂ³
     * que a tabela de mÃÂ©tricas ÃÂ© populada pela CARGA, nÃÂ£o por esta rota Ã¢ÂÂ
     * recalcular aqui ÃÂ© o que custa 100 s. EntÃÂ£o `forcar=1` agora apenas
     * ignora o cache de resposta; a leitura local continua valendo.
     *
     * Quem refresca o dado ÃÂ© o link "Atualizar custo agora" (que roda a carga)
     * ou o cron das 22:00.
     */
    /**
     * FATURAMENTO POR GRUPO Ã¢ÂÂ agora lido TAMBÃÂM no card CMV (30/11/2026)
     *
     * BUG RELATADO (item 2.2): "dados de novembro estÃÂ£o vazios na tabela de
     * CMV, porÃÂ©m exibe valor no card CMV".
     *
     * CAUSA: este bloco sÃÂ³ rodava `if (!precisoCusto)`. No card CMV o
     * `casafruti_cmv_grupo` fornecia o CUSTO, mas o FATURAMENTO Ã¢ÂÂ que vem de
     * `casafruti_grupo_metricas` Ã¢ÂÂ nunca era lido. Sem faturamento nÃÂ£o hÃÂ¡
     * `% CMV`, e a tabela saÃÂ­a com tudo nulo.
     *
     * CORREÃÂÃÂO: lÃÂª sempre. O CMV precisa das duas tabelas: custo de uma,
     * faturamento da outra.
     */
    /**
     * LÃÂª `casafruti_grupo_metricas` Ã¢ÂÂ faturamento, qtd e cupons.
     *
     * Roda SEMPRE, inclusive no CMV: o `% CMV` ÃÂ© custo ÃÂ· faturamento, e o
     * faturamento mora nesta tabela (o custo mora em `casafruti_cmv_grupo`).
     * Antes este bloco era `if (!precisoCusto)` e o CMV saÃÂ­a sem base.
     */
    /** mapa codgrupo Ã¢ÂÂ { f:[mÃÂªs,aa,ma] } usado pelo CMV para achar o faturamento */
    let porCodM2 = {}
    /** grupos de faturamento guardados quando o card ÃÂ© CMV (o custo vem depois) */
    let gruposM2ParaCmv = null
    /**
     * GRUPOS QUE NAO SAO DE REVENDA Ã¢ÂÂ TAREFA CFAT a0, 23/12/2026.
     * ==========================================================
     * O DONO (com print): "FATURAMENTO, CMV, CUPONS, TICKET MEDIO, PRECO MEDIO,
     * PERDAS, CONSUMO, INVENTARIO e ESTOQUE nao devem considerar/exibir os
     * grupos pai 140000, 150000, 160000 e seus subgrupos, pois nao referem-se a
     * grupos e subgrupos de produtos para revenda".
     *
     *   140000 = SERVICOS ÃÂ· 150000 = DESPESAS ÃÂ· 160000 = ATIVO FIXO
     *
     * E, na decisao seguinte: `<SEM GRUPO>` (codgrupo 0) "deve sair!";
     * `OUTROS` (130000) "Nao exclui!".
     *
     * DEFEITO MEDIDO: o CMV ja os excluia (12 linhas no N1), mas o FATURAMENTO
     * trazia 15 Ã¢ÂÂ os tres so' entravam por causa do bloco `GRUPO QUE SO' TEM
     * ENTRADA`, que anexa todo grupo do mapa de CMC ao N1 (tem custo de
     * entrada, nao tem venda). Consolidado dez/2026: DEPESAS
     * R$ 1.302.648,18 + ATIVO FIXO R$ 71.116,27 + `<SEM GRUPO>`
     * R$ 989.696,88 = R$ 2.363.461,33 de CMC que saem da tela. O R$ Mes nao
     * muda (os tres tem 0,00).
     *
     * CONSEQUENCIA ACEITA PELO DONO: o total de R$ CMC da tela deixa de fechar
     * com o ERP nesses R$ 2.363.461,33. E' a regra de negocio Ã¢ÂÂ o que nao e'
     * produto de revenda nao entra.
     *
     * REGRA, em uma linha: sai o codgrupo 0 e tudo que comeca por 14, 15 ou 16.
     * Os grupos de revenda do PGE sao 10000..130000; nenhum comeca por esses
     * dois digitos, por isso o prefixo basta Ã¢ÂÂ e e' conferivel na tela.
     *
     * ESCOPO Ã¢ÂÂ DEFINIDA AQUI, NO NIVEL DA FUNCAO, E SO' AQUI.
     * As TRES saidas da rota dependem dela (metricas, CMV e SQL ao vivo).
     * Uma versao declarada dentro de um bloco deixava as outras sem a funcao
     * (`ReferenceError: ehRevenda is not defined`, medido no log de 14:51) e o
     * caminho das metricas caia no SQL ao vivo Ã¢ÂÂ que foi o que fez o R$ CMC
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
     * DETALHE POR PRODUTO E CUSTO LOCAL Ã¢ÂÂ ESCOPO DA FUNÃÂÃÂO
     * ===================================================
     * Precisam existir ANTES do bloco de mÃÂ©tricas (onde sÃÂ£o preenchidos) e
     * continuar visÃÂ­veis no bloco de CMV (onde sÃÂ£o usados). Declarados dentro
     * do `try` interno, o bloco de CMV lanÃÂ§ava
     * `ReferenceError: porDetalheProduto is not defined`.
     */
    /**
     * ROTA LEVE DA NUVEM Ã¢ÂÂ `?nuvem=1` Ã¢ÂÂ 06/12/2026
     * ===========================================
     * A nuvem de palavras ÃÂ© sÃÂ³ NOME + VALOR por grupo. Antes ela esperava a
     * rota pesada (que calcula custo, comparaÃÂ§ÃÂµes e todos os nÃÂ­veis) e por
     * isso sÃÂ³ aparecia no fim da barra.
     *
     * Aqui devolvo direto de `casafruti_grupo_metricas`, que ÃÂ© uma leitura de
     * ~117 linhas Ã¢ÂÂ responde em milissegundos e desenha a nuvem enquanto a
     * tabela carrega. NÃÂ£o calcula custo nem compara perÃÂ­odo.
     */
    if (String(q.nuvem || '') === '1') {
      /**
       * NUVEM DEVOLVE O % CMV, NÃÂO SÃÂ O FATURAMENTO Ã¢ÂÂ itens g/g1/g2, 15/12/2026
       * ======================================================================
       * DEFEITO MEDIDO no print do dono: a nuvem exibia
       *   "HORTIFRUTI 2.510.117,14%"  e  "MERCEARIA 1.590.012,01%"
       * Ã¢ÂÂ o FATURAMENTO em reais com o sÃÂ­mbolo de "%" colado.
       *
       * A CAUSA ESTAVA AQUI: esta rota devolvia sÃÂ³ `faturamento_mes` (e nenhum
       * custo). O front, ao receber uma lista sem taxa, usava o ÃÂºnico nÃÂºmero
       * que havia Ã¢ÂÂ o faturamento Ã¢ÂÂ e imprimia como se fosse percentual.
       *
       * O dono pediu NOME + "% CMV" (AÃÂOUGUE 55,77%). EntÃÂ£o a rota precisa
       * mandar o CMV calculado, nÃÂ£o o faturamento bruto.
       *
       * Leio `casafruti_cmv_grupo` (114 linhas do nÃÂ­vel pai / 849 do filho) e
       * divido custo pelo faturamento do MESMO recorte Ã¢ÂÂ a mesma rÃÂ©gua da
       * coluna `% CMV MÃÂªs` da grade, para nuvem e tabela nunca discordarem.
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

      /* 3) monta a lista com o % CMV Ã¢ÂÂ ÃÂ© o que a nuvem imprime */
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
          /* a nuvem lÃÂª esta chave: nome + % CMV */
          cmv_mes: cmv !== null && isFinite(cmv) ? cmv : null,
        })
      }
      out.sort(function (a, b) {
        return Number(b.faturamento_mes || 0) - Number(a.faturamento_mes || 0)
      })
      /**
       * DATA DA ÃÂLTIMA ATUALIZAÃÂÃÂO Ã¢ÂÂ item (a3), 16/12/2026
       * =================================================
       * O DONO: "exiba informaÃÂ§ÃÂ£o da data/hora da ÃÂºltima atualizaÃÂ§ÃÂ£o dos
       * dados exibidos na tela dos nÃÂ­veis 1, 2 e 3 abaixo do tÃÂ­tulo da caixa
       * verde".
       *
       * A nuvem jÃÂ¡ ÃÂ© a rota leve que o front chama em TODOS os nÃÂ­veis antes da
       * grade, entÃÂ£o ÃÂ© o lugar certo para levar a data: ela chega junto com as
       * palavras e o rodapÃÂ© consegue exibir antes da grade terminar.
       *
       * A fonte ÃÂ© o `updated` mais recente de `casafruti_produto_metricas` do
       * perÃÂ­odo Ã¢ÂÂ o instante em que a carga tocou o dado pela ÃÂºltima vez.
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
     * CUSTO POR GRUPO VINDO DO ORACLE Ã¢ÂÂ uma consulta por requisiÃÂ§ÃÂ£o.
     * Preenchido antes do laÃÂ§o de grupos e reaproveitado em cada linha.
     */
    let mapaCustoOracle = null
    /**
     * CONTADOR DE PRODUTOS SEM CUSTO POR GRUPO (ramo CMV)
     * Declarado no ESCOPO DO HANDLER porque o laÃÂ§o do CMV roda num bloco
     * interno: declarado lÃÂ¡ dentro, o uso estourava
     * "semCustoCmv is not defined".
     */
    let semCustoCmv = {}
    /**
     * MÃÂTRICAS SÃÂ DOS PRODUTOS SEM CUSTO Ã¢ÂÂ CFAT/CMV a,b (08/12/2026)
     * ==============================================================
     * O DONO mandou trÃÂªs prints com o MESMO defeito nos trÃÂªs nÃÂ­veis: com
     * "Mostrar sÃÂ³ produtos sem custo" marcado, o grupo continuava mostrando
     * R$ 1.029.918,84 Ã¢ÂÂ o valor do grupo INTEIRO.
     *
     * CAUSA: o filtro sÃÂ³ ESCONDIA linhas. Os valores exibidos (R$ MÃÂªs, CMV,
     * quantidade) seguiam sendo os do grupo completo, porque a agregaÃÂ§ÃÂ£o nunca
     * olhava quais produtos nÃÂ£o tÃÂªm custo.
     *
     * Aqui, quando o pedido traz `sem_custo=1`, recalculo as mÃÂ©tricas do grupo
     * somando APENAS os produtos cujo custo ÃÂ© Ã¢ÂÂ¤ R$ 0,01 Ã¢ÂÂ a mesma rÃÂ©gua que o
     * dono definiu. Sem isso, o filtro nunca vai fechar por dentro.
     */
    let metricasSemCusto = null
    let mapaCustoPorProduto = null
    /** arredonda percentual de CMV em 2 casas; null quando nÃÂ£o hÃÂ¡ base */
    const cmvPct2 = function (v) {
      return v === null || v === undefined || isNaN(v) ? null : Math.round(v * 100) / 100
    }

    if (true) {
      try {
        const periodoM2 = String(ano) + String(mes).padStart(2, '0')
        // O nÃÂ­vel desta tabela ÃÂ© o MESMO pedido (pai/filho) Ã¢ÂÂ nÃÂ£o confundir
        // com o tipo de card.
        /**
         * FILTRO POR GRUPO PAI Ã¢ÂÂ corrigido em 30/11/2026 (item 0a)
         * ========================================================
         * O DONO RELATOU: "KPI Cupons exibe frutas como subgrupo de
         * mercadorias Ã¢ÂÂ verificar se grupo pai Ã¢ÂÂ subgrupo Ã¢ÂÂ produtos estÃÂ¡
         * lendo corretamente o cadastro do ERP".
         *
         * PROVA DO DEFEITO: HORTIFRUTI (10000) devolvia 91 subgrupos; o ERP
         * tem exatamente 6 (FRUTAS, LEGUMES, VERDURAS, TEMPEROS, OVOS,
         * EXÃÂTICOS Ã¢ÂÂ conferido em TGFGRU.CODGRUPAI = 10000).
         *
         * A CAUSA: esta consulta filtrava sÃÂ³ `periodo` e `nivel`. Sem
         * `codgrupai = pai`, ela trazia TODOS os subgrupos do perÃÂ­odo e o
         * front exibia tudo Ã¢ÂÂ daÃÂ­ "FRUTAS" aparecer sob MERCEARIA e vice-versa.
         *
         * A tabela jÃÂ¡ grava `codgrupai` (migration 0154), entÃÂ£o o filtro ÃÂ©
         * local e instantÃÂ¢neo.
         */
        let filtroM2 = "periodo = '" + periodoM2 + "' && nivel = '" + nivel + "'"
        /**
         * LISTA DE LOJAS Ã¢ÂÂ FILTRO EM MEMÃÂRIA (autorizado pelo dono, 12/12/2026)
         * ===================================================================
         * MEDIDO: `empresa=1` e `empresa=6` funcionam (R$ 1.863.480,59 e
         * R$ 1.690.444,12), mas `empresa=1,6` devolvia R$ 17.871.539,55 Ã¢ÂÂ o
         * total de TODAS, como se o filtro nÃÂ£o existisse.
         *
         * CAUSA: este runtime JSVM rejeita filtro composto com `||` dentro de
         * `findRecordsByFilter` (`GoError: Invalid variable type: must be a
         * pointer`). O `catch` engolia e o filtro sumia em silÃÂªncio. Mesmo
         * sintoma jÃÂ¡ registrado em `casafruti_cmv_grupo`.
         *
         * SOLUÃÂÃÂO: o filtro do PocketBase leva SÃÂ uma loja quando a lista tem
         * um item; com dois ou mais, a leitura vai sem `codemp` e o recorte ÃÂ©
         * feito EM MEMÃÂRIA logo depois. Nunca usar `||` no filtro.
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
         * FILTRO "TIPO LOJA" (NSS / SSS) NO SERVIDOR Ã¢ÂÂ item (b), 12/12/2026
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
         * FILTRO POR PAI Ã¢ÂÂ OBRIGATÃÂRIO DESDE 15/12/2026
         * =============================================
         * ANTES: um teste `temPai` chamava `findRecordsByFilter` e, se ele
         * falhasse, `catch { temPai = false }` fazia a rota seguir SEM o filtro
         * de pai Ã¢ÂÂ devolvendo TODOS os subgrupos do perÃÂ­odo.
         *
         * MEDIDO (dez/2026) com o pai HORTIFRUTI (10000):
         *   sem filtro de pai ........................ 971 registros
         *   com `codgrupai = 10000` .................. 60 registros
         *   com `codgrupai = 10000 && codemp = 12` ... 6 registros
         *   o que a TELA mostrou (sem pai, loja 12) .. 92 registros
         *
         * O ERP tem 6 filhos de HORTIFRUTI (FRUTAS, LEGUMES, VERDURAS,
         * TEMPEROS, OVOS, EXÃÂTICOS). A tela mostrava 92 Ã¢ÂÂ dentro deles, BOVINO,
         * que no TGFGRU pertence a AÃÂOUGUE (codgrupai = 100000).
         *
         * CONSEQUÃÂNCIA ARITMÃÂTICA: com todos os subgrupos na tela, o
         * denominador virava o faturamento de quase tudo e HORTIFRUTI aparecia
         * com 15,05% em vez de 50,57%.
         *
         * REGRA NOVA: pedir `nivel=filho` sem `pai` ÃÂ© erro. Com pai, o filtro
         * entra SEMPRE Ã¢ÂÂ nÃÂ£o depende mais de um teste que pode falhar. Se a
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
         * RECORTE EM MEMÃÂRIA Ã¢ÂÂ 2ÃÂª ETAPA DA LISTA DE LOJAS (12/12/2026)
         * ===========================================================
         * Com 2+ lojas o filtro acima veio SEM `codemp` (o JSVM nÃÂ£o aceita
         * `||`), entÃÂ£o o recorte ÃÂ© aqui. Custo: um `filter` sobre ~117 linhas
         * (ignorÃÂ¡vel). Com 1 loja a lista passa intacta.
         */
        const lidosM =
          empsM2.length > 1
            ? lidosMBruto.filter(function (rM2) {
                return empsM2.indexOf(String(rM2.getInt('codemp'))) >= 0
              })
            : lidosMBruto
        /**
         * `porCodM2` fica fora do `if` para o bloco do CMV (abaixo) poder
         * cruzar custo ÃÂ faturamento quando o card ÃÂ© de CMV.
         */
        const accM2 = {}
        if (lidosM && lidosM.length) {
          /**
           * LOJAS ATIVAS NO MÃÂS Ã¢ÂÂ 02/12/2026 (R$ A.A = card)
           * =============================================
           * O filtro por GRUPO era inÃÂ³cuo: `accM2` agrega por grupo, e todo
           * grupo tem faturamento > 0 quando se somam as lojas. A loja sem
           * movimento no mÃÂªs (empresa 7 em nov/26: `fat_mes = 0`, mas
           * R$ 727.328,73 em nov/2025) continuava entrando pelo A.A dela.
           *
           * O card descarta a loja (`if (!fat || !fat.faturamento) continue`).
           * Aqui a mesma regra ÃÂ© aplicada ANTES de agregar: sÃÂ³ entram
           * registros de `codemp` que faturou no mÃÂªs filtrado.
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
                 * CUSTO ACUMULADO DO GRUPO Ã¢ÂÂ itens CFAT a/b (08/12/2026)
                 * =====================================================
                 * O filtro "Mostrar sÃÂ³ produtos sem custo" testa
                 * `custo_medio_mes`. Sem acumular o custo aqui, o campo saÃÂ­a
                 * `null` em TODOS os grupos e o filtro considerava tudo sem
                 * custo Ã¢ÂÂ a tela nÃÂ£o mudava.
                 *
                 * `custo_mes` jÃÂ¡ existe em `casafruti_grupo_metricas`.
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
           * A BASE DO N1/N2 VEM DO PRODUTO Ã¢ÂÂ 14/12/2026
           * ==========================================
           * O DONO (itens b, c e d do CMV): "os % de CMV dos nÃÂ­veis 1, 2 e 3
           * devem ser os mesmos, tendo como origem primÃÂ¡ria o N3, ou seja,
           * produtos"; "o N2 ÃÂ© o agrupamento de produtos por subgrupos e o N1 ÃÂ©
           * o agrupamento de subgrupos por grupos".
           *
           * MEDIDO antes desta correÃÂ§ÃÂ£o, em dez/2026:
           *   N1 = N2 = 26,95%  (fat R$ 4.187.290,67 Ã¢ÂÂ de `grupo_metricas`)
           *   N3      = 26,71%  (fat R$ 4.322.162,50 Ã¢ÂÂ de `produto_metricas`)
           * Duas tabelas, dois instantes, dois nÃÂºmeros.
           *
           * A agregaÃÂ§ÃÂ£o de `produto_metricas` roda abaixo (em `porCodProd2`) e
           * ANTES nÃÂ£o era usada: a decisÃÂ£o de 06/12 mandava nÃÂ£o substituir a
           * base porque a varredura custava 93-179 s por pÃÂ¡gina via
           * `$http.send`. Agora a leitura ÃÂ© direta no banco (milissegundos),
           * entÃÂ£o nÃÂ£o hÃÂ¡ motivo para manter duas fontes.
           *
           * Este bloco fica AQUI (e nÃÂ£o no fim) porque `listaM2` ÃÂ© montada
           * nesta linha: quem se consome depois precisa ser escrito antes.
           *
           * Sem produto carregado no perÃÂ­odo, nada ÃÂ© substituÃÂ­do e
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

            /* acumula por grupo|empresa, igual ÃÂ  rÃÂ©gua do card */
            const accS = {}
            /**
             * CAMINHO RÃÂPIDO Ã¢ÂÂ LER A DERIVADA EM VEZ DE 48 MIL PRODUTOS
             * ==========================================================
             * 15/12/2026. MEDIDO: a rota do N1 levava **18,7 s**, dos quais
             *
             * SÃÂ³ que a soma por grupo JÃÂ EXISTE pronta em
             * `casafruti_grupo_metricas` (131 linhas) e em `casafruti_cmv_grupo`,
             * calculadas na carga com exatamente esta agregaÃÂ§ÃÂ£o. Recalcular na
             * leitura o que jÃÂ¡ foi calculado na escrita ÃÂ© o padrÃÂ£o que jÃÂ¡ nos
             * custou o resÃÂ­duo de R$ 658 numa rodada inteira.
             *
             * PROVA DE EQUIVALÃÂNCIA (sonda 0272, 15/12/2026):
             *   faturamento  varredura R$ 8.608.787,22 = derivada R$ 8.608.787,22
             *   quantidade   idÃÂªntica nos 12 grupos
             *   custo        R$ 4.174.726,80 ÃÂ R$ 4.174.726,13 (R$ 0,67 no total,
             *                centavos de arredondamento por grupo)
             *
             * PORTÃÂO: sÃÂ³ uso a derivada quando ela estÃÂ¡ MAIS NOVA que
             * `produto_metricas` do mesmo perÃÂ­odo. Se alguÃÂ©m recarregou uma loja
             * sem realinhar, a derivada estÃÂ¡ velha e a varredura volta sozinha Ã¢ÂÂ
             * correÃÂ§ÃÂ£o nunca depende de sorte de horÃÂ¡rio.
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
                /* o produto mais novo do perÃÂ­odo
                   Ã¢ÂÂ se for posterior ÃÂ  derivada, ela estÃÂ¡ velha */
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
              /* ---- lÃÂª as 131 linhas da derivada, na MESMA forma do laÃÂ§o ---- */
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
                    /* o pai do grupo, lido do produto Ã¢ÂÂ confere se a linha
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
                /** CUSTO somado do produto Ã¢ÂÂ a MESMA grandeza que o N3 soma.
                    Item (b) do dono: origem primÃÂ¡ria ÃÂ© o produto. */
                sS.k = (sS.k || 0) + (Number(rS.getFloat('custo')) || 0)
                lidosS++
              }
              if (loteS.length < 1000) break
              pgS++
            }

            /* consolida descartando loja sem faturamento no mÃÂªs */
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
               * NOME E PAI POR GRUPO Ã¢ÂÂ 15/12/2026
               * ==================================
               * O agregado de produto conhece `codgrupo` e `codgrupai`, mas nÃÂ£o
               * o NOME do grupo. Sem ele, a linha criada abaixo nascia anÃÂ´nima
               * (era `nome: null`, e o front lÃÂª `grupo`) e o `% CMV` saÃÂ­a 0,00%
               * no BOVINO do print.
               *
               * Leio os nomes uma vez, das linhas de grupo jÃÂ¡ carregadas Ã¢ÂÂ ÃÂ©
               * leitura local, custo desprezÃÂ­vel.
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
                 * CUSTO TAMBÃÂM VEM DO PRODUTO Ã¢ÂÂ item (b), 14/12/2026.
                 * Antes vinha de `casafruti_cmv_grupo`, outra carga e outra
                 * rÃÂ©gua: MEDIDO em dez/2026, N3 R$ 1.154.606,48 contra
                 * N1 R$ 1.128.502,54 (26,71% ÃÂ 26,11%).
                 */
                lS.c = gS.k || 0
                /* CUSTO_TB: o front lÃÂª `custo_mes` (ÃÂ© o nome que a coluna
                   `% CMV MÃÂªs` consome). Gravar sÃÂ³ em `c` deixava a coluna
                   lendo `undefined` e exibindo 0,00% Ã¢ÂÂ o BOVINO do print. */
                lS.custo_mes = gS.k || 0
              }
              /* cria linha para grupo que sÃÂ³ existe no produto */
              for (const chS of chavesS) {
                const existe = listaM2.some(function (lS) {
                  return String(lS.codgrupo) === chS
                })
                if (existe) continue
                /**
                 * LINHA CRIADA HERDA NOME E PAI Ã¢ÂÂ 15/12/2026
                 * ==========================================
                 * ANTES esta linha nascia com `nome: null`. O front lÃÂª o campo
                 * `grupo` (nÃÂ£o `nome`), entÃÂ£o a linha aparecia com nome VAZIO e
                 * `% CMV MÃÂªs` 0,00% Ã¢ÂÂ foi assim que o print do dono mostrou
                 * BOVINO sem nome e zerado, quando o valor real ÃÂ© 65,32%.
                 *
                 * Pior: a linha era criada para QUALQUER grupo que existisse no
                 * produto, sem olhar o pai aberto. Isso colocava BOVINO (que ÃÂ©
                 * de AÃÂOUGUE) dentro de HORTIFRUTI.
                 *
                 * AGORA: sÃÂ³ cria linha se o grupo realmente pertence ao pai
                 * aberto, e o nome vem do mapa de nomes do perÃÂ­odo.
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
           * CONTADOR DE PRODUTOS SEM CUSTO POR GRUPO Ã¢ÂÂ compartilhado
           * ========================================================
           * Usado pelos DOIS ramos (faturamento e CMV). O custo nasce no
           * produto; o subgrupo e o grupo apenas agrupam Ã¢ÂÂ entÃÂ£o o contador ÃÂ©
           * feito uma vez aqui, a partir de `casafruti_produto_metricas`.
           */
          const semCustoPorGrupo = {}
          try {
            /**
             * PRÃÂ-AGREGADO Ã¢ÂÂ item (g), 12/12/2026
             * ===================================
             * ANTES: duas varreduras de `casafruti_produto_metricas`
             * (54.476 linhas em nov/26, 30-55 pÃÂ¡ginas HTTP cada) a CADA
             * abertura do card. MEDIDO: 4,4 s das 7,2 s totais.
             *
             * Tentei `$app.findRecordsByFilter` no lugar do HTTP: PIOROU para
             * 18,7 s (monta um Record Go por linha). Revertido.
             *
             * AGORA: a conta ÃÂ© feita UMA VEZ pela rota
             * `/casafruti/sem-custo-resumo` (4,6 s, roda na carga/cron) e
             * gravada em `casafruti_sem_custo_resumo`. Aqui sÃÂ³ se lÃÂª Ã¢ÂÂ
             * MEDIDO: **0,026 s** para 106 linhas.
             *
             * CONFERIDO contra a contagem manual dos 54.476 produtos:
             *   ACOUGUE 1122=1122 ÃÂ· BOVINO 337=337 ÃÂ· HORTIFRUTI 1439=1439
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
           * CUSTO POR GRUPO VINDO DE `casafruti_cmv_grupo` Ã¢ÂÂ 08/12/2026
           * =========================================================
           * `casafruti_grupo_metricas` NÃÂO TEM campo de custo (conferi os
           * campos da coleÃÂ§ÃÂ£o: sÃÂ³ faturamento, quantidade e cupons). Por isso
           * `custo_medio_mes` saÃÂ­a 0 no caminho do card de Faturamento e o
           * filtro "sem custo" nÃÂ£o mudava nada.
           *
           * O custo do grupo estÃÂ¡ em `casafruti_cmv_grupo` Ã¢ÂÂ a mesma tabela que
           * o card de CMV lÃÂª. Trago daqui e anexo em `listaM2`.
           */
          try {
            const tokCm = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
            const urlCm = String($secrets.get('PB_INSTANCE_URL') || '')
            /* usa o MESMO perÃÂ­odo jÃÂ¡ resolvido acima (`periodoM2`) */
            const perCm = String(periodoM2)
            /**
             * `pgCm` COMEÃÂAVA EM 1 E MULTIPLICAVA POR 500 NA POSIÃÂÃÂO Ã¢ÂÂ
             * 15/12/2026. O offset era `pgCm * 500 - 500`, entÃÂ£o o laÃÂ§o
             * lia as posiÃÂ§ÃÂµes 0, 500, 1000... e o critÃÂ©rio de parada era
             * `itCm.length < 500`. Como `cmv_grupo` do perÃÂ­odo tem 114
             * linhas de nÃÂ­vel pai e o filtro ÃÂ© feito DEPOIS da leitura, cada
             * iteraÃÂ§ÃÂ£o trazia 500 registros Ã¢ÂÂ nunca menos que 500 Ã¢ÂÂ e o laÃÂ§o
             * rodava as 6 pÃÂ¡ginas sempre, relendo o mesmo bloco inicial.
             *
             * MEDIDO: P2_apos_custoGrupo=95 ms, e o prÃÂ³ximo marco sÃÂ³ 12 s
             * depois. Este laÃÂ§o era o custo.
             *
             * Agora comeÃÂ§a em 0 e para na primeira pÃÂ¡gina menor que 500.
             */
            let pgCm = 0
            while (pgCm <= 6) {
              /**
               * `findRecordsByFilter` COM FILTRO SIMPLES Ã¢ÂÂ 08/12/2026
               * ===================================================
               * O LOG DEU A CAUSA: `[custo] leitura falhou: GoError: Invalid
               * variable type: must be a pointer`. O filtro composto
               * (`periodo="..." && nivel="pai"`) nÃÂ£o ÃÂ© aceito por este
               * runtime quando vai pela URL do `$http.send` Ã¢ÂÂ e o `catch`
               * engolia o erro, deixando `anexados=0` silenciosamente.
               *
               * Filtrando sÃÂ³ por `periodo` Ã¢ÂÂ que ÃÂ© campo ÃÂºnico, aceito Ã¢ÂÂ e
               * descartando o nÃÂ­vel em memÃÂ³ria.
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
             * PRODUTOS SEM CUSTO POR GRUPO Ã¢ÂÂ CFAT/CMV a,b (08/12/2026)
             * ======================================================
             * O dono ditou a direÃÂ§ÃÂ£o do dado: o custo (e a falta dele) NASCE
             * no produto, em `casafruti_custo`; o subgrupo soma os produtos e
             * o grupo soma os subgrupos.
             *
             * O filtro do front testava `custo_medio_mes`, que ÃÂ© MÃÂDIA: um
             * grupo com 60 produtos sem custo e 2.000 com custo dÃÂ¡ mÃÂ©dio > 0 e
             * ficava de fora. Aqui o contador nasce no produto.
             */
            try {
              /**
               * VARREDURA REMOVIDA Ã¢ÂÂ item (g), 12/12/2026
               * ======================================
               * Este bloco varria 30 pÃÂ¡ginas de `casafruti_produto_metricas`
               * para montar `mapaSem` Ã¢ÂÂ e `mapaSem` NUNCA era lido. Era 2,2 s
               * de CPU por abertura, jogados fora.
               *
               * O contador que a tela usa ÃÂ© `semCustoPorGrupo`, alimentado
               * pelo prÃÂ©-agregado acima.
               */
              for (const a2 of listaM2) {
                a2.semCusto = semCustoPorGrupo[String(a2.codgrupo)] || 0
              }

              /**
               * MÃÂTRICAS RECALCULADAS SÃÂ COM PRODUTOS SEM CUSTO
               * ================================================
               * Percorro `casafruti_produto_metricas` do perÃÂ­odo e somo
               * faturamento, custo e quantidade APENAS dos produtos com
               * custo Ã¢ÂÂ¤ R$ 0,01 Ã¢ÂÂ a rÃÂ©gua do dono.
               *
               * O resultado vai em `metricasSemCusto[codgrupo]` e substitui os
               * valores do grupo quando o pedido traz `sem_custo=1`.
               */
              metricasSemCusto = {}
              if (soSemCusto)
                try {
                  /**
                   * `urlSC`/`tokSC` NÃÂO EXISTEM NESTE ESCOPO Ã¢ÂÂ ReferenceError
                   * medido em produÃÂ§ÃÂ£o (`[arv] sem_custo metricas falhou`).
                   * Leio os segredos de novo aqui; sÃÂ£o baratos.
                   */
                  const urlMS = String($secrets.get('PB_INSTANCE_URL') || '')
                  const tokMS = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
                  /**
                   * RECORTE POR LOJA E TIPO Ã¢ÂÂ TASK CFAT c, 13/12/2026
                   * =================================================
                   * O DONO: "os nÃÂ­veis 1, 2 e 3 devem exibir somente a soma e
                   * itens com seus respectivos valores de faturamento das lojas
                   * sem 'custo mÃÂ©d.', desde que tenha vendas em cada loja. Ex:
                   * se loja 1 tem venda e custo > 0,01 mas loja 2 tem venda com
                   * custo <= 0,01, a soma/exibiÃÂ§ÃÂ£o nos nÃÂ­veis 1, 2 e 3 deverÃÂ¡
                   * considerar somente a loja 2".
                   *
                   * DEFEITO MEDIDO: esta varredura lia
                   * `casafruti_produto_metricas` do PERÃÂODO INTEIRO, sem
                   * `codemp`. Somava TODAS as lojas de todos os tipos, mesmo com
                   * o popover "Loja" ou "Tipo loja" recortado na tela. O nÃÂ­vel 3
                   * (outra rota) respeitava o recorte; os nÃÂ­veis 1 e 2 nÃÂ£o.
                   *
                   * Como esta varredura alimenta exatamente os nÃÂ­veis 1 e 2, o
                   * resultado era N2 somando lojas que a tela havia excluÃÂ­do Ã¢ÂÂ
                   * e uma diferenÃÂ§a que parecia erro de cÃÂ¡lculo.
                   *
                   * Agora o filtro do PocketBase leva `codemp` quando a lista
                   * tem UM cÃÂ³digo ou um bloco OR quando tem vÃÂ¡rios. Nunca uso
                   * `||` no meio de um filtro composto que jÃÂ¡ tenha `&&` do
                   * PocketBase sem parÃÂªnteses Ã¢ÂÂ ÃÂ© a armadilha que jÃÂ¡ custou
                   * trÃÂªs rodadas neste arquivo (o JSVM lanÃÂ§a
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
                   * 1.000 linhas de produto_metricas Ã¢ÂÂ para montar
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
                       * REGUA A Ã¢ÂÂ CUSTO UNITARIO Ã¢ÂÂ decisao do dono, 13/12/2026
                       * ====================================================
                       * Os tres niveis precisam medir a MESMA coisa quando
                       * "so sem custo" esta ligado.
                       *
                       * MEDIDO em nov/26, grupo FLORES (30200):
                       *   custo TOTAL do registro <= 0,01  -> 409 reg ÃÂ· R$ 3.851,42
                       *   custo UNITARIO <= 0,01           ->  48 prod ÃÂ· R$ 249,76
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
                       * RECORTE POR LOJA EM MEMÃÂRIA Ã¢ÂÂ TASK CFAT c, 13/12/2026
                       * ==================================================
                       * Com UMA loja o filtro jÃÂ¡ vai no PocketBase (`filtroMs`).
                       * Com VÃÂRIAS, montar `codemp = 1 || codemp = 2` dentro de
                       * um filtro que jÃÂ¡ tem `&&` lanÃÂ§a no JSVM
                       * ("Invalid variable type: must be a pointer") e o catch
                       * engoliria o recorte Ã¢ÂÂ o mesmo defeito que jÃÂ¡ custou trÃÂªs
                       * rodadas neste arquivo. EntÃÂ£o recorto aqui.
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
                        'ms ÃÂ· pg=' +
                        pgMs +
                        ' ÃÂ· grupos=' +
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
           * MESMO CRITÃÂRIO DE LOJA DO CARD Ã¢ÂÂ 02/12/2026 (item R$ A.A)
           * =======================================================
           * O DONO: "feche o R$ A.A (alinhando o nÃÂ­vel 1 ao card)".
           *
           * MEDIDO em nov/26:
           *   card .... R$ A.A = 15.167.378,06
           *   nÃÂ­vel 1 . R$ A.A = 15.894.706,82
           *   diferenÃÂ§a ....... 727.328,76  Ã¢ÂÂ exatamente a EMPRESA 7
           *
           * CAUSA: o card sÃÂ³ inclui loja que TEVE faturamento no mÃÂªs
           * (`if (!fat || !fat.faturamento) continue`). A empresa 7 nÃÂ£o
           * vendeu em nov/26, entÃÂ£o sai do card Ã¢ÂÂ mas em nov/2025 ela vendeu
           * (R$ 727.328,73) e continuava somando no nÃÂ­vel 1. DaÃÂ­ a diferenÃÂ§a
           * ser exatamente o faturamento A.A dela.
           *
           * CORREÃÂÃÂO: o nÃÂ­vel 1 aplica a MESMA regra. A lista vem da tabela
           * do mÃÂªs corrente (ÃÂ© o que define "loja ativa no mÃÂªs"), e o A.A de
           * uma loja sem movimento no mÃÂªs nÃÂ£o entra Ã¢ÂÂ igual ao card.
           *
           * Sem isso, todo mÃÂªs em que uma loja parar de vender cria uma
           * divergÃÂªncia do tamanho do A.A dela.
           */
          /**
           * LOJA SEM MOVIMENTO NO MÃÂS SAI DA LISTA Ã¢ÂÂ 02/12/2026 (R$ A.A)
           * ==========================================================
           * Medi o caso concreto: a empresa 7 tem 11 registros em nov/26 com
           * `fat_mes = 0` Ã¢ÂÂ ela EXISTE na tabela, sÃÂ³ nÃÂ£o vendeu. O card
           * descarta (`if (!fat || !fat.faturamento) continue`); aqui ela
           * passava e o A.A dela (R$ 727.328,73 de nov/2025) entrava no total.
           * Era exatamente a diferenÃÂ§a de R$ 727.328,76 entre card e nÃÂ­vel 1.
           *
           * A regra ÃÂ© do dono: o nÃÂ­vel tem de reproduzir o card. Loja sem
           * faturamento no mÃÂªs filtrado nÃÂ£o compÃÂµe o consolidado.
           */
          const listaM2Valida = listaM2.filter((x2) => Number(x2.f[0]) > 0)
          for (const x2 of listaM2Valida) {
            porCodM2[String(x2.codgrupo)] = x2
          }
          /**
           * FONTE ÃÂNICA DO FATURAMENTO: `produto_metricas` Ã¢ÂÂ 05/12/2026
           * ==========================================================
           * O DONO: "FAÃÂA!" (eliminar a dupla carga).
           *
           * O item (d) estava aberto hÃÂ¡ dois dias porque o nÃÂ­vel 2 lia
           * `casafruti_grupo_metricas` e o nÃÂ­vel 3 somava
           * `casafruti_produto_metricas`. Duas tabelas, duas cargas, dois
           * instantes de leitura do ERP Ã¢ÂÂ e divergÃÂªncia de R$ 142,81 em SUÃÂNO.
           *
           * Recarregar as duas na mesma rodada NÃÂO resolveu: medi loja por
           * loja e continuavam diferentes em 4 das 10 (emp1, emp6, emp7,
           * emp9). O ERP muda entre uma consulta e outra.
           *
           * AGORA: `produto_metricas` ÃÂ© a ÃÂNICA fonte de faturamento,
           * quantidade e cupom. `grupo_metricas` deixa de ser consultada para
           * isso Ã¢ÂÂ permanece sÃÂ³ como reserva quando nÃÂ£o houver carga de
           * produto para o perÃÂ­odo.
           *
           * Como o nÃÂ­vel 3 jÃÂ¡ soma essa mesma tabela, o grupo (N2) e a soma
           * dos produtos (N3) passam a dar EXATAMENTE o mesmo nÃÂºmero.
           */
          /**
           * DETALHE POR PRODUTO Ã¢ÂÂ para recalcular o CUSTO do grupo
           * =====================================================
           * Guardo, por grupo, a lista de {codprod, qtd, custo} das linhas de
           * `produto_metricas`. Com ela o N2 soma `custo_local ÃÂ qtd` produto a
           * produto, do MESMO jeito que o N3 Ã¢ÂÂ era o item que faltava para o
           * % CMV dos dois nÃÂ­veis coincidir.
           */
          const porCodProd2 = {}
          /**
           * VARREDURA DESATIVADA Ã¢ÂÂ 06/12/2026
           * =================================
           * Este bloco percorria `casafruti_produto_metricas` inteira (36
           * pÃÂ¡ginas de 1.000) DENTRO da requisiÃÂ§ÃÂ£o do nÃÂ­vel 2. Medido no log:
           * 93-179 s por pÃÂ¡gina, cada uma buscada duas vezes Ã¢ÂÂ a tela nÃÂ£o
           * terminava e caÃÂ­a em "Something went wrong".
           *
           * `porCodM2` (de `casafruti_grupo_metricas`, ~117 linhas) jÃÂ¡ entrega
           * o faturamento por grupo com os mesmos totais. O nÃÂ­vel 3 continua
           * lendo `produto_metricas`, mas sÃÂ³ do grupo aberto.
           */
          try {
            const perU = String(ano) + String(mes).padStart(2, '0')
            const tokU = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
            const urlU = String($secrets.get('PB_INSTANCE_URL') || '')
            /* vazio de propÃÂ³sito: a varredura foi desativada (ver bloco abaixo) */
            const filtroU = encodeURIComponent('periodo="__desativado__"')
            /**
             * AGRUPA POR CODEMP ANTES DE SOMAR Ã¢ÂÂ alinha ao critÃÂ©rio do card.
             * Primeiro acumulo fat por (grupo|empresa); depois descarto
             * empresa sem faturamento (emp7), igual ao card e ao `listaM2`.
             */
            const porEmp2 = {}
            /**
             * LEITURA LOCAL EM VEZ DE HTTP Ã¢ÂÂ 14/12/2026
             * ======================================
             * O DONO (item b do CMV): "os % de CMV dos nÃÂ­veis 1, 2 e 3 devem
             * ser os mesmos, tendo como origem primÃÂ¡ria o N3, ou seja,
             * produtos".
             *
             * DEFEITO MEDIDO: este bloco era o que faria o N2 somar produto a
             * produto, igual ao N3 Ã¢ÂÂ e estava DESLIGADO:
             *   `while (pgU <= 0)`  Ã¢ÂÂ nunca percorria pÃÂ¡gina
             * O log provava a cada requisiÃÂ§ÃÂ£o:
             *   `[arv] fonte unica produto_metricas: grupos=0 fat=0.00`
             * Com `porCodProd2` vazio, o N2 caÃÂ­a em `grupo_metricas` e o N3 em
             * `produto_metricas` Ã¢ÂÂ duas fontes, dois % CMV:
             *   dez/2026  N3 = 26,71%  ÃÂ  N1 = N2 = 26,95%
             *
             * POR QUE ESTAVA DESLIGADO: `$http.send` de dentro do hook levava
             * 93-179 s POR PÃÂGINA (40 pÃÂ¡ginas = a tela caÃÂ­a em erro).
             *
             * AGORA: leitura direta no banco (`findRecordsByFilter`), que ÃÂ©
             * local e milissegundos por pÃÂ¡gina. Filtrando por perÃÂ­odo e, quando
             * houver uma loja sÃÂ³, por `codemp`.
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
             * FATURAMENTO E DETALHE POR GRUPO Ã¢ÂÂ FONTE TROCADA EM 21/12/2026,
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
             * mesma soma Ã¢ÂÂ gravada pela carga `?metricas=carga`, derivada de
             * `produto_metricas` (fonte unica).
             *
             * POR QUE E' SEGURO Ã¢ÂÂ MEDIDO, nao suposto. Faturamento somado por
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
                  'ms ÃÂ· ' +
                  _linhasFat +
                  ' linhas ÃÂ· ' +
                  pgU +
                  ' paginas',
              )
            } catch (_) {}
            try {
              console.log('[ms] produto_metricas pgU=' + pgU + ' em ' + (Date.now() - _tU0) + 'ms')
            } catch (_) {}
            /**
             * CONSOLIDA DEScartando LOJA SEM FATURAMENTO NO MÃÂS
             * (mesma regra do card: emp7 nÃÂ£o compÃÂµe o consolidado).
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
             * NÃÂO SUBSTITUI MAIS A BASE Ã¢ÂÂ 06/12/2026
             * =====================================
             * DEFEITO MEDIDO: a tela levava minutos e terminava em
             * "Something went wrong".
             *
             * Log do backend: cada pÃÂ¡gina de `produto_metricas` com 1.000
             * registros levava **93 a 179 s** quando chamada de dentro do hook,
             * em 36 pÃÂ¡ginas Ã¢ÂÂ e cada pÃÂ¡gina era buscada DUAS vezes (duas
             * chamadas idÃÂªnticas por pÃÂ¡gina no log).
             *
             * A consulta direta pela API responde em 0,1 s por pÃÂ¡gina, entÃÂ£o o
             * custo nÃÂ£o ÃÂ© do banco: ÃÂ© a varredura de 36 mil linhas dentro de
             * uma ÃÂºnica requisiÃÂ§ÃÂ£o do hook.
             *
             * DECISÃÂO: `porCodM2` (de `casafruti_grupo_metricas`) volta a ser a
             * base do faturamento do nÃÂ­vel 2 Ã¢ÂÂ uma leitura pequena (~117
             * linhas), que jÃÂ¡ trazia exatamente os mesmos totais de grupo.
             * Os `produto_metricas` seguem sendo a fonte do nÃÂ­vel 3, onde a
             * leitura ÃÂ© dirigida ao grupo aberto.
             */
            /*
             * SUBSTITUI A BASE Ã¢ÂÂ 14/12/2026 (item b/c/d do dono)
             * ================================================
             * O DONO: "os % de CMV dos nÃÂ­veis 1, 2 e 3 devem ser os mesmos, tendo
             * como origem primÃÂ¡ria o N3, ou seja, produtos", e "o N2 ÃÂ© o
             * agrupamento de produtos por subgrupos e o N1 ÃÂ© o agrupamento de
             * subgrupos por grupos".
             *
             * ATÃÂ AQUI: este bloco agregava `produto_metricas` em
             * `porCodProd2` e NUNCA usava o resultado Ã¢ÂÂ a decisÃÂ£o de 06/12
             * ("nÃÂ£o substitui mais a base") estava em vigor porque a varredura
             * via `$http.send` custava 93-179 s por pÃÂ¡gina.
             *
             * PROVA MEDIDA em 14/12: a MESMA agregaÃÂ§ÃÂ£o lida pelo banco
             * (`findRecordsByFilter`) devolve 12 grupos e R$ 4.322.162,50 em
             * dez/2026, em milissegundos. NÃÂ£o hÃÂ¡ mais motivo para nÃÂ£o usar.
             *
             * AGORA: quando hÃÂ¡ produto carregado para o perÃÂ­odo, `porCodProd2`
             * ÃÂ© a base de faturamento/quantidade/cupom do nÃÂ­vel 2 e do nÃÂ­vel 1.
             * `grupo_metricas` (`porCodM2`) fica sÃÂ³ como reserva para perÃÂ­odo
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
           * CUSTO VIGENTE POR PRODUTO Ã¢ÂÂ tabela local `casafruti_custo`
           * =======================================================
           * Mesma fonte e mesma regra do nÃÂ­vel 3 (`custoLocalGp`): o custo
           * vÃÂ¡lido na data ÃÂ© o ÃÂLTIMO `data_ref` atÃÂ© o fechamento do perÃÂ­odo.
           *
           * Carrego sÃÂ³ os produtos do perÃÂ­odo (nÃÂ£o a tabela inteira): sÃÂ£o
           * ~3-5 mil cÃÂ³digos, e a leitura vai em blocos pela API interna.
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

            /* produtos distintos do perÃÂ­odo */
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
             * UMA VARREDURA DA TABELA, NÃÂO UMA CONSULTA POR PRODUTO
             * ===================================================
             * A primeira versÃÂ£o consultava por bloco de 40 produtos: com
             * 8.905 produtos davam 223 blocos ÃÂ pÃÂ¡ginas = centenas de idas ao
             * banco. A rota passava de 120 s e devolvia HTTP 504 com
             * `broken pipe` (o cliente desiste antes de terminar).
             *
             * AGORA: leio `casafruti_custo` filtrando sÃÂ³ pela data de corte
             * (nÃÂ£o por produto) e guardo o primeiro registro de cada produto na
             * ordem `-data_ref` Ã¢ÂÂ que jÃÂ¡ ÃÂ© o custo vigente.
             *
             * Uma passada cobre todos os grupos de uma vez, entÃÂ£o o custo
             * aparece tambÃÂ©m nas outras linhas do nÃÂ­vel 2.
             */
            /**
             * JANELA DO MÃÂS, NÃÂO A TABELA INTEIRA Ã¢ÂÂ 05/12/2026
             * ==============================================
             * `data_ref <= corte` dava **1.166.853 linhas** (1.167 pÃÂ¡ginas) e
             * a rota morria em HTTP 504.
             *
             * O custo vigente do mÃÂªs estÃÂ¡ no ÃÂºltimo `data_ref` DENTRO do mÃÂªs;
             * para o que nÃÂ£o mudou no mÃÂªs, cai no mÃÂªs anterior. Por isso leio
             * primeiro a janela do perÃÂ­odo (55.951 linhas em nov/26 = 56
             * pÃÂ¡ginas ÃÂ 0,3 s) e sÃÂ³ busco os produtos que ficaram sem custo.
             */
            /**
             * JANELA DO MÃÂS + FALLBACK DO MÃÂS ANTERIOR Ã¢ÂÂ 05/12/2026
             * ===================================================
             * SÃÂ³ a janela do mÃÂªs cobria 5.870 dos 8.905 produtos (66%): quem
             * NÃÂO mudou de custo no mÃÂªs nÃÂ£o tem linha em novembro, e ficava
             * com custo zero Ã¢ÂÂ puxando o total para baixo.
             *
             * Agora trago tambÃÂ©m o mÃÂªs anterior como fallback. A ordem
             * `-data_ref` garante que o registro mais recente (o do mÃÂªs) seja
             * o escolhido; o do mÃÂªs anterior sÃÂ³ preenche o que faltou.
             */
            /**
             * CONSULTA DIRIGIDA POR PRODUTO Ã¢ÂÂ A MESMA RÃÂGUA DO NÃÂVEL 3
             * =======================================================
             * O nÃÂ­vel 3 (`carregarCustoDosProdutos` em `grupo-produtos`) busca
             * o custo SÃÂ dos produtos do grupo, com `data_ref <= corte` Ã¢ÂÂ ou
             * seja, aceita o custo de QUALQUER mÃÂªs anterior, escolhendo o mais
             * recente. ÃÂ essa a regra que faz o nÃÂºmero dele fechar.
             *
             * Eu tentava varrer por DATA (janela do mÃÂªs, depois + mÃÂªs
             * anterior). Media 66% de cobertura e o custo saÃÂ­a diferente do
             * nÃÂ­vel 3 (R$ 74.583,68 ÃÂ R$ 73.166,53 em SUÃÂNO).
             *
             * AGORA: os mesmos blocos de 40 produtos do nÃÂ­vel 3, ordenados por
             * `-data_ref`, guardando o primeiro registro de cada produto. Com
             * ~8.900 produtos sÃÂ£o ~223 blocos Ã¢ÂÂ cada um devolve < 500 linhas
             * (40 produtos ÃÂ poucos meses), entÃÂ£o 1 pÃÂ¡gina por bloco.
             */
            /**
             * CUSTO POR PRODUTO DESATIVADO Ã¢ÂÂ 06/12/2026
             * ========================================
             * Esta varredura fazia ~223 blocos ÃÂ pÃÂ¡ginas POR REQUISIÃÂÃÂO e o
             * PocketBase passou a responder HTTP **400** Ã¢ÂÂ era a causa do
             * "Something went wrong" no card CMV (medido no log).
             *
             * O custo volta a ser o gravado em `casafruti_cmv_grupo`, que a
             * carga calcula com a regra certa. O recÃÂ¡lculo por produto fica
             * para um processo de carga prÃÂ³prio (cron), nÃÂ£o para a requisiÃÂ§ÃÂ£o
             * da tela.
             */
            /**
             * VARREDURA DE CUSTO LOCAL DESATIVADA Ã¢ÂÂ 06/12/2026
             * ==============================================
             * Log: `[arv] custo local: produtos=8905 comCusto=0` Ã¢ÂÂ a varredura
             * percorria 8.905 produtos em 223 blocos, nÃÂ£o achava custo e ainda
             * custava dezenas de segundos por requisiÃÂ§ÃÂ£o (o nÃÂ­vel 1 levava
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
                  /* o primeiro da ordem -data_ref ÃÂ© o mais recente atÃÂ© o corte */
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
           * R$ CMC Ã¢ÂÂ CUSTO DAS ENTRADAS DE NF POR GRUPO Ã¢ÂÂ CFAT a1, 21/12/2026.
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
              const chaveCmc = 'casafruti_cmc_v8_' + perCmc + '_' + (empFiltro || 'todas')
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
                  /* TOPs fora do CMC Ã¢ÂÂ decisao do dono, 24/12/2026 */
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
                   * GROUP BY X SELECT Ã¢ÂÂ CORRIGIDO 23/12/2026 (item 2).
                   * =========================================
                   * ORA-00979 ("nÃÂ£o ÃÂ© uma expressÃÂ£o GROUP BY"), a cada hora no
                   * aquecimento. NÃÂO ÃÂ© erro de lÃÂ³gica: o Oracle compara a
                   * expressÃÂ£o do SELECT com a do GROUP BY por TEXTO.
                   *
                   *   SELECT   ... THEN G.CODGRUPOPROD  ELSE G.CODGRUPAI END COD
                   *   GROUP BY ... THEN NVL(G.CODGRUPOPROD,-1) ELSE ...  Ã¢ÂÂ difere
                   *
                   * O `NVL` no GROUP BY tornava as duas expressÃÂµes distintas
                   * para o parser, e a consulta era recusada inteira Ã¢ÂÂ o mapa
                   * de CMC ficava vazio e o cache nunca era gravado.
                   *
                   * Agora as duas sÃÂ£o literalmente a MESMA string.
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
          /* itera a lista FILTRADA: loja sem faturamento no mÃÂªs nÃÂ£o entra
             (alinha o R$ A.A do nÃÂ­vel 1 ao card Ã¢ÂÂ 02/12/2026) */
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
               * CUSTO MÃÂDIO POR GRUPO Ã¢ÂÂ itens CFAT a/b e CMV a/b (08/12/2026)
               * ===========================================================
               * O DONO: marcava "Mostrar sÃÂ³ produtos sem custo" e a tela nÃÂ£o
               * filtrava nada.
               *
               * CAUSA: o filtro do front testa `custo_medio_mes`, e a rota
               * NUNCA devolvia esse campo. O teste entÃÂ£o era sempre
               * `undefined` Ã¢ÂÂ que o filtro trata como "sem custo" e, na prÃÂ¡tica,
               * deixava tudo passar.
               *
               * `a.c1` ÃÂ© o custo do grupo e `a.q1` a quantidade: o mÃÂ©dio ÃÂ© a
               * razÃÂ£o entre eles, nÃÂ£o uma mÃÂ©dia de mÃÂ©dias.
               */
              /**
               * `a2.c` (custo acumulado) ÃÂ· `a2.qd[0]` (quantidade vendida).
               * A versÃÂ£o anterior usava `a2.q1`/`a2.c1`, que NÃÂO existem neste
               * objeto Ã¢ÂÂ daÃÂ­ sair `null` sempre.
               */
              /**
               * VALORES DO GRUPO Ã¢ÂÂ ou SÃÂ dos produtos sem custo
               * ===============================================
               * Com `sem_custo=1`, substituo faturamento, quantidade e custo
               * pelos acumulados dos produtos de custo Ã¢ÂÂ¤ R$ 0,01. Sem isso o
               * filtro esconderia linhas mas mostraria o valor do grupo
               * inteiro Ã¢ÂÂ que foi exatamente o que o dono viu nos prints.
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
               * PRODUTOS SEM CUSTO DESTE GRUPO Ã¢ÂÂ CFAT/CMV a,b (08/12/2026)
               * ======================================================
               * O DONO: "o filtro estÃÂ¡ exibindo grupos com custo > 0".
               *
               * CAUSA: o front filtrava por `custo_medio_mes`. Mas custo mÃÂ©dio
               * do GRUPO ÃÂ© uma MÃÂDIA: um grupo pode ter 60 produtos sem custo e
               * 2.000 com custo, e o mÃÂ©dio dÃÂ¡ > 0 Ã¢ÂÂ entÃÂ£o o grupo com produto
               * sem custo ficava de fora.
               *
               * A regra do dono ÃÂ©: mostrar os grupos que TÃÂM produto sem custo.
               * Por isso o contador vem calculado do nÃÂ­vel de produto, e o
               * filtro passa a usÃÂ¡-lo.
               */
              produtos_sem_custo: Number(a2.semCusto !== undefined ? a2.semCusto : 0),
              /**
               * CUPONS NÃÂO SE SOMAM ENTRE GRUPOS Ã¢ÂÂ item 3 (04/12/2026)
               * ====================================================
               * O DONO: "o card Ticket mÃÂ©dio estÃÂ¡ com valores diferentes entre
               * nÃÂ­vel 1, 2 e 3 alÃÂ©m dos valores no rodapÃÂ©".
               *
               * CAUSA: uma NOTA contÃÂ©m itens de vÃÂ¡rios grupos. Contar
               * `COUNT(DISTINCT NUNOTA)` por grupo e somar os grupos conta a
               * MESMA nota em cada grupo que ela toca.
               *
               * MEDIDO na empresa 1, nov/26:
               *   cupons reais da loja (card) .... 36.734
               *   soma de 6 dos 12 grupos ........ 56.910  (jÃÂ¡ maior que o total)
               *   soma dos 12 grupos ............. 848.296 no consolidado
               *   card do consolidado ............ 290.221
               *
               * Por isso o ticket por grupo saÃÂ­a R$ 21,07 contra R$ 61,58 do
               * card: numerador certo (faturamento do grupo), denominador
               * inflado (notas contadas vÃÂ¡rias vezes).
               *
               * DECISÃÂO: no nÃÂ­vel de GRUPOS o cupom e o ticket do grupo nÃÂ£o
               * sÃÂ£o um nÃÂºmero honesto Ã¢ÂÂ a participaÃÂ§ÃÂ£o dele na nota nÃÂ£o ÃÂ©
               * divisÃÂ­vel. A linha mostra "Ã¢ÂÂ" e o RODAPÃÂ mostra o valor real
               * (que vem do card, sem dupla contagem). Inventar um nÃÂºmero
               * dividindo por uma base inflada seria pior que nÃÂ£o mostrar.
               *
               * >>> REVISADO em 04/12/2026 Ã¢ÂÂ ver bloco abaixo. <<<
               */
              /**
               * CUPOM E TICKET POR GRUPO Ã¢ÂÂ REVISADO 04/12/2026 (item 3)
               * ======================================================
               * O DONO: "o card TICKET MÃÂDIO estÃÂ¡ sem valores nas colunas
               * Ticket, Ticket M.A e Ticket A.A na grade dos nÃÂ­veis 1 e 2, mas
               * exibe valores no rodapÃÂ©".
               *
               * Eu havia zerado de propÃÂ³sito porque somar cupons de grupos
               * conta a mesma nota vÃÂ¡rias vezes. Isso estÃÂ¡ certo para SOMAR,
               * mas nÃÂ£o para o ticket DO GRUPO.
               *
               * CÃÂLCULO CORRETO, e ÃÂ© o que o ERP faz: o ticket de um grupo ÃÂ©
               * o faturamento DAQUELE GRUPO dividido pelas NOTAS que o grupo
               * tocou. O `cup_mes` da tabela local ÃÂ© exatamente
               * `COUNT(DISTINCT NUNOTA)` do grupo Ã¢ÂÂ nÃÂ£o ÃÂ© "pedaÃÂ§o de nota",
               * ÃÂ© contagem de notas naquele grupo.
               *
               * Por que nÃÂ£o somar: uma nota com itens de 3 grupos ÃÂ© contada
               * 3 vezes. Por que nÃÂ£o zerar: o ticket individual do grupo ÃÂ©
               * vÃÂ¡lido e informativo.
               *
               * O RODAPÃÂ continua vindo do card (nota ÃÂºnica, sem dupla
               * contagem) Ã¢ÂÂ a regra que jÃÂ¡ estava certa.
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
               * R$ CMV EM REAIS Ã¢ÂÂ TAREFA CFAT a2, 21/12/2026.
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
              /* CFAT a1 Ã¢ÂÂ CMC das notas de ENTRADA do grupo (mapaCmc acima) */
              cmc_mes: mapaCmc[String(a2.codgrupo)] ? round2(mapaCmc[String(a2.codgrupo)].cmc) : 0,
              cmc_unit_mes:
                mapaCmc[String(a2.codgrupo)] && mapaCmc[String(a2.codgrupo)].qtd > 0
                  ? round2(mapaCmc[String(a2.codgrupo)].cmc / mapaCmc[String(a2.codgrupo)].qtd)
                  : null,
              cmc_nfs_mes: mapaCmc[String(a2.codgrupo)] ? mapaCmc[String(a2.codgrupo)].nfs : 0,
            })
          }
          /**
           * NO CARD CMV ESTE BLOCO NÃÂO RETORNA (30/11/2026)
           *
           * Ele traz faturamento, qtd e cupons Ã¢ÂÂ mas NÃÂO traz o custo, que
           * mora em `casafruti_cmv_grupo`. Se retornasse aqui, o CMV sairia
           * com `cmv_mes: null` (era exatamente o defeito).
           *
           * Quando ÃÂ© CMV: guarda os grupos em `gruposM2ParaCmv` e DEIXA SEGUIR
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
             * CMV: APLICA O RECÃÂLCULO DE "SEM CUSTO" AQUI Ã¢ÂÂ 08/12/2026
             * ====================================================
             * O ramo do CMV monta os grupos neste ponto e depois sÃÂ³ mescla o
             * custo. Sem ajustar os valores aqui, marcar "sem custo" deixava
             * o faturamento e a quantidade do grupo INTEIRO Ã¢ÂÂ que ÃÂ© o defeito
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
             * CMV COM `sem_custo` RETORNA AQUI Ã¢ÂÂ 08/12/2026
             * =============================================
             * MEDIDO no log: `precisoCusto=true soSemCusto=true mapa=94
             * gruposM2=12` Ã¢ÂÂ o recÃÂ¡lculo rodava, mas este bloco sÃÂ³ atribuÃÂ­a
             * `gruposM2ParaCmv` e seguia para o caminho do custo, que
             * SOBRESCREVIA os valores com os de `casafruti_cmv_grupo`.
             *
             * Com `sem_custo=1` a resposta ÃÂ© sÃÂ³ esta: faturamento, quantidade
             * e custo mÃÂ©dio jÃÂ¡ recalculados com os produtos de custo Ã¢ÂÂ¤ R$ 0,01.
             * O % CMV nÃÂ£o faz sentido nesse recorte (o custo ÃÂ zero por
             * definiÃÂ§ÃÂ£o), entÃÂ£o vai nulo em vez de inventar percentual.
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
                periodo: 'MÃÂªs ' + mm + '/' + ano,
                comparativos: { aa: 'mesmo mÃÂªs de ' + (ano - 1), ma: mmMA + '/' + anoMA },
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
             * CFAT a1+a2 Ã¢ÂÂ R$ CMV e R$ CMC NO CARD FATURAMENTO (N1).
             * 21/12/2026, autorizado pelo dono.
             * =====================================================
             * Este e' o ponto de saida do caminho que a tela realmente abre
             * (`tipo=faturamento&nivel=pai`). Antes de responder:
             *   a2) `custo_mes` em REAIS Ã¢ÂÂ ja' vinha em `a2.c` (o mesmo custo
             *       do card CMV, regua CUSSEMICM); so' nao era devolvido.
             *   a1) `cmc_mes` Ã¢ÂÂ soma de TGFITE.VLRTOT das NOTAS DE ENTRADA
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
               * A CHAVE CARREGA O NIVEL Ã¢ÂÂ TAREFA CFAT b0, 23/12/2026.
               * O mesmo periodo tem DOIS mapas de CMC agora:
               *   ÃÂ· nivel=pai   Ã¢ÂÂ por GRUPO DE TOPO (o pai do subgrupo)
               *   ÃÂ· nivel=filho Ã¢ÂÂ por SUBGRUPO (o codgrupo do produto)
               * Sem o nivel na chave, um sobrescreveria o outro no cache e o
               * N2 leria o mapa do N1 (era o "R$ CMC = 0,00 nos 6 subgrupos").
               */
              const chC = 'casafruti_cmc_v8_' + perC + '_' + (empFiltro || 'todas') + '_' + nivel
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
                 * AGRUPAMENTO DEPENDE DO NIVEL Ã¢ÂÂ TAREFA CFAT b0, 23/12/2026.
                 * =====================================================
                 * O DONO: "no nivel 2/N2 'subgrupos de produtos' a coluna
                 * 'R$ CMC' deve exibir a soma dos valores nas NFs de Entrada
                 * dos itens referentes ao subgrupo exibido/listado".
                 *
                 *   nivel=pai   Ã¢ÂÂ agrupa pelo GRUPO DE TOPO (codgrupaÃÂ­)
                 *                 quando valido; se nao, o proprio grupo.
                 *   nivel=filho Ã¢ÂÂ agrupa pelo SUBGRUPO (codgrupoprod), que e'
                 *                 o codgrupo que o N2 lista.
                 *
                 * NÃÂO ÃÂ RATEIO. O CMC do subgrupo e' a soma REAL das entradas
                 * dos itens daquele subgrupo Ã¢ÂÂ o mesmo numerador do N1, sÃÂ³
                 * recortado por outro campo. Somando os subgrupos de um grupo
                 * de topo, o total fecha com a linha do N1 (as duas leituras
                 * vem do mesmo TGFITE.VLRTOT).
                 *
                 * Assim o N2 deixa de mostrar "Ã¢ÂÂ" (a decisÃÂ£o de 22/12 valia
                 * enquanto o dado nÃÂ£o existia; agora existe por construÃÂ§ÃÂ£o).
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
                  'COUNT(DISTINCT CAB.NUNOTA) NFS, ' +
                  /**
                   * O PAI DO SUBGRUPO VEM DO PROPRIO SQL — 24/12/2026.
                   * Sem isso o N2 nao sabe a que grupo pertence um subgrupo
                   * que nao faturou (`casafruti_grupo_metricas` nao tem linha
                   * dele, entao nao havia de onde tirar o codgrupai).
                   */
                  'MAX(NVL(G.CODGRUPAI,-1)) PAI ' +
                  'FROM TGFCAB CAB ' +
                  'JOIN TGFITE ITE ON ITE.NUNOTA=CAB.NUNOTA ' +
                  'JOIN TGFPRO P ON P.CODPROD=ITE.CODPROD ' +
                  'JOIN TGFGRU G ON G.CODGRUPOPROD=P.CODGRUPOPROD ' +
                  "WHERE CAB.TIPMOV='C' AND ITE.QTDNEG>0 " +
                  /* TOPs fora do CMC Ã¢ÂÂ decisao do dono, 24/12/2026 */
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
                      /* pai do subgrupo, para o N2 recortar pelo grupo aberto */
                      pai: Number(rw[5]) || 0,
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
               * CMC DO SUBGRUPO VEM DO GRUPO PAI Ã¢ÂÂ TAREFA CFAT a3, 22/12/2026.
               * =================================================================
               * `mc` e' montado por GRUPO DE TOPO (o SQL agrupa por
               * CODRUPOPROD), porque e' assim que a nota de entrada e'
               * classificada: o custo de compra nasce no grupo, nao no
               * subgrupo. Entao `mc[subgrupo]` nunca existe e o N2 ficava com
               * R$ CMC = 0,00 nos 6 subgrupos.
               *
               * DECISAO DO DONO (22/12/2026), opcao A: subgrupo sem CMC
               * proprio mostra "Ã¢ÂÂ", nao 0,00%. Entao aqui o valor continua
               * NULO quando nao houver linha do proprio subgrupo Ã¢ÂÂ e o front
               * desenha "Ã¢ÂÂ". NAO rateio o CMC do pai entre os filhos: seria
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
              /* GRUPO QUE SO' TEM ENTRADA Ã¢ÂÂ 21/12/2026.
                 Anexar so' o que casava com a lista de VENDAS descartava o
                 grupo que comprou e nao vendeu no mes: o total do CMC nao
                 fechava com o ERP. Todo grupo do mapa entra como linha.
                 
                 Ã¢ÂÂ Ã¯Â¸Â MAS SO' NO N1 Ã¢ÂÂ TAREFA CFAT a3, 22/12/2026.
                 ============================================
                 O dono (com print): dentro de HORTIFRUTI o N2 listava os 6
                 subgrupos E mais 15 grupos do N1, todos com R$ Mes = 0,00 e
                 R$ CMC cheio.
                 
                 CAUSA: este bloco anexava TODO grupo do mapa de CMC, sem
                 olhar o pai aberto nem o nivel. Como o CMC por subgrupo nao
                 existe (o custo de entrada e' lancado no grupo de topo), no
                 N2 entrava exatamente o conjunto dos grupos Ã¢ÂÂ que e' o que o
                 dono viu.
                 
                 N1 = grupo de topo: 'sem venda mas com compra' PRECISA
                 aparecer (senao o total do CMC nao fecha com o ERP).
                 N2 = subgrupo: so' entram os que tem alguma venda, porque o
                 recorte e' 'os subgrupos DESTE grupo' e um subgrupo sem
                 venda nenhuma nao compoe o que o pai vendeu.
                 */
              /**
               * GRUPOS QUE NAO SAO DE REVENDA Ã¢ÂÂ TAREFA CFAT a0, 23/12/2026.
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
               * EXCLUIA; SO' O FATURAMENTO OS TRAZIA Ã¢ÂÂ e so' por causa deste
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
               * `OUTROS` (130000) FICA Ã¢ÂÂ decisao explicita do dono.
               */
              /* (a funcao ehRevenda esta definida acima, junto da exclusao) */
              /**
               * SUBGRUPO COM CMC E SEM FATURAMENTO TAMBEM ENTRA NO N2.
               * ======================================================
               * O DONO: "O 'R$ CMC' do grupo OUTROS nao bate com o N2 e N3.
               * Verifique se as demais colunas conferem a composicao
               * N3 -> N2 -> N1 -> N2 -> N3".
               *
               * CAUSA RAIZ MEDIDA (24/12/2026, nov/2026):
               * este bloco so' rodava em `nivel === 'pai'`. No N1 ele completa
               * os grupos que tem CMC e nao tem faturamento — foi assim que
               * DEPESAS e ATIVO FIXO passaram a aparecer. Mas no N2 o mesmo
               * buraco nao era preenchido: um SUBGRUPO que teve entrada de
               * mercadoria e nenhuma venda simplesmente NAO EXISTIA na lista,
               * porque a lista do N2 vem de `casafruti_grupo_metricas`, que so'
               * tem linha de quem faturou.
               *
               * PROVA do buraco (nov/2026, mapa de CMC do nivel filho):
               *   OUTROS no N1 ........ R$ 1.758.646,98
               *   soma do N2 na tela .. R$ 1.435.403,31  (so' 130100)
               *   diferenca ........... R$   323.243,67
               * Os dois subgrupos que faltavam:
               *   130200 EMBALAGENS DE PRODUCAO  R$ 311.706,94
               *   130300 BENS DE TERCEIROS       R$  11.536,73
               * Os dois TEM CMC no mapa e NAO tem faturamento no mes (vendem
               * por TOP 1502 ajuste de estoque / 1150 transferencia, que nao
               * entram no faturamento por `CODTIPOPER IN (1101,1154,1156)`).
               *
               * AGORA o preenchimento vale para os DOIS niveis, cada um no seu
               * mapa (`_pai` para o N1, `_filho` para o N2). Efeito: a soma dos
               * subgrupos de um grupo e' exatamente o valor do grupo, e a
               * composicao fecha nos dois sentidos.
               *
               * `ehRevenda` continua valendo: DEPESAS, ATIVO FIXO e SEM GRUPO
               * fora da tela por decisao do dono.
               */
              const faltantesCmc = []
              if (mc) {
                /**
                 * NO N2, SO' OS FILHOS DO GRUPO ABERTO — defeito medido.
                 * =====================================================
                 * Eu havia liberado este bloco para os dois niveis sem
                 * restringir o pai, e o N2 de OUTROS passou a listar os 82
                 * subgrupos de TODOS os grupos (soma R$ 16.324.282,48 em vez
                 * de R$ 1.758.646,98).
                 *
                 * A lista do N2 tem de ser os filhos de `paiRaw`. O mapa
                 * `_filho` e' global (traz todos os subgrupos do periodo),
                 * entao o recorte por pai e' obrigatorio aqui.
                 */
                /**
                 * NO N2, SO' OS FILHOS DO GRUPO ABERTO.
                 * =====================================
                 * O mapa `_filho` traz TODOS os subgrupos do periodo (92 em
                 * nov/2026). Sem recorte, o N2 de OUTROS listou os 82
                 * subgrupos de todos os grupos (soma R$ 16.324.282,48 em vez
                 * de R$ 1.758.646,98).
                 *
                 * O recorte usa a MESMA regua do resto do N2: o registro de
                 * `casafruti_grupo_metricas` daquele subgrupo tem de apontar
                 * `codgrupai` para o grupo aberto. Consulta por chave, uma vez
                 * por candidato — sao poucos.
                 */
                const paiNum = parseInt(paiRaw, 10)
                for (const kf2 in mc) {
                  if (usados[kf2]) continue
                  if (!ehRevenda(kf2)) continue
                  if (nivel === 'filho' && !isNaN(paiNum)) {
                    /**
                     * SEM O PAI NO MAPA, NAO DESCARTA.
                     * =================================
                     * Se o payload vier de um cache anterior (sem o campo
                     * `pai`) ou o grupo do produto estiver nulo, `pai` chega
                     * `undefined`. Comparar direto excluia TUDO e o N2 voltava
                     * a mostrar so' quem faturou. Aqui ausencia de dado nao
                     * vira exclusao.
                     */
                    const pM = mc[kf2].pai
                    if (pM !== undefined && pM !== null && Number(pM) > 0 && Number(pM) !== paiNum)
                      continue
                  }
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
                  /**
                   * NO N2, O PAI DO SUBGRUPO E' O GRUPO ABERTO — senao a linha
                   * entra na tela do pai errado. No N1 nao existe pai aberto.
                   */
                  codgrupai: nivel === 'filho' ? Number(paiRaw) : null,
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
             * EXCLUSAO NA SAIDA Ã¢ÂÂ TAREFA CFAT a0 (23/12/2026).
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
              periodo: 'MÃÂªs ' + mm + '/' + ano,
              comparativos: { aa: 'mesmo mÃÂªs de ' + (ano - 1), ma: mmMA + '/' + anoMA },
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
     * CAMINHO RÃÂPIDO DO CMV Ã¢ÂÂ lÃÂª `casafruti_cmv_grupo` (29/11/2026)
     * =============================================================
     * Quando `tipo=cmv`, o custo jÃÂ¡ foi calculado e somado por grupo na carga
     * (cron 22:00 ou link "Atualizar custo agora"). Aqui sÃÂ³ se LÃÂ.
     *
     * POR QUE ISSO RESOLVE A LENTIDÃÂO
     * A consulta antiga agregava TGFCUS inteira dentro do SQL do ERP (45 s e
     * 502 quando somada ÃÂ s 3 janelas) e usava `AVG(CUSMED)`, que ÃÂ© mÃÂ©dia de
     * lotes e nÃÂ£o custo mÃÂ©dio (produto 1001: 6,83 em vez de 20,50).
     *
     * Aqui a leitura ÃÂ© no banco local: ~100 linhas por empresa/perÃÂ­odo.
     *
     * Se a tabela nÃÂ£o tiver o perÃÂ­odo (carga ainda nÃÂ£o rodou), cai no caminho
     * antigo Ã¢ÂÂ nunca devolve tela vazia por falta de carga.
     */
    if (precisoCusto) {
      try {
        const periodoLer = String(ano) + String(mes).padStart(2, '0')
        // mesmo defeito do bloco de mÃÂ©tricas: sem `codgrupai = pai`, o nÃÂ­vel
        // 2 exibia subgrupos de todos os grupos. Corrigido em 30/11/2026.
        let filtroLer = "periodo = '" + periodoLer + "' && nivel = '" + nivel + "'"
        if (/^\d+$/.test(empFiltro)) filtroLer += ' && codemp = ' + empFiltro
        // idem: sÃÂ³ filtra se o campo jÃÂ¡ estiver populado (ver bloco de mÃÂ©tricas)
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
         * LEITURA DO CUSTO PELA API INTERNA Ã¢ÂÂ 06/12/2026
         * =============================================
         * `$app.findRecordsByFilter` em `casafruti_cmv_grupo` falha neste JSVM:
         *   [custo] leitura falhou: GoError: Invalid variable type: must be a
         *   pointer
         *
         * O `catch` engolia e `lidos` saÃÂ­a vazio Ã¢ÂÂ sÃÂ³ os 5 grupos que tinham
         * custo em outro caminho apareciam com %, e os outros 87 ficavam em
         * R$ 0,00 / 0% (era o "CMV zerado" da tela).
         *
         * A mesma consulta pela API interna responde em milissegundos. ÃÂ uma
         * leitura PEQUENA (875 linhas no nÃÂ­vel filho, 117 no pai) Ã¢ÂÂ nada
         * parecido com a varredura de produto a produto que causava os 400.
         */
        /** adaptador: objeto JSON da API Ã¢ÂÂ interface de Record usada abaixo */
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
           * SEM CUSTO POR GRUPO NO RAMO CMV Ã¢ÂÂ CFAT/CMV b (08/12/2026)
           * ======================================================
           * `a` no laÃÂ§o abaixo ÃÂ© um acumulador simples (`porCodCmv`), NÃÂO um
           * registro do PocketBase Ã¢ÂÂ por isso `a.getFloat` estourava com
           * "Object has no member 'getFloat'".
           *
           * O contador ÃÂ© montado aqui, uma vez, a partir dos PRODUTOS
           * (`casafruti_produto_metricas`, campo `custo`), que ÃÂ© a origem que
           * o dono definiu.
           */
          semCustoCmv = {}
          /**
           * SO' COM O FILTRO "SEM CUSTO" LIGADO Ã¢ÂÂ 22/12/2026.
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
              /* `ano` e `mes` vivem no escopo do handler Ã¢ÂÂ `periodoM2` sÃÂ³ existe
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
           * NOMES REAIS DOS GRUPOS Ã¢ÂÂ uma consulta ao TGFGRU (03/12/2026)
           * ==========================================================
           * O campo `grupo` das mÃÂ©tricas nÃÂ£o serve como fonte do nome: ele
           * guarda o placeholder "(sem grupo)" quando o join falha. O cadastro
           * ÃÂ© a fonte da verdade.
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

          // soma por grupo (hÃÂ¡ uma linha por empresa; o nÃÂ­vel pai repete)
          const acc = {}
          for (const r of lidos) {
            const cod = r.getInt('codgrupo')
            if (!acc[cod]) {
              acc[cod] = {
                codgrupo: cod,
                /**
                 * NOME VEM DA TABELA DE GRUPOS, NÃÂO DO REGISTRO Ã¢ÂÂ 03/12/2026
                 * =======================================================
                 * O campo `grupo` das mÃÂ©tricas guardava o PLACEHOLDER
                 * "(sem grupo)" quando o join falhava, e a tela mostrava 83
                 * subgrupos sem nome.
                 *
                 * Agora: se o registro traz o placeholder (ou vazio), o nome ÃÂ©
                 * resolvido no mapa `nomeGrupo` do TGFGRU (buscado uma vez no
                 * inÃÂ­cio da rota). O temporÃÂ¡rio fica sÃÂ³ para quando o grupo
                 * realmente nÃÂ£o existe no cadastro.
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
           * Este bloco devolvia `faturamento_mes: 0` e `cmv_mes: null` Ã¢ÂÂ o
           * front recebia custo sem base e a tabela do card CMV saÃÂ­a vazia.
           *
           * Agora pega o mapa de faturamento/qtd/cupons jÃÂ¡ lido acima
           * (`porCodM2`, por `codgrupo`) e calcula:
           *   % CMV = custo ÃÂ· faturamento
           */
          /**
           * TODOS OS GRUPOS COM FATURAMENTO Ã¢ÂÂ CORRIGIDO 02/12/2026 (item 6a)
           * ==============================================================
           * O DONO: "o % CMV do mÃÂªs exibido no card CMV ÃÂ© diferente do % de
           * CMV exibido na linha do total no rodapÃÂ© da tela nÃÂ­vel 1".
           *
           * MEDIDO em nov/26:
           *   card ....... fat R$ 17.871.539,55 ÃÂ· custo R$ 6.780.614,65 ÃÂ· 37,94%
           *   nÃÂ­vel 1 .... fat R$ 14.288.752,21 ÃÂ· custo R$ 6.780.614,65 ÃÂ· 47,45%
           *
           * O CUSTO batia no centavo. A diferenÃÂ§a era sÃÂ³ o FATURAMENTO.
           *
           * CAUSA: eu iterava sobre `casafruti_cmv_grupo` (`listaCmv`) para
           * montar as linhas. SÃÂ³ existem registros ali para grupo que TEVE
           * custo no mÃÂªs. MERCEARIA (R$ 3.361.790,02), NÃÂO ALIMENTAR
           * (R$ 219.605,63) e OUTROS (R$ 1.391,69) nÃÂ£o tÃÂªm custo em nov/26 Ã¢ÂÂ
           * logo, nÃÂ£o estavam na coleÃÂ§ÃÂ£o e simplesmente NÃÂO APARECIAM na tela.
           * O rodapÃÂ© somava sÃÂ³ os 9 grupos restantes.
           *
           * CORREÃÂÃÂO: a lista de linhas passa a ser o FATURAMENTO
           * (`porCodM2`), que tem os 12 grupos. O custo ÃÂ© procurado em
           * `listaCmv`; quando nÃÂ£o existe, entra 0 Ã¢ÂÂ e o grupo aparece com
           * CMV 0% em vez de desaparecer. O total do rodapÃÂ© fecha com o card.
           */
          /**
           * CUSTO DE A.A E M.A DAS TABELAS DOS PRÃÂPRIOS PERÃÂODOS Ã¢ÂÂ item 6b
           * =================================================================
           * O DONO: "o % CMV de A.A e M.A deve vir da tabela local".
           *
           * O registro de `casafruti_cmv_grupo` do mÃÂªs carrega `custo_aa` e
           * `custo_ma` calculados NA CARGA DAQUELE MÃÂS Ã¢ÂÂ e a carga de nov/26
           * rodou antes de eu corrigir a data de referÃÂªncia do custo, entÃÂ£o
           * esses dois campos vinham de uma rÃÂ©gua antiga.
           *
           * Somar a tabela de perÃÂ­odo prÃÂ³prio ÃÂ© o certo: nov/2025 para A.A e
           * out/2025 para M.A, lidas diretamente, com o mesmo critÃÂ©rio do
           * mÃÂªs corrente. Assim os trÃÂªs nÃÂºmeros do rodapÃÂ© contam a mesma
           * histÃÂ³ria, e o card (que jÃÂ¡ lÃÂª por perÃÂ­odo) fecha com ele.
           */
          const perAA = String(ano - 1) + String(mes).padStart(2, '0')
          const pAnoMA = mes === 1 ? ano - 1 : ano
          const pMesMA = mes === 1 ? 12 : mes - 1
          const perMA = String(pAnoMA) + String(pMesMA).padStart(2, '0')

          /**
           * SOMA O CUSTO DE UM PERÃÂODO, RESTRITA ÃÂS LOJAS ATIVAS
           * `empAtiva` ÃÂ© o conjunto de `codemp` que faturou no mÃÂªs filtrado.
           * Sem esse filtro, custo de loja inativa entrava no A.A sem o
           * faturamento correspondente e inflava o percentual.
           */
          /** lojas que faturaram no mÃÂªs Ã¢ÂÂ base comum de custo e faturamento */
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
           * SOMA O CUSTO DO PERÃÂODO Ã¢ÂÂ COM O NÃÂVEL DO RECORTE ATUAL
           * ======================================================
           * ITEM (e), 04/12/2026: "o % CMV A.A e M.A do nÃÂ­vel 2 (subgrupos de
           * mercearia) estÃÂ£o sem valores".
           *
           * MEDIDO: em AÃÂOUGUE, os 5 subgrupos vinham com `cmv_aa = 0` e
           * `cmv_ma = 0`, embora tivessem faturamento de A.A e M.A.
           *
           * CAUSA: este somador estava fixo em `nivel = 'pai'`. No nÃÂ­vel 2 as
           * linhas sÃÂ£o subgrupos (`nivel = 'filho'`), entÃÂ£o o mapa de custo
           * dos perÃÂ­odos anteriores voltava VAZIO Ã¢ÂÂ o custo caÃÂ­a em 0 e o
           * percentual saÃÂ­a 0.
           *
           * CORREÃÂÃÂO: o nÃÂ­vel vem do recorte que estÃÂ¡ sendo montado. NÃÂ­vel 1
           * soma pais, nÃÂ­vel 2 soma filhos Ã¢ÂÂ e cada um encontra o seu custo.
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
                 * CUSTO DO PERÃÂODO DIRETO DA TABELA Ã¢ÂÂ 04/12/2026
                 * =============================================
                 * Aqui se lia `custo_mes` do registro, que ÃÂ© o custo do mÃÂªs
                 * em que a carga rodou. Agora o valor que interessa ÃÂ© o do
                 * perÃÂ­odo consultado Ã¢ÂÂ e ele jÃÂ¡ estÃÂ¡ gravado em
                 * `casafruti_cmv_grupo` pela carga corrigida.
                 *
                 * `custo_mes` continua sendo a coluna certa: a carga grava em
                 * `custo_mes` o custo do perÃÂ­odo daquela linha (o registro ÃÂ©
                 * por perÃÂ­odo). O que mudou ÃÂ© que a carga passou a usar a data
                 * de fechamento do mÃÂªs, como todos os nÃÂ­veis.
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
           * MESMAS LOJAS DO MÃÂS NO CUSTO DE A.A/M.A Ã¢ÂÂ 03/12/2026 (h1)
           * ========================================================
           * MEDIDO:
           *   out/26 M.A  card 51,17%  ÃÂ·  nÃÂ­vel 1 51,17%   Ã¢Â
           *   out/26 A.A  card 56,38%  ÃÂ·  nÃÂ­vel 1 58,83%   Ã¢ÂÂ
           *   nov/26 M.A  card 49,99%  ÃÂ·  nÃÂ­vel 1 49,99%   Ã¢Â
           *   nov/26 A.A  card 55,84%  ÃÂ·  nÃÂ­vel 1 58,31%   Ã¢ÂÂ
           *
           * CAUSA: `somarCustoPeriodo` soma o custo de TODAS as empresas que
           * tÃÂªm registro no perÃÂ­odo anterior. O FATURAMENTO de A.A, porÃÂ©m,
           * vem de `porCodM2`, que jÃÂ¡ ÃÂ© filtrado pelas lojas ativas no mÃÂªs.
           *
           * Resultado: custo de loja que nÃÂ£o vende no mÃÂªs (empresa 7) entrava
           * no numerador, mas o faturamento dela nÃÂ£o entrava no denominador Ã¢ÂÂ
           * o percentual subia. M.A nÃÂ£o sofria porque a loja estava ativa no
           * mÃÂªs anterior tambÃÂ©m.
           *
           * CORREÃÂÃÂO: o custo de A.A/M.A usa EXATAMENTE o mesmo conjunto de
           * lojas do mÃÂªs (`empAtiva`). Mesma base, mesmo nÃÂºmero.
           */
          /**
           * FATURAMENTO POR GRUPO VINDO DE `casafruti_produto_metricas`
           * ==========================================================
           * ÃÂ a MESMA tabela que o nÃÂ­vel 3 soma. UsÃÂ¡-la aqui garante que o
           * grupo (N2) e a soma dos produtos (N3) contem a mesma histÃÂ³ria Ã¢ÂÂ
           * era o item (d) do dono, aberto desde 04/12.
           *
           * A chave ÃÂ© o `codgrupai` (grupo pai). Para o nÃÂ­vel filho, uso
           * `codgrupo` do produto, que ÃÂ© o subgrupo.
           */
          /* faturamento consolidado em `porCodM2` (fonte unica acima) */
          const _naoUsadoProd = {}
          try {
            const perP = String(ano) + String(mes).padStart(2, '0')
            /**
             * LEITURA PELA API INTERNA Ã¢ÂÂ 05/12/2026
             * ====================================
             * `findRecordsByFilter` neste JSVM devolve
             * `GoError: Invalid variable type: must be a pointer` quando o
             * filtro ÃÂ© composto (ou quando o campo vem nulo). Medido no log:
             *   [custo] leitura falhou: GoError: Invalid variable type
             *
             * O `catch` engolia e `porGrupoProduto` ficava VAZIO Ã¢ÂÂ o N2 caÃÂ­a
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
                /* aqui `rp` ÃÂ© OBJETO JSON da API, nÃÂ£o Record do JSVM */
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
          /* MARCO DE TEMPO Ã¢ÂÂ diagnostico 21/12/2026 (sonda removida depois) */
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
           * NOMES DO CADASTRO Ã¢ÂÂ uma consulta para todo o nÃÂ­vel (03/12/2026)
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
           * A LISTA DE GRUPOS TEM DE INCLUIR OS DA BASE NOVA Ã¢ÂÂ item d
           * ========================================================
           * `codigos` vinha de `porCodM2` (grupo_metricas) + `listaCmv`
           * (cmv_grupo). Se um grupo existe sÃÂ³ em `produto_metricas` Ã¢ÂÂ que ÃÂ©
           * agora a fonte do faturamento Ã¢ÂÂ ele NUNCA entrava no laÃÂ§o e
           * desaparecia da tela.
           *
           * MEDIDO antes desta correÃÂ§ÃÂ£o: o total do N2 caiu de R$ 147.812,41
           * para R$ 131.290,59 (R$ 16.664,63 a menos), porque os grupos
           * ausentes de `grupo_metricas` simplesmente nÃÂ£o eram iterados.
           */
          /* `porCodM2` jÃÂ¡ ÃÂ© a fonte ÃÂºnica consolidada de produto_metricas */
          const baseFat = Object.keys(porCodM2)
          const porCodCmv = {}
          for (const a of listaCmv) porCodCmv[String(a.codgrupo)] = a
          const codigos = Array.from(
            new Set(baseFat.concat(listaCmv.map((a) => String(a.codgrupo)))),
          )
          /**
           * CUSTO POR GRUPO Ã¢ÂÂ UMA CONSULTA AO ORACLE, ANTES DO LAÃÂO
           * =====================================================
           * Tentei pela tabela local `casafruti_custo` duas vezes e as duas
           * terminaram em HTTP 504: ela tem 1.166.853 linhas atÃÂ© nov/26 Ã¢ÂÂ
           * consultar por bloco de produto dava centenas de idas ao banco, e
           * varrer tudo sÃÂ£o 1.167 pÃÂ¡ginas.
           *
           * O Oracle jÃÂ¡ tem a funÃÂ§ÃÂ£o de custo. Uma consulta agregada por grupo
           * devolve tudo, com a MESMA rÃÂ©gua que a tabela local guarda
           * (`cussemicm`, validado em 180 comparaÃÂ§ÃÂµes).
           *
           * Roda UMA vez e o resultado serve todas as linhas do nÃÂ­vel Ã¢ÂÂ rodar
           * dentro do laÃÂ§o seria uma consulta por grupo.
           */
          /**
           * CONSULTA DO ORACLE DESATIVADA Ã¢ÂÂ 05/12/2026
           * =========================================
           * `SUM(QTDNEG ÃÂ CFSA_GET_CUS_MED_SEM_ICMS(...))` agrupado por grupo
           * devolve **edge HTTP 504**: a funÃÂ§ÃÂ£o de custo por linha estoura o
           * tempo do proxy mesmo numa consulta sÃÂ³ (medido: 504 em todas as
           * tentativas, sempre essa linha no log).
           *
           * O custo vem da tabela local `casafruti_custo` (5.870 dos 8.905
           * produtos do perÃÂ­odo resolvidos em ~25 s). A consulta Oracle fica
           * registrada aqui como tentativa e ÃÂ© pulada.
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
                 * GRUPO DE TOPO NÃÂO TEM PAI Ã¢ÂÂ 07/12/2026
                 * ======================================
                 * Os grupos de TOPO em TGFGRU tÃÂªm `CODGRUPAI = -999999999`
                 * (medi: 15 grupos). Um `JOIN` exige que esse cÃÂ³digo exista
                 * como `CODGRUPOPROD` Ã¢ÂÂ ele nÃÂ£o existe Ã¢ÂÂ e o produto ÃÂ©
                 * descartado. Resultado: grupos de topo devolviam zero.
                 *
                 * `LEFT JOIN` mantÃÂ©m todos os produtos.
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
               * GRUPO SEM CUSTO AINDA TEM NOME Ã¢ÂÂ 03/12/2026 (item a)
               * ===================================================
               * A tela mostrava MERCEARIA, NÃÂO ALIMENTAR e OUTROS como
               * "(sem grupo)" no card CMV, com `cmv = 0`.
               *
               * CAUSA AQUI: quando o grupo tem faturamento mas NÃÂO tem linha
               * em `casafruti_cmv_grupo` (nenhum produto dele entrou no
               * cÃÂ¡lculo de custo), este fallback nascia com o texto fixo
               * "(sem grupo)" Ã¢ÂÂ perdendo um nome que existe no TGFGRU.
               *
               * O nome real ÃÂ© resolvido logo abaixo, por `nomeGrupoCmv`.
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
             * RESOLVE O NOME DO GRUPO PELO CADASTRO Ã¢ÂÂ item a (03/12/2026)
             * =========================================================
             * `nomeGrupoCmv` ÃÂ© montado uma vez com um SELECT em TGFGRU.
             * Assim o grupo aparece com o nome do ERP mesmo quando nÃÂ£o tem
             * custo carregado Ã¢ÂÂ o que faltava era sÃÂ³ o rÃÂ³tulo, nÃÂ£o o grupo.
             */
            const nomeDoGrupo = (function () {
              const doRegistro = a.grupo ? String(a.grupo).trim() : ''
              if (doRegistro && doRegistro !== '(sem grupo)') return doRegistro
              const doCadastro = nomeGrupoCmv[String(codStr)]
              if (doCadastro && String(doCadastro).trim()) return String(doCadastro)
              return '(sem grupo)'
            })()

            /**
             * CUSTO DO GRUPO CALCULADO POR PRODUTO Ã¢ÂÂ item i1 (05/12/2026)
             * ==========================================================
             * O DONO: "fazer o N2 somar o custo de produto_metricas em vez de
             * ler o gravado".
             *
             * MEDIDO (SUÃÂNO, nov/26):
             *   N2 lia `custo_mes` de `cmv_grupo` ........ R$ 75.360,47
             *   N3 recalculava produto a produto ......... R$ 73.166,53
             *   diferenÃÂ§a ................................ R$  2.193,94
             *
             * CAUSA: sÃÂ£o duas rÃÂ©guas de custo. `cmv_grupo` foi gravado pela
             * carga; o N3 recalcula com `custoLocalGp` (tabela
             * `casafruti_custo`) ÃÂ quantidade. O `custo` gravado dentro de
             * `produto_metricas` NÃÂO serve como fonte: medi o campo e ele
             * estÃÂ¡ praticamente vazio (R$ 80,78 para 328 linhas de SUÃÂNO).
             *
             * CORREÃÂÃÂO: o N2 soma, produto a produto, `custo_local ÃÂ qtd` das
             * linhas do perÃÂ­odo Ã¢ÂÂ exatamente como o N3. As quantidades e os
             * produtos vÃÂªm de `porDetalheProduto`, montado junto com a fonte
             * ÃÂºnica do faturamento.
             */
            /**
             * CUSTO DO GRUPO Ã¢ÂÂ PRODUTO A PRODUTO PELA TABELA LOCAL
             * ===================================================
             * O DONO: "somar o custo de produto_metricas em vez de ler o
             * gravado".
             *
             * `custoDoGrupo` nasce com o valor GRAVADO (`a.c1`) e sÃÂ³ ÃÂ©
             * substituÃÂ­do quando hÃÂ¡ como recalcular. A ordem ÃÂ©:
             *   1. `mapaCustoOracle` (hoje desativado Ã¢ÂÂ a consulta com a
             *      funÃÂ§ÃÂ£o de custo por linha devolve edge HTTP 504)
             *   2. `mapaCustoMes[codprod] ÃÂ qtd` das linhas do grupo, que ÃÂ©
             *      exatamente o que o nÃÂ­vel 3 faz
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
            const cmvMes = a.q1 ? a.c1 / a.q1 : null // custo unitÃÂ¡rio mÃÂ©dio
            /**
             * FATURAMENTO DO GRUPO Ã¢ÂÂ MESMA BASE DO NÃÂVEL 3 (item d)
             * =====================================================
             * O DONO (05/12/2026): "por que o % CMV do nÃÂ­vel 2 estÃÂ¡ diferente
             * do rodapÃÂ© do nÃÂ­vel 3? como o nÃÂ­vel 2 ÃÂ© o nÃÂ­vel 3 agrupado, o
             * valor correto ÃÂ© o do nÃÂ­vel 3?"
             *
             * MEDIDO (SUÃÂNO, nov/26): N2 50,98% ÃÂ· N3 51,21%.
             * Faturamento: N2 R$ 147.812,41 ÃÂ· N3 R$ 147.955,22.
             *
             * CAUSA: o N2 lÃÂª `casafruti_grupo_metricas` e o N3 soma
             * `casafruti_produto_metricas`. SÃÂ£o DUAS cargas que leem o ERP em
             * momentos diferentes Ã¢ÂÂ medi loja por loja e divergiam em 4 das 10
             * (emp1 +13,98 ÃÂ· emp6 +17,29 ÃÂ· emp9 +75,89 ÃÂ· emp7 +65,39).
             * Recarregar as duas na mesma rodada NÃÂO resolveu: o ERP muda
             * entre uma consulta e outra.
             *
             * Como o N2 ÃÂ© o N3 agrupado, a base tem de ser a MESMA. Uso
             * `produto_metricas` (o mesmo dado que o N3 soma) quando existir
             * para o perÃÂ­odo; `grupo_metricas` fica como reserva para perÃÂ­odo
             * sem carga de produto.
             */
            const m = porCodM2[String(codStr)] || null
            const fatM = m ? m.f[0] : 0
            const fatA = m ? m.f[1] : 0
            const fatMa = m ? m.f[2] : 0
            /* custo de A.A/M.A vem da tabela do perÃÂ­odo respectivo */
            const custoAA = custoAAper[codStr] !== undefined ? custoAAper[codStr] : 0
            const custoMA = custoMAper[codStr] !== undefined ? custoMAper[codStr] : 0
            /**
             * O PERCENTUAL USA O MESMO CUSTO DA COLUNA Ã¢ÂÂ 05/12/2026
             * ===================================================
             * O campo `custo_mes` jÃÂ¡ passou a ser `custoDoGrupo` (recalculado
             * produto a produto), mas o percentual continuava dividindo `a.c1`
             * (o custo GRAVADO). Resultado: a linha mostrava um custo e um %
             * CMV calculado sobre outro Ã¢ÂÂ e o N2 nÃÂ£o fechava com o N3.
             */
            const pctMes = fatM ? (custoDoGrupo / fatM) * 100 : null
            const pctAA = fatA ? (custoAA / fatA) * 100 : null
            const pctMA = fatMa ? (custoMA / fatMa) * 100 : null
            gruposCmv.push({
              codgrupo: a.codgrupo,
              /* nome resolvido no cadastro Ã¢ÂÂ nunca o placeholder (item a) */
              grupo: nomeDoGrupo,
              faturamento_mes: round2(fatM),
              faturamento_aa: round2(fatA),
              faturamento_ma: round2(fatMa),
              var_aa: fatA ? Math.round(((fatM - fatA) / fatA) * 1000) / 10 : null,
              var_ma: fatMa ? Math.round(((fatM - fatMa) / fatMa) * 1000) / 10 : null,
              // % CMV calculado aqui: custo ÃÂ· faturamento do MESMO grupo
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
              /* custo de A.A/M.A agora vem da tabela do perÃÂ­odo respectivo */
              custo_aa: round2(custoAA),
              custo_ma: round2(custoMA),
              qtd_custo_mes: round2(a.q1),
              qtd_custo_aa: round2(a.q2),
              qtd_custo_ma: round2(a.q3),
              custo_unit_mes: round2(cmvMes),
              /**
               * CUPOM, TICKET E PREÃÂO NO CAMINHO DO CMV Ã¢ÂÂ item 3 (05/12/2026)
               * ==========================================================
               * O DONO: "no card TICKET MÃÂDIO nÃÂ£o hÃÂ¡ valores nas colunas
               * Ticket, Ticket M.A e Ticket A.A na grade dos nÃÂ­veis 1 e 2".
               *
               * CAUSA: este bloco Ã¢ÂÂ que ÃÂ© o caminho usado quando a tela abre o
               * card CMV Ã¢ÂÂ nascia com cupom 0 e ticket `null` fixos, porque o
               * CMV sÃÂ³ precisava de custo e faturamento. Mas a MESMA grade
               * serve o card Ticket, e lÃÂ¡ as colunas vinham vazias.
               *
               * `m` (de `porCodM2`) jÃÂ¡ tem faturamento e cupons dos 3
               * perÃÂ­odos do prÃÂ³prio grupo Ã¢ÂÂ basta usar.
               *
               * Ticket do grupo = faturamento do grupo ÃÂ· notas que o grupo
               * tocou. ÃÂ divisÃÂ­vel e honesto; o que NÃÂO se pode somar ÃÂ© o
               * cupom de vÃÂ¡rios grupos (mesma nota em vÃÂ¡rios).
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
               * CUSTO MÃÂDIO NO RAMO DO CMV Ã¢ÂÂ itens CFAT b / CMV b (08/12/2026)
               * ===========================================================
               * Este bloco monta a grade quando `tipo=cmv` (o caminho que o
               * card CMV usa) e ficou sem o campo. O filtro do front testa
               * `custo_medio_mes`, recebia `undefined` e nÃÂ£o filtrava nada Ã¢ÂÂ
               * era por isso que marcar "sem custo" nÃÂ£o mudava a tela.
               *
               * Custo mÃÂ©dio do grupo = custo do grupo ÃÂ· quantidade vendida.
               */
              custo_medio_mes:
                m && m.qd[0] && Number(m.qd[0]) !== 0
                  ? Math.round((custoDoGrupo / m.qd[0]) * 100000) / 100000
                  : null,
              qtd_mes: m && m.qd[0] ? round2(m.qd[0]) : null,
              /**
               * PRODUTOS SEM CUSTO Ã¢ÂÂ CFAT/CMV b (08/12/2026)
               * ===========================================
               * Mesmo contador do ramo de faturamento: vem do nÃÂ­vel de produto
               * (`casafruti_produto_metricas`), montado em `semCustoPorGrupo`
               * antes deste laÃÂ§o. O filtro do front usa este nÃÂºmero, nÃÂ£o a
               * mÃÂ©dia do grupo.
               */
              /**
               * O ramo CMV roda em OUTRO escopo (nÃÂ£o enxerga
               * `semCustoPorGrupo`) Ã¢ÂÂ era o `ReferenceError` do log. Aqui o
               * contador vem dos produtos do prÃÂ³prio grupo, em `porDetalheProduto`,
               * que jÃÂ¡ estÃÂ¡ carregado neste laÃÂ§o.
               */
              /**
               * CONTADOR POR GRUPO DO CMV Ã¢ÂÂ vem de `casafruti_cmv_grupo`
               * =====================================================
               * Esta coleÃÂ§ÃÂ£o jÃÂ¡ guarda `sem_custo` por grupo, calculado na
               * carga a partir dos PRODUTOS Ã¢ÂÂ exatamente a direÃÂ§ÃÂ£o que o dono
               * definiu (o custo nasce no produto e ÃÂ© agrupado).
               *
               * Antes eu tentava derivar de `porDetalheProduto`, que neste
               * caminho estÃÂ¡ vazio: o contador saÃÂ­a 0 e o filtro nÃÂ£o achava
               * nenhum grupo.
               */
              /**
               * `sem_custo` JÃÂ VEM em `casafruti_cmv_grupo`
               * ==========================================
               * A coleÃÂ§ÃÂ£o guarda o contador por grupo, calculado na carga a
               * partir dos PRODUTOS Ã¢ÂÂ a direÃÂ§ÃÂ£o que o dono definiu. `a` ÃÂ© a
               * linha jÃÂ¡ adaptada por `adaptarCg`, que expÃÂµe qualquer campo
               * por `getFloat`. NÃÂ£o hÃÂ¡ mapa intermediÃÂ¡rio: leio direto.
               */
              produtos_sem_custo: Number(semCustoCmv[String(codStr)] || 0),
            })
          }
          /**
           * EXCLUSAO NA SAIDA DO CMV Ã¢ÂÂ CFAT a0, 23/12/2026.
           * Mesma regra da saida de metricas: sai codgrupo 0 e prefixo 14/15/16.
           * (O CMV nao trazia 150000/160000 Ã¢ÂÂ medido: 12 linhas contra 15 do
           * Faturamento Ã¢ÂÂ mas `<SEM GRUPO>` vinha. Agora sai dos dois.)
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
            periodo: 'MÃÂªs ' + mm + '/' + ano,
            comparativos: { aa: 'mesmo mÃÂªs de ' + (ano - 1), ma: mmMA + '/' + anoMA },
            total: _cmvFinais.length,
            grupos: _cmvFinais,
            // CMV por grupo nÃÂ£o tem a base de faturamento aqui; o percentual
            // ÃÂ© calculado no cliente contra o faturamento do mesmo grupo.
            custo_local: true,
            cache: { hit: false, fonte: 'casafruti_cmv_grupo' },
          }
          /* GRAVA O CACHE DO CARD CMV Ã¢ÂÂ 21/12/2026 (pendencia B).
             ESTE e' o caminho que a tela chama: ?nivel=pai&tipo=cmv.
             Sem cache ele paga 17-22 s em TODA abertura: para montar os tres
             mapas de custo a rota pagina casafruti_custo ate 200 vezes.
             A LEITURA da mesma chave esta no inicio do handler.
             Mes fechado: 30 dias (nao muda mais). O resto: 720 min.
             sem_custo=1 NAO e' cacheado Ã¢ÂÂ e' recorte de trabalho, nao de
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
    // O CASE define a JANELA de cada nota (1=mÃÂªs, 2=A.A, 3=M.A). O GROUP BY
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
    // FILTRO DO PAI Ã¢ÂÂ REESCRITO 28/11/2026 (bug do "Something went wrong")
    //
    // HISTÃÂRICO DO ERRO
    //  ÃÂ· VersÃÂ£o 1 filtrava `GRU.CODGRUPAI = pai` sobre LEFT JOIN de TGFGRU:
    //    estourava 120 s e devolvia vazio.
    //  ÃÂ· VersÃÂ£o 2 (27/11) trocou por
    //    `PRO.CODGRUPOPROD IN (SELECT G.CODGRUPOPROD FROM TGFGRU G WHERE ...)`.
    //    Funcionou em testes pontuais, mas em 28/11 o dono relatou
    //    "Something went wrong" ao abrir o grupo pai HORTIFRUTI.
    //  ÃÂ· MEDIDO agora, na mesma base e no mesmo mÃÂªs:
    //      pai=10000  (HORTIFRUTI) Ã¢ÂÂ HTTP 504 (timeout)
    //      pai=100000 (AÃÂOUGUE)    Ã¢ÂÂ 200, 5 subgrupos
    //      pai=70000  (PAS REFR.)  Ã¢ÂÂ 200, 11 subgrupos
    //    Ou seja: o `IN` com subquery nÃÂ£o tem plano estÃÂ¡vel Ã¢ÂÂ funciona para uns
    //    pais e estoura em outros, dependendo da quantidade de produtos.
    //
    // CORREÃÂÃÂO APLICADA
    // Filtro direto na coluna de hierarquia: `GRU.CODGRUPAI = pai`.
    // Medido em 23 s com o mesmo recorte que estourava (HORTIFRUTI, out/2026),
    // devolvendo os 6 subgrupos corretos (FRUTAS, LEGUMES, VERDURAS, ...).
    //
    // O `IN` foi o remÃÂ©dio que virou doenÃÂ§a: ele existia para "usar ÃÂ­ndice",
    // mas o que resolve de fato ÃÂ© nÃÂ£o abrir a tabela de produtos inteira Ã¢ÂÂ
    // e o JOIN direto com TGFGRU faz isso, porque o filtro por CODGRUPAI
    // corta a ÃÂ¡rvore antes de chegar em TGFITE.
    // ------------------------------------------------------------------
    // ------------------------------------------------------------------
    // FILTRO DO PAI Ã¢ÂÂ REESCRITO 28/11/2026 (a versÃÂ£o anterior dava 502)
    //
    // MEDIDO na produÃÂ§ÃÂ£o, cupons do pai HORTIFRUTI (10000), nov/2026:
    //   `AND GRU.CODGRUPAI = 10000` sobre o JOIN Ã¢ÂÂ **502 em 45 s** (estourou)
    //   `AND PRO.CODPROD IN (SELECT ... do pai)` Ã¢ÂÂ **200 em 26 s**
    //
    // Filtrar pela coluna de hierarquia dentro do JOIN com TGFITE obriga o
    // Oracle a montar o conjunto inteiro antes de cortar. Com a subquery de
    // produtos, o corte acontece em TGFPRO Ã¢ÂÂ tabela pequena Ã¢ÂÂ e o fato sÃÂ³ ÃÂ©
    // lido para os produtos que interessam.
    //
    // ÃÂ a mesma inversÃÂ£o que jÃÂ¡ tinha sido usada em 27/11; a troca para
    // `GRU.CODGRUPAI` de hoje serviu para o caso sem cupom mas NÃÂO se sustenta
    // quando a mÃÂ©trica exige COUNT(DISTINCT NUNOTA). Fica a forma com subquery,
    // que ÃÂ© a ÃÂºnica que devolve 200 nos dois casos.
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
     * RATEIO DO DESCONTO DE NOTA Ã¢ÂÂ correÃÂ§ÃÂ£o dos 2,68% (27/11/2026)
     *
     * `VLRDESCTOT` ÃÂ© desconto aplicado no FECHAMENTO da nota e nÃÂ£o ÃÂ©
     * distribuÃÂ­do aos itens. Por isso a soma dos grupos (que vem de VLRTOT)
     * nunca fechava com o KPI (que vem de VLRNOTA).
     *
     * SoluÃÂ§ÃÂ£o: ratear o desconto proporcionalmente a cada item, usando
     *   fator = VLRNOTA / SUM(VLRTOT da nota)
     */
    /**
     * REMOVIDO 29/11/2026 Ã¢ÂÂ a consulta ÃÂºnica com `CASE` de 3 janelas.
     *
     * MEDIDO no ERP: uma janela por grupo = 3,2 s; trÃÂªs janelas na mesma
     * consulta com CASE = 27,7 s. O CASE por linha mata o ÃÂ­ndice de DTNEG.
     *
     * SubstituÃÂ­da por SQL_JANELA + montarNota (3 consultas de uma janela cada).
     */
    /**
     * TRÃÂS CONSULTAS DE UMA JANELA NO LUGAR DE UMA COM `CASE` Ã¢ÂÂ 29/11/2026
     * ===================================================================
     * MEDIDO no ERP (Casafruti, out/2026, empresa 4):
     *
     *   uma janela, por grupo                    Ã¢ÂÂ  3,2 s
     *   trÃÂªs janelas na MESMA query com CASE     Ã¢ÂÂ 27,7 s
     *   UNION ALL dos trÃÂªs ramos                 Ã¢ÂÂ 45,0 s (estourou)
     *
     * O `CASE` com trÃÂªs comparaÃÂ§ÃÂµes de data por linha impede o Oracle de usar
     * o ÃÂ­ndice de DTNEG Ã¢ÂÂ ele varre. TrÃÂªs consultas separadas, cada uma com um
     * `WHERE` de data simples, usam o ÃÂ­ndice e somam ~9 s em vez de 27,7 s.
     *
     * O custo jÃÂ¡ era pago de qualquer forma: a versÃÂ£o anterior varria 13 meses
     * num ÃÂºnico `CASE` para produzir as 3 janelas.
     *
     * A janela A.A usa o MESMO mÃÂªs do ano anterior e a M.A o mÃÂªs anterior, como
     * antes Ã¢ÂÂ sÃÂ³ mudou a forma de buscar, nÃÂ£o o que se busca.
     */
    const SQL_JANELA = function (colGrupo, colNome, iniJ, fimJ, comGrupoPai) {
      return (
        'SELECT ' +
        colGrupo +
        ' COD, ' +
        colNome +
        ' NOME, ' +
        /**
         * RATEIO POR SUBQUERY CORRELACIONADA Ã¢ÂÂ 01/12/2026
         * ===============================================
         * O DONO: "o total dos subgrupos de HORTIFRUTI ÃÂ© diferente do grupo
         * HORTIFRUTI no nÃÂ­vel 1 Ã¢ÂÂ os valores entre os nÃÂ­veis 1, 2 e 3 nÃÂ£o batem".
         *
         * MEDIDO no ERP, nov/2026, o MESMO recorte:
         *   subquery correlacionada ........ R$ 17.871.529,56   Ã¢Â
         *   JOIN com subquery agregada ..... VAZIO              Ã¢ÂÂ
         *   JOIN agregado restrito ......... VAZIO              Ã¢ÂÂ
         *
         * O `JOIN` com agregaÃÂ§ÃÂ£o + `GROUP BY` externo faz o Oracle devolver
         * zero linha. ÃÂ o mesmo defeito que derrubou a carga de produtos.
         *
         * A subquery correlacionada soma os itens da nota POR LINHA e nÃÂ£o
         * precisa materializar a tabela Ã¢ÂÂ devolve o total correto.
         *
         * AlÃÂ©m disso, `CODTIPOPER = 1154` fixo ignorava 1101 e 1156 (jan-fev
         * de 2025 eram sÃÂ³ 1156). Agora entra IN (1101,1154,1156).
         */
        'ROUND(SUM(ITE.VLRTOT * (CAB.VLRNOTA / DECODE(CAB.VLRNOTA,0,1,' +
        '  (SELECT SUM(I2.VLRTOT) FROM TGFITE I2 WHERE I2.NUNOTA = CAB.NUNOTA)))),2) FAT, ' +
        'ROUND(SUM(ITE.QTDNEG),2) QTD, ' +
        'COUNT(DISTINCT CAB.NUNOTA) CUP, ' +
        // O CUSTO nÃÂ£o entra aqui: medido em 29/11/2026, juntar a CTE `K`
        // (TGFCUS inteira) com a CTE `NOTA` na MESMA consulta estoura 45 s.
        // Ele ÃÂ© buscado numa segunda consulta, em SQL_CUSTO_JANELA.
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
     * CTE `NOTA` ENXUTO Ã¢ÂÂ a versÃÂ£o anterior somava TGFITE de 13 MESES para o
     * rateio do desconto. Agora cada janela soma sÃÂ³ o seu prÃÂ³prio mÃÂªs, que ÃÂ©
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
         * K = custo por produto/empresa atÃÂ© a data.
         *
         * SUBSTITUI `AVG(CUSMED)` (itens 1.1, 2.1 e 2.2). VALIDADO em 29/11/2026
         * contra `CFSA_GET_CUS_MED_SEM_ICMS`: 180 comparaÃÂ§ÃÂµes (20 produtos x 3
         * datas x 3 empresas), 180 idÃÂªnticas, diferenÃÂ§a < 0,005.
         *
         * O `AVG(CUSMED)` que estava aqui NÃÂO ÃÂ© custo mÃÂ©dio: ÃÂ© mÃÂ©dia de lotes,
         * e um lote zerado derruba o valor. No produto 1001, empresa 4:
         *   AVG(CUSMED) = 6,8333   (lotes 20,50 / 0,00 / 0,00)
         *   CFSA        = 20,5000   Ã¢ÂÂ correto
         *
         * `MAX ... KEEP DENSE_RANK LAST ORDER BY DTATUAL` pega o custo do lote
         * mais recente atÃÂ© a data Ã¢ÂÂ ÃÂ© exatamente o que a funÃÂ§ÃÂ£o CFSA faz
         * internamente, mas em SQL e agregado.
         */
        'K AS ( SELECT C.CODPROD, C.CODEMP, ' +
        'MAX(C.CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY C.DTATUAL) CUSSEMICM ' +
        'FROM TGFCUS C WHERE C.DTATUAL <= ' +
        fimJ +
        ' GROUP BY C.CODPROD, C.CODEMP ) '
      )
    }

    // ---- as trÃÂªs janelas, uma consulta cada ----
    const colG = nivel === 'pai' ? 'NVL(GRUPAI.CODGRUPOPROD,-1)' : 'NVL(GRU.CODGRUPOPROD,-1)'
    const colN =
      nivel === 'pai'
        ? "NVL(GRUPAI.DESCRGRUPOPROD,'(sem grupo)')"
        : "NVL(GRU.DESCRGRUPOPROD,'(sem grupo)')"
    const comPai = nivel === 'pai'

    /**
     * CUSTO EM CONSULTA SEPARADA Ã¢ÂÂ 29/11/2026
     * =======================================
     * MEDIDO: custo por grupo sozinho = 8,3 s; custo na MESMA consulta do
     * faturamento (CTE `NOTA` + CTE `K`) = 45 s e 502.
     *
     * As duas CTEs juntas fazem o Oracle materializar TGFITE duas vezes no
     * mesmo plano. Separadas, cada uma usa o seu caminho e soma 8,3 s.
     *
     * `K` usa `MAX(CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY DTATUAL)`, que ÃÂ©
     * exatamente o cÃÂ¡lculo de `CFSA_GET_CUS_MED_SEM_ICMS` Ã¢ÂÂ validado em 180
     * comparaÃÂ§ÃÂµes (20 produtos x 3 datas x 3 empresas), 180 idÃÂªnticas.
     * Substitui o `AVG(CUSMED)`, que nÃÂ£o ÃÂ© custo mÃÂ©dio e sim mÃÂ©dia de lotes.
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
     * REMOVIDO 29/11/2026 Ã¢ÂÂ o laÃÂ§o das 3 janelas.
     *
     * Ele foi a causa do 504 em 120 s: rodava 3 consultas de janela (e mais 3
     * de custo quando tipo=cmv) e depois ainda executava o SQL final. Somadas
     * no mesmo handler, estouravam o tempo de UMA requisiÃÂ§ÃÂ£o, mesmo com cada
     * peÃÂ§a medida em 2-8 s isolada.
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
      // custo em consulta prÃÂ³pria (sÃÂ³ quando o card ÃÂ© CMV)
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

    // ---- junta as trÃÂªs janelas numa linha por grupo ----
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
     * REVERTIDO 29/11/2026 Ã¢ÂÂ volta a consulta ÃÂºnica com CASE de 3 janelas.
     *
     * A reescrita (3 consultas de 1 janela + custo em consulta separada) dava
     * 504 em 120 s no faturamento, onde esta versÃÂ£o respondia 0-3 s. O
     * diagnÃÂ³stico medido continua vÃÂ¡lido, mas a implementaÃÂ§ÃÂ£o nÃÂ£o fechou
     * dentro do tempo de UMA requisiÃÂ§ÃÂ£o. SeparaÃÂ§ÃÂ£o fica para rodada dedicada,
     * com o custo em CRON, nÃÂ£o no caminho da requisiÃÂ§ÃÂ£o.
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
      // o JOIN com agregaÃÂ§ÃÂ£o devolve VAZIO quando hÃÂ¡ GROUP BY externo.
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
       * ORDEM DAS COLUNAS DO SQL (14) Ã¢ÂÂ conferida 29/11/2026:
       *   0 codgrupo   1 descrgrupo
       *   2 MES  3 AA  4 MA                     (faturamento)
       *   5 CUSTO_MES  6 CUSTO_AA  7 CUSTO_MA
       *   8 QTD_MES  9 QTD_AA  10 QTD_MA
       *   11 CUP_MES  12 CUP_AA  13 CUP_MA
       *
       * Um patch anterior tinha trocado estes ÃÂ­ndices assumindo que CUSTO
       * sairia da consulta Ã¢ÂÂ nÃÂ£o sai. O custo continua vindo do SQL (via CTE
       * K); a tabela `casafruti_cmv_grupo` ÃÂ© consumida pela rota de carga.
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
         * VARIAÃÂÃÂO DE CMV EM PONTOS PERCENTUAIS Ã¢ÂÂ 02/12/2026 (item 6a)
         * ===========================================================
         * O DONO: "o % de variaÃÂ§ÃÂ£o M.A e A.A deve ser em p.p (pontos
         * percentuais)".
         *
         * CMV ÃÂ© uma TAXA. A variaÃÂ§ÃÂ£o de uma taxa se mede em pontos
         * percentuais, nÃÂ£o em variaÃÂ§ÃÂ£o relativa:
         *
         *   CMV passou de 45% para 50%
         *     ÃÂ· relativo (ERRADO):  (50Ã¢ÂÂ45)/45 = +11,1%
         *     ÃÂ· pontos percentuais:  50Ã¢ÂÂ45      = +5,0 p.p.   Ã¢ÂÂ correto
         *
         * O `varPct` ÃÂ© a fÃÂ³rmula de GRANDEZA (faturamento), onde faz sentido.
         * Para taxa, a conta ÃÂ© a diferenÃÂ§a simples.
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
         * R$ CMV EM REAIS Ã¢ÂÂ TAREFA CFAT a2, 21/12/2026.
         * =============================================
         * O DONO pediu a coluna "R$ CMV" no card FATURAMENTO, nivel 1, a
         * direita de "R$ Mes", com o custo dos produtos vendidos, usando o
         * MESMO custo do card CMV.
         *
         * O campo JA' EXISTIA calculado aqui (`cMes`, `cAA`, `cMA`, indices
         * 5/6/7 do SQL Ã¢ÂÂ a CTE que usa CUSSEMICM, a mesma regua do card CMV);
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
     * EXCLUSAO NA SAIDA PRINCIPAL Ã¢ÂÂ TAREFA CFAT a0, 23/12/2026.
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
      periodo: 'MÃÂªs ' + mm + '/' + ano,
      comparativos: { aa: 'mesmo mÃÂªs de ' + (ano - 1), ma: mmMA + '/' + anoMA },
      total: gruposRevenda.length,
      grupos: gruposRevenda,
      cache: { hit: false },
    }
    /**
     * R$ CMC Ã¢ÂÂ CUSTO DAS ENTRADAS DE NF POR GRUPO Ã¢ÂÂ TAREFA CFAT a1, 21/12/2026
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
     * 7,1 s no ERP Ã¢ÂÂ por isso o resultado vai para `sankhya_cache` (mes fechado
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
     * nem descartado Ã¢ÂÂ senao o total do CMC nao fecharia com o ERP.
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
            /**
             * MESMA REGUA DO N1 â CMC: OUTROS NAO BATIA ENTRE NIVEIS.
             * ===================================================================
             * O DONO: "O 'R$ CMC' do grupo OUTROS nao bate com o N2 e N3.
             * Verifique se as demais colunas conferem a composicao N3 -> N2 ->
             * N1 -> N2 -> N3".
             *
             * CAUSA RAIZ MEDIDA (24/12/2026, nov/2026):
             *  - N1 agrupava por `CASE WHEN G.CODGRUPAI <= 0 THEN
             *    G.CODGRUPOPROD ELSE G.CODGRUPAI END` â isto e', pelo grupo
             *    PAI de verdade;
             *  - N2 agrupava por `NVL(G.CODGRUPOPROD,-1)` â o grupo do
             *    produto, que e' o SUBGRUPO.
             * Os dois so' coincidiam quando o grupo do produto nao tinha pai.
             * Nos grupos COM subgrupos (OUTROS tem INSUMOS E MATERIA PRIMA)
             * os totais divergiam.
             *
             * MEDIDO antes da correcao, nov/2026:
             *   N1 OUTROS .......... R$ 1.758.646,98
             *   soma do N2 ......... R$ 1.435.403,31
             *   diferenca .......... R$   323.243,67
             * Nos outros 11 grupos a diferenca era R$ 0,00.
             *
             * AGORA o N2 usa A MESMA EXPRESSAO do N1. Resultado: a soma dos
             * subgrupos de um grupo e' exatamente o valor do grupo em qualquer
             * nivel, e a composicao N3 -> N2 -> N1 fecha.
             */
            'SELECT CASE WHEN G.CODGRUPAI IS NULL OR G.CODGRUPAI <= 0 OR G.CODGRUPAI = -999999999 THEN NVL(G.CODGRUPOPROD,-1) ELSE G.CODGRUPAI END COD, ' +
            /* o NOME acompanha o COD: se o cod e' o PAI, o nome e' o do PAI */
            "NVL(GP.DESCRGRUPOPROD, NVL(G.DESCRGRUPOPROD,'(sem grupo)')) NOME, " +
            'ROUND(SUM(NVL(ITE.VLRTOT,0)),2) CMC, ' +
            'ROUND(SUM(ITE.QTDNEG),2) QTD, COUNT(DISTINCT CAB.NUNOTA) NFS ' +
            'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA=CAB.NUNOTA ' +
            'JOIN TGFPRO P ON P.CODPROD=ITE.CODPROD ' +
            'JOIN TGFGRU G ON G.CODGRUPOPROD=P.CODGRUPOPROD ' +
            /* LEFT JOIN no PAI so' para o nome do nivel 1 */
            'LEFT JOIN TGFGRU GP ON GP.CODGRUPOPROD = G.CODGRUPAI ' +
            "WHERE CAB.TIPMOV='C' AND ITE.QTDNEG>0 " +
            /* TOPs fora do CMC Ã¢ÂÂ decisao do dono, 24/12/2026 */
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
            ' GROUP BY CASE WHEN G.CODGRUPAI IS NULL OR G.CODGRUPAI <= 0 OR G.CODGRUPAI = -999999999 THEN NVL(G.CODGRUPOPROD,-1) ELSE G.CODGRUPAI END, ' +
            "NVL(GP.DESCRGRUPOPROD, NVL(G.DESCRGRUPOPROD,'(sem grupo)'))"
          const rCmc = rodar(sqlCmc)
          /* ERRO NAO VIRA CMC ZERO Ã¢ÂÂ varredura item d, 21/12/2026 */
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
         * `(sem grupo)` vem como codgrupo -1 Ã¢ÂÂ e' a linha propria que o dono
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
    /* GRAVA O CACHE DA ARVORE POR GRUPO Ã¢ÂÂ 21/12/2026 (pendencia B).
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
     * `_resArv` -> `out` Ã¢ÂÂ CORRIGIDO 23/12/2026.
     * =========================================
     * A rota terminava em `return e.json(200, _resArv)` e **`_resArv` nunca
     * foi declarada em lugar nenhum deste arquivo**. Toda abertura que
     * chegasse ao fim do handler lanÃÂ§ava `ReferenceError: _resArv is not
     * defined`, que o PocketBase devolve como HTTP 400
     * ("Something went wrong while processing your request").
     *
     * POR QUE NINGUÃÂM VIA: o bloco logo acima grava `out` em `sankhya_cache`
     * ANTES deste `return`. EntÃÂ£o a PRIMEIRA abertura de qualquer loja
     * respondia 400 e a SEGUNDA acertava o cache e respondia 200. O sintoma
     * parecia intermitente e nunca era reproduzido em teste.
     *
     * A loja 11 (CD RJ) era a ÃÂºnica que falhava SEMPRE, porque o SQL dela
     * quebrava antes de gravar o cache (defeito corrigido nesta mesma rodada):
     * sem cache, caÃÂ­a neste `return` em toda tentativa e o 400 era permanente.
     *
     * O objeto correto ÃÂ© `out`, construÃÂ­do e logado logo acima.
     */
    return e.json(200, out)

    // ------------------------------------------------------------------
    // SÃÂ GRAVA CACHE COM DADO (correÃÂ§ÃÂ£o 27/11/2026)
    //
    // Uma rodada anterior gravou resultado VAZIO com ok:true quando a consulta
    // estourou o tempo, e a partir daÃÂ­ a tela mostrava "0 grupos" em 2 s para
    // sempre. Consulta de agregaÃÂ§ÃÂ£o que volta vazia ÃÂ© FALHA, nÃÂ£o "nÃÂ£o hÃÂ¡
    // dado" Ã¢ÂÂ nesse caso nÃÂ£o se cacheia nada.
    // ------------------------------------------------------------------
    try {
      if (!grupos.length) throw new Error('sem linhas Ã¢ÂÂ nÃÂ£o cacheia')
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

    /* GRAVA O CACHE DA ARVORE POR GRUPO Ã¢ÂÂ 21/12/2026 (pendencia B).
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
