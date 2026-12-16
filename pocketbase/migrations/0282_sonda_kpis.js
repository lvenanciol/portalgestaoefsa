/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA 7 — as duas peças que faltam (16/12/2026)
 * ================================================
 * 1) A TABELA DE LOJAS do card (print: total 45,44%) — de onde vem?
 * 2) A RÉGUA DE CUSTO DO N3 — por que o print mostra R$ 428.444,45 e a base
 *    soma R$ 419.952,96 para os mesmos 140 produtos de BOVINO?
 */
migrate(
  function (app) {
    let pbUrl = ''
    try {
      const st = app.settings()
      const host = String((st.meta && st.meta.appURL) || '').replace(/\/$/, '')
      if (host && host.indexOf('http') === 0) {
        const m = host.match(/^https?:\/\/([a-z0-9]+)\.goskip\.app$/i)
        pbUrl = m ? 'https://' + m[1] + '.shrd01.internal.goskip.dev' : host
      }
    } catch (_) {}
    const tok = String($secrets.get('PB_SUPERUSER_TOKEN') || '').trim()
    const out = {}

    /* 1) card completo (não só o resumo) */
    try {
      const c = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
        c: 'casafruti_des9_2026_12_todas',
      })
      if (c) {
        const g = JSON.parse(c.getString('payload') || '{}')
        out.kpis = g.kpis || null
        const lojas = g.lojas || []
        out.card_lojas = lojas.slice(0, 12).map(function (l) {
          return {
            nome: String(l.loja || l.nome || '').slice(0, 14),
            fat: l.fat_mes !== undefined ? l.fat_mes : l.faturamento_mes,
            cmv: l.cmv_pct !== undefined ? l.cmv_pct : l.cmv,
            cus: l.custo_mes,
          }
        })
        out.card_total_lojas = {
          fat: lojas.reduce(function (a, l) {
            return a + (Number(l.fat_mes !== undefined ? l.fat_mes : l.faturamento_mes) || 0)
          }, 0),
          cus: lojas.reduce(function (a, l) {
            return a + (Number(l.custo_mes) || 0)
          }, 0),
        }
        out.card_chaves_kpi = g.kpis ? Object.keys(g.kpis) : null
      }
    } catch (e) {
      out.kpis = 'erro ' + String(e).slice(0, 60)
    }

    /* 2) N3 de BOVINO: custo_mes de cada produto e a soma */
    try {
      const r2 = $http.send({
        url: pbUrl + '/backend/v1/casafruti/grupo-produtos?ano=2026&mes=12&grupo=100200&tipo=cmv',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 180,
      })
      const j2 = r2.json || {}
      const pr = j2.produtos || []
      let cus = 0
      let qtd = 0
      let fat = 0
      for (const p of pr) {
        cus += Number(p.custo_mes) || 0
        qtd += Number(p.qtd_mes) || 0
        fat += Number(p.faturamento_mes) || 0
      }
      out.n3_bovino = {
        n: pr.length,
        fat: Math.round(fat * 100) / 100,
        cus: Math.round(cus * 100) / 100,
        qtd: Math.round(qtd * 100) / 100,
        cmv: fat ? Math.round((cus / fat) * 10000) / 100 : null,
        cus_medio: qtd ? Math.round((cus / qtd) * 100) / 100 : null,
        total_bloco: j2.total || null,
      }
      out.n3_amostra = pr.slice(0, 4).map(function (p) {
        return {
          n: String(p.produto || '').slice(0, 18),
          qtd: p.qtd_mes,
          cus: p.custo_mes,
          cm: p.custo_medio_mes,
          fat: p.faturamento_mes,
          cmv: p.cmv_mes,
        }
      })
    } catch (e) {
      out.n3_bovino = 'erro ' + String(e).slice(0, 70)
    }

    throw new Error('SONDA7::' + JSON.stringify(out))
  },
  function (app) {},
)
