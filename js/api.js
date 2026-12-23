/**
 * IronLog Unified API Client
 * Uses PHP+MySQL (api/*.php) or Python+SQLite when available,
 * and clean browser localStorage + XML assets on static hosting.
 * Starts completely fresh with NO fake sample workouts or metrics.
 */
window.IronLogAPI = (function () {
  let mode = 'api';
  let engineLabel = 'Connecting...';
  const STORAGE_KEY = 'ironlog_local_store_v2';

  async function request(endpoint, options = {}) {
    const resp = await fetch(`api/${endpoint}`, {
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options,
    });
    const text = await resp.text();
    const ct = (resp.headers.get('content-type') || '').toLowerCase();
    let data = null;
    try { data = JSON.parse(text); } catch { throw new Error(`Non-JSON API response (${ct || 'unknown'})`); }
    if (!resp.ok) throw new Error((data && data.error) || `HTTP ${resp.status}`);
    return data;
  }

  function daysAgoIso(days) {
    const d = new Date();
    d.setDate(d.getDate() - days);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }

  function est1rm(w, r) {
    w = Number(w || 0); r = Number(r || 0);
    if (w <= 0 || r <= 0) return 0;
    return r === 1 ? w : Math.round(w * (1 + r / 30) * 100) / 100;
  }

  function loadLocal() {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) { try { return JSON.parse(raw); } catch {} }
    return {
      user: { id: 1, name: 'Athlete', email: '', unit_pref: 'kg', weekly_goal: 3 },
      exercises: [],
      templates: [],
      workouts: [],
      metrics: [],
      catalogLoaded: false,
    };
  }

  function saveLocal(store) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  }

  async function ensureCatalog() {
    const store = loadLocal();
    if (store.catalogLoaded && store.exercises.length && store.templates.length) return store;

    try {
      const exText = await (await fetch('data/exercises.xml')).text();
      const { doc } = window.XMLService.parseXml(exText);
      if (doc && !store.exercises.length) {
        store.exercises = window.XMLService.queryExercisesWithXPath(doc, 'All');
      }
    } catch {}

    const exMap = Object.fromEntries(store.exercises.map((e) => [e.id, e]));

    try {
      const tplText = await (await fetch('data/workout_templates.xml')).text();
      const { doc } = window.XMLService.parseXml(tplText);
      if (doc && !store.templates.length) {
        store.templates = Array.from(doc.querySelectorAll('template')).map((node) => {
          const getText = (tag) => (node.querySelector(tag)?.textContent || '').trim();
          const items = Array.from(node.querySelectorAll('exercises > item')).map((it, idx) => {
            const exId = it.getAttribute('exerciseId');
            const ex = exMap[exId] || { name: exId, category: 'Chest', equipment: 'Other' };
            return {
              exercise_id: exId,
              exercise_name: ex.name,
              category: ex.category,
              equipment: ex.equipment,
              sort_order: idx + 1,
              target_sets: Number(it.getAttribute('sets') || 3),
              target_reps: it.getAttribute('reps') || '8-12',
              rest_seconds: Number(it.getAttribute('restSeconds') || 90),
            };
          });
          return {
            id: node.getAttribute('id'),
            name: getText('name'),
            focus: getText('focus'),
            estimated_minutes: Number(getText('estimatedMinutes') || 45),
            difficulty: getText('difficulty') || 'Intermediate',
            description: getText('description'),
            is_custom: 0,
            exercises: items,
          };
        });
      }
    } catch {}

    store.catalogLoaded = true;
    saveLocal(store);
    return store;
  }

  async function detectBackend() {
    if (location.protocol === 'file:') {
      mode = 'local';
      engineLabel = 'Saved on Device';
      await ensureCatalog();
      return { mode, engine: engineLabel };
    }
    try {
      const res = await request('stats.php');
      mode = 'api';
      engineLabel = res.engine || 'SQL Backend';
      return { mode, engine: engineLabel, stats: res };
    } catch {
      try {
        await request('init_db.php');
        const res = await request('stats.php');
        mode = 'api';
        engineLabel = res.engine || 'SQL Backend';
        return { mode, engine: engineLabel, stats: res };
      } catch {
        mode = 'local';
        engineLabel = 'Saved on Device';
        await ensureCatalog();
        return { mode, engine: engineLabel };
      }
    }
  }

  async function getStats() {
    if (mode === 'api') return request('stats.php');
    const store = await ensureCatalog();
    const today = new Date();
    today.setHours(12, 0, 0, 0);
    const thirtyAgo = daysAgoIso(30);
    const dow = (today.getDay() + 6) % 7;
    const monday = new Date(today);
    monday.setDate(today.getDate() - dow);
    const isoOf = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    const weekStartIso = isoOf(monday);
    const workouts = store.workouts;
    const totalVol = workouts.reduce((s, w) => s + Number(w.total_volume || 0), 0);
    const vol30d = workouts.filter((w) => w.workout_date >= thirtyAgo).reduce((s, w) => s + Number(w.total_volume || 0), 0);
    const workouts30d = workouts.filter((w) => w.workout_date >= thirtyAgo).length;
    const workoutsThisWeek = workouts.filter((w) => w.workout_date >= weekStartIso).length;

    const heatmap = {};
    workouts.forEach((w) => {
      heatmap[w.workout_date] = (heatmap[w.workout_date] || 0) + Number(w.total_volume || 0);
    });

    const weeklyTrend = [];
    for (let i = 7; i >= 0; i--) {
      const s = new Date(monday); s.setDate(monday.getDate() - i * 7);
      const e = new Date(s); e.setDate(s.getDate() + 6);
      const ss = isoOf(s), es = isoOf(e);
      const matching = workouts.filter((w) => w.workout_date >= ss && w.workout_date <= es);
      weeklyTrend.push({
        label: s.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
        volume: Math.round(matching.reduce((sum, w) => sum + Number(w.total_volume || 0), 0)),
        sessions: matching.length,
      });
    }

    let streakWeeks = 0;
    for (let i = weeklyTrend.length - 1; i >= 0; i--) {
      if (weeklyTrend[i].sessions > 0) streakWeeks++;
      else if (i < weeklyTrend.length - 1) break;
    }

    const prMap = {};
    const muscleMap = {};
    workouts.forEach((w) => (w.exercises || []).forEach((ex) => (ex.sets || []).forEach((s) => {
      if (!s.completed || s.set_type === 'warmup') return;
      const vol = Number(s.weight) * Number(s.reps);
      muscleMap[ex.category] = muscleMap[ex.category] || { category: ex.category, sets: 0, volume: 0 };
      muscleMap[ex.category].sets += 1;
      muscleMap[ex.category].volume += vol;
      const rm = est1rm(s.weight, s.reps);
      if (!prMap[ex.exercise_id] || rm > prMap[ex.exercise_id].best_1rm) {
        prMap[ex.exercise_id] = {
          exercise_id: ex.exercise_id,
          exercise_name: ex.exercise_name,
          category: ex.category,
          max_weight: Math.max(Number(s.weight), prMap[ex.exercise_id]?.max_weight || 0),
          best_1rm: Math.max(rm, prMap[ex.exercise_id]?.best_1rm || 0),
          best_set_volume: Math.max(vol, prMap[ex.exercise_id]?.best_set_volume || 0),
          last_performed: w.workout_date,
        };
      }
    })));

    return {
      engine: engineLabel,
      driver: 'local',
      summary: {
        total_workouts: workouts.length,
        workouts_30d: workouts30d,
        workouts_this_week: workoutsThisWeek,
        total_volume: Math.round(totalVol),
        volume_30d: Math.round(vol30d),
        streak_weeks: streakWeeks,
        pr_count: Object.keys(prMap).length,
      },
      weekly_trend: weeklyTrend,
      muscle_split: Object.values(muscleMap).sort((a, b) => b.volume - a.volume),
      personal_records: Object.values(prMap).sort((a, b) => b.best_1rm - a.best_1rm),
      heatmap,
      table_counts: {
        users: 1,
        exercises: store.exercises.length,
        workout_templates: store.templates.length,
        template_exercises: store.templates.reduce((n, t) => n + (t.exercises?.length || 0), 0),
        workouts: store.workouts.length,
        workout_sets: store.workouts.reduce((n, w) => n + (w.total_sets || 0), 0),
        body_metrics: store.metrics.length,
      },
    };
  }

  async function getAuth() {
    if (mode === 'api') return request('auth.php');
    return { authenticated: false, engine: engineLabel, driver: 'local', user: loadLocal().user };
  }

  async function savePreferences(prefs) {
    if (mode === 'api') return request('auth.php?action=preferences', { method: 'POST', body: JSON.stringify(prefs) });
    const store = loadLocal();
    store.user = { ...store.user, ...prefs };
    saveLocal(store);
    return { ok: true, ...prefs };
  }

  async function getExercises() {
    if (mode === 'api') return (await request('exercises.php')).exercises || [];
    return (await ensureCatalog()).exercises;
  }

  async function createExercise(payload) {
    if (mode === 'api') return request('exercises.php', { method: 'POST', body: JSON.stringify(payload) });
    const store = loadLocal();
    const id = payload.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + Date.now().toString(36).slice(-3);
    store.exercises.push({ id, is_custom: 1, default_sets: 3, default_reps: '8-12', ...payload });
    saveLocal(store);
    return { ok: true, id };
  }

  async function getExerciseHistory(exerciseId) {
    if (mode === 'api') return (await request(`exercises.php?history_for=${encodeURIComponent(exerciseId)}`)).history || [];
    return (await ensureCatalog()).workouts.map((w) => {
      const match = (w.exercises || []).find((e) => e.exercise_id === exerciseId);
      if (!match) return null;
      const working = (match.sets || []).filter((s) => s.completed && s.set_type !== 'warmup');
      if (!working.length) return null;
      return {
        date: w.workout_date,
        title: w.title,
        max_weight: Math.max(...working.map((s) => Number(s.weight))),
        est_1rm: Math.max(...working.map((s) => est1rm(s.weight, s.reps))),
        volume: working.reduce((sum, s) => sum + Number(s.weight) * Number(s.reps), 0),
        sets: working.length,
      };
    }).filter(Boolean).sort((a, b) => a.date.localeCompare(b.date));
  }

  async function getTemplates() {
    if (mode === 'api') return (await request('templates.php')).templates || [];
    return (await ensureCatalog()).templates;
  }

  async function createTemplate(payload) {
    if (mode === 'api') return request('templates.php', { method: 'POST', body: JSON.stringify(payload) });
    const store = loadLocal();
    const id = payload.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + Date.now().toString(36).slice(-3);
    store.templates.push({ id, is_custom: 1, ...payload });
    saveLocal(store);
    return { ok: true, id };
  }

  async function deleteTemplate(id) {
    if (mode === 'api') return request(`templates.php?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    const store = loadLocal();
    store.templates = store.templates.filter((t) => t.id !== id);
    saveLocal(store);
    return { ok: true };
  }

  async function getWorkouts() {
    if (mode === 'api') return (await request('workouts.php')).workouts || [];
    return (await ensureCatalog()).workouts;
  }

  async function saveWorkout(payload) {
    if (mode === 'api') return request('workouts.php', { method: payload.id ? 'PUT' : 'POST', body: JSON.stringify(payload) });
    const store = loadLocal();
    let totalVol = 0, totalSets = 0;
    (payload.exercises || []).forEach((ex) => (ex.sets || []).forEach((s) => {
      s.estimated_1rm = est1rm(s.weight, s.reps);
      if (s.completed && Number(s.reps) > 0) {
        totalSets++;
        if (s.set_type !== 'warmup') totalVol += Number(s.weight) * Number(s.reps);
      }
    }));
    const record = { ...payload, id: payload.id || Date.now(), total_volume: totalVol, total_sets: totalSets };
    store.workouts = payload.id ? store.workouts.map((w) => (w.id === payload.id ? record : w)) : [record, ...store.workouts];
    saveLocal(store);
    return { ok: true, workout: record };
  }

  async function deleteWorkout(id) {
    if (mode === 'api') return request(`workouts.php?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    const store = loadLocal();
    store.workouts = store.workouts.filter((w) => Number(w.id) !== Number(id));
    saveLocal(store);
    return { ok: true };
  }

  async function getMetrics() {
    if (mode === 'api') return (await request('metrics.php')).metrics || [];
    return (await ensureCatalog()).metrics;
  }

  async function addMetric(payload) {
    if (mode === 'api') return request('metrics.php', { method: 'POST', body: JSON.stringify(payload) });
    const store = loadLocal();
    store.metrics.push({ id: Date.now(), ...payload });
    store.metrics.sort((a, b) => a.metric_date.localeCompare(b.metric_date));
    saveLocal(store);
    return { ok: true };
  }

  async function deleteMetric(id) {
    if (mode === 'api') return request(`metrics.php?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    const store = loadLocal();
    store.metrics = store.metrics.filter((m) => Number(m.id) !== Number(id));
    saveLocal(store);
    return { ok: true };
  }

  async function exportWorkoutsXml(singleId = null) {
    if (mode === 'api') {
      const resp = await fetch(`api/xml_io.php${singleId ? `?id=${encodeURIComponent(singleId)}` : ''}`);
      if (!resp.ok) throw new Error('Failed to export XML');
      return resp.text();
    }
    const list = await getWorkouts();
    return window.XMLService.buildWorkoutsXml(singleId ? list.filter((w) => Number(w.id) === Number(singleId)) : list, loadLocal().user.unit_pref || 'kg');
  }

  async function importWorkoutsXml(xmlText) {
    if (mode === 'api') {
      const resp = await fetch('api/xml_io.php', { method: 'POST', headers: { 'Content-Type': 'application/xml' }, body: xmlText });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Import failed');
      return data;
    }
    const res = window.XMLService.validateAndParseWorkoutImport(xmlText);
    if (!res.valid) throw new Error(res.errors.join(' '));
    for (const w of res.workouts) await saveWorkout(w);
    return { ok: true, imported: res.workouts.length };
  }

  async function resetAllData() {
    if (mode === 'local') {
      localStorage.removeItem(STORAGE_KEY);
      await ensureCatalog();
      return { ok: true };
    }
    return { ok: false, error: 'Use SQL database tools to clear server records.' };
  }

  return {
    getMode: () => mode,
    getEngineLabel: () => engineLabel,
    detectBackend,
    getStats,
    getAuth,
    savePreferences,
    getExercises,
    createExercise,
    getExerciseHistory,
    getTemplates,
    createTemplate,
    deleteTemplate,
    getWorkouts,
    saveWorkout,
    deleteWorkout,
    getMetrics,
    addMetric,
    deleteMetric,
    exportWorkoutsXml,
    importWorkoutsXml,
    resetAllData,
  };
})();
