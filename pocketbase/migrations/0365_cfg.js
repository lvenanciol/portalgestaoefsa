/// <reference path="../pb_data/types.d.ts" />
/**
 * A CAUSA DA COLUNA QUE "VOLTA" — config PADRAO do admin.
 *
 * Hipótese: o `id` do N1 do Inventario NAO existe em `grade_config_padrao`,
 * mas existe para as outras grades. Ao mover a coluna, o efeito de salvar
 * grava no localStorage. So que o efeito do PADRAO roda DEPOIS e, se
 * encontrar config no servidor, SOBRESCREVE a ordem em memoria — e o efeito
 * de salvar grava essa ordem do padrao por cima da escolha do usuario.
 *
 * Verifico quais grade_id existem no servidor para o Inventario.
 */
migrate(
  function (app) {
    const out = { inventario: [], total: 0, exemplo: [] }
    try {
      out.total = app.countRecords('grade_config_padrao')
    } catch (_) {}
    try {
      const r = app.findRecordsByFilter('grade_config_padrao', '', 'grade_id', 200, 0)
      for (const rec of r || []) {
        const gid = String(rec.getString('grade_id'))
        if (gid.indexOf('inv') >= 0 || gid.indexOf('invent') >= 0) {
          let cfg = {}
          try {
            cfg = JSON.parse(String(rec.getString('config') || '{}'))
          } catch (_) {}
          out.inventario.push({
            grade_id: gid,
            ordem: (cfg.ordem || []).slice(0, 6),
            tem_ordem: !!(cfg.ordem && cfg.ordem.length),
            atualizado: String(rec.getString('updated') || '').slice(0, 19),
          })
        }
        if (out.exemplo.length < 5) out.exemplo.push(gid)
      }
    } catch (e) {
      out.erro = String(e).slice(0, 80)
    }
    throw new Error('G::' + JSON.stringify(out))
  },
  function (app) {},
)
