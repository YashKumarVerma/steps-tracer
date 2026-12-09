const $ = id => document.getElementById(id);
let state = {};
let error = '';

function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  Object.assign(el, attrs);
  el.append(...kids.filter(k => k != null && k !== false));
  return el;
}

function ago(t) {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return s + 's';
  if (s < 3600) return Math.floor(s / 60) + 'm ' + (s % 60) + 's';
  return Math.floor(s / 3600) + 'h ' + Math.floor((s % 3600) / 60) + 'm';
}

const PILL = {
  idle: ['idle', 'Idle'],
  recording: ['bad rec', 'Recording'],
  paused: ['warn', 'Paused'],
  detached: ['bad', 'Detached'],
};

function render() {
  const { status = 'idle', count = 0, tab, startedAt } = state;
  const active = status === 'recording' || status === 'paused';
  const [cls, label] = PILL[status] ?? PILL.idle;
  $('pill').className = 'pill ' + cls;
  $('pill').textContent = label;

  const box = $('capture');
  box.replaceChildren(h('h2', { textContent: 'Capture' }));
  if (status === 'idle' && !count) {
    box.append(h('div', { className: 'empty', textContent: 'Not recording. Start captures this tab\'s requests, including cookies, auth headers and bodies.' }));
  } else {
    box.append(h('dl', {},
      h('dt', { textContent: 'Tab' }), h('dd', { textContent: tab?.title || '—', title: tab?.url ?? '' }),
      h('dt', { textContent: 'URL' }), h('dd', { textContent: tab?.url || '—', title: tab?.url ?? '' }),
      h('dt', { textContent: 'Elapsed' }), h('dd', { textContent: startedAt ? ago(startedAt) : '—' }),
      h('dt', { textContent: 'Requests' }), h('dd', { textContent: String(count) }),
    ));
    if (status === 'detached') box.append(h('div', { className: 'err', textContent: 'Debugger detached (tab closed or the infobar was dismissed). Captured requests can still be downloaded.' }));
    if (status === 'idle') box.append(h('div', { className: 'meta', textContent: 'Finished. Download again or start a new capture.' }));
  }
  if (error) box.append(h('div', { className: 'err', textContent: error }));

  $('reset').hidden = !active && !count && status === 'idle';
  $('reset').textContent = confirmReset ? 'Discard?' : 'Reset';
  $('toggle').hidden = !active;
  $('toggle').textContent = status === 'paused' ? 'Resume' : 'Pause';
  $('start').hidden = active;
  $('start').textContent = count ? 'New' : 'Start';
  $('finish').hidden = !count;
  $('finish').textContent = active ? 'Finish' : 'Download';
  $('updated').textContent = 'Updated ' + new Date().toLocaleTimeString();
}

async function send(cmd, extra) {
  state = await chrome.runtime.sendMessage({ cmd, ...extra });
  if (cmd !== 'status') error = state.error ?? '';
  render();
  return state;
}

$('start').onclick = async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  send('start', { tabId: tab.id });
};

// Two-click confirm instead of confirm(): a native dialog closes the popup.
let confirmReset = false;
$('reset').onclick = () => {
  if (!confirmReset) {
    confirmReset = true;
    render();
    setTimeout(() => { confirmReset = false; render(); }, 3000);
    return;
  }
  confirmReset = false;
  error = '';
  send('reset');
};

$('toggle').onclick =() => send(state.status === 'paused' ? 'resume' : 'pause');

$('finish').onclick = async () => {
  const b = $('finish');
  b.disabled = true;
  const { har } = await send('finish');
  b.disabled = false;
  if (!har) return;
  const url = URL.createObjectURL(new Blob([har], { type: 'application/json' }));
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  await chrome.downloads.download({ url, filename: `capture-${stamp}.har` });
};

send('status');
setInterval(() => send('status'), 1000);
