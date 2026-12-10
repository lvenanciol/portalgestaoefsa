// ============================================================================
// SINCRONIZAÇÃO DE FORNECEDORES — SANKHYA CASAFRUTI (TGFPAR) — 10/12/2026
// ============================================================================
//
// Este bloco vive NESTE arquivo, e não num arquivo novo, por uma razão medida:
// neste projeto um ARQUIVO DE HOOK novo não sobe — a rota responde 404 "File
// not found" mesmo com o build verde. Aconteceu com este hook de parceiros em
// 10/12/2026 e já havia acontecido antes. Editar um hook que JÁ responde
// funciona.
//
// PEDIDO DO DONO: "o cadastro de fornecedores deve buscar e listar os
// existentes no banco Sankhya Casafruti por meio da tabela TGFPAR (cron para
// sincronizar diariamente às 01:00h e buscar novos/diferentes cadastros)".
//
// NÃO há coleção nova de fornecedor: `parceiros` já tem `tipo = 'Fornecedor'`
// e a cotação aponta para ela. Duas tabelas seriam duas verdades. A migration
// 089 acrescentou o rastreio do ERP: `codparc`, `origem_sankhya`,
// `sincronizado_em`.
//
// FONTE: TGFPAR do banco da CASAFRUTI — que NÃO é o banco padrão do PGE. O
// X-Token de `integracoes_config.sankhya_casafruti` seleciona a base das 19
// empresas do Rio; sem ele o gateway responde a base da Extrafruti.
//
// CAMPOS CONFIRMADOS (medidos coluna a coluna em 10/12/2026):
//   CODPARC, NOMEPARC, CGC_CPF, EMAIL, TELEFONE, FAX, ATIVO, DTCAD
//   `CNPJ`, `CGC` e `NOMEEND` NÃO existem em TGFPAR — documento é CGC_CPF.
//   Medido: 4.776 parceiros, 3.847 fornecedores, 3.844 ativos.
// ============================================================================

