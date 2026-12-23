import { useState, type SyntheticEvent } from 'react';
import { ApiError, api, type User } from '../api/client.js';
import { Logo } from './Icon.js';

const MESSAGES: Record<string, string> = {
  invalid_credentials: 'Correo o contraseña incorrectos.',
  too_many_attempts: 'Demasiados intentos. Espera un momento y vuelve a probar.',
  registration_failed: 'No se pudo crear la cuenta con esos datos.',
  weak_password:
    'Esa contraseña es demasiado común o contiene tus datos. Elige una más larga y original.',
  invalid_request: 'Revisa los datos: la contraseña necesita al menos 12 caracteres.',
};

const field = (form: FormData, name: string): string => {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
};

export function AuthPage({ onAuthenticated }: { onAuthenticated: (user: User) => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = (event: SyntheticEvent<HTMLFormElement, SubmitEvent>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = field(form, 'email');
    const password = field(form, 'password');
    setBusy(true);
    setError(null);
    const call =
      mode === 'login'
        ? api.login({ email, password })
        : api.register({ email, password, displayName: field(form, 'displayName') });
    call
      .then((r) => {
        onAuthenticated(r.user);
      })
      .catch((e: unknown) => {
        setError(
          e instanceof ApiError
            ? (MESSAGES[e.code] ?? 'Ha ocurrido un error.')
            : 'No se pudo conectar con el servidor.',
        );
      })
      .finally(() => {
        setBusy(false);
      });
  };

  return (
    <main className="auth">
      <div className="card">
        <div className="brand">
          <Logo size={36} />
          <h1>Lienzo</h1>
        </div>
        <p className="muted">Pizarra colaborativa en tiempo real</p>
        <form onSubmit={submit} aria-label={mode === 'login' ? 'Iniciar sesión' : 'Crear cuenta'}>
          {mode === 'register' && (
            <label>
              Nombre
              <input name="displayName" required maxLength={40} autoComplete="nickname" />
            </label>
          )}
          <label>
            Correo electrónico
            <input name="email" type="email" required maxLength={254} autoComplete="email" />
          </label>
          <label>
            Contraseña
            <input
              name="password"
              type="password"
              required
              minLength={mode === 'register' ? 12 : 1}
              maxLength={128}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            />
          </label>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button type="submit" className="primary" disabled={busy}>
            {mode === 'login' ? 'Entrar' : 'Crear cuenta'}
          </button>
        </form>
        <button
          type="button"
          className="link"
          onClick={() => {
            setMode(mode === 'login' ? 'register' : 'login');
            setError(null);
          }}
        >
          {mode === 'login' ? '¿No tienes cuenta? Regístrate' : '¿Ya tienes cuenta? Inicia sesión'}
        </button>
      </div>
    </main>
  );
}
