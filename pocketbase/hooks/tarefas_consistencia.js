// ============================================================================
// TAREFAS — CONSISTÊNCIA `status` × `status_kanban` (07/12/2026)
// ============================================================================
// MEDIDO: 9 tarefas com `status_kanban='concluido'` e `concluida_em` preenchido
// mas `status` ainda ativo. O kanban, a lista e o painel leem `status_kanban`;
// relatórios e o hook de e-mail leem `status`. Duas fontes que divergem quando
// a gravação é parcial (ex.: PATCH só com `status_kanban`).
//
// REGRA (no sentido do dado que já existe):
//   · tarefa tem `concluida_em`  → concluída nos DOIS campos;
//   · senão                      → `status` acompanha `status_kanban`.
//
// Correção no BANCO, não no front: assim vale para qualquer caminho de escrita
// (kanban, modal, app, API, importação), não só para a tela que eu lembrar.
//
// RUNTIME: `onRecordAfterUpdateSuccess` NÃO dispara neste PocketBase (medido
// 24/11). O que funciona é `onRecordUpdateRequest` com `e.next()` no finally.
// ============================================================================

onRecordUpdateRequest((e) => {
  try {
    var t = e.record
    if (t) {
      var kb = String(t.getString('status_kanban') || '')
        .trim()
        .toLowerCase()
      var st = String(t.getString('status') || '')
        .trim()
        .toLowerCase()
      var cem = String(t.getString('concluida_em') || '').trim()

      // 1) `concluida_em` manda: se existe, a tarefa está concluída.
      if (cem) {
        if (st !== 'concluida') t.set('status', 'concluida')
        if (kb !== 'concluido') t.set('status_kanban', 'concluido')
      } else if (kb === 'concluido') {
        // 2) kanban concluído sem data: grava a data agora (não deixa órfão).
        try {
          t.set('concluida_em', new DateTime().string())
        } catch (_) {}
        if (st !== 'concluida') t.set('status', 'concluida')
      } else if (kb === 'em_andamento') {
        if (st !== 'em_andamento') t.set('status', 'em_andamento')
      } else if (kb === 'a_fazer' || kb === 'triagem') {
        if (st !== 'pendente') t.set('status', 'pendente')
        // saiu de concluído: limpa a data para não voltar a concluir sozinho
        if (st === 'concluida') {
          try {
            t.set('concluida_em', '')
          } catch (_) {}
        }
      }
    }
  } catch (err) {
    // nunca bloquear a gravação por causa da consistência
    try {
      console.log('[consistencia] ' + String(err).slice(0, 160))
    } catch (_) {}
  } finally {
    e.next()
  }
}, 'tarefas')
