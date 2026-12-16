/// <reference path="../pb_data/types.d.ts" />
/** Por que o cache nao e servido? Só leitura. */
migrate(
  function (app) {
    const out = {}
    const chave = 'casafruti_arv_v11_pai_2026_12_raiz_cmv_todas_todas'

    /* 1) o registro existe? */
    let rec = null
    try {
      rec = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', { c: chave })
      out.existe = true
      out.gerado_em = rec.getString('gerado_em')
    } catch (e) {
      out.existe = false
      out.erro = String(e).slice(0, 70)
    }

    /* 2) o payload tem `ok: true`? tem `grupos`? */
    if (rec) {
      let g = {}
      try {
        g = JSON.parse(String(rec.getString('payload') || '{}'))
      } catch (_) {}
      out.tem_ok = g.ok === true
      out.ok_valor = String(g.ok)
      out.chaves_payload = Object.keys(g).slice(0, 12)
      out.grupos = (g.grupos || []).length
      out.payload_kb = Math.round(String(rec.getString('payload') || '').length / 1024)

      /* 3) idade em minutos, como o leitor calcula */
      const s = String(rec.getString('gerado_em') || '').replace(' ', 'T')
      const ms = new Date(s).getTime()
      out.idade_min = isNaN(ms) ? 'NaN' : Math.round((Date.now() - ms) / 60000)
    }

    throw new Error('DIAG::' + JSON.stringify(out))
  },
  function (app) {},
)
