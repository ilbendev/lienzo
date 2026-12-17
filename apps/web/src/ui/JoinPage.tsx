import { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import { go } from './route.js';

export function JoinPage({ token }: { token: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    api
      .redeemInvite(token)
      .then((r) => {
        go(`/b/${r.board.id}`);
      })
      .catch(() => {
        setFailed(true);
      });
  }, [token]);
  return failed ? (
    <main className="center">
      <p role="alert">Este enlace de invitación no es válido o ha caducado.</p>
      <a href="#/">Volver a mis tableros</a>
    </main>
  ) : (
    <p className="center" role="status">
      Entrando al tablero…
    </p>
  );
}
