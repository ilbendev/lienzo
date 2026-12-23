import { useEffect, useState, type SyntheticEvent } from 'react';
import { api, type BoardSummary, type User } from '../api/client.js';
import { download } from '../editor/export-png.js';
import { Icon, Logo } from './Icon.js';
import { go } from './route.js';

const ROLE_LABEL = { owner: 'Propietario', editor: 'Editor', viewer: 'Lector' } as const;

/** GDPR basics: take your data with you, or erase the account after re-entering the password. */
function AccountSection({ onDeleted }: { onDeleted: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const exportData = () => {
    setMessage(null);
    api
      .exportAccount()
      .then((data) => {
        download(
          new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
          'lienzo-datos.json',
        );
      })
      .catch(() => {
        setMessage('No se pudieron descargar los datos.');
      });
  };

  const remove = (event: SyntheticEvent<HTMLFormElement, SubmitEvent>) => {
    event.preventDefault();
    const value = new FormData(event.currentTarget).get('password');
    api
      .deleteAccount(typeof value === 'string' ? value : '')
      .then(onDeleted)
      .catch(() => {
        setMessage('No se pudo eliminar la cuenta. Revisa la contraseña.');
      });
  };

  return (
    <section aria-label="Tu cuenta" className="account">
      <h2>Tu cuenta</h2>
      <p className="muted">Descarga una copia de tu información o elimina tu cuenta.</p>
      <div className="inline">
        <button type="button" onClick={exportData}>
          Descargar mis datos
        </button>
        <button
          type="button"
          className="danger-text"
          onClick={() => {
            setConfirming(!confirming);
          }}
          aria-expanded={confirming}
        >
          Eliminar mi cuenta
        </button>
      </div>
      {confirming && (
        <form onSubmit={remove} className="inline" aria-label="Eliminar cuenta">
          <label>
            Contraseña (se borrarán también los tableros de los que eres propietario)
            <input name="password" type="password" required autoComplete="current-password" />
          </label>
          <button type="submit" className="danger">
            Eliminar definitivamente
          </button>
        </form>
      )}
      {message && (
        <p className="error" role="alert">
          {message}
        </p>
      )}
    </section>
  );
}

export function BoardsPage({ user, onLogout }: { user: User; onLogout: () => void }) {
  const [boards, setBoards] = useState<BoardSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .boards()
      .then((r) => {
        setBoards(r.boards);
      })
      .catch(() => {
        setError('No se pudieron cargar los tableros.');
      });
  }, []);

  const create = (event: SyntheticEvent<HTMLFormElement, SubmitEvent>) => {
    event.preventDefault();
    const value = new FormData(event.currentTarget).get('name');
    const name = typeof value === 'string' ? value : '';
    api
      .createBoard(name)
      .then((r) => {
        go(`/b/${r.board.id}`);
      })
      .catch(() => {
        setError('No se pudo crear el tablero (¿has llegado al límite de 50?).');
      });
  };

  return (
    <>
      <header className="app-header">
        <div>
          <div className="brand">
            <Logo />
            <h1>Lienzo</h1>
          </div>
          <span className="muted">{user.displayName}</span>
          <button type="button" onClick={onLogout}>
            <Icon name="logout" />
            Cerrar sesión
          </button>
        </div>
      </header>
      <main className="boards">
        <form onSubmit={create} className="card new-board" aria-label="Nuevo tablero">
          <label>
            Nombre del tablero
            <input name="name" required maxLength={100} />
          </label>
          <button type="submit" className="primary">
            <Icon name="plus" />
            Crear tablero
          </button>
        </form>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <h2>Tus tableros</h2>
        {boards?.length === 0 && (
          <p className="card empty muted">
            Todavía no tienes tableros. Crea el primero con el formulario de arriba.
          </p>
        )}
        <ul className="board-list">
          {boards?.map((b) => (
            <li key={b.id}>
              <div className="thumb" aria-hidden="true" />
              <div className="board-meta">
                <a href={`#/b/${b.id}`}>{b.name}</a>
                <span className="badge">{ROLE_LABEL[b.role]}</span>
              </div>
            </li>
          ))}
        </ul>
        <AccountSection onDeleted={onLogout} />
      </main>
    </>
  );
}
