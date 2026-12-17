/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA — O QUE E "ENTRADA DE NF" NO ERP DA CASAFRUTI? SO LEITURA.
 *
 * O DONO respondeu: "a 'entrada de NF' e a compra da propria loja ou qualquer
 * entrada da loja, inclusive por transferencia do CD".
 *
 * A consulta que JA existe (N3 do CMV em `casafruti_grupos_arvore.js`):
 *
 *   FROM TGFCAB CAB JOIN TGFITE ITE ...
 *   WHERE CAB.TIPMOV = 'C' AND CAB.DTNEG >= ADD_MONTHS(TRUNC(SYSDATE),-3)
 *   GROUP BY ITE.CODPROD
 *
 * REPARE: NAO FILTRA CODEMP. Se `TIPMOV='C'` incluir transferencia, o preco
 * de UM produto pode vir de outra empresa, e a "menor entrada" de uma loja
 * pode ser o preco de transferencia do CD.
 *
 * Esta sonda mede:
 *   1. TIPMOV por volume (90 dias) e em quantas empresas cada um aparece
 *   2. TIPMOV='C' por empresa
 *   3. se a NATUREZA distingue compra de transferencia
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

    const edge = String($secrets.get('PGE_EDGE_URL') || '')
    const sec = String($secrets.get('PGE_PROXY_SECRET') || '')
    if (!edge) throw new Error('S::sem PGE_EDGE_URL')

    const rodar = function (sql) {
      try {
        const r = $http.send({
          url: edge,
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': sec },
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
          timeout: 180,
        })
        if (r.statusCode !== 200) return { erro: 'HTTP ' + r.statusCode }
        const dd = r.json || {}
        const rb = (dd.data && dd.data.responseBody) || {}
        if (rb.rows === undefined) return { erro: 'sem rows' }
        return { rows: rb.rows || [] }
      } catch (e) {
        return { erro: String(e).slice(0, 100) }
      }
    }

    const out = {}

    const r1 = rodar(
      'SELECT CAB.TIPMOV, COUNT(*) QTD, COUNT(DISTINCT CAB.CODEMP) EMPS ' +
        'FROM TGFCAB CAB WHERE CAB.DTNEG >= TRUNC(SYSDATE)-90 ' +
        'GROUP BY CAB.TIPMOV ORDER BY 2 DESC',
    )
    out.tipmov = r1.rows ? r1.rows.slice(0, 10) : r1.erro

    const r2 = rodar(
      'SELECT CAB.CODEMP, COUNT(*) QTD, COUNT(DISTINCT CAB.NUNOTA) NOTAS ' +
        "FROM TGFCAB CAB WHERE CAB.TIPMOV = 'C' AND CAB.DTNEG >= TRUNC(SYSDATE)-90 " +
        'GROUP BY CAB.CODEMP ORDER BY 1',
    )
    out.tipmov_c_emp = r2.rows ? r2.rows.slice(0, 20) : r2.erro

    const r3 = rodar(
      "SELECT NVL(TO_CHAR(CAB.CODNAT),'-') NAT, COUNT(*) QTD " +
        'FROM TGFCAB CAB ' +
        "WHERE CAB.TIPMOV = 'C' AND CAB.DTNEG >= TRUNC(SYSDATE)-90 " +
        'GROUP BY CAB.CODNAT ORDER BY 2 DESC',
    )
    out.natureza = r3.rows ? r3.rows.slice(0, 12) : r3.erro

    throw new Error('S::' + JSON.stringify(out))
  },
  function (app) {},
)
