/// <reference path="../pb_data/types.d.ts" />
/**
 * QUEM É O DONO DO PADRÃO DAS GRADES? — 14/12/2026
 * ================================================
 * PENDÊNCIA REGISTRADA: "`grade_config_padrao` travada em lvenanciol@gmail.com".
 *
 * LENDO O CÓDIGO (`GridConfiguravel.tsx`), o travamento é DELIBERADO:
 * quando o admin `lvenanciol@gmail.com` personaliza uma grade, a config dele
 * vira o PADRÃO de todos os usuários (`carregarPadrao`). É a regra que o dono
 * pediu em 30/11: "quando não houver personalização, a configuração padrão da
 * tela é do usuário admin".
 *
 * O risco real não é o nome fixo — é esse usuário NÃO EXISTIR mais, ou não ser
 * do grupo Admin. Aí ninguém consegue definir padrão nenhum, e a coleção fica
 * parada no que já estava gravado.
 *
 * Esta sonda responde: o usuário existe? está ativo? é Admin? quantas grades
 * têm padrão gravado e por quem?
 */
migrate(
  function (app) {
    const out = { usuarios: [], grades: { total: 0, por_definidor: {} } }

    /* o usuário citado no código */
    let alvo = null
    try {
      alvo = app.findFirstRecordByFilter('users', "email = 'lvenanciol@gmail.com'")
    } catch (_) {}
    if (alvo) {
      let grupos = []
      try {
        const g = alvo.get('grupos')
        if (g && g.length !== undefined) grupos = g
      } catch (_) {}
      out.usuario_admin = {
        existe: true,
        id: String(alvo.id).slice(-6),
        email: String(alvo.getString('email')),
        ativo: alvo.get('ativo') === undefined ? 'campo_ausente' : !!alvo.get('ativo'),
        grupos: grupos,
      }
    } else {
      out.usuario_admin = { existe: false }
    }

    /* todos os usuários admin, para saber quem MAIS pode definir padrão */
    let pg = 0
    while (pg < 10) {
      let lote = []
      try {
        lote = app.findRecordsByFilter('users', '', 'email', 200, pg * 200)
      } catch (_) {
        break
      }
      if (!lote || !lote.length) break
      for (const u of lote) {
        let grupos = []
        try {
          const g = u.get('grupos')
          if (g && g.length !== undefined) grupos = g
        } catch (_) {}
        const txt = JSON.stringify(grupos).toLowerCase()
        if (txt.indexOf('admin') >= 0) {
          out.usuarios.push({
            email: String(u.getString('email')),
            grupos: grupos,
            ativo: u.get('ativo') === undefined ? 'campo_ausente' : !!u.get('ativo'),
          })
        }
      }
      if (lote.length < 200) break
      pg++
    }

    /* o que está gravado na coleção de padrões */
    let pg2 = 0
    while (pg2 < 10) {
      let lote2 = []
      try {
        lote2 = app.findRecordsByFilter('grade_config_padrao', '', 'grade_id', 200, pg2 * 200)
      } catch (e2) {
        out.grades.erro = String(e2).slice(0, 80)
        break
      }
      if (!lote2 || !lote2.length) break
      for (const r of lote2) {
        out.grades.total++
        const d = String(r.getString('definido_por') || '(vazio)')
        out.grades.por_definidor[d] = (out.grades.por_definidor[d] || 0) + 1
      }
      if (lote2.length < 200) break
      pg2++
    }

    throw new Error('PADRAO_DONO::' + JSON.stringify(out))
  },
  function (app) {},
)
