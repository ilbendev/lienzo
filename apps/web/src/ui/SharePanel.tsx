import { useState } from 'react';
import { api } from '../api/client.js';

export function SharePanel({ boardId, onClose }: { boardId: string; onClose: () => void }) {
  const [role, setRole] = useState<'editor' | 'viewer'>('editor');
  const [hours, setHours] = useState(24);
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const create = () => {
    setError(null);
    api
      .createInvite(boardId, role, hours)
      .then((r) => {
        setLink(`${location.origin}/#/join/${r.token}`);
      })
      .catch(() => {
        setError('No se pudo crear la invitación.');
      });
  };

  return (
    <section
      className="panel"
      aria-label="Compartir tablero"
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
    >
      <h2>Compartir</h2>
      <label>
        Permisos
        <select
          value={role}
          onChange={(e) => {
            setRole(e.target.value === 'viewer' ? 'viewer' : 'editor');
          }}
        >
          <option value="editor">Puede editar</option>
          <option value="viewer">Solo puede ver</option>
        </select>
      </label>
      <label>
        Caduca en
        <select
          value={hours}
          onChange={(e) => {
            setHours(Number(e.target.value));
          }}
        >
          <option value={1}>1 hora</option>
          <option value={24}>1 día</option>
          <option value={168}>7 días</option>
          <option value={720}>30 días</option>
        </select>
      </label>
      <button type="button" className="primary" onClick={create}>
        Crear enlace
      </button>
      {link && (
        <label>
          Enlace de invitación
          <input
            readOnly
            value={link}
            data-testid="invite-link"
            onFocus={(e) => {
              e.currentTarget.select();
            }}
          />
        </label>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button type="button" onClick={onClose}>
        Cerrar
      </button>
    </section>
  );
}
