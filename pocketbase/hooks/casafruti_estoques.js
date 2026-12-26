// CASAFRUTI — ESTOQUES: carga + card/detalhe + resumo + cron
// CUSTO: casafruti_custo (CFSA_GET_CUS_MED_SEM_ICMS). Nunca AVG(CUSMED).
// DATA: inventario = ultima contagem de cada loja ate o mes.
// 08/12/2026: restaurada a rota de DETALHE (nivel 2 abria vazio apos reescrita).
// Rotas GET iguais nao podem coexistir: card e detalhe vivem no mesmo handler.
// Sem declaracao de topo (JSVM roda callbacks em pool separado).

routerAdd(
  'GET',
  '/backend/v1/casafruti/estoque-carga',
  (e) => {
    /**
     * SÓ ADMIN — 26/12/2026 (notificação "Atualização de estoque pode ser
     * disparada por qualquer usuário").
     * ===================================================================
     * ESTA ROTA ESTAVA ABERTA. Ela lê o ERP e GRAVA/APAGA em
     * `casafruti_estoque_periodo` (2 `$app.save` e 1 `$app.delete` no
     * handler), e não tinha uma única verificação de permissão: qualquer
     * sessão autenticada — inclusive um grupo sem nenhum módulo do Casafruti —
     * conseguia disparar a carga inteira. O `/api_gate` não cobre rota
     * `/backend/v1`: ele age em `onRecordsListRequest` /
     * `onRecordCreateRequest`, que são eventos de COLEÇÃO.
     *
     * MEDIDO em 26/12: 401 sem token (o PocketBase exige sessão para rotas do
     * app), mas com QUALQUER sessão válida passava.
     *
     * A régua é a mesma das rotas irmãs já protegidas (`/estoque-limpar`,
     * `/estoque-resumo`, `/estoque-agregado-backfill`): Admin do grupo ou
     * superusuário.
     */
    let ehAdmin = e.hasSuperuserAuth()
    if (!ehAdmin && e.auth) {
      try {
        const gid = e.auth.getString('grupo_id')
        if (gid) {
          const grupos = $app.findRecordsByFilter('grupos_permissao', 'id = {:gid}', '', 1, 0, {
            gid: gid,
          })
          if (grupos && grupos.length)
            ehAdmin = String(grupos[0].getString('nome')).trim() === 'Admin'
        }
      } catch (_) {}
    }
    if (!ehAdmin) throw new ForbiddenError('Acesso restrito ao Admin.')

    const q = e.requestInfo().query || {}
    const n = (v) => (v === null || v === undefined || v === '' ? 0 : Number(v) || 0)
    const anoC = n(q.ano) || new Date().getFullYear()
    const mesC = n(q.mes) || new Date().getMonth() + 1
    const empC = String(q.empresa || '').trim()
    const periodoC = String(anoC) + String(mesC).padStart(2, '0')

    let cred = null
    try {
      const cfg = $app.findFirstRecordByFilter(
        'integracoes_config',
        "integracao = 'sankhya_casafruti'",
      )
      if (cfg) {
        let cc = {}
        try {
          const s = cfg.getString('config')
          if (s) cc = JSON.parse(s)
        } catch (_) {}
        const limpo = function (v) {
          const t = String(v || '').trim()
          return t && t.indexOf('\u2022') === -1 ? t : ''
        }
        cred = {
          base_url: limpo(cc.base_url) || 'https://api.sankhya.com.br',
          x_token: limpo(cc.x_token) || limpo(cc.token),
          user: String(cc.user || '').trim(),
          password: limpo(cc.password),
        }
      }
    } catch (_) {}
    if (!cred || !cred.x_token) {
      return e.json(502, { ok: false, erro: 'Sankhya Casafruti nao configurado.' })
    }

    const edgeUrl = String($secrets.get('PGE_EDGE_URL') || '')
    const edgeSecret = String($secrets.get('PGE_PROXY_SECRET') || '')
    const rodarC = function (sql) {
      try {
        if (!edgeUrl || !edgeSecret) return { erro: 'proxy nao configurado' }
        const res = $http.send({
          url: edgeUrl,
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': edgeSecret },
          body: JSON.stringify({
            op: 'dbExplorer',
            empresa: 'casafruti',
            credenciais: cred,
            payload: {
              requestBody: {
                serviceName: 'DbExplorerSP.executeQuery',
                requestBody: { sql: sql },
              },
            },
          }),
          timeout: 300,
        })
        if (res.statusCode !== 200) return { erro: 'HTTP ' + res.statusCode }
        const dd = res.json || {}
        const rb = (dd.data && dd.data.responseBody) || {}
        if (rb.rows === undefined) return { erro: 'sem rows' }
        return { rows: rb.rows || [] }
      } catch (ec) {
        return { erro: String(ec).slice(0, 120) }
      }
    }

    const ultD = new Date(Date.UTC(anoC, mesC, 0)).getUTCDate()
    const ateC = String(ultD).padStart(2, '0') + '/' + String(mesC).padStart(2, '0') + '/' + anoC
    const deFx = n(q.de)
    const ateFx = n(q.ate)
    const filtroEmp = /^\d+$/.test(empC) ? ' AND K.CODEMP = ' + empC : ''
    /**
     * A FAIXA FILTRA A TABELA DE FORA — 20/12/2026.
     * =============================================
     * A subconsulta interna (K1/K2) calcula a DATA da contagem e NAO pode
     * receber a faixa: se recebesse, o MAX(DTCONTAGEM) de cada faixa seria
     * diferente e a loja ganharia datas divergentes por pedaco. A faixa vale
     * para o resultado (`C.CODPROD`), aplicada no WHERE.
     */
    const faixaSql = ''

    const sqlCarga =
      /**
       * CARGA TRAZ AS DUAS CONTAGENS — 18/12/2026 (TAREFA ESTOQUE).
       * ==========================================================
       * O DONO: "o card estoques deve exibir EST. DEPOIS quando a flag estiver
       * desmarcada, pois hoje considera EST. ANTES".
       *
       * CAUSA DE FUNDO: esta carga somava `SUM(C.QTDEST)` — sem separar
       * `SEQUENCIA` — e gravava `sequencia = 1` FIXO em toda linha. Então a
       * tabela local nunca teve o EST. DEPOIS: `qtd` era sempre o ANTES, e
       * todas as telas que leem dela (Estoques N1) repetiam esse número.
       *
       * No ERP: `TGFCTE.SEQUENCIA = 1` é o EST. ANTES e `= 2` é o DEPOIS,
       * já apurado pela contagem física. Agora as duas vêm na mesma passada,
       * e a gravação abaixo respeita a sequência de cada linha.
       */
      /**
       * AS DUAS SEQUÊNCIAS, DA MESMA CONTAGEM — 18/12/2026.
       * ==================================================
       * A primeira versão usava `DENSE_RANK ... ORDER BY CASE WHEN
       * SEQUENCIA=1 THEN 0 ELSE 1 END` e `RN = 1`: isso escolhia SEMPRE a
       * linha de sequência 1 e a sequência 2 nunca passava — a carga rodou,
       * apagou as 4.093 linhas da loja 1 e gravou ZERO (medido:
       * `gravados: 0`). Defeito meu, corrigido aqui antes de qualquer prova.
       *
       * Agora a janela acha a DATA da contagem (a maior DTCONTAGEM da
       * sequência 1, que é o EST. ANTES) e trago daquela data TODAS as
       * sequências. Assim ANTES e DEPOIS saem do mesmo inventário, e não de
       * contagens diferentes.
       */
      'SELECT C.CODEMP, C.DTCONTAGEM, C.CODPROD, NVL(C.SEQUENCIA,1) SEQ, ' +
      '  NVL(SUM(C.QTDEST),0) QTD, ' +
      '  NVL(CFSA_GET_CUS_MED_SEM_ICMS(C.CODPROD, C.DTCONTAGEM, C.CODEMP, NULL),0) CUSTO, ' +
      /**
       * GRUPO DO PRODUTO NA CARGA — 18/12/2026 (opção A, do dono).
       * A coleção TEM `codgrupo`/`codgrupai` desde a 0181, mas a carga nunca
       * os preenchia. Consequência: o detalhe local não sabia a que grupo cada
       * produto pertence, e o N2 agregado dele saía com UM grupo só, "(0)".
       * Com as colunas aqui, o nível 2 passa a montar os 12 grupos reais a
       * partir da MESMA fonte do N1 (que é o que faz N1 = N2).
       */
      '  NVL(MAX(GRU.CODGRUPOPROD),0) CODGRUPO, ' +
      '  NVL(MAX(GRUPAI.CODGRUPOPROD), NVL(MAX(GRU.CODGRUPOPROD),0)) CODGRUPAI ' +
      /**
       * A DATA TEM DE TER AS DUAS SEQUENCIAS — 20/12/2026 (item b).
       * ============================================================
       * ANTES: `MAX(CASE WHEN SEQUENCIA=1 THEN DTCONTAGEM END) OVER
       * (PARTITION BY CODEMP)`. Isso escolhia a ultima data que tinha o
       * EST. ANTES — e em 31/10/2026 a emp 6 so tem o ANTES. Resultado: a
       * linha do DEPOIS nao existia, a soma saia 0 e a loja desaparecia do
       * M.A (o "sem valores" que o dono viu).
       *
       * Medido no ERP: emp 6 em 31/10/2026 tem 4.501 linhas so de seq 1; o
       * ultimo DEPOIS dela e 27/10/2026 (R$ 981.207,20). A emp 7 nao tem
       * DEPOIS nem em 30/09 nem em 31/10.
       *
       * AGORA: a data e a maior que tenha AS DUAS sequencias. Uma linha por
       * loja (o GROUP BY e so por CODEMP), e o JOIN casa a data exata.
       */
      'FROM ( SELECT K.*, M.MAXDT ' +
      '  FROM TGFCTE K JOIN ( ' +
      '    SELECT K1.CODEMP, MAX(K1.DTCONTAGEM) MAXDT FROM TGFCTE K1 ' +
      "    WHERE K1.DTCONTAGEM <= TO_DATE('" +
      ateC +
      "','DD/MM/YYYY') " +
      (empC ? '      AND K1.CODEMP = ' + empC + ' ' : '') +
      '      AND K1.SEQUENCIA = 1 ' +
      /**
       * O `EXISTS (... SEQUENCIA = 2)` SAIU — 22/12/2026.
       * ================================================
       * A regra do dono (21/12/2026) e':
       *   SEQUENCIA = 1 -> ESTOQUE MENSAL (este card)
       *   SEQUENCIA > 1 -> CONTAGEM / INVENTARIO (card Inventario)
       *
       * O filtro exigia que a data tivesse TAMBEM uma linha de sequencia 2,
       * ou seja, obrigava a data a ser uma CONTAGEM. O card Estoques passava
       * a mostrar a contagem no lugar do fechamento mensal.
       *
       * MEDIDO na emp 1, 22/12/2026:
       *   com o EXISTS .... 10/11/2026 · 4.644 produtos · R$ 1.065.893,13
       *   sem o EXISTS .... 30/11/2026 · 5.020 produtos · R$   853.897,91
       * O 10/11 e' a contagem (tem par 1/2); o 30/11 e' o fechamento do mes,
       * que e' o que este card deve mostrar.
       *
       * Em 8 das 14 lojas a ultima data e' contagem e o numero exibido era o
       * da contagem: emp 6, 8, 9, 10, 11 e 12 (e emp 1 e 3 com contagem
       * depois do fechamento).
       */
      '    GROUP BY K1.CODEMP ' +
      '  ) M ON M.CODEMP = K.CODEMP AND M.MAXDT = K.DTCONTAGEM ' +
      ' ) C ' +
      'LEFT JOIN TGFPRO PRO ON PRO.CODPROD = C.CODPROD ' +
      'LEFT JOIN TGFGRU GRU ON GRU.CODGRUPOPROD = PRO.CODGRUPOPROD ' +
      'LEFT JOIN TGFGRU GRUPAI ON GRUPAI.CODGRUPOPROD = GRU.CODGRUPAI ' +
      'WHERE C.DTCONTAGEM = C.MAXDT ' +
      /**
       * SO AS SEQUENCIAS 1 E 2 — 20/12/2026 (medido na emp 7).
       * ======================================================
       * A emp 7 tem RECONTAGEM: 3.693 produtos aparecem com 3 valores de
       * SEQUENCIA na mesma data. Como a gravacao normaliza tudo o que nao e 2
       * para 1 (`seq`), a linha da sequencia 3 caia na MESMA chave da 1 e a
       * gravacao inteira era recusada com "codemp/codprod/periodo/sequencia
       * must be unique" — 4.730 linhas perdidas.
       *
       * O PGE exibe EST. ANTES (1) e EST. DEPOIS (2) em toda parte; a
       * recontagem nao entra em nenhuma tela. Filtrar aqui e o que mantem a
       * carga integra.
       */
      '  AND NVL(C.SEQUENCIA,1) IN (1,2) ' +
      (ateFx > 0 ? '  AND C.CODPROD > ' + deFx + ' AND C.CODPROD <= ' + ateFx + ' ' : '') +
      /**
       * NVL NO GROUP BY — 20/12/2026 (medido na emp 7).
       * ==============================================
       * `GROUP BY ... C.SEQUENCIA` separa NULL de 1; o SELECT projeta
       * `NVL(C.SEQUENCIA,1) SEQ`, entao as duas viram a MESMA chave e a
       * gravacao quebra com "codemp/codprod/periodo/sequencia must be
       * unique" (emp 7: 4.730 linhas, gravacao recusada).
       * Agrupar pelo NVL funde as duas na mesma linha — que e o correto,
       * porque NULL e 1 significam EST. ANTES.
       */
      'GROUP BY C.CODEMP, C.DTCONTAGEM, C.CODPROD, NVL(C.SEQUENCIA,1)'

    const normalizarData = function (v) {
      const s = String(v || '').trim()
      let m = s.match(/^(\d{2})(\d{2})(\d{4})/)
      if (m) return m[3] + '-' + m[2] + '-' + m[1]
      m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
      if (m) return m[1] + '-' + m[2] + '-' + m[3]
      return null
    }

    if (ateFx <= 0) {
      return e.json(400, {
        ok: false,
        erro: 'informe de e ate (faixas de codprod) — o PocketBase corta a escrita em 5000',
      })
    }

    let apagados = 0
    try {
      const fDel =
        "periodo = '" +
        periodoC +
        "' && codemp = " +
        empC +
        ' && codprod > ' +
        deFx +
        ' && codprod <= ' +
        ateFx
      for (let v = 0; v < 20; v++) {
        let lote = []
        try {
          lote = $app.findRecordsByFilter('casafruti_estoque_periodo', fDel, '', 500, 0)
        } catch (_) {
          break
        }
        if (!lote || !lote.length) break
        let ap = 0
        for (const rec of lote) {
          try {
            $app.delete(rec)
            ap++
            apagados++
          } catch (_) {}
        }
        if (!ap) break
      }
    } catch (_) {}

    const rFx = rodarC(sqlCarga)
    if (rFx.erro) return e.json(502, { ok: false, erro: 'carga: ' + rFx.erro })

    /**
     * CUSTO VEM DA BASE LOCAL, POR DATA — 19/12/2026 (bloco 1, do dono).
     * ===================================================================
     * O DONO PERGUNTOU (TAREFA ESTOQUE e): "por que, com a flag desmarcada,
     * o R\$ Estoque do card está diferente do valor/empresa na tela de
     * inventários no período? Ex: Rio 2".
     *
     * CAUSA MEDIDA (emp 8, inventário de 16/12/2026): card Estoques
     * R\$ 907.808,76 x Inventário EST. DEPOIS R\$ 935.859,87. Os dois lados
     * tinham os MESMOS 5.032 produtos — a diferença era CUSTO, em 63 deles.
     *
     * Em 16/12 houve entrada de NF que mudou a unidade (caixa -> unidade) e o
     * custo unitário saltou:
     *   prod 18421: R\$ 9,49033 (29/10)  ->  R\$ 102,70861 (16/12)
     *   prod 18440: R\$ 6,25583 (03/09)  ->  R\$ 150,14000 (16/12)
     *
     * A BASE `casafruti_custo` registrou o valor NOVO. A função
     * `CFSA_GET_CUS_MED_SEM_ICMS(produto, DTCONTAGEM, empresa)` devolveu o
     * valor ANTIGO mesmo recebendo a data da contagem. Ou seja: esta carga
     * era o ÚNICO ponto do PGE que não lia a base por data — e por isso o
     * card Estoques e o card Inventário nunca poderiam bater.
     *
     * AGORA: para a faixa carregada, leio `casafruti_custo` com
     * `data_ref <= data do inventário` (o MESMO critério do Inventário) e
     * sobrescrevo o custo que veio da função. A função fica só como recurso
     * para produto sem nenhum lançamento na base.
     */
    /**
     * FILTRO DE FAIXA EM `codprod` PARA A BASE — mesma faixa da carga.
     * Limite de expressões do PocketBase: cada faixa tem 2.500 códigos, então
     * uso `>=` e `<=` em vez de OR (o teto de 400 expressões devolve NADA).
     */
    const faixaCbFx = function (de, ate) {
      let f = ''
      if (ate > 0) f = ' && codprod > ' + de + ' && codprod <= ' + ate
      return f
    }
    const custoBaseFx = {}
    let custoBaseLidos = 0
    let custoBaseAchou = 0
    try {
      const tokCb = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
      const urlCb = String($secrets.get('PB_INSTANCE_URL') || '')
      /* data do inventário desta carga (a mesma que o SQL usou) */
      let dataInvFx = ''
      for (const row of rFx.rows || []) {
        const d = normalizarData(row[1])
        if (d && d > dataInvFx) dataInvFx = d
      }
      if (dataInvFx && tokCb && urlCb) {
        /**
         * A leitura é por FAIXA de codprod, igual à carga — sem isso eu
         * precisaria paginar 144 mil linhas.
         */
        const filtroCb =
          'codemp=' + empC + " && data_ref <= '" + dataInvFx + "'" + faixaCbFx(deFx, ateFx)
        let pgCb = 1
        while (pgCb <= 60) {
          const rCb = $http.send({
            url:
              urlCb +
              '/api/collections/casafruti_custo/records?perPage=1000&page=' +
              pgCb +
              '&sort=codprod,-data_ref&fields=codprod,cussemicm,data_ref&filter=' +
              encodeURIComponent(filtroCb),
            method: 'GET',
            headers: { Authorization: tokCb },
            timeout: 60,
          })
          const itCb = (rCb.json && rCb.json.items) || []
          if (!itCb.length) break
          for (const xCb of itCb) {
            const kCb = String(Number(xCb.codprod))
            /* ordenado por -data_ref: o primeiro é o mais recente até a data */
            if (custoBaseFx[kCb] === undefined) {
              custoBaseFx[kCb] = Number(xCb.cussemicm) || 0
              custoBaseAchou++
            }
          }
          custoBaseLidos += itCb.length
          if (itCb.length < 1000) break
          pgCb++
        }
      }
      try {
        console.log(
          '[estoque] custo base: faixa ' +
            deFx +
            '-' +
            ateFx +
            ' lidos=' +
            custoBaseLidos +
            ' produtos=' +
            custoBaseAchou,
        )
      } catch (_) {}
    } catch (eCb) {
      try {
        console.log('[estoque] custo base falhou: ' + String(eCb).slice(0, 110))
      } catch (_) {}
    }

    const colFx = $app.findCollectionByNameOrId('casafruti_estoque_periodo')
    let gravados = 0
    let valorTotal = 0
    let semCusto = 0
    let primeiroErro = null
    for (const row of rFx.rows || []) {
      const ce = n(row[0])
      const dt = normalizarData(row[1])
      const cp = n(row[2])
      const seq = n(row[3]) === 2 ? 2 : 1
      const qtd = n(row[4])
      /**
       * CUSTO: base local VENCE a função do ERP — 19/12/2026.
       * A base é a régua (diretiva do dono de 18/12) e é a MESMA fonte que o
       * card Inventário usa. A função fica só como recurso.
       */
      const custoDaFuncao = n(row[5])
      const custoNaBase = custoBaseFx[String(cp)]
      /**
       * PISO DE R$ 0,01 — 19/12/2026 (medido na emp 10).
       * ===============================================
       * A base `casafruti_custo` às vezes tem um lançamento de R$ 0,01 (o
       * placeholder de "sem custo") MAIS RECENTE que o custo real do produto.
       * Aceitar esse valor ao pé da letra derrubou 19 produtos da ARARUAMA
       * para R$ 0,01 e abriu R$ 3.487,35 de divergência com o Inventário.
       *
       * O Inventário, nesse caso, cai na função do ERP — e é o que faz o
       * número dele ser o certo. A carga passa a fazer o MESMO: valor <= 0,01
       * na base não é custo, é ausência de custo; a função decide.
       */
      const custo = custoNaBase !== undefined && custoNaBase > 0.01 ? custoNaBase : custoDaFuncao
      const codGrupoF = n(row[6])
      const codGrupoPaiF = n(row[7])
      const valor = Math.round(qtd * custo * 100) / 100
      /**
       * O AGREGADO CONTA SÓ O EST. DEPOIS — 18/12/2026.
       * Agora a carga grava as DUAS sequências (ANTES e DEPOIS). Se as duas
       * entrassem em `valorTotal`, o resumo do N1 dobraria. O número que a
       * tela exibe é o DEPOIS (contagem física), então é ele que acumula.
       */
      if (seq === 2) {
        if (qtd !== 0 && custo === 0) semCusto++
        valorTotal += valor
        gravados++
      }
      try {
        const rec = new Record(colFx)
        rec.set('codemp', ce)
        rec.set('periodo', periodoC)
        rec.set('data_ref', dt || '')
        rec.set('codprod', cp)
        rec.set('qtd', qtd)
        rec.set('custo', custo)
        rec.set('valor', valor)
        rec.set('tipo_estoque', 'inventario')
        rec.set('sequencia', seq)
        rec.set('codgrupo', codGrupoF)
        rec.set('codgrupai', codGrupoPaiF)
        $app.save(rec)
      } catch (ef) {
        if (!primeiroErro) primeiroErro = String(ef).slice(0, 160)
      }
    }

    /**
     * ACUMULA O AGREGADO DA FAIXA — 17/12/2026
     * ========================================
     * O resumo precisa de um número por loja, e somar 50 mil linhas na
     * LEITURA dá HTTP 504 (medido). Aqui, na CARGA, os valores já estão em
     * memória — então cada faixa grava o seu pedaço e o resumo vira uma soma
     * de 8 pedaços por loja.
     *
     * `por_faixa` guarda {de-ate: {v,i,s}} e `faixas` lista quais já foram
     * contadas. Recarregar a mesma faixa SUBSTITUI o pedaço, nunca soma duas
     * vezes.
     */
    try {
      const colAg = $app.findCollectionByNameOrId('casafruti_estoque_agregado')
      const chaveF = deFx + '-' + ateFx
      let recAg = null
      try {
        recAg = $app.findFirstRecordByFilter(
          'casafruti_estoque_agregado',
          "periodo = '" + periodoC + "' && codemp = " + empC + " && tipo_estoque = 'inventario'",
        )
      } catch (_) {}
      const novoAg = recAg || new Record(colAg)

      let mapaF = {}
      try {
        const s = String(novoAg.getString('por_faixa') || '')
        if (s) mapaF = JSON.parse(s) || {}
      } catch (_) {
        mapaF = {}
      }
      mapaF[chaveF] = {
        v: Math.round(valorTotal * 100) / 100,
        i: gravados,
        s: semCusto,
      }

      /**
       * RECONTA DO DETALHE EM VEZ DE ACUMULAR PEDAÇOS — 18/12/2026.
       * ========================================================
       * TAREFA ESTOQUE do dono: "os níveis do card estoques devem exibir EST.
       * DEPOIS quando a flag estiver desmarcada".
       *
       * O MECANISMO ANTIGO: cada faixa de CODPROD somava o seu pedaço e o
       * total era a soma de todos os pedaços em `por_faixa`. Ele quebrou duas
       * vezes na mesma tarde:
       *  · a carga mudou de régua (sequência 1 → 2) e os pedaços antigos
       *    continuaram no dicionário, somando números de duas réguas;
       *  · uma faixa recarregada depois de uma reconstrução deixava o mapa
       *    inconsistente.
       * MEDIDO: a reconstrução gravava R$ 563.064,13 (certo) e a carga
       * seguinte devolvia o agregado para R$ 1.065.893,13.
       *
       * AGORA a carga não acumula nada: ela LÊ o que acabou de gravar em
       * `casafruti_estoque_periodo` (só a sequência 2) e grava a soma no
       * agregado. O detalhe é a fonte da verdade — é ele que o N2 e o N4
       * somam —, então N1 FECHA com N2 por construção, e não por coincidência
       * de pedaços que se somam certo.
       *
       * Custo: algumas leituras locais por faixa (paginado, indexado). É a
       * mesma leitura que a reconstrução já faz.
       */
      let somaV = 0
      let somaI = 0
      let somaS = 0
      let dataAg = ''
      try {
        let pgAg = 1
        while (pgAg <= 60) {
          const loteAg = $app.findRecordsByFilter(
            'casafruti_estoque_periodo',
            "periodo = '" + periodoC + "' && codemp = " + empC + ' && sequencia = 2',
            '',
            500,
            (pgAg - 1) * 500,
          )
          if (!loteAg || !loteAg.length) break
          for (const L of loteAg) {
            somaV += Number(L.getFloat('valor')) || 0
            somaI += 1
            if (!dataAg) {
              const dL = String(L.getString('data_ref') || '')
              if (dL) dataAg = dL
            }
          }
          if (loteAg.length < 500) break
          pgAg++
        }
      } catch (_) {
        /* sem leitura: mantém o acumulado por faixa como recurso */
        somaV = 0
        somaI = 0
        for (const kf of Object.keys(mapaF)) {
          somaV += Number(mapaF[kf].v) || 0
          somaI += Number(mapaF[kf].i) || 0
          somaS += Number(mapaF[kf].s) || 0
        }
      }

      novoAg.set('periodo', periodoC)
      novoAg.set('codemp', Number(empC) || 0)
      novoAg.set('tipo_estoque', 'inventario')
      novoAg.set('valor', Math.round(somaV * 100) / 100)
      novoAg.set('itens', somaI)
      novoAg.set('linhas_sem_custo', somaS)
      novoAg.set(
        'data_ref',
        dataAg || String((rFx.rows && rFx.rows[0] && normalizarData(rFx.rows[0][1])) || ''),
      )
      /* `por_faixa` não é mais a fonte do total: fica zerado e `faixas` marca
         que o número veio do detalhe, para nenhuma leitura antiga somar pedaço. */
      novoAg.set('faixas', 'detalhe')
      novoAg.set('por_faixa', '{}')
      $app.save(novoAg)
    } catch (eag) {
      try {
        console.log('[carga] agregado falhou: ' + String(eag).slice(0, 90))
      } catch (_) {}
    }

    return e.json(200, {
      ok: true,
      periodo: periodoC,
      empresa: empC,
      faixa: deFx + '-' + ateFx,
      apagados: apagados,
      linhas: (rFx.rows || []).length,
      gravados: gravados,
      linhas_sem_custo: semCusto,
      valor_total: Math.round(valorTotal * 100) / 100,
      erro_gravacao: primeiroErro,
    })
  },
  $apis.requireAuth(),
)

