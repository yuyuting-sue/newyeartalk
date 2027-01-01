import { createFireworks } from './fireworks.js';

const $ = (s) => document.querySelector(s);
// 编号 0 到 3 是右手食指到小指，4 到 7 是左手食指到小指
const FINGERS = ['食指', '中指', '无名指', '小指'];
const SIDES = ['右手', '左手'];
const HEART = 8; // 比心
const ALL = [0, 1, 2, 3, 4, 5, 6, 7, HEART];
const nameOf = (i) => (i === HEART ? '比心' : SIDES[i >> 2] + FINGERS[i % 4]);
const TIPS = [8, 12, 16, 20];
const DEFAULTS = {
  rate: 0.95,
  sens: 0.28,
  single: false,
  sound: 'fire', // fire 烟花声，talk 机器说话
  phrases: [
    { text: 'Happy New Year!', note: '新年快乐', voice: '' },
    { text: '新年快乐', note: 'Xīn nián kuài lè · Happy New Year', voice: '' },
    { text: '恭喜发财', note: 'Gōng xǐ fā cái · Wishing you prosperity', voice: '' },
    { text: '万事如意', note: 'Wàn shì rú yì · May all go your way', voice: '' },
    { text: '身体健康', note: 'Shēn tǐ jiàn kāng · Wishing you good health', voice: '' },
    { text: '大吉大利', note: 'Dà jí dà lì · Great luck and great fortune', voice: '' },
    { text: '年年有余', note: 'Nián nián yǒu yú · Abundance every year', voice: '' },
    { text: '红包拿来', note: 'Hóng bāo ná lái · Red envelope, please', voice: '' },
    { text: '谢谢', note: 'Xiè xie · Thank you', voice: '' },
  ],
};

/* ---------- 设置的保存 ---------- */
let cfg = structuredClone(DEFAULTS);
try {
  const saved = JSON.parse(localStorage.getItem('fingertalk'));
  if (saved?.phrases?.length >= 4) {
    // 旧版只有四句，归到右手，左手用默认内容
    cfg = { ...cfg, ...saved, phrases: DEFAULTS.phrases.map((d, i) => ({ ...d, ...saved.phrases[i] })) };
  }
} catch {}
const save = () => { try { localStorage.setItem('fingertalk', JSON.stringify(cfg)); } catch {} };

