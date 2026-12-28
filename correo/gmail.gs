// Envía los correos de PacerPro desde esta cuenta de Gmail. Se pega en https://script.google.com

// Ejecuta esta función una vez: pide permiso, te manda un correo de prueba y enseña la clave que va en Render.
function configurar() {
  const datos = PropertiesService.getScriptProperties();
  if (!datos.getProperty('CLAVE')) datos.setProperty('CLAVE', (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''));
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'Prueba de PacerPro', 'Si lees esto, Gmail ya puede enviar los correos de PacerPro.', { name: 'PacerPro' });
  console.log('GMAIL_SCRIPT_SECRET: ' + datos.getProperty('CLAVE'));
}

// PacerPro llama aquí para enviar cada correo. Sin la clave correcta no se envía nada.
function doPost(e) {
  let r;
  try {
    const m = JSON.parse(e.postData.contents);
    const clave = PropertiesService.getScriptProperties().getProperty('CLAVE');
    if (!clave || m.secret !== clave) throw new Error('Clave incorrecta');
    MailApp.sendEmail(String(m.to), String(m.subject), String(m.text), { name: 'PacerPro' });
    r = { ok: true };
  } catch (err) { r = { ok: false, error: err.message }; }
  return ContentService.createTextOutput(JSON.stringify(r)).setMimeType(ContentService.MimeType.JSON);
}
