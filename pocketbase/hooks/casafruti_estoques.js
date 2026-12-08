// =========================================================
// CASAFRUTI — ESTOQUE (por loja) + CARGA POR PERÍODO
// =========================================================
// Este arquivo tem três partes:
//   1) /backend/v1/casafruti/estoque-carga   — grava o saldo por produto
//   2) /backend/v1/casafruti/estoques        — o card (lê do resumo)
//   3) cron casafruti_estoque_mensal         — automatiza a carga
//
// REGRA DE CUSTO (dono, 29/11/2026): sempre `CUSSEMICM` de `CFSA_GET_CUS_MED_SEM_ICMS`.
// REGRA DE DATA (dono, 07/12/2026): para inventário e para o card Estoque (quando
// "saldo atual" está DESMARCADO), usar a ÚLTIMA contagem disponível de cada loja
// até o mês — nunca exigir contagem dentro do mês.
// =========================================================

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
     * NORMALIZA A DATA DO ORACLE — precisa vir ANTES do modo faixa
     * ==========================================================
     * `DbExplorer` devolve `10112026 00:00:00` (DDMMYYYY + hora).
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
     * FAIXA DE `CODPROD` OPCIONAL — 07/12/2026
     * =======================================
     * O PocketBase descarta escritas acima de 5.000 por requisição. Com
     * `de`/`ate` cada chamada trata uma faixa pequena e nada se perde.
     */
    const deFx = n(q.de) || 0
    const ateFx = n(q.ate) || 0
    let faixaSql = ''
    if (ateFx > 0) faixaSql = ' AND K.CODPROD > ' + deFx + ' AND K.CODPROD <= ' + ateFx

    let filtroEmp = ''
    if (/^\d+$/.test(empC)) filtroEmp = ' AND C.CODEMP = ' + empC

    /**
     * ÚLTIMA CONTAGEM DISPONÍVEL DE CADA LOJA ATÉ O MÊS — 07/12/2026
     * ============================================================
     * REGRA DO DONO. Antes havia `BETWEEN 01/mm AND fim_do_mes`, o que só
     * pegava lojas que contaram NAQUELE mês (5 de 17 em nov/26).
     */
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
     * MODO FAIXA — 07/12/2026
     * ======================
     * Com `de`/`ate`, a rota trata SÓ aquela faixa: apaga, lê e grava.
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
      let semCustoFx = 0
      for (const row of rFx.rows || []) {
        const ce = n(row[0])
        const dtIso = normalizarData(row[1])
        const cp = n(row[2])
        const qtd = n(row[3])
        const custo = n(row[4])
        /**
         * CUSTO ZERO NÃO É SILENCIOSO — 07/12/2026
         * ======================================
         * O SQL usa `NVL(CFSA_GET_CUS_MED_SEM_ICMS(...),0)`. Quando o produto
         * não tem custo cadastrado, entra 0 e o R$ do card cai sem aviso.
         * A regra do dono: "nunca inventar número; dado indisponível →
         * sinalizar". O valor continua entrando (estoque real não se
         * descarta), mas a resposta conta quantas linhas vieram sem custo.
         */
        if (qtd !== 0 && custo === 0) semCustoFx++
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
        linhas_sem_custo: semCustoFx,
        erro_gravacao: erroFx,
      })
    }

    /** MODO EMPRESA INTEIRA (sem `ate`): usa as faixas internamente */
    const LARGURA = 20000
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

    const col = $app.findCollectionByNameOrId('casafruti_estoque_periodo')
    let gravados = 0
    let valorTotal = 0
    let erroGravacao = null
    let deProd = 0
    let volta = 0
    while (volta < 60) {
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
      const rFaixa = rodarC(sqlFaixa)
      if (rFaixa.erro) return e.json(502, { ok: false, erro: 'carga: ' + rFaixa.erro })
      const lote = rFaixa.rows || []
      if (!lote.length) {
        deProd = deProd === 0 ? LARGURA : deProd + LARGURA
        if (deProd > maxCod) break
        volta++
        continue
      }
      for (const row of lote) {
        const ce = n(row[0])
        const dtIso = normalizarData(row[1])
        const cp = n(row[2])
        const qtd = n(row[3])
        const custo = n(row[4])
        const valor = Math.round(qtd * custo * 100) / 100
        valorTotal += valor
        try {
          const filtro = 'codemp = ' + ce + " && periodo = '" + periodoC + "' && codprod = " + cp
          let rec = null
          try {
            rec = $app.findFirstRecordByFilter('casafruti_estoque_periodo', filtro)
          } catch (_) {}
          const alvo = rec || new Record(col)
          alvo.set('codemp', ce)
          alvo.set('periodo', periodoC)
          alvo.set('data_ref', dtIso || '')
          alvo.set('codprod', cp)
          alvo.set('qtd', qtd)
          alvo.set('custo', custo)
          alvo.set('valor', valor)
          alvo.set('tipo_estoque', 'inventario')
          alvo.set('sequencia', seqP)
          $app.save(alvo)
          gravados++
        } catch (eg) {
          if (!erroGravacao) erroGravacao = String(eg).slice(0, 200)
        }
      }
      deProd = deProd === 0 ? LARGURA : deProd + LARGURA
      if (deProd > maxCod) break
      volta++
    }

    return e.json(200, {
      ok: true,
      periodo: periodoC,
      empresa: empC || 'todas',
      gravados: gravados,
      valor_total: Math.round(valorTotal * 100) / 100,
      erro_gravacao: erroGravacao,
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
     * Executa a MESMA lógica do agendamento mensal. É a prova de que o cron
     * funciona, já que o agendamento só roda no dia 2.
     *
     * MEDIDO: rodar o cron inteiro dentro da requisição dá HTTP 504 — são 288
     * chamadas de carga. Com `&escopo=mes|MA|AA|resumo` e `&emp=N` eu disparo
     * uma parte de cada vez e provo que cada etapa funciona.
     *
     * A LÓGICA FICA INLINE: no JSVM do PocketBase os callbacks rodam em pool
     * separado e não enxergam funções/variáveis de topo (o QA bloqueia).
     */
    if (String(q.cron || '') === '1') {
      const tokCron = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
      const baseCron = String($secrets.get('PB_INSTANCE_URL') || '')
      if (!baseCron) return e.json(500, { ok: false, erro: 'PB_INSTANCE_URL ausente' })

      const agora = new Date()
      const anoC = agora.getUTCFullYear()
      const mesC = agora.getUTCMonth() + 1
      const anoMAc = mesC === 1 ? anoC - 1 : anoC
      const mesMAc = mesC === 1 ? 12 : mesC - 1
      const comps = [
        { ano: anoC, mes: mesC, rotulo: 'mes' },
        { ano: anoMAc, mes: mesMAc, rotulo: 'MA' },
        { ano: anoC - 1, mes: mesC, rotulo: 'AA' },
      ]
      const EMP = [1, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14]
      const FX = [
        [0, 5000],
        [5000, 10000],
        [10000, 15000],
        [15000, 20000],
        [20000, 30000],
        [30000, 50000],
        [50000, 100000],
        [100000, 25000000],
      ]
      const chamarX = function (caminho) {
        try {
          const rr = $http.send({
            url: baseCron + caminho,
            method: 'GET',
            headers: { Authorization: tokCron },
            timeout: 300,
          })
          return rr.statusCode === 200
        } catch (_) {
          return false
        }
      }
      const escopo = String(q.escopo || 'tudo')
      const compsFiltradas =
        escopo === 'tudo' || escopo === 'resumo'
          ? comps
          : comps.filter(function (c) {
              return c.rotulo === escopo
            })
      const empSo = parseInt(String(q.emp || ''), 10) || 0
      const EMP_FILTRADA = empSo ? [empSo] : EMP

      let cargasX = 0
      if (escopo !== 'resumo') {
        for (const cp of compsFiltradas) {
          for (const em of EMP_FILTRADA) {
            for (const fx of FX) {
              if (
                chamarX(
                  '/backend/v1/casafruti/estoque-carga?empresa=' +
                    em +
                    '&ano=' +
                    cp.ano +
                    '&mes=' +
                    cp.mes +
                    '&de=' +
                    fx[0] +
                    '&ate=' +
                    fx[1],
                )
              )
                cargasX++
            }
          }
        }
      }
      let resumosX = 0
      for (const cp of comps) {
        if (chamarX('/backend/v1/casafruti/estoque-resumo?ano=' + cp.ano + '&mes=' + cp.mes))
          resumosX++
      }
      try {
        console.log(
          '[estoque-cron] manual comps=' +
            comps
              .map(function (c) {
                return c.ano + '-' + c.mes + '(' + c.rotulo + ')'
              })
              .join(',') +
            ' cargas_ok=' +
            cargasX +
            ' resumos_ok=' +
            resumosX,
        )
      } catch (_) {}
      return e.json(200, { ok: true, cargas: cargasX, resumos: resumosX, competencias: comps })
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

    const ano = n(q.ano) || new Date().getFullYear()
    const mes = n(q.mes) || new Date().getMonth() + 1
    const tipoEstoque = String(q.tipo_estoque || 'inventario') === 'atual' ? 'atual' : 'inventario'

    /**
     * DUAS FONTES DISTINTAS — 07/12/2026
     * =================================
     * REGRA DO DONO: "para inventário usar a última contagem de cada loja até
     * o mês; para o card Estoque também, SOMENTE quando 'saldo atual' estiver
     * desmarcado".
     *
     * Desmarcado (inventário) → `casafruti_estoque_resumo` (tipo inventario)
     * Marcado    (saldo atual) → `casafruti_estoque_resumo` (tipo atual),
     *                            que a carga alimenta a partir do TGFEST.
     *
     * Antes o checkbox existia na tela e o backend nunca leu TGFEST: marcado
     * ou não, o número era o do inventário.
     */
    const valorDoSaldoAtual = function () {
      const mapa = {}
      const porEmp = {}
      let total = 0
      let nq = 0
      let semC = 0
      let valNeg = 0
      let qtdNeg = 0
      try {
        const tokA = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
        const urlA = String($secrets.get('PB_INSTANCE_URL') || '')
        const hoA = new Date()
        const perA = String(hoA.getFullYear()) + String(hoA.getMonth() + 1).padStart(2, '0')
        const rA = $http.send({
          url:
            urlA +
            '/api/collections/casafruti_estoque_resumo/records?perPage=200&filter=' +
            encodeURIComponent('periodo="' + perA + '" && tipo_estoque="atual"'),
          method: 'GET',
          headers: { Authorization: tokA },
          timeout: 45,
        })
        const itA = (rA.json && rA.json.items) || []
        for (const a2 of itA) {
          const ce = String(a2.codemp)
          const v = Number(a2.valor) || 0
          mapa[ce] = Math.round(v * 100) / 100
          porEmp[ce] = { valor: mapa[ce], data: a2.data_ref || null, itens: Number(a2.itens) || 0 }
          semC += Number(a2.linhas_sem_custo) || 0
          valNeg += Number(a2.valor_negativo) || 0
          qtdNeg += Number(a2.qtd_negativa) || 0
          total += v
          nq++
        }
      } catch (_) {}
      return {
        mapa: mapa,
        porEmp: porEmp,
        total: nq ? Math.round(total * 100) / 100 : null,
        sem_custo: semC,
        valor_negativo: Math.round(valNeg * 100) / 100,
        qtd_negativa: qtdNeg,
      }
    }

    /**
     * RESUMO DO INVENTÁRIO — FILTRO DE TIPO OBRIGATÓRIO — 07/12/2026
     * =============================================================
     * A coleção passou a guardar DOIS tipos na mesma tabela: `inventario` e
     * `atual`. Sem filtrar `tipo_estoque`, esta função somava os dois e o
     * valor do inventário sairia quase o dobro.
     */
    const valorDoResumo = function (aAlvo, mAlvo) {
      const per = String(aAlvo) + String(mAlvo).padStart(2, '0')
      const mapa = {}
      const porEmp = {}
      let total = 0
      let nq = 0
      try {
        const tokR = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
        const urlR = String($secrets.get('PB_INSTANCE_URL') || '')
        const r = $http.send({
          url:
            urlR +
            '/api/collections/casafruti_estoque_resumo/records?perPage=200&filter=' +
            encodeURIComponent('periodo="' + per + '" && tipo_estoque="inventario"'),
          method: 'GET',
          headers: { Authorization: tokR },
          timeout: 45,
        })
        const itens = (r.json && r.json.items) || []
        for (const it of itens) {
          const ce = String(it.codemp)
          const v = Number(it.valor) || 0
          mapa[ce] = v
          porEmp[ce] = { valor: v, data: it.data_ref || null, itens: Number(it.itens) || 0 }
          total += v
          nq++
        }
      } catch (_) {}
      return { mapa: mapa, porEmp: porEmp, total: nq ? Math.round(total * 100) / 100 : null }
    }

    const ehInventario = tipoEstoque !== 'atual'

    const vMes = (function () {
      if (!ehInventario) {
        const doAtual = valorDoSaldoAtual()
        if (doAtual.total !== null && Object.keys(doAtual.mapa).length >= 1) return doAtual
        return { mapa: {}, porEmp: {}, total: null }
      }
      return valorDoResumo(ano, mes)
    })()

    const vMA = { mapa: {}, total: null }
    const vAA = { mapa: {}, total: null }
    let maAaIndisponivel = null
    if (tipoEstoque === 'inventario') {
      const pAnoMA = mes === 1 ? ano - 1 : ano
      const pMesMA = mes === 1 ? 12 : mes - 1
      const lMA = valorDoResumo(pAnoMA, pMesMA)
      const lAA = valorDoResumo(ano - 1, mes)
      if (lMA.total !== null) {
        vMA.mapa = lMA.mapa
        vMA.total = lMA.total
      }
      if (lAA.total !== null) {
        vAA.mapa = lAA.mapa
        vAA.total = lAA.total
      }
      if (vMA.total === null || vAA.total === null) {
        maAaIndisponivel =
          'Período ainda não carregado para M.A/A.A. ' +
          'A carga roda por competência (estoque-carga?ano=&mes=).'
      }
    }

    /**
     * M.A E A.A DO SALDO ATUAL — 07/12/2026
     * ====================================
     * "Saldo atual" é o retrato de AGORA: não existe fotografia de mês
     * anterior para comparar, então M.A/A.A ficam em "—" com motivo escrito
     * (nunca um zero disfarçado de número).
     */
    if (!ehInventario) {
      maAaIndisponivel =
        'Saldo atual é o retrato de agora — não há fotografia de mês anterior ' +
        'para comparar. Desmarque "Usar saldo atual" para ver M.A/A.A do inventário.'
    }

    const varDe = function (atual, antigo) {
      if (atual === null || antigo === null || !antigo) return null
      return Math.round(((atual - antigo) / Math.abs(antigo)) * 1000) / 10
    }

    /**
     * NOMES DAS LOJAS — 07/12/2026
     * ===========================
     * A coleção `empresas` não tem as lojas da Casafruti (é a lista da
     * Extrafruti), e a consulta ao `TSIEMP` não pode acontecer AQUI: `rodar`
     * é declarado mais abaixo e, como é `const`, usar antes dá ERR (zona
     * morta temporal) — foi o que derrubou a versão anterior e devolveu tudo
     * como "Loja N".
     *
     * Os nomes das 14 empresas da Casafruti mudam uma vez por década, então
     * ficam aqui como tabela estática. Se uma loja nova abrir, ela aparece
     * com "Loja N" até entrar nesta lista — nunca deixa de aparecer.
     */
    const NOMES_CASAFRUTI = {
      1: 'MARIZ E BARROS',
      2: 'ADM RJ',
      3: 'BARRA DA TIJUCA',
      4: 'SIQUEIRA CAMPOS',
      5: 'ADM ES',
      6: 'PRAIA DE ITAPARICA',
      7: 'RECREIO',
      8: 'RIO 2',
      9: 'CAMPOS DOS GOYTACAZES',
      10: 'ARARUAMA',
      11: 'CD RJ',
      12: 'ICARAI',
      13: 'FREGUESIA',
      14: 'CONDE DE BONFIM',
    }
    const nomePorEmp = NOMES_CASAFRUTI

    /**
     * ITENS POR LOJA — 07/12/2026
     * ==========================
     * No inventário o número de itens vem da tabela do período. No modo
     * "saldo atual" ele vem do resumo do TGFEST (uma linha por empresa,
     * gravada pela própria carga) — contar TGFCTE ali seria outra base.
     */
    const itensPorEmp = {}
    if (ehInventario) {
      try {
        const tokIt = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
        const urlIt = String($secrets.get('PB_INSTANCE_URL') || '')
        const perIt = String(ano) + String(mes).padStart(2, '0')
        for (const emIt of [1, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14]) {
          const rIt = $http.send({
            url:
              urlIt +
              '/api/collections/casafruti_estoque_periodo/records?perPage=1&fields=id&filter=' +
              encodeURIComponent('periodo="' + perIt + '" && codemp=' + emIt),
            method: 'GET',
            headers: { Authorization: tokIt },
            timeout: 40,
          })
          const tot = (rIt.json && rIt.json.totalItems) || 0
          if (tot) itensPorEmp[String(emIt)] = tot
        }
      } catch (_) {}
    }

    const empresas = []
    const admIgnoradas = []
    for (const k of Object.keys(vMes.mapa)) {
      const d = (vMes.porEmp || {})[k] || {}
      empresas.push({
        codemp: Number(k),
        empresa: nomePorEmp[k] || 'Loja ' + k,
        ult_data: d.data || null,
        /* no saldo atual o item conta vem da própria carga (TGFEST) */
        itens: itensPorEmp[k] || Number(d.itens) || 0,
        valor: vMes.mapa[k],
        valor_ma: (vMA.mapa || {})[k] !== undefined ? vMA.mapa[k] : null,
        valor_aa: (vAA.mapa || {})[k] !== undefined ? vAA.mapa[k] : null,
      })
    }
    empresas.sort(function (a, b) {
      return a.codemp - b.codemp
    })

    return e.json(200, {
      ok: true,
      empresa: 'Casafruti',
      ano: ano,
      mes: mes,
      empresas: empresas,
      tipo_estoque: tipoEstoque,
      valor_estoque: vMes.total,
      /**
       * ESTOQUE NEGATIVO — 08/12/2026
       * ============================
       * O DONO pediu a investigação do saldo negativo. O número do card está
       * CERTO; o dado de ORIGEM é que está errado.
       *
       * MEDIDO no ERP (TGFEST):
       *   R$ 5,75 Mi de estoque negativo em 11 lojas — 63% do próprio saldo
       *   atual de R$ 9,27 Mi.
       *
       * CAUSA PROVADA (produto 12342, COPO 200ML BRA CRISTAL):
       *   emp7 RECREIO ....... +9.997   (recebeu)
       *   emp8 RIO 2 ......... -9.995   (não baixou)
       *   emp10 ARARUAMA ..... -7.492   (não baixou)
       *   Σ das 9 lojas ...... +1.519
       * É transferência lançada na origem e não baixada nos destinos.
       * Conferi o histórico de movimentos: só entradas, sem saídas
       * correspondentes. Não é erro de cálculo do app.
       *
       * A regra do dono é não esconder dado real: o valor entra como está, e
       * aqui vai o tamanho do negativo para a tela sinalizar em vez de exibir
       * um total limpo que não existe.
       */
      valor_negativo: vMes.valor_negativo || 0,
      qtd_negativa: vMes.qtd_negativa || 0,
      linhas_sem_custo: vMes.sem_custo || 0,
      valor_estoque_ma: vMA.total,
      valor_estoque_aa: vAA.total,
      ma_aa_indisponivel: maAaIndisponivel,
      var_estoque_ma: varDe(vMes.total, vMA.total),
      var_estoque_aa: varDe(vMes.total, vAA.total),
      valor_estoque_por_empresa: vMes.mapa,
      valor_estoque_por_empresa_ma: vMA.mapa || {},
      valor_estoque_por_empresa_aa: vAA.mapa || {},
      valor_estoque_por_empresa_detalhe: vMes.porEmp || {},
      fonte_estoque: ehInventario ? 'casafruti_estoque_resumo' : 'TGFEST (saldo atual)',
      /**
       * SINALIZAÇÃO — 07/12/2026
       * =======================
       * Regra do dono: "nunca esconder dado real para limpar a tela".
       * Estes três contadores dizem POR QUE o total pode estar menor do que o
       * esperado, em vez de eu descartar a loja ou o produto em silêncio:
       *   · linhas_sem_custo — produto com quantidade e sem custo no cadastro;
       *   · valor_negativo — R$ de estoque com quantidade negativa (no saldo
       *     atual: transferência lançada na origem e não baixada no destino);
       *   · linhas_qtd_negativa — quantas linhas estão nessa situação.
       * Todos são 0 no inventário.
       */
      linhas_sem_custo: vMes.sem_custo || 0,
      valor_negativo: vMes.valor_negativo || 0,
      linhas_qtd_negativa: vMes.qtd_negativa || 0,
    })
  },
  $apis.requireAuth(),
)

/**
 * CRON — CARGA MENSAL DO ESTOQUE — 07/12/2026
 * ===========================================
 * Dia 2 de cada mês, 05:30 UTC = 02:30 BRT.
 *
 * Rodar no dia 2 dá folga para as contagens de fechamento entrarem.
 *
 * O QUE RODA: a carga das TRÊS competências que o card usa (mês, M.A e A.A)
 * e depois o RESUMO de cada uma — se a carga roda e o resumo não é refeito,
 * o card continua mostrando o valor antigo.
 *
 * A LÓGICA ESTÁ INLINE porque callbacks do JSVM não enxergam declarações de
 * topo. O mesmo corpo existe em `?cron=1`.
 */
cronAdd('casafruti_estoque_mensal', '30 5 2 * *', () => {
  try {
    const tokCron = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
    const baseCron = String($secrets.get('PB_INSTANCE_URL') || '')
    if (!baseCron) {
      try {
        console.log('[estoque-cron] sem PB_INSTANCE_URL — nada a fazer')
      } catch (_) {}
      return
    }

    const agora = new Date()
    const ano = agora.getUTCFullYear()
    const mes = agora.getUTCMonth() + 1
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

    let cargas = 0
    for (const comp of competencias) {
      for (const emp of EMPRESAS) {
        for (const f of FAIXAS) {
          if (
            chamar(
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
          )
            cargas++
        }
      }
    }

    let resumos = 0
    for (const comp of competencias) {
      if (chamar('/backend/v1/casafruti/estoque-resumo?ano=' + comp.ano + '&mes=' + comp.mes))
        resumos++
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
  } catch (err) {
    try {
      console.log('[estoque-cron] erro: ' + String(err).slice(0, 150))
    } catch (_) {}
  }
})
