import { DOC_KEYS } from '@lienzo/shared';
import { useEffect, useState } from 'react';
import * as Y from 'yjs';
import { api, type Role } from '../api/client.js';
import { Actions, createHistory } from '../editor/actions.js';
import { EditorController } from '../editor/controller.js';
import { Scene } from '../editor/scene.js';
import type { PeerStore } from '../sync/peers.js';
import { SyncProvider, type SyncStatus } from '../sync/provider.js';

export interface EditorBundle {
  controller: EditorController;
  scene: Scene;
  actions: Actions;
  peers: PeerStore;
}

export interface EditorState {
  editor: EditorBundle | null;
  status: SyncStatus;
  role: Role | null;
}

/**
 * Owns the document, the sync provider and the editor for one board. Everything is created inside
 * the effect so that React's development double-mount builds a fresh, live set instead of reusing
 * one that the first cleanup already tore down.
 */
export function useEditor(boardId: string): EditorState {
  const [editor, setEditor] = useState<EditorBundle | null>(null);
  const [status, setStatus] = useState<SyncStatus>('connecting');
  const [role, setRole] = useState<Role | null>(null);

  useEffect(() => {
    const doc = new Y.Doc();
    const objects = doc.getMap<unknown>(DOC_KEYS.objects);
    const scene = new Scene(objects);
    const history = createHistory(objects);
    const actions = new Actions(doc, objects, scene);
    const controller = new EditorController(scene, actions, history);
    const provider = new SyncProvider({
      doc,
      getTicket: () => api.wsTicket(boardId).then((r) => r.ticket),
      onStatus: setStatus,
      onRole: (r) => {
        setRole(r);
        actions.writable = r !== 'viewer';
      },
    });
    controller.onCursor = (world) => {
      provider.setCursor(world);
    };
    setEditor({ controller, scene, actions, peers: provider.peers });
    provider.start();
    return () => {
      provider.destroy();
      scene.destroy();
      history.destroy();
      doc.destroy();
      setEditor(null);
    };
  }, [boardId]);

  return { editor, status, role };
}
