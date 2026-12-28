const app = require('./app');
const db = require('./db');
const { syncDemo } = require('./demo');

const port = Number(process.env.PORT) || 3000;

db.migrate()
  // Si fallan los datos de prueba, la web arranca igual.
  .then(() => syncDemo().catch((e) => console.error('[demo]', e)))
  .then(() => app.listen(port, () => console.log(`PacerPro escuchando en http://localhost:${port}`)))
  .catch((e) => { console.error('No se pudo preparar la base de datos:', e.message); process.exit(1); });
