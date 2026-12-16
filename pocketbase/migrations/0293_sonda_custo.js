/// <reference path="../pb_data/types.d.ts" />
/** SONDA 16 — (a0) custo do inventário × casafruti_custo. Só leitura. */
migrate(
  function (app) {
    const out = {}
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

    /* 1) listar lojas pelo próprio inventário (consolidado) */
    const t0 = new Date().getTime()
    let r
    try {
      r = $http.send({
        url: pbUrl + '/backend/v1/casafruti/inventario?ano=2026&mes=11',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 200,
      })
    } catch (e) {
      out.erro = String(e).slice(0, 80)
      throw new Error('S16::' + JSON.stringify(out))
    }
    const j = r.json || {}
    out.consolidado_ms = new Date().getTime() - t0
    out.empresas = (j.empresas || []).slice(0, 14).map(function (e) {
      return { codemp: e.codemp, empresa: String(e.empresa || '').slice(0, 22), data: e.data }
    })

    /* 2) achar MARIZ E BARROS */
    let alvo = null
    for (const e of j.empresas || []) {
      if (
        String(e.empresa || '')
          .toUpperCase()
          .indexOf('MARIZ') >= 0
      ) {
        alvo = e
        break
      }
    }
    out.alvo = alvo ? { codemp: alvo.codemp, empresa: alvo.empresa, data: alvo.data } : 'nao achou'

    /* 3) detalhe dessa loja: custo do inventário × casafruti_custo */
    if (alvo) {
      try {
        const t1 = new Date().getTime()
        const r2 = $http.send({
          url: pbUrl + '/backend/v1/casafruti/inventario?empresa=' + alvo.codemp,
          method: 'GET',
          headers: { Authorization: tok },
          timeout: 200,
        })
        const j2 = r2.json || {}
        const its = j2.itens || []
        out.detalhe = {
          ms: new Date().getTime() - t1,
          itens: its.length,
          grupos_pai: (j2.grupos_pai || []).length,
          grupos_filho: (j2.grupos_filho || []).length,
        }
        const am = []
        for (let i = 0; i < its.length && am.length < 10; i++) {
          const it = its[i]
          if (!it || !(Number(it.custo_unit) > 0)) continue
          let local = null
          try {
            const reg = app.findRecordsByFilter(
              'casafruti_custo',
              'codprod = ' + it.codprod + ' && codemp = ' + alvo.codemp,
              '-data_ref',
              1,
              0,
            )
            if (reg && reg.length) local = Number(reg[0].getFloat('cussemicm')) || 0
          } catch (_) {}
          am.push({
            cod: it.codprod,
            n: String(it.descrprod || '').slice(0, 16),
            inv: Math.round((Number(it.custo_unit) || 0) * 10000) / 10000,
            local: local === null ? null : Math.round(local * 10000) / 10000,
            igual: local !== null && Math.abs((Number(it.custo_unit) || 0) - local) < 0.01,
          })
        }
        out.amostra = am
        out.iguais = am.filter(function (x) {
          return x.igual
        }).length
      } catch (e) {
        out.detalhe = 'erro ' + String(e).slice(0, 80)
      }
    }

    throw new Error('S16::' + JSON.stringify(out))
  },
  function (app) {},
)
