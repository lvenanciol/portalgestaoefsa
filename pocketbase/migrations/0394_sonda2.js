/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA 2 — PROVA DO IMPACTO: o preco de entrada de uma loja hoje pode vir de
 * OUTRA loja, porque o SQL nao filtra CODEMP. SO LEITURA.
 *
 * Comparo, para os 8 produtos mais vendidos de uma loja:
 *   A) menor/maior/media entrada SEM filtro de empresa  (o que a tela faz hoje)
 *   B) menor/maior/media entrada SO daquela empresa     (o que o dono quer)
 *
 * E leio a DESCRICAO das naturezas, para documentar o que e compra e o que e
 * transferencia.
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
    const edge = String($secrets.get('PGE_EDGE_URL') || '')
    const sec = String($secrets.get('PGE_PROXY_SECRET') || '')
    if (!cred || !cred.x_token || !edge) throw new Error('S::sem credencial')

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

    const out = { loja: 1 }

    /* produtos com entrada em MAIS DE UMA empresa — onde o defeito aparece */
    const r0 = rodar(
      'SELECT ITE.CODPROD, COUNT(DISTINCT CAB.CODEMP) NEMPS, COUNT(*) QTD ' +
        'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
        "WHERE CAB.TIPMOV = 'C' AND CAB.DTNEG >= TRUNC(SYSDATE)-90 " +
        'AND ITE.QTDNEG > 0 AND ITE.VLRTOT > 0 ' +
        'GROUP BY ITE.CODPROD HAVING COUNT(DISTINCT CAB.CODEMP) > 1 ' +
        'ORDER BY 3 DESC',
    )
    out.qtd_produtos_em_varias_emps = r0.rows ? r0.rows.length : r0.erro
    out.exemplos_multi = r0.rows ? r0.rows.slice(0, 5) : null

    /* os 6 produtos que MAIS cruzam empresas: comparo A (sem filtro) x B (loja 1) */
    const comparativo = []
    if (r0.rows && r0.rows.length) {
      const cods = []
      for (let i = 0; i < Math.min(6, r0.rows.length); i++) cods.push(String(Number(r0.rows[i][0])))
      const lista = cods.join(',')
      const rA = rodar(
        'SELECT ITE.CODPROD, ' +
          'ROUND(MIN(ITE.VLRTOT/NULLIF(ITE.QTDNEG,0)),4) MENOR, ' +
          'ROUND(MAX(ITE.VLRTOT/NULLIF(ITE.QTDNEG,0)),4) MAIOR, ' +
          'ROUND(AVG(ITE.VLRTOT/NULLIF(ITE.QTDNEG,0)),4) MEDIA, ' +
          'COUNT(*) N ' +
          'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
          "WHERE CAB.TIPMOV = 'C' AND CAB.DTNEG >= TRUNC(SYSDATE)-90 " +
          'AND ITE.QTDNEG > 0 AND ITE.VLRTOT > 0 ' +
          'AND ITE.CODPROD IN (' +
          lista +
          ') GROUP BY ITE.CODPROD',
      )
      const rB = rodar(
        'SELECT ITE.CODPROD, ' +
          'ROUND(MIN(ITE.VLRTOT/NULLIF(ITE.QTDNEG,0)),4) MENOR, ' +
          'ROUND(MAX(ITE.VLRTOT/NULLIF(ITE.QTDNEG,0)),4) MAIOR, ' +
          'ROUND(AVG(ITE.VLRTOT/NULLIF(ITE.QTDNEG,0)),4) MEDIA, ' +
          'COUNT(*) N ' +
          'FROM TGFCAB CAB JOIN TGFITE ITE ON ITE.NUNOTA = CAB.NUNOTA ' +
          "WHERE CAB.TIPMOV = 'C' AND CAB.DTNEG >= TRUNC(SYSDATE)-90 " +
          'AND CAB.CODEMP = 1 ' +
          'AND ITE.QTDNEG > 0 AND ITE.VLRTOT > 0 ' +
          'AND ITE.CODPROD IN (' +
          lista +
          ') GROUP BY ITE.CODPROD',
      )
      const mA = {}
      for (const r of rA.rows || []) mA[String(Number(r[0]))] = r
      const mB = {}
      for (const r of rB.rows || []) mB[String(Number(r[0]))] = r
      for (const c of cods) {
        comparativo.push({
          codprod: c,
          sem_filtro: mA[c]
            ? { menor: mA[c][1], maior: mA[c][2], media: mA[c][3], n: mA[c][4] }
            : null,
          so_loja_1: mB[c]
            ? { menor: mB[c][1], maior: mB[c][2], media: mB[c][3], n: mB[c][4] }
            : null,
        })
      }
    }
    out.comparativo = comparativo

    const r4 = rodar(
      'SELECT CAB.CODNAT, NAT.DESCRNAT, COUNT(*) QTD FROM TGFCAB CAB ' +
        'LEFT JOIN TGFNAT NAT ON NAT.CODNAT = CAB.CODNAT ' +
        "WHERE CAB.TIPMOV = 'C' AND CAB.DTNEG >= TRUNC(SYSDATE)-90 " +
        'GROUP BY CAB.CODNAT, NAT.DESCRNAT ORDER BY 3 DESC',
    )
    out.natureza_desc = r4.rows ? r4.rows.slice(0, 8) : r4.erro

    throw new Error('S2::' + JSON.stringify(out))
  },
  function (app) {},
)
