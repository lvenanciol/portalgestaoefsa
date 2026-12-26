/**
 * SONDA TEMPORARIA - configuracoes de cron em alertas_crons.
 */
routerAdd(
  'GET',
  '/backend/v1/zz-crons',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticacao obrigatoria.')
    const out = []
    try {
      const rs = $app.findRecordsByFilter('alertas_crons', 'id != ""', 'chave', 200, 0)
      for (const r of rs || []) {
        out.push({
          chave: r.getString('chave'),
          ativo: r.get('ativo'),
          cron_ativo: String(r.getString('cron_ativo') || ''),
          padrao_cron: String(r.getString('padrao_cron') || ''),
          intervalo: String(r.getString('intervalo_humano') || ''),
        })
      }
    } catch (err) {
      return e.json(500, { erro: String(err).slice(0, 160) })
    }
    return e.json(200, { ok: true, total: out.length, crons: out })
  },
  $apis.requireAuth(),
)
