const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

const url = process.env.DATABASE_URL || 'postgres://localhost/pacerpro';
const pool = new Pool({
  connectionString: url,
  // Render y la mayoría de Postgres gestionados piden SSL fuera de localhost.
  ssl: /localhost|127\.0\.0\.1|sslmode=disable/.test(url) || process.env.PGSSL === 'off' ? false : { rejectUnauthorized: false },
});

async function migrate() {
  await pool.query(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
}

const q = (text, params) => pool.query(text, params);
const one = async (text, params) => (await pool.query(text, params)).rows[0] || null;
const all = async (text, params) => (await pool.query(text, params)).rows;

module.exports = { pool, migrate, q, one, all };