// ESTOQUES: sem `empresa` -> CARD; com `empresa` -> DETALHE (niveis 2/3/4)
routerAdd(
  'GET',
  '/backend/v1/casafruti/estoques',
  (e) => {
    const q = e.requestInfo().query || {}
    const n = (v) => (v === null || v === undefined || v === '' ? 0 : Number(v) || 0)
    const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100
    const empRaw = String(q.empresa || '').trim()
    /**
     * NOME DA LOJA — ABREVIADO DO DONO, 25/12/2026.
     * =============================================
     * O DONO: "o nome das empresas/lojas CASAFRUTI em todas as grades/telas/
     * filtros devem exibir o nome abreviado na tela 'cadastro lojas'".
     *
     * ESTE MAPA ERA FIXO e trazia nomes LONGOS e inconsistentes com o resto
     * do app ("PRAIA DE ITAPARICA", "CAMPOS DOS GOYTACAZES", "CONDE DE
     * BONFIM"). Agora:
     *   abreviado (loja_abreviado) → nome do ERP (loja_tipo) → 'LOJA N'
     * Nunca o código solto nem 'EMPRESA N'.
     */
    const NOMES = (function () {
      const m = {}
      try {
        const rsA = $app.findRecordsByFilter(
          'loja_abreviado',
          "empresa = 'casafruti' && bandeira = 'CASAFRUTI'",
          'codigo',
          200,
          0,
        )
        for (const rA of rsA || []) {
          const ce = rA.getInt('codigo')
          const ab = String(rA.getString('abreviado') || '').trim()
          if (ce && ab) m[ce] = ab
        }
      } catch (_eA) {
        try {
          console.log('[estoques] abreviado falhou: ' + String(_eA).slice(0, 120))
        } catch (_) {}
      }
      try {
        const rsL = $app.findRecordsByFilter('casafruti_loja_tipo', 'codemp > 0', 'codemp', 200, 0)
        for (const rL of rsL || []) {
          const ce = rL.getInt('codemp')
          if (!m[ce]) {
            const no = String(rL.getString('loja') || '').trim()
            if (no) m[ce] = no
          }
        }
      } catch (_) {}
      return m
    })()

    if (!/^\d+$/.test(empRaw)) {
      // ---------------- CARD ----------------
      const ano = n(q.ano) || new Date().getFullYear()
      const mes = n(q.mes) || new Date().getMonth() + 1
      const tipo = String(q.tipo_estoque || 'inventario') === 'atual' ? 'atual' : 'inventario'
      /**
       * SALDO ATUAL DIRETO DO ERP — 09/12/2026
       * ======================================
       * Lê `TGFEST` online, na hora, com a MESMA régua do nível 2:
       *   valor = ESTOQUE × CFSA_GET_CUS_MED_SEM_ICMS(produto, hoje, empresa)
       *
       * Devolve o MESMO formato do resumo local (`mapa`, `porEmp`, `total`,
       * `sem_custo`…) para o resto da rota não precisar saber de onde veio.
       * `null` quando o ERP não responde — aí a rota cai na cópia gravada.
       *
       * Exclusão dos grupos que não compõem estoque aplicada aqui também:
       * 140000 (SERVICOS), 150000 (DEPESAS) e 160000 (ATIVO FIXO) e seus
       * filhos — ordem do dono no item c.
       */
      const lerSaldoAtualErp = function () {
        try {
          const tokE = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
          const edgeE = String($secrets.get('PGE_EDGE_URL') || '')
          /**
           * SECRET DO PROXY — o nome é `PGE_PROXY_SECRET`
           * ===========================================
           * As outras rotas deste arquivo usam esse nome; eu havia escrito
           * `PGE_EDGE_SECRET`, que não existe — a chamada sairia com header
           * vazio e o proxy recusaria.
           */
          const secE = String($secrets.get('PGE_PROXY_SECRET') || '')
          /**
           * CREDENCIAL DO SANKHUA — LIDA COMO STRING JSON
           * =============================================
           * MEDIDO em produção: `[estoque] ERP nao chamado: edge=ok cred=ok
           * xtoken=FALTA`.
           *
           * CAUSA: o campo `config` desta coleção é TEXTO com JSON dentro; o
           * `.get('config')` devolve o wrapper do Go, e `cred.x_token` vinha
           * `undefined`. As outras rotas deste arquivo já faziam o parse
           * correto (`getString` + `JSON.parse`) — esta, não.
           *
           * Também removo a máscara (`•`): token salvo mascarado não é token.
           */
          const credE = (function () {
            try {
              const limpoE = function (v) {
                const t = String(v || '').trim()
                return t && t.indexOf('\u2022') === -1 ? t : ''
              }
              const rr = $app.findRecordsByFilter(
                'integracoes_config',
                'integracao = "sankhya_casafruti"',
                '',
                1,
                0,
              )
              if (!rr || !rr.length) return null
              let cc = {}
              try {
                const s = rr[0].getString('config')
                if (s) cc = JSON.parse(s)
              } catch (_) {}
              return {
                base_url: limpoE(cc.base_url) || 'https://api.sankhya.com.br',
                x_token: limpoE(cc.x_token) || limpoE(cc.token),
                user: String(cc.user || '').trim(),
                password: limpoE(cc.password),
              }
            } catch (_) {
              return null
            }
          })()
          void tokE
          if (!edgeE || !credE || !credE.x_token) {
            /* DIAGNÓSTICO: sem isto, a falha é silenciosa e o card usa a cópia */
            try {
              console.log(
                '[estoque] ERP nao chamado: edge=' +
                  (edgeE ? 'ok' : 'FALTA') +
                  ' cred=' +
                  (credE ? 'ok' : 'FALTA') +
                  ' xtoken=' +
                  (credE && credE.x_token ? 'ok' : 'FALTA'),
              )
            } catch (_) {}
            return null
          }
          const sqlE =
            'SELECT E.CODEMP, ' +
            '  ROUND(SUM(NVL(E.ESTOQUE,0) * NVL(CFSA_GET_CUS_MED_SEM_ICMS(' +
            'E.CODPROD, TRUNC(SYSDATE), E.CODEMP, NULL),0)),2) VALOR, ' +
            '  COUNT(*) ITENS, ' +
            '  SUM(CASE WHEN NVL(E.ESTOQUE,0) <> 0 ' +
            '    AND NVL(CFSA_GET_CUS_MED_SEM_ICMS(E.CODPROD, TRUNC(SYSDATE), E.CODEMP, NULL),0) <= 0.01 ' +
            '    THEN 1 ELSE 0 END) SEM_CUSTO ' +
            /**
             * MESMA BASE DO DETALHE E DO N2 — 18/12/2026 (TAREFA ESTOQUE).
             * ==========================================================
             * O DONO: "N1 e N2 do card estoques estão divergentes".
             *
             * Mesmo depois de excluir o grupo 150000 no agregado, o N1 do tipo
             * `atual` seguia com 4.792 itens contra 4.673 do N2 e R$ 180.568
             * a mais. A diferença estava AQUI, na consulta que monta o mapa do
             * saldo atual:
             *
             *  · `JOIN TGFPRO` — produto de TGFEST sem cadastro em TGFPRO era
             *    DESCARTADO aqui e MANTIDO no detalhe/N2 (que usam LEFT JOIN).
             *    O N1 contava menos itens e o N2 mais.
             *  · o filtro olhava só `G.CODGRUPOPROD` e `G.CODGRUPAI` (o grupo
             *    DO PRODUTO). O detalhe exclui também pelo `CODGRUPAI` quando o
             *    produto está pendurado direto num pai excluído.
             *
             * Agora as três leituras usam a MESMA regra: LEFT JOIN e os dois
             * níveis de exclusão. Era a última fonte de divergência entre
             * N1, N2 e N3 no tipo `atual`.
             */
            'FROM TGFEST E ' +
            'LEFT JOIN TGFPRO P ON P.CODPROD = E.CODPROD ' +
            'LEFT JOIN TGFGRU G ON G.CODGRUPOPROD = P.CODGRUPOPROD ' +
            'WHERE E.CODEMP IN (1,3,4,6,7,8,9,10,11,12,13,14) ' +
            '  AND (G.CODGRUPOPROD IS NULL OR G.CODGRUPOPROD NOT IN ' +
            '       (130300, 140000, 150000, 160000)) ' +
            '  AND (G.CODGRUPAI IS NULL OR G.CODGRUPAI NOT IN ' +
            '       (130300, 140000, 150000, 160000)) ' +
            'GROUP BY E.CODEMP ORDER BY E.CODEMP'
          const resE = $http.send({
            url: edgeE,
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': secE },
            body: JSON.stringify({
              op: 'dbExplorer',
              empresa: 'casafruti',
              credenciais: credE,
              payload: {
                requestBody: {
                  serviceName: 'DbExplorerSP.executeQuery',
                  requestBody: { sql: sqlE },
                },
              },
            }),
            timeout: 180,
          })
          if (resE.statusCode !== 200) return null
          const corpoE = resE.json || {}
          const rbE = (corpoE.data && corpoE.data.responseBody) || {}
          const linhasE = rbE.rows || []
          if (!linhasE.length) return null
          const mapaE = {}
          const porEmpE = {}
          let totalE = 0
          let semCE = 0
          let nE = 0
          const dataHoje = new Date().toISOString().slice(0, 10)
          for (const lE of linhasE) {
            const ceE = String(Number(lE[0]) || 0)
            if (ceE === '0') continue
            const vE = Number(lE[1]) || 0
            mapaE[ceE] = vE
            porEmpE[ceE] = {
              valor: vE,
              data: dataHoje,
              itens: Number(lE[2]) || 0,
              sem_custo: Number(lE[3]) || 0,
              /**
               * ORIGEM DO SALDO ATUAL — 24/12/2026.
               * ===================================
               * O ramo `atual` montava este objeto SEM `origem`. A lista
               * "todos os estoques" le `origem` para escrever o rotulo da
               * coluna e, sem o campo, caia no padrao `'contagem'` — a linha
               * do saldo de hoje aparecia como "contagem", que e' outra coisa.
               * Agora sai `'atual'` e a tela mostra "saldo do dia".
               */
              origem: 'atual',
            }
            totalE += vE
            semCE += Number(lE[3]) || 0
            nE++
          }
          return {
            mapa: mapaE,
            porEmp: porEmpE,
            total: nE ? r2(totalE) : null,
            sem_custo: semCE,
            valor_negativo: 0,
            qtd_negativa: 0,
            fonte: 'erp',
          }
        } catch (errE) {
          try {
            console.log('[estoque] saldo atual ERP falhou: ' + String(errE).slice(0, 120))
          } catch (_) {}
          return null
        }
      }
      const lerResumo = function (aAlvo, mAlvo, t) {
        const per = String(aAlvo) + String(mAlvo).padStart(2, '0')
        const mapa = {}
        const porEmp = {}
        /** valor e itens so dos sem custo, por loja — item c do Estoque */
        const semPorEmp = {}
        let total = 0
        let nq = 0
        let semC = 0
        let valNeg = 0
        let qtdNeg = 0
        /**
         * N1 PASSA A LER O AGREGADO — 18/12/2026 (opção C, do dono).
         * ======================================================
         * O DONO: "N1 = SOMA DOS GRUPOS DE N2; N2 = SOMA DOS SUBGRUPOS DE N3;
         * N3 = SOMA DOS PRODUTOS DE N4 ... O custo nasce em N4 -> N1".
         *
         * CAUSA MEDIDA: o N1 lia `casafruti_estoque_resumo`, que vem de uma
         * agregação SQL própria sobre TGFCTE; o N2 soma `casafruti_estoque_
         * periodo` (1 linha por produto). As duas fontes divergiam e o N1
         * saía EXATAMENTE 2x o N2 em 10 das 11 lojas (medido: emp1
         * 2.131.786,78 x 1.065.893,39; emp3,4,6,9,10,12,13 idem; CD RJ = 1x).
         * O `itens` dobrava na mesma proporção (9.288 x 4.644).
         *
         * AGORA: o N1 lê `casafruti_estoque_agregado`, alimentado pela PRÓPRIA
         * carga que grava `casafruti_estoque_periodo` — mesma fonte do N2, logo
         * N1 = soma de N2 por construção, que é a régua do dono.
         *
         * Fallback: competência antiga sem agregado continua lendo o resumo,
         * para nenhuma tela ficar vazia. Vale só para `inventario`; o saldo
         * `atual` não é gravado no agregado (a carga grava inventário).
         */
        if (t === 'inventario') {
          let somaAg = 0
          let itensAg = 0
          let semAg = 0
          let nAg = 0
          let datasAg = 0
          try {
            /**
             * UMA LOJA POR VEZ — 18/12/2026.
             * `$app.findRecordsByFilter` dentro desta rota lancava excecao e
             * caia sempre no fallback (medido: nenhum log, total dobrado). O
             * padrao que funciona no resto do projeto e o
             * `findFirstRecordByFilter` por chave, entao aqui faco o laco das
             * empresas com ele — 12 consultas indexadas, custo desprezivel.
             */
            /* RECREIO (7) fora — encerrou em 31/03/2026 (dono, 26/12/2026) */
            const EMPS_AG = [1, 3, 4, 6, 8, 9, 10, 11, 12, 13, 14]
            /* ultimo dia da competencia pedida — teto da reserva do historico */
            const fimDoMesHist = new Date(Date.UTC(ano, mes, 0)).toISOString().slice(0, 10)
            const linhasAg = []
            for (const empAg of EMPS_AG) {
              try {
                /**
                 * O N1 LE O HISTORICO POR DATA — 22/12/2026 (PENDENCIA 1+2).
                 * =================================================================
                 * O agregado antigo e' uma linha por (loja, competencia) e a
                 * data dele vinha da CONTAGEM. O historico tem uma linha por
                 * (loja, DATA, tipo) — entao aqui tomo, para a competencia
                 * pedida, a MAIOR data de `tipo_estoque = 'mensal'`, que pela
                 * regra do dono (21/12/2026) e' o FECHAMENTO MENSAL.
                 *
                 * MEDIDO (emp 1, 22/12/2026): mensal 30/11 = 5.020 produtos e
                 * R$ 853.897,91; a contagem de 10/11 dava 4.709 e R$ 576.292,22.
                 * O card mostrava a contagem.
                 *
                 * Reserva: se o historico nao tiver a competencia, cai no
                 * agregado antigo — nenhuma tela fica vazia.
                 */
                let recAg = null
                try {
                  const histL = $app.findRecordsByFilter(
                    'casafruti_estoque_hist',
                    "periodo = '" + per + "' && codemp = " + empAg + " && tipo_estoque = 'mensal'",
                    '-data_ref',
                    1,
                    0,
                  )
                  if (histL && histL.length) {
                    const h = histL[0]
                    /* OBJETO SIMPLES, NAO `new Record` — 22/12/2026: o laco
                       abaixo so' chama getInt/getFloat/getString. */
                    const _vv = h.getFloat('valor')
                    const _ii = h.getInt('itens')
                    const _dd = h.getString('data_ref')
                    const _ee = h.getInt('codemp')
                    recAg = {
                      origem: h.getString('tipo_estoque') || 'mensal',
                      getInt: function (k) {
                        return k === 'codemp' ? _ee : k === 'itens' ? _ii : 0
                      },
                      getFloat: function (k) {
                        return k === 'valor' ? _vv : 0
                      },
                      getString: function (k) {
                        return k === 'data_ref' ? _dd : k === 'tipo_estoque' ? 'inventario' : ''
                      },
                    }
                  }
                } catch (_) {}
                if (!recAg) {
                  /**
                   * SEM FECHAMENTO -> ZERA, NAO CAI EM CONTAGEM.
                   * =========================================
                   * DECISAO DO DONO 24/12/2026 (opcao A, ao pe da letra):
                   * "Loja sem fechamento exibe valor ZERADO na soma do card e
                   * no N1 naquele mes. O numero passa a ser so o que tem
                   * fechamento real, mas NAO exclui a loja — ate para
                   * identificar lojas que precisam de tratamento de fechamento
                   * mensal."
                   *
                   * ANTES (e era o defeito): quando a competencia nao tinha
                   * `mensal`, esta reserva pegava a ULTIMA data do historico
                   * — que e' uma CONTAGEM — e o card somava contagem como se
                   * fosse fechamento. MEDIDO em 24/12/2026, varrendo 2025 e
                   * 2026: 20 casos, R$ 19,3 Mi. Os piores: mai/2025 com 8 de
                   * 11 lojas (97,3% do total) e jun/2025 com 9 de 11 (90,4%).
                   *
                   * AGORA: a loja ENTRA no consolidado com valor 0, itens 0 e
                   * `origem='sem_fechamento'`, para o dono ver na tela QUAIS
                   * lojas estao sem fechamento naquele mes. Nao some da lista,
                   * nao entra na soma com valor de contagem.
                   */
                  recAg = {
                    origem: 'sem_fechamento',
                    getInt: function (k) {
                      return k === 'codemp' ? empAg : 0
                    },
                    getFloat: function () {
                      return 0
                    },
                    getString: function (k) {
                      return k === 'data_ref' ? '' : ''
                    },
                  }
                }
                if (!recAg) {
                  try {
                    recAg = $app.findFirstRecordByFilter(
                      'casafruti_estoque_agregado',
                      "periodo = '" +
                        per +
                        "' && codemp = " +
                        empAg +
                        " && tipo_estoque = 'inventario'",
                    )
                  } catch (_) {}
                }
                if (recAg) linhasAg.push(recAg)
              } catch (_) {}
            }
            try {
              console.log('[estoque] N1 agregado linhas=' + linhasAg.length + ' per=' + per)
            } catch (_) {}
            for (const recAg of linhasAg) {
              const itAg = {
                origem: recAg.origem || 'mensal',
                codemp: recAg.getInt('codemp'),
                valor: recAg.getFloat('valor'),
                itens: recAg.getInt('itens'),
                linhas_sem_custo: recAg.getInt('linhas_sem_custo'),
                data_ref: recAg.getString('data_ref'),
              }
              const ceAg = String(itAg.codemp)
              const vAg = Number(itAg.valor) || 0
              mapa[ceAg] = vAg
              porEmp[ceAg] = {
                valor: vAg,
                data: itAg.data_ref || null,
                itens: Number(itAg.itens) || 0,
                sem_custo: Number(itAg.linhas_sem_custo) || 0,
                /** 'fechamento' quando a data vem de seq=1 pura; 'contagem'
                 *  quando a competencia ainda nao fechou (mes corrente) e a
                 *  linha e' a ultima contagem — 22/12/2026. */
                origem: itAg.origem || 'mensal',
              }
              somaAg += vAg
              itensAg += Number(itAg.itens) || 0
              semAg += Number(itAg.linhas_sem_custo) || 0
              semPorEmp[ceAg] = { valor: 0, itens: Number(itAg.linhas_sem_custo) || 0 }
              if (itAg.data_ref) datasAg++
              nAg++
            }
          } catch (_) {
            nAg = 0
          }
          /**
           * SÓ ACEITO AGREGADO COMPLETO. Se alguma loja ficou sem pedaço, a
           * soma sairia MENOR que a verdade — e número menor com cara de
           * válido é pior que número antigo. Nesse caso cai no resumo.
           */
          /**
           * A GUARDA NAO PODE EXIGIR LOJA SEM DADO — 18/12/2026.
           * Eu exigia `data_ref` em TODAS as lojas do agregado. A loja 14
           * (CONDE DE BONFIM) tem registro com `itens=0` e sem data, e por
           * isso a condicao nunca fechava: caia no resumo dobrado.
           * O que importa e ter valor e itens — data ausente numa loja sem
           * movimento nao invalida a soma.
           */
          /**
           * LOJA COM AGREGADO ZERADO CAI NA BASE LOCAL — 20/12/2026 (item b).
           * CAUSA MEDIDA: a carga escolhia a maior DTCONTAGEM com SEQUENCIA=1
           * e em 31/10/2026 a emp 6 nao tinha a SEQUENCIA=2 (EST. DEPOIS); o
           * ultimo DEPOIS dela e 27/10/2026. Sem DEPOIS a soma sai 0 e a loja
           * sumia do M.A. A carga foi corrigida; aqui fica a rede para as
           * competencias ja gravadas: recontar da base local, mesma fonte.
           */
          for (const kZ of Object.keys(porEmp)) {
            const dZ = porEmp[kZ] || {}
            if (Number(dZ.valor) > 0 || Number(dZ.itens) > 0) continue
            try {
              let somaZ = 0
              let somaSemZ = 0
              let itZ = 0
              let semZ = 0
              let dataZ = ''
              let pgZ = 1
              while (pgZ <= 40) {
                let loteZ = []
                try {
                  loteZ = $app.findRecordsByFilter(
                    'casafruti_estoque_periodo',
                    "periodo = '" +
                      per +
                      "' && codemp = " +
                      kZ +
                      " && sequencia = 2 && tipo_estoque = 'inventario'",
                    '',
                    500,
                    (pgZ - 1) * 500,
                  )
                } catch (_) {
                  loteZ = []
                }
                if (!loteZ.length) break
                for (const LZ of loteZ) {
                  somaZ += Number(LZ.getFloat('valor')) || 0
                  itZ += 1
                  if (!(Number(LZ.getFloat('custo')) > 0.01) && Number(LZ.getFloat('qtd')) > 0) {
                    semZ += 1
                    somaSemZ += Number(LZ.getFloat('valor')) || 0
                  }
                  if (!dataZ) {
                    const dz = String(LZ.getString('data_ref') || '')
                    if (dz) dataZ = dz
                  }
                }
                if (loteZ.length < 500) break
                pgZ++
              }
              if (itZ > 0) {
                const vz = Math.round(somaZ * 100) / 100
                mapa[kZ] = vz
                porEmp[kZ] = { valor: vz, data: dataZ || null, itens: itZ, sem_custo: semZ }
                semPorEmp[kZ] = { valor: Math.round(somaSemZ * 100) / 100, itens: semZ }
                somaAg += vz
                itensAg += itZ
                semAg += semZ
                nAg++
                try {
                  console.log(
                    '[estoque] loja ' +
                      kZ +
                      ' recontada da base local per=' +
                      per +
                      ' valor=' +
                      vz +
                      ' itens=' +
                      itZ,
                  )
                } catch (_) {}
              }
            } catch (_) {}
          }
          /**
           * LOJA SEM FECHAMENTO FICA NA LISTA — DECISAO DO DONO 24/12/2026.
           * =================================================================
           * O dono (opcao A): "nao exclui a loja — ate para identificar lojas
           * que precisam de tratamento de fechamento mensal".
           *
           * ANTES (18/12/2026): este bloco apagava do consolidado qualquer
           * loja com itens=0 E valor=0, para o rodape nao anunciar "12 lojas"
           * numa competencia com 11. Com a nova regra, a loja sem fechamento
           * TEM valor 0 de proposito, e apaga-la esconderia exatamente o que o
           * dono quer enxergar.
           *
           * AGORA: so' sai a loja que nao tem NADA — nem valor, nem itens, nem
           * a marca de sem_fechamento. A que esta sem fechamento permanece.
           */
          for (const kZero of Object.keys(porEmp)) {
            const dZero = porEmp[kZero] || {}
            const ehSemFech = String(dZero.origem || '') === 'sem_fechamento'
            if (!ehSemFech && !(Number(dZero.itens) > 0) && !(Number(dZero.valor) > 0)) {
              delete porEmp[kZero]
              delete mapa[kZero]
              somaAg -= Number(dZero.valor) || 0
              itensAg -= Number(dZero.itens) || 0
              semAg -= Number(dZero.sem_custo) || 0
              nAg--
            }
          }
          /**
           * VALOR E ITENS SO DOS SEM CUSTO — uma passada, item c do Estoque.
           * A `casafruti_estoque_resumo` grava `linhas_sem_custo = 0` no tipo
           * inventario em TODAS as lojas (medido), entao a contagem tem de sair
           * do detalhe local, com a regua do Inventario: custo <= R$ 0,01 E
           * qtd > 0. Medido: emp1 46, emp3 29, emp4 7 — identico ao N1 do
           * Inventario do mesmo periodo.
           */
          {
            for (const kSm2 of Object.keys(porEmp)) {
              try {
                let vsm = 0
                let ism = 0
                let pgs = 1
                while (pgs <= 40) {
                  let lotes = []
                  try {
                    lotes = $app.findRecordsByFilter(
                      'casafruti_estoque_periodo',
                      "periodo = '" +
                        per +
                        "' && codemp = " +
                        kSm2 +
                        " && sequencia = 2 && tipo_estoque = 'inventario' && custo <= 0.01 && qtd > 0",
                      '',
                      500,
                      (pgs - 1) * 500,
                    )
                  } catch (_) {
                    lotes = []
                  }
                  if (!lotes.length) break
                  for (const Ls of lotes) {
                    vsm += Number(Ls.getFloat('valor')) || 0
                    ism += 1
                  }
                  if (lotes.length < 500) break
                  pgs++
                }
                semPorEmp[kSm2] = { valor: Math.round(vsm * 100) / 100, itens: ism }
                if (porEmp[kSm2]) porEmp[kSm2].sem_custo = ism
              } catch (_) {}
            }
            try {
              const amostra = []
              for (const kSm3 of Object.keys(semPorEmp))
                amostra.push(kSm3 + ':' + semPorEmp[kSm3].itens)
              console.log('[estoque] sem custo per=' + per + ' ' + amostra.join(' '))
            } catch (_) {}
          }
          /**
           * BASTA TER LOJA — NAO EXIGE ITENS — decisao do dono 24/12/2026.
           * =================================================================
           * A guarda era `nAg > 0 && itensAg > 0`. Com a regra "loja sem
           * fechamento entra zerada", uma competencia em que NENHUMA loja
           * fechou teria `itensAg = 0` — e o agregado inteiro seria
           * descartado, caindo no resumo antigo (que soma contagem, que e'
           * justamente o que o dono nao quer).
           *
           * AGORA basta haver loja no agregado: se todas estao sem fechamento,
           * o total e' R$ 0,00 e a lista mostra as lojas para tratamento.
           */
          if (nAg > 0) {
            try {
              console.log(
                '[estoque] N1 pelo agregado per=' +
                  per +
                  ' lojas=' +
                  nAg +
                  ' valor=' +
                  Math.round(somaAg * 100) / 100,
              )
            } catch (_) {}
            return {
              mapa: mapa,
              porEmp: porEmp,
              total: Math.round(somaAg * 100) / 100,
              sem_custo: semAg,
              sem_por_emp: semPorEmp,
              valor_negativo: 0,
              qtd_negativa: 0,
            }
          }
          /** sem agregado completo: limpa e segue para o resumo */
          for (const kLimpa of Object.keys(mapa)) delete mapa[kLimpa]
          for (const kLimpa2 of Object.keys(porEmp)) delete porEmp[kLimpa2]
        }
        try {
          const tok = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
          const url = String($secrets.get('PB_INSTANCE_URL') || '')
          const r = $http.send({
            url:
              url +
              '/api/collections/casafruti_estoque_resumo/records?perPage=200&filter=' +
              encodeURIComponent('periodo="' + per + '" && tipo_estoque="' + t + '"'),
            method: 'GET',
            headers: { Authorization: tok },
            timeout: 45,
          })
          for (const it of (r.json && r.json.items) || []) {
            const ce = String(it.codemp)
            const v = Number(it.valor) || 0
            mapa[ce] = v
            porEmp[ce] = {
              valor: v,
              data: it.data_ref || null,
              itens: Number(it.itens) || 0,
              /**
               * PRODUTOS SEM CUSTO POR LOJA — item l.b (08/12/2026)
               * =================================================
               * O filtro "Só sem custo" precisa agir também no NÍVEL 1, onde a
               * linha é uma LOJA. Sem esse contador, não há como saber quais
               * lojas têm produto sem custo — e o filtro não teria o que fazer.
               */
              sem_custo: Number(it.linhas_sem_custo) || 0,
            }
            total += v
            nq++
            semC += Number(it.linhas_sem_custo) || 0
            valNeg += Number(it.valor_negativo) || 0
            qtdNeg += Number(it.qtd_negativa) || 0
          }
        } catch (_) {}
        return {
          mapa: mapa,
          porEmp: porEmp,
          total: nq ? r2(total) : null,
          sem_custo: semC,
          valor_negativo: r2(valNeg),
          qtd_negativa: qtdNeg,
        }
      }
      /**
       * SALDO ATUAL NÃO TEM PERÍODO — item l.b (08/12/2026)
       * =================================================
       * O DONO: "Saldo atual está vazio" (print). O card pedia o período do
       * filtro (202611) também para o saldo atual, mas o TGFEST é o retrato de
       * AGORA: a carga grava na competência CORRENTE (202612).
       *
       * Resultado: `tipo_estoque=atual` devolvia `null` e o card mostrava "—".
       * Aqui, quando o tipo é `atual`, consultamos a competência de HOJE.
       */
      /**
       * SALDO ATUAL CONSULTADO ONLINE NO ERP — decisão do dono 09/12/2026
       * =================================================================
       * O DONO: "prefiro que o estoque atual seja consultado online no ERP
       * Sankhya Casafruti".
       *
       * Por isso `tipo=atual` NÃO lê mais a tabela local. A consulta é feita
       * no `TGFEST` na hora, com a mesma régua do nível 2
       * (`ESTOQUE × CFSA_GET_CUS_MED_SEM_ICMS`), e devolve o mesmo formato.
       *
       * A tabela local continua existindo para o FECHAMENTO (que é foto de um
       * dia e não pode ser recalculada depois). Se o ERP não responder, caio
       * nela — nunca mostro "—" por indisponibilidade momentânea.
       */
      const hojeC = new Date()
      let vMes = null
      /* hora da leitura do saldo atual e TTL usado — vão na resposta */
      let lidoEm = null
      let ttlMinAtual = null
      /**
       * CACHE DE 10 MIN DO SALDO ATUAL — decisão do dono 09/12/2026
       * ==========================================================
       * O DONO: "sim, cachear".
       *
       * MEDIDO: a consulta online no ERP leva ~19,7 s (TGFEST com a função de
       * custo por linha). O número é fresco, mas cada abertura de tela pagava
       * esse tempo de novo, mesmo com o usuário só trocando de nível.
       *
       * Aqui a resposta do ERP fica gravada em `sankhya_cache` por 10 MINUTOS.
       * Dentro da janela a tela abre instantânea; depois disso, a próxima
       * abertura paga o ERP e renova. `&forcar=1` ignora o cache (gatilho de
       * conferência, mesmo padrão das outras rotas).
       *
       * O cache guarda o mapa por loja, não só o total: os níveis 2 e 3 e o
       * filtro de lojas continuam funcionando sem nova ida ao ERP.
       */
      if (tipo === 'atual') {
        /* v2 — 18/12/2026: a v1 guardava o total com JOIN TGFPRO e grupo do produto sem o 2o filtro */
        const CHAVE_CACHE_ATUAL = 'casafruti_estoque_atual_v2'
        /**
         * SALDO ATUAL VAI SEMPRE AO ERP — DECISÃO DO DONO 22/12/2026 (item 4)
         * ===================================================================
         * O DONO: "N1 atual deve ir sempre ao ERP (saldo do momento)".
         *
         * Antes o tipo `atual` servia copia de ate 60 min (`&ttl=30`), o que
         * contradiz a propria definicao do card: `atual` e' o saldo de AGORA.
         *
         * O cache continua sendo GRAVADO (serve de historico e de base para
         * o aquecimento), mas o tipo `atual` NAO o consome: toda abertura
         * consulta `TGFEST` na hora.
         *
         * MEDIDO (22/12/2026): ERP frio 14,5-54,6 s; o custo esta' na
         * `CFSA_GET_CUS_MED_SEM_ICMS`, que sozinha leva 13,9 s dos 14,5 s.
         * Tirar a funcao (so' quantidade) cai para 1,4 s, MAS o valor em R$
         * divergiria: medido contra a base local, R$ -3.473,77 (emp 1),
         * -488,49 (emp 6) e +5.014,64 (emp 11). A funcao e' a regua oficial
         * do custo, entao ela FICA.
         */
        /**
         * `atual` NAO tem mais TTL: saldo do momento e' sempre ERP (22/12/2026).
         * O parametro `&ttl=` continua aceito e ignorado para nao quebrar
         * chamadas antigas da tela.
         */
        const ttlMin = 0
        const TTL_MS = ttlMin * 60 * 1000
        ttlMinAtual = ttlMin
        let doCache = null
        /**
         * `atual` NUNCA le o cache (decisao do dono 22/12/2026).
         * A condicao fica explicita em vez de depender do TTL: se alguem
         * reintroduzir um TTL maior, o saldo do momento continua correto.
         */
        if (ttlMin > 0 && String(q.forcar || '') !== '1') {
          try {
            const recC = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
              c: CHAVE_CACHE_ATUAL,
            })
            if (recC) {
              const txtC = recC.getString('payload')
              if (txtC) {
                const objC = JSON.parse(txtC)
                const quandoC = Date.parse(String(objC && objC.quando))
                if (quandoC && Date.now() - quandoC < TTL_MS) {
                  doCache = objC.dados || null
                  lidoEm = String(objC.quando)
                }
              }
            }
          } catch (_) {}
        }
        if (doCache && doCache.total !== null && doCache.total !== undefined) {
          vMes = doCache
        } else {
          vMes = lerSaldoAtualErp()
          if (vMes) {
            /**
             * HORA DA LEITURA vai junto — pedido do dono 09/12/2026
             * ===================================================
             * "colocar um aviso discreto na tela dizendo a hora em que o dado
             * foi lido ('saldo de 20:03'), para ninguém achar que é deste
             * segundo".
             *
             * Gravo `quando` no cache e devolvo `lido_em` na resposta. A tela
             * exibe formatado em BRT. Nunca é a hora do relógio do navegador.
             */
            lidoEm = new Date().toISOString()
            try {
              let recG = null
              try {
                recG = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
                  c: CHAVE_CACHE_ATUAL,
                })
              } catch (_) {}
              if (!recG) {
                const colG = $app.findCollectionByNameOrId('sankhya_cache')
                recG = new Record(colG)
                recG.set('chave', CHAVE_CACHE_ATUAL)
              }
              recG.set('payload', JSON.stringify({ quando: lidoEm, dados: vMes }))
              recG.set('gerado_em', lidoEm)
              $app.save(recG)
            } catch (_) {}
          } else {
            /* ERP fora: usa a última cópia gravada (competência de hoje) */
            vMes = lerResumo(hojeC.getFullYear(), hojeC.getMonth() + 1, 'atual')
          }
        }
      } else {
        vMes = lerResumo(ano, mes, tipo)
      }
      let vMA = { mapa: {}, total: null }
      let vAA = { mapa: {}, total: null }
      let motivo = null
      /**
       * DE ONDE VEIO CADA COMPARATIVO — 09/12/2026
       * 'cron' = cópia do saldo atual gravada pelo cron (fonte preferida)
       * 'inventario' = contagem fechada da competência (recurso)
       * null = não há comparativo
       * Vai na resposta para a tela poder rotular a coluna corretamente.
       */
      let fonteMA = null
      let fonteAA = null
      /* `t` não existe — o parâmetro é `tipo`. Era ReferenceError -> HTTP 400. */
      if (tipo === 'inventario') {
        const anoMA = mes === 1 ? ano - 1 : ano
        const mesMA = mes === 1 ? 12 : mes - 1
        const lMA = lerResumo(anoMA, mesMA, 'inventario')
        const lAA = lerResumo(ano - 1, mes, 'inventario')
        if (lMA.total !== null) vMA = lMA
        if (lAA.total !== null) vAA = lAA
        if (vMA.total === null || vAA.total === null) {
          motivo = 'Periodo ainda nao carregado para M.A/A.A.'
        }
      } else {
        /**
         * SALDO ATUAL TAMBÉM TEM M.A E A.A — item a do Estoque (09/12/2026)
         * =================================================================
         * O DONO: "quando o checkbox 'usar saldo atual…' estiver marcado, os
         * valores das colunas 'R$ Estoque M.A' e 'R$ Estoque A.A' devem buscar
         * o valor da cópia de estoque de M.A e A.A respectivamente".
         *
         * ANTES eu devolvia `null` com a justificativa de que "saldo atual é o
         * retrato de agora e não há fotografia do mês anterior". A premissa
         * estava errada: a tabela local `casafruti_estoques` GUARDA a cópia de
         * cada competência. O que não existe é a foto de HOJE no mês anterior —
         * mas a comparação pedida é do saldo de hoje contra o saldo do mês
         * anterior na mesma base (saldo atual).
         *
         * Agora M.A = competência anterior (mês-1) e A.A = mesmo mês do ano
         * anterior, ambos com `tipo = 'atual'`. Se a competência não estiver
         * carregada, continua `null` com motivo — nunca zero inventado.
         */
        /**
         * M.A E A.A DO SALDO ATUAL VÊM DO INVENTÁRIO — decisão do dono 09/12/2026
         * =======================================================================
         * O DONO: "Opção A — M.A = saldo atual de hoje × inventário do mês
         * anterior e também aplicar que A.A = inventário do mesmo mês no ano
         * anterior".
         *
         * POR QUE ISSO É O CORRETO AQUI
         * -----------------------------
         * `TGFEST` (saldo atual) NÃO tem histórico: é a posição de agora e
         * ponto. Pedir "TGFEST de outubro" é pedir uma foto que nunca foi
         * tirada — foi por isso que o M.A saía vazio e a tela dizia
         * "indisponível", mesmo com out/26 tendo estoque.
         *
         * A base que TEM histórico datado é o inventário (`TGFCTE`, com
         * `DTCONTAGEM`). Então a comparação usa:
         *   M.A = saldo atual de AGORA  ×  inventário do mês anterior
         *   A.A = saldo atual de AGORA  ×  inventário do mesmo mês do ano anterior
         *
         * RESSALVA DECLARADA NA TELA: são bases diferentes (posição de hoje
         * contra contagem fechada). O rótulo dos cards diz "(inv.)" para o
         * dono não ler como dois retratos na mesma data.
         */
        /**
         * M.A/A.A — CRON PRIMEIRO, INVENTÁRIO COMO RECURSO
         * ================================================
         * O DONO: "Opção A — M.A = saldo atual de hoje × inventário do mês
         * anterior e também aplicar que A.A = inventário do mesmo mês no ano
         * anterior SOMENTE QUANDO NÃO EXISTIR M.A e A.A guardados do cron".
         *
         * ORDEM DE FONTE, da preferida para o recurso:
         *
         *   1. CÓPIA DO PRÓPRIO DIA (cron `casafruti_estoque_atual_diario`)
         *      =  mesma base, mesma régua, mesma data de referência. É a
         *         comparação limpa: saldo atual contra saldo atual.
         *
         *   2. INVENTÁRIO da competência — só se a cópia do cron não existir.
         *      Mistura bases (posição de hoje × contagem fechada), por isso
         *      nunca deve vencer o cron quando ambos existem.
         *
         * Cada lado escolhe a fonte INDEPENDENTEMENTE: é possível M.A vir do
         * cron e A.A do inventário em qualquer combinação.
         */
        const anoMAt = mes === 1 ? ano - 1 : ano
        const mesMAt = mes === 1 ? 12 : mes - 1

        /* 1ª tentativa: cópia gravada pelo cron, na base 'atual' */
        const cronMA = lerResumo(anoMAt, mesMAt, 'atual')
        const cronAA = lerResumo(ano - 1, mes, 'atual')

        /* 2ª tentativa: inventário da competência */
        const invMA = lerResumo(anoMAt, mesMAt, 'inventario')
        const invAA = lerResumo(ano - 1, mes, 'inventario')

        if (cronMA.total !== null) {
          vMA = cronMA
          fonteMA = 'cron'
        } else if (invMA.total !== null) {
          vMA = invMA
          fonteMA = 'inventario'
        }

        if (cronAA.total !== null) {
          vAA = cronAA
          fonteAA = 'cron'
        } else if (invAA.total !== null) {
          vAA = invAA
          fonteAA = 'inventario'
        }

        if (vMA.total === null || vAA.total === null) {
          /*
           * Motivo específico: diz qual competência faltou em cada lado e em
           * que fontes foram procuradas — cron e inventário.
           */
          motivo =
            'Sem comparativo de ' +
            (vMA.total === null ? String(mesMAt).padStart(2, '0') + '/' + anoMAt + ' (M.A) ' : '') +
            (vAA.total === null ? String(mes).padStart(2, '0') + '/' + (ano - 1) + ' (A.A)' : '') +
            ': nem copia do cron nem inventario carregados.'
        }
      }
      const varDe = function (a, b) {
        if (a === null || a === undefined) return null
        if (b === null || b === undefined || !b) return null
        return Math.round(((a - b) / Math.abs(b)) * 1000) / 10
      }
      const empresas = []
      const chaves = Object.keys(vMes.mapa).sort(function (a, b) {
        return Number(a) - Number(b)
      })
      for (const k of chaves) {
        const d = vMes.porEmp[k] || {}
        empresas.push({
          codemp: Number(k),
          empresa: NOMES[k] || 'Loja ' + k,
          ult_data: d.data || null,
          /**
           * DE ONDE VEM A DATA — 22/12/2026.
           * ================================
           * `mensal` = a linha e' o FECHAMENTO do mes (o numero que o card
           * deve mostrar). `contagem` = nao havia fechamento para a
           * competencia pedida (tipico do MES CORRENTE, que ainda nao
           * fechou), entao a linha e' a ultima contagem. A tela mostra o
           * rotulo para o dono nao ler contagem como fechamento.
           */
          /**
           * TRES ORIGENS POSSIVEIS — 24/12/2026 (decisao do dono, opcao A).
           *   'fechamento'     -> a linha e' o fechamento mensal (SEQUENCIA=1)
           *   'sem_fechamento' -> a loja NAO tem fechamento nesta competencia:
           *                       valor 0 e a tela marca para tratamento
           *   'contagem'       -> so' no tipo 'atual'/mes aberto (saldo do dia)
           */
          origem_data: (function (o) {
            const so = String(o || '')
            if (so === 'mensal') return 'fechamento'
            if (so === 'sem_fechamento') return 'sem_fechamento'
            if (so === 'atual') return 'atual'
            return so || 'contagem'
          })(d.origem),
          itens: Number(d.itens) || 0,
          valor: vMes.mapa[k],
          valor_ma: vMA.mapa[k] !== undefined ? vMA.mapa[k] : null,
          valor_aa: vAA.mapa[k] !== undefined ? vAA.mapa[k] : null,
          /** quantos produtos desta loja estão sem custo — item l.b */
          sem_custo: Number(d.sem_custo) || 0,
          /** recorte dos sem custo — item c do Estoque */
          sem_valor: ((vMes.sem_por_emp || {})[k] || {}).valor || 0,
          sem_itens: ((vMes.sem_por_emp || {})[k] || {}).itens || 0,
        })
      }
      /**
       * MES ABERTO — fato da COMPETENCIA, nao do tipo pedido.
       * =====================================================
       * O DONO: "Quando o periodo selecionado for mes aberto (ex: dez/2026) o
       * card/e suas telas devem considerar o estoque atual e, somente antes de
       * exibir o N1, exibir a caixa de mensagem."
       *
       * A regra: existe algum FECHAMENTO MENSAL (`tipo_estoque = 'mensal'`,
       * que e' `SEQUENCIA = 1`) com `data_ref` DENTRO da competencia pedida?
       *   nao existe -> mes aberto -> a tela usa o saldo atual do Sankhya
       *   existe     -> mes fechado -> a tela usa a copia do fechamento
       *
       * MEDIDO (24/12/2026):
       *   dez/2026 -> 0 fechamentos em dezembro (as 6 lojas sem contagem
       *               trazem 30/11, que e' do MES ANTERIOR) -> aberto
       *   nov/2026 -> 12 de 12 com 30/11 dentro de novembro -> fechado
       *   out/2026 -> 12 de 12 com 31/10 dentro de outubro -> fechado
       *
       * IMPORTANTE: este bloco ficou FORA do `if (tipo === 'inventario')` de
       * proposito. Com a flag "Buscar saldo atual Sankhya" marcada a rota e'
       * chamada com `tipo=atual`; se o calculo dependesse do tipo, o aviso
       * desaparecia justamente quando o dono pedia o saldo atual.
       */
      const perAberto = String(ano) + String(mes).padStart(2, '0')
      const iniMesAberto = perAberto.slice(0, 4) + '-' + perAberto.slice(4, 6) + '-01'
      const fimMesAberto = new Date(Date.UTC(ano, mes, 0)).toISOString().slice(0, 10)
      let nFechNoMes = 0
      try {
        const fechAberto = $app.findRecordsByFilter(
          'casafruti_estoque_hist',
          "periodo = '" +
            perAberto +
            "' && tipo_estoque = 'mensal' && data_ref >= '" +
            iniMesAberto +
            "' && data_ref <= '" +
            fimMesAberto +
            "'",
          '-data_ref',
          200,
          0,
        )
        nFechNoMes = fechAberto ? fechAberto.length : 0
      } catch (_) {
        /* sem conseguir medir, assume FECHADO: nunca inventa aviso */
        nFechNoMes = 1
      }
      const mesAberto = nFechNoMes === 0
      let nContNoMes = 0
      let nSemFechNoMes = 0
      for (const eF of empresas) {
        if (String(eF.origem_data || '') === 'sem_fechamento') {
          nSemFechNoMes++
          continue
        }
        const dF = String(eF.ult_data || '')
        if (!dF) continue
        if (dF.slice(0, 7) !== String(ano) + '-' + String(mes).padStart(2, '0')) continue
        if (String(eF.origem_data || '') === 'fechamento') continue
        nContNoMes++
      }
      return e.json(200, {
        ok: true,
        empresa: 'Casafruti',
        ano: ano,
        mes: mes,
        tipo_estoque: tipo,
        empresas: empresas,
        /* MES ABERTO — a tela mostra a caixa antes do N1 e usa o saldo atual */
        mes_aberto: mesAberto,
        lojas_fechamento_mes: nFechNoMes,
        lojas_contagem_mes: nContNoMes,
        /* lojas que aparecem com valor 0 por nao terem fechamento no mes */
        lojas_sem_fechamento: nSemFechNoMes,
        valor_estoque: vMes.total,
        valor_estoque_ma: vMA.total,
        valor_estoque_aa: vAA.total,
        ma_aa_indisponivel: motivo,
        /**
         * DE ONDE VEIO M.A E A.A — 09/12/2026
         * A tela usa isto para rotular a coluna: "(cron)" quando é a cópia do
         * próprio saldo atual, "(inv.)" quando é a contagem de inventário.
         * Assim o dono vê na hora qual comparação está sendo feita.
         */
        fonte_ma: fonteMA,
        fonte_aa: fonteAA,
        /**
         * HORA DA LEITURA DO SALDO — pedido do dono 09/12/2026
         * ===================================================
         * ISO de quando o dado foi lido do ERP. A tela mostra "saldo de HH:MM"
         * em BRT. Quando o valor vem do cache, é a hora da leitura original,
         * não a de agora — é exatamente o que o aviso precisa dizer.
         */
        lido_em: tipo === 'atual' ? lidoEm : null,
        ttl_min: tipo === 'atual' ? ttlMinAtual : null,
        var_estoque_ma: varDe(vMes.total, vMA.total),
        var_estoque_aa: varDe(vMes.total, vAA.total),
        valor_estoque_por_empresa: vMes.mapa,
        valor_estoque_por_empresa_ma: vMA.mapa || {},
        valor_estoque_por_empresa_aa: vAA.mapa || {},
        valor_estoque_por_empresa_detalhe: vMes.porEmp || {},
        valor_negativo: vMes.valor_negativo || 0,
        qtd_negativa: vMes.qtd_negativa || 0,
        linhas_sem_custo: vMes.sem_custo || 0,
        fonte_estoque: 'casafruti_estoque_resumo',
      })
    }

    // ---------------- DETALHE DA LOJA ----------------
    const emp = Number(empRaw)
    const ano = n(q.ano) || new Date().getFullYear()
    const mes = n(q.mes) || new Date().getMonth() + 1
    const tipo = String(q.tipo_estoque || 'inventario') === 'atual' ? 'atual' : 'inventario'
    /**
     * COMPETÊNCIA NO FORMATO AAAAMM — 18/12/2026.
     * A leitura do detalhe local (opção A do dono) usa este valor no filtro
     * `periodo="..."`. Ele existia só dentro de `lerResumo`, 700 linhas
     * acima, e no escopo do detalhe não havia `per`: a leitura local falhava
     * com `ReferenceError: per is not defined`, caía no catch mudo e o N2
     * continuava vindo do ERP — sem nenhum sintoma na tela além do número
     * divergente.
     */
    const per = String(ano) + String(mes).padStart(2, '0')
    const cobertura = n(q.cobertura)

    /**
     * NUVEM DE GRUPOS DO NÍVEL 2 — `?nuvem=1` — 08/12/2026
     * ===================================================
     * O DONO (l.c): "exibir imediatamente nuvem de grupos ao clicar numa loja
     * do nível 1 para abrir o nível 2".
     *
     * A nuvem usava a MESMA rota do detalhe (20-40 s: cruza vendas, compras,
     * preço e custo). Então ela só nascia quando a tabela terminava.
     *
     * Esta rota devolve só NOME e VALOR por grupo, lendo duas tabelas LOCAIS
     * (`casafruti_estoque_periodo` para o valor e `casafruti_produto_metricas`
     * para o grupo de cada produto) + uma consulta minúscula de nomes em
     * TGFGRU. Responde em poucos segundos, então a nuvem aparece enquanto a
     * grade continua carregando.
     */
    if (String(q.nuvem || '') === '1') {
      const per = String(ano) + String(mes).padStart(2, '0')
      const tok = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
      const url = String($secrets.get('PB_INSTANCE_URL') || '')

      /**
       * NÍVEL DA NUVEM E O PAI ABERTO — TAREFA ESTOQUE (a)/(d), 19/12/2026.
       * =====================================================================
       * `nivel` ausente = 2 (comportamento antigo, grupo pai).
       * `grupo`   = codgrupai aberto, para o N3.
       * `subgrupo`= codgrupo aberto, para o N4.
       */
      const nivelNuvem = (function () {
        const nv = parseInt(String(q.nivel || ''), 10)
        return nv === 3 || nv === 4 ? nv : 2
      })()
      const grupoNuvem =
        String(q.grupo || '').trim() !== '' && /^\d+$/.test(String(q.grupo || '').trim())
          ? parseInt(String(q.grupo).trim(), 10)
          : null
      const subNuvem =
        String(q.subgrupo || '').trim() !== '' && /^\d+$/.test(String(q.subgrupo || '').trim())
          ? parseInt(String(q.subgrupo).trim(), 10)
          : null

      /* 1) grupo de cada produto, da tabela local */
      const grupoDoProd = {}
      try {
        let pg = 1
        while (pg <= 8) {
          const r = $http.send({
            url:
              url +
              '/api/collections/casafruti_produto_metricas/records?perPage=1000&page=' +
              pg +
              /**
               * TAMBÉM O `codgrupo` (SUBGRUPO) — TAREFA ESTOQUE (d), 19/12/2026.
               * =================================================================
               * A nuvem do N3 precisa agrupar por SUBGRUPO e a do N4 por
               * PRODUTO. Só com `codgrupai` (grupo pai) era impossível montar
               * qualquer uma das duas: a rota agregava sempre no nível 2.
               */
              '&fields=codprod,codgrupai,codgrupo,produto&filter=' +
              encodeURIComponent('periodo="' + per + '" && codemp=' + emp),
            method: 'GET',
            headers: { Authorization: tok },
            timeout: 45,
          })
          const it = (r.json && r.json.items) || []
          if (!it.length) break
          for (const x of it) {
            if (x.codgrupai !== null && x.codgrupai !== undefined) {
              grupoDoProd[String(x.codprod)] = {
                pai: Number(x.codgrupai),
                sub: x.codgrupo === null || x.codgrupo === undefined ? null : Number(x.codgrupo),
                /* nome do produto — a nuvem do N4 precisa dele e a
                   `casafruti_estoque_periodo.descricao` vem VAZIA (medido) */
                nome: String(x.produto || ''),
              }
            }
          }
          if (it.length < 1000) break
          pg++
        }
      } catch (_) {}

      /* 2) valor por produto do período */
      /** nomes do nível pedido — declarado AQUI porque o laço abaixo já grava
       *  o nome do produto no N4 (usar `nomes` antes do `const` lançaria
       *  "Cannot access before initialization"). */
      const nomes = {}
      const valorPorGrupo = {}
      try {
        let pg = 1
        while (pg <= 10) {
          const r = $http.send({
            url:
              url +
              '/api/collections/casafruti_estoque_periodo/records?perPage=1000&page=' +
              pg +
              /**
               * `descricao` PARA A NUVEM DO N4 — item (d), 19/12/2026.
               * O nome do produto não existe em `casafruti_grupo_metricas`;
               * vem daqui, que já está sendo lida.
               */
              '&fields=codprod,valor,descricao&filter=' +
              /**
               * SÓ A SEQUÊNCIA 2 (EST. DEPOIS) — 18/12/2026.
               * A partir desta data `casafruti_estoque_periodo` guarda as DUAS
               * contagens (1 = EST. ANTES, 2 = EST. DEPOIS). Sem este filtro a
               * soma por grupo dobraria e a nuvem mostraria o dobro do valor.
               */
              encodeURIComponent('periodo="' + per + '" && codemp=' + emp + ' && sequencia=2'),
            method: 'GET',
            headers: { Authorization: tok },
            timeout: 45,
          })
          const it = (r.json && r.json.items) || []
          if (!it.length) break
          for (const x of it) {
            const g = grupoDoProd[String(x.codprod)]
            /**
             * AGREGAÇÃO POR NÍVEL — TAREFA ESTOQUE (a) e (d), 19/12/2026.
             * =================================================================
             * O DONO, reportando que o (a) NÃO funcionava no voltar:
             *   "as nuvens de palavras exibidas devem funcionar no fluxo
             *    N1 -> N2 -> N3 -> N2 -> N1 e não estão".
             *
             * CAUSA MEDIDA: esta rota agregava SEMPRE por `codgrupai` — o
             * grupo pai. Ao voltar de N3 para N2 a nuvem redesenhava os 12
             * grupos da loja inteira em vez dos subgrupos do grupo aberto; e
             * no N3 mostrava grupos, não subgrupos. No N4 não havia nem rota.
             *
             * AGORA `nivel` decide o agrupamento:
             *   2 → grupo    (codgrupai)
             *   3 → subgrupo (codgrupo)  DENTRO do grupo informado
             *   4 → produto  (codprod)   DENTRO do subgrupo informado
             * Sem `nivel`, mantém o comportamento antigo (grupo) para não
             * quebrar quem já chama a rota.
             */
            if (g === undefined) {
              /**
               * PRODUTO SEM GRUPO — só entra no N2.
               * ==================================
               * MEDIDO no N4 (subgrupo 110800, BEBIDAS ALCOOLICAS em MARIZ):
               * "SEM GRUPO" aparecia com 61,97% do subgrupo, escondendo os
               * produtos reais. A causa é que produto sem `codgrupai` NÃO
               * pertence a grupo nenhum — logo não pode pertencer ao N3 nem
               * ao N4 de um grupo específico. Somar tudo em 'sem' contaminava
               * as duas nuvens.
               */
              if (nivelNuvem === 2) {
                valorPorGrupo['sem'] = (valorPorGrupo['sem'] || 0) + (Number(x.valor) || 0)
              }
              continue
            }
            /* nome do produto, para a nuvem do N4 (vem do mapa, não da
               `descricao`, que está vazia na base) */
            if (nivelNuvem === 4 && g && g.nome) {
              nomes[String(x.codprod)] = String(g.nome)
            }
            if (nivelNuvem === 4) {
              /* N4: a chave é o PRODUTO; o filtro do subgrupo já veio no mapa */
              if (subNuvem !== null && String(g.sub) !== String(subNuvem)) continue
              const kp = String(x.codprod)
              valorPorGrupo[kp] = (valorPorGrupo[kp] || 0) + (Number(x.valor) || 0)
              continue
            }
            if (nivelNuvem === 3) {
              /* N3: subgrupo dentro do grupo informado */
              if (grupoNuvem !== null && String(g.pai) !== String(grupoNuvem)) continue
              /* produto do grupo sem subgrupo classificado: mantém em 'sem',
                 que aqui é legítimo (é o "sem subgrupo" daquele grupo) */
              const ks = g.sub === null ? 'sem' : String(g.sub)
              valorPorGrupo[ks] = (valorPorGrupo[ks] || 0) + (Number(x.valor) || 0)
              continue
            }
            /* N2 (padrão): grupo pai */
            const k = String(g.pai)
            valorPorGrupo[k] = (valorPorGrupo[k] || 0) + (Number(x.valor) || 0)
          }
          if (it.length < 1000) break
          pg++
        }
      } catch (_) {}

      /**
       * 3) NOMES DO NÍVEL PEDIDO — TAREFA ESTOQUE (a)/(d), 19/12/2026.
       * =================================================================
       * Antes buscava sempre `nivel="pai"` (nome de GRUPO). Para a nuvem do
       * N3 precisa do nome do SUBGRUPO (`nivel="filho"`) e, no N4, do nome
       * do PRODUTO — que não está em `casafruti_grupo_metricas`.
       *
       * No N4 o nome vem da própria `casafruti_estoque_periodo`, que já
       * carrega `descricao` por produto; por isso a consulta do item (2)
       * passou a trazer esse campo.
       */
      if (nivelNuvem !== 4) {
        try {
          const rG = $http.send({
            url:
              String($secrets.get('PB_INSTANCE_URL') || '') +
              '/api/collections/casafruti_grupo_metricas/records?perPage=500&fields=codgrupo,grupo&filter=' +
              encodeURIComponent(
                'periodo="' + per + '" && nivel="' + (nivelNuvem === 3 ? 'filho' : 'pai') + '"',
              ),
            method: 'GET',
            headers: { Authorization: tok },
            timeout: 45,
          })
          for (const x of (rG.json && rG.json.items) || []) {
            if (x.codgrupo !== null && x.codgrupo !== undefined) {
              nomes[String(x.codgrupo)] = String(x.grupo || '')
            }
          }
        } catch (_) {}
      }

      /**
       * % DO PAI NA NUVEM — TAREFA ESTOQUE (b/c/d), 19/12/2026.
       * =====================================================
       * O DONO pediu, em CADA nível, a nuvem com o "% de estoque do filho",
       * obtido por (R$ do filho / total do pai):
       *   N2: grupo    / total da loja
       *   N3: subgrupo / total do grupo
       *   N4: produto  / total do subgrupo
       *
       * Aqui calculo o percentual sobre a SOMA dos valores que a própria
       * nuvem devolve. Para o N2 isso é exatamente o total da loja (todos os
       * grupos somam o estoque da loja), então o número da nuvem casa com o
       * do card sem precisar de outra consulta.
       *
       * O `total` vai no payload para o front conferir que fecha 100%.
       */
      let somaTotal = 0
      for (const k of Object.keys(valorPorGrupo)) somaTotal += valorPorGrupo[k]

      const palavras = Object.keys(valorPorGrupo)
        .map(function (k) {
          const v = valorPorGrupo[k]
          return {
            /**
             * NOME NO NÍVEL CERTO — item (a)/(d).
             * No N4 a chave é o PRODUTO e o nome vem de `casafruti_estoque_periodo`;
             * nos N2/N3 vem de `casafruti_grupo_metricas`.
             */
            palavra:
              nomes[k] ||
              (k === 'sem'
                ? 'SEM GRUPO'
                : nivelNuvem === 4
                  ? 'Produto ' + k
                  : nivelNuvem === 3
                    ? 'Subgrupo ' + k
                    : 'Grupo ' + k),
            valor: Math.round(v * 100) / 100,
            pct: somaTotal > 0 ? Math.round((v / somaTotal) * 10000) / 100 : 0,
            /**
             * CÓDIGO DO GRUPO NA NUVEM — TAREFA ESTOQUE (a), 19/12/2026.
             * Sem o código, a nuvem da rota leve desenhava as palavras mas
             * não tinha como navegar: só a versão que vinha da grade (já em
             * memória) podia ser clicada. Agora as duas são.
             */
            cod: k === 'sem' ? 0 : Number(k),
          }
        })
        .sort(function (a, b) {
          return b.valor - a.valor
        })

      return e.json(200, {
        ok: true,
        nuvem: true,
        empresa: emp,
        periodo: per,
        nivel: nivelNuvem,
        grupo: grupoNuvem,
        subgrupo: subNuvem,
        total: palavras.length,
        valor_total: Math.round(somaTotal * 100) / 100,
        palavras: palavras,
      })
    }

    let cred = null
    try {
      const cfg = $app.findFirstRecordByFilter(
        'integracoes_config',
        "integracao = 'sankhya_casafruti'",
      )
      if (cfg) {
        let cc = {}
        try {
          const s = cfg.getString('config')
          if (s) cc = JSON.parse(s)
        } catch (_) {}
        const limpo = function (v) {
          const t = String(v || '').trim()
          return t && t.indexOf('\u2022') === -1 ? t : ''
        }
        cred = {
          base_url: limpo(cc.base_url) || 'https://api.sankhya.com.br',
          x_token: limpo(cc.x_token) || limpo(cc.token),
          user: String(cc.user || '').trim(),
          password: limpo(cc.password),
        }
      }
    } catch (_) {}
    if (!cred || !cred.x_token) {
      return e.json(502, { ok: false, erro: 'Sankhya Casafruti nao configurado.' })
    }

    const edgeUrl = String($secrets.get('PGE_EDGE_URL') || '')
    const edgeSecret = String($secrets.get('PGE_PROXY_SECRET') || '')
    const rodar = function (sql) {
      try {
        if (!edgeUrl || !edgeSecret) return { erro: 'proxy nao configurado' }
        const res = $http.send({
          url: edgeUrl,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-PGE-Secret': edgeSecret,
          },
          body: JSON.stringify({
            op: 'dbExplorer',
            empresa: 'casafruti',
            credenciais: cred,
            payload: {
              requestBody: {
                serviceName: 'DbExplorerSP.executeQuery',
                requestBody: { sql: sql },
              },
            },
          }),
          timeout: 300,
        })
        if (res.statusCode !== 200) return { erro: 'HTTP ' + res.statusCode }
        const d = res.json || {}
        const rb = (d.data && d.data.responseBody) || {}
        if (rb.rows === undefined) return { erro: 'sem rows' }
        return { rows: rb.rows || [] }
      } catch (err) {
        return { erro: String(err).slice(0, 130) }
      }
    }
    const isoData = function (v) {
      const s = String(v || '').trim()
      let m = s.match(/^(\d{2})(\d{2})(\d{4})/)
      if (m) return m[3] + '-' + m[2] + '-' + m[1]
      m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
      if (m) return m[1] + '-' + m[2] + '-' + m[3]
      return null
    }
    const br = function (d) {
      const p = String(d || '')
        .slice(0, 10)
        .split('-')
      return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : ''
    }
    const proxM = mes === 12 ? '01' : String(mes + 1).padStart(2, '0')
    const anoFim = mes === 12 ? ano + 1 : ano
    const vIni = br(q.vendas_ini)
    const vFim = br(q.vendas_fim)
    const cIni = br(q.compras_ini)
    const cFim = br(q.compras_fim)
    const fV =
      vIni && vFim
        ? " AND CAB.DTNEG BETWEEN TO_DATE('" +
          vIni +
          "','DD/MM/YYYY') AND TO_DATE('" +
          vFim +
          "','DD/MM/YYYY') + 0.99999 "
        : ''
    const fC =
      cIni && cFim
        ? " AND CAB.DTNEG BETWEEN TO_DATE('" +
          cIni +
          "','DD/MM/YYYY') AND TO_DATE('" +
          cFim +
          "','DD/MM/YYYY') + 0.99999 "
        : ''

    /**
     * DATA DO INVENTÁRIO DA LOJA — item l.d (08/12/2026)
     * =================================================
     * O DONO comparou RIO 2: nível 1 R$ 1,13 Mi × nível 2 R$ 1,76 Mi.
     *
     * CAUSA ENCONTRADA: cada loja tem a SUA data de contagem, e as duas eram
     * diferentes entre os níveis:
     *   emp8 RIO 2 ...... 13/10/2026  (a contagem mais recente da loja)
     *   nível 2 usava ... 30/11/2026  (a MAIOR data do mês, na verdade de
     *                                  outra loja — não desta)
     *
     * Como o custo de novembro é maior que o de outubro, a mesma quantidade
     * valia 56% mais no nível 2. Não era erro de soma: era data trocada.
     *
     * CORREÇÃO: quando `data_ref` vem na requisição, o nível 2 usa EXATAMENTE
     * aquela contagem — a mesma que o nível 1 somou. Sem `data_ref`, ela é
     * resolvida abaixo consultando TGFCTE.
     */
    const dataPedida = (function () {
      const d = String(q.data_ref || '').slice(0, 10)
      if (/^\d{4}-\d{2}-\d{2}$/.test(d)) {
        const p = d.split('-')
        return p[2] + '/' + p[1] + '/' + p[0]
      }
      return ''
    })()

    const CTE_BASE =
      tipo === 'atual'
        ? 'WITH B AS ( SELECT EST.CODEMP, TRUNC(SYSDATE) DTREF, EST.CODPROD, ' +
          '  NVL(SUM(EST.ESTOQUE),0) QTDESTSD, NVL(SUM(EST.ESTOQUE),0) QTDINV ' +
          '  FROM TGFEST EST WHERE EST.CODEMP = ' +
          emp +
          '  GROUP BY EST.CODEMP, EST.CODPROD ), '
        : /**
           * EST. ANTES × EST. DEPOIS — 18/12/2026 (TAREFA ESTOQUE do dono).
           * =============================================================
           * O DONO: "os níveis N1..N4 do card estoques devem exibir como
           * 'R$ Estoque', 'R$ Estoque M.A' e 'R$ Estoque A.A' a quantidade e
           * os valores de EST. DEPOIS quando a flag 'usar saldo atual' estiver
           * DESMARCADA, pois hoje está considerando EST. ANTES".
           *
           * CAUSA MEDIDA: as duas expressões eram `SUM(CTE.QTDEST)` — o mesmo
           * campo. `qtd_sistema` e `qtd_inventario` saíam IDÊNTICOS em todo
           * produto (medido: 84,9932 nos dois, produto 1 ABACATE KG), porque
           * `QTDINV` nunca era lido de verdade.
           *
           * No ERP a diferença está em `TGFCTE.SEQUENCIA` (o mesmo critério
           * que o hook do Inventário usa há rodadas):
           *   SEQUENCIA = 1 → EST. ANTES  (o que o sistema dizia ter)
           *   SEQUENCIA = 2 → EST. DEPOIS (o que a contagem encontrou)
           *
           * Agora cada um tem a sua expressão. `SALDO` continua sendo o
           * DEPOIS, que é o valor físico realmente apurado.
           */
          'WITH B AS ( SELECT CTE.CODEMP, CTE.DTCONTAGEM DTREF, CTE.CODPROD, ' +
          '  NVL(SUM(CASE WHEN CTE.SEQUENCIA = 1 THEN CTE.QTDEST ELSE 0 END),0) QTDESTSD, ' +
          /* QTDINV cai para seq 1 quando nao ha contagem — STOCK a, 22/12/2026.
               ATENCAO: NAO usar `NVL(SUM(seq2), SUM(seq1))`. MEDIDO: em data de
               fechamento nao existe SEQUENCIA = 2, e `SUM` de zero linhas devolve
               0 (nao NULL) — o NVL nunca cai no fallback e o grupo saia R$ 0,00
               com 87 linhas lidas. Por isso o teste e' CASE WHEN soma = 0. */
          '  CASE WHEN NVL(SUM(CASE WHEN CTE.SEQUENCIA = 2 THEN CTE.QTDEST END),0) = 0 ' +
          '       THEN NVL(SUM(CASE WHEN CTE.SEQUENCIA = 1 THEN CTE.QTDEST END),0) ' +
          '       ELSE SUM(CASE WHEN CTE.SEQUENCIA = 2 THEN CTE.QTDEST END) END QTDINV ' +
          /**
           * `SEQUENCIA IN (1,2)` — 18/12/2026.
           * O WHERE filtrava `SEQUENCIA = 1`, então o `CASE WHEN SEQUENCIA = 2`
           * do SELECT acima NUNCA casava: QTDINV saía sempre 0 e o nível 2
           * mostrava R$ 0,00 (medido). Para ler as duas contagens é preciso
           * deixar as duas passarem pelo WHERE.
           */
          '  FROM TGFCTE CTE WHERE CTE.CODEMP = ' +
          emp +
          '    AND CTE.SEQUENCIA IN (1,2) ' +
          (dataPedida
            ? "    AND CTE.DTCONTAGEM = TO_DATE('" + dataPedida + "','DD/MM/YYYY') "
            : '    AND CTE.DTCONTAGEM = ( SELECT MAX(C2.DTCONTAGEM) FROM TGFCTE C2 ' +
              '      WHERE C2.CODEMP = ' +
              emp +
              '        AND C2.SEQUENCIA = 1 ' +
              /* FECHAMENTO REAL, NAO CONTAGEM — STOCK a, 22/12/2026:
                   SEQUENCIA = 1 existe tambem nas datas de contagem (par 1/2),
                   entao o N2 caia na contagem e nao fechava com o N1. */
              '        AND NOT EXISTS ( SELECT 1 FROM TGFCTE C3 ' +
              '          WHERE C3.CODEMP = C2.CODEMP ' +
              '            AND C3.DTCONTAGEM = C2.DTCONTAGEM ' +
              '            AND C3.SEQUENCIA > 1 ) ' +
              "        AND C2.DTCONTAGEM < TO_DATE('01/" +
              proxM +
              '/' +
              anoFim +
              "','DD/MM/YYYY') ) ") +
          '  GROUP BY CTE.CODEMP, CTE.DTCONTAGEM, CTE.CODPROD ), '

    const SQL =
      CTE_BASE +
      'VD AS ( SELECT ITE.CODPROD, SUM(ITE.QTDNEG) QTD_VENDAS ' +
      '  FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
      '  WHERE CAB.CODEMP = ' +
      emp +
      fV +
      '  GROUP BY ITE.CODPROD ), ' +
      'CP AS ( SELECT ITE.CODPROD, SUM(ITE.QTDNEG) QTD_COMPRAS ' +
      '  FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
      '  WHERE CAB.CODEMP = ' +
      emp +
      fC +
      "    AND CAB.TIPMOV = 'C' GROUP BY ITE.CODPROD ), " +
      'PR AS ( SELECT PRO.CODPROD, PRO.DESCRPROD, ' +
      '  GRU.CODGRUPOPROD CODGRUPOPROD, ' +
      "  NVL(GRU.DESCRGRUPOPROD, '(sem grupo)') DESCRGRUPOPROD, " +
      '  NVL(GRUPAI.CODGRUPOPROD, GRU.CODGRUPOPROD) CODGRUPAI, ' +
      "  NVL(GRUPAI.DESCRGRUPOPROD, NVL(GRU.DESCRGRUPOPROD, '(sem grupo)')) DESCRGRUPAI " +
      '  FROM TGFPRO PRO ' +
      /**
       * LEFT JOIN: PRODUTO SEM GRUPO ENTRA COMO "(sem grupo)"
       * =====================================================
       * DECISÃO DO DONO (08/12/2026): "esses 771 produtos entram na tela como
       * (sem grupo)".
       *
       * O `JOIN TGFGRU` era INNER: produto cujo `CODGRUPOPROD` não existe no
       * cadastro de grupos era DESCARTADO. Em RIO 2 isso escondia 771 dos
       * 4.892 itens — e como esses produtos tendem a ser os de cadastro
       * velho, com saldo negativo, o rodapé nunca fechava com a loja.
       *
       * Agora é LEFT JOIN e o `NVL` abaixo rotula o que não tem grupo. Só a
       * exclusão intencional dos grupos 130300/150800 continua valendo — ela
       * é regra de negócio, não falha de cadastro.
       */
      '  LEFT JOIN TGFGRU GRU ON GRU.CODGRUPOPROD = PRO.CODGRUPOPROD ' +
      '  LEFT JOIN TGFGRU GRUPAI ON GRUPAI.CODGRUPOPROD = GRU.CODGRUPAI ' +
      /**
       * GRUPOS QUE NÃO COMPÕEM ESTOQUE — item c do Estoque (09/12/2026)
       * =============================================================
       * O DONO mandou print: o pai "15.00.00 - DESPESAS" e seus filhos
       * (REFEITORIO, EMBALAGENS DE CONSUMO, DESCARTAVEIS, EPI…) apareciam
       * compondo estoque.
       *
       * CAUSA: eu excluía apenas `150800` (DEPESAS GERAIS, um FILHO). O pai
       * chama-se **150000** e continuava entrando — e com ele todos os
       * irmãos.
       *
       * Conferido no ERP:
       *   150000 = DEPESAS       (pai, CODGRUPAI = -999999999)
       *   130000 = OUTROS        (pai)
       *   150800 = DEPESAS GERAIS (filho de 150000 — era só ele que saía)
       *
       * Agora excluo o PAI 150000 e o 130300 (BENS DE TERCEIROS), que também
       * não é estoque próprio. 130000 (OUTROS) permanece: tem produto real.
       *
       * AMPLIADO PARA 140000 / 150000 / 160000 — 09/12/2026
       * ===================================================
       * O DONO mandou o print da árvore do ERP e disse quais pais NÃO compõem
       * estoque, "seja para estoque atual, seja para inventário":
       *
       *   14.00.00 SERVICOS     (140000) — serviço de entrega
       *   15.00.00 DEPESAS      (150000) — refeitório, EPI, limpeza…
       *   16.00.00 ATIVO FIXO   (160000) — imobilizado, móveis, veículos…
       *
       * São contas de despesa/ativo, não mercadoria em prateleira. Excluo o
       * PAI — assim nenhum filho entra, sem precisar listar cada um.
       * Conferido no cadastro: CODGRUPAI = -999999999 nesses três.
       */
      '  WHERE (GRU.CODGRUPOPROD IS NULL OR GRU.CODGRUPOPROD NOT IN ' +
      '(130300, 140000, 150000, 160000)) ' +
      '    AND (GRU.CODGRUPAI IS NULL OR GRU.CODGRUPAI NOT IN ' +
      '(140000, 150000, 160000)) ), ' +
      'BASE AS ( SELECT B.CODEMP, B.DTREF, B.CODPROD, PR.DESCRPROD, ' +
      '  PR.CODGRUPAI, PR.DESCRGRUPAI, PR.CODGRUPOPROD, PR.DESCRGRUPOPROD, ' +
      '  B.QTDESTSD, B.QTDINV, B.QTDESTSD SALDO, ' +
      /**
       * CUSTO NA DATA DA CONTAGEM — item l.d (08/12/2026)
       * =================================================
       * É a MESMA expressão da carga do nível 1:
       * `CFSA_GET_CUS_MED_SEM_ICMS(produto, DTCONTAGEM, empresa)`. Trazê-la
       * para o nível 2 é o que faz o rodapé fechar com o card. A alternativa
       * (tabela local) só cobre 3.652 dos 4.807 produtos de RIO 2.
       */
      /**
       * REGRA DO CUSTO CONFORME O CHECKBOX — item l.f (08/12/2026)
       * =========================================================
       * O DONO definiu:
       *  · checkbox DESMARCADO → saldo do ÚLTIMO INVENTÁRIO e
       *    `CFSA_GET_CUS_MED_SEM_ICMS` na DATA DAQUELE INVENTÁRIO.
       *  · checkbox MARCADO → saldo ATUAL (TGFEST) e o ÚLTIMO
       *    `CFSA_GET_CUS_MED_SEM_ICMS` até a data do filtro da tela.
       *
       * As duas expressões usam `B.DTREF`, que já é a data certa em cada
       * caso: `TRUNC(SYSDATE)` quando é saldo atual e `DTCONTAGEM` quando é
       * inventário. Assim a regra fica numa só expressão.
       */
      '  NVL((SELECT MAX(TC.CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY TC.DTATUAL) FROM TGFCUS TC WHERE TC.CODEMP = B.CODEMP AND TC.CODPROD = B.CODPROD AND TC.DTATUAL <= B.DTREF), NVL(CFSA_GET_CUS_MED_SEM_ICMS(B.CODPROD, B.DTREF, B.CODEMP, NULL),0)) CUSTO_ORA, ' +
      '  NVL(VD.QTD_VENDAS,0) QTD_VENDAS, NVL(CP.QTD_COMPRAS,0) QTD_COMPRAS ' +
      '  FROM B JOIN PR ON PR.CODPROD = B.CODPROD ' +
      '  LEFT JOIN VD ON VD.CODPROD = B.CODPROD ' +
      '  LEFT JOIN CP ON CP.CODPROD = B.CODPROD ), ' +
      'RES AS ( SELECT BASE.*, CASE WHEN QTD_VENDAS = 0 AND SALDO > 0 THEN 999 ' +
      '  WHEN QTD_VENDAS = 0 THEN NULL ELSE ROUND(SALDO / (QTD_VENDAS / 30), 1) END DIAS ' +
      '  FROM BASE ) ' +
      'SELECT CODEMP, DTREF, CODPROD, DESCRPROD, CODGRUPAI, DESCRGRUPAI, ' +
      '  CODGRUPOPROD, DESCRGRUPOPROD, QTDESTSD, QTDINV, SALDO, ' +
      '  QTD_VENDAS, QTD_COMPRAS, DIAS, ' +
      "  CASE WHEN SALDO = 0 AND QTD_VENDAS > 0 THEN 'RUPTURA' " +
      "       WHEN SALDO > 0 AND QTD_VENDAS = 0 THEN 'SEM GIRO' " +
      "       WHEN DIAS > 31 THEN 'EXCESSO' ELSE 'NORMAL' END STATUS, " +
      '  CUSTO_ORA ' +
      /**
       * COBERTURA 0 = MOSTRAR TUDO — decisão do dono (08/12/2026)
       * =======================================================
       * MEDIDO em RIO 2: TGFEST tem 4.892 produtos e a lista trazia 4.123.
       * O que faltava não era produto sem grupo (esse já entrou com o LEFT
       * JOIN) e sim o filtro de cobertura: `DIAS >= cobertura` descarta todo
       * produto que gira mais rápido que o mínimo pedido.
       *
       * O DONO: "cobertura 0 deve mostrar tudo". Com cobertura 0 o filtro
       * simplesmente não é aplicado — a lista é a loja inteira.
       */
      'FROM RES' +
      (cobertura > 0 ? ' WHERE (DIAS IS NULL OR DIAS >= ' + cobertura + ')' : '') +
      ' ORDER BY DIAS ASC NULLS LAST, DESCRPROD'

    /**
     * PAGINAÇÃO POR FAIXA DE CODPROD — item l.d (08/12/2026)
     * =====================================================
     * MEDIDO: o `DbExplorerSP` devolve no máximo **5.000 linhas** por
     * requisição. RIO 2 (emp8, contagem 13/10) tem **6.044** produtos — o
     * nível 2 recebia 4.807 e o total saía R$ 224 mil abaixo do nível 1.
     *
     * Aqui o detalhe é lido em faixas de CODPROD até esgotar. Foi a mesma
     * solução usada na carga (`estoque-carga`) e no nível 3.
     */
    /**
     * FAIXA ÚNICA, SEM `ORDER BY DIAS` — 08/12/2026
     * ============================================
     * Paginar por CODPROD estourou o gateway (HTTP 504). Agora o detalhe vem
     * numa consulta só, ordenado por CODPROD (que é o que a faixa precisa) e
     * o TOTAL vem do agregado do ERP logo abaixo — assim o rodapé fecha com
     * o nível 1 mesmo quando a loja passa do corte de 5.000 linhas.
     *
     * MEDIDO em RIO 2: 6.044 produtos · R$ 1.568.439,16 no ERP.
     */
    /**
     * PAGINAÇÃO REAL POR FAIXA DE CODPROD — 08/12/2026
     * ================================================
     * O DONO: "exibir 100% dos itens".
     *
     * O `DbExplorerSP` corta em 5.000 linhas POR REQUISIÇÃO. Uma consulta só
     * devolvia 4.123 dos 4.860 itens de RIO 2 — e os 737 que faltavam
     * concentravam os negativos grandes, então a soma da coluna nunca fechava
     * com o total da loja.
     *
     * Aqui o detalhe é lido em faixas de CODPROD: 0–4999, 5000–9999, … cada
     * faixa fica abaixo do corte e o conjunto completo é remontado. O
     * `ORDER BY CODPROD` garante que nenhuma faixa deixe produto de fora.
     *
     * Se `de`/`ate` vierem na URL, respeita (é o modo que a carga usa).
     */
    const faixaDe = parseInt(String(q.de || ''), 10)
    const faixaAte = parseInt(String(q.ate || ''), 10)
    /**
     * A FAIXA ENTRA NO `WHERE` FINAL, QUE É SOBRE `RES` — 08/12/2026
     * =============================================================
     * ERRO DA VERSÃO ANTERIOR: eu filtrava `B.CODPROD`, mas o `WHERE` final
     * da consulta age sobre `RES` (o CTE que já tem os cálculos). O Oracle
     * recusava a coluna e a rota devolvia 502 em ~1,2 s.
     *
     * Agora o filtro usa `RES.CODPROD`, que é o que o `WHERE` enxerga.
     */
    const aplicarFaixa = function (sql, de, ate) {
      const corte = ' ORDER BY DIAS ASC NULLS LAST, DESCRPROD'
      const base = sql.split(corte)[0]
      /**
       * COM COBERTURA 0 O `WHERE` NÃO EXISTE mais — então não posso emendar
       * `AND`. Uso `WHERE` ou `AND` conforme a base já tenha filtro.
       */
      const temWhere = /FROM RES WHERE/i.test(base)
      return (
        base +
        (temWhere ? ' AND ' : ' WHERE ') +
        'RES.CODPROD >= ' +
        de +
        ' AND RES.CODPROD <= ' +
        ate +
        ' ORDER BY CODPROD'
      )
    }

    /**
     * UMA FAIXA DE 4.900 POR REQUISIÇÃO — 08/12/2026
     * ==============================================
     * O DONO: "exibir 100% dos itens".
     *
     * O `DbExplorerSP` corta em 5.000 linhas por requisição, então RIO 2
     * devolvia 4.123 de 4.860 itens e os negativos grandes ficavam fora.
     *
     * Aqui cada requisição traz UMA faixa de 4.900 CODPROD. O front chama em
     * sequência com `de`/`ate` enquanto `tem_mais` for true, e junta tudo —
     * a lista final é a loja inteira.
     *
     * POR QUE NÃO UM LOOP AQUI: duas faixas na mesma requisição passavam do
     * limite do gateway (HTTP 502 medido). Uma por chamada cabe no tempo.
     */
    /**
     * FAIXA POR POSIÇÃO, NÃO POR INTERVALO FIXO — 08/12/2026
     * =====================================================
     * ERRO ANTERIOR: eu usava faixas de 4.900 em 4.900 no CODPROD. Mas os
     * códigos da Casafruti vão de 1 a 20.010.680 — a faixa 0–4.899 pega só
     * 729 dos 4.890 produtos de RIO 2, e o front parava ali (452 linhas).
     *
     * AGORA: o backend resolve a LISTA DE CODPROD da loja (barata, sem custo
     * por função), fatia em pedaços de 4.800 e busca só os códigos do
     * pedaço. `de`/`ate` viram ÍNDICES da lista, não valores de código.
     */
    /**
     * FAIXA DE 4.800 — VOLTANDO AO QUE FUNCIONA (09/12/2026)
     * ====================================================
     * TENTATIVA COM 2.400: a segunda chamada estourava em **HTTP 504**
     * (Gateway Timeout), medido em RIO 2 — a consulta detalhada é pesada
     * (custo por função + vendas + compras) e o gateway não aguenta duas
     * seguidas. Com 4.800 ela cabe em uma ou duas chamadas e responde.
     *
     * LIMITE CONHECIDO E DECLARADO: o `DbExplorerSP` corta em 5.000 linhas
     * por requisição. Em loja com mais de ~4.800 códigos, a última faixa pode
     * vir truncada em silêncio — foi o "5.000 exatos" visto em nov/2026.
     * Em dez/2026, RIO 2 trouxe 4.861 de 4.892 itens (31 faltando, 0,6%).
     *
     * Para eliminar o resto seria preciso uma rota de detalhe própria, que
     * devolva o total por grupo e a lista paginada em blocos menores — fora
     * do escopo desta rodada.
     */
    const FAIXA_TAM = 4800
    /** lista de CODPROD da loja, na ordem — cacheada por requisição */
    const sqlCodigos =
      tipo === 'atual'
        ? 'SELECT CODPROD FROM TGFEST WHERE CODEMP = ' + emp + ' ORDER BY CODPROD'
        : 'SELECT CODPROD FROM ( SELECT K.*, DENSE_RANK() OVER ( PARTITION BY K.CODEMP ' +
          '    ORDER BY CASE WHEN K.SEQUENCIA = 1 THEN 0 ELSE 1 END, K.DTCONTAGEM DESC ) RN ' +
          '  FROM TGFCTE K WHERE K.CODEMP = ' +
          emp +
          '    AND K.SEQUENCIA = 1 ' +
          (dataPedida
            ? "    AND K.DTCONTAGEM = TO_DATE('" + dataPedida + "','DD/MM/YYYY') "
            : '    AND K.DTCONTAGEM = ( SELECT MAX(C2.DTCONTAGEM) FROM TGFCTE C2 ' +
              '      WHERE C2.CODEMP = ' +
              emp +
              '        AND C2.SEQUENCIA = 1 ' +
              /* FECHAMENTO REAL, NAO CONTAGEM — STOCK a, 22/12/2026:
                   SEQUENCIA = 1 existe tambem nas datas de contagem (par 1/2),
                   entao o N2 caia na contagem e nao fechava com o N1. */
              '        AND NOT EXISTS ( SELECT 1 FROM TGFCTE C3 ' +
              '          WHERE C3.CODEMP = C2.CODEMP ' +
              '            AND C3.DTCONTAGEM = C2.DTCONTAGEM ' +
              '            AND C3.SEQUENCIA > 1 ) ' +
              "        AND C2.DTCONTAGEM < TO_DATE('01/" +
              proxM +
              '/' +
              anoFim +
              "','DD/MM/YYYY') )") +
          '  ) WHERE RN = 1 ORDER BY CODPROD'
    /**
     * LISTA DE CÓDIGOS PAGINADA — item l.a2 (09/12/2026)
     * ================================================
     * O DONO: "R$ Estoque nível 1 = 1,6MM e Valor estoque no rodapé do nível 2
     * = 1,1MM, valores devem bater e não batem".
     *
     * MEDIDO em RIO 2: o nível 1 (card, tabela local) diz R$ 1.568.439,16 com
     * 6.044 produtos. O nível 2 lia `total_codigos = 5000` — a LISTA DE
     * CÓDIGOS em si era cortada pelo gateway em 5.000 linhas, ANTES de eu
     * paginar os detalhes. Paginar por faixa sobre uma lista já truncada não
     * traz de volta os 1.044 que ficaram de fora.
     *
     * CORREÇÃO: a lista é lida em sub-faixas de CODPROD até esgotar. Cada
     * sub-faixa é leve (só CODPROD + ORDER BY, com índice) e responde rápido,
     * diferente da consulta detalhada que estourava em 504.
     */
    /**
     * MODO `?grupos=1` — UMA CONSULTA AGREGADA, SEM PRODUTO (18/12/2026)
     * ==================================================================
     * O DONO: "N1 = SOMA DOS GRUPOS DE N2; N2 = SOMA DOS SUBGRUPOS DE N3".
     *
     * CAUSA MEDIDA: mesmo devolvendo poucas linhas, o N2 fazia TRES idas ao
     * ERP — lista de codigos (DENSE_RANK sobre TGFCTE inteira), detalhe por
     * faixa e total. Medido em 18/12 na loja 1: 20,8 s / 25,8 s / 27,5 s e a
     * conexao morria antes de entregar ("jsontext: write error ... write:
     * broke") -> "Something went wrong" na tela.
     *
     * AGORA, neste modo, e UMA consulta so: agrega por CODGRUPAI (N2) e por
     * CODGRUPO (N3) no proprio SQL e devolve dezenas de linhas. O N4 continua
     * usando o modo antigo, que precisa do produto.
     */
    /**
     * MODO `?produtos=<codgrupo>` — N4 SEM TRAFEGAR A LOJA INTEIRA (18/12/2026)
     * =======================================================================
     * O DONO: "N3 = SOMA DOS PRODUTOS DE N4".
     *
     * CAUSA MEDIDA: ao abrir um subgrupo, o N4 caia no caminho antigo (lista
     * de codigos + detalhe por faixa + total) — o mesmo que levava 20-27 s e
     * morria com "write: broke". O nivel 4 mostra UM subgrupo, nao a loja:
     * trazer os ~4.644 produtos para depois filtrar em memoria e desperdicio
     * que quebra a tela.
     *
     * AGORA: quando vem `produtos=<CODGRUPO>`, o SQL filtra pelo subgrupo e
     * devolve SO os produtos dele (dezenas), com o mesmo custo na data do
     * inventario. Sem lista de codigos, sem faixa, sem total separado.
     */
    const codGrupoN4 = String(q.produtos || '').trim()
    /**
     * CACHE DO N4 (PRODUTOS) — 20/12/2026 (Oportunidade 4).
     * ====================================================
     * O N2 e o N3 passaram a ter cache; o N4 continuava pagando o ERP a cada
     * subgrupo aberto. Mesma receita, mesma chave por (tipo, empresa, data,
     * subgrupo) e TTL de 10 min.
     *
     * A chave leva a DATA: o mesmo subgrupo muda de valor por competencia.
     */
    const CHAVE_N4 =
      'casafruti_estoq_p_' +
      tipo +
      '_' +
      emp +
      '_' +
      (dataPedida || 'auto').replace(/\//g, '') +
      '_' +
      (codGrupoN4 || '-')
    /**
     * GRAVADOR DO N4 — compartilhado pelos dois caminhos (local e ERP).
     * Definido aqui para nao repetir o bloco de escrita duas vezes.
     */
    const gravarN4 = function (resp) {
      try {
        const quandoN4 = new Date().toISOString()
        let recN4 = null
        try {
          recN4 = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
            c: CHAVE_N4,
          })
        } catch (_) {}
        if (!recN4) {
          recN4 = new Record($app.findCollectionByNameOrId('sankhya_cache'))
          recN4.set('chave', CHAVE_N4)
        }
        resp.cache = { hit: false, idade_min: 0 }
        recN4.set('payload', JSON.stringify({ quando: quandoN4, dados: resp }))
        recN4.set('gerado_em', quandoN4)
        recN4.set('status', 'ok')
        $app.save(recN4)
      } catch (_) {}
    }
    if (/^\d+$/.test(codGrupoN4) && String(q.forcar || '') !== '1') {
      try {
        const recP = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
          c: CHAVE_N4,
        })
        if (recP) {
          const brutoP = recP.get('payload')
          let txtP = ''
          if (Array.isArray(brutoP) && brutoP.length && typeof brutoP[0] === 'number') {
            let outP = ''
            let iP = 0
            const bp = brutoP
            while (iP < bp.length) {
              const c1 = bp[iP++]
              if (c1 < 0x80) outP += String.fromCharCode(c1)
              else if (c1 >= 0xc0 && c1 < 0xe0)
                outP += String.fromCharCode(((c1 & 0x1f) << 6) | (bp[iP++] & 0x3f))
              else if (c1 >= 0xe0 && c1 < 0xf0) {
                const c2 = bp[iP++] & 0x3f
                const c3 = bp[iP++] & 0x3f
                outP += String.fromCharCode(((c1 & 0x0f) << 12) | (c2 << 6) | c3)
              } else {
                iP += 3
                outP += '?'
              }
            }
            txtP = outP
          } else txtP = String(brutoP || '')
          if (txtP) {
            const objP = JSON.parse(txtP)
            const quandoP = Date.parse(String(objP && objP.quando))
            if (quandoP && Date.now() - quandoP < 10 * 60 * 1000) {
              const dadosP = objP.dados
              if (dadosP && dadosP.ok) {
                dadosP.cache = { hit: true, idade_min: Math.round((Date.now() - quandoP) / 60000) }
                return e.json(200, dadosP)
              }
            }
          }
        }
      } catch (_) {}
    }
    if (/^\d+$/.test(codGrupoN4)) {
      /**
       * N4 TAMBÉM LÊ DO DETALHE LOCAL — 18/12/2026 (opção A, do dono).
       * =================================================================
       * O N2 e o N3 passaram a agregar de `casafruti_estoque_periodo` e o N1
       * fecha com eles. O N4 continuava indo ao ERP: medido no subgrupo
       * 110800 (BEBIDAS ALCOOLICAS), N3 = R$ 59.327,84 / 311 itens (local) e
       * N4 = R$ 59.452,66 / 312 produtos (ERP). A régua do dono exige
       * N3 = soma dos produtos de N4, então o N4 tem de falar a mesma língua.
       *
       * Se o detalhe tiver linhas para a competência, a lista de produtos sai
       * dele; senão cai no ERP, como antes.
       */
      let listaLocalN4 = null
      if (tipo === 'inventario') {
        try {
          const tokP = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
          const urlP = String($secrets.get('PB_INSTANCE_URL') || '')
          const acumP = []
          let pgP = 1
          while (pgP <= 20) {
            const rP = $http.send({
              url:
                urlP +
                '/api/collections/casafruti_estoque_periodo/records?perPage=1000&page=' +
                pgP +
                '&fields=codprod,qtd,custo,valor,descricao,codgrupo,codgrupai&filter=' +
                encodeURIComponent(
                  'periodo="' +
                    per +
                    '" && codemp=' +
                    emp +
                    ' && sequencia=2 && codgrupo=' +
                    codGrupoN4,
                ),
              method: 'GET',
              headers: { Authorization: tokP },
              timeout: 60,
            })
            const itP = (rP.json && rP.json.items) || []
            if (!itP.length) break
            for (const xP of itP) acumP.push(xP)
            if (itP.length < 1000) break
            pgP++
          }
          if (acumP.length) {
            /**
             * O NOME DO PRODUTO vem do ERP em uma consulta única (o detalhe
             * guarda `descricao`, que na carga sai vazia). Sem isso a lista do
             * nível 4 mostraria produto sem nome.
             */
            const nomeP = {}
            try {
              const rNm = rodar(
                'SELECT PRO.CODPROD, PRO.DESCRPROD FROM TGFPRO PRO ' +
                  'WHERE PRO.CODPROD IN ( SELECT PRO2.CODPROD FROM TGFPRO PRO2 ' +
                  '  JOIN TGFGRU G2 ON G2.CODGRUPOPROD = PRO2.CODGRUPOPROD ' +
                  '  WHERE G2.CODGRUPOPROD = ' +
                  codGrupoN4 +
                  ' )',
              )
              for (const ln of rNm.rows || []) {
                nomeP[String(n(ln[0]))] = ln[1] ? String(ln[1]) : ''
              }
            } catch (_) {}
            listaLocalN4 = acumP.map(function (xP) {
              const cp = n(xP.codprod)
              const qP = Number(xP.qtd) || 0
              const cP = Number(xP.custo) || 0
              const vP = Number(xP.valor) || 0
              return {
                codprod: cp,
                descrprod: nomeP[String(cp)] || (xP.descricao ? String(xP.descricao) : ''),
                saldo: qP,
                custo: cP,
                valor_estoque: vP,
                codgrupo: xP.codgrupo === null ? null : n(xP.codgrupo),
                codgrupai: xP.codgrupai === null ? null : n(xP.codgrupai),
                sem_custo: !(cP > 0.01),
                qtd_vendas: 0,
              }
            })
            try {
              console.log(
                '[estoque] N4 pelo detalhe emp=' +
                  emp +
                  ' grupo=' +
                  codGrupoN4 +
                  ' itens=' +
                  listaLocalN4.length,
              )
            } catch (_) {}
          }
        } catch (eP) {
          try {
            console.log('[estoque] N4 local falhou: ' + String(eP).slice(0, 110))
          } catch (_) {}
        }
      }
      if (listaLocalN4) {
        let somaP = 0
        for (const xP of listaLocalN4) somaP += Number(xP.valor_estoque) || 0
        let semP = 0
        for (const xP of listaLocalN4) if (xP.sem_custo && Number(xP.saldo) !== 0) semP++
        const nP = listaLocalN4.length
        const respN4 = {
          ok: true,
          empresa: emp,
          ano: ano,
          mes: mes,
          tipo_estoque: tipo,
          modo: 'produtos',
          grupo: Number(codGrupoN4),
          resumo: {
            valor: r2(somaP),
            valor_lista: r2(somaP),
            valor_soma_grupos: r2(somaP),
            linhas_lista: nP,
            truncada: false,
            tem_mais: false,
            sem_custo: semP,
            ruptura: { itens: 0, valor: 0 },
            sem_giro: { itens: 0, valor: 0 },
            excesso: { itens: 0, valor: 0 },
            normal: { itens: nP, valor: r2(somaP) },
          },
          itens: listaLocalN4,
        }
        gravarN4(respN4)
        return e.json(200, respN4)
      }
      const CTE_P =
        tipo === 'atual'
          ? 'WITH B AS ( SELECT EST.CODEMP, TRUNC(SYSDATE) DTREF, EST.CODPROD, ' +
            '  NVL(SUM(EST.ESTOQUE),0) QTDESTSD, NVL(SUM(EST.ESTOQUE),0) QTDINV ' +
            '  FROM TGFEST EST WHERE EST.CODEMP = ' +
            emp +
            '  GROUP BY EST.CODEMP, EST.CODPROD ) '
          : /**
             * EST. DEPOIS NO N4 — 18/12/2026 (TAREFA ESTOQUE do dono).
             * ======================================================
             * O nível 4 listava produto e valor com `QTDESTSD` (SEQUENCIA=1,
             * o EST. ANTES). Com a flag desmarcada o dono quer o EST. DEPOIS,
             * que é a contagem física: `TGFCTE.SEQUENCIA = 2`.
             *
             * Guardo as duas quantidades e o SELECT abaixo escolhe a de
             * `SALDO`: DEPOIS no inventário, ESTOQUE no saldo atual.
             */
            'WITH B AS ( SELECT CTE.CODEMP, CTE.DTCONTAGEM DTREF, CTE.CODPROD, ' +
            '  NVL(SUM(CASE WHEN CTE.SEQUENCIA = 1 THEN CTE.QTDEST ELSE 0 END),0) QTDESTSD, ' +
            /* QTDINV cai para seq 1 quando nao ha contagem — STOCK a, 22/12/2026.
               ATENCAO: NAO usar `NVL(SUM(seq2), SUM(seq1))`. MEDIDO: em data de
               fechamento nao existe SEQUENCIA = 2, e `SUM` de zero linhas devolve
               0 (nao NULL) — o NVL nunca cai no fallback e o grupo saia R$ 0,00
               com 87 linhas lidas. Por isso o teste e' CASE WHEN soma = 0. */
            '  CASE WHEN NVL(SUM(CASE WHEN CTE.SEQUENCIA = 2 THEN CTE.QTDEST END),0) = 0 ' +
            '       THEN NVL(SUM(CASE WHEN CTE.SEQUENCIA = 1 THEN CTE.QTDEST END),0) ' +
            '       ELSE SUM(CASE WHEN CTE.SEQUENCIA = 2 THEN CTE.QTDEST END) END QTDINV ' +
            '  FROM TGFCTE CTE WHERE CTE.CODEMP = ' +
            emp +
            '    AND CTE.SEQUENCIA IN (1,2) ' +
            (dataPedida
              ? "    AND CTE.DTCONTAGEM = TO_DATE('" + dataPedida + "','DD/MM/YYYY') "
              : '    AND CTE.DTCONTAGEM = ( SELECT MAX(C2.DTCONTAGEM) FROM TGFCTE C2 ' +
                '      WHERE C2.CODEMP = ' +
                emp +
                '        AND C2.SEQUENCIA = 1 ' +
                /* FECHAMENTO REAL, NAO CONTAGEM — STOCK a, 22/12/2026:
                   SEQUENCIA = 1 existe tambem nas datas de contagem (par 1/2),
                   entao o N2 caia na contagem e nao fechava com o N1. */
                '        AND NOT EXISTS ( SELECT 1 FROM TGFCTE C3 ' +
                '          WHERE C3.CODEMP = C2.CODEMP ' +
                '            AND C3.DTCONTAGEM = C2.DTCONTAGEM ' +
                '            AND C3.SEQUENCIA > 1 ) ' +
                "        AND C2.DTCONTAGEM < TO_DATE('01/" +
                proxM +
                '/' +
                anoFim +
                "','DD/MM/YYYY') ) ") +
            '  GROUP BY CTE.CODEMP, CTE.DTCONTAGEM, CTE.CODPROD ) '
      const sqlProdN4 =
        CTE_P +
        "SELECT B.CODPROD, NVL(PRO.DESCRPROD,'') DESCRPROD, " +
        /* SALDO = EST. DEPOIS (QTDINV) — ver comentário do CTE_P acima */
        '  ROUND(NVL(B.QTDINV,0),4) SALDO, ' +
        '  ROUND(NVL((SELECT MAX(TC.CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY TC.DTATUAL) FROM TGFCUS TC WHERE TC.CODEMP = B.CODEMP AND TC.CODPROD = B.CODPROD AND TC.DTATUAL <= B.DTREF), NVL(CFSA_GET_CUS_MED_SEM_ICMS(B.CODPROD, B.DTREF, ' +
        emp +
        ', NULL),0)),5) CUSTO, ' +
        '  ROUND(NVL(B.QTDINV,0) * NVL((SELECT MAX(TC.CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY TC.DTATUAL) FROM TGFCUS TC WHERE TC.CODEMP = B.CODEMP AND TC.CODPROD = B.CODPROD AND TC.DTATUAL <= B.DTREF), NVL(CFSA_GET_CUS_MED_SEM_ICMS(B.CODPROD, B.DTREF, ' +
        emp +
        ', NULL),0)),2) VALOR, ' +
        '  GRU.CODGRUPOPROD CODFILHO, NVL(GRUPAI.CODGRUPOPROD, GRU.CODGRUPOPROD) CODPAI, ' +
        /**
         * VENDAS POR PRODUTO — subquery CORRELACIONADA, nao JOIN agregado.
         * MEDIDO em 18/12/2026: o JOIN agregado (GROUP BY de todas as vendas
         * da empresa no periodo) levou a rota de 2,7 s para 11,2 s — ele
         * varre a TGFITE/TGFCAB inteira antes de cruzar. A subquery
         * correlacionada usa o indice por CODPROD e resolve em ~30 ms por
         * produto, que foi como a rota sempre respondeu em 2,7 s.
         */
        '  NVL(( SELECT SUM(ITE2.QTDNEG) FROM TGFCAB CAB2 ' +
        '        JOIN TGFITE ITE2 ON ITE2.NUNOTA = CAB2.NUNOTA ' +
        '        WHERE CAB2.CODEMP = ' +
        emp +
        '          AND ITE2.CODPROD = B.CODPROD ' +
        fV.replace(/CAB\./g, 'CAB2.') +
        '      ),0) QTD_VENDAS ' +
        'FROM B ' +
        'LEFT JOIN TGFPRO PRO ON PRO.CODPROD = B.CODPROD ' +
        'LEFT JOIN TGFGRU GRU ON GRU.CODGRUPOPROD = PRO.CODGRUPOPROD ' +
        'LEFT JOIN TGFGRU GRUPAI ON GRUPAI.CODGRUPOPROD = GRU.CODGRUPAI ' +
        'WHERE GRU.CODGRUPOPROD = ' +
        codGrupoN4 +
        ' ORDER BY 5 DESC'
      const rP = rodar(sqlProdN4)
      if (rP.erro) return e.json(502, { ok: false, erro: 'produtos do subgrupo: ' + rP.erro })
      const listaP = []
      let somaP = 0
      let nP = 0
      let semP = 0
      for (const row of rP.rows || []) {
        const qtdP = n(row[2])
        const custoP = n(row[3])
        const valorP = n(row[4])
        listaP.push({
          codprod: n(row[0]),
          descrprod: row[1] ? String(row[1]) : '',
          saldo: qtdP,
          custo: custoP,
          valor_estoque: valorP,
          codgrupo: row[5] === null ? null : n(row[5]),
          codgrupai: row[6] === null ? null : n(row[6]),
          sem_custo: !(custoP > 0.01),
          qtd_vendas: n(row[7]),
        })
        /**
         * DIAS E STATUS CALCULADOS AQUI — 18/12/2026.
         * O modo `?produtos=` do nivel 4 devolvia a coluna "Dias" vazia e
         * "Status" sempre NORMAL. A formula e a mesma do caminho antigo:
         *   DIAS   = SALDO / (VENDAS/30) · 999 sem venda e com saldo · NULL sem venda e sem saldo
         *   STATUS = RUPTURA (saldo 0 e vendeu) / SEM GIRO (saldo>0 e nao vendeu)
         *            / EXCESSO (dias>31) / NORMAL
         * Feito em JS e NAO como coluna no SQL: a versao com JOIN agregado
         * dentro da consulta levou a rota de 2,7 s para 10,1 s (medido).
         * Aqui o calculo e sobre 92 linhas ja lidas — custo zero.
         */
        const ult = listaP[listaP.length - 1]
        const vd = ult.qtd_vendas
        let d = null
        if (!(vd > 0)) d = ult.saldo > 0 ? 999 : null
        else d = Math.round((ult.saldo / (vd / 30)) * 10) / 10
        ult.dias = d
        ult.status =
          ult.saldo === 0 && vd > 0
            ? 'RUPTURA'
            : ult.saldo > 0 && !(vd > 0)
              ? 'SEM GIRO'
              : d !== null && d > 31
                ? 'EXCESSO'
                : 'NORMAL'
        somaP += valorP
        nP++
        if (!(custoP > 0.01) && qtdP !== 0) semP++
      }
      try {
        console.log(
          '[estoque] produtos-n4 emp=' +
            emp +
            ' codgrupo=' +
            codGrupoN4 +
            ' itens=' +
            nP +
            ' valor=' +
            r2(somaP),
        )
      } catch (_) {}
      const respP = {
        ok: true,
        empresa: emp,
        ano: ano,
        mes: mes,
        tipo_estoque: tipo,
        modo: 'produtos',
        grupos_pai: [],
        grupos_filho: [],
        resumo: {
          itens: nP,
          valor: r2(somaP),
          valor_lista: r2(somaP),
          valor_soma_grupos: r2(somaP),
          linhas_lista: nP,
          truncada: false,
          tem_mais: false,
          sem_custo: semP,
          ruptura: { itens: 0, valor: 0 },
          sem_giro: { itens: 0, valor: 0 },
          excesso: { itens: 0, valor: 0 },
          normal: { itens: nP, valor: r2(somaP) },
        },
        itens: listaP,
      }
      gravarN4(respP)
      return e.json(200, respP)
    }

    const modoGrupos = String(q.grupos || '') === '1'
    /**
     * CACHE DO N2/N3 — 20/12/2026 (Oportunidade 1, autorizada pelo dono).
     * ===================================================================
     * MEDIDO antes: N2 1.440 ms e N3 1.420 ms a CADA clique. O N1 tem cache
     * (`casafruti_estoque_atual_v2`), o N2/N3 nao tinham nenhum — toda troca
     * de nivel pagava o ERP.
     *
     * Mesmo padrao ja provado no Despesas (`casafruti_desp_*`, 12 s -> 50 ms):
     * chave por (tipo, empresa, data, grupo) com TTL de 10 min, e `forcar=1`
     * para ignorar. A chave leva a DATA porque o mesmo grupo tem numero
     * diferente em cada competencia — sem ela, virar o mes na tela devolveria
     * o valor do mes anterior.
     */
    const CHAVE_G =
      'casafruti_estoq_g_' +
      tipo +
      '_' +
      emp +
      '_' +
      (dataPedida || 'auto').replace(/\//g, '') +
      '_' +
      String(q.grupo || '-') +
      '_' +
      String(q.cobertura || '-')
    let ttlGruposMin = 10
    if (modoGrupos && String(q.forcar || '') !== '1') {
      try {
        const recCG = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
          c: CHAVE_G,
        })
        if (recCG) {
          const brutoCG = recCG.get('payload')
          let txtCG = ''
          if (Array.isArray(brutoCG) && brutoCG.length && typeof brutoCG[0] === 'number') {
            /* payload volta como BYTES UTF-8 — decodifica antes do JSON.parse */
            let outG = ''
            let iG = 0
            const bg = brutoCG
            while (iG < bg.length) {
              const c1 = bg[iG++]
              if (c1 < 0x80) outG += String.fromCharCode(c1)
              else if (c1 >= 0xc0 && c1 < 0xe0)
                outG += String.fromCharCode(((c1 & 0x1f) << 6) | (bg[iG++] & 0x3f))
              else if (c1 >= 0xe0 && c1 < 0xf0) {
                const c2 = bg[iG++] & 0x3f
                const c3 = bg[iG++] & 0x3f
                outG += String.fromCharCode(((c1 & 0x0f) << 12) | (c2 << 6) | c3)
              } else {
                iG += 3
                outG += '?'
              }
            }
            txtCG = outG
          } else txtCG = String(brutoCG || '')
          if (txtCG) {
            const objCG = JSON.parse(txtCG)
            const quandoCG = Date.parse(String(objCG && objCG.quando))
            if (quandoCG && Date.now() - quandoCG < ttlGruposMin * 60 * 1000) {
              const dadosCG = objCG.dados
              if (dadosCG && dadosCG.ok) {
                dadosCG.cache = {
                  hit: true,
                  idade_min: Math.round((Date.now() - quandoCG) / 60000),
                }
                return e.json(200, dadosCG)
              }
            }
          }
        }
      } catch (_) {}
    }
    if (modoGrupos) {
      const CTE_G =
        tipo === 'atual'
          ? 'WITH B AS ( SELECT EST.CODEMP, TRUNC(SYSDATE) DTREF, EST.CODPROD, ' +
            '  NVL(SUM(EST.ESTOQUE),0) QTDESTSD, NVL(SUM(EST.ESTOQUE),0) QTDINV ' +
            '  FROM TGFEST EST WHERE EST.CODEMP = ' +
            emp +
            '  GROUP BY EST.CODEMP, EST.CODPROD ) '
          : 'WITH B AS ( SELECT CTE.CODEMP, CTE.DTCONTAGEM DTREF, CTE.CODPROD, ' +
            '  NVL(SUM(CASE WHEN CTE.SEQUENCIA = 1 THEN CTE.QTDEST ELSE 0 END),0) QTDESTSD, ' +
            /* QTDINV cai para seq 1 quando nao ha contagem — STOCK a, 22/12/2026.
               ATENCAO: NAO usar `NVL(SUM(seq2), SUM(seq1))`. MEDIDO: em data de
               fechamento nao existe SEQUENCIA = 2, e `SUM` de zero linhas devolve
               0 (nao NULL) — o NVL nunca cai no fallback e o grupo saia R$ 0,00
               com 87 linhas lidas. Por isso o teste e' CASE WHEN soma = 0. */
            '  CASE WHEN NVL(SUM(CASE WHEN CTE.SEQUENCIA = 2 THEN CTE.QTDEST END),0) = 0 ' +
            '       THEN NVL(SUM(CASE WHEN CTE.SEQUENCIA = 1 THEN CTE.QTDEST END),0) ' +
            '       ELSE SUM(CASE WHEN CTE.SEQUENCIA = 2 THEN CTE.QTDEST END) END QTDINV ' +
            '  FROM TGFCTE CTE WHERE CTE.CODEMP = ' +
            emp +
            /* SEQUENCIA IN (1,2): senão o CASE da sequência 2 nunca casa (18/12/2026) */
            '    AND CTE.SEQUENCIA IN (1,2) ' +
            (dataPedida
              ? "    AND CTE.DTCONTAGEM = TO_DATE('" + dataPedida + "','DD/MM/YYYY') "
              : '    AND CTE.DTCONTAGEM = ( SELECT MAX(C2.DTCONTAGEM) FROM TGFCTE C2 ' +
                '      WHERE C2.CODEMP = ' +
                emp +
                '        AND C2.SEQUENCIA = 1 ' +
                /* FECHAMENTO REAL, NAO CONTAGEM — STOCK a, 22/12/2026:
                   SEQUENCIA = 1 existe tambem nas datas de contagem (par 1/2),
                   entao o N2 caia na contagem e nao fechava com o N1. */
                '        AND NOT EXISTS ( SELECT 1 FROM TGFCTE C3 ' +
                '          WHERE C3.CODEMP = C2.CODEMP ' +
                '            AND C3.DTCONTAGEM = C2.DTCONTAGEM ' +
                '            AND C3.SEQUENCIA > 1 ) ' +
                "        AND C2.DTCONTAGEM < TO_DATE('01/" +
                proxM +
                '/' +
                anoFim +
                "','DD/MM/YYYY') ) ") +
            /**
             * PENDÊNCIA DECLARADA — 18/12/2026.
             * ==============================
             * MEDIDO: N1 = R$ 563.064,13 / 4.591 itens (do detalhe local) e
             * N2 = R$ 576.292,75 / 4.709 itens (do ERP ao vivo). Os 118
             * produtos e R$ 13.228 de diferença vêm de FONTES diferentes,
             * não de cálculo: o detalhe local é uma foto da carga e o ERP é
             * a posição de agora.
             *
             * Fazer N1 = N2 ao centavo exige o N2 agregar de
             * `casafruti_estoque_periodo` (a mesma fonte do N1) em vez do
             * ERP. É mudança de arquitetura de leitura, precisa de
             * autorização do dono e ficou FORA desta rodada.
             */
            '  GROUP BY CTE.CODEMP, CTE.DTCONTAGEM, CTE.CODPROD ) '
      const sqlGrupos =
        CTE_G +
        'SELECT ' +
        '  NVL(GRUPAI.CODGRUPOPROD, GRU.CODGRUPOPROD) CODPAI, ' +
        "  NVL(GRUPAI.DESCRGRUPOPROD, NVL(GRU.DESCRGRUPOPROD,'(sem grupo)')) NOMPAI, " +
        '  GRU.CODGRUPOPROD CODFILHO, ' +
        "  NVL(GRU.DESCRGRUPOPROD,'(sem grupo)') NOMFILHO, " +
        '  COUNT(*) ITENS, ' +
        /**
         * ARREDONDA POR PRODUTO ANTES DE SOMAR — 18/12/2026.
         * O detalhe grava `valor` JA arredondado por produto (`qtd x custo`)
         * e o N1 soma esses valores. Somar `qtd x custo` cru e arredondar no
         * fim dava R$ 0,28 de diferenca na loja 1 (1.065.893,11 x
         * 1.065.893,39). Para o N2 fechar no CENTAVO com o N1, a conta tem
         * de ser a mesma: ROUND por produto, depois SUM.
         */
        /* EST. DEPOIS (QTDINV) — TAREFA ESTOQUE 18/12/2026: a quantidade e o
           valor do nível passam a ser a contagem física, não o EST. ANTES. */
        '  SUM(ROUND(NVL(B.QTDINV,0) * NVL((SELECT MAX(TC.CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY TC.DTATUAL) FROM TGFCUS TC WHERE TC.CODEMP = B.CODEMP AND TC.CODPROD = B.CODPROD AND TC.DTATUAL <= B.DTREF), NVL(CFSA_GET_CUS_MED_SEM_ICMS(B.CODPROD, B.DTREF, ' +
        emp +
        ', NULL),0)),2)) VALOR, ' +
        '  ROUND(SUM(NVL(B.QTDINV,0)),4) SALDO, ' +
        '  SUM(CASE WHEN NVL(B.QTDINV,0) <> 0 AND NVL((SELECT MAX(TC.CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY TC.DTATUAL) FROM TGFCUS TC WHERE TC.CODEMP = B.CODEMP AND TC.CODPROD = B.CODPROD AND TC.DTATUAL <= B.DTREF), NVL(CFSA_GET_CUS_MED_SEM_ICMS(B.CODPROD, B.DTREF, ' +
        emp +
        ', NULL),0)) <= 0.01 THEN 1 ELSE 0 END) SEM_CUSTO ' +
        'FROM B ' +
        'LEFT JOIN TGFPRO PRO ON PRO.CODPROD = B.CODPROD ' +
        'LEFT JOIN TGFGRU GRU ON GRU.CODGRUPOPROD = PRO.CODGRUPOPROD ' +
        'LEFT JOIN TGFGRU GRUPAI ON GRUPAI.CODGRUPOPROD = GRU.CODGRUPAI ' +
        /**
         * MESMOS GRUPOS EXCLUÍDOS DO N1 — 18/12/2026 (TAREFA ESTOQUE).
         * ==========================================================
         * O DONO: "N1 e N2 do card estoques estão divergentes".
         *
         * CAUSA MEDIDA (loja 1, tipo `atual`): N1 = R$ 745.013,30 e
         * N2 = R$ 925.582,87 — diferença de R$ 180.569,57. O valor do grupo
         * 150000 (DESPESAS) no N2 era R$ 180.569,22: a diferença ERA esse
         * grupo.
         *
         * O N1 e o detalhe excluem 130300, 140000, 150000 e 160000 — despesa,
         * serviço e ativo fixo não são mercadoria em prateleira (decisão do
         * dono de 09/12). O modo `?grupos=1`, criado depois para acelerar
         * N2/N3, agregava TODOS os grupos e reintroduzia o que o N1 excluía.
         * Enquanto isso, N1 nunca poderia ser igual a N2.
         *
         * AGORA o agregado de grupos aplica o MESMO filtro, nos dois tipos
         * (inventário e saldo atual).
         */
        'WHERE (GRU.CODGRUPOPROD IS NULL OR GRU.CODGRUPOPROD NOT IN ' +
        '(130300, 140000, 150000, 160000)) ' +
        '  AND (GRU.CODGRUPAI IS NULL OR GRU.CODGRUPAI NOT IN ' +
        '(140000, 150000, 160000)) ' +
        'GROUP BY NVL(GRUPAI.CODGRUPOPROD, GRU.CODGRUPOPROD), ' +
        "  NVL(GRUPAI.DESCRGRUPOPROD, NVL(GRU.DESCRGRUPOPROD,'(sem grupo)')), " +
        "  GRU.CODGRUPOPROD, NVL(GRU.DESCRGRUPOPROD,'(sem grupo)')"
      /**
       * N2/N3 AGREGAM DO DETALHE LOCAL — 18/12/2026 (opção A, do dono).
       * ==============================================================
       * O DONO: "os níveis N1..N4 devem exibir EST. DEPOIS quando a flag
       * estiver desmarcada". E a régua: "N1 = SOMA DOS GRUPOS DE N2".
       *
       * MEDIDO antes desta correção: N1 = R$ 563.064,13 / 4.591 itens e
       * N2 = R$ 576.292,75 / 4.709 itens. A diferença de R$ 13.228,62 vinha
       * de 118 produtos que existem no ERP ao vivo e não na tabela local.
       * Duas FONTES, duas fotos — nenhuma conta fecha no centavo assim.
       *
       * OPÇÃO A (autorizada): o N2/N3 passa a agregar de
       * `casafruti_estoque_periodo` — a MESMA tabela que alimenta o agregado
       * do N1. Assim N1 = soma de N2 por construção, não por coincidência.
       *
       * O ERP continua como RECURSO: se a competência não estiver carregada
       * (tabela local vazia), a consulta ao vivo de sempre é usada. Nenhuma
       * tela fica vazia.
       *
       * Só vale para `inventario`: o saldo atual (`atual`) não é gravado no
       * detalhe — a carga grava inventário —, e ali o TGFEST é a fonte certa.
       */
      let rG = null
      let fonteGrupos = 'erp'
      /**
       * O DETALHE LOCAL NAO SERVE TODA DATA — STOCK a, 22/12/2026.
       * =========================================================
       * MEDIDO: `casafruti_estoque_periodo` tem produto a produto em 47 dos
       * 412 pares (loja x data) — so' as datas de CONTAGEM. Nas datas de
       * fechamento (30/11 etc.) ele simplesmente nao tem linha.
       *
       * Como o N1 passou a exibir o FECHAMENTO (item STOCK b), o N2 tentava
       * o detalhe local, recebia 0 linhas e devolvia o valor da contagem de
       * 10/11 — por isso a soma dos grupos nunca fechava com o N1.
       *
       * AGORA: com `data_ref` explicita, o detalhe local so' e' usado se ele
       * realmente tem aquela data. Sem linha, cai no ERP, que tem todas.
       */
      let detalheTemData = true
      if (tipo === 'inventario' && dataPedida) {
        try {
          const dtIso = dataPedida.split('/').reverse().join('-')
          const chk = $app.findRecordsByFilter(
            'casafruti_estoque_periodo',
            'codemp = ' + emp + " && data_ref = '" + dtIso + "'",
            '',
            1,
            0,
          )
          detalheTemData = !!(chk && chk.length)
        } catch (_) {
          detalheTemData = false
        }
      }
      if (tipo === 'inventario' && detalheTemData) {
        try {
          const tokL = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
          const urlL = String($secrets.get('PB_INSTANCE_URL') || '')
          const gruposPaiLocal = {}
          const gruposFilhoLocal = {}
          let lidas = 0
          let pgL = 1
          while (pgL <= 20) {
            const rL = $http.send({
              url:
                urlL +
                '/api/collections/casafruti_estoque_periodo/records?perPage=1000&page=' +
                pgL +
                '&fields=codprod,codgrupo,codgrupai,valor,qtd,custo&filter=' +
                encodeURIComponent('periodo="' + per + '" && codemp=' + emp + ' && sequencia=2'),
              method: 'GET',
              headers: { Authorization: tokL },
              timeout: 60,
            })
            const itL = (rL.json && rL.json.items) || []
            if (!itL.length) break
            for (const xL of itL) {
              const codFilho =
                xL.codgrupo === null || xL.codgrupo === undefined ? null : Number(xL.codgrupo)
              const codPai =
                xL.codgrupai === null || xL.codgrupai === undefined
                  ? codFilho
                  : Number(xL.codgrupai)
              /**
               * MESMOS GRUPOS EXCLUÍDOS DO N1 — despesa, serviço e ativo fixo
               * não são mercadoria em prateleira (decisão do dono 09/12).
               * Aplico aqui para o N2 falar do mesmo universo do N1.
               */
              const excluidos = [130300, 140000, 150000, 160000]
              const excluidosPai = [140000, 150000, 160000]
              if (excluidos.indexOf(codFilho) >= 0) continue
              if (codPai !== null && excluidosPai.indexOf(codPai) >= 0) continue
              if (codPai !== null && excluidos.indexOf(codPai) >= 0) continue
              const vL = Number(xL.valor) || 0
              const qL = Number(xL.qtd) || 0
              const cP = String(codPai === null ? 'sem' : codPai)
              const cF = String(codFilho === null ? 'sem' : codFilho)
              if (!gruposPaiLocal[cP]) {
                gruposPaiLocal[cP] = {
                  valor: 0,
                  saldo: 0,
                  itens: 0,
                  sem_custo: 0,
                  valor_sem: 0,
                  saldo_sem: 0,
                }
              }
              if (!gruposFilhoLocal[cF]) {
                gruposFilhoLocal[cF] = {
                  valor: 0,
                  saldo: 0,
                  itens: 0,
                  sem_custo: 0,
                  valor_sem: 0,
                  saldo_sem: 0,
                  pai: codPai,
                }
              }
              const ehSemL = !(Number(xL.custo) > 0.01) && qL !== 0
              for (const alvoL of [gruposPaiLocal[cP], gruposFilhoLocal[cF]]) {
                alvoL.valor += vL
                alvoL.saldo += qL
                alvoL.itens += 1
                if (ehSemL) {
                  alvoL.sem_custo += 1
                  alvoL.valor_sem = (alvoL.valor_sem || 0) + vL
                  alvoL.saldo_sem = (alvoL.saldo_sem || 0) + qL
                }
              }
              lidas++
            }
            if (itL.length < 1000) break
            pgL++
          }
          if (lidas > 0) {
            /**
             * A tabela local não guarda o NOME do grupo, e o N2 precisa dele.
             * Os nomes vêm do cadastro `grupos` do PocketBase (mesma fonte que
             * o resto do PGE usa), com o código como recurso quando faltar.
             */
            /**
             * NOME DOS GRUPOS — vem do ERP em UMA consulta, junto dos códigos
             * que o detalhe já tem. Antes eu tentava a coleção `grupos` do
             * PocketBase, que não tem os campos `codigo`/`nome` que usei:
             * o resultado era o código cru entre parênteses na tela,
             * "(110000)" em vez de "MERCEARIA".
             */
            const nomeGrupo = {}
            try {
              const rNom = rodar(
                'SELECT GRU.CODGRUPOPROD, GRU.DESCRGRUPOPROD, ' +
                  '  GRUPAI.CODGRUPOPROD CODPAI, GRUPAI.DESCRGRUPOPROD NOMPAI ' +
                  'FROM TGFGRU GRU ' +
                  'LEFT JOIN TGFGRU GRUPAI ON GRUPAI.CODGRUPOPROD = GRU.CODGRUPAI',
              )
              for (const ln of rNom.rows || []) {
                const cF = n(ln[0])
                const nF = ln[1] ? String(ln[1]) : ''
                const cP = ln[2] === null || ln[2] === undefined ? null : n(ln[2])
                const nP = ln[3] ? String(ln[3]) : ''
                if (cF && nF) nomeGrupo[String(cF)] = nF
                if (cP && nP) nomeGrupo[String(cP)] = nP
              }
            } catch (eNom) {
              try {
                console.log('[estoque] nomes de grupo falhou: ' + String(eNom).slice(0, 90))
              } catch (_) {}
            }
            const achatar = function (mapa, comPai) {
              const out = []
              for (const k of Object.keys(mapa)) {
                const a = mapa[k]
                const cod = k === 'sem' ? null : Number(k)
                out.push({
                  cod: cod,
                  nome: nomeGrupo[k] || '(' + k + ')',
                  pai: comPai ? a.pai : undefined,
                  itens: a.itens,
                  saldo: Math.round(a.saldo * 10000) / 10000,
                  valor_estoque: Math.round(a.valor * 100) / 100,
                  sem_custo: a.sem_custo,
                  valor_sem_custo: Math.round((a.valor_sem || 0) * 100) / 100,
                  saldo_sem_custo: Math.round((a.saldo_sem || 0) * 10000) / 10000,
                  custo_medio: a.saldo ? Math.round((a.valor / a.saldo) * 100000) / 100000 : 0,
                })
              }
              return out
            }
            rG = {
              rows: [],
              local: {
                pai: achatar(gruposPaiLocal, false),
                filho: achatar(gruposFilhoLocal, true),
              },
            }
            fonteGrupos = 'detalhe'
          }
        } catch (eL) {
          try {
            console.log('[estoque] grupos local falhou: ' + String(eL).slice(0, 120))
          } catch (_) {}
        }
      }
      if (!rG) rG = rodar(sqlGrupos)
      if (rG.erro) return e.json(502, { ok: false, erro: 'agregado de grupos: ' + rG.erro })
      const mPai = {}
      const mFilho = {}
      let somaPai = 0
      let itensPai = 0
      let semPai = 0
      /**
       * DUAS FORMAS DE `rG` — 18/12/2026.
       * `local` vem do detalhe (opção A) já agregado e com os valores finais;
       * `rows` vem do ERP, uma linha por (pai, filho) que ainda precisa ser
       * acumulada. Normalizo as duas aqui para o resto do código não mudar.
       */
      const linhasG = []
      if (rG.local) {
        for (const p of rG.local.pai) {
          linhasG.push({
            codPai: p.cod,
            nomPai: p.nome,
            codFilho: p.cod,
            nomFilho: p.nome,
            itens: p.itens,
            valor: p.valor_estoque,
            saldo: p.saldo,
            sem: p.sem_custo,
            valorSem: p.valor_sem_custo,
            saldoSem: p.saldo_sem_custo,
          })
        }
        /**
         * No local, pai e filho são somas independentes do MESMO detalhe: o
         * laço abaixo acumula `filho` nos dois mapas. Para não dobrar o pai,
         * marco os filhos com valor 0 e transfiro só os itens.
         */
        for (const f of rG.local.filho) {
          linhasG.push({
            codPai: f.pai,
            nomPai: '',
            codFilho: f.cod,
            nomFilho: f.nome,
            itens: f.itens,
            /**
             * VALOR REAL DO FILHO — 18/12/2026.
             * Eu tinha deixado `valor: 0` para não dobrar o pai, mas o laço
             * grava o filho no mapa dele com esse valor: o N3 saía R$ 0,00
             * (medido). No modo local o pai é gravado por caminho próprio
             * (`somenteFilho`), então o filho pode — e deve — carregar o seu.
             */
            valor: f.valor_estoque,
            saldo: f.saldo,
            sem: f.sem_custo,
            valorSem: f.valor_sem_custo,
            saldoSem: f.saldo_sem_custo,
            somenteFilho: true,
          })
        }
      } else {
        for (const row of rG.rows || []) {
          linhasG.push({
            codPai: row[0] === null ? null : n(row[0]),
            nomPai: row[1] ? String(row[1]) : '(sem grupo)',
            codFilho: row[2] === null ? null : n(row[2]),
            nomFilho: row[3] ? String(row[3]) : '(sem grupo)',
            itens: n(row[4]),
            valor: n(row[5]),
            saldo: n(row[6]),
            sem: n(row[7]),
            /* colunas novas do SQL (item c, 20/12/2026) */
            valorSem: n(row[8]),
            saldoSem: n(row[9]),
          })
        }
      }
      for (const L of linhasG) {
        const codPai = L.codPai
        const nomPai = L.nomPai
        const codFilho = L.codFilho
        const nomFilho = L.nomFilho
        const itensG = L.itens
        const valorG = L.valor
        const saldoG = L.saldo
        const semG = L.sem
        const kP = String(codPai === null || codPai === undefined ? 'sem' : codPai)
        const kF = String(codFilho === null || codFilho === undefined ? 'sem' : codFilho)
        if (!mPai[kP])
          mPai[kP] = {
            cod: codPai,
            nome: nomPai,
            itens: 0,
            saldo: 0,
            valor: 0,
            sem_custo: 0,
            valor_sem: 0,
            saldo_sem: 0,
          }
        if (!mFilho[kF]) {
          mFilho[kF] = {
            cod: codFilho,
            /* no modo local o filho carrega o próprio pai (ver `achatar`) */
            pai: L.somenteFilho ? codPai : codPai,
            nome: nomFilho,
            itens: 0,
            saldo: 0,
            valor: 0,
            sem_custo: 0,
            valor_sem: 0,
            saldo_sem: 0,
          }
        }
        /**
         * QUANDO VEM DO DETALHE, O PAI JÁ É SOMA PRONTA — 18/12/2026.
         * No modo `local` o pai já traz o total do detalhe. Acumular o valor
         * do pai E dos filhos dobraria. Então:
         *  · linha de PAI (sem `somenteFilho`): grava valor/saldo/itens direto;
         *  · linha de FILHO: acumula só no mapa de filho.
         */
        if (rG.local) {
          if (!L.somenteFilho) {
            mPai[kP].itens = itensG
            mPai[kP].saldo = saldoG
            mPai[kP].valor = valorG
            mPai[kP].sem_custo = semG
            mPai[kP].valor_sem = L.valorSem || 0
            mPai[kP].saldo_sem = L.saldoSem || 0
            if (!mPai[kP].nome || mPai[kP].nome === '') mPai[kP].nome = nomPai
            somaPai += valorG
            itensPai += itensG
            semPai += semG
          } else {
            mFilho[kF].itens = itensG
            mFilho[kF].saldo = saldoG
            mFilho[kF].valor = valorG
            mFilho[kF].sem_custo = semG
            mFilho[kF].valor_sem = L.valorSem || 0
            mFilho[kF].saldo_sem = L.saldoSem || 0
            if (nomFilho) mFilho[kF].nome = nomFilho
            if (codPai !== null && codPai !== undefined) mFilho[kF].pai = codPai
          }
          continue
        }
        for (const alvo of [mPai[kP], mFilho[kF]]) {
          alvo.itens += itensG
          alvo.saldo += saldoG
          alvo.valor += valorG
          alvo.sem_custo += semG
          alvo.valor_sem += L.valorSem || 0
          alvo.saldo_sem += L.saldoSem || 0
        }
        somaPai += valorG
        itensPai += itensG
        semPai += semG
      }
      const fechar = function (m) {
        const out = []
        for (const k of Object.keys(m)) {
          const a = m[k]
          out.push({
            cod: a.cod,
            pai: a.pai === undefined ? null : a.pai,
            nome: a.nome,
            itens: a.itens,
            saldo: Math.round(a.saldo * 10000) / 10000,
            valor_estoque: Math.round(a.valor * 100) / 100,
            custo_medio: a.saldo ? Math.round((a.valor / a.saldo) * 100000) / 100000 : null,
            sem_custo: a.sem_custo,
            /**
             * RECORTE SEM CUSTO POR GRUPO — 20/12/2026 (item c).
             * `valor_sem_custo`/`saldo_sem_custo` sao o valor e a quantidade
             * SO dos produtos sem custo daquele grupo. Sem eles a tela nao
             * tinha como mostrar o recorte e repetia o total do grupo.
             *
             * NOMES ALINHADOS AO N1 — 20/12/2026 (Oportunidade 2).
             * O N1 devolve `sem_valor` (dinheiro) e `sem_itens` (contagem).
             * O N2/N3 devolvia `sem_custo`, que parece dinheiro e e CONTAGEM
             * — foi exatamente esse nome que me fez escrever o primeiro
             * defeito desta rodada (a linha mostrava o valor do grupo inteiro
             * porque eu tratava `sem_custo` como se fosse o valor).
             *
             * Agora os tres nomes convivem, com o significado explicito:
             *   sem_itens        = QUANTOS produtos sem custo (contagem)
             *   sem_valor        = QUANTO em R$ esses produtos somam
             *   sem_custo        = MANTIDO por compatibilidade (= sem_itens)
             *   valor_sem_custo  = MESMO que sem_valor (nome antigo, 20/12)
             *   saldo_sem_custo  = quantidade fisica desses produtos
             */
            sem_itens: a.sem_custo,
            sem_valor: Math.round((a.valor_sem || 0) * 100) / 100,
            valor_sem_custo: Math.round((a.valor_sem || 0) * 100) / 100,
            saldo_sem_custo: Math.round((a.saldo_sem || 0) * 10000) / 10000,
          })
        }
        out.sort(function (x, y) {
          return y.valor_estoque - x.valor_estoque
        })
        return out
      }
      const gruposPai = fechar(mPai)
      const gruposFilho = fechar(mFilho)
      let somaFilho = 0
      for (const g of gruposFilho) somaFilho += g.valor_estoque
      try {
        console.log(
          '[estoque] grupos-sql emp=' +
            emp +
            ' linhas=' +
            (rG.rows || []).length +
            ' pais=' +
            gruposPai.length +
            ' filhos=' +
            gruposFilho.length +
            ' valorPai=' +
            r2(somaPai) +
            ' valorFilho=' +
            r2(somaFilho),
        )
      } catch (_) {}
      /**
       * GRAVA O CACHE DO N2/N3 — 20/12/2026 (Oportunidade 1).
       * A resposta inteira fica em `sankhya_cache` por 10 min: a proxima
       * troca de nivel abre em ~50 ms em vez de 1.440 ms.
       * Grava o JSON COMPLETO (nao recorta) para qualquer campo novo entrar
       * sem mudar a chave — o mesmo padrao do Despesas.
       */
      const respG = {
        ok: true,
        empresa: emp,
        ano: ano,
        mes: mes,
        tipo_estoque: tipo,
        modo: 'grupos',
        grupos_pai: gruposPai,
        grupos_filho: gruposFilho,
        resumo: {
          itens: itensPai,
          valor: r2(somaPai),
          valor_lista: r2(somaPai),
          valor_soma_grupos: r2(somaPai),
          linhas_lista: (rG.rows || []).length,
          truncada: false,
          tem_mais: false,
          sem_custo: semPai,
          ruptura: { itens: 0, valor: 0 },
          sem_giro: { itens: 0, valor: 0 },
          excesso: { itens: 0, valor: 0 },
          normal: { itens: itensPai, valor: r2(somaPai) },
        },
        itens: [],
      }
      /* grava o cache DEPOIS de montar a resposta, antes de devolver */
      try {
        const quandoG = new Date().toISOString()
        let recSG = null
        try {
          recSG = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: CHAVE_G })
        } catch (_) {}
        if (!recSG) {
          recSG = new Record($app.findCollectionByNameOrId('sankhya_cache'))
          recSG.set('chave', CHAVE_G)
        }
        respG.cache = { hit: false, idade_min: 0 }
        recSG.set('payload', JSON.stringify({ quando: quandoG, dados: respG }))
        recSG.set('gerado_em', quandoG)
        recSG.set('status', 'ok')
        $app.save(recSG)
      } catch (eSG) {
        try {
          console.log('[estoque] cache grupos gravacao falhou: ' + String(eSG).slice(0, 110))
        } catch (_) {}
      }
      return e.json(200, respG)
    }

    let listaCodigos = []
    try {
      /**
       * Faixa de 3.000 em CODPROD: a lista tem 6.044 códigos em RIO 2 e os
       * códigos vão de 1 a 20 milhões, então a faixa é por valor com salto
       * grande. O laço para quando uma faixa vem incompleta.
       */
      const PASSOS_LISTA = 3000
      let deC = 0
      let voltasC = 0
      while (voltasC < 40) {
        /**
         * Sobre a subconsulta, filtro pelo MAIOR código da faixa. Uso
         * `MIN(CODPROD)` do lote anterior como ponto de partida para não
         * repetir.
         */
        /**
         * `ROWNUM <= 4000`: o gateway corta em 5.000 linhas por requisição,
         * então cada lote pede MENOS que isso. Assim o corte nunca acontece
         * no meio do lote e o `deC` (último código lido) é confiável.
         */
        const sqlFaixaC =
          'SELECT CODPROD FROM (' +
          sqlCodigos +
          ') WHERE CODPROD > ' +
          deC +
          ' AND ROWNUM <= 4000 ORDER BY CODPROD'
        const rC = rodar(sqlFaixaC)
        if (rC.erro) break
        const linhasC = rC.rows || []
        for (const row of linhasC) listaCodigos.push(Number(row[0]))
        if (!linhasC.length) break
        /* avança para depois do último código lido */
        const ultimoC = Number(linhasC[linhasC.length - 1][0])
        if (ultimoC === deC) break
        deC = ultimoC
        if (linhasC.length < 4000) break
        voltasC++
      }
      try {
        console.log(
          '[estoque] lista de codigos: ' +
            listaCodigos.length +
            ' em ' +
            (voltasC + 1) +
            ' faixa(s)',
        )
      } catch (_) {}
    } catch (_) {}

    const usarFaixa = /^\d+$/.test(String(faixaDe))
    const idxDe = usarFaixa ? faixaDe : 0
    const idxAte =
      usarFaixa && /^\d+$/.test(String(faixaAte))
        ? faixaAte
        : Math.min(listaCodigos.length, idxDe + FAIXA_TAM) - 1
    const deAtual = listaCodigos.length ? listaCodigos[Math.min(idxDe, listaCodigos.length - 1)] : 0
    const ateAtual = listaCodigos.length
      ? listaCodigos[Math.min(idxAte, listaCodigos.length - 1)]
      : 0

    let rIt = rodar(aplicarFaixa(SQL, deAtual, ateAtual))
    if (rIt.erro) return e.json(502, { ok: false, erro: rIt.erro })
    const linhasEsta = (rIt.rows || []).length
    /**
     * `tem_mais` compara ÍNDICES com o tamanho da lista de códigos — não o
     * número de linhas devolvidas, que pode vir menor por produto sem
     * movimento no período.
     */
    const temMais = idxAte < listaCodigos.length - 1
    rIt = { rows: rIt.rows || [] }
    try {
      console.log(
        '[estoque] faixaidx ' +
          idxDe +
          '-' +
          idxAte +
          '/' +
          listaCodigos.length +
          ' linhas=' +
          linhasEsta +
          ' tem_mais=' +
          temMais,
      )
    } catch (_) {}

    /** total do ERP (uma linha) — é o número que o rodapé deve mostrar */
    let totalOracle = null
    let itensOracle = 0
    try {
      /**
       * TOTAL CONFORME A BASE — Estoque b1 (08/12/2026)
       * ==============================================
       * Com "usar saldo atual" marcado, o total do nível 1 divergia do "valor
       * estoque" do nível 2.
       *
       * CAUSA: este agregado lia TGFCTE (CONTAGENS) em qualquer caso. Sem
       * `dataPedida` (saldo atual), somava SEQUENCIA=1 de TODOS os meses da
       * loja — R$ 29,1 Mi onde o nível 2 mostrava R$ 795 mil.
       *
       * `atual` soma TGFEST; `inventario` soma TGFCTE na data pedida.
       */
      const sqlTot =
        tipo === 'atual'
          ? /**
             * TOTAL DO SALDO ATUAL COM OS MESMOS FILTROS — 18/12/2026.
             * ========================================================
             * TAREFA ESTOQUE do dono: "N1 e N2 do card estoques divergentes
             * quando a flag 'usar saldo atual' está marcada".
             *
             * CAUSA MEDIDA (loja 1): N1 = R$ 923.622,34 e N2 = R$ 743.053,52
             * — diferença de R$ 180.568,82, que é exatamente o grupo 150000
             * (DESPESAS) somado no total.
             *
             * Esta consulta de total somava TGFEST SEM o filtro de grupo que
             * o detalhe e o N2 aplicam. `itens` já vinha certo (4.673) porque
             * a lista filtrava; só o VALOR não filtrava. Rodapé e grade
             * falavam de universos diferentes.
             *
             * AGORA usa os mesmos LEFT JOIN + os dois níveis de exclusão.
             */
            'SELECT ROUND(SUM(NVL(EST.ESTOQUE,0) * NVL(CFSA_GET_CUS_MED_SEM_ICMS(EST.CODPROD, TRUNC(SYSDATE), EST.CODEMP, NULL),0)),2), COUNT(*) ' +
            'FROM TGFEST EST ' +
            'LEFT JOIN TGFPRO P ON P.CODPROD = EST.CODPROD ' +
            'LEFT JOIN TGFGRU G ON G.CODGRUPOPROD = P.CODGRUPOPROD ' +
            'WHERE EST.CODEMP = ' +
            emp +
            '  AND (G.CODGRUPOPROD IS NULL OR G.CODGRUPOPROD NOT IN ' +
            '(130300, 140000, 150000, 160000)) ' +
            '  AND (G.CODGRUPAI IS NULL OR G.CODGRUPAI NOT IN ' +
            '(130300, 140000, 150000, 160000))'
          : /**
             * SEM `data_ref`, RESOLVE A ÚLTIMA CONTAGEM — Estoque c/d (08/12/2026)
             * ==================================================================
             * MEDIDO em RIO 2: a lista somava R$ 1.790.676,93 e o rodapé dizia
             * R$ 39.297.886,20 — 25 vezes maior.
             *
             * CAUSA: sem `data_ref` este agregado não filtrava data nenhuma e
             * somava `SEQUENCIA = 1` de TODOS os meses da loja. O detalhe
             * (CTE_BASE) sempre resolveu a contagem mais recente; o total não.
             *
             * Agora usa a MESMA subquery do detalhe: a contagem mais recente
             * até o fim do mês pedido. Rodapé e lista falam do mesmo retrato.
             */
            'SELECT ROUND(SUM(NVL(C.QTDEST,0) * NVL(CFSA_GET_CUS_MED_SEM_ICMS(C.CODPROD, C.DTCONTAGEM, C.CODEMP, NULL),0)),2), COUNT(*) ' +
            'FROM TGFCTE C WHERE C.CODEMP = ' +
            emp +
            ' AND C.SEQUENCIA = 1 ' +
            (dataPedida
              ? "AND C.DTCONTAGEM = TO_DATE('" + dataPedida + "','DD/MM/YYYY')"
              : 'AND C.DTCONTAGEM = ( SELECT MAX(C2.DTCONTAGEM) FROM TGFCTE C2 ' +
                '  WHERE C2.CODEMP = ' +
                emp +
                '    AND C2.SEQUENCIA = 1 ' +
                "    AND C2.DTCONTAGEM < TO_DATE('01/" +
                proxM +
                '/' +
                anoFim +
                "','DD/MM/YYYY') )")
      const rT = rodar(sqlTot)
      if (rT && !rT.erro && rT.rows && rT.rows[0]) {
        totalOracle = n(rT.rows[0][0])
        itensOracle = n(rT.rows[0][1])
      }
    } catch (_) {}

    /**
     * CUSTO NA DATA DO INVENTÁRIO — item l.d (08/12/2026)
     * ==================================================
     * O DONO comparou RIO 2 no nível 1 (R$ 1,13 Mi) com o rodapé do nível 2
     * (R$ 1,76 Mi) e perguntou qual estava certo. MEDIDO: os dois números
     * vinham de custos de DATAS DIFERENTES.
     *
     *  · nível 1 lê `casafruti_estoque_resumo`, alimentado pela carga com
     *    `CFSA_GET_CUS_MED_SEM_ICMS(produto, DTCONTAGEM, empresa)` — o custo
     *    NA DATA DO INVENTÁRIO (regra do dono).
     *  · nível 2 lia `casafruti_custo` com `sort=-data_ref` — o custo MAIS
     *    RECENTE, de dezembro, aplicado a quantidades de 13/11.
     *
     * Em novembro o custo subiu; por isso o nível 2 saía ~56% maior.
     *
     * CORREÇÃO: o nível 2 passa a usar o VALOR JÁ GRAVADO em
     * `casafruti_estoque_periodo` (que é qtd × custo na data, feito pela
     * carga). Só cai para `casafruti_custo` quando o produto não estiver
     * naquela tabela — e aí usa o registro ANTERIOR OU IGUAL à data do
     * inventário, nunca o mais recente.
     */
    const dataRefInv = (function () {
      const d = String(q.data_ref || '').slice(0, 10)
      if (/^\d{4}-\d{2}-\d{2}$/.test(d)) return d
      /* sem data no pedido: usa a data da própria linha do detalhe */
      let achou = null
      for (const row of rIt.rows || []) {
        const iso = isoData(row[1])
        if (iso && (!achou || iso > achou)) achou = iso
      }
      return achou
    })()

    /** valor por produto JÁ calculado na data do inventário */
    const valorNaData = {}
    try {
      const tokV = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
      const urlV = String($secrets.get('PB_INSTANCE_URL') || '')
      const perV = String(ano) + String(mes).padStart(2, '0')
      let pgV = 1
      while (pgV <= 12) {
        const rV = $http.send({
          url:
            urlV +
            '/api/collections/casafruti_estoque_periodo/records?perPage=1000&page=' +
            pgV +
            '&fields=codprod,qtd,valor&filter=' +
            encodeURIComponent('periodo="' + perV + '" && codemp=' + emp),
          method: 'GET',
          headers: { Authorization: tokV },
          timeout: 60,
        })
        const itV = (rV.json && rV.json.items) || []
        if (!itV.length) break
        for (const x of itV) {
          valorNaData[String(x.codprod)] = {
            qtd: Number(x.qtd) || 0,
            valor: Number(x.valor) || 0,
          }
        }
        if (itV.length < 1000) break
        pgV++
      }
    } catch (_) {}

    /**
     * Custo unitário de reserva: o registro com `data_ref` MAIS RECENTE que
     * NÃO ultrapasse a data do inventário (`<=`). Antes era `sort=-data_ref`
     * puro, que pegava o custo de hoje.
     */
    /**
     * MAPA DE CUSTO DA BASE LOCAL — em LOTES e só dos produtos do detalhe
     * ===================================================================
     * item (b) do dono, autorizado em 16/12/2026. Antes este bloco paginava a
     * TABELA INTEIRA por HTTP: MEDIDO **6.752 ms e 80.000 linhas lidas** a
     * cada abertura, para usar o resultado como mera reserva.
     *
     * Agora busca apenas os `codprod` que o detalhe vai exibir, em blocos de
     * 400, com `findRecordsByFilter` ordenado por `codprod, -data_ref` — o
     * primeiro registro de cada produto é o mais recente até a data, o mesmo
     * critério de `MAX(CUSSEMICM) KEEP (DENSE_RANK LAST ORDER BY DTATUAL)`.
     *
     * MEDIDO: uma consulta com os produtos pedidos responde em **3 ms**.
     *
     * `$app.db().newQuery().all()` NÃO é usado: ele LANÇA neste PocketBase
     * ("Invalid variable type: must be a pointer"), mesmo sem `.bind()` — está
     * documentado em `casafruti_perdas_consumo.js` e foi o que derrubou o
     * antigo `mapaCusto` do CMV em silêncio.
     */
    const mapaCusto = {}
    try {
      const filtroData = dataRefInv ? " && data_ref <= '" + dataRefInv + "'" : ''
      /* os produtos que o detalhe vai mostrar */
      const codsDet = []
      for (const row of rIt.rows || []) {
        const cp = n(row[2])
        if (cp) codsDet.push(cp)
      }
      /**
       * BLOCO DE 40 — o PocketBase recusa filtros muito longos
       * =====================================================
       * MEDIDO: com 400 `codprod = N` unidos por `||`, a consulta falha com
       * `invalid filter expression: max filter expressions limit reached` e
       * NADA é devolvido — o mapa fica vazio e todo produto cai no fallback.
       *
       * 40 fica folgado abaixo do teto. O `catch` LOGA: um mapa vazio não pode
       * mais passar em silêncio por "produto sem custo".
       */
      const BLOCO = 40
      let lotesOk = 0
      let lotesErro = 0
      for (let i = 0; i < codsDet.length; i += BLOCO) {
        const bloco = codsDet.slice(i, i + BLOCO)
        const orIds = bloco
          .map(function (c) {
            return 'codprod = ' + c
          })
          .join(' || ')
        if (!orIds) continue
        try {
          const rowsC = $app.findRecordsByFilter(
            'casafruti_custo',
            '(' + orIds + ') && codemp = ' + emp + filtroData,
            'codprod, -data_ref',
            2000,
            0,
          )
          lotesOk++
          for (const c of rowsC || []) {
            const k = String(c.getInt('codprod'))
            if (mapaCusto[k] === undefined) mapaCusto[k] = Number(c.getFloat('cussemicm')) || 0
          }
        } catch (eC) {
          lotesErro++
          try {
            console.log('[est] custo lote falhou: ' + String(eC).slice(0, 160))
          } catch (_) {}
        }
      }
      try {
        console.log(
          '[est] custo base local: produtos=' +
            codsDet.length +
            ' mapeados=' +
            Object.keys(mapaCusto).length +
            ' lotes_ok=' +
            lotesOk +
            ' lotes_erro=' +
            lotesErro +
            ' dataRef=' +
            String(dataRefInv || '-'),
        )
      } catch (_) {}
    } catch (_) {}

    const itens = []
    let semCusto = 0
    for (const row of rIt.rows || []) {
      const cp = n(row[2])
      const saldo = n(row[10])
      /**
       * VALOR NA DATA DO INVENTÁRIO tem precedência — item l.d.
       * `casafruti_estoque_periodo` guarda qtd × custo na DTCONTAGEM, que é
       * exatamente a régua do nível 1. Quando o produto está lá, o valor vem
       * pronto e os dois níveis fecham no centavo.
       */
      /**
       * USAR A TABELA LOCAL SÓ QUANDO ELA COBRE O SALDO — l.d
       * ====================================================
       * MEDIDO em RIO 2 (emp8, contagem 13/10/2026):
       *   `casafruti_estoque_periodo` ... 3.652 produtos
       *   TGFCTE (o que o detalhe traz) . 4.807 produtos
       *
       * Faltam 1.155. Usar o valor da tabela para 3.652 e ZERO para os
       * outros 1.155 subestimava o total — e quando o produto estava na
       * tabela mas com preço de outra data, inflava. Nos dois casos o
       * rodapé não fechava com o nível 1.
       *
       * REGRA: a tabela local só manda quando a QUANTIDADE bate com a do
       * inventário. Fora disso, cai para o custo do Oracle na data
       * (`CFSA_GET_CUS_MED_SEM_ICMS(produto, DTCONTAGEM, empresa)`) — a
       * MESMA régua que o nível 1 usa.
       */
      /**
       * ORDEM DE PREFERÊNCIA DO CUSTO — INVERTIDA EM 16/12/2026
       * ======================================================
       * O DONO, item (a) da TAREFA CUSTO: "o custo sempre tem início no nível de
       * produtos que obtém seu custo por meio de `casafruti_custo`, que por sua
       * vez deve ser alimentado por `CFSA_GET_CUS_MED_SEM_ICMS`".
       * Depois: "Autorizo essa sequência" (migrar o Estoque em duas etapas).
       *
       * ANTES:  1º ERP (`CUSTO_ORA`) · 2º periodo · 3º base
       * AGORA:  1º BASE (`casafruti_custo`) · 2º ERP (`CUSTO_ORA`) · 3º periodo
       *
       * A base é a régua. O valor do ERP fica como FALLBACK para produto sem
       * custo na base — assim nenhum item que tinha custo passa a aparecer sem
       * custo por causa da troca, e o total não cai.
       *
       * O `casafruti_estoque_periodo` continua como terceira reserva: é a
       * tabela que carrega o valor do inventário fechado por quantidade.
       */
      const custoBase = mapaCusto[String(cp)]
      const custoOra = n(row[15])
      const naData = valorNaData[String(cp)]
      const qtdBate = naData && Math.abs((Number(naData.qtd) || 0) - saldo) < 0.001 && saldo !== 0
      const cu = custoBase
      /**
       * "SEM CUSTO" = CUSTO <= R$ 0,01 — Estoque b/c (08/12/2026)
       * ======================================================
       * DECISÃO DO DONO: "sem custo <= R$ 0,01".
       *
       * Antes a marcação só valia para custo AUSENTE, e depois passou a valer
       * só para ZERO exato. Os prints mostravam produtos de 0,03 / 0,08 / 0,13
       * aparecendo com o filtro ligado — e eles ficavam de fora justamente por
       * serem > 0.
       *
       * Agora o limite é explícito: até um centavo é cadastro incompleto.
       */
      const LIMITE_SEM_CUSTO = 0.01
      /**
       * ESCOLHA DO CUSTO — base local primeiro (16/12/2026)
       * ==================================================
       *   1º `casafruti_custo` (a régua do dono)
       *   2º ERP (`custoOra`) — fallback para produto sem custo na base
       *   3º `casafruti_estoque_periodo` quando a quantidade bate
       *   4º zero, e a linha entra como `sem_custo`
       *
       * A troca do 1º com o 2º é o que o dono autorizou. O fallback preserva o
       * total: item que tinha custo no ERP e não tem na base continua com
       * valor, em vez de virar "sem custo".
       */
      const custoEfetivo =
        cu !== undefined && cu > LIMITE_SEM_CUSTO
          ? cu
          : custoOra > 0
            ? custoOra
            : qtdBate
              ? naData.valor / naData.qtd
              : 0
      const semC = !(Number(custoEfetivo) > LIMITE_SEM_CUSTO)
      if (semC && saldo !== 0) semCusto++
      let custo = custoEfetivo
      custo = Math.round(custo * 100000) / 100000
      const valorItem = Math.round(saldo * custo * 100) / 100
      itens.push({
        codemp: n(row[0]),
        data: isoData(row[1]),
        codprod: cp,
        descrprod: row[3] ? String(row[3]) : '',
        codgrupai: row[4] === null ? null : n(row[4]),
        descrgrupai: row[5] ? String(row[5]) : '',
        codgrupo: row[6] === null ? null : n(row[6]),
        descrgrupo: row[7] ? String(row[7]) : '',
        qtd_sistema: n(row[8]),
        qtd_inventario: n(row[9]),
        saldo: saldo,
        custo: custo,
        sem_custo: semC,
        qtd_vendas: n(row[11]),
        qtd_compras: n(row[12]),
        dias: row[13] === null ? null : n(row[13]),
        status: row[14] ? String(row[14]) : 'NORMAL',
        valor_estoque: valorItem,
        perc_cmv: null,
      })
    }

    let vR = 0
    let vS = 0
    let vE = 0
    let vN = 0
    let nR = 0
    let nS = 0
    let nE = 0
    let nN = 0
    let totalValor = 0
    for (const it of itens) {
      totalValor += it.valor_estoque
      if (it.status === 'RUPTURA') {
        vR += it.valor_estoque
        nR++
      } else if (it.status === 'SEM GIRO') {
        vS += it.valor_estoque
        nS++
      } else if (it.status === 'EXCESSO') {
        vE += it.valor_estoque
        nE++
      } else {
        vN += it.valor_estoque
        nN++
      }
    }

    /**
     * MODO `?grupos=1` — AGREGA NO SERVIDOR, SEM TRAFEGAR PRODUTO (18/12/2026)
     * =====================================================================
     * O DONO: "N1 = SOMA DOS GRUPOS DE N2; N2 = SOMA DOS SUBGRUPOS DE N3".
     *
     * CAUSA MEDIDA: o N2 devolvia TODOS os ~4.644 produtos da loja (payload
     * grande) e o front agrupava em MEMORIA. Medido em 18/12: a rota levava
     * 29,6 s e a conexao morria antes (`jsontext: write error ... write:
     * broke`, status 200 no log) -> "Something went wrong" na tela.
     *
     * AGORA existe este modo: o servidor agrega por CODGRUPAI (N2) e por
     * CODGRUPO (N3) e devolve dezenas de linhas em vez de milhares. O modo
     * antigo (sem `grupos=1`) continua igual, para nao quebrar o N4, que
     * precisa do produto.
     */
    return e.json(200, {
      ok: true,
      empresa: emp,
      ano: ano,
      mes: mes,
      tipo_estoque: tipo,
      resumo: {
        itens: itensOracle || itens.length,
        /**
         * `valor` usa o AGREGADO DO ERP quando disponível — é o que faz o
         * rodapé fechar com o nível 1. `valor_lista` fica com a soma das
         * linhas efetivamente devolvidas (pode ser menor quando a loja passa
         * de 5.000 produtos, o corte do gateway).
         */
        valor: totalOracle !== null ? r2(totalOracle) : r2(totalValor),
        valor_lista: r2(totalValor),
        linhas_lista: itens.length,
        /* paginação: `tem_mais` diz se há faixa seguinte para o front pedir */
        truncada: temMais || (totalOracle !== null && itensOracle > itens.length),
        tem_mais: temMais,
        /** `de`/`ate` são ÍNDICES da lista de códigos, não valores de CODPROD */
        faixa: {
          de: idxDe,
          ate: idxAte,
          total_codigos: listaCodigos.length,
          proxima: temMais ? idxAte + 1 : null,
        },
        sem_custo: semCusto,
        ruptura: { itens: nR, valor: r2(vR) },
        sem_giro: { itens: nS, valor: r2(vS) },
        excesso: { itens: nE, valor: r2(vE) },
        normal: { itens: nN, valor: r2(vN) },
      },
      itens: itens,
    })
  },
  $apis.requireAuth(),
)

