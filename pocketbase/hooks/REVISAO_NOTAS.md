import { useEffect, useState } from 'react'
// REVERTIDO 29/11/2026 — restauração da versão estável.
//
// A tentativa de trocar a consulta única (CASE de 3 janelas) por 3 consultas
// de uma janela + custo separado derrubou a rota: `nivel=pai&tipo=faturamento`
// passou a devolver 504 em 120 s, onde antes respondia 0-3 s.
//
// O diagnóstico continua válido e medido (CASE = 27,7 s contra 3,2 s de uma
// janela; custo isolado = 8,3 s), mas a implementação não fechou dentro do
// tempo de uma requisição quando as peças foram somadas no mesmo handler.
//
// Volta a versão que estava em produção (v0.0.1346) para não deixar a tela
// quebrada. A reescrita fica para uma rodada dedicada, com o custo em CRON
// (como o `casafruti_desempenho_cron` já faz), e não no caminho da requisição.
