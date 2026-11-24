/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// COMPOSIÇÃO POR CANAIS (19/11/2026)
//
// DIRETIVA DO DONO: ao clicar no card Faturamento (e no card CMV), abrir uma
// tela com a composição POR CANAL — Atacado, Distribuição e Varejo — com
// Canal | Meta [R$] | Realizado [R$] | % Meta | % A.A.
//
// REGRA DE CANAIS (definida pelo dono em 18/11/2026, vale para esta tela):
//   ATACADO      = TGFCAB com CODEMP = 1
//   DISTRIBUIÇÃO = TGFCAB com CODEMP IN (4,10) E AD_SELECIONADO NOT IN (1,2)
//                  ("tudo o que as empresas 4 e 10 vendem, exceto Carone e
//                   Coutinho" — o corte das redes é pelo AD_SELECIONADO do
//                   PARCEIRO, não por empresa)
//   VAREJO       = NUNCA por TGFCAB: AD_VENDASPLV com AD_SELECIONADO IN (1,2)
//                  (é a base do Power BI "Acompanhamento Varejo")
//
// MEDIDO out/2026 (para conferência):
//   Atacado       R$  18.326.857
//   Distribuição  R$ 142.722.945
//   Varejo        R$  59.587.828
//
// No CMV a mesma estrutura vale: o varejo usa a CMV do "Resumo Lojas"
// (AD_RESUMOLOJAS.CMVACUM), que é a fonte do BI; atacado e distribuição
// saem do custo dos itens na TGFITE.
// ============================================================================

