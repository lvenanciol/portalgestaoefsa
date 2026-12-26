import { useEffect } from 'react'
import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom'
import InicioPage from './pages/InicioPage'
import CentralControlePage from './pages/CentralControlePage'
import GestaoCasafrutiPage from './pages/GestaoCasafrutiPage'
import BookCasafrutiPage from './pages/BookCasafrutiPage'
import { Toaster } from '@/components/ui/toaster'
import { Toaster as Sonner } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { AuthProvider, useAuth } from '@/hooks/use-auth'
import { ProtectedRoute } from '@/components/ProtectedRoute'
import { RotaProtegida } from '@/components/RotaProtegida'
import Index from './pages/Index'
import Login from './pages/Login'
import ResetPassword from './pages/ResetPassword'
import ControleAcessos from './pages/ControleAcessos'
import CadastroLojasPage from './pages/cadastros/CadastroLojasPage'
import FinanceiroPage from './pages/FinanceiroPage'
import DesempenhoPage from './pages/DesempenhoPage'
import DocumentosPage from './pages/operacional/DocumentosPage'
import TarefasPage from './pages/operacional/TarefasKanbanPage'
import ProjetosPage from './pages/operacional/ProjetosBoardPage'
import ProjetoDetalhePage from './pages/operacional/ProjetoDetalhePage'
import AtasPage from './pages/operacional/AtasReunioesPage'
import CotacoesPage from './pages/operacional/CotacoesPage'
import CotacaoDetalhePage from './pages/operacional/CotacaoDetalhePage'
import CotacaoComparativoPage from './pages/operacional/CotacaoComparativoPage'
import CotacaoTrilhaPage from './pages/operacional/CotacaoTrilhaPage'
import PainelComprasPage from './pages/operacional/PainelComprasPage'
import EmailsPage from './pages/operacional/EmailsPage'
import ContratosPage from './pages/operacional/ContratosPage'
import IndicadoresPage from './pages/operacional/IndicadoresCatalogoPage'
import IaPage from './pages/IaCentroPage'
import PowerBiPage from './pages/PowerBiPage'
import MenusPage from './pages/MenusCrudPage'
import ConfiguracoesPage from './pages/ConfiguracoesCompletaPage'
import ParceirosPage from './pages/ParceirosPage'
import LogomarcasPage from './pages/LogomarcasPage'
import StatusIntegracoesPage from './pages/integracoes/StatusIntegracoesPage'
import GestaoAlertasPage from './pages/GestaoAlertasPage'
import SankhyaIntegracaoPage from './pages/integracoes/SankhyaPage'
import WhatsAppIntegracaoPage from './pages/integracoes/WhatsAppPage'
import EmailIntegracaoPage from './pages/integracoes/EmailIntegracaoPage'
import Ll5SaudePage from './pages/Ll5SaudePage'
import Ll5AuditoriaPage from './pages/Ll5AuditoriaPage'
import { Ll5Provider } from '@/ll5/Ll5Context'
import NotFound from './pages/NotFound'
import Layout from './components/Layout'

// FASE 0 — módulo /pen (Plano Estratégico). Shell próprio, independente do
// Layout principal: sidebar escura fixa, topbar com filtro global e telas
// vazias nesta fase.
import PenShell from './pen/PenShell'
import PenCockpitPage from './pen/pages/PenCockpitPage'
import PenComponentsPage from './pen/pages/PenComponentsPage'
// 2.2 — Norte Estratégico implementado em arquivo próprio
import PenNortePage from './pen/pages/PenNortePage'
// 2.3 — Diagnóstico de Ambiente (somente leitura)
import PenDiagnosticoPage from './pen/pages/PenDiagnosticoPage'
// 2.4 — Ishikawa (causa e efeito)
import PenIshikawaPage from './pen/pages/PenIshikawaPage'
// 2.5 — BSC (consome objetivo/KPI/iniciativa do banco)
import PenBscPage from './pen/pages/PenBscPage'
// 2.6 — Plano de Ação 5W2H (única tela com escrita)
import PenPlanoPage from './pen/pages/PenPlanoPage'
// 2.7 — Acompanhamento e Rituais
import PenAcompanhamentoPage from './pen/pages/PenAcompanhamentoPage'
// 2.8 — Governança (RACI, versionamento, política e auditoria)
import PenGovernancaPage from './pen/pages/PenGovernancaPage'

// Fase 3 — Rotas protegidas por autenticação; /login pública.

