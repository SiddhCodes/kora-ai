import { Navigate, Outlet } from 'react-router';
import { useAppSelector } from '../store';
import { KoraMark } from './KoraMark';

export function ProtectedRoute() {
  const { user, authInitialized } = useAppSelector((state) => state.auth);

  if (!authInitialized) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[var(--bg-main)] text-[var(--text-secondary)]">
        <KoraMark size={32} className="mb-3 opacity-80" />
        <span className="text-sm">Restoring session...</span>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return <Outlet />;
}
