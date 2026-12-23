# Guion de la demostración (unos 2 minutos)

Objetivo: enseñar en una sola toma que dos personas editan el mismo tablero en directo y que no se pierde nada
cuando una se queda sin conexión. Graba dos ventanas del navegador una al lado de la otra (un GIF de todo el
recorrido queda bien en un README).

## Antes de grabar

```sh
docker compose up -d --wait
docker compose run --rm -e DEMO_SEED=yes app node dist/seed.mjs --reset
```

Apunta la contraseña que muestra. Usa una ventana normal y otra privada para que las sesiones sean distintas.
Pon las dos a 1280x720 y con el zoom al 100 %. Cierra las demás pestañas.

## Tomas

1. **0:00 Entrar.** Ventana A: Ana (propietaria). Ventana B: Beto (editor). Abren "Taller de producto (demo)".
   _Decir:_ "El mismo tablero, dos personas. Los nombres y los cursores en directo muestran quién está."
2. **0:15 Edición en directo.** En A, arrastra el rectángulo amarillo "Pruebas"; en B se mueve a la vez. En B,
   añade una nota adhesiva y escribe una línea; aparece en A.
3. **0:35 Cursores.** Mueve el puntero en B por el tablero; en A se ve el cursor de Beto con su nombre.
4. **0:45 Roles.** Abre una tercera ventana como Carla (lectora). Intenta dibujar: no pasa nada y el tablero
   muestra "Solo lectura". _Decir:_ "Se comprueba en el servidor, no solo se oculta en la interfaz."
5. **1:00 Sin conexión.** En B abre las herramientas de desarrollo, Red, y elige "Sin conexión". La barra de
   estado cambia a "Sin conexión". Sigue dibujando en B; en A, añade a la vez un objeto distinto.
6. **1:25 Reconectar.** Vuelve a activar la red. Los cambios de las dos se fusionan en ambas ventanas y no se
   pierde nada. _Decir:_ "Fusión CRDT, sin conflictos que resolver."
7. **1:40 Historial.** Abre Historial, guarda una versión, borra algunos objetos y restaura la versión. Exporta
   a SVG.
8. **1:55 Cierre.** Muestra el diagrama de arquitectura del README y los documentos de seguridad, una frase
   para cada uno.

## Consejos

Haz cada acción despacio y con intención: lo importante es que se vea la simultaneidad. No muestres en pantalla
la contraseña. Recorta a menos de 10 MB si metes un GIF en el README.
