// ÂNCORA — aplicação (liga lógica pura ao DOM e ao localStorage)
import {
  defaultState,
  parseState,
  serializeState,
  addTask, toggleTask, removeTask, filterTasks, taskStats,
  addHabit, removeHabit, toggleHabitDay, currentStreak, bestStreak, weekCount,
  dateKey, lastDays, weekdayShort,
  createPomodoro, pomodoroStart, pomodoroPause, pomodoroReset, pomodoroTick,
  pomodoroRemaining, pomodoroProgress, formatClock, PHASE_LABELS,
  phaseDurationMs,
} from './logic.js';

const STORAGE_KEY = 'ancora:v1';

// ---------- Estado ----------
let state = defaultState();
const raw = localStorage.getItem(STORAGE_KEY);
if (raw) {
  const parsed = parseState(raw);
  if (parsed) state = parsed;
}

// ---------- Elementos DOM ----------
const views = {
  tasks: document.getElementById('view-tasks'),
  habits: document.getElementById('view-habits'),
  focus: document.getElementById('view-focus'),
};
const tabs = document.querySelectorAll('.tab');

// Tarefas
const formTask = document.getElementById('form-task');
const inputTask = document.getElementById('input-task');
const listTasks = document.getElementById('list-tasks');
const taskChips = document.querySelectorAll('#view-tasks .chip');
const statsTasks = document.getElementById('stats-tasks');

// Hábitos
const formHabit = document.getElementById('form-habit');
const inputHabit = document.getElementById('input-habit');
const listHabits = document.getElementById('list-habits');

// Foco
const btnToggle = document.getElementById('btn-toggle');
const btnReset = document.getElementById('btn-reset');
const clockEl = document.getElementById('clock');
const phaseLabel = document.getElementById('phase-label');
const ringProgress = document.getElementById('ring-progress');
const sessionsCount = document.getElementById('sessions-count');

// Dialog de confirmação
const dlgConfirm = document.getElementById('dlg-confirm');
const dlgMsg = document.getElementById('dlg-msg');
const dlgCancel = document.getElementById('dlg-cancel');
const dlgOk = document.getElementById('dlg-ok');
let pendingAction = null;

// ---------- Persistência ----------
function save() {
  localStorage.setItem(STORAGE_KEY, serializeState(state));
  updateOfflineBadge();
}

// ---------- Renderização ----------
let currentTaskFilter = 'all';
let currentHabitFilter = 'all';

function render() {
  renderTasks();
  renderHabits();
  renderFocus();
  save();
}

function renderTasks() {
  const all = state.tasks;
  const filtered = filterTasks(all, currentTaskFilter);
  const { total, done, pending } = taskStats(all);

  listTasks.innerHTML = '';
  for (const t of filtered) {
    const li = document.createElement('li');
    li.className = `task-item${t.done ? ' done' : ''}`;
    li.dataset.id = t.id;

    const doneAt = t.doneAt ? new Date(t.doneAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
    li.innerHTML = `
      <label class="task-row">
        <input type="checkbox" class="task-check" ${t.done ? 'checked' : ''} />
        <span class="task-title">${escapeHtml(t.title)}</span>
        ${doneAt ? `<span class="task-meta">feito às ${doneAt}</span>` : ''}
      </label>
      <button class="btn-delete" aria-label="Excluir tarefa">🗑️</button>
    `;

    const check = li.querySelector('.task-check');
    check.addEventListener('change', () => {
      state = toggleTask(state, t.id);
      render();
    });

    li.querySelector('.btn-delete').addEventListener('click', () => {
      askConfirm('Excluir esta tarefa?', () => {
        state = removeTask(state, t.id);
        render();
      });
    });

    listTasks.appendChild(li);
  }

  statsTasks.textContent = `${total} total · ${done} concluída${done !== 1 ? 's' : ''} · ${pending} pendente${pending !== 1 ? 's' : ''}`;
}

function renderHabits() {
  const today = dateKey();
  listHabits.innerHTML = '';

  for (const h of state.habits) {
    const streak = currentStreak(h.history, today);
    const best = bestStreak(h.history);
    const week = weekCount(h.history, today);

    const li = document.createElement('li');
    li.className = 'habit-item';
    li.dataset.id = h.id;

    const days = lastDays(today, 7).reverse(); // mostra da esquerda para a direita: mais antigo → hoje
    const daysHtml = days.map(k => {
      const done = !!h.history[k];
      const label = weekdayShort(k);
      return `<button class="habit-day${done ? ' done' : ''}" data-day="${k}" aria-label="${label} ${k}">${label}</button>`;
    }).join('');

    li.innerHTML = `
      <div class="habit-header">
        <span class="habit-name">${escapeHtml(h.name)}</span>
        <span class="habit-streak">${streak} dia${streak !== 1 ? 's' : ''} · recorde ${best}</span>
      </div>
      <div class="habit-days" role="grid" aria-label="Últimos 7 dias">${daysHtml}</div>
      <div class="hint" style="margin-top:6px;">${week}/7 nesta semana</div>
      <button class="btn-delete" aria-label="Excluir hábito">🗑️</button>
    `;

    li.querySelectorAll('.habit-day').forEach(btn => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.day;
        state = toggleHabitDay(state, h.id, key);
        render();
      });
    });

    li.querySelector('.btn-delete').addEventListener('click', () => {
      askConfirm('Excluir este hábito?', () => {
        state = removeHabit(state, h.id);
        render();
      });
    });

    listHabits.appendChild(li);
  }
}

