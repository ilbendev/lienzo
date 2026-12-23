import { PALETTE } from '@lienzo/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type Role, type User } from '../api/client.js';
import type { SyncStatus } from '../sync/provider.js';
import type { Tool } from '../editor/controller.js';
import { exportPng, download } from '../editor/export-png.js';
import { exportSvg } from '../editor/export-svg.js';
import { EditorCanvas } from './EditorCanvas.js';
import { HistoryPanel } from './HistoryPanel.js';
import { Icon, type IconName } from './Icon.js';
import { SharePanel } from './SharePanel.js';
import { TextEditor } from './TextEditor.js';
import { useEditor, type EditorBundle } from './useEditor.js';

const TOOLS: { tool: Tool; label: string; key: string }[] = [
  { tool: 'select', label: 'Seleccionar', key: 'V' },
  { tool: 'hand', label: 'Mano', key: 'H' },
  { tool: 'rect', label: 'Rectángulo', key: 'R' },
  { tool: 'ellipse', label: 'Elipse', key: 'O' },
  { tool: 'arrow', label: 'Flecha', key: 'A' },
  { tool: 'line', label: 'Línea', key: 'L' },
  { tool: 'text', label: 'Texto', key: 'T' },
  { tool: 'sticky', label: 'Nota adhesiva', key: 'N' },
  { tool: 'draw', label: 'Dibujo libre', key: 'P' },
];
const STATUS_LABEL = {
  connecting: 'Conectando…',
  online: 'Conectado',
  offline: 'Sin conexión: tus cambios se enviarán al volver',
  forbidden: 'Ya no tienes acceso a este tablero',
} as const;
const COLOR_NAMES: Record<string, string> = {
  '#1e1e1e': 'negro',
  '#e03131': 'rojo',
  '#f08c00': 'naranja',
  '#2f9e44': 'verde',
  '#1971c2': 'azul',
  '#9c36b5': 'morado',
  '#ffffff': 'blanco',
  '#ffd43b': 'amarillo',
};

export function BoardPage({ boardId, user }: { boardId: string; user: User }) {
  const { editor, status, role } = useEditor(boardId);
  if (!editor)
    return (
      <p className="center" role="status">
        Cargando…
      </p>
    );
  return <BoardView boardId={boardId} user={user} editor={editor} status={status} role={role} />;
}

