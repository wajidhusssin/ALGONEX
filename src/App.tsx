/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { TradingProvider, useTrading } from './context/TradingContext';
import { Navbar } from './components/Navbar';
import { Sidebar } from './components/Sidebar';
import { DashboardView } from './components/views/DashboardView';
import { LiveTradingView } from './components/views/LiveTradingView';
import { ChartsView } from './components/views/ChartsView';
import { BrokerConnectionsView } from './components/views/BrokerConnectionsView';
import { BrokerFinderView } from './components/views/BrokerFinderView';
import { TradingAccountsView } from './components/views/TradingAccountsView';
import { StrategyBuilderView } from './components/views/StrategyBuilderView';
import { MyStrategiesView } from './components/views/MyStrategiesView';
import { BacktestingView } from './components/views/BacktestingView';
import { AutomatedTradingView } from './components/views/AutomatedTradingView';
import { OpenPositionsView } from './components/views/OpenPositionsView';
import { OrdersView } from './components/views/OrdersView';
import { TradeHistoryView } from './components/views/TradeHistoryView';
import { AnalyticsView } from './components/views/AnalyticsView';
import { AiAssistantView } from './components/views/AiAssistantView';
import { RiskManagementView } from './components/views/RiskManagementView';
import { NotificationsView } from './components/views/NotificationsView';
import { MarketIntelligenceView } from './components/views/MarketIntelligenceView';
import { EconomicCalendarView } from './components/views/EconomicCalendarView';
import { SettingsView } from './components/views/SettingsView';
import { OwnerConsoleView } from './components/views/OwnerConsoleView';
import { ConversationalAiWidget } from './components/ConversationalAiWidget';
import { TradingSessionStrip } from './components/TradingSessionStrip';
import { LiveNewsMarquee } from './components/LiveNewsMarquee';
import { LanguageProvider } from './context/LanguageContext';
import { LandingPage } from './components/LandingPage';

const MainContent: React.FC = () => {
  const { activeTab, theme, setUserRole } = useTrading();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showLanding, setShowLanding] = useState(() => {
    // Keep the workspace open across page refreshes in this tab, but show the
    // public landing page on a fresh visit or after an explicit return to it.
    try {
      return window.sessionStorage.getItem('algonex-workspace-launched') !== 'true';
    } catch {
      return true;
    }
  });

  const launchWorkspace = () => {
    try { window.sessionStorage.setItem('algonex-workspace-launched', 'true'); } catch { /* Storage may be unavailable. */ }
    setShowLanding(false);
  };

  const returnToLanding = () => {
    try { window.sessionStorage.removeItem('algonex-workspace-launched'); } catch { /* Storage may be unavailable. */ }
    setShowLanding(true);
  };

  // Return to the public landing page after 60 seconds without user activity.
  // This is a UI timeout only: it never stops or changes broker-side strategies or positions.
  useEffect(() => {
    if (showLanding) return;

    let idleTimer: number;
    const returnToLanding = () => {
      window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => {
        try { window.sessionStorage.removeItem('algonex-workspace-launched'); } catch { /* Storage may be unavailable. */ }
        setUserRole('trader');
        setShowLanding(true);
      }, 60_000);
    };

    const activityEvents: (keyof DocumentEventMap)[] = [
      'pointerdown', 'pointermove', 'keydown', 'touchstart', 'scroll', 'wheel'
    ];
    activityEvents.forEach((eventName) =>
      document.addEventListener(eventName, returnToLanding, { passive: true })
    );
    returnToLanding();

    return () => {
      window.clearTimeout(idleTimer);
      activityEvents.forEach((eventName) =>
        document.removeEventListener(eventName, returnToLanding)
      );
    };
  }, [showLanding]);

  useEffect(() => {
    const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (icon) icon.href = '/algonex-mark.svg';
    const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (themeColor) themeColor.content = theme === 'dark' ? '#07172D' : '#FFFFFF';
  }, [theme]);

  if (showLanding) return (
    <>
      <LandingPage onLaunch={launchWorkspace} />
      <ConversationalAiWidget />
    </>
  );

  const renderView = () => {
    switch (activeTab) {
      case 'dashboard': return <DashboardView />;
      case 'live_trading': return <LiveTradingView />;
      case 'charts': return <ChartsView />;
      case 'broker_connections': return <BrokerConnectionsView />;
      case 'broker_finder': return <BrokerFinderView />;
      case 'trading_accounts': return <TradingAccountsView />;
      case 'strategy_builder': return <StrategyBuilderView />;
      case 'my_strategies': return <MyStrategiesView />;
      case 'backtesting': return <BacktestingView />;
      case 'automated_trading': return <AutomatedTradingView />;
      case 'open_positions': return <OpenPositionsView />;
      case 'orders': return <OrdersView />;
      case 'trade_history': return <TradeHistoryView />;
      case 'analytics': return <AnalyticsView />;
      case 'ai_assistant': return <AiAssistantView />;
      case 'risk_management': return <RiskManagementView />;
      case 'notifications': return <NotificationsView />;
      case 'market_intelligence': return <MarketIntelligenceView />;
      case 'economic_calendar': return <EconomicCalendarView />;
      case 'settings': return <SettingsView />;
      case 'owner_dashboard':
      case 'user_management':
      case 'broker_management':
      case 'account_monitoring':
      case 'strategy_monitoring':
      case 'system_health':
      case 'execution_logs':
      case 'security_permissions':
      case 'global_risk_controls':
      case 'audit_logs':
      case 'platform_configuration':
        return <OwnerConsoleView />;
      default: return <DashboardView />;
    }
  };

  return (
    <div className="flex h-[100dvh] min-h-0 w-full overflow-hidden bg-white dark:bg-[#0B1220]">
      <Sidebar
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <Navbar onOpenMobileMenu={() => setMobileMenuOpen(true)} onBackToLanding={returnToLanding} />
        <LiveNewsMarquee />
        <main className="app-main-background h-0 flex-[1_1_0%] min-w-0 min-h-0 overflow-x-hidden overflow-y-scroll bg-white dark:bg-[#0B1220] scroll-smooth overscroll-y-contain [touch-action:pan-y] [-webkit-overflow-scrolling:touch]">
          {activeTab === 'dashboard' && <div className="w-full min-w-0 px-2.5 min-[480px]:px-3 sm:px-4 lg:px-5 2xl:px-6 pt-3 sm:pt-5"><TradingSessionStrip /></div>}
          <div
            className={
              activeTab === 'charts'
                ? 'w-full min-w-0 h-full px-1.5 sm:px-3 py-2 sm:py-3'
                : 'w-full min-w-0 px-2.5 min-[480px]:px-3 sm:px-4 lg:px-5 2xl:px-6 py-3 sm:py-5'
            }
          >
            {renderView()}
          </div>
        </main>
      </div>
      <ConversationalAiWidget />
    </div>
  );
};

export default function App() {
  return (
    <TradingProvider>
      <LanguageProvider>
        <MainContent />
      </LanguageProvider>
    </TradingProvider>
  );
}
