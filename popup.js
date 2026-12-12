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

// Strip characters that are illegal in filenames on Windows/macOS, and leading dots (hidden files / path tricks).
const safeName = s => s.replace(/[\\/:*?"<>|\x00-\x1f]+/g, '-').replace(/^[.\s]+|[.\s]+$/g, '').replace(/\.har$/i, '').slice(0, 120);

function defaultName(tab, startedAt) {
  let host = '';
  try { host = new URL(tab?.url).hostname; } catch {}
  const stamp = new Date(startedAt ?? Date.now()).toISOString().slice(0, 16).replace(/[:T]/g, '-');
  return [host || 'capture', stamp].join('-');
}

const fmtBytes = n => n < 1024 ? n + ' B' : n < 1 << 20 ? (n / 1024).toFixed(1) + ' KB' : (n / (1 << 20)).toFixed(1) + ' MB';

const PILL = {
  idle: ['idle', 'Ready'],
  recording: ['bad rec', 'Recording'],
  paused: ['warn', 'Paused'],
  detached: ['bad', 'Stopped'],
};

function render() {
  const { status = 'idle', count = 0, tab, startedAt } = state;
  const active = status === 'recording' || status === 'paused';
  const [cls, label] = PILL[status] ?? PILL.idle;
  $('pill').className = 'pill ' + cls;
  $('pill').textContent = label;

  const box = $('capture');
  box.replaceChildren();
  if (status === 'idle' && !count) {
    box.append(
      h('div', { textContent: 'Press Start, then use this tab as you normally would. Everything you do is saved into a file you can send to your developer.' }),
      h('div', { className: 'meta', textContent: 'The file includes your login, so only share it with people you trust.' }),
    );
  } else {
    box.append(h('dl', {},
      h('dt', { textContent: 'Page' }), h('dd', { textContent: tab?.title || '—', title: tab?.url ?? '' }),
      h('dt', { textContent: 'Time' }), h('dd', { textContent: startedAt ? ago(startedAt) : '—' }),
      h('dt', { textContent: 'Steps saved' }), h('dd', { textContent: String(count) }),
      h('dt', { textContent: 'File size' }), h('dd', { textContent: 'about ' + fmtBytes(state.bytes ?? 0) }),
    ));
    if (status === 'detached') box.append(h('div', { className: 'err', textContent: 'Recording stopped because the tab or the grey bar at the top of the page was closed. You can still download what was saved.' }));
    if (status === 'idle') box.append(h('div', { className: 'meta', textContent: 'Done. Download the file, or press New to record again.' }));
  }
  if (error) box.append(h('div', { className: 'err', textContent: error }));

  $('save').hidden = !count;
  if (count && !$('name').value) $('name').value = defaultName(tab, startedAt);
  if (!count) $('name').value = '';
  $('reset').hidden = !active && !count && status === 'idle';
  $('reset').textContent = confirmReset ? 'Sure?' : 'Discard';
  $('toggle').hidden = !active;
  $('toggle').textContent = status === 'paused' ? 'Resume' : 'Pause';
  $('start').hidden = active;
  $('start').textContent = count ? 'New' : 'Start';
  $('finish').hidden = !count;
  $('finish').textContent = active ? 'Stop & save' : 'Download';
}

function friendly(e) {
  if (!e) return '';
  if (/another debugger|already attached/i.test(e)) return 'Close the developer tools on this tab, then press Start again.';
  if (/cannot (access|attach)|chrome:\/\/|chrome-extension:|webstore/i.test(e)) return 'This page can\'t be recorded. Open a normal website and press Start again.';
  return 'Something went wrong: ' + e;
}

async function send(cmd, extra) {
  state = await chrome.runtime.sendMessage({ cmd, ...extra });
  if (cmd !== 'status') error = friendly(state.error);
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

$('name').addEventListener('keydown', e => { if (e.key === 'Enter' && state.count) $('finish').click(); });

$('toggle').onclick = () => send(state.status === 'paused' ? 'resume' : 'pause');

$('finish').onclick = async () => {
  const b = $('finish');
  b.disabled = true;
  const { har } = await send('finish');
  b.disabled = false;
  if (!har) return;
  const url = URL.createObjectURL(new Blob([har], { type: 'application/json' }));
  const name = safeName($('name').value) || defaultName(state.tab, state.startedAt);
  await chrome.downloads.download({ url, filename: `${name}.har`, conflictAction: 'uniquify' });
};

send('status');
setInterval(() => send('status'), 1000);