function BoardView({
  boardId,
  user,
  editor,
  status,
  role,
}: {
  boardId: string;
  user: User;
  editor: EditorBundle;
  status: SyncStatus;
  role: Role | null;
}) {
  const { controller, scene, actions, peers } = editor;
  const [people, setPeople] = useState(peers.people());
  useEffect(
    () =>
      peers.subscribe(() => {
        setPeople(peers.people());
      }),
    [peers],
  );
  const [name, setName] = useState('');
  const [sharing, setSharing] = useState(false);
  const [history, setHistory] = useState(false);
  const [, setTick] = useState(0);

  useEffect(() => {
    api
      .board(boardId)
      .then((r) => {
        setName(r.board.name);
      })
      .catch(() => {
        location.hash = '#/';
      });
  }, [boardId]);

  // The toolbar re-renders only when something it shows changes, not on every pointer move.
  const lastSnapshot = useRef('');
  const onFrame = useCallback(() => {
    const next = [
      controller.tool,
      [...controller.selection].join(','),
      controller.editingId ?? '',
      Math.round(controller.camera.zoom * 100),
      scene.size,
    ].join('|');
    if (next !== lastSnapshot.current) {
      lastSnapshot.current = next;
      setTick((t) => t + 1);
    }
  }, [controller, scene]);

  const readOnly = role === 'viewer';
  const selected = controller.selectedObjects();
  const first = selected[0];
  const editingId = controller.editingId;

  const press = (key: string, ctrl: boolean, shift: boolean) => () => {
    controller.keyDown({ key, ctrl, shift }, { w: 0, h: 0 });
  };
  const action = (label: string, icon: IconName, onClick: () => void, disabled: boolean) => (
    <button
      type="button"
      className="icon-button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
    >
      <Icon name={icon} />
    </button>
  );
  const nothing = readOnly || selected.length === 0;

  return (
    <div className="editor">
      <header className="topbar">
        <a href="#/" className="back">
          <Icon name="chevronLeft" />
          Tableros
        </a>
        <h1>{name}</h1>
        <ul className="people" aria-label="Participantes conectados" data-testid="people">
          <li>
            <span className="dot c1e1e1e" aria-hidden="true" />
            {user.displayName} (tú)
          </li>
          {people.map((p) => (
            <li key={p.userId}>
              <span className={`dot c${p.color.slice(1)}`} aria-hidden="true" />
              {p.name}
            </li>
          ))}
        </ul>
        <button
          type="button"
          onClick={() => {
            setHistory(true);
          }}
        >
          <Icon name="history" />
          Historial
        </button>
        {role === 'owner' && (
          <button
            type="button"
            className="primary"
            onClick={() => {
              setSharing(true);
            }}
          >
            <Icon name="share" />
            Compartir
          </button>
        )}
      </header>

      <div className="actions" role="toolbar" aria-label="Acciones y estilo">
        {action('Deshacer', 'undo', press('z', true, false), readOnly)}
        {action('Rehacer', 'redo', press('z', true, true), readOnly)}
        <span className="sep" aria-hidden="true" />
        {action('Duplicar', 'duplicate', press('d', true, false), nothing)}
        {action('Eliminar', 'trash', press('Delete', false, false), nothing)}
        {action('Agrupar', 'group', press('g', true, false), readOnly || selected.length < 2)}
        {action('Desagrupar', 'ungroup', press('g', true, true), nothing)}
        {action('Al frente', 'front', press(']', false, true), nothing)}
        {action('Al fondo', 'back', press('[', false, true), nothing)}
        <span className="sep" aria-hidden="true" />
        <span className="swatches" role="group" aria-label="Color del trazo">
          <span className="swatches-title" aria-hidden="true">
            Trazo
          </span>
          {PALETTE.map((c) => (
            <button
              key={c}
              type="button"
              className={`swatch c${c.slice(1)}`}
              aria-label={`Trazo ${COLOR_NAMES[c] ?? c}`}
              aria-pressed={(first?.stroke ?? controller.style.stroke) === c}
              disabled={readOnly}
              onClick={() => {
                controller.applyStyle({ stroke: c });
              }}
            />
          ))}
        </span>
        <span className="sep" aria-hidden="true" />
        <span className="swatches" role="group" aria-label="Color de relleno">
          <span className="swatches-title" aria-hidden="true">
            Relleno
          </span>
          <button
            type="button"
            className="swatch none"
            aria-label="Sin relleno"
            title="Sin relleno"
            disabled={readOnly}
            onClick={() => {
              controller.applyStyle({ fill: null });
            }}
          >
            <Icon name="none" size={14} />
          </button>
          {PALETTE.map((c) => (
            <button
              key={c}
              type="button"
              className={`swatch c${c.slice(1)}`}
              aria-label={`Relleno ${COLOR_NAMES[c] ?? c}`}
              aria-pressed={(first?.fill ?? controller.style.fill) === c}
              disabled={readOnly}
              onClick={() => {
                controller.applyStyle({ fill: c });
              }}
            />
          ))}
        </span>
        <span className="sep" aria-hidden="true" />
        <label className="inline-label">
          Grosor
          <select
            value={first?.strokeWidth ?? controller.style.strokeWidth}
            disabled={readOnly}
            onChange={(e) => {
              controller.applyStyle({ strokeWidth: Number(e.target.value) });
            }}
          >
            {[1, 2, 4, 8, 16].map((w) => (
              <option key={w} value={w}>
                {w}
              </option>
            ))}
          </select>
        </label>
        <span className="spacer" />
        <button
          type="button"
          aria-label="Exportar SVG"
          title="Exportar SVG"
          onClick={() => {
            download(new Blob([exportSvg(scene.all())], { type: 'image/svg+xml' }), `${name}.svg`);
          }}
        >
          <Icon name="download" size={15} />
          SVG
        </button>
        <button
          type="button"
          aria-label="Exportar PNG"
          title="Exportar PNG"
          onClick={() => {
            void exportPng(scene.all()).then((blob) => {
              if (blob) download(blob, `${name}.png`);
            });
          }}
        >
          <Icon name="download" size={15} />
          PNG
        </button>
      </div>

      <div
        className="tool-rail"
        role="toolbar"
        aria-label="Herramientas"
        aria-orientation="vertical"
      >
        {TOOLS.map(({ tool, label, key }) => (
          <button
            key={tool}
            type="button"
            className="icon-button"
            aria-pressed={controller.tool === tool}
            aria-label={label}
            title={`${label} (${key})`}
            disabled={readOnly && tool !== 'select' && tool !== 'hand'}
            onClick={() => {
              controller.setTool(tool);
            }}
          >
            <Icon name={tool} />
          </button>
        ))}
      </div>

      <div className="stage">
        {(status === 'offline' || status === 'forbidden') && (
          <p className="banner" role="alert">
            {status === 'offline'
              ? 'Sin conexión. Puedes seguir editando: los cambios se sincronizarán al reconectar.'
              : 'Ya no tienes acceso a este tablero.'}
          </p>
        )}
        <EditorCanvas controller={controller} peers={peers} onFrame={onFrame} />
        {editingId && !readOnly && (
          <TextEditor
            key={editingId}
            controller={controller}
            actions={actions}
            id={editingId}
            onDone={() => {
              controller.editingId = null;
              setTick((t) => t + 1);
            }}
          />
        )}
        {history && role && (
          <HistoryPanel
            boardId={boardId}
            role={role}
            onClose={() => {
              setHistory(false);
            }}
          />
        )}
        {sharing && (
          <SharePanel
            boardId={boardId}
            onClose={() => {
              setSharing(false);
            }}
          />
        )}
      </div>

      <footer className="statusbar">
        <span className="conn" role="status" data-testid="connection" data-status={status}>
          {STATUS_LABEL[status]}
        </span>
        <span data-testid="object-count">Objetos: {scene.size}</span>
        <span>Zoom: {Math.round(controller.camera.zoom * 100)}%</span>
        {readOnly && <strong>Solo lectura</strong>}
      </footer>
    </div>
  );
}