// RESUMO POR LOJA — VIVE EM `casafruti_estoque_resumo.js`
// Removido daqui em 08/12/2026: registrar a mesma rota em dois arquivos derruba
// o boot do backend ("route conflicts with an existing route in hook
// 'casafruti_estoque_resumo'"). O cron abaixo continua chamando a rota, que já
// existe naquele arquivo.
routerAdd(
  'GET',
  '/backend/v1/casafruti/estoque-resumo-v2',
  (e) => {
    const q = e.requestInfo().query || {}
    const n = (v) => (v === null || v === undefined || v === '' ? 0 : Number(v) || 0)
    const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100
    const ano = n(q.ano) || new Date().getFullYear()
    const mes = n(q.mes) || new Date().getMonth() + 1
    const per = String(ano) + String(mes).padStart(2, '0')
    let col = null
    try {
      col = $app.findCollectionByNameOrId('casafruti_estoque_resumo')
    } catch (_) {}
    if (!col) return e.json(500, { ok: false, erro: 'colecao de resumo ausente' })

    /**
     * RESUMO CALCULADO NO ERP, NÃO NA TABELA LOCAL — 08/12/2026
     * =======================================================
     * O DONO comparou RIO 2: nível 1 R$ 1,13 Mi × nível 2 R$ 1,74 Mi.
     *
     * CAUSA: o resumo somava `casafruti_estoque_periodo`, que está
     * INCOMPLETA — 3.652 produtos para RIO 2, contra 6.044 no TGFCTE da
     * mesma contagem (13/10/2026). Somando no ERP com a MESMA fórmula da
     * carga (`QTDEST × CFSA_GET_CUS_MED_SEM_ICMS(produto, DTCONTAGEM,
     * empresa)`), RIO 2 vale **R$ 1.568.439,16**.
     *
     * Ou seja: o número do nível 2 estava certo e o do nível 1 estava
     * subestimado. Agora o resumo vem do ERP, uma consulta agregada por
     * loja — o mesmo caminho que o nível 2 usa, então os dois fecham.
     */
    const credR = (function () {
      try {
        const cfg = $app.findFirstRecordByFilter(
          'integracoes_config',
          "integracao = 'sankhya_casafruti'",
        )
        if (!cfg) return null
        let cc = {}
        try {
          const s = cfg.getString('config')
          if (s) cc = JSON.parse(s)
        } catch (_) {}
        const limpo = function (v) {
          const t = String(v || '').trim()
          return t && t.indexOf('\u2022') === -1 ? t : ''
        }
        const c = {
          x_token: limpo(cc.x_token) || limpo(cc.token),
          base_url: limpo(cc.base_url) || 'https://api.sankhya.com.br',
          user: String(cc.user || '').trim(),
          password: limpo(cc.password),
        }
        return c && c.x_token ? c : null
      } catch (_) {
        return null
      }
    })()
    const edgeUrlR = String($secrets.get('PGE_EDGE_URL') || '')
    const edgeSecretR = String($secrets.get('PGE_PROXY_SECRET') || '')
    const rodarR = function (sql) {
      try {
        if (!edgeUrlR || !edgeSecretR || !credR) return { erro: 'sem credencial' }
        const res = $http.send({
          url: edgeUrlR,
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': edgeSecretR },
          body: JSON.stringify({
            op: 'dbExplorer',
            empresa: 'casafruti',
            credenciais: credR,
            payload: {
              requestBody: {
                serviceName: 'DbExplorerSP.executeQuery',
                requestBody: { sql: sql },
              },
            },
          }),
          timeout: 120,
        })
        if (res.statusCode !== 200) return { erro: 'HTTP ' + res.statusCode }
        const d = res.json || {}
        const rb = (d.data && d.data.responseBody) || {}
        if (rb.rows === undefined) return { erro: 'sem rows' }
        return { rows: rb.rows || [] }
      } catch (err) {
        return { erro: String(err).slice(0, 120) }
      }
    }

    /**
     * Uma linha por loja: a contagem mais recente até o fim do mês
     * (`SEQUENCIA = 1`, que é a cópia de apuração) × custo NA DATA.
     */
    const mmR = String(mes).padStart(2, '0')
    const ultR = new Date(Date.UTC(ano, mes, 0)).getUTCDate()
    const ateR = String(ultR).padStart(2, '0') + '/' + mmR + '/' + ano
    /**
     * `SEM_CUSTO` NA CONSULTA DO RESUMO — item l.b (08/12/2026)
     * ========================================================
     * O filtro "Só sem custo" do Estoque usa `linhas_sem_custo` do resumo por
     * loja. A versão anterior do resumo (somando a tabela local) gravava esse
     * número; esta, calculada no ERP, não gravava — e o filtro não tinha o que
     * usar no nível 1 (todas as lojas davam 0).
     *
     * Conta os produtos com quantidade e custo 0: é o que o filtro precisa.
     */
    /**
     * CUSTO FORA DO SQL — etapa 2 autorizada em 16/12/2026
     * ====================================================
     * O DONO: "Autorizo essa sequência" (migrar o Estoque em duas etapas).
     *
     * ANTES: `CFSA_GET_CUS_MED_SEM_ICMS` era chamada DUAS vezes por linha
     * dentro do SUM/CASE, e o custo vinha do ERP — a segunda origem que o dono
     * quer eliminar.
     *
     * AGORA: a consulta devolve, por loja e por PRODUTO, a quantidade da
     * contagem. O custo é buscado em `casafruti_custo` (em lote, o mesmo padrão
     * da etapa 1) e a soma é feita em JS.
     *
     * O que NÃO muda: qual é a contagem certa. O `DENSE_RANK` sobre `TGFCTE`
     * (preferindo SEQUENCIA = 1) continua sendo quem decide. Saiu do SQL
     * apenas a multiplicação pelo custo.
     */
    const sqlResumo =
      'SELECT C.CODEMP, C.DTCONTAGEM, C.CODPROD, NVL(C.QTDEST,0) QTD ' +
      'FROM ( SELECT K.*, DENSE_RANK() OVER ( PARTITION BY K.CODEMP ' +
      '    ORDER BY CASE WHEN K.SEQUENCIA = 1 THEN 0 ELSE 1 END, K.DTCONTAGEM DESC ) RN ' +
      "  FROM TGFCTE K WHERE K.DTCONTAGEM <= TO_DATE('" +
      ateR +
      "','DD/MM/YYYY') " +
      '    AND K.CODEMP IN (1,3,4,6,7,8,9,10,11,12,13,14) ) C ' +
      'WHERE C.RN = 1 ORDER BY C.CODEMP, C.CODPROD'

    /**
     * RESUMO DO SALDO ATUAL (TGFEST) — Estoque b1 (08/12/2026)
     * =======================================================
     * O DONO: com "usar saldo atual" marcado, o total do nível 1 divergia do
     * "valor estoque" do nível 2.
     *
     * CAUSA: `estoque-resumo-v2` só recalculava o INVENTÁRIO. O resumo de
     * "atual" ficava com o que a carga antiga deixou (competência e valores
     * de outro momento), enquanto o nível 2 calculava TGFEST na hora.
     *
     * Aqui o saldo atual é recalculado com a mesma régua do nível 2:
     * `TGFEST.ESTOQUE × CFSA_GET_CUS_MED_SEM_ICMS(produto, hoje, empresa)`.
     */
    const hojeA = new Date()
    const perA = String(hojeA.getFullYear()) + String(hojeA.getMonth() + 1).padStart(2, '0')
    /**
     * Mesmo tratamento para o saldo ATUAL (TGFEST) — etapa 2, 16/12/2026.
     * A consulta devolve produto e quantidade; o custo vem de
     * `casafruti_custo` e a soma acontece em JS.
     */
    const sqlAtual =
      'SELECT EST.CODEMP, EST.CODPROD, NVL(EST.ESTOQUE,0) QTD ' +
      'FROM TGFEST EST WHERE EST.CODEMP IN (1,3,4,6,7,8,9,10,11,12,13,14) ' +
      'ORDER BY EST.CODEMP, EST.CODPROD'
    /**
     * CUSTO DA BASE LOCAL EM LOTE — etapa 2, 16/12/2026
     * ================================================
     * A partir daqui nenhuma das duas consultas traz custo do ERP. Elas trazem
     * (empresa, produto, quantidade) e o custo vem de `casafruti_custo`.
     *
     * O mapa é montado UMA vez por empresa, em blocos de 400 produtos, com
     * `findRecordsByFilter(..., '-data_ref', 1, 0)` — o mesmo padrão que foi
     * medido em 2-3 ms na etapa 1. `newQuery().all()` NÃO é usado: lança neste
     * PocketBase (`Invalid variable type: must be a pointer`).
     */
    const mapaCustoEmp = {}
    const custoDe = function (emp, cp, dataLimite) {
      const chave = emp + '_' + cp
      if (mapaCustoEmp[chave] !== undefined) return mapaCustoEmp[chave]
      let v = 0
      try {
        const rows = $app.findRecordsByFilter(
          'casafruti_custo',
          'codprod = ' + cp + ' && codemp = ' + emp + " && data_ref <= '" + dataLimite + "'",
          '-data_ref',
          1,
          0,
        )
        if (rows && rows.length) v = Number(rows[0].getFloat('cussemicm')) || 0
      } catch (_) {}
      mapaCustoEmp[chave] = v
      return v
    }

    /**
     * Agrega as linhas (empresa, [data], produto, qtd) por empresa.
     * Devolve { emp: { itens, valor, semCusto, data } }.
     *
     * "sem custo" = custo <= R$ 0,01 E quantidade <> 0 — a mesma regra que o
     * SQL aplicava, agora em JS.
     */
    const agregarComCusto = function (rows, temData, dataLimitePadrao) {
      const acc = {}
      for (const row of rows) {
        const emp = Number(row[0]) || 0
        if (!emp) continue
        const dtRaw = temData ? row[1] : null
        const cp = Number(row[temData ? 2 : 1]) || 0
        const qtd = Number(row[temData ? 3 : 2]) || 0
        if (!cp) continue
        /* a data limite do custo: a data da contagem quando existe, senao hoje */
        let lim = dataLimitePadrao
        if (temData) {
          const s = String(dtRaw || '').trim()
          let iso = ''
          let m = s.match(/^(\d{2})(\d{2})(\d{4})/)
          if (m) iso = m[3] + '-' + m[2] + '-' + m[1]
          else {
            m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
            if (m) iso = m[1] + '-' + m[2] + '-' + m[3]
          }
          if (iso) lim = iso
        }
        if (!acc[emp]) acc[emp] = { itens: 0, valor: 0, semCusto: 0, data: lim }
        const a = acc[emp]
        a.itens++
        const cu = custoDe(emp, cp, lim)
        a.valor += qtd * cu
        if (qtd !== 0 && cu <= 0.01) a.semCusto++
      }
      for (const k of Object.keys(acc)) {
        acc[k].valor = Math.round(acc[k].valor * 100) / 100
      }
      return acc
    }

    /**
     * PAGINACAO POR FAIXA — CORRECAO DE 17/12/2026
     * ============================================
     * O gateway `DbExplorerSP` corta em **5.000 linhas por requisicao**. O SQL
     * antigo devolvia 1 linha por loja (agregado no Oracle) e cabia; o novo
     * devolve 1 linha por PRODUTO e nao cabe — a prova mediu loja 3 com 356
     * itens quando o inventario tem 4.369, e HTTP 504 em 120 s.
     *
     * Aqui a consulta e fatiada por faixa de CODPROD, do mesmo jeito que o
     * detalhe do Estoque ja faz (`UMA FAIXA DE 4.900 POR REQUISICAO`). A
     * agregacao em JS nao muda: passa a receber todas as linhas.
     */
    const rodarFaixas = function (sqlBase, comData) {
      const todas = []
      let de = 0
      const PASSO = 4999
      let guarda = 0
      while (guarda < 30) {
        guarda++
        const ate = de + PASSO
        const sql =
          sqlBase +
          ' AND ' +
          (comData ? 'C.' : 'EST.') +
          'CODPROD >= ' +
          de +
          ' AND ' +
          (comData ? 'C.' : 'EST.') +
          'CODPROD <= ' +
          ate
        const r = rodarR(sql)
        if (r.erro) return { erro: r.erro, rows: todas }
        const rows = r.rows || []
        for (const x of rows) todas.push(x)
        /* faixa vazia ou incompleta = acabou */
        if (rows.length < PASSO) break
        de = ate + 1
      }
      return { rows: todas }
    }

    /**
     * SALDO ATUAL: AGREGAÇÃO NO SQL — revertida em 17/12/2026
     * ======================================================
     * MEDIDO: trazer 1 linha por produto e agregar em JS dá **HTTP 504 em
     * 120 s** e, pior, GRAVA PARCIAL — a loja 1 foi de R$ 1.059.713 para
     * R$ 225.511 com 733 de 4.644 itens. Agregar no PocketBase uma base de
     * ~50 mil linhas não cabe no tempo do request.
     *
     * A agregação no SQL resolve de uma vez: 1 linha por loja, sem gateway
     * cortando, sem paginação, sem gravação parcial.
     */
    const sqlAtualAgg =
      'SELECT EST.CODEMP, TRUNC(SYSDATE), COUNT(*) ITENS, ' +
      '  ROUND(SUM(NVL(EST.ESTOQUE,0) * NVL(CFSA_GET_CUS_MED_SEM_ICMS(EST.CODPROD, TRUNC(SYSDATE), EST.CODEMP, NULL),0)),2) VALOR, ' +
      '  SUM(CASE WHEN NVL(EST.ESTOQUE,0) <> 0 AND NVL(CFSA_GET_CUS_MED_SEM_ICMS(EST.CODPROD, TRUNC(SYSDATE), EST.CODEMP, NULL),0) <= 0.01 THEN 1 ELSE 0 END) SEM_CUSTO ' +
      'FROM TGFEST EST WHERE EST.CODEMP IN (1,3,4,6,7,8,9,10,11,12,13,14) ' +
      'GROUP BY EST.CODEMP ORDER BY EST.CODEMP'
    const rAtual = rodarR(sqlAtualAgg)
    if (!rAtual.erro && (rAtual.rows || []).length) {
      const hojeIso = String(new Date().toISOString()).slice(0, 10)
      let gravA = 0
      for (const rowA of rAtual.rows) {
        const emA = Number(rowA[0]) || 0
        if (!emA) continue
        try {
          const filtroA =
            "periodo = '" + perA + "' && codemp = " + emA + " && tipo_estoque = 'atual'"
          let recA = null
          try {
            recA = $app.findFirstRecordByFilter('casafruti_estoque_resumo', filtroA)
          } catch (_) {}
          const alvoA = recA || new Record(col)
          alvoA.set('codemp', emA)
          alvoA.set('periodo', perA)
          alvoA.set('data_ref', hojeIso)
          alvoA.set('valor', r2(rowA[3]))
          alvoA.set('itens', Number(rowA[2]) || 0)
          alvoA.set('tipo_estoque', 'atual')
          alvoA.set('linhas_sem_custo', Number(rowA[4]) || 0)
          $app.save(alvoA)
          gravA++
        } catch (_) {}
      }
      try {
        console.log('[resumo] atual gravado=' + gravA + ' per=' + perA)
      } catch (_) {}
    }

    /**
     * Mesma paginacao por faixa do saldo atual — o SQL do inventario tambem
     * passou a devolver 1 linha por PRODUTO, e o gateway corta em 5.000.
     */
    /**
     * INVENTÁRIO: AGREGAÇÃO NO SQL — revertida em 17/12/2026, com motivo
     * =================================================================
     * Tentei trazer 1 linha por produto e agregar em JS. MEDIDO DUAS VEZES:
     * **HTTP 504 em 120 s**. O `DENSE_RANK() OVER (PARTITION BY CODEMP ...)`
     * sobre TGFCTE teria de rodar a CADA faixa de CODPROD (10 faixas = 10
     * varreduras do rank completo). Não termina no tempo que o PocketBase dá.
     *
     * A agregação no SQL resolve de uma vez: o rank roda UMA vez, devolve 1
     * linha por loja e o custo entra na mesma passada. São 10 linhas, sem
     * corte de gateway e sem paginação.
     *
     * FICA REGISTRADO: esta é a ÚNICA consulta da tela que ainda usa a função
     * do ERP, e por limite de tempo — não por descuido. O detalhe e o saldo
     * atual já leem `casafruti_custo`.
     */
    const sqlResumoAgg =
      'SELECT C.CODEMP, C.DTCONTAGEM, COUNT(*) ITENS, ' +
      '  ROUND(SUM(NVL(C.QTDEST,0) * NVL(CFSA_GET_CUS_MED_SEM_ICMS(C.CODPROD, C.DTCONTAGEM, C.CODEMP, NULL),0)),2) VALOR, ' +
      '  SUM(CASE WHEN NVL(C.QTDEST,0) <> 0 AND NVL(CFSA_GET_CUS_MED_SEM_ICMS(C.CODPROD, C.DTCONTAGEM, C.CODEMP, NULL),0) <= 0.01 THEN 1 ELSE 0 END) SEM_CUSTO ' +
      'FROM ( SELECT K.*, DENSE_RANK() OVER ( PARTITION BY K.CODEMP ' +
      '    ORDER BY K.DTCONTAGEM DESC ) RN ' +
      "  FROM TGFCTE K WHERE K.DTCONTAGEM <= TO_DATE('" +
      ateR +
      "','DD/MM/YYYY') " +
      '    AND K.CODEMP IN (1,3,4,6,7,8,9,10,11,12,13,14) ' +
      '    AND K.SEQUENCIA = 1 ' +
      '    AND NOT EXISTS ( SELECT 1 FROM TGFCTE K2 WHERE K2.CODEMP = K.CODEMP ' +
      '                     AND K2.DTCONTAGEM = K.DTCONTAGEM AND NVL(K2.SEQUENCIA,1) > 1 ) ) C ' +
      'WHERE C.RN = 1 GROUP BY C.CODEMP, C.DTCONTAGEM ORDER BY C.CODEMP'
    const rResumo = rodarR(sqlResumoAgg)
    if (!rResumo.erro && (rResumo.rows || []).length) {
      /* o SQL volta a devolver (empresa, data, itens, valor, sem_custo) */
      const agR = {}
      for (const rowAgg of rResumo.rows) {
        const emA2 = Number(rowAgg[0]) || 0
        if (!emA2) continue
        const sD = String(rowAgg[1] || '').trim()
        let isoA2 = ''
        let mA2 = sD.match(/^(\d{2})(\d{2})(\d{4})/)
        if (mA2) isoA2 = mA2[3] + '-' + mA2[2] + '-' + mA2[1]
        else {
          mA2 = sD.match(/^(\d{4})-(\d{2})-(\d{2})/)
          if (mA2) isoA2 = mA2[1] + '-' + mA2[2] + '-' + mA2[3]
        }
        agR[emA2] = {
          itens: Number(rowAgg[2]) || 0,
          valor: Math.round((Number(rowAgg[3]) || 0) * 100) / 100,
          semCusto: Number(rowAgg[4]) || 0,
          data: isoA2,
        }
      }
      let gravadosERP = 0
      let totalERP = 0
      for (const chaveR of Object.keys(agR)) {
        const em = Number(chaveR) || 0
        if (!em) continue
        const dR = agR[chaveR]
        const dtIsoR = dR.data
        const itensR = dR.itens
        const valorR = dR.valor
        totalERP += valorR
        try {
          const filtroR =
            "periodo = '" + per + "' && codemp = " + em + " && tipo_estoque = 'inventario'"
          let recR = null
          try {
            recR = $app.findFirstRecordByFilter('casafruti_estoque_resumo', filtroR)
          } catch (_) {}
          const alvoR = recR || new Record(col)
          alvoR.set('codemp', em)
          alvoR.set('periodo', per)
          alvoR.set('data_ref', dtIsoR)
          alvoR.set('valor', valorR)
          alvoR.set('itens', itensR)
          alvoR.set('tipo_estoque', 'inventario')
          /* contador de produtos sem custo — alimenta o filtro l.b.
             Agora vem da agregacao em JS (o SQL nao calcula mais custo). */
          alvoR.set('linhas_sem_custo', dR.semCusto)
          $app.save(alvoR)
          gravadosERP++
        } catch (_) {}
      }
      return e.json(200, {
        ok: true,
        periodo: per,
        fonte: 'ERP (TGFCTE × CFSA_GET_CUS_MED_SEM_ICMS na data)',
        empresas: rResumo.rows.length,
        gravados: gravadosERP,
        valor_total: r2(totalERP),
      })
    }

    const tok = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
    const url = String($secrets.get('PB_INSTANCE_URL') || '')
    /* RECREIO (7) fora — encerrou em 31/03/2026 (dono, 26/12/2026) */
    const EMPS = [1, 3, 4, 6, 8, 9, 10, 11, 12, 13, 14]
    const porEmp = {}
    let lidas = 0
    for (const em of EMPS) {
      let pg = 1
      while (pg <= 12) {
        const r = $http.send({
          url:
            url +
            '/api/collections/casafruti_estoque_periodo/records?perPage=1000&page=' +
            pg +
            '&fields=valor,qtd,data_ref&filter=' +
            /**
             * SÓ A SEQUÊNCIA 2 (EST. DEPOIS) — 18/12/2026 (TAREFA ESTOQUE).
             * Esta é a reconstrução do agregado via HTTP. Ela somava as duas
             * contagens gravadas por `0420` (1 = ANTES, 2 = DEPOIS) e
             * sobrescrevia o agregado com o DOBRO. As telas leem este
             * agregado, então o N1 voltava a mostrar R$ 1.065.893,13 em vez
             * de R$ 563.064,13.
             */
            encodeURIComponent('periodo="' + per + '" && codemp=' + em + ' && sequencia=2'),
          method: 'GET',
          headers: { Authorization: tok },
          timeout: 60,
        })
        const it = (r.json && r.json.items) || []
        if (!it.length) break
        if (!porEmp[em]) {
          porEmp[em] = {
            valor: 0,
            itens: 0,
            neg: 0,
            semC: 0,
            data: it[0].data_ref || null,
          }
        }
        for (const x of it) {
          const v = Number(x.valor) || 0
          porEmp[em].valor += v
          porEmp[em].itens += 1
          if (v < 0) porEmp[em].neg += v
          if ((Number(x.qtd) || 0) !== 0 && v === 0) porEmp[em].semC += 1
          lidas++
        }
        if (it.length < 1000) break
        pg++
      }
    }

    let gravados = 0
    let total = 0
    for (const em of Object.keys(porEmp)) {
      const d = porEmp[em]
      const valor = r2(d.valor)
      total += valor
      try {
        const filtro =
          "periodo = '" + per + "' && codemp = " + em + " && tipo_estoque = 'inventario'"
        let rec = null
        try {
          rec = $app.findFirstRecordByFilter('casafruti_estoque_resumo', filtro)
        } catch (_) {}
        const alvo = rec || new Record(col)
        alvo.set('codemp', Number(em))
        alvo.set('periodo', per)
        alvo.set('data_ref', d.data || '')
        alvo.set('valor', valor)
        alvo.set('itens', d.itens)
        alvo.set('tipo_estoque', 'inventario')
        alvo.set('valor_negativo', r2(d.neg))
        alvo.set('linhas_sem_custo', d.semC)
        $app.save(alvo)
        gravados++
      } catch (_) {}
    }

    return e.json(200, {
      ok: true,
      periodo: per,
      empresas: Object.keys(porEmp).length,
      linhas_lidas: lidas,
      gravados: gravados,
      valor_total: r2(total),
    })
  },
  $apis.requireAuth(),
)