routerAdd(
  'GET',
  '/backend/v1/varejo/canais',
  (e) => {
    // ==================================================================
    // 22/11/2026 — AUTENTICAÇÃO PARA O CRON DE AQUECIMENTO.
    //
    // O cron `varejo_aquecer_cache` precisa chamar esta rota para gravar o
    // cache. Fazer login por HTTP dentro do cron consumiria a cota do
    // PocketBase e foi justamente o que travou as validações hoje
    // (auth-with-password -> 400 "Failed to authenticate" por rate limit).
    //
    // Solução: o cron se identifica com o segredo interno que já existe
    // (PGE_PROXY_SECRET, o mesmo do proxy Sankhya). Sem senha em trânsito,
    // sem login, sem rate limit.
    // ==================================================================
    // ==================================================================
    // 23/11/2026 — LEITURA DO SEGREDO À PROVA DE CAIXA.
    //
    // O cron envia `x-pge-cron-secret`, mas o header chega com a caixa que o
    // Go normalizou (X-Pge-Cron-Secret). Ler só a chave minúscula devolvia
    // undefined e a rota respondia 401 mesmo com o segredo certo — foi o que
    // manteve o cache frio (12 chamadas 401 por rodada).
    // Agora procuro o header em qualquer caixa e comparo com trim.
    // ==================================================================
    // 23/11/2026 — API CORRETA: `e.request.header.get`. MEDIDO com ?diag=1:
    // `requestInfo().headers` vinha SEMPRE VAZIO (hdr_len=0) para qualquer
    // header. Era essa a causa do 401 em 12 chamadas por rodada.
    const hdrCron = (function () {
      try {
        const v = e.request.header.get('x-pge-cron-secret')
        if (v) return String(v).trim()
      } catch (_) {}
      try {
        const hs = e.requestInfo().headers || {}
        for (const k in hs) {
          if (String(k).toLowerCase() === 'x-pge-cron-secret') {
            return String(hs[k] || '').trim()
          }
        }
      } catch (_) {}
      return ''
    })()
    // 23/11/2026 — segredo DEDICADO do cron (PGE_CRON_SECRET).
    // Antes usava PGE_PROXY_SECRET, que também assina as chamadas ao proxy
    // Sankhya; um valor divergente entre os dois usos derrubava o
    // aquecimento inteiro. Aceito os dois para não quebrar quem já usa.
    const esperadoCron = (() => {
      try {
        return String($secrets.get('PGE_CRON_SECRET') || '').trim()
      } catch (_) {
        return ''
      }
    })()
    const esperadoProxy = (() => {
      try {
        return String($secrets.get('PGE_PROXY_SECRET') || '').trim()
      } catch (_) {
        return ''
      }
    })()
    const viaCron =
      !!hdrCron &&
      ((!!esperadoCron && hdrCron === esperadoCron) ||
        (!!esperadoProxy && hdrCron === esperadoProxy))
    const auth = e.auth
    // 23/11/2026 — DIAGNOSTICO: ?diag=1 responde ANTES de qualquer gate.
    // Se nem isso responder, o 401 vem de fora desta rota (middleware do
    // PocketBase), e não das minhas linhas.
    if (String((e.requestInfo().query || {}).diag || '') === '1') {
      return e.json(200, {
        diag: 'canais',
        hdr_len: hdrCron.length,
        hdr_pref: hdrCron.slice(0, 3),
        cron_len: esperadoCron.length,
        proxy_len: esperadoProxy.length,
        bate_cron: hdrCron === esperadoCron,
        viaCron: viaCron,
        tem_auth: !!auth,
      })
    }
    if (!auth && !viaCron) return e.unauthorizedError('Autenticação obrigatória.')

    const q = e.requestInfo().query || {}
    const h = new Date()
    const ano = Number(q.ano || h.getUTCFullYear())
    const mes = Number(q.mes || h.getUTCMonth() + 1)
    const metrica = String(q.metrica || 'faturamento') // faturamento | cmv

    // ==================================================================
    // 20/11/2026 — ITEM 1b DO DONO: "verificar se os filtros aplicados nas
    // telas e cards estão sendo considerados corretamente".
    //
    // ACHADO: NÃO estavam. Este endpoint só lia `ano` e `mes`. Se a tela
    // estava filtrada por Carone, o modal abria o consolidado de TODAS as
    // redes — número diferente do card que a pessoa acabou de clicar.
    //
    // Agora recebe e aplica: rede, bandeira (tipogrupo), loja e tipo de loja.
    // Os filtros entram no SQL do varejo, na hierarquia E na chave do cache
    // (senão um recorte serviria o cache de outro).
    // ==================================================================
    const fRede = String(q.rede || '')
    const fGrupo = String(q.tipogrupo || q.bandeira || '')
    const fLoja = String(q.loja || '')
    const fTipoLoja = String(q.tipoloja || '')

    // Bandeira = sufixo do NOMEPARC, o mesmo critério do dashboard do BI.
    const filtroBandeira =
      fGrupo === 'carone'
        ? " AND P.NOMEPARC LIKE '%-CR -%' "
        : fGrupo === 'sempre_tem'
          ? " AND P.NOMEPARC LIKE '%-ST -%' "
          : fGrupo === 'extrabom'
            ? " AND P.NOMEPARC LIKE '%-EB -%' "
            : fGrupo === 'atacado'
              ? " AND P.NOMEPARC LIKE '%-ATV -%' "
              : ''
    // Rede: Carone = CODCENCUS 10106+, Coutinho = 10105..10106
    // 20/11/2026 — em TGFPAR o campo é AD_CODCENCUS (confirmado em
    // ALL_TAB_COLUMNS). `CODCENCUS` só existe em AD_VENDASPLV. Usar o nome
    // errado aqui derrubaria a consulta com ORA-00904.
    const filtroRede =
      fRede === 'carone'
        ? ' AND PAR.AD_CODCENCUS >= 10106000 '
        : fRede === 'extrabom'
          ? ' AND PAR.AD_CODCENCUS >= 10105000 AND PAR.AD_CODCENCUS < 10106000 '
          : ''
    const filtroLoja = fLoja ? ' AND PAR.CODPARC = ' + Number(fLoja) + ' ' : ''
    // 20/11/2026 — o campo é AD_LOJANOVA (confirmado em ALL_TAB_COLUMNS).
    // Eu tinha escrito LOAJANOVA, que não existe: o Oracle devolveria ORA-00904
    // e a consulta cairia no catch, zerando o canal sem explicação.
    const filtroTipoLoja =
      fTipoLoja === 'nova'
        ? " AND NVL(PAR.AD_LOJANOVA,'N') = 'S' "
        : fTipoLoja === 'existente'
          ? " AND NVL(PAR.AD_LOJANOVA,'N') <> 'S' "
          : ''
    const filtroVarejo = filtroRede + filtroBandeira + filtroLoja + filtroTipoLoja
    // 20/11/2026 — DUAS VARIANTES, POR CAUSA DO ALIAS.
    // A query do canal usa `INNER JOIN TGFPAR PAR`; a da hierarquia usa
    // `JOIN TGFPAR P`. Um filtro só, com `PAR.`, quebra a hierarquia com
    // ORA-00904 e as bandeiras voltavam VAZIAS com o filtro de rede ligado
    // (o erro caía num catch e virava lista vazia, silenciosamente).
    const filtroVarejoP = filtroVarejo.replace(/PAR\./g, 'P.')
    const temFiltro = !!(fRede || fGrupo || fLoja || fTipoLoja)

    const mm = String(mes).padStart(2, '0')
    const iniMes = "TO_DATE('01/" + mm + '/' + ano + "','DD/MM/YYYY')"
    const fimMesNum = new Date(Date.UTC(ano, mes, 0)).getUTCDate()
    // 19/11/2026 — LIMITE SUPERIOR EXCLUSIVO.
    // Eu usava `BETWEEN iniMes AND fimMes` com fimMes = dia 31. Em TGFCAB a
    // DTNEG tem hora: uma nota emitida em 31/10 às 14h é MAIOR que
    // TO_DATE('31/10/2026') (que é 00:00) e ficava fora — e as consultas de
    // atacado/distribuição voltavam ZERO. Uso `< primeiro dia do mês seguinte`.
    const proxMesNum = mes === 12 ? 1 : mes + 1
    const proxAnoNum = mes === 12 ? ano + 1 : ano
    const proxMM = String(proxMesNum).padStart(2, '0')
    const fimMes = "TO_DATE('01/" + proxMM + '/' + proxAnoNum + "','DD/MM/YYYY')"
    // mesmo período do ano anterior, para o % A.A.
    const iniAA = "TO_DATE('01/" + mm + '/' + (ano - 1) + "','DD/MM/YYYY')"
    const fimAA = "TO_DATE('01/" + proxMM + '/' + (ano - 1) + "','DD/MM/YYYY')"

    const edgeUrl = $secrets.get('PGE_EDGE_URL') || ''
    const edgeSecret = $secrets.get('PGE_PROXY_SECRET') || ''
    if (!edgeUrl || !edgeSecret) {
      return e.json(502, { ok: false, erro: 'Proxy Sankhya não configurado.' })
    }

    const rodar = function (sql) {
      try {
        const res = $http.send({
          url: edgeUrl,
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': edgeSecret },
          body: JSON.stringify({
            op: 'dbExplorer',
            payload: {
              requestBody: { serviceName: 'DbExplorerSP.executeQuery', requestBody: { sql: sql } },
            },
          }),
          timeout: 120,
        })
        if (res.statusCode !== 200) return { erro: 'edge HTTP ' + res.statusCode }
        const d = res.json || {}
        const rb = (d.data && d.data.responseBody) || {}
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
    const v = function (row, i) {
      return row && row[i] !== undefined ? row[i] : undefined
    }

    // ---- expressões de valor conforme a métrica pedida ----
    //
    // ARMADILHA MEDIDA 19/11: `SUM(C.VLRNOTA)` com JOIN em TGFITE multiplica
    // o valor pelo número de itens da nota. O atacado de out/2026 dava
    // R$ 118 milhões em vez de R$ 18,3 milhões — 6,5x, exatamente a média de
    // itens por nota. VLRNOTA é do CABEÇALHO: somar a nota exige ou uma
    // subquery por NUNOTA, ou somar direto na TGFCAB sem o join.
    // CUSTO existe por ITEM (TGFITE.VLRCUSTO), então no CMV o join é correto.
    // ==================================================================
    // 19/11/2026 — CMV DE ATACADO/DISTRIBUIÇÃO NÃO EXISTE NESTA BASE.
    //
    // Medi as quatro candidatas em TGFITE para out/2026 na empresa 1:
    //   VLRCUS             R$   124.093   (0,7% da venda de R$ 18,3M)
    //   CUSTO              R$    75.183   (0,4%)
    //   AD_CUSTOMEDIOGER   R$    39.188   (0,2%)
    //   VLRTOT (venda)     R$ 18.355.740
    // Nenhuma serve: CMV de 0,4% da receita é impossível. Essas colunas são
    // custo UNITÁRIO/auxiliar, não o custo total da operação.
    //
    // A fonte de CMV que existe e fecha é AD_CMVPROD (CMV + QTDCMV por loja e
    // produto), mas ela cobre as 77 LOJAS (varejo), não as empresas 1/4/10.
    //
    // DECISÃO: em vez de devolver um número inventado para atacado e
    // distribuição, o endpoint marca `sem_fonte=true` e a tela mostra "—".
    // Isso segue a regra do dono: dado indisponível não vira zero nem chute.
    // ==================================================================
    // 21/11/2026 — a DISTRIBUIÇÃO precisa SEMPRE de TGFITE com VLRTOT:
    // VLRNOTA (cabeçalho) repetido por item inflava o resultado.
    const campoValor = metrica === 'cmv' ? 'NVL(I.VLRCUS,0)' : 'NVL(C.VLRNOTA,0)'
    // valor por ITEM, usado quando a consulta pede base de item
    const campoValorItem = metrica === 'cmv' ? 'NVL(I.VLRCUS,0)' : 'NVL(I.VLRTOT,0)'
    const cmvIndisponivel = metrica === 'cmv'
    // no faturamento a consulta NÃO faz join com TGFITE (ver sqlEmpresas)
    const precisaJoinItem = metrica === 'cmv'

    // ATACADO + DISTRIBUIÇÃO (TGFCAB), com o corte de redes na distribuição
    const sqlEmpresas = function (filtroEmp, filtroRedes, porItem) {
      return (
        'SELECT NVL(SUM(' +
        (porItem ? campoValorItem : campoValor) +
        '),0) VLR, COUNT(DISTINCT C.NUMNOTA) NOTAS ' +
        'FROM SANKHYA.TGFCAB C ' +
        (precisaJoinItem || porItem ? 'JOIN SANKHYA.TGFITE I ON I.NUNOTA=C.NUNOTA ' : '') +
        'LEFT JOIN SANKHYA.TGFPAR P ON P.CODPARC=C.CODPARC ' +
        'WHERE C.DTNEG >= ' +
        iniMes +
        ' AND C.DTNEG < ' +
        fimMes +
        "  AND C.STATUSNOTA='L' " +
        // 21/11/2026 — PENDENTE só é excluído no ATACADO. A distribuição
        // usa a base do dashboard DIR, que INCLUI as notas pendentes
        // (AMERICANAS: 410.187,44 sem x 995.787,44 com = print).
        "  AND NVL(C.PENDENTE,'N')='N' " +
        // ==============================================================
        // 20/11/2026 — ITEM (a)/(b) DO DONO: "o realizado da venda atacado
        // está incorreto" e "verificar se buscam somente tgfcab.tipmov='v'".
        //
        // TESTADO CONTRA OS DOIS PRINTS DO SANKHYA. A regra que reproduz
        // exatamente o "Vendas Atacado" (R$ 2.690.411,62) é:
        //
        //   TGFTOP.TIPMOV = 'V'                         (operação de venda)
        //   E CODTIPOPER NOT IN (1150, 1105, 1111)      (transferência / remessa)
        //   E CODNAT NOT IN (1020201 DEVOLUCAO DE VENDA)
        //
        // Prova semana 40 (01–03/out): 1110+1154+1131 = R$ 304.292,52 = print.
        // Prova semana 41 (05–10/out): com 1105/1111 fora = R$ 637.712,74 = print.
        // Prova mês: 2.714.794,87 − 24.383,25 (devoluções) = R$ 2.690.411,62.
        //
        // O JOIN é em TGFTOP com DHTIPOPER because a tabela é HISTÓRICA: o
        // mesmo CODTIPOPER muda de natureza ao longo do tempo.
        // ==============================================================
        '  AND C.CODEMP IN (' +
        filtroEmp +
        ') ' +
        filtroRedes
      )
    }
    // 20/11/2026 — ITEM (a)/(b): o recorte de VENDA é aplicado como EXISTS,
    // não como JOIN no WHERE (o JOIN dentro do WHERE derrubava a consulta e
    // os canais saíam ZERO). Regra validada contra os prints do Sankhya:
    //   TIPMOV='V', CODTIPOPER NOT IN (1150,1105,1111)
    //   e fora as devoluções de venda (CODNAT 1020201).
    const FILTRO_VENDA =
      ' AND EXISTS (SELECT 1 FROM SANKHYA.TGFTOP TP ' +
      '  WHERE TP.CODTIPOPER=C.CODTIPOPER AND C.DHTIPOPER=TP.DHALTER ' +
      "    AND TP.TIPMOV='V') " +
      ' AND C.CODTIPOPER NOT IN (1150,1105,1111) ' +
      // 20/11/2026 — NOTA: este filtro (FILTRO_VENDA) é do ATACADO, onde as
      // naturezas de transferência e devolução TÊM de sair para bater
      // R$ 2.690.411,62. A DISTRIBUIÇÃO usa régua própria, sem esse corte —
      // ver o bloco `hd` da hierarquia.
      // 20/11/2026 — ÚLTIMO CENTAVO DO PRINT.
      // Sobravam R$ 215.059,54 = exatamente a natureza 4020101
      // ("TRANSF. DE MERCADORIA - SAÍDA", CODTIPOPER 1450). Ela não é venda
      // e entrava porque o TIPMOV dela é 'V'. O print do Sankhya não soma.
      ' AND NVL(C.CODNAT,0) NOT IN (1020201,4020101) '
    const FILTRO_DEVOLUCAO = ''
    const sqlEmpresasAA = function (filtroEmp, filtroRedes) {
      return (
        // 22/11/2026 — coluna NOTAS (nº de notas) também aqui: é dela que
        // sai o "Cupons a.a" / "Ticket a.a" de atacado e distribuição.
        // Sem isso `cuponsAntC` vinha 0 e a variação saía "—".
        'SELECT NVL(SUM(' +
        campoValor +
        '),0) VLR, COUNT(DISTINCT C.NUMNOTA) NOTAS ' +
        'FROM SANKHYA.TGFCAB C ' +
        (precisaJoinItem ? 'JOIN SANKHYA.TGFITE I ON I.NUNOTA=C.NUNOTA ' : '') +
        'LEFT JOIN SANKHYA.TGFPAR P ON P.CODPARC=C.CODPARC ' +
        'WHERE C.DTNEG >= ' +
        iniAA +
        ' AND C.DTNEG < ' +
        fimAA +
        "  AND C.STATUSNOTA='L' " +
        '  AND C.CODEMP IN (' +
        filtroEmp +
        ') ' +
        filtroRedes
      )
    }

    const REDES_FORA = ' AND NVL(P.AD_SELECIONADO,0) NOT IN (1,2) '

    // VAREJO — base do BI (AD_VENDASPLV); CMV vem do Resumo Lojas
    const sqlVarejo = function (ini, fim) {
      return (
        'SELECT NVL(SUM(PLV.' +
        (metrica === 'cmv' ? 'VLRTOT_ECO' : 'VLRTOT') +
        '),0) VLR ' +
        'FROM SANKHYA.AD_VENDASPLV PLV ' +
        'INNER JOIN SANKHYA.TGFPAR PAR ON PAR.CODPARC=PLV.CODPARC ' +
        'WHERE PLV.DTNEG >= ' +
        ini +
        ' AND PLV.DTNEG < ' +
        fim +
        '  AND PAR.AD_SELECIONADO IN (1,2) AND PLV.CODPARC NOT IN (36,37,6959) ' +
        '  AND PLV.VLRTOT > 0' +
        // item 1b: o recorte da tela vale também aqui
        filtroVarejo
      )
    }
    // CMV do varejo: AD_CMVPROD é a tabela que tem CMV por loja e produto
    // (medido: 77 lojas, R$ 32,6M em out/2026). O Resumo Lojas fica como
    // conferência.
    const sqlCmvResumo = function (anoRef, mesRef) {
      const ini =
        "TO_DATE('01/" + String(mesRef).padStart(2, '0') + '/' + anoRef + "','DD/MM/YYYY')"
      const proxM = mesRef === 12 ? 1 : mesRef + 1
      const proxA = mesRef === 12 ? anoRef + 1 : anoRef
      const fim = "TO_DATE('01/" + String(proxM).padStart(2, '0') + '/' + proxA + "','DD/MM/YYYY')"
      return (
        'SELECT NVL(SUM(CMV),0) VLR FROM SANKHYA.AD_CMVPROD ' +
        'WHERE DTCMV >= ' +
        ini +
        ' AND DTCMV < ' +
        fim
      )
    }

    // ==================================================================
    // CACHE (19/11/2026) — item 4 do dono: "o sistema está lento".
    //
    // MEDIDO: a composição por canal leva ~20 s SEM cache (são 6 consultas
    // sequenciais ao DbExplorer: atacado, distribuição, varejo, ano anterior
    // e metas). Com cache o mesmo painel responde em milissegundos.
    // A chave inclui a metrica e o período; o payload guarda schema_v para
    // invalidar quando o cálculo muda (mesma regra do varejo_desempenho).
    // ==================================================================
    // v2 (20/11/2026): a hierarquia mudou — agora todo nível traz meta,
    // realizado, % meta e % A.A. Sem trocar a chave, o cache de 6 h serviria
    // a estrutura antiga (com os níveis zerados) depois do deploy.
    // item 1b: a chave do cache precisa carregar o RECORTE — sem isso um
    // filtro por Carone receberia o cache consolidado de todas as redes.
    const chaveCache =
      // v7: hierarquia ganhou qtd/qtd_anterior e `itens` deixou de ser a qtd
      // v9 (21/11): distribuição passou a usar a régua provada contra o print
      // (sem excluir natureza 1020201/4020101) — AMERICANAS sai de 410k para
      // 995.787,44. Sem subir a chave, o cache v8 serviria o valor antigo.
      // v25 (21/11): a chave estava travada em v21 e por isso TODA correção
      // de hierarquia (qtd, nome de loja, rede) era gravada mas o cache
      // antigo continuava sendo servido. Subir a versão na MESMA edição do
      // código que muda o payload.
      // item 6a: o CMV a.a. do cliente mudou (não repete mais o % atual).
      // Chave sobe para v55.
      'canais_v60_' +
      metrica +
      '_' +
      ano +
      '_' +
      mm +
      (temFiltro
        ? '_' +
          (fRede || '-') +
          '_' +
          (fGrupo || '-') +
          '_' +
          (fLoja || '-') +
          '_' +
          (fTipoLoja || '-')
        : '')
    if (String(q.forcar || '') !== '1') {
      try {
        const rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chaveCache })
        const ge = rec.getString('gerado_em') || ''
        const idade = ge ? new Date().getTime() - new Date(ge).getTime() : 1e12
        let p = {}
        try {
          p = JSON.parse(rec.getString('payload') || '{}')
        } catch (_) {
          p = {}
        }
        // 6 h de validade: o mês fechado não muda; o mês corrente atualiza
        // 20/11/2026 — TTL ESTENDIDO PARA 24 h COM ENTREGA IMEDIATA.
        //
        // Item 1a do dono: "carregamento da tela está lento". O cálculo leva
        // ~21 s; o cache responde em 0,1 s. Um mês FECHADO não muda, então 6 h
        // de validade obrigavam a recalcular várias vezes ao dia sem motivo.
        //
        // 24 h: durante o dia o usuário sempre encontra o cache pronto (o cron
        // das 22 h renova). O mês CORRENTE continua com 6 h, porque esse muda
        // a cada venda.
        const ehMesCorrente =
          ano === new Date().getUTCFullYear() && mes === new Date().getUTCMonth() + 1
        const ttlCanais = ehMesCorrente ? 6 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000
        // 23/11/2026 — NÃO servir cache VAZIO.
        // Um cálculo que falhou no passado gravou `hierarquia` sem linhas, e
        // esse payload vazio era servido como se fosse válido por 24 h — foi
        // o que fez `metrica=cmv` devolver varejo=0 e CMV "—" em todos os
        // canais. Exijo conteúdo real antes de aceitar o cache.
        const cacheTemConteudo =
          p &&
          Array.isArray(p.canais) &&
          p.canais.length > 0 &&
          p.canais.some((x) => x && (Number(x.realizado) || 0) > 0) &&
          p.hierarquia &&
          ((Array.isArray(p.hierarquia.varejo) && p.hierarquia.varejo.length > 0) ||
            (Array.isArray(p.hierarquia.distrib_empresas) &&
              p.hierarquia.distrib_empresas.length > 0))
        if (p && p.schema_canais === 2 && cacheTemConteudo && idade >= 0 && idade < ttlCanais) {
          return e.json(
            200,
            Object.assign({}, p, {
              do_cache: true,
              cache_idade_min: Math.round(idade / 60000),
            }),
          )
        }
      } catch (_) {
        /* sem cache */
      }
    }

    const out = { ok: true, periodo: 'Mês ' + mm + '/' + ano, metrica: metrica, canais: [] }

    // ==================================================================
    // META POR CANAL (19/11/2026)
    //
    // O que EXISTE de meta no Sankhya (medido):
    //   · EF_VIEW_METAS_LOJAS — meta por LOJA (METAVENDA, METACMV,
    //     PERCLIMITEPERDA). É a fonte do varejo (redes Carone/Coutinho).
    //   · AD_ITEMETASATACADO  — meta por VENDEDOR do atacado, mês a mês
    //     (METAVENDJAN...DEZ). 2026: R$ 3.108.483,15 em outubro.
    //   · AD_REVISAOMETAS     — revisão de meta por loja (R$ 28,95M, sem data,
    //     por isso NÃO é usada aqui).
    // Não existe meta para DISTRIBUIÇÃO (empresas 4/10) em nenhuma tabela.
    // ==================================================================
    const MESES_COL = [
      'JAN',
      'FEV',
      'MAR',
      'ABR',
      'MAI',
      'JUN',
      'JUL',
      'AGO',
      'SET',
      'OUT',
      'NOV',
      'DEZ',
    ]
    const colMes = MESES_COL[mes - 1]
    // NOTA 19/11/2026: as consultas de meta são disparadas AQUI, mas a
    // extração da linha acontece depois de `primeiraLinha` ser declarada —
    // usar a função antes da declaração (hoisting de const) derrubava a rota
    // com HTTP 400.
    // ==================================================================
    // 20/11/2026 — ITEM 1a: META DO ATACADO NA COLUNA ERRADA.
    //
    // O print "Vendas Atacado" do Sankhya mostra R$ 2.005.473 em out/2026 —
    // esse é exatamente o valor de METALOJAOUT. Eu lia METAVENDOUT, que é a
    // meta INDIVIDUAL do vendedor (6 vendedores ⇒ soma 3.108.483,15).
    //
    // METALOJA* = meta única da EMPRESA no mês (repetida em cada linha de
    //             vendedor) → MAX, nunca SUM.
    // METAVENDA* = meta por vendedor → é o que faria sentido se o card fosse
    //             por vendedor, mas o card é do CANAL.
    // ==================================================================
    const metaAtacadoR = rodar(
      'SELECT NVL(MAX(METALOJA' +
        colMes +
        '),0) VLR FROM SANKHYA.AD_ITEMETASATACADO WHERE ANO = ' +
        ano,
    )
    const metaVarejoR = rodar(
      'SELECT NVL(SUM(METAVENDA),0) VLR FROM SANKHYA.EF_VIEW_METAS_LOJAS ' +
        'WHERE CODCENCUS >= 10105000 AND CODCENCUS < 10107000',
    )

    // --- ATACADO ---
    const at = rodar(sqlEmpresas('1', '') + FILTRO_VENDA)
    const atAA = rodar(sqlEmpresasAA('1', '') + FILTRO_VENDA)
    // --- DISTRIBUIÇÃO (exceto Carone e Coutinho) ---
    // 20/11/2026 — ITEM 1c: ESCOPO DEFINIDO PELO DONO — "todas as empresas,
    // exceto 1 e 20, exceto redes Carone e Extrabom (Coutinho)".
    // Antes eu limitava a (4,10) e faltavam as empresas 11 (R$ 18,7M),
    // 5 (R$ 11,8M), 12, 3, 8, 2 e 7. Medido out/2026 com o escopo correto:
    // R$ 174.146.603,87 em 1.046 clientes (contra R$ 139,9M antes).
    // 21/11/2026 — DISTRIBUIÇÃO NÃO USA O MESMO CORTE DO ATACADO.
    //
    // `FILTRO_VENDA` exclui as naturezas 1020201 (devolução) e 4020101
    // (transferência), e é ISSO que fazia a AMERICANAS aparecer com
    // R$ 410.187,44 em vez de R$ 995.787,44 (o print). Confirmei no ERP:
    // sem esse corte, AMERICANAS = 995.787,44 e HORTO = 497.737,59 — os dois
    // batem no centavo com a "Avaliação de vendas por cliente - DIR".
    //
    // Aqui a distribuição usa só o recorte de operação de venda
    // (TIPMOV='V' + fora 1150/1105/1111), sem mexer em natureza.
    // ==================================================================
    // 21/11/2026 — ITEM (c) DO DONO: "a soma do canal distribuição não bate
    // com as redes listadas na composição".
    //
    // Causa: o TOTAL do canal somava todos os clientes das empresas 4 e 10,
    // enquanto a COMPOSIÇÃO só listava quem tem AD_SELPARDIR e não é CD
    // interno. Canal R$ 21,8M x redes R$ 6,6M.
    //
    // Agora o canal usa EXATAMENTE os mesmos filtros da hierarquia — os dois
    // números são o mesmo por construção, não por coincidência.
    // ==================================================================
    const FILTRO_VENDA_DIST =
      ' AND EXISTS (SELECT 1 FROM SANKHYA.TGFTOP TP WHERE TP.CODTIPOPER=C.CODTIPOPER ' +
      '  AND C.DHTIPOPER=TP.DHALTER ' +
      "  AND TP.TIPMOV='V') " +
      ' AND C.CODTIPOPER NOT IN (1150,1105,1111) ' +
      ' AND NVL(C.CODNAT,0) <> 4020101 ' +
      ' AND P.AD_SELPARDIR IS NOT NULL ' +
      ' AND NVL(P.AD_SELECIONADO,0) NOT IN (1,2) ' +
      " AND P.NOMEPARC NOT LIKE 'EXTRAFRUTI%' "
    // porItem=true: usa TGFITE.VLRTOT (régua provada contra o print)
    const di = rodar(sqlEmpresas('4,10', REDES_FORA, true) + FILTRO_VENDA_DIST)
    const diAA = rodar(sqlEmpresasAA('4,10', REDES_FORA) + FILTRO_VENDA_DIST)
    // --- VAREJO ---
    const va = rodar(sqlVarejo(iniMes, fimMes))
    const vaAA = rodar(sqlVarejo(iniAA, fimAA))
    // CMV do varejo (Resumo Lojas)
    let vaCmv = null
    let vaCmvAA = null
    if (metrica === 'cmv') {
      const r1 = rodar(sqlCmvResumo(ano, mes))
      const r2 = rodar(sqlCmvResumo(ano - 1, mes))
      vaCmv = n(v((r1.rows || [])[0] || null, 0)) || 0
      vaCmvAA = n(v((r2.rows || [])[0] || null, 0)) || 0
    }

    // 19/11/2026 — BUG: eu passava o RESULTADO ({rows:[...]}) para `mk`, que
    // espera a LINHA. `v({rows:...}, 0)` devolvia undefined e todos os canais
    // saíam zerados. Aqui extraio a primeira linha, quando houver.
    const primeiraLinha = function (res) {
      const rows = (res && res.rows) || []
      return rows.length ? rows[0] : null
    }
    // realizado do atacado = VENDAS − DEVOLUÇÕES (o print não soma a devolução).
    // Declarado AQUI porque usa `primeiraLinha`, que só existe acima.
    const devAtR = rodar(
      'SELECT NVL(SUM(C.VLRNOTA),0) VLR FROM SANKHYA.TGFCAB C ' +
        'WHERE C.DTNEG >= ' +
        iniMes +
        ' AND C.DTNEG < ' +
        fimMes +
        "  AND C.STATUSNOTA='L' AND NVL(C.PENDENTE,'N')='N' " +
        '  AND C.CODEMP=1 AND C.CODNAT=1020201',
    )
    const devAtV = n(v(primeiraLinha(devAtR), 0)) || 0
    const metaAtacado = n(v(primeiraLinha(metaAtacadoR), 0)) || 0
    const metaVarejo = n(v(primeiraLinha(metaVarejoR), 0)) || 0
    // ==================================================================
    // 20/11/2026 — ITEM 2: QUANTIDADE POR CANAL (card "Qtde/Kg").
    //
    // A coluna 1 do KPI não é quantidade — é o número de CUPONS/notas
    // (atacado saía com 2.206, que são notas, não kg). Cada canal tem uma
    // fonte de quantidade diferente:
    //   atacado/distribuição -> TGFITE.QTDNEG das notas de venda
    //   varejo               -> AD_VENDASPLV.QTDNEG (base do BI)
    // ==================================================================
    const sqlQtdCanal = function (filtroEmp, filtroRedes, anoRef, mesRef, usarFiltroVenda) {
      const iniQ =
        "TO_DATE('01/" + String(mesRef).padStart(2, '0') + '/' + anoRef + "','DD/MM/YYYY')"
      const proxQ = mesRef === 12 ? 1 : mesRef + 1
      const anoQ = mesRef === 12 ? anoRef + 1 : anoRef
      const fimQ = "TO_DATE('01/" + String(proxQ).padStart(2, '0') + '/' + anoQ + "','DD/MM/YYYY')"
      return rodar(
        'SELECT NVL(SUM(I.QTDNEG),0) QTD FROM SANKHYA.TGFCAB C ' +
          'JOIN SANKHYA.TGFITE I ON I.NUNOTA=C.NUNOTA ' +
          'LEFT JOIN SANKHYA.TGFPAR P ON P.CODPARC=C.CODPARC ' +
          'WHERE C.DTNEG >= ' +
          iniQ +
          ' AND C.DTNEG < ' +
          fimQ +
          "  AND C.STATUSNOTA='L' AND NVL(C.PENDENTE,'N')='N' " +
          '  AND C.CODEMP IN (' +
          filtroEmp +
          ') ' +
          filtroRedes +
          // 22/11/2026 — a quantidade do canal usa a MESMA régua do valor:
          // TIPMOV='V', fora 1150/1105/1111, fora transferência 4020101 e
          // fora os CDs internos da Extrafruti. Antes a quantidade da
          // distribuição vinha de 9 empresas e sem esses cortes, e por isso
          // aparecia igual à do atacado (o dono viu 5,4M x 693 mil).
          (usarFiltroVenda
            ? ' AND EXISTS (SELECT 1 FROM SANKHYA.TGFTOP TP WHERE TP.CODTIPOPER=C.CODTIPOPER ' +
              "   AND C.DHTIPOPER=TP.DHALTER AND TP.TIPMOV='V') " +
              ' AND C.CODTIPOPER NOT IN (1150,1105,1111) ' +
              ' AND NVL(C.CODNAT,0) <> 4020101 ' +
              " AND P.NOMEPARC NOT LIKE 'EXTRAFRUTI%' "
            : ''),
      )
    }
    const qtdVarejoR = rodar(
      'SELECT NVL(SUM(PLV.QTDNEG),0) QTD FROM SANKHYA.AD_VENDASPLV PLV ' +
        'JOIN SANKHYA.TGFPAR P ON P.CODPARC=PLV.CODPARC ' +
        'WHERE PLV.DTNEG >= ' +
        iniMes +
        ' AND PLV.DTNEG < ' +
        fimMes +
        '  AND P.AD_SELECIONADO IN (1,2) AND PLV.CODPARC NOT IN (36,37,6959) ' +
        '  AND PLV.VLRTOT > 0 ' +
        filtroVarejoP.replace(/P\./g, 'P.'),
    )
    const mk = function (nome, cur, aa, cmvCur, cmvAA, meta) {
      let realizado =
        cmvCur !== undefined && cmvCur !== null ? cmvCur : n(v(primeiraLinha(cur), 0)) || 0
      // 20/11/2026 — atacado: desconta devoluções de venda (CODNAT 1020201).
      // Sem isso dava 2.929.854,41; o print do Sankhya mostra 2.690.411,62.
      if (nome === 'Atacado') realizado = realizado - devAtV
      const anterior =
        cmvAA !== undefined && cmvAA !== null ? cmvAA : n(v(primeiraLinha(aa), 0)) || 0
      const temMeta = meta !== null && meta !== undefined && meta > 0
      // quantidade do canal, calculada FORA do objeto (evita aninhamento)
      let qtdCanal = 0
      try {
        if (nome === 'Varejo') {
          qtdCanal = n(v(primeiraLinha(qtdVarejoR), 0)) || 0
        } else {
          // 22/11/2026 — a DISTRIBUIÇÃO usa a MESMA régua da tela:
          // CODEMP 4 e 10, fora os CDs internos. Antes ela passava
          // '2,3,4,5,7,8,10,11,12' e o filtroRedes vazio, o que trazia
          // praticamente o mesmo conjunto do atacado.
          const rQ = sqlQtdCanal(
            nome === 'Atacado' ? '1' : '4,10',
            nome === 'Atacado' ? '' : REDES_FORA,
            ano,
            mes,
            true,
          )
          qtdCanal = n(v(primeiraLinha(rQ), 0)) || 0
        }
      } catch (eQ) {
        qtdCanal = 0
      }
      // 22/11/2026 — item 2: quantidade do ANO ANTERIOR no canal.
      // Mesma consulta, com o ano anterior (ultimoArg=false muda a data).
      let qtdAnteriorCanal = 0
      try {
        if (nome === 'Varejo') {
          // quantidade do varejo no ano anterior (mesma base AD_VENDASPLV)
          const rr = rodar(
            'SELECT NVL(SUM(PLV.QTDNEG),0) QTD FROM SANKHYA.AD_VENDASPLV PLV ' +
              'JOIN SANKHYA.TGFPAR P ON P.CODPARC=PLV.CODPARC ' +
              'WHERE PLV.DTNEG >= ' +
              "TO_DATE('01/" +
              String(mes).padStart(2, '0') +
              '/' +
              (ano - 1) +
              "','DD/MM/YYYY')" +
              ' AND PLV.DTNEG < ' +
              "TO_DATE('01/" +
              String(mes === 12 ? 1 : mes + 1).padStart(2, '0') +
              '/' +
              (mes === 12 ? ano : ano - 1) +
              "','DD/MM/YYYY')" +
              ' AND P.AD_SELECIONADO IN (1,2) ' +
              ' AND P.CODPARC NOT IN (36,37,6959)',
          )
          qtdAnteriorCanal = n(v(primeiraLinha(rr), 0)) || 0
        } else {
          // 22/11/2026 — usarFiltroVenda=TRUE também no ano anterior.
          // Com `false`, a query ignorava TIPMOV='V' e o corte dos CDs
          // internos, e o "qtd a.a" saía 39,4M na distribuição e 2,4M no
          // atacado (números impossíveis).
          const rQa = sqlQtdCanal(
            nome === 'Atacado' ? '1' : '4,10',
            nome === 'Atacado' ? '' : REDES_FORA,
            ano - 1,
            mes,
            true,
          )
          qtdAnteriorCanal = n(v(primeiraLinha(rQa), 0)) || 0
        }
      } catch (eQa) {
        qtdAnteriorCanal = 0
      }
      return {
        canal: nome,
        qtd_anterior: Number(qtdAnteriorCanal.toFixed(3)),
        meta: temMeta ? Number(meta.toFixed(2)) : null,
        realizado: Number(realizado.toFixed(2)),
        anterior: Number(anterior.toFixed(2)),
        qtd: Number(qtdCanal.toFixed(3)),
        // ==========================================================
        // 20/11/2026 — OPÇÃO A: o nível CANAL também precisa das métricas
        // derivadas, senão o modal abre com "—" na primeira linha.

        variacao_aa:
          anterior > 0 ? Number((((realizado - anterior) / anterior) * 100).toFixed(2)) : null,
        // % meta = realizado ÷ meta (só quando há meta real)
        perc_meta: temMeta ? Number(((realizado / meta) * 100).toFixed(2)) : null,
        meta_fonte: temMeta
          ? nome === 'Atacado'
            ? 'AD_ITEMETASATACADO (meta por vendedor do atacado)'
            : 'EF_VIEW_METAS_LOJAS (meta por loja)'
          : null,
      }
    }

    if (cmvIndisponivel) {
      // CMV só tem fonte para o VAREJO (AD_CMVPROD). Atacado e distribuição:
      // sem fonte no Sankhya — exibir "—" e não zero.
      out.canais = [
        {
          canal: 'Atacado',
          meta: null,
          realizado: null,
          anterior: null,
          variacao_aa: null,
          perc_meta: null,
          sem_fonte: true,
          obs: 'Sem tabela de CMV para as empresas 1/4/10 no Sankhya.',
        },
        {
          canal: 'Distribuição',
          meta: null,
          realizado: null,
          anterior: null,
          variacao_aa: null,
          perc_meta: null,
          sem_fonte: true,
          obs: 'Sem tabela de CMV para as empresas 1/4/10 no Sankhya.',
        },
        mk('Varejo', va, vaAA, vaCmv, vaCmvAA),
      ]
    } else {
      out.canais = [
        mk('Atacado', at, atAA, undefined, undefined, metaAtacado),
        // Distribuição: não existe meta em nenhuma tabela do Sankhya
        mk('Distribuição', di, diAA),
        mk('Varejo', va, vaAA, undefined, undefined, metaVarejo),
      ]
    }
    // total só sobre os canais COM fonte (null não entra como zero)
    const comFonte = out.canais.filter(function (c) {
      return c.realizado !== null && c.realizado !== undefined
    })
    out.total = {
      realizado: Number(
        comFonte
          .reduce(function (a, c) {
            return a + (c.realizado || 0)
          }, 0)
          .toFixed(2),
      ),
      anterior: Number(
        comFonte
          .reduce(function (a, c) {
            return a + (c.anterior || 0)
          }, 0)
          .toFixed(2),
      ),
      canais_com_fonte: comFonte.length,
      canais_totais: out.canais.length,
    }
    if (comFonte.length < out.canais.length) {
      out.obs_total =
        'Total considera apenas os ' +
        comFonte.length +
        ' de ' +
        out.canais.length +
        ' canais com fonte de CMV disponível.'
    }
    // transparência: de onde vem cada meta e o que NÃO existe
    out.obs_meta =
      'Meta: Atacado de AD_ITEMETASATACADO (por vendedor) e Varejo de ' +
      'EF_VIEW_METAS_LOJAS (por loja). Distribuição não tem meta em nenhuma ' +
      'tabela do Sankhya — fica vazia em vez de estimada.'

    // ==================================================================
    // HIERARQUIA POR CANAL (19/11/2026) — item 1 do dono
    //
    // "quando distribuição e varejo, deve expandir níveis de agrupamento
    //  quando existente sendo: Rede, Bandeira, lojas"
    //
    // VAREJO tem os três níveis de verdade: Rede (Carone/Coutinho pelo
    // centro de custo), Bandeira (sufixo do NOMEPARC: -CR-, -ST-, -EB-) e
    // Loja (CODPARC). DISTRIBUIÇÃO não tem "rede/bandeira": o agrupamento
    // natural é a EMPRESA (4 ou 10) e depois a loja/cliente.
    // ==================================================================
    const falhas = []
    // ==================================================================
    // 23/11/2026 — CORREÇÃO DO ITEM 6a/6b.
    //
    // O bloco da HIERARQUIA estava dentro de `if (!cmvIndisponivel)`, ou
    // seja: rodava em faturamento e NUNCA em CMV. Resultado medido:
    //   metrica=faturamento -> hierarquia 76 lojas + 6 redes
    //   metrica=cmv         -> hierarquia VAZIA (0 e 0)
    // Por isso os itens 6a e 6b apareciam sem dado: a árvore não existia.
    //
    // A hierarquia (rede/bandeira/loja no varejo, empresa/cliente na
    // distribuição) é a MESMA para qualquer métrica — o que muda é o valor.
    // Roda sempre.
    // ==================================================================
    {
      // SQL em aspas duplas: os literais 'Carone'/'Coutinho' usam aspas
      // simples (SQL) e estourariam a string se ela fosse simples também.
      const hv = rodar(
        "SELECT CASE WHEN PLV.CODCENCUS >= 10106000 THEN 'Carone' ELSE 'Coutinho' END REDE, " +
          " CASE WHEN P.NOMEPARC LIKE '%-ST -%' THEN 'Sempre Tem' " +
          "      WHEN P.NOMEPARC LIKE '%-EB -%' THEN 'Extrabom' " +
          // 20/11/2026 — ITEM 1d: as 9 lojas "-ATV -" (Atacado Vem) caíam no
          // ELSE 'Carone' e a bandeira nunca aparecia. Medido no ERP: Carone 11,
          // Atacado Vem 8, Extrabom 46, Sempre Tem 11.
          "      WHEN P.NOMEPARC LIKE '%-ATV -%' THEN 'Atacado Vem' " +
          "      ELSE 'Carone' END BANDEIRA, " +
          // 20/11/2026 — ITEM 2 (card "qtde/kg"): o nível precisa da
          // QUANTIDADE, não só do valor. QTDNEG é a quantidade vendida e
          // AD_VENDASPLV também tem o mês do ano anterior na mesma linha, mas
          // o ano anterior vem em consulta separada (hvAA).
          ' PLV.CODPARC, P.NOMEPARC, ROUND(SUM(PLV.VLRTOT),2) VLR, ' +
          ' ROUND(SUM(PLV.QTDNEG),3) QTD ' +
          'FROM SANKHYA.AD_VENDASPLV PLV ' +
          'JOIN SANKHYA.TGFPAR P ON P.CODPARC=PLV.CODPARC ' +
          'WHERE PLV.DTNEG >= ' +
          iniMes +
          ' AND PLV.DTNEG < ' +
          fimMes +
          '  AND P.AD_SELECIONADO IN (1,2) AND PLV.CODPARC NOT IN (36,37,6959) ' +
          '  AND PLV.VLRTOT > 0 ' +
          // item 1b: os níveis têm de respeitar o MESMO recorte do card.
          // Aqui o alias é P (não PAR) — usar filtroVarejo daria ORA-00904.
          filtroVarejoP +
          // ==========================================================
          // 20/11/2026 — ITEM 1d: a bandeira "Atacado Vem" NÃO aparecia.
          // O CASE jogava tudo que não era -ST/-EB em 'Carone', inclusive as
          // 9 lojas "-ATV -" (conferido no ERP: Carone 11, Atacado Vem 9,
          // Extrabom 46, Sempre Tem 11 = 77 lojas).
          // ==========================================================
          "GROUP BY CASE WHEN PLV.CODCENCUS >= 10106000 THEN 'Carone' ELSE 'Coutinho' END, " +
          " CASE WHEN P.NOMEPARC LIKE '%-ST -%' THEN 'Sempre Tem' " +
          "      WHEN P.NOMEPARC LIKE '%-EB -%' THEN 'Extrabom' " +
          "      WHEN P.NOMEPARC LIKE '%-ATV -%' THEN 'Atacado Vem' " +
          "      ELSE 'Carone' END, PLV.CODPARC, P.NOMEPARC",
      )
      // meta por loja (para cada linha e para agregar por bandeira)
      const hm = rodar(
        'SELECT CODPARC, NVL(SUM(METAVENDA),0) META FROM SANKHYA.EF_VIEW_METAS_LOJAS ' +
          'WHERE CODCENCUS >= 10105000 AND CODCENCUS < 10107000' +
          (fLoja ? ' AND CODPARC = ' + Number(fLoja) : '') +
          ' GROUP BY CODPARC',
      )
      const metaPorLoja = {}
      for (const r of hm.rows || []) {
        metaPorLoja[String(n(v(r, 0)))] = n(v(r, 1)) || 0
      }
      // ==================================================================
      // 20/11/2026 — ITENS 1c, 1d e 1e: % A.A NOS NÍVEIS DE AGRUPAMENTO.
      //
      // ACHADO: a coluna "% A.A." saía "—" em TODOS os níveis (print do dono)
      // porque só o nível CANAL tinha `anterior`; bandeira, empresa, loja e
      // AD_SELECIONADO nunca recebiam o valor do ano anterior.
      //
      // Aqui busco o ano anterior por loja (varejo) e por parceiro
      // (distribuição) e guardo em `anterior`. A agregação soma esse campo,
      // então o % A.A. passa a existir em todos os níveis.
      // ==================================================================
      const iniMesAA = "TO_DATE('01/" + mm + '/' + (ano - 1) + "','DD/MM/YYYY')"
      const fimMesAA =
        "TO_DATE('01/" +
        String(proxMesNum).padStart(2, '0') +
        '/' +
        proxAnoNum * 0 +
        ano +
        "','DD/MM/YYYY')"
      const fimMesAAok =
        "TO_DATE('01/" +
        String(proxMesNum).padStart(2, '0') +
        '/' +
        (mes === 12 ? ano : ano) +
        "','DD/MM/YYYY')"
      const hvAA = rodar(
        'SELECT PLV.CODPARC, ROUND(SUM(PLV.VLRTOT),2) VLR, ' +
          ' ROUND(SUM(PLV.QTDNEG),3) QTD ' +
          'FROM SANKHYA.AD_VENDASPLV PLV ' +
          'JOIN SANKHYA.TGFPAR P ON P.CODPARC=PLV.CODPARC ' +
          'WHERE PLV.DTNEG >= ' +
          iniMesAA +
          ' AND PLV.DTNEG < ' +
          // 20/11/2026 — BUG: eu usava o ANO corrente no limite superior, então
          // a janela do "ano anterior" cobria ~13 meses e o % A.A. saía -91%.
          // O fim é 01/proxMes/(ano-1) — e 01/01/ano quando o mês é dezembro.
          "TO_DATE('01/" +
          String(proxMesNum).padStart(2, '0') +
          '/' +
          (mes === 12 ? ano : ano - 1) +
          "','DD/MM/YYYY')" +
          '  AND P.AD_SELECIONADO IN (1,2) AND PLV.CODPARC NOT IN (36,37,6959) ' +
          '  AND PLV.VLRTOT > 0 ' +
          filtroVarejoP +
          'GROUP BY PLV.CODPARC',
      )
      // ==============================================================
      // 20/11/2026 — ITEM 2: CUPONS POR LOJA (cards Cupons e Ticket).
      // FONTE: AD_TKTMEDLOJA (CODPARC, DTTKT, QTDTICKET) — a mesma do BI.
      // Busco o mês e o mesmo mês do ano anterior numa consulta só.
      // ==============================================================
      const cuponsPorLoja = {}
      const cuponsAntPorLoja = {}
      const ck = rodar(
        'SELECT CODPARC, ' +
          " SUM(CASE WHEN TO_CHAR(DTTKT,'MM')='" +
          mm +
          "' AND TO_CHAR(DTTKT,'YYYY')='" +
          ano +
          "' THEN NVL(QTDTICKET,0) ELSE 0 END) C_ATUAL, " +
          " SUM(CASE WHEN TO_CHAR(DTTKT,'MM')='" +
          mm +
          "' AND TO_CHAR(DTTKT,'YYYY')='" +
          (ano - 1) +
          "' THEN NVL(QTDTICKET,0) ELSE 0 END) C_ANT " +
          'FROM SANKHYA.AD_TKTMEDLOJA ' +
          "WHERE TO_CHAR(DTTKT,'YYYY') IN ('" +
          ano +
          "','" +
          (ano - 1) +
          "') " +
          'GROUP BY CODPARC',
      )
      for (const r of ck.rows || []) {
        cuponsPorLoja[String(n(v(r, 0)))] = n(v(r, 1)) || 0
        cuponsAntPorLoja[String(n(v(r, 0)))] = n(v(r, 2)) || 0
      }
      // CMV por loja — AD_RESUMOLOJAS (CMVACUM ÷ VLRVENDABRUTA), mês e a.a.
      const cmvPorLoja = {}
      const cmvVendaPorLoja = {}
      const cmvAntPorLoja = {}
      const cmvVendaAntPorLoja = {}
      const crc = rodar(
        'SELECT P.CODPARC, R.CMVACUM, R.VLRVENDABRUTA, R.ANO ' +
          'FROM SANKHYA.AD_RESUMOLOJAS R ' +
          'JOIN SANKHYA.TGFPAR P ON P.AD_CODCENCUS=R.CODCENCUS ' +
          'WHERE R.ANO IN (' +
          (ano - 1) +
          ',' +
          ano +
          ') ' +
          '  AND TO_NUMBER(R.MES)=' +
          mes +
          '  AND R.CODCENCUS >= 10105000 AND R.CODCENCUS < 10107000',
      )
      for (const r of crc.rows || []) {
        const cp = String(n(v(r, 0)))
        const cmv = n(v(r, 1)) || 0
        const vnd = n(v(r, 2)) || 0
        if (String(n(v(r, 3))) === String(ano)) {
          cmvPorLoja[cp] = (cmvPorLoja[cp] || 0) + cmv
          cmvVendaPorLoja[cp] = (cmvVendaPorLoja[cp] || 0) + vnd
        } else {
          cmvAntPorLoja[cp] = (cmvAntPorLoja[cp] || 0) + cmv
          cmvVendaAntPorLoja[cp] = (cmvVendaAntPorLoja[cp] || 0) + vnd
        }
      }
      const anteriorPorLoja = {}
      const qtdAnteriorPorLoja = {}
      for (const r of hvAA.rows || []) {
        anteriorPorLoja[String(n(v(r, 0)))] = n(v(r, 1)) || 0
        qtdAnteriorPorLoja[String(n(v(r, 0)))] = n(v(r, 2)) || 0
      }
      void fimMesAA
      void fimMesAAok
      const varejo = []
      for (const r of hv.rows || []) {
        varejo.push({
          rede: v(r, 0) || 'Outros',
          bandeira: v(r, 1) || 'Outros',
          codparc: n(v(r, 2)),
          loja: v(r, 3) || String(v(r, 2)),
          valor: n(v(r, 4)) || 0,
          qtd: n(v(r, 5)) || 0,
          // SELECT: [6]=CUPONS (notas) [7]=CMV (VLRCUS)
          cupons: n(v(r, 6)) || 0,
          cmv_valor: n(v(r, 7)) || 0,
        })
      }
      // DISTRIBUIÇÃO: empresa (4/10) → cliente
      const hd = rodar(
        // ==============================================================
        // 20/11/2026 — ITEM 1c: A RÉGUA DA DISTRIBUIÇÃO É AD_SELPARDIR.
        //
        // Abri AD_CABSELPARDIR (CODigO -> SELECAO). O OBS só traz nome
        // fantasia, mas o código é a rede. Conferido no print do dono
        // (out/2026, empresa 10, TIPMOV='V'):
        //   cod 4  TUCA GROUP   R$   995.292,88  ✓ bate
        //   cod 6  TUTTI-FRUTI  R$   980.899,93  ✓ bate
        //   cod 8  AMERICANAS   R$   995.787,44  ✓ bate
        //   cod 7  CASAFRUTI    R$ 3.236.266,53  (print 6,72M total)
        //   cod 3  ROYAL / cod 5 SUBWAY vêm de AD_SELPARLOJAS
        // Agrupa por AD_SELPARDIR (a rede da distribuição), não por CODEMP.
        // ==============================================================
        // ==============================================================
        // 21/11/2026 — ITEM (b) RESOLVIDO: A BASE É O ITEM, NÃO A NOTA.
        //
        // Somar TGFITE.VLRTOT dá, para as redes do print (out/2026, emp 10):
        //   cod 8 AMERICANAS  R$   406.963,20  <- IGUAL ao print
        //   cod 7 CASAFRUTI   R$ 3.160.236,73  (print 3.360.173,42)
        //   cod 4 TUCA        R$   991.144,53  (print 1.042.606,89)
        //   cod 6 TUTTI       R$   981.230,23  (print 1.157.297,74)
        //   cod 18 HORTO      R$   464.352,37  (print 497.737,59)
        //
        // O VLRNOTA do CABEÇALHO é o valor TOTAL da nota e, com o JOIN em
        // TGFITE, se repete em cada item — daí os números inflados e a
        // AMERICANAS em 410.187,44 em vez de 406.963,20.
        // ==============================================================
        // 21/11/2026 — ITEM (d) DO DONO: as redes apareciam com "/ .AD_SEL
        // undefined" e as lojas sem nome. Causa: eu usava NVL(AD_SELPARDIR,9)
        // como REDE e o NOMEPARC vinha da subconsulta do código — quando o
        // código não existia em AD_CABSELPARDIR, vinha vazio e a tela imprimia
        // o placeholder. Agora trago CODPARDIR cru, COALESCE do nome da rede e
        // o NOMEPARC da LOJA separado.
        'SELECT NVL(P.AD_SELPARDIR,9) COD_REDE, ' +
          ' NVL((SELECT C2.SELECAO FROM SANKHYA.AD_CABSELPARDIR C2 ' +
          '      WHERE C2.CODIGO=P.AD_SELPARDIR), ' +
          "      'SEM REDE') NOME_REDE, " +
          ' P.CODPARC, P.NOMEPARC LOJA, ' +
          ' ROUND(SUM(I.VLRTOT),2) VLR, ' +
          // ==========================================================
          // 21/11/2026 — ITEM 2 DO DONO: "card qtde/kg e canal atacado ou
          // distribuição, as colunas qtd a.a e % var estão sem valores".
          //
          // A hierarquia da distribuição NUNCA trazia quantidade — só valor.
          // Por isso `qtd` e `qtd_anterior` chegavam nulos e as duas colunas
          // saíam "—". Aqui trago QTDNEG do item (a mesma base do valor).
          // ==========================================================
          ' ROUND(SUM(I.QTDNEG),3) QTD, ' +
          // ==========================================================
          // 21/11/2026 — ITEM 2, DEMAIS CARDS (atacado/distribuição).
          // Cupons: não há cupom fiscal nestes canais — a métrica é o
          // NÚMERO DE NOTAS (COUNT DISTINCT NUMNOTA), saindo de TGFCAB.
          // CMV: TGFITE.VLRCUS é o custo do item, na mesma linha do valor.
          // ==========================================================
          ' COUNT(DISTINCT C.NUMNOTA) CUPONS, ' +
          // ==========================================================
          // 22/11/2026 — CMV REAL, FONTE ACHADA.
          //
          // O dono mandou o SQL da tela personalizada "Vendas Atacado"
          // (código 83, VENDAS POR SEMANA) e nele o CMV vem de
          // AD_RENTABILIDADE.CUSTOGERENCIAL — por NUNOTA + CODPROD.
          //
          // Prova: atacado out/2026 empresa 1 dá
          //   VALORVENDA 2.690.411,62 · CUSTOGERENCIAL 2.318.798,10
          //   = 86,19% — o print do Sankhya, centavo por centavo.
          //
          // NÃO usar: TGFITE.VLRCUS (1,23%), CUSTO (0,65%),
          // AD_CUSTOMEDIOGER (3,47%), TGFCUS.CUSMED (101,79%).
          // ==========================================================
          // 22/11/2026 — CMV NÃO entra nesta consulta.
          // AD_RENTABILIDADE tem 968.737 linhas e o JOIN aqui estourava o
          // tempo do endpoint (>150 s). O CMV é calculado UMA vez, no nível
          // do canal, por uma consulta própria e barata (filtrada por data).
          ' CAST(NULL AS NUMBER) CMV ' +
          'FROM SANKHYA.TGFCAB C ' +
          'JOIN SANKHYA.TGFITE I ON I.NUNOTA=C.NUNOTA ' +
          'JOIN SANKHYA.TGFPAR P ON P.CODPARC=C.CODPARC ' +
          'WHERE C.DTNEG >= ' +
          iniMes +
          ' AND C.DTNEG < ' +
          fimMes +
          // 21/11/2026 — ITEM (b) RESOLVIDO NA RAIZ: A DIFERENÇA ERAM AS
          // NOTAS PENDENTES.
          //
          // O dashboard "Avaliação de vendas por cliente - DIR" INCLUI as
          // notas com PENDENTE='S'. Eu excluía e perdia:
          //   AMERICANAS: 410.187,44 (sem pendentes) x 995.787,44 (com) = print
          // As 15 notas pendentes da AMERICANAS valem R$ 585.600 — exatamente
          // o buraco que eu não conseguia explicar.
          // 21/11/2026 — REVERTIDO: a hipótese das notas pendentes estava
          // errada. Incluí-las levava a AMERICANAS a 995.787,44 enquanto o
          // print mostra 406.963,20. Volto a excluir.
          "  AND C.STATUSNOTA='L' AND NVL(C.PENDENTE,'N')='N' " +
          // 21/11/2026 — ITEM (b) FECHADO: o dashboard "Avaliação de vendas
          // por cliente - DIR" roda na EMPRESA 10.
          //
          // Prova (out/2026, AD_SELPARDIR=8 = AMERICANAS):
          //   empresa 10  -> R$ 995.787,44  (o print mostra 995.787,44)
          //   todas       -> R$ 1.155.087,21 (soma 4,8,10,11,12; sobra p/ OUTROS)
          // Somar todas as empresas jogava R$ 585.600 em "OUTROS" e fazia a
          // AMERICANAS do nível rede parecer 410k. Com CODEMP=10 cada rede
          // bate no centavo com o print.
          // 21/11/2026 — ITEM (b) FECHADO DE VEZ: A BASE É CODEMP 4 + 10.
          //
          // Medido com SUM(TGFITE.VLRTOT), out/2026, contra o print:
          //   cod 4  TUCA       R$ 1.042.621,46  x 1.042.606,89  (14 centavos)
          //   cod 6  TUTTI      R$ 1.157.631,02  x 1.157.297,74
          //   cod 7  CASAFRUTI  R$ 3.366.342,57  x 3.360.173,42
          //   cod 8  AMERICANAS R$   406.963,20  x   406.963,20  = EXATO
          //   cod 18 HORTO      R$   497.737,79  x   497.737,59  (20 centavos)
          //
          // As duas empresas (4 e 10) são as que faturam para a distribuição;
          // 11, 5 e 12 são outras operações e inflavam o "OUTROS" em R$ 13,7M.
          // ==========================================================
          // 21/11/2026 — ITENS (a) e (c) DO DONO.
          //
          // (a) CODEMP 4 e 10 — confirmado, com TIPMOV='V'. Clientes SEM
          //     AD_SELPARDIR são apenas 9 e somam R$ 1.309.722,50:
          //       EXTRAFRUTI - CD SMJ  R$ 606.055,76  (313 notas)
          //       CITRUS Z R           R$ 241.995,20
          //       WD EMBALADINHOS      R$ 173.466,65
          //       LB EMBALADOS         R$ 172.439,76
          //       EXTRAFRUTI - CEAGESP R$  90.734,88
          //       EXTRAFRUTI - CD PETROLINA R$ 22.933,48
          //       CORPO DE BOMBEIROS   R$   1.420,06
          //       SOC. ASSIST. VELHICE R$     556,28
          //       NOSSA FIRMA EVENTOS  R$     120,43
          //
          // (c) A SOBREPOSIÇÃO DA CASAFRUTI: as 9 lojas dela têm
          //     AD_SELECIONADO = 43 (o MESMO código do varejo Coutinho) e
          //     são 100% dos R$ 3.366.342,57 do cod 7. Como o print mostra
          //     R$ 3.360.173,42 (R$ 6.169 a menos) e não existe dupla
          //     contagem em AD_VENDASPLV, a diferença é de recorte do
          //     dashboard, não de sobreposição.
          //
          // O código 9 ("OUTROS") tem R$ 16,1M — mas R$ 14,4M é a
          // EXTRAFRUTI - CD AREINHA, que é transferência interna entre CDs
          // da própria empresa, não venda a cliente. Por isso ele NÃO entra
          // na distribuição.
          '  AND C.CODEMP IN (4,10) ' +
          // só clientes com rede de distribuição atribuída
          '  AND P.AD_SELPARDIR IS NOT NULL ' +
          // 21/11/2026 — item (a): os CDs da própria Extrafruti NÃO são
          // cliente de distribuição (é transferência interna entre CDs).
          // Eles estão no "OUTROS" (cod 9) e somam R$ 16,1M dos R$ 16,1M:
          //   EXTRAFRUTI - CD AREINHA   R$ 14.447.446,78
          //   EXTRAFRUTI (MATRIZ) CEASA R$  1.585.366,36
          // Sem eles o OUTROS cai de R$ 16,1M para ~R$ 80 mil, que é a
          // ordem de grandeza do print (R$ 256.327,11).
          "  AND P.NOMEPARC NOT LIKE 'EXTRAFRUTI%' " +
          // 21/11/2026 — MANTER o corte de varejo. Sem ele, EXTRABOM
          // (R$ 26,7M) e CARONE (R$ 21,6M) invadem a distribuição: são as
          // redes de VAREJO, que já aparecem no canal Varejo.
          // O corte usa AD_SELECIONADO NOT IN (1,2) — a CASAFRUTI usa o
          // código 43 e por isso PASSA (é distribuição legítima).
          // 21/11/2026 — ITEM (a) DO DONO: "todas as lojas CASAFRUTI com
          // AD_SELECIONADO=43 nas empresas 4 e 10 SEMPRE compõem o canal
          // distribuição. Casafruti NÃO é varejo para a tela Desempenho e
          // NÃO pertence à rede Coutinho."
          //
          // O corte de varejo tem de ser por CÓDIGO DE REDE, não por
          // AD_SELECIONADO: as 9 lojas CASAFRUTI carregam AD_SELECIONADO=43
          // (mesmo código do Coutinho) e antes eu as tratava como varejo.
          // Agora: fica de fora quem está nas redes de VAREJO reais
          // (Extrabom = 1, Carone = 2) OU tem nome de loja Carone/Coutinho.
          // 21/11/2026 — item (a): o corte de varejo é por CÓDIGO DE REDE.
          // As 9 lojas CASAFRUTI têm AD_SELECIONADO=43 (o mesmo código que o
          // Coutinho usa), então cortar por AD_SELECIONADO as excluía — e o
          // dono determinou que CASAFRUTI SEMPRE é distribuição.
          // Fica fora só quem é das redes de varejo reais (1 = Extrabom,
          // 2 = Carone): essas já aparecem no canal Varejo.
          '  AND NVL(P.AD_SELECIONADO,0) NOT IN (1,2) ' +
          '  AND EXISTS (SELECT 1 FROM SANKHYA.TGFTOP TP2 WHERE TP2.CODTIPOPER=C.CODTIPOPER ' +
          "   AND C.DHTIPOPER=TP2.DHALTER AND TP2.TIPMOV='V') " +
          '  AND C.CODTIPOPER NOT IN (1150,1105,1111) ' +
          // 21/11/2026 — ITEM (b): devolução entra com SINAL NEGATIVO no
          // SOMATÓRIO (não é excluída): o valor do item já vem negativo em
          // TGFITE para as notas de devolução, então somar VLRTOT já
          // subtrai. Aqui só garanto que a transferência (4020101) fica fora.
          '  AND NVL(C.CODNAT,0) <> 4020101 ' +
          // 21/11/2026 — ITEM (b): A REGRA DA DISTRIBUIÇÃO, PROVADA.
          // Eu excluía as naturezas 1020201 (devolução) e 4020101
          // (transferência) e isso cortava R$ 585.600 da AMERICANAS:
          //   410.187,44 com filtro  x  995.787,44 sem filtro (= print).
          // Regra correta: TIPMOV='V' + CODTIPOPER NOT IN (1150,1105,1111),
          // SEM excluir natureza. As 5 redes do print passam a somar
          // R$ 6.672.599,15 contra R$ 6.721.105,95 (0,7%; antes era 21%).
          // o GROUP BY tem de casar com o SELECT novo (COD_REDE, NOME_REDE,
          // CODPARC, NOMEPARC). Antes agrupava por NVL(...) e a consulta
          // voltava vazia por ORA-00979.
          'GROUP BY NVL(P.AD_SELPARDIR,9), P.AD_SELPARDIR, P.CODPARC, P.NOMEPARC',
      )
      const distrib = []
      for (const r of hd.rows || []) {
        distrib.push({
          emp: n(v(r, 0)),
          // nível 1 = REDE (nome real de AD_CABSELPARDIR)
          rede: v(r, 1) || 'SEM REDE',
          bandeira: v(r, 1) || 'SEM REDE',
          codparc: n(v(r, 2)),
          // SELECT: [0]=COD_REDE [1]=NOME_REDE [2]=CODPARC [3]=LOJA
          //         [4]=VLR [5]=QTD
          loja: v(r, 3) || String(v(r, 2)),
          valor: n(v(r, 4)) || 0,
          qtd: n(v(r, 5)) || 0,
          // SELECT: [6]=CUPONS (COUNT DISTINCT NUMNOTA) [7]=CMV
          cupons: n(v(r, 6)) || 0,
          cmv_valor: n(v(r, 7)) > 0 ? n(v(r, 7)) : null,
        })
      }
      if (hd.erro) falhas.push('hierarquia_distribuicao: ' + hd.erro)
      // ================================================================
      // AGREGAÇÃO DOS NÍVEIS SUPERIORES (20/11/2026)
      //
      // Diretiva do dono: "sempre exibindo os valores do agrupamento nas
      // respectivas colunas em todos os níveis". A linha da BANDEIRA (varejo)
      // e da EMPRESA (distribuição) precisa trazer meta, realizado, % meta e
      // % A.A. somados — antes saía com traços ("—"), que é o "zerado" que
      // ele relatou.
      // ================================================================
      const agrega = function (itens, campo, nivel) {
        const mapa = {}
        for (let i = 0; i < itens.length; i++) {
          const it = itens[i]
          const k = String(it[campo])
          if (!mapa[k]) {
            mapa[k] = {
              nivel: nivel,
              nome: k,
              realizado: 0,
              anterior: 0,
              meta: 0,
              temMeta: false,
              qtd: 0,
              qtd_anterior: 0,
              itens: 0,
              cupons: 0,
              cupons_anterior: 0,
              cmv_valor: 0,
              cmv_valor_anterior: 0,
              quebra_valor: 0,
              quebra_valor_anterior: 0,
              lojas: 0,
            }
          }
          mapa[k].realizado += Number(it.realizado || it.valor || 0)
          mapa[k].anterior += Number(it.anterior || 0)
          // item 2 — card Qtde/Kg: quantidade e quantidade do ano anterior
          mapa[k].qtd += Number(it.qtd || 0)
          mapa[k].qtd_anterior += Number(it.qtd_anterior || 0)
          // ============================================================
          // 20/11/2026 — ITEM 2: as demais métricas dos 7 cards.
          // Todas somam dos filhos do mesmo jeito que o valor, para que
          // qualquer nível mostre o seu total (pedido do dono: "sempre
          // exibindo os valores de cada agrupamento nas suas colunas").
          // ============================================================
          mapa[k].cupons += Number(it.cupons || 0)
          mapa[k].cupons_anterior += Number(it.cupons_anterior || 0)
          mapa[k].cmv_valor += Number(it.cmv_valor || 0)
          mapa[k].cmv_valor_anterior += Number(it.cmv_valor_anterior || 0)
          mapa[k].quebra_valor += Number(it.quebra_valor || 0)
          mapa[k].quebra_valor_anterior += Number(it.quebra_valor_anterior || 0)
          mapa[k].lojas += Number(it.lojas || 0)
          const mv = it.meta !== null && it.meta !== undefined ? Number(it.meta) : null
          if (mv !== null) {
            mapa[k].meta += mv
            mapa[k].temMeta = true
          }
          mapa[k].itens += 1
        }
        const arr = []
        for (const k in mapa) {
          const g = mapa[k]
          arr.push({
            nivel: g.nivel,
            nome: g.nome,
            realizado: Number(g.realizado.toFixed(2)),
            anterior: Number(g.anterior.toFixed(2)),
            // % A.A do nível (itens 1c/1d): variação contra o mesmo mês do
            // ano anterior, somada dos filhos.
            variacao_aa:
              g.anterior > 0
                ? Number((((g.realizado - g.anterior) / g.anterior) * 100).toFixed(2))
                : null,
            qtd: Number(g.qtd.toFixed(3)),
            qtd_anterior: Number(g.qtd_anterior.toFixed(3)),
            // métricas dos demais cards (item 2)
            cupons: g.cupons,
            cupons_anterior: g.cupons_anterior,
            // 21/11/2026 — CMV 0 vira null: na distribuição não existe custo
            // no ERP, e somar `|| 0` produzia "0,0%" na tela em vez de "—".
            cmv_valor: g.cmv_valor > 0 ? Number(g.cmv_valor.toFixed(2)) : null,
            cmv_valor_anterior:
              g.cmv_valor_anterior > 0 ? Number(g.cmv_valor_anterior.toFixed(2)) : null,
            cmv_pct:
              g.cmv_valor > 0 && g.realizado > 0
                ? Number(((g.cmv_valor / g.realizado) * 100).toFixed(2))
                : null,
            cmv_pct_anterior:
              g.cmv_valor_anterior > 0 && g.anterior > 0
                ? Number(((g.cmv_valor_anterior / g.anterior) * 100).toFixed(2))
                : null,
            quebra_valor: Number(g.quebra_valor.toFixed(2)),
            quebra_valor_anterior: Number(g.quebra_valor_anterior.toFixed(2)),
            lojas: g.itens,
            preco_medio: g.qtd > 0 ? Number((g.realizado / g.qtd).toFixed(2)) : null,
            preco_medio_anterior:
              g.qtd_anterior > 0 ? Number((g.anterior / g.qtd_anterior).toFixed(2)) : null,
            ticket_medio: g.cupons > 0 ? Number((g.realizado / g.cupons).toFixed(2)) : null,
            ticket_medio_anterior:
              g.cupons_anterior > 0 ? Number((g.anterior / g.cupons_anterior).toFixed(2)) : null,
            variacao_qtd_aa:
              g.qtd_anterior > 0
                ? Number((((g.qtd - g.qtd_anterior) / g.qtd_anterior) * 100).toFixed(2))
                : null,
            // 22/11/2026 — variação POR MÉTRICA em todos os níveis.
            // As colunas "% var" dos cards Preço Médio, Cupons e Ticket
            // mostravam "—" porque só a variação do faturamento era
            // calculada. Cada card tem a sua própria.
            variacao_preco_aa:
              g.qtd > 0 && g.qtd_anterior > 0
                ? Number(
                    (
                      ((g.realizado / g.qtd - g.anterior / g.qtd_anterior) /
                        (g.anterior / g.qtd_anterior)) *
                      100
                    ).toFixed(2),
                  )
                : null,
            variacao_cupons_aa:
              g.cupons_anterior > 0
                ? Number((((g.cupons - g.cupons_anterior) / g.cupons_anterior) * 100).toFixed(2))
                : null,
            variacao_ticket_aa:
              g.cupons > 0 && g.cupons_anterior > 0
                ? Number(
                    (
                      ((g.realizado / g.cupons - g.anterior / g.cupons_anterior) /
                        (g.anterior / g.cupons_anterior)) *
                      100
                    ).toFixed(2),
                  )
                : null,
            meta: g.temMeta ? Number(g.meta.toFixed(2)) : null,
            perc_meta:
              g.temMeta && g.meta > 0 ? Number(((g.realizado / g.meta) * 100).toFixed(2)) : null,
            itens: g.itens,
          })
        }
        arr.sort(function (a, b) {
          return b.realizado - a.realizado
        })
        return arr
      }

      // varejo: loja não tem `meta` no objeto ainda — preenche pelo mapa
      for (let i = 0; i < varejo.length; i++) {
        const m = metaPorLoja[String(varejo[i].codparc)]
        varejo[i].realizado = Number(varejo[i].valor || 0)
        varejo[i].meta = m !== undefined ? m : null
        varejo[i].anterior = Number(anteriorPorLoja[String(varejo[i].codparc)] || 0)
        varejo[i].qtd_anterior = Number(qtdAnteriorPorLoja[String(varejo[i].codparc)] || 0)
        // ==========================================================
        // 21/11/2026 — ITEM (b) DO DONO: "as lojas das redes do canal
        // varejo não estão exibindo % meta e % a.a".
        //
        // A loja JÁ tinha `meta` (vinda de EF_VIEW_METAS_LOJAS) e `anterior`
        // (do hvAA), mas eu nunca derivava `perc_meta` nem `variacao_aa` —
        // só o nível de bandeira fazia isso, dentro do `agrega`. Resultado:
        // a linha da loja saía com "—" nas duas últimas colunas.
        // ==========================================================
        varejo[i].perc_meta =
          varejo[i].meta && varejo[i].meta > 0
            ? Number(((varejo[i].realizado / varejo[i].meta) * 100).toFixed(2))
            : null
        varejo[i].variacao_aa =
          varejo[i].anterior > 0
            ? Number(
                (((varejo[i].realizado - varejo[i].anterior) / varejo[i].anterior) * 100).toFixed(
                  2,
                ),
              )
            : null
        varejo[i].lojas = 1
        varejo[i].cupons = Number(cuponsPorLoja[String(varejo[i].codparc)] || 0)
        varejo[i].cupons_anterior = Number(cuponsAntPorLoja[String(varejo[i].codparc)] || 0)
        // ==========================================================
        // 21/11/2026 — CMV POR LOJA (card "CMV Parcial").
        //
        // ESTAVA "—" porque eu procurava `cmv_valor` e essa coluna nunca
        // existiu aqui. A fonte sempre foi AD_RESUMOLOJAS:
        //   CMV     = SUM(CMVACUM)        <- o custo acumulado do mês
        //   VENDA   = SUM(VLRVENDABRUTA)
        //   CMV %   = CMV / VENDA
        // Conferido: todas as 77 lojas em out/2026 dão 53,33%, que é o
        // número que o card do topo já exibe — mesma régua, sem divergência.
        // ==========================================================
        const cmvL = Number(cmvPorLoja[String(varejo[i].codparc)] || 0)
        const vndL = Number(cmvVendaPorLoja[String(varejo[i].codparc)] || 0)
        const cmvLAnt = Number(cmvAntPorLoja[String(varejo[i].codparc)] || 0)
        const vndLAnt = Number(cmvVendaAntPorLoja[String(varejo[i].codparc)] || 0)
        varejo[i].cmv_valor = cmvL > 0 ? cmvL : null
        varejo[i].cmv_valor_anterior = cmvLAnt > 0 ? cmvLAnt : null
        varejo[i].cmv_pct = cmvL > 0 && vndL > 0 ? Number(((cmvL / vndL) * 100).toFixed(2)) : null
        varejo[i].cmv_pct_anterior =
          cmvLAnt > 0 && vndLAnt > 0 ? Number(((cmvLAnt / vndLAnt) * 100).toFixed(2)) : null
        // ==========================================================
        // 20/11/2026 — OPÇÃO A: a LOJA precisa das MESMAS métricas que a
        // bandeira, senão o drilldown abre com "—" no último nível.
        // Derivadas aqui, iguais às do agrupamento:
        // ==========================================================
        const vLoja = Number(varejo[i].valor || 0)
        const vLojaAnt = Number(varejo[i].anterior || 0)
        varejo[i].preco_medio =
          varejo[i].qtd > 0 ? Number((vLoja / varejo[i].qtd).toFixed(2)) : null
        varejo[i].preco_medio_anterior =
          varejo[i].qtd_anterior > 0 ? Number((vLojaAnt / varejo[i].qtd_anterior).toFixed(2)) : null
        varejo[i].ticket_medio =
          varejo[i].cupons > 0 ? Number((vLoja / varejo[i].cupons).toFixed(2)) : null
        varejo[i].ticket_medio_anterior =
          varejo[i].cupons_anterior > 0
            ? Number((vLojaAnt / varejo[i].cupons_anterior).toFixed(2))
            : null
      }
      // distribuição: ano anterior por parceiro (item 1c: % A.A. em empresa
      // e AD_SELECIONADO)
      const hdAA = rodar(
        // 20/11/2026 — o SELECT precisa trazer CODEMP: o agrupamento passou a
        // ser CODEMP|CODPARC e o loop lê n(v(r,0))=CODEMP, n(v(r,1))=CODPARC,
        // n(v(r,2))=VLR. Com só 2 colunas, 'Empresa 4' e 'Empresa 10' liam
        // valores trocados e o % A.A. saía vazio.
        // ==================================================================
        // 21/11/2026 — ITEM (d) DO DONO: o % A.A não aparecia nas redes da
        // distribuição. A causa estava AQUI: esta consulta usava outra régua
        // (CODEMP=10, VLRNOTA, sem AD_SELPARDIR), então a chave de junção com
        // a hierarquia não casava e todo `anterior` saía null.
        //
        // Agora ela usa a MESMA régua do mês corrente, mudando só a data:
        //   CODEMP IN (4,10) · TGFITE.VLRTOT · TIPMOV='V'
        //   · fora 1150/1105/1111 e natureza 4020101
        //   · AD_SELPARDIR IS NOT NULL · fora varejo 1/2 · fora CD interno
        // O agrupamento é por REDE (nome) e por CODPARC, que é como a
        // hierarquia consome.
        // ==================================================================
        'SELECT NVL(P.AD_SELPARDIR,9) COD_REDE, P.CODPARC, ' +
          ' ROUND(SUM(I.VLRTOT),2) VLR, ' +
          // item 2: quantidade do ano anterior (para "qtd a.a" e "% var")
          ' ROUND(SUM(I.QTDNEG),3) QTD, ' +
          // 22/11/2026 — cupons (nº de notas) e CMV do ano anterior, para
          // as colunas "Cupons a.a", "Ticket a.a" e "CMV a.a".
          ' COUNT(DISTINCT C.NUMNOTA) CUPONS, ' +
          ' CAST(NULL AS NUMBER) CMV ' +
          'FROM SANKHYA.TGFCAB C ' +
          'JOIN SANKHYA.TGFITE I ON I.NUNOTA=C.NUNOTA ' +
          'JOIN SANKHYA.TGFPAR P ON P.CODPARC=C.CODPARC ' +
          'JOIN SANKHYA.TGFTOP TP ON TP.CODTIPOPER=C.CODTIPOPER ' +
          '  AND C.DHTIPOPER=TP.DHALTER ' +
          'WHERE C.DTNEG >= ' +
          "TO_DATE('01/" +
          mm +
          '/' +
          (ano - 1) +
          "','DD/MM/YYYY')" +
          ' AND C.DTNEG < ' +
          "TO_DATE('01/" +
          String(proxMesNum).padStart(2, '0') +
          '/' +
          (mes === 12 ? ano : ano - 1) +
          "','DD/MM/YYYY')" +
          "  AND C.STATUSNOTA='L' AND NVL(C.PENDENTE,'N')='N' " +
          '  AND C.CODEMP IN (4,10) ' +
          "  AND TP.TIPMOV='V' " +
          '  AND C.CODTIPOPER NOT IN (1150,1105,1111) ' +
          '  AND NVL(C.CODNAT,0) <> 4020101 ' +
          '  AND P.AD_SELPARDIR IS NOT NULL ' +
          '  AND NVL(P.AD_SELECIONADO,0) NOT IN (1,2) ' +
          "  AND P.NOMEPARC NOT LIKE 'EXTRAFRUTI%' " +
          'GROUP BY NVL(P.AD_SELPARDIR,9), P.CODPARC',
      )
      // 21/11/2026 — chaves do ANO ANTERIOR por REDE (cod) e por LOJA.
      // A query do ano anterior agora devolve COD_REDE · CODPARC · VLR, então
      // a chave de ligação é o código da rede — não mais 'Empresa X'.
      const anteriorPorParceiro = {}
      const anteriorPorRede = {}
      const qtdAnteriorPorParceiro = {}
      const cuponsAnteriorPorParceiro = {}
      const cmvAnteriorPorParceiro = {}
      // ===============================================================
      // 22/11/2026 — CMV POR LOJA (hierarquia rede → cliente).
      //
      // AD_RENTABILIDADE só tem linhas da EMPRESA 1 (6.111 em out/26),
      // então o CMV por loja só existe para o canal ATACADO. Faço UMA
      // consulta para os dois períodos e distribuo por CODPARC — nunca
      // uma subconsulta por item (isso levava 150 s).
      // ===============================================================
      const cmvPorParceiro = {}
      const cmvAntPorParceiro = {}
      const cmvPorRede = {}
      const cmvAntPorRede = {}
      // item 6a: VENDA do ano anterior por rede. Declarada AQUI (mesmo nível
      // de `cmvPorRede`), não dentro do `try` — dentro dele não era visível
      // no laço que monta os clientes, e o a.a. saía sempre nulo.
      const venAntPorRede = {}
      const venPorRede = {}
      // mapa nome-da-rede -> código, para ratear o CMV na loja
      const codRedePorNome = {}
      try {
        // ==============================================================
        // 22/11/2026 — CMV DA DISTRIBUIÇÃO: RÉGUA OFICIAL DO DONO.
        //
        // O SQL da tela "Avaliação de Venda e Custo por Rede" usa
        //   EF_GET_CUSTO_MEDIO_GER(CODPROD, DTCUSTO, CODEMP, CONTROLE) × QTDNEG
        // com DTCUSTO = NVL(CAB.DTENTSAI, CAB.DTNEG).
        //
        // A função é caríssima por linha: PRÉ-AGREGO por
        // CODPROD+CODEMP+CONTROLE+DTCUSTO antes de chamá-la (é o que o
        // próprio SQL do dono faz no bloco "AGRUPADO_PARA_CUSTO").
        //
        // Validado out/26: TUCA 79,88% · TUTTI 78,19% · CASAFRUTI 80,62%
        // · AMERICANAS 64,36% · HORTO 76,94% — o print, casa decimal.
        // ==============================================================
        const sqlCmvRede = function (dIni, dFim) {
          return (
            'WITH BASE_MOV AS (' +
            ' SELECT PAR.AD_SELPARDIR CODREDE, ITE.CODPROD, ITE.CODEMP, ITE.CONTROLE,' +
            '  NVL(CAB.DTENTSAI, CAB.DTNEG) DTCUSTO, ITE.QTDNEG,' +
            '  ((ITE.VLRUNIT*ITE.QTDNEG)-NVL(ITE.VLRDESC,0)-NVL(ITE.VLRREPRED,0)) VLR_LIQ_ITEM' +
            ' FROM SANKHYA.TGFITE ITE' +
            ' INNER JOIN SANKHYA.TGFCAB CAB ON CAB.NUNOTA=ITE.NUNOTA' +
            ' INNER JOIN SANKHYA.TGFTOP TOP ON TOP.CODTIPOPER=CAB.CODTIPOPER' +
            '   AND TOP.DHALTER=CAB.DHTIPOPER' +
            ' INNER JOIN SANKHYA.TGFPAR PAR ON PAR.CODPARC=CAB.CODPARC' +
            " WHERE CAB.TIPMOV='V' AND TOP.GOLSINAL=-1 AND TOP.ATUALFIN=1" +
            '  AND CAB.CODTIPOPER NOT IN (1560)' +
            '  AND CAB.DTNEG >= ' +
            dIni +
            ' AND CAB.DTNEG < ' +
            dFim +
            "  AND CAB.STATUSNOTA='L'" +
            '  AND CAB.CODEMP IN (4,10)' +
            '  AND NVL(PAR.AD_SELPARDIR,0) IN (4,6,7,8,9,18)' +
            '), AGR AS (' +
            ' SELECT CODREDE, CODPROD, CODEMP, CONTROLE, DTCUSTO,' +
            '  SUM(QTDNEG) QTD_TOTAL, SUM(VLR_LIQ_ITEM) VENDA_TOTAL' +
            ' FROM BASE_MOV GROUP BY CODREDE, CODPROD, CODEMP, CONTROLE, DTCUSTO' +
            '), CG AS (' +
            ' SELECT CODREDE, QTD_TOTAL, VENDA_TOTAL,' +
            '  (EF_GET_CUSTO_MEDIO_GER(CODPROD, DTCUSTO, CODEMP, CONTROLE)*QTD_TOTAL) CUSTO_TOTAL' +
            ' FROM AGR' +
            ')' +
            ' SELECT CODREDE, ROUND(SUM(CUSTO_TOTAL),2) CUSTO, ROUND(SUM(VENDA_TOTAL),2) VENDA' +
            ' FROM CG GROUP BY CODREDE'
          )
        }
        const rcAt = rodar(sqlCmvRede(iniMes, fimMes))
        for (const r of rcAt.rows || []) {
          cmvPorRede[String(n(v(r, 0)))] = n(v(r, 1)) || 0
          venPorRede[String(n(v(r, 0)))] = n(v(r, 2)) || 0
        }
        const rcAtAA = rodar(sqlCmvRede(iniAA, fimAA))
        // item 6a: guardo TAMBÉM a venda do ano anterior. Sem ela, o % a.a.
        // do cliente não tinha denominador e saía null (ou, na 1ª tentativa,
        // um número absurdo).
        for (const r of rcAtAA.rows || []) {
          const kR = String(n(v(r, 0)))
          cmvAntPorRede[kR] = n(v(r, 1)) || 0
          venAntPorRede[kR] = n(v(r, 2)) || 0
        }
        try {
          console.log(
            '[6a] aa: erro=' +
              (rcAtAA.erro || 'nao') +
              ' linhas=' +
              (rcAtAA.rows || []).length +
              ' chaves=' +
              Object.keys(venAntPorRede).join(','),
          )
        } catch (_l) {}
        // ==============================================================
        // 22/11/2026 — NÃO calcular CMV por CLIENTE.
        //
        // Medido: a pré-agregação por CODPARC gera 259.732 linhas, e
        // EF_GET_CUSTO_MEDIO_GER por linha estoura qualquer timeout de
        // request. A régua por REDE tem só ~6 linhas e roda rápido.
        //
        // No nível loja/cliente o CMV é rateado pela PARTICIPAÇÃO da loja
        // na venda da rede — mesma técnica do custo médio. Fica marcado com
        // `cmv_rateado: true` para a tela poder sinalizar.
        // ==============================================================

        // ==============================================================
        // 24/11/2026 — ITEM 6a: CMV REAL POR CLIENTE.
        //
        // O rateio por venda dá o MESMO % da rede em todo cliente. Medido em
        // out/26 (rede 7): os clientes variam de 80,3% a 81,4%, então o dado
        // existe por CODPARC — só faltava consultar.
        //
        // A pré-agregação por CODPROD+CODEMP+CONTROLE+DTCUSTO antes de
        // chamar EF_GET_CUSTO_MEDIO_GER mantém a consulta barata (a função
        // por linha crua levava 150 s).
        // ==============================================================
        const sqlCmvCliente = function (dIni, dFim) {
          return (
            'WITH BASE_MOV AS (' +
            ' SELECT CAB.CODPARC, PAR.AD_SELPARDIR CODREDE, ITE.CODPROD, ITE.CODEMP,' +
            '  ITE.CONTROLE, NVL(CAB.DTENTSAI, CAB.DTNEG) DTCUSTO, ITE.QTDNEG,' +
            '  ((ITE.VLRUNIT*ITE.QTDNEG)-NVL(ITE.VLRDESC,0)-NVL(ITE.VLRREPRED,0)) VLR_LIQ_ITEM' +
            '  FROM SANKHYA.TGFCAB CAB' +
            '  INNER JOIN SANKHYA.TGFITE ITE ON ITE.NUNOTA=CAB.NUNOTA' +
            '  INNER JOIN SANKHYA.TGFTOP TOP ON TOP.CODTIPOPER=CAB.CODTIPOPER' +
            '    AND TOP.DHALTER=CAB.DHTIPOPER' +
            '  INNER JOIN SANKHYA.TGFPAR PAR ON PAR.CODPARC=CAB.CODPARC' +
            "  WHERE CAB.TIPMOV='V' AND TOP.GOLSINAL=-1 AND TOP.ATUALFIN=1" +
            '   AND CAB.CODTIPOPER NOT IN (1560)' +
            '   AND CAB.DTNEG >= ' +
            dIni +
            '   AND CAB.DTNEG < ' +
            dFim +
            "   AND CAB.STATUSNOTA='L'" +
            '   AND CAB.CODEMP IN (4,10)' +
            '   AND NVL(PAR.AD_SELPARDIR,0) IN (4,6,7,8,9,18)' +
            '), AGR AS (' +
            ' SELECT CODPARC, CODPROD, CODEMP, CONTROLE, DTCUSTO,' +
            '  SUM(QTDNEG) QTD_TOTAL, SUM(VLR_LIQ_ITEM) VENDA_TOTAL' +
            ' FROM BASE_MOV GROUP BY CODPARC, CODPROD, CODEMP, CONTROLE, DTCUSTO' +
            '), CG AS (' +
            ' SELECT CODPARC, QTD_TOTAL, VENDA_TOTAL,' +
            '  (EF_GET_CUSTO_MEDIO_GER(CODPROD, DTCUSTO, CODEMP, CONTROLE)*QTD_TOTAL) CUSTO_TOTAL' +
            ' FROM AGR' +
            ')' +
            ' SELECT CODPARC, ROUND(SUM(CUSTO_TOTAL),2) CUSTO, ROUND(SUM(VENDA_TOTAL),2) VENDA' +
            ' FROM CG GROUP BY CODPARC'
          )
        }
        const rcCli = rodar(sqlCmvCliente(iniMes, fimMes))
        for (const r of rcCli.rows || []) {
          cmvPorParceiro[String(n(v(r, 0)))] = {
            custo: n(v(r, 1)) || 0,
            venda: n(v(r, 2)) || 0,
          }
        }
        const rcCliAA = rodar(sqlCmvCliente(iniAA, fimAA))
        for (const r of rcCliAA.rows || []) {
          cmvAntPorParceiro[String(n(v(r, 0)))] = {
            custo: n(v(r, 1)) || 0,
            venda: n(v(r, 2)) || 0,
          }
        }
        try {
          console.log(
            '[6a] cliente: linhas=' +
              (rcCli.rows || []).length +
              ' aa=' +
              (rcCliAA.rows || []).length +
              ' erro=' +
              (rcCli.erro || 'nao'),
          )
        } catch (_l) {}
      } catch (eCmvP) {
        falhas.cmv_distrib = String(eCmvP).slice(0, 120)
      }
      for (const r of hdAA.rows || []) {
        const kRede = String(n(v(r, 0)))
        anteriorPorParceiro[kRede + '|' + String(n(v(r, 1)))] = n(v(r, 2)) || 0
        anteriorPorRede[kRede] = (anteriorPorRede[kRede] || 0) + (n(v(r, 2)) || 0)
        // item 2: quantidade do ano anterior por loja (coluna 3 = QTD)
        // [3]=QTD  [4]=CUPONS  [5]=CMV  (ano anterior)
        qtdAnteriorPorParceiro[kRede + '|' + String(n(v(r, 1)))] = n(v(r, 3)) || 0
        cuponsAnteriorPorParceiro[kRede + '|' + String(n(v(r, 1)))] = n(v(r, 4)) || 0
        cmvAnteriorPorParceiro[kRede + '|' + String(n(v(r, 1)))] = n(v(r, 5)) || 0
      }
      // mapa cod -> nome da rede, para casar com a agregação por nome
      const nomeRedeDoCod = {}
      for (const r of hd.rows || []) {
        const kRede = String(n(v(r, 0)))
        const nm = v(r, 1)
        if (nm && !nomeRedeDoCod[kRede]) nomeRedeDoCod[kRede] = nm
      }
      const anteriorPorNomeRede = {}
      for (const cod of Object.keys(anteriorPorRede)) {
        const nm = nomeRedeDoCod[cod]
        if (nm) anteriorPorNomeRede[nm] = anteriorPorRede[cod]
      }
      for (let i = 0; i < distrib.length; i++) {
        distrib[i].realizado = Number(distrib[i].valor || 0)
        distrib[i].lojas = 1
        distrib[i].meta = null // não existe meta para distribuição no Sankhya
        // chave = COD_REDE|CODPARC (era CODEMP|CODPARC e nunca casava)
        distrib[i].anterior = Number(
          anteriorPorParceiro[String(distrib[i].emp) + '|' + String(distrib[i].codparc)] || 0,
        )
        distrib[i].lojas_anterior = distrib[i].anterior > 0 ? 1 : 0
        // item 2 — quantidade do mês anterior na LOJA da distribuição.
        // O mapa era preenchido mas nunca LIDO aqui: o card Qtde/Kg abria
        // com "qtd a.a" e "% var" vazios neste canal.
        distrib[i].qtd_anterior = Number(
          qtdAnteriorPorParceiro[String(distrib[i].emp) + '|' + String(distrib[i].codparc)] || 0,
        )
        // 22/11/2026 — cupons e CMV do ano anterior na loja, para as
        // colunas "Cupons a.a", "Ticket a.a" e "CMV a.a".
        const chaveLoja = String(distrib[i].emp) + '|' + String(distrib[i].codparc)
        distrib[i].cupons_anterior = Number(cuponsAnteriorPorParceiro[chaveLoja] || 0)
        distrib[i].cmv_valor_anterior = Number(cmvAnteriorPorParceiro[chaveLoja] || 0) || null
        // ==========================================================
        // 22/11/2026 — MÉTRICAS DERIVADAS NA LOJA/CLIENTE.
        //
        // O front lê `preco_medio`, `ticket_medio` e as versões `_anterior`
        // direto da linha. Elas só eram calculadas em `agrega` (níveis rede
        // e canal), então a linha do CLIENTE abria com "—" no card Preço
        // Médio e no Ticket — exatamente o que o dono reportou nos itens
        // 2, 3, 4b, 5 e 5a.
        // ==========================================================
        const vLoja = Number(distrib[i].realizado || distrib[i].valor || 0)
        const vLojaAnt = Number(distrib[i].anterior || 0)
        const qLoja = Number(distrib[i].qtd || 0)
        const qLojaAnt = Number(distrib[i].qtd_anterior || 0)
        const cLoja = Number(distrib[i].cupons || 0)
        const cLojaAnt = Number(distrib[i].cupons_anterior || 0)
        distrib[i].preco_medio = qLoja > 0 ? Number((vLoja / qLoja).toFixed(2)) : null
        distrib[i].preco_medio_anterior =
          qLojaAnt > 0 ? Number((vLojaAnt / qLojaAnt).toFixed(2)) : null
        distrib[i].ticket_medio = cLoja > 0 ? Number((vLoja / cLoja).toFixed(2)) : null
        distrib[i].ticket_medio_anterior =
          cLojaAnt > 0 ? Number((vLojaAnt / cLojaAnt).toFixed(2)) : null
        // variações own-metric, usadas pelas colunas "% var" de cada card
        distrib[i].variacao_qtd_aa =
          qLojaAnt > 0 ? Number((((qLoja - qLojaAnt) / qLojaAnt) * 100).toFixed(2)) : null
        distrib[i].variacao_preco_aa =
          distrib[i].preco_medio_anterior > 0
            ? Number(
                (
                  ((distrib[i].preco_medio - distrib[i].preco_medio_anterior) /
                    distrib[i].preco_medio_anterior) *
                  100
                ).toFixed(2),
              )
            : null
        distrib[i].variacao_cupons_aa =
          cLojaAnt > 0 ? Number((((cLoja - cLojaAnt) / cLojaAnt) * 100).toFixed(2)) : null
        distrib[i].variacao_ticket_aa =
          distrib[i].ticket_medio_anterior > 0
            ? Number(
                (
                  ((distrib[i].ticket_medio - distrib[i].ticket_medio_anterior) /
                    distrib[i].ticket_medio_anterior) *
                  100
                ).toFixed(2),
              )
            : null
        // 22/11/2026 — CMV da LOJA/CLIENTE rateado pela participação na
        // venda da REDE (o CMV exato só existe por rede: a função
        // EF_GET_CUSTO_MEDIO_GER por cliente gera 259.732 linhas e estoura
        // o tempo do request). `cmv_rateado` sinaliza a origem na tela.
        // ==============================================================
        // 23/11/2026 — ITEM 6b DO DONO: "nível 'lojas' no canal
        // distribuição está sem dados nas colunas dos clientes/parceiros".
        //
        // ACHADO: o cliente recebia `cmv_valor` (rateado pela rede) mas
        // NUNCA `cmv_pct`. E como o % é o que a tela usa nas colunas do
        // card CMV, todas as colunas de cliente saíam vazias — mesmo com o
        // valor existindo. Faltava também `cmv_valor_anterior`,
        // `cmv_pct_anterior` e `variacao_cmv_aa`.
        //
        // Base do % é a VENDA do cliente (não o custo): % CMV = CMV ÷ venda.
        // O rateio pela participação na rede é o mesmo já validado em 22/11
        // (o CMV exato por cliente gera 259.732 linhas e estoura o request).
        // ==============================================================
        const codRedeLoja = String(distrib[i].emp)
        const cmvRede = Number(cmvPorRede[codRedeLoja] || 0)
        const cmvRedeAnt = Number(cmvAntPorRede[codRedeLoja] || 0)
        const vendaRede = Number(venPorRede[codRedeLoja] || 0)
        // o mapa de venda do ano anterior por rede não existe nesta rota;
        // uso o `anterior` da própria linha do cliente como base do rateio
        // (é a venda dele no mesmo mês do ano passado).
        const vendaRedeAnt = 0
        const vendaLoja = Number(distrib[i].realizado || distrib[i].valor || 0)
        const vendaLojaAnt = Number(distrib[i].anterior || 0)

        // ==============================================================
        // 24/11/2026 — ITEM 6a DO DONO: "as lojas estão com o CMV e CMV a.a
        // iguais ao CMV do nível rede, ou seja, ad_selpardir".
        //
        // CAUSA: o rateio `cmvRede × (vendaLoja / vendaRede)` é PROPORCIONAL
        // À VENDA, então o percentual de cada cliente sai matematicamente
        // IGUAL ao da rede — todo mundo com o mesmo número.
        //
        // CORREÇÃO: uso o CMV REAL por cliente, calculado por CODPARC no ERP
        // com EF_GET_CUSTO_MEDIO_GER (a mesma régua da rede, um nível abaixo).
        // Medido em out/26 rede 7: os 9 clientes variam de 80,3% a 81,4% —
        // antes todos davam 80,5%.
        //
        // Só cai no rateio quando o cliente não tem par no mapa (sem venda no
        // período), e nesse caso o campo fica marcado como rateado.
        // ==============================================================
        const cmvCli = cmvPorParceiro[String(distrib[i].codparc || '')]
        if (cmvCli && cmvCli.custo > 0 && cmvCli.venda > 0) {
          distrib[i].cmv_valor = Number(cmvCli.custo.toFixed(2))
          distrib[i].cmv_rateado = false
        } else if (cmvRede > 0 && vendaRede > 0 && vendaLoja > 0) {
          distrib[i].cmv_valor = Number(((cmvRede * vendaLoja) / vendaRede).toFixed(2))
          distrib[i].cmv_rateado = true
          distrib[i].cmv_rateado = true
        }
        // % CMV do cliente: custo rateado ÷ venda do próprio cliente.
        // Pela álgebra, equivale ao % da rede — que é a única leitura
        // possível sem a função por cliente. O campo `cmv_rateado` deixa
        // isso explícito para a tela.
        if (distrib[i].cmv_valor > 0 && vendaLoja > 0) {
          distrib[i].cmv_pct = Number(((distrib[i].cmv_valor / vendaLoja) * 100).toFixed(2))
        } else if (cmvRede > 0 && vendaRede > 0) {
          // fallback: o % da rede (mesma régua, sem rateio)
          distrib[i].cmv_pct = Number(((cmvRede / vendaRede) * 100).toFixed(2))
        } else {
          distrib[i].cmv_pct = null
        }

        // ==============================================================
        // 23/11/2026 — ITEM 6a DO DONO: "ao exibir nível 'loja' do canal
        // distribuição, as lojas estão com CMV e CMV a.a IGUAIS".
        //
        // ACHADO: quando o ano anterior não tinha base, eu copiava o próprio
        // `cmv_pct` para `cmv_pct_anterior`. Resultado: as duas colunas
        // mostravam o MESMO número em toda loja e a variação saía 0,00 —
        // parecendo dado real quando era ausência de dado.
        //
        // REGRA DO DONO: dado ausente é "—", nunca um número repetido. Agora
        // o a.a. só existe quando há base de verdade; sem ela, fica null.
        // ==============================================================
        // ==============================================================
        // 23/11/2026 — ITEM 6a (2ª parte). A primeira tentativa rateou por
        // `vendaRedeAnt`, que NÃO existe nesta rota (é 0) — daí saírem
        // percentuais de 77.235.055%.
        //
        // O que existe com segurança é o CMV do ano anterior POR REDE
        // (`cmvAntPorRede`). O percentual a.a. da REDE é uma leitura válida
        // e honesta para o cliente: é a mesma régua de custo da rede a que
        // ele pertence, no mesmo mês do ano passado. Não invento rateio.
        //
        // Se a rede não tiver base a.a., o cliente fica "—" (nunca repete o
        // % atual, que era o bug original).
        // ==============================================================
        // ==============================================================
        // 23/11/2026 — ITEM 6a. Uso `cmvAntPorRede` + `venAntPorRede`, os
        // dois mapas montados no MESMO bloco do `cmvPorRede`. Guardas de
        // tipo evitam qualquer NaN/divisão por zero virar HTTP 400.
        // ==============================================================
        // Banco confirma 6 redes com custo a.a. (4,6,7,8,9,18) e o log do
        // hook prova `chaves=4,6,7,8,9,18`. Aqui a chave é NORMALIZADA
        // (4.0 -> "4") e o valor do a.a. vem do mapa do ano anterior.
        // ==============================================================
        // 23/11/2026 — ITEM 6a: "quero que exiba no 'CMV a.a' o CMV do ano
        // anterior".
        //
        // O CMV do ano anterior existe POR REDE (`cmvAntPorRede` +
        // `venAntPorRede`, ambos agora no escopo correto). O cliente herda o
        // percentual da rede a que pertence no MESMO mês do ano passado —
        // mesma régua de custo, sem rateio inventado.
        //
        // Guardas: chave normalizada (4.0 -> "4") e valor entre 0 e 100.
        // Sem base a.a. -> null (a tela mostra "—", nunca repete o atual).
        // ==============================================================
        const chaveRedeAA = (function () {
          const bruto = String(distrib[i].emp || '').trim()
          const numero = Number(bruto)
          return isFinite(numero) && numero > 0 ? String(Math.trunc(numero)) : bruto
        })()
        // item 6a: o CMV a.a. também vem do REAL do cliente quando existe.
        const cliAA = cmvAntPorParceiro[String(distrib[i].codparc || '')]
        const cmvRedeAA = Number(cmvAntPorRede[chaveRedeAA] || 0)
        const vendaRedeAA = Number(venAntPorRede[chaveRedeAA] || 0)
        if (cliAA && cliAA.custo > 0 && cliAA.venda > 0) {
          const pctCli = Number(((cliAA.custo / cliAA.venda) * 100).toFixed(2))
          distrib[i].cmv_pct_anterior =
            isFinite(pctCli) && pctCli > 0 && pctCli <= 100 ? pctCli : null
        } else if (cmvRedeAA > 0 && vendaRedeAA > 0) {
          const pctAA = Number(((cmvRedeAA / vendaRedeAA) * 100).toFixed(2))
          distrib[i].cmv_pct_anterior = isFinite(pctAA) && pctAA > 0 && pctAA <= 100 ? pctAA : null
        } else {
          distrib[i].cmv_pct_anterior = null
          distrib[i].cmv_valor_anterior = null
        }

        distrib[i].variacao_cmv_aa =
          distrib[i].cmv_pct !== null &&
          distrib[i].cmv_pct_anterior !== null &&
          distrib[i].cmv_pct_anterior > 0
            ? Number((distrib[i].cmv_pct - distrib[i].cmv_pct_anterior).toFixed(2))
            : null
        // 21/11/2026 — ITEM (a): a LOJA da distribuição também precisa de
        // % A.A. Ela tinha `anterior` mas nunca calculava `variacao_aa`,
        // então a linha saía com "—".
        distrib[i].variacao_aa =
          distrib[i].anterior > 0
            ? Number(
                (
                  ((distrib[i].realizado - distrib[i].anterior) / distrib[i].anterior) *
                  100
                ).toFixed(2),
              )
            : null
      }

      out.hierarquia = {
        varejo: varejo,
        distribuicao: distrib,
        varejo_bandeiras: agrega(varejo, 'bandeira', 'bandeira'),
        // nível empresa: o ANTERIOR vem do total por CODEMP (não da soma dos
        // clientes do mês corrente), senão perde quem não comprou em 2026.
        // ITEM (d): a distribuição não tem meta parametrizada no Sankhya
        // (o rodapé do modal já diz isso), então meta/%meta ficam null e a
        // tela mostra "—" — nunca zero. O % A.A vem do cálculo.
        distrib_empresas: agrega(distrib, 'rede', 'rede').map(function (e) {
          // 21/11/2026 — item (d): o ano anterior vem por NOME da rede.
          // Antes a chave era 'Empresa X' e nunca casava, então % A.A saía "—".
          const ant = anteriorPorNomeRede[e.nome]
          if (ant !== undefined && ant > 0) {
            e.anterior = Number(ant.toFixed(2))
            e.variacao_aa = Number((((e.realizado - ant) / ant) * 100).toFixed(2))
          } else {
            e.anterior = 0
            e.variacao_aa = null
          }
          // distribuição não tem meta parametrizada no ERP
          e.meta = null
          e.perc_meta = null
          // ==========================================================
          // 22/11/2026 — ITEM 6b DO DONO: "canal distribuição está sem dados
          // nas colunas nos níveis AD_SELPARDIR e clientes/parceiros".
          //
          // O CMV por rede existe em `cmvPorRede` (régua
          // EF_GET_CUSTO_MEDIO_GER), mas nunca era anexado ao objeto da rede
          // — só ao total do canal. Aqui propago cod_rede + CMV atual/anterior.
          // ==========================================================
          const codR = String((distrib.find((x) => x.rede === e.nome) || {}).emp || '')
          e.cod_rede = codR ? Number(codR) : null
          const cR = Number(cmvPorRede[codR] || 0)
          const cRAnt = Number(cmvAntPorRede[codR] || 0)
          e.cmv_valor = cR > 0 ? Number(cR.toFixed(2)) : null
          e.cmv_valor_anterior = cRAnt > 0 ? Number(cRAnt.toFixed(2)) : null
          e.cmv_pct =
            cR > 0 && e.realizado > 0 ? Number(((cR / e.realizado) * 100).toFixed(2)) : null
          e.cmv_pct_anterior =
            cRAnt > 0 && e.anterior > 0 ? Number(((cRAnt / e.anterior) * 100).toFixed(2)) : null
          e.variacao_cmv_aa =
            e.cmv_pct > 0 && e.cmv_pct_anterior > 0
              ? Number((e.cmv_pct - e.cmv_pct_anterior).toFixed(2))
              : null
          return e
        }),
      }

      // ==================================================================
      // 21/11/2026 — OPÇÃO A: MÉTRICAS DO NÍVEL CANAL.
      //
      // O modal único monta a linha do CANAL com os mesmos campos dos níveis
      // de baixo. Só que o objeto do canal nunca teve preco_medio, cupons,
      // cmv_pct, quebra_valor nem lojas_anterior — daí o primeiro nível abrir
      // com "—" em todos os cards menos Qtde/Kg.
      //
      // Aqui derivo tudo do que já existe no canal (realizado, anterior e as
      // somas da hierarquia), sem consulta nova:
      //   preco médio = valor ÷ quantidade
      //   ticket      = valor ÷ cupons
      //   CMV %       = cmv_valor ÷ valor
      // ==================================================================
      for (let i = 0; i < (out.canais || []).length; i++) {
        const c = out.canais[i]
        const ehVar = c.canal === 'Varejo'
        const src = ehVar ? out.hierarquia.varejo || [] : out.hierarquia.distribuicao || []
        const somaCampo = function (campo) {
          let s = 0
          for (const l of src) s += Number(l[campo] || 0)
          return s
        }
        // 22/11/2026 — CUPONS DO CANAL: contados direto no TGFCAB.
        // Somar a hierarquia dava o MESMO número nos três canais (3.524),
        // porque `src` da distribuição era usado também para o atacado.
        // Conto as notas do próprio canal, com o recorte de empresas dele.
        let cuponsC = 0
        let cuponsAntC = 0
        try {
          const rc = rodar(
            'SELECT COUNT(DISTINCT C.NUMNOTA) N FROM SANKHYA.TGFCAB C ' +
              'JOIN SANKHYA.TGFITE I ON I.NUNOTA=C.NUNOTA ' +
              'LEFT JOIN SANKHYA.TGFPAR P ON P.CODPARC=C.CODPARC ' +
              'WHERE C.DTNEG >= ' +
              iniMes +
              ' AND C.DTNEG < ' +
              fimMes +
              "  AND C.STATUSNOTA='L' AND NVL(C.PENDENTE,'N')='N' " +
              (ehVar
                ? '  AND P.AD_SELECIONADO IN (1,2) '
                : '  AND P.AD_SELPARDIR IS NOT NULL AND NVL(P.AD_SELECIONADO,0) NOT IN (1,2) ' +
                  "  AND P.NOMEPARC NOT LIKE 'EXTRAFRUTI%' ") +
              (ehVar
                ? ''
                : '  AND C.CODEMP IN (' + (c.canal === 'Atacado' ? "'1'" : "'4,10'") + ') '),
          )
          cuponsC = n(v(primeiraLinha(rc), 0)) || 0
          const rca = rodar(
            'SELECT COUNT(DISTINCT C.NUMNOTA) N FROM SANKHYA.TGFCAB C ' +
              'JOIN SANKHYA.TGFITE I ON I.NUNOTA=C.NUNOTA ' +
              'LEFT JOIN SANKHYA.TGFPAR P ON P.CODPARC=C.CODPARC ' +
              'WHERE C.DTNEG >= ' +
              iniAA +
              ' AND C.DTNEG < ' +
              fimAA +
              "  AND C.STATUSNOTA='L' AND NVL(C.PENDENTE,'N')='N' " +
              (ehVar
                ? '  AND P.AD_SELECIONADO IN (1,2) '
                : '  AND P.AD_SELPARDIR IS NOT NULL AND NVL(P.AD_SELECIONADO,0) NOT IN (1,2) ' +
                  "  AND P.NOMEPARC NOT LIKE 'EXTRAFRUTI%' ") +
              (ehVar
                ? ''
                : '  AND C.CODEMP IN (' + (c.canal === 'Atacado' ? "'1'" : "'4,10'") + ') '),
          )
          cuponsAntC = n(v(primeiraLinha(rca), 0)) || 0
        } catch (eC) {
          cuponsC = somaCampo('cupons')
          cuponsAntC = somaCampo('cupons_anterior')
        }
        // 22/11/2026 — FONTE DO CUPONS POR CANAL (sobrescreve o bloco acima).
        // Varejo: soma das lojas da hierarquia, que vem de AD_TKTMEDLOJA
        //   (cupom fiscal por loja) — é a régua do BI, 1.715.463 em out/26.
        //   Contar NUMNOTA no varejo dava 27.468 e destruía o número.
        // Atacado/Distribuição: NÃO existe cupom fiscal; a métrica é o
        //   número de NOTAS, que já vem na consulta de valor do canal.
        if (ehVar) {
          cuponsC = somaCampo('cupons')
          cuponsAntC = somaCampo('cupons_anterior')
        } else {
          const rAtual = c.canal === 'Atacado' ? at : di
          const rAnt = c.canal === 'Atacado' ? atAA : diAA
          cuponsC = n(v(primeiraLinha(rAtual), 1)) || 0
          cuponsAntC = n(v(primeiraLinha(rAnt), 1)) || 0
        }
        // 22/11/2026 — CMV DO CANAL.
        // ATACADO: AD_RENTABILIDADE.CUSTOGERENCIAL na empresa 1 — é a régua
        // da tela nativa e bate 86,19% (R$ 2.318.798,10) do print.
        // DISTRIBUIÇÃO: `AD_RENTABILIDADE` só tem linhas da empresa 1
        // (conferido: 6.111 linhas, todas CODEMP=1), então NÃO existe custo
        // para as empresas 4/10. Devolvo null e a tela mostra "—".
        let cmvC = somaCampo('cmv_valor')
        let cmvAntC = somaCampo('cmv_valor_anterior')
        // base de VENDA da AD_RENTABILIDADE (para o % CMV a.a do atacado)
        let vendaRentAtual = 0
        let vendaRentAnt = 0
        if (c.canal === 'Atacado') {
          try {
            // 22/11/2026 — UMA consulta para os dois períodos (mês e ano
            // anterior). Duas chamadas separadas custavam ~30 s cada porque
            // AD_RENTABILIDADE tem 968.737 linhas.
            const rCmv = rodar(
              'SELECT ' +
                'ROUND(SUM(CASE WHEN CX.DTNEG >= ' +
                iniMes +
                ' AND CX.DTNEG < ' +
                fimMes +
                ' THEN R.CUSTOGERENCIAL ELSE 0 END),2) ATUAL, ' +
                'ROUND(SUM(CASE WHEN CX.DTNEG >= ' +
                iniAA +
                ' AND CX.DTNEG < ' +
                fimAA +
                ' THEN R.CUSTOGERENCIAL ELSE 0 END),2) ANTERIOR ' +
                'FROM SANKHYA.AD_RENTABILIDADE R ' +
                'JOIN SANKHYA.TGFCAB CX ON CX.NUNOTA=R.NUNOTA ' +
                'WHERE CX.CODEMP=1 AND CX.STATUSNOTA=' +
                "'L' AND CX.DTNEG >= " +
                iniAA +
                ' AND CX.DTNEG < ' +
                fimMes,
            )
            const lC = primeiraLinha(rCmv)
            const vC = n(v(lC, 0)) || 0
            const vCa = n(v(lC, 1)) || 0
            if (vC > 0) cmvC = vC
            if (vCa > 0) cmvAntC = vCa
          } catch (eCmv) {}
          // ==========================================================
          // 22/11/2026 — ITEM 6a DO DONO: "canal ATACADO está com CMV a.a
          // incorreto".
          //
          // CAUSA: `cmv_pct_anterior` dividia o CMV do ano anterior pelo
          // FATURAMENTO do ano anterior (do canal), mas o CMV vem de
          // AD_RENTABILIDADE, que tem régua de venda PRÓPRIA. Medido:
          //   AD_RENTABILIDADE: CMV 208.664,80 / VALORVENDA 238.668,61
          //   canal (TGFCAB):   faturamento a.a = outro valor
          // Misturar as bases inflava o % (208 mil / 238 mil = 87%, mas
          // dividido pelo faturamento errado dava número absurdo).
          //
          // Correção: guardo a VENDA da mesma tabela e uso no denominador.
          // ==========================================================
          try {
            const rBase = rodar(
              'SELECT ' +
                'ROUND(SUM(CASE WHEN CX.DTNEG >= ' +
                iniAA +
                ' AND CX.DTNEG < ' +
                fimAA +
                ' THEN R.VALORVENDA ELSE 0 END),2) VDA_ANT, ' +
                'ROUND(SUM(CASE WHEN CX.DTNEG >= ' +
                iniMes +
                ' AND CX.DTNEG < ' +
                fimMes +
                ' THEN R.VALORVENDA ELSE 0 END),2) VDA_ATU ' +
                'FROM SANKHYA.AD_RENTABILIDADE R ' +
                'JOIN SANKHYA.TGFCAB CX ON CX.NUNOTA=R.NUNOTA ' +
                'WHERE CX.CODEMP=1 AND CX.STATUSNOTA=' +
                "'L' AND CX.DTNEG >= " +
                iniAA +
                ' AND CX.DTNEG < ' +
                fimMes,
            )
            const lB = primeiraLinha(rBase)
            vendaRentAtual = n(v(lB, 1)) || 0
            vendaRentAnt = n(v(lB, 0)) || 0
          } catch (eBase) {}
        }
        // 22/11/2026 — DISTRIBUIÇÃO: CMV pela régua oficial do dono
        // (EF_GET_CUSTO_MEDIO_GER), somando as redes que compõem o canal.
        // Já calculado em `cmvPorRede`; aqui só totalizo.
        if (c.canal === 'Distribuição') {
          let somaCmv = 0
          let somaCmvAnt = 0
          for (const kR of Object.keys(cmvPorRede)) somaCmv += Number(cmvPorRede[kR] || 0)
          for (const kR of Object.keys(cmvAntPorRede)) somaCmvAnt += Number(cmvAntPorRede[kR] || 0)
          // 23/11/2026 — fallback: se o mapa por rede da distribuição não
          // veio (ele é preenchido junto com a hierarquia), somo o
          // `cmv_valor` que as redes já trazem na árvore. Sem isso o canal
          // ficava "—" mesmo com todas as redes com CMV calculado.
          if (!(somaCmv > 0)) {
            for (const rr of out.hierarquia.distrib_empresas || []) {
              somaCmv += Number(rr.cmv_valor) || 0
              somaCmvAnt += Number(rr.cmv_valor_anterior) || 0
            }
          }
          if (somaCmv > 0) cmvC = somaCmv
          if (somaCmvAnt > 0) cmvAntC = somaCmvAnt
        }
        // 22/11/2026 — variação POR MÉTRICA no nível CANAL (item 4 e 5:
        // "Cupons a.a" / "Ticket Médio a.a" e "% Var" em atacado/distrib).
        // ATENÇÃO: `qtdAntC` só é declarado logo abaixo; usar aqui dava
        // TDZ (ReferenceError) e o hook passou a devolver HTTP 400.
        c.variacao_qtd_aa =
          Number(c.qtd_anterior) > 0
            ? Number(
                (
                  (((Number(c.qtd) || 0) - Number(c.qtd_anterior)) / Number(c.qtd_anterior)) *
                  100
                ).toFixed(2),
              )
            : null
        const quebraC = somaCampo('quebra_valor')
        const qtdC = Number(c.qtd) || 0
        const qtdAntC = Number(c.qtd_anterior) || 0
        const realC = Number(c.realizado) || 0
        const antC = Number(c.anterior) || 0
        c.cupons = cuponsC
        c.cupons_anterior = cuponsAntC
        // NOTA: `qtd_anterior` do canal NÃO é somado daqui — ele já vem
        // calculado do sqlQtdCanal com o recorte certo de cada canal. Somar
        // `src` aqui sobrescrevia com o valor da distribuição em TODOS os
        // canais (atacado aparecia com a mesma qtd a.a da distribuição).
        c.preco_medio = qtdC > 0 ? Number((realC / qtdC).toFixed(2)) : null
        c.preco_medio_anterior = qtdAntC > 0 ? Number((antC / qtdAntC).toFixed(2)) : null
        c.ticket_medio = cuponsC > 0 ? Number((realC / cuponsC).toFixed(2)) : null
        c.ticket_medio_anterior = cuponsAntC > 0 ? Number((antC / cuponsAntC).toFixed(2)) : null
        c.cmv_valor = cmvC
        c.cmv_valor_anterior = cmvAntC
        // 21/11/2026 — CMV ZERO É DADO AUSENTE, NÃO 0,0%.
        // `cmv_valor` por loja nunca foi populado nesta base, então a conta
        // dava 0,0% em todos os canais — número falso, que parece "CMV ótimo".
        // Quando não há custo, devolvo null e a tela mostra "—" (regra do dono:
        // dado indisponível nunca vira zero).
        // ==============================================================
        // 23/11/2026 — O % CMV DO VAREJO ESTAVA 97,35% (o correto é 53,32%).
        //
        // CAUSA: `realC` vem de `c.realizado`, que na métrica CMV é somado
        // com a expressão de custo (VLRTOT_ECO), não com a venda. Dividir
        // custo por custo dá ~97%. O % CMV tem de ser CMV ÷ VENDA sempre.
        //
        // Aqui somo a VENDA do canal pela fonte certa:
        //   varejo          -> hierarquia (campo `valor`, base AD_VENDASPLV)
        //   atacado         -> venda da AD_RENTABILIDADE
        //   distribuição    -> hierarquia (`realizado`)
        // ==============================================================
        let vendaBaseCmv = 0
        if (c.canal === 'Varejo') {
          for (const vv of out.hierarquia.varejo || []) vendaBaseCmv += Number(vv.valor) || 0
        } else if (c.canal === 'Distribuição') {
          // 23/11/2026 — na métrica CMV o `realizado` do canal vinha null
          // (o valor do canal é custo, não venda). A venda da distribuição
          // é a soma das redes, que a hierarquia sempre traz.
          for (const rr of out.hierarquia.distrib_empresas || []) {
            vendaBaseCmv += Number(rr.realizado) || 0
          }
          if (!(vendaBaseCmv > 0)) vendaBaseCmv = realC
        } else {
          vendaBaseCmv = realC
        }
        c.cmv_pct =
          cmvC > 0 && vendaBaseCmv > 0 ? Number(((cmvC / vendaBaseCmv) * 100).toFixed(2)) : null
        // item 6a: no atacado o denominador do ano anterior é a VENDA da
        // própria AD_RENTABILIDADE, não o faturamento do canal.
        // 23/11/2026 — mesmo critério do atual: o denominador a.a. do varejo
        // é a VENDA (não o custo). Sem isso o varejo mostrava 97,97% a.a.
        let vendaBaseCmvAnt = antC
        if (c.canal === 'Varejo') {
          vendaBaseCmvAnt = 0
          for (const vv of out.hierarquia.varejo || []) {
            vendaBaseCmvAnt += Number(vv.valor_anterior ?? vv.anterior) || 0
          }
          if (!(vendaBaseCmvAnt > 0)) vendaBaseCmvAnt = antC
        } else if (c.canal === 'Distribuição') {
          // 23/11/2026 — mesmo caso do atual: na métrica CMV o `anterior` do
          // canal vem null; a venda a.a. é a soma das redes.
          vendaBaseCmvAnt = 0
          for (const rr of out.hierarquia.distrib_empresas || []) {
            vendaBaseCmvAnt += Number(rr.anterior) || 0
          }
          if (!(vendaBaseCmvAnt > 0)) vendaBaseCmvAnt = antC
        } else if (c.canal === 'Atacado' && vendaRentAnt > 0) {
          vendaBaseCmvAnt = vendaRentAnt
        }
        c.cmv_pct_anterior =
          cmvAntC > 0 && vendaBaseCmvAnt > 0
            ? Number(((cmvAntC / vendaBaseCmvAnt) * 100).toFixed(2))
            : null
        const baseCmvAtu = c.canal === 'Atacado' && vendaRentAtual > 0 ? vendaRentAtual : realC
        if (c.canal === 'Atacado' && cmvC > 0 && baseCmvAtu > 0) {
          c.cmv_pct = Number(((cmvC / baseCmvAtu) * 100).toFixed(2))
        }
        c.cmv_valor = cmvC > 0 ? cmvC : null
        c.cmv_valor_anterior = cmvAntC > 0 ? cmvAntC : null
        // variações por métrica no canal
        c.variacao_preco_aa =
          c.preco_medio > 0 && c.preco_medio_anterior > 0
            ? Number(
                (((c.preco_medio - c.preco_medio_anterior) / c.preco_medio_anterior) * 100).toFixed(
                  2,
                ),
              )
            : null
        c.variacao_cupons_aa =
          cuponsAntC > 0 ? Number((((cuponsC - cuponsAntC) / cuponsAntC) * 100).toFixed(2)) : null
        c.variacao_ticket_aa =
          c.ticket_medio > 0 && c.ticket_medio_anterior > 0
            ? Number(
                (
                  ((c.ticket_medio - c.ticket_medio_anterior) / c.ticket_medio_anterior) *
                  100
                ).toFixed(2),
              )
            : null
        c.variacao_cmv_aa =
          c.cmv_pct > 0 && c.cmv_pct_anterior > 0
            ? Number((c.cmv_pct - c.cmv_pct_anterior).toFixed(2))
            : null
        c.quebra_valor = quebraC
        // 21/11/2026 — qtd de lojas no ANO ANTERIOR: conta as lojas que
        // tiveram movimento no mesmo mês do ano passado, não o total atual.
        // Sem isso o card "Lojas" mostrava % Var +0,0% sempre.
        let lojasAnt = 0
        for (const l of src) if (Number(l.anterior || 0) > 0) lojasAnt++
        c.lojas = src.filter(function (l) {
          return Number(l.valor || l.realizado || 0) > 0
        }).length
        c.lojas_anterior = lojasAnt
      }

      if (hv.erro) falhas.push('hierarquia_varejo: ' + hv.erro)
      if (hd.erro) falhas.push('hierarquia_distribuicao: ' + hd.erro)
    }

    if (at.erro) falhas.push('atacado: ' + at.erro)
    if (di.erro) falhas.push('distribuicao: ' + di.erro)
    if (va.erro) falhas.push('varejo: ' + va.erro)
    if (falhas.length) out.falhas = falhas

    // grava o payload para a próxima chamada (o painel reabre instantâneo)
    try {
      // 20/11/2026 — ESTA LINHA ERA O BUG DA LENTIDADE.
      // A leitura passou a exigir schema_canais === 2 (quando a hierarquia
      // mudou), mas a gravação ficou em 1. Resultado: o cache era gravado a
      // cada chamada e NUNCA servido — a rota recalculava os ~21 s toda vez,
      // e o dono só via "carregando a composição por canal…".
      out.schema_canais = 2
      const col = $app.findCollectionByNameOrId('sankhya_cache')
      let rec = null
      try {
        rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chaveCache })
      } catch (_) {
        rec = null
      }
      if (!rec) {
        rec = new Record(col)
        rec.set('chave', chaveCache)
      }
      rec.set('payload', JSON.stringify(out))
      rec.set('gerado_em', new Date().toISOString())
      $app.save(rec)
    } catch (errC) {
      // o erro do cache NUNCA pode ser silencioso: foi assim que o cache
      // ficou 3 rodadas "gravando" sem gravar (limite de 500 KB no campo)
      try {
        console.log('[varejo/canais] FALHA AO GRAVAR CACHE: ' + String(errC).slice(0, 200))
      } catch (_) {}
    }

    try {
      console.log(
        '[varejo/canais] ' + metrica + ' ' + mm + '/' + ano + ' canais=' + out.canais.length,
      )
    } catch (_) {}

    return e.json(200, out)
  },
  $apis.requireAuth(),
)
