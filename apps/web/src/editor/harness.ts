import * as Y from 'yjs';
import { Actions, createHistory } from './actions.js';
import { EditorController } from './controller.js';
import { Scene } from './scene.js';

/** Builds a complete editor around a fresh (or given) document, for tests. */
export function makeEditor(doc: Y.Doc = new Y.Doc()) {
  const objects = doc.getMap<unknown>('objects');
  const scene = new Scene(objects);
  const history = createHistory(objects);
  const actions = new Actions(doc, objects, scene);
  const controller = new EditorController(scene, actions, history);
  return { doc, objects, scene, history, actions, controller };
}

/** Two-way in-memory sync between documents, standing in for the server. */
export function link(a: Y.Doc, b: Y.Doc): void {
  a.on('update', (u: Uint8Array, origin: unknown) => {
    if (origin !== 'link') Y.applyUpdate(b, u, 'link');
  });
  b.on('update', (u: Uint8Array, origin: unknown) => {
    if (origin !== 'link') Y.applyUpdate(a, u, 'link');
  });
}