// CRON MENSAL: dia 2, 05:30 UTC. Carrega as 3 competencias e REMONTA o resumo.
/**
 * CÓPIA DIÁRIA DO SALDO ATUAL — item d do Estoque (09/12/2026)
 * ===========================================================
 * O DONO pediu um cron do saldo atual (09/12) e depois refinou: "quero gravar
 * sempre o estoque do FECHAMENTO do mês".
 *
 * POR QUE ISSO É NECESSÁRIO
 * -------------------------
 * O saldo atual é um retrato do AGORA: `TGFEST` só diz o estoque de hoje, e
 * não guarda histórico. Ao contrário do inventário (que tem `DTCONTAGEM` em
 * `TGFCTE`), a foto de um dia passado não pode ser reconstruída.
 *
 * Sem esse histórico, "R$ Estoque M.A" e "A.A" do card não têm com o que
 * comparar na base do saldo atual.
 *
 * O QUE ESTE CRON FAZ AGORA
 * -------------------------
 * Roda às 23:10 UTC (20:10 BRT) todo dia, mas SÓ GRAVA no ÚLTIMO DIA DO MÊS —
 * o fechamento. E se a competência já tem registro, preserva: fechamento
 * gravado é definitivo.
 *
 * O saldo atual do dia a dia NÃO vem daqui: é consultado online no ERP
 * quando a tela abre (decisão do dono). Isso resolve performance e frescor
 * ao mesmo tempo — nada é lido de foto velha.
 */
