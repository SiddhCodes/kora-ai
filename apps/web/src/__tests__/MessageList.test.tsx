import { configureStore } from '@reduxjs/toolkit';
import { fireEvent, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { describe, expect, it } from 'vitest';
import { MessageList } from '../components/MessageList';
import { apiSlice } from '../store/apiSlice';
import authReducer from '../store/authSlice';
import uiReducer from '../store/uiSlice';

describe('MessageList', () => {
  it('toggles inline citation snippet on click without rendering a memory recall pill', () => {
    const store = configureStore({
      reducer: {
        auth: authReducer,
        ui: uiReducer,
        [apiSlice.reducerPath]: apiSlice.reducer,
      },
      middleware: (getDefault) => getDefault().concat(apiSlice.middleware),
    });

    render(
      <Provider store={store}>
        <MessageList
          messages={[
            {
              id: 'm1',
              threadId: 't1',
              role: 'user',
              content: 'Explain Kora architecture.',
              citations: [],
              createdAt: new Date().toISOString(),
            },
            {
              id: 'm2',
              threadId: 't1',
              role: 'assistant',
              content: 'Kora stores documents in Supabase Storage [1].',
              recalledMemoriesCount: 2,
              citations: [
                {
                  citationIndex: 1,
                  documentId: 'doc-1',
                  fileName: 'kora-arch.md',
                  pageNumber: 2,
                  snippet:
                    'Kora uses Supabase Storage for uploaded files and MongoDB for vectors.',
                },
              ],
              createdAt: new Date().toISOString(),
            },
          ]}
        />
      </Provider>,
    );

    expect(
      screen.queryByText(/recalled context from/i),
    ).not.toBeInTheDocument();

    const citationButton = screen.getByRole('button', {
      name: /\[1\]\s*kora-arch\.md/i,
    });
    expect(
      screen.queryByText(
        /Kora uses Supabase Storage for uploaded files and MongoDB for vectors\./i,
      ),
    ).not.toBeInTheDocument();

    fireEvent.click(citationButton);

    expect(
      screen.getByText(
        /Kora uses Supabase Storage for uploaded files and MongoDB for vectors\./i,
      ),
    ).toBeInTheDocument();
  });
});
