import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BookOpen, Moon, Sun } from 'lucide-react';
import { api } from './api.js';
import { Shelf } from './shelf.js';
import { Reader } from './reader.js';
import { parseRoute } from './routes.js';
import './style.css';

import { Context, useSync } from './preferences.js';

history.scrollRestoration = 'manual';
function App() {

  const [session, setSession] = useState<string | null>();
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [hash, setHash] = useState(location.hash);

  const sync = useSync(session, setToast);
  const { theme, accent } = sync.prefs.global;
  const [dark, setDark] = useState(false);
  function toggleTheme() {
    const theme = dark ? 'light' : 'dark';
    if (session) sync.change({ theme });
    else {
      document.documentElement.dataset.theme = theme;
      setDark(!dark);
    }
  }
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)');
    function apply() {
      document.documentElement.dataset.theme = theme === 'system' ? media.matches ? 'dark' : 'light' : theme;
      document.documentElement.dataset.accent = accent;
      setDark(document.documentElement.dataset.theme === 'dark');
    }
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [theme, accent, session]);
  useEffect(() => {
    const change = () => setHash(location.hash);
    const expired = () => setSession(null);
    window.addEventListener('hashchange', change);
    window.addEventListener('session-ended', expired);
    api<{ user: string | null }>('/auth/me').then(result => setSession(result.user)).catch(err => setError(err.message));
    return () => {
      window.removeEventListener('hashchange', change);
      window.removeEventListener('session-ended', expired);
    };
  }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(''), 3200);
    return () => clearTimeout(timer);
  }, [toast]);

  const mode = <button className="icon-button mode" aria-label="夜间模式" aria-pressed={dark} onClick={toggleTheme}>
    {dark ? <Moon /> : <Sun />}
    <span className="tooltip" aria-hidden="true">夜间模式</span>
  </button>;
  const { view, id, page } = parseRoute(hash);
  const notify = (message: string) => { setToast(''); window.requestAnimationFrame(() => setToast(message)); };

  let content: ReactNode;
  if (error) content = <p className="message" role="alert">{error}</p>;
  else if (session === undefined) content = <p className="message">正在连接…</p>;
  else if (!session) content = <Login mode={mode} signedIn={setSession} />;
  else if (!sync.ready) content = <p className="message">正在同步偏好…</p>;
  else if (view === 'book') content = <Reader key={hash} id={id} page={page} mode={mode} notify={notify} />;
  else content = <Shelf key={hash} id={id} mode={mode} notify={notify}
    logout={() => { void api('/auth/logout', 'POST').then(() => setSession(null)).catch(err => notify(err.message)); }} />;

  return <Context.Provider value={sync}>{content}{toast && <div className="toast" role="status">{toast}</div>}</Context.Provider>;
}

function Login({ mode, signedIn }: { mode: ReactNode; signedIn: (user: string) => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      const { user } = await api<{ user: string }>('/auth/login', 'POST', {
        user: form.get('user'), password: form.get('password'),
      });
      signedIn(user);
    } catch { setError('登录失败，请检查账号和密码，或稍后再试。'); }
    finally { setBusy(false); }
  }
  return <>
    <header className="topbar"><span className="brand"><BookOpen /> OpenComic Web</span>{mode}</header>
    <main className="login">
      <form onSubmit={submit}>
        <h1>登录漫画库</h1>
        <label>用户名<input name="user" autoComplete="username" required /></label>
        <label>密码<input type="password" name="password" autoComplete="current-password" required /></label>
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{busy ? '登录中…' : '登录'}</button>
      </form>
    </main>
  </>;
}

createRoot(document.getElementById('root')!).render(<App />);