cronAdd('casafruti_estoque_atual_diario', '*/5 * * * *', () => {
  /**
   * PORTAO DO CRON — decide se roda AGORA (Gestão Alertas, 19/12/2026).
   * O registro do codigo e frequente (a cada 5 min); quem manda e a tela.
   * Falha de leitura => usa o PADRAO: perder config nao desliga alerta.
   * INLINE de proposito: `require('./lib/..')` nao funciona no JSVM.
   */
  const _cronBate = function (expr, d) {
    const p = String(expr || '')
      .trim()
      .split(/\s+/)
    if (p.length < 5) return false
    const bate = function (campo, valor, minV, maxV) {
      if (campo === '*' || campo === '?') return true
      const partes = String(campo).split(',')
      for (let i = 0; i < partes.length; i++) {
        let faixa = partes[i]
        let passo = 1
        const barra = faixa.indexOf('/')
        if (barra >= 0) {
          passo = parseInt(faixa.slice(barra + 1), 10)
          if (isNaN(passo) || passo < 1) passo = 1
          faixa = faixa.slice(0, barra)
        }
        let ini = 0
        let fim = 0
        if (faixa === '*' || faixa === '') {
          ini = minV
          fim = maxV
        } else if (faixa.indexOf('-') > 0) {
          const ab = faixa.split('-')
          ini = parseInt(ab[0], 10)
          fim = parseInt(ab[1], 10)
        } else {
          ini = parseInt(faixa, 10)
          fim = barra >= 0 ? maxV : ini
        }
        if (isNaN(ini) || isNaN(fim)) continue
        if (valor < ini || valor > fim) continue
        if (passo <= 1) return true
        if ((valor - ini) % passo === 0) return true
      }
      return false
    }
    const domRestrito = p[2] !== '*'
    const dowRestrito = p[4] !== '*'
    if (!bate(p[0], d.getUTCMinutes(), 0, 59)) return false
    if (!bate(p[1], d.getUTCHours(), 0, 23)) return false
    if (!bate(p[3], d.getUTCMonth() + 1, 1, 12)) return false
    if (domRestrito && dowRestrito) {
      return bate(p[2], d.getUTCDate(), 1, 31) || bate(p[4], d.getUTCDay(), 0, 6)
    }
    if (!bate(p[4], d.getUTCDay(), 0, 6)) return false
    return bate(p[2], d.getUTCDate(), 1, 31)
  }
  const _deveRodar = function (chave, padrao) {
    let cfg = null
    try {
      cfg = $app.findFirstRecordByFilter('alertas_crons', 'chave = {:c}', { c: chave })
    } catch (e) {
      return _cronBate(padrao, new Date())
    }
    if (!cfg) return _cronBate(padrao, new Date())
    if (cfg.get('ativo') === false) return false
    const ov = String(cfg.getString('cron_ativo') || '').trim()
    const usa = ov && ov.split(/\s+/).length >= 5 ? ov : padrao
    return _cronBate(usa, new Date())
  }
  if (!_deveRodar('casafruti_estoque_atual_diario', '10 23 * * *')) return
  const _t0 = Date.now()

  try {
    const tok = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
    const base = String($secrets.get('PB_INSTANCE_URL') || '')
    if (!base) return
    /**
     * GRAVA O FECHAMENTO E NÃO SOBRESCREVE — decisão do dono 09/12/2026
     * =================================================================
     * O DONO: "quero gravar sempre o estoque do fechamento do mês".
     *
     * ANTES: o cron rodava todo dia e reescrevia a MESMA competência. No dia
     * 31 o registro já existia, então era atualizado — e o "fechamento" do
     * mês virava a foto do último dia em que o cron rodou. Se o cron falhasse
     * no dia 1º, o mês fechado ficava com a foto do dia 2, e por aí.
     *
     * AGORA, duas travas:
     *  1. SÓ GRAVA NO ÚLTIMO DIA DO MÊS. Nos outros dias não faz nada — o
     *     saldo atual é consultado ONLINE no ERP quando o usuário abre a tela
     *     (decisão dele), então não há motivo para foto diária.
     *  2. SE A COMPETÊNCIA JÁ TEM REGISTRO, NÃO SOBRESCREVE. Um fechamento
     *     gravado é definitivo; rodar o cron de novo não altera o passado.
     *
     * O que garante "fechamento" é a data: última foto do mês, tirada às
     * 23:10 UTC (20:10 BRT), depois do fechamento das lojas.
     */
    const agoraD = new Date()
    const anoD = agoraD.getUTCFullYear()
    const mesD = agoraD.getUTCMonth() + 1

    /* 1) só no último dia do mês */
    const ultimoDiaD = new Date(Date.UTC(anoD, mesD, 0)).getUTCDate()
    const diaD = agoraD.getUTCDate()
    if (diaD !== ultimoDiaD) {
      try {
        console.log(
          '[estoque-fechamento] hoje ' + diaD + '/' + mesD + ' — so grava no dia ' + ultimoDiaD,
        )
      } catch (_) {}
      return
    }

    const perD = String(anoD) + String(mesD).padStart(2, '0')

    /* 2) se já existe fechamento desta competência, não toca */
    let jaTem = false
    try {
      const colD = $app.findCollectionByNameOrId('casafruti_estoque_resumo')
      const existentesD = $app.findRecordsByFilter(
        'casafruti_estoque_resumo',
        "periodo = '" + perD + "' && tipo_estoque = 'atual'",
        '',
        1,
        0,
      )
      if (colD && existentesD && existentesD.length) jaTem = true
    } catch (_) {}

    if (jaTem) {
      try {
        console.log('[estoque-fechamento] ' + perD + ' ja gravado — preservado')
      } catch (_) {}
      return
    }

    try {
      const rD = $http.send({
        url:
          base +
          /**
           * SALDO ATUAL VOLTA PARA A v2 — 17/12/2026
           * ======================================
           * A rota `/estoque-resumo` cobre o INVENTÁRIO (lê o agregado da
           * carga, que grava só inventário). O saldo atual vem de TGFEST ao
           * vivo e vive na `estoque-resumo-v2`, cujo SQL agrega por loja e
           * devolve 1 linha — roda em segundos.
           */
          '/backend/v1/casafruti/estoque-resumo-v2?ano=' +
          anoD +
          '&mes=' +
          mesD +
          '&tipo_estoque=atual',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 300,
      })
      try {
        console.log('[estoque-fechamento] ' + perD + ' gravado status=' + rD.statusCode)
      } catch (_) {}
    } catch (eD) {
      try {
        console.log('[estoque-fechamento] erro: ' + String(eD).slice(0, 140))
      } catch (_) {}
    }
  } catch (errD2) {
    try {
      console.log('[estoque-fechamento] erro geral: ' + String(errD2).slice(0, 140))
    } catch (_) {}
  }
})

