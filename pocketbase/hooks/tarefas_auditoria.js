/// <reference path="../pb_data/types.d.ts" />

// ============================================================================
// AUDITORIA DE TAREFAS + DIAS EM ATRASO (23/11/2026)
//
// DUAS RESPONSABILIDADES, e só estas:
//   1. Registrar evento append-only a cada alteração relevante de `tarefas`
//      (etapa, prazo, conteúdo, entregável, requisito, responsável, criação,
//      reabertura, exclusão).
//   2. Calcular `dias_atraso` no BACKEND e gravar no registro — a tela nunca
//      recalcula (regra do prompt).
//
// Toda a lógica fica INLINE dentro do callback: no JSVM do PocketBase uma
// função declarada no topo do arquivo NÃO é visível dentro do hook
// ("Hook scoping error" — lição de 19/11).
// ============================================================================

// ---------------------------------------------------------------------------
// Ao SALVAR uma tarefa: calcula dias_atraso, carimba etapa_iniciada_em e grava
// o evento correspondente.
// ---------------------------------------------------------------------------
onRecordUpdateRequest((e) => {
  try {
    console.log('[audit] UPDATE disparou para ' + e.record.id)
  } catch (_l) {}
  e.next()
}, 'tarefas')

onRecordBeforeUpdateRequest((e) => {
  try {
    const rec = e.record
    const orig = rec.original()

    // ---------- dias em atraso (calculado AQUI, nunca no front) ----------
    const prazo = rec.getString('prazo')
    const etapa = rec.getString('status_kanban')
    if (prazo && etapa !== 'concluido') {
      const dtPrazo = new Date(prazo)
      const hoje = new Date()
      // compara por DIA, no fuso local, para não errar por horas
      const diaP = new Date(dtPrazo.getFullYear(), dtPrazo.getMonth(), dtPrazo.getDate())
      const diaH = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate())
      const dias = Math.round((diaH.getTime() - diaP.getTime()) / 86400000)
      rec.set('dias_atraso', dias > 0 ? dias : 0)
    } else {
      rec.set('dias_atraso', 0)
    }

    // ---------- etapa mudou? registra evento + carimba início ----------
    const etapaAnt = orig ? orig.getString('status_kanban') : ''
    if (etapa && etapa !== etapaAnt) {
      rec.set('etapa_iniciada_em', new Date().toISOString())
      if (etapa === 'concluido') rec.set('concluida_em', new Date().toISOString())
      else if (etapaAnt === 'concluido') rec.set('concluida_em', '')
    }
  } catch (_e) {
    /* nunca derruba o save por causa do cálculo */
  }
}, 'tarefas')

