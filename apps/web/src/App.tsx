import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { ProtectedRoute } from './components/ProtectedRoute';
import { ChatPage } from './pages/ChatPage';
import { EmptyHomePage } from './pages/EmptyHomePage';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import { useAppDispatch, useAppSelector } from './store';
import { apiSlice, performTokenRefresh } from './store/apiSlice';
import { setAuthInitialized } from './store/authSlice';

export function App() {
  const dispatch = useAppDispatch();
  const theme = useAppSelector((state) => state.ui.theme);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const refreshed = await performTokenRefresh(dispatch);
      if (cancelled) return;
      if (refreshed) {
        await dispatch(apiSlice.endpoints.getMe.initiate());
      } else {
        dispatch(setAuthInitialized(true));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [dispatch]);

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route element={<ProtectedRoute />}>
          <Route path="/" element={<EmptyHomePage />} />
          <Route path="/c/:threadId" element={<ChatPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
