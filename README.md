# PacerPro

Las carreras populares (ruta, pista y trail) publican las liebres que necesitan y se apuntan corredores con la marca comprobada en Strava.

- `server/`: API en Node.js (Express) con PostgreSQL. Cuentas con usuario y contraseña, sesiones, verificación de carreras y conexión con Strava.
- `public/`: la web (sin build). `public/demo.html` es el prototipo anterior, con fotógrafos y ayudantes simulados.

## Cómo funciona

**Carreras.** Al registrarse eligen modalidad (ruta, pista o trail) y distancias, y dan el CIF/NIF del organizador y la web oficial. Antes de publicar ofertas tienen que estar verificadas:
1. El CIF/NIF se valida (letra o dígito de control).
2. Confirman el correo con un código de 6 cifras.
3. Demuestran que controlan la web: ponen `<meta name="pacerpro-verificacion" content="CÓDIGO">` en la portada o suben `/pacerpro-verificacion.txt`.
4. Si el correo es del mismo dominio que la web, se verifican solas. Si no, un administrador (`ADMIN_EMAILS`) las revisa en "Carreras por revisar".

**Corredores.** Se registran con nombre, usuario, correo, contraseña y el enlace a su perfil de Strava. Después conectan Strava (OAuth): la cuenta autorizada tiene que ser la del enlace. Importamos sus actividades del último año marcadas como *Carrera* y comprobamos cada oferta:
- Ruta y pista: misma distancia (de -2 % a +5 % por el GPS) y tiempo igual o mejor que el objetivo menos el margen.
- Trail: carrera de trail de al menos el 70 % de la distancia, comparando ritmo por km esfuerzo (km + desnivel/100).

La carrera ve quién cumple, pero no sus tiempos ni sus actividades (el acuerdo de la API de Strava solo permite mostrar los datos de un atleta a ese atleta).

## En local

Necesitas Node 20+ y PostgreSQL.

```bash
npm install
createdb pacerpro
DATABASE_URL=postgres://usuario:clave@localhost/pacerpro npm run dev
```

Abre http://localhost:3000. Sin `STRAVA_CLIENT_ID` la conexión con Strava es simulada y los códigos de correo salen en la consola.

Pruebas: `TEST_DATABASE_URL=postgres://.../pacerpro_test npm test` (borra esa base de datos).

## Strava

1. Crea una app en https://www.strava.com/settings/api.
2. En *Authorization Callback Domain* pon el dominio de la web (por ejemplo `pacerpro.onrender.com`).
3. Copia Client ID y Client Secret en `STRAVA_CLIENT_ID` y `STRAVA_CLIENT_SECRET`, y pon `BASE_URL`.

Las apps nuevas de Strava solo admiten a su propio dueño hasta que Strava las revisa: hay que pedir la revisión antes de abrir a más corredores.

## Publicar en Render

`render.yaml` crea un servicio web Node y una base de datos PostgreSQL. En Render: **New > Blueprint**, elige este repositorio y rellena las variables que pide. La base de datos gratuita de Render caduca a los 30 días: para producción, pásala a un plan de pago.
