import { toEntry } from './har.js';

let tabId = null;
let status = 'idle'; // idle | recording | paused | detached
let recs = [], live = new Map(), reqX = {}, resX = {}, meta = {}, startedAt = null, lastTab = null, bytes = 0, skipped = 0;

// Static assets bloat the HAR and never carry session data worth inspecting.
const SKIP = new Set(['Image', 'Font', 'Stylesheet', 'Media']);
const len = v => (typeof v === 'string' ? v.length : v ? JSON.stringify(v).length : 0);

const cdp = (method, params) => chrome.debugger.sendCommand({ tabId }, method, params);

const STORAGE_JS = `(() => { try {
  return JSON.stringify({ origin: location.origin, localStorage: { ...localStorage }, sessionStorage: { ...sessionStorage } });
} catch { return null; } })()`;

async function fillPost(r) {
  if (!r.request.hasPostData || r.postData != null) return;
  try { r.postData = (await cdp('Network.getRequestPostData', { requestId: r.id })).postData; bytes += len(r.postData); } catch {}
}

chrome.debugger.onEvent.addListener(async (src, method, p) => {
  if (src.tabId !== tabId) return;
  const id = p.requestId;
  // ponytail: ExtraInfo is matched to redirect hops by arrival order; can misalign on cache hits, which is why cache is disabled
  if (method === 'Network.requestWillBeSentExtraInfo') return void (reqX[id] ??= []).push(p.headers);
  if (method === 'Network.responseReceivedExtraInfo') return void (resX[id] ??= []).push(p.headers);

  let r = live.get(id);
  if (method === 'Network.requestWillBeSent') {
    if (r && p.redirectResponse) { r.response = p.redirectResponse; r.endTs = p.timestamp; }
    else if (status !== 'recording') return; // paused: ignore new requests, but let in-flight ones finish
    else if (SKIP.has(p.type)) return void skipped++;
    r = { id, hop: r ? r.hop + 1 : 0, request: p.request, postData: p.request.postData, wallTime: p.wallTime, ts: p.timestamp, type: p.type };
    live.set(id, r);
    recs.push(r);
    bytes += len(p.request.url) + len(p.request.headers) + len(r.postData);
    return;
  }
  if (!r) return;
  if (method === 'Network.responseReceived') { r.response = p.response; r.type = p.type; bytes += len(p.response.headers); }
  else if (method === 'Network.loadingFailed') { r.endTs = p.timestamp; r.error = p.errorText; await fillPost(r); }
  else if (method === 'Network.loadingFinished') {
    r.endTs = p.timestamp;
    r.size = p.encodedDataLength;
    try { const b = await cdp('Network.getResponseBody', { requestId: id }); r.body = b.body; r.base64 = b.base64Encoded; bytes += len(b.body); } catch {}
    await fillPost(r);
  }
});

chrome.debugger.onDetach.addListener(src => {
  if (src.tabId === tabId && status !== 'idle') { status = 'detached'; badge(); }
});

const badge = () => chrome.action.setBadgeText({ text: { recording: 'REC', paused: '||', detached: '!' }[status] ?? '' });

const build = () => JSON.stringify({
  log: {
    version: '1.2',
    creator: { name: 'Observer', version: '1.0' },
    pages: [],
    entries: recs.map(r => toEntry({ ...r, reqExtra: reqX[r.id]?.[r.hop], resExtra: resX[r.id]?.[r.hop] })),
    ...meta,
  },
});

const handlers = {
  status() {},
  async start(msg) {
    if (status === 'recording' || status === 'paused') await chrome.debugger.detach({ tabId }).catch(() => {});
    recs = []; live = new Map(); reqX = {}; resX = {}; meta = {}; bytes = 0; skipped = 0; lastTab = null;
    tabId = msg.tabId;
    startedAt = Date.now();
    await chrome.debugger.attach({ tabId }, '1.3');
    await cdp('Network.enable', { maxPostDataSize: 1 << 24, maxResourceBufferSize: 50 << 20, maxTotalBufferSize: 500 << 20 });
    await cdp('Network.setCacheDisabled', { cacheDisabled: true });
    status = 'recording';
  },
  async reset() {
    if (status === 'recording' || status === 'paused') await chrome.debugger.detach({ tabId }).catch(() => {});
    recs = []; live = new Map(); reqX = {}; resX = {}; meta = {}; bytes = 0; skipped = 0; lastTab = null; startedAt = null; tabId = null;
    status = 'idle';
  },
  pause() { if (status === 'recording') status = 'paused'; },
  resume() { if (status === 'paused') status = 'recording'; },
  async finish() {
    if (status === 'recording' || status === 'paused') {
      meta._cookies = (await cdp('Network.getAllCookies').catch(() => ({}))).cookies ?? [];
      const ev = await cdp('Runtime.evaluate', { expression: STORAGE_JS, returnByValue: true }).catch(() => null);
      meta._storage = ev?.result?.value ? JSON.parse(ev.result.value) : null;
      await chrome.debugger.detach({ tabId }).catch(() => {});
    }
    status = 'idle';
    return { har: build() };
  },
};

chrome.runtime.onMessage.addListener((msg, _sender, send) => {
  Promise.resolve()
    .then(() => handlers[msg.cmd](msg))
    .then(res => ({ ...res }), e => ({ error: e.message }))
    .then(async res => {
      badge();
      // getTargets gives the tab's live url/title without needing the "tabs" permission
      const t = tabId != null && (await chrome.debugger.getTargets()).find(t => t.tabId === tabId);
      if (t) lastTab = { title: t.title, url: t.url };
      send({ ...res, status, count: recs.length, bytes, skipped, tab: lastTab, startedAt });
    });
  return true;
});