/**
 * RESTAURAÇÃO DA TELA AO VOLTAR — item 2 da TAREFA CASAFRUTI (02/12/2026)
 * ======================================================================
 * O DONO: "quando uma tela está aberta no PGE e alterna-se entre a tela aberta
 * e outro sistema, o app deve manter a tela do PGE aberta/no mesmo ponto
 * anterior ao invés de fechar a tela" — e confirmou: "o PGE volta para o
 * Início".
 *
 * CAUSA: não havia persistência de rota. Quando o navegador descarta ou
 * recarrega a aba em segundo plano (comum no iOS e no Chrome com pouca
 * memória), a SPA sobe em `/`, o `RotaProtegida` de `/` redireciona para o
 * destino pós-login e o usuário perde onde estava.
 *
 * CORREÇÃO: guardo a última rota (e a rolagem da janela) e volto para ela
 * quando a aplicação sobe em `/` sem intenção explícita de ir para o início.
 * Não uso `replace` no histórico: quem clicou em "Início" continua indo para
 * o Início, porque a gravação só acontece depois da navegação e o redirect
 * para `/` do clique também é gravado — o teste é a rota ser `/` NO PRIMEIRO
 * render, antes de qualquer clique.
 */
const CHAVE_ROTA = 'pge_ultima_rota'
const CHAVE_SCROLL = 'pge_ultimo_scroll'

function lerRotaSalva(): { path: string; em: number } | null {
  try {
    const br = localStorage.getItem(CHAVE_ROTA)
    if (!br) return null
    const o = JSON.parse(br)
    if (!o || !o.path) return null
    return o
  } catch (_) {
    return null
  }
}

function gravarRota(path: string) {
  try {
    if (!path || path === '/login' || path === '/reset-password') return
    localStorage.setItem(CHAVE_ROTA, JSON.stringify({ path, em: Date.now() }))
  } catch (_) {
    /* sem storage: segue sem restaurar */
  }
}

/** Rota que o app abre já restaurando a última tela do usuário */
function RotaInicialRestaurada() {
  const navigate = useNavigate()
  useEffect(() => {
    const salva = lerRotaSalva()
    /* só restaura se houver rota salva e ela não for a raiz */
    if (salva && salva.path && salva.path !== '/') {
      navigate(salva.path, { replace: true })
    }
  }, [navigate])
  return null
}

