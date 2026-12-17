// ÂNCORA — lógica pura.
// Sem DOM, sem storage, sem aleatoriedade: todas as funções são determinísticas
// e recebem o tempo explícito como parâmetro, para poderem ser testadas.

const pad = (n) => String(n).padStart(2, '0');

// ---------------------------------------------------------------------------
// Datas (chaves locais "YYYY-MM-DD")
// ---------------------------------------------------------------------------

export function dateKey(ts = Date.now()) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function addDays(key, n) {
  const [y, m, d] = key.split('-').map(Number);
  const t = Date.UTC(y, m - 1, d) + n * 86400000;
  const dt = new Date(t);
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

/** As últimas `n` datas terminando em `today`, da mais antiga para a mais recente. */
export function lastDays(today, n) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) out.push(addDays(today, -i));
  return out;
}

/** Abreviação do dia da semana em português ("seg", "ter", ...). */
export function weekdayShort(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d)
    .toLocaleDateString('pt-PT', { weekday: 'short' })
    .replace('.', '')
    .slice(0, 3);
}

// ---------------------------------------------------------------------------
// Estado
// ---------------------------------------------------------------------------

export const STORAGE_VERSION = 1;

export function defaultState() {
  return {
    version: STORAGE_VERSION,
    tasks: [],
    habits: [],
    pomodoro: createPomodoro(),
  };
}

export function serializeState(state) {
  return JSON.stringify(state);
}

/**
 * Valida e reconstrói o estado a partir de JSON.
 * Devolve `null` se o conteúdo for inutilizável — quem chama cai para defaultState().
 */
export function parseState(raw) {
  let s;
  try {
    s = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    return null;
  }
  if (!s || typeof s !== 'object' || s.version !== STORAGE_VERSION) return null;
  if (!Array.isArray(s.tasks) || !Array.isArray(s.habits)) return null;

  const tasks = s.tasks.filter(
    (t) => t && typeof t.id === 'string' && typeof t.title === 'string',
  );
  const habits = s.habits.filter(
    (h) => h && typeof h.id === 'string' && typeof h.name === 'string',
  ).map((h) => ({
    ...h,
    history:
      h.history && typeof h.history === 'object' && !Array.isArray(h.history)
        ? h.history
        : {},
  }));

  const pomodoro =
    s.pomodoro && typeof s.pomodoro === 'object'
      ? { ...createPomodoro(), ...s.pomodoro }
      : createPomodoro();

  return { version: STORAGE_VERSION, tasks, habits, pomodoro };
}

let idCounter = 0;
function makeId() {
  idCounter += 1;
  return `${Date.now().toString(36)}-${idCounter.toString(36)}`;
}

// ---------------------------------------------------------------------------
// Tarefas
// ---------------------------------------------------------------------------

export function addTask(state, title, now = Date.now()) {
  const trimmed = String(title ?? '').trim();
  if (!trimmed) return state;
  const task = {
    id: makeId(),
    title: trimmed.slice(0, 140),
    done: false,
    createdAt: now,
    doneAt: null,
  };
  // Mais recentes primeiro.
  return { ...state, tasks: [task, ...state.tasks] };
}

export function toggleTask(state, id, now = Date.now()) {
  return {
    ...state,
    tasks: state.tasks.map((t) =>
      t.id === id ? { ...t, done: !t.done, doneAt: !t.done ? now : null } : t,
    ),
  };
}

export function removeTask(state, id) {
  return { ...state, tasks: state.tasks.filter((t) => t.id !== id) };
}

export function filterTasks(tasks, filter) {
  if (filter === 'pending') return tasks.filter((t) => !t.done);
  if (filter === 'done') return tasks.filter((t) => t.done);
  return tasks;
}

export function taskStats(tasks) {
  const done = tasks.filter((t) => t.done).length;
  return { total: tasks.length, done, pending: tasks.length - done };
}

// ---------------------------------------------------------------------------
// Hábitos
// ---------------------------------------------------------------------------

export function addHabit(state, name) {
  const trimmed = String(name ?? '').trim();
  if (!trimmed) return state;
  const habit = { id: makeId(), name: trimmed.slice(0, 60), history: {} };
  return { ...state, habits: [...state.habits, habit] };
}

export function removeHabit(state, id) {
  return { ...state, habits: state.habits.filter((h) => h.id !== id) };
}

/** Marca/desmarca o hábito numa data. Nunca muta o estado original. */
export function toggleHabitDay(state, id, key) {
  return {
    ...state,
    habits: state.habits.map((h) => {
      if (h.id !== id) return h;
      const history = { ...h.history };
      if (history[key]) delete history[key];
      else history[key] = true;
      return { ...h, history };
    }),
  };
}

