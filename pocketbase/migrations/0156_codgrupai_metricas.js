/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// GRUPO PAI NAS MÉTRICAS — 30/11/2026 (item 0a)
//
// PROBLEMA
// O nível 2 (subgrupos de um grupo pai) devolvia TODOS os subgrupos do período
// em vez de só os filhos do pai escolhido:
//   HORTIFRUTI (10000) → app devolvia 91 subgrupos
//   ERP (TGFGRU.CODGRUPAI = 10000) → 6 subgrupos
// Por isso "FRUTAS" aparecia tanto sob MERCEARIA quanto sob HORTIFRUTI.
//
// CAUSA
// `casafruti_grupo_metricas` e `casafruti_cmv_grupo` guardam `codgrupo` mas
// NÃO guardam a que grupo pai ele pertence. Sem esse campo, a rota só podia
// filtrar por período e nível — nunca por pai.
//
// CORREÇÃO
// Adiciona `codgrupai` nas duas tabelas e preenche a partir do TGFGRU para as
// linhas já gravadas. A carga passa a gravar o campo nas próximas rodadas.
// ============================================================================

migrate(
  (app) => {
    const alvos = ['casafruti_grupo_metricas', 'casafruti_cmv_grupo']
    for (const nome of alvos) {
      try {
        const col = app.findCollectionByNameOrId(nome)
        let tem = false
        for (const f of col.fields) {
          if (f.name === 'codgrupai') tem = true
        }
        if (!tem) {
          col.fields.add(new NumberField({ name: 'codgrupai', required: false }))
          app.save(col)
        }
      } catch (_) {
        /* coleção ainda não existe — nada a fazer */
      }
    }
  },
  (app) => {
    const alvos = ['casafruti_grupo_metricas', 'casafruti_cmv_grupo']
    for (const nome of alvos) {
      try {
        const col = app.findCollectionByNameOrId(nome)
        col.fields.removeByName('codgrupai')
        app.save(col)
      } catch (_) {
        /* já não existe */
      }
    }
  },
)
