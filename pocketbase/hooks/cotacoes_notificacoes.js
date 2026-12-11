// ============================================================================
// ARQUIVO INTENCIONALMENTE VAZIO
// ============================================================================
//
// As notificações de Cotações vivem em `tarefas_notificacoes.js`, junto do
// resto do sistema de alertas que JÁ é carregado pelo deploy.
//
// POR QUE MUDOU PARA LÁ (11/12/2026): o arquivo novo não era carregado — a
// cotação mudava de status e não havia sino, nem e-mail, nem log. Anexar ao
// arquivo que já roda é o caminho que funcionou duas vezes no mesmo dia.
//
// Este arquivo fica aqui apenas porque o deploy registra os hooks existentes;
// apagá-lo fez o build falhar com "file not found on pod". Não adicione
// lógica: o conteúdo real está em tarefas_notificacoes.js.
// ============================================================================
