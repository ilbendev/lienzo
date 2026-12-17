import { useEffect, useState, type SyntheticEvent } from 'react';
import { api, type BoardSummary, type User } from '../api/client.js';
import { go } from './route.js';

const ROLE_LABEL = { owner: 'Propietario', editor: 'Editor', viewer: 'Lector' } as const;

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
    <main className="boards">
      <header className="topbar">
        <h1>Lienzo</h1>
        <span className="muted">{user.displayName}</span>
        <button type="button" onClick={onLogout}>
          Cerrar sesión
        </button>
      </header>
      <form onSubmit={create} className="inline" aria-label="Nuevo tablero">
        <label>
          Nombre del tablero
          <input name="name" required maxLength={100} />
        </label>
        <button type="submit" className="primary">
          Crear tablero
        </button>
      </form>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <h2>Tus tableros</h2>
      {boards?.length === 0 && <p className="muted">Todavía no tienes tableros.</p>}
      <ul className="board-list">
        {boards?.map((b) => (
          <li key={b.id}>
            <a href={`#/b/${b.id}`}>{b.name}</a>
            <span className="muted">{ROLE_LABEL[b.role]}</span>
          </li>
        ))}
      </ul>
    </main>
  );
}
