// ============================================================================
// CRON — AQUECE O DESEMPENHO DA CASAFRUTI (27/11/2026)
//
// O dono escolheu "A + B": cache na consulta e cron diário para aquecer.
//
// Por que precisa: a consulta do desempenho leva ~61 s (quatro SQLs, uma
// delas agregando TGFCUS inteira para o custo médio). Sem aquecimento, a
// primeira pessoa que abre a tela espera tudo isso.
//
// O que roda: mês atual e o anterior, sempre forçando o recálculo
// (`forcar=1`) para o cache não servir dado velho do próprio dia.
//
// Horário: 05:10 — antes do movimento comercial e depois da virada do dia no
// Sankhya, que é quando as notas do dia anterior já estão consolidadas.
// ============================================================================

cronAdd('casafruti_desempenho_aquecer', '10 5 * * *', () => {
  const edgeUrl = $secrets.get('PGE_EDGE_URL') || ''
  if (!edgeUrl) {
    console.log('[casafruti_des] sem PGE_EDGE_URL — nada a aquecer')
    return
  }

  const agora = new Date()
  const ano = agora.getFullYear()
  const mes = agora.getMonth() + 1
  // mês anterior (com virada de ano)
  const anoAnt = mes === 1 ? ano - 1 : ano
  const mesAnt = mes === 1 ? 12 : mes - 1

  const alvos = [
    { ano: ano, mes: mes },
    { ano: anoAnt, mes: mesAnt },
  ]

  let ok = 0
  let falhas = 0

  for (const a of alvos) {
    try {
      // chama a própria rota do backend, que usa $http interno autenticado
      // como superuser — é o mesmo padrão do `varejo_aquecer_cache`.
      const res = $http.send({
        url:
          'http://127.0.0.1:8090/backend/v1/casafruti/desempenho?ano=' +
          a.ano +
          '&mes=' +
          a.mes +
          '&forcar=1',
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          Authorization: $secrets.get('PB_SUPERUSER_TOKEN') || '',
        },
        timeout: 170,
      })
      if (res.statusCode === 200) {
        ok++
        console.log('[casafruti_des] aquecido ' + a.mes + '/' + a.ano)
      } else {
        falhas++
        console.log('[casafruti_des] HTTP ' + res.statusCode + ' em ' + a.mes + '/' + a.ano)
      }
    } catch (err) {
      falhas++
      console.log('[casafruti_des] falha ' + a.mes + '/' + a.ano + ': ' + String(err).slice(0, 140))
    }
  }

  console.log('[casafruti_des] rodada: ok=' + ok + ' falhas=' + falhas)
})
