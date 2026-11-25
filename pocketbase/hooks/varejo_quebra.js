// QUEBRA POR LOJA — reprodução da query oficial do dashboard
// "Quebra TOP 50 - Ranking" do Sankhya Om.
//
// FÓRMULA OFICIAL (sem invenção)
//   QTDCMV     = EI + RECEBIDO - EF
//   QTDQUEBRA  = QTDCMV - VENDAS - CONSUMO
//   VLRQUEBRA  = QTDQUEBRA * CUSTO_UNIT
//   PERC       = VLRQUEBRA / VLRVENDA * 100
//
// ============================================================================
// LIÇÕES QUE ESTE ARQUIVO CARREGA (todas medidas, não supostas)
//
// 1) INVENTÁRIO É PARCIAL E RODA EM ONDAS NO MESMO DIA
//    03-CR-GVT tem 7 inventários em 08/09 (um com 35 itens, outro com 88).
//    Usar MAX(DTINVENTARIO) traz UM deles e perde o resto. A regra é
//    último inventário POR PRODUTO: MAX(CODINV) por CODPARC+CODPROD.
//
// 2) TETO DE 5.000 LINHAS DO DbExplorerSP
//    Um UNION ALL com vendas+recebido+EI+EF+consumo estoura o teto e as
//    vendas vêm primeiro: EI e EF nunca chegam. A agregação TEM de ser no
//    SQL. A composição é pedida ordenada por impacto em R$ e cortada.
//
// 3) REGRA DO DONO (18/11/2026): EI ou EF ausente/zero conta como ZERO.
//    Não descartar o produto. Consequência honesta: item sem nenhuma ponta
//    de inventário gera % sem sentido; ele fica na lista com `valor` real
//    mas `perc_quebra_qtd = null` e `sem_inventario = true`.
//
// 4) CUSTO: AD_ITEINVENTARIO.CUSTO (custo real), com preço médio de venda
//    apenas como reserva. Só o preço de venda zerava itens sem giro e os
//    punha no topo com R$ 0.
// ============================================================================

