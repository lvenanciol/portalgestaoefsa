/// <reference path="../pb_data/types.d.ts" />
/**
 * CARRGA DO SALDO ATUAL (TGFEST) — 07/12/2026
 * ==========================================
 * GET /backend/v1/casafruti/estoque-atual-carga[?empresa=4]
 *
 * Lê `TGFEST` do Sankhya (quantidade em estoque agora) e cruza com o custo
 * de `casafruti_custo` (o mais recente por produto × empresa), gravando em
 * `casafruti_estoque_atual`.
 *
 * REGRA DO DONO: custo SEMPRE de `casafruti_custo` (origem
 * `CFSA_GET_CUS_MED_SEM_ICMS`). O saldo atual usa o custo MAIS RECENTE, porque
 * é o retrato de agora — não de um mês fechado.
 *
 * Uma empresa por chamada: 12 lojas × ~5 mil produtos não cabem numa
 * requisição só (o mesmo motivo da carga do inventário).
 */
routerAdd(
  'GET',
  '/backend/v1/casafruti/estoque-atual-carga',
  (e) => {
    const q = e.requestInfo().query || {}
    const empC = String(q.empresa || '').trim()
    if (!/^\d+$/.test(empC)) {
      return e.json(400, { ok: false, erro: 'Informe a empresa.' })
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
     * ESTATUAL é o saldo disponível; um registro por produto por empresa.
     * O custo entra pela tabela local — nunca por função do ERP no laço
     * (1,8 s por chamada × 5 mil produtos = 504).
     */
    /**
     * COLUNA CERTA: `ESTOQUE` — 07/12/2026
     * ==================================
     * Consultei `USER_TAB_COLUMNS` para TGFEST: as colunas de quantidade são
     * `ESTOQUE`, `RESERVADO`, `ESTMIN`, `ESTMAX`, `QTDPEDPENDEST` e
     * `WMSBLOQUEADO`. **`ESTATUAL` não existe** — foi o que fez a primeira
     * tentativa devolver "sem rows".
     *
     * Como há `CODLOCAL`, somo por produto em todos os locais da empresa.
     */
    const sqlEst =
      'SELECT E.CODEMP, E.CODPROD, NVL(SUM(E.ESTOQUE),0) QTD ' +
      'FROM TGFEST E WHERE E.CODEMP = ' +
      empC +
      ' GROUP BY E.CODEMP, E.CODPROD'

    const rEst = rodar(sqlEst)
    if (rEst.erro) return e.json(502, { ok: false, erro: 'TGFEST: ' + rEst.erro })
    const linhas = rEst.rows || []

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

    /** apaga a fotografia anterior desta empresa e grava a nova */
    let apagados = 0
    try {
      for (let v = 0; v < 40; v++) {
        let lote = []
        try {
          lote = $app.findRecordsByFilter('casafruti_estoque_atual', 'codemp = ' + empC, '', 500, 0)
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
    let erroGrav = null
    for (const row of linhas) {
      const ce = Number(row[0]) || 0
      const cp = Number(row[1]) || 0
      const qtd = Number(row[2]) || 0
      if (!ce || !cp) continue
      const custo = custoRec[String(cp)]
      /** produto sem custo: o valor fica nulo e conta como sinalizado */
      if (custo === undefined && qtd !== 0) semCusto++
      const valor = custo === undefined ? 0 : Math.round(qtd * custo * 100) / 100
      valorTotal += valor
      try {
        const rec = new Record(col)
        rec.set('codemp', ce)
        rec.set('codprod', cp)
        rec.set('qtd', qtd)
        rec.set('custo', custo === undefined ? 0 : custo)
        rec.set('valor', valor)
        rec.set('data_ref', hoje)
        $app.save(rec)
        gravados++
      } catch (eg) {
        if (!erroGrav) erroGrav = String(eg).slice(0, 160)
      }
    }

    return e.json(200, {
      ok: true,
      empresa: empC,
      linhas: linhas.length,
      apagados: apagados,
      gravados: gravados,
      linhas_sem_custo: semCusto,
      valor_total: Math.round(valorTotal * 100) / 100,
      erro_gravacao: erroGrav,
    })
  },
  $apis.requireAuth(),
)
