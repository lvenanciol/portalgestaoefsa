// Service Worker mínimo para suporte PWA estável
// Estratégia Network-First: nunca prende versões antigas nem atrapalha deploys,
// garantindo que novos builds sejam carregados imediatamente em refresh.

// v3 (02/11/2026): bump para forçar a purga do cache antigo no PWA instalado.
// O SW já é network-first + skipWaiting, mas sem trocar o CACHE_NAME um cliente
// que ficou com o offline cache de uma versão anterior podia continuar servindo
// assets velhos. Subir a versão garante que o activate limpe tudo e o preview
// passe a exibir sempre o bundle do último build.
// v4 (03/11/2026): novo bump junto do rebuild do preview — garante que nenhum
// cliente continue servindo o bundle anterior por cache do service worker.
// v5 (03/11/2026): rebuild para purgar caches anteriores e servir bundle atualizado.
// v6 (04/11/2026): rebuild para garantir exibição imediata do bundle mais recente no preview.
// v7 (04/11/2026): rebuild tela /documentos (grade com título, empresa com ícone, botão excluir, anexo viewer blob).
// v8 (04/11/2026): rebuild evolução de documentos e persistência de dados.
// v9 (04/11/2026): bump de versão para forçar purga de caches antigos e servir bundle mais recente no preview.
// v10 (04/11/2026): rebuild evolução aba Jurídico (importação de relatórios PDF/XLSX, histórico de versões e módulo de audiências).
// v11 (04/11/2026): correção de importação em lote jurídica defensiva e módulo de audiências resiliente a células vazias.
// v12 (04/11/2026): grade Jurídicos com 13 colunas exatas e Parecer/Excluir como ícones com tooltip nas 5 abas.
// v14 (05/11/2026): bump de versão para forçar purga de caches antigos (grade 13 colunas, seletor de colunas visíveis, timeline de observações por data).
// v15 (05/11/2026): rebuild com filtros Natureza e Probabilidade na aba Jurídicos, busca sem acentos/pontuação em todas as abas, coluna Natureza com categoria pura e parser de observações completo.
// v16 (05/11/2026): rebuild com reset limpo e importação de PDF em Novo Contrato Comercial,
// parser de observações e cronologia processual estendida com relatório detalhado de erros em PT-BR.
// v17 (05/11/2026): extração exaustiva da cronologia do bloco de observações/andamentos em processos jurídicos,
// detecção flexível de datas na timeline sem descartar entradas e persistência íntegra sem truncamento.
// v19 (05/11/2026): suporte a múltiplos anexos em todas as abas de Documentos (criação, detalhe, gerenciador).
// v20 (05/11/2026): parser de observações sem descarte de cronologia contígua, isolamento try/catch por registro no lote e caixa ARQUIVOS ANEXOS DO DOCUMENTO padronizada.
// v23 (06/11/2026): timeline jurídica sem eventos fantasma de importação — histórico com data de importação não vira andamento; Visualizar habilitado em todo anexo exibível (PDF e imagens) no detalhe.
// v24 (06/11/2026): ampliação da largura do modal de detalhe de processo jurídico para max-w-7xl sem rolagem lateral.
// v25 (06/11/2026): suporte completo a múltiplos anexos no detalhe do documento (todas as abas), input múltiplo e união defensiva anti-sobrescrita.
// v26 (06/11/2026): recriação do campo anexo com maxSelect 10 nas 5 coleções e purga de cache para atualização instantânea do preview.
// v27 (06/11/2026): persistência cumulativa de múltiplos anexos (anexo+), remoção seletiva (anexo-), suporte a imagens e PDFs em tela de Documentos.
// v28 (07/11/2026): redesenho da listagem Documentos (colunas dinâmicas, resumo lateral, filtros 1 linha) e padrão de referência de detalhe de Alvarás.
// v29 (07/11/2026): telas de detalhe corporativas dedicadas para Contratos e Locações com régua de reajuste, card de mapa e KPIs financeiros.
// v30 (07/11/2026): telas de detalhe dedicadas para Atas (compliance, pauta estruturada, assinaturas, completude) e Jurídicos (hero com 3 KPIs, faixa de audiência, timeline vertical autêntica).
// v31 (07/11/2026): extração universal de anexos (extrairAnexos/contarAnexos) aplicada em todas as 5 views dedicadas e remoção de DocumentoAnexoModal legado.
// v33 (07/11/2026): filtro clicável nos indicadores de Documentos e empresa LL5 no filtro Empresa
// v34 (07/11/2026): desacoplamento Atas (contábeis em 'atas', /documentos) × reuniões (nova coleção 'atas_reunioes', Operação)
// v35 (07/11/2026): detalhe dedicado em TODOS os caminhos das 5 abas de /documentos; botão "Parecer IA" alinhado ao header do modal (padrão Atas & Reuniões)
// v36 (07/11/2026): integração completa dos componentes inline (CampoEditorInline, AnexoVisualizadorInline, ResponsaveisEditorDialog) nas 5 views dedicadas e Parecer IA com Gemini Flash
// v37 (07/11/2026): correção de layout e valores dos cards de KPI no topo da aba Locações (ALUGUEL, CAUÇÃO, VIGÊNCIA sem quebra mono tabular-nums)
// v38 (07/11/2026): validação da importação dos relatórios jurídicos Extrafruti (trabalhista e cível) e timeline cronológica de observações
// v39 (07/11/2026): cards KPI hero de Locações sem corte, tabela de valores e campos fiéis do PDF em Dados do Processo Jurídico
// v40 (07/11/2026): detalhe jurídico com ícone+empresa na linha Processo, título longo quebrando sem corte e substituição de Cliente principal por Polo estruturado
// v42 (11/11/2026): rebuild para purgar cache do PWA e exibir no preview a aba
// Convenções completa, a aba Seguros e o CRUD de grupos/parceiros do CAC.
// v43 (11/11/2026): importação de Convenções alinhada ao schema real (entidade_sindical,
// parte_patronal, reajuste_percentual, piso_salarial) com normalização do texto do PDF.js;
// nova branch de importação de Seguros lendo apólice/endosso; parser da Pauta de Audiências
// corrigido (cabeçalho não vira registro, data BR sem troca dia/mês); CRUD manual de audiências;
// botão "Enviar Login" no CAC.
// v44 (11/11/2026): rebuild de conferência + purga de cache do PWA. Inclui o reparo
// dos campos de sistema created/updated nas coleções convencoes e seguros (migração 0065),
// que era a causa de a grade de Convenções e Seguros ficar vazia; modal de Nova Convenção
// mais largo e diálogos amigáveis de confirmação em "Enviar Login" e exclusão de audiência.
// v45 (11/11/2026): correção do ReferenceError "audParaExcluir is not defined" no
// modal de Audiências — estado declarado para o diálogo de confirmação de exclusão.
// v46 (11/11/2026): e-mail de acesso com a faixa das logomarcas das empresas
// vinculadas ao usuário no topo da arte e endereço do portal em portalefsa.goskip.app.
// v47 (11/11/2026): links "Trocar minha senha" e "Cadastrar / trocar senha" do e-mail de
// acesso apontam para /reset-password?token=... (tela pública de troca de senha).
// v48 (11/11/2026): confirmação de e-mail de redefinição — hook que envia aviso de
// segurança ao usuário após a troca de senha na tela /reset-password, além de
// visual de sucesso reforçado na própria tela.
// v50 (11/11/2026): correção do carrossel de empresas em /reset-password — o
// endpoint público agora decodifica o token de redefinição manualmente (o
// parse de JWT usado antes não existe no JSVM do PocketBase e a lista voltava
// vazia) e já devolve a URL pública da logomarca de cada empresa; a tela usa
// essa URL como fonte primária (a leitura direta da coleção logomarcas exige
// sessão e resolvia vazia sem erro). Rebuild para purgar cache do PWA.
// v52 (12/11/2026): gate de API (api_gate.js) reaplicado com toda a lógica
// DENTRO dos callbacks (Hook scoping error da rodada anterior); rodada
// Suprimentos concluída — sidebar sem PLATAFORMA/Configurações e backend
// bloqueando módulos sem permissão.
// v53 (12/11/2026): correção da logomarca cortada (bug Extrafruti) — modal de
// ajuste de ícone agora SEMPRE encaixa a arte completa (contain, sem o modo
// "Preencher Espaço" que cortava laterais); exibição (login, EmpresaIcon,
// logos públicas) prioriza a LOGOMARCA completa; emblema cortado limpo do
// registro via migração 0074.
// v58 (13/11/2026): TAREFA VAREJO — Desempenho Unidades com 5 abas
// (Distribuição, Atacado, Carone, Extrabom, Varejo), cards do painel de
// referência na paleta do PGE, gráficos de evolução/participação/cidade e
// botão Parecer (Gemini Flash, persona de varejo, prompt editável) por aba
// e por loja. Bump garante que o preview exiba o bundle novo imediatamente.
// v59 (13/11/2026 11:10): TAREFA VAREJO v2 — cards com variação M.A/A.A e
// atingimento de meta, cards 25% mais estreitos, gráfico de evolução com
// 2024/2025/2026, filtros completos (ano, mês, tipo loja, tipo grupo, rede,
// tipo venda, loja, supervisor), layout configurável e grade de 20 colunas
// ordenável/redimensionável. Bump garante que o preview purgue o bundle
// anterior e mostre o build atual sem publicar versão.
// v60 (13/11/2026): Desempenho Unidades v5 — tela cheia em gráficos e grade,
// controles de exibir/ocultar/mover no próprio item, cards 25% mais estreitos,
// gráfico de evolução com 5 anos (2022-2026) e colunas por loja com meta e A.A.
// v61 (13/11/2026 12:40): Desempenho por Unidade — tela cheia em gráfico e
// grade, dropdown de supervisor sem estouro, grade com larguras explícitas
// por coluna, cards com ícone/ cor próprios e rodapé centralizado de variações
// (% meta e % A.A. em Faturamento/CMV/Quebra; % M.A. e % A.A. nos demais),
// controles de exibir/ocultar/mover no próprio card e quebra por loja.
// v62 (13/11/2026 13:20): Desempenho por Unidade v8 — blocos (cards/grade/
// gráfico) reposicionáveis entre as áreas, filtros com largura pelo conteúdo,
// grade redimensionável por arrasto na borda da coluna, nomes dos cards
// legíveis, seleção de linhas refletindo nos cards, funcionários no card
// "Lojas" (EF_VIEW_FUNCIONARIOS_LOJAS) e "Canal" no lugar de "Segmento".
// v64 (13/11/2026): correção do ReferenceError "K_FILTROS is not defined" que
// quebrava a montagem da página /desempenho (constante de chave do localStorage
// não definida — restauradas K_FILTROS, K_COLUNAS, K_CARDS e K_LAYOUT).
// v65 (13/11/2026 14:30): Desempenho por Unidade r11 — todas as colunas da
// grade visíveis por padrão, personalização por usuário, título do gráfico
// como dropdown de indicadores, valor comparado sob cada %, grupos
// expandíveis Rede → Loja Nova/Existente, botão "Atualizando" em âmbar e
// versão da sidebar lida de src/lib/app-version.ts.
// v66 (13/11/2026): correção do TypeError "Cannot read properties of undefined
// (reading 'find')" que quebrava a montagem de /desempenho — o subtotal de
// subrede da grade lia `g.subs` (campo inexistente; o correto é `subgrupos`)
// com guarda defensiva `g?.subgrupos?.find(...) ?? null`.
// v67 (13/11/2026): CORREÇÃO do "preview mostra build antigo". O SW era
// network-first, mas o HTML (navegação) caía no fallback de cache e continuava
// apontando para o bundle anterior — o deploy estava certo e o navegador
// carregava o app velho. Agora navegação NUNCA usa cache.
// v68 (13/11/2026): correção do TypeError "Cannot read properties of undefined
// (reading 'length')" que quebrava a montagem de /desempenho — o Card lia
// `variacoes` mas os defs passam `vars`; leitura protegida com fallback [].
// v69 (13/11/2026): correção do ReferenceError "sessoes is not defined" ao
// clicar numa linha da tabela de Tratamentos (/ll5/saude) — abrirEdicao usava
// a variável órfã `sessoes`; agora lê t.proximas_sessoes (mesma fonte da lista).
// v70 (20/11/2026): correção do ReferenceError "itensPorLoja is not defined"
// que quebrava a montagem de /desempenho — identificador órfão usado em 4
// lugares; agora é alias de dados.quebra_produtos (mapa codparc -> itens).
// v71 (20/11/2026): limpeza de typechecks (TratamentosTab, PenDiagnostico,
// PenPlano) — sem mudança de comportamento.
// v72: api_gate devolve 200 com lista vazia (semPermissao) em contratos e
// atas_reunioes para quem não tem permissão, em vez de 403 em loop.
// v73: api_gate devolve 200 com lista vazia (listagem) e 200 vazio (visualização)
// em TODOS os módulos sem permissão, com log do bloqueio; create/update/delete seguem 403.
// v74: api_gate volta a responder 403 Forbidden em listagem e visualização sem acesso
// ao módulo (fim do loop de requisições em cascata); rotas de estoque da Casafruti
// (resumo e limpar) passam a exigir Admin do grupo ou superusuário.
// v75: cron de derivação de grupos da Casafruti com perPage 200 e varredura restrita
// a (período, loja) — fim dos erros 400/429 por lotes de 500 em loop de 40 páginas.
// v76: árvore Casafruti — `forcar=1` só para grupo Admin ou superusuário.
// v77: backfill Casafruti (backfill-iniciar / backfill-parar) exige grupo Admin ou superusuário (403 para os demais).
// v78: bump de versão do PWA (nota regularizada: não constava no bump anterior).
// v79: backfill Casafruti — token de serviço via $app.newSuperuserAuthToken(), 401/403 repetidos
// interrompem a fila e desligam o modo forçado, e trava mantida durante toda a execução do cron.
// v80: gate de API — listagem sem módulo responde 200 com lista vazia (fim do loop 403/429 em
// contratos e atas); mapa de módulos da listagem alinhado à matriz da interface; view/criar/editar/excluir seguem 403.
// v81: gate de API — listagem espelha can() do frontend (concessão explícita permissoes[modulo].ver
// OU matriz configurada; revogação crud_<tela>_ver:off antes de tudo); mapa de listagem com nomes de módulo.
// Sem módulo continua 200 com lista vazia; view/criar/editar/excluir seguem 403.
// v82: gate de listagem da API (api_gate.js) passa a espelhar a can() do frontend — concessão explícita permissoes[modulo].ver e matriz com revogação; cache trocado para forçar atualização.
// v83: GET /backend/v1/alertas/catalogo (alertas_gestao.js) passa a exigir grupo permitido (shq5ts4dhscdvhx) ou Admin, ou superusuário; demais grupos recebem 403.
// v84: POST /alertas/config, POST /alertas/executar e GET /alertas/historico (alertas_gestao.js) passam a exigir o mesmo grupo permitido ou Admin, ou superusuário; demais grupos recebem 403.
// v85: carga de estoque atual da Casafruti (casafruti_estoque_atual.js) passa a exigir grupo Admin ou superusuário; demais usuários recebem 403 antes de qualquer consulta ao ERP.
const CACHE_NAME = 'pge-pwa-v85'

