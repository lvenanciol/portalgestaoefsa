/// <reference path="../pb_data/types.d.ts" />
/** Lê o TRECHO FINAL de casafruti_grupos_arvore.js, além do truncamento de 253 KB. */
migrate(
  function (app) {
    const out = {}
    const caminho = 'pocketbase/hooks/casafruti_grupos_arvore.js'
    try {
      const fs = require('fs')
      const txt = String(fs.readFileSync(caminho, 'utf8'))
      out.tamanho = txt.length
      /* onde o N2 monta a resposta: procurar 'listaM2.map' ou o push final */
      const alvos = ['listaM2.map', 'listaM2,', 'grupos: listaM2', 'grupos:']
      for (const a of alvos) {
        const i = txt.indexOf(a)
        out['pos_' + a] = i
      }
      const iG = txt.indexOf('grupos:')
      if (iG > 0) out.trecho_grupos = txt.substr(iG - 700, 1600)
      const iM = txt.lastIndexOf('listaM2')
      out.pos_ultimo_listaM2 = iM
      if (iM > 0) out.trecho_listaM2 = txt.substr(iM - 900, 1600)
    } catch (e) {
      out.erro = String(e).slice(0, 120)
    }
    throw new Error('TRECHO::' + JSON.stringify(out))
  },
  function (app) {},
)
