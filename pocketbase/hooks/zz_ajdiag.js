/// <reference path="../pb_data/types.d.ts" />
routerAdd(
  'GET',
  '/backend/v1/casafruti/ajdiag',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Auth.')
    const edge = String($secrets.get('PGE_EDGE_URL') || '')
    const sec = String($secrets.get('PGE_PROXY_SECRET') || '')
    let cred = null
    try {
      const cfg = $app.findFirstRecordByFilter(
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
        const dd = res.json || {}
        const rb = (dd.data && dd.data.responseBody) || {}
        if (rb.rows === undefined) return { erro: 'sem rows' }
        return { rows: rb.rows || [] }
      } catch (err) {
        return { erro: String(err).slice(0, 140) }
      }
    }
    return e.json(200, {
      /* 1) a NF 7144696 tem CODTIPOPER = 1500? */
      tipoper_nf: rodar(
        'SELECT NUNOTA, TIPMOV, CODTIPOPER, CODNAT FROM TGFCAB WHERE NUNOTA=7144696',
      ).rows,
      /* 2) o item do 18421 nessa nota */
      item_18421: rodar(
        'SELECT ITE.CODPROD, ITE.QTDNEG, ITE.VLRTOT, ROUND(ITE.VLRTOT/NULLIF(ITE.QTDNEG,0),5) UNIT ' +
          'FROM TGFITE ITE WHERE ITE.NUNOTA=7144696 AND ITE.CODPROD=18421',
      ).rows,
      /* 3) A PROVA: a consulta 'faixa de entrada' do projeto, SEM filtro de TIPOPER */
      semFiltro: rodar(
        'SELECT ROUND(MAX(ITE.VLRTOT / NULLIF(ITE.QTDNEG,0)),4) MAIOR, ' +
          'ROUND(MIN(ITE.VLRTOT / NULLIF(ITE.QTDNEG,0)),4) MENOR, ROUND(AVG(ITE.VLRTOT / NULLIF(ITE.QTDNEG,0)),4) MEDIA ' +
          'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
          "WHERE CAB.TIPMOV = 'C' AND CAB.CODEMP=8 AND ITE.CODPROD=18421 " +
          'AND CAB.DTNEG >= ADD_MONTHS(TRUNC(SYSDATE),-6)',
      ).rows,
      /* 4) a MESMA consulta EXCLUINDO o 1500 */
      comFiltro: rodar(
        'SELECT ROUND(MAX(ITE.VLRTOT / NULLIF(ITE.QTDNEG,0)),4) MAIOR, ' +
          'ROUND(MIN(ITE.VLRTOT / NULLIF(ITE.QTDNEG,0)),4) MENOR, ROUND(AVG(ITE.VLRTOT / NULLIF(ITE.QTDNEG,0)),4) MEDIA ' +
          'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
          "WHERE CAB.TIPMOV = 'C' AND CAB.CODEMP=8 AND ITE.CODPROD=18421 " +
          'AND CAB.DTNEG >= ADD_MONTHS(TRUNC(SYSDATE),-6) AND NVL(CAB.CODTIPOPER,0) <> 1500',
      ).rows,
      /* 5) quantas NFs de ajuste 1500 existem na emp 8 em dez/2026 */
      qtd1500: rodar(
        'SELECT COUNT(*) N FROM TGFCAB WHERE CODEMP=8 AND CODTIPOPER=1500 ' +
          "AND DTNEG >= TO_DATE('01/12/2026','DD/MM/YYYY')",
      ).rows,
    })
  },
  $apis.requireAuth(),
)
