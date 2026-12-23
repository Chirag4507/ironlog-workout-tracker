/**
 * IronLog — Simple, Fast, Beginner-Friendly Gym Tracker
 */
(function () {
  const CATEGORIES = ['All', 'Chest', 'Back', 'Legs', 'Shoulders', 'Arms', 'Core', 'Cardio'];
  const KG_TO_LB = 2.20462262;

  const state = {
    view: 'dashboard',
    user: { id: 1, name: 'Athlete', email: '', unit_pref: 'kg', weekly_goal: 3 },
    theme: localStorage.getItem('ironlog_theme') || 'dark',
    engine: 'Saved on Device',
    stats: null,
    exercises: [],
    templates: [],
    workouts: [],
    metrics: [],
    filters: { exerciseCategory: 'All', exerciseQuery: '', historyQuery: '' },
    dataHubTab: 'export',
    xmlPreviewFile: 'workouts-export',
    // Active workout state
    activeWorkout: null,
    sessionSeconds: 0,
    sessionRunning: false,
    sessionInterval: null,
    // Rest timer state
    restSeconds: 90,
    restDefault: 90,
    restRunning: false,
    restInterval: null,
  };

  // --- Helpers ---
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const unit = () => state.user.unit_pref || 'kg';
  const weightStep = () => (unit() === 'lb' ? 5 : 2.5);
  const esc = (str) => String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const todayIso = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const fmtW = (v, d = 1) => { const n = Number(v || 0); return Number.isInteger(n) ? String(n) : n.toFixed(d).replace(/\.0$/, ''); };
  const toDisp = (kg, d = 1) => { const f = Math.pow(10, d); return Math.round((unit() === 'lb' ? Number(kg || 0) * KG_TO_LB : Number(kg || 0)) * f) / f; };
  const toDispVol = (kg) => Math.round(unit() === 'lb' ? Number(kg || 0) * KG_TO_LB : Number(kg || 0));
  const fromDisp = (v, fu = unit()) => { const n = Number(v || 0); return n <= 0 ? 0 : Math.round((fu === 'lb' ? n / KG_TO_LB : n) * 100) / 100; };
  const est1rm = (w, r) => { w = Number(w || 0); r = Number(r || 0); return (w <= 0 || r <= 0) ? 0 : (r === 1 ? w : Math.round(w * (1 + r / 30) * 10) / 10); };
  const fmtSec = (sec) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
  const shortDate = (iso) => iso ? new Date(iso + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '';

  function convertDraftUnits(fu, tu) {
    if (!state.activeWorkout || fu === tu) return;
    const f = tu === 'lb' ? KG_TO_LB : (1 / KG_TO_LB);
    state.activeWorkout.exercises.forEach((ex) => ex.sets.forEach((s) => {
      if (s.weight !== '' && s.weight !== null && Number(s.weight) > 0) {
        s.weight = Math.round(Number(s.weight) * f * 2) / 2;
      }
    }));
  }

  function toast(msg, type = 'info') {
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = msg;
    $('#toastStack').appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateX(12px)';
      el.style.transition = 'all 0.2s ease';
      setTimeout(() => el.remove(), 220);
    }, 2600);
  }

  function playBeep() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      [880, 1174].forEach((freq, i) => {
        const osc = ctx.createOscillator(), gain = ctx.createGain();
        osc.type = 'sine'; osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.08, ctx.currentTime + i * 0.16);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.16 + 0.22);
        osc.connect(gain).connect(ctx.destination);
        osc.start(ctx.currentTime + i * 0.16); osc.stop(ctx.currentTime + i * 0.16 + 0.24);
      });
    } catch {}
  }

  function openModal(title, html, onReady, panelClass = '') {
    $('#modalTitle').textContent = title;
    $('#modalPanel').className = `modal-panel ${panelClass}`.trim();
    $('#modalBody').innerHTML = html;
    $('#modalBackdrop').hidden = false;
    if (onReady) onReady($('#modalBody'));
  }

  function closeModal() {
    $('#modalBackdrop').hidden = true;
    $('#modalPanel').className = 'modal-panel';
    $('#modalBody').innerHTML = '';
  }

  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.theme);
    localStorage.setItem('ironlog_theme', state.theme);
    const icon = $('#themeIcon');
    if (icon) {
      icon.innerHTML = state.theme === 'dark'
        ? '<path d="M12 3a9 9 0 1 0 9 9c0-.46-.04-.92-.1-1.36a5.389 5.389 0 0 1-4.4 2.26 5.403 5.403 0 0 1-3.14-9.8c-.44-.06-.9-.1-1.36-.1z"/>'
        : '<path d="M12 7c-2.76 0-5 2.24-5 5s2.24 5 5 5 5-2.24 5-5-2.24-5-5-5zM2 13h2c.55 0 1-.45 1-1s-.45-1-1-1H2c-.55 0-1 .45-1 1s.45 1 1 1zm18 0h2c.55 0 1-.45 1-1s-.45-1-1-1h-2c-.55 0-1 .45-1 1s.45 1 1 1zM11 2v2c0 .55.45 1 1 1s1-.45 1-1V2c0-.55-.45-1-1-1s-1 .45-1 1zm0 18v2c0 .55.45 1 1 1s1-.45 1-1v-2c0-.55-.45-1-1-1s-1 .45-1 1z"/>';
    }
  }

  function updateDraftBanner() {
    const b = $('#activeDraftBanner');
    if (!b) return;
    const show = Boolean(state.activeWorkout && state.view !== 'logger');
    b.hidden = !show;
    if (show) {
      $('#activeDraftTitle').textContent = state.activeWorkout.title || 'Workout in progress';
      $('#activeDraftClock').textContent = fmtSec(state.sessionSeconds);
    }
  }

  function updateSidebarMeta() {
    $('#engineBadgeText').textContent = state.engine;
    $('#unitToggleLabel').textContent = unit();
    $('#liveWorkoutDot').hidden = !state.activeWorkout;
    if ($('#startWorkoutCtaLabel')) {
      $('#startWorkoutCtaLabel').textContent = state.activeWorkout ? 'Resume Workout' : 'Start Workout';
    }
    const setCnt = (id, n) => { const e = $(id); if (e) e.textContent = n > 0 ? String(n) : ''; };
    setCnt('#navCountHistory', state.workouts.length);
    setCnt('#navCountRoutines', state.templates.length);
    updateDraftBanner();
  }

  // --- Timers ---
  function startSessionClock() {
    if (state.sessionInterval) clearInterval(state.sessionInterval);
    state.sessionRunning = true;
    state.sessionInterval = setInterval(() => {
      if (!state.sessionRunning) return;
      state.sessionSeconds++;
      const f = fmtSec(state.sessionSeconds);
      if ($('#sessionClockDisplay')) $('#sessionClockDisplay').textContent = f;
      if ($('#activeDraftClock')) $('#activeDraftClock').textContent = f;
    }, 1000);
  }

  function stopSessionClock() {
    state.sessionRunning = false;
    if (state.sessionInterval) { clearInterval(state.sessionInterval); state.sessionInterval = null; }
  }

  function showRestTimer(seconds = null) {
    if (seconds !== null) {
      state.restDefault = seconds;
      state.restSeconds = seconds;
    }
    $('#restBanner').hidden = false;
    state.restRunning = true;
    updateRestDisplay();
    if (state.restInterval) clearInterval(state.restInterval);
    state.restInterval = setInterval(() => {
      if (!state.restRunning) return;
      state.restSeconds--;
      updateRestDisplay();
      if (state.restSeconds <= 0) {
        state.restRunning = false;
        clearInterval(state.restInterval);
        playBeep();
        toast('Rest done — next set!', 'pr');
        $('#restToggleRunBtn').textContent = 'Start';
      }
    }, 1000);
    $('#restToggleRunBtn').textContent = 'Pause';
  }

  function updateRestDisplay() {
    const str = fmtSec(Math.max(0, state.restSeconds));
    $('#restTimeDisplay').textContent = str;
    $('#topRestLabel').textContent = state.restRunning ? `Rest ${str}` : 'Rest Timer';
  }

  // --- Data ---
  async function refreshAll() {
    const [stats, exercises, templates, workouts, metrics] = await Promise.all([
      IronLogAPI.getStats(),
      IronLogAPI.getExercises(),
      IronLogAPI.getTemplates(),
      IronLogAPI.getWorkouts(),
      IronLogAPI.getMetrics(),
    ]);
    state.stats = stats;
    state.engine = stats.engine || state.engine;
    state.exercises = exercises;
    state.templates = templates;
    state.workouts = workouts;
    state.metrics = metrics;
    updateSidebarMeta();
  }

  function getLastExerciseSets(exId) {
    for (const w of state.workouts) {
      const ex = (w.exercises || []).find((e) => e.exercise_id === exId);
      if (ex && ex.sets && ex.sets.length) return ex.sets;
    }
    return [];
  }

  function getBest1rm(exId) {
    const pr = (state.stats?.personal_records || []).find((p) => p.exercise_id === exId);
    return pr ? Number(pr.best_1rm || 0) : 0;
  }

  // --- Navigation ---
  const VIEW_META = {
    dashboard: ['Home', 'Start fast and track every set effortlessly'],
    logger: ['Workout', 'Tap − / + to adjust, then ✓ to finish each set'],
    routines: ['Routines', 'Tap any plan to start training immediately'],
    history: ['History', 'Your past workouts — tap Repeat to train again'],
    exercises: ['Exercises', 'Browse exercises and add any lift to your workout'],
    progress: ['Tools', 'Body weight, 1RM calculator, plate loader & PRs'],
    datahub: ['Data & Export', 'Export/Import XML, CSV, XSLT report & SQL schema'],
  };

  function navigate(view) {
    state.view = view;
    $$('.nav-item, .mobile-nav-item[data-view]').forEach((btn) => btn.classList.toggle('active', btn.dataset.view === view));
    $$('.view').forEach((sec) => sec.classList.toggle('active', sec.id === `view-${view}`));
    const [t, s] = VIEW_META[view] || ['IronLog', ''];
    $('#pageTitle').textContent = t;
    $('#pageSubtitle').textContent = s;
    updateDraftBanner();
    renderCurrentView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderCurrentView() {
    switch (state.view) {
      case 'dashboard': renderHome(); break;
      case 'logger': renderLogger(); break;
      case 'routines': renderRoutines(); break;
      case 'history': renderHistory(); break;
      case 'exercises': renderExercises(); break;
      case 'progress': renderProgress(); break;
      case 'datahub': renderDataHub(); break;
    }
  }

  function makeDefaultSets(exId, count = 3, defaultReps = 10) {
    const prev = getLastExerciseSets(exId);
    return Array.from({ length: count }, (_, idx) => ({
      set_number: idx + 1,
      set_type: 'normal',
      weight: prev[idx]?.weight != null ? toDisp(prev[idx].weight) : (prev[0]?.weight != null ? toDisp(prev[0].weight) : 0),
      reps: prev[idx]?.reps ?? defaultReps,
      rpe: '',
      completed: false,
    }));
  }

  function startNewWorkout(template = null, cloneFrom = null) {
    if (cloneFrom) {
      state.activeWorkout = {
        id: cloneFrom._editMode ? cloneFrom.id : null,
        template_id: cloneFrom.template_id || null,
        title: cloneFrom._editMode ? cloneFrom.title : cloneFrom.title,
        workout_date: cloneFrom._editMode ? cloneFrom.workout_date : todayIso(),
        duration_minutes: cloneFrom.duration_minutes || 45,
        notes: cloneFrom.notes || '',
        exercises: (cloneFrom.exercises || []).map((ex) => ({
          exercise_id: ex.exercise_id,
          exercise_name: ex.exercise_name,
          category: ex.category,
          sets: (ex.sets || []).map((s, idx) => ({
            set_number: idx + 1,
            set_type: s.set_type || 'normal',
            weight: toDisp(s.weight),
            reps: s.reps,
            rpe: s.rpe ?? '',
            completed: cloneFrom._editMode ? Boolean(s.completed) : false,
          })),
        })),
      };
    } else if (template) {
      state.activeWorkout = {
        id: null,
        template_id: template.id,
        title: template.name,
        workout_date: todayIso(),
        duration_minutes: Number(template.estimated_minutes || 45),
        notes: '',
        exercises: (template.exercises || []).map((item) => ({
          exercise_id: item.exercise_id,
          exercise_name: item.exercise_name,
          category: item.category,
          sets: makeDefaultSets(item.exercise_id, Number(item.target_sets || 3), parseInt(item.target_reps || '10', 10) || 10),
        })),
      };
    } else {
      state.activeWorkout = {
        id: null,
        template_id: null,
        title: `Workout — ${new Date().toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}`,
        workout_date: todayIso(),
        duration_minutes: 45,
        notes: '',
        exercises: [],
      };
    }
    state.sessionSeconds = 0;
    startSessionClock();
    updateSidebarMeta();
    navigate('logger');
  }

  // --- VIEW 1: Clean, Beginner-Friendly Home ---
  function renderHome() {
    const el = $('#view-dashboard');
    const s = state.stats?.summary || { total_workouts: 0, workouts_this_week: 0, total_volume: 0, pr_count: 0 };
    const goal = Number(state.user.weekly_goal || 3);
    const u = unit();
    const lastW = state.workouts[0] || null;
    const latestWt = state.metrics[state.metrics.length - 1]?.body_weight;

    el.innerHTML = `
      <div class="home-start-card">
        <div>
          <h2>${state.activeWorkout ? 'Keep going!' : (state.workouts.length ? `Ready to train, ${esc(state.user.name || 'Athlete')}?` : 'Start your first workout')}</h2>
          <p>${state.activeWorkout
            ? `${esc(state.activeWorkout.title)} is active — tap to jump back in.`
            : (state.workouts.length
              ? `${s.workouts_this_week} of ${goal} workouts done this week.`
              : 'Pick a ready-made routine below or start a blank workout.')}</p>
        </div>
        <div class="flex-gap">
          ${lastW && !state.activeWorkout ? `<button class="btn btn-secondary" id="homeRepeatLastBtn">↺ Repeat Last</button>` : ''}
          <button class="btn btn-primary" id="homeStartBtn">
            ${state.activeWorkout ? 'Resume Workout →' : '+ Start Blank Workout'}
          </button>
        </div>
      </div>

      <div class="home-stats-row">
        <div class="kpi-card clickable" id="homeStatWeek">
          <div class="kpi-top"><span>This Week</span></div>
          <div class="kpi-value">${s.workouts_this_week}<span style="font-size:15px;font-weight:600;color:var(--text-muted)"> / ${goal}</span></div>
          <div class="kpi-meta">workouts done</div>
        </div>
        <div class="kpi-card clickable" id="homeStatTotal">
          <div class="kpi-top"><span>Total</span></div>
          <div class="kpi-value">${s.total_workouts}</div>
          <div class="kpi-meta">sessions logged</div>
        </div>
        <div class="kpi-card clickable" id="homeStatWeight">
          <div class="kpi-top"><span>Body Weight</span></div>
          <div class="kpi-value">${latestWt ? `${fmtW(toDisp(latestWt))}` : '—'}<span style="font-size:14px;font-weight:600;color:var(--text-muted)"> ${latestWt ? u : ''}</span></div>
          <div class="kpi-meta">${latestWt ? 'tap to update' : 'tap to log'}</div>
        </div>
      </div>

      <div class="section-label-row">
        <h3>Quick Start Routines</h3>
        <button class="btn btn-ghost btn-xs" id="homeSeeRoutines">See all →</button>
      </div>
      <div class="grid-3 mb-16">
        ${state.templates.map((t) => `
          <button type="button" class="quick-routine-btn" data-home-tpl="${esc(t.id)}">
            <div class="quick-routine-meta">
              <span class="badge">${esc(t.difficulty)}</span>
              <span class="card-subtitle">${t.estimated_minutes} min · ${(t.exercises || []).length} moves</span>
            </div>
            <strong>${esc(t.name)}</strong>
            <span>${esc(t.focus)}</span>
          </button>
        `).join('')}
      </div>

      ${state.workouts.length > 0 ? `
        <div class="grid-dash-main">
          <div class="card">
            <div class="card-header">
              <div>
                <h3 class="card-title">Recent Workouts</h3>
                <div class="card-subtitle">Tap Repeat to start again with your last weights</div>
              </div>
              <button class="btn btn-ghost btn-xs" id="homeViewHistory">All →</button>
            </div>
            ${state.workouts.slice(0, 3).map((w) => `
              <div class="workout-item" style="margin-bottom:10px;padding:13px 15px;">
                <div class="workout-item-head" style="margin-bottom:0;">
                  <div>
                    <h4 class="workout-item-title" style="font-size:14.5px;">${esc(w.title)}</h4>
                    <div class="workout-meta">${esc(w.workout_date)} · ${w.total_sets} sets · ${toDispVol(w.total_volume).toLocaleString()} ${u}</div>
                  </div>
                  <div class="workout-actions">
                    <button class="btn btn-secondary btn-xs" data-home-repeat="${w.id}">Repeat</button>
                    <button class="btn btn-ghost btn-xs" data-home-view="${w.id}">View</button>
                  </div>
                </div>
              </div>
            `).join('')}
          </div>
          <div class="card">
            <div class="card-header">
              <h3 class="card-title">Weekly Volume (${u})</h3>
            </div>
            ${IronCharts.renderVolumeBarChart((state.stats?.weekly_trend || []).map((w) => ({ ...w, volume: toDispVol(w.volume) })), u)}
          </div>
        </div>
      ` : ''}
    `;

    $('#homeStartBtn')?.addEventListener('click', () => {
      if (state.activeWorkout) navigate('logger');
      else startNewWorkout(null);
    });
    $('#homeRepeatLastBtn')?.addEventListener('click', () => lastW && startNewWorkout(null, lastW));
    $('#homeStatWeek')?.addEventListener('click', () => navigate('history'));
    $('#homeStatTotal')?.addEventListener('click', () => navigate('history'));
    $('#homeStatWeight')?.addEventListener('click', () => navigate('progress'));
    $('#homeSeeRoutines')?.addEventListener('click', () => navigate('routines'));
    $('#homeViewHistory')?.addEventListener('click', () => navigate('history'));
    $$('[data-home-tpl]', el).forEach((b) => b.addEventListener('click', () => {
      const tpl = state.templates.find((t) => t.id === b.dataset.homeTpl);
      if (tpl) startNewWorkout(tpl);
    }));
    $$('[data-home-repeat]', el).forEach((b) => b.addEventListener('click', () => {
      const w = state.workouts.find((x) => x.id === Number(b.dataset.homeRepeat));
      if (w) startNewWorkout(null, w);
    }));
    $$('[data-home-view]', el).forEach((b) => b.addEventListener('click', () => showWorkoutDetail(Number(b.dataset.homeView))));
  }

  // --- VIEW 2: Fast Gym-Floor Workout Logger ---
  function renderLogger() {
    const el = $('#view-logger');
    if (!state.activeWorkout) {
      const lastW = state.workouts[0] || null;
      el.innerHTML = `
        <div class="card mb-16">
          <div class="card-header">
            <div>
              <h2 class="card-title">Start a Workout</h2>
              <div class="card-subtitle">Tap a routine for instant setup, or start blank</div>
            </div>
            <div class="flex-gap">
              ${lastW ? `<button class="btn btn-secondary btn-sm" id="loggerRepeatLast">↺ Repeat Last</button>` : ''}
              <button class="btn btn-primary btn-sm" id="loggerBlankBtn">+ Blank Workout</button>
            </div>
          </div>
          <div class="grid-3">
            ${state.templates.map((t) => `
              <button type="button" class="quick-routine-btn" data-start-tpl="${esc(t.id)}">
                <div class="quick-routine-meta">
                  <span class="badge">${esc(t.difficulty)}</span>
                  <span class="card-subtitle">${t.estimated_minutes} min</span>
                </div>
                <strong>${esc(t.name)}</strong>
                <span>${(t.exercises || []).length} exercises · ${esc(t.focus)}</span>
              </button>
            `).join('')}
          </div>
        </div>
      `;
      $('#loggerBlankBtn')?.addEventListener('click', () => startNewWorkout(null));
      $('#loggerRepeatLast')?.addEventListener('click', () => lastW && startNewWorkout(null, lastW));
      $$('[data-start-tpl]', el).forEach((b) => b.addEventListener('click', () => {
        const tpl = state.templates.find((t) => t.id === b.dataset.startTpl);
        if (tpl) startNewWorkout(tpl);
      }));
      return;
    }

    const aw = state.activeWorkout;
    const u = unit();
    const step = weightStep();
    let doneCount = 0, totalCount = 0;
    aw.exercises.forEach((ex) => ex.sets.forEach((s) => { totalCount++; if (s.completed) doneCount++; }));

    el.innerHTML = `
      <div class="sticky-workout-bar">
        <div class="sticky-workout-stats">
          <span class="session-clock" style="padding:6px 10px;font-size:14px;">
            <span id="sessionClockDisplay">${fmtSec(state.sessionSeconds)}</span>
            <button class="btn btn-ghost btn-xs" id="toggleClockBtn" title="Pause / Resume">${state.sessionRunning ? '⏸' : '▶'}</button>
          </span>
          <span class="badge" id="loggerSetProgress">${doneCount} / ${totalCount} sets done</span>
        </div>
        <div class="flex-gap">
          <button class="btn btn-secondary btn-sm" id="loggerRestQuickBtn">⏱ Rest</button>
          <button class="btn btn-primary btn-sm" id="loggerSaveBtn">Finish &amp; Save</button>
        </div>
      </div>

      <details class="workout-details-toggle">
        <summary>
          <span><strong>${esc(aw.title)}</strong> · ${esc(aw.workout_date)}</span>
          <span class="card-subtitle">Edit title / notes ▾</span>
        </summary>
        <div class="grid-2 mb-12">
          <div class="field"><label>Workout Name</label><input class="input" id="loggerTitle" value="${esc(aw.title)}" /></div>
          <div class="field"><label>Date</label><input class="input" type="date" id="loggerDate" value="${esc(aw.workout_date)}" /></div>
        </div>
        <div class="field"><label>Notes (optional)</label><textarea class="textarea" id="loggerNotes" placeholder="How did today feel?">${esc(aw.notes)}</textarea></div>
      </details>

      ${aw.exercises.length === 0 ? `
        <div class="card empty-state mb-16">
          <h3>No exercises yet</h3>
          <p>Tap below to add your first exercise.</p>
          <button class="btn btn-primary mt-12" id="emptyAddExBtn">+ Add Exercise</button>
        </div>
      ` : aw.exercises.map((ex, exIdx) => {
        const prevSets = getLastExerciseSets(ex.exercise_id);
        const best1rm = toDisp(getBest1rm(ex.exercise_id));
        return `
          <div class="exercise-log-card">
            <div class="exercise-log-head">
              <div class="exercise-log-title">
                <h3>${esc(ex.exercise_name)}</h3>
                <span class="badge">${esc(ex.category)}</span>
                ${best1rm > 0 ? `<span class="prev-hint">Best: ${fmtW(best1rm)} ${u}</span>` : ''}
              </div>
              <div class="flex-gap">
                <button class="btn btn-ghost btn-xs" data-ex-info="${esc(ex.exercise_id)}" title="Form tips">?</button>
                <button class="btn btn-danger btn-xs" data-remove-ex="${exIdx}" title="Remove exercise">Remove</button>
              </div>
            </div>

            <div class="fast-set-head">
              <span style="text-align:center;">Set</span>
              <span style="text-align:center;">Weight (${u})</span>
              <span style="text-align:center;">Reps</span>
              <span style="text-align:center;">Done</span>
              <span></span>
            </div>

            <div class="fast-set-list">
              ${ex.sets.map((s, sIdx) => {
                const prev = prevSets[sIdx];
                return `
                  <div class="fast-set-row ${s.completed ? 'set-done' : ''}" data-row="${exIdx}:${sIdx}">
                    <div class="set-num-badge" title="${prev ? `Last time: ${fmtW(toDisp(prev.weight))} ${u} × ${prev.reps}` : 'New set'}">${sIdx + 1}</div>
                    <div class="stepper">
                      <button type="button" class="stepper-btn" data-step="-${step}" data-target="weight" data-ex="${exIdx}" data-set="${sIdx}" aria-label="Decrease weight">−</button>
                      <input type="number" inputmode="decimal" step="0.5" min="0" class="stepper-input" data-field="weight" data-ex="${exIdx}" data-set="${sIdx}" value="${s.weight}" />
                      <button type="button" class="stepper-btn" data-step="${step}" data-target="weight" data-ex="${exIdx}" data-set="${sIdx}" aria-label="Increase weight">+</button>
                    </div>
                    <div class="stepper">
                      <button type="button" class="stepper-btn" data-step="-1" data-target="reps" data-ex="${exIdx}" data-set="${sIdx}" aria-label="Decrease reps">−</button>
                      <input type="number" inputmode="numeric" min="0" max="500" class="stepper-input" data-field="reps" data-ex="${exIdx}" data-set="${sIdx}" value="${s.reps}" />
                      <button type="button" class="stepper-btn" data-step="1" data-target="reps" data-ex="${exIdx}" data-set="${sIdx}" aria-label="Increase reps">+</button>
                    </div>
                    <button type="button" class="check-btn check-btn-lg ${s.completed ? 'checked' : ''}" data-toggle-done="${exIdx}:${sIdx}" aria-label="Complete set">✓</button>
                    <button type="button" class="btn btn-ghost btn-xs" style="padding:4px;" data-del-set="${exIdx}:${sIdx}" aria-label="Delete set">✕</button>
                  </div>
                `;
              }).join('')}
            </div>

            <button type="button" class="btn btn-secondary btn-sm mt-12" style="width:100%;" data-add-set="${exIdx}">+ Add Set</button>
          </div>
        `;
      }).join('')}

      <div class="logger-footer-bar">
        <button class="btn btn-secondary" id="loggerAddExBtn" style="flex:1;">+ Add Exercise</button>
        <button class="btn btn-danger" id="loggerDiscardBtn">Discard</button>
      </div>
    `;

    const refreshCounter = () => {
      let d = 0, t = 0;
      aw.exercises.forEach((ex) => ex.sets.forEach((s) => { t++; if (s.completed) d++; }));
      if ($('#loggerSetProgress', el)) $('#loggerSetProgress', el).textContent = `${d} / ${t} sets done`;
    };

    $('#toggleClockBtn')?.addEventListener('click', () => {
      state.sessionRunning = !state.sessionRunning;
      $('#toggleClockBtn').textContent = state.sessionRunning ? '⏸' : '▶';
    });
    $('#loggerRestQuickBtn')?.addEventListener('click', () => showRestTimer(state.restDefault));
    $('#loggerTitle')?.addEventListener('input', (e) => { aw.title = e.target.value; updateDraftBanner(); });
    $('#loggerDate')?.addEventListener('change', (e) => { aw.workout_date = e.target.value; });
    $('#loggerNotes')?.addEventListener('input', (e) => { aw.notes = e.target.value; });

    // Fast − / + steppers
    $$('.stepper-btn', el).forEach((btn) => {
      btn.addEventListener('click', () => {
        const exIdx = Number(btn.dataset.ex);
        const sIdx = Number(btn.dataset.set);
        const field = btn.dataset.target;
        const delta = Number(btn.dataset.step);
        const curr = Number(aw.exercises[exIdx].sets[sIdx][field] || 0);
        const next = Math.max(0, Math.round((curr + delta) * 10) / 10);
        aw.exercises[exIdx].sets[sIdx][field] = next;
        const inp = $(`input[data-field="${field}"][data-ex="${exIdx}"][data-set="${sIdx}"]`, el);
        if (inp) inp.value = next;
      });
    });

    // Direct typing
    $$('[data-field]', el).forEach((inp) => {
      inp.addEventListener('input', (e) => {
        const exIdx = Number(inp.dataset.ex);
        const sIdx = Number(inp.dataset.set);
        aw.exercises[exIdx].sets[sIdx][inp.dataset.field] = e.target.value === '' ? '' : Number(e.target.value);
      });
    });

    // 1-tap Done toggles set & auto-starts rest timer
    $$('[data-toggle-done]', el).forEach((btn) => {
      btn.addEventListener('click', () => {
        const [exIdx, sIdx] = btn.dataset.toggleDone.split(':').map(Number);
        const set = aw.exercises[exIdx].sets[sIdx];
        set.completed = !set.completed;
        btn.classList.toggle('checked', set.completed);
        btn.closest('.fast-set-row')?.classList.toggle('set-done', set.completed);
        refreshCounter();
        if (set.completed) {
          const bestDisp = toDisp(getBest1rm(aw.exercises[exIdx].exercise_id));
          const rm = est1rm(set.weight, set.reps);
          if (bestDisp > 0 && rm > bestDisp) {
            toast(`New PR on ${aw.exercises[exIdx].exercise_name}!`, 'pr');
          }
          showRestTimer(state.restDefault);
        }
      });
    });

    $$('[data-add-set]', el).forEach((btn) => {
      btn.addEventListener('click', () => {
        const sets = aw.exercises[Number(btn.dataset.addSet)].sets;
        const last = sets[sets.length - 1] || { weight: 0, reps: 10 };
        sets.push({ set_number: sets.length + 1, set_type: 'normal', weight: last.weight, reps: last.reps, rpe: '', completed: false });
        renderLogger();
      });
    });

    $$('[data-del-set]', el).forEach((btn) => {
      btn.addEventListener('click', () => {
        const [exIdx, sIdx] = btn.dataset.delSet.split(':').map(Number);
        aw.exercises[exIdx].sets.splice(sIdx, 1);
        renderLogger();
      });
    });

    $$('[data-remove-ex]', el).forEach((btn) => {
      btn.addEventListener('click', () => {
        aw.exercises.splice(Number(btn.dataset.removeEx), 1);
        renderLogger();
      });
    });

    $$('[data-ex-info]', el).forEach((btn) => btn.addEventListener('click', () => showExerciseDetail(btn.dataset.exInfo)));
    $('#emptyAddExBtn')?.addEventListener('click', openExercisePicker);
    $('#loggerAddExBtn')?.addEventListener('click', openExercisePicker);
    $('#loggerDiscardBtn')?.addEventListener('click', () => {
      if (!confirm('Discard this workout?')) return;
      state.activeWorkout = null;
      stopSessionClock();
      updateSidebarMeta();
      renderLogger();
    });

    $('#loggerSaveBtn')?.addEventListener('click', async () => {
      if (!aw.exercises.length) return toast('Add at least one exercise first.', 'error');
      const durMins = Math.max(1, Math.round(state.sessionSeconds / 60) || aw.duration_minutes || 30);
      try {
        await IronLogAPI.saveWorkout({
          ...aw,
          duration_minutes: durMins,
          exercises: aw.exercises.map((ex) => ({
            ...ex,
            sets: ex.sets.map((s) => ({ ...s, weight: fromDisp(s.weight) })),
          })),
        });
        state.activeWorkout = null;
        stopSessionClock();
        await refreshAll();
        updateSidebarMeta();
        toast('Workout saved!');
        navigate('history');
      } catch (err) {
        toast(`Could not save: ${err.message}`, 'error');
      }
    });
  }

  function openExercisePicker() {
    let cat = 'All', q = '';
    const renderList = (c) => {
      const m = state.exercises.filter((e) => (cat === 'All' || e.category === cat) && (!q || `${e.name} ${e.primary_muscles} ${e.equipment}`.toLowerCase().includes(q)));
      $('#pickerList', c).innerHTML = m.map((e) => `
        <div class="workout-item" style="padding:10px 12px;margin-bottom:8px;display:flex;justify-content:space-between;align-items:center;gap:10px;">
          <div>
            <strong>${esc(e.name)}</strong>
            <div class="card-subtitle">${esc(e.category)} · ${esc(e.equipment)}</div>
          </div>
          <button class="btn btn-primary btn-xs" data-pick="${esc(e.id)}">+ Add</button>
        </div>
      `).join('') || '<div class="empty-state"><p>No exercises match.</p></div>';

      $$('[data-pick]', c).forEach((btn) => btn.addEventListener('click', () => {
        const ex = state.exercises.find((x) => x.id === btn.dataset.pick);
        state.activeWorkout.exercises.push({
          exercise_id: ex.id,
          exercise_name: ex.name,
          category: ex.category,
          sets: makeDefaultSets(ex.id, Number(ex.default_sets || 3), 10),
        });
        closeModal();
        renderLogger();
      }));
    };

    openModal('Add Exercise', `
      <input class="input mb-12" id="pickerSearch" placeholder="Search (e.g. bench, squat, curl)..." autocomplete="off" />
      <div class="chips-row mb-12">
        ${CATEGORIES.map((c) => `<button class="chip-btn ${c === 'All' ? 'active' : ''}" data-pcat="${c}">${c}</button>`).join('')}
      </div>
      <div id="pickerList" style="max-height:360px;overflow-y:auto;"></div>
    `, (body) => {
      renderList(body);
      $('#pickerSearch', body).focus();
      $('#pickerSearch', body).addEventListener('input', (e) => { q = e.target.value.trim().toLowerCase(); renderList(body); });
      $$('[data-pcat]', body).forEach((b) => b.addEventListener('click', () => {
        cat = b.dataset.pcat;
        $$('[data-pcat]', body).forEach((x) => x.classList.toggle('active', x === b));
        renderList(body);
      }));
    });
  }

  // --- VIEW 3: Routines ---
  function renderRoutines() {
    const el = $('#view-routines');
    el.innerHTML = `
      <div class="filter-bar" style="justify-content:space-between;">
        <div class="card-subtitle">Tap any routine to start immediately</div>
        <button class="btn btn-primary btn-sm" id="createRoutineBtn">+ New Routine</button>
      </div>
      <div class="grid-3">
        ${state.templates.map((t) => `
          <div class="routine-card">
            <div class="flex-gap" style="justify-content:space-between;">
              <span class="badge">${esc(t.difficulty)}</span>
              <span class="card-subtitle">${t.estimated_minutes} min</span>
            </div>
            <h3>${esc(t.name)}</h3>
            <p>${esc(t.focus)}</p>
            <ul class="routine-ex-list">
              ${(t.exercises || []).map((i) => `<li><span>${esc(i.exercise_name)}</span><span class="mono">${i.target_sets}×${esc(i.target_reps)}</span></li>`).join('')}
            </ul>
            <div class="flex-gap" style="margin-top:auto;">
              <button class="btn btn-primary btn-sm" style="flex:1;" data-launch-tpl="${esc(t.id)}">Start Workout</button>
              ${Number(t.is_custom) === 1 ? `<button class="btn btn-danger btn-sm" data-del-tpl="${esc(t.id)}">✕</button>` : ''}
            </div>
          </div>
        `).join('')}
      </div>
    `;
    $$('[data-launch-tpl]', el).forEach((b) => b.addEventListener('click', () => {
      const tpl = state.templates.find((t) => t.id === b.dataset.launchTpl);
      if (tpl) startNewWorkout(tpl);
    }));
    $$('[data-del-tpl]', el).forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('Delete this routine?')) return;
      await IronLogAPI.deleteTemplate(b.dataset.delTpl);
      await refreshAll();
      toast('Routine deleted.');
      renderRoutines();
    }));
    $('#createRoutineBtn')?.addEventListener('click', openCreateRoutineModal);
  }

  function openCreateRoutineModal() {
    openModal('New Routine', `
      <form id="createRoutineForm" class="field" style="gap:12px;">
        <div class="field"><label>Routine Name *</label><input class="input" name="name" required placeholder="e.g. Chest & Arms" /></div>
        <div class="grid-2">
          <div class="field"><label>Focus</label><input class="input" name="focus" placeholder="Upper body" /></div>
          <div class="field"><label>Minutes</label><input class="input" type="number" name="estimated_minutes" value="45" /></div>
        </div>
        <div class="field">
          <label>Pick Exercises (Ctrl/Cmd + click for multiple)</label>
          <select class="select" name="exercise_ids" multiple size="8">
            ${state.exercises.map((e) => `<option value="${esc(e.id)}">${esc(e.name)} (${esc(e.category)})</option>`).join('')}
          </select>
        </div>
        <div class="flex-gap" style="justify-content:flex-end;">
          <button type="submit" class="btn btn-primary">Save Routine</button>
        </div>
      </form>
    `, (body) => {
      $('#createRoutineForm', body).addEventListener('submit', async (e) => {
        e.preventDefault();
        const form = e.target;
        const selected = Array.from(form.exercise_ids.selectedOptions).map((o) => ({ exercise_id: o.value, target_sets: 3, target_reps: '8-12', rest_seconds: 90 }));
        if (!selected.length) return toast('Pick at least one exercise.', 'error');
        await IronLogAPI.createTemplate({ name: form.name.value, focus: form.focus.value || 'Custom', estimated_minutes: Number(form.estimated_minutes.value || 45), exercises: selected });
        await refreshAll();
        closeModal();
        toast('Routine created!');
        renderRoutines();
      });
    });
  }

  // --- VIEW 4: History ---
  function renderHistory() {
    const el = $('#view-history');
    const u = unit();
    if (!state.workouts.length) {
      el.innerHTML = `
        <div class="card empty-state">
          <h3>No workouts yet</h3>
          <p>Your completed workouts will appear here so you can repeat them in 1 tap.</p>
          <button class="btn btn-primary mt-12" id="histStartFirstBtn">Start Your First Workout</button>
        </div>
      `;
      $('#histStartFirstBtn')?.addEventListener('click', () => navigate('routines'));
      return;
    }

    el.innerHTML = `
      <div class="filter-bar">
        <input class="input search-input" id="historySearch" placeholder="Search past workouts..." value="${esc(state.filters.historyQuery)}" />
      </div>
      <div id="historyList"></div>
    `;

    const renderList = () => {
      const q = state.filters.historyQuery.toLowerCase();
      const filtered = state.workouts.filter((w) => !q || `${w.title} ${w.notes} ${(w.exercises || []).map((e) => e.exercise_name).join(' ')}`.toLowerCase().includes(q));
      const listEl = $('#historyList', el);
      listEl.innerHTML = filtered.length ? filtered.map((w) => `
        <div class="workout-item">
          <div class="workout-item-head">
            <div style="min-width:0;">
              <h3 class="workout-item-title">${esc(w.title)}</h3>
              <div class="workout-meta">${esc(w.workout_date)} · ${w.duration_minutes} min · ${w.total_sets} sets · <strong>${toDispVol(w.total_volume).toLocaleString()} ${u}</strong></div>
            </div>
            <div class="workout-actions">
              <button class="btn btn-primary btn-xs" data-dup-w="${w.id}">Repeat</button>
              <button class="btn btn-secondary btn-xs" data-view-w="${w.id}">View</button>
              <button class="btn btn-danger btn-xs" data-del-w="${w.id}">Delete</button>
            </div>
          </div>
          <div class="workout-pills">
            ${(w.exercises || []).map((ex) => `<span class="badge">${esc(ex.exercise_name)} · ${ex.sets.length} sets</span>`).join('')}
          </div>
        </div>
      `).join('') : '<div class="card empty-state"><h3>No matching workouts</h3><button class="btn btn-secondary btn-sm mt-12" id="clearHistSearchBtn">Clear Search</button></div>';

      $('#clearHistSearchBtn', listEl)?.addEventListener('click', () => { state.filters.historyQuery = ''; renderHistory(); });
      $$('[data-dup-w]', listEl).forEach((b) => b.addEventListener('click', () => { const w = state.workouts.find((x) => x.id === Number(b.dataset.dupW)); if (w) startNewWorkout(null, w); }));
      $$('[data-view-w]', listEl).forEach((b) => b.addEventListener('click', () => showWorkoutDetail(Number(b.dataset.viewW))));
      $$('[data-del-w]', listEl).forEach((b) => b.addEventListener('click', async () => {
        if (!confirm('Delete this workout?')) return;
        await IronLogAPI.deleteWorkout(Number(b.dataset.delW));
        await refreshAll();
        toast('Workout deleted.');
        renderHistory();
      }));
    };
    renderList();
    $('#historySearch')?.addEventListener('input', (e) => { state.filters.historyQuery = e.target.value; renderList(); });
  }

  function showWorkoutDetail(id) {
    const w = state.workouts.find((x) => x.id === id);
    if (!w) return;
    const u = unit();
    openModal(w.title, `
      <div class="flex-gap mb-16" style="justify-content:space-between;">
        <div class="workout-meta">${esc(w.workout_date)} · ${w.duration_minutes} min · ${w.total_sets} sets · <strong>${toDispVol(w.total_volume).toLocaleString()} ${u}</strong></div>
        <button class="btn btn-primary btn-xs" id="modalRepeatBtn">↺ Repeat Workout</button>
      </div>
      ${w.notes ? `<p class="card-subtitle mb-16" style="font-style:italic;">"${esc(w.notes)}"</p>` : ''}
      ${(w.exercises || []).map((ex) => `
        <div class="mb-16">
          <div class="flex-gap mb-12"><strong>${esc(ex.exercise_name)}</strong><span class="badge">${esc(ex.category)}</span></div>
          <div class="table-scroll">
            <table class="data-table">
              <thead><tr><th>Set</th><th>Weight</th><th>Reps</th></tr></thead>
              <tbody>
                ${(ex.sets || []).map((s) => `
                  <tr>
                    <td class="mono">${s.set_number}</td>
                    <td class="mono">${Number(s.weight) > 0 ? `${fmtW(toDisp(s.weight))} ${u}` : 'BW'}</td>
                    <td class="mono">${s.reps}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `).join('')}
    `, () => {
      $('#modalRepeatBtn')?.addEventListener('click', () => { closeModal(); startNewWorkout(null, w); });
    });
  }

  // --- VIEW 5: Exercises ---
  function renderExercises() {
    const el = $('#view-exercises');
    const cat = state.filters.exerciseCategory;
    el.innerHTML = `
      <div class="filter-bar" style="justify-content:space-between;">
        <div class="flex-gap" style="flex:1;">
          <input class="input search-input" id="exSearch" placeholder="Search exercises..." value="${esc(state.filters.exerciseQuery)}" />
          <div class="chips-row">
            ${CATEGORIES.map((c) => `<button class="chip-btn ${cat === c ? 'active' : ''}" data-ecat="${c}">${c}</button>`).join('')}
          </div>
        </div>
        <button class="btn btn-primary btn-sm" id="addCustomExBtn">+ Custom Exercise</button>
      </div>
      <div class="grid-3" id="exercisesGrid"></div>
    `;

    const renderList = () => {
      const q = state.filters.exerciseQuery.toLowerCase();
      const ac = state.filters.exerciseCategory;
      const list = state.exercises.filter((e) => (ac === 'All' || e.category === ac) && (!q || `${e.name} ${e.primary_muscles} ${e.equipment}`.toLowerCase().includes(q)));
      const grid = $('#exercisesGrid', el);
      grid.innerHTML = list.map((e) => `
        <div class="exercise-card" data-open-ex="${esc(e.id)}">
          <div class="flex-gap" style="justify-content:space-between;">
            <span class="badge">${esc(e.category)}</span>
            <span class="card-subtitle">${esc(e.equipment)}</span>
          </div>
          <h3>${esc(e.name)}</h3>
          <p>${esc(e.primary_muscles)}</p>
        </div>
      `).join('') || '<div class="card empty-state" style="grid-column:1/-1;"><h3>No matches</h3><button class="btn btn-secondary btn-sm mt-12" id="clearExBtn">Clear Filters</button></div>';
      $('#clearExBtn', grid)?.addEventListener('click', () => { state.filters.exerciseQuery = ''; state.filters.exerciseCategory = 'All'; renderExercises(); });
      $$('[data-open-ex]', grid).forEach((card) => card.addEventListener('click', () => showExerciseDetail(card.dataset.openEx)));
    };
    renderList();
    $('#exSearch')?.addEventListener('input', (e) => { state.filters.exerciseQuery = e.target.value; renderList(); });
    $$('[data-ecat]', el).forEach((b) => b.addEventListener('click', () => {
      state.filters.exerciseCategory = b.dataset.ecat;
      $$('[data-ecat]', el).forEach((x) => x.classList.toggle('active', x === b));
      renderList();
    }));
    $('#addCustomExBtn')?.addEventListener('click', openAddExerciseModal);
  }

  async function showExerciseDetail(exId) {
    const ex = state.exercises.find((e) => e.id === exId);
    if (!ex) return;
    const history = await IronLogAPI.getExerciseHistory(exId);
    const u = unit();
    openModal(ex.name, `
      <div class="flex-gap mb-12">
        <span class="badge">${esc(ex.category)}</span>
        <span class="badge">${esc(ex.equipment)}</span>
        <span class="badge">${esc(ex.difficulty)}</span>
      </div>
      <p style="margin:0 0 8px;"><strong>Muscles:</strong> ${esc(ex.primary_muscles)}</p>
      <p class="text-muted" style="margin:0 0 16px;">${esc(ex.instructions || 'No form notes yet.')}</p>
      ${history.length ? `
        <h3 class="card-title mb-12">Your Progress (${u})</h3>
        <div class="card mb-16" style="padding:12px;">
          ${IronCharts.renderLineChart(history.map((h) => ({ label: shortDate(h.date), value: toDisp(h.est_1rm) })), 'var(--accent)', u)}
        </div>
      ` : ''}
      <div class="flex-gap" style="justify-content:flex-end;">
        <button class="btn btn-primary btn-sm" id="addExFromDetailBtn">
          ${state.activeWorkout ? '+ Add to Current Workout' : '+ Start Workout with This'}
        </button>
      </div>
    `, (body) => {
      $('#addExFromDetailBtn', body)?.addEventListener('click', () => {
        if (!state.activeWorkout) startNewWorkout(null);
        state.activeWorkout.exercises.push({
          exercise_id: ex.id,
          exercise_name: ex.name,
          category: ex.category,
          sets: makeDefaultSets(ex.id, Number(ex.default_sets || 3), 10),
        });
        closeModal();
        toast(`Added ${ex.name}`);
        navigate('logger');
      });
    });
  }

  function openAddExerciseModal() {
    openModal('Custom Exercise', `
      <form id="customExForm" class="field" style="gap:12px;">
        <div class="field"><label>Name *</label><input class="input" name="name" required placeholder="e.g. Cable Lateral Raise" /></div>
        <div class="grid-2">
          <div class="field"><label>Muscle Group</label><select class="select" name="category">${CATEGORIES.filter((c) => c !== 'All').map((c) => `<option>${c}</option>`).join('')}</select></div>
          <div class="field"><label>Equipment</label><select class="select" name="equipment"><option>Dumbbell</option><option>Barbell</option><option>Cable</option><option>Machine</option><option>Bodyweight</option><option>Other</option></select></div>
        </div>
        <div class="field"><label>Short Form Tip (optional)</label><textarea class="textarea" name="instructions" placeholder="Keep elbows slightly bent..."></textarea></div>
        <div class="flex-gap" style="justify-content:flex-end;"><button type="submit" class="btn btn-primary">Add Exercise</button></div>
      </form>
    `, (body) => {
      $('#customExForm', body).addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await IronLogAPI.createExercise(Object.fromEntries(new FormData(e.target).entries()));
          await refreshAll();
          closeModal();
          toast('Exercise added!');
          renderExercises();
        } catch (err) { toast(err.message, 'error'); }
      });
    });
  }

  // --- VIEW 6: Tools (Body Weight, 1RM, Plate Loader, PRs) ---
  function renderProgress() {
    const el = $('#view-progress');
    const u = unit();
    const m = state.metrics || [];
    const latest = m[m.length - 1];
    const prs = state.stats?.personal_records || [];

    el.innerHTML = `
      <div class="grid-2 mb-16">
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Body Weight</h3>
              <div class="card-subtitle">${latest?.body_weight ? `Latest: ${fmtW(toDisp(latest.body_weight))} ${u}` : 'No entries yet'}</div>
            </div>
            <button class="btn btn-primary btn-xs" id="addMetricBtn">+ Log Weight</button>
          </div>
          ${m.length
            ? IronCharts.renderLineChart(m.filter((x) => x.body_weight != null).map((x) => ({ label: shortDate(x.metric_date), value: toDisp(x.body_weight) })), 'var(--palette-orange)', u)
            : '<div class="empty-state" style="padding:24px 10px;"><p>Tap <strong>+ Log Weight</strong> to start tracking.</p></div>'}
        </div>

        <div class="card">
          <div class="card-header">
            <h3 class="card-title">1RM Calculator</h3>
            <span class="badge">Estimate Max</span>
          </div>
          <div class="grid-2 mb-12">
            <div class="field"><label>Weight (${u})</label><input class="input mono" type="number" step="0.5" id="calcWeight" value="${u === 'lb' ? 135 : 60}" /></div>
            <div class="field"><label>Reps</label><input class="input mono" type="number" min="1" max="30" id="calcReps" value="8" /></div>
          </div>
          <div id="calc1rmOutput"></div>
        </div>
      </div>

      <div class="card mb-16">
        <div class="card-header">
          <div>
            <h3 class="card-title">Plate Calculator</h3>
            <div class="card-subtitle">What to load on each side of a ${u === 'kg' ? '20 kg' : '45 lb'} barbell</div>
          </div>
          <input class="input mono" type="number" step="2.5" id="plateTarget" style="width:100px;" value="${u === 'kg' ? 60 : 135}" />
        </div>
        <div id="plateOutput"></div>
      </div>

      ${prs.length ? `
        <div class="card">
          <div class="card-header">
            <h3 class="card-title">Personal Records</h3>
            <span class="card-subtitle">${prs.length} lifts tracked</span>
          </div>
          <div class="table-scroll">
            <table class="data-table">
              <thead><tr><th>Exercise</th><th>Best Weight</th><th>Est. 1RM</th><th>Date</th></tr></thead>
              <tbody>
                ${prs.map((pr) => `
                  <tr>
                    <td class="nowrap"><strong>${esc(pr.exercise_name)}</strong></td>
                    <td class="mono nowrap">${Number(pr.max_weight) > 0 ? `${fmtW(toDisp(pr.max_weight))} ${u}` : 'BW'}</td>
                    <td class="mono nowrap"><strong class="text-accent">${Number(pr.best_1rm) > 0 ? `${fmtW(toDisp(pr.best_1rm))} ${u}` : 'BW'}</strong></td>
                    <td class="card-subtitle nowrap">${esc(pr.last_performed)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      ` : ''}
    `;

    const update1rm = () => {
      const w = Number($('#calcWeight').value || 0), r = Number($('#calcReps').value || 0), epley = est1rm(w, r);
      $('#calc1rmOutput').innerHTML = `
        <div class="kpi-card" style="padding:14px;background:var(--surface-sunk);">
          <span class="card-subtitle">Estimated 1-Rep Max</span>
          <strong style="font-size:24px;color:var(--accent);" class="mono">${fmtW(epley)} ${u}</strong>
        </div>
      `;
    };
    $('#calcWeight')?.addEventListener('input', update1rm);
    $('#calcReps')?.addEventListener('input', update1rm);
    update1rm();

    const updatePlates = () => {
      const target = Number($('#plateTarget').value || 0);
      const bar = u === 'kg' ? 20 : 45;
      const plates = u === 'kg' ? [25, 20, 15, 10, 5, 2.5, 1.25] : [45, 35, 25, 10, 5, 2.5];
      const colors = { 25: '#ef4444', 20: '#3b82f6', 15: '#eab308', 10: '#22c55e', 5: '#f8fafc', 2.5: '#475569', 1.25: '#64748b', 45: '#3b82f6', 35: '#eab308' };
      let rem = Math.max(0, (target - bar) / 2);
      const used = [];
      for (const p of plates) while (rem >= p - 0.001) { used.push(p); rem -= p; }
      const chip = (list) => list.map((p) => `<div class="plate-chip" style="height:${Math.max(38, Math.min(92, 34 + (u === 'kg' ? p * 2.1 : p * 1.1)))}px;background:${colors[p] || '#475569'};color:${p === 5 ? '#0f172a' : '#fff'};">${p}</div>`).join('');
      $('#plateOutput').innerHTML = `
        <div class="barbell-visual">
          ${chip([...used].reverse())}<div class="bar-collar"></div><div class="bar-shaft"></div><div class="bar-collar"></div>${chip(used)}
        </div>
        <div class="flex-gap mt-12" style="justify-content:space-between;">
          <span class="card-subtitle">Bar: ${bar} ${u}</span>
          <strong class="mono">${used.length ? `${used.join(' + ')} ${u} per side` : 'Empty bar'}</strong>
        </div>
      `;
    };
    $('#plateTarget')?.addEventListener('input', updatePlates);
    updatePlates();

    $('#addMetricBtn')?.addEventListener('click', () => openModal('Log Body Weight', `
      <form id="metricForm" class="field" style="gap:12px;">
        <div class="grid-2">
          <div class="field"><label>Date</label><input class="input" type="date" name="metric_date" value="${todayIso()}" required /></div>
          <div class="field"><label>Weight (${u}) *</label><input class="input" type="number" step="0.1" name="body_weight" required placeholder="${u === 'lb' ? '160' : '72.5'}" /></div>
        </div>
        <div class="flex-gap" style="justify-content:flex-end;"><button class="btn btn-primary" type="submit">Save</button></div>
      </form>
    `, (body) => {
      $('#metricForm', body).addEventListener('submit', async (e) => {
        e.preventDefault();
        const data = Object.fromEntries(new FormData(e.target).entries());
        if (data.body_weight) data.body_weight = fromDisp(data.body_weight);
        await IronLogAPI.addMetric(data);
        await refreshAll();
        closeModal();
        toast('Weight saved!');
        renderProgress();
      });
    }));
  }

  // --- VIEW 7: Data & Export Hub (XML/XSD/DTD/XSLT & SQL for college project) ---
  async function exportAllXml() {
    try {
      XMLService.downloadFile(await IronLogAPI.exportWorkoutsXml(), `ironlog-workouts-${todayIso()}.xml`, 'application/xml');
      toast('Exported XML!');
    } catch (err) { toast(err.message, 'error'); }
  }

  async function renderDataHub() {
    const el = $('#view-datahub');
    const counts = state.stats?.table_counts || {};
    const tab = state.dataHubTab;

    el.innerHTML = `
      <div class="tabs">
        <button class="tab-btn ${tab === 'export' ? 'active' : ''}" data-htab="export">XML Export &amp; Viewer</button>
        <button class="tab-btn ${tab === 'import' ? 'active' : ''}" data-htab="import">Import XML</button>
        <button class="tab-btn ${tab === 'sql' ? 'active' : ''}" data-htab="sql">SQL Schema</button>
      </div>
      <div id="datahubContent"></div>
    `;
    $$('[data-htab]', el).forEach((b) => b.addEventListener('click', () => { state.dataHubTab = b.dataset.htab; renderDataHub(); }));
    const content = $('#datahubContent', el);

    if (tab === 'export') {
      content.innerHTML = `
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">XML / XSD / DTD / XSLT</h3>
              <div class="card-subtitle">Download workouts or inspect XML project files</div>
            </div>
            <div class="flex-gap">
              <button class="btn btn-secondary btn-sm" id="dlCsvBtn">Export CSV</button>
              <button class="btn btn-secondary btn-sm" id="previewXsltBtn">XSLT Report</button>
              <button class="btn btn-primary btn-sm" id="dlXmlBtn">Export XML</button>
            </div>
          </div>
          <div class="chips-row mb-12">
            ${[['workouts-export','My Workouts XML'],['exercises.xml','exercises.xml'],['exercises.xsd','exercises.xsd'],['workout_templates.xml','workout_templates.xml'],['workouts_export.dtd','workouts_export.dtd'],['workout_report.xsl','workout_report.xsl']]
              .map(([id, label]) => `<button class="chip-btn ${state.xmlPreviewFile === id ? 'active' : ''}" data-xfile="${id}">${label}</button>`).join('')}
          </div>
          <div class="code-viewer" id="xmlCodeView">Loading...</div>
        </div>
      `;
      const loadPreview = async () => {
        try {
          const txt = state.xmlPreviewFile === 'workouts-export' ? await IronLogAPI.exportWorkoutsXml() : await (await fetch(`data/${state.xmlPreviewFile}`)).text();
          const v = $('#xmlCodeView', content);
          if (v) v.innerHTML = XMLService.highlightXml(txt);
        } catch (err) {
          const v = $('#xmlCodeView', content);
          if (v) v.textContent = err.message;
        }
      };
      loadPreview();
      $$('[data-xfile]', content).forEach((b) => b.addEventListener('click', () => {
        state.xmlPreviewFile = b.dataset.xfile;
        $$('[data-xfile]', content).forEach((x) => x.classList.toggle('active', x === b));
        loadPreview();
      }));
      $('#dlXmlBtn', content).addEventListener('click', exportAllXml);
      $('#dlCsvBtn', content).addEventListener('click', () => {
        XMLService.downloadFile(XMLService.buildCsv(state.workouts, unit()), `ironlog-workouts-${todayIso()}.csv`, 'text/csv');
        toast('Exported CSV!');
      });
      $('#previewXsltBtn', content).addEventListener('click', async () => {
        try {
          const html = await XMLService.transformWithXslt(await IronLogAPI.exportWorkoutsXml());
          openModal('XSLT HTML Report Preview', `
            <div class="flex-gap mb-12" style="justify-content:flex-end;flex-shrink:0;">
              <button class="btn btn-primary btn-xs" id="xsltDownloadBtn">Download HTML</button>
            </div>
            <iframe class="xslt-frame" id="xsltPreviewFrame" sandbox="allow-same-origin" title="XSLT Report"></iframe>
          `, (body) => {
            $('#xsltPreviewFrame', body).srcdoc = html;
            $('#xsltDownloadBtn', body).addEventListener('click', () => XMLService.downloadFile(html, `ironlog-report-${todayIso()}.html`, 'text/html'));
          }, 'modal-xl');
        } catch (err) { toast(err.message, 'error'); }
      });
    } else if (tab === 'import') {
      content.innerHTML = `
        <div class="card">
          <h3 class="card-title mb-12">Import Workouts from XML</h3>
          <div class="dropzone mb-16" id="xmlDropzone">
            <strong>Click to choose an XML file</strong> or drop it here
            <input type="file" id="xmlFileInput" accept=".xml,application/xml,text/xml" hidden />
          </div>
          <textarea class="textarea mono mb-12" id="xmlPasteArea" rows="6" placeholder="Or paste <workoutLog> XML here..."></textarea>
          <div class="flex-gap">
            <button class="btn btn-secondary" id="validateXmlBtn">Validate</button>
            <button class="btn btn-primary" id="commitImportBtn" disabled>Import</button>
          </div>
          <div id="importValidationBox" class="mt-16"></div>
        </div>
      `;
      let pendingXml = '';
      const runValidation = (xmlStr) => {
        pendingXml = xmlStr;
        const res = XMLService.validateAndParseWorkoutImport(xmlStr);
        const box = $('#importValidationBox', content), commitBtn = $('#commitImportBtn', content);
        if (res.valid) {
          commitBtn.disabled = false;
          box.innerHTML = `<div class="card" style="border-color:rgba(213,91,48,0.45);background:var(--accent-soft);"><strong>✓ Valid XML — ${res.workouts.length} workout(s) ready.</strong></div>`;
        } else {
          commitBtn.disabled = true;
          box.innerHTML = `<div class="card" style="border-color:rgba(244,63,94,0.4);background:var(--rose-soft);color:var(--rose);"><strong>Errors:</strong> ${esc(res.errors.join(' '))}</div>`;
        }
      };
      const dz = $('#xmlDropzone', content);
      dz.addEventListener('click', () => $('#xmlFileInput', content).click());
      dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('dragover'); });
      dz.addEventListener('dragleave', () => dz.classList.remove('dragover'));
      dz.addEventListener('drop', async (e) => { e.preventDefault(); dz.classList.remove('dragover'); const f = e.dataTransfer?.files?.[0]; if (!f) return; const t = await f.text(); $('#xmlPasteArea', content).value = t; runValidation(t); });
      $('#xmlFileInput', content).addEventListener('change', async (e) => { const f = e.target.files[0]; if (!f) return; const t = await f.text(); $('#xmlPasteArea', content).value = t; runValidation(t); });
      $('#validateXmlBtn', content).addEventListener('click', () => runValidation($('#xmlPasteArea', content).value));
      $('#commitImportBtn', content).addEventListener('click', async () => {
        try { const res = await IronLogAPI.importWorkoutsXml(pendingXml); await refreshAll(); toast(`Imported ${res.imported} workout(s)!`); navigate('history'); }
        catch (err) { toast(err.message, 'error'); }
      });
    } else {
      content.innerHTML = `
        <div class="grid-2 mb-16">
          <div class="card">
            <h3 class="card-title mb-12">Storage Summary</h3>
            <table class="data-table">
              <thead><tr><th>Table</th><th style="text-align:right;">Rows</th></tr></thead>
              <tbody>${Object.entries(counts).map(([k, v]) => `<tr><td class="mono">${esc(k)}</td><td style="text-align:right;" class="mono"><strong>${v}</strong></td></tr>`).join('')}</tbody>
            </table>
          </div>
          <div class="card">
            <h3 class="card-title mb-12">Project Stack</h3>
            <ul class="routine-ex-list">
              <li><span>Frontend</span><strong class="mono">HTML5 / CSS3 / JS</strong></li>
              <li><span>Data Format</span><strong class="mono">XML / XSD / DTD / XSLT</strong></li>
              <li><span>Backend</span><strong class="mono">PHP 8 (PDO)</strong></li>
              <li><span>Database</span><strong class="mono">MySQL / SQLite</strong></li>
            </ul>
          </div>
        </div>
        <div class="card">
          <div class="card-header"><h3 class="card-title">database/schema.sql</h3></div>
          <div class="code-viewer" id="sqlSchemaView">Loading...</div>
        </div>
      `;
      try { $('#sqlSchemaView', content).textContent = await (await fetch('database/schema.sql')).text(); }
      catch { $('#sqlSchemaView', content).textContent = 'Unavailable.'; }
    }
  }

  // --- Profile & Settings ---
  function openProfileModal() {
    openModal('Settings', `
      <form id="prefsForm" class="field" style="gap:12px;">
        <div class="field"><label>Your Name</label><input class="input" name="name" value="${esc(state.user.name)}" required /></div>
        <div class="grid-2">
          <div class="field">
            <label>Weight Unit</label>
            <select class="select" name="unit_pref">
              <option value="kg" ${unit() === 'kg' ? 'selected' : ''}>Kilograms (kg)</option>
              <option value="lb" ${unit() === 'lb' ? 'selected' : ''}>Pounds (lb)</option>
            </select>
          </div>
          <div class="field"><label>Weekly Goal (workouts)</label><input class="input" type="number" min="1" max="14" name="weekly_goal" value="${state.user.weekly_goal || 3}" /></div>
        </div>
        <div class="flex-gap mt-12" style="justify-content:space-between;">
          <button type="button" class="btn btn-danger btn-sm" id="resetDataBtn">Reset All Data</button>
          <button type="submit" class="btn btn-primary">Save</button>
        </div>
      </form>
      <div class="card mt-16" style="padding:12px;background:var(--surface-sunk);">
        <div class="flex-gap" style="justify-content:space-between;">
          <span class="card-subtitle">XML Export, Import &amp; SQL Schema</span>
          <button type="button" class="btn btn-secondary btn-xs" id="openDataHubFromProfile">Open Data Hub</button>
        </div>
      </div>
    `, (body) => {
      $('#openDataHubFromProfile', body)?.addEventListener('click', () => { closeModal(); navigate('datahub'); });
      $('#resetDataBtn', body)?.addEventListener('click', async () => {
        if (!confirm('Clear all logged workouts and body weight history?')) return;
        const res = await IronLogAPI.resetAllData();
        if (res.ok) {
          state.activeWorkout = null;
          stopSessionClock();
          await refreshAll();
          closeModal();
          toast('All data cleared.');
          navigate('dashboard');
        } else {
          toast(res.error || 'Could not reset.', 'error');
        }
      });
      $('#prefsForm', body).addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const prefs = { name: fd.get('name'), unit_pref: fd.get('unit_pref'), weekly_goal: Number(fd.get('weekly_goal')) };
        const prevUnit = unit();
        await IronLogAPI.savePreferences(prefs);
        convertDraftUnits(prevUnit, prefs.unit_pref);
        state.user = { ...state.user, ...prefs };
        updateSidebarMeta();
        closeModal();
        toast('Saved!');
        renderCurrentView();
      });
    });
  }

  // --- Bootstrap ---
  async function init() {
    applyTheme();
    $$('.nav-item, .mobile-nav-item[data-view]').forEach((btn) => btn.addEventListener('click', () => navigate(btn.dataset.view)));
    $('#dataHubBtn')?.addEventListener('click', () => navigate('datahub'));
    $('#resumeDraftBtn')?.addEventListener('click', () => navigate('logger'));
    $('#startWorkoutCta')?.addEventListener('click', () => {
      if (state.activeWorkout) navigate('logger');
      else navigate('logger');
    });
    $('#themeToggleBtn')?.addEventListener('click', () => { state.theme = state.theme === 'dark' ? 'light' : 'dark'; applyTheme(); });
    $('#unitToggleBtn')?.addEventListener('click', async () => {
      const prev = unit(), next = prev === 'kg' ? 'lb' : 'kg';
      await IronLogAPI.savePreferences({ ...state.user, unit_pref: next });
      convertDraftUnits(prev, next);
      state.user.unit_pref = next;
      updateSidebarMeta();
      renderCurrentView();
      toast(`Switched to ${next}`);
    });
    $('#profileBtn')?.addEventListener('click', openProfileModal);
    $('#modalCloseBtn')?.addEventListener('click', closeModal);
    $('#modalBackdrop')?.addEventListener('click', (e) => { if (e.target === $('#modalBackdrop')) closeModal(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#modalBackdrop').hidden) closeModal(); });

    // Rest timer controls
    $('#quickRestBtn')?.addEventListener('click', () => { if ($('#restBanner').hidden) showRestTimer(state.restDefault); else $('#restBanner').hidden = true; });
    $$('[data-rest]').forEach((btn) => btn.addEventListener('click', () => showRestTimer(Number(btn.dataset.rest))));
    $('#restMinus15Btn')?.addEventListener('click', () => { state.restSeconds = Math.max(5, state.restSeconds - 15); updateRestDisplay(); });
    $('#restPlus30Btn')?.addEventListener('click', () => { state.restSeconds += 30; updateRestDisplay(); });
    $('#restToggleRunBtn')?.addEventListener('click', () => {
      if (state.restSeconds <= 0) return showRestTimer(state.restDefault);
      state.restRunning = !state.restRunning;
      $('#restToggleRunBtn').textContent = state.restRunning ? 'Pause' : 'Resume';
    });
    $('#restCloseBtn')?.addEventListener('click', () => {
      $('#restBanner').hidden = true;
      state.restRunning = false;
      $('#topRestLabel').textContent = 'Rest Timer';
    });

    const detected = await IronLogAPI.detectBackend();
    state.engine = detected.engine;
    const auth = await IronLogAPI.getAuth();
    if (auth?.user) state.user = auth.user;
    await refreshAll();
    renderCurrentView();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
