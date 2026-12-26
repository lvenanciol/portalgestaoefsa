/**
 * SONDA TEMPORARIA - quem pode chamar estoque-carga hoje? mede a sessao.
 */
routerAdd(
  'GET',
  '/backend/v1/zz-quem',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticacao obrigatoria.')
    const out = {
      email: String(e.auth.getString('email') || ''),
      tem_superuser: e.hasSuperuserAuth(),
      grupo_id: String(e.auth.getString('grupo_id') || ''),
      grupo_nome: '',
      is_admin: false,
    }
    try {
      if (out.grupo_id) {
        const g = $app.findRecordById('grupos_permissao', out.grupo_id)
        out.grupo_nome = String(g.getString('nome') || '')
      }
    } catch (_) {}
    out.is_admin = out.tem_superuser || out.grupo_nome === 'Admin'
    /* testa as 4 rotas do arquivo de estoques: quais exigem admin hoje */
    return e.json(200, out)
  },
  $apis.requireAuth(),
)
