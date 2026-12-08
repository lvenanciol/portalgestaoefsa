/// <reference path="../pb_data/types.d.ts" />

// ============================================================================
// AUDITORIA DE TAREFAS + DIAS EM ATRASO (23/11/2026)
//
// ARQUITETURA — descoberta por MEDIÇÃO neste JSVM (não por suposição):
//   · `onRecordBeforeUpdateRequest` / `onRecordUpdateRequest`  → DISPARAM
//   · `onRecordAfterUpdateSuccess` / `...AfterUpdateRequest`   → NÃO disparam
//     (log level 4: "hook handler can finish without calling e.next()")
// Por isso a gravação do evento acontece no **UpdateRequest**, que é o único
// ponto comprovado. `e.next()` no fim, sempre, para não engolir a request.
//
// RESPONSABILIDADES:
//   1. `dias_atraso` calculado AQUI (backend) — a tela nunca recalcula.
//   2. Evento append-only por alteração relevante, com autor, timestamp,
//      origem e o par valor anterior → valor novo.
//   3. `etapa_iniciada_em` / `concluida_em` carimbados na transição.
//
// Toda a lógica fica INLINE: no JSVM uma função declarada no topo do arquivo
// não é visível dentro do callback ("Hook scoping error").
// ============================================================================

onRecordUpdateRequest((e) => {
  try {
    const rec = e.record
    const orig = rec.original()

    // ================= 1. dias em atraso (backend) =================
    const prazo = rec.getString('prazo')
    const etapa = rec.getString('status_kanban')
    if (prazo && etapa !== 'concluido') {
      const dtP = new Date(prazo)
      const hj = new Date()
      const diaP = new Date(dtP.getFullYear(), dtP.getMonth(), dtP.getDate())
      const diaH = new Date(hj.getFullYear(), hj.getMonth(), hj.getDate())
      const dias = Math.round((diaH.getTime() - diaP.getTime()) / 86400000)
      rec.set('dias_atraso', dias > 0 ? dias : 0)
    } else {
      rec.set('dias_atraso', 0)
    }

    // ================= 2. autor do evento =================
    let autorId = ''
    let autorNome = ''
    let autorArea = ''
    try {
      const auth = e.auth
      if (auth) {
        autorId = String(auth.id || '')
        autorNome = String(
          auth.getString('name') || auth.getString('nome') || auth.getString('email') || '',
        )
        autorArea = String(auth.getString('area') || '')
      }
    } catch (_a) {}
    if (!autorNome) {
      autorNome = String(rec.getString('responsavel') || 'Sistema')
      autorId = ''
      autorArea = ''
    }

    // ATENÇÃO: em `onRecord*Request` o global é `$app` (não `app`, que só
    // existe nos `*Success`). Usar `app` aqui deu "app is not defined".
    const colEv = $app.findCollectionByNameOrId('tarefas_eventos')
    const grava = function (tipo, descricao, de, para, direcao, vAnt, vNov) {
      try {
        const ev = new Record(colEv)
        ev.set('tarefa_id', String(rec.id))
        ev.set('tipo', tipo)
        ev.set('descricao', String(descricao || '').slice(0, 500))
        ev.set('de', String(de || '').slice(0, 100))
        ev.set('para', String(para || '').slice(0, 100))
        ev.set('direcao', direcao || '')
        ev.set('autor_id', autorId)
        ev.set('autor_nome', autorNome)
        ev.set('autor_area', autorArea)
        ev.set('origem', 'web')
        if (vAnt !== undefined && vAnt !== null) ev.set('valor_anterior', vAnt)
        if (vNov !== undefined && vNov !== null) ev.set('valor_novo', vNov)
        $app.save(ev)
        try {
          console.log('[audit] evento ' + tipo + ' gravado em ' + rec.id)
        } catch (_l) {}
      } catch (errG) {
        try {
          console.log('[audit] ERRO ao gravar ' + tipo + ': ' + String(errG).slice(0, 120))
        } catch (_l) {}
      }
    }

    if (!orig) {
      e.next()
      return
    }

    // ================= 3. ETAPA =================
    const ORDEM = ['triagem', 'a_fazer', 'em_andamento', 'bloqueado', 'concluido']
    const ROT = {
      triagem: 'Triagem',
      a_fazer: 'A Fazer',
      em_andamento: 'Andamento',
      bloqueado: 'Bloqueado',
      concluido: 'Concluído',
    }
    const rot = function (k) {
      return ROT[k] || k || '—'
    }
    const etapaAnt = orig.getString('status_kanban')
    const etapaNov = rec.getString('status_kanban')
    if (etapaNov && etapaNov !== etapaAnt) {
      const iA = ORDEM.indexOf(etapaAnt)
      const iN = ORDEM.indexOf(etapaNov)
      const direcao = iN >= 0 && iA >= 0 && iN < iA ? 'retrocesso' : 'avanco'
      let desc = 'Etapa alterada de ' + rot(etapaAnt) + ' para ' + rot(etapaNov)
      if (direcao === 'retrocesso') desc += ' · retrocesso'
      grava('etapa', desc, etapaAnt, etapaNov, direcao, etapaAnt, etapaNov)
      if (etapaAnt === 'concluido') {
        grava(
          'reabertura',
          'Tarefa reaberta a partir de Concluído',
          'concluido',
          etapaNov,
          'retrocesso',
          etapaAnt,
          etapaNov,
        )
      }
      // carimbos
      rec.set('etapa_iniciada_em', new Date().toISOString())
      if (etapaNov === 'concluido') rec.set('concluida_em', new Date().toISOString())
      else if (etapaAnt === 'concluido') rec.set('concluida_em', '')
    }

    // ================= 4. PRAZO =================
    const fData = function (s) {
      if (!s) return '—'
      const d = new Date(s)
      const p = function (n) {
        return String(n).padStart(2, '0')
      }
      return p(d.getUTCDate()) + '/' + p(d.getUTCMonth() + 1) + '/' + d.getUTCFullYear()
    }
    const prazoAnt = orig.getString('prazo')
    const prazoNov = rec.getString('prazo')
    if (prazoNov !== prazoAnt) {
      grava(
        'prazo',
        'Prazo alterado de ' + fData(prazoAnt) + ' para ' + fData(prazoNov),
        fData(prazoAnt),
        fData(prazoNov),
        '',
        prazoAnt,
        prazoNov,
      )
    }

    // ================= 5. CONTEÚDO =================
    if (orig.getString('descricao') !== rec.getString('descricao')) {
      grava(
        'conteudo',
        'Descrição atualizada',
        '',
        '',
        '',
        orig.getString('descricao'),
        rec.getString('descricao'),
      )
    }
    if (orig.getString('titulo') !== rec.getString('titulo')) {
      grava(
        'conteudo',
        'Título atualizado',
        orig.getString('titulo'),
        rec.getString('titulo'),
        '',
        orig.getString('titulo'),
        rec.getString('titulo'),
      )
    }

    // ================= 6. ENTREGÁVEL (nova versão) =================
    const entAnt = JSON.stringify(orig.get('entregavel') || null)
    const entNov = JSON.stringify(rec.get('entregavel') || null)
    if (entAnt !== entNov) {
      let versao = 1
      try {
        const pkt = rec.get('entregavel')
        if (pkt && pkt.versao) versao = Number(pkt.versao)
      } catch (_v) {}
      grava(
        'entregavel',
        'Entregável editado para a versão ' + versao,
        '',
        '',
        '',
        JSON.parse(entAnt || 'null'),
        JSON.parse(entNov || 'null'),
      )
    }

    // ================= 7. RESPONSÁVEL =================
    if (orig.getString('responsavel') !== rec.getString('responsavel')) {
      grava(
        'responsavel',
        'Responsável alterado',
        orig.getString('responsavel'),
        rec.getString('responsavel'),
        '',
        orig.getString('responsavel'),
        rec.getString('responsavel'),
      )
    }
  } catch (errT) {
    try {
      console.log('[audit] ERRO geral: ' + String(errT).slice(0, 150))
    } catch (_l) {}
  } finally {
    e.next()
  }
}, 'tarefas')

