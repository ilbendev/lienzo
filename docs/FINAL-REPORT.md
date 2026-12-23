# Informe final

Proyecto: Lienzo, una pizarra colaborativa en tiempo real, construida en nueve fases (de la 0 a la 8). Este
informe describe el estado anterior a la primera publicación: no se había desplegado en ningún sitio y no usa
secretos reales.

## Qué se construyó

- **Cuentas y sesiones:** registro, inicio de sesión, tokens de refresco rotatorios con detección de
  reutilización, argon2id, bloqueos progresivos, defensa contra CSRF y registro de auditoría.
- **Tableros y permisos:** roles de propietario, editor y lector a partir de una única matriz compartida,
  comprobados en cada ruta HTTP y en cada mensaje WebSocket; enlaces de invitación (256 bits, guardados como
  hash, con caducidad, revocables y limitados por rol).
- **Núcleo en tiempo real:** documentos Yjs retransmitidos por un servidor propio con Fastify y `ws`, tickets
  WebSocket de un solo uso, lista de orígenes permitidos, revalidación de la pertenencia, límites de tamaño,
  ritmo y conexiones, latido y compactación.
- **Editor:** editor propio sobre Canvas 2D con índice espacial, nueve herramientas, agrupación, capas,
  deshacer por usuario, zoom y desplazamiento, atajos de teclado y texto pintado como texto.
- **Presencia:** cursores y participantes en directo, estado de la conexión y mensajes validados.
- **Versiones y trabajo sin conexión:** versiones con nombre y automáticas, restauración, exportación a SVG
  (saneado por construcción) y PNG, y edición sin conexión que se fusiona al reconectar.
- **Endurecimiento:** CSP estricta con Trusted Types en la aplicación servida, fuzzing de HTTP y WebSocket,
  prueba de carga de latencia, comprobaciones de accesibilidad con axe, revisión de dependencias y licencias y
  una revisión STRIDE.
- **Cierre:** imagen de producción (multietapa, sin root, de solo lectura), conjunto de compose, datos de
  demostración, exportación y borrado de la cuenta desde la interfaz, guía de despliegue, política de
  privacidad de ejemplo, guion de demostración y este informe.

## Qué se verificó y cómo

