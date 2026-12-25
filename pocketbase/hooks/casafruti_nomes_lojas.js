/**
 * NOMES DE LOJA CASAFRUTI — FONTE ÚNICA DO PGE
 * =============================================
 * TAREFA DO DONO (25/12/2026):
 *   "Nas telas e subtelas da tela 'gestão casafruti' o nome das empresas/lojas
 *    CASAFRUTI em todas as grades/telas/filtros devem exibir o nome abreviado
 *    na tela 'cadastro lojas'. Varrer todo o sistema e substituir o nome das
 *    lojas casafruti pelo nome abreviado de cada loja no 'cadastro lojas'."
 *
 * O PROBLEMA QUE ESTE ENDPOINT RESOLVE
 * -----------------------------------
 * O nome da loja aparecia em TRÊS lugares diferentes, com três resultados:
 *   1. mapa fixo escrito à mão em cada hook ("LOJA 3", "LOJA 8", "MARIZ E
 *      BARROS", "CONDE DE BONFIM")
 *   2. `casafruti_loja_tipo.loja` (nome do ERP)
 *   3. `loja_abreviado.abreviado` (o apelido que o dono digita)
 *
 * Agora (3) manda, com (2) de reserva. A ordem é:
 *   abreviado (o dono digitou) → nome do ERP → 'LOJA <codemp>'
 * NUNCA 'EMPRESA 3' nem o código solto.
 *
 * POR QUE UMA ROTA E NÃO UM MÓDULO COMPARTILHADO
 * ----------------------------------------------
 * O JSVM do PocketBase roda cada callback numa VM separada: um `module.exports`
 * no topo do arquivo NÃO existe dentro do handler. Cada rota que precisa do
 * nome lê esta coleção direto (é 1 consulta de 15 linhas, com cache em
 * memória de processo quando possível).
 *
 * A rota existe para o FRONT: assim o seletor de loja, o cabeçalho e os
 * filtros leem o mesmo nome que as grades — sem duplicar 15 nomes em 7
 * componentes.
 *
 * ROTAS
 *   GET /backend/v1/casafruti/nomes-lojas
 *     → { ok, nomes: { "1": "MARIZ", ... }, detalhe: [{codemp, abreviado, nome, tipo}] }
 */
routerAdd(
  'GET',
  '/backend/v1/casafruti/nomes-lojas',
  (e) => {
    if (!e.auth) return e.unauthorizedError('Autenticação obrigatória.')

    const nomes = {}
    const detalhe = []

    /* 1) a base do ERP — é o espelho que o card Faturamento já usa */
    const doErp = {}
    const tipoPorEmp = {}
    try {
      const rs = $app.findRecordsByFilter('casafruti_loja_tipo', 'codemp > 0', 'codemp', 500, 0)
      for (const r of rs || []) {
        const ce = String(r.getInt('codemp'))
        doErp[ce] = String(r.getString('loja') || '').trim()
        tipoPorEmp[ce] = r.getBool('loja_nova') === true ? 'NSS' : 'SSS'
      }
    } catch (_eErp) {
      try {
        console.log('[nomes-lojas] loja_tipo falhou: ' + String(_eErp).slice(0, 120))
      } catch (_) {}
    }

    /* 2) o apelido do dono — TEM PRIORIDADE */
    const apelido = {}
    try {
      const rsA = $app.findRecordsByFilter(
        'loja_abreviado',
        "empresa = 'casafruti' && bandeira = 'CASAFRUTI'",
        'codigo',
        500,
        0,
      )
      for (const rA of rsA || []) {
        const ce = String(rA.getInt('codigo'))
        const ab = String(rA.getString('abreviado') || '').trim()
        if (ab) apelido[ce] = ab
      }
    } catch (_eAp) {
      try {
        console.log('[nomes-lojas] loja_abreviado falhou: ' + String(_eAp).slice(0, 120))
      } catch (_) {}
    }

    /* 3) união das duas fontes, para não perder loja que só existe numa delas */
    const todos = {}
    for (const k in doErp) todos[k] = 1
    for (const k in apelido) todos[k] = 1

    const cods = Object.keys(todos).sort(function (a, b) {
      return Number(a) - Number(b)
    })
    for (const ce of cods) {
      const nome = apelido[ce] || doErp[ce] || 'LOJA ' + ce
      nomes[ce] = nome
      detalhe.push({
        codemp: Number(ce),
        nome: nome,
        /** o nome do ERP fica visível para conferência do dono */
        nome_erp: doErp[ce] || '',
        abreviado: apelido[ce] || '',
        tipo: tipoPorEmp[ce] || '',
      })
    }

    return e.json(200, { ok: true, nomes: nomes, detalhe: detalhe, total: detalhe.length })
  },
  $apis.requireAuth(),
)
