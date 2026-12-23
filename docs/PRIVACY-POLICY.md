# Política de privacidad (ejemplo)

> Es una plantilla para quien administre una instancia de Lienzo, no asesoramiento legal. Sustituye lo que va
> entre corchetes, hazla revisar para tu jurisdicción y comprueba que coincide con lo que tu instancia hace de
> verdad.

**Responsable del tratamiento:** [nombre, dirección, correo de contacto]. **Última actualización:** [fecha].

## Qué datos recogemos y para qué

| Datos                                                                                                                                   | Para qué                                               | Base legal (RGPD)             |
| --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | ----------------------------- |
| Correo electrónico, nombre visible                                                                                                      | Crear e identificar tu cuenta y mostrar quién edita    | Contrato (art. 6.1.b)         |
| Contraseña                                                                                                                              | Iniciar sesión. Solo se guarda como hash argon2id      | Contrato                      |
| Tableros, objetos y versiones que creas                                                                                                 | Prestar el servicio que pides                          | Contrato                      |
| Tu rol en cada tablero e invitaciones                                                                                                   | Controlar quién puede ver o editar un tablero          | Contrato                      |
| Dirección IP y eventos de seguridad (inicio de sesión, intentos fallidos, reutilización de tokens, invitaciones, exportación y borrado) | Proteger las cuentas y el servicio e investigar abusos | Interés legítimo (art. 6.1.f) |
| Registros del servidor (metadatos de las peticiones, IP)                                                                                | Operar y proteger el servicio                          | Interés legítimo              |

No guardamos el contenido de los tableros en los registros, no usamos analítica, publicidad ni rastreo, y no
vendemos datos.

## Cookies y almacenamiento del navegador

Solo usamos cookies estrictamente necesarias, por lo que no hace falta aviso de consentimiento: un token de
acceso de corta duración y un token de refresco, ambos `HttpOnly`, `Secure` y `SameSite=Strict`, que sirven
únicamente para mantener tu sesión. No se guarda nada en `localStorage` ni en `sessionStorage`.

## Quién puede ver tus datos

Las personas miembro de un tablero ven su contenido y el nombre de quienes están conectados. Quien es
propietario de un tablero ve la lista de miembros. [Proveedor de alojamiento] trata los datos por cuenta nuestra
en [país o región]. No hay más destinatarios.

## Cuánto tiempo los conservamos

- Cuenta y tableros: hasta que los borres.
- Tokens de refresco: hasta que caducan o cierras sesión.
- Eventos de seguridad y registros: [plazo de conservación, por ejemplo 12 meses]. El programa no los purga
  solo; debe hacerlo quien administre la instancia.
- Copias de seguridad: [plazo]; pasado ese tiempo, los datos borrados desaparecen también de ellas.

## Tus derechos

En **Tableros > Tu cuenta** puedes **descargar tus datos** (cuenta, tableros y eventos de seguridad, en JSON) y
**eliminar tu cuenta**. Al eliminarla se borran de inmediato tu usuario, tus sesiones y los tableros de los que
eres propietario; los tableros en los que solo participas se mantienen para el resto. Para pedir rectificación,
limitación, oposición o hacer cualquier consulta, escribe a [contacto]. Puedes reclamar ante tu autoridad de
protección de datos ([por ejemplo, la AEPD en España]).

## Seguridad

Las contraseñas se guardan como hash, el tráfico usa HTTPS, el servidor comprueba los permisos en cada
petición y el código documenta sus controles en `docs/SECURITY-CONTROLS.md`. Para avisar de una vulnerabilidad,
consulta `SECURITY.md`.

## Cambios

Actualizaremos esta página y la fecha de arriba cuando cambien las prácticas.
