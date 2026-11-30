import { configureStore } from '@reduxjs/toolkit';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Sidebar } from '../components/Sidebar';
import { apiSlice } from '../store/apiSlice';
import authReducer, { setCredentials } from '../store/authSlice';
import uiReducer from '../store/uiSlice';

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{location.pathname}</div>;
}

function createTestStore() {
  const store = configureStore({
    reducer: {
      auth: authReducer,
      ui: uiReducer,
      [apiSlice.reducerPath]: apiSlice.reducer,
    },
    middleware: (getDefault) => getDefault().concat(apiSlice.middleware),
  });

  store.dispatch(
    setCredentials({
      accessToken: 'test-token',
      user: {
        id: 'u1',
        name: 'Maya Lin',
        email: 'maya@example.com',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    }),
  );

  return store;
}

describe('Sidebar navigation on New chat and thread deletion', () => {
  beforeEach(() => {
    const NativeRequest = globalThis.Request;
    vi.stubGlobal(
      'Request',
      class TestRequest extends NativeRequest {
        constructor(input: RequestInfo | URL, init?: RequestInit) {
          const resolved =
            typeof input === 'string' && input.startsWith('/')
              ? `http://localhost:5173${input}`
              : input;
          super(resolved, init);
        }
      },
    );

    let threads = [
      {
        id: 't1',
        title: 'First chat',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === 'string'
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url;
        const method =
          init?.method ??
          (typeof input !== 'string' && !(input instanceof URL)
            ? input.method
            : 'GET');

        if (url.includes('/chat/threads/t1') && method === 'DELETE') {
          threads = [];
          return new Response(
            JSON.stringify({ message: 'Thread deleted successfully' }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url.includes('/chat/threads')) {
          return new Response(JSON.stringify({ threads }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.includes('/documents')) {
          return new Response(JSON.stringify({ documents: [] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ memories: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('navigates directly to / on New chat and after deleting the active thread', async () => {
    const store = createTestStore();

    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/c/t1']}>
          <Routes>
            <Route
              path="*"
              element={
                <>
                  <Sidebar />
                  <LocationProbe />
                </>
              }
            />
          </Routes>
        </MemoryRouter>
      </Provider>,
    );

    expect(screen.getByTestId('location')).toHaveTextContent('/c/t1');

    await waitFor(() => {
      expect(screen.getByText('First chat')).toBeInTheDocument();
    });

    // Clicking New chat navigates directly to /
    fireEvent.click(screen.getByRole('button', { name: /new chat/i }));
    expect(screen.getByTestId('location')).toHaveTextContent('/');

    // Navigate back to /c/t1 and delete it
    fireEvent.click(screen.getByText('First chat'));
    expect(screen.getByTestId('location')).toHaveTextContent('/c/t1');

    fireEvent.click(screen.getByRole('button', { name: /thread options/i }));
    fireEvent.click(screen.getByRole('button', { name: /^delete$/i }));

    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/');
    });
  });
});
