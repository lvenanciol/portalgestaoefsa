/// <reference path="../pb_data/types.d.ts" />
/**
 * CASAFRUTI — SINALIZAÇÃO NO RESUMO DE ESTOQUE — 07/12/2026
 * ========================================================
 * A coleção `casafruti_estoque_resumo` já existe (migração 0182). Esta
 * migração NÃO cria coleção: apenas acrescenta os campos de sinalização à
 * coleção existente, um por um, ignorando os que já estiverem lá.
 *
 * POR QUE OS CAMPOS
 * -----------------
 * O resumo guarda o total por (empresa, período, tipo). Falta dizer POR QUE
 * o total pode estar menor do que o esperado:
 *   · linhas_sem_custo — produto com quantidade e sem custo no cadastro;
 *   · valor_negativo   — R$ de estoque com quantidade negativa (no saldo
 *                        atual: transferência lançada na origem e não baixada
 *                        no destino);
 *   · qtd_negativa     — quantas linhas estão nessa situação.
 *
 * A regra do dono é "nunca esconder dado real para limpar a tela": o número
 * aparece, e o aviso vem junto.
 *
 * ATENÇÃO (lição de 07/12): `fields.add()` exige INSTÂNCIA de Field. Passar
 * objeto simples lança dentro do try/catch e a migração registra "applied"
 * sem criar campo nenhum.
 */

migrate(
  (app) => {
    let col = null
    try {
      col = app.findCollectionByNameOrId('casafruti_estoque_resumo')
    } catch (_) {
      col = null
    }
    if (!col) return

    const existentes = {}
    try {
      const atuais = col.fields || []
      for (let i = 0; i < atuais.length; i++) existentes[atuais[i].name] = true
    } catch (_) {}

    if (!existentes['linhas_sem_custo']) {
      col.fields.add(new NumberField({ name: 'linhas_sem_custo', min: 0 }))
    }
    if (!existentes['valor_negativo']) {
      col.fields.add(new NumberField({ name: 'valor_negativo' }))
    }
    if (!existentes['qtd_negativa']) {
      col.fields.add(new NumberField({ name: 'qtd_negativa', min: 0 }))
    }

    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('casafruti_estoque_resumo')
      const remover = ['linhas_sem_custo', 'valor_negativo', 'qtd_negativa']
      for (let i = 0; i < remover.length; i++) {
        try {
          const f = col.fields.getByName(remover[i])
          if (f) col.fields.removeById(f.id)
        } catch (_) {}
      }
      app.save(col)
    } catch (_) {
      // coleção já não existe
    }
  },
)
