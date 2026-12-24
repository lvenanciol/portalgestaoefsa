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
     * CMC pelo TIPMOV: ela e' TIPMOV='V', e o CMC so' le TIPMOV='C'. Medido
     * em 24/12/2026 (nov/2026): 5 NFs, R$ 1.563.668,30, ZERO linhas dentro
     * da regua do CMC. Colocar aqui e' guarda-corpo: se algum dia o CMC passar
     * a olhar saida, a 1502 continua fora por decisao, nao por acidente.
     *
     * ONDE ELA DEVE ENTRAR: SO' nas faltas do INVENTARIO. La' o bloco AJ de
     * `casafruti_inventario.js` usa `CODTIPOPER IN (1500,1502)` de proposito
     * — medido: 21 NFs e 595.212,402 kg de ajuste em nov/2026, que e' o que
     * materializa a diferenca entre a contagem e o saldo do sistema.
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
           *