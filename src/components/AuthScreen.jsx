
import React, { useState } from 'react';

import {
  Gift,
  Lock,
  UserRound,
  AtSign
} from 'lucide-react';

export default function AuthScreen({
  onSignIn,
  onSignUp,
  busy,
  notice
}) {
  const [mode, setMode] = useState('login');
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  const submit = (e) => {
    e.preventDefault();

    const cleanUsername = username.trim().toLowerCase();

    if (mode === 'login') {
      onSignIn({
        username: cleanUsername,
        password
      });
    } else {
      onSignUp({
        full_name: name.trim(),
        username: cleanUsername,
        password
      });
    }
  };

  const changeMode = (newMode) => {
    setMode(newMode);
    setName('');
    setUsername('');
    setPassword('');
  };

  return (
    <main className="auth-shell">
      <section className="auth-card">

        <div className="brand-mark">
          <Gift size={27} />
        </div>

        <p className="eyebrow">
          WACHEMO UNIVERSITY · EVANGELICAL STUDENTS UNION
        </p>

        <h1>Gift of Unity</h1>

        <p className="muted center">
          WCU Media Team
        </p>

        <p className="motto">
          One Team, One Love, One Gift.
        </p>

        <div className="auth-tabs">
          <button
            type="button"
            className={mode === 'login' ? 'tab active' : 'tab'}
            onClick={() => changeMode('login')}
          >
            Sign in
          </button>

          <button
            type="button"
            className={mode === 'register' ? 'tab active' : 'tab'}
            onClick={() => changeMode('register')}
          >
            Create account
          </button>
        </div>

        <form onSubmit={submit} className="form-stack">

          {mode === 'register' && (
            <label>
              <span>Full name</span>

              <div className="field">
                <UserRound size={17} />

                <input
                  type="text"
                  value={name}
                  onChange={e => setName(e.target.value)}
                  placeholder="Enter your full name"
                  autoComplete="name"
                  required
                />
              </div>
            </label>
          )}

          <label>
            <span>Username</span>

            <div className="field">
              <AtSign size={17} />

              <input
                type="text"
                value={username}
                onChange={e => setUsername(e.target.value)}
                placeholder="Enter your username"
                autoComplete="username"
                minLength={mode === 'register' ? 3 : undefined}
                maxLength={mode === 'register' ? 30 : undefined}
                pattern={
                  mode === 'register'
                    ? '[A-Za-z0-9_.]+'
                    : undefined
                }
                title={
                  mode === 'register'
                    ? 'Use letters, numbers, underscores or periods.'
                    : undefined
                }
                required
              />
            </div>
          </label>

          <label>
            <span>Password</span>

            <div className="field">
              <Lock size={17} />

              <input
                type="password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                autoComplete={
                  mode === 'login'
                    ? 'current-password'
                    : 'new-password'
                }
                minLength={6}
                required
              />
            </div>
          </label>

          {notice && (
            <div className="notice" role="alert">
              {notice}
            </div>
          )}

          <button
            type="submit"
            className="primary full"
            disabled={busy}
          >
            {busy
              ? 'Please wait...'
              : mode === 'login'
                ? 'Sign in'
                : 'Create account'}
          </button>

        </form>

        {mode === 'register' && (
          <p className="muted center">
            Your account will need admin approval before you can sign in.
          </p>
        )}

        <p className="verse">
          “It is more blessed to give than to receive.”
          {' '}
          <b>Acts 20:35</b>
        </p>

      </section>
    </main>
  );
}
