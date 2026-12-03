// ============================================================================
// FONTE ÚNICA DAS REGRAS DE ACESSO DE TAREFAS — 03/12/2026
//
// POR QUE ESTE ARQUIVO EXISTE
// ---------------------------
// A regra de `tarefas` e a de `tarefas_chat` divergiram DUAS vezes:
//
//   · migração 0138 — reescreveu `tarefas` com o critério de parceiro e
//     deixou o chat com a regra antiga;
//   · 03/12/2026 — o chat não tinha o critério de parceiro, e o usuário
//     "[ FBX ] Tiago" via a tarefa e não conseguia comentar nela
//     (400: Failed to create record).
//
// Cada vez que eu corrigia uma coleção, a outra ficava para trás porque a
// mesma expressão estava escrita em dois lugares — e a segunda cópia sempre
// é a que se esquece.
//
// COMO RESOLVE
// ------------
// A expressão é montada AQUI, uma vez, e aplicada às duas coleções. Corrigir
// o critério em um lugar corrige os dois. O arquivo roda no boot do backend e
// é idempotente: reaplicar não muda nada se as regras já estão certas.
//
// CRITÉRIO (o mesmo para ver, comentar, editar e apagar)
//   responsável na lista  ||  criador  ||  parceiro vinculado  ||  Admin
//
// O `@request.auth.grupo_id` é comparado pelo ID do grupo (não pelo nome):
// é campo direto do usuário e resolve de forma confiável em regra de acesso,
// inclusive dentro de uma relação (`tarefa`), diferente de `grupo_id.nome`.
// ============================================================================

/**
 * Descobre o id do grupo Admin pelo nome.
 * Devolve '' quando não existe grupo Admin no sistema.
 */
function idGrupoAdmin() {
  try {
    const direto = $app.findFirstRecordByFilter('grupos_permissao', 'nome = "Admin"')
    if (direto) return String(direto.id)
  } catch (_) {}
  try {
    const todos = $app.findRecordsByFilter('grupos_permissao', 'id != ""', '', 200, 0)
    for (const g of todos) {
      const n = String(g.getString('nome') || '')
        .trim()
        .toLowerCase()
      if (n === 'admin') return String(g.id)
    }
  } catch (_) {}
  return ''
}

/**
 * Monta a regra. `prefixo` é o caminho até a tarefa:
 *   · 'tarefas'      → a própria linha  (sem prefixo)
 *   · 'tarefas_chat' → através da relação `tarefa`
 *
 * O segundo caso exige `tarefa != ""` para a relação existir.
 */
function montarRegra(prefixo) {
  const gid = idGrupoAdmin()
  const p = prefixo ? prefixo + '.' : ''
  const exigencia = prefixo ? 'tarefa != "" && ' : ''
  const admin = gid ? '@request.auth.grupo_id = "' + gid + '"' : 'false'

  return (
    '@request.auth.id != "" && ' +
    exigencia +
    '(' +
    p +
    'responsaveis_ids.id ?= @request.auth.id || ' +
    p +
    'criado_por = @request.auth.email || ' +
    '(' +
    p +
    'parceiros != null && ' +
    p +
    'parceiros != "" && ' +
    p +
    'parceiros ~ @request.auth.parceiro_id) || ' +
    admin +
    ')'
  )
}

/** Aplica a MESMA expressão nas cinco regras de uma coleção. */
function aplicarRegras(nomeColecao, prefixo) {
  try {
    const col = $app.findCollectionByNameOrId(nomeColecao)
    if (!col) return false
    const regra = montarRegra(prefixo)
    col.listRule = regra
    col.viewRule = regra
    col.createRule = regra
    col.updateRule = regra
    col.deleteRule = regra
    $app.save(col)
    return true
  } catch (err) {
    try {
      console.log('[regras-tarefas] ' + nomeColecao + ': ' + String(err).slice(0, 160))
    } catch (_) {}
    return false
  }
}

// ---------------------------------------------------------------------------
// APLICA NO BOOT DO BACKEND
//
// Roda uma vez a cada start. Se as regras já estão iguais, `$app.save` grava
// o mesmo conteúdo — custo desprezível e nenhum efeito colateral.
// ---------------------------------------------------------------------------
aplicarRegras('tarefas', '')
aplicarRegras('tarefas_chat', 'tarefa')

try {
  console.log('[regras-tarefas] regras aplicadas em tarefas e tarefas_chat')
} catch (_) {}
