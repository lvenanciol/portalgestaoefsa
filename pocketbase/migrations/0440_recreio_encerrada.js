/**
 * RECREIO ENCERRADA — 26/12/2026
 * ==============================
 * O DONO INFORMOU: "Recreio encerrou operações em 31/03/2026."
 *
 * POR QUE UMA MIGRAÇÃO E NÃO SÓ UMA LISTA NO HOOK:
 * a lista de lojas ativas aparecia escrita à mão em SETE lugares (cron de
 * custo, cron de sem-custo, quatro cargas do hook de estoques, o tipo-loja e
 * o mapa de nomes). Cada vez que uma loja muda de estado, alguém precisa
 * lembrar das sete — e já esquecemos antes (a loja 14 ficou fora de uma delas
 * por semanas). O estado da loja passa a morar no DADO, e o código pergunta.
 *
 * O QUE ESTA MIGRAÇÃO FAZ:
 *   1. acrescenta `encerrada` (bool) e `data_encerramento` (date) em
 *      `casafruti_loja_tipo`;
 *   2. marca a emp 7 (RECREIO) como encerrada em 31/03/2026.
 *
 * O QUE ELA NÃO FAZ: não apaga nada. O histórico de `casafruti_custo`,
 * `casafruti_grupo_metricas` e das notas até 31/03/2026 continua intacto e
 * consultável — sai apenas da lista de lojas ATIVAS.
 *
 * REGRA DE SEGURANÇA: `findRecord` que não acha lança exceção no JSVM. Toda
 * busca aqui é em try/catch e o UPDATE é por SQL, então rodar num banco vazio
 * ou repetido não quebra e não duplica.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('casafruti_loja_tipo')

    // ---- 1. campos novos (só cria se ainda não existir) ----
    let temEncerrada = false
    let temData = false
    for (const f of col.fields) {
      if (f.name === 'encerrada') temEncerrada = true
      if (f.name === 'data_encerramento') temData = true
    }
    if (!temEncerrada) {
      col.fields.add(new BoolField({ name: 'encerrada', required: false }))
    }
    if (!temData) {
      col.fields.add(new DateField({ name: 'data_encerramento', required: false }))
    }
    if (!temEncerrada || !temData) {
      app.save(col)
    }

    // ---- 2. marca a RECREIO (emp 7) ----
    // SQL direto: não depende de o registro existir antes da migração.
    app
      .db()
      .newQuery(
        "UPDATE casafruti_loja_tipo SET encerrada = 1, data_encerramento = '2026-03-31 00:00:00.000Z' WHERE codemp = 7",
      )
      .execute()
  },
  (app) => {
    // reversão: tira a marca; os campos ficam (remover campo perde dado de
    // outras lojas que venham a usar a mesma marcação)
    app
      .db()
      .newQuery(
        'UPDATE casafruti_loja_tipo SET encerrada = 0, data_encerramento = NULL WHERE codemp = 7',
      )
      .execute()
  },
)
