'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Bike,
  Calendar,
  CheckCircle2,
  Circle,
  ClipboardCheck,
  DollarSign,
  Inbox,
  Plus,
  Trash2,
  Users,
} from 'lucide-react';
import { AppState, fetchAppState, subscribeAppState } from '@/lib/dataService';
import { formatBRL } from '@/lib/geo';
import { ModuleId } from '@/lib/modules';

interface TaskItem {
  id: string;
  title: string;
  department: string;
  owner: string;
  priority: 'alta' | 'media' | 'baixa';
  done: boolean;
}

interface ChecklistItem {
  id: string;
  shift: 'abertura' | 'fechamento';
  label: string;
  done: boolean;
}

const TASKS_KEY = 'rm_dashboard_tasks_v1';
const CHECKLIST_KEY = 'rm_dashboard_checklist_v1';

const INITIAL_TASKS: TaskItem[] = [
  {
    id: 't-1',
    title: 'Conferir estoque de embalagens térmicas e sacolas',
    department: 'Cozinha',
    owner: 'Gerente Cozinha',
    priority: 'alta',
    done: false,
  },
  {
    id: 't-2',
    title: 'Pagar boleto do fornecedor de hortifruti',
    department: 'Financeiro',
    owner: 'Proprietário',
    priority: 'alta',
    done: false,
  },
  {
    id: 't-3',
    title: 'Publicar promoção de combo no Instagram / WhatsApp',
    department: 'Marketing',
    owner: 'Atendimento',
    priority: 'media',
    done: false,
  },
  {
    id: 't-4',
    title: 'Confirmar escala de folgas do fim de semana',
    department: 'Escalas',
    owner: 'Gerente',
    priority: 'media',
    done: true,
  },
  {
    id: 't-5',
    title: 'Renovar certificado de dedetização (vence dia 20)',
    department: 'Administração',
    owner: 'Proprietário',
    priority: 'baixa',
    done: false,
  },
];

const INITIAL_CHECKLIST: ChecklistItem[] = [
  { id: 'c-1', shift: 'abertura', label: 'Ligar fornos, chapas e conferir gás', done: true },
  { id: 'c-2', shift: 'abertura', label: 'Conferir temperatura de geladeiras e freezers', done: true },
  { id: 'c-3', shift: 'abertura', label: 'Abrir lojas no Saipos / iFood / Anota AI', done: false },
  { id: 'c-4', shift: 'abertura', label: 'Confirmar motoboys escalados no turno', done: false },
  { id: 'c-5', shift: 'fechamento', label: 'Fechar caixa e conferir maquininhas', done: false },
  { id: 'c-6', shift: 'fechamento', label: 'Gerar fechamento de KM dos motoboys (Mód. 09)', done: false },
  { id: 'c-7', shift: 'fechamento', label: 'Higienização completa das bancadas e piso', done: false },
];

const AGENDA_ITEMS = [
  { day: 'Hoje • 17:30', title: 'Reunião rápida com equipe antes da abertura', dept: 'Gestão' },
  { day: 'Amanhã • 10:00', title: 'Recebimento de mercadoria (Distribuidora Central)', dept: 'Cozinha' },
  { day: 'Quinta • 14:00', title: 'Vencimento DAS / Impostos mensais', dept: 'Financeiro' },
  { day: 'Sexta • 16:00', title: 'Fechar escala de motoboys do fim de semana', dept: 'Escalas' },
];

const DEPARTMENTS = ['Todos', 'Cozinha', 'Financeiro', 'Administração', 'Marketing', 'Escalas', 'Atendimento'];

interface DashboardModuleProps {
  onNavigate: (id: ModuleId) => void;
}

