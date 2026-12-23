# Lienzo

Una pizarra colaborativa en tiempo real al estilo de Figma y Miro, a pequeña escala. Abre un tablero en dos
navegadores y verás moverse los objetos y los cursores al instante. Corta la conexión, sigue dibujando,
recupérala y no se pierde nada.

La interfaz y este README están en español. El código, los commits y la documentación técnica están en inglés.

## Qué hace

- **Editor:** rectángulo, elipse, línea, flecha, texto, nota adhesiva y dibujo libre; selección por área,
  mover, redimensionar, rotar, agrupar, duplicar, capas, zoom y desplazamiento, atajos de teclado. Deshacer y
  rehacer por usuario: nunca revierte lo que hizo otra persona.
- **Colaboración:** cursores en directo y lista de participantes, estado de la conexión, edición sin conexión
  que se fusiona al reconectar, y roles (propietario, editor, lector) comprobados en el servidor.
- **Historial:** versiones con nombre, copias automáticas, restauración con vuelta atrás y exportación a SVG y
  PNG.
- **Cuentas y compartición:** registro e inicio de sesión, enlaces de invitación revocables limitados a editor
  o lector, y descarga y borrado de tus propios datos desde **Tableros > Tu cuenta**.

## Arquitectura

```mermaid
flowchart LR
  subgraph Navegador
    UI[Interfaz React] --> Editor[Editor Canvas 2D<br/>escena, índice espacial, deshacer]
    Editor <--> Doc[(Documento Yjs)]
    Doc <--> Sync[Sincronización<br/>reconexión, presencia]
  end
  UI -- "HTTPS + cookies" --> API
  Sync -- "WebSocket, ticket de un solo uso" --> RT
  subgraph Server[Node 22 + Fastify]
    API[API REST<br/>auth, tableros, invitaciones, versiones]
    RT[Tiempo real<br/>sincronización, presencia, límites]
    Static[Web estática<br/>CSP estricta]
  end
  API --> PG[(PostgreSQL 16)]
  RT --> PG
  Shared[[packages/shared<br/>esquemas, roles, protocolo]] -.-> UI
  Shared -.-> Server
```

Son tres paquetes: `apps/web` (React y Vite, editor de lienzo propio), `apps/server` (Fastify, `ws`, Kysely) y
`packages/shared` (esquemas zod, matriz de permisos y protocolo que usan ambos lados). Los documentos son CRDT
de Yjs que el servidor retransmite y guarda en PostgreSQL como un estado compactado más los cambios añadidos.
Cada decisión está recogida en [`docs/DECISIONS.md`](docs/DECISIONS.md).

## Ponerlo en marcha

Necesitas Node 22 o superior, Docker y pnpm 12 (`npx pnpm@12.29.0 ...` funciona sin instalarlo).

```sh
pnpm install          # además crea .env con secretos locales aleatorios
docker compose up     # base de datos, migraciones y la app en http://localhost:3000
```

Abre <http://localhost:3000>. Para probarlo con contenido ya puesto en un tablero:

```sh
docker compose run --rm -e DEMO_SEED=yes app node dist/seed.mjs
```

Muestra tres cuentas de demostración (propietaria, editor y lectora) y una contraseña común. Entra con dos de
ellas en dos navegadores. Si el puerto 3000 está ocupado, define `APP_PORT` (por ejemplo,
`APP_PORT=3300 docker compose up`).

