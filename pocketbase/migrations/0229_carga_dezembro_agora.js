/// <reference path="../pb_data/types.d.ts" />
/**
 * CARGA DE DEZEMBRO/2026 — DISPARO IMEDIATO (14/12/2026)
 * =====================================================
 * MOTIVO (medido por sonda em 14/12 12:5x):
 *   lojas 1, 3, 4, 6  → carga de 14/12 01:0x  (ok)
 *   lojas 7, 8, 9, 10, 12, 13, 14 → PARADAS em 06/12 12:2x
 * E nessas lojas o CUSTO ficou quase zerado:
 *   loja 8  → fat R$ 262.552,65 / custo R$ 853,37
 *   loja 9  → fat R$ 272.642,11 / custo R$ 2.445,53
 *   loja 12 → fat R$ 863.229,30 / custo R$ 6.396,69
 * Isso derruba o custo consolidado e, com ele, o % CMV do card.
 *
 * O QUE FAZ: chama `?prodmetricas=carga` para o mês CORRENTE nas lojas que
 * estão defasadas. A carga é idempotente (apaga o par período×loja antes de
 * gravar), então repetir não duplica.
 *
 * POR QUE POR MIGRATION: o dono não usa console. O cron das 22h só rodaria
 * de madrugada BRT; esta sonda dispara agora e o próprio apply prova o efeito.
 *
 * ⚠ ESTA MIGRATION SE APAGA LOGO DEPOIS DE LER O RESULTADO. Ela é disparo +
 * leitura, não schema.
 */
migrate(
  function (app) {
    /* ---------- endereço interno (mesmo resolvedor dos outros hooks) ---------- */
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

    const out = { alvo: '202612', disparos: [], ok: 0, falhas: 0 }
    if (!pbUrl || !tok) {
      out.erro = 'sem host interno ou PB_SUPERUSER_TOKEN'
      throw new Error('CARGA_DEZ::' + JSON.stringify(out))
    }

    /* lojas defasadas (medido pela sonda): as 4 primeiras estão em dia */
    const lojas = [7, 8, 9, 10, 12, 13, 14]

    for (const emp of lojas) {
      const t0 = new Date().getTime()
      try {
        const r = $http.send({
          url:
            pbUrl +
            '/backend/v1/casafruti/grupos-arvore?prodmetricas=carga&empresa=' +
            emp +
            '&ano=2026&mes=12',
          method: 'GET',
          headers: { Authorization: tok },
          timeout: 240,
        })
        const dt = Math.round((new Date().getTime() - t0) / 1000)
        const d = r.json || {}
        out.disparos.push({
          emp: emp,
          http: r.statusCode,
          seg: dt,
          produtos: d.produtos_gravados || 0,
          grupos: d.grupos_derivados || 0,
          erro: d.erro_derivacao ? String(d.erro_derivacao).slice(0, 60) : null,
        })
        if (r.statusCode === 200) out.ok++
        else out.falhas++
      } catch (e) {
        out.falhas++
        out.disparos.push({
          emp: emp,
          erro: String(e).slice(0, 90),
          seg: Math.round((new Date().getTime() - t0) / 1000),
        })
      }
    }

    throw new Error('CARGA_DEZ::' + JSON.stringify(out))
  },
  function (app) {},
)