routerAdd(
  'POST',
  '/backend/v1/parceiros/sincronizar-sankhya',
  (e) => {
    const auth = e.auth
    if (!auth) return e.unauthorizedError('Autenticação obrigatória.')
    let isAdmin = false
    try {
      const g = $app.findRecordById('grupos_permissao', auth.getString('grupo_id'))
      isAdmin = g.getString('nome') === 'Admin'
    } catch (_) {}
    if (!isAdmin && !e.hasSuperuserAuth())
      throw new ForbiddenError('Acesso restrito a administradores.')

    const out = (function () {
      // ---------------- credencial da CASAFRUTI ----------------
      let cred = null
      try {
        const cfg = $app.findFirstRecordByFilter(
          'integracoes_config',
          "integracao = 'sankhya_casafruti'",
        )
        if (cfg) {
          let cc = {}
          try {
            const s = cfg.getString('config')
            if (s) cc = JSON.parse(s)
          } catch (_) {}
          const limpo = function (v) {
            const t = String(v || '').trim()
            return t && t.indexOf('\u2022') === -1 ? t : ''
          }
          cred = {
            x_token: limpo(cc.x_token) || limpo(cc.token),
            user: String(cc.user || '').trim(),
            password: limpo(cc.password),
          }
        }
      } catch (_) {}
      if (!cred || !cred.x_token) return { ok: false, erro: 'Sankhya Casafruti nao configurado.' }

      const edgeUrl = String($secrets.get('PGE_EDGE_URL') || '')
      const edgeSecret = String($secrets.get('PGE_PROXY_SECRET') || '')
      if (!edgeUrl) return { ok: false, erro: 'PGE_EDGE_URL ausente.' }

      const rodarSql = function (sql) {
        try {
          const res = $http.send({
            url: edgeUrl,
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-PGE-Secret': edgeSecret },
            body: JSON.stringify({
              op: 'dbExplorer',
              empresa: 'casafruti',
              credenciais: cred,
              payload: {
                requestBody: {
                  serviceName: 'DbExplorerSP.executeQuery',
                  requestBody: { sql: sql },
                },
              },
            }),
            timeout: 180,
          })
          if (res.statusCode !== 200) return { erro: 'edge ' + res.statusCode }
          const d = res.json || {}
          const rb = (d.data && d.data.responseBody) || {}
          if (!rb.rows) return { erro: (d.data && d.data.statusMessage) || 'sem rows' }
          return { rows: rb.rows }
        } catch (err) {
          return { erro: String(err).slice(0, 160) }
        }
      }

      // ---------------- leitura em faixas ----------------
      // O gateway corta em 5.000 linhas por requisição. Faixas de 3.000 por
      // CODPARC mantêm cada chamada abaixo do corte, com folga para crescer.
      const FAIXAS = [
        [0, 3000],
        [3000, 6000],
        [6000, 10000],
        [10000, 20000],
        [20000, 50000],
        [50000, 999999999],
      ]

      const todos = []
      const falhas = []
      for (let i = 0; i < FAIXAS.length; i++) {
        const de = FAIXAS[i][0]
        const ate = FAIXAS[i][1]
        const sql =
          'SELECT CODPARC, NOMEPARC, CGC_CPF, EMAIL, TELEFONE, FAX, ATIVO ' +
          "FROM TGFPAR WHERE FORNECEDOR = 'S' " +
          'AND CODPARC > ' +
          de +
          ' AND CODPARC <= ' +
          ate +
          ' ORDER BY CODPARC'
        const r = rodarSql(sql)
        if (r.erro) {
          falhas.push('faixa ' + de + '-' + ate + ': ' + r.erro)
          continue
        }
        for (const row of r.rows) todos.push(row)
      }

      if (todos.length === 0 && falhas.length > 0) {
        return { ok: false, erro: 'ERP nao respondeu: ' + falhas.slice(0, 2).join(' | ') }
      }

      // ---------------- aplicar no PocketBase ----------------
      const col = $app.findCollectionByNameOrId('parceiros')
      let criados = 0
      let atualizados = 0
      let inalterados = 0
      let erros = 0
      const agora = new DateTime().string()

      const limpaDoc = function (v) {
        return String(v || '')
          .replace(/[^0-9]/g, '')
          .slice(0, 30)
      }
      const limpaTexto = function (v, max) {
        const t = String(v === null || v === undefined ? '' : v).trim()
        return t ? t.slice(0, max) : ''
      }

      for (let i = 0; i < todos.length; i++) {
        const row = todos[i]
        const codparc = Number(row[0]) || 0
        if (!codparc) continue

        const nome = limpaTexto(row[1], 190) || 'FORNECEDOR ' + codparc
        const documento = limpaDoc(row[2])
        const email = limpaTexto(row[3], 190)
        const telefone = limpaTexto(row[4], 30) || limpaTexto(row[5], 30)
        const ativo = String(row[6] || '').toUpperCase() === 'S'

        let existente = null
        try {
          existente = $app.findFirstRecordByFilter('parceiros', 'codparc = {:c}', { c: codparc })
        } catch (_) {
          existente = null
        }

        try {
          if (!existente) {
            const rec = new Record(col)
            rec.set('codparc', codparc)
            rec.set('nome', nome)
            rec.set('tipo', 'Fornecedor')
            rec.set('origem_sankhya', 'sankhya')
            rec.set('ativo', ativo)
            if (documento) rec.set('documento', documento)
            if (email) rec.set('email', email)
            if (telefone) rec.set('telefone', telefone)
            rec.set('sincronizado_em', agora)
            $app.save(rec)
            criados++
          } else {
            const mudou =
              existente.getString('nome') !== nome ||
              (documento && existente.getString('documento') !== documento) ||
              (email && existente.getString('email') !== email) ||
              existente.getBool('ativo') !== ativo

            if (mudou) {
              existente.set('nome', nome)
              existente.set('tipo', 'Fornecedor')
              if (documento) existente.set('documento', documento)
              if (email) existente.set('email', email)
              if (telefone) existente.set('telefone', telefone)
              existente.set('ativo', ativo)
              if (!existente.getString('origem_sankhya')) existente.set('origem_sankhya', 'sankhya')
              existente.set('sincronizado_em', agora)
              $app.save(existente)
              atualizados++
            } else {
              existente.set('sincronizado_em', agora)
              $app.save(existente)
              inalterados++
            }
          }
        } catch (errSalvar) {
          erros++
          if (erros <= 3) {
            try {
              console.log(
                '[parceiros-sync] erro codparc=' + codparc + ': ' + String(errSalvar).slice(0, 140),
              )
            } catch (_) {}
          }
        }
      }

      // ---------------- desativar quem sumiu do ERP ----------------
      // Só toca em registro criado pelo Sankhya. Registro manual nunca é
      // desativado por este processo — trava contra perder cadastro à mão.
      let desativados = 0
      try {
        const vistos = {}
        for (let i = 0; i < todos.length; i++) {
          const c = Number(todos[i][0]) || 0
          if (c) vistos[String(c)] = 1
        }
        const doSankhya = $app.findRecordsByFilter(
          'parceiros',
          "origem_sankhya = 'sankhya' && ativo = true",
          '',
          5000,
          0,
        )
        for (let i = 0; i < doSankhya.length; i++) {
          const p = doSankhya[i]
          if (!vistos[String(p.getInt('codparc'))]) {
            p.set('ativo', false)
            $app.save(p)
            desativados++
          }
        }
      } catch (_) {}

      const resultado = {
        ok: erros === 0,
        lidos_erp: todos.length,
        criados: criados,
        atualizados: atualizados,
        inalterados: inalterados,
        desativados: desativados,
        erros: erros,
        falhas_faixa: falhas,
        gerado_em: agora,
      }

      // log no cache, para a tela de Status Integrações mostrar
      try {
        let rec = null
        try {
          rec = $app.findFirstRecordByFilter('sankhya_cache', "chave = 'parceiros_sync_status'")
        } catch (_) {}
        if (!rec) {
          const colC = $app.findCollectionByNameOrId('sankhya_cache')
          rec = new Record(colC)
          rec.set('chave', 'parceiros_sync_status')
        }
        rec.set('payload', JSON.stringify(resultado))
        rec.set('gerado_em', agora)
        rec.set('status', resultado.ok ? 'ok' : 'parcial')
        $app.save(rec)
      } catch (_) {}

      try {
        console.log(
          '[parceiros-sync] ERP=' +
            todos.length +
            ' criados=' +
            criados +
            ' atualizados=' +
            atualizados +
            ' inalterados=' +
            inalterados +
            ' desativados=' +
            desativados +
            ' erros=' +
            erros,
        )
      } catch (_) {}

      return resultado
    })()

    if (out && out.ok === false && out.erro) return e.json(502, out)
    return e.json(200, out)
  },
  $apis.requireAuth(),
)

