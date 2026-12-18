import { useCallback, useEffect, useState } from 'react';
import { api, type Role, type VersionSummary } from '../api/client.js';

const fmt = new Intl.DateTimeFormat('es', { dateStyle: 'short', timeStyle: 'short' });

export function HistoryPanel({
  boardId,
  role,
  onClose,
}: {
  boardId: string;
  role: Role;
  onClose: () => void;
}) {
  const [versions, setVersions] = useState<VersionSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .versions(boardId)
      .then((r) => {
        setVersions(r.versions);
      })
      .catch(() => {
        setError('No se pudo cargar el historial.');
      });
  }, [boardId]);
  useEffect(load, [load]);

  const canCreate = role === 'owner' || role === 'editor';
  const isOwner = role === 'owner';

  const save = (event: React.SyntheticEvent<HTMLFormElement, SubmitEvent>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const value = new FormData(form).get('label');
    const label = typeof value === 'string' ? value.trim() : '';
    if (!label) return;
    setError(null);
    api
      .createVersion(boardId, label)
      .then(() => {
        form.reset();
        setMessage('Versión guardada.');
        load();
      })
      .catch(() => {
        setError('No se pudo guardar (el límite es de 30 versiones; borra alguna con nombre).');
      });
  };

  const restore = (id: string) => {
    setError(null);
    api
      .restoreVersion(boardId, id)
      .then(() => {
        setConfirming(null);
        setMessage('Versión restaurada. El estado anterior se guardó como «Antes de restaurar».');
        load();
      })
      .catch(() => {
        setError('No se pudo restaurar la versión.');
      });
  };

  const remove = (id: string) => {
    api
      .deleteVersion(boardId, id)
      .then(load)
      .catch(() => {
        setError('No se pudo borrar la versión.');
      });
  };

  return (
    <section
      className="panel"
      aria-label="Historial de versiones"
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
    >
      <h2>Historial</h2>
      {canCreate && (
        <form onSubmit={save} className="inline" aria-label="Guardar versión">
          <label>
            Nombre de la versión
            <input name="label" required maxLength={80} />
          </label>
          <button type="submit" className="primary">
            Guardar
          </button>
        </form>
      )}
      {message && <p role="status">{message}</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {versions?.length === 0 && <p className="muted">Todavía no hay versiones.</p>}
      <ul className="versions">
        {versions?.map((v) => (
          <li key={v.id}>
            <strong>{v.label}</strong>
            <span className="muted">
              {fmt.format(new Date(v.createdAt))} · {v.objectCount} objetos
              {v.createdBy ? ` · ${v.createdBy}` : ''}
            </span>
            {isOwner &&
              (confirming === v.id ? (
                <span className="row">
                  <button
                    type="button"
                    className="primary"
                    onClick={() => {
                      restore(v.id);
                    }}
                  >
                    Confirmar restauración
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirming(null);
                    }}
                  >
                    Cancelar
                  </button>
                </span>
              ) : (
                <span className="row">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirming(v.id);
                    }}
                  >
                    Restaurar
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      remove(v.id);
                    }}
                  >
                    Borrar
                  </button>
                </span>
              ))}
          </li>
        ))}
      </ul>
      <button type="button" onClick={onClose}>
        Cerrar
      </button>
    </section>
  );
}
