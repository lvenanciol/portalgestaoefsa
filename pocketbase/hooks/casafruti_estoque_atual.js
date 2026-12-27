/// <reference path="../pb_data/types.d.ts" />
/**
 * CARGA DO SALDO ATUAL (TGFEST) — 07/12/2026
 * ==========================================
 * GET /backend/v1/casafruti/estoque-atual-carga?empresa=4[&de=0&ate=20000]
 *
 * Lê `TGFEST` do Sankhya (quantidade em estoque agora) e cruza com o custo
 * de `casafruti_custo` (o mais recente por produto × empresa), gravando em
 * `casafruti_estoque_atual`.
 *
 * REGRA DO DONO: custo SEMPRE de `casafruti_custo` (origem
 * `CFSA_GET_CUS_MED_SEM_ICMS`). O saldo atual usa o custo MAIS RECENTE, porque
 * é o retrato de agora — não de um mês fechado.
 *
 * FAIXAS DE `CODPROD` — 07/12/2026
 * ===============================
 * MEDIDO: a empresa 12 tem 5.556 produtos no TGFEST e a tabela ficou com
 * exatamente 5.000 — a rota respondeu `gravados: 5000` SEM ERRO. É o mesmo
 * corte de 5.000 escritas por requisição que já truncou a carga do inventário.
 *
 * Com `de`/`ate` cada chamada trata uma faixa pequena: apaga a faixa, lê a
 * faixa, grava a faixa. Nenhuma chamada passa do limite e nada se perde.
 * Sem `de`/`ate` a rota continua funcionando para empresas pequenas, mas
 * avisa na resposta quando bateu no teto.
 */