// 自己录的声音存在 IndexedDB
const dbReady = new Promise((ok, no) => {
  const r = indexedDB.open('fingertalk', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('clips');
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
dbReady.catch(() => {});
async function clipStore(mode, fn) {
  const tx = (await dbReady).transaction('clips', mode);
  const req = fn(tx.objectStore('clips'));
  return new Promise((ok, no) => { tx.oncomplete = () => ok(req.result); tx.onerror = () => no(tx.error); });
}

/* ---------- 声音 ---------- */
let audio;
const clips = Array(9).fill(null);
const rawClips = Array(9).fill(null);
let playing = null;
let currentUtterance = null; // 保留引用，避免 Chrome 提前回收

function unlockAudio() {
  audio ??= new AudioContext({ latencyHint: 'interactive' });
  if (audio.state !== 'running') audio.resume();
}

// 去掉录音开头的静音，碰到手指立刻出声
function trimStart(buf) {
  const d = buf.getChannelData(0);
  let i = 0;
  while (i < d.length && Math.abs(d[i]) < 0.02) i++;
  return i >= d.length ? 0 : Math.max(0, i / buf.sampleRate - 0.03);
}
async function decodeClip(i) {
  if (!rawClips[i]) return;
  unlockAudio();
  const buffer = await audio.decodeAudioData(await rawClips[i].arrayBuffer());
  clips[i] = { buffer, offset: trimStart(buffer) };
}

// 比心：三声轻柔的上行铃音
function chime() {
  if (!audio) return;
  [659.3, 987.8, 1318.5].forEach((f, n) => {
    const t = audio.currentTime + n * .07, o = audio.createOscillator(), v = audio.createGain();
    o.frequency.value = f;
    v.gain.setValueAtTime(.0001, t);
    v.gain.exponentialRampToValueAtTime(.09, t + .012);
    v.gain.exponentialRampToValueAtTime(.0001, t + .7);
    o.connect(v).connect(audio.destination);
    o.start(t); o.stop(t + .72);
  });
}

let fxBus, airy, hiss, glitter;
function makeBuffer(sec, fill) {
  const b = audio.createBuffer(1, Math.round(audio.sampleRate * sec), audio.sampleRate);
  fill(b.getChannelData(0), audio.sampleRate);
  return b;
}
function fx() {
  if (fxBus) return fxBus;
  const limit = audio.createDynamicsCompressor(), soft = audio.createBiquadFilter(), air = audio.createConvolver(), wet = audio.createGain(), loud = audio.createGain();
  limit.threshold.value = -20; limit.ratio.value = 6; limit.attack.value = .001;
  soft.type = 'lowpass'; soft.frequency.value = 7600; // 去掉最尖的高音，不刺耳
  wet.gain.value = .5;
  fxBus = audio.createGain(); fxBus.gain.value = 2.2;
  fxBus.connect(soft); soft.connect(limit); soft.connect(air).connect(wet).connect(limit); limit.connect(loud).connect(audio.destination);
  loud.gain.value = .75;
  const noise = () => Math.random() * 2 - 1;
  air.buffer = makeBuffer(1.3, (d, sr) => { let y = 0; for (let i = 0; i < d.length; i++) { y += (noise() - y) * .45; d[i] = y * Math.exp(-i / sr * 4.5); } }); // 户外的一点回声
  airy = makeBuffer(2, (d) => { for (let i = 0; i < d.length; i++) d[i] = noise(); });
  const grains = (d, sr, rate, len) => { for (let n = rate * d.length / sr; n > 0; n--) { const p = Math.floor(Math.random() * d.length), v = .25 + Math.random() ** 3; for (let i = 0; i < sr * len * 5 && p + i < d.length; i++) d[p + i] += noise() * v * Math.exp(-i / (sr * len)); } };
  hiss = makeBuffer(2, (d, sr) => { for (let i = 0; i < d.length; i++) d[i] = noise() * .35; grains(d, sr, 420, .0016); }); // 滋：细密的火花声
  glitter = makeBuffer(2.4, (d, sr) => { grains(d, sr, 95, .003); for (let i = 0; i < d.length; i++) d[i] = Math.tanh(d[i] * 1.6) * .5; }); // 落下的细碎声，压平突出的尖峰
  return fxBus;
}
// points: [秒, 音量] 的包络
function sand(out, buffer, t, f0, f1, q, points) {
  const n = audio.createBufferSource(), b = audio.createBiquadFilter(), v = audio.createGain(), len = points.at(-1)[0];
  n.buffer = buffer; n.loop = true;
  b.type = 'bandpass'; b.Q.value = q;
  b.frequency.setValueAtTime(f0, t); b.frequency.exponentialRampToValueAtTime(f1, t + len);
  v.gain.setValueAtTime(.0001, t);
  for (const [at, vol] of points) v.gain.exponentialRampToValueAtTime(Math.max(vol, .0001), t + at);
  n.connect(b).connect(v).connect(out);
  n.start(t, Math.random() * 1.5); n.stop(t + len + .02);
}
// 每根手指的绽放声是不同的一组清亮和音
const CHORDS = [[784, 1175, 1568], [880, 1319, 1760], [659, 988, 1319], [1047, 1568, 2093], [698, 1047, 1397], [784, 1319, 1976], [587, 880, 1175], [988, 1480, 1976]];
function fireworkSound(i, climb, pan) {
  if (!audio) return;
  const out = audio.createStereoPanner(), t = audio.currentTime, b = t + climb;
  out.pan.value = pan; out.connect(fx());
  sand(out, hiss, t, 3000, 5200, .8, [[.05, .3], [climb * .7, .42], [climb + .04, .0001]]);      // 滋
  sand(out, airy, b, 2600, 1300, .5, [[.018, .2], [.12, .07], [.5, .0001]]);                     // 轻轻散开的一声，没有低音
  CHORDS[i].forEach((f, n) => [[1, .085], [2.01, .018]].forEach(([k, vol]) => {
    const o = audio.createOscillator(), v = audio.createGain(), at = b + n * .035;
    o.frequency.value = f * k;
    v.gain.setValueAtTime(.0001, at); v.gain.exponentialRampToValueAtTime(vol, at + .012); v.gain.exponentialRampToValueAtTime(.0001, at + 1.3 / k);
    o.connect(v).connect(out); o.start(at); o.stop(at + 1.35);
  }));
  const second = i === 7 ? .6 : .12; // 花中开花的那种，第二次绽放时更密
  const much = i === 7 ? 1 : 1.5;
  sand(out, glitter, b, 4200, 3000, .6, [[.05, .3 * much], [second, much], [second + .6, .6 * much], [2.4, .0001]]);
}

const NOVELTY = /Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Wobble|Fred|Good News|Jester|Junior|Kathy|Organ|Superstar|Ralph|Trinoids|Whisper|Zarvox/;
let voices = [];
function guessLang(t) {
  if (/[\u3040-\u30ff]/.test(t)) return 'ja';
  if (/[\uac00-\ud7af]/.test(t)) return 'ko';
  if (/[\u4e00-\u9fff]/.test(t)) return 'zh';
  return 'en';
}
const FULL = { zh: 'zh-CN', en: 'en-US', ja: 'ja-JP', ko: 'ko-KR' };
function pickVoice(p) {
  const chosen = voices.find((v) => v.voiceURI === p.voice);
  if (chosen) return chosen;
  const full = FULL[guessLang(p.text)];
  const score = (v) => (v.localService ? 4 : 0) + (/premium|enhanced|优化|高音质/i.test(v.name) ? 3 : 0) + (/Tingting|婷婷|Samantha|Kyoko|Yuna/i.test(v.name) ? 2 : 0);
  return voices.filter((v) => v.lang.replace('_', '-') === full).sort((a, b) => score(b) - score(a))[0];
}
function loadVoices() {
  voices = speechSynthesis.getVoices().filter((v) => !NOVELTY.test(v.name));
  document.querySelectorAll('select[data-i]').forEach(fillVoices);
}

function speak(i) {
  const p = cfg.phrases[i];
  playing?.stop();
  playing = null;
  if (speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel();
  if (clips[i]) {
    playing = audio.createBufferSource();
    playing.buffer = clips[i].buffer;
    playing.connect(audio.destination);
    playing.start(0, clips[i].offset);
    return;
  }
  if (!p.text.trim()) return;
  const u = currentUtterance = new SpeechSynthesisUtterance(p.text);
  const v = pickVoice(p);
  if (v) u.voice = v;
  u.lang = v ? v.lang : FULL[guessLang(p.text)];
  u.rate = cfg.rate;
  speechSynthesis.speak(u);
}

/* ---------- 触发 ---------- */
let captionTimer;
const cards = [];
const cardTimers = [];
const dots = [];
function flashCard(i) {
  cards[i].classList.add('on');
  dots[i].classList.add('on');
  clearTimeout(cardTimers[i]);
  cardTimers[i] = setTimeout(() => { cards[i].classList.remove('on'); dots[i].classList.remove('on'); }, 900);
}
function fire(i, at) {
  if (i === HEART) {
    if (cfg.sound === 'fire') chime();
    at ??= { x: W / 2, y: H * .5, unit: .3 }; // 试听时从屏幕中间冒出来
    love(at.x, at.y, at.unit);
  } else { flashCard(i); launch(i, at); }
  if (cfg.sound === 'talk') speak(i);
  const box = $('#caption');
  box.children[0].textContent = cfg.phrases[i].text;
  box.children[1].textContent = cfg.phrases[i].note;
  box.classList.add('on');
  clearTimeout(captionTimer);
  captionTimer = setTimeout(() => box.classList.remove('on'), 2600);
}

/* ---------- 界面 ---------- */
function renderDock() {
  // 左手反着排，和镜子里两只手的样子一致
  for (const i of [7, 6, 5, 4, 0, 1, 2, 3]) {
    if (!cards[i]) {
      const b = cards[i] = document.createElement('button');
      b.innerHTML = '<b></b><span></span>';
      b.onclick = () => { unlockAudio(); fire(i); };
      $('#dock').append(b);
      $('#dots').append(dots[i] = document.createElement('i'));
    }
    cards[i].title = cfg.phrases[i].text;
    cards[i].querySelector('b').textContent = cfg.phrases[i].text || '未设置';
    cards[i].querySelector('span').textContent = nameOf(i) + (rawClips[i] ? ' · 录音' : '');
  }
}
function fillVoices(sel) {
  const names = { zh: '中文', en: '英语', ja: '日语', ko: '韩语', es: '西班牙语', fr: '法语', de: '德语' };
  const groups = {};
  for (const v of voices) (groups[names[v.lang.slice(0, 2)] || '其他语言'] ??= []).push(v);
  sel.replaceChildren(new Option('自动选择声音', ''));
  for (const n of [...Object.values(names), '其他语言']) {
    if (!groups[n]) continue;
    const g = document.createElement('optgroup');
    g.label = n;
    for (const v of groups[n]) g.append(new Option(`${v.name}  ${v.lang}`, v.voiceURI));
    sel.append(g);
  }
  sel.value = cfg.phrases[sel.dataset.i].voice;
  if (sel.selectedIndex < 0) sel.value = '';
}
let editSide = 1; // 设置里正在编辑哪一组：0 右手，1 左手，2 比心
function renderSettings() {
  document.querySelectorAll('#hand button').forEach((b) => b.setAttribute('aria-pressed', +b.dataset.side === editSide));
  $('#fingers').replaceChildren(...ALL.filter((i) => i >> 2 === editSide).map((i) => {
    const name = nameOf(i), p = cfg.phrases[i];
    const f = document.createElement('fieldset');
    f.innerHTML = `<div class="f-head">${name}</div><div class="card">
      <input class="say" maxlength="80" aria-label="${name}说的话" placeholder="要说的话">
      <input class="note" maxlength="100" aria-label="${name}的字幕注释" placeholder="字幕注释，例如拼音或翻译">
      <select data-i="${i}" aria-label="${name}的声音"></select>
      <div class="row"><button class="try">试听</button><button class="record"></button><button class="drop">删除</button></div></div>`;
    const say = f.querySelector('.say'), note = f.querySelector('.note'), sel = f.querySelector('select');
    const rec = f.querySelector('.record'), drop = f.querySelector('.drop');
    say.value = p.text; note.value = p.note;
    const paint = () => { rec.textContent = rawClips[i] ? '重录' : '录我的声音'; drop.hidden = !rawClips[i]; };
    paint();
    say.oninput = () => {
      p.text = say.value;
      // 换了内容，旧的默认注释就对不上了
      if (p.note === DEFAULTS.phrases[i].note && p.note) p.note = note.value = '';
      save(); renderDock();
    };
    note.oninput = () => { p.note = note.value; save(); };
    fillVoices(sel);
    sel.onchange = () => { p.voice = sel.value; save(); };
    f.querySelector('.try').onclick = () => { unlockAudio(); fire(i); };
    rec.onclick = () => record(i, rec, () => { paint(); renderDock(); });
    drop.onclick = async () => {
      rawClips[i] = clips[i] = null;
      await clipStore('readwrite', (s) => s.delete(i)).catch(() => {});
      paint(); renderDock();
    };
    return f;
  }));
  $('#rate').value = cfg.rate; $('#sens').value = cfg.sens;
  $('#single').checked = cfg.single;
  paintSound();
  paintSliders();
}
function paintSound() {
  document.querySelectorAll('#sound button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.sound === cfg.sound));
  document.body.classList.toggle('no-talk', cfg.sound !== 'talk'); // 不说话时，语音相关的设置先收起来
}
function paintSliders() {
  $('#rateOut').textContent = cfg.rate.toFixed(2) + ' 倍';
  $('#sensOut').textContent = cfg.sens < 0.25 ? '要碰紧' : cfg.sens > 0.33 ? '靠近就响' : '适中';
}

let recorder = null;
async function record(i, btn, done) {
  if (recorder) { if (recorder.btn === btn) recorder.stop(); return; }
  recorder = { btn, stop() {} };
  try {
    unlockAudio();
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mr = new MediaRecorder(stream), parts = [];
    mr.ondataavailable = (e) => parts.push(e.data);
    const limit = setTimeout(() => mr.stop(), 8000);
    recorder.stop = () => mr.state === 'recording' && mr.stop();
    btn.textContent = '停止录音'; btn.classList.add('rec');
    mr.onstop = async () => {
      clearTimeout(limit);
      stream.getTracks().forEach((t) => t.stop());
      btn.classList.remove('rec');
      recorder = null;
      try {
        rawClips[i] = new Blob(parts, { type: mr.mimeType });
        await decodeClip(i);
        await clipStore('readwrite', (s) => s.put(rawClips[i], i));
      } catch { if (!clips[i]) rawClips[i] = null; }
      done();
    };
    mr.start();
  } catch {
    recorder = null;
    btn.textContent = '麦克风没打开';
  }
}

function toggleSettings(open) {
  $('#settings').classList.toggle('open', open);
  $('#settings').inert = !open;
  $('#openSettings').setAttribute('aria-expanded', open);
  (open ? $('#closeSettings') : $('#openSettings')).focus({ preventScroll: true });
}
$('#openSettings').onclick = () => toggleSettings(!$('#settings').classList.contains('open'));
$('#closeSettings').onclick = () => toggleSettings(false);
document.querySelectorAll('#sound button').forEach((b) => { b.onclick = () => {
  if (recorder) return;
  cfg.sound = b.dataset.sound; save(); paintSound();
  playing?.stop(); playing = null; speechSynthesis.cancel();
  unlockAudio();
}; });
$('#rate').oninput = (e) => { cfg.rate = +e.target.value; paintSliders(); save(); };
$('#sens').oninput = (e) => { cfg.sens = +e.target.value; paintSliders(); save(); };
$('#single').onchange = (e) => { cfg.single = e.target.checked; save(); if (ready) tracker.postMessage({ type: 'hands', numHands: numHands() }); };
document.querySelectorAll('#hand button').forEach((b) => { b.onclick = () => { if (recorder) return; editSide = +b.dataset.side; renderSettings(); }; });
$('#reset').onclick = () => { for (const i of ALL) if (i >> 2 === editSide) cfg.phrases[i] = { ...DEFAULTS.phrases[i] }; save(); renderSettings(); renderDock(); };
$('#toggleVideo').onclick = (e) => {
  const pure = document.body.classList.toggle('pure');
  e.target.textContent = pure ? '显示画面' : '隐藏画面';
  e.target.setAttribute('aria-pressed', pure);
};
// 触屏没有悬停：点一下灵动岛展开，点别处收起
addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'mouse') $('#island').classList.toggle('open', $('#island').contains(e.target));
});
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && $('#settings').classList.contains('open')) return toggleSettings(false);
  if (e.target.matches('input, select') || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
  if (e.key >= '1' && e.key <= '9') { unlockAudio(); fire(e.key - 1); }
});

