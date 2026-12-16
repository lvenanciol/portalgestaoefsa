/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA 15 — (a0) custo do inventário × casafruti_custo e (a) tempo do CMV
 * ========================================================================
 * Só leitura. Duas perguntas do dono:
 *   a0) o custo do inventário corresponde ao da base local `casafruti_custo`?
 *   a)  quanto tempo levam N1, N2 e N3 do CMV?
 */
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

    /* ---------- 1) MARIZ E BARROS: qual codemp? ---------- */
    let codEmp = null
    try {
      const l = app.findRecordsByFilter('casafruti_loja_tipo', '', '', 40, 0)
      for (const r of l) {
        const nome = String(r.getString('nome') || r.getString('empresa') || '')
        if (nome.toUpperCase().indexOf('MARIZ') >= 0) {
          codEmp = r.getInt('codemp')
          out.loja = { codemp: codEmp, nome: nome }
          break
        }
      }
    } catch (e) {
      out.loja = 'erro ' + String(e).slice(0, 60)
    }

    /* ---------- 2) inventário de MARIZ E BARROS: tempo + amostra de custo ---------- */
    if (codEmp) {
      try {
        const t0 = new Date().getTime()
        const r = $http.send({
          url: pbUrl + '/backend/v1/casafruti/inventario?empresa=' + codEmp,
          method: 'GET',
          headers: { Authorization: tok },
          timeout: 200,
        })
        const j = r.json || {}
        const its = j.itens || []
        out.inventario = {
          http: r.statusCode,
          ms: new Date().getTime() - t0,
          itens: its.length,
          grupos_pai: (j.grupos_pai || []).length,
          grupos_filho: (j.grupos_filho || []).length,
        }

        /* amostra: 8 produtos, custo do inventário × casafruti_custo */
        const amostra = []
        const dtRef = String(j.data || j.dtcontagem || '')
        for (let i = 0; i < its.length && amostra.length < 8; i++) {
          const it = its[i]
          if (!it || !it.codprod || !(Number(it.custo_unit) > 0)) continue
          let local = null
          try {
            const reg = app.findRecordsByFilter(
              'casafruti_custo',
              'codprod = ' + it.codprod + ' && codemp = ' + codEmp + " && data_ref <= '2026-11-30'",
              '-data_ref',
              1,
              0,
            )
            if (reg && reg.length) local = Number(reg[0].getFloat('cussemicm')) || 0
          } catch (_) {}
          amostra.push({
            cod: it.codprod,
            n: String(it.descrprod || '').slice(0, 18),
            inv: Math.round((Number(it.custo_unit) || 0) * 10000) / 10000,
            local: local === null ? null : Math.round(local * 10000) / 10000,
            dif:
              local === null
                ? null
                : Math.round(((Number(it.custo_unit) || 0) - local) * 10000) / 10000,
          })
        }
        out.amostra_custo = amostra
        out.data_ref = dtRef
      } catch (e) {
        out.inventario = 'erro ' + String(e).slice(0, 90)
      }
    }

    /* ---------- 3) CMV: tempos de N1, N2 e N3 ---------- */
    const tempos = {}
    const medir = function (rot, url) {
      try {
        const t = new Date().getTime()
        const r = $http.send({
          url: url,
          method: 'GET',
          headers: { Authorization: tok },
          timeout: 200,
        })
        tempos[rot] = { ms: new Date().getTime() - t, http: r.statusCode }
      } catch (e) {
        tempos[rot] = { erro: String(e).slice(0, 60) }
      }
    }
    medir('N1', pbUrl + '/backend/v1/casafruti/grupos-arvore?ano=2026&mes=12&nivel=pai&tipo=cmv')
    medir(
      'N2',
      pbUrl + '/backend/v1/casafruti/grupos-arvore?ano=2026&mes=12&nivel=filho&pai=10000&tipo=cmv',
    )
    medir(
      'N3',
      pbUrl + '/backend/v1/casafruti/grupo-produtos?ano=2026&mes=12&grupo=100100&tipo=cmv',
    )
    out.tempos = tempos

    throw new Error('S15::' + JSON.stringify(out))
  },
  function (app) {},
)
