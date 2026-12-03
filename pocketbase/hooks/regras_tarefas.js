// ============================================================================
// FONTE ÚNICA DAS REGRAS DE ACESSO DE TAREFAS — 03/12/2026 (v2)
//
// POR QUE ESTE ARQUIVO EXISTE
// ---------------------------
// A regra de `tarefas` e a de `tarefas_chat` divergiram DUAS vezes:
//   · 0138 — reescreveu `tarefas` e deixou o chat para trás;
//   · 03/12 — o chat sem o critério de parceiro (usuário FBX Tiago).
// A expressão vivia em dois lugares, e a segunda cópia é a que se esquece.
//
// FURO GRAVE CORRIGIDO AQUI (v2)
// ------------------------------
// MEDIDO no ambiente interno:
//
//     parceiros ~ ""                 →  67 tarefas   ← qualquer usuário
//     parceiros ~ "<id real>"        →  11 tarefas   ← o certo
//
// O operador `~` é LIKE. Com `@request.auth.parceiro_id` VAZIO (usuário que
// não é parceiro — o caso da maioria do RH/Financeiro), a expressão vira
// `LIKE '%%'`, que casa com QUALQUER tarefa que tenha o campo `parceiros`
// preenchido. Resultado: um usuário sem vínculo NENHUM lia e EDITAVA 67 das
// 93 tarefas.
//
// A guarda `parceiros != ""` que existia protegia o lado da TAREFA (tarefa sem
// parceiro), não o lado do USUÁRIO. Faltava o espelho:
//
//     @request.auth.parceiro_id != ""
//
// Sem ela o critério de parceiro é uma porta aberta, não uma restrição.
//
// CRITÉRIO (mesmo para ver, comentar, editar e apagar)
//   1. Admin                      → tudo
//   2. responsável na lista       → a tarefa dele
//   3. criador                    → a que ele criou
//   4. parceiro vinculado         → SOMENTE se o usuário TEM parceiro
// ============================================================================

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
 *   · ''               → a própria linha (coleção `tarefas`)
 *   · 'tarefa'         → através da relação (coleção `tarefas_chat`)
 */
function montarRegra(prefixo) {
  const gid = idGrupoAdmin()
  const p = prefixo ? prefixo + '.' : ''
  const exigencia = prefixo ? 'tarefa != "" && ' : ''
  const admin = gid ? '@request.auth.grupo_id = "' + gid + '"' : 'false'

  /**
   * CRITÉRIO DE PARCEIRO COM AS DUAS GUARDAS.
   * A segunda (`@request.auth.parceiro_id != ""`) é a que fecha o furo:
   * sem ela, usuário sem parceiro casa com tudo por causa do LIKE '%%'.
   */
  const parceiro =
    '@request.auth.parceiro_id != "" && ' +
    p +
    'parceiros != null && ' +
    p +
    'parceiros != "" && ' +
    p +
    'parceiros ~ @request.auth.parceiro_id'

  return (
    '@request.auth.id != "" && ' +
    exigencia +
    '(' +
    p +
    'responsaveis_ids.id ?= @request.auth.id || ' +
    p +
    'criado_por = @request.auth.email || ' +
    '(' +
    parceiro +
    ') || ' +
    admin +
    ')'
  )
}

function aplicarRegras(nomeColecao, prefixo) {
  try {
    const col = $app.findCollectionByNameOrId(nomeColecao)
    if (!col) return false
    const regra = montarRegra(prefixo)
    col.listRule = regra
    col.viewRule = regra
    col.updateRule = regra
    col.deleteRule = regra
    /**
     * CRIAÇÃO — decisão do dono (03/12/2026, opção A):
     * "qualquer usuário autenticado pode criar tarefa; a restrição vale para
     * ver/editar/apagar depois".
     *
     * Na CRIAÇÃO o critério completo é impossível de satisfazer: no instante
     * do INSERT o `responsaveis_ids` ainda está vazio, então ninguém é
     * responsável daquilo que está criando (medido: 400 para o próprio
     * responsável). Por isso o create fica aberto em `tarefas`.
     *
     * No `tarefas_chat` o create CONTINUA com o critério completo — comentar
     * exige alcançar a tarefa pai, e a tarefa já existe nesse momento.
     */
    col.createRule = prefixo ? regra : "@request.auth.id != ''"
    $app.save(col)
    return true
  } catch (err) {
    try {
      console.log('[regras-tarefas] ' + nomeColecao + ': ' + String(err).slice(0, 160))
    } catch (_) {}
    return false
  }
}

aplicarRegras('tarefas', '')
aplicarRegras('tarefas_chat', 'tarefa')

try {
  console.log('[regras-tarefas] regras aplicadas (v2 — guarda de parceiro_id)')
} catch (_) {}