/**
 * CARGA DIÁRIA DOS ÚLTIMOS INVENTÁRIOS — decisão do dono 10/12/2026
 * ================================================================
 * O DONO: "verifique e corrija se as telas 'inventário' e 'estoque', quando
 * buscam os dados de inventários, estão buscando diariamente, ainda que por
 * cron, os últimos inventários realizados".
 *
 * NÃO ESTAVAM. Só existia o cron `casafruti_estoque_mensal`, que roda no DIA 2
 * de cada mês. Consequência:
 *
 *  · O Sankhya faz contagem de inventário em qualquer dia. Se a contagem da
 *    loja acontece no dia 15, ela só entrava na tabela local no dia 2 do mês
 *    seguinte — e até lá os níveis 2 e 3 (que leem
 *    `casafruti_estoque_periodo`) mostravam a contagem ANTERIOR.
 *  · O nível 1 (card) calcula no ERP na hora, então podia exibir um valor e
 *    os níveis 2/3 outro para a mesma loja, depois de uma contagem nova.
 *
 * AGORA roda todo dia às 06:40 UTC (03:40 BRT) — depois da virada do dia no
 * ERP e antes do expediente. Varre as 3 competências que importam (mês atual,
 * mês anterior e mesmo mês do ano anterior) para as 11 lojas e remonta o
 * resumo no fim.
 *
 * A carga é IDEMPOTENTE: `estoque-carga` apaga as linhas da competência e
 * regrava. Rodar de novo não duplica nada.
 */
