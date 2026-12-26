/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// PARCEIRO E NOTA NA ENTRADA — CASAFRUTI (26/12/2026)
//
// O dono: "No campo 'origem da qtd' exibir nome do parceiro reduzido+número da
// nota fiscal".
//
// A coluna "Origem da qtd" mostrava só "NF", sem dizer de QUEM nem de QUAL
// nota. Três colunas novas em `casafruti_entrada_nf`:
//   codparc  — código do parceiro (TGFPAR.CODPARC)
//   nomeparc — nome completo do parceiro (TGFPAR.NOMEPARC)
//   chavenf  — identidade da linha (loja|produto|data|NUNOTA), para a carga
//              não duplicar quando a mesma data tiver mais de uma nota
//
// `nunotas` passa a guardar o NÚMERO DA NOTA em vez da contagem de notas.
// ============================================================================

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('casafruti_entrada_nf')
    if (!col) return
    const criar = function (nome, campo) {
      /* getByName devolve undefined quando nao existe; o !! diz a verdade */
      let existe = false
      try {
        existe = !!col.fields.getByName(nome)
      } catch (_) {
        existe = false
      }
      if (!existe) col.fields.add(campo)
    }
    criar('codparc', new NumberField({ name: 'codparc', required: false }))
    criar('nomeparc', new TextField({ name: 'nomeparc', required: false, max: 120 }))
    criar('chavenf', new TextField({ name: 'chavenf', required: false, max: 80 }))
    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('casafruti_entrada_nf')
      if (!col) return
      for (const nome of ['codparc', 'nomeparc', 'chavenf']) {
        try {
          col.fields.removeByName(nome)
        } catch (_) {}
      }
      app.save(col)
    } catch (_) {}
  },
)