// ---------------------------------------------------------------------------
// CRIAÇÃO — mesmo padrão comprovado
// ---------------------------------------------------------------------------
onRecordCreateRequest((e) => {
  try {
    const rec = e.record
    let autorNome = String(rec.getString('responsavel') || 'Sistema')
    let autorId = ''
    let autorArea = ''
    try {
      const auth = e.auth
      if (auth) {
        autorId = String(auth.id || '')
        autorNome = String(
          auth.getString('name') || auth.getString('nome') || auth.getString('email') || autorNome,
        )
        autorArea = String(auth.getString('area') || '')
      }
    } catch (_a) {}

    /**
     * ID VAZIO NA CRIAÇÃO — `tarefa_id: cannot be blank` (08/12/2026)
     * ==============================================================
     * MEDIDO no log de produção, ao duplicar uma tarefa:
     *   [audit] ERRO criacao: GoError: tarefa_id: cannot be blank.
     *
     * CAUSA: em `onRecordCreateRequest` o `rec.id` AINDA ESTÁ VAZIO — o
     * PocketBase só gera o id ao salvar o registro, que acontece em
     * `e.next()`. Eu tentava gravar a trilha ANTES disso.
     *
     * O `try/catch` engolia o erro, então a trilha simplesmente não era
     * registrada na criação — e o "Something went wrong" que o dono viu vinha
     * de outro hook do mesmo evento, também disparado nesse ponto.
     *
     * CORREÇÃO: gero o id aqui mesmo (`$security.randomString`) e devolvo em
     * `rec.set('id', ...)`, de modo que a trilha, o sino e a tarefa usem o
     * MESMO id.
     */
    /**
     * ID NO FORMATO DO POCKETBASE — 08/12/2026
     * ========================================
     * MEDIDO: `$security.randomString(15)` gera letras MAIÚSCULAS e alguns
     * caracteres que o PocketBase recusa como id. O resultado era
     *   HTTP 400 · data.id = { code: "validation_invalid_format" }
     * ou seja, o MEU hook derrubava a criação da tarefa — era ESTE o
     * "Something went wrong" que o dono viu ao duplicar.
     *
     * O id padrão do PocketBase é 15 caracteres de `a-z0-9` no alfabeto
     * `abcdefghijklmnopqrstuvwxyz0123456789`. Gero com esse alfabeto.
     */
    if (!rec.id) {
      try {
        const ALFA = 'abcdefghijklmnopqrstuvwxyz0123456789'
        let novoId = ''
        for (let k = 0; k < 15; k++) {
          novoId += ALFA.charAt(Math.floor(Math.random() * ALFA.length))
        }
        rec.set('id', novoId)
      } catch (_id) {}
    }

    const colEv = $app.findCollectionByNameOrId('tarefas_eventos')
    const ev = new Record(colEv)
    ev.set('tarefa_id', String(rec.id))
    ev.set('tipo', 'criacao')
    ev.set('descricao', 'Tarefa criada')
    ev.set('autor_id', autorId)
    ev.set('autor_nome', autorNome)
    ev.set('autor_area', autorArea)
    ev.set('origem', 'web')
    ev.set('valor_novo', {
      titulo: rec.getString('titulo'),
      prazo: rec.getString('prazo'),
    })
    $app.save(ev)
    try {
      console.log('[audit] evento criacao gravado em ' + rec.id)
    } catch (_l) {}
  } catch (errC) {
    try {
      console.log('[audit] ERRO criacao: ' + String(errC).slice(0, 120))
    } catch (_l) {}
  } finally {
    e.next()
  }
}, 'tarefas')

