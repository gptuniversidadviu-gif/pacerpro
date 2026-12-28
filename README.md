# PacerPro

Las carreras populares (ruta, pista y trail) publican las liebres que necesitan y se apuntan corredores con la marca comprobada en Strava.

- `server/`: API en Node.js (Express) con PostgreSQL. Cuentas con usuario y contraseña, sesiones, verificación de carreras y conexión con Strava.
- `public/`: la web (sin build). La portada (`public/portada/`) sale de una foto generada con ChatGPT y separada en capas: `pista.webp` es el fondo sin corredores, `lado.webp` lo alarga en pantallas anchas y `c1` a `c5` son los corredores, colocados en porcentajes de la foto (1024 × 1536). `public/demo.html` es el prototipo anterior, con fotógrafos y ayudantes simulados.

## Cómo funciona

**Carreras.** Al registrarse eligen modalidad (ruta, pista o trail) y distancias, y dan el CIF/NIF del organizador y la web oficial. Antes de publicar ofertas tienen que estar verificadas:
1. El CIF/NIF se valida (letra o dígito de control).
2. Confirman el correo con un código de 6 cifras.
3. Demuestran que controlan la web: ponen `<meta name="pacerpro-verificacion" content="CÓDIGO">` en la portada o suben `/pacerpro-verificacion.txt`.
4. Si el correo es del mismo dominio que la web, se verifican solas. Si no, un administrador (`ADMIN_EMAILS`) las revisa en "Carreras por revisar".

Cuando la carrera está verificada, el menú «Verificación» pasa a ser «Mi cuenta», donde edita sus datos (nombre, ciudad, fecha, modalidad, distancias, web, organizador, contacto y logo). Una web nueva no sustituye a la anterior hasta que se comprueba (`races.website_pending`). Si cambia el CIF/NIF, la carrera vuelve a revisión, salvo que su correo sea del dominio de la web comprobada. La fecha también se puede corregir al publicar una oferta y vale para toda la carrera.

El logo de la carrera es opcional (JPG, PNG o WebP). El navegador lo reduce a 256 px y se guarda en la base de datos (`race_logos`). Sin logo, la lista de ofertas muestra las iniciales.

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

## Datos de prueba

Al arrancar, el servidor crea 5 carreras inventadas con 12 ofertas (`server/demo.js`), todas con "(prueba)" en el nombre. Solo las crea una vez. Para borrarlas, junto con las solicitudes que hayan recibido, pon `DEMO_DATA=off` y reinicia.

## Correos

Se envía un correo con el código de confirmación de la cuenta y cuando cambia una plaza (`server/notify.js`):
- A la carrera, cuando el corredor elegido acepta la plaza, la rechaza o avisa de que ya no puede ir.
- Al corredor, cuando la carrera le elige, cubre las plazas con otras personas o deshace su elección.

Los enlaces usan `BASE_URL` o, en Render, la dirección del servicio. Sin configurar, los correos solo se escriben en el log. Para enviarlos:

**Desde Gmail (pruebas, 100 destinatarios al día).**
1. En https://script.google.com, con la cuenta que va a enviar, crea un proyecto, pega `correo/gmail.gs` y guarda.
2. Ejecuta `configurar` y acepta los permisos. Llega un correo de prueba y la clave sale en el registro de ejecución.
3. *Implementar > Nueva implementación > Aplicación web*, ejecutar como tú y acceso para cualquier persona. La dirección es pública, pero sin la clave no envía nada.
4. En Render, pon la URL (acaba en `/exec`) en `GMAIL_SCRIPT_URL` y la clave en `GMAIL_SCRIPT_SECRET`.

**Con Resend (cuando haya dominio propio).** Verifica el dominio en https://resend.com y pon `RESEND_API_KEY` y `MAIL_FROM` (`PacerPro <hola@tudominio.es>`). Sustituye a Gmail sin tocar el código.

## Strava

1. Crea una app en https://www.strava.com/settings/api.
2. En *Authorization Callback Domain* pon el dominio de la web (por ejemplo `pacerpro.onrender.com`).
3. Copia Client ID y Client Secret en `STRAVA_CLIENT_ID` y `STRAVA_CLIENT_SECRET`, y pon `BASE_URL`.

Las apps nuevas de Strava solo admiten a su propio dueño hasta que Strava las revisa: hay que pedir la revisión antes de abrir a más corredores.

## Suscripción mensual (Stripe)

Carreras y corredores pagan una suscripción mensual: 10 € las carreras y 2 € los corredores (se cambia con `RACE_MONTHLY_CENTS` y `RUNNER_MONTHLY_CENTS`, en céntimos).
- Periodo gratis desde que se crea la cuenta, sin pedir tarjeta: 365 días para carreras y ninguno para corredores (`RACE_TRIAL_DAYS` y `RUNNER_TRIAL_DAYS`). Si se suscriben antes de que acabe, Stripe no cobra hasta el final del periodo gratis.
- Sin suscripción activa una carrera no puede publicar ofertas, y sus ofertas dejan de verse. Un corredor no puede solicitar puestos.
- El pago se hace en Stripe Checkout; para cambiar la tarjeta o cancelar se usa el portal de cliente de Stripe.
- Sin `STRIPE_SECRET_KEY` funciona en modo demostración: el botón activa la suscripción sin cobrar.

Para activarlo:
1. Crea la cuenta en https://dashboard.stripe.com y copia la clave secreta (`sk_test_...` para pruebas, `sk_live_...` para cobrar de verdad) en `STRIPE_SECRET_KEY`. Pon también `BASE_URL`.
2. En *Developers > Webhooks* añade el endpoint `https://TU-DOMINIO/api/billing/webhook` con los eventos `checkout.session.completed` y `customer.subscription.created`, `.updated`, `.deleted`, `.paused` y `.resumed`. Copia su secreto (`whsec_...`) en `STRIPE_WEBHOOK_SECRET`.
3. En *Settings > Billing > Customer portal* guarda la configuración del portal (permitir cancelar y cambiar tarjeta).

## Publicar en Render

`render.yaml` crea un servicio web Node y una base de datos PostgreSQL. En Render: **New > Blueprint**, elige este repositorio y rellena las variables que pide. La base de datos gratuita de Render caduca a los 30 días: para producción, pásala a un plan de pago.
