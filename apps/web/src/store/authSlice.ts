import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { UserDto } from '@kora/shared';

export interface AuthState {
  user: UserDto | null;
  accessToken: string | null;
  authInitialized: boolean;
}

const initialState: AuthState = {
  user: null,
  accessToken: null,
  authInitialized: false,
};

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    setCredentials(
      state,
      action: PayloadAction<{ user: UserDto; accessToken: string }>,
    ) {
      state.user = action.payload.user;
      state.accessToken = action.payload.accessToken;
      state.authInitialized = true;
    },
    setUser(state, action: PayloadAction<UserDto>) {
      state.user = action.payload;
      state.authInitialized = true;
    },
    clearCredentials(state) {
      state.user = null;
      state.accessToken = null;
      state.authInitialized = true;
    },
    setAuthInitialized(state, action: PayloadAction<boolean>) {
      state.authInitialized = action.payload;
    },
  },
});

export const {
  setCredentials,
  setUser,
  clearCredentials,
  setAuthInitialized,
} = authSlice.actions;

export default authSlice.reducer;
