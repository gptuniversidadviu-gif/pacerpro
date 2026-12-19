const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const billing = require('../server/billing');

test('form codifica parámetros anidados como Stripe', () => {
  const f = billing.form({ mode: 'subscription', line_items: [{ price_data: { recurring: { interval: 'month' } } }], skip: undefined });
  assert.equal(f.get('mode'), 'subscription');
  assert.equal(f.get('line_items[0][price_data][recurring][interval]'), 'month');
  assert.ok(!f.has('skip'));
});

test('verifyWebhook comprueba firma y antigüedad', () => {
  const body = '{"a":1}', t = Math.floor(Date.now() / 1000);
  const sig = crypto.createHmac('sha256', 'whsec_x').update(`${t}.${body}`).digest('hex');
  assert.ok(billing.verifyWebhook(body, `t=${t},v1=${sig}`, 'whsec_x'));
  assert.ok(!billing.verifyWebhook(body + ' ', `t=${t},v1=${sig}`, 'whsec_x'));
  assert.ok(!billing.verifyWebhook(body, `t=${t},v1=${sig}`, 'whsec_y'));
  const old = t - 3600, oldSig = crypto.createHmac('sha256', 'whsec_x').update(`${old}.${body}`).digest('hex');
  assert.ok(!billing.verifyWebhook(body, `t=${old},v1=${oldSig}`, 'whsec_x'));
});

test('precios por defecto y configurables', () => {
  delete process.env.RACE_MONTHLY_CENTS; process.env.RUNNER_MONTHLY_CENTS = '350';
  assert.deepEqual(billing.prices(), { race: 1000, runner: 350 });
  delete process.env.RUNNER_MONTHLY_CENTS;
});

test('isActive', () => {
  assert.ok(billing.isActive({ status: 'active' }));
  assert.ok(!billing.isActive({ status: 'past_due' }));
  assert.ok(!billing.isActive({ status: 'active', current_period_end: new Date(Date.now() - 1000) }));
  assert.ok(!billing.isActive(null));
});

test('periodo gratis configurable', () => {
  const created_at = new Date(Date.now() - 100 * 86400e3);
  assert.equal(billing.trialDays('race'), 365);
  assert.equal(billing.trialDays('runner'), 0);
  assert.ok(billing.inTrial({ role: 'race', created_at }));
  assert.ok(!billing.inTrial({ role: 'runner', created_at }));
  process.env.RACE_TRIAL_DAYS = '30';
  assert.ok(!billing.inTrial({ role: 'race', created_at }));
  process.env.RUNNER_TRIAL_DAYS = '180';
  assert.ok(billing.inTrial({ role: 'runner', created_at }));
  delete process.env.RACE_TRIAL_DAYS; delete process.env.RUNNER_TRIAL_DAYS;
});
