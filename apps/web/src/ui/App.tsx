import { useEffect, useState } from 'react';
import { api, type User } from '../api/client.js';
import { AuthPage } from './AuthPage.js';
import { BoardPage } from './BoardPage.js';
import { BoardsPage } from './BoardsPage.js';
import { JoinPage } from './JoinPage.js';
import { useRoute } from './route.js';

export function App() {
  const route = useRoute();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.onSessionLost = () => {
      setUser(null);
    };
    api
      .me()
      .then((r) => {
        setUser(r.user);
      })
      .catch(() => {
        setUser(null);
      })
      .finally(() => {
        setLoading(false);
      });
  }, []);

  if (loading)
    return (
      <p className="center" role="status">
        Cargando…
      </p>
    );
  if (!user) return <AuthPage onAuthenticated={setUser} />;
  const logout = () => {
    void api.logout().finally(() => {
      setUser(null);
    });
  };
  if (route.name === 'board') return <BoardPage key={route.id} boardId={route.id} user={user} />;
  if (route.name === 'join') return <JoinPage token={route.token} />;
  return <BoardsPage user={user} onLogout={logout} />;
}
