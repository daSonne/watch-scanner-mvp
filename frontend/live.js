'use strict';
const $ = (id) => document.getElementById(id);
const stored = (key) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
function save(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* session only */
  }
}
let ar = (stored('luqta.lang') || navigator.language).startsWith('ar');
const t = (key) => window.LUQTA_STRINGS[key]?.[ar ? 1 : 0] || key;
const show = (id, yes) => {
  $(id).hidden = !yes;
};
const text = (id, str) => {
  $(id).textContent = str;
};
function error(message) {
  text('error', message);
  show('error', !!message);
}
let health = null,
  passcode = stored('watchScanner.passcode') || '';
let phase = 'dial',
  shots = {},
  result = null,
  request = null;
const finder = new Viewfinder(render, error, t);

function translate() {
  document.documentElement.lang = ar ? 'ar' : 'en';
  document.documentElement.dir = ar ? 'rtl' : 'ltr';
  text('language', ar ? 'EN' : 'عربي');
  $('language').lang = ar ? 'en' : 'ar';
  document.querySelectorAll('[data-i]').forEach((el) => {
    el.textContent = t(el.dataset.i);
  });
  document
    .querySelectorAll('[data-label]')
    .forEach((el) => el.setAttribute('aria-label', t(el.dataset.label)));
  $('ask').placeholder = t('optional');
  render();
}
$('language').onclick = () => {
  ar = !ar;
  save('luqta.lang', ar ? 'ar' : 'en');
  translate();
};

function mode() {
  if (!health) return 'offline';
  if (health.scan_mode === 'mock') return 'demo';
  return health.scan_mode === 'vision_api' && health.gemini_configured ? 'live' : 'unavailable';
}
async function connect(initial = false) {
  try {
    const response = await fetch('/api/health', { cache: 'no-store' });
    if (!response.ok) throw new Error();
    health = await response.json();
    if (initial && !stored('luqta.currency') && !$('ask').value) {
      $('currency').value = health.default_currency || 'SAR';
    }
  } catch {
    health = null;
  }
  render();
}
$('currency').value = stored('luqta.currency') || 'SAR';
$('currency').onchange = () => {
  save('luqta.currency', $('currency').value);
  $('ask').value = '';
};
function settings() {
  if (!$('settings').open) $('settings').showModal();
  connect();
}
$('mode').onclick = $('options').onclick = settings;
document.querySelectorAll('[data-close]').forEach((btn) => {
  btn.onclick = () => btn.closest('dialog').close();
});
$('unlock').onclick = () => {
  passcode = $('code').value.trim();
  save('watchScanner.passcode', passcode);
  $('code').value = '';
  $('settings').close();
  error('');
};
$('suggest').onchange = () => {
  finder.suggest = $('suggest').checked;
  save('luqta.suggest', String(finder.suggest));
  if (!finder.box) finder.clear();
};
finder.suggest = $('suggest').checked = stored('luqta.suggest') !== 'false';