// ---------------------------------------------------------------------------
// EXCLUSÃO — snapshot do estado anterior (a trilha sobrevive ao registro)
// ---------------------------------------------------------------------------
onRecordDeleteRequest((e) => {
  try {
    const rec = e.record
    let autorNome = 'Sistema'
    let autorId = ''
    let autorArea = ''
    try {
      const auth = e.auth
      if (auth) {
        autorId = String(auth.id || '')
        autorNome = String(
          auth.getString('name') || auth.getString('nome') || auth.getString('email') || autorNome,
        )
        autorArea = String(auth.getString('area') || '')
      }
    } catch (_a) {}

    const colEv = $app.findCollectionByNameOrId('tarefas_eventos')
    const ev = new Record(colEv)
    ev.set('tarefa_id', String(rec.id))
    ev.set('tipo', 'exclusao')
    ev.set('descricao', 'Tarefa excluída · "' + String(rec.getString('titulo')).slice(0, 120) + '"')
    ev.set('autor_id', autorId)
    ev.set('autor_nome', autorNome)
    ev.set('autor_area', autorArea)
    ev.set('origem', 'web')
    ev.set('valor_anterior', {
      titulo: rec.getString('titulo'),
      descricao: rec.getString('descricao'),
      prazo: rec.getString('prazo'),
      status_kanban: rec.getString('status_kanban'),
      prioridade: rec.getString('prioridade_p'),
      entregavel: rec.get('entregavel'),
    })
    $app.save(ev)
    try {
      console.log('[audit] evento exclusao gravado em ' + rec.id)
    } catch (_l) {}
  } catch (errD) {
    try {
      console.log('[audit] ERRO exclusao: ' + String(errD).slice(0, 120))
    } catch (_l) {}
  } finally {
    e.next()
  }
}, 'tarefas')
