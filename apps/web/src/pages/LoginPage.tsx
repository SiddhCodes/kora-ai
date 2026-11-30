import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import { LoginSchema } from '@kora/shared';
import { KoraMark } from '../components/KoraMark';
import { useAppSelector } from '../store';
import { useLoginMutation } from '../store/apiSlice';

function extractApiErrorMessage(err: unknown): string {
  if (
    typeof err === 'object' &&
    err !== null &&
    'data' in err &&
    typeof (err as { data?: unknown }).data === 'object' &&
    (err as { data?: unknown }).data !== null
  ) {
    const data = (err as { data: { error?: { message?: string }; message?: string } }).data;
    if (data.error?.message) return data.error.message;
    if (data.message) return data.message;
  }
  return 'Unable to sign in. Please check your credentials.';
}

export function LoginPage() {
  const navigate = useNavigate();
  const { user, authInitialized } = useAppSelector((state) => state.auth);
  const [login, { isLoading }] = useLoginMutation();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (authInitialized && user) {
    return <Navigate to="/" replace />;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const parsed = LoginSchema.safeParse({ email, password });
    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0]?.message ?? 'Invalid login details');
      return;
    }

    try {
      await login(parsed.data).unwrap();
      navigate('/', { replace: true });
    } catch (err) {
      setErrorMsg(extractApiErrorMessage(err));
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--bg-main)] px-4 py-12">
      <div className="w-full max-w-[400px] rounded-[24px] bg-[var(--bg-surface)] border border-[var(--border)] p-8 shadow-[0_2px_12px_rgba(0,0,0,0.04)]">
        <div className="flex items-center gap-2.5 mb-2">
          <KoraMark size={26} />
          <span className="font-serif-editorial text-[22px] font-medium text-[var(--text-primary)]">
            Kora AI
          </span>
        </div>
        <p className="text-sm text-[var(--text-secondary)] mb-6">
          Sign in to continue to your workspace
        </p>

        {errorMsg && (
          <div
            role="alert"
            className="mb-4 rounded-[12px] border border-[var(--accent)]/40 bg-[var(--accent)]/10 px-3.5 py-2.5 text-[13px] text-[var(--text-primary)]"
          >
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="login-email"
              className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1.5"
            >
              Email
            </label>
            <input
              id="login-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg-main)] px-3.5 py-2.5 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none focus:border-[var(--border-focus)]"
            />
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="block text-[13px] font-medium text-[var(--text-secondary)] mb-1.5"
            >
              Password
            </label>
            <input
              id="login-password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full rounded-[12px] border border-[var(--border)] bg-[var(--bg-main)] px-3.5 py-2.5 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none focus:border-[var(--border-focus)]"
            />
          </div>

          <button
            type="submit"
            disabled={isLoading}
            className="w-full rounded-[12px] bg-[var(--accent)] px-4 py-2.5 text-[14px] font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            {isLoading ? 'Signing in...' : 'Sign in'}
          </button>
        </form>

        <p className="mt-6 text-center text-[13px] text-[var(--text-secondary)]">
          Don&apos;t have an account?{' '}
          <Link
            to="/register"
            className="font-medium text-[var(--accent)] hover:underline"
          >
            Create one
          </Link>
        </p>
      </div>
    </div>
  );
}
