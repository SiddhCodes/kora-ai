import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

export type ThemeMode = 'light' | 'dark';
export type ActiveDrawer = 'none' | 'documents' | 'memories';

const THEME_STORAGE_KEY = 'kora-theme';

function loadInitialTheme(): ThemeMode {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === 'dark' || stored === 'light') {
      return stored;
    }
  } catch {
    // Ignore storage access errors
  }
  return 'light';
}

export interface UiState {
  theme: ThemeMode;
  sidebarOpen: boolean;
  mobileSidebarOpen: boolean;
  activeDrawer: ActiveDrawer;
  attachedDocumentIds: string[];
  chatSearchQuery: string;
  searchInputFocusedNonce: number;
  composerFocusedNonce: number;
  newChatNonce: number;
}

const initialState: UiState = {
  theme: loadInitialTheme(),
  sidebarOpen: true,
  mobileSidebarOpen: false,
  activeDrawer: 'none',
  attachedDocumentIds: [],
  chatSearchQuery: '',
  searchInputFocusedNonce: 0,
  composerFocusedNonce: 0,
  newChatNonce: 0,
};

const uiSlice = createSlice({
  name: 'ui',
  initialState,
  reducers: {
    toggleTheme(state) {
      state.theme = state.theme === 'light' ? 'dark' : 'light';
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, state.theme);
      } catch {
        // Ignore
      }
    },
    setTheme(state, action: PayloadAction<ThemeMode>) {
      state.theme = action.payload;
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, state.theme);
      } catch {
        // Ignore
      }
    },
    toggleSidebar(state) {
      state.sidebarOpen = !state.sidebarOpen;
    },
    setMobileSidebarOpen(state, action: PayloadAction<boolean>) {
      state.mobileSidebarOpen = action.payload;
    },
    openDrawer(state, action: PayloadAction<ActiveDrawer>) {
      state.activeDrawer =
        state.activeDrawer === action.payload ? 'none' : action.payload;
    },
    closeDrawer(state) {
      state.activeDrawer = 'none';
    },
    toggleAttachedDocument(state, action: PayloadAction<string>) {
      const id = action.payload;
      if (state.attachedDocumentIds.includes(id)) {
        state.attachedDocumentIds = state.attachedDocumentIds.filter(
          (item) => item !== id,
        );
      } else {
        state.attachedDocumentIds.push(id);
      }
    },
    removeAttachedDocument(state, action: PayloadAction<string>) {
      state.attachedDocumentIds = state.attachedDocumentIds.filter(
        (id) => id !== action.payload,
      );
    },
    clearAttachedDocuments(state) {
      state.attachedDocumentIds = [];
    },
    setChatSearchQuery(state, action: PayloadAction<string>) {
      state.chatSearchQuery = action.payload;
    },
    requestSearchChatsFocus(state) {
      state.sidebarOpen = true;
      state.searchInputFocusedNonce += 1;
    },
    requestComposerFocus(state) {
      state.composerFocusedNonce += 1;
    },
    requestNewChat(state) {
      state.mobileSidebarOpen = false;
      state.activeDrawer = 'none';
      state.composerFocusedNonce += 1;
      state.newChatNonce += 1;
    },
  },
});

export const {
  toggleTheme,
  setTheme,
  toggleSidebar,
  setMobileSidebarOpen,
  openDrawer,
  closeDrawer,
  toggleAttachedDocument,
  removeAttachedDocument,
  clearAttachedDocuments,
  setChatSearchQuery,
  requestSearchChatsFocus,
  requestComposerFocus,
  requestNewChat,
} = uiSlice.actions;

export default uiSlice.reducer;