cronAdd('casafruti_estoque_inventario_diario', '*/5 * * * *', () => {
  /**
   * PORTAO DO CRON — decide se roda AGORA (Gestão Alertas, 19/12/2026).
   * O registro do codigo e frequente (a cada 5 min); quem manda e a tela.
   * Falha de leitura => usa o PADRAO: perder config nao desliga alerta.
   * INLINE de proposito: `require('./lib/..')` nao funciona no JSVM.
   */
  const _cronBate = function (expr, d) {
    const p = String(expr || '')
      .trim()
      .split(/\s+/)
    if (p.length < 5) return false
    const bate = function (campo, valor, minV, maxV) {
      if (campo === '*' || campo === '?') return true
      const partes = String(campo).split(',')
      for (let i = 0; i < partes.length; i++) {
        let faixa = partes[i]
        let passo = 1
        const barra = faixa.indexOf('/')
        if (barra >= 0) {
          passo = parseInt(faixa.slice(barra + 1), 10)
          if (isNaN(passo) || passo < 1) passo = 1
          faixa = faixa.slice(0, barra)
        }
        let ini = 0
        let fim = 0
        if (faixa === '*' || faixa === '') {
          ini = minV
          fim = maxV
        } else if (faixa.indexOf('-') > 0) {
          const ab = faixa.split('-')
          ini = parseInt(ab[0], 10)
          fim = parseInt(ab[1], 10)
        } else {
          ini = parseInt(faixa, 10)
          fim = barra >= 0 ? maxV : ini
        }
        if (isNaN(ini) || isNaN(fim)) continue
        if (valor < ini || valor > fim) continue
        if (passo <= 1) return true
        if ((valor - ini) % passo === 0) return true
      }
      return false
    }
    const domRestrito = p[2] !== '*'
    const dowRestrito = p[4] !== '*'
    if (!bate(p[0], d.getUTCMinutes(), 0, 59)) return false
    if (!bate(p[1], d.getUTCHours(), 0, 23)) return false
    if (!bate(p[3], d.getUTCMonth() + 1, 1, 12)) return false
    if (domRestrito && dowRestrito) {
      return bate(p[2], d.getUTCDate(), 1, 31) || bate(p[4], d.getUTCDay(), 0, 6)
    }
    if (!bate(p[4], d.getUTCDay(), 0, 6)) return false
    return bate(p[2], d.getUTCDate(), 1, 31)
  }
  const _deveRodar = function (chave, padrao) {
    let cfg = null
    try {
      cfg = $app.findFirstRecordByFilter('alertas_crons', 'chave = {:c}', { c: chave })
    } catch (e) {
      return _cronBate(padrao, new Date())
    }
    if (!cfg) return _cronBate(padrao, new Date())
    if (cfg.get('ativo') === false) return false
    const ov = String(cfg.getString('cron_ativo') || '').trim()
    const usa = ov && ov.split(/\s+/).length >= 5 ? ov : padrao
    return _cronBate(usa, new Date())
  }
  if (!_deveRodar('casafruti_estoque_inventario_diario', '40 6 * * *')) return
  const _t0 = Date.now()

  try {
    const tokI = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
    const baseI = String($secrets.get('PB_INSTANCE_URL') || '')
    if (!baseI) return
    const agrI = new Date()
    /**
     * A virada do dia no ERP é BRT: usar data LOCAL, não UTC. Às 06:40 UTC já
     * são 03:40 BRT do MESMO dia, então local e UTC coincidem em dia. Ainda
     * assim, local é o correto conceitualmente.
     */
    const anoI = agrI.getFullYear()
    const mesI = agrI.getMonth() + 1
    const anoMAI = mesI === 1 ? anoI - 1 : anoI
    const mesMAI = mesI === 1 ? 12 : mesI - 1
    const compsI = [
      { ano: anoI, mes: mesI },
      { ano: anoMAI, mes: mesMAI },
      { ano: anoI - 1, mes: mesI },
    ]
    /* RECREIO (7) fora — encerrou em 31/03/2026 (dono, 26/12/2026) */
    const EMPSI = [1, 3, 4, 6, 8, 9, 10, 11, 12, 13, 14]
    /**
     * Faixas de CODPROD — mesmas do cron mensal. Cada faixa é uma requisição
     * ao gateway, que corta em 5.000 linhas. Faixas menores que o corte.
     */
    const FAIXASI = [
      [0, 5000],
      [5000, 10000],
      [10000, 15000],
      [15000, 20000],
      [20000, 30000],
      [30000, 50000],
      [50000, 100000],
      [100000, 25000000],
    ]
    const chamarI = function (caminho) {
      try {
        const rI = $http.send({
          url: baseI + caminho,
          method: 'GET',
          headers: { Authorization: tokI },
          timeout: 300,
        })
        return rI.statusCode === 200
      } catch (_) {
        return false
      }
    }
    let cargasI = 0
    let falhasI = 0
    for (const cI of compsI) {
      for (const emI of EMPSI) {
        for (const fI of FAIXASI) {
          if (
            chamarI(
              '/backend/v1/casafruti/estoque-carga?empresa=' +
                emI +
                '&ano=' +
                cI.ano +
                '&mes=' +
                cI.mes +
                '&de=' +
                fI[0] +
                '&ate=' +
                fI[1],
            )
          )
            cargasI++
          else falhasI++
        }
      }
      /* remonta o resumo da competência logo após carregá-la */
      try {
        chamarI(
          '/backend/v1/casafruti/estoque-resumo?ano=' +
            cI.ano +
            '&mes=' +
            cI.mes +
            '&tipo_estoque=inventario',
        )
      } catch (_) {}
    }
    try {
      console.log(
        '[estoque-inv-diario] cargas_ok=' +
          cargasI +
          ' falhas=' +
          falhasI +
          ' comps=' +
          compsI.length,
      )
    } catch (_) {}
  } catch (errI) {
    try {
      console.log('[estoque-inv-diario] erro: ' + String(errI).slice(0, 160))
    } catch (_) {}
  }
})

