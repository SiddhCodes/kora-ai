import { configureStore } from '@reduxjs/toolkit';
import { fireEvent, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmptyHome } from '../components/EmptyHome';
import { apiSlice } from '../store/apiSlice';
import authReducer, { setCredentials } from '../store/authSlice';
import uiReducer from '../store/uiSlice';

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
        id: 'user-1',
        name: 'Maya Lin',
        email: 'maya@example.com',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    }),
  );

  return store;
}

describe('EmptyHome and Composer', () => {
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
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url =
          typeof input === 'string'
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url;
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

  it('renders personalized serif greeting and submits on Enter while keeping newline on Shift+Enter', () => {
    const store = createTestStore();
    const onSend = vi.fn();
    const onStop = vi.fn();

    render(
      <Provider store={store}>
        <EmptyHome isStreaming={false} onSend={onSend} onStop={onStop} />
      </Provider>,
    );

    expect(
      screen.getByRole('heading', { name: /good (morning|afternoon|evening), maya/i }),
    ).toBeInTheDocument();

    const textarea = screen.getByPlaceholderText(
      /ask kora anything or query your documents/i,
    );

    fireEvent.change(textarea, { target: { value: 'Line one' } });
    fireEvent.keyDown(textarea, { key: 'Enter', shiftKey: true });
    expect(onSend).not.toHaveBeenCalled();

    fireEvent.keyDown(textarea, { key: 'Enter', shiftKey: false });
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(onSend).toHaveBeenCalledWith('Line one');
  });
});