| Afirmación                                                                                 | Prueba                                                                                                                                                                                                                 |
| ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm install && docker compose up` funciona en un clon limpio                             | Se clonó el repositorio en una carpeta nueva, se ejecutaron ambos y la app quedó sana en el puerto 3300                                                                                                                |
| Pasan lint, formato, tipos, tests y auditoría de dependencias                              | `pnpm ci:local` terminó con código 0 en ese clon: 381 tests, sin vulnerabilidades conocidas                                                                                                                            |
| Los flujos de extremo a extremo funcionan en navegadores reales                            | 9 tests de Playwright en Edge: colaboración con dos navegadores, presencia, fusión sin conexión, versiones y exportación, CSP de producción, accesibilidad, borrado de cuenta y tiempo por fotograma con 2.000 objetos |
| La imagen no usa root, es de solo lectura y no tiene hallazgos HIGH o CRITICAL corregibles | `id`, una escritura rechazada en `/app` y Trivy 0.58.2: 0 hallazgos tras quitar npm y aplicar las actualizaciones del sistema                                                                                          |
| La app en contenedor sirve el tablero y el WebSocket conecta                               | Se entró con los usuarios de demostración desde un navegador contra el contenedor; cargaron 12 y luego 15 objetos, con estado "Conectado"                                                                              |
| Cabeceras de seguridad y CSP en producción                                                 | Se inspeccionaron las cabeceras de respuesta del contenedor en marcha; la prueba en navegador no dio infracciones                                                                                                      |
| Los controles fallan si se quitan                                                          | Las comprobaciones por mutación (ámbito de la restauración, límites de versiones, fuga de errores del enrutador y una etiqueta quitada a propósito) las detectó algún test                                             |

## Resultados frente a los objetivos

- 2.000 objetos, desplazamiento y zoom: p95 de unos 17 ms por fotograma en Edge sin ventana. Está limitado
  por la frecuencia de refresco, así que demuestra que no hay tirones, no cuánto margen queda.
- Latencia, 20 clientes con 10 ediciones por segundo cada uno: p95 de entre 9 y 34 ms en seis ejecuciones, con
  todos los mensajes entregados. Una ejecución superó el límite de 150 ms tras un parón largo que no pude
  reproducir ni explicar.
- 60 clientes: p95 de unos 570 ms, fuera de objetivo. En esa prueba el cliente y el servidor compartían un
  proceso, así que el límite real del servidor se desconoce.

## Qué no se hizo o no fue posible

- **Los tests e2e no están en los flujos de GitHub.** El CI (lint, formato, tipos, tests, auditoría y escaneo
  de secretos), la construcción y el escaneo de la imagen y CodeQL se ejecutan en GitHub y pasaron en la
  primera publicación.
- **Sin actualizaciones automáticas de dependencias** (ADR-044): ejecuta `pnpm outdated` y `pnpm audit:deps`
  cada cierto tiempo.
- **Sin desplegar.** La guía de despliegue no se ha probado en un servidor real, detrás de un proxy real y con
  TLS real. Tampoco el comportamiento de `TRUST_PROXY` detrás de un proxy.
- **Un solo proceso.** No hay pub/sub compartido, así que no hay escalado horizontal.
- **Navegadores:** solo Chromium (Edge). Firefox y Safari no se han probado, incluido el soporte de Trusted
  Types.
- **Versiones de Node:** se desarrolló con Node 26. Los pasos del CI se repitieron después en un clon limpio en
  Linux con Node 22 (instalación, lint, formato, tipos, 384 tests y auditoría pasaron); los e2e solo se han
  ejecutado con Node 26.
- **La accesibilidad automática solo encuentra parte de los problemas.** No hubo sesión con lector de pantalla
  ni revisión manual de contraste. Para dibujar hace falta un puntero.
- **Los cambios sin conexión viven en memoria.** Si se cierra la pestaña estando sin conexión, se pierden.
- **Conservación del registro de auditoría:** no hay purga automática. Debe fijarla quien lo administre (lo
  dicen la política y la guía).
- **Un test inestable por falta de aislamiento, hallado y corregido tras el primer borrador de este informe:**
  `account.test.ts` (limitación de intentos en el borrado de cuenta) falló una vez en una ejecución en
  paralelo. Causa: un test de bloqueo de `auth-login.test.ts` liberaba el bloqueo de **todas** las filas
  `login:acct:%` con 5 fallos en la base de datos de pruebas compartida, así que podía desbloquear la cuenta
  del otro fichero entre su quinta contraseña errónea y la petición final, que entonces borraba la cuenta (204)
  en vez de responder 429. Un test desechable reprodujo justo eso (204). Ahora el test de inicio de sesión solo
  toca la clave de su propia cuenta. Era un fallo del test; la limitación en producción no intervenía. Después
  pasaron tres ejecuciones completas del servidor, aunque la ventana original era de unos cientos de
  milisegundos, así que eso es coherente con el arreglo, no una demostración por repetición.
- **Un fallo e2e intermitente, hallado y corregido tras el primer borrador de este informe:** en 1 de 7
  ejecuciones completas falló el test de fusión sin conexión al volver a conectar. Causa:
  `SyncProvider.connect()` no impedía intentos solapados, así que un aviso de red recuperada durante un intento
  en curso, o un temporizador de reintento antiguo, abría un segundo socket, y el cierre del socket sustituido
  informaba de "sin conexión". Se reprodujo de forma determinista con sockets falsos (2 de 3 tests unitarios
  nuevos fallaban con el código anterior) y se corrigió con un número de generación de conexión, cerrando el
  socket sustituido e ignorando los eventos de sockets antiguos. Tras el arreglo pasan los 3 tests unitarios y 3
  ejecuciones e2e completas seguidas pasaron 9 de 9. El fallo original era raro, así que darlo por corregido se
  apoya en la carrera reproducida más esas ejecuciones, no en una prueba prolongada.
- **No ha habido pruebas de penetración hechas por otra persona**; el fuzzing y los tests son míos.

## Decisiones que conviene conocer

Las 44 están en `DECISIONS.md`. Las que más condicionan el sistema: Yjs con servidor propio (ADR de
sincronización), la matriz de permisos compartida, los tickets WebSocket de un solo uso, las versiones como
instantáneas validadas, los ficheros web precargados con CSP estricta (ADR-037) y la imagen de servidor
empaquetada (ADR-041).

## Riesgos pendientes, de más a menos importante

1. El techo de un solo proceso y el parón sin explicar de la prueba de carga.
2. El despliegue no ejercitado y la ausencia de tests e2e en el flujo automático.
3. Un editor malintencionado puede llenar un tablero hasta el límite de tamaño con objetos arbitrarios (los
   clientes validan al leer).
4. Los cambios sin conexión no se guardan en disco.
5. Verificación solo en Chromium.

## Cómo revisarlo rápido

`README.md` para la visión general; `docs/THREAT-MODEL.md` y `docs/SECURITY-CONTROLS.md` para la seguridad, con
el test que respalda cada control; `docs/DEPLOYMENT.md` antes de exponerlo, y `docs/DEMO-SCRIPT.md` para grabar
la demostración.
