// Dot timer and task list. Settings and tasks are kept in this browser's localStorage.
(function () {
  'use strict';

  // ---------- Storage (fails quietly in private windows) ----------
  function load(key, fallback) {
    try { var v = JSON.parse(localStorage.getItem(key)); return v == null ? fallback : v; } catch (e) { return fallback; }
  }
  function save(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {} }

  var $ = function (id) { return document.getElementById(id); };

  // =================================================================
  // Timer
  // =================================================================
  var DEFAULTS = { work: 25, short: 5, long: 15, every: 4, auto: true };
  var settings = Object.assign({}, DEFAULTS, load('timer.settings', {}));

  var phase = 'work';       // 'work' | 'short' | 'long'
  var done = 0;             // work periods finished in the current cycle
  var running = false;
  var endAt = 0;            // timestamp the current period ends (while running)
  var remaining = minutes(phase) * 60000; // ms left (while paused)
  var tick = 0;

  var el = {
    phase: $('phase'), dots: $('dots'), clock: $('clock'), cycle: $('cycle'),
    start: $('start'), reset: $('reset'), skip: $('skip'),
    work: $('set-work'), short: $('set-short'), long: $('set-long'), every: $('set-every'), auto: $('set-auto')
  };

  function minutes(p) { return settings[p]; }
  function total() { return minutes(phase) * 60000; }
  function left() { return running ? Math.max(0, endAt - Date.now()) : remaining; }

  function fmt(ms) {
    var s = Math.ceil(ms / 1000), m = Math.floor(s / 60);
    s = s % 60;
    return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }

  function phaseLabel() {
    if (phase === 'work') return 'Work period ' + (done + 1) + ' of ' + settings.every;
    return phase === 'short' ? 'Short break' : 'Long break';
  }

  // One dot per minute; for periods over an hour each dot covers several minutes.
  var dotNodes = [], dotUnit = 1;
  function buildDots() {
    var mins = minutes(phase);
    dotUnit = mins <= 60 ? 1 : Math.ceil(mins / 60);
    var count = Math.ceil(mins / dotUnit);
    el.dots.textContent = '';
    dotNodes = [];
    for (var i = 0; i < count; i++) {
      var d = document.createElement('span');
      d.className = 'dot';
      d.appendChild(document.createElement('i'));
      el.dots.appendChild(d);
      dotNodes.push(d);
    }
    el.dots.dataset.phase = phase;
  }

  function buildCycle() {
    el.cycle.textContent = '';
    for (var i = 0; i < settings.every; i++) {
      var li = document.createElement('li');
      if (i < done) li.className = 'is-done';
      else if (i === done && phase === 'work') li.className = 'is-now';
      li.setAttribute('aria-label', 'Work period ' + (i + 1) + (i < done ? ', done' : ''));
      el.cycle.appendChild(li);
    }
  }

  function render() {
    var ms = left(), unitMs = dotUnit * 60000, elapsed = total() - ms;
    for (var i = 0; i < dotNodes.length; i++) {
      var start = i * unitMs, end = Math.min((i + 1) * unitMs, total());
      var f = elapsed <= start ? 1 : elapsed >= end ? 0 : 1 - (elapsed - start) / (end - start);
      dotNodes[i].style.setProperty('--f', f.toFixed(3));
      dotNodes[i].classList.toggle('is-spent', f === 0);
    }
    el.clock.textContent = fmt(ms);
    document.title = running ? fmt(ms) + ' ' + (phase === 'work' ? 'Work' : 'Break') + ' — Timer' : 'Timer — Iqbal Hussein';
  }

  function renderPhase() {
    el.phase.textContent = phaseLabel();
    buildDots();
    buildCycle();
    render();
  }

  function setRunning(on) {
    running = on;
    el.start.textContent = on ? 'Pause' : (remaining < total() ? 'Resume' : 'Start');
    clearInterval(tick);
    if (on) tick = setInterval(step, 200);
  }

  function start() { endAt = Date.now() + remaining; setRunning(true); render(); }
  function pause() { remaining = left(); setRunning(false); render(); }

  function step() {
    if (left() <= 0) { chime(); advance(); } else render();
  }

  function advance() {
    if (phase === 'work') {
      done += 1;
      phase = done >= settings.every ? 'long' : 'short';
    } else {
      if (phase === 'long') done = 0;
      phase = 'work';
    }
    remaining = total();
    renderPhase();
    if (running && settings.auto) start(); else setRunning(false);
  }

  el.start.addEventListener('click', function () { unlockAudio(); running ? pause() : start(); });
  el.reset.addEventListener('click', function () { remaining = total(); setRunning(false); render(); });
  el.skip.addEventListener('click', function () { var was = running; advance(); if (!was) setRunning(false); });

  document.addEventListener('keydown', function (e) {
    var t = e.target.tagName;
    if (e.code === 'Space' && t !== 'INPUT' && t !== 'TEXTAREA' && t !== 'BUTTON' && t !== 'SUMMARY') {
      e.preventDefault(); el.start.click();
    }
  });

  // Settings
  [['work', el.work], ['short', el.short], ['long', el.long], ['every', el.every]].forEach(function (pair) {
    var key = pair[0], input = pair[1];
    input.value = settings[key];
    input.addEventListener('change', function () {
      var v = Math.round(Number(input.value));
      var lo = Number(input.min), hi = Number(input.max);
      if (!isFinite(v) || v < lo) v = lo;
      if (v > hi) v = hi;
      input.value = v;
      var wasFull = !running && remaining === total();
      settings[key] = v;
      save('timer.settings', settings);
      if (key === 'every' && done >= v) done = 0;
      if (wasFull) remaining = total();          // idle at the start of a period: apply now
      else if (remaining > total()) remaining = total();
      renderPhase();
    });
  });
  el.auto.checked = settings.auto;
  el.auto.addEventListener('change', function () { settings.auto = el.auto.checked; save('timer.settings', settings); });

  // A short two-note chime when a period ends.
  var audio = null;
  function unlockAudio() {
    if (audio) return;
    try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { audio = null; }
  }
  function chime() {
    if (!audio) return;
    [0, 0.22].forEach(function (offset, i) {
      var o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + offset;
      o.type = 'sine'; o.frequency.value = i ? 880 : 660;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
      o.connect(g); g.connect(audio.destination); o.start(t); o.stop(t + 0.65);
    });
  }

  renderPhase();
  setRunning(false);

  // =================================================================
  // Tasks
  // =================================================================
  var tasks = load('timer.tasks', []);
  var form = $('task-form'), text = $('task-text'), due = $('task-due'), ttc = $('task-ttc');
  var list = $('task-list'), empty = $('task-empty'), summary = $('task-summary'), error = $('task-error');

  // Accepts "45", "45m", "45 min", "1h", "1.5h", "1h 30m", "1:30".
  function parseTtc(str) {
    str = str.trim().toLowerCase();
    if (!str) return null;
    var m = str.match(/^(\d+):(\d{1,2})$/);
    if (m) return Number(m[1]) * 60 + Number(m[2]);
    if (/^\d+(\.\d+)?$/.test(str)) return Math.round(Number(str));
    var re = /(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours|m|min|mins|minute|minutes)\b/g, sum = 0, found = false, rest = str;
    while ((m = re.exec(str))) { found = true; sum += Number(m[1]) * (m[2][0] === 'h' ? 60 : 1); }
    rest = rest.replace(re, '').trim();
    return found && !rest ? Math.round(sum) : NaN;
  }
  function fmtMins(n) {
    var h = Math.floor(n / 60), m = n % 60;
    return h && m ? h + 'h ' + m + 'm' : h ? h + 'h' : m + 'm';
  }
  function today() { var d = new Date(); d.setHours(0, 0, 0, 0); return d; }
  function parseDate(iso) { var p = iso.split('-'); return new Date(+p[0], p[1] - 1, +p[2]); }
  function fmtDue(iso) {
    var d = parseDate(iso), t = today(), diff = Math.round((d - t) / 86400000);
    if (diff === 0) return 'today';
    if (diff === 1) return 'tomorrow';
    var opts = { weekday: 'short', day: 'numeric', month: 'short' };
    if (d.getFullYear() !== t.getFullYear()) opts.year = 'numeric';
    return d.toLocaleDateString(undefined, opts);
  }

  function sorted() {
    return tasks.slice().sort(function (a, b) {
      if (a.done !== b.done) return a.done ? 1 : -1;
      if (a.due && b.due && a.due !== b.due) return a.due < b.due ? -1 : 1;
      if (!!a.due !== !!b.due) return a.due ? -1 : 1;
      return a.created - b.created;
    });
  }

  function renderTasks() {
    list.textContent = '';
    var open = tasks.filter(function (t) { return !t.done; });
    sorted().forEach(function (t) {
      var li = document.createElement('li');
      li.className = 'task' + (t.done ? ' is-done' : '');

      var label = document.createElement('label');
      label.className = 'task-check';
      var box = document.createElement('input');
      box.type = 'checkbox'; box.checked = t.done;
      box.addEventListener('change', function () { t.done = box.checked; persist(); });
      var name = document.createElement('span');
      name.className = 'task-text';
      name.textContent = t.text;
      label.appendChild(box); label.appendChild(name);

      var meta = document.createElement('span');
      meta.className = 'task-meta';
      if (t.due) {
        var d = document.createElement('span');
        var overdue = !t.done && parseDate(t.due) < today();
        d.textContent = (overdue ? 'Overdue, was due ' : 'Due ') + fmtDue(t.due);
        if (overdue) d.className = 'is-overdue';
        meta.appendChild(d);
      }
      if (t.ttc) {
        var c = document.createElement('span');
        c.textContent = fmtMins(t.ttc) + ' to complete';
        meta.appendChild(c);
      }

      var del = document.createElement('button');
      del.type = 'button'; del.className = 'task-remove'; del.textContent = 'Remove';
      del.setAttribute('aria-label', 'Remove ' + t.text);
      del.addEventListener('click', function () {
        tasks = tasks.filter(function (x) { return x !== t; }); persist();
      });

      li.appendChild(label);
      if (meta.childNodes.length) li.appendChild(meta);
      li.appendChild(del);
      list.appendChild(li);
    });

    empty.hidden = tasks.length > 0;
    var mins = open.reduce(function (s, t) { return s + (t.ttc || 0); }, 0);
    summary.textContent = !tasks.length ? '' :
      !open.length ? 'All tasks done.' :
      open.length + (open.length === 1 ? ' task' : ' tasks') + ' left' + (mins ? ', about ' + fmtMins(mins) + ' of work' : '') + '.';
  }

  function persist() { save('timer.tasks', tasks); renderTasks(); }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    error.textContent = '';
    var value = text.value.trim();
    if (!value) { error.textContent = 'Enter a task.'; text.focus(); return; }
    var mins = parseTtc(ttc.value);
    if (Number.isNaN(mins) || mins === 0) { error.textContent = 'Enter the time to complete like 45m or 1h 30m, or leave it blank.'; ttc.focus(); return; }
    tasks.push({ text: value, due: due.value || '', ttc: mins || 0, done: false, created: Date.now() });
    form.reset();
    persist();
    text.focus();
  });

  renderTasks();
})();
