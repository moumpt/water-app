(() => {
  'use strict';

  const KEY = 'water-app-v1';
  const $ = id => document.getElementById(id);
  const pad = n => String(n).padStart(2, '0');
  const dateKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const number = n => new Intl.NumberFormat('ko-KR').format(n);
  const validAmount = (n, max) => Number.isInteger(n) && n >= 1 && n <= max;
  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // 받침 유무에 따라 조사 고르기 (방울이가 / 물방울이)
  const josa = (word, withBatchim, without) => {
    const code = word.charCodeAt(word.length - 1) - 0xac00;
    return word + (code >= 0 && code <= 11171 && code % 28 ? withBatchim : without);
  };

  // =====================================================================
  // 상태: 기록·신체정보만 저장하고, 경험치·레벨·업적은 매번 계산
  // =====================================================================
  let state = { profile: null, petName: '방울이', goal: 1500, cups: [250, 500], entries: [], sound: true, seen: null, pats: {} };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved && Array.isArray(saved.entries)) {
      state.entries = saved.entries;
      if (validAmount(saved.goal, 20000)) state.goal = saved.goal;
      if (Array.isArray(saved.cups) && saved.cups.length === 2 && saved.cups.every(c => validAmount(c, 1000))) state.cups = saved.cups;
      if (typeof saved.sound === 'boolean') state.sound = saved.sound;
      if (Array.isArray(saved.seen)) state.seen = saved.seen;
      if (saved.profile && ['m', 'f'].includes(saved.profile.sex)) state.profile = saved.profile;
      if (typeof saved.petName === 'string' && saved.petName.trim()) state.petName = saved.petName.trim().slice(0, 8);
      if (saved.pats && typeof saved.pats === 'object') state.pats = saved.pats;
    }
  } catch (_) { /* 깨진 저장값은 무시 */ }

  let storageAvailable = true;
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); storageAvailable = true; }
    catch (_) { storageAvailable = false; toast('저장할 수 없어요. 브라우저 저장 설정을 확인해주세요.'); }
  }

  let toastTimer;
  function toast(message, action) {
    const el = $('toast');
    const text = document.createElement('span');
    text.textContent = message;
    el.replaceChildren(text);
    if (action) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = action.label;
      btn.addEventListener('click', () => { el.classList.remove('show', 'has-action'); action.run(); });
      el.append(btn);
    }
    el.classList.toggle('has-action', !!action);
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show', 'has-action'), action ? 4500 : 2400);
  }

  // =====================================================================
  // 하루 권장량: 표준체중 기준, 체중 1kg당 30ml
  // =====================================================================
  function recommend({ sex, height, weight }) {
    const m = height / 100;
    const ideal = (sex === 'm' ? 22 : 21) * m * m;          // 표준체중 (남 22, 여 21 × 키²)
    const adjusted = weight > ideal * 1.2;                  // 표준체중의 120% 초과면 조정체중
    const basis = adjusted ? ideal + (weight - ideal) * 0.25 : weight;
    const goal = clamp(Math.round((basis * 30) / 50) * 50, 1000, 3500);
    const lines = [
      `표준체중 ${ideal.toFixed(1)}kg (${sex === 'm' ? '남성' : '여성'}, 키 ${height}cm)`,
      adjusted
        ? `몸무게가 표준체중의 120%를 넘어서\n조정체중 ${basis.toFixed(1)}kg을 기준으로 했어요`
        : `몸무게 ${weight}kg을 기준으로 했어요`,
      `${basis.toFixed(1)}kg × 30ml = 약 ${number(goal)}ml`,
    ];
    return { goal, text: lines.join('\n') };
  }
  function readProfile(sexName, hId, wId) {
    const sex = document.querySelector(`input[name="${sexName}"]:checked`)?.value;
    const height = Number($(hId).value), weight = Number($(wId).value);
    if (!sex) return { error: '성별을 골라주세요' };
    if (!(height >= 120 && height <= 220)) return { error: '키는 120~220cm 사이로 입력해주세요' };
    if (!(weight >= 30 && weight <= 200)) return { error: '몸무게는 30~200kg 사이로 입력해주세요' };
    return { profile: { sex, height: Math.round(height * 10) / 10, weight: Math.round(weight * 10) / 10 } };
  }

  // =====================================================================
  // 기록 계산
  // =====================================================================
  const dayEntries = day => state.entries.filter(e => e.day === day);
  const dayTotal = day => dayEntries(day).reduce((s, e) => s + e.amount, 0);
  const allDays = () => [...new Set(state.entries.map(e => e.day))];
  const lifetime = () => state.entries.reduce((s, e) => s + e.amount, 0);

  // 생활 속 시간대 퀘스트
  const SLOTS = [
    { id: 'morning', name: '아침 한 잔', from: 5, to: 11, xp: 20 },
    { id: 'lunch', name: '점심 한 잔', from: 11, to: 15, xp: 20 },
    { id: 'afternoon', name: '오후 한 잔', from: 15, to: 19, xp: 20 },
    { id: 'evening', name: '저녁 한 잔', from: 19, to: 24, xp: 20 },
  ];
  const GOAL_XP = 60;
  function statsFor(day) {
    const es = dayEntries(day);
    const hours = es.map(e => new Date(e.at).getHours());
    const slots = Object.fromEntries(SLOTS.map(s => [s.id, hours.some(h => h >= s.from && h < s.to)]));
    const total = es.reduce((s, e) => s + e.amount, 0);
    return { total, count: es.length, slots, goal: total >= state.goal, perfect: total >= state.goal && SLOTS.every(s => slots[s.id]) };
  }
  const patsOn = day => Math.min(state.pats[day] || 0, 5);

  // 경험치: 권장량까지만 10ml = 1XP (넘치게 마셔도 더 주지 않음) + 퀘스트 + 쓰다듬기
  function dayXP(day) {
    const s = statsFor(day);
    let xp = Math.floor(Math.min(s.total, state.goal) / 10);
    for (const slot of SLOTS) if (s.slots[slot.id]) xp += slot.xp;
    if (s.goal) xp += GOAL_XP;
    return xp + patsOn(day) * 2;
  }
  function totalXP() {
    const days = new Set([...allDays(), ...Object.keys(state.pats)]);
    let xp = 0;
    for (const d of days) xp += dayXP(d);
    return xp;
  }
  function levelInfo(xp) {
    let level = 1, need = 100;
    while (xp >= need) { xp -= need; level++; need = 100 + (level - 1) * 50; }
    return { level, cur: xp, need };
  }
  const STAGES = ['아기 물방울', '꼬마 물방울', '새싹 물방울', '물방울 왕'];
  const STAGE_AT = [1, 3, 6, 10];
  const stageFor = level => (level >= 10 ? 3 : level >= 6 ? 2 : level >= 3 ? 1 : 0);

  function currentStreak() {
    const base = new Date();
    let offset = dayTotal(dateKey(base)) >= state.goal ? 0 : 1, count = 0;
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

  // 지금 시각에 마셨으면 좋은 양 (7시~22시에 나눠 마신다고 가정)
  function paceNow() {
    const now = new Date();
    const h = now.getHours() + now.getMinutes() / 60;
    return Math.round((state.goal * clamp((h - 7) / 15, 0, 1)) / 10) * 10;
  }

  // =====================================================================
  // 업적 (31개, 등급 1~4)
  // =====================================================================
  function metrics() {
    let goalDays = 0, perfect = 0, morning = 0;
    for (const d of allDays()) {
      const s = statsFor(d);
      if (s.goal) goalDays++;
      if (s.perfect) perfect++;
      if (s.slots.morning) morning++;
    }
    const level = levelInfo(totalXP()).level;
    return {
      records: state.entries.length, goalDays, perfect, morning,
      streak: longestStreak(), liters: lifetime() / 1000, level, stage: stageFor(level),
      pats: Object.values(state.pats).reduce((a, b) => a + b, 0),
    };
  }
  const BADGES = [];
  const badge = (id, name, icon, tier, key, target, desc) => BADGES.push({ id, name, icon, tier, key, target, desc });
  [[1, '첫 모금', 1], [10, '물 마시는 습관', 1], [50, '꾸준한 손', 2], [150, '물잔 장인', 3], [500, '전설의 물잔', 4]]
    .forEach(([t, n, tier]) => badge(`rec${t}`, n, 'drop', tier, 'records', t, `물을 ${t}번 기록하기`));
  [[1, '첫 권장량', 1], [5, '달성 새내기', 1], [15, '달성 단골', 2], [30, '한 달의 기적', 3], [100, '수분 마스터', 4]]
    .forEach(([t, n, tier]) => badge(`goal${t}`, n, 'star', tier, 'goalDays', t, `권장량을 채운 날 ${t}일`));
  [[3, '불씨', 1], [7, '일주일 불꽃', 2], [14, '2주 불꽃', 2], [30, '한 달 불꽃', 3], [100, '영원한 불꽃', 4]]
    .forEach(([t, n, tier]) => badge(`str${t}`, n, 'flame', tier, 'streak', t, `${t}일 연속 권장량 달성`));
  [[10, '10리터', 1], [30, '30리터', 2], [100, '100리터', 3], [300, '300리터', 4]]
    .forEach(([t, n, tier]) => badge(`lit${t}`, n, 'bottle', tier, 'liters', t, `누적 ${t}L 마시기`));
  [[1, '완벽한 하루', 2], [7, '완벽한 일주일', 3], [30, '완벽주의자', 4]]
    .forEach(([t, n, tier]) => badge(`per${t}`, n, 'crown', tier, 'perfect', t, `아침·점심·오후·저녁 퀘스트와 권장량을 모두 끝낸 날 ${t}일`));
  badge('morning10', '아침형 방울', 'sun', 2, 'morning', 10, '아침 한 잔 퀘스트 10일');
  [[5, '레벨 5', 1], [10, '레벨 10', 2], [20, '레벨 20', 3]]
    .forEach(([t, n, tier]) => badge(`lv${t}`, n, 'trophy', tier, 'level', t, `레벨 ${t} 달성`));
  [[1, '첫 진화', 1], [2, '새싹 진화', 2], [3, '물방울 왕', 4]]
    .forEach(([t, n, tier]) => badge(`evo${t}`, n, t === 3 ? 'crown' : 'leaf', tier, 'stage', t, `${STAGES[t]}(으)로 진화하기 (레벨 ${STAGE_AT[t]})`));
  [[10, '단짝', 1], [100, '영혼의 단짝', 3]]
    .forEach(([t, n, tier]) => badge(`pat${t}`, n, 'heart', tier, 'pats', t, `펫을 ${t}번 쓰다듬기`));

  const badgeProgress = (b, m) => Math.min(m[b.key], b.target);
  const unlockedBadges = m => BADGES.filter(b => m[b.key] >= b.target).map(b => b.id);
  if (!state.seen) { state.seen = unlockedBadges(metrics()); save(); }

  // =====================================================================
  // 픽셀 그림
  // =====================================================================
  const PAL = {
    X: '#1b2a4a', B: '#4fc3f7', L: '#b3ecff', S: '#2a9fd6', W: '#ffffff', E: '#1b2033',
    Y: '#ffd23f', O: '#f28c28', R: '#e8453c', G: '#9aa5b1', P: '#ff8fab', N: '#6be36b', M: '#2f8f3f',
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
    heart: ['..........', '.RR...RR..', 'RPPR.RPPR.', 'RPWPRPPPR.', 'RPPPPPPPR.', '.RPPPPPR..', '..RPPPR...', '...RPR....', '....R.....', '..........'],
    leaf: ['..........', '.....MMMM.', '...MMNNNM.', '..MNNNNNM.', '.MNNNMNNM.', '.MNNMNNM..', '.MNMNNM...', '..MMMM....', '.M........', 'M.........'],
  };
  const EGG = [
    '....XXXX....', '...XWWWWX...', '..XWWWWWWX..', '..XWLLWWWX..', '.XWWLLWWWWX.', '.XWWWWWWLWX.',
    '.XWWWWWLLWX.', '.XLLWWWWWWX.', '.XLLWWWWWWX.', '.XWWWWWLLWX.', '..XWWWWWWX..', '...XXXXXX...',
  ];
  const PETS = {
    baby: {
      map: ['.....XX.....', '....XLLX....', '...XLBBBX...', '..XLBBBBBX..', '.XLBBBBBBBX.', 'XBBBBBBBBBBX',
        'XBBBBBBBBBBX', 'XBBBBBBBBBSX', '.XBBBBBBBSX.', '..XXSSSSXX..', '....XXXX....'],
      faces: {
        thirsty: [[3, 7, 'E'], [4, 7, 'E'], [7, 7, 'E'], [8, 7, 'E'], [5, 8, 'E'], [10, 3, 'L'], [10, 4, 'L']],
        normal: [[3, 6, 'E'], [3, 7, 'E'], [8, 6, 'E'], [8, 7, 'E'], [5, 8, 'E'], [6, 8, 'E']],
        happy: [[2, 7, 'E'], [3, 6, 'E'], [4, 7, 'E'], [7, 7, 'E'], [8, 6, 'E'], [9, 7, 'E'], [5, 8, 'R'], [6, 8, 'R'], [2, 8, 'P'], [9, 8, 'P']],
      },
    },
    adult: {
      map: ['.......XX.......', '......XLLX......', '.....XLLBBX.....', '....XLLBBBBX....', '...XLBBBBBBBX...', '..XLBBBBBBBBBX..',
        '.XLBBBBBBBBBBBX.', '.XBBBBBBBBBBBBX.', 'XBBBBBBBBBBBBBBX', 'XBBBBBBBBBBBBBBX', 'XBBBBBBBBBBBBBSX', 'XBBBBBBBBBBBBBSX',
        '.XBBBBBBBBBBBSX.', '.XSBBBBBBBBBSSX.', '..XXSSSSSSSSXX..', '....XXXXXXXX....'],
      faces: {
        thirsty: [[4, 9, 'E'], [5, 9, 'E'], [10, 9, 'E'], [11, 9, 'E'], [7, 12, 'E'], [8, 12, 'E'], [13, 5, 'L'], [13, 6, 'L'], [12, 6, 'L']],
        normal: [[4, 8, 'W'], [5, 8, 'E'], [4, 9, 'E'], [5, 9, 'E'], [10, 8, 'W'], [11, 8, 'E'], [10, 9, 'E'], [11, 9, 'E'], [6, 11, 'E'], [9, 11, 'E'], [7, 12, 'E'], [8, 12, 'E']],
        happy: [[4, 9, 'E'], [5, 8, 'E'], [6, 9, 'E'], [9, 9, 'E'], [10, 8, 'E'], [11, 9, 'E'], [6, 11, 'E'], [7, 11, 'E'], [8, 11, 'E'], [9, 11, 'E'], [7, 12, 'R'], [8, 12, 'R'], [3, 10, 'P'], [12, 10, 'P']],
      },
    },
  };
  // 진화 장식: 새싹(잎), 왕(왕관)
  const SPROUT = [[8, -1, 'M'], [8, -2, 'M'], [9, -3, 'N'], [10, -3, 'N'], [11, -3, 'M'], [10, -4, 'N'], [11, -4, 'N'], [6, -3, 'N'], [7, -3, 'N'], [5, -4, 'N'], [6, -4, 'N'], [5, -3, 'M']];
  const CROWN = [[5, -1, 'Y'], [6, -1, 'Y'], [7, -1, 'Y'], [8, -1, 'Y'], [9, -1, 'Y'], [10, -1, 'Y'], [5, -2, 'O'], [6, -2, 'Y'], [7, -2, 'R'], [8, -2, 'R'], [9, -2, 'Y'], [10, -2, 'O'],
    [5, -3, 'Y'], [7, -3, 'Y'], [8, -3, 'Y'], [10, -3, 'Y'], [7, -4, 'W']];

  function toGray(hex) {
    const n = parseInt(hex.slice(1), 16);
    const v = Math.round(((n >> 16) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11) * 0.45 + 45);
    return `rgb(${v},${v},${v + 14})`;
  }
  function drawSprite(ctx, map, x, y, gray = false) {
    for (let r = 0; r < map.length; r++) for (let c = 0; c < map[r].length; c++) {
      const ch = map[r][c];
      if (ch === '.') continue;
      ctx.fillStyle = gray ? toGray(PAL[ch]) : PAL[ch];
      ctx.fillRect(x + c, y + r, 1, 1);
    }
  }
  const dots = (ctx, list, x, y) => { for (const [dx, dy, ch] of list) { ctx.fillStyle = PAL[ch]; ctx.fillRect(x + dx, y + dy, 1, 1); } };
  function iconCanvas(name, gray = false) {
    const map = SPRITES[name];
    const c = document.createElement('canvas');
    c.width = map[0].length; c.height = map.length; c.className = 'px-sprite';
    drawSprite(c.getContext('2d'), map, 0, 0, gray);
    return c;
  }
  // 펫 그리기. 크기를 돌려줘서 쓰다듬기 판정에 쓴다
  function drawPet(ctx, cx, bottomY, stage, mood) {
    const pet = stage === 0 ? PETS.baby : PETS.adult;
    const w = pet.map[0].length, h = pet.map.length;
    const x = Math.round(cx - w / 2), y = Math.round(bottomY - h);
    drawSprite(ctx, pet.map, x, y);
    dots(ctx, pet.faces[mood], x, y);
    if (stage === 2) dots(ctx, SPROUT, x, y);
    if (stage === 3) dots(ctx, CROWN, x, y);
    return { x, y: y - 4, w, h: h + 4 };
  }

  // =====================================================================
  // 무대
  // =====================================================================
  const scene = $('scene');
  const sx = scene.getContext('2d');
  const W = 160, H = 112;
  const JAR = { x0: 46, x1: 114, y0: 24, y1: 100 };
  const INNER_TOP = JAR.y0 + 4, INNER_BOTTOM = JAR.y1 - 3;
  let shownLevel = 0, targetLevel = 0, mood = 'normal', petStage = 0, petBox = null, petJump = 0;
  let bubbles = [], drops = [], confetti = [], hearts = [];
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
    for (let i = 0; i < 13; i++) { sx.fillStyle = mix(top, bottom, i / 12); sx.fillRect(0, i * 8, W, 8); }
    if (night) for (const s of stars) {
      if ((Math.floor(t * 2) + s.p) % 5 === 0) continue;
      sx.fillStyle = '#ffffff'; sx.fillRect(s.x, s.y, 1, 1);
    }
    const isSun = h >= 6 && h < 19;
    const f = isSun ? (h - 6) / 13 : ((h + 24 - 19) % 24) / 11;
    const bx = 12 + f * 136, by = 52 - Math.sin(f * Math.PI) * 38;
    if (isSun) { pixelCircle(bx, by, 6, '#ffd23f'); pixelCircle(bx, by, 3, '#fff3b0'); }
    else { pixelCircle(bx, by, 5, '#f4f1de'); pixelCircle(bx + 3, by - 2, 4, mix(top, bottom, by / 104)); }

    sx.fillStyle = '#a0673a'; sx.fillRect(0, 100, W, 3);
    sx.fillStyle = '#7a4b2a'; sx.fillRect(0, 103, W, 9);
    sx.fillStyle = '#5a361d'; for (let x = 6; x < W; x += 22) sx.fillRect(x, 106, 10, 1);

    sx.fillStyle = '#ffffff22'; sx.fillRect(JAR.x0 + 2, JAR.y0, JAR.x1 - JAR.x0 - 4, JAR.y1 - JAR.y0 - 2);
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
    sx.fillStyle = '#b3ecff';
    for (const b of bubbles) sx.fillRect(Math.round(b.x), Math.round(b.y), b.s, b.s);

    // 권장량 선(노랑)과 지금 페이스 선(주황)
    sx.fillStyle = '#ffd23f';
    for (let x = JAR.x0 + 3; x < JAR.x1 - 3; x += 4) sx.fillRect(x, INNER_TOP, 2, 1);
    const pace = paceNow() / state.goal;
    if (pace > 0 && pace < 1) {
      const py = INNER_BOTTOM - Math.round(height * pace);
      sx.fillStyle = '#f28c28'; sx.fillRect(JAR.x1 - 9, py, 6, 1); sx.fillRect(JAR.x1 - 4, py - 1, 1, 3);
    }

    // 펫
    const bob = reduceMotion ? 0 : Math.round(Math.sin(t * 2.4));
    const jump = petJump > 0 ? -Math.round(Math.sin((petJump / 10) * Math.PI) * 6) : 0;
    // 물 위에 뜨되, 가득 차도 병 입구에 가리지 않게 아래로 잡아 둔다
    const bottomY = lvl > 0.04 ? clamp(surf + 4, JAR.y0 + 36, INNER_BOTTOM + 1) : INNER_BOTTOM + 1;
    petBox = drawPet(sx, 80, bottomY + bob + jump, petStage, mood);

    // 물병 테두리
    sx.fillStyle = '#d8f3ff';
    sx.fillRect(JAR.x0, JAR.y0, 2, JAR.y1 - JAR.y0); sx.fillRect(JAR.x1 - 2, JAR.y0, 2, JAR.y1 - JAR.y0);
    sx.fillRect(JAR.x0, JAR.y1 - 2, JAR.x1 - JAR.x0, 2);
    sx.fillStyle = PAL.X;
    sx.fillRect(JAR.x0 - 1, JAR.y0, 1, JAR.y1 - JAR.y0); sx.fillRect(JAR.x1, JAR.y0, 1, JAR.y1 - JAR.y0);
    sx.fillStyle = '#9fd8ef'; sx.fillRect(JAR.x0 - 3, JAR.y0 - 4, JAR.x1 - JAR.x0 + 6, 4);
    sx.fillStyle = PAL.X; sx.fillRect(JAR.x0 - 4, JAR.y0 - 5, JAR.x1 - JAR.x0 + 8, 1); sx.fillRect(JAR.x0 - 3, JAR.y0, JAR.x1 - JAR.x0 + 6, 1);
    sx.fillStyle = '#ffffff66'; sx.fillRect(JAR.x0 + 5, JAR.y0 + 8, 2, 34); sx.fillRect(JAR.x0 + 5, JAR.y0 + 46, 2, 6);

    if (lvl >= 1) {
      [[30, 40], [130, 34], [36, 78], [128, 70], [80, 12]].forEach(([x, y], i) => {
        if ((Math.floor(t * 3) + i) % 3 === 0) return;
        sx.fillStyle = '#ffd23f'; sx.fillRect(x - 2, y, 5, 1); sx.fillRect(x, y - 2, 1, 5);
        sx.fillStyle = '#ffffff'; sx.fillRect(x, y, 1, 1);
      });
    }
    for (const d of drops) { sx.fillStyle = d.c; sx.fillRect(Math.round(d.x), Math.round(d.y), d.s, d.s); }
    for (const hh of hearts) drawSprite(sx, SPRITES.heart, Math.round(hh.x), Math.round(hh.y));
    for (const c of confetti) { sx.fillStyle = c.c; sx.fillRect(Math.round(c.x), Math.round(c.y), 2, 2); }
  }

  function stepScene() {
    const diff = targetLevel - shownLevel;
    shownLevel = Math.abs(diff) < 0.002 ? targetLevel : shownLevel + diff * 0.14;
    const height = INNER_BOTTOM - INNER_TOP;
    const surf = INNER_BOTTOM - height * Math.min(shownLevel, 1);
    if (shownLevel > 0.08 && Math.random() < 0.25) bubbles.push({ x: rand(JAR.x0 + 4, JAR.x1 - 6), y: INNER_BOTTOM - 1, v: rand(0.3, 0.8), s: Math.random() < 0.3 ? 2 : 1 });
    bubbles = bubbles.filter(b => (b.y -= b.v) > surf + 2);
    // 목마를 때는 땀방울
    if (mood === 'thirsty' && petBox && Math.random() < 0.06) drops.push({ x: petBox.x + petBox.w, y: petBox.y + 6, vx: 0.4, vy: -0.6, life: 14, s: 1, c: '#b3ecff' });
    drops = drops.filter(d => { d.x += d.vx; d.y += d.vy; d.vy += 0.28; return --d.life > 0; });
    hearts = hearts.filter(hh => { hh.y -= 0.7; hh.x += Math.sin(hh.y * 0.3) * 0.3; return --hh.life > 0; });
    confetti = confetti.filter(c => { c.x += c.vx + Math.sin(c.y * 0.2) * 0.4; c.y += c.vy; return c.y < H; });
    if (petJump > 0) petJump--;
  }
  function splash() {
    const surf = INNER_BOTTOM - (INNER_BOTTOM - INNER_TOP) * Math.min(targetLevel, 1);
    for (let i = 0; i < 16; i++) drops.push({ x: rand(66, 94), y: surf, vx: rand(-1.6, 1.6), vy: rand(-3.4, -1.4), life: 22, s: Math.random() < 0.4 ? 2 : 1, c: Math.random() < 0.5 ? '#b3ecff' : '#ffffff' });
  }
  function celebrate() {
    const colors = ['#ffd23f', '#ff8fab', '#6be36b', '#4fc3f7', '#f28c28'];
    for (let i = 0; i < 60; i++) confetti.push({ x: rand(0, W), y: rand(-40, 0), vx: rand(-0.3, 0.3), vy: rand(0.6, 1.4), c: colors[i % colors.length] });
  }
  let lastFrame = 0;
  function frame(ts) {
    if (ts - lastFrame >= 1000 / 15) { lastFrame = ts; stepScene(); drawScene(ts / 1000); }
    requestAnimationFrame(frame);
  }

  // =====================================================================
  // 말풍선 · 효과음 · 배너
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
  function moodLine() {
    const total = dayTotal(dateKey());
    const expected = paceNow();
    const h = new Date().getHours();
    if (total >= state.goal * 1.5) return '배가 출렁출렁... 오늘은 정말 그만 마셔도 돼!';
    if (total >= state.goal) return '오늘 권장량 완료! 배불러~ 이제 푹 쉬어도 돼.';
    if (h < 5) return '늦은 밤이네. 내일 아침에 일어나면 한 잔 부탁해!';
    if (h < 8) return total ? '아침부터 최고야! 오늘도 같이 힘내자.' : '좋은 아침! 일어나서 한 잔 마시면 상쾌해질 거야.';
    if (total === 0) return '오늘 아직 한 모금도 못 마셨어... 목말라 ㅠㅠ';
    if (total >= expected) return '페이스 완벽해! 지금처럼만 가자.';
    if (total >= expected * 0.7) return `조금만 더! 지금쯤 ${number(expected)}ml면 딱 좋아.`;
    return `목말라... 지금쯤 ${number(expected)}ml는 마셨어야 해!`;
  }
  const CHEERS = ['꿀꺽꿀꺽! 시원하다~', '좋아, 물이 차오른다!', '고마워! 힘이 솟아!', '촉촉 게이지 상승!', '이 맛이야~!'];
  const PAT_LINES = ['헤헤, 간지러워~', '기분 좋아! 더 쓰다듬어 줘', '너랑 있으면 행복해', '♥ 친밀도가 올랐어!', '오늘도 같이 있어 줘서 고마워'];

  let audio;
  function sfx(notes) {
    if (!state.sound || !notes) return;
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
    } catch (_) {}
  }
  const SFX = {
    add: [[660, 0.06], [990, 0.09]], undo: [[440, 0.07], [300, 0.1]], pat: [[1047, 0.05], [1319, 0.08]],
    quest: [[523, 0.08], [659, 0.08], [784, 0.08], [1047, 0.16]],
    level: [[392, 0.1], [523, 0.1], [659, 0.1], [784, 0.1], [1047, 0.3]],
    evolve: [[262, 0.1], [330, 0.1], [392, 0.1], [523, 0.1], [659, 0.1], [784, 0.1], [1047, 0.4]],
    badge: [[880, 0.08], [1175, 0.08], [1568, 0.2]],
  };
  function floatText(text, cls, x, y) {
    const el = document.createElement('div');
    el.className = `float ${cls}`; el.textContent = text;
    el.style.left = `${x}px`; el.style.top = `${y}px`;
    $('fx').append(el);
    setTimeout(() => el.remove(), 1200);
  }
  const bannerQueue = [];
  let bannerBusy = false;
  function banner(title, sub, sound) { bannerQueue.push({ title, sub, sound }); if (!bannerBusy) nextBanner(); }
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
  // 화면
  // =====================================================================
  const justUnlocked = new Set();
  function renderClock() {
    const now = new Date();
    $('clock').textContent = new Intl.DateTimeFormat('ko-KR', { hour: 'numeric', minute: '2-digit' }).format(now);
    $('today').textContent = new Intl.DateTimeFormat('ko-KR', { month: 'numeric', day: 'numeric', weekday: 'short' }).format(now);
  }
  function updateMood() {
    const total = dayTotal(dateKey());
    const expected = paceNow();
    mood = total >= state.goal ? 'happy'
      : total >= expected * 0.7 || expected < state.goal * 0.1 ? 'normal' : 'thirsty';
    const diff = total - expected;
    $('pace').replaceChildren();
    if (total >= state.goal) { $('pace').textContent = '오늘 권장량을 다 채웠어요'; return; }
    const label = document.createTextNode(`지금 권장 페이스 ${number(expected)}ml · `);
    const status = document.createElement('b');
    if (diff >= 0) { status.className = 'ok'; status.textContent = '순조로워요'; }
    else status.textContent = `${number(-diff)}ml 부족`;
    $('pace').append(label, status);
  }

  function render() {
    const day = dateKey();
    const s = statsFor(day);
    const pct = Math.round((s.total / state.goal) * 100);
    const m = metrics();
    const info = levelInfo(totalXP());

    renderClock();
    petStage = stageFor(info.level);
    targetLevel = Math.min(s.total / state.goal, 1.04);
    updateMood();
    rollTo($('total'), s.total);
    rollTo($('percent'), pct);
    $('goal').textContent = `${number(state.goal)}ml`;

    const filled = Math.min(10, Math.floor(pct / 10));
    $('hpCells').classList.toggle('full', pct >= 100);
    $('hpCells').replaceChildren(...Array.from({ length: 10 }, (_, i) => { const c = document.createElement('i'); if (i < filled) c.className = 'on'; return c; }));

    $('lvNum').textContent = `LV.${info.level}`;
    $('petName').textContent = state.petName;
    $('stageName').textContent = STAGES[petStage];
    $('xpFill').style.width = `${(info.cur / info.need) * 100}%`;
    $('xpText').textContent = `${info.cur} / ${info.need} XP`;
    $('streakTag').textContent = `연속 ${currentStreak()}일`;

    document.querySelectorAll('[data-cup]').forEach(btn => {
      const amount = state.cups[Number(btn.dataset.cup)];
      btn.dataset.amount = amount;
      btn.querySelector('small').textContent = `+${number(amount)}ml`;
      btn.classList.toggle('full', s.goal);
    });
    $('undoBtn').disabled = !s.count;

    // 시간대 퀘스트
    const hourNow = new Date().getHours();
    const questItems = SLOTS.map(slot => {
      const done = s.slots[slot.id];
      const state_ = done ? 'done' : hourNow >= slot.from && hourNow < slot.to ? 'now' : hourNow >= slot.to ? 'missed' : '';
      return { name: slot.name, time: `${slot.from}~${slot.to}시`, xp: slot.xp, cls: state_, prog: done ? 1 : 0, progText: done ? '완료' : '시간 안에 한 번 기록' };
    });
    questItems.push({ name: '하루 권장량 채우기', time: '', xp: GOAL_XP, cls: s.goal ? 'done' : '', prog: Math.min(s.total / state.goal, 1), progText: `${number(Math.min(s.total, state.goal))} / ${number(state.goal)}ml` });
    $('quests').replaceChildren(...questItems.map(q => {
      const li = document.createElement('li');
      if (q.cls) li.className = q.cls;
      const box = document.createElement('span'); box.className = 'box';
      const name = document.createElement('div'); name.className = 'q-name';
      const title = document.createElement('span'); title.textContent = q.name;
      if (q.time) { const t = document.createElement('small'); t.className = 'q-time'; t.textContent = q.time; title.append(t); }
      const bar = document.createElement('div'); bar.className = 'q-bar';
      const fill = document.createElement('i'); fill.style.width = `${q.prog * 100}%`; bar.append(fill);
      const prog = document.createElement('span'); prog.className = 'q-prog'; prog.textContent = q.progText;
      name.append(title, bar, prog);
      const xp = document.createElement('span'); xp.className = 'xp'; xp.textContent = `+${q.xp}XP`;
      li.append(box, name, xp);
      return li;
    }));

    // 업적
    const unlocked = unlockedBadges(m);
    $('badgeCount').textContent = `${unlocked.length}/${BADGES.length}`;
    const locked = BADGES.filter(b => !unlocked.includes(b.id));
    const next = locked.sort((a, b) => badgeProgress(b, m) / b.target - badgeProgress(a, m) / a.target)[0];
    if (next) {
      const p = badgeProgress(next, m);
      const wrap = document.createElement('div');
      const title = document.createElement('span'); title.textContent = `다음 업적 · ${next.name}`;
      const desc = document.createElement('small'); desc.textContent = next.desc;
      const bar = document.createElement('div'); bar.className = 'q-bar';
      const fill = document.createElement('i'); fill.style.width = `${(p / next.target) * 100}%`; bar.append(fill);
      wrap.append(title, desc, bar);
      const count = document.createElement('em'); count.textContent = `${number(Math.floor(p * 10) / 10)}/${number(next.target)}`;
      $('nextBadge').replaceChildren(iconCanvas(next.icon), wrap, count);
      $('nextBadge').hidden = false;
    } else $('nextBadge').hidden = true;
    $('badges').replaceChildren(...BADGES.map(b => {
      const got = unlocked.includes(b.id);
      const p = badgeProgress(b, m);
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = got ? `got t${b.tier}` : 'locked';
      if (justUnlocked.has(b.id)) btn.classList.add('new');
      btn.setAttribute('aria-label', `${b.name}: ${b.desc}${got ? ' (달성)' : ` (${Math.floor(p * 10) / 10}/${b.target})`}`);
      const label = document.createElement('small'); label.textContent = got ? b.name : '???';
      btn.append(iconCanvas(b.icon, !got), label);
      if (!got) {
        const bar = document.createElement('span'); bar.className = 'mini-bar';
        const fill = document.createElement('i'); fill.style.width = `${(p / b.target) * 100}%`; bar.append(fill);
        btn.append(bar);
      }
      btn.addEventListener('click', () => toast(got ? `★ ${b.name} — ${b.desc}` : `🔒 ${b.desc} (${number(Math.floor(p * 10) / 10)}/${number(b.target)})`));
      li.append(btn);
      return li;
    }));
    justUnlocked.clear();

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

    // 오늘의 기록
    const entries = dayEntries(day);
    $('empty').hidden = entries.length > 0;
    $('entries').replaceChildren(...[...entries].reverse().map(entry => {
      const li = document.createElement('li');
      const time = document.createElement('time');
      time.textContent = new Intl.DateTimeFormat('ko-KR', { hour: 'numeric', minute: '2-digit' }).format(new Date(entry.at));
      const amount = document.createElement('b'); amount.textContent = `+${number(entry.amount)}ml`;
      const remove = document.createElement('button');
      remove.type = 'button'; remove.className = 'delete'; remove.textContent = '×';
      remove.setAttribute('aria-label', `${number(entry.amount)}ml 기록 삭제`);
      remove.addEventListener('click', () => removeEntry(entry.id, '그 기록은 지웠어!'));
      li.append(time, amount, remove);
      return li;
    }));

    $('soundToggle').classList.toggle('off', !state.sound);
    $('soundToggle').setAttribute('aria-label', state.sound ? '효과음 끄기' : '효과음 켜기');
  }

  // =====================================================================
  // 기록 · 되돌리기 · 쓰다듬기
  // =====================================================================
  function snapshot() {
    const s = statsFor(dateKey());
    const level = levelInfo(totalXP()).level;
    return { xp: totalXP(), level, stage: stageFor(level), slots: { ...s.slots }, goal: s.goal };
  }
  function announce(before, after) {
    for (const slot of SLOTS) if (after.slots[slot.id] && !before.slots[slot.id]) banner('QUEST CLEAR!', `${slot.name}  +${slot.xp}XP`, SFX.quest);
    if (after.goal && !before.goal) { banner('QUEST CLEAR!', `하루 권장량 채우기  +${GOAL_XP}XP`, SFX.quest); celebrate(); }
    if (after.level > before.level) {
      banner('LEVEL UP!', `LV.${after.level}`, SFX.level);
      document.querySelector('.app').classList.remove('shake');
      void document.body.offsetWidth;
      document.querySelector('.app').classList.add('shake');
    }
    if (after.stage > before.stage) banner('진화!', `${josa(state.petName, '이가', '가')} ${STAGES[after.stage]}(으)로 자랐어요`, SFX.evolve);
    const newBadges = unlockedBadges(metrics()).filter(id => !state.seen.includes(id));
    newBadges.forEach(id => { state.seen.push(id); justUnlocked.add(id); });
    const got = newBadges.map(id => BADGES.find(x => x.id === id));
    if (got.length > 2) banner(`업적 ${got.length}개 달성!`, got.map(b => b.name).join(' · '), SFX.badge);
    else got.forEach(b => banner('업적 달성!', `${b.name} — ${b.desc}`, SFX.badge));
    if (newBadges.length) { save(); render(); }
  }

  // 권장량을 넘기면 한 번 더 확인
  function confirmDrink(total, amount) {
    return new Promise(resolve => {
      const over = total + amount;
      const name = state.petName;
      $('confirmTitle').textContent = total >= state.goal ? `${josa(name, '이는', '는')} 배가 불러요` : '권장량을 많이 넘어요';
      $('confirmText').textContent = total >= state.goal
        ? `오늘 권장량 ${number(state.goal)}ml를 이미 채웠어요. 더 마신 양은 기록되지만 경험치는 오르지 않아요.`
        : `이번 기록으로 하루 ${number(over)}ml가 돼요. 한 번에 너무 많이 마시지 않는 게 좋아요.`;
      const dlg = $('confirm');
      const done = ok => { dlg.close(); $('confirmYes').onclick = $('confirmNo').onclick = null; resolve(ok); };
      $('confirmYes').onclick = () => done(true);
      $('confirmNo').onclick = () => done(false);
      dlg.oncancel = e => { e.preventDefault(); done(false); };
      dlg.showModal();
    });
  }

  async function add(amount, from) {
    if (!validAmount(amount, 3000)) { toast('한 번에 1~3,000ml 사이로 입력해주세요'); return; }
    const total = dayTotal(dateKey());
    if (total >= state.goal || total + amount > state.goal * 1.5) {
      if (!(await confirmDrink(total, amount))) { say(total >= state.goal ? '응, 오늘은 충분해! 내일 또 마시자.' : '좋아, 조금씩 나눠 마시자!'); return; }
    }
    const before = snapshot();
    const now = new Date();
    const entry = { id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, day: dateKey(now), at: now.toISOString(), amount };
    state.entries.push(entry);
    save();
    render();
    const after = snapshot();

    splash();
    petJump = 10;
    sfx(SFX.add);
    if (navigator.vibrate) navigator.vibrate(15);
    const rect = (from || $('scene')).getBoundingClientRect();
    floatText(`+${number(amount)}ml`, 'ml', rect.left + rect.width / 2 - 30, rect.top);
    setTimeout(() => floatText(`+${after.xp - before.xp}XP`, 'xp', rect.left + rect.width / 2 - 10, rect.top + 16), 150);
    announce(before, after);
    say(after.goal && !before.goal ? '해냈다! 오늘 권장량 완료! 🎉' : before.goal ? '배불러~ 그래도 고마워!' : CHEERS[Math.floor(Math.random() * CHEERS.length)]);
    toast(`${number(amount)}ml 기록했어요`, { label: '되돌리기', run: () => removeEntry(entry.id, '앗, 방금 기록은 취소했어.') });
  }

  function removeEntry(id, line) {
    if (!state.entries.some(e => e.id === id)) return;
    state.entries = state.entries.filter(e => e.id !== id);
    save(); render();
    sfx(SFX.undo);
    say(line);
    toast('기록을 되돌렸어요');
  }
  function undoLast() {
    const last = dayEntries(dateKey()).at(-1);
    if (last) removeEntry(last.id, '앗, 방금 기록은 취소했어.');
  }

  function pat() {
    const day = dateKey();
    const before = snapshot();
    state.pats[day] = (state.pats[day] || 0) + 1;
    save();
    render();
    petJump = 8;
    for (let i = 0; i < 2; i++) hearts.push({ x: petBox.x + petBox.w / 2 - 5 + rand(-8, 8), y: petBox.y - 4, life: 22 });
    sfx(SFX.pat);
    const count = state.pats[day];
    say(count <= 5 ? PAT_LINES[Math.floor(Math.random() * PAT_LINES.length)] + (count === 5 ? ' (오늘 친밀도 최대!)' : '') : '헤헤~ 오늘은 충분히 쓰다듬어 줬어!');
    if (count <= 5) {
      const r = scene.getBoundingClientRect();
      floatText('+2XP ♥', 'xp', r.left + r.width / 2 - 20, r.top + r.height * 0.3);
    }
    announce(before, snapshot());
  }
  scene.addEventListener('click', e => {
    if (!petBox) return;
    const r = scene.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W, y = ((e.clientY - r.top) / r.height) * H;
    if (x >= petBox.x - 6 && x <= petBox.x + petBox.w + 6 && y >= petBox.y - 6 && y <= petBox.y + petBox.h + 6) pat();
  });

  document.querySelectorAll('[data-cup]').forEach(btn => btn.addEventListener('click', () => add(Number(btn.dataset.amount), btn)));
  $('undoBtn').addEventListener('click', undoLast);
  $('customForm').addEventListener('submit', e => {
    e.preventDefault();
    add(Number($('customAmount').value), $('customForm'));
    $('customAmount').value = '';
  });
  $('soundToggle').addEventListener('click', () => {
    state.sound = !state.sound;
    save(); render();
    if (state.sound) sfx(SFX.add);
    toast(state.sound ? '효과음을 켰어요' : '효과음을 껐어요');
  });
  document.querySelectorAll('[data-icon]').forEach(el => el.append(iconCanvas(el.dataset.icon)));

  // =====================================================================
  // 첫 실행: 알 → 신체정보 → 권장량 → 부화
  // =====================================================================
  const egg = $('eggCanvas'), ex = egg.getContext('2d');
  let eggTimer, eggCrack = 0;
  function drawEgg(t) {
    ex.clearRect(0, 0, 48, 36);
    ex.fillStyle = '#2e3566'; ex.fillRect(8, 30, 32, 3);
    const wobble = eggCrack > 0 || Math.floor(t * 2) % 4 === 0 ? (Math.floor(t * 12) % 2 ? 1 : -1) : 0;
    drawSprite(ex, EGG, 18 + wobble, 18);
    if (eggCrack >= 1) dots(ex, [[3, 5, 'E'], [4, 6, 'E'], [5, 5, 'E'], [6, 6, 'E'], [7, 5, 'E'], [8, 6, 'E']], 18 + wobble, 18);
    if (eggCrack >= 2) dots(ex, [[2, 8, 'E'], [3, 9, 'E'], [4, 8, 'E'], [8, 8, 'E'], [9, 9, 'E']], 18 + wobble, 18);
  }
  function showStep(n) {
    document.querySelectorAll('#onboard .ob-step').forEach(el => { el.hidden = Number(el.dataset.step) !== n; });
  }
  function openOnboarding() {
    showStep(1);
    $('onboard').showModal();
    const t0 = performance.now();
    clearInterval(eggTimer);
    eggTimer = setInterval(() => drawEgg((performance.now() - t0) / 1000), 80);
  }
  $('onboard').addEventListener('cancel', e => e.preventDefault()); // 첫 설정은 건너뛸 수 없음
  $('obNext1').addEventListener('click', () => {
    const name = $('obName').value.trim();
    if (!name) { $('obName').focus(); return; }
    showStep(2);
  });
  let pendingProfile = null;
  $('obNext2').addEventListener('click', () => {
    const r = readProfile('obSex', 'obHeight', 'obWeight');
    if (r.error) { $('obErr').textContent = r.error; return; }
    $('obErr').textContent = '';
    pendingProfile = r.profile;
    const rec = recommend(r.profile);
    $('obGoal').textContent = `${number(rec.goal)}ml`;
    $('obCalc').textContent = `${rec.text}\n\n7시~22시에 나눠 마시면\n한 시간에 약 ${number(Math.round(rec.goal / 15 / 10) * 10)}ml씩이에요.`;
    showStep(3);
  });
  $('obBack').addEventListener('click', () => showStep(2));
  $('obHatch').addEventListener('click', () => {
    if (!pendingProfile) return;
    $('obHatch').disabled = true;
    showStep(1);
    document.querySelector('#onboard [data-step="1"] h2').textContent = '알이 흔들려요...!';
    document.querySelector('#onboard [data-step="1"] .sub').textContent = '';
    document.querySelectorAll('#onboard [data-step="1"] label, #onboard [data-step="1"] .field, #obNext1').forEach(el => { el.hidden = true; });
    eggCrack = 1; sfx([[330, 0.08], [392, 0.08]]);
    setTimeout(() => { eggCrack = 2; sfx([[392, 0.08], [494, 0.08]]); }, 700);
    setTimeout(() => {
      clearInterval(eggTimer);
      state.petName = $('obName').value.trim().slice(0, 8);
      state.profile = pendingProfile;
      state.goal = recommend(pendingProfile).goal;
      save();
      $('onboard').close();
      render();
      celebrate();
      petJump = 10;
      banner('부화!', `${josa(state.petName, '이가', '가')} 태어났어요`, SFX.evolve);
      say(`안녕! 나는 ${state.petName}! 물을 마셔 주면 쑥쑥 자랄게. 잘 부탁해!`);
    }, 1500);
  });

  // ---------- 설정 ----------
  function settingsGoalPreview() {
    const r = readProfile('sex', 'heightInput', 'weightInput');
    $('settingsGoal').textContent = r.error ? r.error : `하루 권장량 ${number(recommend(r.profile).goal)}ml\n${recommend(r.profile).text}`;
  }
  ['heightInput', 'weightInput'].forEach(id => $(id).addEventListener('input', settingsGoalPreview));
  document.querySelectorAll('input[name="sex"]').forEach(el => el.addEventListener('change', settingsGoalPreview));
  $('settingsOpen').addEventListener('click', () => {
    $('nameInput').value = state.petName;
    const p = state.profile || { sex: 'f', height: '', weight: '' };
    document.querySelectorAll('input[name="sex"]').forEach(el => { el.checked = el.value === p.sex; });
    $('heightInput').value = p.height;
    $('weightInput').value = p.weight;
    $('cup0Input').value = state.cups[0];
    $('cup1Input').value = state.cups[1];
    $('soundInput').checked = state.sound;
    settingsGoalPreview();
    $('settings').showModal();
  });
  $('settingsClose').addEventListener('click', () => $('settings').close());
  $('settingsForm').addEventListener('submit', e => {
    e.preventDefault();
    const r = readProfile('sex', 'heightInput', 'weightInput');
    const name = $('nameInput').value.trim().slice(0, 8);
    const cups = [Number($('cup0Input').value), Number($('cup1Input').value)];
    if (r.error || !name || !cups.every(c => validAmount(c, 1000))) { settingsGoalPreview(); return; }
    const oldGoal = state.goal;
    state.profile = r.profile;
    state.goal = recommend(r.profile).goal;
    state.petName = name;
    state.cups = cups;
    state.sound = $('soundInput').checked;
    save(); render();
    $('settings').close();
    say(moodLine());
    toast(oldGoal !== state.goal ? `하루 권장량이 ${number(state.goal)}ml로 바뀌었어요` : '설정을 저장했어요');
  });

  // ---------- 시계 · 자정 · 페이스 ----------
  let lastDay = dateKey(), lastMood = null;
  setInterval(() => {
    renderClock();
    updateMood();
    if (dateKey() !== lastDay) { lastDay = dateKey(); render(); say(moodLine()); }
    else if (mood !== lastMood && lastMood) say(moodLine()); // 시간이 흘러 목말라지면 말을 건다
    lastMood = mood;
  }, 30000);
  window.addEventListener('storage', e => {
    if (e.key === KEY && e.newValue) { try { Object.assign(state, JSON.parse(e.newValue)); render(); } catch (_) {} }
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { render(); say(moodLine()); } });

  // 시작
  render();
  shownLevel = 0;
  lastMood = mood;
  requestAnimationFrame(frame);
  if (!state.profile) { say('...알 속에서 뭔가 꿈틀거려요.'); openOnboarding(); }
  else say(moodLine());

  // ---------- 홈 화면 설치 / 오프라인 ----------
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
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
