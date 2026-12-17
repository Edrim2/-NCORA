import assert from 'node:assert/strict';
import {
  dateKey, addDays, lastDays, weekdayShort,
  defaultState, parseState, serializeState,
  addTask, toggleTask, removeTask, filterTasks, taskStats,
  addHabit, removeHabit, toggleHabitDay, currentStreak, bestStreak, weekCount,
  createPomodoro, pomodoroStart, pomodoroPause, pomodoroReset, pomodoroTick,
  pomodoroRemaining, pomodoroProgress, formatClock, phaseDurationMs,
} from '../js/logic.js';

const t = (name, fn) => {
  try { fn(); console.log(`✅ ${name}`); }
  catch (e) { console.error(`❌ ${name}: ${e.message}`); process.exitCode = 1; }
};
const ok = (cond, msg) => { if (!cond) throw new Error(msg || 'falhou'); };
const eq = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), msg || `${JSON.stringify(a)} !== ${JSON.stringify(b)}`);

// --- datas ---
t('dateKey usa o dia atual', () => {
  const k = dateKey();
  const now = new Date();
  eq(k, `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`);
});

t('addDays avança e recua', () => {
  eq(addDays('2026-01-31', 1), '2026-02-01');
  eq(addDays('2026-03-01', -1), '2026-02-28');
  eq(addDays('2026-12-31', 1), '2027-01-01');
});

t('lastDays ordena antigo → recente', () => {
  eq(lastDays('2026-06-10', 3), ['2026-06-08', '2026-06-09', '2026-06-10']);
});

t('weekdayShort em português', () => {
  ok(['seg','ter','qua','qui','sex','sáb','dom'].includes(weekdayShort('2026-06-15')), 'segunda esperada');
});

// --- estado ---
t('defaultState tem versão, tarefas, hábitos e pomodoro', () => {
  const s = defaultState();
  ok(s.version === 1);
  ok(Array.isArray(s.tasks) && s.tasks.length === 0);
  ok(Array.isArray(s.habits) && s.habits.length === 0);
  ok(s.pomodoro && s.pomodoro.mode === 'focus');
});

t('serializeState / parseState roundtrip', () => {
  const s = defaultState();
  const parsed = parseState(serializeState(s));
  eq(parsed.version, 1);
});

t('parseState rejeita versão inválida', () => {
  ok(parseState('{"version":99,"tasks":[],"habits":[]}') === null);
  ok(parseState('não é json') === null);
});

// --- tarefas ---
t('addTask insere no início', () => {
  let s = defaultState();
  s = addTask(s, 'A');
  s = addTask(s, 'B');
  eq(s.tasks[0].title, 'B');
  eq(s.tasks[1].title, 'A');
});

t('addTask ignora título vazio', () => {
  let s = defaultState();
  s = addTask(s, '   ');
  eq(s.tasks.length, 0);
});

t('toggleTask inverte done e define doneAt', () => {
  let s = defaultState();
  s = addTask(s, 'Tarefa');
  const id = s.tasks[0].id;
  s = toggleTask(s, id);
  ok(s.tasks[0].done);
  ok(s.tasks[0].doneAt);
  s = toggleTask(s, id);
  ok(!s.tasks[0].done);
  ok(s.tasks[0].doneAt === null);
});

t('removeTask remove pelo id', () => {
  let s = defaultState();
  s = addTask(s, 'X');
  const id = s.tasks[0].id;
  s = removeTask(s, id);
  eq(s.tasks.length, 0);
});

t('taskStats conta corretamente', () => {
  let s = defaultState();
  s = addTask(s, 'A');
  s = addTask(s, 'B');
  s = toggleTask(s, s.tasks[0].id);
  eq(taskStats(s.tasks), { total: 2, done: 1, pending: 1 });
});

t('filterTasks pending/done/all', () => {
  let s = defaultState();
  s = addTask(s, 'A');
  s = addTask(s, 'B');
  s = toggleTask(s, s.tasks[0].id);
  eq(filterTasks(s.tasks, 'pending').length, 1);
  eq(filterTasks(s.tasks, 'done').length, 1);
  eq(filterTasks(s.tasks, 'all').length, 2);
});

// --- hábitos ---
t('addHabit e removeHabit', () => {
  let s = defaultState();
  s = addHabit(s, 'Ler');
  const id = s.habits[0].id;
  eq(s.habits.length, 1);
  s = removeHabit(s, id);
  eq(s.habits.length, 0);
});

t('toggleHabitDay marca e desmarca', () => {
  let s = defaultState();
  s = addHabit(s, 'Ler');
  const id = s.habits[0].id;
  const today = dateKey();
  s = toggleHabitDay(s, id, today);
  ok(s.habits[0].history[today]);
  s = toggleHabitDay(s, id, today);
  ok(!s.habits[0].history[today]);
});