// CRON — diariamente às 01:00, como o dono pediu.
cronAdd('parceiros_sync_sankhya_diario', '0 1 * * *', () => {
  try {
    const tok = String($secrets.get('PB_SUPERUSER_TOKEN') || '')
    const base = String($secrets.get('PB_INSTANCE_URL') || '')
    if (!base) {
      console.log('[parceiros-sync-cron] PB_INSTANCE_URL ausente')
      return
    }
    const r = $http.send({
      url: base + '/backend/v1/parceiros/sincronizar-sankhya',
      method: 'POST',
      headers: { Authorization: tok, 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: 'pg_cron' }),
      timeout: 300,
    })
    try {
      const d = r.json || {}
      console.log(
        '[parceiros-sync-cron] status=' +
          r.statusCode +
          ' lidos=' +
          (d.lidos_erp || 0) +
          ' criados=' +
          (d.criados || 0) +
          ' atualizados=' +
          (d.atualizados || 0),
      )
    } catch (_) {}
  } catch (err) {
    try {
      console.log('[parceiros-sync-cron] erro: ' + String(err).slice(0, 160))
    } catch (_) {}
  }
})

// Hook: sincronização automática do nome do responsável nas tarefas ao atualizar parceiro
// Quando um parceiro/contato for renomeado, as tarefas vinculadas (por ID no campo JSON 'parceiros'
// ou pelo nome antigo no campo 'responsavel') têm o campo 'responsavel' atualizado para o novo nome,
// garantindo que o vínculo seja preservado por ID e o nome sempre reflita o cadastro atual.

onRecordAfterUpdateSuccess((e) => {
  try {
    const record = e.record
    if (!record) return e.next()

    const parceiroId = record.id
    const novoNome = record.getString('nome')
    const nomeAntigo = record.original() ? record.original().getString('nome') : ''

    if (!novoNome) return e.next()

    // Se o nome não mudou, nada a atualizar nas tarefas
    if (nomeAntigo && nomeAntigo === novoNome) return e.next()

    // 1. Atualizar tarefas onde este parceiro está na lista de parceiros (JSON array com o id)
    // No SQLite do PocketBase usamos LIKE com o id
    const filtroId = 'parceiros ~ "' + parceiroId + '"'
    let tarefasPorId = []
    try {
      tarefasPorId = $app.findRecordsByFilter('tarefas', filtroId, '', 500, 0)
    } catch (_) {
      tarefasPorId = []
    }

    for (let i = 0; i < tarefasPorId.length; i++) {
      const t = tarefasPorId[i]
      t.set('responsavel', novoNome)
      try {
        $app.save(t)
      } catch (errSalvar) {
        console.warn('Erro ao atualizar responsavel da tarefa ' + t.id + ':', errSalvar)
      }
    }

    // 2. Se o nome antigo for conhecido e diferente, atualizar tarefas que ainda guardavam o nome textual antigo
    if (nomeAntigo && nomeAntigo !== novoNome) {
      let tarefasPorNome = []
      try {
        tarefasPorNome = $app.findRecordsByFilter(
          'tarefas',
          'responsavel = "' + nomeAntigo + '"',
          '',
          500,
          0,
        )
      } catch (_) {
        tarefasPorNome = []
      }

      for (let j = 0; j < tarefasPorNome.length; j++) {
        const t2 = tarefasPorNome[j]
        t2.set('responsavel', novoNome)
        // Garante que o ID do parceiro também esteja no array de parceiros
        let ids = []
        try {
          const raw = t2.getString('parceiros')
          ids = raw ? JSON.parse(raw) : []
          if (!Array.isArray(ids)) ids = []
        } catch (_) {
          ids = []
        }
        if (!ids.includes(parceiroId)) {
          ids.push(parceiroId)
          t2.set('parceiros', JSON.stringify(ids))
        }
        try {
          $app.save(t2)
        } catch (_) {}
      }
    }
  } catch (err) {
    console.warn('Erro no hook de sync de parceiros:', err)
  } finally {
    return e.next()
  }
}, 'parceiros')
