/// <reference path="../pb_data/types.d.ts" />
/** Estado atual: cache do desempenho e chave de progresso. Só leitura. */
migrate(
  function (app) {
    const out = {}
    const agora = new Date()
    const ano = agora.getUTCFullYear()
    const mes = agora.getUTCMonth() + 1

    try {
      const r = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
        c: 'casafruti_des10_' + ano + '_' + mes + '_todas',
      })
      const ge = r.getString('gerado_em')
      out.cache_des = { existe: true, gerado_em: ge }
    } catch (e) {
      out.cache_des = { existe: false }
    }

    try {
      const p = app.findFirstRecordByFilter('sankhya_cache', 'chave = {:c}', {
        c: 'casafruti_des_prog_' + ano + '_' + mes,
      })
      out.prog = {
        existe: true,
        gerado_em: p.getString('gerado_em'),
        payload: String(p.getString('payload') || '').slice(0, 80),
      }
    } catch (e) {
      out.prog = { existe: false }
    }

    throw new Error('E::' + JSON.stringify(out))
  },
  function (app) {},
)
