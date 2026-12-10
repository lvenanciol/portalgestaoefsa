// ============================================================================
// SINCRONIZAÇÃO DE FORNECEDORES — SANKHYA CASAFRUTI (TGFPAR)
// ============================================================================
//
// PEDIDO DO DONO (10/12/2026): "o cadastro de fornecedores deve buscar e
// listar os existentes no banco Sankhya Casafruti por meio da tabela TGFPAR
// (CRON PARA sincronizar diariamente às 01:00h e buscar novos/diferentes
// cadastros)".
//
// FONTE: TGFPAR do banco da CASAFRUTI — que NÃO é o mesmo banco do resto do
// PGE. O X-Token da configuração `sankhya_casafruti` seleciona a base das 19
// empresas do Rio; sem ele, o gateway responde a base da Extrafruti. Por isso
// a credencial vem de `integracoes_config`, não do proxy padrão.
//
// CAMPOS CONFIRMADOS NO ERP (medidos em 10/12/2026, coluna a coluna):
//   CODPARC      chave
//   NOMEPARC     nome fantasia
//   CGC_CPF      CNPJ/CPF   ← NÃO é `CNPJ` nem `CGC` (não existem)
//   EMAIL        e-mail
//   TELEFONE     telefone (pode vir nulo)
//   FAX          usado como telefone secundário
//   ATIVO        'S' / 'N'
//   DTCAD        data de cadastro
//   FORNECEDOR   'S' filtra fornecedor
//
// Números medidos: 4.776 parceiros, 3.847 fornecedores, 3.844 ativos.
//
// O QUE O CRON FAZ
//   1. Lê os fornecedores ativos do TGFPAR em faixas (o gateway corta em
//      5.000 linhas; aqui são ~3.847, mas a faixa protege o crescimento).
//   2. Para cada CODPARC:
//        · não existe em `parceiros`  → CRIA  (origem_sankhya = 'sankhya')
//        · existe e algo mudou        → ATUALIZA nome/documento/e-mail/ativo
//        · existe e nada mudou        → só renova `sincronizado_em`
//   3. NUNCA apaga parceiro. Fornecedor que sumiu do ERP vira `ativo = false`
//      apenas se tiver sido criado pelo Sankhya — registro manual não é tocado.
//
// SEGURANÇA: rota manual é admin-only e há cron com o mesmo corpo. Nada de
// `force`/`test` no body valendo como autorização.
// ============================================================================

// ---------------------------------------------------------------------------
// Lógica compartilhada: vive DENTRO de cada callback (a VM do PocketBase
// executa callbacks em pools separados — declaração de topo não é visível).
// ---------------------------------------------------------------------------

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
      // Gateway corta em 5.000 linhas por requisição. Faixas de 3.000 por
      // CODPARC mantêm cada chamada leve e abaixo do corte.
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
          'SELECT CODPARC, NOMEPARC, CGC_CPF, EMAIL, TELEFONE, FAX, ATIVO, DTCAD ' +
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
      // Só mexe em registro criado pelo Sankhya. Registro manual nunca é
      // desativado por este processo.
      let desativados = 0
      try {
        const vistos = {}
        for (const row of todos) {
          const c = Number(row[0]) || 0
          if (c) vistos[String(c)] = 1
        }
        const doSankhya = $app.findRecordsByFilter(
          'parceiros',
          "origem_sankhya = 'sankhya' && ativo = true",
          '',
          5000,
          0,
        )
        for (const p of doSankhya) {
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

// ---------------------------------------------------------------------------
// CRON — diariamente às 01:00 (horário local do servidor)
//
// O dono pediu 01:00. Esta é a hora em que a madrugada tem menos gente usando
// o portal e o ERP está livre.
// ---------------------------------------------------------------------------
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
