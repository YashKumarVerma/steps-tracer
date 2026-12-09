const lower = h => Object.fromEntries(Object.entries(h ?? {}).map(([k, v]) => [k.toLowerCase(), v]));

const toList = h => Object.entries(h).flatMap(([name, v]) => String(v).split('\n').map(value => ({ name, value })));

const splitPair = s => {
  const i = s.indexOf('=');
  return i < 0 ? ['', s] : [s.slice(0, i).trim(), s.slice(i + 1).trim()];
};

export const reqCookies = header => (header ? header.split(';') : [])
  .map(s => s.trim()).filter(Boolean)
  .map(s => { const [name, value] = splitPair(s); return { name, value }; });

export const resCookies = header => (header ? header.split('\n') : []).filter(Boolean).map(line => {
  const [nv, ...attrs] = line.split(';');
  const [name, value] = splitPair(nv);
  const c = { name, value };
  for (const a of attrs) {
    const [k, v] = splitPair(a.trim());
    const key = (k || v).toLowerCase();
    if (key === 'path') c.path = v;
    else if (key === 'domain') c.domain = v;
    else if (key === 'expires' && !isNaN(Date.parse(v))) c.expires = new Date(v).toISOString();
    else if (key === 'httponly') c.httpOnly = true;
    else if (key === 'secure') c.secure = true;
    else if (key === 'samesite') c.sameSite = v;
  }
  return c;
});

// r: one request hop as collected from CDP Network.* events, with reqExtra/resExtra = raw ExtraInfo headers
// (the ExtraInfo events are the only place Chrome exposes the real Cookie / Set-Cookie headers).
export function toEntry(r) {
  const rqh = { ...lower(r.request.headers), ...lower(r.reqExtra) };
  const rsh = { ...lower(r.response?.headers), ...lower(r.resExtra) };
  const time = r.endTs ? Math.max(0, (r.endTs - r.ts) * 1000) : 0;
  let queryString = [];
  try { queryString = [...new URL(r.request.url).searchParams].map(([name, value]) => ({ name, value })); } catch {}
  const httpVersion = r.response?.protocol ?? '';
  return {
    startedDateTime: new Date(r.wallTime * 1000).toISOString(),
    time,
    request: {
      method: r.request.method,
      url: r.request.url,
      httpVersion,
      headers: toList(rqh),
      cookies: reqCookies(rqh.cookie),
      queryString,
      ...(r.postData != null && { postData: { mimeType: rqh['content-type'] ?? '', text: r.postData } }),
      headersSize: -1,
      bodySize: r.postData?.length ?? 0,
    },
    response: {
      status: r.response?.status ?? 0,
      statusText: r.response?.statusText ?? '',
      httpVersion,
      headers: toList(rsh),
      cookies: resCookies(rsh['set-cookie']),
      content: {
        size: r.body?.length ?? 0,
        mimeType: r.response?.mimeType ?? rsh['content-type'] ?? '',
        ...(r.body != null && { text: r.body }),
        ...(r.base64 && { encoding: 'base64' }),
      },
      redirectURL: rsh.location ?? '',
      headersSize: -1,
      bodySize: r.size ?? -1,
      ...(r.error && { _error: r.error }),
    },
    cache: {},
    timings: { send: 0, wait: time, receive: 0 }, // ponytail: total time only; split from response.timing if a viewer needs the waterfall
    _resourceType: r.type,
  };
}
