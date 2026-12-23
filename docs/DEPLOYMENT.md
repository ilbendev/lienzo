# Guía de despliegue

Explica cómo ejecutar Lienzo en un servidor que controles. No se ha desplegado ni probado en ningún servidor
público: el contenedor, su base de datos y el conjunto en local se han verificado solo con `docker compose`.

## Qué se ejecuta

Un contenedor (la imagen que construye el `Dockerfile`), que sirve la web, la API REST y el punto de
WebSocket en un mismo puerto, y además PostgreSQL 16. Ejecuta **una sola** instancia del contenedor de la
aplicación: los documentos abiertos y la presencia viven en ese proceso, así que varias instancias repartirían
un mismo tablero entre ellas (ver el modelo de amenazas, riesgo residual 1).

## Requisitos

- Un equipo con Docker, un nombre DNS y un proxy inverso que termine **HTTPS** y deje pasar las conexiones
  WebSocket. Las cookies de sesión son `Secure`, así que la aplicación no funciona con HTTP sin cifrar salvo en
  `localhost`.
- PostgreSQL 16 con dos roles: uno de migración, propietario del esquema, y otro de aplicación con solo
  `SELECT`, `INSERT`, `UPDATE` y `DELETE`. Los crean `infra/postgres/init/01-roles.sh` y `grants.sql`;
  reutilízalos si usas tu propia base de datos.

## Configuración

Todos los ajustes son variables de entorno y se validan al arrancar. En producción el servidor se niega a
arrancar si un secreto es de ejemplo o demasiado corto.

| Variable                 | Para qué sirve                                                                  |
| ------------------------ | ------------------------------------------------------------------------------- |
| `NODE_ENV`               | `production`                                                                    |
| `PORT`, `HOST`           | Dirección de escucha dentro del contenedor (`3000`, `0.0.0.0`)                  |
| `ALLOWED_ORIGINS`        | Origen o orígenes públicos exactos, por ejemplo `https://lienzo.example.org`    |
| `DATABASE_URL`           | Cadena de conexión del rol de **aplicación**                                    |
| `MIGRATION_DATABASE_URL` | Cadena de conexión del rol de **migración**; solo la tiene el paso de migrar    |
| `JWT_ACCESS_SECRET`      | Al menos 32 caracteres aleatorios; puedes crearlo con `openssl rand -base64 48` |
| `TRUST_PROXY`            | `true` solo detrás de tu propio proxy inverso (ver más abajo)                   |
| `LOG_LEVEL`              | `info` por defecto                                                              |

No reutilices nunca los valores de un `.env` de desarrollo. Guarda los secretos reales en el almacén de
secretos del servidor o en un fichero de entorno que solo pueda leer la cuenta del servicio; no los subas al
repositorio.

## Pasos

1. Construye la imagen: `docker build -t lienzo:1 .`
2. Crea la base de datos y los roles, y ejecuta las migraciones con las credenciales de migración:
   `docker run --rm -e MIGRATION_DATABASE_URL=... lienzo:1 node dist/migrate.mjs`
3. Arranca la aplicación solo con el rol de aplicación, en modo de solo lectura y sin capacidades:
   `docker run -d --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges:true -p 127.0.0.1:3000:3000 -e ... lienzo:1`
4. Pon el proxy inverso delante y define `TRUST_PROXY=true`.
5. Comprueba que `https://tu-servidor/` carga, registra una cuenta y abre un tablero en dos navegadores.

Repite el paso de migración en cada actualización, antes de arrancar la versión nueva. Las migraciones se
aplican en orden, una sola vez cada una, con un bloqueo consultivo.

## Proxy inverso

- Reenvía `X-Forwarded-For` y `X-Forwarded-Proto`, y sobrescribe (no añadas al final) cualquier valor que mande
  el cliente. Con `TRUST_PROXY=true`, los límites por IP y el registro de auditoría usan esa dirección. Si el
  proxy falta o está mal configurado, o bien todos los usuarios comparten un mismo límite, o bien los límites se
  pueden esquivar falsificando la cabecera.
- Permite las conexiones WebSocket en `/ws` y mantén los tiempos de espera de lectura por encima del latido de
  15 segundos.
- La aplicación ya envía HSTS, una CSP estricta y el resto de cabeceras de seguridad. No las debilites en el
  proxy. Redirige ahí HTTP a HTTPS.
- No expongas PostgreSQL a internet.

## Operación

- **Copias de seguridad:** haz copias de la base de datos (`pg_dump` o instantáneas del volumen) y prueba a
  restaurarlas. El estado de los tableros solo está ahí.
- **Registros:** JSON por la salida estándar. Nunca se registran contraseñas, tokens ni el contenido de los
  tableros; sí los metadatos de las peticiones y las IP de los clientes. Rótalos con tu gestor de registros.
- **Eventos de seguridad** (inicios de sesión, reutilización de tokens, invitaciones, exportaciones y borrados)
  van a la tabla `audit_log`. Todavía no hay purga automática: fija tu propio plazo de conservación y borra las
  filas antiguas con el rol de migración (el de aplicación no puede borrarlas, a propósito).
- **Actualizaciones:** reconstruye la imagen con regularidad para recibir las correcciones de la imagen base y
  ejecuta `pnpm audit:deps`.
- **Rotación de secretos:** cambiar `JWT_ACCESS_SECRET` invalida todos los tokens de acceso; los de refresco se
  guardan como hash y siguen siendo válidos, así que las sesiones se renuevan en la petición siguiente.

## Lo que no cubre

Los certificados TLS, el DNS, las reglas de cortafuegos, la monitorización y las alertas, el escalado a varias
instancias y una base de datos gestionada corren de tu cuenta. Revisa `docs/THREAT-MODEL.md` (riesgos
residuales) antes de exponerlo.
