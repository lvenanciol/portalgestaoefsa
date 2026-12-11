/// <reference path="../pb_data/types.d.ts" />
// 094 — USUÁRIO TEMPORÁRIO DE QA (11/12/2026)
// Criado só para provar as rotas de cotação por API; a 095 o remove.
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('users')
    let grupoId = ''
    try {
      grupoId = app.findFirstRecordByFilter('grupos_permissao', "nome = 'Admin'").id
    } catch (_) {}

    let rec = null
    try {
      rec = app.findAuthRecordByEmail('users', 'qa.cotacoes@extrafruti.com.br')
    } catch (_) {}
    if (!rec) rec = new Record(col)

    rec.set('email', 'qa.cotacoes@extrafruti.com.br')
    rec.set('password', String($secrets.get('QA_TMP_PWD') || ''))
    rec.set('passwordConfirm', String($secrets.get('QA_TMP_PWD') || ''))
    rec.set('name', 'QA Cotacoes')
    rec.set('ativo', true)
    rec.set('verified', true)
    if (grupoId) rec.set('grupo_id', grupoId)
    app.save(rec)
    console.log('[094-qa] usuario temporario id=' + rec.id)
  },
  (app) => {
    try {
      const r = app.findAuthRecordByEmail('users', 'qa.cotacoes@extrafruti.com.br')
      app.delete(r)
    } catch (_) {}
  },
)
