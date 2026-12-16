/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA 8 — BOVINO produto a produto: rota do N3 × base (16/12/2026)
 * ==================================================================
 * O dono confirmou: a régua oficial é a BASE LOCAL (CFSA_GET_CUS_MED_SEM_ICMS).
 * Preciso achar QUAIS produtos o N3 está somando diferente.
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
    const PER = '202612'
    const out = {}

    /* base: custo por codprod */
    const base = {}
    try {
      let pg = 0
      while (pg < 40) {
        const lote = app.findRecordsByFilter(
          'casafruti_produto_metricas',
          "periodo = '" + PER + "' && codgrupo = 100200",
          '',
          1000,
          pg * 1000,
        )
        if (!lote || !lote.length) break
        for (const r of lote) {
          const k = String(r.getInt('codprod'))
          if (!base[k]) base[k] = { qtd: 0, cus: 0, fat: 0 }
          base[k].qtd += Number(r.getFloat('qtd')) || 0
          base[k].cus += Number(r.getFloat('custo')) || 0
          base[k].fat += Number(r.getFloat('fat')) || 0
        }
        if (lote.length < 1000) break
        pg++
      }
    } catch (e) {
      out.erroBase = String(e).slice(0, 70)
    }

    /* rota do N3 */
    let pr = []
    try {
      const r2 = $http.send({
        url: pbUrl + '/backend/v1/casafruti/grupo-produtos?ano=2026&mes=12&grupo=100200&tipo=cmv',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 180,
      })
      pr = (r2.json && r2.json.produtos) || []
    } catch (e) {
      out.erroRota = String(e).slice(0, 70)
    }

    /* compara */
    const difs = []
    let somaRota = 0
    let somaBase = 0
    let extraRota = 0
    const naoNaBase = []
    for (const p of pr) {
      const k = String(p.codprod)
      const cR = Number(p.custo_mes) || 0
      const cB = (base[k] && base[k].cus) || 0
      somaRota += cR
      somaBase += cB
      if (!base[k]) {
        extraRota += cR
        if (naoNaBase.length < 8) {
          naoNaBase.push({
            cod: p.codprod,
            n: String(p.produto || '').slice(0, 14),
            qtd: p.qtd_mes,
            cus: cR,
          })
        }
      } else if (Math.abs(cR - cB) > 0.01) {
        if (difs.length < 10) {
          difs.push({
            cod: p.codprod,
            n: String(p.produto || '').slice(0, 12),
            qtdR: p.qtd_mes,
            cusR: Math.round(cR * 100) / 100,
            qtdB: Math.round(base[k].qtd * 1000) / 1000,
            cusB: Math.round(cB * 100) / 100,
            d: Math.round((cR - cB) * 100) / 100,
          })
        }
      }
    }
    out.comparacao = {
      n_rota: pr.length,
      n_base: Object.keys(base).length,
      soma_rota: Math.round(somaRota * 100) / 100,
      soma_base: Math.round(somaBase * 100) / 100,
      diferenca: Math.round((somaRota - somaBase) * 100) / 100,
      custo_de_produto_fora_da_base: Math.round(extraRota * 100) / 100,
    }
    out.produtos_nao_na_base = naoNaBase
    out.primeiras_diferencas = difs

    throw new Error('SONDA8::' + JSON.stringify(out))
  },
  function (app) {},
)
