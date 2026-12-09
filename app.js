/**
 * Kanso Pomodoro Study System — Main Application Controller
 */
(function () {
  'use strict';

  const STORAGE_KEY = 'kanso_pomodoro_v1';
  const RING_CIRCUMFERENCE = 2 * Math.PI * 144; // r = 144 => ~904.78

  const DEFAULT_SETTINGS = {
    focusMin: 25,
    shortMin: 5,
    longMin: 15,
    cyclesBeforeLong: 4,
    dailyGoal: 8,
    alarmPreset: 'zen-bell',
    alarmVolume: 80,
    masterVolume: 75,
    tickingEnabled: false,
    syncAmbientWithTimer: false,
    autoStartBreak: false,
    autoStartFocus: false,
    notificationsEnabled: false,
    theme: 'dark',
  };

  const MODE_META = {
    focus: { label: 'SESSÃO DE FOCO', title: 'Foco', cta: 'Iniciar Foco' },
    short: { label: 'PAUSA CURTA', title: 'Pausa Curta', cta: 'Iniciar Pausa' },
    long: { label: 'PAUSA LONGA', title: 'Pausa Longa', cta: 'Iniciar Pausa' },
  };

  const soundEngine = new window.KansoAudio.SoundEngine();

  /* ---------------- Persistent State ---------------- */

  let state = loadState();

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          settings: { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) },
          tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
          activeTaskId: parsed.activeTaskId || null,
          notes: typeof parsed.notes === 'string' ? parsed.notes : '',
          stats: {
            daily: (parsed.stats && parsed.stats.daily) || {},
            history: (parsed.stats && Array.isArray(parsed.stats.history)) ? parsed.stats.history : [],
          },
          soundVolumes: parsed.soundVolumes || {},
        };
      }
    } catch (_) {}

    return {
      settings: { ...DEFAULT_SETTINGS },
      tasks: [
        {
          id: 'sample-1',
          title: 'Revisar resumo e resolver exercícios práticos',
          tag: 'Estudo',
          estimated: 2,
          completed: 0,
          done: false,
        },
      ],
      activeTaskId: 'sample-1',
      notes: '',
      stats: { daily: {}, history: [] },
      soundVolumes: {},
    };
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {}
  }

  /* ---------------- Runtime Timer State ---------------- */

  let currentMode = 'focus';
  let completedFocusInCycle = 0;
  let totalSeconds = state.settings.focusMin * 60;
  let remainingSeconds = totalSeconds;
  let isRunning = false;
  let endTimestamp = null;
  let timerInterval = null;
  let lastTickSecond = null;
  let newTaskEstimate = 2;

  /* ---------------- DOM References ---------------- */

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  const els = {
    html: document.documentElement,
    body: document.body,
    timeDisplay: $('#timeDisplay'),
    sessionLabel: $('#sessionLabel'),
    ringProgress: $('#ringProgress'),
    cycleDots: $('#cycleDots'),
    startPauseBtn: $('#startPauseBtn'),
    startPauseLabel: $('#startPauseLabel'),
    resetBtn: $('#resetBtn'),
    skipBtn: $('#skipBtn'),
    modeBtns: $$('.mode-btn'),

    activeTaskTitle: $('#activeTaskTitle'),
    activeTaskCount: $('#activeTaskCount'),
    dailyGoalText: $('#dailyGoalText'),
    dailyMinutesText: $('#dailyMinutesText'),
    dailyGoalBar: $('#dailyGoalBar'),

    masterMuteBtn: $('#masterMuteBtn'),
    masterVolumeTop: $('#masterVolumeTop'),
    miniVisualizer: $('#miniVisualizer'),
    zenModeBtn: $('#zenModeBtn'),
    zenExitBtn: $('#zenExitBtn'),
    themeToggleBtn: $('#themeToggleBtn'),
    settingsBtn: $('#settingsBtn'),

    panelTabs: $$('.panel-tab'),
    tabContents: $$('.tab-content'),
    tasksBadge: $('#tasksBadge'),

    soundMixerGrid: $('#soundMixerGrid'),
    stopAllSoundsBtn: $('#stopAllSoundsBtn'),
    presetChips: $$('.preset-chip'),
    alarmChips: $$('.alarm-chip'),
    testAlarmBtn: $('#testAlarmBtn'),
    tickingToggle: $('#tickingToggle'),
    syncAudioToggle: $('#syncAudioToggle'),

    taskForm: $('#taskForm'),
    taskInput: $('#taskInput'),
    taskTag: $('#taskTag'),
    estMinus: $('#estMinus'),
    estPlus: $('#estPlus'),
    estValue: $('#estValue'),
    taskList: $('#taskList'),
    tasksEmptyState: $('#tasksEmptyState'),
    clearDoneTasksBtn: $('#clearDoneTasksBtn'),

    studyNotes: $('#studyNotes'),
    notesSaveStatus: $('#notesSaveStatus'),
    notesCharCount: $('#notesCharCount'),
    copyNotesBtn: $('#copyNotesBtn'),

    statTodayPomos: $('#statTodayPomos'),
    statTotalHours: $('#statTotalHours'),
    statStreak: $('#statStreak'),
    weekChart: $('#weekChart'),
    historyList: $('#historyList'),
    historyEmpty: $('#historyEmpty'),
    resetStatsBtn: $('#resetStatsBtn'),

    settingsModal: $('#settingsModal'),
    closeSettingsBtn: $('#closeSettingsBtn'),
    settingsForm: $('#settingsForm'),
    resetDefaultsBtn: $('#resetDefaultsBtn'),
    cfgFocus: $('#cfgFocus'),
    cfgShort: $('#cfgShort'),
    cfgLong: $('#cfgLong'),
    cfgCycles: $('#cfgCycles'),
    cfgDailyGoal: $('#cfgDailyGoal'),
    cfgAlarmVol: $('#cfgAlarmVol'),
    cfgAutoBreak: $('#cfgAutoBreak'),
    cfgAutoFocus: $('#cfgAutoFocus'),
    cfgNotifications: $('#cfgNotifications'),

    toastContainer: $('#toastContainer'),
  };

  /* ---------------- Utilities ---------------- */

  function getDateKey(date = new Date()) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function formatTime(sec) {
    const clamped = Math.max(0, Math.ceil(sec));
    const m = Math.floor(clamped / 60);
    const s = clamped % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function showToast(message) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = message;
    els.toastContainer.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(8px)';
      el.style.transition = 'all 0.25s ease';
      setTimeout(() => el.remove(), 260);
    }, 3200);
  }

  function sendNotification(title, body) {
    if (!state.settings.notificationsEnabled || !('Notification' in window)) return;
    if (Notification.permission === 'granted') {
      try {
        new Notification(title, { body });
      } catch (_) {}
    }
  }

  /* ---------------- Timer Logic (Drift-Free) ---------------- */

  function getDurationForMode(mode) {
    if (mode === 'focus') return state.settings.focusMin * 60;
    if (mode === 'short') return state.settings.shortMin * 60;
    return state.settings.longMin * 60;
  }

  function setMode(mode, { autoStart = false } = {}) {
    stopTimer();
    currentMode = mode;
    totalSeconds = getDurationForMode(mode);
    remainingSeconds = totalSeconds;
    els.html.setAttribute('data-mode', mode);

    els.modeBtns.forEach((btn) => {
      const isActive = btn.dataset.mode === mode;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', String(isActive));
    });

    updateTimerUI();
    renderCycleDots();

    if (autoStart) {
      startTimer();
    } else {
      syncAmbientPlayback();
    }
  }

  function startTimer() {
    if (isRunning) return;
    soundEngine.ensureContext();
    isRunning = true;
    endTimestamp = Date.now() + remainingSeconds * 1000;
    lastTickSecond = Math.ceil(remainingSeconds);

    els.startPauseBtn.classList.add('running');
    els.startPauseLabel.textContent = 'Pausar';
    syncAmbientPlayback();

    timerInterval = setInterval(onTimerTick, 200);
    updateTimerUI();
  }

  function stopTimer() {
    if (!isRunning) return;
    isRunning = false;
    clearInterval(timerInterval);
    timerInterval = null;
    if (endTimestamp) {
      remainingSeconds = Math.max(0, (endTimestamp - Date.now()) / 1000);
    }
    endTimestamp = null;

    els.startPauseBtn.classList.remove('running');
    els.startPauseLabel.textContent = remainingSeconds < totalSeconds ? 'Continuar' : MODE_META[currentMode].cta;
    syncAmbientPlayback();
    updateTimerUI();
  }

  function resetTimer() {
    stopTimer();
    totalSeconds = getDurationForMode(currentMode);
    remainingSeconds = totalSeconds;
    els.startPauseLabel.textContent = MODE_META[currentMode].cta;
    updateTimerUI();
  }

  function onTimerTick() {
    if (!isRunning || !endTimestamp) return;
    const left = (endTimestamp - Date.now()) / 1000;
    remainingSeconds = Math.max(0, left);

    const wholeSec = Math.ceil(remainingSeconds);
    if (wholeSec !== lastTickSecond) {
      lastTickSecond = wholeSec;
      if (state.settings.tickingEnabled && currentMode === 'focus' && wholeSec > 0) {
        soundEngine.playTick(wholeSec % 2 === 0);
      }
      updateTimerUI();
    }

    if (remainingSeconds <= 0) {
      completeCurrentSession();
    }
  }

  function completeCurrentSession(skipped = false) {
    stopTimer();

    if (currentMode === 'focus') {
      stopAmbientSounds();

      if (!skipped) {
        soundEngine.playAlarm(state.settings.alarmPreset);
        recordCompletedFocus();
      }
      completedFocusInCycle += 1;
      const isLongBreak = completedFocusInCycle >= state.settings.cyclesBeforeLong;
      if (isLongBreak) {
        completedFocusInCycle = 0;
      }
      const nextMode = isLongBreak ? 'long' : 'short';
      const msg = isLongBreak
        ? 'Ciclo completo! Hora da pausa longa.'
        : 'Bloco de foco concluído! Faça uma pausa curta.';

      if (!skipped) {
        showToast(msg);
        sendNotification('Kanso Pomodoro', msg);
      }

      setMode(nextMode, { autoStart: !skipped && state.settings.autoStartBreak });
    } else {
      if (!skipped) {
        soundEngine.playAlarm(state.settings.alarmPreset);
      }
      const msg = 'Pausa finalizada! Pronto para o próximo foco?';
      if (!skipped) {
        showToast(msg);
        sendNotification('Kanso Pomodoro', msg);
      }
      setMode('focus', { autoStart: !skipped && state.settings.autoStartFocus });
    }
  }

  function recordCompletedFocus() {
    const minutes = state.settings.focusMin;
    const today = getDateKey();
    if (!state.stats.daily[today]) {
      state.stats.daily[today] = { pomos: 0, minutes: 0 };
    }
    state.stats.daily[today].pomos += 1;
    state.stats.daily[today].minutes += minutes;

    const activeTask = state.tasks.find((t) => t.id === state.activeTaskId);
    if (activeTask) {
      activeTask.completed = (activeTask.completed || 0) + 1;
    }

    state.stats.history.unshift({
      ts: Date.now(),
      minutes,
      taskTitle: activeTask ? activeTask.title : 'Sessão livre de foco',
      tag: activeTask ? activeTask.tag : 'Foco',
    });
    if (state.stats.history.length > 40) {
      state.stats.history.length = 40;
    }

    saveState();
    renderTasks();
    renderActiveTask();
    renderStats();
  }

  function updateTimerUI() {
    const formatted = formatTime(remainingSeconds);
    els.timeDisplay.textContent = formatted;
    els.sessionLabel.textContent = MODE_META[currentMode].label;

    const ratio = totalSeconds > 0 ? Math.max(0, Math.min(1, remainingSeconds / totalSeconds)) : 0;
    const offset = RING_CIRCUMFERENCE * (1 - ratio);
    els.ringProgress.style.strokeDasharray = String(RING_CIRCUMFERENCE);
    els.ringProgress.style.strokeDashoffset = String(offset);

    if (!isRunning) {
      els.startPauseLabel.textContent =
        remainingSeconds < totalSeconds && remainingSeconds > 0 ? 'Continuar' : MODE_META[currentMode].cta;
    }

    document.title = isRunning
      ? `${formatted} • ${MODE_META[currentMode].title} — Kanso`
      : `Kanso — Estudos Pomodoro & Sons`;
  }

  function renderCycleDots() {
    const total = state.settings.cyclesBeforeLong;
    els.cycleDots.innerHTML = '';
    for (let i = 0; i < total; i++) {
      const dot = document.createElement('span');
      dot.className = 'cycle-dot';
      if (i < completedFocusInCycle) {
        dot.classList.add('done');
      } else if (i === completedFocusInCycle && currentMode === 'focus') {
        dot.classList.add('current');
      }
      els.cycleDots.appendChild(dot);
    }
  }

  function syncAmbientPlayback() {
    if (!state.settings.syncAmbientWithTimer) {
      soundEngine.setAmbientSuspended(false);
      return;
    }
    const shouldPlay = isRunning && currentMode === 'focus';
    soundEngine.setAmbientSuspended(!shouldPlay);
  }

  /* ---------------- Sound Mixer UI ---------------- */

  function renderSoundMixer() {
    els.soundMixerGrid.innerHTML = '';
    window.KansoAudio.SOUND_CATALOG.forEach((item) => {
      const savedVol = state.soundVolumes[item.id];
      if (typeof savedVol === 'number') {
        soundEngine.setChannelVolume(item.id, savedVol);
      }
      const ch = soundEngine.getChannelState(item.id);
      const pct = Math.round(ch.volume * 100);

      const card = document.createElement('div');
      card.className = `sound-card${ch.active ? ' active' : ''}`;
      card.dataset.soundId = item.id;
      card.innerHTML = `
        <div class="sound-card-top">
          <button type="button" class="sound-toggle-btn" aria-pressed="${ch.active}">
            <span class="sound-icon" aria-hidden="true">${item.icon}</span>
            <span>
              <span class="sound-name">${item.name}</span>
              <span class="sound-desc">${item.desc}</span>
            </span>
          </button>
          <span class="sound-vol-label">${pct}%</span>
        </div>
        <input type="range" class="sound-slider" min="0" max="100" value="${pct}" aria-label="Volume de ${item.name}" />
      `;

      const toggleBtn = card.querySelector('.sound-toggle-btn');
      const slider = card.querySelector('.sound-slider');
      const volLabel = card.querySelector('.sound-vol-label');

      toggleBtn.addEventListener('click', () => {
        const active = soundEngine.toggleChannel(item.id);
        card.classList.toggle('active', active);
        toggleBtn.setAttribute('aria-pressed', String(active));
        clearActivePresetChips();
        syncAmbientPlayback();
      });

      slider.addEventListener('input', () => {
        const v = Number(slider.value) / 100;
        volLabel.textContent = `${slider.value}%`;
        soundEngine.setChannelVolume(item.id, v);
        state.soundVolumes[item.id] = v;
        saveState();

        if (v > 0 && !soundEngine.getChannelState(item.id).active) {
          soundEngine.toggleChannel(item.id, true);
          card.classList.add('active');
          toggleBtn.setAttribute('aria-pressed', 'true');
          syncAmbientPlayback();
        } else if (v === 0 && soundEngine.getChannelState(item.id).active) {
          soundEngine.toggleChannel(item.id, false);
          card.classList.remove('active');
          toggleBtn.setAttribute('aria-pressed', 'false');
        }
        clearActivePresetChips();
      });

      els.soundMixerGrid.appendChild(card);
    });
  }

  function refreshSoundCardsUI() {
    $$('.sound-card').forEach((card) => {
      const id = card.dataset.soundId;
      const ch = soundEngine.getChannelState(id);
      if (!ch) return;
      const pct = Math.round(ch.volume * 100);
      card.classList.toggle('active', ch.active);
      card.querySelector('.sound-toggle-btn').setAttribute('aria-pressed', String(ch.active));
      card.querySelector('.sound-slider').value = String(pct);
      card.querySelector('.sound-vol-label').textContent = `${pct}%`;
    });
  }

  function stopAmbientSounds() {
    if (!soundEngine.hasActiveAmbient()) return false;
    soundEngine.stopAllAmbient();
    clearActivePresetChips();
    refreshSoundCardsUI();
    return true;
  }

  function clearActivePresetChips() {
    els.presetChips.forEach((chip) => chip.classList.remove('active'));
  }

  /* ---------------- Audio Mini Visualizer ---------------- */

  const vizCtx = els.miniVisualizer.getContext('2d');
  const vizBins = new Uint8Array(32);

  function drawVisualizer() {
    const w = els.miniVisualizer.width;
    const h = els.miniVisualizer.height;
    vizCtx.clearRect(0, 0, w, h);

    const active = soundEngine.getVisualizerData(vizBins);
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#e06d53';
    const mutedColor = getComputedStyle(document.documentElement).getPropertyValue('--text-muted').trim() || '#7f776d';

    const bars = 6;
    const gap = 2;
    const barW = (w - gap * (bars - 1)) / bars;

    for (let i = 0; i < bars; i++) {
      const val = active ? vizBins[i * 2 + 1] / 255 : 0;
      const barH = active ? Math.max(3, Math.min(h, val * h * 1.45 + 2)) : 3;
      vizCtx.fillStyle = active ? accent : mutedColor;
      vizCtx.globalAlpha = active ? 0.9 : 0.35;
      vizCtx.fillRect(i * (barW + gap), h - barH, barW, barH);
    }
    vizCtx.globalAlpha = 1;
    requestAnimationFrame(drawVisualizer);
  }

  /* ---------------- Tasks UI ---------------- */

  function renderActiveTask() {
    const task = state.tasks.find((t) => t.id === state.activeTaskId);
    if (task) {
      els.activeTaskTitle.textContent = `${task.title}`;
      els.activeTaskCount.textContent = `${task.completed || 0}/${task.estimated} pomos`;
    } else {
      els.activeTaskTitle.textContent = 'Sessão livre — selecione uma tarefa no painel';
      els.activeTaskCount.textContent = '';
    }
  }

  function renderTasks() {
    const pendingCount = state.tasks.filter((t) => !t.done).length;
    els.tasksBadge.textContent = String(pendingCount);
    els.taskList.innerHTML = '';
    els.tasksEmptyState.style.display = state.tasks.length === 0 ? 'block' : 'none';

    state.tasks.forEach((task) => {
      const li = document.createElement('li');
      li.className = `task-item${task.id === state.activeTaskId ? ' active' : ''}${task.done ? ' done' : ''}`;
      li.innerHTML = `
        <button type="button" class="task-check" aria-label="Marcar tarefa como concluída">
          ${task.done ? '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>' : ''}
        </button>
        <div class="task-main">
          <span class="task-title"></span>
          <div class="task-meta">
            <span class="task-tag"></span>
            <span class="task-pomos">${task.completed || 0}/${task.estimated} pomodoros</span>
          </div>
        </div>
        <button type="button" class="task-delete" aria-label="Remover tarefa" title="Remover">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="3 6 5 6 21 6"></polyline>
            <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path>
            <path d="M10 11v6"></path>
            <path d="M14 11v6"></path>
          </svg>
        </button>
      `;

      li.querySelector('.task-title').textContent = task.title;
      li.querySelector('.task-tag').textContent = task.tag;

      li.addEventListener('click', (e) => {
        if (e.target.closest('.task-check') || e.target.closest('.task-delete')) return;
        state.activeTaskId = task.id;
        saveState();
        renderTasks();
        renderActiveTask();
      });

      li.querySelector('.task-check').addEventListener('click', () => {
        task.done = !task.done;
        saveState();
        renderTasks();
        renderActiveTask();
      });

      li.querySelector('.task-delete').addEventListener('click', () => {
        state.tasks = state.tasks.filter((t) => t.id !== task.id);
        if (state.activeTaskId === task.id) {
          const next = state.tasks.find((t) => !t.done);
          state.activeTaskId = next ? next.id : null;
        }
        saveState();
        renderTasks();
        renderActiveTask();
      });

      els.taskList.appendChild(li);
    });
  }

  /* ---------------- Stats & Weekly Chart ---------------- */

  function computeStreak() {
    let streak = 0;
    const cursor = new Date();
    const todayKey = getDateKey(cursor);
    if (!state.stats.daily[todayKey] || state.stats.daily[todayKey].pomos === 0) {
      cursor.setDate(cursor.getDate() - 1);
    }
    while (true) {
      const key = getDateKey(cursor);
      if (state.stats.daily[key] && state.stats.daily[key].pomos > 0) {
        streak += 1;
        cursor.setDate(cursor.getDate() - 1);
      } else {
        break;
      }
    }
    return streak;
  }

  function renderStats() {
    const todayKey = getDateKey();
    const todayData = state.stats.daily[todayKey] || { pomos: 0, minutes: 0 };

    // Daily strip under timer
    const goal = Math.max(1, state.settings.dailyGoal);
    const pct = Math.min(100, Math.round((todayData.pomos / goal) * 100));
    els.dailyGoalText.textContent = `${todayData.pomos} / ${goal} pomodoros`;
    els.dailyMinutesText.textContent = `${todayData.minutes} min focados hoje`;
    els.dailyGoalBar.style.width = `${pct}%`;

    // KPI cards
    let totalMinutes = 0;
    Object.values(state.stats.daily).forEach((entry) => {
      totalMinutes += entry.minutes || 0;
    });
    const hoursStr = totalMinutes >= 60
      ? `${(totalMinutes / 60).toFixed(1).replace('.0', '')}h`
      : `${totalMinutes}m`;

    els.statTodayPomos.textContent = String(todayData.pomos);
    els.statTotalHours.textContent = hoursStr;
    els.statStreak.textContent = `${computeStreak()}d`;

    // 7-day chart
    const dayNames = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = getDateKey(d);
      const mins = (state.stats.daily[key] && state.stats.daily[key].minutes) || 0;
      days.push({
        label: dayNames[d.getDay()],
        minutes: mins,
        isToday: i === 0,
      });
    }
    const maxMins = Math.max(25, ...days.map((d) => d.minutes));

    els.weekChart.innerHTML = '';
    days.forEach((d) => {
      const col = document.createElement('div');
      col.className = `bar-col${d.isToday ? ' today' : ''}`;
      const heightPct = d.minutes > 0 ? Math.max(8, Math.round((d.minutes / maxMins) * 100)) : 4;
      col.innerHTML = `
        <span class="bar-val">${d.minutes > 0 ? d.minutes : ''}</span>
        <div class="bar-track">
          <div class="bar-fill" style="height: ${heightPct}%; opacity: ${d.minutes > 0 ? 1 : 0.22};"></div>
        </div>
        <span class="bar-day">${d.label}</span>
      `;
      els.weekChart.appendChild(col);
    });

    // Recent History
    els.historyList.innerHTML = '';
    const recent = state.stats.history.slice(0, 12);
    els.historyEmpty.style.display = recent.length === 0 ? 'block' : 'none';
    recent.forEach((item) => {
      const li = document.createElement('li');
      li.className = 'history-item';
      const dt = new Date(item.ts);
      const timeStr = dt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      const dateStr = dt.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
      li.innerHTML = `
        <div class="history-left">
          <span class="history-title"></span>
          <span class="history-time">${item.tag || 'Foco'} · ${dateStr} às ${timeStr}</span>
        </div>
        <span class="history-dur">+${item.minutes} min</span>
      `;
      li.querySelector('.history-title').textContent = item.taskTitle;
      els.historyList.appendChild(li);
    });
  }

  /* ---------------- Settings Modal ---------------- */

  function openSettings() {
    const s = state.settings;
    els.cfgFocus.value = s.focusMin;
    els.cfgShort.value = s.shortMin;
    els.cfgLong.value = s.longMin;
    els.cfgCycles.value = s.cyclesBeforeLong;
    els.cfgDailyGoal.value = s.dailyGoal;
    els.cfgAlarmVol.value = s.alarmVolume;
    els.cfgAutoBreak.checked = s.autoStartBreak;
    els.cfgAutoFocus.checked = s.autoStartFocus;
    els.cfgNotifications.checked = s.notificationsEnabled;
    els.settingsModal.hidden = false;
  }

  function closeSettings() {
    els.settingsModal.hidden = true;
  }

  function applySettingsToUI() {
    const s = state.settings;
    els.html.setAttribute('data-theme', s.theme);
    els.masterVolumeTop.value = String(s.masterVolume);
    soundEngine.setMasterVolume(s.masterVolume / 100);
    soundEngine.setAlarmVolume(s.alarmVolume / 100);

    els.tickingToggle.checked = s.tickingEnabled;
    els.syncAudioToggle.checked = s.syncAmbientWithTimer;

    els.alarmChips.forEach((chip) => {
      chip.classList.toggle('active', chip.dataset.alarm === s.alarmPreset);
    });
  }

  /* ---------------- Event Bindings ---------------- */

  function bindEvents() {
    // Timer Controls
    els.startPauseBtn.addEventListener('click', () => {
      if (isRunning) stopTimer();
      else startTimer();
    });

    els.resetBtn.addEventListener('click', () => {
      resetTimer();
      showToast('Cronômetro reiniciado');
    });

    els.skipBtn.addEventListener('click', () => {
      completeCurrentSession(true);
    });

    els.modeBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        setMode(btn.dataset.mode);
      });
    });

    // Topbar Controls
    els.masterVolumeTop.addEventListener('input', () => {
      const val = Number(els.masterVolumeTop.value);
      state.settings.masterVolume = val;
      soundEngine.setMasterVolume(val / 100);
      if (val > 0 && soundEngine.muted) {
        soundEngine.setMuted(false);
        els.masterMuteBtn.classList.remove('muted');
      }
      saveState();
    });

    els.masterMuteBtn.addEventListener('click', () => {
      const nextMuted = !soundEngine.muted;
      soundEngine.setMuted(nextMuted);
      els.masterMuteBtn.classList.toggle('muted', nextMuted);
      showToast(nextMuted ? 'Áudio silenciado' : 'Áudio ativado');
    });

    els.themeToggleBtn.addEventListener('click', () => {
      state.settings.theme = state.settings.theme === 'dark' ? 'light' : 'dark';
      els.html.setAttribute('data-theme', state.settings.theme);
      saveState();
    });

    const toggleZen = () => {
      els.body.classList.toggle('zen-mode');
    };
    els.zenModeBtn.addEventListener('click', toggleZen);
    els.zenExitBtn.addEventListener('click', () => els.body.classList.remove('zen-mode'));

    // Panel Tabs
    els.panelTabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        const target = tab.dataset.tab;
        els.panelTabs.forEach((t) => {
          const active = t.dataset.tab === target;
          t.classList.toggle('active', active);
          t.setAttribute('aria-selected', String(active));
        });
        els.tabContents.forEach((panel) => {
          panel.classList.toggle('active', panel.id === `tab-${target}`);
        });
      });
    });

    // Sound Presets & Stop All
    els.presetChips.forEach((chip) => {
      chip.addEventListener('click', () => {
        const key = chip.dataset.preset;
        const alreadyActive = chip.classList.contains('active');
        clearActivePresetChips();
        if (alreadyActive) {
          soundEngine.stopAllAmbient();
        } else {
          chip.classList.add('active');
          soundEngine.applyPreset(key);
          syncAmbientPlayback();
        }
        refreshSoundCardsUI();
      });
    });

    els.stopAllSoundsBtn.addEventListener('click', () => {
      stopAmbientSounds();
      showToast('Sons ambientes pausados');
    });

    // Alarm Controls
    els.alarmChips.forEach((chip) => {
      chip.addEventListener('click', () => {
        state.settings.alarmPreset = chip.dataset.alarm;
        saveState();
        els.alarmChips.forEach((c) => c.classList.toggle('active', c === chip));
        soundEngine.playAlarm(state.settings.alarmPreset);
      });
    });

    els.testAlarmBtn.addEventListener('click', () => {
      soundEngine.playAlarm(state.settings.alarmPreset);
    });

    els.tickingToggle.addEventListener('change', () => {
      state.settings.tickingEnabled = els.tickingToggle.checked;
      saveState();
      if (state.settings.tickingEnabled) {
        soundEngine.playTick(true);
      }
    });

    els.syncAudioToggle.addEventListener('change', () => {
      state.settings.syncAmbientWithTimer = els.syncAudioToggle.checked;
      saveState();
      syncAmbientPlayback();
    });

    // Tasks
    els.estMinus.addEventListener('click', () => {
      newTaskEstimate = Math.max(1, newTaskEstimate - 1);
      els.estValue.textContent = String(newTaskEstimate);
    });

    els.estPlus.addEventListener('click', () => {
      newTaskEstimate = Math.min(12, newTaskEstimate + 1);
      els.estValue.textContent = String(newTaskEstimate);
    });

    els.taskForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const title = els.taskInput.value.trim();
      if (!title) return;
      const newTask = {
        id: `task-${Date.now()}`,
        title,
        tag: els.taskTag.value,
        estimated: newTaskEstimate,
        completed: 0,
        done: false,
      };
      state.tasks.unshift(newTask);
      if (!state.activeTaskId) {
        state.activeTaskId = newTask.id;
      }
      els.taskInput.value = '';
      saveState();
      renderTasks();
      renderActiveTask();
      showToast('Tarefa adicionada ao plano');
    });

    els.clearDoneTasksBtn.addEventListener('click', () => {
      const before = state.tasks.length;
      state.tasks = state.tasks.filter((t) => !t.done);
      if (state.tasks.length !== before) {
        if (!state.tasks.some((t) => t.id === state.activeTaskId)) {
          state.activeTaskId = state.tasks[0] ? state.tasks[0].id : null;
        }
        saveState();
        renderTasks();
        renderActiveTask();
        showToast('Tarefas concluídas removidas');
      }
    });

    // Notes
    let notesTimeout = null;
    els.studyNotes.value = state.notes;
    els.notesCharCount.textContent = `${state.notes.length} caracteres`;

    els.studyNotes.addEventListener('input', () => {
      state.notes = els.studyNotes.value;
      els.notesCharCount.textContent = `${state.notes.length} caracteres`;
      els.notesSaveStatus.textContent = 'Salvando...';
      clearTimeout(notesTimeout);
      notesTimeout = setTimeout(() => {
        saveState();
        els.notesSaveStatus.textContent = 'Salvo';
      }, 350);
    });

    els.copyNotesBtn.addEventListener('click', () => {
      if (!state.notes.trim()) {
        showToast('Nada para copiar ainda');
        return;
      }
      navigator.clipboard?.writeText(state.notes).then(
        () => showToast('Notas copiadas para a área de transferência'),
        () => showToast('Não foi possível copiar automaticamente')
      );
    });

    // Stats Reset
    els.resetStatsBtn.addEventListener('click', () => {
      if (!confirm('Deseja zerar todo o histórico e estatísticas de estudo?')) return;
      state.stats = { daily: {}, history: [] };
      saveState();
      renderStats();
      showToast('Estatísticas zeradas');
    });

    // Settings Modal
    els.settingsBtn.addEventListener('click', openSettings);
    els.closeSettingsBtn.addEventListener('click', closeSettings);
    els.settingsModal.addEventListener('click', (e) => {
      if (e.target === els.settingsModal) closeSettings();
    });

    els.cfgNotifications.addEventListener('change', () => {
      if (els.cfgNotifications.checked && 'Notification' in window && Notification.permission === 'default') {
        Notification.requestPermission().then((perm) => {
          if (perm !== 'granted') {
            els.cfgNotifications.checked = false;
            showToast('Permissão de notificação negada pelo navegador');
          }
        });
      }
    });

    els.resetDefaultsBtn.addEventListener('click', () => {
      const currentTheme = state.settings.theme;
      state.settings = { ...DEFAULT_SETTINGS, theme: currentTheme };
      saveState();
      applySettingsToUI();
      openSettings();
      if (!isRunning) resetTimer();
      renderCycleDots();
      renderStats();
      showToast('Configurações restauradas ao padrão');
    });

    els.settingsForm.addEventListener('submit', (e) => {
      e.preventDefault();
      state.settings.focusMin = Math.max(1, Math.min(120, Number(els.cfgFocus.value) || 25));
      state.settings.shortMin = Math.max(1, Math.min(45, Number(els.cfgShort.value) || 5));
      state.settings.longMin = Math.max(1, Math.min(60, Number(els.cfgLong.value) || 15));
      state.settings.cyclesBeforeLong = Math.max(2, Math.min(8, Number(els.cfgCycles.value) || 4));
      state.settings.dailyGoal = Math.max(1, Math.min(24, Number(els.cfgDailyGoal.value) || 8));
      state.settings.alarmVolume = Math.max(0, Math.min(100, Number(els.cfgAlarmVol.value) || 80));
      state.settings.autoStartBreak = els.cfgAutoBreak.checked;
      state.settings.autoStartFocus = els.cfgAutoFocus.checked;
      state.settings.notificationsEnabled = els.cfgNotifications.checked;

      saveState();
      applySettingsToUI();
      if (!isRunning) {
        totalSeconds = getDurationForMode(currentMode);
        remainingSeconds = totalSeconds;
        updateTimerUI();
      }
      renderCycleDots();
      renderStats();
      closeSettings();
      showToast('Configurações salvas');
    });

    // Global Keyboard Shortcuts
    document.addEventListener('keydown', (e) => {
      const tag = e.target.tagName;
      const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target.isContentEditable;

      if (e.key === 'Escape') {
        if (!els.settingsModal.hidden) closeSettings();
        else if (els.body.classList.contains('zen-mode')) els.body.classList.remove('zen-mode');
        return;
      }

      if (isTyping || !els.settingsModal.hidden) return;

      if (e.code === 'Space') {
        e.preventDefault();
        if (isRunning) stopTimer();
        else startTimer();
      } else if (e.key.toLowerCase() === 'r') {
        resetTimer();
      } else if (e.key.toLowerCase() === 's') {
        completeCurrentSession(true);
      } else if (e.key.toLowerCase() === 'm') {
        els.masterMuteBtn.click();
      } else if (e.key.toLowerCase() === 'z') {
        toggleZen();
      }
    });
  }

  /* ---------------- Bootstrap ---------------- */

  function init() {
    applySettingsToUI();
    renderSoundMixer();
    renderTasks();
    renderActiveTask();
    renderCycleDots();
    renderStats();
    updateTimerUI();
    bindEvents();
    requestAnimationFrame(drawVisualizer);
  }

  init();
})();
