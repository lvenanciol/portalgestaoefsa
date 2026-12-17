/// <reference path="../pb_data/types.d.ts" />
/**
 * ACHA O USUARIO DE TESTE — o print mostra "TESTE SISTEMA".
 * Preciso do e-mail EXATO (a leitura do print pode confundir I com l).
 * Nao mostro hash de senha; so o e-mail, o grupo e se esta ativo.
 */
migrate(
  function (app) {
    const out = { achados: [] }
    try {
      const r = app.findRecordsByFilter('users', "nome ~ 'TESTE'", 'created', 20, 0)
      for (const u of r || []) {
        out.achados.push({
          email: String(u.getString('email')),
          nome: String(u.getString('nome')),
          grupo_id: String(u.getString('grupo_id')),
          cargo: String(u.getString('cargo') || ''),
          verificado: u.getBool('verified'),
        })
      }
    } catch (e) {
      out.erro = String(e).slice(0, 90)
    }
    /* se nao achou por nome, tenta por email */
    if (!out.achados.length) {
      try {
        const r2 = app.findRecordsByFilter('users', "email ~ 'cadastro'", 'created', 20, 0)
        for (const u of r2 || []) {
          out.achados.push({
            email: String(u.getString('email')),
            nome: String(u.getString('nome')),
            grupo_id: String(u.getString('grupo_id')),
          })
        }
      } catch (_) {}
    }
    throw new Error('U::' + JSON.stringify(out))
  },
  function (app) {},
)