routerAdd(
  'GET',
  '/backend/v1/casafruti/estoque-atual-carga',
  (e) => {
    /**
     * PERMISSÃO — antes de qualquer consulta ao ERP ou gravação.
     * Superusuário passa. Usuário comum passa só se o grupo for o permitido
     * ('shq5ts4dhscdvhx') ou se o grupo se chamar 'Admin' em grupos_permissao.
     * Sem permissão: ForbiddenError e a carga não roda.
     */
    let ehPermitido = e.hasSuperuserAuth()
    if (!ehPermitido && e.auth) {
      try {
        const gid = e.auth.getString('grupo_id')
        if (gid === 'shq5ts4dhscdvhx') {
          ehPermitido = true
        } else if (gid) {
          const g = $app.findRecordById('grupos_permissao', gid)
          ehPermitido = String(g.getString('nome')).trim() === 'Admin'
        }
      } catch (_) {}
    }
    if (!ehPermitido) throw new ForbiddenError('Seu grupo nao tem acesso a este modulo do portal.')

    const q = e.requestInfo().query || {}
    const empC = String(q.empresa || '').trim()
    if (!/^\d+$/.test(empC)) {
      return e.json(400, { ok: false, erro: 'Informe a empresa.' })
    }
    const deFx = Number(q.de) || 0
    const ateFx = Number(q.ate) || 0
    const modoFaixa = ateFx > 0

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
    if (!edgeUrl || !edgeSecret) {
      return e.json(502, { ok: false, erro: 'Proxy não configurado.' })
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
        return { erro: String(err).slice(0, 120) }
      }
    }

    /**
     * TGFEST: quantidade em estoque por produto.
     * COLUNA CERTA: `ESTOQUE` — consultei `USER_TAB_COLUMNS`: as colunas de
     * quantidade são `ESTOQUE`, `RESERVADO`, `ESTMIN`, `ESTMAX`,
     * `QTDPEDPENDEST` e `WMSBLOQUEADO`. **`ESTATUAL` não existe** — foi o que
     * fez a primeira tentativa devolver "sem rows".
     * Como há `CODLOCAL`, somo por produto em todos os locais da empresa.
     */
    const faixaEst = modoFaixa ? ' AND E.CODPROD > ' + deFx + ' AND E.CODPROD <= ' + ateFx : ''
    const sqlEst =
      'SELECT E.CODEMP, E.CODPROD, NVL(SUM(E.ESTOQUE),0) QTD ' +
      'FROM TGFEST E WHERE E.CODEMP = ' +
      empC +
      faixaEst +
      ' GROUP BY E.CODEMP, E.CODPROD'

    const rEst = rodar(sqlEst)
    if (rEst.erro) return e.json(502, { ok: false, erro: 'TGFEST: ' + rEst.erro })
    const linhas = rEst.rows || []

    /** quantos produtos existem no ERP nesta empresa/faixa (para provar o corte) */
    let totalErp = null
    try {
      const rCnt = rodar(
        'SELECT COUNT(DISTINCT E.CODPROD) FROM TGFEST E WHERE E.CODEMP = ' + empC + faixaEst,
      )
      if (!rCnt.erro && rCnt.rows && rCnt.rows[0]) totalErp = Number(rCnt.rows[0][0]) || 0
    } catch (_) {}

    /** custo mais recente por produto, da tabela local */
    const custoRec = {}
    try {
      const tokC = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
      const urlC = String($secrets.get('PB_INSTANCE_URL') || '')
      let pgC = 1
      while (pgC <= 60) {
        const rC = $http.send({
          url:
            urlC +
            '/api/collections/casafruti_custo/records?perPage=1000&page=' +
            pgC +
            '&sort=-data_ref&fields=codprod,cussemicm&filter=' +
            encodeURIComponent('codemp = ' + empC),
          method: 'GET',
          headers: { Authorization: tokC },
          timeout: 60,
        })
        const itC = (rC.json && rC.json.items) || []
        if (!itC.length) break
        for (const c2 of itC) {
          const k = String(c2.codprod)
          if (custoRec[k] === undefined) custoRec[k] = Number(c2.cussemicm) || 0
        }
        if (itC.length < 1000) break
        pgC++
      }
    } catch (_) {}

    /** apaga a fotografia anterior desta empresa (ou só da faixa) */
    let apagados = 0
    try {
      const filtroDel =
        'codemp = ' + empC + (modoFaixa ? ' && codprod > ' + deFx + ' && codprod <= ' + ateFx : '')
      for (let v = 0; v < 40; v++) {
        let lote = []
        try {
          lote = $app.findRecordsByFilter('casafruti_estoque_atual', filtroDel, '', 500, 0)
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

    const col = $app.findCollectionByNameOrId('casafruti_estoque_atual')
    const hoje = new Date().toISOString().slice(0, 10)
    let gravados = 0
    let valorTotal = 0
    let semCusto = 0
    let qtdNegativa = 0
    let valorNegativo = 0
    let erroGrav = null
    for (const row of linhas) {
      const ce = Number(row[0]) || 0
      const cp = Number(row[1]) || 0
      const qtd = Number(row[2]) || 0
      if (!ce || !cp) continue
      const custo = custoRec[String(cp)]
      /**
       * PRODUTO SEM CUSTO NÃO SOME EM SILÊNCIO
       * A regra do dono: "nunca inventar número". A quantidade é real e
       * entra; o que falta é o custo no cadastro — e isso é contado e
       * devolvido para a tela sinalizar, nunca escondido.
       */
      if ((custo === undefined || custo === 0) && qtd !== 0) semCusto++
      const cFinal = custo === undefined ? 0 : custo
      const valor = Math.round(qtd * cFinal * 100) / 100
      valorTotal += valor
      /**
       * SALDO NEGATIVO É DADO, NÃO ERRO DE CÁLCULO — 07/12/2026
       * Conferido no ERP: produto 12342 (COPO 200ML) tem −9.995 na empresa 8
       * e +9.997 na empresa 7 — transferência lançada na origem e não baixada
       * no destino. O número é verdadeiro e precisa aparecer; o que não pode
       * é contaminar o total sem aviso. Por isso conto as linhas e o valor.
       */
      if (qtd < 0) qtdNegativa++
      if (valor < 0) valorNegativo += valor
      try {
        const rec = new Record(col)
        rec.set('codemp', ce)
        rec.set('codprod', cp)
        rec.set('qtd', qtd)
        rec.set('custo', cFinal)
        rec.set('valor', valor)
        rec.set('data_ref', hoje)
        $app.save(rec)
        gravados++
      } catch (eg) {
        if (!erroGrav) erroGrav = String(eg).slice(0, 160)
      }
    }

    /**
     * RESUMO POR EMPRESA — 07/12/2026
     * ==============================
     * O card lia as ~50 mil linhas desta coleção a cada abertura (12 páginas
     * de 1.000 por empresa, 40 s de timeout, 502 intermitente) e, pior,
     * descartava a loja cujo total dava negativo. Agora a carga soma por
     * empresa e grava UMA linha em `casafruti_estoque_resumo`, exatamente
     * como o inventário já faz — o card passa a ler 12 linhas.
     *
     * O total é o da EMPRESA INTEIRA (somando as faixas já carregadas), então
     * rodar as faixas em qualquer ordem converge para o mesmo número.
     */
    const resumoAtual = (function () {
      const tokR = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
      const urlR = String($secrets.get('PB_INSTANCE_URL') || '')
      let soma = 0
      let itens = 0
      let semC = 0
      let valNeg = 0
      let qtdNeg = 0
      let pg = 1
      try {
        while (pg <= 12) {
          const r2 = $http.send({
            url:
              urlR +
              '/api/collections/casafruti_estoque_atual/records?perPage=1000&page=' +
              pg +
              '&fields=qtd,custo,valor&filter=' +
              encodeURIComponent('codemp=' + empC),
            method: 'GET',
            headers: { Authorization: tokR },
            timeout: 60,
          })
          const it2 = (r2.json && r2.json.items) || []
          if (!it2.length) break
          for (const x2 of it2) {
            const v2 = Number(x2.valor) || 0
            const q2 = Number(x2.qtd) || 0
            const c2 = Number(x2.custo) || 0
            soma += v2
            itens++
            if (c2 === 0 && q2 !== 0) semC++
            if (v2 < 0) valNeg += v2
            if (q2 < 0) qtdNeg++
          }
          if (it2.length < 1000) break
          pg++
        }
      } catch (_) {}
      return {
        valor: Math.round(soma * 100) / 100,
        itens: itens,
        sem_custo: semC,
        valor_negativo: Math.round(valNeg * 100) / 100,
        qtd_negativa: qtdNeg,
      }
    })()

    try {
      const agora = new Date()
      const perA = String(agora.getFullYear()) + String(agora.getMonth() + 1).padStart(2, '0')
      const colR = $app.findCollectionByNameOrId('casafruti_estoque_resumo')
      let recR = null
      try {
        recR = $app.findFirstRecordByFilter(
          'casafruti_estoque_resumo',
          'codemp = {:e} && periodo = {:p} && tipo_estoque = "atual"',
          { e: Number(empC), p: perA },
        )
      } catch (_) {}
      if (!recR) recR = new Record(colR)
      recR.set('codemp', Number(empC))
      recR.set('periodo', perA)
      recR.set('tipo_estoque', 'atual')
      recR.set('data_ref', hoje)
      recR.set('valor', resumoAtual.valor)
      recR.set('itens', resumoAtual.itens)
      recR.set('linhas_sem_custo', resumoAtual.sem_custo)
      recR.set('valor_negativo', resumoAtual.valor_negativo)
      recR.set('qtd_negativa', resumoAtual.qtd_negativa)
      $app.save(recR)
    } catch (er) {
      console.log('[estoque-atual] resumo falhou emp' + empC + ': ' + String(er).slice(0, 120))
    }

    return e.json(200, {
      ok: true,
      empresa: empC,
      resumo: resumoAtual,
      faixa: modoFaixa ? deFx + '-' + ateFx : null,
      linhas: linhas.length,
      produtos_erp: totalErp,
      /** corte de 5.000: quando `gravados` == 5000 a gravação parou */
      truncado: gravados === 5000,
      apagados: apagados,
      gravados: gravados,
      linhas_sem_custo: semCusto,
      linhas_qtd_negativa: qtdNegativa,
      valor_negativo: Math.round(valorNegativo * 100) / 100,
      valor_total: Math.round(valorTotal * 100) / 100,
      erro_gravacao: erroGrav,
    })
  },
  $apis.requireAuth(),
)