t('currentStreak conta dias consecutivos até hoje', () => {
  const today = dateKey();
  const history = {};
  history[today] = true;
  history[addDays(today, -1)] = true;
  history[addDays(today, -2)] = true;
  eq(currentStreak(history, today), 3);
});

t('currentStreak não conta futuro nem buracos', () => {
  const today = dateKey();
  const history = {};
  history[today] = true;
  history[addDays(today, -2)] = true; // ontem faltou → quebra
  eq(currentStreak(history, today), 1);
});

t('bestStreak encontra a maior sequência', () => {
  const history = {
    '2026-06-01': true,
    '2026-06-02': true,
    '2026-06-03': true,
    '2026-06-05': true,
    '2026-06-06': true,
  };
  eq(bestStreak(history), 3);
});

t('weekCount conta últimos 7 dias', () => {
  const today = dateKey();
  const history = {};
  history[today] = true;
  history[addDays(today, -1)] = true;
  eq(weekCount(history, today), 2);
});

// --- pomodoro ---
t('createPomodoro inicia em foco com duração do config', () => {
  const p = createPomodoro({ focusMin: 25, breakMin: 5, longBreakMin: 15, longEvery: 4 });
  eq(p.mode, 'focus');
  eq(p.remainingMs, 25 * 60000);
  ok(!p.running);
});

t('phaseDurationMs', () => {
  eq(phaseDurationMs({ focusMin: 25, breakMin: 5, longBreakMin: 15, longEvery: 4 }, 'focus'), 25 * 60000);
  eq(phaseDurationMs({ focusMin: 25, breakMin: 5, longBreakMin: 15, longEvery: 4 }, 'break'), 5 * 60000);
  eq(phaseDurationMs({ focusMin: 25, breakMin: 5, longBreakMin: 15, longEvery: 4 }, 'longBreak'), 15 * 60000);
});

t('pomodoroStart/iniciar e pause', () => {
  let p = createPomodoro({ focusMin: 1, breakMin: 1, longBreakMin: 1, longEvery: 4 });
  p = pomodoroStart(p, 1000);
  ok(p.running);
  eq(p.lastTickAt, 1000);
  p = pomodoroPause(p, 105000); // 105s depois → restante = 60000-105000 <0 → 0
  ok(!p.running);
  ok(p.remainingMs <= 0);
});

t('pomodoroTick foco concluído → pausa', () => {
  const config = { focusMin: 1, breakMin: 1, longBreakMin: 1, longEvery: 4 };
  let p = createPomodoro(config);
  p = pomodoroStart(p, 0);
  p = pomodoroTick(p, 61000); // passou do foco
  eq(p.mode, 'break');
  ok(!p.running);
  eq(p.cycle, 1);
});

t('pomodoroTick pausa longa a cada 4', () => {
  const config = { focusMin: 1, breakMin: 1, longBreakMin: 1, longEvery: 4 };
  let p = createPomodoro(config);
  // simplifica: força cycle=3 e foco terminado → próximo deve ser longBreak
  p = { ...p, mode: 'focus', running: true, remainingMs: 0, lastTickAt: 0, cycle: 3 };
  p = pomodoroTick(p, 1000);
  eq(p.mode, 'longBreak');
  eq(p.cycle, 4);
});

t('pomodoroReset volta ao estado inicial', () => {
  let p = createPomodoro({ focusMin: 25, breakMin: 5, longBreakMin: 15, longEvery: 4 });
  p = pomodoroStart(p, 0);
  p = pomodoroReset(p);
  ok(!p.running);
  eq(p.mode, 'focus');
  eq(p.remainingMs, 25 * 60000);
  eq(p.cycle, 0);
});

t('formatClock mm:ss', () => {
  eq(formatClock(0), '00:00');
  eq(formatClock(60000), '01:00');
  eq(formatClock(91000), '01:31');
  eq(formatClock(1500000), '25:00');
});

t('pomodoroProgress 0..1', () => {
  const config = { focusMin: 1, breakMin: 1, longBreakMin: 1, longEvery: 4 };
  const p = createPomodoro(config);
  eq(pomodoroProgress(p, 0), 0); // parado, não começou

  // rodando, já passou todo o tempo → progresso 1
  const running = { ...p, running: true, remainingMs: 60000, lastTickAt: 0 };
  eq(pomodoroProgress(running, 60000), 1);

  // rodando, no início → progresso 0
  const start = { ...p, running: true, remainingMs: 60000, lastTickAt: 60000 };
  eq(pomodoroProgress(start, 60000), 0);
});

console.log('\nTestes concluídos.');