/* ---------- 识别线程：页面一打开就预热 ---------- */
let tracker, ready = false, failed = false, busy = false, sentAt = 0, loadPct = 0;
const numHands = () => (cfg.single ? 1 : 2);
function startTracker() {
  tracker?.terminate();
  failed = busy = ready = false;
  tracker = new Worker('tracker.js', { type: 'module' });
  tracker.onerror = () => { failed = true; paintStatus(); };
  tracker.onmessage = ({ data }) => {
    if (data.type === 'progress') loadPct = data.pct;
    if (data.type === 'fail') { failed = true; console.error(data.message); }
    if (data.type === 'ready') { ready = true; }
    if (data.type === 'mask') { sky?.setMask(data.mask, data.w, data.h); return; }
    if (data.type === 'result') { onResult(data.landmarks, data.sides, data.world); return; }
    paintStatus();
  };
  tracker.postMessage({ type: 'init', numHands: numHands(), base: new URL('vendor', document.baseURI).href });
}
function paintStatus() {
  if (!live) return;
  $('#status').textContent = failed ? '识别模型加载失败，请检查网络后刷新'
    : !ready ? `正在加载识别模型 ${loadPct}%`
    : hands.length ? `识别 ${costAvg.toFixed(0)} 毫秒` : '把手放到镜头前';
}

