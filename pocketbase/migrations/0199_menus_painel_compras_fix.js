/// <reference path="../pb_data/types.d.ts" />
// ============================================================================
// 0199 — PAINEL DE COMPRAS NO MENU (correção da 0196)
//
// A 0196 FALHOU e não criou nada: ela supôs `pai_id` em `menus`, e a coleção
// NÃO tem esse campo — tem `secao` (texto) e `ordem` (int). A migração
// registrou `applied` mesmo assim, porque o erro foi capturado num try/catch.
// Lição já conhecida deste projeto: migração "applied" não prova efeito;
// conferir o registro criado.
//
// Esta versão copia a SEÇÃO do item /cotacoes e entra na ordem seguinte, e
// confere no fim que o registro existe — se não existir, registra o motivo no
// log em vez de silenciar.
// ============================================================================
migrate(
  (app) => {
    // já existe? não duplica
    try {
      const ja = app.findFirstRecordByFilter('menus', 'rota = "/painel-compras"')
      if (ja) {
        console.log('[menus] /painel-compras já existe: ' + ja.getString('titulo'))
        return
      }
    } catch (_) {
      /* não existe */
    }

    // referência: o item de Cotações (mesma seção, ordem seguinte)
    let secao = ''
    let ordem = 1
    try {
      const ref = app.findFirstRecordByFilter('menus', 'rota = "/cotacoes"')
      secao = String(ref.getString('secao') || '')
      ordem = (ref.getInt('ordem') || 0) + 1
      console.log('[menus] referência /cotacoes secao=' + secao + ' ordem=' + ordem)
    } catch (err) {
      console.log('[menus] sem /cotacoes: ' + String(err).slice(0, 120))
    }
    if (!secao) secao = 'OPERACAO'

    const col = app.findCollectionByNameOrId('menus')
    const r = new Record(col)
    r.set('titulo', 'Painel de Compras')
    r.set('rota', '/painel-compras')
    r.set('secao', secao)
    r.set('icone', 'bar-chart-3')
    r.set('ordem', ordem)
    r.set('ativo', true)
    app.save(r)

    // PROVA de efeito dentro da própria migração
    try {
      const criado = app.findFirstRecordByFilter('menus', 'rota = "/painel-compras"')
      console.log(
        '[menus] criado: ' +
          criado.getString('titulo') +
          ' secao=' +
          criado.getString('secao') +
          ' ordem=' +
          criado.getInt('ordem') +
          ' ativo=' +
          criado.getBool('ativo'),
      )
    } catch (err) {
      console.log('[menus] ERRO: registro não encontrado após salvar: ' + String(err).slice(0, 120))
    }
  },
  (app) => {
    try {
      const r = app.findFirstRecordByFilter('menus', 'rota = "/painel-compras"')
      app.delete(r)
    } catch (_) {}
  },
)
