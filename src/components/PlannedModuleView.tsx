'use client';

import { ArrowRight, CheckCircle2, Layers } from 'lucide-react';
import { ModuleId, RestaurantModuleDef } from '@/lib/modules';

interface PlannedModuleViewProps {
  mod: RestaurantModuleDef;
  onNavigate: (id: ModuleId) => void;
}

export default function PlannedModuleView({
  mod,
  onNavigate,
}: PlannedModuleViewProps) {
  return (
    <section
      aria-labelledby="planned-module-title"
      className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-5 p-4 sm:p-8"
    >
      <article className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border)] pb-4">
          <div className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className="flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--color-primary-soft)] font-mono text-sm font-bold text-[var(--color-primary)]"
            >
              {mod.code}
            </span>
            <div>
              <h1
                id="planned-module-title"
                className="text-lg font-bold text-[var(--color-text-strong)]"
              >
                {mod.title}
              </h1>
              <p className="text-xs text-[var(--color-text-muted)]">
                {mod.subtitle}
              </p>
            </div>
          </div>

          <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-[var(--color-primary-soft)] px-3 py-1 text-xs font-semibold text-[var(--color-primary)]">
            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            {mod.status === 'phase2' ? 'Planejado • Fase 2' : 'Planejado • Fase 3'}
          </span>
        </header>

        <div className="mt-5">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--color-text-muted)]">
            Escopo previsto para este módulo
          </h2>
          <ul className="mt-3 space-y-2.5">
            {mod.features.map((feat, idx) => (
              <li
                key={idx}
                className="flex items-start gap-2.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] px-3.5 py-2.5 text-sm text-[var(--color-text)]"
              >
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-primary)]"
                  aria-hidden="true"
                />
                <span>{feat}</span>
              </li>
            ))}
          </ul>
        </div>

        <footer className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border)] pt-4">
          <p className="text-xs text-[var(--color-text-muted)]">
            Módulos <strong>01 (Dashboard)</strong> e <strong>09 (Entregas)</strong> já estão ativos para validação.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onNavigate('dashboard')}
              className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--color-text)] hover:bg-[var(--color-surface-subtle)]"
            >
              Voltar ao Dashboard
            </button>
            <button
              type="button"
              onClick={() => onNavigate('deliveries')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--color-primary)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--color-primary-hover)]"
            >
              Abrir Módulo 09 — Entregas
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </footer>
      </article>
    </section>
  );
}
