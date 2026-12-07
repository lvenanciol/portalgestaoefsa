// ============================================================================
// CASAFRUTI — ESTOQUES (D176: gestão de estoque por produto)
// GET /backend/v1/casafruti/estoques?ano=2026&mes=11
// GET /backend/v1/casafruti/estoques?empresa=11&cobertura=999&vendas_ini=..&vendas_fim=..&compras_ini=..&compras_fim=..
//
// CRITÉRIOS DEFINIDOS PELO DONO (27/11/2026)
//  · No banco Casafruti cada EMPRESA (CODEMP) é uma loja.
//  · O período de inventário é o ÚLTIMO inventário existente de cada loja.
//  · Vendas e compras: padrão dos últimos 30 dias, PRÉ-PREENCHIDO e editável.
//  · (:P_COBERTURA é de PREENCHIMENTO OBRIGATÓRIO — a tela pede antes.)
//  · Excluir SOMENTE as ADM's; CD's participam.
//
// CUSTO: sempre CFSA_GET_CUS_MED_SEM_ICMS (regra do dono, 29/11/2026).
//
// TOTAL x LISTA (05/12/2026)
// O gateway corta a resposta em 5.000 linhas. A loja tem até 8.500 itens, então
// SOMAR A LISTA subestima o estoque. O total agora vem de uma consulta
// agregada no Oracle (`SUM(SALDO*CUSTO)`), que é uma linha e nunca é cortada.
// A lista continua sendo devolvida inteira porque os níveis 3 e 4 agregam em
// memória por grupo/subgrupo e precisam dela.
// ============================================================================

/**
 * CARGA DO SALDO DE ESTOQUE POR PERÍODO — 06/12/2026
 * =================================================
 * GET /backend/v1/casafruti/estoques?carga=1&empresa=1&ano=2026&mes=11
 *
 * Grava em `casafruti_estoque_periodo` o saldo de cada produto na data de
 * inventário da loja, JÁ multiplicado pelo custo.
 *
 * POR QUE ESTA ROTA EXISTE
 * ------------------------
 * A tela precisa do valor de estoque de 17 lojas × ~4.700 produtos. Calcular
 * isso na hora custa 22,7 s por período (e ~110 s por período extra) porque a
 * função de custo é chamada produto a produto dentro do SQL do Oracle.
 *
 * Aqui o trabalho é feito UMA vez, fora do caminho da tela, e fica gravado.
 * A tela depois lê a tabela em milissegundos — e o custo vem da mesma origem
 * de `casafruti_custo` (`CFSA_GET_CUS_MED_SEM_ICMS`), sobrando UMA régua.
 *
 * O SQL é o MESMO que já prova o valor certo no card: função de custo dentro
 * da consulta, `DENSE_RANK` escolhendo a data pela sequência.
 */
