import { configureStore } from '@reduxjs/toolkit';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatPage } from '../pages/ChatPage';
import { EmptyHomePage } from '../pages/EmptyHomePage';
import { apiSlice } from '../store/apiSlice';
import authReducer, { setCredentials } from '../store/authSlice';
import uiReducer from '../store/uiSlice';

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{location.pathname}</div>;
}

function makeSseResponse(events: unknown[]) {
  const encoder = new TextEncoder();
  const payload = events
    .map((evt) => `data: ${JSON.stringify(evt)}\n\n`)
    .join('');

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(payload));
      controller.close();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

describe('End-to-end chat navigation and thread deletion flow', () => {
  const streamPayloads: Array<{ threadId?: string; content: string }> = [];

  beforeEach(() => {
    streamPayloads.length = 0;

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

    let threads: Array<{
      id: string;
      title: string;
      createdAt: string;
      updatedAt: string;
    }> = [];

    const messagesByThread: Record<
      string,
      Array<{
        id: string;
        threadId: string;
        role: 'user' | 'assistant';
        content: string;
        citations: [];
        createdAt: string;
      }>
    > = {};

    let nextId = 1;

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

        if (url.includes('/chat/stream') && method === 'POST') {
          const body = JSON.parse(String(init?.body ?? '{}')) as {
            threadId?: string;
            content: string;
          };
          streamPayloads.push(body);

          const tid = body.threadId ?? `thread-${nextId++}`;
          const now = new Date().toISOString();
          let thread = threads.find((t) => t.id === tid);
          if (!thread) {
            thread = {
              id: tid,
              title: body.content,
              createdAt: now,
              updatedAt: now,
            };
            threads = [thread, ...threads];
            messagesByThread[tid] = [];
          }

          const userMsg = {
            id: `u-${tid}-${Date.now()}`,
            threadId: tid,
            role: 'user' as const,
            content: body.content,
            citations: [] as [],
            createdAt: now,
          };
          const assistantMsg = {
            id: `a-${tid}-${Date.now()}`,
            threadId: tid,
            role: 'assistant' as const,
            content: `Reply to ${body.content}`,
            citations: [] as [],
            createdAt: now,
          };
          messagesByThread[tid]!.push(userMsg, assistantMsg);

          return makeSseResponse([
            {
              type: 'meta',
              threadId: tid,
              userMessageId: userMsg.id,
              citations: [],
              recalledMemoriesCount: 0,
            },
            { type: 'token', delta: assistantMsg.content },
            { type: 'done', message: assistantMsg, thread },
          ]);
        }

        const msgMatch = /\/chat\/threads\/([^/]+)\/messages/.exec(url);
        if (msgMatch) {
          const tid = msgMatch[1]!;
          const thread = threads.find((t) => t.id === tid);
          if (!thread) {
            return new Response(
              JSON.stringify({ error: { message: 'Thread not found' } }),
              { status: 404, headers: { 'Content-Type': 'application/json' } },
            );
          }
          return new Response(
            JSON.stringify({
              thread,
              messages: messagesByThread[tid] ?? [],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }

        const delMatch = /\/chat\/threads\/([^/]+)$/.exec(url);
        if (delMatch && method === 'DELETE') {
          const tid = delMatch[1]!;
          threads = threads.filter((t) => t.id !== tid);
          delete messagesByThread[tid];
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

  it('creates new threads after New chat and returns to EmptyHome on active thread delete', async () => {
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

    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/']}>
          <LocationProbe />
          <Routes>
            <Route path="/" element={<EmptyHomePage />} />
            <Route path="/c/:threadId" element={<ChatPage />} />
          </Routes>
        </MemoryRouter>
      </Provider>,
    );

    // 1. Send message on / -> navigates to /c/thread-1
    const input1 = screen.getByPlaceholderText(
      /ask kora anything or query your documents/i,
    );
    fireEvent.change(input1, { target: { value: 'chat 1' } });
    fireEvent.keyDown(input1, { key: 'Enter', shiftKey: false });

    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/c/thread-1');
      expect(screen.getByText('Reply to chat 1')).toBeInTheDocument();
    });

    // 2. Click "+ New chat" -> immediately returns to / with EmptyHome greeting
    fireEvent.click(screen.getByRole('button', { name: /new chat/i }));
    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/');
      expect(
        screen.getByRole('heading', {
          name: /good (morning|afternoon|evening), maya/i,
        }),
      ).toBeInTheDocument();
    });

    // Send "chat 2" -> creates brand-new thread-2 (no threadId in request)
    const input2 = screen.getByPlaceholderText(
      /ask kora anything or query your documents/i,
    );
    fireEvent.change(input2, { target: { value: 'chat 2' } });
    fireEvent.keyDown(input2, { key: 'Enter', shiftKey: false });

    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/c/thread-2');
      expect(screen.getByText('Reply to chat 2')).toBeInTheDocument();
    });
    expect(streamPayloads[1]).toEqual({ content: 'chat 2' });

    // 3. Delete active thread-2 -> immediately navigates to / and renders EmptyHome
    const optionButtons = screen.getAllByRole('button', {
      name: /thread options/i,
    });
    fireEvent.click(optionButtons[0]!);
    fireEvent.click(screen.getByRole('button', { name: /^delete$/i }));

    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/');
    });
    expect(
      screen.getByRole('heading', {
        name: /good (morning|afternoon|evening), maya/i,
      }),
    ).toBeInTheDocument();
  });
});
