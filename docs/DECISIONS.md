# Registro de decisiones de arquitectura

ADR breves: contexto, decisión y consecuencias. Cada dependencia nueva tiene su entrada al añadirla.

## ADR-001 Monorepo con pnpm workspaces

Contexto: cliente y servidor comparten esquemas zod y tipos. Decisión: `apps/web`, `apps/server` y
`packages/shared`. Consecuencia: un solo lockfile y un solo CI; el código compartido se consume como fuente
TypeScript.

## ADR-002 TypeScript estricto, sin `any`

Decisión: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`; ESLint con `strictTypeChecked` y
`no-explicit-any`. TypeScript se fija en 5.9.3 porque las herramientas de typescript-eslint apuntan a 5.x; se
revisará cuando admitan 7.x.

## ADR-003 Fastify + `ws`

Decisión: servidor WebSocket propio que comparte el puerto HTTP mediante `upgrade`. Motivo: control total de las
comprobaciones de Origin y ticket y de los límites de mensajes, que socket.io ocultaría.

## ADR-004 Yjs para sincronizar

Decisión: CRDT de Yjs con los cambios guardados en PostgreSQL. Motivo: las ediciones sin conexión se fusionan
sin lógica de conflictos propia, y deshacer y rehacer por usuario viene con `UndoManager`.

## ADR-005 Kysely para el acceso a datos

Decisión: Kysely con SQL explícito y parametrizado y migraciones en SQL plano. Motivo: fácil de auditar y de
defender; no hay consultas generadas a escondidas.

## ADR-006 Canvas 2D con rbush

Decisión: pintado e índice espacial propios para detectar qué se toca. Alternativa: Konva, propuesta mediante un
ADR si no se cumple el objetivo de 2.000 objetos a 60 fps.

## ADR-007 argon2id

Decisión: paquete `argon2`, argon2id, 19 MiB de memoria, 2 iteraciones y paralelismo 1 (mínimo de OWASP).
Consecuencia: es un módulo nativo; la imagen debe construirse con la libc correspondiente.

## ADR-008 Sesiones

Decisión: token de acceso de vida corta más un token de refresco opaco y rotatorio (guardado como hash;
reutilizarlo revoca toda la familia), en cookies `HttpOnly; Secure; SameSite=Strict`. Nada en `localStorage`.

## ADR-009 Ticket para el WebSocket

Decisión: ticket de 256 bits, de un solo uso y 30 s (guardado como hash), obtenido por HTTPS autenticado. Los
tokens nunca aparecen en las URL.

## ADR-010 Roles de base de datos

Decisión: `lienzo_migrator` es propietario del esquema; `lienzo_app` solo manipula datos, mediante privilegios
por defecto. Está en `infra/postgres/init/01-roles.sh`.

## ADR-011 Límites de intentos en PostgreSQL

Decisión: contadores de intentos en la base de datos, por IP y por cuenta, con bloqueo progresivo. Motivo:
sobreviven a los reinicios y no requieren otro servicio.

## ADR-012 CI y herramientas en local

Decisión: `pnpm ci:local` ejecuta los mismos pasos que el flujo de GitHub porque `act` no está instalado y las
instalaciones globales están descartadas. Node 22 es el objetivo en CI y Docker; en local sirve Node >= 22.
Donde pnpm no está instalado se ejecuta con `npx pnpm@12.29.0`.

## ADR-013 Dependencias de la fase 0

Todas con licencia MIT, versiones exactas y lockfile en el repositorio: `typescript`, `eslint`, `@eslint/js`,
`typescript-eslint`, `prettier`, `husky`, `lint-staged`, `vitest`, `@types/node` y `zod`. El escaneo de
secretos usa la imagen de contenedor de `gitleaks`, fijada por etiqueta.

## ADR-014 Dependencias de la fase 1

Todas MIT, versiones exactas y lockfile en el repositorio. `fastify` (servidor HTTP, con registro pino y censura
de datos), `@fastify/cookie` (leer y escribir cookies), `kysely` + `pg` (SQL parametrizado, ADR-005), `argon2`
(ADR-007), `jose` (firma y verificación de JWT; preferido a código HMAC escrito a mano para que la confusión de
algoritmos y la comprobación de campos las gestione una biblioteca mantenida), `pino` (registros) y `tsx`
(ejecución en desarrollo). `kysely` se fijó entonces en 0.29.9 y no en 0.29.10 porque la versión más nueva tenía
menos de un día y la política de antigüedad de pnpm se deja activada; más tarde se actualizó a 0.29.10. Solo
`argon2` y `esbuild` pueden ejecutar scripts de instalación (`allowBuilds` en `pnpm-workspace.yaml`).

## ADR-015 Rotación del token de refresco: detección estricta de reutilización

Decisión: presentar un token de refresco ya rotado revoca toda su familia, sin margen de gracia. Consecuencia:
dos pestañas que renueven a la vez pueden cerrar la sesión. El cliente web debe serializar las renovaciones (una
sola en curso, compartida por todos). Además, cada familia tiene una vida máxima absoluta de 30 días, para que
una sesión robada no se pueda renovar indefinidamente.

## ADR-016 El token de acceso no tiene estado

Decisión: el JWT de acceso de 10 minutos se verifica solo por firma y campos, sin consultar la base de datos.
Consecuencia: las rutas REST protegidas comprueban además que la cuenta siga existiendo (una búsqueda por clave
primaria), así que borrar una cuenta surte efecto al momento. Una familia de refresco revocada puede seguir
usando su token de acceso en REST hasta 10 minutos. Las conexiones en tiempo real (fase 3) vuelven a comprobar
la pertenencia en la base de datos cada poco, que es donde la revocación debe ser rápida.

## ADR-017 El registro revela si un correo existe

Decisión: registrarse con un correo repetido responde un 409 genérico y cuesta lo mismo que un alta correcta
(la contraseña se procesa antes), pero el 409 sigue indicando que la dirección está en uso. Sin verificación por
correo no se puede ocultar. Lo acotan los límites de registro por IP y por dirección. El inicio de sesión, que es
el oráculo valioso, es totalmente uniforme en estado, cuerpo y tiempos.

## ADR-018 Autorización en los tableros

Decisión: una tabla (`packages/shared/src/authz.ts`) asigna a cada rol sus acciones, y todas las rutas de tablero
pasan por `authorize()` en `apps/server/src/boards/access.ts`, que lee la pertenencia en la base de datos en cada
petición. Quien no es miembro y los ids mal formados reciben el mismo 404, así que no se pueden sondear ids; los
miembros sin permiso reciben 403. Los ids de tablero son UUID aleatorios, pero lo que los protege es la
comprobación de pertenencia. La interfaz usa la misma tabla para ocultar controles, nunca para conceder acceso.

## ADR-019 Un propietario, fijado al crear el tablero

Decisión: un tablero tiene exactamente un propietario, garantizado por un índice único parcial, y la propiedad
nunca se transfiere ni se concede con invitaciones o cambios de rol. Motivo: elimina toda una clase de escaladas
de privilegios y los casos límite del último propietario. Consecuencia: el propietario que quiera irse debe
borrar el tablero.

## ADR-020 Invitaciones

Decisión: los enlaces llevan un token aleatorio de 256 bits guardado como SHA-256, con rol (solo editor o
lector), caducidad (de 1 h a 30 días), revocación y un máximo de 20 invitaciones activas por tablero. Se pueden
usar varias veces hasta que caducan o se revocan. Canjear uno nunca cambia el rol de un miembro existente. Los
canjes fallidos cuentan para un bloqueo progresivo por IP.

## ADR-021 Conservación de la auditoría y borrado

Decisión: borrar una cuenta elimina el usuario, sus tableros, sus pertenencias y sus sesiones. El registro de
auditoría es de solo inserción para el rol de la app, así que sus filas conservan el id opaco del usuario y la IP
por motivos de seguridad; la política de privacidad (fase 8) lo indica, junto con el plazo de conservación.

## ADR-022 Dependencias de la fase 3

Todas MIT, versiones exactas y lockfile en el repositorio. `yjs` (CRDT), `lib0` (las primitivas de codificación
que usa el propio Yjs, declaradas porque las funciones del protocolo las importan), `ws` y `@types/ws` (servidor
WebSocket, ADR-003). `ws` 8.23.3 se publicó el día anterior a añadirlo; cumple la política de antigüedad de pnpm.
El protocolo de sincronización de tres mensajes está implementado en `packages/shared/src/realtime.ts` en lugar
de depender de `y-protocols`: son unas 40 líneas, y tenerlo propio permite al servidor validar cada trama antes
de que Yjs la vea. Las tramas de presencia se aceptan y se ignoran hasta la fase 5.

## ADR-023 Saludo del WebSocket

Decisión: el ticket viaja en la primera trama de texto tras abrir la conexión, nunca en la URL, así que no puede
llegar a registros de acceso, proxies ni a la cabecera Referer. Flujo: un `POST /api/boards/:id/ws-ticket`
autenticado devuelve un ticket de 256 bits (se guarda el SHA-256, vive 30 s y es de un solo uso mediante un
`DELETE ... RETURNING` atómico); el navegador abre `/ws` (Origin debe estar permitido y se comprueba antes de
completar la conexión) y tiene 5 s para enviar `{ticket}`. En ese momento se vuelve a comprobar la pertenencia,
porque el ticket solo demuestra quién era el usuario 30 segundos antes. Si falla, el socket se cierra con 4401
(ticket no válido) o 4403 (sin acceso).

## ADR-024 Persistencia y compactación

Decisión: el documento abierto vive en memoria; los cambios se agrupan durante 200 ms, se fusionan y se añaden a
`ydoc_updates` como una fila. La compactación reúne `ydoc_state` y los cambios guardados en un estado nuevo
(descartando lo borrado) cada 500 filas, cada 5 minutos de actividad y cuando se va el último cliente.
Consecuencia: si el servidor se cae se pierden como mucho los últimos 200 ms; los clientes los conservan y los
reenvían al reconectar, porque el saludo de sincronización intercambia vectores de estado.

## ADR-025 Qué valida el servidor en el documento

Decisión: el servidor controla quién puede escribir (rol), el tamaño de trama, el ritmo, los bytes totales del
documento y el número de objetos, y rechaza cambios que dependan de un estado desconocido. Si un cambio supera el
límite de objetos, el servidor quita exactamente las claves que añadió y desconecta a quien lo envió. No valida
la forma de cada objeto: los editores son colaboradores de confianza, y el pintado de la fase 4 debe analizar
cada objeto a la defensiva y pintar el texto como texto. No se pueden imponer esquemas dentro de los mapas de
Yjs sin inspeccionar a fondo cada cambio, lo que sería desproporcionado para este proyecto.

## ADR-026 Tiempo hasta revocar

Decisión: la pertenencia se relee en la base de datos cada 5 s por cada tablero abierto, y de inmediato tras
cualquier llamada a la API que cambie roles, quite miembros o borre el tablero. El socket de un miembro
expulsado se cierra (4403); un cambio de rol se aplica a la conexión abierta y se le comunica.

## ADR-027 Dependencias de la web

Decisión: `react` y `react-dom` 19 (interfaz), `vite` y `@vitejs/plugin-react` (compilación y servidor de
desarrollo, con proxy al API en el mismo origen), `rbush` (índice espacial para detectar toques y descartar lo
que no se ve), `yjs` y `lib0` (lado cliente del protocolo) y `@playwright/test` (tests de extremo a extremo con
dos contextos de navegador). Todas están mantenidas, son MIT salvo Playwright (Apache-2.0) y quedan fijadas por
el lockfile. `ws` y `@types/*` son solo de desarrollo (el cliente que genera carga en la prueba de rendimiento y
las declaraciones de tipos). No se añadió gestor de estado, enrutador, framework CSS ni biblioteca de lienzo: el
enrutado es un analizador de hash de 20 líneas y el editor es Canvas 2D sin más.

## ADR-028 Modelo de objetos del documento

Decisión: el documento tiene un `Y.Map` de primer nivel llamado `objects`; cada entrada es un `Y.Map` de
propiedades primitivas (id, type, x, y, w, h, rotation, z, stroke, fill, strokeWidth, text, fontSize, group,
points). Las ediciones simultáneas de propiedades distintas del mismo objeto se fusionan; en la misma propiedad
gana la última escritura. Todo lo que se lee pasa por `parseObject()` (zod, en `packages/shared`): los tipos
desconocidos, números no finitos o enormes, colores no hexadecimales, textos o listas de puntos demasiado
grandes y las entradas cuyo `id` no coincide con su clave se ignoran y no se pintan. Esto cierra en el cliente
el riesgo residual anotado en ADR-025.

## ADR-029 Deshacer y rehacer por usuario

Decisión: `Y.UndoManager` solo sigue las transacciones de origen local, así que deshacer revierte los cambios
propios y nunca los de los demás. Cada gesto del puntero y cada orden de teclado es un paso
(`stopCapturing()` entre gestos). Los lectores nunca crean transacciones locales.

## ADR-030 Pintado

Decisión: Canvas 2D con un bucle `requestAnimationFrame` que solo pinta si hay cambios, escalado según la
densidad de píxeles, descarte de lo que queda fuera de la vista mediante el índice espacial y omisión de objetos
menores de un píxel. No hizo falta Konva: la prueba con 2.000 objetos cumple el objetivo por fotograma (ver el
README). Todo el texto se pinta con `fillText`; la única entrada de texto en el DOM es un `<textarea>` cuyo valor
se lee como texto plano. El trazo a mano alzada es local hasta soltar el puntero, así que es un solo objeto y no
cientos de cambios intermedios.

## ADR-031 Proxy de desarrollo y CSP

Decisión: en desarrollo, Vite sirve la app en `localhost:5173` y redirige `/api` y `/ws` al API, para que las
cookies, la comprobación de `Origin` y la ruta del WebSocket se comporten como en producción. La CSP estricta de
producción se define y verifica en la fase 7; la app ya evita scripts en línea, atributos `style` en elementos
estáticos e `innerHTML`. Excepción conocida: la caja de edición de texto se coloca con un atributo `style`
calculado (CSSOM, que `style-src-attr` solo permite si se activa); la fase 7 lo pasará a propiedades CSS
personalizadas fijadas mediante CSSOM, para no necesitar nunca `unsafe-inline`.

## ADR-032 Protocolo de presencia

Decisión: la presencia viaja en la trama que ya existía, como JSON pequeño (sin depender de `y-protocols`). Un
cliente solo puede enviar `{color, cursor}`: el color debe ser uno de la paleta y el cursor es `null` o dos
números finitos dentro del límite de coordenadas. Cualquier otra forma, campo extra, UTF-8 no válido o más de
512 bytes cierra la conexión con 1007. La identidad la pone el servidor: lo retransmitido lleva el nombre visible
de la cuenta (leído de la base de datos, recortado, sin caracteres de control y de 40 caracteres como máximo), el
id de usuario y un id aleatorio por conexión. Así un cliente no puede hacerse pasar por otra persona, lo que es
más estricto que validar un nombre que él elija. La presencia solo llega a conexiones del mismo tablero, nunca se
guarda y se envía como foto fija a quien entra tarde; al cerrarse un socket por cualquier motivo, incluida la
revocación, se emite un `leave`. Los lectores pueden mostrar cursor: la presencia no escribe en el documento. El
cliente limita los movimientos a unos 20 por segundo y el cubo de fichas por conexión sigue frenando avalanchas.

## ADR-033 Estado de la conexión en el navegador

Decisión: la barra de estado muestra conectando, conectado, sin conexión y sin acceso, y un aviso indica que los
cambios siguen en local. La sincronización escucha los eventos `offline` y `online` del navegador, así que un
corte se nota al instante y al volver la red se reconecta sin esperar al temporizador. Los cambios hechos sin
conexión permanecen en el documento y se intercambian en el saludo de sincronización. La batería completa de
pruebas de reconexión corresponde a la fase 6.

## ADR-034 Versiones y restauración

Decisión: una versión es una foto en JSON de los objetos del tablero en `board_versions` (jsonb), no un cambio de
Yjs en bruto. El servidor la construye desde el documento abierto pasando por `parseObject`, así que nunca se
guardan entradas no válidas, y al restaurar los datos se vuelven a validar antes de tocar el documento.
Restaurar es una transacción normal de Yjs que iguala los objetos actuales a la foto (borra los sobrantes y
actualiza lo cambiado), así que los clientes la reciben como un cambio cualquiera y se conserva el historial del
CRDT. Antes de cada restauración se guarda el estado actual como versión automática "Antes de restaurar", de modo
que la propia restauración se puede deshacer. Roles: cualquier miembro puede listar, editores y propietarios
pueden crear y solo el propietario puede restaurar o borrar. El id de versión se busca siempre junto con el id de
tablero de la URL. Límite: 30 por tablero; si está lleno se descarta la automática más antigua, y si todas tienen
nombre se rechaza la petición (409). También se toma una foto automática cuando la última persona deja un tablero
modificado, como mucho una cada 10 minutos. Las versiones se borran con el tablero; al borrar una cuenta se anula
el enlace con su autor. Consecuencia: una foto restaura los objetos, no el historial interno del CRDT.

## ADR-035 Exportaciones

Decisión: el SVG y el PNG se generan en el navegador a partir de la escena validada y abarcan todo el tablero, no
solo la vista. El generador de SVG solo emite números formateados por una función, colores que cumplen
`^#[0-9a-f]{6}$` (si no, uno por defecto) y texto pasado por un escapado XML que además quita los caracteres
ilegales en XML. Usa un conjunto fijo de elementos y atributos, sin ids, enlaces, estilos, scripts ni contenido
externo; un test impone esa lista ante entradas hostiles. El PNG reutiliza el pintado de pantalla en un lienzo
oculto de como máximo 8192 px por lado. Los nombres de fichero se reducen a letras, dígitos, `_` y `-`. El ancho
del texto en el SVG usa un avance medio por carácter, así que los saltos de línea pueden diferir un poco.

## ADR-036 Edición sin conexión y reconexión

Decisión: sin cola aparte. Los cambios hechos sin conexión viven en el documento Yjs local, y el intercambio de
vectores de estado al reconectar envía justo lo que le falta al servidor y trae lo que le falta al cliente, así
que las ediciones simultáneas de varias personas se fusionan sin pérdidas. La sincronización reintenta con espera
exponencial con variación aleatoria (máximo 10 s), reconecta en cuanto el navegador dice que hay red y pide un
ticket nuevo en cada intento. Limitación: los cambios solo están en memoria, así que cerrar la pestaña sin
conexión los pierde (no se añadió persistencia en IndexedDB: metería contenido del tablero en el almacenamiento
del navegador, lo que exige su propia revisión de amenazas).

## ADR-037 Servir la web y su política de seguridad de contenido

Decisión: si `WEB_DIST` apunta a la web compilada, el servidor del API la sirve. Los ficheros se leen una vez al
arrancar en un mapa por ruta de URL y solo se responde desde ese mapa, así que ninguna ruta pedida llega al
sistema de ficheros (ningún `..` ni truco de codificación sale de la carpeta, y no hace falta otra dependencia).
Las páginas llevan `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'`
más la forma `ws(s)` de cada origen permitido (no todos los navegadores consideran `ws:` parte de `'self'`),
`base-uri 'none'`, `form-action 'self'`, `frame-ancestors 'none'`, `object-src 'none'` y
`require-trusted-types-for 'script'`. No hay `unsafe-inline` ni `unsafe-eval`. Las respuestas del API mantienen
`default-src 'none'` y `no-store`; los recursos con hash en el nombre se cachean un año. Trusted Types destapó un
problema real: zod prueba `new Function` al arrancar y la política lo bloquea. La entrada del navegador importa
ahora primero `@lienzo/shared/jitless`, que desactiva esa prueba. Verificado en un navegador real contra la
compilación de producción (`e2e/production.spec.ts`): sin infracciones al dibujar, editar texto, exportar y
abrir paneles. Consecuencia: hay que reiniciar el servidor tras recompilar la web, porque los ficheros se cargan
una vez.

## ADR-038 Errores uniformes del enrutador

Decisión: el gancho `frameworkErrors` de Fastify devuelve `{"error":"invalid_request"}` para los errores del
propio enrutador. Lo encontró el fuzzer HTTP: un parámetro de ruta demasiado largo producía un 414 cuyo cuerpo
repetía la ruta pedida y un código interno (`FST_ERR_MAX_PARAM_LENGTH`), lo que revela el framework y refleja la
entrada.

## ADR-039 Fuzzing y pruebas de carga

Decisión: los fuzzers son tests de integración normales con un generador con semilla (`FUZZ_SEED` repite un
fallo). El fuzzer HTTP envía 1.500 peticiones a todas las rutas con cuerpos hostiles, tipos de contenido
erróneos, claves de contaminación de prototipos, cargas de SQL y de rutas e identificadores mal formados, y falla
ante cualquier 5xx o respuesta que filtre una traza, una ruta o un mensaje de base de datos. Los fuzzers de
WebSocket envían tramas aleatorias, mutadas, truncadas y enormes tras autenticarse, basura antes de hacerlo y una
avalancha de conexiones, mientras otra persona sigue editando; el código de cierre 1011 (error interno) es
siempre un fallo. La prueba de carga (`pnpm --filter @lienzo/server load`) va aparte: N clientes WebSocket reales
en un tablero, cada uno con 10 ediciones por segundo, midiendo desde la edición hasta que llega a los demás.
Cliente y servidor comparten un proceso de Node y un bucle de eventos, así que las cifras son pesimistas para el
servidor y la medida se degrada si el lado cliente se satura antes.

## ADR-040 Herramientas de accesibilidad y licencias

Decisión: `@axe-core/playwright` (solo desarrollo, MPL-2.0 como `axe-core`) comprueba las reglas WCAG 2.0/2.1 A y
AA en las pantallas de acceso, registro, lista de tableros, editor, compartir e historial. MPL-2.0 es copyleft a
nivel de fichero y se aplica a modificaciones de esos ficheros; los paquetes se usan sin modificar, solo en los
tests, y no se distribuyen. Todas las dependencias de producción son MIT, ISC, Apache-2.0 o BSD. Las
comprobaciones automáticas solo encuentran parte de los problemas, así que se complementan con un test de
teclado, pero para dibujar sigue haciendo falta un puntero.

## ADR-041 Imagen de producción y conjunto de compose

Decisión: un `Dockerfile` multietapa. La etapa de construcción instala desde el lockfile, compila la web y
empaqueta el servidor con esbuild (ya presente en el lockfile por Vite; fijado como dependencia directa de
desarrollo del servidor) en tres ficheros: servidor, migración y datos de demostración. El código propio se
empaqueta; los paquetes de terceros quedan fuera y se instalan con `pnpm deploy --prod`, así que `argon2` nativo
conserva su binario precompilado y la imagen no tiene TypeScript, dependencias de desarrollo ni fuentes. La
etapa final usa la imagen Node 22 Debian slim fijada por digest, se ejecuta como el usuario sin privilegios
`node` y está pensada para un sistema de ficheros de solo lectura, sin capacidades y con `no-new-privileges`;
compose aplica las tres cosas. Las migraciones van en un servicio de un solo uso, el único que recibe la
contraseña de migración, así que la app permanente solo tiene el rol que manipula datos. La app de compose
escucha en 127.0.0.1 y arranca en modo producción, por lo que el HTTP sin cifrar solo funciona en `localhost`. Un
clon nuevo no necesita pasos manuales: el script `prepare` de la raíz crea `.env` con secretos aleatorios si
falta.

## ADR-042 Datos de demostración

Decisión: `dist/seed.mjs` crea tres cuentas (propietaria, editor y lectora), un tablero con contenido y una
versión guardada. Usa las mismas rutas de código que la app (hash argon2id, objetos validados, función de
versiones), muestra una vez una contraseña aleatoria, se niega a sobrescribir cuentas existentes sin `--reset` y
en producción solo se ejecuta si `DEMO_SEED=yes`. Las cuentas usan el dominio reservado `.example`.

## ADR-043 Controles de la cuenta en la interfaz

Decisión: al escribir la política de privacidad se vio que la exportación y el borrado de la cuenta existían en el
API y en los tests pero no en la interfaz, así que nadie podía ejercer el derecho que la política promete. La
lista de tableros tiene ahora "Descargar mis datos" y "Eliminar mi cuenta" (pide la contraseña), cubiertos por un
test e2e que además demuestra que la cuenta borrada ya no puede entrar.

## ADR-044 Sin peticiones automáticas de actualización de dependencias

Decisión: la configuración de Dependabot se quitó tras la primera publicación, para que ninguna cuenta
automática abra peticiones ni figure como colaboradora. Se mantienen las versiones exactas con lockfile,
`pnpm audit` en CI, el escaneo de la imagen y CodeQL. Se pierde que nadie avisa de una versión o un aviso de
seguridad nuevos hasta que vuelve a ejecutarse el CI. Actualizar es ahora una tarea manual (`pnpm outdated`,
`pnpm audit:deps` y los digests fijados de las acciones y de la imagen base), aplicada a mano y verificada como
cualquier otro cambio.
