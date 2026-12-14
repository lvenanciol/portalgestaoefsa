/// <reference path="../pb_data/types.d.ts" />
/**
 * LIMPA AS DATAS IMPOSSÍVEIS DE `casafruti_custo` — 14/12/2026
 * ============================================================
 * PENDÊNCIA: `data_ref` com valores como `7225-10-02`, `2205-05-22` e
 * `2028-01-28`, medidos nas empresas 3, 4 e 1.
 *
 * DE ONDE VIERAM: são lixo do próprio Sankhya (TGFCUS tem DTATUAL até 2205).
 * A rota `?custo=carga` JÁ corta em `DTATUAL <= TRUNC(SYSDATE)`, mas esses
 * registros entraram ANTES dessa correção.
 *
 * POR QUE ATRAPALHAM: a regra do custo é "mês fechado → custo na data; mês
 * aberto → custo mais recente". Um `MAX(data_ref)` que pega `7225-10-02`
 * devolve o custo errado para o produto e contamina o CMV.
 *
 * O QUE FAÇO: apago os registros com `data_ref` no futuro (posterior a hoje,
 * 2026-12-14) ou anterior a 2000-01-01. Nada legítimo cai fora dessa faixa —
 * a base começa em 2024.
 *
 * A lista é COLETADA antes de apagar: apagar dentro do laço de paginação pula
 * registros (erro que já cometi nesta mesma rodada).
 *
 * Idempotente.
 */
migrate(
  function (app) {
    const HOJE = '2026-12-14'
    const PISO = '2000-01-01'

    /* 1) coleta os inválidos */
    const invalidos = []
    let pg = 0
    while (pg < 200) {
      let lote = []
      try {
        lote = app.findRecordsByFilter(
          'casafruti_custo',
          "data_ref > '" + HOJE + "' || data_ref < '" + PISO + "'",
          'id',
          500,
          pg * 500,
        )
      } catch (_) {
        break
      }
      if (!lote || !lote.length) break
      for (const x of lote) invalidos.push(x)
      if (lote.length < 500) break
      pg++
    }

    /* 2) apaga sobre a lista em memória */
    let apagados = 0
    const porEmpresa = {}
    for (const x of invalidos) {
      const ce = String(x.getInt('codemp'))
      const d = String(x.getString('data_ref') || '')
      try {
        app.delete(x)
        apagados++
        porEmpresa[ce] = (porEmpresa[ce] || 0) + 1
        if (apagados <= 10) {
          try {
            console.log('[datas] apagado emp' + ce + ' data=' + d)
          } catch (_) {}
        }
      } catch (_) {}
    }

    try {
      console.log(
        '[datas] invalidos=' +
          invalidos.length +
          ' apagados=' +
          apagados +
          ' por_empresa=' +
          JSON.stringify(porEmpresa),
      )
    } catch (_) {}
  },
  function (app) {},
)
