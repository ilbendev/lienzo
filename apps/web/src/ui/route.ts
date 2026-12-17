import { useEffect, useState } from 'react';

export type Route =
  { name: 'boards' } | { name: 'board'; id: string } | { name: 'join'; token: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/');
  if (parts[0] === 'b' && parts[1] && UUID.test(parts[1])) return { name: 'board', id: parts[1] };
  if (parts[0] === 'join' && parts[1] && /^[A-Za-z0-9_-]{43}$/.test(parts[1])) {
    return { name: 'join', token: parts[1] };
  }
  return { name: 'boards' };
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(location.hash));
  useEffect(() => {
    const onChange = () => {
      setRoute(parseRoute(location.hash));
    };
    window.addEventListener('hashchange', onChange);
    return () => {
      window.removeEventListener('hashchange', onChange);
    };
  }, []);
  return route;
}

export const go = (hash: string): void => {
  location.hash = hash;
};
