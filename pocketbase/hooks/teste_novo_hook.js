// ============================================================================
// TESTE DE CARGA DE HOOK NOVO — descartável (reenvio forçado 30/11, ticket 843383)
// GET /backend/v1/teste-novo-hook
//
// Objetivo: provar, sem nenhuma variável além do "arquivo novo", se este
// backend registra hooks criados agora.
//
// O guia do Skip lista limitações de runtime: bundle até 5 MiB, sem
// setTimeout/setInterval, sem pacotes nativos. Este arquivo não usa NADA
// disso — é o menor hook possível. Se ELE der 404, o problema é carga de
// arquivo novo, não conteúdo.
// ============================================================================

routerAdd(
  'GET',
  '/backend/v1/teste-novo-hook',
  (e) => {
    return e.json(200, { ok: true, marca: 'teste-novo-hook', versao: 1 })
  },
  $apis.requireAuth(),
)
