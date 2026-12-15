(() => {
  'use strict';

  const KEY = 'water-app-v1';
  const $ = id => document.getElementById(id);
  const pad = n => String(n).padStart(2, '0');
  const dateKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const number = n => new Intl.NumberFormat('ko-KR').format(n);
  const validAmount = (n, max) => Number.isInteger(n) && n >= 1 && n <= max;

  // ---------- 상태 ----------
  const DEFAULTS = { goal: 1500, cups: [250, 500], entries: [] };
  let state = { ...DEFAULTS, cups: [...DEFAULTS.cups] };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved && validAmount(saved.goal, 20000) && Array.isArray(saved.entries)) {
      state = {
        goal: saved.goal,
        entries: saved.entries,
        cups: Array.isArray(saved.cups) && saved.cups.length === 2 && saved.cups.every(c => validAmount(c, 5000))
          ? saved.cups : [...DEFAULTS.cups],
      };
    }
  } catch (_) { /* 저장값이 깨졌으면 기본값으로 시작 */ }

  let storageAvailable = true;
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); storageAvailable = true; }
    catch (_) { storageAvailable = false; toast('저장할 수 없어요. 브라우저 저장 설정을 확인해주세요.'); }
  }

  let toastTimer;
  function toast(message) {
    $('toast').textContent = message;
    $('toast').classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $('toast').classList.remove('show'), 2500);
  }

  const totalFor = day => state.entries.reduce((sum, e) => (e.day === day ? sum + e.amount : sum), 0);
  const todayEntries = () => state.entries.filter(e => e.day === dateKey());

  // ---------- 시계처럼 굴러가는 숫자 ----------
  // 자리마다 0~9 띠를 세로로 두고, 값이 바뀌면 띠를 부드럽게 밀어 올린다.
  function rollTo(el, value) {
    const text = number(value);
    const label = text;
    if (el.dataset.value === label) return;
    el.dataset.value = label;
    // 화면 읽기 프로그램에는 0~9 띠 대신 실제 숫자만 읽히게 한다.
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', label);

    const chars = [...text];
    // 자릿수가 달라지면 오른쪽 정렬을 유지하도록 다시 만든다.
    if (el.children.length !== chars.length || [...el.children].some((c, i) => (c.classList.contains('sep')) !== isNaN(Number(chars[i])))) {
      el.replaceChildren(...chars.map(ch => {
        if (isNaN(Number(ch))) {
          const s = document.createElement('span');
          s.className = 'sep';
          s.textContent = ch;
          return s;
        }
        const slot = document.createElement('span');
        slot.className = 'digit';
        const strip = document.createElement('span');
        strip.className = 'strip';
        strip.textContent = '0123456789'.split('').join('\n');
        slot.append(strip);
        return slot;
      }));
      // 새로 만든 띠가 0에서 출발해 굴러가도록 한 프레임 쉰다.
      void el.offsetHeight;
    }
    chars.forEach((ch, i) => {
      const slot = el.children[i];
      if (slot.classList.contains('digit')) slot.firstChild.style.transform = `translateY(${-Number(ch)}em)`;
    });
  }

  // ---------- 최근 7일 ----------
  function lastDays(count) {
    const days = [];
    const base = new Date();
    for (let i = count - 1; i >= 0; i--) {
      const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() - i);
      days.push(d);
    }
    return days;
  }

  function streak() {
    // 오늘 아직 못 채웠으면 어제부터 센다.
    const base = new Date();
    let offset = totalFor(dateKey(base)) >= state.goal ? 0 : 1;
    let count = 0;
    for (;;) {
      const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() - offset);
      if (totalFor(dateKey(d)) >= state.goal) { count++; offset++; } else break;
    }
    return count;
  }

  function renderWeek() {
    const days = lastDays(7);
    const totals = days.map(d => totalFor(dateKey(d)));
    const max = Math.max(state.goal, ...totals);
    const todayKey = dateKey();
    const weekday = new Intl.DateTimeFormat('ko-KR', { weekday: 'narrow' });

    $('week').replaceChildren(...days.map((d, i) => {
      const col = document.createElement('li');
      const key = dateKey(d);
      if (key === todayKey) col.classList.add('today');
      if (totals[i] >= state.goal) col.classList.add('done');
      const bar = document.createElement('span');
      bar.className = 'bar';
      const fill = document.createElement('i');
      const mark = document.createElement('b');
      mark.className = 'mark';
      mark.style.bottom = `${(state.goal / max) * 100}%`;
      bar.append(fill, mark);
      requestAnimationFrame(() => { fill.style.height = `${(totals[i] / max) * 100}%`; });
      const label = document.createElement('small');
      label.textContent = key === todayKey ? '오늘' : weekday.format(d);
      col.title = `${d.getMonth() + 1}월 ${d.getDate()}일 · ${number(totals[i])} ml`;
      col.setAttribute('aria-label', col.title);
      col.append(bar, label);
      return col;
    }));

    const reached = totals.filter(t => t >= state.goal).length;
    const avg = Math.round(totals.reduce((a, b) => a + b, 0) / 7);
    $('weekSummary').textContent = `7일 중 ${reached}일 달성 · 하루 평균 ${number(avg)} ml`;
    const s = streak();
    $('streak').textContent = s ? `${s}일 연속 달성 🔥` : '오늘부터 시작해요';
  }

  // ---------- 화면 ----------
  function render() {
    const now = new Date();
    const entries = todayEntries();
    const total = entries.reduce((sum, e) => sum + e.amount, 0);
    const percent = Math.round((total / state.goal) * 100);
    const fill = Math.min(percent, 100);

    $('today').textContent = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', weekday: 'short' }).format(now);
    rollTo($('total'), total);
    rollTo($('percent'), percent);
    $('goal').textContent = `${number(state.goal)} ml`;
    $('water').style.height = `${fill}%`;
    $('bar').style.width = `${fill}%`;
    $('remaining').textContent = total >= state.goal ? '오늘의 목표를 채웠어요 ✨' : `목표까지 ${number(state.goal - total)} ml 남았어요`;
    $('status').textContent = total >= state.goal ? '오늘도 잘 채웠어요' : total ? '차곡차곡 채우는 중' : '가볍게 한 모금부터';
    document.querySelector('.hero').classList.toggle('complete', total >= state.goal);

    document.querySelectorAll('[data-cup]').forEach(btn => {
      const amount = state.cups[Number(btn.dataset.cup)];
      btn.dataset.amount = amount;
      btn.querySelector('small').textContent = `+${number(amount)} ml`;
    });

    $('undo').disabled = !entries.length;
    $('empty').hidden = entries.length > 0;
    $('entries').replaceChildren(...[...entries].reverse().map(entry => {
      const li = document.createElement('li');
      const time = document.createElement('time');
      time.textContent = new Intl.DateTimeFormat('ko-KR', { hour: 'numeric', minute: '2-digit' }).format(new Date(entry.at));
      const amount = document.createElement('b');
      amount.textContent = `+${number(entry.amount)} ml`;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'delete';
      remove.textContent = '×';
      remove.setAttribute('aria-label', `${number(entry.amount)} ml 기록 삭제`);
      remove.addEventListener('click', () => {
        state.entries = state.entries.filter(item => item.id !== entry.id);
        save(); render();
        if (storageAvailable) toast('기록을 삭제했어요');
      });
      li.append(time, amount, remove);
      return li;
    }));

    renderWeek();
  }

  // ---------- 기록 ----------
  function splash() {
    const vessel = document.querySelector('.vessel');
    vessel.classList.remove('splash');
    void vessel.offsetWidth;
    vessel.classList.add('splash');
  }

  function add(amount) {
    if (!validAmount(amount, 10000)) { toast('1~10,000 ml 사이로 입력해주세요'); return; }
    const wasDone = totalFor(dateKey()) >= state.goal;
    const now = new Date();
    state.entries.push({ id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, day: dateKey(now), at: now.toISOString(), amount });
    save(); splash(); render();
    if (navigator.vibrate) navigator.vibrate(12);
    if (!storageAvailable) return;
    toast(!wasDone && totalFor(dateKey()) >= state.goal ? '오늘 목표 달성! 🎉' : `${number(amount)} ml 기록했어요`);
  }

  document.querySelectorAll('[data-cup]').forEach(btn => btn.addEventListener('click', () => add(Number(btn.dataset.amount))));
  $('customForm').addEventListener('submit', e => {
    e.preventDefault();
    add(Number($('customAmount').value));
    $('customAmount').value = '';
  });
  $('undo').addEventListener('click', () => {
    const last = todayEntries().at(-1);
    if (!last) return;
    state.entries = state.entries.filter(e => e.id !== last.id);
    save(); render();
    if (storageAvailable) toast('마지막 기록을 취소했어요');
  });

  // ---------- 설정 ----------
  $('settingsOpen').addEventListener('click', () => {
    $('goalInput').value = state.goal;
    $('cup0Input').value = state.cups[0];
    $('cup1Input').value = state.cups[1];
    $('settings').showModal();
  });
  $('settingsClose').addEventListener('click', () => $('settings').close());
  $('settingsForm').addEventListener('submit', e => {
    e.preventDefault();
    const goal = Number($('goalInput').value);
    const cups = [Number($('cup0Input').value), Number($('cup1Input').value)];
    if (!validAmount(goal, 20000) || !cups.every(c => validAmount(c, 5000))) return;
    state.goal = goal;
    state.cups = cups;
    save(); render();
    $('settings').close();
    if (storageAvailable) toast('설정을 저장했어요');
  });

  // ---------- 자정이 지나면 새 하루 ----------
  let lastDay = dateKey();
  function tick() {
    if (dateKey() !== lastDay) { lastDay = dateKey(); render(); }
  }
  window.addEventListener('storage', e => {
    if (e.key === KEY && e.newValue) { try { state = { ...state, ...JSON.parse(e.newValue) }; render(); } catch (_) {} }
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
  setInterval(tick, 30000);
  render();

  // ---------- 홈 화면 설치 / 오프라인 ----------
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  let installPrompt;
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    installPrompt = e;
    $('install').hidden = false;
  });
  $('install').addEventListener('click', async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
    $('install').hidden = true;
  });
  window.addEventListener('appinstalled', () => { $('install').hidden = true; toast('홈 화면에 설치했어요'); });
})();