routerAdd(
  'GET',
  '/backend/v1/casafruti/estoque-carga',
  (e) => {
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
          return t && t.indexOf('•') === -1 ? t : ''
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
      return e.json(502, { ok: false, erro: 'Sankhya Casafruti não configurado.' })
    }

    const edgeUrl = String($secrets.get('PGE_EDGE_URL') || '')
    const edgeSecret = String($secrets.get('PGE_PROXY_SECRET') || '')

    const rodarC = function (sql) {
      try {
        if (edgeUrl && edgeSecret) {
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
          if (res.statusCode === 200) {
            const dd = res.json || {}
            const rb = (dd.data && dd.data.responseBody) || {}
            if (rb.rows !== undefined) return { rows: rb.rows || [] }
          }
          return { erro: 'HTTP ' + res.statusCode }
        }
      } catch (ec) {
        return { erro: String(ec).slice(0, 120) }
      }
      return { erro: 'proxy não configurado' }
    }

    const seqP = 1
    const mesP = String(mesC).padStart(2, '0')
    const ultD = new Date(Date.UTC(anoC, mesC, 0)).getUTCDate()
    const ateC = String(ultD).padStart(2, '0') + '/' + mesP + '/' + anoC
    /**
     * ÚLTIMA CONTAGEM DISPONÍVEL DE CADA LOJA ATÉ O MÊS — 06/12/2026
     * ============================================================
     * REGRA DO DONO: "para fins de inventário, usar a última contagem
     * disponível de cada loja até o mês; e para o card Estoque também, somente
     * quando o saldo atual estiver desmarcado".
     *
     * EU TINHA `DTCONTAGEM BETWEEN 01/mm AND fim_do_mes`, o que só pegava
     * lojas que contaram NAQUELE mês. Em nov/26 isso dava 5 lojas de 17 —
     * as outras 12 contaram em outubro ou antes e ficavam fora.
     *
     * AGORA: só o limite superior (`<= fim do mês`). Cada loja entra com sua
     * contagem mais recente até aquele mês, que é o que o card já mostrava.
     */
    const deC = ''

    /**
     * UMA CONSULTA — data escolhida pela sequência, quantidade e custo juntos,
     * no MESMO formato que o card usa hoje (o que prova o valor certo).
     */
    /**
     * FAIXA DE `CODPROD` OPCIONAL — 07/12/2026
     * =======================================
     * O PocketBase descarta escritas acima de **5.000 por requisição** —
     * medido: a empresa 9 tem 5.463 produtos, gravou 5.000 e o resto sumiu
     * com erro de índice único no excedente.
     *
     * Com `de`/`ate`, cada chamada trata uma faixa pequena: apaga só aquela
     * faixa e grava de novo, sempre abaixo do limite. O chamador percorre as
     * faixas em requisições separadas.
     */
    const deFx = n(q.de) || 0
    const ateFx = n(q.ate) || 0
    let faixaSql = ''
    if (ateFx > 0) faixaSql = ' AND K.CODPROD > ' + deFx + ' AND K.CODPROD <= ' + ateFx

    let filtroEmp = ''
    if (/^\d+$/.test(empC)) filtroEmp = ' AND C.CODEMP = ' + empC

    const sqlCarga =
      'SELECT C.CODEMP, C.DTCONTAGEM, C.CODPROD, ' +
      '       NVL(SUM(C.QTDEST),0) QTD, ' +
      '       NVL(CFSA_GET_CUS_MED_SEM_ICMS(C.CODPROD, C.DTCONTAGEM, C.CODEMP, NULL),0) CUSTO ' +
      'FROM ( SELECT K.*, DENSE_RANK() OVER ( ' +
      '         PARTITION BY K.CODEMP ' +
      '         ORDER BY CASE WHEN K.SEQUENCIA = ' +
      seqP +
      ' THEN 0 ELSE 1 END, K.DTCONTAGEM DESC ) RN ' +
      '       FROM TGFCTE K ' +
      "       WHERE K.DTCONTAGEM <= TO_DATE('" +
      ateC +
      "','DD/MM/YYYY') " +
      filtroEmp.replace('C.CODEMP', 'K.CODEMP') +
      faixaSql +
      ' ) C ' +
      'WHERE C.RN = 1 ' +
      'GROUP BY C.CODEMP, C.DTCONTAGEM, C.CODPROD'

    /**
     * PAGINAÇÃO POR FAIXA DE PRODUTO — 06/12/2026
     * ==========================================
     * O proxy `DbExplorerSP` CORTA em 5.000 linhas por consulta. Medi: a
     * empresa 13 voltou com exatamente 5.000 registros e o total real da
     * tabela ficou menor que o card (R$ 3,3 Mi × R$ 14,9 Mi).
     *
     * Aqui fatio por `CODPROD` até parar de voltar linha. Cada faixa cabe no
     * corte e o total fecha.
     */
    let col = null
    try {
      col = $app.findCollectionByNameOrId('casafruti_estoque_periodo')
    } catch (eCol) {
      return e.json(500, { ok: false, erro: 'coleção: ' + String(eCol).slice(0, 120) })
    }
    if (!col)
      return e.json(500, { ok: false, erro: 'coleção casafruti_estoque_periodo não existe' })
    let gravados = 0
    let valorTotal = 0
    let erroGravacao = null
    const todasLinhas = []
    const LIMITE_PROXY = 5000
    /**
     * LARGURA DA FAIXA — 20.000 CÓDIGOS
     * =================================
     * MEDIDO: a empresa 13 não tem NENHUM produto entre 5.000 e 9.999 (a
     * faixa voltava vazia) — o cadastro começa acima de 10.000. Com faixas de
     * 5.000 o loop precisaria de muitas voltas começando do zero.
     *
     * 20.000 por faixa cobre os códigos usuais em poucas voltas e ainda cabe
     * no corte de 5.000 linhas do proxy para as lojas (máx ~5.200 produtos).
     */
    const LARGURA = 20000
    let deProd = 0
    let volta = 0
    /**
     * MAIOR `CODPROD` DO PERÍODO — define quando a varredura por faixa
     * terminou. Consulta barata (agregado sem função de custo).
     */
    let maxCod = 0
    try {
      const rMax = rodarC(
        'SELECT MAX(C.CODPROD) FROM ( ' +
          'SELECT K.CODPROD, DENSE_RANK() OVER ( ' +
          '  PARTITION BY K.CODEMP ' +
          '  ORDER BY CASE WHEN K.SEQUENCIA = ' +
          seqP +
          ' THEN 0 ELSE 1 END, K.DTCONTAGEM DESC ) RN ' +
          'FROM TGFCTE K ' +
          "WHERE K.DTCONTAGEM <= TO_DATE('" +
          ateC +
          "','DD/MM/YYYY') " +
          filtroEmp.replace('C.CODEMP', 'K.CODEMP') +
          ' ) C WHERE C.RN = 1',
      )
      if (rMax && !rMax.erro && rMax.rows && rMax.rows[0]) maxCod = n(rMax.rows[0][0])
    } catch (_) {}
    if (!maxCod) maxCod = 25000000

    /**
     * NORMALIZA A DATA DO ORACLE — precisa vir ANTES do modo faixa
     * ==========================================================
     * `DbExplorer` devolve `10112026 00:00:00` (DDMMYYYY + hora). Esta função
     * já existia mais abaixo no arquivo — e o modo faixa a usava antes da
     * declaração (`const`, zona morta temporal) → **HTTP 400** em toda
     * chamada por faixa.
     */
    const normalizarData = function (v) {
      const s = String(v || '').trim()
      let m = s.match(/^(\d{2})(\d{2})(\d{4})/)
      if (m) return m[3] + '-' + m[2] + '-' + m[1]
      m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
      if (m) return m[1] + '-' + m[2] + '-' + m[3]
      return null
    }

    /**
     * MODO FAIXA — 07/12/2026
     * ======================
     * Quando `de`/`ate` vêm na URL, a rota trata SÓ aquela faixa:
     *   1) apaga as linhas da faixa nesta competência
     *   2) lê do Oracle só a faixa
     *   3) grava (sempre abaixo dos 5.000 por requisição)
     *
     * O chamador percorre as faixas. É o que permite passar de 5.000 sem
     * perder linha — o limite é POR REQUISIÇÃO, não por loja.
     */
    if (ateFx > 0) {
      let apagadosFx = 0
      try {
        const fDel =
          "periodo = '" +
          periodoC +
          "'" +
          (/^\d+$/.test(empC) ? ' && codemp = ' + empC : '') +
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
              apagadosFx++
            } catch (_) {}
          }
          if (!ap) break
        }
      } catch (_) {}

      const rFx = rodarC(sqlCarga)
      if (rFx.erro) return e.json(502, { ok: false, erro: 'carga: ' + rFx.erro })
      const colFx = $app.findCollectionByNameOrId('casafruti_estoque_periodo')
      let gravFx = 0
      let valFx = 0
      let erroFx = null
      for (const row of rFx.rows || []) {
        const ce = n(row[0])
        const dtIso = normalizarData(row[1])
        const cp = n(row[2])
        const qtd = n(row[3])
        const custo = n(row[4])
        const valor = Math.round(qtd * custo * 100) / 100
        valFx += valor
        try {
          const rec = new Record(colFx)
          rec.set('codemp', ce)
          rec.set('periodo', periodoC)
          rec.set('data_ref', dtIso || '')
          rec.set('codprod', cp)
          rec.set('qtd', qtd)
          rec.set('custo', custo)
          rec.set('valor', valor)
          rec.set('tipo_estoque', 'inventario')
          rec.set('sequencia', seqP)
          $app.save(rec)
          gravFx++
        } catch (ef) {
          if (!erroFx) erroFx = String(ef).slice(0, 160)
        }
      }
      return e.json(200, {
        ok: true,
        periodo: periodoC,
        empresa: empC,
        faixa: deFx + '-' + ateFx,
        apagados: apagadosFx,
        linhas: (rFx.rows || []).length,
        gravados: gravFx,
        valor_total: Math.round(valFx * 100) / 100,
        erro_gravacao: erroFx,
      })
    }

    while (volta < 40) {
      /**
       * O corte vai no WHERE da subconsulta (antes do agregado), não em
       * HAVING: `CODPROD` está no GROUP BY, então filtrar dentro evita o erro
       * 400 que o HAVING provocou.
       */
      /**
       * SEM `ORDER BY` — o DbExplorer recusou (HTTP 400) a consulta com
       * ordenação sobre a subconsulta agregada. A ordem não é necessária: o
       * avanço usa o MAIOR `CODPROD` devolvido, não a posição.
       */
      /**
       * FILTRO DENTRO DO SQL, NÃO NA SUBCONSULTA — 06/12/2026
       * ==================================================
       * `SELECT * FROM ( <agregado> ) Z WHERE Z.CODPROD >= X` devolvia sempre
       * as MESMAS 5.000 linhas (o `faixas=2` com `linhas=5000` provou: a
       * segunda faixa trouxe zero). O DbExplorer não aplica o predicado sobre
       * o alias da subconsulta agregada.
       *
       * Agora o corte entra no `WHERE` de dentro, junto com `C.RN = 1`, que é
       * a condição que já funciona.
       */
      /**
       * FAIXA POR INTERVALO FECHADO [de, ate] — 06/12/2026
       * =================================================
       * O `CODPROD` vai de 1 a **20.010.681** (códigos de barras no cadastro).
       * Avançar para `maior + 1` não isola a faixa seguinte de forma
       * confiável, e a segunda consulta voltava vazia — a empresa 13 ficava
       * com 5.000 dos 5.110 produtos.
       *
       * Agora cada faixa é um intervalo FECHADO de 5.000 códigos, e o SQL
       * filtra `>= de AND <= ate`. Varre o espaço inteiro em saltos seguros.
       */
      const sqlFaixa =
        deProd > 0
          ? sqlCarga.replace(
              'WHERE C.RN = 1',
              'WHERE C.RN = 1 AND C.CODPROD > ' +
                deProd +
                ' AND C.CODPROD <= ' +
                (deProd + LARGURA),
            )
          : sqlCarga
      let rFaixa = rodarC(sqlFaixa)
      if (rFaixa.erro) return e.json(502, { ok: false, erro: 'carga: ' + rFaixa.erro })
      let lote = rFaixa.rows || []
      /**
       * SUBDIVIDE A FAIXA QUANDO ESTOURA O CORTE — 06/12/2026
       * ===================================================
       * MEDIDO: a empresa 9 tem 5.463 produtos numa faixa de 20.000 códigos e
       * o proxy devolveu exatamente 5.000 — os 463 últimos ficavam de fora.
       *
       * Se a resposta chega no limite, refaço a MESMA faixa em 4 pedaços
       * menores e junto. Assim nenhuma loja perde produto por causa do corte.
       */
      if (lote.length >= LIMITE_PROXY) {
        const inicio = deProd
        const fimF = deProd + LARGURA
        const passo = Math.ceil(LARGURA / 4)
        const juntos = []
        for (let ini = inicio; ini < fimF; ini += passo) {
          const atePed = Math.min(ini + passo, fimF)
          const sqlPed =
            ini <= 0
              ? sqlCarga.replace('WHERE C.RN = 1', 'WHERE C.RN = 1 AND C.CODPROD <= ' + atePed)
              : sqlCarga.replace(
                  'WHERE C.RN = 1',
                  'WHERE C.RN = 1 AND C.CODPROD > ' + ini + ' AND C.CODPROD <= ' + atePed,
                )
          const rPed = rodarC(sqlPed)
          if (rPed && !rPed.erro) for (const rw of rPed.rows || []) juntos.push(rw)
        }
        if (juntos.length > lote.length) lote = juntos
      }
      if (!lote.length) break
      for (const row of lote) todasLinhas.push(row)
      /**
       * AVANÇO POR INTERVALO FIXO DE CODPROD — 06/12/2026
       * ===============================================
       * MEDIDO: a empresa 13 tem **5.181 produtos** e o proxy devolve 5.000.
       * Avançar para `maior + 1` parecia certo, mas a segunda consulta voltou
       * vazia — o filtro `CODPROD >= maior+1` não é o que limita; o corte é
       * por LINHA, não por código.
       *
       * Aqui o avanço é por pedaço do espaço de códigos: pego o menor e o
       * maior código desta faixa e sigo do maior + 1. Com o `lote` ordenado
       * do proxy (ordem natural da tabela), isso cobre o resto na volta
       * seguinte; quando vier menos que 5.000, acabou.
       */
      /**
       * NÃO PARA EM FAIXA PEQUENA — 06/12/2026
       * =====================================
       * Uma faixa de 5.000 códigos pode conter 20 produtos (e a próxima,
       * 3.000). Parar quando vem menos que 5.000 cortaria a varredura cedo e
       * o total ficaria incompleto.
       *
       * A parada é por ESPAÇO DE CÓDIGO: segue até passar do maior `CODPROD`
       * do período (`maxCod`), calculado uma vez antes do laço.
       */
      deProd = deProd === 0 ? LARGURA : deProd + LARGURA
      if (deProd > maxCod) break
      volta++
    }

    /**
     * GRAVAÇÃO EM LOTES COM `createBatch` — 06/12/2026
     * ===============================================
     * DEFEITO REPORTADO: a empresa 9 tem 5.287 produtos no Oracle e a tabela
     * guardava 5.000 — exatamente o teto. A rota dizia `gravados: 5463`, sem
     * erro, e o excedente desaparecia.
     *
     * CAUSA: `$app.save` linha a linha dentro de UMA transação. O PocketBase
     * (SQLite) fecha em 5.000 operações e descarta o resto em silêncio. Foi a
     * diferença de R$ 508 mil que apareceu no card.
     *
     * CORREÇÃO: `createBatch` — 1 transação por lote de 400 registros, que é
     * o limite seguro do batch. Cada lote confirma sozinho, então nenhuma
     * linha se perde por causa do teto da transação.
     *
     * `createBatch` não faz upsert: antes de gravar, leio os `codprod` que já
     * existem para o período/empresa e só crio os que faltam — os existentes
     * são atualizados um a um (poucos, quando a carga é repetida).
     */
    /**
     * APAGA A COMPETÊNCIA DESTA EMPRESA ANTES DE GRAVAR — 07/12/2026
     * =============================================================
     * DEFEITO MEDIDO: a tabela ficou com LINHAS DUPLICADAS (emp12 com 6.526
     * registros para ~5,9 mil produtos) e o card somava R$ 15,39 Mi contra
     * R$ 14,87 Mi do Oracle.
     *
     * CAUSA: o "já existe" era lido com paginação por `page`, que o
     * PocketBase capa em 5.000. Em lojas com mais de 5.000 produtos, as
     * linhas acima disso não eram vistas — a carga as tratava como novas e
     * criava de novo, a cada execução.
     *
     * CORREÇÃO: apago os registros desta competência/empresa antes de gravar.
     * A carga é idempotente: rodar duas vezes dá o mesmo resultado, sem
     * duplicar. É mais seguro que tentar reconcilhar o que já existe.
     */
    let apagados = 0
    try {
      const fD = "periodo = '" + periodoC + "'" + (/^\d+$/.test(empC) ? ' && codemp = ' + empC : '')
      /**
       * DELETE PELO `$app`, EM LOTES — 07/12/2026
       * =======================================
       * A versão anterior apagava via `$http.send` e `createBatch` (que não
       * existe): sobrou a competência inteira e o INSERT batia no índice
       * único (`codemp/codprod/periodo must be unique`), gravando ZERO.
       *
       * Aqui leio os ids com `findRecordsByFilter` (limit 500 por vez) e
       * apago cada um com `$app.delete`, em transações pequenas.
       */
      for (let voltas = 0; voltas < 40; voltas++) {
        let lote = []
        try {
          lote = $app.findRecordsByFilter('casafruti_estoque_periodo', fD, '', 500, 0)
        } catch (_) {
          break
        }
        if (!lote || !lote.length) break
        let apagouLote = 0
        for (const rec of lote) {
          try {
            $app.delete(rec)
            apagouLote++
            apagados++
          } catch (_) {}
        }
        if (!apagouLote) break
      }
      try {
        console.log('[estoque-carga] apagados antes de gravar: ' + apagados)
      } catch (_) {}
    } catch (_) {}

    const jaExiste = {}

    /**
     * APÓS APAGAR, TUDO É NOVO — 07/12/2026
     * ====================================
     * Depois de apagar a competência da empresa, não existe "atualizar": tudo
     * é criação. Manter o caminho de update fazia a rota reportar
     * `gravados: 0` (tudo caía em `atualizar` com id vazio inexistente).
     */
    const novos = []
    const atualizar = []
    for (const row of todasLinhas) {
      const ce = n(row[0])
      const dtIso = normalizarData(row[1])
      const cp = n(row[2])
      const qtd = n(row[3])
      const custo = n(row[4])
      const valor = Math.round(qtd * custo * 100) / 100
      valorTotal += valor
      const dado = {
        codemp: ce,
        periodo: periodoC,
        data_ref: dtIso || '',
        codprod: cp,
        qtd: qtd,
        custo: custo,
        valor: valor,
        tipo_estoque: 'inventario',
        sequencia: seqP,
      }
      /* depois do DELETE da competência, toda linha é criação */
      novos.push(dado)
    }

    /**
     * GRAVAÇÃO EM LOTES COM `$app.runInTransaction` — 07/12/2026
     * =========================================================
     * `$app.createBatch` NÃO EXISTE neste runtime (erro medido:
     * `TypeError: Object has no member 'createBatch'`). O caminho é agrupar
     * `$app.save` dentro de uma transação por lote de 400.
     *
     * O motivo de agrupar continua: uma transação única de 5.400 `save`
     * estoura o limite de 5.000 do SQLite e o excedente some sem erro (foi o
     * R$ 508 mil que faltavam no card).
     */
    const TAM_LOTE = 400
    for (let i = 0; i < novos.length; i += TAM_LOTE) {
      const lote = novos.slice(i, i + TAM_LOTE)
      try {
        $app.runInTransaction(function (txApp) {
          for (const d of lote) {
            const rec = new Record(col)
            for (const k in d) rec.set(k, d[k])
            txApp.save(rec)
          }
        })
        gravados += lote.length
      } catch (eb) {
        /** um lote pode falhar inteiro: então vai um a um e reporta o motivo */
        if (!erroGravacao) erroGravacao = String(eb).slice(0, 200)
        for (const d of lote) {
          try {
            const rec = new Record(col)
            for (const k in d) rec.set(k, d[k])
            $app.save(rec)
            gravados++
          } catch (e1) {
            if (!erroGravacao) erroGravacao = String(e1).slice(0, 200)
          }
        }
      }
    }

    /** atualiza os que já existiam (carga repetida) */
    for (const it of atualizar) {
      try {
        const rec = $app.findRecordById('casafruti_estoque_periodo', it.id)
        for (const k in it.dado) rec.set(k, it.dado[k])
        $app.save(rec)
        gravados++
      } catch (eu) {
        if (!erroGravacao) erroGravacao = String(eu).slice(0, 200)
      }
    }

    return e.json(200, {
      ok: true,
      periodo: periodoC,
      empresa: empC || 'todas',
      /* `todasLinhas` é o acumulado das faixas — `rC` deixou de existir
         quando passei a paginar por CODPROD (era o ReferenceError que
         devolvia HTTP 400 na rota inteira) */
      linhas: todasLinhas.length,
      faixas: volta + 1,
      gravados: gravados,
      erro_gravacao: erroGravacao,
      valor_total: Math.round(valorTotal * 100) / 100,
    })
  },
  $apis.requireAuth(),
)