export default function DashboardModule({ onNavigate }: DashboardModuleProps) {
  const [deliveryState, setDeliveryState] = useState<AppState | null>(null);
  const [tasks, setTasks] = useState<TaskItem[]>(INITIAL_TASKS);
  const [checklist, setChecklist] = useState<ChecklistItem[]>(INITIAL_CHECKLIST);
  const [shiftTab, setShiftTab] = useState<'abertura' | 'fechamento'>('abertura');
  const [deptFilter, setDeptFilter] = useState<string>('Todos');

  // Nova tarefa rápida
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskDept, setNewTaskDept] = useState('Cozinha');
  const [newTaskOwner, setNewTaskOwner] = useState('Gerente');
  const [newTaskPriority, setNewTaskPriority] = useState<'alta' | 'media' | 'baixa'>('media');

  useEffect(() => {
    try {
      const savedTasks = window.localStorage.getItem(TASKS_KEY);
      if (savedTasks) setTasks(JSON.parse(savedTasks) as TaskItem[]);
      const savedCheck = window.localStorage.getItem(CHECKLIST_KEY);
      if (savedCheck) setChecklist(JSON.parse(savedCheck) as ChecklistItem[]);
    } catch {
      // usa padrão
    }

    const load = async () => {
      const data = await fetchAppState();
      setDeliveryState(data);
    };
    load();
    const unsub = subscribeAppState(() => {
      load();
    });
    return () => unsub();
  }, []);

  const persistTasks = (next: TaskItem[]) => {
    setTasks(next);
    window.localStorage.setItem(TASKS_KEY, JSON.stringify(next));
  };

  const persistChecklist = (next: ChecklistItem[]) => {
    setChecklist(next);
    window.localStorage.setItem(CHECKLIST_KEY, JSON.stringify(next));
  };

  const handleAddTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskTitle.trim()) return;
    const item: TaskItem = {
      id: `t-${Date.now()}`,
      title: newTaskTitle.trim(),
      department: newTaskDept,
      owner: newTaskOwner.trim() || 'Equipe',
      priority: newTaskPriority,
      done: false,
    };
    persistTasks([item, ...tasks]);
    setNewTaskTitle('');
  };

  const filteredTasks = useMemo(() => {
    if (deptFilter === 'Todos') return tasks;
    return tasks.filter((t) => t.department === deptFilter);
  }, [tasks, deptFilter]);

  const shiftChecklist = useMemo(
    () => checklist.filter((c) => c.shift === shiftTab),
    [checklist, shiftTab]
  );

  const checklistProgress = useMemo(() => {
    if (shiftChecklist.length === 0) return 0;
    const done = shiftChecklist.filter((c) => c.done).length;
    return Math.round((done / shiftChecklist.length) * 100);
  }, [shiftChecklist]);

  const pendingTasksCount = tasks.filter((t) => !t.done).length;
  const activeDeliveriesCount =
    deliveryState?.deliveries.filter((d) =>
      ['pending', 'called', 'in_transit', 'returning'].includes(d.status)
    ).length ?? 0;
  const onlineCouriersCount =
    deliveryState?.couriers.filter((c) => c.status !== 'offline').length ?? 0;
  const totalFreightToday =
    deliveryState?.deliveries
      .filter((d) => d.status !== 'cancelled' && d.status !== 'pending')
      .reduce((acc, d) => acc + Number(d.total_fee || 0), 0) ?? 0;

  return (
    <div className="flex flex-1 flex-col gap-5 p-4 sm:p-6">
      {/* CABEÇALHO DO MÓDULO 01 */}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-mono text-xs font-semibold uppercase tracking-wider text-[var(--color-primary)]">
            Módulo 01 • Visão Geral
          </p>
          <h1 className="font-bold tracking-tight text-[var(--color-text-strong)] text-[length:var(--text-title)]">
            Painel Central do Restaurante
          </h1>
          <p className="text-xs text-[var(--color-text-muted)]">
            Acompanhe pendências por setor, checklists do turno e operação de entregas em um só lugar.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('deliveries')}
          className="inline-flex items-center gap-2 rounded-lg bg-[var(--color-primary)] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[var(--color-primary-hover)]"
        >
          <Bike className="h-4 w-4" aria-hidden="true" />
          Ir para Módulo 09 — Entregas
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </header>

      {/* KPIs OPERACIONAIS */}
      <section aria-label="Resumo operacional do dia">
        <h2 className="sr-only">Resumo operacional do dia</h2>
        <dl className="kpi-grid">
          <article className="flex flex-col justify-between gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
            <div className="flex items-center justify-between">
              <dt className="text-xs font-medium text-[var(--color-text-muted)]">
                Pendências Abertas
              </dt>
              <ClipboardCheck className="h-4 w-4 text-[var(--color-warning)]" aria-hidden="true" />
            </div>
            <dd className="flex items-baseline justify-between">
              <span className="font-mono font-bold text-[var(--color-text-strong)] text-[length:var(--text-kpi)]">
                {pendingTasksCount}
              </span>
              <span className="text-xs text-[var(--color-text-muted)]">
                {tasks.length - pendingTasksCount} concluídas
              </span>
            </dd>
          </article>

          <article className="flex flex-col justify-between gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
            <div className="flex items-center justify-between">
              <dt className="text-xs font-medium text-[var(--color-text-muted)]">
                Checklist ({shiftTab === 'abertura' ? 'Abertura' : 'Fechamento'})
              </dt>
              <CheckCircle2 className="h-4 w-4 text-[var(--color-success)]" aria-hidden="true" />
            </div>
            <dd className="flex items-baseline justify-between">
              <span className="font-mono font-bold text-[var(--color-text-strong)] text-[length:var(--text-kpi)]">
                {checklistProgress}%
              </span>
              <span className="text-xs text-[var(--color-text-muted)]">
                {shiftChecklist.filter((c) => c.done).length}/{shiftChecklist.length} itens
              </span>
            </dd>
          </article>

          <article className="flex flex-col justify-between gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
            <div className="flex items-center justify-between">
              <dt className="text-xs font-medium text-[var(--color-text-muted)]">
                Entregas Ativas (Mód. 09)
              </dt>
              <Inbox className="h-4 w-4 text-[var(--color-primary)]" aria-hidden="true" />
            </div>
            <dd className="flex items-baseline justify-between">
              <span className="font-mono font-bold text-[var(--color-text-strong)] text-[length:var(--text-kpi)]">
                {activeDeliveriesCount}
              </span>
              <span className="inline-flex items-center gap-1 text-xs text-[var(--color-success)]">
                <Users className="h-3.5 w-3.5" aria-hidden="true" />
                {onlineCouriersCount} motoboys online
              </span>
            </dd>
          </article>

          <article className="flex flex-col justify-between gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
            <div className="flex items-center justify-between">
              <dt className="text-xs font-medium text-[var(--color-text-muted)]">
                Frete Acumulado (Mód. 09)
              </dt>
              <DollarSign className="h-4 w-4 text-[var(--color-success)]" aria-hidden="true" />
            </div>
            <dd className="flex items-baseline justify-between">
              <span className="font-mono font-bold text-[var(--color-success)] text-[length:var(--text-kpi)]">
                {formatBRL(totalFreightToday)}
              </span>
              <button
                type="button"
                onClick={() => onNavigate('deliveries')}
                className="text-xs font-semibold text-[var(--color-primary)] hover:underline"
              >
                Ver detalhes
              </button>
            </dd>
          </article>
        </dl>
      </section>

      {/* GRID PRINCIPAL: TAREFAS POR DEPARTAMENTO + CHECKLIST & AGENDA */}
      <div className="control-tower-grid">
        {/* COLUNA ESQUERDA: TAREFAS E PENDÊNCIAS */}
        <section
          aria-labelledby="tasks-heading"
          className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-5"
        >
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border)] pb-3">
            <div>
              <h2 id="tasks-heading" className="text-sm font-bold text-[var(--color-text-strong)]">
                Tarefas & Pendências por Departamento
              </h2>
              <p className="text-xs text-[var(--color-text-muted)]">
                Nada depende só da memória — delegue e acompanhe o status.
              </p>
            </div>
          </header>

          {/* Filtros de departamento */}
          <nav aria-label="Filtrar por departamento" className="mt-3 flex flex-wrap gap-1.5">
            {DEPARTMENTS.map((dept) => (
              <button
                key={dept}
                type="button"
                aria-pressed={deptFilter === dept}
                onClick={() => setDeptFilter(dept)}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                  deptFilter === dept
                    ? 'border-[var(--color-primary)] bg-[var(--color-primary-soft)] text-[var(--color-primary)]'
                    : 'border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text-muted)] hover:text-[var(--color-text-strong)]'
                }`}
              >
                {dept}
              </button>
            ))}
          </nav>

          {/* Form rápido de nova tarefa */}
          <form onSubmit={handleAddTask} className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-12">
            <input
              type="text"
              aria-label="Descrição da nova tarefa"
              placeholder="Nova tarefa rápida (ex.: Comprar queijo muçarela)..."
              value={newTaskTitle}
              onChange={(e) => setNewTaskTitle(e.target.value)}
              className="rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-3 py-2 text-xs text-[var(--color-text-strong)] sm:col-span-5"
            />
            <select
              aria-label="Departamento"
              value={newTaskDept}
              onChange={(e) => setNewTaskDept(e.target.value)}
              className="rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-2.5 py-2 text-xs text-[var(--color-text-strong)] sm:col-span-3"
            >
              {DEPARTMENTS.filter((d) => d !== 'Todos').map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
            <input
              type="text"
              aria-label="Responsável"
              placeholder="Responsável"
              value={newTaskOwner}
              onChange={(e) => setNewTaskOwner(e.target.value)}
              className="rounded-lg border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-2.5 py-2 text-xs text-[var(--color-text-strong)] sm:col-span-2"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1 rounded-lg bg-[var(--color-primary)] px-3 py-2 text-xs font-semibold text-white hover:bg-[var(--color-primary-hover)] sm:col-span-2"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Criar
            </button>
          </form>

          {/* Lista de tarefas */}
          <ul className="mt-4 divide-y divide-[var(--color-surface-subtle)]">
            {filteredTasks.map((task) => (
              <li key={task.id} className="flex items-start justify-between gap-3 py-3">
                <button
                  type="button"
                  onClick={() =>
                    persistTasks(
                      tasks.map((t) => (t.id === task.id ? { ...t, done: !t.done } : t))
                    )
                  }
                  className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
                >
                  {task.done ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-success)]" aria-hidden="true" />
                  ) : (
                    <Circle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-border-strong)]" aria-hidden="true" />
                  )}
                  <div className="min-w-0">
                    <p
                      className={`text-sm font-medium ${
                        task.done
                          ? 'line-through text-[var(--color-text-muted)]'
                          : 'text-[var(--color-text-strong)]'
                      }`}
                    >
                      {task.title}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="rounded border border-[var(--color-border)] bg-[var(--color-bg)] px-1.5 py-0.5 font-semibold text-[var(--color-text-muted)]">
                        {task.department}
                      </span>
                      <span className="text-[var(--color-text-muted)]">
                        Resp.: {task.owner}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 font-semibold uppercase text-[10px] ${
                          task.priority === 'alta'
                            ? 'bg-[var(--color-danger-soft)] text-[var(--color-danger)]'
                            : task.priority === 'media'
                            ? 'bg-[var(--color-warning-soft)] text-[var(--color-warning)]'
                            : 'bg-[var(--color-surface-subtle)] text-[var(--color-text-muted)]'
                        }`}
                      >
                        {task.priority}
                      </span>
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  aria-label={`Remover tarefa ${task.title}`}
                  onClick={() => persistTasks(tasks.filter((t) => t.id !== task.id))}
                  className="rounded-md p-1.5 text-[var(--color-text-muted)] hover:bg-[var(--color-danger-soft)] hover:text-[var(--color-danger)]"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </section>

        {/* COLUNA DIREITA: CHECKLISTS + AGENDA */}
        <aside className="flex flex-col gap-4">
          <section
            aria-labelledby="checklist-heading"
            className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
          >
            <header className="flex items-center justify-between gap-2">
              <h2 id="checklist-heading" className="text-sm font-bold text-[var(--color-text-strong)]">
                Checklist do Turno
              </h2>
              <span className="font-mono text-xs font-bold text-[var(--color-primary)]">
                {checklistProgress}%
              </span>
            </header>

            <nav aria-label="Alternar turno do checklist" className="mt-2.5 grid grid-cols-2 gap-1 rounded-lg bg-[var(--color-bg)] p-1 border border-[var(--color-border)]">
              <button
                type="button"
                aria-pressed={shiftTab === 'abertura'}
                onClick={() => setShiftTab('abertura')}
                className={`rounded-md py-1.5 text-xs font-semibold transition ${
                  shiftTab === 'abertura'
                    ? 'bg-[var(--color-surface)] text-[var(--color-primary)] border border-[var(--color-border)]'
                    : 'text-[var(--color-text-muted)]'
                }`}
              >
                Abertura
              </button>
              <button
                type="button"
                aria-pressed={shiftTab === 'fechamento'}
                onClick={() => setShiftTab('fechamento')}
                className={`rounded-md py-1.5 text-xs font-semibold transition ${
                  shiftTab === 'fechamento'
                    ? 'bg-[var(--color-surface)] text-[var(--color-primary)] border border-[var(--color-border)]'
                    : 'text-[var(--color-text-muted)]'
                }`}
              >
                Fechamento
              </button>
            </nav>

            <ul className="mt-3 space-y-2">
              {shiftChecklist.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() =>
                      persistChecklist(
                        checklist.map((c) =>
                          c.id === item.id ? { ...c, done: !c.done } : c
                        )
                      )
                    }
                    className="flex w-full items-center gap-2.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-left text-xs transition hover:border-[var(--color-border-strong)]"
                  >
                    {item.done ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--color-success)]" aria-hidden="true" />
                    ) : (
                      <Circle className="h-4 w-4 shrink-0 text-[var(--color-border-strong)]" aria-hidden="true" />
                    )}
                    <span
                      className={
                        item.done
                          ? 'line-through text-[var(--color-text-muted)]'
                          : 'font-medium text-[var(--color-text-strong)]'
                      }
                    >
                      {item.label}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <section
            aria-labelledby="agenda-heading"
            className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4"
          >
            <header className="flex items-center gap-2 border-b border-[var(--color-border)] pb-2.5">
              <Calendar className="h-4 w-4 text-[var(--color-primary)]" aria-hidden="true" />
              <h2 id="agenda-heading" className="text-sm font-bold text-[var(--color-text-strong)]">
                Agenda & Compromissos da Semana
              </h2>
            </header>
            <ul className="mt-3 space-y-2.5">
              {AGENDA_ITEMS.map((ev, idx) => (
                <li
                  key={idx}
                  className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] p-2.5"
                >
                  <p className="font-mono text-[11px] font-semibold text-[var(--color-primary)]">
                    {ev.day} • {ev.dept}
                  </p>
                  <p className="mt-0.5 text-xs font-medium text-[var(--color-text-strong)]">
                    {ev.title}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