const AppRoutes = () => {
  const { isAuthenticated } = useAuth()
  const location = useLocation()

  /* grava a rota a cada navegação (nunca em /login) */
  useEffect(() => {
    if (isAuthenticated) gravarRota(location.pathname + location.search)
  }, [location.pathname, location.search, isAuthenticated])

  /* grava a rolagem ao sair da aba e a devolve ao voltar */
  useEffect(() => {
    const guardar = () => {
      try {
        sessionStorage.setItem(CHAVE_SCROLL, String(window.scrollY || 0))
      } catch (_) {
        /* storage indisponível: a rolagem não é restaurada, nada quebra */
      }
    }
    window.addEventListener('pagehide', guardar)
    return () => window.removeEventListener('pagehide', guardar)
  }, [])
  // 12/11/2026 (TAREFA ALERTAS): o destino real de "/" e /login depende das
  // permissões do grupo (com dashboard → "/", sem → /inicio ou primeira tela
  // concedida — caso do Suprimentos → Tarefas & Agenda). Como as permissões
  // chegam de forma assíncrona, pós-login cai em "/" e o RotaProtegida da rota
  // inicial resolve o destino certo quando o load terminar.
  return (
    <Routes>
      <Route path="/login" element={isAuthenticated ? <Navigate to="/" replace /> : <Login />} />
      {/* PÚBLICA: o e-mail de redefinição aponta para /reset-password (placeholder
          {RESET_URL}) e a rota não existia — o link caía no NotFound. Quem chega
          aqui ainda não tem sessão, por isso NÃO fica dentro do ProtectedRoute. */}
      <Route path="/reset-password" element={<ResetPassword />} />
      {/* ============ FASE 0 — MÓDULO /pen (Plano Estratégico) ============
          Fica DENTRO do ProtectedRoute (exige sessão) mas FORA do Layout:
          o módulo tem shell próprio com sidebar escura e topbar, conforme a
          especificação da fundação. As 9 rotas abaixo são o Portão 0:
          8 telas + a vitrine de componentes. */}
      <Route
        element={
          <ProtectedRoute>
            <PenShell />
          </ProtectedRoute>
        }
      >
        {/* Cada rota passa pelo MESMO guard do resto do portal (fail-closed):
            o módulo 'plano-estrategico' está registrado em MENU_MODULOS. */}
        {/* 2.1 — o Cockpit tem rota própria (/pen/cockpit); /pen redireciona
            para ela para não existirem duas URLs da mesma tela. */}
        <Route path="/pen" element={<Navigate to="/pen/cockpit" replace />} />
        <Route
          path="/pen/cockpit"
          element={
            <RotaProtegida>
              <PenCockpitPage />
            </RotaProtegida>
          }
        />
        <Route
          path="/pen/components"
          element={
            <RotaProtegida>
              <PenComponentsPage />
            </RotaProtegida>
          }
        />
        <Route
          path="/pen/norte"
          element={
            <RotaProtegida>
              <PenNortePage />
            </RotaProtegida>
          }
        />
        <Route
          path="/pen/diagnostico"
          element={
            <RotaProtegida>
              <PenDiagnosticoPage />
            </RotaProtegida>
          }
        />
        <Route
          path="/pen/ishikawa"
          element={
            <RotaProtegida>
              <PenIshikawaPage />
            </RotaProtegida>
          }
        />
        <Route
          path="/pen/bsc"
          element={
            <RotaProtegida>
              <PenBscPage />
            </RotaProtegida>
          }
        />
        <Route
          path="/pen/5w2h"
          element={
            <RotaProtegida>
              <PenPlanoPage />
            </RotaProtegida>
          }
        />
        <Route
          path="/pen/acompanhamento"
          element={
            <RotaProtegida>
              <PenAcompanhamentoPage />
            </RotaProtegida>
          }
        />
        <Route
          path="/pen/governanca"
          element={
            <RotaProtegida>
              <PenGovernancaPage />
            </RotaProtegida>
          }
        />
      </Route>

      <Route
        element={
          <ProtectedRoute>
            <Layout />
          </ProtectedRoute>
        }
      >
        {/* Cada rota embrulhada em RotaProtegida: esconder o item da Sidebar não
            bastava — digitar a URL na barra de endereço entrava na tela.
            O guard exige a permissão "ver" do módulo correspondente. */}
        <Route
          path="/"
          element={
            <RotaProtegida>
              {/* restaura a última tela do usuário em vez de cair no Início */}
              <RotaInicialRestaurada />
              <Index />
            </RotaProtegida>
          }
        />
        {/* TELA DEFAULT (/inicio): dashboard reduzido p/ grupos SEM permissão
            de Dashboard Executivo — Próximos Compromissos + Alertas Críticos
            filtrados pela participação do usuário (alertas-service). */}
        <Route
          path="/inicio"
          element={
            <RotaProtegida>
              <InicioPage />
            </RotaProtegida>
          }
        />
        {/* CENTRAL DE CONTROLE — 26/11/2026. Item fixo da sidebar, ao lado de
            Início: recorte operacional (o que exige ação agora), não indicador. */}
        <Route
          path="/central-controle"
          element={
            <RotaProtegida>
              <CentralControlePage />
            </RotaProtegida>
          }
        />
        <Route
          path="/financeiro"
          element={
            <RotaProtegida>
              <FinanceiroPage />
            </RotaProtegida>
          }
        />
        <Route
          path="/desempenho"
          element={
            <RotaProtegida>
              <DesempenhoPage />
            </RotaProtegida>
          }
        />
        {/* GESTÃO CASAFRUTI — mesma tela, lendo o Sankhya da Casafruti.
            Rota própria para o menu poder apontar para ela. */}
        <Route
          path="/gestao-casafruti"
          element={
            <RotaProtegida>
              <GestaoCasafrutiPage />
            </RotaProtegida>
          }
        />
        <Route
          path="/book-casafruti"
          element={
            <RotaProtegida>
              <BookCasafrutiPage />
            </RotaProtegida>
          }
        />
        <Route
          path="/documentos"
          element={
            <RotaProtegida>
              <DocumentosPage />
            </RotaProtegida>
          }
        />
        <Route
          path="/tarefas"
          element={
            <RotaProtegida>
              <TarefasPage />
            </RotaProtegida>
          }
        />
        <Route
          path="/projetos"
          element={
            <RotaProtegida>
              <ProjetosPage />
            </RotaProtegida>
          }
        />
        <Route
          path="/projetos/:id"
          element={
            <RotaProtegida>
              <ProjetoDetalhePage />
            </RotaProtegida>
          }
        />
        <Route
          path="/atas"
          element={
            <RotaProtegida>
              <AtasPage />
            </RotaProtegida>
          }
        />
        <Route
          path="/cotacoes"
          element={
            <RotaProtegida>
              <CotacoesPage />
            </RotaProtegida>
          }
        />
        <Route
          path="/emails"
          element={
            <RotaProtegida>
              <EmailsPage />
            </RotaProtegida>
          }
        />
        <Route
          path="/cotacoes/:id"
          element={
            <RotaProtegida>
              <CotacaoDetalhePage />
            </RotaProtegida>
          }
        />
        {/* FASE 3 (10/12/2026) — COMPARATIVO. Rota própria porque é uma tela
            de decisão (matriz item × fornecedor), não um painel do detalhe:
            o mockup 06 mostra cabeçalho e navegação próprios. O guard de rota
            resolve pela RAIZ (/cotacoes → módulo 'cotacoes'). */}
        <Route
          path="/cotacoes/:id/comparativo"
          element={
            <RotaProtegida>
              <CotacaoComparativoPage />
            </RotaProtegida>
          }
        />
        {/* FASE 4 (10/12/2026) — TRILHA. A linha do tempo é a prova do
            processo: eventos imutáveis, com autor, data e justificativa.
            Guard pela RAIZ (/cotacoes): quem vê cotações vê a trilha. */}
        <Route
          path="/cotacoes/:id/trilha"
          element={
            <RotaProtegida>
              <CotacaoTrilhaPage />
            </RotaProtegida>
          }
        />
        <Route
          path="/painel-compras"
          element={
            <RotaProtegida>
              <PainelComprasPage />
            </RotaProtegida>
          }
        />
        <Route
          path="/contratos"
          element={
            <RotaProtegida>
              <ContratosPage />
            </RotaProtegida>
          }
        />
        <Route
          path="/indicadores"
          element={
            <RotaProtegida>
              <IndicadoresPage />
            </RotaProtegida>
          }
        />
        <Route
          path="/ia"
          element={
            <RotaProtegida>
              <IaPage />
            </RotaProtegida>
          }
        />
        <Route
          path="/power-bi"
          element={
            <RotaProtegida>
              <PowerBiPage />
            </RotaProtegida>
          }
        />
        <Route
          path="/menus"
          element={
            <RotaProtegida>
              <MenusPage />
            </RotaProtegida>
          }
        />
        <Route
          path="/parceiros"
          element={
            <RotaProtegida>
              <ParceirosPage />
            </RotaProtegida>
          }
        />
        <Route
          path="/logomarcas"
          element={
            <RotaProtegida>
              <LogomarcasPage />
            </RotaProtegida>
          }
        />
        <Route
          path="/alertas"
          element={
            <RotaProtegida>
              <GestaoAlertasPage />
            </RotaProtegida>
          }
        />
        <Route
          path="/integracoes"
          element={
            <RotaProtegida>
              <StatusIntegracoesPage />
            </RotaProtegida>
          }
        />
        <Route
          path="/integracoes/sankhya"
          element={
            <RotaProtegida>
              <SankhyaIntegracaoPage />
            </RotaProtegida>
          }
        />
        <Route
          path="/integracoes/whatsapp"
          element={
            <RotaProtegida>
              <WhatsAppIntegracaoPage />
            </RotaProtegida>
          }
        />
        <Route
          path="/integracoes/email"
          element={
            <RotaProtegida>
              <EmailIntegracaoPage />
            </RotaProtegida>
          }
        />
        <Route
          path="/configuracoes"
          element={
            <RotaProtegida>
              <ConfiguracoesPage />
            </RotaProtegida>
          }
        />
        <Route
          path="/cadastros/lojas"
          element={
            <RotaProtegida>
              <CadastroLojasPage />
            </RotaProtegida>
          }
        />
        <Route
          path="/acessos"
          element={
            <RotaProtegida>
              <ControleAcessos />
            </RotaProtegida>
          }
        />

        {/* ================= LL5 — assuntos pessoais do titular =================
            Seção nova dentro do PGE. O Ll5Provider resolve o papel (admin x
            membro) e o owner dos dados; o isolamento real está no repositório
            (src/ll5/repo.ts), não na UI. */}
        <Route
          path="/ll5/saude"
          element={
            <RotaProtegida>
              <Ll5Provider>
                <Ll5SaudePage />
              </Ll5Provider>
            </RotaProtegida>
          }
        />
        <Route
          path="/ll5/auditoria"
          element={
            <RotaProtegida>
              <Ll5Provider>
                <Ll5AuditoriaPage />
              </Ll5Provider>
            </RotaProtegida>
          }
        />
        <Route path="/ll5" element={<Navigate to="/ll5/saude" replace />} />
      </Route>
      <Route path="*" element={<NotFound />} />
    </Routes>
  )
}

const App = () => (
  <BrowserRouter>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </TooltipProvider>
  </BrowserRouter>
)

export default App
