/// <reference path="../pb_data/types.d.ts" />
/** SONDA: estrutura da credencial Casafruti. SO MEDICAO (nao expoe segredo). */
migrate(
  function (app) {
    const out = {}
    try {
      const regs = app.findRecordsByFilter('sankhya_config', '', '', 20, 0)
      out.total = regs.length
      out.linhas = []
      for (let i = 0; i < regs.length; i++) {
        const r = regs[i]
        const campos = r.collection().fields.map(function (f) {
          return f.name
        })
        const obj = { campos: campos.join(',') }
        try {
          obj.empresa = String(r.getString('empresa') || '')
          obj.nome = String(r.getString('nome') || '')
        } catch (_) {}
        /* so os NOMES das chaves do json, nunca valores */
        try {
          const cc = r.get('credenciais')
          obj.tipo_credenciais = typeof cc
          if (cc && typeof cc === 'object') obj.chaves_cred = Object.keys(cc).join(',')
        } catch (_) {}
        out.linhas.push(obj)
      }
    } catch (e) {
      out.err = String(e)
    }
    throw new Error('CFG::' + JSON.stringify(out))
  },
  function (app) {},
)
