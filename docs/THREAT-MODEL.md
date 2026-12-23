# Modelo de amenazas

Estado: revisado en la fase 7 (ver la revisión al final).

Contiene las amenazas según STRIDE y los casos de abuso. Cada amenaza enlaza con el control que la mitiga y el
test que la cubre (ver `SECURITY-CONTROLS.md`).

## Identidad y sesión (fase 1)

| Amenaza (STRIDE)          | Caso de abuso                                            | Control                                                                                                          | Test                                                                         |
| ------------------------- | -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Suplantación              | Relleno de credenciales o fuerza bruta contra una cuenta | Bloqueo progresivo por cuenta (5 fallos, 30 s que se duplican hasta 15 min)                                      | `test/auth-login.test.ts`, bloqueo progresivo                                |
| Suplantación              | Probar pocas contraseñas en muchas cuentas desde una IP  | Bloqueo por IP (20 fallos)                                                                                       | `test/auth-login.test.ts`, bloqueo de una IP                                 |
| Suplantación              | Averiguar qué usuarios existen con el inicio de sesión   | Mismo estado, cuerpo y coste de verificación para cuentas inexistentes                                           | `test/auth-login.test.ts`, misma respuesta                                   |
| Suplantación              | Reutilizar un token de refresco robado                   | Rotación con detección de reutilización y revocación de la familia                                               | `test/auth-session.test.ts`, detecta la reutilización                        |
| Suplantación              | Token de acceso falsificado o con `alg=none`             | Solo HS256; se exigen emisor, audiencia y caducidad                                                              | `test/auth-session.test.ts`, rechaza tokens alterados                        |
| Manipulación              | Una petición de otro sitio cambia el estado              | Lista de orígenes, Sec-Fetch-Site, cabecera propia, SameSite=Strict                                              | `test/csrf-headers.test.ts`                                                  |
| Repudio                   | Se discute un inicio de sesión o un robo de token        | Registro de auditoría de solo inserción (el rol de la app no puede modificarlo ni borrarlo)                      | `test/throttle.test.ts` (privilegios), `test/auth-login.test.ts` (auditoría) |
| Revelación de información | Una fuga de la base de datos expone sesiones             | Tokens de refresco guardados como SHA-256; contraseñas con argon2id                                              | `test/auth-session.test.ts` (hash), `test/auth-register.test.ts`             |
| Revelación de información | Secretos en los registros                                | Censura y no se registran cuerpos                                                                                | `test/csrf-headers.test.ts`, higiene de registros                            |
| Denegación de servicio    | Registros masivos o cuerpos enormes                      | Límites por IP y por correo, cuerpo máximo de 16 KiB                                                             | `test/auth-register.test.ts`, `test/csrf-headers.test.ts`                    |
| Denegación de servicio    | Bloquear a propósito la cuenta de otra persona           | Los bloqueos tienen un máximo de 15 min y el contador por IP no afecta a la dueña real. Riesgo residual aceptado | documentado                                                                  |
| Elevación de privilegios  | El rol de la app altera el esquema o la auditoría        | Rol de migración separado; el de la app solo manipula datos                                                      | `test/throttle.test.ts`, privilegios                                         |

## Tableros, miembros e invitaciones (fase 2)

| Amenaza (STRIDE)          | Caso de abuso                                             | Control                                                                  | Test                                                |
| ------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------ | --------------------------------------------------- |
| Elevación de privilegios  | Un lector o editor renombra, borra, invita o cambia roles | Matriz rol x acción comprobada en cada petición                          | `test/boards-authz.test.ts`, matriz                 |
| Elevación de privilegios  | Hacerse propietario cambiando un rol o con una invitación | El rol de propietario no se puede asignar; índice único de propietario   | `test/boards-authz.test.ts`, `test/invites.test.ts` |
| Revelación de información | IDOR: leer el tablero de otro equipo por su id            | Consulta de pertenencia y el mismo 404                                   | `test/boards-authz.test.ts`, IDOR                   |
| Revelación de información | Mezclar ids (invitación del tablero B bajo el tablero A)  | Consultas acotadas por el id de tablero de la ruta                       | `test/boards-authz.test.ts`                         |
| Revelación de información | Un miembro recopila correos                               | Los correos solo los ve el propietario                                   | `test/boards-authz.test.ts`                         |
| Suplantación              | Adivinar tokens de invitación                             | Tokens de 256 bits y bloqueo progresivo por IP                           | `test/invites.test.ts`, limitación                  |
| Suplantación              | Enlace de invitación filtrado o antiguo                   | Caducidad y revocación                                                   | `test/invites.test.ts`                              |
| Manipulación              | Repetir una invitación cambia el rol de un miembro        | Los miembros conservan su rol                                            | `test/invites.test.ts`                              |
| Revelación de información | Una fuga de la base de datos expone enlaces de invitación | Solo se guarda el hash de los tokens                                     | `test/invites.test.ts`                              |
| Denegación de servicio    | Tableros, miembros o invitaciones sin límite              | Límites por usuario y por tablero                                        | `test/boards-authz.test.ts`, `test/invites.test.ts` |
| Repudio                   | Se discute un cambio de rol o una expulsión               | Eventos de auditoría con autor y destinatario                            | `test/invites.test.ts`                              |
| Revelación de información | Una sesión robada borra la cuenta                         | El borrado pide la contraseña y comparte el bloqueo del inicio de sesión | `test/account.test.ts`                              |

