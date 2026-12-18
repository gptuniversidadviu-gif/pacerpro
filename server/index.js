const app = require('./app');
const db = require('./db');

const port = Number(process.env.PORT) || 3000;

db.migrate()
  .then(() => app.listen(port, () => console.log(`PacerPro escuchando en http://localhost:${port}`)))
  .catch((e) => { console.error('No se pudo preparar la base de datos:', e.message); process.exit(1); });