/* ---------- 摄像头 ---------- */
const video = $('#video');
let live = false;
$('#start').onclick = async () => {
  const btn = $('#start'), err = $('#error');
  err.textContent = '';
  btn.disabled = true; btn.textContent = '正在打开';
  unlockAudio();
  if (cfg.sound === 'talk') speechSynthesis.speak(Object.assign(new SpeechSynthesisUtterance(' '), { volume: 0 })); // 预热语音引擎
  try {
    if (!navigator.mediaDevices) throw Object.assign(new Error(), { name: 'Insecure' });
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 }, facingMode: 'user' },
    });
    video.srcObject = stream;
    await video.play();
    stream.getVideoTracks()[0].onended = () => { $('#status').textContent = '摄像头断开了，请刷新页面'; live = false; };
    hands.length = 0;
    live = true;
    document.body.dataset.mode = 'live';
    if (failed) startTracker();
    paintStatus();
    nextFrame();
  } catch (e) {
    err.textContent = {
      NotAllowedError: '摄像头还没获得允许。刚点过允许的话，请再点一次；在应用里打不开时，请改用电脑上的 Chrome 或 Safari。',
      NotFoundError: '没有找到摄像头，请接上后再试。',
      NotReadableError: '摄像头正被别的应用占用，关掉它再试。',
      Insecure: '这个地址不能使用摄像头，请用 https 或 localhost 地址打开。',
    }[e.name] || '摄像头没有打开，请再试一次。';
  }
  btn.disabled = false; btn.textContent = '打开摄像头';
};

const nextFrame = () => video.requestVideoFrameCallback ? video.requestVideoFrameCallback(onFrame) : requestAnimationFrame(onFrame);
let costAvg = 0, frames = 0;
let missed = false, sentFrames = 0;
function onFrame() {
  if (!live) return;
  nextFrame();
  // 不排队：忙的时候只记一笔，算完立刻取当时最新的画面
  if (busy) missed = true; else sendFrame();
}
async function sendFrame() {
  if (!ready || !video.videoWidth) return;
  busy = true; missed = false;
  sentAt = performance.now();
  try {
    const frame = await createImageBitmap(video, { resizeWidth: 480, resizeHeight: Math.round(480 * video.videoHeight / video.videoWidth) });
    // 放烟花时勤一点更新人物轮廓，平时只偶尔更新，省电
    const mask = sentFrames++ % (sky?.busy ? 2 : 10) === 0 && !document.body.classList.contains('pure');
    tracker.postMessage({ type: 'frame', frame, mask }, [frame]);
  } catch { busy = false; }
}
function onResult(landmarks, sides, world) {
  const began = sentAt;
  busy = false;
  if (!live) return;
  if (missed) sendFrame();
  const now = performance.now(), cost = Math.min(now - began, 500);
  ingest(landmarks, sides, now, world);
  costAvg = costAvg ? costAvg * 0.9 + cost * 0.1 : cost;
  if (frames++ % 20 === 0) paintStatus();
}

/* ---------- 手的状态 ---------- */
const hands = []; // { raw, pos, active, pending, count, seen, alpha, glow[4] }
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z - b.z) * 0.6);

