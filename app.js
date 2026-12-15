(() => {
  'use strict';

  const KEY = 'water-app-v1';
  const $ = id => document.getElementById(id);
  const pad = n => String(n).padStart(2, '0');
  const dateKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const number = n => new Intl.NumberFormat('ko-KR').format(n);
  const validAmount = (n, max) => Number.isInteger(n) && n >= 1 && n <= max;
  const rand = (a, b) => a + Math.random() * (b - a);
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // =====================================================================
  // 상태 (기록만 저장하고, 경험치·레벨·업적은 기록에서 매번 계산한다)
  // =====================================================================
  let state = { goal: 1500, cups: [250, 500], entries: [], sound: true, seen: null };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved && validAmount(saved.goal, 20000) && Array.isArray(saved.entries)) {
      state.goal = saved.goal;
      state.entries = saved.entries;
      if (Array.isArray(saved.cups) && saved.cups.length === 2 && saved.cups.every(c => validAmount(c, 5000))) state.cups = saved.cups;
      if (typeof saved.sound === 'boolean') state.sound = saved.sound;
      if (Array.isArray(saved.seen)) state.seen = saved.seen;
    }
  } catch (_) { /* 깨진 저장값은 무시하고 새로 시작 */ }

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
    toastTimer = setTimeout(() => $('toast').classList.remove('show'), 2400);
  }

  // ---------- 기록 계산 ----------
  const dayEntries = day => state.entries.filter(e => e.day === day);
  const dayTotal = day => dayEntries(day).reduce((s, e) => s + e.amount, 0);
  const allDays = () => [...new Set(state.entries.map(e => e.day))];
  const lifetime = () => state.entries.reduce((s, e) => s + e.amount, 0);
  const statsFor = day => {
    const es = dayEntries(day);
    return { total: es.reduce((s, e) => s + e.amount, 0), count: es.length };
  };

  // ---------- 퀘스트 ----------
  const half = () => Math.ceil(state.goal / 2);
  const QUESTS = [
    { id: 'first', name: '첫 모금 마시기', xp: 20, prog: s => [Math.min(s.count, 1), 1], unit: '번' },
    { id: 'half', name: '목표 절반 채우기', xp: 30, prog: s => [Math.min(s.total, half()), half()], unit: 'ml' },
    { id: 'split', name: '4번 나눠 마시기', xp: 30, prog: s => [Math.min(s.count, 4), 4], unit: '번' },
    { id: 'goal', name: '하루 목표 달성', xp: 50, prog: s => [Math.min(s.total, state.goal), state.goal], unit: 'ml' },
  ];
  const questDone = (q, s) => { const [a, b] = q.prog(s); return a >= b; };

  // ---------- 경험치 · 레벨 ----------
  // 10ml = 1XP, 퀘스트를 깨면 보너스 XP
  function totalXP() {
    let xp = 0;
    for (const d of allDays()) {
      const s = statsFor(d);
      xp += Math.floor(s.total / 10);
      for (const q of QUESTS) if (questDone(q, s)) xp += q.xp;
    }
    return xp;
  }
  function levelInfo(xp) {
    let level = 1, need = 100;
    while (xp >= need) { xp -= need; level++; need = 100 + (level - 1) * 50; }
    return { level, cur: xp, need };
  }
  const TITLES = [[20, '물의 수호자'], [12, '넓은 바다'], [8, '잔잔한 호수'], [5, '푸른 강물'], [3, '졸졸 시냇물'], [1, '새싹 방울']];
  const titleFor = level => TITLES.find(([min]) => level >= min)[1];

  // ---------- 연속 달성 ----------
  function currentStreak() {
    const base = new Date();
    let offset = dayTotal(dateKey(base)) >= state.goal ? 0 : 1;
    let count = 0;
    for (;;) {
      const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() - offset);
      if (dayTotal(dateKey(d)) >= state.goal) { count++; offset++; } else break;
    }
    return count;
  }
  function longestStreak() {
    const days = allDays().filter(d => dayTotal(d) >= state.goal).sort();
    let best = 0, run = 0, prev = null;
    for (const d of days) {
      const t = new Date(`${d}T00:00:00`);
      run = prev && Math.round((t - prev) / 864e5) === 1 ? run + 1 : 1;
      best = Math.max(best, run);
      prev = t;
    }
    return best;
  }

  // ---------- 업적 ----------
  const BADGES = [
    { id: 'first', name: '첫 모금', desc: '처음으로 물을 기록하기', icon: 'drop', ok: () => state.entries.length > 0 },
    { id: 'goal1', name: '목표 달성', desc: '하루 목표를 처음으로 채우기', icon: 'star', ok: () => longestStreak() >= 1 },
    { id: 'early', name: '아침 한 잔', desc: '오전 9시 전에 기록하기', icon: 'sun', ok: () => state.entries.some(e => new Date(e.at).getHours() < 9) },
    { id: 'five', name: '꾸준한 손', desc: '하루에 5번 기록하기', icon: 'cup', ok: () => allDays().some(d => dayEntries(d).length >= 5) },
    { id: 's3', name: '3일 연속', desc: '3일 연속 목표 달성', icon: 'flame', ok: () => longestStreak() >= 3 },
    { id: 's7', name: '7일 연속', desc: '7일 연속 목표 달성', icon: 'crown', ok: () => longestStreak() >= 7 },
    { id: 'l10', name: '10리터', desc: '누적 10L 마시기', icon: 'bottle', ok: () => lifetime() >= 10000 },
    { id: 'l50', name: '50리터', desc: '누적 50L 마시기', icon: 'bottle', ok: () => lifetime() >= 50000 },
    { id: 'l100', name: '100리터', desc: '누적 100L 마시기', icon: 'trophy', ok: () => lifetime() >= 100000 },
    { id: 'lv5', name: '레벨 5', desc: '레벨 5 (푸른 강물) 달성', icon: 'trophy', ok: () => levelInfo(totalXP()).level >= 5 },
  ];
  const unlockedBadges = () => BADGES.filter(b => b.ok()).map(b => b.id);
  if (!state.seen) { state.seen = unlockedBadges(); save(); }

  // =====================================================================
  // 픽셀 그림
  // =====================================================================
  const PAL = {
    X: '#1b2a4a', B: '#4fc3f7', L: '#b3ecff', S: '#2a9fd6', W: '#ffffff', E: '#1b2033',
    Y: '#ffd23f', O: '#f28c28', R: '#e8453c', G: '#9aa5b1', P: '#ff8fab',
  };
  const SPRITES = {
    drop: ['....XX....', '...XBBX...', '..XBWBBX..', '.XBWBBBBX.', '.XBBBBBBX.', 'XBBBBBBBBX', 'XBBBBBBSBX', '.XBBBBSSX.', '..XXXXXX..', '..........'],
    star: ['....OO....', '....YY....', '...OYYO...', 'OOOYYYYOOO', '.OYYYYYYO.', '..OYYYYO..', '..OYYYYO..', '.OYYOOYYO.', '.OYO..OYO.', '.OO....OO.'],
    flame: ['....R.....', '...RR.....', '...RRR..R.', '..RRORR.R.', '..ROORRRR.', '.RROYORRR.', '.ROYYYORR.', '.ROYYYYOR.', '..ROYYOR..', '...RRRR...'],
    crown: ['..........', 'Y...Y...Y.', 'YY.YYY.YY.', 'YYYYYYYYY.', 'YYRYYYRYY.', 'YYYYYYYYY.', 'OOOOOOOOO.', '..........', '..........', '..........'],
    cup: ['..........', 'XXXXXXX...', 'XWWWWWX...', 'XBBBBBXXX.', 'XBBBBBX.X.', 'XBBBBBX.X.', 'XBBBBBXXX.', 'XBBBBBX...', '.XXXXX....', '..........'],
    bottle: ['...XXX....', '...XGX....', '...XXX....', '..XWWWX...', '.XWBBBBX..', '.XBBBBBX..', '.XBWBBBX..', '.XBBBBBX..', '.XBBBBBX..', '..XXXXX...'],
    sun: ['....Y.....', '.Y..Y..Y..', '..YYYYY...', '..YOOOY...', 'YYYOOOYYY.', '..YOOOY...', '..YYYYY...', '.Y..Y..Y..', '....Y.....', '..........'],
    trophy: ['..........', 'YYYYYYYYY.', 'Y.YYYYY.Y.', 'Y.YYWYY.Y.', '.YYYYYYY..', '..YYYYY...', '...YYY....', '....Y.....', '...OOO....', '..OOOOO...'],
  };
  // 물방울 캐릭터 몸통 (얼굴은 기분에 따라 따로 그린다)
  const HERO = [
    '.......XX.......', '......XLLX......', '.....XLLBBX.....', '....XLLBBBBX....',
    '...XLBBBBBBBX...', '..XLBBBBBBBBBX..', '.XLBBBBBBBBBBBX.', '.XBBBBBBBBBBBBX.',
    'XBBBBBBBBBBBBBBX', 'XBBBBBBBBBBBBBBX', 'XBBBBBBBBBBBBBSX', 'XBBBBBBBBBBBBBSX',
    '.XBBBBBBBBBBBSX.', '.XSBBBBBBBBBSSX.', '..XXSSSSSSSSXX..', '....XXXXXXXX....',
  ];
  const FACES = {
    thirsty: [[4, 9, 'E'], [5, 9, 'E'], [10, 9, 'E'], [11, 9, 'E'], [7, 12, 'E'], [8, 12, 'E'], [13, 5, 'L'], [13, 6, 'L'], [12, 6, 'L']],
    normal: [[4, 8, 'W'], [5, 8, 'E'], [4, 9, 'E'], [5, 9, 'E'], [10, 8, 'W'], [11, 8, 'E'], [10, 9, 'E'], [11, 9, 'E'], [6, 11, 'E'], [9, 11, 'E'], [7, 12, 'E'], [8, 12, 'E']],
    happy: [[4, 9, 'E'], [5, 8, 'E'], [6, 9, 'E'], [9, 9, 'E'], [10, 8, 'E'], [11, 9, 'E'], [6, 11, 'E'], [7, 11, 'E'], [8, 11, 'E'], [9, 11, 'E'], [7, 12, 'R'], [8, 12, 'R'], [3, 10, 'P'], [12, 10, 'P']],
  };

  function toGray(hex) {
    const n = parseInt(hex.slice(1), 16);
    const v = Math.round(((n >> 16) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11) * 0.45 + 45);
    return `rgb(${v},${v},${v + 14})`;
  }
  function drawSprite(ctx, map, x, y, gray = false) {
    for (let r = 0; r < map.length; r++) {
      for (let c = 0; c < map[r].length; c++) {
        const ch = map[r][c];
        if (ch === '.') continue;
        ctx.fillStyle = gray ? toGray(PAL[ch]) : PAL[ch];
        ctx.fillRect(x + c, y + r, 1, 1);
      }
    }
  }
  function iconCanvas(name, gray = false) {
    const map = SPRITES[name];
    const c = document.createElement('canvas');
    c.width = map[0].length; c.height = map.length;
    c.className = 'px-sprite';
    drawSprite(c.getContext('2d'), map, 0, 0, gray);
    return c;
  }
  function drawHero(ctx, x, y, mood) {
    drawSprite(ctx, HERO, x, y);
    for (const [fx, fy, ch] of FACES[mood]) { ctx.fillStyle = PAL[ch]; ctx.fillRect(x + fx, y + fy, 1, 1); }
  }

  // =====================================================================
  // 무대: 시간에 따라 바뀌는 하늘 + 물병 + 물방울 캐릭터
  // =====================================================================
  const scene = $('scene');
  const sx = scene.getContext('2d');
  const W = 160, H = 112;
  const JAR = { x0: 46, x1: 114, y0: 24, y1: 100 };
  const INNER_TOP = JAR.y0 + 4, INNER_BOTTOM = JAR.y1 - 3;
  let shownLevel = 0, targetLevel = 0, mood = 'thirsty';
  let bubbles = [], drops = [], confetti = [];
  const stars = Array.from({ length: 22 }, () => ({ x: Math.floor(rand(2, 158)), y: Math.floor(rand(2, 70)), p: Math.floor(rand(0, 5)) }));

  const mix = (a, b, t) => {
    const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
    const ch = s => Math.round(((pa >> s) & 255) + (((pb >> s) & 255) - ((pa >> s) & 255)) * t);
    return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
  };
  function skyFor(h) {
    if (h >= 20 || h < 5) return ['#0f1333', '#2b2f6b', true];
    if (h < 8) return ['#f0907a', '#ffd9b0', false];
    if (h < 17) return ['#3fa9e8', '#bfeaff', false];
    return ['#d9635a', '#f8b878', false];
  }
  function pixelCircle(cx, cy, r, color) {
    sx.fillStyle = color;
    for (let y = -r; y <= r; y++) {
      const w = Math.floor(Math.sqrt(r * r - y * y));
      sx.fillRect(Math.round(cx - w), Math.round(cy + y), w * 2 + 1, 1);
    }
  }

  function drawScene(t) {
    const now = new Date();
    const h = now.getHours() + now.getMinutes() / 60;
    const [top, bottom, night] = skyFor(h);

    // 하늘: 8px 띠로 끊긴 그라데이션
    for (let i = 0; i < 13; i++) { sx.fillStyle = mix(top, bottom, i / 12); sx.fillRect(0, i * 8, W, 8); }
    if (night) {
      for (const s of stars) {
        if ((Math.floor(t * 2) + s.p) % 5 === 0) continue;
        sx.fillStyle = '#ffffff'; sx.fillRect(s.x, s.y, 1, 1);
      }
    }
    // 해와 달: 실제 시각에 따라 하늘을 가로질러 움직인다
    const isSun = h >= 6 && h < 19;
    const f = isSun ? (h - 6) / 13 : ((h + 24 - 19) % 24) / 11;
    const bx = 12 + f * 136, by = 52 - Math.sin(f * Math.PI) * 38;
    if (isSun) { pixelCircle(bx, by, 6, '#ffd23f'); pixelCircle(bx, by, 3, '#fff3b0'); }
    else { pixelCircle(bx, by, 5, '#f4f1de'); pixelCircle(bx + 3, by - 2, 4, mix(top, bottom, by / 104)); }

    // 탁자
    sx.fillStyle = '#a0673a'; sx.fillRect(0, 100, W, 3);
    sx.fillStyle = '#7a4b2a'; sx.fillRect(0, 103, W, 9);
    sx.fillStyle = '#5a361d'; for (let x = 6; x < W; x += 22) sx.fillRect(x, 106, 10, 1);

    // 물병 안쪽 유리
    sx.fillStyle = '#ffffff22'; sx.fillRect(JAR.x0 + 2, JAR.y0, JAR.x1 - JAR.x0 - 4, JAR.y1 - JAR.y0 - 2);

    // 물
    const lvl = Math.min(shownLevel, 1.04);
    const height = INNER_BOTTOM - INNER_TOP;
    const surf = INNER_BOTTOM - Math.round(height * Math.min(lvl, 1));
    if (lvl > 0.005) {
      for (let x = JAR.x0 + 2; x < JAR.x1 - 2; x++) {
        const wy = surf + Math.round(Math.sin(x * 0.35 + t * 4) * (reduceMotion ? 0 : 1.2));
        sx.fillStyle = '#2e8fd6'; sx.fillRect(x, wy, 1, INNER_BOTTOM - wy + 1);
        sx.fillStyle = '#4fb3f0'; sx.fillRect(x, wy + 1, 1, 1);
        sx.fillStyle = '#9fe4ff'; sx.fillRect(x, wy, 1, 1);
      }
      sx.fillStyle = '#2479bd';
      for (let y = surf + 8; y < INNER_BOTTOM; y += 9) for (let x = JAR.x0 + 6 + (y % 2) * 5; x < JAR.x1 - 4; x += 11) sx.fillRect(x, y, 3, 1);
    }
    // 거품
    sx.fillStyle = '#b3ecff';
    for (const b of bubbles) sx.fillRect(Math.round(b.x), Math.round(b.y), b.s, b.s);

    // 목표선과 눈금
    sx.fillStyle = '#ffd23f';
    for (let x = JAR.x0 + 3; x < JAR.x1 - 3; x += 4) sx.fillRect(x, INNER_TOP, 2, 1);
    sx.fillStyle = '#ffffff88';
    for (let i = 1; i < 4; i++) sx.fillRect(JAR.x1 - 7, INNER_BOTTOM - Math.round(height * i / 4), 4, 1);

    // 캐릭터: 물 위에 둥둥
    const bob = reduceMotion ? 0 : Math.round(Math.sin(t * 2.4));
    const heroY = lvl > 0.04 ? Math.min(surf - 12, INNER_BOTTOM - 16) : INNER_BOTTOM - 15;
    drawHero(sx, 72, heroY + bob, mood);

    // 물병 테두리
    sx.fillStyle = '#d8f3ff';
    sx.fillRect(JAR.x0, JAR.y0, 2, JAR.y1 - JAR.y0); sx.fillRect(JAR.x1 - 2, JAR.y0, 2, JAR.y1 - JAR.y0);
    sx.fillRect(JAR.x0, JAR.y1 - 2, JAR.x1 - JAR.x0, 2);
    sx.fillStyle = PAL.X;
    sx.fillRect(JAR.x0 - 1, JAR.y0, 1, JAR.y1 - JAR.y0); sx.fillRect(JAR.x1, JAR.y0, 1, JAR.y1 - JAR.y0);
    sx.fillStyle = '#9fd8ef'; sx.fillRect(JAR.x0 - 3, JAR.y0 - 4, JAR.x1 - JAR.x0 + 6, 4);
    sx.fillStyle = PAL.X; sx.fillRect(JAR.x0 - 4, JAR.y0 - 5, JAR.x1 - JAR.x0 + 8, 1); sx.fillRect(JAR.x0 - 3, JAR.y0, JAR.x1 - JAR.x0 + 6, 1);
    sx.fillStyle = '#ffffff66'; sx.fillRect(JAR.x0 + 5, JAR.y0 + 8, 2, 34); sx.fillRect(JAR.x0 + 5, JAR.y0 + 46, 2, 6);

    // 목표 달성: 반짝이
    if (lvl >= 1) {
      const spots = [[30, 40], [130, 34], [36, 78], [128, 70], [80, 12]];
      spots.forEach(([x, y], i) => {
        if ((Math.floor(t * 3) + i) % 3 === 0) return;
        sx.fillStyle = '#ffd23f';
        sx.fillRect(x - 2, y, 5, 1); sx.fillRect(x, y - 2, 1, 5);
        sx.fillStyle = '#ffffff'; sx.fillRect(x, y, 1, 1);
      });
    }
    // 물 튀김과 꽃가루
    for (const d of drops) { sx.fillStyle = d.c; sx.fillRect(Math.round(d.x), Math.round(d.y), d.s, d.s); }
    for (const c of confetti) { sx.fillStyle = c.c; sx.fillRect(Math.round(c.x), Math.round(c.y), 2, 2); }
  }

  function stepScene() {
    const diff = targetLevel - shownLevel;
    shownLevel = Math.abs(diff) < 0.002 ? targetLevel : shownLevel + diff * 0.14;

    const height = INNER_BOTTOM - INNER_TOP;
    const surf = INNER_BOTTOM - height * Math.min(shownLevel, 1);
    if (shownLevel > 0.08 && Math.random() < 0.25) bubbles.push({ x: rand(JAR.x0 + 4, JAR.x1 - 6), y: INNER_BOTTOM - 1, v: rand(0.3, 0.8), s: Math.random() < 0.3 ? 2 : 1 });
    bubbles = bubbles.filter(b => (b.y -= b.v) > surf + 2);

    drops = drops.filter(d => { d.x += d.vx; d.y += d.vy; d.vy += 0.28; return --d.life > 0; });
    confetti = confetti.filter(c => { c.x += c.vx + Math.sin(c.y * 0.2) * 0.4; c.y += c.vy; return c.y < H; });
  }

  function splash() {
    const height = INNER_BOTTOM - INNER_TOP;
    const surf = INNER_BOTTOM - height * Math.min(targetLevel, 1);
    for (let i = 0; i < 16; i++) {
      drops.push({ x: rand(66, 94), y: surf, vx: rand(-1.6, 1.6), vy: rand(-3.4, -1.4), life: 22, s: Math.random() < 0.4 ? 2 : 1, c: Math.random() < 0.5 ? '#b3ecff' : '#ffffff' });
    }
  }
  function celebrate() {
    const colors = ['#ffd23f', '#ff8fab', '#6be36b', '#4fc3f7', '#f28c28'];
    for (let i = 0; i < 60; i++) confetti.push({ x: rand(0, W), y: rand(-40, 0), vx: rand(-0.3, 0.3), vy: rand(0.6, 1.4), c: colors[i % colors.length] });
  }

  let lastFrame = 0;
  function frame(ts) {
    if (ts - lastFrame >= 1000 / 15) { // 15fps로 레트로 느낌
      lastFrame = ts;
      stepScene();
      drawScene(ts / 1000);
    }
    requestAnimationFrame(frame);
  }

  // =====================================================================
  // 말풍선, 효과음, 떠오르는 글자, 배너
  // =====================================================================
  let typeTimer;
  function say(text) {
    const el = $('speech');
    clearInterval(typeTimer);
    if (reduceMotion) { el.textContent = text; return; }
    el.textContent = '';
    el.classList.add('typing');
    let i = 0;
    const chars = [...text];
    typeTimer = setInterval(() => {
      el.textContent += chars[i++];
      if (i >= chars.length) { clearInterval(typeTimer); el.classList.remove('typing'); }
    }, 38);
  }
  function moodLine(pct) {
    const h = new Date().getHours();
    if (pct >= 100) return '오늘 퀘스트 클리어! 물이 가득 차서 행복해~';
    if (pct >= 70) return '거의 다 왔어! 몇 모금만 더 하면 목표야!';
    if (pct >= 30) return '좋아, 몸이 촉촉해지고 있어. 계속 가보자!';
    if (pct > 0) return '아직 목이 말라... 한 컵만 더 부탁해!';
    if (h < 5) return '늦은 밤이네. 자기 전에 딱 한 모금만 할까?';
    if (h < 11) return '좋은 아침! 첫 모금으로 오늘 모험을 시작하자.';
    if (h < 18) return '오늘 아직 물을 안 마셨어! 한 컵 어때?';
    return '오늘 하루 수고했어. 자기 전에 한 모금 할까?';
  }
  const CHEERS = ['꿀꺽꿀꺽! 시원하다~', '좋아, 물이 차오른다!', '최고야! 그 기세 그대로!', '촉촉 게이지 상승!', '고마워! 힘이 난다!'];

  let audio;
  function sfx(notes) {
    if (!state.sound) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      let t0 = audio.currentTime;
      for (const [freq, dur] of notes) {
        const osc = audio.createOscillator(), gain = audio.createGain();
        osc.type = 'square'; osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.045, t0);
        gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
        osc.connect(gain).connect(audio.destination);
        osc.start(t0); osc.stop(t0 + dur);
        t0 += dur * 0.9;
      }
    } catch (_) { /* 소리를 못 내는 환경은 조용히 넘어간다 */ }
  }
  const SFX = {
    add: [[660, 0.06], [990, 0.09]],
    undo: [[440, 0.07], [300, 0.1]],
    quest: [[523, 0.08], [659, 0.08], [784, 0.08], [1047, 0.16]],
    level: [[392, 0.1], [523, 0.1], [659, 0.1], [784, 0.1], [1047, 0.3]],
    badge: [[880, 0.08], [1175, 0.08], [1568, 0.2]],
  };

  function floatText(text, cls, x, y) {
    const el = document.createElement('div');
    el.className = `float ${cls}`;
    el.textContent = text;
    el.style.left = `${x}px`; el.style.top = `${y}px`;
    $('fx').append(el);
    setTimeout(() => el.remove(), 1200);
  }

  const bannerQueue = [];
  let bannerBusy = false;
  function banner(title, sub, sound) {
    bannerQueue.push({ title, sub, sound });
    if (!bannerBusy) nextBanner();
  }
  function nextBanner() {
    const item = bannerQueue.shift();
    if (!item) { bannerBusy = false; return; }
    bannerBusy = true;
    $('bannerTitle').textContent = item.title;
    $('bannerSub').textContent = item.sub;
    $('banner').classList.add('show');
    sfx(item.sound);
    setTimeout(() => { $('banner').classList.remove('show'); setTimeout(nextBanner, 250); }, 1700);
  }

  // =====================================================================
  // 숫자 롤링 (자리마다 0~9 띠를 밀어 올림)
  // =====================================================================
  function rollTo(el, value) {
    const text = number(value);
    if (el.dataset.value === text) return;
    el.dataset.value = text;
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', text);
    const chars = [...text];
    const isDigit = ch => ch >= '0' && ch <= '9';
    if (el.children.length !== chars.length || [...el.children].some((c, i) => c.classList.contains('digit') !== isDigit(chars[i]))) {
      el.replaceChildren(...chars.map(ch => {
        const span = document.createElement('span');
        if (!isDigit(ch)) { span.className = 'sep'; span.textContent = ch; return span; }
        span.className = 'digit';
        const strip = document.createElement('span');
        strip.className = 'strip';
        strip.textContent = '0\n1\n2\n3\n4\n5\n6\n7\n8\n9';
        span.append(strip);
        return span;
      }));
      void el.offsetHeight;
    }
    chars.forEach((ch, i) => { if (isDigit(ch)) el.children[i].firstChild.style.transform = `translateY(${-Number(ch)}em)`; });
  }

  // =====================================================================
  // 화면 그리기
  // =====================================================================
  function renderClock() {
    const now = new Date();
    $('clock').textContent = new Intl.DateTimeFormat('ko-KR', { hour: 'numeric', minute: '2-digit' }).format(now);
    $('today').textContent = new Intl.DateTimeFormat('ko-KR', { month: 'numeric', day: 'numeric', weekday: 'short' }).format(now);
  }

  function render() {
    const day = dateKey();
    const s = statsFor(day);
    const pct = Math.round((s.total / state.goal) * 100);

    renderClock();
    targetLevel = Math.min(s.total / state.goal, 1.04);
    mood = pct >= 100 ? 'happy' : pct >= 30 ? 'normal' : 'thirsty';
    rollTo($('total'), s.total);
    rollTo($('percent'), pct);
    $('goal').textContent = `${number(state.goal)}ml`;

    const filled = Math.min(10, Math.floor(pct / 10));
    $('hpCells').classList.toggle('full', pct >= 100);
    $('hpCells').replaceChildren(...Array.from({ length: 10 }, (_, i) => {
      const cell = document.createElement('i');
      if (i < filled) cell.className = 'on';
      return cell;
    }));

    // 레벨
    const info = levelInfo(totalXP());
    $('lvNum').textContent = `LV.${info.level}`;
    $('lvTitle').textContent = titleFor(info.level);
    $('xpFill').style.width = `${(info.cur / info.need) * 100}%`;
    $('xpText').textContent = `${info.cur} / ${info.need} XP`;
    const streak = currentStreak();
    $('streakTag').textContent = streak ? `연속 ${streak}일` : '연속 0일';

    // 버튼
    document.querySelectorAll('[data-cup]').forEach(btn => {
      const amount = state.cups[Number(btn.dataset.cup)];
      btn.dataset.amount = amount;
      btn.querySelector('small').textContent = `+${number(amount)}ml`;
    });

    // 퀘스트
    $('quests').replaceChildren(...QUESTS.map(q => {
      const [a, b] = q.prog(s);
      const li = document.createElement('li');
      if (a >= b) li.className = 'done';
      const box = document.createElement('span'); box.className = 'box';
      const name = document.createElement('div'); name.className = 'q-name';
      const title = document.createElement('span'); title.textContent = q.name;
      const bar = document.createElement('div'); bar.className = 'q-bar';
      const fill = document.createElement('i'); fill.style.width = `${(a / b) * 100}%`; bar.append(fill);
      const prog = document.createElement('span'); prog.className = 'q-prog';
      prog.textContent = q.unit === 'ml' ? `${number(a)} / ${number(b)}ml` : `${a} / ${b}${q.unit}`;
      name.append(title, bar, prog);
      const xp = document.createElement('span'); xp.className = 'xp'; xp.textContent = `+${q.xp}XP`;
      li.append(box, name, xp);
      return li;
    }));

    // 이번 주
    const base = new Date();
    const weekday = new Intl.DateTimeFormat('ko-KR', { weekday: 'narrow' });
    let reached = 0, sum = 0;
    $('week').replaceChildren(...Array.from({ length: 7 }, (_, i) => {
      const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() - (6 - i));
      const total = dayTotal(dateKey(d));
      const done = total >= state.goal;
      sum += total; if (done) reached++;
      const li = document.createElement('li');
      if (i === 6) li.classList.add('today');
      if (done) li.classList.add('done');
      li.title = `${d.getMonth() + 1}월 ${d.getDate()}일 · ${number(total)}ml`;
      li.setAttribute('aria-label', li.title);
      const crown = document.createElement('span'); crown.className = 'crown';
      if (done) crown.append(iconCanvas('crown'));
      const blocks = document.createElement('div'); blocks.className = 'blocks';
      const on = total ? Math.max(1, Math.min(5, Math.floor((total / state.goal) * 5))) : 0;
      for (let k = 0; k < 5; k++) { const b = document.createElement('i'); if (k < on) b.className = 'on'; blocks.append(b); }
      const label = document.createElement('small'); label.textContent = i === 6 ? '오늘' : weekday.format(d);
      li.append(crown, blocks, label);
      return li;
    }));
    $('weekSummary').textContent = `7일 중 ${reached}일 달성 · 하루 평균 ${number(Math.round(sum / 7))}ml · 누적 ${number(Math.round(lifetime() / 100) / 10)}L`;

    // 업적
    const unlocked = unlockedBadges();
    $('badgeCount').textContent = `${unlocked.length}/${BADGES.length}`;
    $('badges').replaceChildren(...BADGES.map(b => {
      const got = unlocked.includes(b.id);
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = got ? 'got' : 'locked';
      if (justUnlocked.has(b.id)) btn.classList.add('new');
      btn.setAttribute('aria-label', `${b.name}: ${b.desc}${got ? ' (달성)' : ' (잠김)'}`);
      const label = document.createElement('small'); label.textContent = got ? b.name : '???';
      btn.append(iconCanvas(b.icon, !got), label);
      btn.addEventListener('click', () => toast(`${got ? '★' : '🔒'} ${b.name} — ${b.desc}`));
      li.append(btn);
      return li;
    }));
    justUnlocked.clear();

    // 오늘의 기록
    const entries = dayEntries(day);
    $('undo').disabled = !entries.length;
    $('empty').hidden = entries.length > 0;
    $('entries').replaceChildren(...[...entries].reverse().map(entry => {
      const li = document.createElement('li');
      const time = document.createElement('time');
      time.textContent = new Intl.DateTimeFormat('ko-KR', { hour: 'numeric', minute: '2-digit' }).format(new Date(entry.at));
      const amount = document.createElement('b'); amount.textContent = `+${number(entry.amount)}ml`;
      const remove = document.createElement('button');
      remove.type = 'button'; remove.className = 'delete'; remove.textContent = '×';
      remove.setAttribute('aria-label', `${number(entry.amount)}ml 기록 삭제`);
      remove.addEventListener('click', () => removeEntry(entry.id, '기록을 지웠어'));
      li.append(time, amount, remove);
      return li;
    }));

    $('soundToggle').classList.toggle('off', !state.sound);
    $('soundToggle').setAttribute('aria-label', state.sound ? '효과음 끄기' : '효과음 켜기');
  }
  const justUnlocked = new Set();

  // =====================================================================
  // 기록하기: 경험치·퀘스트·레벨·업적 변화를 비교해 연출한다
  // =====================================================================
  function snapshot() {
    const s = statsFor(dateKey());
    return { xp: totalXP(), quests: QUESTS.filter(q => questDone(q, s)).map(q => q.id) };
  }

  function add(amount, from) {
    if (!validAmount(amount, 10000)) { toast('1~10,000ml 사이로 입력해주세요'); return; }
    const before = snapshot();
    const beforeLevel = levelInfo(before.xp).level;
    const now = new Date();
    state.entries.push({ id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, day: dateKey(now), at: now.toISOString(), amount });

    const after = snapshot();
    const afterLevel = levelInfo(after.xp).level;
    const newBadges = unlockedBadges().filter(id => !state.seen.includes(id));
    newBadges.forEach(id => { state.seen.push(id); justUnlocked.add(id); });
    save();
    render();

    // 연출
    splash();
    sfx(SFX.add);
    if (navigator.vibrate) navigator.vibrate(15);
    const rect = (from || $('scene')).getBoundingClientRect();
    floatText(`+${number(amount)}ml`, 'ml', rect.left + rect.width / 2 - 30, rect.top);
    setTimeout(() => floatText(`+${after.xp - before.xp}XP`, 'xp', rect.left + rect.width / 2 - 10, rect.top + 16), 150);

    for (const q of QUESTS) {
      if (after.quests.includes(q.id) && !before.quests.includes(q.id)) {
        banner('QUEST CLEAR!', `${q.name}  +${q.xp}XP`, SFX.quest);
        if (q.id === 'goal') celebrate();
      }
    }
    if (afterLevel > beforeLevel) {
      banner('LEVEL UP!', `LV.${afterLevel} ${titleFor(afterLevel)}`, SFX.level);
      document.querySelector('.app').classList.remove('shake');
      void document.body.offsetWidth;
      document.querySelector('.app').classList.add('shake');
    }
    for (const id of newBadges) {
      const b = BADGES.find(x => x.id === id);
      banner('업적 달성!', `${b.name} — ${b.desc}`, SFX.badge);
    }

    const pct = Math.round((statsFor(dateKey()).total / state.goal) * 100);
    say(pct >= 100 && !before.quests.includes('goal') ? '해냈다! 오늘 목표 달성이야! 🎉' : CHEERS[Math.floor(Math.random() * CHEERS.length)]);
    if (!storageAvailable) toast('저장에 실패했어요');
  }

  function removeEntry(id, line) {
    state.entries = state.entries.filter(e => e.id !== id);
    save();
    render();
    sfx(SFX.undo);
    say(line);
  }

  document.querySelectorAll('[data-cup]').forEach(btn => btn.addEventListener('click', () => add(Number(btn.dataset.amount), btn)));
  $('customForm').addEventListener('submit', e => {
    e.preventDefault();
    add(Number($('customAmount').value), $('customForm'));
    $('customAmount').value = '';
  });
  $('undo').addEventListener('click', () => {
    const last = dayEntries(dateKey()).at(-1);
    if (last) removeEntry(last.id, '앗, 방금 기록은 취소했어.');
  });
  $('soundToggle').addEventListener('click', () => {
    state.sound = !state.sound;
    save(); render();
    if (state.sound) sfx(SFX.add);
    toast(state.sound ? '효과음을 켰어요' : '효과음을 껐어요');
  });

  // 버튼 아이콘
  document.querySelectorAll('[data-icon]').forEach(el => el.append(iconCanvas(el.dataset.icon)));

  // ---------- 설정 ----------
  $('settingsOpen').addEventListener('click', () => {
    $('goalInput').value = state.goal;
    $('cup0Input').value = state.cups[0];
    $('cup1Input').value = state.cups[1];
    $('soundInput').checked = state.sound;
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
    state.sound = $('soundInput').checked;
    save(); render();
    $('settings').close();
    say(moodLine(Math.round((dayTotal(dateKey()) / state.goal) * 100)));
    toast('설정을 저장했어요');
  });

  // ---------- 시계와 자정 ----------
  let lastDay = dateKey();
  setInterval(() => {
    renderClock();
    if (dateKey() !== lastDay) { lastDay = dateKey(); render(); say(moodLine(0)); }
  }, 10000);
  window.addEventListener('storage', e => {
    if (e.key === KEY && e.newValue) { try { Object.assign(state, JSON.parse(e.newValue)); render(); } catch (_) {} }
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });

  // 시작
  render();
  shownLevel = 0; // 처음 열 때 물이 차오르는 모습부터 보여준다
  say(moodLine(Math.round((dayTotal(dateKey()) / state.goal) * 100)));
  requestAnimationFrame(frame);

  // ---------- 홈 화면 설치 / 오프라인 ----------
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  let installPrompt;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; $('install').hidden = false; });
  $('install').addEventListener('click', async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
    $('install').hidden = true;
  });
  window.addEventListener('appinstalled', () => { $('install').hidden = true; toast('홈 화면에 설치했어요'); });
})();
