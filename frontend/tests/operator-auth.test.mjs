import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { operatorAccess } from '../src/lib/operator-auth.ts';

const credentials = { username: 'operator', password: 'synthetic-private-password-for-tests' };
const authorization = `Basic ${Buffer.from(`${credentials.username}:${credentials.password}`).toString('base64')}`;

test('the documented private setup fails closed until operator secrets are supplied', () => {
  const template = parseEnv(readFileSync(new URL('../.env.example', import.meta.url), 'utf8'));
  const names = [...Object.keys(template), 'VERCEL_ENV'];
  const previous = Object.fromEntries(names.map(name => [name, process.env[name]]));
  try {
    Object.assign(process.env, template, { VERCEL_ENV: 'production' });
    const request = new Request('https://private.example/runs');
    assert.equal(operatorAccess(request).status, 503);
    process.env.OPERATOR_AUTH_USER = credentials.username;
    process.env.OPERATOR_AUTH_PASSWORD = credentials.password;
    assert.equal(operatorAccess(request).status, 401);
    assert.equal(operatorAccess(new Request(request.url, { headers: { authorization } })), null);
  } finally {
    for (const name of names) {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    }
  }
});

test('operator authentication fails closed for missing or weak configuration', () => {
  for (const config of [{}, { username: 'operator', password: 'short' }, { ...credentials, username: 'bad:user' }]) {
    const response = operatorAccess(new Request('http://localhost/runs'), config);
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
});

test('pages and sensitive paths require valid Basic authentication', () => {
  for (const path of ['/', '/runs', '/settings', '/api/v1/runs', '/api/v1/policies', '/api/v1/runs/id/stt-review/audio', '/_next/static/test.js']) {
    for (const value of ['', 'Bearer synthetic', 'Basic !!!!', 'Basic Og==', `Basic ${Buffer.from('operator:wrong').toString('base64')}`]) {
      const response = operatorAccess(new Request(`https://private.example${path}`, { headers: { authorization: value } }), credentials);
      assert.equal(response.status, 401);
      assert.match(response.headers.get('www-authenticate'), /^Basic /);
      assert.equal(response.headers.get('cache-control'), 'no-store');
    }
    assert.equal(operatorAccess(new Request(`https://private.example${path}`, { headers: { authorization } }), credentials), null);
  }
});

test('Basic credentials require TLS except for loopback and reject cross-origin browser access', () => {
  assert.equal(operatorAccess(new Request('http://public.example/runs', { headers: { authorization } }), credentials).status, 403);
  assert.equal(operatorAccess(new Request('http://127.0.0.1/runs', { headers: { authorization } }), credentials), null);
  for (const headers of [{ authorization, origin: 'https://attacker.example' }, { authorization, 'sec-fetch-site': 'cross-site' }]) {
    assert.equal(operatorAccess(new Request('https://private.example/api/v1/analyze', { method: 'POST', headers }), credentials).status, 403);
  }
  assert.equal(operatorAccess(new Request('https://private.example/api/v1/analyze', { method: 'POST', headers: { authorization, origin: 'https://private.example' } }), credentials), null);
});

test('operator links and identity-provider redirects can navigate but cannot bypass authentication or allow frames', () => {
  const headers = { authorization, 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' };
  assert.equal(operatorAccess(new Request('https://private.example/runs', { headers }), credentials), null);
  assert.equal(operatorAccess(new Request('https://private.example/runs', { headers: { ...headers, authorization: '' } }), credentials).status, 401);
  assert.equal(operatorAccess(new Request('https://private.example/api/v1/analyze', { method: 'POST', headers }), credentials).status, 403);
  assert.equal(operatorAccess(new Request('https://private.example/runs', { headers: { ...headers, 'sec-fetch-dest': 'iframe' } }), credentials).status, 403);
});


test('NextRequest preserves the exact browser loopback origin through normalization', async () => {
  const { NextRequest } = await import('next/server.js');
  for (const host of ['127.0.0.1:3089', 'localhost:3089', '[::1]:3089']) {
    const request = new NextRequest(`http://${host}/api/v1/policies/rules`, {
      method: 'POST', headers: { authorization, host, origin: `http://${host}` },
    });
    assert.equal(operatorAccess(request, credentials), null, host);
  }
  for (const origin of ['http://localhost:3089', 'http://127.0.0.1:3090', 'https://attacker.example', 'null']) {
    const request = new NextRequest('http://127.0.0.1:3089/api/v1/policies/rules', {
      method: 'POST', headers: { authorization, host: '127.0.0.1:3089', origin },
    });
    assert.equal(operatorAccess(request, credentials).status, 403, origin);
  }
  for (const host of ['attacker.example:3089', '127.0.0.1:3090', 'user@127.0.0.1:3089', '127.0.0.1:99999']) {
    const request = new NextRequest('http://127.0.0.1:3089/api/v1/policies/rules', {
      method: 'POST', headers: { authorization, host, origin: 'http://127.0.0.1:3089' },
    });
    assert.equal(operatorAccess(request, credentials).status, 403, host);
  }
});

test('public synthetic demo is opt-in, Preview-only, and retains origin and HTTPS checks', () => {
  const names = ['PUBLIC_SYNTHETIC_DEMO', 'STAGING_DEMO_ONLY', 'VERCEL_ENV'];
  const previous = Object.fromEntries(names.map(name => [name, process.env[name]]));
  try {
    process.env.PUBLIC_SYNTHETIC_DEMO = 'true';
    process.env.STAGING_DEMO_ONLY = 'true';
    process.env.VERCEL_ENV = 'preview';
    assert.equal(operatorAccess(new Request('https://demo.example/runs'), {}), null);
    assert.equal(operatorAccess(new Request('https://demo.example/api/v1/runs/demo-staging-stt/stt-review/audio'), {}), null);
    assert.equal(operatorAccess(new Request('https://demo.example/runs', { headers: { origin: 'https://attacker.example' } }), {}).status, 403);
    assert.equal(operatorAccess(new Request('http://demo.example/runs'), {}).status, 403);
    for (const environment of ['production', 'development', '']) {
      process.env.VERCEL_ENV = environment;
      assert.equal(operatorAccess(new Request('https://demo.example/runs'), {}).status, 503);
      assert.equal(operatorAccess(new Request('https://demo.example/runs'), credentials).status, 401);
    }
    process.env.VERCEL_ENV = 'preview';
    for (const flag of ['PUBLIC_SYNTHETIC_DEMO', 'STAGING_DEMO_ONLY']) {
      process.env[flag] = 'false';
      assert.equal(operatorAccess(new Request('https://demo.example/runs'), {}).status, 503);
      process.env[flag] = 'true';
    }
  } finally {
    for (const name of names) {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    }
  }
});

test('a published landing page opens only the page and its files', () => {
  const previous = process.env.PUBLIC_LANDING_DEMO_URL;
  const get = (path, method = 'GET') => operatorAccess(new Request(`https://private.example${path}`, { method }), credentials);
  try {
    for (const off of [undefined, '', 'http://demo.example', 'not a url']) {
      if (off === undefined) delete process.env.PUBLIC_LANDING_DEMO_URL;
      else process.env.PUBLIC_LANDING_DEMO_URL = off;
      assert.equal(get('/').status, 401);
    }
    process.env.PUBLIC_LANDING_DEMO_URL = 'https://demo.example';
    for (const path of ['/', '/icon.svg', '/landing/call.mp3', '/_next/static/a.js', '/_next/image?url=%2Flanding%2Ftour-call.webp&w=640&q=75']) {
      assert.equal(get(path), null, path);
    }
    for (const path of ['/overview', '/runs', '/settings', '/api/v1/runs', '/landing/../api/v1/runs', '/_next/static/%2e%2e/%2e%2e/api/v1/runs',
      '/_next/image?url=%2Fapi%2Fv1%2Fruns', '/_next/image?url=%2Flanding%2F..%2Fapi%2Fv1%2Fruns', '/_next/image?url=%2Flanding%2Fa&url=%2Fapi%2Fv1%2Fruns']) {
      assert.equal(get(path).status, 401, path);
    }
    assert.equal(get('/', 'POST').status, 401);
  } finally {
    if (previous === undefined) delete process.env.PUBLIC_LANDING_DEMO_URL;
    else process.env.PUBLIC_LANDING_DEMO_URL = previous;
  }
});
