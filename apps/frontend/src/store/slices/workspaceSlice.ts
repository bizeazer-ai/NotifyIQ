import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import type { PayloadAction } from '@reduxjs/toolkit';
import { apiClient } from '../../lib/api/apiClient';

interface Workspace {
  id: string;
  _id?: string;
  name: string;
  slug?: string;
  plan?: string;
  wabaId?: string;
  role?: string;
  storageUsedBytes?: number;
  storageLimitBytes?: number;
}

interface WorkspaceState {
  workspaces: Workspace[];
  currentWorkspace: Workspace | null;
  isLoading: boolean;
  error: string | null;
}

const getStoredWorkspace = (): Workspace | null => {
  const ws = localStorage.getItem('notifyiq_workspace');
  if (ws) {
    try {
      return JSON.parse(ws);
    } catch {
      return null;
    }
  }
  return null;
};

const initialState: WorkspaceState = {
  workspaces: [],
  currentWorkspace: getStoredWorkspace(),
  isLoading: false,
  error: null,
};

export const fetchCurrentWorkspace = createAsyncThunk(
  'workspace/fetchCurrentWorkspace',
  async (_, { rejectWithValue }) => {
    try {
      const res = await apiClient.get<{ data: any }>('/api/workspaces/current');
      return res.data;
    } catch (err: any) {
      return rejectWithValue(err.message || 'Failed to fetch current workspace');
    }
  }
);

const workspaceSlice = createSlice({
  name: 'workspace',
  initialState,
  reducers: {
    fetchWorkspacesStart(state) {
      state.isLoading = true;
      state.error = null;
    },
    fetchWorkspacesSuccess(state, action: PayloadAction<Workspace[]>) {
      state.isLoading = false;
      state.workspaces = action.payload;
      if (!state.currentWorkspace && action.payload.length > 0) {
        state.currentWorkspace = action.payload[0];
        localStorage.setItem('notifyiq_workspace', JSON.stringify(action.payload[0]));
      }
    },
    fetchWorkspacesFailure(state, action: PayloadAction<string>) {
      state.isLoading = false;
      state.error = action.payload;
    },
    setCurrentWorkspace(state, action: PayloadAction<Workspace>) {
      const normalized = {
        ...action.payload,
        id: action.payload.id || action.payload._id || '',
      };
      state.currentWorkspace = normalized;
      localStorage.setItem('notifyiq_workspace', JSON.stringify(normalized));
    },
    clearWorkspaceState(state) {
      state.workspaces = [];
      state.currentWorkspace = null;
      state.isLoading = false;
      state.error = null;
      localStorage.removeItem('notifyiq_workspace');
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchCurrentWorkspace.pending, (state) => {
        state.isLoading = true;
        state.error = null;
      })
      .addCase(fetchCurrentWorkspace.fulfilled, (state, action) => {
        state.isLoading = false;
        if (action.payload) {
          const ws = {
            id: action.payload._id || action.payload.id,
            name: action.payload.name,
            slug: action.payload.slug,
            plan: action.payload.plan,
            wabaId: action.payload.wabaId,
          };
          state.currentWorkspace = ws;
          localStorage.setItem('notifyiq_workspace', JSON.stringify(ws));
        }
      })
      .addCase(fetchCurrentWorkspace.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload as string;
      });
  },
});

export const {
  fetchWorkspacesStart,
  fetchWorkspacesSuccess,
  fetchWorkspacesFailure,
  setCurrentWorkspace,
  clearWorkspaceState,
} = workspaceSlice.actions;
export default workspaceSlice.reducer;
