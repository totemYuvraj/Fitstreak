/* FitStreak - plain JavaScript, no libraries, no backend.
   Data lives in localStorage. "This week" = last 7 days incl. today. */
(function (root) {
  'use strict';

  var ACTIVITIES = ['Walking', 'Running', 'Cycling', 'Sports', 'Gym', 'Yoga', 'Swimming', 'Dance', 'Other'];
  var COLORS = {
    Walking: '#2f9e44', Running: '#e8590c', Cycling: '#1c7ed6', Sports: '#9c36b5',
    Gym: '#495057', Yoga: '#0ca678', Swimming: '#15aabf', Dance: '#d6336c', Other: '#f08c00'
  };
  var KEY_ENTRIES = 'fitstreak.v1.entries';
  var KEY_GOAL = 'fitstreak.v1.goal';
  var KEY_THEME = 'fitstreak.v1.theme';
  var DEFAULT_GOAL = 300;
  var MS_DAY = 86400000;

  /* ---------- Pure helpers (also tested in node) ---------- */

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function toDateStr(d) {
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function dayNum(str) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str || '');
    if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3];
    var t = Date.UTC(y, mo - 1, d);
    var chk = new Date(t);
    if (chk.getUTCFullYear() !== y || chk.getUTCMonth() !== mo - 1 || chk.getUTCDate() !== d) return null;
    return Math.round(t / MS_DAY);
  }

  function addDays(str, n) {
    var d = dayNum(str) + n;
    var dt = new Date(d * MS_DAY);
    return dt.getUTCFullYear() + '-' + pad(dt.getUTCMonth() + 1) + '-' + pad(dt.getUTCDate());
  }

  function validateEntry(input, today) {
    var errors = {};
    var date = (input.date || '').trim();
    var activity = (input.activity || '').trim();
    var minutesRaw = String(input.minutes == null ? '' : input.minutes).trim();
    var energyRaw = String(input.energy == null ? '' : input.energy).trim();

    if (!date) errors.date = 'Please choose a date.';
    else if (dayNum(date) === null) errors.date = 'That is not a real date.';
    else if (dayNum(date) > dayNum(today)) errors.date = 'Date cannot be in the future.';
    else if (dayNum(date) < dayNum('2000-01-01')) errors.date = 'Date is too far in the past.';

    if (!activity) errors.activity = 'Please choose an activity.';
    else if (ACTIVITIES.indexOf(activity) === -1) errors.activity = 'Unknown activity.';

    if (!minutesRaw) errors.minutes = 'Please enter the minutes.';
    else if (!/^-?\d+(\.\d+)?$/.test(minutesRaw)) errors.minutes = 'Minutes must be a number.';
    else if (Number(minutesRaw) <= 0) errors.minutes = 'Minutes must be greater than 0.';
    else if (!Number.isInteger(Number(minutesRaw))) errors.minutes = 'Use whole minutes (no decimals).';
    else if (Number(minutesRaw) > 1440) errors.minutes = 'A day has only 1440 minutes.';

    if (!energyRaw) errors.energy = 'Please rate your energy from 1 to 5.';
    else if (!/^[1-5]$/.test(energyRaw)) errors.energy = 'Energy must be between 1 and 5.';

    return {
      ok: Object.keys(errors).length === 0,
      errors: errors,
      value: { date: date, activity: activity, minutes: Number(minutesRaw), energy: Number(energyRaw) }
    };
  }

  function validateGoal(raw) {
    var s = String(raw == null ? '' : raw).trim();
    if (!s) return { ok: false, error: 'Please enter a goal.' };
    if (!/^-?\d+(\.\d+)?$/.test(s)) return { ok: false, error: 'Goal must be a number.' };
    var n = Number(s);
    if (n <= 0) return { ok: false, error: 'Goal must be greater than 0.' };
    if (!Number.isInteger(n)) return { ok: false, error: 'Use whole minutes.' };
    if (n > 10080) return { ok: false, error: 'A week has only 10080 minutes.' };
    return { ok: true, value: n };
  }

  function weekEntries(entries, today) {
    var end = dayNum(today), start = end - 6;
    return entries.filter(function (e) {
      var d = dayNum(e.date);
      return d !== null && d >= start && d <= end;
    });
  }

  function weekStats(entries, today) {
    var wk = weekEntries(entries, today);
    var total = 0, byAct = {}, days = {};
    wk.forEach(function (e) {
      total += e.minutes;
      byAct[e.activity] = (byAct[e.activity] || 0) + e.minutes;
      days[e.date] = true;
    });
    return { total: total, byActivity: byAct, activeDays: Object.keys(days).length };
  }

  function last7DaysSeries(entries, today) {
    var byDate = {};
    entries.forEach(function (e) {
      if (dayNum(e.date) !== null) byDate[e.date] = (byDate[e.date] || 0) + e.minutes;
    });
    var list = [];
    for (var offset = -6; offset <= 0; offset++) {
      var dateStr = addDays(today, offset);
      list.push({ date: dateStr, minutes: byDate[dateStr] || 0 });
    }
    return list;
  }

  function totalMinutesAllTime(entries) {
    return entries.reduce(function (sum, e) { return sum + (e.minutes || 0); }, 0);
  }

  function daysSinceLast(entries, today) {
    var t = dayNum(today), best = null;
    entries.forEach(function (e) {
      var d = dayNum(e.date);
      if (d !== null && d <= t && (best === null || d > best)) best = d;
    });
    return best === null ? null : t - best;
  }

  function currentStreak(entries, today) {
    var set = {};
    entries.forEach(function (e) { set[e.date] = true; });
    var cursor = today;
    if (!set[cursor]) cursor = addDays(today, -1);
    var n = 0;
    while (set[cursor]) { n++; cursor = addDays(cursor, -1); }
    return n;
  }

  function buildAlerts(entries, goal, today) {
    var alerts = [];
    var stats = weekStats(entries, today);
    var since = daysSinceLast(entries, today);

    if (entries.length === 0 || since === null) {
      alerts.push({ type: 'info', text: 'No activity logged yet. Add your first entry to start your streak!' });
    } else if (since >= 3) {
      alerts.push({ type: 'bad', text: 'No activity logged for ' + since + ' days. Time to move!' });
    }

    var remaining = goal - stats.total;
    if (remaining > 0) {
      alerts.push({ type: 'warn', text: "You're " + remaining + " minutes short of this week's goal." });
    } else {
      alerts.push({ type: 'good', text: 'Goal reached! You hit ' + stats.total + ' of ' + goal + ' minutes this week. 🎉' });
    }
    return alerts;
  }

  function buildCoachTips(entries, goal, today) {
    if (!entries.length) {
      return ['Log a short 15–20 minute walk or stretch after study blocks to build your baseline.'];
    }
    var tips = [];

    var energyAgg = {};
    entries.forEach(function (e) {
      if (!energyAgg[e.activity]) energyAgg[e.activity] = { sum: 0, count: 0 };
      energyAgg[e.activity].sum += e.energy;
      energyAgg[e.activity].count += 1;
    });
    var bestAct = null, bestAvg = 0;
    Object.keys(energyAgg).forEach(function (act) {
      if (energyAgg[act].count >= 1) {
        var avg = energyAgg[act].sum / energyAgg[act].count;
        if (avg > bestAvg) {
          bestAvg = avg;
          bestAct = act;
        }
      }
    });
    if (bestAct) {
      tips.push('Your energy is highest after ' + bestAct + ' (avg ' + bestAvg.toFixed(1) + '/5) — try scheduling it again.');
    }

    var weekdayCount = 0, weekendCount = 0;
    entries.forEach(function (e) {
      var dNum = dayNum(e.date);
      if (dNum === null) return;
      var dow = new Date(dNum * MS_DAY).getUTCDay();
      if (dow === 0 || dow === 6) weekendCount++;
      else weekdayCount++;
    });
    if (weekdayCount >= 3 && weekendCount === 0) {
      tips.push('You skip weekends in your log — a quick 15-minute walk on Saturday or Sunday helps keep momentum.');
    }

    var stats = weekStats(entries, today);
    var remaining = goal - stats.total;
    if (remaining > 0) {
      var perDay = Math.ceil(remaining / 7);
      tips.push('About ' + perDay + ' min/day over a full week closes a ' + remaining + '-minute gap.');
    } else {
      tips.push('You have already cleared your weekly goal — aim for consistency across all 7 days.');
    }

    return tips;
  }

  function filterEntries(entries, f) {
    var q = (f.search || '').trim().toLowerCase();
    var from = f.from ? dayNum(f.from) : null;
    var to = f.to ? dayNum(f.to) : null;
    return entries.filter(function (e) {
      if (f.activity && e.activity !== f.activity) return false;
      var d = dayNum(e.date);
      if (from !== null && d !== null && d < from) return false;
      if (to !== null && d !== null && d > to) return false;
      if (q && e.activity.toLowerCase().indexOf(q) === -1 &&
          e.date.indexOf(q) === -1 && String(e.minutes).indexOf(q) === -1) return false;
      return true;
    });
  }

  function sortNewest(entries) {
    return entries.slice().sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return (b.createdAt || 0) - (a.createdAt || 0);
    });
  }

  function secondsToMinutes(sec) {
    if (!sec || sec <= 0) return 0;
    return Math.max(1, Math.round(sec / 60));
  }

  var core = {
    ACTIVITIES: ACTIVITIES, toDateStr: toDateStr, dayNum: dayNum, addDays: addDays,
    validateEntry: validateEntry, validateGoal: validateGoal, weekStats: weekStats,
    last7DaysSeries: last7DaysSeries, totalMinutesAllTime: totalMinutesAllTime,
    daysSinceLast: daysSinceLast, currentStreak: currentStreak, buildAlerts: buildAlerts,
    buildCoachTips: buildCoachTips, filterEntries: filterEntries, sortNewest: sortNewest,
    secondsToMinutes: secondsToMinutes
  };

  if (typeof module !== 'undefined' && module.exports) { module.exports = core; }
  if (typeof document === 'undefined') return;

  /* ---------- Browser UI ---------- */

  var $ = function (id) { return document.getElementById(id); };
  var state = { entries: [], goal: DEFAULT_GOAL, theme: 'light', editingId: null };
  var timer = { elapsedSec: 0, running: false, intervalId: null };

  function today() { return toDateStr(new Date()); }

  function isValidStoredEntry(e) {
    return e && typeof e.id === 'string' && dayNum(e.date) !== null &&
           ACTIVITIES.indexOf(e.activity) !== -1 &&
           Number.isInteger(e.minutes) && e.minutes > 0 && e.minutes <= 1440 &&
           Number.isInteger(e.energy) && e.energy >= 1 && e.energy <= 5;
  }

  function load() {
    try {
      var raw = localStorage.getItem(KEY_ENTRIES);
      var arr = raw ? JSON.parse(raw) : [];
      state.entries = Array.isArray(arr) ? arr.filter(isValidStoredEntry) : [];
      var g = parseInt(localStorage.getItem(KEY_GOAL), 10);
      state.goal = g > 0 ? g : DEFAULT_GOAL;
      var th = localStorage.getItem(KEY_THEME);
      state.theme = th === 'dark' ? 'dark' : 'light';
    } catch (err) {
      state.entries = [];
      state.goal = DEFAULT_GOAL;
      state.theme = 'light';
    }
  }

  function save() {
    try {
      localStorage.setItem(KEY_ENTRIES, JSON.stringify(state.entries));
      localStorage.setItem(KEY_GOAL, String(state.goal));
      localStorage.setItem(KEY_THEME, state.theme);
    } catch (err) {
      alert('Could not save to this browser (storage may be full or blocked).');
    }
  }

  function applyTheme() {
    if (state.theme === 'dark') {
      document.documentElement.setAttribute('data-theme', 'dark');
      $('theme-toggle').textContent = '☀️ Light mode';
      $('theme-toggle').setAttribute('aria-pressed', 'true');
    } else {
      document.documentElement.removeAttribute('data-theme');
      $('theme-toggle').textContent = '🌙 Dark mode';
      $('theme-toggle').setAttribute('aria-pressed', 'false');
    }
  }

  function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

  function fmtDate(str) {
    var p = str.split('-');
    var d = new Date(+p[0], +p[1] - 1, +p[2]);
    return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  }

  function fmtShortDay(str) {
    var p = str.split('-');
    var d = new Date(+p[0], +p[1] - 1, +p[2]);
    return d.toLocaleDateString(undefined, { weekday: 'short' });
  }

  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  /* --- Render --- */

  function renderAlerts() {
    var box = $('alerts');
    clear(box);
    buildAlerts(state.entries, state.goal, today()).forEach(function (a) {
      box.appendChild(el('div', 'alert ' + a.type, a.text));
    });
  }

  function renderDashboard() {
    var t = today();
    var s = weekStats(state.entries, t);
    $('stat-total').textContent = s.total;
    $('stat-days').textContent = s.activeDays;
    $('stat-streak').textContent = currentStreak(state.entries, t);

    var pct = Math.min(100, Math.round((s.total / state.goal) * 100));
    $('progress-fill').style.width = pct + '%';
    $('progress-fill').className = 'bar-fill' + (s.total >= state.goal ? ' done' : '');
    $('progress').setAttribute('aria-valuenow', String(pct));
    $('progress-text').textContent = s.total + ' / ' + state.goal + ' min (' + pct + '%)';
    $('goal-input').value = state.goal;

    renderChart(s.byActivity);
    renderDailyChart(last7DaysSeries(state.entries, t));
    renderBadges(s);
    renderCoach();
  }

  function renderChart(byAct) {
    var box = $('chart');
    clear(box);
    var names = Object.keys(byAct).sort(function (a, b) { return byAct[b] - byAct[a]; });
    if (!names.length) {
      box.appendChild(el('p', 'empty', 'No activity in the last 7 days yet.'));
      return;
    }
    var max = byAct[names[0]];
    names.forEach(function (n) {
      var row = el('div', 'chart-row');
      row.appendChild(el('span', 'chart-label', n));
      var track = el('div', 'chart-track');
      var bar = el('div', 'chart-bar');
      bar.style.width = Math.max(4, (byAct[n] / max) * 100) + '%';
      bar.style.background = COLORS[n] || '#868e96';
      track.appendChild(bar);
      row.appendChild(track);
      row.appendChild(el('span', 'chart-val', String(byAct[n])));
      box.appendChild(row);
    });
    box.setAttribute('aria-label', 'Minutes by activity: ' + names.map(function (n) { return n + ' ' + byAct[n]; }).join(', '));
  }

  function renderDailyChart(series) {
    var box = $('daily-chart');
    clear(box);
    var max = series.reduce(function (m, item) { return Math.max(m, item.minutes); }, 0);
    if (max === 0) {
      box.appendChild(el('p', 'empty', 'No daily minutes logged in the last 7 days.'));
      return;
    }
    series.forEach(function (item) {
      var row = el('div', 'chart-row');
      row.appendChild(el('span', 'chart-label', fmtShortDay(item.date)));
      var track = el('div', 'chart-track');
      var bar = el('div', 'chart-bar');
      bar.style.width = item.minutes > 0 ? Math.max(4, (item.minutes / max) * 100) + '%' : '0%';
      bar.style.background = '#e8590c';
      track.appendChild(bar);
      row.appendChild(track);
      row.appendChild(el('span', 'chart-val', String(item.minutes)));
      box.appendChild(row);
    });
  }

  function renderBadges(stats) {
    var box = $('badges');
    clear(box);
    var t = today();
    var streak = currentStreak(state.entries, t);
    var allMin = totalMinutesAllTime(state.entries);
    var list = [
      { on: state.entries.length >= 1, label: '🌱 First entry' },
      { on: streak >= 3, label: '🔥 3-day streak' },
      { on: streak >= 7, label: '🏅 7-day streak' },
      { on: stats.total >= state.goal, label: '🎯 Weekly goal met' },
      { on: stats.activeDays >= 5, label: '⚡ 5 active days' },
      { on: allMin >= 500, label: '🏆 500 total minutes' },
      { on: allMin >= 1000, label: '👑 1,000 total minutes' }
    ];
    list.forEach(function (b) {
      box.appendChild(el('span', 'badge' + (b.on ? '' : ' locked'), b.label));
    });
  }

  function renderCoach() {
    var list = $('coach-tips');
    clear(list);
    buildCoachTips(state.entries, state.goal, today()).forEach(function (tip) {
      list.appendChild(el('li', null, tip));
    });
  }

  function currentFilters() {
    return {
      search: $('flt-search').value,
      activity: $('flt-activity').value,
      from: $('flt-from').value,
      to: $('flt-to').value
    };
  }

  function renderHistory() {
    var list = $('history');
    clear(list);
    var all = state.entries;
    var shown = sortNewest(filterEntries(all, currentFilters()));
    $('hist-count').textContent = 'Showing ' + shown.length + ' of ' + all.length + ' entries';

    if (!shown.length) {
      var li = el('li', 'empty', all.length ? 'No entries match your filters.' : 'No entries yet. Log your first activity above!');
      list.appendChild(li);
      return;
    }

    shown.forEach(function (e) {
      var li = el('li', 'item' + (e.id === state.editingId ? ' editing' : ''));
      var top = el('div', 'item-top');
      top.appendChild(el('strong', null, e.activity + ' · ' + e.minutes + ' min'));
      top.appendChild(el('span', 'item-meta', 'Energy ' + e.energy + '/5'));
      li.appendChild(top);
      li.appendChild(el('div', 'item-meta', fmtDate(e.date)));

      var actions = el('div', 'item-actions');
      var edit = el('button', 'btn small', 'Edit');
      edit.type = 'button';
      edit.setAttribute('aria-label', 'Edit ' + e.activity + ' on ' + e.date);
      edit.addEventListener('click', function () { startEdit(e.id); });
      var del = el('button', 'btn small danger', 'Delete');
      del.type = 'button';
      del.setAttribute('aria-label', 'Delete ' + e.activity + ' on ' + e.date);
      del.addEventListener('click', function () { removeEntry(e.id); });
      actions.appendChild(edit);
      actions.appendChild(del);
      li.appendChild(actions);
      list.appendChild(li);
    });
  }

  function renderAll() {
    $('f-date').max = today();
    renderAlerts();
    renderDashboard();
    renderHistory();
  }

  /* --- Timer --- */

  function fmtClock(sec) {
    var mins = Math.floor(sec / 60);
    var rem = sec % 60;
    return pad(mins) + ':' + pad(rem);
  }

  function renderTimer() {
    $('timer-display').textContent = fmtClock(timer.elapsedSec);
    $('timer-start').textContent = timer.running ? 'Pause' : 'Start';
    var mins = secondsToMinutes(timer.elapsedSec);
    $('timer-status').textContent = mins > 0 ? ('Ready to fill ' + mins + ' min') : '';
  }

  function toggleTimer() {
    if (timer.running) {
      clearInterval(timer.intervalId);
      timer.intervalId = null;
      timer.running = false;
    } else {
      timer.running = true;
      timer.intervalId = setInterval(function () {
        timer.elapsedSec += 1;
        renderTimer();
      }, 1000);
    }
    renderTimer();
  }

  function resetTimer() {
    if (timer.intervalId) {
      clearInterval(timer.intervalId);
      timer.intervalId = null;
    }
    timer.running = false;
    timer.elapsedSec = 0;
    renderTimer();
  }

  function applyTimerMinutes() {
    var mins = secondsToMinutes(timer.elapsedSec);
    if (!mins) {
      $('timer-status').textContent = 'Let the timer run first to fill minutes.';
      return;
    }
    $('f-minutes').value = String(mins);
    $('err-minutes').textContent = '';
    $('f-minutes').classList.remove('invalid');
    $('timer-status').textContent = 'Filled ' + mins + ' minute(s) into the form.';
    $('f-minutes').focus();
  }

  /* --- Form & Data --- */

  function buildStaticControls() {
    var sel = $('f-activity');
    var ph = el('option', null, 'Choose an activity…');
    ph.value = '';
    sel.appendChild(ph);
    ACTIVITIES.forEach(function (a) {
      var o = el('option', null, a); o.value = a; sel.appendChild(o);
    });

    var fsel = $('flt-activity');
    var all = el('option', null, 'All activities'); all.value = '';
    fsel.appendChild(all);
    ACTIVITIES.forEach(function (a) {
      var o = el('option', null, a); o.value = a; fsel.appendChild(o);
    });

    var box = $('f-energy');
    for (var i = 1; i <= 5; i++) {
      var lab = el('label');
      var inp = document.createElement('input');
      inp.type = 'radio'; inp.name = 'energy'; inp.value = String(i);
      var sp = el('span', null, String(i));
      lab.appendChild(inp); lab.appendChild(sp);
      box.appendChild(lab);
    }
  }

  function selectedEnergy() {
    var r = document.querySelector('input[name="energy"]:checked');
    return r ? r.value : '';
  }

  function setEnergy(v) {
    var radios = document.querySelectorAll('input[name="energy"]');
    for (var i = 0; i < radios.length; i++) radios[i].checked = (radios[i].value === String(v));
  }

  function showErrors(errors) {
    ['date', 'activity', 'minutes', 'energy'].forEach(function (k) {
      $('err-' + k).textContent = errors[k] || '';
      var input = k === 'energy' ? null : $('f-' + k);
      if (input) input.classList.toggle('invalid', !!errors[k]);
    });
  }

  function resetForm() {
    state.editingId = null;
    $('entry-form').reset();
    $('f-date').value = today();
    setEnergy('');
    showErrors({});
    $('submit-btn').textContent = 'Add entry';
    $('cancel-btn').hidden = true;
    $('form-h').textContent = 'Log activity';
  }

  function startEdit(id) {
    var e = state.entries.filter(function (x) { return x.id === id; })[0];
    if (!e) return;
    state.editingId = id;
    $('f-date').value = e.date;
    $('f-activity').value = e.activity;
    $('f-minutes').value = e.minutes;
    setEnergy(e.energy);
    showErrors({});
    $('submit-btn').textContent = 'Save changes';
    $('cancel-btn').hidden = false;
    $('form-h').textContent = 'Edit entry';
    renderHistory();
    $('form-h').scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('f-minutes').focus({ preventScroll: true });
  }

  function onSubmit(ev) {
    ev.preventDefault();
    var res = validateEntry({
      date: $('f-date').value,
      activity: $('f-activity').value,
      minutes: $('f-minutes').value,
      energy: selectedEnergy()
    }, today());
    showErrors(res.errors);
    if (!res.ok) {
      var first = ['date', 'activity', 'minutes'].filter(function (k) { return res.errors[k]; })[0];
      if (first) $('f-' + first).focus();
      return;
    }
    if (state.editingId) {
      state.entries = state.entries.map(function (e) {
        return e.id === state.editingId ? Object.assign({}, e, res.value) : e;
      });
    } else {
      state.entries.push(Object.assign({ id: newId(), createdAt: Date.now() }, res.value));
    }
    save();
    resetForm();
    renderAll();
  }

  function removeEntry(id) {
    if (!confirm('Delete this entry?')) return;
    state.entries = state.entries.filter(function (e) { return e.id !== id; });
    if (state.editingId === id) resetForm();
    save();
    renderAll();
  }

  function onGoal(ev) {
    ev.preventDefault();
    var r = validateGoal($('goal-input').value);
    $('goal-error').textContent = r.ok ? '' : r.error;
    $('goal-input').classList.toggle('invalid', !r.ok);
    if (!r.ok) return;
    state.goal = r.value;
    save();
    renderAll();
  }

  function loadSample() {
    if (state.entries.length && !confirm('This will add sample entries to your existing ones. Continue?')) return;
    var t = today();
    var rows = [
      [3, 'Walking', 30, 4], [4, 'Cycling', 45, 5], [5, 'Sports', 60, 4],
      [6, 'Walking', 25, 3], [7, 'Yoga', 30, 5], [8, 'Running', 20, 3],
      [10, 'Cycling', 40, 4], [11, 'Walking', 35, 4]
    ];
    rows.forEach(function (r, i) {
      state.entries.push({
        id: newId(), createdAt: Date.now() + i, date: addDays(t, -r[0]),
        activity: r[1], minutes: r[2], energy: r[3]
      });
    });
    save();
    renderAll();
    $('data-msg').textContent = 'Loaded 8 fictional sample entries (most recent 3 days ago).';
  }

  function exportJson() {
    var payload = JSON.stringify({
      app: 'FitStreak',
      exportedAt: new Date().toISOString(),
      goal: state.goal,
      entries: state.entries
    }, null, 2);
    var blob = new Blob([payload], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'fitstreak-backup-' + today() + '.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    $('data-msg').textContent = 'Exported ' + state.entries.length + ' entries and goal (' + state.goal + ' min).';
  }

  function importJson(ev) {
    var file = ev.target.files && ev.target.files[0];
    ev.target.value = '';
    if (!file) return;

    var reader = new FileReader();
    reader.onload = function () {
      try {
        var parsed = JSON.parse(String(reader.result || ''));
        var rawEntries = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.entries) ? parsed.entries : null);
        if (!rawEntries) {
          $('data-msg').textContent = 'Invalid JSON: expected an entries array.';
          return;
        }
        var cleaned = rawEntries.map(function (item, idx) {
          if (!item || typeof item !== 'object') return null;
          var normalized = {
            id: typeof item.id === 'string' && item.id ? item.id : (newId() + '-' + idx),
            date: item.date,
            activity: item.activity,
            minutes: item.minutes,
            energy: item.energy,
            createdAt: typeof item.createdAt === 'number' ? item.createdAt : (Date.now() + idx)
          };
          return isValidStoredEntry(normalized) ? normalized : null;
        }).filter(Boolean);

        if (!cleaned.length && rawEntries.length > 0) {
          $('data-msg').textContent = 'No valid entries found in the selected JSON file.';
          return;
        }

        if (parsed && !Array.isArray(parsed) && parsed.goal != null) {
          var gCheck = validateGoal(parsed.goal);
          if (gCheck.ok) state.goal = gCheck.value;
        }

        state.entries = cleaned;
        save();
        resetForm();
        renderAll();
        $('data-msg').textContent = 'Imported ' + cleaned.length + ' valid entries.';
      } catch (err) {
        $('data-msg').textContent = 'Could not read JSON file.';
      }
    };
    reader.readAsText(file);
  }

  function clearAll() {
    if (!state.entries.length) return;
    if (!confirm('Delete ALL entries? This cannot be undone.')) return;
    state.entries = [];
    save();
    resetForm();
    renderAll();
    $('data-msg').textContent = 'All entries deleted.';
  }

  function init() {
    buildStaticControls();
    load();
    applyTheme();
    resetForm();
    renderTimer();
    renderAll();

    $('theme-toggle').addEventListener('click', function () {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      save();
      applyTheme();
    });

    $('timer-start').addEventListener('click', toggleTimer);
    $('timer-reset').addEventListener('click', resetTimer);
    $('timer-apply').addEventListener('click', applyTimerMinutes);

    $('entry-form').addEventListener('submit', onSubmit);
    $('cancel-btn').addEventListener('click', function () { resetForm(); renderHistory(); });
    $('goal-form').addEventListener('submit', onGoal);
    ['flt-search', 'flt-activity', 'flt-from', 'flt-to'].forEach(function (id) {
      $(id).addEventListener('input', renderHistory);
      $(id).addEventListener('change', renderHistory);
    });
    $('clear-filters').addEventListener('click', function () {
      $('flt-search').value = ''; $('flt-activity').value = '';
      $('flt-from').value = ''; $('flt-to').value = '';
      renderHistory();
    });
    $('sample-btn').addEventListener('click', loadSample);
    $('export-btn').addEventListener('click', exportJson);
    $('import-file').addEventListener('change', importJson);
    $('clear-btn').addEventListener('click', clearAll);

    document.addEventListener('visibilitychange', function () { if (!document.hidden) renderAll(); });
    window.addEventListener('storage', function () { load(); applyTheme(); renderAll(); });
  }

  init();
})(typeof window !== 'undefined' ? window : globalThis);