## Canal en tiempo real (fase 3)

| Amenaza (STRIDE)          | Caso de abuso                                                                         | Control                                                                                      | Test                                                        |
| ------------------------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Suplantación              | Conectarse a un tablero sin sesión                                                    | Ticket obtenido por HTTPS autenticado, ligado al tablero y de un solo uso                    | `test/realtime-sync.test.ts`, `test/realtime-abuse.test.ts` |
| Suplantación              | Repetir o robar un ticket                                                             | Vida de 30 s, uso único atómico, guardado como hash y fuera de la URL                        | `test/realtime-abuse.test.ts`                               |
| Suplantación              | Secuestro del WebSocket desde otro origen                                             | Lista de orígenes al establecer la conexión; el socket no se autentica con cookies           | `test/realtime-abuse.test.ts`                               |
| Manipulación              | Un lector envía cambios del documento                                                 | Se descartan, se notifican y se auditan; si insiste, se le desconecta                        | `test/realtime-sync.test.ts`, `test/realtime-abuse.test.ts` |
| Manipulación              | Trama, cambio o vector de estado mal formados                                         | Decodificador estricto, validación previa y cierre con 1007                                  | `test/realtime-abuse.test.ts`                               |
| Manipulación              | Cambios que apuntan a estado no visto para inflar la memoria                          | Se detectan las estructuras pendientes, se descartan y se cierra la conexión                 | `test/realtime-abuse.test.ts`                               |
| Elevación de privilegios  | Un miembro expulsado o degradado sigue escribiendo                                    | El rol se relee cada 5 s y ante cambios; se cierra o degrada el socket                       | `test/realtime-sync.test.ts`                                |
| Denegación de servicio    | Tramas gigantes, inundación de mensajes o de conexiones                               | Límite de trama, cubo de fichas y topes por usuario, IP y tablero                            | `test/realtime-abuse.test.ts`                               |
| Denegación de servicio    | Documento que crece sin límite                                                        | Tope de bytes, tope de objetos con vuelta atrás y compactación periódica                     | `test/realtime-abuse.test.ts`, `test/realtime-sync.test.ts` |
| Denegación de servicio    | Conexiones muertas o mudas que retienen recursos                                      | Latido ping/pong, tiempos de espera y corte de consumidores lentos                           | `test/realtime-abuse.test.ts`                               |
| Revelación de información | Ver el contenido de otro tablero en el servidor compartido                            | Un documento por tablero; el acceso se decide por conexión desde la base de datos            | `test/realtime-sync.test.ts`                                |
| Manipulación              | Un editor escribe objetos hostiles (texto enorme, formas raras, cadenas como scripts) | El cliente valida cada objeto con zod, ignora los no válidos y pinta el texto con `fillText` | `objects.test.ts`, `editor.test.ts`                         |
| Suplantación              | Hacerse pasar por otra persona en la presencia                                        | El cliente solo envía color y cursor; el servidor pone el nombre y el id                     | `test/realtime-presence.test.ts`                            |
| Manipulación              | Mensajes de presencia mal formados o enormes                                          | Esquema estricto, tope de 512 bytes y cierre con 1007                                        | `presence.test.ts`, `test/realtime-presence.test.ts`        |
| Revelación de información | La presencia de un tablero se ve en otro                                              | La retransmisión se filtra por id de tablero                                                 | `test/realtime-presence.test.ts`                            |
| Elevación de privilegios  | Un editor o lector restaura o borra versiones                                         | Restaurar y borrar son solo del propietario; si no, 403                                      | `test/versions.test.ts`                                     |
| Elevación de privilegios  | Usar el id de una versión de otro tablero                                             | La versión se busca con el id del tablero y la pertenencia; si no, 404                       | `test/versions.test.ts`                                     |
| Manipulación              | Contenido hostil acaba en una instantánea o restauración                              | Se valida al escribir y al restaurar; lo no válido se descarta                               | `test/versions.test.ts`                                     |
| Manipulación              | Texto malicioso convertido en contenido activo en un SVG exportado                    | Elementos y atributos en lista permitida, texto escapado y colores estrictos                 | `export-svg.test.ts`                                        |
| Denegación de servicio    | Llenar el almacenamiento con versiones                                                | 30 por tablero, poda de las automáticas y 409 si todas tienen nombre                         | `test/versions.test.ts`                                     |
| Residual                  | Los cambios sin conexión se pierden al cerrar la pestaña                              | Solo se guardan en memoria (nada del tablero en el navegador)                                | documentado en ADR-036                                      |