self.addEventListener('install', (event) => {
  // Ativação imediata da nova versão sem esperar fechamento das abas
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  // Limpa todos os caches antigos, inclusive eventuais caches de ícones
  event.waitUntil(
    caches
      .keys()
      .then((keys) => {
        return Promise.all(keys.map((key) => caches.delete(key)))
      })
      .then(() => self.clients.claim()),
  )
})

// Network-First com fallback de rede puro
self.addEventListener('fetch', (event) => {
  // Ignora chamadas de API, websockets, realtime e uploads para nunca interferir no backend
  const url = new URL(event.request.url)

  // CAUSA RAIZ do "preview mostra versão antiga" (13/11, v67):
  // Navegações (o index.html) NÃO estavam na lista de exclusão. O HTML era
  // servido pelo cache do service worker e continuava apontando para o bundle
  // ANTIGO (nome com hash antigo, que segue existindo no servidor). Resultado:
  // o deploy era correto, mas o navegador carregava o app velho.
  // Agora HTML/navegação sempre vai à rede — o app nunca fica preso num build
  // anterior. Os assets com hash seguem network-first com fallback de cache.
  if (event.request.mode === 'navigate') {
    return
  }

  if (
    event.request.method !== 'GET' ||
    url.pathname.startsWith('/api') ||
    url.pathname.startsWith('/backend') ||
    url.pathname.includes('/realtime') ||
    url.pathname.includes('apple-touch-icon') ||
    url.pathname.includes('icon-192') ||
    url.pathname.includes('icon-512') ||
    url.pathname.endsWith('.png') ||
    url.pathname.endsWith('.webmanifest') ||
    url.pathname.endsWith('manifest.json')
  ) {
    return
  }

  // Tenta rede primeiro, garantindo que o app sempre receba a versão mais recente
  event.respondWith(
    fetch(event.request).catch(() => {
      return caches.match(event.request)
    }),
  )
})