function newHand(raw, side) {
  return { side, vote: 0, age: 0, raw, pos: raw.map((p) => ({ ...p })), active: -1, pending: -1, count: 0, firedAt: 0, seen: 0, alpha: 0, glow: [0, 0, 0, 0] };
}
function ingest(list, sides, now, world) {
  const aspect = video.videoWidth / video.videoHeight;
  // 统一成以画面高度为 1 的坐标，并左右镜像
  const raws = list.map((lm) => lm.map((p) => ({ x: (1 - p.x) * aspect, y: p.y, z: p.z * aspect })));
  const loving = lovely(raws, world, now);
  // 两只手被认成同一侧时，把握小的那只改判
  if (sides.length === 2 && sides[0] * sides[1] > 0) {
    const weak = Math.abs(sides[0]) < Math.abs(sides[1]) ? 0 : 1;
    sides[weak] *= -.5;
  }
  const free = new Set(hands);
  raws.forEach((raw, n) => {
    const side = sides[n] > 0 ? 0 : 1;
    let best = null, bd = 0.35;
    for (const h of free) {
      const d = Math.hypot(h.raw[0].x - raw[0].x, h.raw[0].y - raw[0].y) + (h.side === side ? 0 : .1);
      if (d < bd) { bd = d; best = h; }
    }
    if (best) { free.delete(best); best.raw = raw; } else { best = newHand(raw, side); hands.push(best); }
    // 左右手用累计投票决定，单帧认错不会让词跳来跳去
    best.vote = Math.max(-6, Math.min(6, best.vote + sides[n]));
    if (Math.abs(best.vote) > 1 && best.active < 0) best.side = best.vote > 0 ? 0 : 1;
    best.age++;
    best.seen = now;
    if (loving) { best.active = best.pending = -1; best.count = 0; }
    else if (best.age > 2) detectTouch(best, now, fire);
  });
}
const palm = (p) => Math.max(dist(p[0], p[9]), dist(p[5], p[17]) * 1.35, 1e-4);

function detectTouch(h, now, onTouch) {
  const p = h.raw, s = palm(p);
  const d = TIPS.map((t) => dist(p[4], p[t]) / s);
  if (h.active >= 0) {
    if (d[h.active] > cfg.sens * 1.4) h.active = -1; // 松开后才能再次触发
    return;
  }
  const i = d.indexOf(Math.min(...d));
  const fist = TIPS.every((t) => dist(p[t], p[0]) < dist(p[t - 2], p[0]));
  if (d[i] > cfg.sens || fist) { h.pending = -1; h.count = 0; return; }
  h.count = h.pending === i ? h.count + 1 : 1;
  h.pending = i;
  // 碰得很实就立刻响，边缘情况多确认一帧，避免划过时误触；电脑忙、帧率低时少等一点
  if ((h.count >= 2 || d[i] < cfg.sens * (costAvg > 40 ? 0.8 : 0.6)) && now - h.firedAt > 180) {
    h.active = i; h.firedAt = now; h.glow[i] = 1;
    onTouch(h.side * 4 + i, toScreen(p[TIPS[i]]));
    burst(h, i);
  }
}

/* ---------- 比心 ---------- */
// 形状、颜色、运动和判断条件都沿用「Open your hands」项目
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const R = (a, b) => a + Math.random() * (b - a);
const G = () => (Math.random() + Math.random() + Math.random() + Math.random() - 2) * 1.22; // 近似高斯
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const mixStep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// 预先画好 4 种桃粉色、6 级晕染的爱心：下端更透，叠在一起会变深
const HEART_COLORS = [[242, 42, 134], [238, 47, 136], [245, 59, 142], [233, 36, 128]];
const SOFT = 6, SPRITE = 160;
let sprites;
function heartSprite([r, gr, b], soft) {
  const c = document.createElement('canvas'), x = c.getContext('2d');
  c.width = c.height = SPRITE;
  const img = x.createImageData(SPRITE, SPRITE);
  const edge = (px, py) => { // 到爱心边缘的距离，里面为负
    px = Math.abs(px);
    if (px + py > 1) return Math.hypot(px - .25, py - .75) - .35355;
    const m = .5 * Math.max(px + py, 0);
    return Math.min(Math.hypot(px, py - 1), Math.hypot(px - m, py - m)) * Math.sign(px - py);
  };
  const w = Math.max(.012 + .058 * soft, .012);
  for (let j = 0; j < SPRITE; j++) for (let i = 0; i < SPRITE; i++) {
    const qx = (i + .5) / SPRITE * 2 - 1, qy = 1 - (j + .5) / SPRITE * 2, px = qx * 1.15, py = qy * 1.15;
    const d = edge(px * 1.12, py * 1.12 + .56) / 1.12 - .028, y = mixStep(-.52, .4, py);
    const a = (1 - mixStep(-w, w, d)) * (.68 + .32 * y);
    const fade = 1 - mixStep(.7, 1, Math.max(Math.abs(qx), Math.abs(qy)));
    const sh = .13 * Math.exp(-Math.max(d, 0) * 16) * (1 - soft) * fade * (1 - a), all = a + sh; // 一圈极淡的投影
    if (all < .004) continue;
    const o = (j * SPRITE + i) * 4, up = (v, k) => Math.min(255, v * (k + (1 - k) * y));
    img.data[o] = (r * a + 64 * sh) / all;
    img.data[o + 1] = (up(gr, 1.25) * a + 8 * sh) / all;
    img.data[o + 2] = (up(b, .98) * a + 31 * sh) / all;
    img.data[o + 3] = all * 255;
  }
  x.putImageData(img, 0, 0);
  return c;
}

