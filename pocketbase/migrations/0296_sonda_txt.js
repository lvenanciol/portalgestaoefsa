/// <reference path="../pb_data/types.d.ts" />
/**
 * SONDA 18 — o que existe além dos 253 KB: procurar o trecho dos 14 s
 * ====================================================================
 * A leitura por arquivo trunca, mas o PocketBase pode ler o arquivo do
 * filesystem do próprio servidor. Procuro por 'fonte unica produto_metricas'
 * e pelo bloco entre ele e o 'custo local'.
 */
migrate(
  function (app) {
    const out = {}
    try {
      /* o hook vive no diretório de trabalho do PocketBase */
      const caminhos = [
        './pb_hooks/casafruti_grupos_arvore.js',
        'pb_hooks/casafruti_grupos_arvore.js',
        '../pb_hooks/casafruti_grupos_arvore.js',
      ]
      for (const c of caminhos) {
        try {
          const txt = String($os.readFile(c))
          out.achou = c
          out.tamanho = txt.length
          const i = txt.indexOf('fonte unica produto_metricas')
          out.pos = i
          if (i > 0) out.trecho = txt.substr(i - 2600, 3200)
          break
        } catch (e) {
          out['erro_' + c] = String(e).slice(0, 50)
        }
      }
    } catch (e) {
      out.erro = String(e).slice(0, 90)
    }
    throw new Error('S18::' + JSON.stringify(out))
  },
  function (app) {},
)
