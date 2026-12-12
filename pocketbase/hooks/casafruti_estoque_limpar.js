/// <reference path="../pb_data/types.d.ts" />
/**
 * APAGA A COMPETÊNCIA E RECARREGA — 07/12/2026
 * ===========================================
 * Rota temporária de manutenção: apaga TODAS as linhas de um período em
 * `casafruti_estoque_periodo`, usando `$app` (que ignora as regras da
 * coleção — a coleção tem `deleteRule: null`, então a API não apaga).
 *
 * GET /backend/v1/casafruti/estoque-limpar?ano=2026&mes=11
 */
routerAdd(
  'GET',
  '/backend/v1/casafruti/estoque-limpar',
  (e) => {
    // Após o requireAuth: só Admin do grupo ou superusuário apaga o estoque.
    let ehAdmin = e.hasSuperuserAuth()
    if (!ehAdmin && e.auth) {
      try {
        const gid = e.auth.getString('grupo_id')
        if (gid) {
          const grupos = $app.findRecordsByFilter('grupos_permissao', 'id = {:gid}', '', 1, 0, {
            gid: gid,
          })
          if (grupos && grupos.length)
            ehAdmin = String(grupos[0].getString('nome')).trim() === 'Admin'
        }
      } catch (_) {}
    }
    if (!ehAdmin) throw new ForbiddenError('Acesso restrito ao Admin.')

    const q = e.requestInfo().query || {}
    const ano = parseInt(String(q.ano || ''), 10)
    const mes = parseInt(String(q.mes || ''), 10)
    if (!ano || !mes) return e.json(400, { ok: false, erro: 'informe ano e mes' })
    const per = String(ano) + String(mes).padStart(2, '0')
    let apagados = 0
    for (let v = 0; v < 200; v++) {
      let lote = []
      try {
        lote = $app.findRecordsByFilter(
          'casafruti_estoque_periodo',
          "periodo = '" + per + "'",
          '',
          500,
          0,
        )
      } catch (_) {
        break
      }
      if (!lote || !lote.length) break
      let ap = 0
      for (const rec of lote) {
        try {
          $app.delete(rec)
          ap++
          apagados++
        } catch (_) {}
      }
      if (!ap) break
    }
    return e.json(200, { ok: true, periodo: per, apagados: apagados })
  },
  $apis.requireAuth(),
)