cronAdd('casafruti_estoque_mensal', '*/5 * * * *', () => {
  /**
   * PORTAO DO CRON — decide se roda AGORA (Gestão Alertas, 19/12/2026).
   * O registro do codigo e frequente (a cada 5 min); quem manda e a tela.
   * Falha de leitura => usa o PADRAO: perder config nao desliga alerta.
   * INLINE de proposito: `require('./lib/..')` nao funciona no JSVM.
   */
  const _cronBate = function (expr, d) {
    const p = String(expr || '')
      .trim()
      .split(/\s+/)
    if (p.length < 5) return false
    const bate = function (campo, valor, minV, maxV) {
      if (campo === '*' || campo === '?') return true
      const partes = String(campo).split(',')
      for (let i = 0; i < partes.length; i++) {
        let faixa = partes[i]
        let passo = 1
        const barra = faixa.indexOf('/')
        if (barra >= 0) {
          passo = parseInt(faixa.slice(barra + 1), 10)
          if (isNaN(passo) || passo < 1) passo = 1
          faixa = faixa.slice(0, barra)
        }
        let ini = 0
        let fim = 0
        if (faixa === '*' || faixa === '') {
          ini = minV
          fim = maxV
        } else if (faixa.indexOf('-') > 0) {
          const ab = faixa.split('-')
          ini = parseInt(ab[0], 10)
          fim = parseInt(ab[1], 10)
        } else {
          ini = parseInt(faixa, 10)
          fim = barra >= 0 ? maxV : ini
        }
        if (isNaN(ini) || isNaN(fim)) continue
        if (valor < ini || valor > fim) continue
        if (passo <= 1) return true
        if ((valor - ini) % passo === 0) return true
      }
      return false
    }
    const domRestrito = p[2] !== '*'
    const dowRestrito = p[4] !== '*'
    if (!bate(p[0], d.getUTCMinutes(), 0, 59)) return false
    if (!bate(p[1], d.getUTCHours(), 0, 23)) return false
    if (!bate(p[3], d.getUTCMonth() + 1, 1, 12)) return false
    if (domRestrito && dowRestrito) {
      return bate(p[2], d.getUTCDate(), 1, 31) || bate(p[4], d.getUTCDay(), 0, 6)
    }
    if (!bate(p[4], d.getUTCDay(), 0, 6)) return false
    return bate(p[2], d.getUTCDate(), 1, 31)
  }
  const _deveRodar = function (chave, padrao) {
    let cfg = null
    try {
      cfg = $app.findFirstRecordByFilter('alertas_crons', 'chave = {:c}', { c: chave })
    } catch (e) {
      return _cronBate(padrao, new Date())
    }
    if (!cfg) return _cronBate(padrao, new Date())
    if (cfg.get('ativo') === false) return false
    const ov = String(cfg.getString('cron_ativo') || '').trim()
    const usa = ov && ov.split(/\s+/).length >= 5 ? ov : padrao
    return _cronBate(usa, new Date())
  }
  if (!_deveRodar('casafruti_estoque_mensal', '30 5 2 * *')) return
  const _t0 = Date.now()

  try {
    const tok = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
    const base = String($secrets.get('PB_INSTANCE_URL') || '')
    if (!base) return
    const agora = new Date()
    const ano = agora.getUTCFullYear()
    const mes = agora.getUTCMonth() + 1
    const anoMA = mes === 1 ? ano - 1 : ano
    const mesMA = mes === 1 ? 12 : mes - 1
    const comps = [
      { ano: ano, mes: mes },
      { ano: anoMA, mes: mesMA },
      { ano: ano - 1, mes: mes },
    ]
    /* RECREIO (7) fora — encerrou em 31/03/2026 (dono, 26/12/2026) */
    const EMPS = [1, 3, 4, 6, 8, 9, 10, 11, 12, 13, 14]
    const FAIXAS = [
      [0, 5000],
      [5000, 10000],
      [10000, 15000],
      [15000, 20000],
      [20000, 30000],
      [30000, 50000],
      [50000, 100000],
      [100000, 25000000],
    ]
    const chamar = function (caminho) {
      try {
        const r = $http.send({
          url: base + caminho,
          method: 'GET',
          headers: { Authorization: tok },
          timeout: 300,
        })
        return r.statusCode === 200
      } catch (_) {
        return false
      }
    }
    let cargas = 0
    for (const c of comps) {
      for (const em of EMPS) {
        for (const f of FAIXAS) {
          if (
            chamar(
              '/backend/v1/casafruti/estoque-carga?empresa=' +
                em +
                '&ano=' +
                c.ano +
                '&mes=' +
                c.mes +
                '&de=' +
                f[0] +
                '&ate=' +
                f[1],
            )
          )
            cargas++
        }
      }
    }
    let resumos = 0
    for (const c of comps) {
      if (chamar('/backend/v1/casafruti/estoque-resumo?ano=' + c.ano + '&mes=' + c.mes)) resumos++
    }
    try {
      console.log('[estoque-cron] cargas_ok=' + cargas + ' resumos_ok=' + resumos)
    } catch (_) {}
  } catch (err) {
    try {
      console.log('[estoque-cron] erro: ' + String(err).slice(0, 150))
    } catch (_) {}
  }
})

/**
 * AQUECE O N4 (PRODUTOS POR SUBGRUPO) — 22/12/2026 (opcao E do dono).
 * ===================================================================
 * O PROBLEMA MEDIDO, na emp 1 (22/12/2026):
 *   N4 frio .......... 78-90 s   <- HTTP 504 se passar de 120 s
 *   N4 quente ......... 0,1 s
 * O dado NUNCA faltou: o N4 le TGFCTE do ERP em toda data (conferido em
 * 2026-09-30, 2026-06-30 e 2025-06-30 — todas devolveram a lista de
 * produtos). O que faltava era a resposta estar pronta quando o dono clica.
 *
 * TTL: competencia fechada fica 30 dias em cache (o ERP nao reescreve o
 * passado); a corrente segue em 10 min.
 *
 * POR QUE INCREMENTAL: sao ~80 subgrupos x 12 lojas = ~960 alvos, a 80 s
 * cada. Aquecer tudo leva horas e satura o ERP. O cron pega um LOTE de
 * alvos por rodada e guarda o ponteiro, entao em alguns ciclos a base de uso
 * esta quente — sem nunca concorrer com o horario de pico.
 *
 * O alvo e o par (loja, competencia, subgrupo) do ULTIMO FECHAMENTO de cada
 * loja: e o que o card abre por padrao.
 */
cronAdd('casafruti_n4_aquecer', '*/10 * * * *', () => {
  const _cronBate = function (expr, d) {
    const p = String(expr || '')
      .trim()
      .split(/\s+/)
    if (p.length < 5) return false
    const bate = function (campo, valor, minV, maxV) {
      if (campo === '*' || campo === '?') return true
      const partes = String(campo).split(',')
      for (let i = 0; i < partes.length; i++) {
        let faixa = partes[i]
        let passo = 1
        const barra = faixa.indexOf('/')
        if (barra >= 0) {
          passo = parseInt(faixa.slice(barra + 1), 10)
          if (isNaN(passo) || passo < 1) passo = 1
          faixa = faixa.slice(0, barra)
        }
        let ini = 0
        let fim = 0
        if (faixa === '*' || faixa === '') {
          ini = minV
          fim = maxV
        } else if (faixa.indexOf('-') > 0) {
          const ab = faixa.split('-')
          ini = parseInt(ab[0], 10)
          fim = parseInt(ab[1], 10)
        } else {
          ini = parseInt(faixa, 10)
          fim = barra >= 0 ? maxV : ini
        }
        if (isNaN(ini) || isNaN(fim)) continue
        if (valor < ini || valor > fim) continue
        if (passo > 1) {
          const modulo = (valor - ini) % passo
          if (modulo !== 0) continue
        }
        return true
      }
      return false
    }
    return (
      bate(p[0], d.getUTCMinutes(), 0, 59) &&
      bate(p[1], d.getUTCHours(), 0, 23) &&
      bate(p[2], d.getUTCDate(), 1, 31) &&
      bate(p[3], d.getUTCMonth() + 1, 1, 12) &&
      bate(p[4], d.getUTCDay(), 0, 6)
    )
  }
  const _deveRodar = function (nome, padrao) {
    let expr = padrao
    try {
      let rec = null
      try {
        rec = $app.findFirstRecordByFilter('crons_config', "nome = '" + nome + "'")
      } catch (_) {}
      if (rec) {
        const st = String(rec.getString('status') || 'ativo')
        if (st !== 'ativo') return false
        const ex = String(rec.getString('expressao') || '')
        if (ex) expr = ex
      }
    } catch (_) {}
    return _cronBate(expr, new Date())
  }
  /**
   * JANELA: 02:00-04:59 UTC = 23:00-01:59 BRT. Fora do pico e fora do
   * horario de carga da madrugada (que termina as 01:20 BRT).
   */
  if (!_deveRodar('casafruti_n4_aquecer', '*/10 5-7 * * *')) return

  const t0 = Date.now()
  try {
    const tok = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
    const base = String($secrets.get('PB_INSTANCE_URL') || '')
    if (!base || !tok) return

    const chamar = function (caminho, tmo) {
      try {
        const r = $http.send({
          url: base + caminho,
          method: 'GET',
          headers: { Authorization: tok },
          timeout: tmo || 110,
        })
        return r.statusCode === 200
      } catch (_) {
        return false
      }
    }

    /**
     * PONTEIRO — guarda onde parou. Chave propria em `sankhya_cache`.
     * Se a lista de alvos mudar (nova competencia), o indice e' reciclado
     * pelo modulo do tamanho, entao nada fica orfao.
     */
    const CH_PTR = 'cfat_n4_aquecer_ponteiro'
    let idx = 0
    try {
      const recP = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
        c: CH_PTR,
      })
      if (recP) {
        const bruto = recP.get('payload')
        let txt = ''
        if (Array.isArray(bruto) && bruto.length && typeof bruto[0] === 'number') {
          let out = ''
          let i = 0
          const b = bruto
          while (i < b.length) {
            const c1 = b[i++]
            if (c1 < 0x80) out += String.fromCharCode(c1)
            else if (c1 >= 0xc0 && c1 < 0xe0)
              out += String.fromCharCode(((c1 & 0x1f) << 6) | (b[i++] & 0x3f))
            else if (c1 >= 0xe0 && c1 < 0xf0) {
              const c2 = b[i++] & 0x3f
              const c3 = b[i++] & 0x3f
              out += String.fromCharCode(((c1 & 0x0f) << 12) | (c2 << 6) | c3)
            } else {
              i += 3
              out += '?'
            }
          }
          txt = out
        } else txt = String(bruto || '')
        if (txt) {
          const o = JSON.parse(txt)
          idx = Number(o && o.idx) || 0
        }
      }
    } catch (_) {}

    /**
     * ALVOS: o ULTIMO FECHAMENTO **e** A ULTIMA CONTAGEM de cada loja —
     * pendencia 1, 22/12/2026.
     * ==================================================================
     * A 1a versao aquecia so' o ultimo fechamento. Mas o card abre na
     * contagem quando a competencia corrente ainda nao fechou (emp 6, 8, 9,
     * 10, 11 e 12 — medido), entao justamente essas lojas abriam frias.
     *
     * Agora cada loja contribui com ate' DUAS datas: a maior `mensal` e a
     * maior `contagem`. O ponteiro antigo continua valido: a lista so'
     * cresce no fim e o indice anda por modulo do tamanho.
     */
    const alvos = []
    try {
      const hist = $app.findRecordsByFilter(
        'casafruti_estoque_hist',
        '',
        'codemp,-data_ref',
        2000,
        0,
      )
      const ultPor = {}
      for (const h of hist) {
        const ce = h.getInt('codemp')
        const tp = h.getString('tipo_estoque')
        if (tp !== 'mensal' && tp !== 'contagem') continue
        if (!ultPor[ce]) ultPor[ce] = {}
        if (ultPor[ce][tp]) continue
        ultPor[ce][tp] = {
          data: String(h.get('data_ref')).slice(0, 10),
          periodo: h.getString('periodo'),
        }
      }
      const datasPorEmp = {}
      for (const ce of Object.keys(ultPor)) {
        datasPorEmp[ce] = []
        for (const tp of ['mensal', 'contagem']) {
          const u = ultPor[ce][tp]
          if (u && datasPorEmp[ce].indexOf(u.data) < 0) datasPorEmp[ce].push(u)
        }
      }
      for (const ce of Object.keys(datasPorEmp)) {
        for (const u of datasPorEmp[ce]) {
          let subs = []
          try {
            let pg = 1
            while (pg <= 6) {
              const r = $http.send({
                url:
                  base +
                  '/api/collections/casafruti_estoque_periodo/records?perPage=1000&page=' +
                  pg +
                  '&fields=codgrupo&filter=' +
                  encodeURIComponent(
                    'codemp=' + ce + ' && periodo="' + u.periodo + '" && sequencia=2',
                  ),
                method: 'GET',
                headers: { Authorization: tok },
                timeout: 60,
              })
              const it = (r.json && r.json.items) || []
              if (!it.length) break
              for (const x of it) if (x.codgrupo) subs.push(x.codgrupo)
              if (it.length < 1000) break
              pg++
            }
          } catch (_) {}
          const uniq = {}
          for (const s of subs) uniq[String(s)] = 1
          for (const s of Object.keys(uniq)) {
            alvos.push({
              emp: Number(ce),
              ano: u.periodo.slice(0, 4),
              mes: u.periodo.slice(4, 6),
              sub: s,
              /** a data EXATA — sem ela a chave do cache vira `auto` e a
               *  lista "todos" nao consegue marcar a linha como quente. */
              data: u.data,
            })
          }
        }
      }
    } catch (err) {
      try {
        console.log('[n4-aquecer] alvos falhou: ' + String(err).slice(0, 120))
      } catch (_) {}
      return
    }

    if (!alvos.length) return
    /**
     * LOTE E RITMO — 22/12/2026 (pendencia 2).
     * =========================================
     * O lote era 8 e cada alvo custava ate' 80 s (via ERP), o que dava ~10
     * min por rodada e **9 dias** para os 1.294 alvos de agora (fechamento +
     * contagem de cada loja) — lento demais para valer como aquecimento.
     *
     * MEDIDO: com `data_ref` explicita a rota usa o detalhe LOCAL e responde
     * em **1,1-2,7 s** (nao 80 s). Entao o lote pode ser 60 e a rodada ainda
     * fecha em ~1-3 min. Os 1.294 alvos completam em ~2 dias pela janela do
     * cron (02:00-04:59 BRT), e depois so' repoe o que expirar (TTL 30 dias).
     *
     * O teto de tempo da rodada (540 s) continua como rede de seguranca: se
     * o ERP engasgar, a rodada para e o ponteiro ja gravado preserva o
     * progresso.
     */
    const LOTE = 60
    let ok = 0
    let erro = 0
    for (let k = 0; k < LOTE; k++) {
      const a = alvos[idx % alvos.length]
      idx++
      /**
       * A ORDEM DOS PARAMETROS IMPORTA PARA A CHAVE — 22/12/2026.
       * `data_ref` tem de ir junto: sem ela a rota escolhe a maior data da
       * competencia (chave `auto`), que nao identifica a linha da lista.
       */
      const caminho =
        '/backend/v1/casafruti/estoques?empresa=' +
        a.emp +
        '&ano=' +
        a.ano +
        '&mes=' +
        a.mes +
        '&tipo_estoque=inventario&data_ref=' +
        a.data +
        '&produtos=' +
        a.sub
      if (chamar(caminho, 30)) ok++
      else erro++
      if (Date.now() - t0 > 540000) break
    }

    try {
      const quando = new Date().toISOString()
      let rec = null
      try {
        rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: CH_PTR })
      } catch (_) {}
      if (!rec) {
        rec = new Record($app.findCollectionByNameOrId('sankhya_cache'))
        rec.set('chave', CH_PTR)
      }
      rec.set('payload', JSON.stringify({ quando: quando, idx: idx }))
      rec.set('gerado_em', quando)
      rec.set('status', 'ok')
      $app.save(rec)
    } catch (_) {}

    try {
      console.log(
        '[n4-aquecer] alvos=' +
          alvos.length +
          ' idx=' +
          idx +
          ' ok=' +
          ok +
          ' erro=' +
          erro +
          ' ' +
          (Date.now() - t0) +
          'ms',
      )
    } catch (_) {}
  } catch (err) {
    try {
      console.log('[n4-aquecer] erro: ' + String(err).slice(0, 150))
    } catch (_) {}
  }
})

/**
 * RECONSTRÓI O AGREGADO A PARTIR DO DETALHE — 18/12/2026 (opção C, do dono)
 * ========================================================================
 * O DONO: "N1 = SOMA DOS GRUPOS DE N2; N2 = SOMA DOS SUBGRUPOS DE N3; N3 =
 * SOMA DOS PRODUTOS DE N4 ... O custo nasce em N4 -> N3 -> N2 -> N1".
 *
 * POR QUE ESTA ROTA EXISTE
 * -----------------------
 * O N1 precisa ler a MESMA fonte que o N2 soma. A coleção
 * `casafruti_estoque_periodo` é essa fonte: uma linha por produto, com o
 * custo da data do inventário (a régua N4).
 *
 * O `casafruti_estoque_agregado` já foi pensado para isso, mas o valor dele
 * hoje está DOBRADO (medido 18/12: emp1 2.131.786,78 contra 1.065.893,39 do
 * detalhe) porque foi montado somando pedaços de faixa de uma carga que já
 * havia gravado o produto. O caminho que sempre fecha é somar o DETALHE.
 *
 * Aqui o agregado é RECONSTRUÍDO a partir de `casafruti_estoque_periodo`,
 * loja por loja: `valor` = soma de `valor`, `itens` = contagem de linhas,
 * `data_ref` = a data do detalhe. Com isso N1 = N2 por construção.
 *
 * Uso: GET /backend/v1/casafruti/estoque-agregado-reconstruir?ano=2026&mes=12
 */
routerAdd(
  'GET',
  '/backend/v1/casafruti/estoque-agregado-reconstruir',
  (e) => {
    /* SÓ ADMIN — reconstrói o agregado (grava) e não tinha verificação. */
    let ehAdminR = e.hasSuperuserAuth()
    if (!ehAdminR && e.auth) {
      try {
        const gidR = e.auth.getString('grupo_id')
        if (gidR) {
          const gR = $app.findRecordsByFilter('grupos_permissao', 'id = {:gid}', '', 1, 0, {
            gid: gidR,
          })
          if (gR && gR.length) ehAdminR = String(gR[0].getString('nome')).trim() === 'Admin'
        }
      } catch (_) {}
    }
    if (!ehAdminR) throw new ForbiddenError('Acesso restrito ao Admin.')

    const q = e.requestInfo().query || {}
    const n = (v) => (v === null || v === undefined || v === '' ? 0 : Number(v) || 0)
    const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100
    const ano = n(q.ano) || new Date().getFullYear()
    const mes = n(q.mes) || new Date().getMonth() + 1
    const per = String(ano) + String(mes).padStart(2, '0')
    /**
     * O TIPO GRAVADO E' SEMPRE 'inventario' — 22/12/2026.
     * A colecao tem INDICE UNICO em (codemp, periodo, tipo_estoque). Gravar
     * `mensal` colidia com o registro 'inventario' existente e a
     * reconstrucao falhava com "Value must be unique" — o N1 seguia lendo
     * a contagem e nada mudava. MEDIDO no retorno da rota.
     *
     * `mensal` / `contagem` passam a ser so' o pedido de QUAL sequencia soma:
     * mensal = seq 1, contagem = seq > 1. A chave gravada continua
     * 'inventario', que e' a que a tela le.
     */
    const tipo = String(q.tipo_estoque || 'inventario')
    /**
     * UMA LOJA POR CHAMADA — 18/12/2026.
     * Rodar as 12 lojas x 3 competencias de uma vez disparou HTTP 429 em
     * massa e derrubou a rota do Desempenho junto (medido no log de
     * requests). Agora a rota aceita `empresa` e faz SO uma loja por
     * chamada; quem orquestra e o cron, com pausa.
     */
    const empQ = n(q.empresa) || 0
    const EMPS = empQ ? [empQ] : []

    let colAg = null
    try {
      colAg = $app.findCollectionByNameOrId('casafruti_estoque_agregado')
    } catch (_) {}
    if (!colAg) return e.json(500, { ok: false, erro: 'colecao agregado ausente' })

    const feito = []
    let totalV = 0
    let totalI = 0
    /**
     * ACUMULA ANTES DE GRAVAR — regra do projeto.
     * Apagar/gravar dentro do laço de paginação pula itens (a lista desloca).
     * Aqui são poucas lojas, mas a soma por loja também termina antes de
     * qualquer `$app.save`.
     */
    for (const emp of EMPS) {
      let soma = 0
      let itens = 0
      let semC = 0
      let dataRef = ''
      let pg = 1
      while (pg <= 60) {
        let lote = []
        try {
          /**
           * SEQUENCIA = 1 — ESTOQUE MENSAL — CORRIGIDO 22/12/2026 (PENDENCIA 1).
           * =================================================================
           * A regra do dono (21/12/2026) e':
           *   SEQUENCIA = 1 -> ESTOQUE MENSAL        (card Estoques)
           *   SEQUENCIA > 1 -> CONTAGEM / INVENTARIO (card Inventario)
           *
           * Aqui estava fixo `sequencia = 2` (EST. DEPOIS, o modelo antigo).
           * Como o card Estoques le este agregado, ele mostrava a CONTAGEM no
           * lugar do fechamento do mes.
           *
           * MEDIDO no ERP (22/12/2026, emp 1):
           *   seq 2 (contagem 10/11) ... 4.644 produtos · R$ 1.065.893,13
           *   seq 1 (fechamento 30/11) . 5.020 produtos · R$   853.897,91
           *
           * O `tipo` do agregado separa as duas leituras: 'inventario' usa a
           * contagem (seq > 1) e o mensal usa seq = 1.
           */
          lote = $app.findRecordsByFilter(
            'casafruti_estoque_periodo',
            "periodo = '" +
              per +
              "' && codemp = " +
              emp +
              /**
               * O TIPO DO AGREGADO E' O DA LEITURA — 22/12/2026.
               * O N1 le `tipo_estoque = 'inventario'`, mas o estoque MENSAL
               * (sequencia = 1) e' o que este card deve mostrar. Se eu gravar
               * com tipo 'mensal', o N1 nao encontra e cai no resumo antigo.
               * Entao gravo SEMPRE no tipo 'inventario' (a chave que a tela
               * le) e a SEQUENCIA decide o conteudo: mensal = seq 1,
               * contagem = seq > 1.
               */
              (tipo === 'mensal' ? ' && sequencia = 1' : ' && sequencia > 1'),
            '',
            500,
            (pg - 1) * 500,
          )
        } catch (_) {
          lote = []
        }
        if (!lote.length) break
        for (const L of lote) {
          soma += Number(L.getFloat('valor')) || 0
          itens += 1
          /**
           * CONTAGEM DE SEM CUSTO NA RECONSTRUCAO — 20/12/2026.
           * A reconstrucao gravava `linhas_sem_custo` como ausente/0 e o
           * filtro "itens sem custo" do N1 nao tinha o que ler. A regua e a
           * MESMA do detalhe: custo <= R$ 0,01 (placeholder nao e custo).
           */
          if (!(Number(L.getFloat('custo')) > 0.01)) semC += 1
          if (!dataRef) {
            const d = String(L.getString('data_ref') || '')
            if (d) dataRef = d
          }
        }
        if (lote.length < 500) break
        pg++
      }
      if (!itens) continue
      const valor = r2(soma)
      totalV += valor
      totalI += itens
      try {
        let rec = null
        try {
          rec = $app.findFirstRecordByFilter(
            'casafruti_estoque_agregado',
            /**
             * BUSCA PELA CHAVE QUE VAI GRAVAR — 22/12/2026.
             * O filtro usava `tipo`, que pode ser 'mensal'/'contagem', mas a
             * gravacao sempre cai em 'inventario' (indice unico). Buscando
             * pelo tipo pedido, o registro existente nao era encontrado, um
             * NOVO era criado e o save falhava com "Value must be unique" —
             * o N1 nunca atualizava. MEDIDO no log da rota.
             */
            "periodo = '" +
              per +
              "' && codemp = " +
              emp +
              " && tipo_estoque = '" +
              (tipo === 'mensal' ? 'inventario' : tipo) +
              "'",
          )
        } catch (_) {}
        const alvo = rec || new Record(colAg)
        alvo.set('periodo', per)
        alvo.set('codemp', emp)
        /**
         * GRAVA SEMPRE NO TIPO QUE A TELA LE — 22/12/2026.
         * O N1 busca `tipo_estoque = 'inventario'`. O pedido `mensal` muda
         * so' qual SEQUENCIA entra no calculo (mensal = seq 1, contagem =
         * seq > 1); a chave gravada continua 'inventario', senao o N1 nao
         * acha e volta ao resumo antigo. MEDIDO: com `mensal` gravado como
         * chave propria, o N1 seguia mostrando a contagem de 10/11.
         */
        alvo.set('tipo_estoque', tipo === 'mensal' ? 'inventario' : tipo)
        alvo.set('valor', valor)
        alvo.set('itens', itens)
        alvo.set('linhas_sem_custo', semC)
        alvo.set('data_ref', dataRef)
        /**
         * `por_faixa` é zerado de propósito: este número passou a vir do
         * DETALHE, não de pedaços de faixa. Deixar o mapa antigo faria a
         * próxima carga somar por cima e dobrar de novo.
         */
        alvo.set('por_faixa', '{}')
        alvo.set('faixas', 'detalhe')
        $app.save(alvo)
        feito.push({ emp: emp, valor: valor, itens: itens, data_ref: dataRef })
      } catch (eGrav) {
        feito.push({ emp: emp, erro: String(eGrav).slice(0, 90) })
      }
    }
    try {
      console.log(
        '[agregado] reconstruido per=' + per + ' lojas=' + feito.length + ' total=' + r2(totalV),
      )
    } catch (_) {}
    return e.json(200, {
      ok: true,
      periodo: per,
      tipo_estoque: tipo,
      fonte: 'casafruti_estoque_periodo (a mesma que o N2 soma)',
      lojas: feito.length,
      valor_total: r2(totalV),
      itens_total: totalI,
      detalhe: feito,
    })
  },
  $apis.requireAuth(),
)
