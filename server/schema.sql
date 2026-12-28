-- Esquema de PacerPro. Se aplica al arrancar el servidor (es idempotente).

CREATE TABLE IF NOT EXISTS users (
  id              SERIAL PRIMARY KEY,
  role            TEXT NOT NULL CHECK (role IN ('race', 'runner', 'admin')),
  name            TEXT NOT NULL,
  username        TEXT NOT NULL UNIQUE,
  email           TEXT NOT NULL UNIQUE,
  password_hash   TEXT NOT NULL,
  email_verified  BOOLEAN NOT NULL DEFAULT FALSE,
  email_code_hash TEXT,
  email_code_expires TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash  TEXT PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  TIMESTAMPTZ NOT NULL
);

-- Una cuenta de carrera = una carrera (organizador).
CREATE TABLE IF NOT EXISTS races (
  id             SERIAL PRIMARY KEY,
  user_id        INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  name           TEXT NOT NULL,
  city           TEXT NOT NULL,
  race_date      DATE NOT NULL,
  modality       TEXT NOT NULL CHECK (modality IN ('ruta', 'pista', 'trail')),
  distances      TEXT[] NOT NULL DEFAULT '{}',
  organizer      TEXT NOT NULL,
  tax_id         TEXT NOT NULL,
  website        TEXT NOT NULL,
  web_token      TEXT NOT NULL,
  web_verified   BOOLEAN NOT NULL DEFAULT FALSE,
  status         TEXT NOT NULL DEFAULT 'pendiente' CHECK (status IN ('pendiente', 'verificada', 'rechazada')),
  review_note    TEXT,
  verified_at    TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Web nueva de una carrera ya verificada, hasta que se comprueba que es suya.
ALTER TABLE races ADD COLUMN IF NOT EXISTS website_pending TEXT;

-- Aparte de races para no cargar la imagen en cada consulta.
CREATE TABLE IF NOT EXISTS race_logos (
  race_id    INTEGER PRIMARY KEY REFERENCES races(id) ON DELETE CASCADE,
  type       TEXT NOT NULL,
  data       BYTEA NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS runners (
  user_id           INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  city              TEXT NOT NULL,
  club              TEXT,
  strava_url        TEXT NOT NULL,
  strava_claimed_id BIGINT NOT NULL,
  strava_athlete_id BIGINT UNIQUE,
  access_token      TEXT,
  refresh_token     TEXT,
  token_expires_at  TIMESTAMPTZ,
  demo              BOOLEAN NOT NULL DEFAULT FALSE,
  last_sync         TIMESTAMPTZ
);

-- Carreras del corredor importadas de Strava (solo actividades marcadas como carrera).
CREATE TABLE IF NOT EXISTS results (
  id            SERIAL PRIMARY KEY,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activity_id   BIGINT NOT NULL,
  name          TEXT NOT NULL,
  sport_type    TEXT NOT NULL,
  start_date    TIMESTAMPTZ NOT NULL,
  distance_m    NUMERIC NOT NULL,
  elapsed_s     INTEGER NOT NULL,
  elevation_m   NUMERIC NOT NULL DEFAULT 0,
  UNIQUE (user_id, activity_id)
);

CREATE TABLE IF NOT EXISTS offers (
  id          SERIAL PRIMARY KEY,
  race_id     INTEGER NOT NULL REFERENCES races(id) ON DELETE CASCADE,
  distance    TEXT NOT NULL,          -- código (10K, 1500...) o 'trail'
  km          NUMERIC NOT NULL,
  dplus       INTEGER NOT NULL DEFAULT 0,
  target_s    INTEGER NOT NULL,
  margin_s    INTEGER NOT NULL DEFAULT 0,
  spots       INTEGER NOT NULL,
  nights      INTEGER NOT NULL DEFAULT 0,
  eur         INTEGER NOT NULL DEFAULT 0,
  extras      TEXT,
  notes       TEXT,
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS applications (
  id          SERIAL PRIMARY KEY,
  offer_id    INTEGER NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message     TEXT,
  status      TEXT NOT NULL DEFAULT 'pendiente' CHECK (status IN ('pendiente', 'elegida', 'aceptada', 'rechazada', 'no seleccionada')),
  checked_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (offer_id, user_id)
);

-- La carrera elige ('elegida') y el corredor responde ('aceptada' o 'rechazada'). Amplía las bases de datos anteriores.
ALTER TABLE applications DROP CONSTRAINT IF EXISTS applications_status_check;
ALTER TABLE applications ADD CONSTRAINT applications_status_check
  CHECK (status IN ('pendiente', 'elegida', 'aceptada', 'rechazada', 'no seleccionada'));

-- Suscripción mensual (una por cuenta). Se actualiza con los webhooks de Stripe.
CREATE TABLE IF NOT EXISTS subscriptions (
  user_id                INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  status                 TEXT NOT NULL,          -- active, trialing, past_due, canceled, incomplete...
  stripe_customer_id     TEXT,
  stripe_subscription_id TEXT UNIQUE,
  current_period_end     TIMESTAMPTZ,
  cancel_at_period_end   BOOLEAN NOT NULL DEFAULT FALSE,
  demo                   BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now()
);