function render() {
  const kind = mode(),
    s = finder.source;
  const capture = phase === 'dial' || phase === 'back';
  const back = phase === 'back',
    done = phase === 'result',
    busy = phase === 'busy';
  finder.canSelect = capture;
  finder.busy = busy;
  finder.hasResult = done;
  finder.price =
    done && !shots.back && result?.verdict !== 'RETAKE'
      ? (result.is_mock ? t('demo') + ' · ' : '') + '≈ ' + result.currency + ' ' + range()
      : '';
  const savedView = !!shots.dial && !capture && (!finder.box || !!shots.back);
  show('evidence', savedView);
  if (savedView && $('savedView').src !== $('dialThumb').src) $('savedView').src = $('dialThumb').src;
  finder.label =
    done && result && !shots.back && !result.is_mock && result.verdict !== 'RETAKE'
      ? result.brand
      : t(back ? 'backStep' : 'focus');
  text('mode', t(kind));
  $('mode').classList.toggle('live', kind === 'live');
  text(
    'config',
    kind === 'live'
      ? 'Gemini · ' + health.gemini_model + ' — ' + t('liveNote')
      : t(kind === 'demo' ? 'mockConfig' : kind === 'offline' ? 'noServer' : 'noKey'),
  );
  show('auth', health?.passcode_required);
  text(
    'sourceLabel',
    t(
      s === 'camera'
        ? 'on'
        : s === 'photo'
          ? 'photo'
          : s === 'off'
            ? 'off'
            : s === 'sample'
              ? finder.video.paused
                ? 'playSample'
                : 'pauseSample'
              : finder.video.paused
                ? 'play'
                : 'pause',
    ),
  );
  $('source')
    .querySelector('use')
    .setAttribute('href', s === 'camera' ? '#i-close' : s === 'photo' ? '#i-photo' : '#i-clip');
  $('source').disabled = s === 'photo' || s === 'off';
  $('camera')
    .querySelector('use')
    .setAttribute('href', s === 'camera' ? '#i-swap' : '#i-camera');
  $('camera').querySelector('span').textContent = t(s === 'camera' ? 'swap' : 'openCamera');
  show('camera', capture);
  show('stageMessage', !finder.ready);
  text('stageMessage', t(s === 'camera' ? 'starting' : 'missing'));
  show('reset', !capture || !!finder.box || finder.lost || back);
  show('pricing', !back && !done && !busy);
  show('snapRow', capture);
  show('skip', back);
  show('review', phase === 'review');
  show('confirm', phase === 'review' || busy);
  show('output', done);
  show('liveReadout', done);
  show('backThumb', !!shots.back);
  $('focus').disabled = !finder.ready;
  $('shutter').disabled = !finder.ready || finder.lost;
  text('focusLabel', t(finder.box || finder.lost ? 'clear' : 'center'));
  text('extraLabel', t(shots.back ? 'removeBack' : 'back'));
  text('tip', t(back ? 'backTip' : 'tip'));
  text(
    'privacy',
    t(
      kind === 'demo'
        ? 'demoNote'
        : kind === 'live'
          ? 'liveNote'
          : kind === 'offline'
            ? 'noServer'
            : 'noKey',
    ),
  );
  text(
    'analyze',
    t(busy ? 'cancel' : kind === 'demo' ? 'demoScan' : kind === 'live' ? 'analyze' : 'config'),
  );
  const active = finder.box || finder.source === 'photo';
  let title = !finder.ready
    ? s === 'camera'
      ? 'starting'
      : 'missing'
    : finder.lost
      ? 'lost'
      : back
        ? 'turn'
        : active
          ? 'snap'
          : 'ready';
  let eyebrow = back
    ? 'backStep'
    : s === 'sample'
      ? 'sampleView'
      : s === 'camera'
        ? 'cameraView'
        : s === 'off'
          ? 'off'
          : 'imported';
  if (phase === 'review' || busy) {
    title = busy ? 'busy' : 'review';
    eyebrow = shots.back ? 'views' : 'oneView';
  }
  text('phase', t(eyebrow));
  text('hint', t(title));
  if (done) displayResult();
  finder.paint();
}

