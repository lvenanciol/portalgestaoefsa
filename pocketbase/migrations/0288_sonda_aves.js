/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA 10 — o que o print mostra (16/12/2026)
 * =============================================
 * 1) AVES: qual codgrupo, e a nuvem x a grade devolvem o quê?
 * 2) os % da nuvem (95,60%, 94,69%...) fecham com o subgrupo (50,68%)?
 * 3) `atualizado_em` está voltando na rota da nuvem?
 */
migrate(
  function (app) {
    const out = {}
    const PER = '202612'

    /* 1) achar AVES */
    let codAves = null
    try {
      const r = app.findRecordsByFilter(
        'casafruti_grupo_metricas',
        "periodo = '" + PER + "' && nivel = 'filho'",
        'codgrupo',
        2000,
        0,
      )
      for (const x of r) {
        if (
          String(x.getString('grupo') || '')
            .toUpperCase()
            .indexOf('AVES') >= 0
        ) {
          codAves = x.getInt('codgrupo')
          out.aves = {
            codgrupo: codAves,
            codgrupai: x.getInt('codgrupai'),
            grupo: x.getString('grupo'),
            fat: x.getFloat('fat_mes'),
          }
          break
        }
      }
    } catch (e) {
      out.aves = 'erro ' + String(e).slice(0, 60)
    }

    if (codAves) {
      /* 2) o que existe em produto_metricas para esse subgrupo */
      try {
        let fat = 0
        let cus = 0
        let qtd = 0
        let n = 0
        let pg = 0
        while (pg < 10) {
          const l = app.findRecordsByFilter(
            'casafruti_produto_metricas',
            "periodo = '" + PER + "' && codgrupo = " + codAves,
            '',
            1000,
            pg * 1000,
          )
          if (!l || !l.length) break
          for (const r of l) {
            fat += Number(r.getFloat('fat')) || 0
            cus += Number(r.getFloat('custo')) || 0
            qtd += Number(r.getFloat('qtd')) || 0
            n++
          }
          if (l.length < 1000) break
          pg++
        }
        out.base_codgrupo = {
          n: n,
          fat: Math.round(fat * 100) / 100,
          cus: Math.round(cus * 100) / 100,
          qtd: Math.round(qtd * 100) / 100,
          cmv: fat ? Math.round((cus / fat) * 10000) / 100 : null,
        }
      } catch (e) {}

      /* 3) o mesmo por codgrupai (o fallback da rota) */
      try {
        let fat = 0
        let cus = 0
        let n = 0
        let pg = 0
        while (pg < 10) {
          const l = app.findRecordsByFilter(
            'casafruti_produto_metricas',
            "periodo = '" + PER + "' && codgrupai = " + codAves,
            '',
            1000,
            pg * 1000,
          )
          if (!l || !l.length) break
          for (const r of l) {
            fat += Number(r.getFloat('fat')) || 0
            cus += Number(r.getFloat('custo')) || 0
            n++
          }
          if (l.length < 1000) break
          pg++
        }
        out.base_codgrupai = {
          n: n,
          fat: Math.round(fat * 100) / 100,
          cus: Math.round(cus * 100) / 100,
          cmv: fat ? Math.round((cus / fat) * 10000) / 100 : null,
        }
      } catch (e) {}
    }

    /* 4) a rota da nuvem devolve o quê para AVES? */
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

    if (codAves) {
      try {
        const rn = $http.send({
          url:
            pbUrl +
            '/backend/v1/casafruti/grupo-produtos?ano=2026&mes=12&grupo=' +
            codAves +
            '&tipo=cmv&nuvem=1',
          method: 'GET',
          headers: { Authorization: tok },
          timeout: 90,
        })
        const j = rn.json || {}
        const ps = j.palavras || []
        let somaFat = 0
        let somaCus = 0
        for (const p of ps) {
          somaFat += Number(p.faturamento_mes) || 0
          somaCus += Number(p.custo_mes) || 0
        }
        out.nuvem_aves = {
          http: rn.statusCode,
          n: ps.length,
          total_rota: j.total,
          soma_fat: Math.round(somaFat * 100) / 100,
          soma_cus: Math.round(somaCus * 100) / 100,
          cmv_soma: somaFat ? Math.round((somaCus / somaFat) * 10000) / 100 : null,
          amostra: ps.slice(0, 4).map(function (p) {
            return {
              n: String(p.palavra || '').slice(0, 22),
              fat: p.faturamento_mes,
              cus: p.custo_mes,
              cmv: p.cmv_mes,
            }
          }),
        }
      } catch (e) {
        out.nuvem_aves = 'erro ' + String(e).slice(0, 70)
      }
    }

    /* 5) atualizado_em voltou? */
    try {
      const ra = $http.send({
        url:
          pbUrl + '/backend/v1/casafruti/grupos-arvore?ano=2026&mes=12&nivel=pai&tipo=cmv&nuvem=1',
        method: 'GET',
        headers: { Authorization: tok },
        timeout: 90,
      })
      const ja = ra.json || {}
      out.nuvem_n1 = {
        http: ra.statusCode,
        atualizado_em: ja.atualizado_em !== undefined ? ja.atualizado_em : 'AUSENTE',
        chaves: Object.keys(ja),
        grupos: (ja.grupos || []).length,
      }
    } catch (e) {
      out.nuvem_n1 = 'erro ' + String(e).slice(0, 60)
    }

    throw new Error('S10::' + JSON.stringify(out))
  },
  function (app) {},
)
