const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const vm = require('node:vm');
const { sendMail } = require('../server/mailer');

// El programa de Gmail real, con los servicios de Google simulados.
function gmailScript() {
  const sent = [], logs = [], props = {};
  const ctx = vm.createContext({
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null, setProperty: (k, v) => { props[k] = v; } }) },
    Utilities: { getUuid: () => require('node:crypto').randomUUID() },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'yo@gmail.com' }) },
    MailApp: { sendEmail: (to, subject, text, o) => sent.push({ to, subject, text, name: o.name }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (t) => ({ setMimeType: () => t }) },
    console: { log: (t) => logs.push(t) },
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'correo', 'gmail.gs'), 'utf8'), ctx);
  return { ctx, sent, logs };
}

test('envío por Gmail con el programa de Apps Script', async (t) => {
  const g = gmailScript();
  let page = null;
  // Como Google: el POST ejecuta el programa y redirige a la respuesta, que se lee con un GET.
  let answer = '';
  const server = http.createServer(async (req, res) => {
    if (req.method === 'GET') return res.end(page || answer);
    let contents = ''; for await (const c of req) contents += c;
    answer = g.ctx.doPost({ postData: { contents } });
    res.writeHead(302, { Location: '/echo' }).end();
  }).listen(0);
  t.after(() => { server.close(); delete process.env.GMAIL_SCRIPT_URL; delete process.env.GMAIL_SCRIPT_SECRET; });
  process.env.GMAIL_SCRIPT_URL = `http://localhost:${server.address().port}/exec`;
  const m = { to: 'a@b.es', subject: 'Hola\nmundo', text: 'Texto' };

  await assert.rejects(sendMail(m), /Clave incorrecta/); // sin configurar no vale ni una clave vacía
  g.ctx.configurar(); g.ctx.configurar();
  assert.equal(g.logs[0], g.logs[1]); // repetirlo no cambia la clave
  assert.equal(g.sent.splice(0).length, 2);
  process.env.GMAIL_SCRIPT_SECRET = 'otra';
  await assert.rejects(sendMail(m), /Clave incorrecta/);
  assert.equal(g.sent.length, 0);
  process.env.GMAIL_SCRIPT_SECRET = g.logs[0].split(': ')[1];
  assert.deepEqual(await sendMail(m), { sent: true });
  assert.deepEqual(g.sent, [{ to: 'a@b.es', subject: 'Hola mundo', text: 'Texto', name: 'PacerPro' }]);
  assert.deepEqual(await sendMail({ ...m, to: 'x@demo.pacerpro.invalid' }), { skipped: true });
  assert.equal(g.sent.length, 1);
  page = '<html>Inicia sesión</html>';
  await assert.rejects(sendMail(m), /Cualquier persona/);
});

test('con clave de Resend se usa Resend aunque esté Gmail', async (t) => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url) => { calls.push(url); return new Response('{}'); });
  Object.assign(process.env, { RESEND_API_KEY: 'k', GMAIL_SCRIPT_URL: 'http://localhost:1' });
  t.after(() => { delete process.env.RESEND_API_KEY; delete process.env.GMAIL_SCRIPT_URL; });
  assert.deepEqual(await sendMail({ to: 'a@b.es', subject: 'x', text: 'y' }), { sent: true });
  assert.deepEqual(calls, ['https://api.resend.com/emails']);
});