/**
 * Sequência atual: dias consecutivos terminando hoje.
 * Se hoje ainda não foi feito, a sequência conta até ontem (só quebra
 * quando passa um dia completo sem marcar).
 */
export function currentStreak(history, today = dateKey()) {
  let key = history[today] ? today : addDays(today, -1);
  let n = 0;
  while (history[key]) {
    n += 1;
    key = addDays(key, -1);
  }
  return n;
}

/** Melhor sequência de sempre. */
export function bestStreak(history) {
  const keys = Object.keys(history)
    .filter((k) => history[k])
    .sort();
  let best = 0;
  let run = 0;
  let prev = null;
  for (const k of keys) {
    run = prev && addDays(prev, 1) === k ? run + 1 : 1;
    if (run > best) best = run;
    prev = k;
  }
  return best;
}

/** Quantos dos últimos 7 dias (incluindo hoje) foram marcados. */
export function weekCount(history, today = dateKey()) {
  return lastDays(today, 7).filter((k) => history[k]).length;
}

// ---------------------------------------------------------------------------
// Pomodoro
// ---------------------------------------------------------------------------

export const DEFAULT_POMODORO_CONFIG = {
  focusMin: 25,
  breakMin: 5,
  longBreakMin: 15,
  longEvery: 4,
};

export function phaseDurationMs(config, mode) {
  const min =
    mode === 'focus'
      ? config.focusMin
      : mode === 'longBreak'
        ? config.longBreakMin
        : config.breakMin;
  return Math.max(1, min) * 60000;
}

export function createPomodoro(config = DEFAULT_POMODORO_CONFIG) {
  return {
    config,
    mode: 'focus',
    remainingMs: phaseDurationMs(config, 'focus'),
    running: false,
    lastTickAt: 0,
    cycle: 0, // ciclos de foco concluídos desde a última pausa longa
    sessions: 0,
    sessionsByDate: {},
  };
}

/** Milissegundos restantes no momento `now`. */
export function pomodoroRemaining(p, now) {
  if (!p.running) return p.remainingMs;
  return Math.max(0, p.remainingMs - (now - p.lastTickAt));
}

export function pomodoroStart(p, now) {
  if (p.running) return p;
  return { ...p, running: true, lastTickAt: now };
}

export function pomodoroPause(p, now) {
  if (!p.running) return p;
  return {
    ...p,
    running: false,
    remainingMs: pomodoroRemaining(p, now),
    lastTickAt: now,
  };
}

export function pomodoroReset(p) {
  return {
    ...p,
    mode: 'focus',
    remainingMs: phaseDurationMs(p.config, 'focus'),
    running: false,
    lastTickAt: 0,
    cycle: 0,
  };
}

/**
 * Avança o cronómetro até `now`. Se a fase terminou, muda de fase,
 * pausa e regista a sessão de foco concluída. Caso contrário devolve
 * exatamente o mesmo objeto (sem "churn" de estado a cada relógio).
 */
export function pomodoroTick(p, now) {
  if (!p.running || pomodoroRemaining(p, now) > 0) return p;

  if (p.mode === 'focus') {
    const cycle = p.cycle + 1;
    const mode = cycle % p.config.longEvery === 0 ? 'longBreak' : 'break';
    const key = dateKey(now);
    return {
      ...p,
      mode,
      remainingMs: phaseDurationMs(p.config, mode),
      running: false,
      lastTickAt: now,
      cycle,
      sessions: p.sessions + 1,
      sessionsByDate: { ...p.sessionsByDate, [key]: (p.sessionsByDate[key] || 0) + 1 },
    };
  }

  // Pausa concluída → volta ao foco. A pausa longa reinicia o ciclo de 4.
  const afterLong = p.mode === 'longBreak';
  return {
    ...p,
    mode: 'focus',
    remainingMs: phaseDurationMs(p.config, 'focus'),
    running: false,
    lastTickAt: now,
    cycle: afterLong ? 0 : p.cycle,
  };
}

/** 0..1 — quanto da fase atual já decorreu. */
export function pomodoroProgress(p, now) {
  const total = phaseDurationMs(p.config, p.mode);
  return Math.min(1, Math.max(0, 1 - pomodoroRemaining(p, now) / total));
}

export const PHASE_LABELS = {
  focus: 'FOCO',
  break: 'PAUSA',
  longBreak: 'PAUSA LONGA',
};

/** "25:00" — sempre em mm:ss (horas não existindo num pomodoro). */
export function formatClock(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${pad(m)}:${pad(s)}`;
}
