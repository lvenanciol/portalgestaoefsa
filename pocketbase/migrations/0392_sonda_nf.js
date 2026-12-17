/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA — O QUE E "ENTRADA DE NF" NO ERP DA CASAFRUTI? SO LEITURA.
 *
 * O DONO respondeu: "a 'entrada de NF' e a compra da propria loja ou qualquer
 * entrada da loja, inclusive por transferencia do CD".
 *
 * A consulta que JA existe (no `casafruti_grupos_arvore.js`, N3 do CMV) faz:
 *
 *   FROM TGFCAB CAB JOIN TGFITE ITE ON ...
 *   WHERE CAB.TIPMOV = 'C' AND CAB.DTNEG >= ADD_MONTHS(TRUNC(SYSDATE),-3)
 *   GROUP BY ITE.CODPROD
 *
 * REPARE: NAO FILTRA CODEMP. Se `TIPMOV='C'` incluir transferencia, o preco de
 * UM produto pode vir de outra empresa — e a "menor entrada" de uma loja pode
 * ser o preco de transferencia do CD (que o dono disse que inverte o fluxo).
 *
 * Esta sonda responde, com numero:
 *   1. quais TIPMOV existem e quanto cada um pesa na TGFITE (ultimos 90 dias)
 *   2. TIPMOV='C' esta distribuido em quantas empresas?
 *   3. existe NATUREZA que distinga compra de transferencia?
 */
migrate(
  function (app) {
    let cred = null
    try {
      const cfg = app.findFirstRecordByFilter(
        'integracoes_config',
        "integracao = 'sankhya_casafruti'",
      )
      if (cfg) {
        let cc = {}
        try {
          cc = JSON.parse(cfg.getString('config') || '{}')
        } catch (_) {}
        const limpo = function (v) {
          const s = String(v || '').trim()
          return s && s.indexOf('•') === -1 ? s : ''
        }
        cred = {
          base_url: limpo(cc.base_url) || 'https://api.sankhya.com.br',
          x_token: limpo(cc.x_token) || limpo(cc.token),
          user: String(cc.user || '').trim(),
          password: limpo(cc.password),
        }
      }
    } catch (_) {}
    if (!cred || !cred.x_token) throw new Error('S::sem credencial casafruti')

    let edge = ''
    let sec = ''
    try {
      const e2 = app.findFirstRecordByFilter('integracoes_config', "integracao = 'sankhya_edge'")
      if (e2) {
        const c2 = JSON.parse(e2.getString('config') || '{}')
        edge = String(c2.url || '')
        sec = String(c2.secret || '')
      }
    } catch (_) {}
    if (!edge) throw new Error('S::sem edge')

    const rodar = function (sql) {
      const r = $http.send({
        url: edge,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': sec },
        body: JSON.stringify({
          op: 'dbExplorer',
          empresa: 'casafruti',
          credenciais: cred,
          sql: sql,
        }),
        timeout: 200,
      })
      const j = r.json || {}
      return j
    }

    const out = {}

    /* 1) TIPMOV por volume, 90 dias */
    const r1 = rodar(
      'SELECT CAB.TIPMOV, COUNT(*) QTD, COUNT(DISTINCT CAB.CODEMP) EMPS ' +
        'FROM TGFCAB CAB WHERE CAB.DTNEG >= TRUNC(SYSDATE)-90 ' +
        'GROUP BY CAB.TIPMOV ORDER BY 2 DESC',
    )
    out.tipmov = r1.rows ? r1.rows.slice(0, 12) : r1.erro || 'sem retorno'

    /* 2) TIPMOV C por empresa */
    const r2 = rodar(
      'SELECT CAB.CODEMP, COUNT(*) QTD, COUNT(DISTINCT CAB.NUNOTA) NOTAS ' +
        "FROM TGFCAB CAB WHERE CAB.TIPMOV = 'C' AND CAB.DTNEG >= TRUNC(SYSDATE)-90 " +
        'GROUP BY CAB.CODEMP ORDER BY 1',
    )
    out.tipmov_c_por_empresa = r2.rows ? r2.rows.slice(0, 20) : r2.erro || 'sem retorno'

    throw new Error('S::' + JSON.stringify(out))
  },
  function (app) {},
)
