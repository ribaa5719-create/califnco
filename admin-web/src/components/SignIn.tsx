import { useState, type FormEvent } from 'react';

interface SignInProps {
  error: string | null;
  submitting: boolean;
  onSubmit(email: string, password: string): Promise<void>;
}

export function SignIn({ error, submitting, onSubmit }: SignInProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await onSubmit(email.trim(), password);
  }

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="signin-title">
        <div className="brand-mark" aria-hidden="true">C</div>
        <p className="eyebrow">CALIFNCO OPERATIONS</p>
        <h1 id="signin-title">Admin sign in</h1>
        <p className="muted">
          Use an authorized administrator account to manage the Califnco store.
        </p>
        <form className="stack-form" onSubmit={(event) => void submit(event)}>
          <label>
            Work email
            <input
              autoComplete="username"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </label>
          <label>
            Password
            <input
              autoComplete="current-password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </label>
          {error && <p className="inline-error" role="alert">{error}</p>}
          <button className="primary-button wide-button" disabled={submitting}>
            {submitting ? 'Verifying access...' : 'Sign in securely'}
          </button>
        </form>
        <p className="security-note">
          Administrator access is verified using a server-issued Firebase role claim.
        </p>
      </section>
    </main>
  );
}
