/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA — tempo real da rota do N1 como o FRONT chama (15/12/2026)
 * ===============================================================
 * A sonda anterior acrescentou `tipo=cmv` e a rota devolveu
 * `grupos: 0 · erro: "grupos: edge HTTP 502"` em 55 s. Mas o `edge HTTP 502`
 * do arquivo está no bloco `?backfill=grupai`, que não é este caminho.
 *
 * Preciso reproduzir EXATAMENTE a chamada do front, e ver:
 *   1) quanto tempo leva;
 *   2) se devolve grupos;
 *   3) qual erro, se falhar.
 *
 * Chamo três variações para separar responsabilidade:
 *   A) nivel=pai&tipo=cmv              (o card CMV)
 *   B) nivel=pai&tipo=faturamento      (o card Faturamento)
 *   C) nivel=pai&tipo=cmv&nuvem=1      (a nuvem, que é leve)
 *
 * SOMENTE LEITURA.
 */
migrate(
  function (app) {
    let pbUrl = String($secrets.get('PGE_INTERNAL_URL') || '').replace(/\/$/, '')
    if (!pbUrl || pbUrl.indexOf('http') !== 0) {
      pbUrl = ''
      try {
        const st = app.settings()
        const host = String((st.meta && st.meta.appURL) || '').replace(/\/$/, '')
        if (host && host.indexOf('http') === 0) {
          const m = host.match(/^https?:\/\/([a-z0-9]+)\.goskip\.app$/i)
          pbUrl = m ? 'https://' + m[1] + '.shrd01.internal.goskip.dev' : host
        }
      } catch (_) {}
    }
    const tok = String($secrets.get('PB_SUPERUSER_TOKEN') || '').trim()
    const out = {}

    const testar = function (nome, qs, timeout) {
      const t0 = new Date().getTime()
      try {
        const r = $http.send({
          url: pbUrl + '/backend/v1/casafruti/grupos-arvore?' + qs,
          method: 'GET',
          headers: { Authorization: tok },
          timeout: timeout || 300,
        })
        const ms = new Date().getTime() - t0
        const d = r.json || {}
        const gs = d.grupos || []
        out[nome] = {
          ms: ms,
          http: r.statusCode,
          grupos: gs.length,
          erro: d.erro ? String(d.erro).slice(0, 100) : null,
          primeira: gs.length
            ? {
                grupo: String(gs[0].grupo || '').slice(0, 20),
                fat: gs[0].faturamento_mes,
                cmv: gs[0].cmv_mes,
                qtd: gs[0].qtd_mes,
              }
            : null,
        }
      } catch (e) {
        out[nome] = { ms: new Date().getTime() - t0, erro: String(e).slice(0, 110) }
      }
    }

    if (!pbUrl || !tok) {
      throw new Error('TEMPO2::{"erro":"sem host ou token"}')
    }

    testar('A_cmv', 'ano=2026&mes=12&nivel=pai&tipo=cmv', 300)
    testar('B_fat', 'ano=2026&mes=12&nivel=pai&tipo=faturamento', 300)
    testar('C_nuvem', 'ano=2026&mes=12&nivel=pai&tipo=cmv&nuvem=1', 120)
    testar('D_filho_horti', 'ano=2026&mes=12&nivel=filho&pai=10000&tipo=cmv', 300)

    throw new Error('TEMPO2::' + JSON.stringify(out))
  },
  function (app) {},
)