El HTTP sin cifrar solo funciona en `localhost`, porque las cookies de sesión son `Secure`. Para desplegarlo de
verdad, consulta [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

## Desarrollo

```sh
docker compose up -d --wait db            # solo PostgreSQL
pnpm --filter @lienzo/server migrate
pnpm --filter @lienzo/server dev          # API y WebSocket en :3000
pnpm --filter @lienzo/web dev             # la web en http://localhost:5173
pnpm --filter @lienzo/server seed         # datos de demostración (opcional)
```

### Comprobaciones

```sh
pnpm ci:local        # lint, formato, tipos, todos los tests y auditoría de dependencias
pnpm e2e             # Playwright con dos navegadores reales (ver abajo)
pnpm --filter @lienzo/server load    # latencia con 20 editores a la vez
```

`pnpm test` ejecuta los tests unitarios y de integración; los de integración usan una base de datos desechable
en el PostgreSQL en marcha (sin mocks). El fuzzing va incluido; define `FUZZ_SEED` para repetir un fallo.

Los tests e2e arrancan los servidores por sí mismos. Con Edge o Chrome instalados no hay que descargar nada:

```sh
$env:PW_CHANNEL = 'msedge'      # o 'chrome'; quítalo tras `playwright install chromium`
$env:LIENZO_API_PORT = '3100'   # solo si el puerto 3000 está ocupado
$env:LIENZO_WEB_PORT = '5273'   # solo si el puerto 5173 está ocupado
pnpm e2e
```

Cubren la colaboración en tiempo real y el deshacer por usuario, la presencia, la fusión sin conexión, las
versiones y la exportación, la versión de producción bajo su política de seguridad de contenido, la
accesibilidad con axe y el tiempo por fotograma con 2.000 objetos. Todavía no forman parte del flujo de GitHub.

### Atajos del editor

V seleccionar, H mano, R rectángulo, O elipse, A flecha, L línea, T texto, N nota adhesiva, P dibujo libre.
Ctrl+Z / Ctrl+Shift+Z deshacer y rehacer (solo tus cambios), Ctrl+D duplicar, Ctrl+G / Ctrl+Shift+G agrupar y
desagrupar, `[` y `]` cambiar de capa (con Shift: al fondo o al frente), las flechas mueven, `+` `-` `0` zoom,
`!` ajustar al contenido, Espacio y arrastrar o el botón central desplazan, Enter edita el texto y Supr borra.

## Resultados medidos

| Qué                                         | Resultado                                                         |
| ------------------------------------------- | ----------------------------------------------------------------- |
| Tiempo por fotograma con 2.000 objetos      | p95 de unos 17 ms (Edge sin ventana, al ritmo de refresco)        |
| Latencia de una edición, 20 editores        | p95 de 9 a 34 ms según la ejecución, 100 % de mensajes entregados |
| 60 editores en un tablero (un solo proceso) | p95 de unos 570 ms: fuera de objetivo, ver las limitaciones       |
| Tests                                       | 384 unitarios y de integración, 9 de extremo a extremo            |

## Seguridad

El modelo de amenazas, la tabla de controles con sus tests y todas las decisiones están en `docs/`:
[`THREAT-MODEL.md`](docs/THREAT-MODEL.md), [`SECURITY-CONTROLS.md`](docs/SECURITY-CONTROLS.md),
[`DECISIONS.md`](docs/DECISIONS.md) y [`SECURITY.md`](SECURITY.md). Lo principal: contraseñas con argon2id,
tokens de refresco rotatorios con detección de reutilización en cookies HttpOnly y nada en el almacenamiento
del navegador, protección CSRF, autorización en el servidor en cada petición y mensaje WebSocket, tickets
WebSocket de un solo uso, CSP estricta con Trusted Types, documentos y presencia validados, superficies HTTP y
WebSocket sometidas a fuzzing, un usuario de base de datos con los permisos mínimos y un contenedor sin
privilegios y de solo lectura.

## Limitaciones conocidas

La lista completa, con sus motivos, está en [`docs/FINAL-REPORT.md`](docs/FINAL-REPORT.md).

- Un solo proceso de servidor: los documentos abiertos no se comparten entre instancias.
- Los cambios hechos sin conexión viven en memoria y se pierden si cierras la pestaña antes de reconectar.
- Para dibujar hace falta un puntero; el resto de la interfaz funciona con teclado.
- Los tests e2e no están en los flujos de GitHub; se ejecutan en local.
- Verificado solo en Chromium.

## Documentos (en inglés)

[`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md), guía de despliegue ·
[`docs/PRIVACY-POLICY.md`](docs/PRIVACY-POLICY.md), política de privacidad de ejemplo ·
[`docs/DEMO-SCRIPT.md`](docs/DEMO-SCRIPT.md), guion para un vídeo de demostración ·
[`docs/FINAL-REPORT.md`](docs/FINAL-REPORT.md), informe final.
