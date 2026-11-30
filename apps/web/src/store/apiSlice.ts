import {
  createApi,
  fetchBaseQuery,
  type BaseQueryFn,
  type FetchArgs,
  type FetchBaseQueryError,
} from '@reduxjs/toolkit/query/react';
import type {
  DocumentDto,
  LoginInput,
  MemoryItemDto,
  MessageDto,
  RegisterInput,
  RenameThreadInput,
  ThreadDto,
  UserDto,
} from '@kora/shared';
import { clearCredentials, setCredentials, type AuthState } from './authSlice';

export function resolveApiBaseUrl(rawBaseUrl?: string): string {
  const trimmed = rawBaseUrl?.trim().replace(/\/+$/, '');
  if (!trimmed) {
    return '/api';
  }
  return trimmed.endsWith('/api') ? trimmed : `${trimmed}/api`;
}

export const API_BASE = resolveApiBaseUrl(
  import.meta.env.VITE_API_BASE_URL,
);

interface AuthResponse {
  user: UserDto;
  accessToken: string;
}

let inFlightRefresh: Promise<AuthResponse | null> | null = null;

export async function performTokenRefresh(
  dispatch: (action: unknown) => void,
): Promise<AuthResponse | null> {
  if (inFlightRefresh) {
    return inFlightRefresh;
  }

  inFlightRefresh = (async () => {
    try {
      const response = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
      });
      if (!response.ok) {
        dispatch(clearCredentials());
        return null;
      }
      const data = (await response.json()) as AuthResponse;
      dispatch(setCredentials(data));
      return data;
    } catch {
      dispatch(clearCredentials());
      return null;
    } finally {
      inFlightRefresh = null;
    }
  })();

  return inFlightRefresh;
}

const rawBaseQuery = fetchBaseQuery({
  baseUrl: API_BASE,
  credentials: 'include',
  prepareHeaders: (headers, { getState }) => {
    const state = getState() as { auth: AuthState };
    const token = state.auth.accessToken;
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    return headers;
  },
});

const baseQueryWithReauth: BaseQueryFn<
  string | FetchArgs,
  unknown,
  FetchBaseQueryError
> = async (args, api, extraOptions) => {
  let result = await rawBaseQuery(args, api, extraOptions);

  const url = typeof args === 'string' ? args : args.url;
  const isAuthEndpoint =
    url.startsWith('/auth/login') ||
    url.startsWith('/auth/register') ||
    url.startsWith('/auth/refresh');

  if (result.error && result.error.status === 401 && !isAuthEndpoint) {
    const refreshed = await performTokenRefresh(api.dispatch);
    if (refreshed) {
      result = await rawBaseQuery(args, api, extraOptions);
    }
  }

  return result;
};

export const apiSlice = createApi({
  reducerPath: 'api',
  baseQuery: baseQueryWithReauth,
  tagTypes: ['Threads', 'ThreadMessages', 'Documents', 'Memories', 'User'],
  endpoints: (builder) => ({
    getMe: builder.query<{ user: UserDto }, void>({
      query: () => '/auth/me',
      providesTags: ['User'],
    }),
    login: builder.mutation<AuthResponse, LoginInput>({
      query: (body) => ({
        url: '/auth/login',
        method: 'POST',
        body,
      }),
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        const { data } = await queryFulfilled;
        dispatch(setCredentials(data));
      },
    }),
    register: builder.mutation<AuthResponse, RegisterInput>({
      query: (body) => ({
        url: '/auth/register',
        method: 'POST',
        body,
      }),
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        const { data } = await queryFulfilled;
        dispatch(setCredentials(data));
      },
    }),
    logout: builder.mutation<{ message: string }, void>({
      query: () => ({
        url: '/auth/logout',
        method: 'POST',
      }),
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        try {
          await queryFulfilled;
        } finally {
          dispatch(clearCredentials());
          dispatch(apiSlice.util.resetApiState());
        }
      },
    }),
    getThreads: builder.query<{ threads: ThreadDto[] }, void>({
      query: () => '/chat/threads',
      providesTags: ['Threads'],
    }),
    getThreadMessages: builder.query<
      { thread: ThreadDto; messages: MessageDto[] },
      string
    >({
      query: (threadId) => `/chat/threads/${threadId}/messages`,
      providesTags: (_result, _error, threadId) => [
        { type: 'ThreadMessages', id: threadId },
      ],
    }),
    renameThread: builder.mutation<
      { thread: ThreadDto },
      { threadId: string } & RenameThreadInput
    >({
      query: ({ threadId, title }) => ({
        url: `/chat/threads/${threadId}`,
        method: 'PATCH',
        body: { title },
      }),
      invalidatesTags: (_result, _error, { threadId }) => [
        'Threads',
        { type: 'ThreadMessages', id: threadId },
      ],
    }),
    deleteThread: builder.mutation<{ message: string }, string>({
      query: (threadId) => ({
        url: `/chat/threads/${threadId}`,
        method: 'DELETE',
      }),
      async onQueryStarted(threadId, { dispatch, queryFulfilled }) {
        const patchResult = dispatch(
          apiSlice.util.updateQueryData('getThreads', undefined, (draft) => {
            draft.threads = draft.threads.filter((t) => t.id !== threadId);
          }),
        );
        try {
          await queryFulfilled;
        } catch {
          patchResult.undo();
        }
      },
      invalidatesTags: (_result, _error, threadId) => [
        'Threads',
        'Memories',
        { type: 'ThreadMessages', id: threadId },
      ],
    }),
    getDocuments: builder.query<{ documents: DocumentDto[] }, void>({
      query: () => '/documents',
      providesTags: ['Documents'],
    }),
    uploadDocument: builder.mutation<{ document: DocumentDto }, File>({
      query: (file) => {
        const formData = new FormData();
        formData.append('file', file);
        return {
          url: '/documents/upload',
          method: 'POST',
          body: formData,
        };
      },
      invalidatesTags: ['Documents'],
    }),
    deleteDocument: builder.mutation<{ message: string }, string>({
      query: (id) => ({
        url: `/documents/${id}`,
        method: 'DELETE',
      }),
      invalidatesTags: ['Documents'],
    }),
    getMemories: builder.query<{ memories: MemoryItemDto[] }, void>({
      query: () => '/chat/memories',
      providesTags: ['Memories'],
    }),
    deleteMemory: builder.mutation<{ message: string }, string>({
      query: (memoryId) => ({
        url: `/chat/memories/${memoryId}`,
        method: 'DELETE',
      }),
      invalidatesTags: ['Memories'],
    }),
  }),
});

export const {
  useGetMeQuery,
  useLoginMutation,
  useRegisterMutation,
  useLogoutMutation,
  useGetThreadsQuery,
  useGetThreadMessagesQuery,
  useRenameThreadMutation,
  useDeleteThreadMutation,
  useGetDocumentsQuery,
  useUploadDocumentMutation,
  useDeleteDocumentMutation,
  useGetMemoriesQuery,
  useDeleteMemoryMutation,
} = apiSlice;