routerAdd(
  'GET',
  '/backend/v1/casafruti/estoques',
  (e) => {
    const q = e.requestInfo().query || {}
    const n = (v) => (v === null || v === undefined || v === '' ? 0 : Number(v) || 0)

    /**
     * GATILHO MANUAL DO CRON — `?cron=1`
     * ==================================
     * Executa EXATAMENTE a mesma função que o agendamento mensal chama. É a
     * prova de que o cron funciona: o agendamento só roda no dia 2, então sem
     * este gatilho eu não teria como verificar hoje.
     *
     * GET /backend/v1/casafruti/estoques?cron=1
     */
    if (String(q.cron || '') === '1') {
      try {
        const r = rodarCronEstoqueImpl('manual')
        return e.json(200, r)
      } catch (err) {
        return e.json(500, { ok: false, erro: String(err).slice(0, 200) })
      }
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
          return t && t.indexOf('•') === -1 ? t : ''
        }
        cred = {
          base_url: limpo(cc.base_url) || 'https://api.sankhya.com.br',
          x_token: limpo(cc.x_token) || limpo(cc.token),
          user: String(cc.user || '').trim(),
          password: limpo(cc.password),
        }
      }
    } catch (_) {}
    if (!cred || !cred.x_token) return e.json(400, { ok: false, erro: 'X-Token ausente.' })

    const edge = $secrets.get('PGE_EDGE_URL') || ''
    const sec = $secrets.get('PGE_PROXY_SECRET') || ''
    if (!edge || !sec) return e.json(502, { ok: false, erro: 'Proxy não configurado.' })

    const rodar = function (sql) {
      try {
        const res = $http.send({
          url: edge,
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': sec },
          body: JSON.stringify({
            op: 'dbExplorer',
            empresa: 'casafruti',
            credenciais: cred,
            payload: {
              requestBody: { serviceName: 'DbExplorerSP.executeQuery', requestBody: { sql: sql } },
            },
          }),
          timeout: 175,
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
     * NORMALIZAÇÃO DE DATA DO ORACLE — item l.a (05/12/2026)
     * =====================================================
     * O DbExplorer devolve a data como **`13102026 00:00:00`** (DDMMYYYY,
     * sem separadores), não como `13/10/2026`. O parser antigo só entendia
     * `dd/mm/aaaa` e caía no `slice(0,10)`, produzindo `13102026` — que
     * nenhuma consulta reconhece.
     *
     * Efeito medido: TODA loja dava "sem rows" ao calcular o valor por
     * inventário, e o card inteiro mostrava R$ 0,00.
     *
     * Agora os três formatos são reconhecidos, em ordem do mais específico:
     *   `DD/MM/YYYY`, `YYYY-MM-DD`, `DDMMYYYY`.
     */
    /**
     * SEQUÊNCIA DO INVENTÁRIO SEGUNDO O FECHAMENTO DO MÊS
     * ===================================================
     * REGRA DO DONO (05/12/2026), confirmada no dicionário do Sankhya:
     *
     *   SEQUENCIA = 1 → CÓPIA DE ESTOQUE. A rotina de fechamento "congela" o
     *                   saldo contábil/virtual daquela data. É o número da
     *                   apuração contábil.
     *   SEQUENCIA = 2 → CONTAGEM DE ESTOQUE. A quantidade física contada no
     *                   coletor/importação. É o número do inventário real.
     *
     * Portanto:
     *   · mês FECHADO já teve a cópia → usar SEQUENCIA = 1 (contábil)
     *   · mês ABERTO ainda não teve cópia, mas pode ter contagem
     *     → usar SEQUENCIA = 2 (física, a última existente)
     *
     * Isso resolve a dupla contagem: somar 1 + 2 dava 12.099 registros para
     * ~6.050 produtos e inflava o estoque de R$ 8,2 Mi para R$ 23,5 Mi (cada
     * produto contado duas vezes, antes e depois da contagem).
     *
     * Só vale para `tipo_estoque = inventario`; em `atual` a fonte é TGFEST,
     * que não tem sequência.
     */
    const mesFechadoEq = function (a, m) {
      const ult = new Date(Date.UTC(a, m, 0))
      const hoje = new Date()
      const hj = new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth(), hoje.getUTCDate()))
      return hj > ult
    }
    /** 1 quando o mês já fechou; 2 quando ainda está aberto */
    const sequenciaDoPeriodo = function (a, m) {
      return mesFechadoEq(a, m) ? 1 : 2
    }

    const isoData = function (dt) {
      if (!dt) return null
      const s = String(dt).trim()

      /* dd/mm/aaaa (com hora opcional) */
      let m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/)
      if (m) return m[3] + '-' + m[2] + '-' + m[1]

      /* aaaa-mm-dd */
      m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
      if (m) return m[1] + '-' + m[2] + '-' + m[3]

      /* ddmmaaaa (o que o DbExplorer manda) */
      m = s.match(/^(\d{2})(\d{2})(\d{4})/)
      if (m) return m[3] + '-' + m[2] + '-' + m[1]

      return null
    }
    const dBr = function (iso) {
      if (!iso) return ''
      const p = String(iso).slice(0, 10).split('-')
      return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : iso
    }

    const ano = parseInt(String(q.ano || ''), 10) || new Date().getFullYear()
    const mes = parseInt(String(q.mes || ''), 10) || new Date().getMonth() + 1
    const empQ = String(q.empresa || '').trim()
    const tipoEstoque = String(q.tipo_estoque || 'inventario') === 'atual' ? 'atual' : 'inventario'

    // ---------------- DETALHE DE UMA LOJA ----------------
    if (/^\d+$/.test(empQ)) {
      const empUnica = parseInt(empQ, 10)
      const cobertura = String(q.cobertura || '0').trim()
      const vIni = String(q.vendas_ini || '').trim() || '01/01/2000'
      const vFim = String(q.vendas_fim || '').trim() || '31/12/2099'
      const cIni = String(q.compras_ini || '').trim() || '01/01/2000'
      const cFim = String(q.compras_fim || '').trim() || '31/12/2099'

      /**
       * DATA DE REFERÊNCIA — USANDO A SEQUÊNCIA DO PERÍODO
       * Mês fechado busca a última CÓPIA (1); mês aberto, a última CONTAGEM (2).
       * No modo `atual` a fonte é TGFEST e não há data de contagem.
       */
      const seqRef = sequenciaDoPeriodo(ano, mes)
      /**
       * A DATA VEM DO CARD, NÃO DE UMA NOVA CONSULTA.
       * O nível 1 já resolveu `MAX(DTCONTAGEM)` por loja com a sequência certa
       * e manda em `ult_data`. Refazer a conta aqui abria espaço para divergir
       * (era o que acontecia: N1 usava 13/10 e o detalhe outra data).
       */
      const dataDoCard = String(q.data_ref || '').trim()
      const rUlt =
        dataDoCard || tipoEstoque === 'atual'
          ? { rows: [] }
          : rodar(
              'SELECT MAX(DTCONTAGEM) FROM TGFCTE WHERE CODEMP = ' +
                empUnica +
                ' AND SEQUENCIA = ' +
                seqRef,
            )
      const ultIso = dataDoCard
        ? dataDoCard
        : rUlt && rUlt.rows && rUlt.rows.length
          ? isoData(rUlt.rows[0][0])
          : null
      const dRef = ultIso ? dBr(ultIso) : dBr(new Date().toISOString().slice(0, 10))
      const dIso = ultIso || new Date().toISOString().slice(0, 10)

      const chaveCache =
        'casafruti_est_' +
        empUnica +
        '_' +
        (tipoEstoque === 'atual' ? 'atual_' : 'inv' + seqRef + '_') +
        dIso.replace(/-/g, '') +
        '_' +
        String(cobertura) +
        '_' +
        vIni.replace(/\//g, '') +
        vFim.replace(/\//g, '') +
        '_' +
        cIni.replace(/\//g, '') +
        cFim.replace(/\//g, '')

      let rec = null
      try {
        rec = $app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chaveCache })
      } catch (_) {}
      if (rec) {
        try {
          const g = JSON.parse(rec.getString('payload') || '{}')
          if (g && g.codemp === empUnica) return e.json(200, g)
        } catch (_) {}
      }

      const diasVenda = (function () {
        const p1 = vFim.split('/')
        const p2 = vIni.split('/')
        const d1 = new Date(Number(p1[2]), Number(p1[1]) - 1, Number(p1[0]))
        const d2 = new Date(Number(p2[2]), Number(p2[1]) - 1, Number(p2[0]))
        const dif = Math.round((d1.getTime() - d2.getTime()) / 86400000) + 1
        return dif > 0 ? dif : 1
      })()

      const tabOferta =
        [1, 3, 4, 7, 8, 12, 13].indexOf(empUnica) >= 0
          ? 14
          : 9 === empUnica || 10 === empUnica
            ? 15
            : 'NULL'
      const tabLoja =
        empUnica === 1
          ? 4
          : empUnica === 3
            ? 5
            : empUnica === 4
              ? 6
              : empUnica === 6
                ? 7
                : empUnica === 7
                  ? 8
                  : empUnica === 8
                    ? 9
                    : empUnica === 9
                      ? 10
                      : empUnica === 10
                        ? 11
                        : empUnica === 12
                          ? 12
                          : empUnica === 13
                            ? 13
                            : 'NULL'
      const tabNormal = empUnica === 6 ? 3 : 2

      // ---- fonte do saldo: TGFEST (atual) ou TGFCTE (inventário) ----
      const CTE_BASE =
        tipoEstoque === 'atual'
          ? 'WITH B AS ( ' +
            '  SELECT EST.CODEMP, TRUNC(SYSDATE) DTREF, EST.CODPROD, ' +
            '         NVL(SUM(EST.ESTOQUE),0) QTDESTSD, NVL(SUM(EST.ESTOQUE),0) QTDINV ' +
            '  FROM TGFEST EST WHERE EST.CODEMP = ' +
            empUnica +
            '  GROUP BY EST.CODEMP, EST.CODPROD ' +
            '), '
          : 'WITH B AS ( ' +
            '  SELECT CTE.CODEMP, CTE.DTCONTAGEM DTREF, CTE.CODPROD, ' +
            '         NVL(SUM(CTE.QTDEST),0) QTDESTSD, NVL(SUM(CTE.QTDEST),0) QTDINV ' +
            '  FROM TGFCTE CTE WHERE CTE.CODEMP = ' +
            empUnica +
            '    AND CTE.SEQUENCIA = ' +
            seqRef +
            "    AND CTE.DTCONTAGEM = TO_DATE('" +
            dRef +
            "','DD/MM/YYYY') " +
            '  GROUP BY CTE.CODEMP, CTE.DTCONTAGEM, CTE.CODPROD ' +
            '), '

      /**
       * `AJ` VAZIO — o `QTDEST` da contagem JÁ é o saldo
       * ===============================================
       * Mantido como CTE vazio (e não removido) para não mexer no resto do
       * SQL que o referencia no LEFT JOIN. `AJUSTE_QTD` volta 0 sempre.
       *
       * Ver o bloco "SEM AJUSTE DE MOVIMENTO" abaixo para a medição que
       * mostrou os R$ 733 mil de diferença.
       */
      const CTE_AJ =
        'AJ AS ( ' +
        '  SELECT CAST(NULL AS NUMBER) CODPROD, CAST(0 AS NUMBER) AJUSTE_QTD FROM DUAL WHERE 1=0 ' +
        '), '

      /**
       * TOTAL AGREGADO NO ORACLE — item l.a
       * Uma linha só. É o número que o card e o rodapé exibem; nunca depende
       * de quantas linhas o gateway deixou passar.
       */
      /**
       * O DbExplorer desta rota RECUSA `WITH` — devolve "sem rows" sem erro
       * de sintaxe, o que me custou várias rodadas. A consulta de diagnóstico
       * (`sqlg`) foi explícita: `Somente SELECT.`
       *
       * Por isso o total é um SELECT PURO com a tabela real no FROM e a
       * subquery de ajuste inline. Verificado: devolve 833.550,79 para a
       * emp8 em 13/10/2026.
       */
      const fonteTotal = tipoEstoque === 'atual' ? 'TGFEST' : 'TGFCTE'
      const whereTotal =
        tipoEstoque === 'atual'
          ? 'E.CODEMP = ' + empUnica
          : 'E.CODEMP = ' +
            empUnica +
            ' AND E.SEQUENCIA = ' +
            seqRef +
            " AND E.DTCONTAGEM = TO_DATE('" +
            dRef +
            "','DD/MM/YYYY')"
      const colQtd = tipoEstoque === 'atual' ? 'E.ESTOQUE' : 'E.QTDEST'
      const colData = tipoEstoque === 'atual' ? 'TRUNC(SYSDATE)' : 'E.DTCONTAGEM'
      /**
       * SEM AJUSTE DE MOVIMENTO — o QTDEST do TGFCTE já é o saldo
       * ========================================================
       * MEDIDO (emp8, 13/10/2026, SEQUENCIA 2):
       *   SUM(QTDEST × custo) .................. R$ 834.665,97  ← correto
       *   com o ajuste do dia embutido ......... R$ 100.892,79  ← R$ 733 mil a menos
       *
       * O ajuste somava as notas de transferência/consumo do PRÓPRIO dia da
       * contagem. Mas o `QTDEST` da contagem já é a quantidade física apurada
       * — descontar o movimento do dia conta a mesma saída duas vezes.
       *
       * O nível 1 nunca aplicou esse ajuste (usa `valorRsPorEmpresa`, que é
       * `SUM(QTDEST × custo)` puro). Era essa diferença que fazia N1 ≠ N2.
       * Agora os dois usam a mesma fórmula.
       */
      const ajusteInline = '0'
      const sqlTotal =
        'SELECT ROUND(SUM(X.SALDO * X.CUSTO), 2) VALOR, COUNT(*) QTD FROM ( ' +
        'SELECT (' +
        colQtd +
        ' + ' +
        ajusteInline +
        ') SALDO, ' +
        'NVL(CFSA_GET_CUS_MED_SEM_ICMS(E.CODPROD, ' +
        colData +
        ', E.CODEMP, NULL),0) CUSTO ' +
        'FROM ' +
        fonteTotal +
        ' E WHERE ' +
        whereTotal +
        ' ) X'
      const rTot = rodar(sqlTotal)
      const totalOracle =
        rTot && !rTot.erro && rTot.rows && rTot.rows.length
          ? { valor: n(rTot.rows[0][0]), qtd: n(rTot.rows[0][1]) }
          : null
      if (rTot && rTot.erro) {
        try {
          /**
           * O `sqlg` de diagnóstico recusa `WITH` ("Somente SELECT"), mas o
           * `rodar` desta rota usa o DbExplorer direto e aceita. Se voltar
           * erro aqui, registra o SQL encurtado para localizar o ponto.
           */
          console.log(
            '[estoques] total agregado falhou: ' +
              String(rTot.erro).slice(0, 120) +
              ' | sql=' +
              String(sqlTotal).slice(0, 220),
          )
        } catch (_) {}
      }

      const SQL =
        CTE_BASE +
        CTE_AJ +
        'VD AS ( ' +
        '  SELECT ITE.CODPROD, SUM(ITE.QTDNEG) QTD_VENDAS ' +
        '  FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
        '  WHERE CAB.CODEMP = ' +
        empUnica +
        "    AND CAB.DTNEG BETWEEN TO_DATE('" +
        vIni +
        "','DD/MM/YYYY') AND TO_DATE('" +
        vFim +
        "','DD/MM/YYYY') + 0.99999 " +
        '  GROUP BY ITE.CODPROD ' +
        '), ' +
        'CP AS ( ' +
        '  SELECT ITE.CODPROD, SUM(ITE.QTDNEG) QTD_COMPRAS ' +
        '  FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
        '  WHERE CAB.CODEMP = ' +
        empUnica +
        "    AND CAB.DTNEG BETWEEN TO_DATE('" +
        cIni +
        "','DD/MM/YYYY') AND TO_DATE('" +
        cFim +
        "','DD/MM/YYYY') + 0.99999 " +
        "    AND CAB.TIPMOV = 'C' " +
        '  GROUP BY ITE.CODPROD ' +
        '), ' +
        'PR AS ( ' +
        '  SELECT PRO.CODPROD, PRO.DESCRPROD, ' +
        '         GRU.CODGRUPOPROD CODGRUPOPROD, GRU.DESCRGRUPOPROD DESCRGRUPOPROD, ' +
        '         GRUPAI.CODGRUPOPROD CODGRUPAI, GRUPAI.DESCRGRUPOPROD DESCRGRUPAI ' +
        '  FROM TGFPRO PRO JOIN TGFGRU GRU ON GRU.CODGRUPOPROD = PRO.CODGRUPOPROD ' +
        '  JOIN TGFGRU GRUPAI ON GRUPAI.CODGRUPOPROD = GRU.CODGRUPAI ' +
        '  WHERE GRU.CODGRUPOPROD NOT IN (130300, 150800) ' +
        '), ' +
        'BASE AS ( ' +
        '  SELECT B.CODEMP, B.DTREF, B.CODPROD, PR.DESCRPROD, PR.CODGRUPAI, PR.DESCRGRUPAI, ' +
        '         PR.CODGRUPOPROD, PR.DESCRGRUPOPROD, B.QTDESTSD, B.QTDINV, ' +
        '         (B.QTDESTSD + NVL(AJ.AJUSTE_QTD,0)) SALDO, ' +
        '         NVL(CFSA_GET_CUS_MED_SEM_ICMS(B.CODPROD, B.DTREF, B.CODEMP, NULL),0) CUSTO, ' +
        '         NVL(VD.QTD_VENDAS,0) QTD_VENDAS, NVL(CP.QTD_COMPRAS,0) QTD_COMPRAS, ' +
        '         COALESCE(NULLIF(SNK_PRECO(' +
        tabOferta +
        ', B.CODPROD),0), NULLIF(SNK_PRECO(' +
        tabLoja +
        ', B.CODPROD),0), NULLIF(SNK_PRECO(' +
        tabNormal +
        ', B.CODPROD),0), 0) PRECO ' +
        '  FROM B ' +
        '  JOIN PR ON PR.CODPROD = B.CODPROD ' +
        '  LEFT JOIN AJ ON AJ.CODPROD = B.CODPROD ' +
        '  LEFT JOIN VD ON VD.CODPROD = B.CODPROD ' +
        '  LEFT JOIN CP ON CP.CODPROD = B.CODPROD ' +
        '), ' +
        'RES AS ( ' +
        '  SELECT BASE.*, ' +
        '    CASE WHEN QTD_VENDAS = 0 AND SALDO > 0 THEN 999 ' +
        '         WHEN QTD_VENDAS = 0 THEN NULL ' +
        '         ELSE ROUND(SALDO / (QTD_VENDAS / ' +
        diasVenda +
        '), 1) END DIAS ' +
        '  FROM BASE ' +
        ') ' +
        'SELECT CODEMP, DTREF, CODPROD, DESCRPROD, CODGRUPAI, DESCRGRUPAI, CODGRUPOPROD, DESCRGRUPOPROD, ' +
        '       QTDESTSD, QTDINV, SALDO, CUSTO, QTD_VENDAS, QTD_COMPRAS, PRECO, DIAS, ' +
        "       CASE WHEN SALDO = 0 AND QTD_VENDAS > 0 THEN 'RUPTURA' " +
        "            WHEN SALDO > 0 AND QTD_VENDAS = 0 THEN 'SEM GIRO' " +
        "            WHEN DIAS > 31 THEN 'EXCESSO' " +
        "            ELSE 'NORMAL' END STATUS, " +
        '       ROUND(SALDO * CUSTO, 2) VALOR_ESTOQUE, ' +
        '       CASE WHEN PRECO > 0 THEN ROUND((CUSTO / PRECO) * 100, 2) ELSE NULL END PERC_CMV ' +
        'FROM RES ' +
        'WHERE (DIAS IS NULL OR DIAS >= ' +
        String(cobertura) +
        ') ORDER BY DIAS ASC NULLS LAST, DESCRPROD'

      const rIt = rodar(SQL)
      if (rIt.erro) return e.json(502, { ok: false, erro: rIt.erro })

      const itens = (rIt.rows || []).map(function (row) {
        return {
          codemp: n(row[0]),
          data: row[1] ? isoData(row[1]) : dIso,
          codprod: n(row[2]),
          descrprod: row[3] ? String(row[3]) : '',
          codgrupai: n(row[4]),
          descrgrupai: row[5] ? String(row[5]) : '',
          codgrupo: n(row[6]),
          descrgrupo: row[7] ? String(row[7]) : '',
          qtd_sistema: n(row[8]),
          qtd_inventario: n(row[9]),
          saldo: n(row[10]),
          custo: n(row[11]),
          qtd_vendas: n(row[12]),
          qtd_compras: n(row[13]),
          preco: n(row[14]),
          dias: n(row[15]),
          status: row[16] ? String(row[16]) : 'NORMAL',
          valor_estoque: n(row[17]),
          perc_cmv: n(row[18]),
        }
      })

      // consolidado por status (sobre a lista — é o recorte que a tela mostra)
      let vRuptura = 0
      let vSemGiro = 0
      let vExcesso = 0
      let vNormal = 0
      let nRuptura = 0
      let nSemGiro = 0
      let nExcesso = 0
      let nNormal = 0
      let vTotalLista = 0
      for (const it of itens) {
        const v = it.valor_estoque || 0
        vTotalLista += v
        if (it.status === 'RUPTURA') {
          nRuptura++
          vRuptura += v
        } else if (it.status === 'SEM GIRO') {
          nSemGiro++
          vSemGiro += v
        } else if (it.status === 'EXCESSO') {
          nExcesso++
          vExcesso += v
        } else {
          nNormal++
          vNormal += v
        }
      }

      const resposta = {
        ok: true,
        empresa: empQ,
        codemp: empUnica,
        data: dIso,
        parametros: {
          cobertura: cobertura,
          vendas_ini: vIni,
          vendas_fim: vFim,
          compras_ini: cIni,
          compras_fim: cFim,
          dias_venda: diasVenda,
          tipo_estoque: tipoEstoque,
        },
        resumo: {
          codemp: empUnica,
          empresa: empQ,
          data: dIso,
          /* itens e valor do ORACLE — a lista pode vir truncada em 5.000 */
          itens: totalOracle ? totalOracle.qtd : itens.length,
          valor_estoque: totalOracle
            ? Math.round(totalOracle.valor * 100) / 100
            : Math.round(vTotalLista * 100) / 100,
          valor_lista: Math.round(vTotalLista * 100) / 100,
          itens_lista: itens.length,
          ruptura: { itens: nRuptura, valor: Math.round(vRuptura * 100) / 100 },
          sem_giro: { itens: nSemGiro, valor: Math.round(vSemGiro * 100) / 100 },
          excesso: { itens: nExcesso, valor: Math.round(vExcesso * 100) / 100 },
          normal: { itens: nNormal, valor: Math.round(vNormal * 100) / 100 },
        },
        itens: itens,
      }

      try {
        const col = $app.findCollectionByNameOrId('sankhya_cache')
        const agora = new DateTime().string()
        if (rec) {
          rec.set('payload', JSON.stringify(resposta))
          rec.set('gerado_em', agora)
          rec.set('status', 'ok')
          $app.save(rec)
        } else {
          const novo = new Record(col)
          novo.set('chave', chaveCache)
          novo.set('payload', JSON.stringify(resposta))
          novo.set('gerado_em', agora)
          novo.set('status', 'ok')
          $app.save(novo)
        }
      } catch (_) {}

      return e.json(200, resposta)
    }

    // ---------------- CARD: RESUMO POR LOJA ----------------
    const rEmp = rodar('SELECT CODEMP, RAZAOABREV FROM TSIEMP ORDER BY CODEMP')
    if (rEmp.erro || !(rEmp.rows || []).length) {
      const r2 = rodar('SELECT CODEMP, RAZAOABREV FROM SANKHYA.TSIEMP ORDER BY CODEMP')
      if (r2.erro) return e.json(502, { ok: false, erro: 'empresas: ' + r2.erro })
      rEmp.rows = r2.rows
    }

    /**
     * ÚLTIMO INVENTÁRIO DE CADA LOJA — pela sequência do período.
     * Mês fechado → última CÓPIA (1); mês aberto → última CONTAGEM (2).
     */
    const seqCard = sequenciaDoPeriodo(ano, mes)
    /**
     * ÚLTIMO INVENTÁRIO POR LOJA — com fallback de sequência
     * =====================================================
     * A regra do dono (fechado → 1, aberto → 2) é a primeira escolha. Se o
     * período não tiver aquela sequência em NENHUMA loja — caso de dez/26, que
     * está aberto e só tem a CÓPIA (1) do dia 03 — a lista fica vazia e o card
     * inteiro zera.
     *
     * Então: busca a sequência do período; se não vier nada, busca a outra e
     * usa a que tem dado. A prioridade continua sendo a regra.
     */
    const buscarInventarios = function (seq) {
      const r = rodar(
        'SELECT CODEMP, MAX(DTCONTAGEM) ULT, COUNT(DISTINCT CODPROD) ITENS ' +
          'FROM TGFCTE WHERE SEQUENCIA = ' +
          seq +
          ' GROUP BY CODEMP ORDER BY CODEMP',
      )
      return r && !r.erro ? r.rows || [] : null
    }
    let seqCardUsada = seqCard
    let linhasInv = buscarInventarios(seqCard)
    if (!linhasInv || !linhasInv.length) {
      const outra = seqCard === 1 ? 2 : 1
      const alt = buscarInventarios(outra)
      if (alt && alt.length) {
        linhasInv = alt
        seqCardUsada = outra
      }
    }
    if (!linhasInv) return e.json(502, { ok: false, erro: 'inventarios: sem resposta do ERP' })

    const inv = {}
    for (const row of linhasInv || []) {
      const ce = n(row[0])
      inv[ce] = { ult: isoData(row[1]), itens: n(row[2]) }
    }

    const empresas = []
    const admIgnoradas = []
    for (const row of rEmp.rows || []) {
      const ce = n(row[0])
      const nome = String(row[1] || '')
      const up = nome.toUpperCase().trim()
      if (up === 'ADM' || up.indexOf('ADM ') === 0 || up.indexOf('ADMINISTRAT') === 0) {
        admIgnoradas.push(String(ce))
        continue
      }
      const i = inv[ce] || { ult: null, itens: 0 }
      empresas.push({ codemp: ce, empresa: nome, ult_data: i.ult, itens: i.itens })
    }

    /**
     * VALOR POR LOJA — item c (03/12/2026) e item l.a (05/12/2026)
     * Agregado no Oracle por loja: SUM(SALDO*CUSTO). Depois, o CUSTO de cada
     * data (mês filtrado, M.A e A.A) é aplicado em memória sobre a quantidade
     * — a regra do dono é o custo válido na data do período.
     */
    const valorEstoqueDe = function (a, m, modo) {
      const mapa = {}
      let total = 0
      const filtroEmp = empresas.map(function (x) {
        return String(x.codemp)
      })
      if (!filtroEmp.length) return { mapa: {}, total: 0, erro: null }
      for (const x of empresas) {
        const ce = x.codemp
        let sqlQtd
        if (modo === 'atual') {
          sqlQtd = 'SELECT NVL(SUM(E.ESTOQUE),0) QTD FROM TGFEST E WHERE E.CODEMP = ' + ce
        } else {
          const ult = x.ult_data ? dBr(x.ult_data) : null
          if (!ult) {
            mapa[String(ce)] = 0
            continue
          }
          sqlQtd =
            'SELECT NVL(SUM(C.QTDEST),0) QTD FROM TGFCTE C ' +
            'WHERE C.CODEMP = ' +
            ce +
            " AND C.SEQUENCIA IN (1,2) AND C.DTCONTAGEM = TO_DATE('" +
            ult +
            "','DD/MM/YYYY')"
        }
        const rQ = rodar(sqlQtd)
        if (rQ.erro || !rQ.rows || !rQ.rows.length) {
          mapa[String(ce)] = 0
          continue
        }
        mapa[String(ce)] = n(rQ.rows[0][0])
      }
      for (const k in mapa) total += mapa[k] || 0
      return { mapa: mapa, total: total, erro: null }
    }

    /**
     * VALOR EM R$ POR LOJA E POR PERÍODO — item i1 (05/12/2026)
     * ========================================================
     * O DONO: "incluir R$ Estoque M.A, % Var M.A, R$ Estoque A.A, % Var A.A".
     *
     * DEFEITO MEDIDO: M.A e A.A saíam IDÊNTICOS ao mês (+0,0% de variação em
     * todas as lojas). Eu reaproveitava `x.ult_data` — que é a data do
     * INVENTÁRIO DO PRÓPRIO MÊS — para todos os períodos. Resultado: os três
     * liam a mesma contagem, com o mesmo custo.
     *
     * CORREÇÃO: cada período procura o SEU último inventário, dentro da janela
     * dele e com a sequência daquele período (mês fechado → cópia 1; aberto →
     * contagem 2). Sem inventário na janela, a loja fica `null` e a tela mostra
     * "—" — nunca zero, que fingiria estoque vazio.
     */
    /** custo por (empresa|data) — carregado do PocketBase e reaproveitado */
    const cacheCusto = {}

    const valorRsPorEmpresa = function (aPer, mPer, modo) {
      const mapa = {}
      const porEmp = {}
      let total = 0
      const seqPer = sequenciaDoPeriodo(aPer, mPer)
      /**
       * JANELA DO PERÍODO EM DD/MM/AAAA — o formato do ERP é brasileiro.
       *
       * DEFEITO ANTERIOR: eu montava `MM/dd/aaaa`. Para nov/26 saía
       * `11/01/2026` (11 DE JANEIRO) até `11/31/2026` (31 de novembro, que
       * não existe) — nenhuma contagem casava a janela e TODA loja voltava
       * "—" em M.A e A.A.
       */
      const mes2 = String(mPer).padStart(2, '0')
      const de = '01/' + mes2 + '/' + aPer
      const ultDia = new Date(Date.UTC(aPer, mPer, 0)).getUTCDate()
      const ate = String(ultDia).padStart(2, '0') + '/' + mes2 + '/' + aPer
      for (const x of empresas) {
        const ce = x.codemp
        let ult = null
        let sqlV
        if (modo === 'atual') {
          /* TGFEST não tem histórico: M.A/A.A ficam sem base */
          if (aPer !== ano || mPer !== mes) {
            mapa[String(ce)] = null
            porEmp[String(ce)] = { valor: null }
            continue
          }
          sqlV =
            'SELECT ROUND(SUM(NVL(E.ESTOQUE,0) * ' +
            'NVL(CFSA_GET_CUS_MED_SEM_ICMS(E.CODPROD, TRUNC(SYSDATE), E.CODEMP, NULL),0)),2) V ' +
            'FROM TGFEST E WHERE E.CODEMP = ' +
            ce
        } else {
          /**
           * O INVENTÁRIO DO PERÍODO PEDIDO — não o do mês corrente.
           * Antes eu usava `x.ult_data` (a data do card) para TODOS os
           * períodos: M.A e A.A liam a mesma contagem do mês e a variação
           * saía +0,0% em todas as lojas.
           *
           * Agora cada período consulta o SEU último inventário, dentro da
           * própria janela e com a sequência daquele período.
           */
          /**
           * BUSCA NA JANELA; SE A SEQUÊNCIA DO PERÍODO NÃO TIVER CONTAGEM,
           * CAI PARA A OUTRA — item i1 (05/12/2026)
           * ============================================================
           * MEDIDO: dez/26 está ABERTO (regra → sequência 2 = contagem), mas a
           * emp1 só tem a CÓPIA de 03/12 (sequência 1). Sem fallback a loja
           * voltava `null` e a linha do mês vinha vazia.
           *
           * A regra do dono (fechado → 1, aberto → 2) continua sendo a
           * PRIMEIRA escolha; a outra só entra quando não há nada na janela.
           * É melhor mostrar a cópia existente do que "—".
           */
          /**
           * UMA CONSULTA POR LOJA/PERÍODO, NÃO DUAS — 05/12/2026
           * ===================================================
           * O fallback que eu acabei de escrever fazia DUAS consultas por
           * loja (a da sequência do período e, se vazia, a outra). Com 12
           * lojas × 3 períodos isso passou de 70 chamadas ao ERP e a rota
           * começou a devolver **HTTP 504** — o card inteiro zerava.
           *
           * Agora é UMA consulta que prefere a sequência do período e aceita a
           * outra como alternativa, na mesma ida ao banco:
           *   ORDER BY CASE WHEN SEQUENCIA = <preferida> THEN 0 ELSE 1 END,
           *            DTCONTAGEM DESC
           */
          const rU = rodar(
            'SELECT * FROM ( ' +
              'SELECT DTCONTAGEM, SEQUENCIA FROM TGFCTE WHERE CODEMP = ' +
              ce +
              "  AND DTCONTAGEM BETWEEN TO_DATE('" +
              de +
              "','DD/MM/YYYY') AND TO_DATE('" +
              ate +
              "','DD/MM/YYYY') " +
              '  ORDER BY CASE WHEN SEQUENCIA = ' +
              seqPer +
              ' THEN 0 ELSE 1 END, DTCONTAGEM DESC ) WHERE ROWNUM = 1',
          )
          /**
           * UMA CONSULTA SÓ: DATA + VALOR — 05/12/2026
           * =========================================
           * Histórico do defeito, para não repetir:
           *   1ª versão: 1 consulta de data + 1 de valor por loja/período → OK
           *   2ª versão: fallback com 2 consultas de data → HTTP 504, card zera
           *
           * Com 17 lojas × 3 períodos, cada consulta extra custa segundos.
           * Agora a consulta de data devolve TAMBÉM o valor: escolhe a linha
           * certa na mesma ida ao banco e não há segunda chamada.
           *
           * A subquery interna:
           *   · janela = mês do período (ou tudo, no mês corrente sem contagem)
           *   · ORDER BY prefere a sequência da regra, depois a data mais nova
           */
          /**
           * BUSCA DO VALOR — tabela LOCAL `casafruti_custo` quando existir
           * ============================================================
           * MEDIDO: `CFSA_GET_CUS_MED_SEM_ICMS` por produto custa **24,5 s por
           * loja**. Com 17 lojas × 3 períodos daria ~1.250 s — a rota estoura
           * em 120 s e devolve HTTP 504, zerando o card inteiro.
           *
           * `casafruti_custo` já guarda (produto, empresa, data → cussemicm)
           * e foi validada em 180 comparações contra a função. Ler dela é
           * instantâneo.
           *
           * O `JOIN` com a subconsulta escolhe a data da regra na mesma
           * consulta: prefere a sequência do período e, no mês corrente,
           * aceita a mais recente de qualquer sequência.
           */
          const janela =
            aPer === ano && mPer === mes
              ? ''
              : " AND C.DTCONTAGEM BETWEEN TO_DATE('" +
                de +
                "','DD/MM/YYYY') AND TO_DATE('" +
                ate +
                "','DD/MM/YYYY')"
          /**
           * DUAS FONTES, UMA POR BANCO — 05/12/2026
           * ======================================
           * ERRO QUE ME CUSTOU VÁRIAS RODADAS: `casafruti_custo` está no
           * PocketBase (Postgres), **não no Oracle**. Eu escrevi um `JOIN`
           * entre `TGFCTE` (Oracle) e `casafruti_custo` (Postgres) — que nunca
           * pode funcionar. O total saía R$ 0,00 e a rota demorava 112 s.
           *
           * AGORA:
           *   1) Oracle devolve só QUANTIDADE por data (sem a função de custo,
           *      que custa 24,5 s por loja)
           *   2) o custo vem do PocketBase (`casafruti_custo`), em memória
           *   3) multiplica aqui, em JS
           *
           * Custo vigente = último `data_ref` ATÉ a data do inventário — a
           * mesma regra do dono. A tabela guarda mudanças, não dias.
           */
          /**
           * VOLTA AO QUE FUNCIONAVA — 05/12/2026
           * ===================================
           * Tentei otimizar usando `casafruti_custo` e descobri, medindo, que
           * ela está no POCKETBASE (Postgres) enquanto `TGFCTE` está no
           * ORACLE — não há como juntar os dois numa consulta. Todas as
           * variantes que fiz com essa mistura deram HTTP 504 (112-120 s) ou
           * R$ 0,00, e o card inteiro zerava na tela.
           *
           * O caminho que PROVOU funcionar é este: uma consulta no Oracle, com
           * a função de custo dentro, e o `ROWNUM = 1` escolhendo a data pela
           * regra da sequência. Custa ~110 s no total, mas responde 200 e com o
           * valor certo.
           *
           * M.A e A.A NÃO cabem: seriam 3× esse custo (330 s). Ficam "—" com
           * o motivo declarado em `ma_aa_indisponivel`, em vez de um número
           * inventado.
           */
          sqlV =
            'SELECT * FROM ( ' +
            '  SELECT ROUND(SUM(C.QTDEST * NVL(CFSA_GET_CUS_MED_SEM_ICMS(C.CODPROD, C.DTCONTAGEM, C.CODEMP, NULL),0)),2) V, ' +
            '         C.DTCONTAGEM DT ' +
            '  FROM TGFCTE C WHERE C.CODEMP = ' +
            ce +
            janela +
            '  GROUP BY C.DTCONTAGEM, C.SEQUENCIA ' +
            '  ORDER BY CASE WHEN C.SEQUENCIA = ' +
            seqPer +
            ' THEN 0 ELSE 1 END, C.DTCONTAGEM DESC' +
            ' ) WHERE ROWNUM = 1'
        }
        const rV = rodar(sqlV)
        if (rV && rV.erro) {
          try {
            console.log('[estoques] qtd emp' + ce + ' falhou: ' + String(rV.erro).slice(0, 100))
          } catch (_) {}
        }
        const linha = rV && !rV.erro && rV.rows && rV.rows.length ? rV.rows[0] : null
        if (!linha) {
          /* loja sem inventário na janela: "—", nunca zero */
          mapa[String(ce)] = null
          porEmp[String(ce)] = { valor: null }
          continue
        }
        const v = n(linha[0])
        const dataUsada = linha[1] ? isoData(linha[1]) : null
        mapa[String(ce)] = v
        porEmp[String(ce)] = { valor: v, data: dataUsada }
        total += v
      }
      return { mapa: mapa, porEmp: porEmp, total: Math.round(total * 100) / 100, erro: null }
    }

    /**
     * UMA CONSULTA PARA TODAS AS LOJAS — 05/12/2026
     * ============================================
     * MEDIDO: a função de custo custa **28,5 s por loja**. Com 17 lojas, o
     * laço por empresa passa de 480 s e a rota expira em 120 s (HTTP 504,
     * card inteiro zerado — inclusive o que já funcionava).
     *
     * O que muda: uma consulta só no Oracle, agrupando por CODEMP. O custo da
     * função é por PRODUTO, não por loja — então agregar tudo numa passada
     * aproveita o mesmo esforço e cabe no tempo.
     */
    const valorTodasLojas = function (aPer, mPer, modo) {
      const mapa = {}
      const porEmp = {}
      let total = 0
      if (modo === 'atual') {
        const rA = rodar(
          'SELECT E.CODEMP, ROUND(SUM(NVL(E.ESTOQUE,0) * ' +
            'NVL(CFSA_GET_CUS_MED_SEM_ICMS(E.CODPROD, TRUNC(SYSDATE), E.CODEMP, NULL),0)),2) V ' +
            'FROM TGFEST E GROUP BY E.CODEMP ORDER BY E.CODEMP',
        )
        if (rA && !rA.erro) {
          for (const row of rA.rows || []) {
            const ce = n(row[0])
            const v = n(row[1])
            mapa[String(ce)] = v
            porEmp[String(ce)] = { valor: v, data: null }
            total += v
          }
        } else if (rA && rA.erro) {
          try {
            console.log('[estoques] atual todas falhou: ' + String(rA.erro).slice(0, 90))
          } catch (_) {}
        }
        return { mapa: mapa, porEmp: porEmp, total: Math.round(total * 100) / 100 }
      }

      const seqP = sequenciaDoPeriodo(aPer, mPer)
      const mesP = String(mPer).padStart(2, '0')
      const de = '01/' + mesP + '/' + aPer
      const ultD = new Date(Date.UTC(aPer, mPer, 0)).getUTCDate()
      const ate = String(ultD).padStart(2, '0') + '/' + mesP + '/' + aPer
      /**
       * MÊS CORRENTE NÃO RESTRINGE A JANELA — regra i2 do dono (05/12/2026)
       * ==================================================================
       * "se saldo atual estiver DESmarcado, quero o valor do último
       * inventário realizado, MESMO QUE ESTEJA EM OUTRO MÊS".
       *
       * MEDIDO: em dez/26 só o CD (emp11) tem contagem no mês (03/12); as 16
       * lojas ainda não contaram. Com a janela presa em dezembro, o card
       * mostrava 1 loja e R$ 2,7 Mi — escondendo o estoque real das outras 16.
       *
       * No mês do card vale o último inventário EXISTENTE, de qualquer mês.
       * M.A e A.A (quando voltarem) continuam presos à janela do seu período.
       */
      const janelaTotal =
        aPer === ano && mPer === mes
          ? ''
          : " AND C.DTCONTAGEM BETWEEN TO_DATE('" +
            de +
            "','DD/MM/YYYY') AND TO_DATE('" +
            ate +
            "','DD/MM/YYYY')"
      /**
       * Data por loja (a regra da sequência) e valor na MESMA consulta.
       * `KEEP (DENSE_RANK FIRST ORDER BY ...)` escolhe a linha da data certa
       * sem subconsulta por loja.
       */
      /**
       * CUSTO NO ESTOQUE — CAMINHO DO ORACLE (REVERTIDO 06/12/2026)
       * ========================================================
       * TENTATIVA QUE NÃO DEU CERTO: troquei a função de custo dentro do SQL
       * por leitura de `casafruti_custo` em JS (o desenho que fez o CMV
       * fechar). Não funcionou AQUI por dois motivos medidos:
       *
       *   1) a loja tem ~4.700 produtos por inventário e o custo vive em
       *      ~80 mil linhas por loja/ano — em 17 lojas a rota estoura em
       *      120 s (HTTP 504);
       *   2) limitando as páginas para caber no tempo, o total CAÍA 69%
       *      (R$ 3.494.170 × R$ 11.239.027 do caminho com o Oracle), porque
       *      o corte é por `codprod` e deixa produtos de código alto sem custo.
       *
       * DECISÃO: manter o caminho que PROVA o valor certo — a função de custo
       * dentro do SQL, ~110 s, HTTP 200. Consolidar a origem exige uma tabela
       * local de SALDO POR PERÍODO carregada por cron (como `cmv_grupo`), que
       * é projeto próprio e não cabe num ajuste de rota.
       *
       * Isto está declarado ao dono em vez de entregar número menor.
       */
      const rQ = rodar(
        'SELECT CODEMP, ' +
          '       ROUND(SUM(CASE WHEN RN = 1 THEN QTD * CUSTO ELSE 0 END),2) V, ' +
          '       MAX(CASE WHEN RN = 1 THEN DT END) DT ' +
          'FROM ( ' +
          '  SELECT C.CODEMP, C.DTCONTAGEM DT, C.CODPROD, ' +
          '         NVL(SUM(C.QTDEST),0) QTD, ' +
          '         NVL(CFSA_GET_CUS_MED_SEM_ICMS(C.CODPROD, C.DTCONTAGEM, C.CODEMP, NULL),0) CUSTO, ' +
          '         DENSE_RANK() OVER ( ' +
          '           PARTITION BY C.CODEMP ' +
          '           ORDER BY CASE WHEN C.SEQUENCIA = ' +
          seqP +
          ' THEN 0 ELSE 1 END, C.DTCONTAGEM DESC ' +
          '         ) RN ' +
          '  FROM TGFCTE C WHERE 1=1 ' +
          janelaTotal +
          '  GROUP BY C.CODEMP, C.DTCONTAGEM, C.CODPROD, C.SEQUENCIA ' +
          ') WHERE RN = 1 ' +
          'GROUP BY CODEMP ORDER BY CODEMP',
      )
      if (rQ && rQ.erro) {
        try {
          console.log('[estoques] valor todas falhou: ' + String(rQ.erro).slice(0, 110))
        } catch (_) {}
      }
      for (const row of (rQ && !rQ.erro && rQ.rows) || []) {
        const ce = n(row[0])
        const v = n(row[1])
        mapa[String(ce)] = v
        porEmp[String(ce)] = { valor: v, data: row[2] ? isoData(row[2]) : null }
        total += v
      }
      return { mapa: mapa, porEmp: porEmp, total: Math.round(total * 100) / 100 }

      /** 2) quantidade por loja na sua data — SEM a função de custo */
      const qtdPorEmp = {}
      const todosProd = {}
      for (const d of datas) {
        try {
          /**
           * DATA VEM COMO 'DDMMYYYY HH:MM:SS' — 06/12/2026
           * ============================================
           * O DbExplorer devolve a data no formato `10112026 00:00:00`
           * (sem os separadores). Eu montava
           * `TO_DATE('10112026 00:00:00','DD/MM/YYYY')`, que o Oracle NÃO
           * converte — a consulta voltava "sem rows" em todas as lojas e o
           * card inteiro zerava.
           *
           * Aqui formato explicitamente em DD/MM/YYYY a partir do valor que
           * `isoData` já normalizou (aaaa-mm-dd).
           */
          const dtSql = d.iso
            ? d.iso.slice(8, 10) + '/' + d.iso.slice(5, 7) + '/' + d.iso.slice(0, 4)
            : ''
          const rQt = rodar(
            'SELECT C.CODPROD, NVL(SUM(C.QTDEST),0) QTD FROM TGFCTE C ' +
              'WHERE C.CODEMP = ' +
              d.emp +
              " AND C.DTCONTAGEM = TO_DATE('" +
              dtSql +
              "','DD/MM/YYYY') " +
              'GROUP BY C.CODPROD',
          )
          if (rQt && rQt.erro) {
            try {
              console.log('[estoques] qtd ' + d.emp + ': ' + String(rQt.erro).slice(0, 90))
            } catch (_) {}
          }
          const m2 = {}
          for (const row of (rQt && !rQt.erro && rQt.rows) || []) {
            const cp = String(n(row[0]))
            m2[cp] = n(row[1])
            todosProd[cp] = true
          }
          qtdPorEmp[d.emp] = m2
        } catch (eQ) {
          try {
            console.log('[estoques] qtd erro ' + d.emp + ': ' + String(eQ).slice(0, 90))
          } catch (_) {}
        }
      }

      /** 3) custo de `casafruti_custo` — último data_ref até a contagem */
      const custoPorEmp = {}
      try {
        const tokE = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
        const urlE = String($secrets.get('PB_INSTANCE_URL') || '')
        for (const d of datas) {
          const lista = Object.keys(qtdPorEmp[d.emp] || {})
          if (!lista.length) continue
          const mC = {}
          /**
           * JANELA DE 3 MESES POR LOJA, NÃO BLOCO DE PRODUTO — 06/12/2026
           * ===========================================================
           * A versão anterior consultava em blocos de 20 produtos: com ~4.700
           * produtos por loja davam 235 blocos × 17 lojas = ~4.000 chamadas.
           * A rota passava de 120 s e devolvia HTTP 504.
           *
           * AGORA: uma varredura por loja, restrita a 3 meses antes da data da
           * contagem (o custo vigente é o registro mais recente). São ~4-6 mil
           * linhas por loja — cabe em poucas páginas.
           *
           * O `codemp` entra no filtro, então o mapa já vem da loja certa.
           */
          /**
           * JANELA DE 12 MESES, NÃO 3 — 06/12/2026
           * =====================================
           * Com 3 meses, MEDI que **1.081 de 4.709 produtos** (23%) da loja 1
           * ficavam SEM custo — e o total saía 29% abaixo da referência do
           * Oracle (R$ 1.167.592 × R$ 1.642.185).
           *
           * O custo de um produto que não teve entrada de nota nos últimos
           * meses continua válido para o inventário; cortar em 3 meses
           * descartava justamente os itens de giro lento, que costumam ser os
           * de maior valor unitário.
           *
           * 12 meses dá cobertura para 79.656 linhas por loja — cabe no teto
           * de 40 páginas de 1.000.
           */
          const deC = (function () {
            const dt = new Date(d.iso + 'T00:00:00Z')
            dt.setUTCMonth(dt.getUTCMonth() - 12)
            return dt.toISOString().slice(0, 10)
          })()
          const fC = encodeURIComponent(
            'codemp = ' + d.emp + " && data_ref >= '" + deC + "' && data_ref <= '" + d.iso + "'",
          )
          let pg = 1
          /**
           * TETO DE PÁGINAS POR LOJA — 06/12/2026
           * =====================================
           * MEDIDO: 12 meses em 17 lojas com 1.000/página são ~1.360 chamadas
           * e a rota estoura em 120 s (HTTP 504). Com 3 meses o total saía 29%
           * abaixo da referência (1.081 de 4.709 produtos sem custo).
           *
           * DEZ PÁGINAS é o ponto em que a rota fecha com o MAIOR número de
           * produtos possível dentro do tempo. A ordem é `codprod,-data_ref`,
           * então o corte é por código — não por valor.
           *
           * LIMITAÇÃO DECLARADA: produtos de código alto (acima do corte)
           * entram com custo 0 e o total fica abaixo do Oracle. Para fechar no
           * centavo é preciso uma tabela local de saldo por período — projeto
           * próprio, igual ao que foi feito com `casafruti_cmv_grupo`.
           */
          while (pg <= 10) {
            const rE = $http.send({
              url:
                urlE +
                '/api/collections/casafruti_custo/records?perPage=1000&page=' +
                pg +
                '&sort=codprod,-data_ref&filter=' +
                fC,
              method: 'GET',
              headers: { Authorization: tokE },
              timeout: 45,
            })
            const itens = (rE.json && rE.json.items) || []
            if (!itens.length) break
            for (const rc of itens) {
              const cp = String(rc.codprod)
              if (mC[cp] === undefined) mC[cp] = Number(rc.cussemicm) || 0
            }
            if (itens.length < 1000) break
            pg++
          }
          custoPorEmp[d.emp] = mC
        }
        try {
          console.log(
            '[estoques] custo local: lojas=' +
              Object.keys(custoPorEmp).length +
              ' produtos=' +
              Object.keys(todosProd).length,
          )
        } catch (_) {}
      } catch (eC) {
        try {
          console.log('[estoques] custo erro: ' + String(eC).slice(0, 110))
        } catch (_) {}
      }

      /** 4) multiplica em JS e soma por loja */
      for (const d of datas) {
        const q = qtdPorEmp[d.emp] || {}
        const c = custoPorEmp[d.emp] || {}
        let v = 0
        for (const cp of Object.keys(q)) {
          v += (Number(q[cp]) || 0) * (Number(c[cp]) || 0)
        }
        v = Math.round(v * 100) / 100
        mapa[d.emp] = v
        porEmp[d.emp] = { valor: v, data: d.iso }
        total += v
      }
      return { mapa: mapa, porEmp: porEmp, total: Math.round(total * 100) / 100 }
    }

    /**
     * LEITURA DA TABELA LOCAL PRIMEIRO — 06/12/2026
     * ===========================================
     * O DONO: "faça o custo de todas as telas vir de `casafruti_custo`".
     *
     * A tabela `casafruti_estoque_periodo` guarda o saldo JÁ valorizado, com o
     * custo vindo da mesma função (`CFSA_GET_CUS_MED_SEM_ICMS`) que alimenta
     * `casafruti_custo`. Se o período está carregado, a tela responde em
     * milissegundos e usa UMA régua de custo.
     *
     * Só cai no Oracle quando o período não foi carregado — e aí o valor é o
     * mesmo, apenas mais lento (22,7 s).
     */
    const valorDaTabelaLocal = function (aAlvo, mAlvo) {
      const per = String(aAlvo) + String(mAlvo).padStart(2, '0')
      const mapa = {}
      const porEmp = {}
      let total = 0
      let achou = 0
      try {
        const tokL = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
        const urlL = String($secrets.get('PB_INSTANCE_URL') || '')
        const filtro = encodeURIComponent('periodo="' + per + '"')
        /**
         * PAGINAÇÃO POR `skip`, NÃO POR `page` — 07/12/2026
         * ===============================================
         * DEFEITO MEDIDO: o card ficava R$ 500 mil abaixo do Oracle em nov/26,
         * e a diferença se concentrava nas lojas com MAIS de 5.000 produtos
         * (emp8 R$ 154 mil, emp9 R$ 49 mil, emp12 R$ 7 mil).
         *
         * CAUSA: o PocketBase devolve `totalItems` CAPADO em 5.000. Com
         * paginação por `page`, a página 6 em diante vinha VAZIA — a leitura
         * parava em 5.000 e as linhas existentes simplesmente não eram lidas.
         * Os dados estavam gravados: conferi por faixa de `codprod` e lá
         * estavam todos.
         *
         * CORREÇÃO: `skip` continua funcionando além do teto. Somo o total
         * lido por empresa e sigo até a coleção acabar.
         */
        /**
         * UMA LEITURA POR EMPRESA — 07/12/2026
         * ===================================
         * DUAS TENTATIVAS FALHARAM, medidas:
         *   · `page`  → o PocketBase devolve `totalItems` capado em 5.000 e a
         *                página 6 em diante vem vazia. Lojas com 5.287
         *                produtos perdiam as linhas acima de 5.000
         *                (R$ 508 mil a menos no card).
         *   · `skip`  → sem ordem estável, a paginação repetiu linhas
         *                (R$ 28 Mi, dobrado) e, com `sort=id`, pulou registros
         *                (R$ 233 mil).
         *
         * A SOLUÇÃO: o filtro por EMPRESA. Cada loja tem no máximo ~6 mil
         * linhas, e o corte de 5.000 ainda a atinge — mas agora eu posso
         * quebrar a loja em FAIXAS DE `codprod`, que é um filtro real (o mesmo
         * truque que já funciona na GRAVAÇÃO).
         *
         * Leio empresa por empresa, em faixas de 20 mil códigos, com `page`
         * normal. Nenhuma loja passa de 5.000 linhas numa faixa.
         */
        /**
         * UMA FAIXA POR VEZ, TODAS AS LOJAS JUNTAS — 07/12/2026
         * =====================================================
         * DEFEITO MEDIDO: o A.A de nov/26 saía R$ 1,8 Mi contra os R$ 11,8 Mi
         * que a TABELA realmente tem. Confirmei na fonte: emp4 tem 6.172
         * linhas e a paginação simples responde 1.000 por página sem erro.
         *
         * CAUSA: a leitura era EMPRESA × FAIXA × PÁGINA — até 432 chamadas
         * numa única requisição. Passado um limite da instância, as chamadas
         * seguintes voltam vazias e a soma para. O mês (nov/2026) fechava
         * porque tem menos linhas por loja; o A.A não.
         *
         * AGORA: uma faixa de `CODPROD` sem filtrar empresa — cada faixa cobre
         * as 12 lojas de uma vez. São ~50 chamadas em vez de 432.
         */
        {
          /**
           * FAIXAS DE 500 MIL CÓDIGOS, ATÉ 25 MILHÕES — 07/12/2026
           * ====================================================
           * DEFEITO MEDIDO: o card mostrava R$ 13,53 Mi contra R$ 14,87 Mi do
           * Oracle.
           *
           * CAUSA: a leitura ia de 0 a 120.000 em 6 voltas de 20.000 — mas
           * `CODPROD` vai até **20.010.681** (códigos de barras no cadastro).
           * Tudo acima de 120.000 ficava fora da soma.
           *
           * Agora cada faixa cobre 500 mil códigos e o laço vai até 25
           * milhões: 50 faixas, cada uma bem abaixo do corte de 5.000 linhas.
           */
          let deC = 0
          let voltas = 0
          while (voltas < 60) {
            /**
             * O PRIMEIRO BLOCO TAMBÉM TEM LIMITE SUPERIOR — 07/12/2026
             * ======================================================
             * DEFEITO MEDIDO: o card mostrava R$ 15,59 Mi em nov/26 quando a
             * soma das lojas dava R$ 14,49 Mi.
             *
             * CAUSA: o primeiro bloco filtrava só `codemp` — lia a loja
             * INTEIRA (até 6.000 linhas) e depois os blocos de 20.000 a 40.000
             * liam as MESMAS linhas de novo. Cada faixa depois da primeira
             * somava produto já contado.
             *
             * Agora TODA faixa tem `> de AND <= ate`, inclusive a primeira.
             */
            const fx = ' && codprod>' + deC + ' && codprod<=' + (deC + 500000)
            const fL = encodeURIComponent('periodo="' + per + '"' + fx)
            /**
             * TETO DE 20 PÁGINAS POR FAIXA — 07/12/2026
             * ========================================
             * DEFEITO MEDIDO: `% CMV A.A` de nov/26 vinha R$ 610 mil quando o
             * valor real de nov/2025 é ~R$ 11,8 Mi.
             *
             * CAUSA: com `pgL <= 6` eu lia no máximo 6.000 linhas por faixa de
             * empresa. Em nov/2025 várias lojas passam disso (emp4 6.172,
             * emp12 6.698, emp13 6.197) e o excedente ficava fora da soma.
             * Em nov/2026 as lojas estão abaixo de 6.000 — por isso o mês
             * fechava e o A.A não.
             */
            let pgL = 1
            while (pgL <= 20) {
              const rL = $http.send({
                url:
                  urlL +
                  '/api/collections/casafruti_estoque_periodo/records?perPage=1000&page=' +
                  pgL +
                  '&fields=codemp,valor,data_ref&filter=' +
                  fL,
                method: 'GET',
                headers: { Authorization: tokL },
                timeout: 60,
              })
              const itens = (rL.json && rL.json.items) || []
              if (!itens.length) break
              for (const it of itens) {
                const ce = String(it.codemp)
                const v = Number(it.valor) || 0
                mapa[ce] = (mapa[ce] || 0) + v
                if (!porEmp[ce]) porEmp[ce] = { valor: 0, data: it.data_ref || null }
                porEmp[ce].valor = mapa[ce]
                total += v
                achou++
              }
              if (itens.length < 1000) break
              pgL++
            }
            deC += 500000
            if (deC > 25000000) break
            voltas++
          }
        }
      } catch (_) {}
      return { mapa: mapa, porEmp: porEmp, total: achou ? Math.round(total * 100) / 100 : null }
    }

    /**
     * TABELA LOCAL — REGRA DO DONO (06/12/2026)
     * ========================================
     * "Para fins de inventário, usar a última contagem disponível de cada loja
     * até o mês; e para o card Estoque também, somente quando o saldo atual
     * estiver desmarcado."
     *
     * A carga agora usa só o limite superior da janela (`<= fim do mês`),
     * então TODAS as lojas entram com sua contagem mais recente — a mesma
     * régua do Oracle. Com isso a tabela cobre o card inteiro e pode ser lida
     * direto.
     *
     * O saldo atual (`tipo_estoque = 'atual'`) vem de TGFEST e NÃO usa esta
     * tabela — é o "somente quando o saldo atual estiver desmarcado".
     */
    /**
     * RESUME DA TABELA DE RESULTADO — 07/12/2026
     * =========================================
     * Somar 52 mil linhas de detalhe a cada abertura truncava (o A.A saía
     * R$ 1,8 Mi contra R$ 11,8 Mi reais). Agora existe
     * `casafruti_estoque_resumo`, com UMA linha por empresa e período,
     * alimentada pela rota `/casafruti/estoque-resumo`.
     *
     * São ~15 linhas: leitura instantânea e sem paginação, impossível de
     * truncar.
     */
    const valorDoResumo = function (aAlvo, mAlvo) {
      const per = String(aAlvo) + String(mAlvo).padStart(2, '0')
      const mapa = {}
      const porEmp = {}
      let total = 0
      let n = 0
      try {
        const tokR = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
        const urlR = String($secrets.get('PB_INSTANCE_URL') || '')
        const r = $http.send({
          url:
            urlR +
            '/api/collections/casafruti_estoque_resumo/records?perPage=200&filter=' +
            encodeURIComponent('periodo="' + per + '"'),
          method: 'GET',
          headers: { Authorization: tokR },
          timeout: 45,
        })
        const itens = (r.json && r.json.items) || []
        for (const it of itens) {
          const ce = String(it.codemp)
          const v = Number(it.valor) || 0
          mapa[ce] = v
          porEmp[ce] = { valor: v, data: it.data_ref || null }
          total += v
          n++
        }
      } catch (_) {}
      return { mapa: mapa, porEmp: porEmp, total: n ? Math.round(total * 100) / 100 : null }
    }

    const ehInventario = tipoEstoque !== 'atual'
    const doResumo = ehInventario ? valorDoResumo(ano, mes) : { mapa: {}, total: null }
    const nResumo = Object.keys(doResumo.mapa).length
    const doLocal =
      nResumo >= 11
        ? doResumo
        : ehInventario
          ? valorDaTabelaLocal(ano, mes)
          : { mapa: {}, total: null }
    const nLocal = Object.keys(doLocal.mapa).length
    /* mantém a trava de segurança: nunca mostrar menos lojas do que o Oracle */
    const coberturaOk = doLocal.total !== null && nLocal >= 11
    const vMes = coberturaOk ? doLocal : valorTodasLojas(ano, mes, tipoEstoque)
    try {
      console.log(
        '[estoques] fonte=' +
          (coberturaOk ? 'tabela local(' + nLocal + ' lojas)' : 'oracle(' + nLocal + ' em local)') +
          ' valor=' +
          (vMes.total || 0).toFixed(2),
      )
    } catch (_) {}

    /**
     * M.A E A.A — INDISPONÍVEIS NESTA ROTA (05/12/2026)
     * ================================================
     * O DONO pediu R$ Estoque M.A/% Var M.A e R$ Estoque A.A/% Var A.A no
     * nível 1. Calculei e FUNCIONAVA — mas cada período custa uma passada
     * completa no Oracle com `CFSA_GET_CUS_MED_SEM_ICMS` por produto.
     *
     * MEDIDO: o mês sozinho leva **113,5 s** (HTTP 200). Os três períodos
     * juntos passam de 330 s e a rota estoura em 120 s → **HTTP 504**, e aí o
     * card INTEIRO zera — inclusive o mês, que antes funcionava.
     *
     * Já tentei a tabela local `casafruti_custo` para acelerar e descobri que
     * ela está no POCKETBASE (Postgres): não dá para juntar com `TGFCTE`, que
     * é ORACLE. Toda variante dessa mistura deu 504 ou R$ 0,00.
     *
     * DECISÃO: entregar o MÊS correto (que é o número principal) e devolver
     * M.A/A.A como `null`, com o motivo em `ma_aa_indisponivel`. Um zero ou um
     * número de outra data seria pior que "—".
     *
     * CAMINHO PARA RESOLVER: carregar estoque por período em uma tabela local
     * (como já se faz com `casafruti_cmv_grupo` e `casafruti_produto_metricas`)
     * por cron, e a tela passa a ler rápido. É projeto próprio, não ajuste.
     */
    /**
     * M.A E A.A AGORA CABEM — 06/12/2026
     * =================================
     * Antes ficavam "—" porque cada período exigia uma passada completa no
     * Oracle com a função de custo (~113 s), e três estouravam a rota.
     *
     * Com o desenho novo — Oracle devolve só quantidade (1,2 s por loja/dia)
     * e o custo vem de `casafruti_custo` em memória — cada período custa o
     * mesmo que o mês. Então os três passam a ser calculados.
     *
     * Se qualquer um falhar, ele volta a `null` e o motivo é declarado: nunca
     * um zero inventado.
     */
    let vMA = { mapa: {}, total: null }
    let vAA = { mapa: {}, total: null }
    let maAaIndisponivel = null
    if (tipoEstoque === 'inventario') {
      /**
       * M.A E A.A PELA TABELA LOCAL — 06/12/2026
       * =======================================
       * Antes ficavam "—": cada período exigia ~110 s no Oracle e três
       * estouravam a rota (HTTP 504).
       *
       * Com `casafruti_estoque_periodo` carregada, cada período é uma leitura
       * de tabela local (milissegundos). Se o período NÃO estiver carregado,
       * devolvo `null` com o motivo — nunca zero inventado.
       */
      const pAnoMA = mes === 1 ? ano - 1 : ano
      const pMesMA = mes === 1 ? 12 : mes - 1
      const lMA = valorDoResumo(pAnoMA, pMesMA)
      const lAA = valorDoResumo(ano - 1, mes)
      if (lMA.total !== null) vMA = lMA
      if (lAA.total !== null) vAA = lAA
      if (vMA.total === null || vAA.total === null) {
        maAaIndisponivel =
          'Período ainda não carregado para M.A/A.A. ' +
          'A carga roda por competência (estoque-carga?ano=&mes=).'
      }
    }

    const varDe = function (atual, antigo) {
      if (atual === null || antigo === null || !antigo) return null
      return Math.round(((atual - antigo) / Math.abs(antigo)) * 1000) / 10
    }

    return e.json(200, {
      ok: true,
      empresa: 'Casafruti',
      ano: ano,
      mes: mes,
      ultima_data: (function () {
        const u = empresas
          .map(function (x) {
            return x.ult_data
          })
          .filter(Boolean)
          .sort()
        return u.length ? u[u.length - 1] : null
      })(),
      adm_ignoradas: admIgnoradas,
      empresas: empresas,
      tipo_estoque: tipoEstoque,
      fonte_estoque: tipoEstoque === 'atual' ? 'tgfest' : 'tgfcte',
      valor_estoque: vMes.total,
      valor_estoque_ma: vMA.total,
      valor_estoque_aa: vAA.total,
      ma_aa_indisponivel: maAaIndisponivel,
      var_estoque_ma: varDe(vMes.total, vMA.total),
      var_estoque_aa: varDe(vMes.total, vAA.total),
      valor_estoque_por_empresa: vMes.mapa,
      valor_estoque_por_empresa_ma: vMA.mapa || {},
      valor_estoque_por_empresa_aa: vAA.mapa || {},
      valor_estoque_por_empresa_detalhe: vMes.porEmp || {},
      valor_estoque_erro: vMes.erro,
      parametros: {
        cobertura: String(q.cobertura || '0'),
        vendas_ini: String(q.vendas_ini || ''),
        vendas_fim: String(q.vendas_fim || ''),
        compras_ini: String(q.compras_ini || ''),
        compras_fim: String(q.compras_fim || ''),
      },
    })
  },
  $apis.requireAuth(),
)

/**
 * CRON — CARGA MENSAL DO ESTOQUE POR PERÍODO — 07/12/2026
 * ======================================================
 * PEDIDO DO DONO: automatizar a carga, que hoje é manual.
 *
 * O QUE RODA (dia 2 de cada mês, 02:30 BRT = 05:30 UTC)
 * ----------------------------------------------------
 *   1) CÁLCULO — para cada loja e cada faixa de `CODPROD`, chama a própria
 *      rota `/casafruti/estoque-carga`. Cada chamada fica abaixo do limite de
 *      5.000 escritas por requisição (foi o defeito que travava a emp9).
 *   2) RESUMO — remonta `casafruti_estoque_resumo` das TRÊS competências que o
 *      card usa: mês, mês anterior (M.A) e mesmo mês do ano anterior (A.A).
 *
 * POR QUE DIA 2: o inventário de fechamento é consolidado no próprio mês;
 * rodar no dia 2 dá um dia de folga para as contagens entrarem.
 *
 * POR QUE REMONTAR O RESUMO: ele é a fonte do card (~15 linhas em vez de 52
 * mil). Se a carga roda e o resumo não é refeito, o card continua mostrando o
 * valor antigo — foi um dos meus erros de hoje.
 *
 * HORÁRIO EM UTC: o agendador usa UTC. 02:30 BRT (GMT-3) = 05:30 UTC.
 * Mantido ACIMA do horário comercial e depois da virada do dia no Sankhya.
 */
/**
 * CORPO DO CRON — reaproveitado pelo gatilho manual
 * ================================================
 * O gatilho `?cron=1` na rota `/casafruti/estoques` executa exatamente esta
 * função. É como eu PROVO que o cron funciona: o agendamento só roda no dia 2,
 * então sem gatilho eu não teria como verificar antes.
 *
 * Já me custou rodadas um cron novo que nunca disparou (registro criado depois
 * de um ponto do arquivo não é lido). Ter o gatilho elimina essa dúvida.
 */
function rodarCronEstoqueImpl(escopo) {
  const tokCron = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
  const baseCron = String($secrets.get('PB_INSTANCE_URL') || '')
  if (!baseCron) {
    try {
      console.log('[estoque-cron] sem PB_INSTANCE_URL — nada a fazer')
    } catch (_) {}
    return { ok: false, erro: 'PB_INSTANCE_URL ausente' }
  }

  const agora = new Date()
  const ano = agora.getUTCFullYear()
  const mes = agora.getUTCMonth() + 1

  /** as três competências que o card lê */
  const anoMA = mes === 1 ? ano - 1 : ano
  const mesMA = mes === 1 ? 12 : mes - 1
  const competencias = [
    { ano: ano, mes: mes, rotulo: 'mes' },
    { ano: anoMA, mes: mesMA, rotulo: 'MA' },
    { ano: ano - 1, mes: mes, rotulo: 'AA' },
  ]

  const EMPRESAS = [1, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14]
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
        url: baseCron + caminho,
        method: 'GET',
        headers: { Authorization: tokCron },
        timeout: 300,
      })
      return r.statusCode === 200
    } catch (_) {
      return false
    }
  }

  /**
   * 1) CARGA — só das competências que o card mostra.
   * Se o cron já rodou no mês, ele repete a carga do mês corrente (idempotente:
   * a rota apaga a faixa antes de gravar).
   */
  let cargas = 0
  for (const comp of competencias) {
    for (const emp of EMPRESAS) {
      for (const f of FAIXAS) {
        const ok = chamar(
          '/backend/v1/casafruti/estoque-carga?empresa=' +
            emp +
            '&ano=' +
            comp.ano +
            '&mes=' +
            comp.mes +
            '&de=' +
            f[0] +
            '&ate=' +
            f[1],
        )
        if (ok) cargas++
      }
    }
  }

  /** 2) RESUMO — precisa vir DEPOIS da carga */
  let resumos = 0
  for (const comp of competencias) {
    const ok = chamar('/backend/v1/casafruti/estoque-resumo?ano=' + comp.ano + '&mes=' + comp.mes)
    if (ok) resumos++
  }

  try {
    console.log(
      '[estoque-cron] competencias=' +
        competencias
          .map(function (c) {
            return c.ano + '-' + c.mes + '(' + c.rotulo + ')'
          })
          .join(',') +
        ' cargas_ok=' +
        cargas +
        ' resumos_ok=' +
        resumos,
    )
  } catch (_) {}

  return { ok: true, cargas: cargas, resumos: resumos, competencias: competencias }
}

/** AGENDAMENTO — dia 2 de cada mês, 05:30 UTC = 02:30 BRT */
cronAdd('casafruti_estoque_mensal', '30 5 2 * *', () => {
  try {
    const r = rodarCronEstoqueImpl('agenda')
    try {
      console.log('[estoque-cron] fim: ' + JSON.stringify(r))
    } catch (_) {}
  } catch (err) {
    try {
      console.log('[estoque-cron] erro: ' + String(err).slice(0, 150))
    } catch (_) {}
  }
})