onRecordAfterUpdateSuccess((e) => {
  try {
    const rec = e.record
    const orig = rec.original()
    const colEv = app.findCollectionByNameOrId('tarefas_eventos')
    try {
      console.log('[audit] update tarefa ' + rec.id + ' disparou')
    } catch (_l) {}

    // autor: quem está logado no request (ou sistema)
    let autorId = ''
    let autorNome = ''
    let autorArea = ''
    try {
      const auth = e.auth
      if (auth) {
        autorId = auth.id
        autorNome = auth.getString('name') || auth.getString('nome') || auth.email
        autorArea = auth.getString('area') || ''
      }
    } catch (_a) {}
    if (!autorNome) {
      autorNome = rec.getString('responsavel') || 'Sistema'
      autorArea = ''
      autorId = ''
    }

    const grava = function (tipo, descricao, de, para, direcao, vAnt, vNov) {
      try {
        const ev = new Record(colEv)
        ev.set('tarefa_id', rec.id)
        ev.set('tipo', tipo)
        ev.set('descricao', String(descricao || '').slice(0, 500))
        ev.set('de', String(de || '').slice(0, 100))
        ev.set('para', String(para || '').slice(0, 100))
        ev.set('direcao', direcao || '')
        ev.set('autor_id', autorId)
        ev.set('autor_nome', autorNome)
        ev.set('autor_area', autorArea)
        ev.set('origem', 'web')
        if (vAnt !== undefined) ev.set('valor_anterior', vAnt)
        if (vNov !== undefined) ev.set('valor_novo', vNov)
        app.save(ev)
      } catch (_g) {}
    }

    if (!orig) return

    // ----- etapa -----
    const etapaAnt = orig.getString('status_kanban')
    const etapaNov = rec.getString('status_kanban')
    if (etapaNov && etapaNov !== etapaAnt) {
      const ORDEM = ['triagem', 'a_fazer', 'em_andamento', 'bloqueado', 'concluido']
      const iA = ORDEM.indexOf(etapaAnt)
      const iN = ORDEM.indexOf(etapaNov)
      const direcao = iN >= 0 && iA >= 0 && iN < iA ? 'retrocesso' : 'avanco'
      const rotulo = function (k) {
        const m = {
          triagem: 'Triagem',
          a_fazer: 'A Fazer',
          em_andamento: 'Andamento',
          bloqueado: 'Bloqueado',
          concluido: 'Concluído',
        }
        return m[k] || k
      }
      let desc = 'Etapa alterada de ' + rotulo(etapaAnt) + ' para ' + rotulo(etapaNov)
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
    }

    // ----- prazo -----
    const prazoAnt = orig.getString('prazo')
    const prazoNov = rec.getString('prazo')
    if (prazoNov !== prazoAnt) {
      const f = function (s) {
        if (!s) return '—'
        const d = new Date(s)
        const p = function (n) {
          return String(n).padStart(2, '0')
        }
        return p(d.getUTCDate()) + '/' + p(d.getUTCMonth() + 1) + '/' + d.getUTCFullYear()
      }
      grava(
        'prazo',
        'Prazo alterado de ' + f(prazoAnt) + ' para ' + f(prazoNov),
        f(prazoAnt),
        f(prazoNov),
        '',
        prazoAnt,
        prazoNov,
      )
    }

    // ----- descrição / título -----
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

    // ----- entregável (nova versão) -----
    const entAnt = JSON.stringify(orig.get('entregavel') || null)
    const entNov = JSON.stringify(rec.get('entregavel') || null)
    if (entAnt !== entNov) {
      let versao = 1
      try {
        const p = rec.get('entregavel')
        if (p && p.versao) versao = Number(p.versao)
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

    // ----- responsável -----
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
  } catch (_e) {
    /* auditoria nunca derruba a request */
  } finally {
    // SEM `e.next()` o hook "come" a requisição: o realtime e os demais
    // handlers after-success nunca rodam (warn level 4 nos logs).
    e.next()
  }
}, 'tarefas')

// ---------------------------------------------------------------------------
// Ao CRIAR: evento de criação com snapshot
// ---------------------------------------------------------------------------
onRecordAfterCreateSuccess((e) => {
  try {
    const rec = e.record
    const colEv = app.findCollectionByNameOrId('tarefas_eventos')
    try {
      console.log('[audit] create tarefa ' + rec.id + ' disparou')
    } catch (_l) {}
    let autorNome = rec.getString('responsavel') || 'Sistema'
    let autorId = ''
    let autorArea = ''
    try {
      const auth = e.auth
      if (auth) {
        autorId = auth.id
        autorNome = auth.getString('name') || auth.getString('nome') || auth.email || autorNome
        autorArea = auth.getString('area') || ''
      }
    } catch (_a) {}
    const ev = new Record(colEv)
    ev.set('tarefa_id', rec.id)
    ev.set('tipo', 'criacao')
    ev.set('descricao', 'Tarefa criada')
    ev.set('autor_id', autorId)
    ev.set('autor_nome', autorNome)
    ev.set('autor_area', autorArea)
    ev.set('origem', 'web')
    ev.set('valor_novo', { titulo: rec.getString('titulo'), prazo: rec.getString('prazo') })
    app.save(ev)
  } catch (_e) {
  } finally {
    e.next()
  }
}, 'tarefas')

// ---------------------------------------------------------------------------
// Ao EXCLUIR: evento com snapshot do estado anterior (a trilha sobrevive ao
// registro apagado — por isso `tarefa_id` é texto, não relation).
// ---------------------------------------------------------------------------
onRecordAfterDeleteSuccess((e) => {
  try {
    const rec = e.record
    const colEv = app.findCollectionByNameOrId('tarefas_eventos')
    try {
      console.log('[audit] delete tarefa ' + rec.id + ' disparou')
    } catch (_l) {}
    let autorNome = 'Sistema'
    let autorId = ''
    let autorArea = ''
    try {
      const auth = e.auth
      if (auth) {
        autorId = auth.id
        autorNome = auth.getString('name') || auth.getString('nome') || auth.email
        autorArea = auth.getString('area') || ''
      }
    } catch (_a) {}
    const ev = new Record(colEv)
    ev.set('tarefa_id', rec.id)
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
    app.save(ev)
  } catch (_e) {
  } finally {
    e.next()
  }
}, 'tarefas')