// ---------- Foco (Pomodoro) ----------
let focusTickId = null;
let focusLastNow = 0;

function renderFocus() {
  const p = state.pomodoro;
  const remaining = pomodoroRemaining(p, Date.now());
  clockEl.textContent = formatClock(remaining);
  phaseLabel.textContent = PHASE_LABELS[p.mode];
  ringProgress.style.strokeDashoffset = 264 * (1 - pomodoroProgress(p, Date.now()));

  btnToggle.textContent = p.running ? 'Pausar' : 'Iniciar';
  sessionsCount.textContent = p.sessionsByDate[dateKey()] || 0;
}

function focusTick() {
  const now = Date.now();
  const next = pomodoroTick(state.pomodoro, now);
  if (next !== state.pomodoro) {
    state.pomodoro = next;
    if (!next.running) clearFocusLoop();
    renderFocus();
    save();
  }
  renderFocus();
}

function startFocusLoop() {
  if (focusTickId) return;
  focusLastNow = Date.now();
  focusTickId = setInterval(focusTick, 250);
  renderFocus();
}

function clearFocusLoop() {
  if (focusTickId) {
    clearInterval(focusTickId);
    focusTickId = null;
  }
}

btnToggle.addEventListener('click', () => {
  const p = state.pomodoro;
  if (p.running) {
    state.pomodoro = pomodoroPause(p, Date.now());
    clearFocusLoop();
  } else {
    state.pomodoro = pomodoroStart(p, Date.now());
    startFocusLoop();
  }
  renderFocus();
  save();
});

btnReset.addEventListener('click', () => {
  clearFocusLoop();
  state.pomodoro = pomodoroReset(state.pomodoro);
  renderFocus();
  save();
});

// ---------- Abas ----------
tabs.forEach(tab => {
  tab.addEventListener('click', () => {
    tabs.forEach(t => {
      t.classList.remove('active');
      t.setAttribute('aria-selected', 'false');
    });
    tab.classList.add('active');
    tab.setAttribute('aria-selected', 'true');

    Object.values(views).forEach(v => v.classList.remove('active'));
    const name = tab.dataset.tab;
    views[name].classList.add('active');

    if (name === 'focus') {
      renderFocus();
      if (state.pomodoro.running) startFocusLoop();
    } else {
      clearFocusLoop();
    }
  });
});

// ---------- Formulários ----------
formTask.addEventListener('submit', (e) => {
  e.preventDefault();
  const title = inputTask.value.trim();
  if (!title) return;
  state = addTask(state, title);
  inputTask.value = '';
  render();
});

formHabit.addEventListener('submit', (e) => {
  e.preventDefault();
  const name = inputHabit.value.trim();
  if (!name) return;
  state = addHabit(state, name);
  inputHabit.value = '';
  render();
});

// Chips de filtro (tarefas)
taskChips.forEach(chip => {
  chip.addEventListener('click', () => {
    taskChips.forEach(c => c.classList.remove('active'));
    chip.classList.add('active');
    currentTaskFilter = chip.dataset.filter;
    renderTasks();
  });
});

// ---------- Dialog de confirmação ----------
function askConfirm(msg, onOk) {
  dlgMsg.textContent = msg;
  dlgConfirm.showModal();
  pendingAction = onOk;

  const cleanup = () => {
    dlgOk.removeEventListener('click', handleOk);
    dlgCancel.removeEventListener('click', handleCancel);
    dlgConfirm.removeEventListener('close', handleClose);
  };

  function handleOk() { cleanup(); if (pendingAction) pendingAction(); pendingAction = null; }
  function handleCancel() { cleanup(); pendingAction = null; }
  function handleClose() { if (pendingAction) { cleanup(); pendingAction = null; } }

  dlgOk.addEventListener('click', handleOk, { once: true });
  dlgCancel.addEventListener('click', handleCancel, { once: true });
  dlgConfirm.addEventListener('close', handleClose, { once: true });
}

// ---------- Util ----------
function escapeHtml(s) {
  const div = document.createElement('div');
  div.textContent = s;
  return div.innerHTML;
}

function updateOfflineBadge() {
  const badge = document.getElementById('footer-offline');
  if (!badge) return;
  badge.textContent = navigator.onLine ? 'Online' : 'Offline';
  badge.className = `badge ${navigator.onLine ? 'online' : 'offline'}`;
  badge.style.background = navigator.onLine ? '#d1fae5' : '#fee2e2';
  badge.style.color = navigator.onLine ? '#065f46' : '#991b1b';
}

window.addEventListener('online', updateOfflineBadge);
window.addEventListener('offline', updateOfflineBadge);
updateOfflineBadge();

// ---------- Inicial ----------
render();
if (state.pomodoro.running) startFocusLoop();