function clearRequest() {
  request?.abort();
  request = null;
}
function reset(clearPrice = true) {
  clearRequest();
  if (clearPrice) $('ask').value = '';
  shots = {};
  result = null;
  phase = 'dial';
  $('savedView').removeAttribute('src');
  $('dialThumb').removeAttribute('src');
  $('backThumb').removeAttribute('src');
  error('');
  finder.clear();
  render();
}
$('reset').onclick = $('next').onclick = () => reset();
$('redo').onclick = () => reset(false);
$('replay').onclick = () => {
  $('settings').close();
  reset();
  finder.open('sample');
};
$('camera').onclick = () => {
  error('');
  finder.facing =
    finder.source === 'camera' && finder.facing === 'environment' ? 'user' : 'environment';
  finder.open('camera');
};
$('source').onclick = async () => {
  if (finder.source === 'camera') {
    finder.closeMedia();
    finder.source = 'off';
    render();
  } else if (finder.video.paused) {
    try {
      await finder.video.play();
    } catch {
      error(t('badFile'));
    }
  } else finder.video.pause();
};
function releaseCamera() {
  if (finder.source === 'camera') {
    finder.closeMedia();
    finder.source = 'off';
  } else finder.video.pause();
  render();
}
window.addEventListener('pagehide', releaseCamera);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) releaseCamera();
});
$('import').onclick = () => $('file').click();
$('file').onchange = () => {
  const file = $('file').files[0];
  if (!file) return;
  $('file').value = '';
  error('');
  finder.open(file.type.startsWith('video/') ? 'clip' : 'photo', file);
};
$('focus').onclick = () => {
  if (!finder.box && !finder.lost) return finder.select(finder.at(0.5, 0.5));
  finder.clear();
  error('');
  render();
};
$('shutter').onclick = () => {
  if (
    !finder.ready ||
    finder.lost ||
    !finder.canSelect ||
    (finder.source !== 'photo' && finder.video.readyState < 2)
  )
    return;
  if (!finder.box && finder.candidates.length && finder.source !== 'photo') {
    // A tray must have an explicit selection, never silently pick the first dial.
    error(t('ready'));
    return;
  }
  const key = phase;
  if (finder.box && finder.source !== 'photo') {
    // Require a final match at the instant of exposure, even on a slow phone.
    const now = finder.tracker.update(finder.pixels());
    if (now.lost) {
      finder.clear(true);
      render();
      return;
    }
    finder.box = now.box;
  }
  const shot = finder.capture();
  shots[key] = shot;
  $(key + 'Thumb').src = shot.toDataURL('image/jpeg', 0.76);
  phase = 'review';
  finder.candidates = [];
  finder.epoch++;
  error(Math.min(shot.width, shot.height) < 250 && finder.source !== 'sample' ? t('small') : '');
  render();
};
$('extra').onclick = () => {
  if (shots.back) {
    delete shots.back;
    $('backThumb').removeAttribute('src');
  } else {
    phase = 'back';
    if (finder.source === 'photo' || finder.source === 'sample') {
      finder.closeMedia();
      finder.source = 'off';
    }
  }
  finder.clear();
  error('');
  render();
};
$('skip').onclick = () => {
  phase = 'review';
  finder.clear();
  error('');
  render();
};
function jpeg(canvas) {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error(t('badFile')))), 'image/jpeg', 0.92),
  );
}

async function analyze() {
  if (phase === 'busy') {
    clearRequest();
    phase = 'review';
    error(t('cancelled'));
    render();
    return;
  }
  if (phase !== 'review' || !shots.dial) return;
  if (mode() === 'offline' || mode() === 'unavailable') {
    await connect();
    if (!['demo', 'live'].includes(mode())) settings();
    return;
  }
  if (!$('ask').checkValidity()) {
    error(t('badPrice'));
    return;
  }
  if (health.passcode_required && !passcode) {
    error(t('needPass'));
    settings();
    return;
  }
  const controller = new AbortController();
  request = controller;
  const timeout = setTimeout(() => controller.abort(), 105000);
  const activeMode = mode();
  const savedShots = shots;
  error('');
  phase = 'busy';
  render();
  try {
    const form = new FormData();
    form.append('currency', $('currency').value);
    if ($('ask').value) form.append('asking_price', $('ask').value);
    form.append('dial_photo', await jpeg(savedShots.dial), 'dial.jpg');
    if (savedShots.back) form.append('caseback_photo', await jpeg(savedShots.back), 'back.jpg');
    if (request !== controller) return;
    const response = await fetch('/api/scan', {
      method: 'POST',
      body: form,
      signal: controller.signal,
      headers: {
        'X-Scan-Mode': activeMode === 'demo' ? 'mock' : 'vision_api',
        ...(passcode ? { 'X-App-Passcode': passcode } : {}),
      },
    });
    const item = await response.json();
    if (request !== controller) return;
    if (response.status === 401) {
      settings();
      throw new Error(t('needPass'));
    }
    if (response.status === 409) {
      await connect();
      throw new Error(t('config'));
    }
    if (!response.ok) throw new Error(typeof item.detail === 'string' ? item.detail : t('retry'));
    if (typeof item.is_mock !== 'boolean' || item.is_mock !== (activeMode === 'demo'))
      throw new Error(t('retry'));
    result = item;
    phase = 'result';
  } catch (err) {
    if (request !== controller) return;
    error(
      controller.signal.aborted
        ? t('wait')
        : err instanceof TypeError
          ? t('noServer')
          : err.message || t('retry'),
    );
    phase = 'review';
  } finally {
    clearTimeout(timeout);
    if (request === controller) {
      request = null;
      render();
    }
  }
}
$('analyze').onclick = analyze;

