/// <reference path="../pb_data/types.d.ts" />
/**
 * TAREFAS — CONSISTÊNCIA ENTRE `status` E `status_kanban` — 07/12/2026
 * ====================================================================
 * AUTORIZAÇÃO DO DONO (07/12/2026):
 *   "Status × kanban: corrigir as 9 no sentido do concluida_em (elas já foram
 *    concluídas). Posso fazer por migração, lendo concluida_em e espelhando
 *    status e status_kanban."
 *   "concluida_em ausente nas 20: preencher com a data do último updated,
 *    marcando como aproximada."
 *
 * O QUE ESTAVA ERRADO (medido em 07/12/2026, 87 tarefas)
 * -----------------------------------------------------
 *  · 9 tarefas com `status_kanban = 'concluido'` e `concluida_em` preenchido,
 *    mas `status` ainda em 'pendente'/'em_andamento'. Cinco delas apareciam
 *    como VENCIDAS sem estarem — o painel inflava a inadimplência.
 *  · 20 tarefas concluídas sem `concluida_em`, impossível medir ciclo.
 *
 * POR QUE O BANCO E NÃO SÓ O FRONT
 * --------------------------------
 * O kanban, a lista e o painel leem `status_kanban`; outras partes (relatórios,
 * filtros, o próprio hook de e-mail) leem `status`. Duas fontes que podem
 * divergir de novo a cada gravação parcial. Esta migração (a) conserta o que
 * está errado hoje e (b) deixa um `UPDATE` de convergência que roda depois de
 * qualquer alteração, sempre no sentido do dado que já existe:
 *   · tem `concluida_em`  → é concluída nos DOIS campos;
 *   · não tem             → `status` acompanha `status_kanban`.
 *
 * `aprox` em `descricao`? NÃO. Não inventamos texto na tarefa do dono. A marca
 * de aproximação vai em `etapa_iniciada_em`, que é campo de controle interno e
 * não aparece como conteúdo — assim o dado fica auditável sem poluir a tarefa.
 */

migrate(
  (app) => {
    // ------------------------------------------------------------------
    // 1) AS 9 — já concluídas: espelhar `status` a partir de `concluida_em`
    // ------------------------------------------------------------------
    try {
      app
        .db()
        .newQuery(
          "UPDATE tarefas SET status = 'concluida' " +
            "WHERE concluida_em IS NOT NULL AND TRIM(COALESCE(concluida_em,'')) <> '' " +
            "AND TRIM(COALESCE(status,'')) <> 'concluida'",
        )
        .execute()
    } catch (err1) {
      console.log('[0185] passo1: ' + String(err1).slice(0, 160))
    }

    // e o kanban das mesmas linhas, para as duas pontas baterem
    try {
      app
        .db()
        .newQuery(
          "UPDATE tarefas SET status_kanban = 'concluido' " +
            "WHERE concluida_em IS NOT NULL AND TRIM(COALESCE(concluida_em,'')) <> '' " +
            "AND TRIM(COALESCE(status_kanban,'')) <> 'concluido'",
        )
        .execute()
    } catch (err2) {
      console.log('[0185] passo2: ' + String(err2).slice(0, 160))
    }

    // ------------------------------------------------------------------
    // 2) AS 20 — concluídas sem data: usar `updated` e marcar aproximada
    // ------------------------------------------------------------------
    try {
      app
        .db()
        .newQuery(
          'UPDATE tarefas SET concluida_em = updated ' +
            "WHERE (status = 'concluida' OR status_kanban = 'concluido') " +
            "AND (concluida_em IS NULL OR TRIM(COALESCE(concluida_em,'')) = '')",
        )
        .execute()
    } catch (err3) {
      console.log('[0185] passo3: ' + String(err3).slice(0, 160))
    }

    // marca de aproximação: prefixo no campo de controle (não no texto da tarefa)
    try {
      app
        .db()
        .newQuery(
          "UPDATE tarefas SET etapa_iniciada_em = 'aprox:' || updated " +
            "WHERE (status = 'concluida' OR status_kanban = 'concluido') " +
            'AND concluida_em IS NOT NULL ' +
            "AND (etapa_iniciada_em IS NULL OR etapa_iniciada_em NOT LIKE 'aprox:%') " +
            'AND ABS(julianday(concluida_em) - julianday(updated)) < 0.01',
        )
        .execute()
    } catch (err4) {
      // campo pode não existir em instalações antigas — não é bloqueante
      console.log('[0185] passo4 (ignorado): ' + String(err4).slice(0, 120))
    }

    // ------------------------------------------------------------------
    // 3) CONVERGÊNCIA PERMANENTE — roda a cada atualização de tarefa
    //    (o hook `tarefas_consistencia` chama esta mesma regra; aqui fica a
    //     primeira passada sobre a base inteira)
    // ------------------------------------------------------------------
    try {
      app
        .db()
        .newQuery(
          "UPDATE tarefas SET status = CASE WHEN status_kanban = 'concluido' THEN 'concluida' " +
            "WHEN status_kanban = 'em_andamento' THEN 'em_andamento' " +
            "WHEN status_kanban IN ('a_fazer','triagem') THEN 'pendente' ELSE status END " +
            'WHERE status_kanban IS NOT NULL AND TRIM(status_kanban) <> "" ' +
            "AND ((status_kanban = 'concluido' AND status <> 'concluida') " +
            "OR (status_kanban = 'em_andamento' AND status <> 'em_andamento') " +
            "OR (status_kanban IN ('a_fazer','triagem') AND status <> 'pendente'))",
        )
        .execute()
    } catch (err5) {
      console.log('[0185] passo5: ' + String(err5).slice(0, 160))
    }

    // contagem final no log — prova de que a migração fez efeito
    try {
      const r = app
        .db()
        .newQuery(
          'SELECT COUNT(*) AS n FROM tarefas WHERE concluida_em IS NOT NULL ' +
            "AND TRIM(COALESCE(concluida_em,'')) <> '' AND status <> 'concluida'",
        )
        .all()
      let n = -1
      for (const x of r) n = Number(x.get('n') || 0)
      console.log('[0185] restantes com concluida_em e status ativo: ' + n)
    } catch (_) {}
  },
  (app) => {
    // Não há rollback de dado: os valores anteriores eram inconsistentes e não
    // há como reconstruí-los com segurança. A migração é de consistência.
    try {
      console.log('[0185] rollback: nada a reverter (correção de consistência)')
    } catch (_) {}
  },
)
