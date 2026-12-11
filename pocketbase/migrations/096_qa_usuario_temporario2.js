/// <reference path="../pb_data/types.d.ts" />
// 096 — usuário temporário de QA (11/12/2026). Removido na 097.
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
    console.log('[096-qa] usuario temporario criado')
  },
  (app) => {
    try {
      app.delete(app.findAuthRecordByEmail('users', 'qa.cotacoes@extrafruti.com.br'))
    } catch (_) {}
  },
)
