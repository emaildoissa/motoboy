'use client';

import { useState } from 'react';
import {
  Bike,
  Briefcase,
  CalendarClock,
  ChefHat,
  Landmark,
  LayoutDashboard,
  Megaphone,
  Menu,
  Target,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import DashboardModule from '@/components/DashboardModule';
import DeliveryModule from '@/components/DeliveryModule';
import PlannedModuleView from '@/components/PlannedModuleView';
import { ModuleId, RESTAURANT_MODULES } from '@/lib/modules';

const MODULE_ICONS: Record<ModuleId, React.ComponentType<{ className?: string }>> = {
  dashboard: LayoutDashboard,
  admin: Briefcase,
  marketing: Megaphone,
  management: Target,
  finance: Landmark,
  kitchen: ChefHat,
  service: UtensilsCrossed,
  schedules: CalendarClock,
  deliveries: Bike,
};

export default function RestaurantManagerPage() {
  const [activeModule, setActiveModule] = useState<ModuleId>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const currentMod =
    RESTAURANT_MODULES.find((m) => m.id === activeModule) ||
    RESTAURANT_MODULES[0];

  const handleSelectModule = (id: ModuleId) => {
    setActiveModule(id);
    setMobileMenuOpen(false);
  };

  return (
    <div className="flex min-h-[100dvh] flex-col bg-[var(--color-bg)] text-[var(--color-text)] lg:flex-row">
      {/* BARRA MOBILE (visível apenas abaixo de lg) */}
      <header className="sticky top-0 z-40 flex items-center justify-between border-b border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 lg:hidden">
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--color-primary)] text-white"
          >
            <UtensilsCrossed className="h-4 w-4" />
          </span>
          <div>
            <p className="text-sm font-bold leading-tight text-[var(--color-text-strong)]">
              Restaurant Manager
            </p>
            <p className="font-mono text-[10px] text-[var(--color-text-muted)]">
              {currentMod.code} • {currentMod.title}
            </p>
          </div>
        </div>

        <button
          type="button"
          aria-expanded={mobileMenuOpen}
          aria-label="Abrir menu de módulos"
          onClick={() => setMobileMenuOpen((v) => !v)}
          className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-2 text-[var(--color-text)]"
        >
          {mobileMenuOpen ? (
            <X className="h-5 w-5" aria-hidden="true" />
          ) : (
            <Menu className="h-5 w-5" aria-hidden="true" />
          )}
        </button>
      </header>

      {/* BACKDROP MOBILE */}
      {mobileMenuOpen && (
        <div
          aria-hidden="true"
          onClick={() => setMobileMenuOpen(false)}
          className="fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-xs lg:hidden"
        />
      )}

      {/* SIDEBAR SEMÂNTICA DOS 9 MÓDULOS */}
      <aside
        aria-label="Navegação de módulos do Restaurant Manager"
        className={`fixed inset-y-0 left-0 z-50 flex w-64 shrink-0 flex-col border-r border-[var(--color-border)] bg-[var(--color-surface)] transition-transform lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between border-b border-[var(--color-border)] px-4 py-4">
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--color-primary)] text-white"
            >
              <UtensilsCrossed className="h-4 w-4" />
            </span>
            <div>
              <p className="text-sm font-bold tracking-tight text-[var(--color-text-strong)]">
                Restaurant Manager
              </p>
              <p className="text-[11px] text-[var(--color-text-muted)]">
                Gestão Operacional
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Fechar menu"
            onClick={() => setMobileMenuOpen(false)}
            className="rounded-md p-1 text-[var(--color-text-muted)] lg:hidden"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <nav
          aria-label="Módulos do sistema"
          className="flex-1 overflow-y-auto p-3"
        >
          <p className="mb-2 px-2 font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--color-text-muted)]">
            9 Módulos Operacionais
          </p>
          <ul className="space-y-1">
            {RESTAURANT_MODULES.map((mod) => {
              const Icon = MODULE_ICONS[mod.id];
              const isActive = activeModule === mod.id;
              const isLive = mod.status === 'live';
              return (
                <li key={mod.id}>
                  <button
                    type="button"
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => handleSelectModule(mod.id)}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold transition ${
                      isActive
                        ? 'bg-[var(--color-primary-soft)] text-[var(--color-primary)]'
                        : 'text-[var(--color-text)] hover:bg-[var(--color-surface-subtle)]'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          isActive
                            ? 'text-[var(--color-primary)]'
                            : 'text-[var(--color-text-muted)]'
                        }`}
                      />
                      <span className="truncate">
                        <span className="mr-1 font-mono text-[10px] opacity-70">
                          {mod.code}
                        </span>
                        {mod.title}
                      </span>
                    </span>
                    {isLive ? (
                      <span className="shrink-0 rounded-full bg-[var(--color-success-soft)] px-1.5 py-0.5 text-[9px] font-bold uppercase text-[var(--color-success)]">
                        Ativo
                      </span>
                    ) : (
                      <span className="shrink-0 rounded-full bg-[var(--color-surface-subtle)] px-1.5 py-0.5 text-[9px] font-medium text-[var(--color-text-muted)]">
                        {mod.status === 'phase2' ? 'F2' : 'F3'}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        <footer className="border-t border-[var(--color-border)] p-3 text-[11px] text-[var(--color-text-muted)]">
          <p className="font-semibold text-[var(--color-text)]">
            2 de 9 módulos ativos
          </p>
          <p>01 Dashboard • 09 Entregas</p>
        </footer>
      </aside>

      {/* ÁREA PRINCIPAL DO MÓDULO SELECIONADO */}
      <div className="flex min-w-0 flex-1 flex-col">
        {activeModule === 'dashboard' ? (
          <DashboardModule onNavigate={handleSelectModule} />
        ) : activeModule === 'deliveries' ? (
          <DeliveryModule />
        ) : (
          <PlannedModuleView
            mod={currentMod}
            onNavigate={handleSelectModule}
          />
        )}
      </div>
    </div>
  );
}