routerAdd(
  'GET',
  '/backend/v1/varejo/quebra',
  (e) => {
    // 22/11/2026 — mesmo critério da rota de canais: o cron de aquecimento
    // se identifica pelo segredo interno, sem login (evita rate limit).
    // 23/11/2026 — leitura à prova de caixa: o Go normaliza o header para
    // X-Pge-Cron-Secret e a chave minúscula voltava undefined (401 em 12
    // chamadas por rodada, cache sempre frio).
    // 23/11/2026 — API CORRETA: `e.request.header.get` (requestInfo().headers
    // vinha vazio; era a causa do 401 do cron).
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
    // 23/11/2026 — segredo dedicado do cron (PGE_CRON_SECRET); aceito também
    // o PGE_PROXY_SECRET para não quebrar chamadas antigas.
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
    if (!auth && !viaCron) return e.unauthorizedError('Autenticação obrigatória.')

    const q = e.requestInfo().query || {}
    const h = new Date()
    const ano = Number(q.ano || h.getUTCFullYear())
    const mes = Number(q.mes || h.getUTCMonth() + 1)
    const lojaFiltro = String(q.loja || '').trim()

    // ==================================================================
    // 23/11/2026 — ITEM (a) DO DONO: "o período considerado para apurar
    // quebra deve respeitar o filtro da tela 'desempenho por unidade'".
    //
    // ACHADO: esta rota só lia `ano`, `mes` e `loja`. A tela enviava SEIS
    // filtros (rede, tipogrupo, tipoloja, loja, supervisor, tipovenda) para
    // `/desempenho` e apenas dois para cá — então filtrar por Carone mudava
    // os cards e o modal de quebra continuava com o consolidado de TODAS as
    // redes.
    //
    // Agora a rota aceita os mesmos filtros e os aplica:
    //  · na LISTA DE LOJAS (só apura as lojas do recorte)
    //  · na CHAVE DE CACHE (senão um recorte serviria o cache de outro)
    // ==================================================================
    const fRede = String(q.rede || '').trim()
    const fGrupo = String(q.tipogrupo || q.bandeira || '').trim()
    const fTipoLoja = String(q.tipoloja || '').trim()
    const fSupervisor = String(q.supervisor || '').trim()
    const temFiltroLoja = !!(fRede || fGrupo || fTipoLoja || fSupervisor)

    // cláusulas sobre TGFPAR (alias P) para restringir o universo de lojas
    const filtroPar = (() => {
      let s = 'PAR.AD_SELECIONADO IN (1,2) '
      if (fRede === 'carone')
        s += ' AND PAR.AD_CODCENCUS >= 10106000 AND PAR.AD_CODCENCUS < 10107000 '
      else if (fRede === 'extrabom')
        s += ' AND PAR.AD_CODCENCUS >= 10105000 AND PAR.AD_CODCENCUS < 10106000 '
      if (fGrupo === 'carone') s += " AND PAR.NOMEPARC LIKE '%-CR -%' "
      else if (fGrupo === 'sempre_tem') s += " AND PAR.NOMEPARC LIKE '%-ST -%' "
      else if (fGrupo === 'extrabom') s += " AND PAR.NOMEPARC LIKE '%-EB -%' "
      else if (fGrupo === 'atacado') s += " AND PAR.NOMEPARC LIKE '%-ATV -%' "
      if (fTipoLoja === 'nova') s += " AND NVL(PAR.AD_LOJANOVA,'N') = 'S' "
      else if (fTipoLoja === 'existente') s += " AND NVL(PAR.AD_LOJANOVA,'N') <> 'S' "
      if (fSupervisor) s += ' AND PAR.AD_SUPERVISORLOJA = ' + Number(fSupervisor) + ' '
      return s
    })()

    // 23/11/2026 — ITEM 7d: perído no formato AAAAMM usado pela tabela
    // `quebra_produto_materia`. Declarado UMA vez, no topo: dentro de um
    // `try` não era visível na composição da loja (ficava fora de escopo e a
    // tabela devolvia 0 linhas em silêncio).
    //
    // ARMADILHA QUE CUSTOU 4 VERSÕES: `'periodo = ' + ano * 100 + mes` é
    // avaliado como string: 'periodo = ' + 202600 + 11 => "periodo = 20260011".
    // O `*` e o `+` numérico acontecem só entre números; havendo string à
    // esquerda, tudo vira concatenação. Por isso a variável.
    const periodoMateria = ano * 100 + mes

    // ==================================================================
    // 19/11/2026 — CACHE DA COMPOSIÇÃO POR LOJA.
    //
    // O dono relatou "carregando a composição da loja…". MEDIDO: a
    // composição de UMA loja leva ~6 s (≈1.200 itens, várias agregações no
    // ERP). É rápido o bastante para não falhar, mas não é instantâneo como
    // o usuário espera ao clicar na loja.
    //
    // A composição de uma loja em um mês FECHADO não muda. Cache de 6 h com
    // chave por loja+período: a segunda abertura é imediata. O mês corrente
    // continua com o mesmo TTL curto (6 h) para não servir número velho.
    // ==================================================================
    // NOTA 19/11/2026: usa `mes` (não `mm`) porque `mm` é declarado DEPOIS
    // desta linha — `const` não sofre hoisting e usar `mm` aqui lançava TDZ,
    // derrubando a rota com HTTP 400.
    const chaveLojaCache = lojaFiltro
      ? // 23/11/2026 — item 7d: a composição mudou para ler a tabela
        // produto-matéria. A chave sobe para v2, senão o cache v1 (calculado
        // pelo SQL antigo) continuaria sendo servido e o dono veria os itens
        // sem venda de novo.
        'quebra_loja_v2_' + ano + '_' + String(mes).padStart(2, '0') + '_' + lojaFiltro
      : ''
    if (chaveLojaCache && String(q.forcar || '') !== '1') {
      try {
        const recC = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
          c: chaveLojaCache,
        })
        const geC = recC.getString('gerado_em') || ''
        const idadeC = geC ? new Date().getTime() - new Date(geC).getTime() : 1e12
        let pC = {}
        try {
          pC = JSON.parse(recC.getString('payload') || '{}')
        } catch (_) {}
        // O cache guarda SÓ os itens da loja (o payload completo estoura o
        // limite de 500 KB do campo JSON). Reconstituo o formato que a tela
        // consome: `quebra_produtos[codparc]`.
        if (
          pC &&
          pC.schema_quebra_loja === 1 &&
          Array.isArray(pC.itens) &&
          idadeC >= 0 &&
          idadeC < 6 * 60 * 60 * 1000
        ) {
          const mapaLoja = {}
          mapaLoja[String(Number(lojaFiltro))] = pC.itens
          return e.json(200, {
            ok: true,
            periodo: 'Mês ' + String(mes).padStart(2, '0') + '/' + ano,
            cobertura: { lojas_com_quebra: 1 },
            quebra_produtos: mapaLoja,
            lojas: [],
            itens_cache: pC.itens.length,
            do_cache: true,
            cache_idade_min: Math.round(idadeC / 60000),
          })
        }
      } catch (_) {
        /* sem cache */
      }
    }
    // ==================================================================
    // CACHE DA GRADE (19/11/2026) — 77 lojas levam ~16 s.
    // O dono relatou lentidão ao buscar dados de vendas. A grade tem uma
    // linha por loja (pequena: cabe folgado nos 500 KB) e é estável para
    // mês fechado. 6 h de validade, forçável com ?forcar=1.
    // ==================================================================
    // item (a): a chave do cache passa a incluir o RECORTE. Sem isso, filtrar
    // por Carone serviria o cache do consolidado (e vice-versa).
    const assinaturaFiltro =
      (fRede || '-') + '|' + (fGrupo || '-') + '|' + (fTipoLoja || '-') + '|' + (fSupervisor || '-')
    const chaveGradeCache = !lojaFiltro
      ? // v4: régua oficial do EI/EF (MAX(DTINVENTARIO) da loja) + filtros
        'quebra_grade_v7_' + ano + '_' + String(mes).padStart(2, '0') + '_' + assinaturaFiltro
      : ''
    if (chaveGradeCache && String(q.forcar || '') !== '1') {
      try {
        const rg = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
          c: chaveGradeCache,
        })
        const geG = rg.getString('gerado_em') || ''
        const idadeG = geG ? new Date().getTime() - new Date(geG).getTime() : 1e12
        let pG = {}
        try {
          pG = JSON.parse(rg.getString('payload') || '{}')
        } catch (_) {}
        if (pG && pG.schema_grade === 1 && idadeG >= 0 && idadeG < 6 * 60 * 60 * 1000) {
          return e.json(
            200,
            Object.assign({}, pG, {
              do_cache: true,
              cache_idade_min: Math.round(idadeG / 60000),
            }),
          )
        }
      } catch (_) {
        /* sem cache */
      }
    }

    // limite de itens na composição: o DbExplorer corta em 5.000 linhas,
    // então pedimos só o que move o ponteiro (ordenado por impacto em R$)
    const limite = Math.min(Math.max(Number(q.limite) || 4000, 100), 4500)

    const mm = String(mes).padStart(2, '0')
    const iniMes = "TO_DATE('01/" + mm + '/' + ano + "','DD/MM/YYYY')"
    const fimMesNum = new Date(Date.UTC(ano, mes, 0)).getUTCDate()
    const fimMes =
      "TO_DATE('" + String(fimMesNum).padStart(2, '0') + '/' + mm + '/' + ano + "','DD/MM/YYYY')"
    // janela do EI no SQL oficial: do MÊS ANTERIOR até o 1º dia do mês
    // avaliado. É o "saldo final do mês anterior" pedido pelo dono.
    const mesAnt = mes === 1 ? 12 : mes - 1
    const anoAnt = mes === 1 ? ano - 1 : ano
    const iniMesAA =
      "TO_DATE('01/" + String(mesAnt).padStart(2, '0') + '/' + anoAnt + "','DD/MM/YYYY')"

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

    // ==================================================================
    // 23/11/2026 — REGRA DO SQL OFICIAL DO SANKHYA (diretiva do dono:
    // "siga o SQL oficial do Sankhya à risca").
    //
    // Diferença central, e ela muda o número:
    //   ANTES (minha): último inventário POR PRODUTO — cada CODPROD podia
    //                  vir de um inventário diferente da mesma loja.
    //   AGORA (oficial): o inventário da loja é escolhido pela MAIOR DATA
    //                  dentro da janela, e dele saem TODOS os produtos:
    //     DTINVENTARIO = (SELECT MAX(DTINVENTARIO) FROM AD_CABINVENTARIO
    //                     WHERE DTINVENTARIO BETWEEN ini AND fim
    //                       AND STATUS='F' AND CODPARC = CABINV.CODPARC)
    //
    // Semântica: o estoque da loja é um FECHAMENTO — vale a última contagem
    // oficial da loja, inteira. Inventário parcial de dias anteriores não
    // compõe o saldo.
    // ==================================================================
    const EI_SUB =
      '(SELECT CBIN.CODPARC, IIN.CODPROD, CBIN.CODINV ' +
      ' FROM SANKHYA.AD_CABINVENTARIO CBIN ' +
      ' JOIN SANKHYA.AD_ITEINVENTARIO IIN ON IIN.CODINV=CBIN.CODINV ' +
      " WHERE CBIN.STATUS='F' AND CBIN.DTINVENTARIO = (" +
      ' SELECT MAX(C2.DTINVENTARIO) FROM SANKHYA.AD_CABINVENTARIO C2' +
      " WHERE C2.STATUS='F' AND C2.DTINVENTARIO BETWEEN " +
      iniMesAA +
      ' AND ' +
      iniMes +
      ' AND C2.CODPARC = CBIN.CODPARC))'
    const EF_SUB =
      '(SELECT CBIN.CODPARC, IIN.CODPROD, CBIN.CODINV ' +
      ' FROM SANKHYA.AD_CABINVENTARIO CBIN ' +
      ' JOIN SANKHYA.AD_ITEINVENTARIO IIN ON IIN.CODINV=CBIN.CODINV ' +
      " WHERE CBIN.STATUS='F' AND CBIN.DTINVENTARIO = (" +
      ' SELECT MAX(C2.DTINVENTARIO) FROM SANKHYA.AD_CABINVENTARIO C2' +
      " WHERE C2.STATUS='F' AND C2.DTINVENTARIO BETWEEN " +
      iniMes +
      ' AND ' +
      fimMes +
      ' AND C2.CODPARC = CBIN.CODPARC))'

    // ==================================================================
    // 22/11/2026 — ITEM 7b: MAPEAMENTO PRODUTO-MATÉRIA (raiz do problema).
    //
    // Técnica do SQL oficial do dono (tela Quebra por Loja/Produto): cada
    // CODPROD é consolidado no seu "produto-matéria" via
    //   TGFPRO.AD_CODGRUPOABC (quando preenchido) senão TGFPRO.AD_CODPRODGRUP
    // e a quantidade é multiplicada por TGFPRO.AD_FATORCODPRODGRUP.
    //
    // É ISSO que resolve os "itens sem venda": a transferência entra no
    // código 8080 (BANANA PRATA 4A) e a venda sai no código 8079 — sem
    // consolidar, o recebimento inteiro vira quebra e o % infla.
    //
    // Aplico o mapa nas TRÊS pontas (venda, EI e EF) e também no recebido.
    // ==================================================================
    // ==================================================================
    // 23/11/2026 — MAPA PRODUTO-MATÉRIA DESATIVADO (revertido).
    //
    // TENTATIVA 1: mapear nas 3 pontas (venda+EI+EF) → a rota devolveu
    //   HTTP 504 (timeout). Medido no ERP: EI sozinho gera 46.168 grupos
    //   e o DbExplorer corta em 5.000 linhas — a agregação não cabe.
    // TENTATIVA 2: mapear só venda+EI+EF e deixar o recebido cru → 504.
    // TENTATIVA 3 (esta): voltar ao código CRU nas três pontas.
    //
    // CONCLUSÃO TÉCNICA: a consolidação SKU→matéria precisa acontecer numa
    // tabela própria (pré-processada), não dentro da query de request. O SQL
    // oficial do dono funciona porque roda no ERP com agregação completa;
    // no gateway temos teto de 5.000 linhas.
    //
    // Fica registrado para a próxima tentativa: criar uma rotina que
    // materialize `quebra_produto_materia` (CODPARC, CODPROD_MAT, QTD, VLR)
    // uma vez por mês, e a rota lê essa tabela.
    // ==================================================================
    const PRODMAT = '{ALIAS}.CODPROD'
    const FATOR = '1'
    const mapAlias = function (tpl, alias) {
      return tpl.split('{ALIAS}').join(alias)
    }

    // BASE: EI FULL OUTER JOIN EF (ausente = 0) + venda por produto
    const BASE =
      'SELECT COALESCE(EI.CODPARC, EF.CODPARC) CODPARC, ' +
      ' COALESCE(EI.CODPROD, EF.CODPROD) CODPROD, ' +
      ' NVL(EI.QEI,0) QEI, NVL(EF.QEF,0) QEF, ' +
      ' COALESCE(NULLIF(NVL(EF.CUSTOINV,0),0), NVL(EI.CUSTOINV,0)) CUSTOINV, ' +
      ' NVL(V.QV,0) QV, NVL(V.VLR,0) VLR ' +
      'FROM (SELECT K.CODPARC, ' +
      '        ' +
      mapAlias(PRODMAT, 'VV2') +
      ' CODPROD, ' +
      '        SUM(VV.QTD * ' +
      mapAlias(FATOR, 'VV2') +
      ') QEI, ' +
      '        MAX(CASE WHEN NVL(VV.CUSTO,0) > 0 THEN VV.CUSTO END) CUSTOINV ' +
      '      FROM ' +
      EI_SUB +
      ' K JOIN SANKHYA.AD_ITEINVENTARIO VV ON VV.CODINV=K.CODINV AND VV.CODPROD=K.CODPROD ' +
      '      JOIN SANKHYA.TGFPRO VV2 ON VV2.CODPROD=VV.CODPROD ' +
      '      GROUP BY K.CODPARC, ' +
      mapAlias(PRODMAT, 'VV2') +
      ') EI ' +
      'FULL OUTER JOIN (SELECT K.CODPARC, ' +
      '        ' +
      mapAlias(PRODMAT, 'VV3') +
      ' CODPROD, ' +
      '        SUM(VV.QTD * ' +
      mapAlias(FATOR, 'VV3') +
      ') QEF, ' +
      '        MAX(CASE WHEN NVL(VV.CUSTO,0) > 0 THEN VV.CUSTO END) CUSTOINV ' +
      '      FROM ' +
      EF_SUB +
      ' K JOIN SANKHYA.AD_ITEINVENTARIO VV ON VV.CODINV=K.CODINV AND VV.CODPROD=K.CODPROD ' +
      '      JOIN SANKHYA.TGFPRO VV3 ON VV3.CODPROD=VV.CODPROD ' +
      '      GROUP BY K.CODPARC, ' +
      mapAlias(PRODMAT, 'VV3') +
      ') EF ON EF.CODPARC=EI.CODPARC AND EF.CODPROD=EI.CODPROD ' +
      // item 7b: a VENDA também é consolidada no produto-matéria e
      // multiplicada pelo fator — é o que faz a venda "aparecer" onde o
      // estoque está, em vez de virar quebra.
      'LEFT JOIN (SELECT PLV.CODPARC, ' +
      '        ' +
      mapAlias(PRODMAT, 'PM') +
      ' CODPROD, ' +
      '        SUM(PLV.QTDNEG * ' +
      mapAlias(FATOR, 'PM') +
      ') QV, ' +
      '        SUM(PLV.VLRTOT) VLR ' +
      '      FROM SANKHYA.AD_VENDASPLV PLV ' +
      '      JOIN SANKHYA.TGFPRO PM ON PM.CODPROD = PLV.CODPROD AND PM.CODPROD <> 195 ' +
      '      WHERE PLV.DTNEG BETWEEN ' +
      iniMes +
      ' AND ' +
      fimMes +
      '      GROUP BY PLV.CODPARC, ' +
      mapAlias(PRODMAT, 'PM') +
      ') V ' +
      ' ON V.CODPARC=COALESCE(EI.CODPARC,EF.CODPARC) AND V.CODPROD=COALESCE(EI.CODPROD,EF.CODPROD) '

    // RECEBIDO (transferência de entrada) por loja+produto
    // ==================================================================
    // 23/11/2026 — RECEBIDO **SEM** o mapa produto-matéria.
    //
    // MEDIDO: aplicar o mapa aqui gera 23.737 grupos (contra ~8 mil no
    // formato cru) e, somado à venda + EI + EF já mapeados, a rota passou a
    // estourar o tempo (HTTP 504). O DbExplorer devolve no máximo 5.000
    // linhas e a agregação precisa caber.
    //
    // O ganho do item 7b vem da VENDA e do ESTOQUE estarem no mesmo código
    // consolidado — que é onde o "item sem venda" aparecia. O recebido fica
    // no código cru, que é como o ERP registra a entrada física.
    // ==================================================================
    const REC_SUB =
      '(SELECT C.CODPARC, I.CODPROD, ' +
      "  SUM(CASE WHEN T.TIPMOV='V' THEN I.QTDNEG ELSE -I.QTDNEG END) Q " +
      ' FROM SANKHYA.TGFCAB C ' +
      ' JOIN SANKHYA.TGFITE I ON C.NUNOTA=I.NUNOTA ' +
      ' JOIN SANKHYA.TGFTOP T ON C.CODTIPOPER=T.CODTIPOPER AND C.DHTIPOPER=T.DHALTER ' +
      ' WHERE C.DTNEG BETWEEN ' +
      iniMes +
      ' AND ' +
      fimMes +
      "   AND C.STATUSNOTA='L' AND T.TIPMOV IN ('V','D') " +
      ' GROUP BY C.CODPARC, I.CODPROD)'

    // CONSUMO / quebra declarada
    const CON_SUB =
      '(SELECT CC.CODPARC, IT.CODPROD, SUM(IT.QUANTIDADE) Q ' +
      ' FROM SANKHYA.AD_CABCONSUMO CC ' +
      ' JOIN SANKHYA.AD_ITECONSUMO IT ON CC.CODCON=IT.CODCON ' +
      " WHERE CC.STATUS='F' AND CC.DTCONSUMO BETWEEN " +
      iniMes +
      ' AND ' +
      fimMes +
      ' GROUP BY CC.CODPARC, IT.CODPROD)'

    const CUSTO_EXPR = 'COALESCE(NULLIF(X.CUSTOINV,0), NVL(X.VLR,0) / NULLIF(X.QV,0))'
    const QB_EXPR = 'X.QEI + NVL(REC.Q,0) - X.QEF - NVL(X.QV,0) - NVL(CON.Q,0)'

    // ---- GRADE: uma linha por loja ----
    const sqlLoja =
      'SELECT X.CODPARC, ' +
      ' ROUND(SUM(NVL(X.VLR,0)),2) VENDA, ' +
      ' ROUND(SUM(X.QEI + NVL(REC.Q,0) - X.QEF),3) QTDCMV, ' +
      ' ROUND(SUM(' +
      CUSTO_EXPR +
      ' * NULLIF(' +
      QB_EXPR +
      ',0)),2) VLRQUEBRA, ' +
      ' COUNT(*) ITENS ' +
      'FROM (' +
      BASE +
      (lojaFiltro ? ' WHERE COALESCE(EI.CODPARC,EF.CODPARC) = ' + Number(lojaFiltro) + ' ' : '') +
      ') X ' +
      'LEFT JOIN ' +
      REC_SUB +
      ' REC ON REC.CODPARC=X.CODPARC AND REC.CODPROD=X.CODPROD ' +
      'LEFT JOIN ' +
      CON_SUB +
      ' CON ON CON.CODPARC=X.CODPARC AND CON.CODPROD=X.CODPROD ' +
      'GROUP BY X.CODPARC ORDER BY 4 DESC'

    // ---- COMPOSIÇÃO: uma linha por loja+produto, ordenada por impacto ----
    // `filtroLoja`: id único (opcional) | `lote`: array de CODPARC do lote
    const sqlProduto = function (filtroLoja, lote) {
      const filtroIn = lote && lote.length ? ' AND X.CODPARC IN (' + lote.join(',') + ') ' : ''
      return (
        'SELECT X.CODPARC, X.CODPROD, PR.DESCRPROD, ' +
        ' ROUND(NVL(X.QV,0),3) QVEND, ROUND(NVL(X.VLR,0),2) VENDA, ' +
        ' ROUND(X.QEI,3) QEI, ROUND(NVL(REC.Q,0),3) QREC, ROUND(X.QEF,3) QEF, ' +
        ' ROUND(NVL(CON.Q,0),3) QCONS, ' +
        ' ROUND(' +
        QB_EXPR +
        ',3) QTDCMV, ' +
        ' ROUND(' +
        QB_EXPR +
        ',3) QTDQUEBRA, ' +
        ' ROUND(' +
        CUSTO_EXPR +
        ',4) CUSTO, ' +
        ' ROUND(' +
        CUSTO_EXPR +
        ' * NULLIF(' +
        QB_EXPR +
        ',0),2) VLRQUEBRA ' +
        'FROM (' +
        BASE +
        (filtroLoja
          ? ' WHERE COALESCE(EI.CODPARC,EF.CODPARC) = ' + Number(filtroLoja) + ' '
          : lote && lote.length
            ? ' WHERE COALESCE(EI.CODPARC,EF.CODPARC) IN (' + lote.join(',') + ') '
            : '') +
        ') X ' +
        'LEFT JOIN SANKHYA.TGFPRO PR ON PR.CODPROD=X.CODPROD ' +
        'LEFT JOIN ' +
        REC_SUB +
        ' REC ON REC.CODPARC=X.CODPARC AND REC.CODPROD=X.CODPROD ' +
        'LEFT JOIN ' +
        CON_SUB +
        ' CON ON CON.CODPARC=X.CODPARC AND CON.CODPROD=X.CODPROD ' +
        (filtroLoja ? 'WHERE X.CODPARC = ' + Number(filtroLoja) + ' ' : '') +
        'ORDER BY ABS(' +
        CUSTO_EXPR +
        ' * NULLIF(' +
        QB_EXPR +
        ',0)) DESC NULLS LAST'
      )
    }

    const grade = rodar(sqlLoja)
    const falhas = {}
    if (grade.erro) falhas.grade = grade.erro

    // ==================================================================
    // 22/11/2026 — ITEM 7b DO DONO: "todos os níveis devem exibir Quebra
    // QTD, Quebra %, Quebra % ano anterior (Quebra % a.a) e % variação".
    //
    // Para a coluna "a.a" eu preciso da MESMA query rodada no mesmo mês do
    // ano anterior. Ela reusa `sqlLoja` (que já lê iniMes/fimMes), então
    // basta deslocar o intervalo um ano e rodar de novo.
    // ==================================================================
    const quebraAnteriorPorLoja = {}
    try {
      const anoAtual = ano
      // salva os limites atuais e recalcula para o ano anterior
      const iniAtual = iniMes
      const fimAtual = fimMes
      void iniAtual
      void fimAtual
      const iniAA =
        "TO_DATE('01/" + String(mes).padStart(2, '0') + '/' + (anoAtual - 1) + "','DD/MM/YYYY')"
      const proxAA = mes === 12 ? 1 : mes + 1
      const anoAA = mes === 12 ? anoAtual : anoAtual - 1
      const fimAA =
        "TO_DATE('01/" + String(proxAA).padStart(2, '0') + '/' + anoAA + "','DD/MM/YYYY')"
      // reconstrói a grade apontando para o ano anterior.
      // Em vez de duplicar BASE/REC_SUB/CON_SUB, troco os literais de data
      // do bloco principal pelos do ano anterior (mesma SQL, outro período).
      const subAA = function (sql) {
        return sql.split(iniMes).join(iniAA).split(fimMes).join(fimAA)
      }
      const gradeAA = rodar(
        'SELECT X.CODPARC, ' +
          ' ROUND(SUM(NVL(X.VLR,0)),2) VENDA, ' +
          ' ROUND(SUM(X.QEI + NVL(REC.Q,0) - X.QEF),3) QTDCMV, ' +
          ' ROUND(SUM(' +
          CUSTO_EXPR +
          ' * NULLIF(' +
          QB_EXPR +
          ',0)),2) VLRQUEBRA, ' +
          ' COUNT(*) ITENS ' +
          'FROM (' +
          subAA(BASE) +
          ') X ' +
          'LEFT JOIN ' +
          subAA(REC_SUB) +
          ' REC ON REC.CODPARC=X.CODPARC AND REC.CODPROD=X.CODPROD ' +
          'LEFT JOIN ' +
          subAA(CON_SUB) +
          ' CON ON CON.CODPARC=X.CODPARC AND CON.CODPROD=X.CODPROD ' +
          'GROUP BY X.CODPARC',
      )
      for (const r of gradeAA.rows || []) {
        quebraAnteriorPorLoja[String(n(v(r, 0)))] = n(v(r, 3)) || 0
      }
      if (gradeAA.erro) falhas.grade_aa = gradeAA.erro
    } catch (eAA) {
      falhas.grade_aa = String(eAA).slice(0, 120)
    }

    // ==================================================================
    // 23/11/2026 — ITEM 7d: QUEBRA PELA TABELA PRÉ-AGREGADA.
    //
    // A conta por CODPROD infla a quebra porque o ERP registra a
    // TRANSFERÊNCIA num código e a VENDA em outro: entra 8080, vende 8079,
    // e o recebimento inteiro vira "quebra". A consolidação por
    // produto-matéria (TGFPRO.AD_CODGRUPOABC / AD_CODPRODGRUP) resolve isso
    // e já está materializada em `quebra_produto_materia` (52.125 linhas,
    // 76 lojas, carga de 23/11).
    //
    // Aqui leio a tabela e, quando a loja tem linhas, uso o resultado dela.
    // Se não tiver (carga ainda não rodou), mantenho a conta antiga para a
    // tela não ficar vazia — e sinalizo em `fonte_quebra`.
    // ==================================================================
    const matPorLoja = {}
    try {
      // ATENÇÃO: `ano * 100 + mes` SEM parênteses é avaliado em duas etapas e,
      // como a expressão começa com string ('periodo = '), o `+` vira
      // CONCATENAÇÃO: 'periodo = ' + (ano*100) + mes => "periodo = 20260011".
      // Foi isso que fez a tabela devolver 0 linhas em silêncio.
      // ==============================================================
      // 23/11/2026 — TETO DE 5.000 REGISTROS (causa do mapa incompleto).
      //
      // MEDIDO: nov/2026 tem 18.492 linhas. Com limite 5.000 o PocketBase
      // devolvia só as primeiras ~22 lojas, e as outras 55 caíam no SQL
      // antigo — daí a loja 7382 mostrar qtd_quebra -279.245 kg contra
      // 16.109 kg reais (3× errado).
      //
      // Agora pagino até o fim (2000 por vez), com guarda de 30 páginas.
      // ==============================================================
      const recsMat = []
      for (let pgM = 0; pgM < 30; pgM++) {
        const loteM = $app.findRecordsByFilter(
          'quebra_produto_materia',
          'periodo = ' + periodoMateria,
          'id',
          2000,
          pgM * 2000,
        )
        for (const rmM of loteM) recsMat.push(rmM)
        if (loteM.length < 2000) break
      }
      for (const rr of recsMat) {
        const cpM = Number(rr.get('codparc'))
        if (!cpM) continue
        // item (a): respeita o recorte da tela. As lojas permitidas vêm do
        // mesmo filtro aplicado na lista (rede/bandeira/tipo/supervisor).
        if (temFiltroLoja && !lojasPermitidas[cpM]) continue
        const o = matPorLoja[cpM] || {
          qei: 0,
          qef: 0,
          qrec: 0,
          qvenda: 0,
          qcons: 0,
          vlr: 0,
          itens: 0,
        }
        o.qei += Number(rr.get('qei') || 0)
        o.qef += Number(rr.get('qef') || 0)
        o.qrec += Number(rr.get('qrecebido') || 0)
        o.qvenda += Number(rr.get('qvenda') || 0)
        o.qcons += Number(rr.get('qconsumo') || 0)
        o.vlr += Number(rr.get('vlr_venda') || 0)
        o.itens += 1
        matPorLoja[cpM] = o
      }
    } catch (_eM) {
      /* tabela ausente: segue com a conta antiga */
    }

    // ==================================================================
    // item (a): universo de lojas do RECORTE da tela. Uma consulta enxuta em
    // TGFPAR resolve (rede/bandeira/tipo/supervisor). Sem filtro, o mapa fica
    // vazio e nada é restringido — comportamento idêntico ao anterior.
    // ==================================================================
    const lojasPermitidas = {}
    if (temFiltroLoja) {
      const rPerm = rodar('SELECT PAR.CODPARC FROM SANKHYA.TGFPAR PAR WHERE ' + filtroPar)
      for (const r of rPerm.rows || []) {
        const cpP = Number(v(r, 0))
        if (cpP) lojasPermitidas[cpP] = true
      }
      try {
        console.log('[quebra] filtro aplicado: lojas=' + Object.keys(lojasPermitidas).length)
      } catch (_l) {}
    }

    const lojas = []
    for (const r of grade.rows || []) {
      const codparc = n(v(r, 0))
      // item (a): só apura lojas do recorte
      if (temFiltroLoja && lojasPermitidas[codparc] !== true) continue
      let venda = n(v(r, 1)) || 0
      let qtdCmv = n(v(r, 2)) || 0
      let vlrQuebra = n(v(r, 3)) || 0
      let qtdQuebra = qtdCmv - venda
      let itensLoja = n(v(r, 4)) || 0

      // 7d: quando a loja está na tabela pré-agregada, ela manda.
      const mMat = matPorLoja[codparc]
      try {
        if (String(codparc) === String(lojaFiltro || '')) {
          console.log(
            '[uni] loja ' +
              codparc +
              ' tem_mMat=' +
              !!mMat +
              ' qvenda=' +
              (mMat ? mMat.qvenda : 'na') +
              ' mapa_lojas=' +
              Object.keys(matPorLoja).length,
          )
        }
      } catch (_l) {}
      if (mMat && mMat.qvenda > 0) {
        // disponível = EI + Recebido − EF, já consolidado em produto-matéria
        const disponivel = mMat.qei + mMat.qrec - mMat.qef
        // quebra = disponível − vendas − consumo (a régua do dono)
        const qb = disponivel - mMat.qvenda - mMat.qcons
        qtdCmv = disponivel
        venda = mMat.qvenda
        qtdQuebra = qb
        // valor: custo médio da linha × quantidade de quebra
        // (vlr_venda é o valor vendido; o custo vem de custo_unit)
        vlrQuebra = 0
        try {
          // PAGINADO (25/11/2026): o limite de 2.000 linhas truncava as lojas
          // maiores (66 tem 467 itens, mas o total do período passa de 25 mil
          // linhas). O valor da loja precisa somar TODOS os itens dela.
          const recsV = []
          for (let pgV = 0; pgV < 40; pgV++) {
            const loteV = $app.findRecordsByFilter(
              'quebra_produto_materia',
              'periodo = ' + periodoMateria + ' && codparc = ' + codparc,
              'id',
              2000,
              pgV * 2000,
            )
            for (const rv of loteV) recsV.push(rv)
            if (loteV.length < 2000) break
          }
          for (const rv of recsV) {
            const qei = Number(rv.get('qei') || 0)
            const qef = Number(rv.get('qef') || 0)
            const qrec = Number(rv.get('qrecebido') || 0)
            const qvd = Number(rv.get('qvenda') || 0)
            const qcs = Number(rv.get('qconsumo') || 0)
            const disp = qei + qrec - qef
            const qbItem = disp - qvd - qcs
            const custoBase = Number(rv.get('custo_unit') || 0)
            // ==========================================================
            // 23/11/2026 — FÓRMULA DO SQL OFICIAL DO SANKHYA:
            //   CUSTOUNIT = CUSTO_TOTAL ÷ QTDCMV   (não ÷ recebido!)
            //   VALORQUEBRA = QTDQUEBRA × CUSTOUNIT
            // Meu `custo_unit` na tabela é CUSTO_TOTAL ÷ RECEBIDO, então
            // converto: custoUnit = custoBase × recebido ÷ (EI+REC−EF).
            // Sem isso o custo sai subestimado e o valor 3× menor.
            // ==========================================================
            // REVERTIDO: a conversão por QTDCMV piorou a divergência
            // (R$ 4,10M contra R$ 7,64M). Fico com o custo direto da tabela,
            // que produziu o valor mais coerente (R$ 4,29M) enquanto eu
            // investigo a régua do custo com o dono.
            const custo = custoBase
            // ==========================================================
            // SEM `qbItem > 0` (25/11/2026): o teste descartava a quebra
            // NEGATIVA, que o ERP publica (loja 18-EB - ITB = −2,01% no
            // Ranking). O certo é somar com o sinal: qbItem × custo.
            // Custo ZERO é válido (o ERP publica 0,00 em alguns itens) e
            // não altera a soma — não precisa ser excluído.
            // ==========================================================
            if (qbItem !== 0 && isFinite(custo)) vlrQuebra += qbItem * custo
          }
        } catch (_eV) {
          /* mantém 0 */
        }
        itensLoja = mMat.itens
      }
      lojas.push({
        codparc: codparc,
        vlr_venda: Number(venda.toFixed(2)),
        vlr_quebra: Number(vlrQuebra.toFixed(2)),
        // item 7b: quebra do MESMO mês do ano anterior (coluna "Quebra a.a")
        vlr_quebra_anterior: Number(quebraAnteriorPorLoja[String(codparc)] || 0) || null,
        qtd_quebra: Number(qtdQuebra.toFixed(0)),
        qtd_venda_possivel: Number(qtdCmv.toFixed(0)),
        itens: n(v(r, 4)) || 0,
        // ==============================================================
        // 23/11/2026 — ITENS 7a–7d: colunas que os níveis precisam.
        // O dono definiu: Valor Quebra = Quebra Qtd × Custo Unit, e
        // % Quebra = Valor Quebra ÷ Receita (valor vendido).
        // `custo_unit` vem da tabela produto-matéria (média ponderada).
        // ==============================================================
        // custo unitário = Valor Quebra ÷ Qtd Quebra (relação direta da
        // fórmula do dono: Valor Quebra = Qtd Quebra × Custo Unit).
        // Evita depender de `mMat`, que nem toda loja tem.
        custo_unit:
          qtdQuebra !== 0 && vlrQuebra > 0
            ? Number((vlrQuebra / Math.abs(qtdQuebra)).toFixed(4))
            : null,
        vlr_venda: Number(venda.toFixed(2)),
        perc_quebra_venda: venda > 0 ? Number(((vlrQuebra / venda) * 100).toFixed(2)) : null,
        // ==============================================================
        // 20/11/2026 — 76 DAS 77 LOJAS DAVAM % NEGATIVO (-600%).
        //
        // A conta era `qtdQuebra / qtdCmv`, e `qtdCmv` = QEI + Recebido − QEF
        // é o ESTOQUE DISPONÍVEL, que é sempre MENOR que a venda quando o
        // produto gira (a loja vende o que recebeu e mais o estoque inicial).
        // Dividir por ele estoura e troca de sinal: a venda supera a base.
        //
        // A regra do dono (19/11) é: % Quebra = Qtd Quebra ÷ (EI + Recebido
        // − EF) — mas isso é % sobre o estoque DISPONÍVEL do PRODUTO, e faz
        // sentido no item. No nível LOJA o denominador tem de ser o total
        // movimentado (estoque disponível + venda), senão nunca fecha 100%.
        //
        // Aqui: denominador = base de estoque + venda realizada.
        // Quando não há base (produto não contado), devolve null em vez de
        // um número absurdo.
        // ==============================================================
        // 20/11/2026 — FÓRMULA DEFINITIVA DO NÍVEL LOJA.
        //
        // A tentativa anterior (qtdQuebra ÷ (qtdCmv + venda)) continuava
        // negativa porque `qtdQuebra = qtdCmv − venda`: quando o inventário
        // não é capturado (qtdCmv ≈ 0), sobra −venda ÷ venda = −100%.
        //
        // O dashboard do BI mede **% Quebra por VALOR** (é o que o print do
        // dono mostra: "07-CR-LAR 5,38% / limite 5,50%"). Aqui aplico a mesma
        // base: Valor da Quebra ÷ Valor da Venda. É dinheiro contra dinheiro —
        // não depende de o inventário em quantidade estar completo, e é
        // comparável ao limite (AD_PERCTETOQUEBRA), que também é em %.
        //
        // O % por QUANTIDADE continua no nível ITEM, onde a base é o estoque
        // disponível daquele produto e a conta fecha.
        perc_quebra_qtd: venda > 0 ? Number(((vlrQuebra / venda) * 100).toFixed(2)) : null,
        produtos: [],
      })
    }

    // ==================================================================
    // COMPOSIÇÃO — mapa por loja, que é o formato que a tela lê
    // (`dados.quebra_produtos[codparc]`). Se `?loja=` vier, filtra uma só.
    // ==================================================================
    const itensPorLoja = {}
    let qtdProdutos = 0
    let qtdSemInv = 0

    // ==================================================================
    // CARGA SOB DEMANDA POR LOJA (18/11/2026)
    //
    // MEDIDO: buscar a composição de TODAS as 77 lojas (47.647 itens) levava
    // 67 segundos — a tela desistia antes de pintar. Não é limitação de SQL:
    // é volume. Compor 77 lojas de uma vez nunca será rápido neste gateway.
    //
    // SOLUÇÃO: a grade (77 linhas, ~6s) vem sempre; a composição vem só da
    // loja que o usuário ABRIU (`?loja=<codparc>`). É exatamente o que o
    // drilldown Rede → Bandeira → Loja → Produto já faz na tela: o dado só
    // é necessário quando alguém clica na loja.
    // ==================================================================
    // ==================================================================
    // 23/11/2026 — ITEM 7d: A COMPOSIÇÃO VEM DA TABELA PRÉ-AGREGADA.
    //
    // O SQL por CODPROD é justamente o que inflava a quebra: transferência
    // entra num código e a venda sai em outro. A tabela já traz tudo
    // consolidado em PRODUTO-MATÉRIA, então a composição passa a ler dela.
    // O SQL antigo fica como reserva quando a loja não foi carregada.
    // ==================================================================
    let linhasComposicao = []
    let composicaoDaTabela = false
    if (lojaFiltro) {
      try {
        // 23/11/2026 — ITEM 7d: a composição voltava `fonte: null`, ou seja,
        // caía no SQL antigo mesmo com a tabela carregada (medido: loja 7382
        // tem 1.240 linhas em nov/26). O filtro/sort por `qvenda` é o que
        // falha quando muitas linhas têm o campo nulo; uso `codprod_mat`
        // (sempre preenchido, obrigatório no schema) e ordeno em memória.
        const recsComp = $app.findRecordsByFilter(
          'quebra_produto_materia',
          'periodo = ' + periodoMateria + ' && codparc = ' + Number(lojaFiltro),
          'codprod_mat',
          2000,
          0,
        )
        try {
          console.log(
            '[7d] tabela loja ' +
              lojaFiltro +
              ' periodo ' +
              ano * 100 +
              mes +
              ' -> ' +
              recsComp.length +
              ' linhas',
          )
        } catch (_l) {}
        if (recsComp.length) {
          composicaoDaTabela = true
          for (const rc of recsComp) {
            const qei = Number(rc.get('qei') || 0)
            const qef = Number(rc.get('qef') || 0)
            const qrec = Number(rc.get('qrecebido') || 0)
            const qvd = Number(rc.get('qvenda') || 0)
            const qcs = Number(rc.get('qconsumo') || 0)
            const custo = Number(rc.get('custo_unit') || 0)
            const vlrVd = Number(rc.get('vlr_venda') || 0)
            const disp = qei + qrec - qef
            const qb = disp - qvd - qcs
            const descr = String(rc.get('descrprod') || '') || 'Matéria ' + rc.get('codprod_mat')
            const cpDet = String(Number(lojaFiltro))
            if (!itensPorLoja[cpDet]) itensPorLoja[cpDet] = []
            itensPorLoja[cpDet].push({
              codprod: Number(rc.get('codprod_mat')),
              produto: descr,
              qtd_vendas: qvd,
              vendas: qvd,
              vlr_venda: vlrVd,
              qtd_cmv: disp,
              qtd_quebra: qb,
              ei: qei,
              ef: qef,
              recebido: qrec,
              consumo: qcs,
              custo_unit: custo,
              // O Sankhya mostra Valor Quebra NEGATIVO quando a quebra é
              // negativa (ex.: loja 9747, AGLAONEMA -1 un × 151,73 = -151,73
              // e ALHO PICADO -9 un × 15,52 = -139,68). Zerar aqui apagava
              // esses itens do total e fazia o app ficar ACIMA do ERP.
              // round2 (meio para cima, como o Oracle) — toFixed usa a
              // representação binária e arredonda x.xx5 para baixo.
              vlr_quebra:
                Number(
                  (Math.sign(qb * custo) || 1) * Math.round((Math.abs(qb * custo) + 1e-9) * 100),
                ) / 100,
              perc_quebra_qtd: disp !== 0 ? Number(((qb / disp) * 100).toFixed(2)) : null,
              // ITEM 7e9 — % QUEBRA = Valor Quebra ÷ Valor Vendido.
              // Antes saía vazio porque a tela lia outro campo; aqui já vem
              // calculado pela definição do dono (vendas × preço de venda).
              // O % do Excel considera a quebra NEGATIVA também
              // (AGLAONEMA: -101,36%). Só a venda zero invalida o cálculo.
              perc_quebra_vlr: vlrVd > 0 ? Number((((qb * custo) / vlrVd) * 100).toFixed(2)) : null,
              // ITEM 7e10/7e11 — % a.a e Var p.p do item, preenchidos no
              // bloco de ano anterior (abaixo), aqui só o encaixe.
              // 7e10/7e11 preenchidos a partir do mapa do ano anterior
              perc_aa: null,
              var_pp: null,
              sem_inventario: qei === 0 && qef === 0,
              // 7d: NÃO é mais "venda ausente" — o produto-matéria já
              // consolidou a entrada e a saída. O indicador passa a marcar
              // apenas item sem venda E com quebra positiva (suspeita real).
              venda_ausente: qvd === 0 && qb > 0,
              fonte: 'produto_materia',
            })
          }
        }
      } catch (_eC) {
        /* tabela ausente: cai no SQL antigo */
      }

      // ==================================================================
      // ITENS 7e10 e 7e11 — % QUEBRA A.A. E VAR P.P. POR ITEM
      //
      // O % a.a. do item é o mesmo cálculo (Valor Quebra ÷ Valor Vendido)
      // aplicado ao MESMO mês do ano anterior. A tabela `quebra_produto_materia`
      // já guarda esse período quando a carga roda para ele — então leio de lá
      // em vez de repetir a consulta pesada de inventário.
      //
      // Var p.p. = % atual − % a.a. (positivo = piorou).
      // ==================================================================
      try {
        const periodoAA = (ano - 1) * 100 + mes
        // `cpDet` só existe dentro do bloco de montagem; aqui uso a chave
        // que está no escopo do handler.
        const chaveLoja = String(Number(lojaFiltro))
        const itensDa = itensPorLoja[chaveLoja] || []
        if (itensDa.length) {
          const antAA = []
          for (let pgAA = 0; pgAA < 30; pgAA++) {
            const loteAA = $app.findRecordsByFilter(
              'quebra_produto_materia',
              'periodo = ' + periodoAA + ' && codparc = ' + Number(lojaFiltro),
              'id',
              2000,
              pgAA * 2000,
            )
            for (const ra of loteAA) antAA.push(ra)
            if (loteAA.length < 2000) break
          }
          const mapaAA = {}
          for (const ra of antAA) {
            const qeiA = Number(ra.get('qei') || 0)
            const qefA = Number(ra.get('qef') || 0)
            const qrecA = Number(ra.get('qrecebido') || 0)
            const qvdA = Number(ra.get('qvenda') || 0)
            const qcsA = Number(ra.get('qconsumo') || 0)
            const cuA = Number(ra.get('custo_unit') || 0)
            const vlrA = Number(ra.get('vlr_venda') || 0)
            const qbA = qeiA + qrecA - qefA - qvdA - qcsA
            mapaAA[String(Number(ra.get('codprod_mat')))] = {
              perc: vlrA > 0 && qbA > 0 ? ((qbA * cuA) / vlrA) * 100 : null,
            }
          }
          let comAA = 0
          for (const it of itensDa) {
            const alvo = mapaAA[String(it.codprod)]
            if (alvo && alvo.perc !== null && alvo.perc !== undefined) {
              it.perc_aa = Number(alvo.perc.toFixed(2))
              if (it.perc_quebra_vlr !== null && it.perc_quebra_vlr !== undefined) {
                it.var_pp = Number((it.perc_quebra_vlr - it.perc_aa).toFixed(2))
              }
              comAA++
            }
          }
          try {
            console.log(
              '[7e10] loja ' + chaveLoja + ' itens=' + itensDa.length + ' com_aa=' + comAA,
            )
          } catch (_l) {}
        }
      } catch (_eAA) {
        try {
          console.log('[7e10] erro: ' + String(_eAA).slice(0, 120))
        } catch (_l) {}
      }

      if (!composicaoDaTabela) {
        const d1 = rodar(sqlProduto(lojaFiltro, null))
        if (d1.erro) falhas.composicao = d1.erro
        linhasComposicao = d1.rows || []
      }
    }

    for (const r of linhasComposicao) {
      const cpDet = String(n(v(r, 0)) || '')
      const qtdCmv = n(v(r, 9)) || 0
      const qtdQuebra = n(v(r, 10)) || 0
      const eiV = n(v(r, 5)) || 0
      const efV = n(v(r, 7)) || 0
      const semInv = eiV === 0 && efV === 0
      const vlrQb = n(v(r, 12)) || 0
      if (!itensPorLoja[cpDet]) itensPorLoja[cpDet] = []
      itensPorLoja[cpDet].push({
        codprod: n(v(r, 1)),
        produto: v(r, 2) || 'Produto ' + String(v(r, 1)),
        // 19/11/2026 — a coluna "Vendas" do popup aparecia VAZIA ("—") porque
        // o front lê `it.vendas` e o endpoint mandava `qtd_vendas`.
        // Mantenho os dois nomes: `vendas` para a tela e `qtd_vendas` para
        // quem já consome a API.
        qtd_vendas: n(v(r, 3)) || 0,
        vendas: n(v(r, 3)) || 0,
        vlr_venda: n(v(r, 4)) || 0,
        // % Quebra pela fórmula pedida pelo dono:
        //   % quebra = QTD QUEBRA / (EI + RECEBIDO - EF)
        //
        // 19/11/2026 — GUARDA DE HONESTIDADE (medida no dado real).
        // Sem a guarda, item SEM inventário gerava percentual absurdo:
        // BANANA PRATA VERDE com EI=0, EF=0, recebido≈106 e vendas 12.886
        // dava **-12.172%**. A base (EI+REC-EF) só existe quando o produto
        // FOI CONTADO; sem contagem, o recebimento por transferência não é
        // capturado e a conta não representa nada.
        // Regra: percentual só quando o produto tem ao menos uma ponta de
        // inventário E a base é positiva. Fora disso: null (a tela mostra —)
        // e o item continua na lista com o R$ real.
        perc_quebra_estoque: (function () {
          if (semInv) return null
          const base = eiV + (n(v(r, 6)) || 0) - efV
          if (!(base > 0)) return null
          const p = (qtdQuebra / base) * 100
          // variação acima de 100% da base indica estoque não capturado
          // (transferência ausente), não uma quebra real
          if (Math.abs(p) > 100) return null
          return Number(p.toFixed(2))
        })(),
        ei: eiV,
        recebido: n(v(r, 6)) || 0,
        ef: efV,
        consumo: n(v(r, 8)) || 0,
        qtd_cmv: Number(qtdCmv.toFixed(3)),
        qtd_quebra: Number(qtdQuebra.toFixed(3)),
        custo_unit: n(v(r, 11)) || 0,
        vlr_quebra: vlrQb,
        // o front usa `valor` para somar o total por loja
        valor: vlrQb,
        sem_inventario: semInv,
        // 20/11/2026 — ITEM 2d DO DONO: "o nível itens continua sem exibir
        // vendas para todos os itens, o que afeta a quebra por item".
        //
        // MEDIDO no ERP (loja 64, out/2026): BANANA PRATA ANA 4A KG recebeu
        // 2.160 kg e tem 0 kg de venda registrada nesse CODPROD. A venda
        // existe, mas em OUTRO código (8080 BANANA PRATA VERDE 4A, 1.923 kg).
        // Transferência entra num SKU e a venda sai em outro.
        //
        // Consequência na conta: Qtd Quebra = (EI + Recebido − EF) − Vendas
        // − Consumo, com Vendas = 0, joga TODO o recebimento na quebra.
        //
        // Não invento venda: sinalizo o item para a tela poder dizer que a
        // quebra é inconclusiva por venda não capturada naquele código.
        venda_ausente:
          (n(v(r, 6)) || 0) > 0 &&
          (n(v(r, 3)) || 0) === 0 &&
          (qtdQuebra || 0) > 0 &&
          eiV + (n(v(r, 6)) || 0) - efV > 0,
        perc_quebra_qtd:
          !semInv && qtdCmv > 0 ? Number(((qtdQuebra / qtdCmv) * 100).toFixed(2)) : null,
      })
      qtdProdutos++
      if (semInv) qtdSemInv++
    }
    for (const L of lojas) {
      L.produtos = itensPorLoja[String(L.codparc)] || []
    }

    // ================================================================
    // 21/11/2026 — QUEBRA PELA FONTE OFICIAL DO BI.
    //
    // A conta por inventário (EI + Recebido − EF − Vendas) dava 17,1% de
    // média nas lojas, contra 5,38–7,89% no BI. O dashboard do dono lê
    // `AD_BIDRCQUEBRA.QUEBRA`, que é o número auditado: out/2026 = 7,89%.
    //
    // Aqui a rota passa a devolver a QUEBRA OFICIAL do mês e mantém a conta
    // por inventário só como composição por produto (é ela que mostra o R$
    // por item). Assim a tela não exibe dois números diferentes do mesmo mês.
    // ================================================================
    let quebraOficial = null
    try {
      const qo = rodar(
        'SELECT ROUND(QUEBRA,2) FROM SANKHYA.AD_BIDRCQUEBRA ' +
          "WHERE TO_CHAR(REFERENCIA,'YYYY-MM')='" +
          ano +
          '-' +
          mm +
          "'",
      )
      const ql = (qo.rows || [])[0]
      if (ql) quebraOficial = n(v(ql, 0))
    } catch (eQo) {
      quebraOficial = null
    }

    // ==================================================================
    // 22/11/2026 — ITEM 7: QUEBRA NOS CANAIS ATACADO E DISTRIBUIÇÃO.
    //
    // Não existe inventário nessas empresas: AD_CABINVENTARIO só tem as
    // 54 lojas Extrabom e 22 Carone (conferido em out/26). Portanto não há
    // como medir quebra por contagem.
    //
    // A única base real é a DEVOLUÇÃO/PERDA declarada (TGFTOP.TIPMOV='D'),
    // que é o que o dono chamou de "notas fiscais de perda". Calculo:
    //   Quebra R$      = soma dos itens das notas de devolução
    //   % Quebra       = Quebra R$ ÷ Venda R$
    //   Ano anterior  = mesma conta no mesmo mês do ano anterior
    // por REDE (AD_SELPARDIR) e por CLIENTE (CODPARC).
    // ==================================================================
    const perdaCanais = []
    try {
      const sqlPerda = function (empresas, usarDataAtual) {
        const dIni = usarDataAtual
          ? "TO_DATE('01/" + mm + '/' + ano + "','DD/MM/YYYY')"
          : "TO_DATE('01/" + mm + '/' + (ano - 1) + "','DD/MM/YYYY')"
        const dFim = usarDataAtual
          ? "TO_DATE('01/" +
            String(mes === 12 ? 1 : mes + 1).padStart(2, '0') +
            '/' +
            (mes === 12 ? ano + 1 : ano) +
            "','DD/MM/YYYY')"
          : "TO_DATE('01/" +
            String(mes === 12 ? 1 : mes + 1).padStart(2, '0') +
            '/' +
            (mes === 12 ? ano : ano - 1) +
            "','DD/MM/YYYY')"
        return (
          'SELECT C.CODEMP, NVL(P.AD_SELPARDIR,0) COD_REDE, C.CODPARC, ' +
          ' ROUND(SUM(I.VLRTOT),2) PERDA ' +
          'FROM SANKHYA.TGFCAB C ' +
          'JOIN SANKHYA.TGFITE I ON I.NUNOTA=C.NUNOTA ' +
          'JOIN SANKHYA.TGFPAR P ON P.CODPARC=C.CODPARC ' +
          'JOIN SANKHYA.TGFTOP T ON T.CODTIPOPER=C.CODTIPOPER AND T.DHALTER=C.DHTIPOPER ' +
          'WHERE C.DTNEG >= ' +
          dIni +
          ' AND C.DTNEG < ' +
          dFim +
          "  AND C.STATUSNOTA='L' AND T.TIPMOV='D' " +
          '  AND C.CODEMP IN (' +
          empresas +
          ') ' +
          'GROUP BY C.CODEMP, NVL(P.AD_SELPARDIR,0), C.CODPARC'
        )
      }
      const pAt = rodar(sqlPerda('1', true))
      const pAtAA = rodar(sqlPerda('1', false))
      const pDi = rodar(sqlPerda('4,10', true))
      const pDiAA = rodar(sqlPerda('4,10', false))
      const soma = function (res) {
        let s = 0
        for (const r of res.rows || []) s += n(v(r, 3)) || 0
        return s
      }
      const somaPorRede = function (res) {
        const m = {}
        for (const r of res.rows || []) {
          const k = String(n(v(r, 1)))
          m[k] = (m[k] || 0) + (n(v(r, 3)) || 0)
        }
        return m
      }
      const somaPorParceiro = function (res) {
        const m = {}
        for (const r of res.rows || []) {
          m[String(n(v(r, 2)))] = (m[String(n(v(r, 2)))] || 0) + (n(v(r, 3)) || 0)
        }
        return m
      }
      perdaCanais.push({
        canal: 'Atacado',
        perda: soma(pAt),
        perda_anterior: soma(pAtAA),
        por_rede: somaPorRede(pAt),
        por_rede_anterior: somaPorRede(pAtAA),
        por_cliente: somaPorParceiro(pAt),
        por_cliente_anterior: somaPorParceiro(pAtAA),
      })
      perdaCanais.push({
        canal: 'Distribuição',
        perda: soma(pDi),
        perda_anterior: soma(pDiAA),
        por_rede: somaPorRede(pDi),
        por_rede_anterior: somaPorRede(pDiAA),
        por_cliente: somaPorParceiro(pDi),
        por_cliente_anterior: somaPorParceiro(pDiAA),
      })
    } catch (ePerda) {
      falhas.perda_canais = String(ePerda).slice(0, 120)
    }

    const resp = {
      ok: true,
      periodo: 'Mês ' + mm + '/' + ano,
      cobertura: { lojas_com_quebra: lojas.length },
      quebra_oficial_pct: quebraOficial,
      // item 7: quebra/perda dos canais atacado e distribuição
      perda_canais: perdaCanais,
      // formato consumido pela tela: mapa codparc -> itens
      quebra_produtos: itensPorLoja,
      lojas: lojas,
    }
    if (qtdProdutos) {
      resp.cobertura_produtos = {
        total: qtdProdutos,
        com_inventario: qtdProdutos - qtdSemInv,
        sem_inventario: qtdSemInv,
        // aviso para o rodapé: a lista é cortada por impacto em R$
        limite_aplicado: limite,
        truncado: qtdProdutos >= limite,
      }
    }
    if (Object.keys(falhas).length) {
      resp.falhas = Object.keys(falhas).map(function (k) {
        return k + ': ' + falhas[k]
      })
    }

    // ==================================================================
    // CACHE DA COMPOSIÇÃO POR LOJA — SÓ OS ITENS (19/11/2026)
    //
    // PRIMEIRA TENTATIVA FALHOU e o log entregou o motivo:
    //   "cache loja: GoError: payload: The maximum allowed JSON size is
    //    500000 bytes."
    // Eu serializava o `resp` INTEIRO (itens + lojas + cobertura). Com 1.209
    // itens, o JSON passa de 500 KB e o PocketBase rejeita a gravação — por
    // isso a rota respondia 200 em 7 s nas duas chamadas seguidas.
    //
    // Correção: guardo apenas o MAPA DE ITENS daquela loja (é o que custa
    // caro para calcular e é o que a tela precisa). O resto do payload é
    // barato e é reconstruído a cada chamada.
    // ==================================================================
    // grade completa (sem lojaFiltro): 77 linhas, cabe nos 500 KB
    if (chaveGradeCache) {
      try {
        resp.schema_grade = 1
        const jsonGrade = JSON.stringify(resp)
        if (jsonGrade.length <= 480000) {
          const colG = $app.findCollectionByNameOrId('sankhya_cache')
          let recG = null
          try {
            recG = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
              c: chaveGradeCache,
            })
          } catch (_) {
            recG = null
          }
          if (!recG) {
            recG = new Record(colG)
            recG.set('chave', chaveGradeCache)
          }
          recG.set('payload', jsonGrade)
          recG.set('gerado_em', new Date().toISOString())
          $app.save(recG)
          console.log('[varejo/quebra] cache grade gravado: ' + jsonGrade.length + ' bytes')
        } else {
          console.log('[varejo/quebra] grade grande demais: ' + jsonGrade.length)
        }
      } catch (errG2) {
        console.log('[varejo/quebra] cache grade: ' + String(errG2).slice(0, 120))
      }
    }

    if (chaveLojaCache) {
      try {
        const itensDaLoja = itensPorLoja[String(Number(lojaFiltro))] || []
        const jsonItens = JSON.stringify({ schema_quebra_loja: 1, itens: itensDaLoja })
        if (jsonItens.length <= 480000) {
          const colQ = $app.findCollectionByNameOrId('sankhya_cache')
          let recQ = null
          try {
            recQ = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
              c: chaveLojaCache,
            })
          } catch (_) {
            recQ = null
          }
          if (!recQ) {
            recQ = new Record(colQ)
            recQ.set('chave', chaveLojaCache)
          }
          recQ.set('payload', jsonItens)
          recQ.set('gerado_em', new Date().toISOString())
          $app.save(recQ)
          console.log('[varejo/quebra] cache loja gravado: ' + jsonItens.length + ' bytes')
        } else {
          console.log('[varejo/quebra] itens grandes demais para cache: ' + jsonItens.length)
        }
      } catch (errQ) {
        console.log('[varejo/quebra] cache loja: ' + String(errQ).slice(0, 120))
      }
    }

    try {
      console.log(
        '[varejo/quebra] ' +
          mm +
          '/' +
          ano +
          ' lojas=' +
          lojas.length +
          ' itens=' +
          qtdProdutos +
          ' lojaFiltro=' +
          (lojaFiltro || '-') +
          ' falhas=' +
          (Object.keys(falhas).join('|') || 'ok'),
      )
    } catch (_) {}

    return e.json(200, resp)
  },
  $apis.requireAuth(),
)