let hearts = [];
const loveState = { on: false, last: -1e9, seen: -1e9, since: 0, prev: null, emit: 0, x: 0, y: 0, unit: .3, two: false };
// 坐标用屏幕像素，速度和大小以半个屏幕高为 1
function heart(x, y, unit, wait = 0) {
  hearts.push({ t: -wait, x, y, ox: G() * unit * .16, oy: R(-.05, .3) * unit, born: false, s: clamp(unit * .24, .032, .085) * R(.6, 1.2), up: R(.3, .62), vx: G() * .2,
    ph: R(0, 6.28), sw: R(.04, .1), f: R(1.4, 2.6), tilt: G() * .2, c: Math.floor(R(0, 4)), life: R(1.7, 2.7) });
  if (hearts.length > 160) hearts.shift();
}
function love(x, y, unit) {
  const n = calm ? 6 : 16, first = 5; // 先弹出 5 颗，其余一颗接一颗
  for (let i = 0; i < n; i++) heart(x, y, unit, i < first ? i * .03 : .2 + (i - first) * .1);
}
function drawHearts(dt, now) {
  const L = loveState, U = H / 2;
  // 一直比着就持续冒
  if (L.on && !calm && (L.emit += dt) > .14 && now - L.last > 1300) { L.emit = 0; heart(L.x, L.y, L.unit); }
  if (!hearts.length) return;
  for (const h of hearts) {
    h.t += dt;
    if (h.t < 0) continue;
    if (!h.born) { h.born = true; if (L.on) { h.x = L.x; h.y = L.y; } h.x += h.ox * U; h.y -= h.oy * U; }
    const f = h.t / h.life, wave = Math.sin(h.t * h.f + h.ph);
    if (f >= 1) continue;
    h.x += (h.vx + wave * h.sw) * dt * U; h.y -= h.up * dt * U;
    const grow = (1 - Math.exp(-h.t * 11) * Math.cos(h.t * 15) * .5) * (1 + f * .22); // 轻弹一下到位，之后缓缓变大
    const half = h.s * grow * 1.714 * U;
    g.save();
    g.translate(h.x, h.y); g.rotate(-(h.tilt + wave * .09));
    g.globalAlpha = .93 * (1 - f) ** .85;
    g.drawImage(sprites[h.c][Math.round(clamp(f * 1.3 - .35, 0, 1) * (SOFT - 1))], -half, -half, half * 2, half * 2);
    g.restore();
  }
  hearts = hearts.filter((h) => h.t < h.life);
}

// 双手比心：两食指尖相接、两拇指尖相接在下方，食指向上拱起。单手比心：拇指与食指尖交叠，其余三指收紧
function heartShape(m, world, now) {
  const L = loveState, flat = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const d3 = (w, a, b) => Math.hypot(w[a].x - w[b].x, w[a].y - w[b].y, w[a].z - w[b].z);
  if (m.length > 1) {
    const [a, b] = m, s = Math.max(.02, (flat(a[0], a[9]) + flat(b[0], b[9])) / 2), mid = (i) => ({ x: (a[i].x + b[i].x) / 2, y: (a[i].y + b[i].y) / 2 });
    const cur = { t: now, I: flat(a[8], b[8]) / s, T: flat(a[4], b[4]) / s }, p = L.prev, dt = p ? now - p.t : 0;
    L.prev = cur;
    // 指尖还在靠拢时往前预测 45 毫秒，抵消识别延迟
    const lead = (k) => Math.max(0, dt > 0 && dt < 150 ? cur[k] + Math.max(-.35, Math.min(0, (cur[k] - p[k]) / dt) * 45) : cur[k]);
    const I = lead('I'), T = lead('T'), top = mid(8), low = mid(4);
    const tall = (low.y - top.y) / s, wide = flat(a[5], b[5]) / s, arch = (top.y - mid(6).y) / s;
    const bend = (d3(world[0], 8, 0) / d3(world[0], 5, 0) + d3(world[1], 8, 0) / d3(world[1], 5, 0)) / 2; // 双手合十时食指是直的
    if (bend < 1.52 && cur.I < .95 && cur.T < 1 && I < .6 && T < .75 && tall > .3 && tall < 1.3 && wide > .7 && arch > -.12) {
      return { x: (top.x + low.x) / 2, y: (top.y + low.y) / 2, size: s, two: true, sure: I < .42 && T < .55 && tall > .45 && arch > 0 };
    }
  } else L.prev = null;
  for (let i = 0; i < m.length; i++) {
    const w = world[i], q = m[i], d = (a, b) => d3(w, a, b), s = d(0, 9);
    const rest = (d(12, 0) / s + d(16, 0) / d(13, 0) + d(20, 0) / d(17, 0)) / 3;
    if (d(4, 8) / s < .42 && d(4, 8) < d(4, 12) && d(8, 0) / d(5, 0) > 1.15 && d(4, 0) / d(5, 0) > 1.15 && rest < 1 && q[8].y < q[0].y) {
      return { x: (q[4].x + q[8].x) / 2, y: (q[4].y + q[8].y) / 2, size: flat(q[0], q[9]), two: false, sure: false };
    }
  }
  return null;
}
// 返回 true 表示正在比心，手指触碰先让路
function lovely(m, world, now) {
  const L = loveState;
  let h = world?.length === m.length ? heartShape(m, world, now) : null;
  if (h && !h.two && L.on && L.two) h = null; // 双手松开时路过的捏合，不算继续比心
  if (h) {
    if (L.pend !== h.two) { L.pend = h.two; L.since = 0; }
    L.since ||= now; L.seen = now; L.two = h.two;
    const c = toScreen({ x: h.x, y: h.y, z: 0 }), o = toScreen({ x: h.x, y: h.y + h.size, z: 0 });
    L.x = c.x; L.y = c.y; L.unit = (o.y - c.y) / (H / 2) * (h.two ? 1 : .8);
    if (!L.on && (h.sure || now - L.since >= (h.two ? 15 : 320)) && now - L.last > 500) { L.on = true; L.last = now; L.emit = 0; fire(HEART, L); }
  } else if (now - L.seen > 60) L.since = 0;
  if (now - L.seen > 260) L.on = false; // 容忍短暂漏检，不重复触发
  return L.on || !!h;
}

/* ---------- 烟花 ---------- */
let sky = null;
try { sky = createFireworks($('#sky')); } catch (e) { console.warn('fireworks', e); }
const onVideo = () => live && !document.body.classList.contains('pure');
function skyView() {
  if (!onVideo() || !video.videoWidth) return { W, H, cover: null };
  const a = video.videoWidth / video.videoHeight, k = Math.max(W / a, H);
  return { W, H, cover: [(a * k - W) / 2 / (a * k), (k - H) / 2 / k, W / (a * k), H / k] };
}
// 背景有多亮：很亮时烟花换成更深的颜色，不然看不见
const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
probe.canvas.width = 16; probe.canvas.height = 9;
function brightness() {
  if (!onVideo()) return 1;
  probe.drawImage(video, 0, 0, 16, 9);
  const d = probe.getImageData(0, 0, 16, 5).data; // 只看上半部分，烟花开在那里
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) sum += d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11;
  return mixStep(.45, .8, sum / (d.length / 4) / 255);
}
function launch(i, from) {
  const start = from ?? { x: W * R(.25, .75), y: H * .78 }; // 用按钮点的，从下方升起
  const s = sky?.launch(i, start, skyView(), brightness());
  if (cfg.sound === 'fire') fireworkSound(i, s?.climb ?? .1, clamp((s?.x ?? start.x) / W * 2 - 1, -1, 1) * .6);
}

