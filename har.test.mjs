import assert from 'node:assert/strict';
import { toEntry, reqCookies, resCookies } from './har.js';

assert.deepEqual(reqCookies('sid=abc; theme=dark;x=a=b'), [
  { name: 'sid', value: 'abc' }, { name: 'theme', value: 'dark' }, { name: 'x', value: 'a=b' },
]);

const [c1, c2] = resCookies('sid=abc; Path=/; Domain=.ex.com; HttpOnly; Secure; SameSite=Lax\nlang=en; Expires=Wed, 21 Oct 2026 07:28:00 GMT');
assert.deepEqual(c1, { name: 'sid', value: 'abc', path: '/', domain: '.ex.com', httpOnly: true, secure: true, sameSite: 'Lax' });
assert.equal(c2.expires, '2026-10-21T07:28:00.000Z');

const e = toEntry({
  request: { method: 'POST', url: 'https://ex.com/login?next=%2Fhome', headers: { 'Content-Type': 'application/json' } },
  reqExtra: { cookie: 'sid=old', authorization: 'Bearer t0k' },
  response: { status: 302, statusText: 'Found', protocol: 'h2', mimeType: 'text/html', headers: { Location: '/home' } },
  resExtra: { 'set-cookie': 'sid=new; HttpOnly\ncsrf=z' },
  postData: '{"u":"a"}', wallTime: 1700000000, ts: 10, endTs: 10.25, size: 120, body: 'ok',
});
assert.equal(e.time, 250);
assert.deepEqual(e.request.queryString, [{ name: 'next', value: '/home' }]);
assert.deepEqual(e.request.cookies, [{ name: 'sid', value: 'old' }]);
assert.ok(e.request.headers.some(h => h.name === 'authorization' && h.value === 'Bearer t0k'));
assert.equal(e.request.postData.mimeType, 'application/json');
assert.deepEqual(e.response.cookies.map(c => c.name), ['sid', 'csrf']);
assert.equal(e.response.headers.filter(h => h.name === 'set-cookie').length, 2);
assert.equal(e.response.redirectURL, '/home');
console.log('ok');