## Entrega de la aplicación web (fase 7)

| Amenaza (STRIDE)          | Caso de abuso                                                            | Control                                                                                   | Test                                         |
| ------------------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- | -------------------------------------------- |
| Manipulación              | Un script inyectado se ejecuta en la página (XSS almacenado o reflejado) | Sin código en línea ni eval, `script-src 'self'`, Trusted Types y texto pintado en canvas | `test/web.test.ts`, `e2e/production.spec.ts` |
| Manipulación              | Clickjacking                                                             | `frame-ancestors 'none'`, COOP                                                            | `test/web.test.ts`                           |
| Revelación de información | Recorrido de directorios al servir ficheros                              | Se responde desde un mapa precargado, nunca desde la ruta pedida                          | `test/web.test.ts`                           |
| Revelación de información | Errores del enrutador que revelan el framework o repiten la entrada      | Cuerpo `invalid_request` uniforme                                                         | `test/fuzz.test.ts`                          |
| Denegación de servicio    | Tráfico HTTP y WebSocket mal formado u hostil                            | Esquemas estrictos, topes y códigos de cierre, con fuzzing en los tests                   | `test/fuzz.test.ts`                          |

## Revisión de la fase 7

Se volvió a repasar cada componente con STRIDE: sesiones y cookies, matriz de permisos, invitaciones,
negociación y tráfico WebSocket, presencia, persistencia y compactación, versiones, exportaciones, entrega web y
cadena de construcción y dependencias. La revisión encontró un defecto, ya corregido (los errores del enrutador
revelaban el framework y repetían la entrada, ADR-038), y cerró una carencia de endurecimiento (la web tiene
ahora su propia política estricta, ADR-037). Estos son los riesgos residuales, sin ocultar ninguno:

1. **Un solo proceso.** Los documentos abiertos y la presencia viven en un proceso de Node. Varias instancias
   repartirían los tableros entre ellas; haría falta un pub/sub compartido que no existe. Despliega una.
2. **Techo de carga.** 20 clientes en un tablero cumplen el objetivo con margen; 60 en la prueba de un solo
   proceso no (p95 de unos 570 ms), aunque ahí el lado cliente saturaba el bucle de eventos compartido, así que
   el límite real del servidor se desconoce. Además, una de seis ejecuciones con 20 clientes falló tras un parón
   largo que no se reprodujo ni se explicó.
3. **Forma de los objetos en el servidor.** Un editor puede escribir objetos de cualquier forma dentro de los
   límites de tamaño, ritmo y número; los validan los clientes y las instantáneas (ADR-025, ADR-028). Un editor
   hostil puede malgastar espacio hasta el tope del documento, no ejecutar código.
4. **Los cambios sin conexión viven en memoria** y se pierden si se cierra la pestaña (ADR-036).
5. **Confianza en el proxy.** Los límites por IP dependen de que `TRUST_PROXY` sea correcto; detrás de un proxy
   mal configurado, o bloquean a todos o a nadie. La guía de despliegue explica el ajuste.
6. **Aquí no se termina TLS.** HSTS y las cookies Secure presuponen HTTPS delante del servidor.
7. **Navegadores cubiertos.** La CSP, Trusted Types y los e2e solo se han verificado en Chromium (Edge).
8. **No se puede dibujar solo con teclado**; los menús, paneles y herramientas sí se manejan con él.
9. **Los tests de extremo a extremo están fuera del flujo automático.** El CI, CodeQL y el escaneo de la imagen
   se ejecutan en GitHub; las pruebas en navegador solo en local, con Node 26.
