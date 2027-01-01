// 后台线程：只管识别，不占用画面渲染
// 识别库和模型都放在 vendor 里，不依赖外站
let LIB, MODEL;
let landmarker = null, segmenter = null, lastTs = 0;

// 识别库会定时向 Google 发送用量统计。这里只放行网页自己的文件，其他请求一律拦掉
const realFetch = self.fetch.bind(self);
self.fetch = (req, opt) => {
  const url = String(req?.url ?? req);
  return url.startsWith(LIB) || url.startsWith('blob:') || url.startsWith('data:') ? realFetch(req, opt) : Promise.reject(new TypeError('blocked'));
};

async function fetchModel() {
  let cache = null;
  try { cache = await caches.open('fingertalk-model'); } catch {} // 有的浏览器环境不给用缓存
  const hit = await cache?.match(MODEL);
  if (hit) return new Uint8Array(await hit.arrayBuffer());
  const res = await fetch(MODEL);
  if (!res.ok) throw new Error('model ' + res.status);
  const total = +res.headers.get('content-length') || 7819105;
  const chunks = [];
  let got = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); got += value.length;
    postMessage({ type: 'progress', pct: Math.min(99, Math.round(got / total * 100)) });
  }
  const buf = new Uint8Array(await new Blob(chunks).arrayBuffer());
  cache?.put(MODEL, new Response(buf)).catch(() => {});
  return buf;
}

function drawnHand() {
  const c = new OffscreenCanvas(640, 360), g = c.getContext('2d');
  g.fillStyle = '#8b9299'; g.fillRect(0, 0, 640, 360);
  g.translate(320, 285); g.scale(110, 110);
  g.lineCap = g.lineJoin = 'round';
  const fingers = [[[-.2, -.1], [-.5, -.45], [-.78, -.85], .27], [[-.3, -.9], [-.38, -1.3], [-.46, -1.75], .24],
    [[-.06, -.95], [-.08, -1.4], [-.1, -1.92], .25], [[.17, -.92], [.21, -1.3], [.27, -1.76], .24], [[.37, -.8], [.47, -1.08], [.58, -1.42], .2]];
  const skin = (dw, col) => {
    g.strokeStyle = g.fillStyle = col;
    g.lineWidth = .25 + dw;
    g.beginPath(); g.moveTo(-.18, .6); g.lineTo(-.2, 0); g.lineTo(-.3, -.85); g.lineTo(.35, -.78); g.lineTo(.22, 0); g.lineTo(.18, .6); g.closePath(); g.fill(); g.stroke();
    for (const [a, b, d, w] of fingers) { g.lineWidth = w + dw; g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.lineTo(...d); g.stroke(); }
  };
  skin(.04, '#b77f63'); skin(0, '#e3b295');
  return c;
}

async function init(numHands, base) {
  LIB = base; MODEL = base + '/hand_landmarker.task';
  const [{ HandLandmarker, ImageSegmenter, FilesetResolver }, model] = await Promise.all([import(LIB + '/vision_bundle.mjs'), fetchModel()]);
  const files = await FilesetResolver.forVisionTasks(LIB, true);
  const make = (delegate) => HandLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetBuffer: model.slice(), delegate },
    runningMode: 'VIDEO', numHands,
    minHandDetectionConfidence: 0.5, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5,
  });
  landmarker = await make('GPU').catch(async () => { self.ModuleFactory = (await import(LIB + '/vision_wasm_module_internal.js')).default; return make('CPU'); });
  // 用画出来的手空跑几帧，把两级模型的着色器都提前编译好，第一次伸手就不会卡
  const c = drawnHand();
  let found = 0;
  for (let i = 0; i < 4; i++) found = landmarker.detectForVideo(c, lastTs = Math.max(lastTs + 1, performance.now())).landmarks.length;
  postMessage({ type: 'ready', warmed: found > 0 });
  // 人物轮廓：手已经能用了再加载，烟花靠它躲到人背后。加载失败也不影响别的
  try {
    const person = new Uint8Array(await (await fetch(LIB + '/selfie_segmenter.tflite')).arrayBuffer());
    const makeSeg = (delegate) => ImageSegmenter.createFromOptions(files, {
      baseOptions: { modelAssetBuffer: person.slice(), delegate }, runningMode: 'VIDEO', outputConfidenceMasks: true, outputCategoryMask: false,
    });
    // 识别库每建一个模型就会用掉这个入口，同一线程再建要重新放回去
    const { default: factory } = await import(LIB + '/vision_wasm_module_internal.js');
    const refill = () => { self.ModuleFactory = factory; };
    refill();
    const seg = await makeSeg('GPU').catch(() => { refill(); return makeSeg('CPU'); });
    seg.segmentForVideo(c, lastTs = Math.max(lastTs + 1, performance.now()), () => {});
    segmenter = seg;
  } catch (e) { console.warn('segmenter', e); }
}

onmessage = async ({ data }) => {
  if (data.type === 'init') return init(data.numHands, data.base).catch((e) => postMessage({ type: 'fail', message: String(e) }));
  if (data.type === 'hands') return landmarker?.setOptions({ numHands: data.numHands });
  let landmarks = [], world = [], sides = [];
  const t0 = performance.now();
  try {
    lastTs = Math.max(lastTs + 1, performance.now());
    const res = landmarker.detectForVideo(data.frame, lastTs);
    landmarks = res.landmarks;
    world = res.worldLandmarks;
    // 正数是右手，负数是左手，绝对值是把握程度。送进去的是没有镜像的原始画面，模型给的就是真实左右（用照片核对过）
    sides = (res.handedness ?? res.handednesses).map(([c]) => (c.categoryName === 'Right' ? 1 : -1) * c.score);
  } catch {}
  postMessage({ type: 'result', landmarks, world, sides, ms: performance.now() - t0 });
  if (data.mask && segmenter) {
    try {
      segmenter.segmentForVideo(data.frame, lastTs, (res) => {
        const m = res.confidenceMasks?.at(-1);
        if (!m) return;
        const f = m.getAsFloat32Array(), u = new Uint8Array(f.length);
        for (let i = 0; i < f.length; i++) u[i] = f[i] * 255;
        postMessage({ type: 'mask', mask: u, w: m.width, h: m.height, ms: performance.now() - t0 }, [u.buffer]);
      });
    } catch {}
  }
  data.frame.close();
};
