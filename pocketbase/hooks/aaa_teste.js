// ============================================================================
// TESTE — descartável. Rota de carga, primeiro alfabeticamente. (reenvio 30/11, ticket 843383)
// GET /backend/v1/aaa-teste
// Se ESTE carregar e `teste_novo_hook.js` não, o deploy para de registrar
// hooks depois de um certo ponto na ordem de carga.
// ============================================================================

routerAdd(
  'GET',
  '/backend/v1/aaa-teste',
  (e) => {
    return e.json(200, { ok: true, marca: 'aaa-teste' })
  },
  $apis.requireAuth(),
)
