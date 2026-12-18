# Demo script (about 2 minutes)

Goal: show in one take that two people edit the same board live, and that nothing is lost when one of them
goes offline. Record two browser windows side by side (a GIF of the whole thing works well in a README).

## Before recording

```sh
docker compose up -d --wait
docker compose run --rm -e DEMO_SEED=yes app node dist/seed.mjs --reset
```

Note the password it prints. Use one normal window and one private window so the sessions are separate. Set
both to 1280x720 and zoom 100%. Close other tabs.

## Shots

1. **0:00 Sign in.** Window A: Ana (owner). Window B: Beto (editor). Both open "Taller de producto (demo)".
   _Say:_ "Same board, two people. Names and live cursors show who is here."
2. **0:15 Live editing.** In A, drag the yellow "Pruebas" rectangle; in B it moves at the same time. In B,
   add a sticky note and type a line; it appears in A as it is typed.
3. **0:35 Cursors.** Move the pointer in B across the board; A shows Beto's cursor with his name.
4. **0:45 Roles.** Open a third window as Carla (viewer). Try to draw: nothing happens, and the board shows "Solo lectura".
   _Say:_ "Enforced on the server, not only hidden in the UI."
5. **1:00 Offline.** In B open the browser devtools, Network, set Offline (or use the test switch). The
   status chip turns to "Sin conexión". Keep drawing in B; in A, add a different object at the same time.
6. **1:25 Reconnect.** Turn the network back on. Both sets of changes merge in both windows, nothing is
   lost. _Say:_ "CRDT merge, no conflicts to resolve."
7. **1:40 History.** Open Historial, save a version, delete a few objects, restore the version. Export SVG.
8. **1:55 Close.** Show the README architecture diagram and the security docs, one line each.

## Tips

Keep each action slow and deliberate; the point is visible simultaneity. Do not show the password prompt on
screen. Trim to under 10 MB if you embed a GIF in the README.