function amount(n) {
  if (n == null) return '—';
  return Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
}
function money(n) {
  return n == null ? '—' : result.currency + ' ' + amount(n);
}
function range() {
  return result.verdict === 'RETAKE'
    ? '—'
    : amount(result.resale_working_min) + '–' + amount(result.resale_working_max);
}
function basis() {
  return result.is_mock
    ? t('demo')
    : result.pricing_basis === 'unavailable'
      ? t('RETAKE')
      : t(result.pricing_basis);
}
function displayResult() {
  const r = result;
  const title = [r.brand, r.model].filter(Boolean).join(' ');
  text('phase', basis() + ' · ' + r.currency);
  text('hint', r.verdict === 'RETAKE' ? t('noEvidence') : t(r.verdict));
  text('readName', title.replace(/\s+\(Cal\..*$/, ''));
  text('readBasis', basis() + ' · ' + r.currency);
  text('rAsk', amount(r.asking_price));
  text('rRange', range());
  text('rProfit', amount(r.estimated_net_profit_working));
  $('rProfit').className =
    r.estimated_net_profit_working > 0
      ? 'positive'
      : r.estimated_net_profit_working < 0
        ? 'negative'
        : '';
  text(
    'wear',
    r.is_mock ? t('demoNote') : r.visible_condition || r.uncertainty_note || t('authWarning'),
  );
}
$('details').onclick = () => {
  const r = result;
  if (!r) return;
  const root = $('reportBody');
  root.replaceChildren();
  function add(tag, value, host = root) {
    const el = document.createElement(tag);
    el.textContent = value;
    host.append(el);
    return el;
  }
  function row(key, value) {
    const el = add('div', '');
    el.className = 'option';
    add('span', t(key), el);
    add('strong', value, el).dir = 'ltr';
  }
  add('h3', [r.brand, r.model].join(' ')).dir = 'auto';
  add('small', [r.era, basis(), r.model_used].filter(Boolean).join(' · '));
  add(
    'p',
    r.is_mock ? t('demoNote') : r.pricing_basis === 'ai_estimate' ? t('aiWarning') : r.comps_source,
  );
  if (r.verdict !== 'RETAKE') {
    row('resale', r.currency + ' ' + range());
    row('ask', r.asking_price == null ? t('notSet') : money(r.asking_price));
    row('fees', money(r.marketplace_fee_amount));
    row('reserve', money(r.repair_buffer));
    row('net', money(r.estimated_net_profit_working));
    row('max', money(r.walk_away_price));
    add('p', t('working'));
  }
  if (r.visible_condition) {
    add('h3', t('visual'));
    add('p', r.visible_condition).dir = 'auto';
  }
  add('p', t('authWarning'));
  if (r.uncertainty_note) add('p', r.uncertainty_note).dir = 'auto';
  if (r.inspection_checklist?.length) {
    add('h3', t('inspect'));
    const list = add('ul', '');
    r.inspection_checklist.forEach((step) => {
      add('li', step, list).dir = 'auto';
    });
  }
  if (r.ebay_query && !r.is_mock) {
    const link = add('a', t('search'));
    link.href =
      'https://www.ebay.com/sch/i.html?LH_Sold=1&LH_Complete=1&_nkw=' +
      encodeURIComponent(r.ebay_query);
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  }
  $('full').href = 'studio.html#scan=' + encodeURIComponent(r.scan_id);
  $('report').showModal();
};
translate();
finder.open('sample');
connect(true);