/* ---------- 首页的演示手 ---------- */
const OPEN = [[0, 0], [-.28, .16], [-.52, .38], [-.72, .60], [-.90, .80], [-.30, .92], [-.39, 1.30], [-.44, 1.54], [-.48, 1.76],
  [-.06, .98], [-.08, 1.42], [-.09, 1.69], [-.10, 1.93], [.16, .92], [.21, 1.31], [.24, 1.56], [.27, 1.78], [.36, .80], [.47, 1.08], [.53, 1.27], [.59, 1.45]];
const MEET = [[-.66, 1.18], [-.46, 1.12], [-.24, 1.0], [.0, .86]];
const smooth = (t) => t * t * (3 - 2 * t);
const demoHands = [];
function demo(now) {
  const T = 1500, step = Math.floor(now / T) % 8, ph = (now % T) / T;
  const bend = ph < 0.35 ? smooth(ph / 0.35) : ph < 0.6 ? 1 : smooth(1 - (ph - 0.6) / 0.4);
  const k = step >> 1, m = MEET[k], b = 5 + k * 4;
  // 两只手居中，正好放在标题上方的空间里
  const bottom = innerHeight - (innerWidth > 760 ? 330 : 376);
  const size = Math.max(50, Math.min(165, (bottom - 80) / 2.1, innerWidth * .23));
  const cy = bottom - Math.max(0, bottom - 60 - size * 2.1) / 2;
  for (const side of [0, 1]) {
    const t = step % 2 === side ? bend : 0, flip = side ? -1 : 1;
    const pts = OPEN.map(([x, y]) => [x, y, 0]);
    const to = (i, x, y, z) => { pts[i] = [pts[i][0] + (x - pts[i][0]) * t, pts[i][1] + (y - pts[i][1]) * t, z * t]; };
    const base = OPEN[b];
    const mix = (f, up) => [base[0] + (m[0] - base[0]) * f, base[1] + (m[1] - base[1]) * f + up];
    to(b + 1, ...mix(0.35, 0.32), -.12); to(b + 2, ...mix(0.75, 0.24), -.16); to(b + 3, m[0], m[1] + .05, -.14);
    to(2, -.46, .42, -.05); to(3, (m[0] - .46) / 2 - .04, (m[1] + .42) / 2 - .02, -.1); to(4, m[0] - .03, m[1] - .07, -.14);
    const cx = innerWidth / 2 + flip * size * 1.2, sway = Math.sin(now / 1900 + side) * 0.05;
    const raw = pts.map(([x, y, z]) => ({
      x: cx + flip * (x * Math.cos(sway) - y * Math.sin(sway)) * size, y: cy - (y * Math.cos(sway) + x * Math.sin(sway)) * size, z: z * size,
    }));
    const h = demoHands[side] ??= newHand(raw, side);
    if (!hands.includes(h)) hands.push(h);
    h.raw = h.pos = raw; h.seen = now;
    detectTouch(h, now, flashCard);
  }
}

/* ---------- 绘制 ---------- */
const cv = $('#stage'), g = cv.getContext('2d');
let W = 0, H = 0;
function resize() {
  const r = Math.min(devicePixelRatio || 1, 2);
  W = innerWidth; H = innerHeight;
  cv.width = W * r; cv.height = H * r;
  g.setTransform(r, 0, 0, r, 0, 0);
}
addEventListener('resize', resize);
resize();

// 骨骼样式：细线、小圆点关节、空心指尖
const BONES = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [5, 9, 10, 11, 12], [9, 13, 14, 15, 16], [13, 17, 18, 19, 20], [0, 17]];
const PALM = [0, 1, 5, 9, 13, 17];
const ON_VIDEO = { line: '#ff9cc4', edge: 'rgba(60,8,34,.32)', fill: '255,140,186', hole: 'rgba(70,14,42,.5)', hot: '#ff3d87' };
const ON_LIGHT = { line: '#f0508f', edge: 'rgba(255,255,255,.75)', fill: '240,80,143', hole: '#fff', hot: '#d81b66' };

// 归一坐标转屏幕坐标（和 object-fit: cover 一致）
function toScreen(p) {
  if (!live) return p;
  const a = video.videoWidth / video.videoHeight || 16 / 9;
  const k = Math.max(W / a, H);
  return { x: (W - a * k) / 2 + p.x * k, y: (H - k) / 2 + p.y * k, z: p.z * k };
}

const rings = [];
function burst(h, i) {
  const a = h.raw[4], b = h.raw[TIPS[i]];
  const c = toScreen({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: 0 });
  const s = toScreen(h.raw[0]), e = toScreen(h.raw[9]);
  rings.push({ x: c.x, y: c.y, r: Math.hypot(s.x - e.x, s.y - e.y), t: performance.now() });
}

