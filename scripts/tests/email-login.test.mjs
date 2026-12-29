import assert from 'node:assert/strict';
import test from 'node:test';
import { confirmationPath, loginProblem, returnPath } from '../../site/src/utils/email-login.mjs';

const zh = text => text;
const en = (_, text) => text;

test('recipient restriction is distinct from a rate limit and does not echo server details', () => {
  const error = { status: 422, code: 'email_address_not_authorized', message: 'private@example.invalid' };
  for (const t of [zh, en]) {
    const problem = loginProblem(error, t);
    assert.match(problem.text, /SMTP/);
    assert.doesNotMatch(problem.text, /private@example.invalid/);
    assert.equal(problem.retry, 0);
  }
});

test('rate limits preserve server wait times and distinguish the email quota', () => {
  const short = { status: 429, code: 'over_email_send_rate_limit', message: 'For security purposes, you can only request this after 38 seconds.' };
  assert.equal(loginProblem(short, zh).retry, 38);
  const quota = loginProblem({ status: 429, message: 'Email rate limit exceeded' }, en);
  assert.match(quota.text, /Email limit/);
  assert.equal(quota.retry, 60);
  assert.match(loginProblem({ status: 429, code: 'over_request_rate_limit' }, zh).text, /429/);
});

test('loading, storage, network, provider and unknown errors have safe diagnostics', () => {
  assert.match(loginProblem(new TypeError(), en, 'load').text, /load/);
  assert.match(loginProblem({ name: 'SecurityError' }, en, 'load').text, /storage/);
  assert.match(loginProblem({ status: 0 }, en).text, /network/);
  assert.match(loginProblem({ status: 503 }, zh).text, /503/);
  assert.match(loginProblem({ code: 'otp_disabled' }, zh).text, /otp_disabled/);
  const unknown = loginProblem({ status: 400, code: 'private-detail', message: 'private-detail' }, en);
  assert.doesNotMatch(unknown.text, /private-detail/);
  assert.match(unknown.text, /400/);
});

test('the sign-in callback stays inside the board and drops URL parameters', () => {
  const base = '/information-board';
  globalThis.location = new URL('https://example.org/information-board/');
  try {
    assert.equal(confirmationPath(base), base + '/auth/confirm/');
    assert.equal(returnPath(base, base + '/favorites/?x=123'), base + '/favorites/');
    for (const path of ['//other.example/return', '/outside/', confirmationPath(base)]) {
      assert.equal(returnPath(base, path), base + '/reading/');
    }
  } finally {
    delete globalThis.location;
  }
});