function drawHand(h) {
  const p = h.pos.map(toScreen);
  const s = palm(p), u = Math.max(.75, Math.min(1.45, s / 120)), w = s * .085;
  const c = live && !document.body.classList.contains('pure') ? ON_VIDEO : ON_LIGHT;
  const flash = Math.max(...h.glow);
  const path = (ids) => { g.beginPath(); ids.forEach((i, k) => (k ? g.lineTo(p[i].x, p[i].y) : g.moveTo(p[i].x, p[i].y))); };
  g.globalAlpha = h.alpha;
  g.lineCap = g.lineJoin = 'round';

  path(PALM); g.closePath();
  g.fillStyle = `rgba(${c.fill},${.1 + .16 * flash})`; g.fill();

  // 先描一层暗边，浅色衣服和背景上也看得清
  for (const [col, lw] of [[c.edge, 3.6], [c.line, 1.5]]) {
    g.strokeStyle = col; g.lineWidth = lw * u;
    for (const b of BONES) { path(b); g.stroke(); }
  }
  const dot = (i, r) => { g.beginPath(); g.arc(p[i].x, p[i].y, r * u, 0, 7); };
  p.forEach((_, i) => { if (i !== 4 && !TIPS.includes(i)) { dot(i, 2.3); g.fillStyle = c.line; g.fill(); } });
  for (const i of [4, ...TIPS]) {
    const heat = i === 4 ? flash : h.glow[TIPS.indexOf(i)];
    if (heat > .02) { dot(i, 5 + 9 * heat); g.fillStyle = `rgba(${c.fill},${.35 * heat})`; g.fill(); }
    dot(i, 4.2 + 1.6 * heat);
    g.fillStyle = heat > .3 ? c.hot : c.hole; g.fill();
    g.strokeStyle = heat > .3 ? '#fff' : c.line; g.lineWidth = 1.5 * u; g.stroke();
  }

  // 拇指靠近时，先拉出一条细线提示
  TIPS.forEach((t, i) => {
    const d = dist(p[4], p[t]) / s;
    if (d < .75 && d > .12 && h.active < 0 && !loveState.on) {
      g.globalAlpha = h.alpha * (1 - d / .75);
      g.strokeStyle = c.hot; g.lineWidth = 1.2 * u;
      g.beginPath(); g.moveTo(p[4].x, p[4].y); g.lineTo(p[t].x, p[t].y); g.stroke();
      g.globalAlpha = h.alpha;
    }
  });
  if (!loveState.on) drawLabels(h, p, s, w, c);
  g.globalAlpha = 1;
}

function drawLabels(h, p, s, w, c) {
  const fs = Math.max(11, Math.min(13, s * .075)), hh = fs * 1.85, video = c === ON_VIDEO;
  g.font = `500 ${fs}px -apple-system, "SF Pro Text", "PingFang SC", "Microsoft YaHei", sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const done = [];
  TIPS.map((t, i) => ({ t, i })).sort((a, b) => p[b.t].y - p[a.t].y).forEach(({ t, i }) => {
    let text = cfg.phrases[h.side * 4 + i].text;
    if (!text) return;
    if (text.length > 16) text = text.slice(0, 15) + '…';
    const a = p[t - 1], b = p[t], l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const bw = g.measureText(text).width + fs * 1.5;
    const x = b.x + (b.x - a.x) / l * w * 2.4;
    let y = b.y - Math.max(.5, Math.abs(b.y - a.y) / l) * w * 2.8 - hh * .5; // 总放在指尖上方，不挡触碰点
    for (let n = 0; n < 4; n++) {
      const hit = done.find((o) => Math.abs(o.x - x) < (o.bw + bw) / 2 + 4 && Math.abs(o.y - y) < hh + 4);
      if (!hit) break;
      y = hit.y - hh - 5;
    }
    done.push({ x, y, bw });
    const hot = h.active === i || h.glow[i] > .35;
    // 画面上用半透明深色底，纯净背景上用几乎看不见的白底
    g.fillStyle = hot ? '#d81b66' : video ? 'rgba(28,20,24,.58)' : 'rgba(255,255,255,.86)';
    g.beginPath(); g.roundRect(x - bw / 2, y - hh / 2, bw, hh, hh / 2); g.fill();
    g.fillStyle = hot || video ? '#fff' : '#6e6e73';
    g.fillText(text, x, y + fs * .04);
  });
}

let prev = performance.now();
function draw(now) {
  requestAnimationFrame(draw);
  const dt = Math.min(50, now - prev) / 16.67;
  prev = now;
  if (!live && document.body.dataset.mode === 'intro') demo(now);
  g.clearRect(0, 0, W, H);
  sky?.draw(dt * .01667, skyView());
  drawHearts(dt * .01667, now);

  for (let n = hands.length - 1; n >= 0; n--) {
    const h = hands[n], gone = now - h.seen > 220;
    // 比心时骨骼淡下去，把画面让给爱心
    const full = loveState.on && live ? .35 : 1;
    h.alpha = gone ? Math.max(0, h.alpha - .12 * dt) : h.alpha < full ? Math.min(full, h.alpha + .14 * dt) : Math.max(full, h.alpha - .14 * dt);
    if (gone && h.alpha === 0) { hands.splice(n, 1); continue; }
    if (!demoHands.includes(h)) {
      // 动得快就紧跟，静止时才平滑，既不抖也不拖
      const s = palm(h.raw);
      h.pos.forEach((q, i) => {
        const r = h.raw[i], a = Math.min(1, (.45 + dist(q, r) / s * 8) * dt);
        q.x += (r.x - q.x) * a; q.y += (r.y - q.y) * a; q.z += (r.z - q.z) * Math.min(1, .3 * dt);
      });
    }
    h.glow = h.glow.map((v, i) => (h.active === i ? Math.max(v - .02 * dt, .5) : Math.max(0, v - .06 * dt)));
    drawHand(h);
  }

  for (let n = rings.length - 1; n >= 0; n--) {
    const r = rings[n], t = (now - r.t) / 650;
    if (t >= 1) { rings.splice(n, 1); continue; }
    const e = 1 - (1 - Math.max(0, t)) ** 3;
    g.globalAlpha = 1 - e;
    g.strokeStyle = '#ff5c9a'; g.lineWidth = .75 + (1 - e);
    g.beginPath(); g.arc(r.x, r.y, r.r * (.08 + .4 * e), 0, 7); g.stroke();
  }
  g.globalAlpha = 1;
}

/* ---------- 启动 ---------- */
sprites = HEART_COLORS.map((c) => Array.from({ length: SOFT }, (_, k) => heartSprite(c, k / (SOFT - 1))));
startTracker();
renderDock();
renderSettings();
loadVoices();
speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
Promise.all(ALL.map((i) => clipStore('readonly', (s) => s.get(i))))
  .then((all) => { all.forEach((b, i) => { rawClips[i] = b || null; }); if (all.some(Boolean)) { all.forEach((_, i) => decodeClip(i).catch(() => {})); renderDock(); renderSettings(); } })
  .catch(() => {});
requestAnimationFrame(draw);
