import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import type { PayloadAction } from '@reduxjs/toolkit';
import type { ConversationContract as Conversation, MessageContract as Message } from '@notifyiq/schemas';
import { apiClient } from '../../lib/api/apiClient';

export type { Conversation, Message };

interface InboxState {
  conversations: Conversation[];
  activeConversationId: string | null;
  messagesByConversationId: Record<string, Message[]>;
  hasMoreByConversationId: Record<string, boolean>;
  loadingConversations: boolean;
  loadingMessages: boolean;
  loadingOlderMessages: boolean;
  error: string | null;
}

const initialState: InboxState = {
  conversations: [],
  activeConversationId: null,
  messagesByConversationId: {},
  hasMoreByConversationId: {},
  loadingConversations: false,
  loadingMessages: false,
  loadingOlderMessages: false,
  error: null,
};

// Fetch conversations list
export const fetchConversations = createAsyncThunk(
  'inbox/fetchConversations',
  async (_, { rejectWithValue }) => {
    try {
      const res = await apiClient.get<{ data: Conversation[] }>('/api/messages/conversations');
      return res.data;
    } catch (err: any) {
      return rejectWithValue(err.message || 'Failed to fetch conversations');
    }
  }
);

// Fetch message history for a conversation
export const fetchMessageHistory = createAsyncThunk(
  'inbox/fetchMessageHistory',
  async (conversationId: string, { rejectWithValue }) => {
    try {
      const res = await apiClient.get<{ data: Message[]; hasMore?: boolean }>(
        `/api/messages/history/${conversationId}?limit=20`
      );
      return {
        conversationId,
        messages: res.data || [],
        hasMore: res.hasMore ?? ((res.data || []).length === 20),
      };
    } catch (err: any) {
      return rejectWithValue(err.message || 'Failed to fetch messages');
    }
  }
);

// Fetch older messages (WhatsApp-like upward infinite scroll)
export const fetchOlderMessages = createAsyncThunk(
  'inbox/fetchOlderMessages',
  async (
    { conversationId, before }: { conversationId: string; before: string },
    { rejectWithValue }
  ) => {
    try {
      const res = await apiClient.get<{ data: Message[]; hasMore?: boolean }>(
        `/api/messages/history/${conversationId}?limit=20&before=${encodeURIComponent(before)}`
      );
      return {
        conversationId,
        messages: res.data || [],
        hasMore: res.hasMore ?? ((res.data || []).length === 20),
      };
    } catch (err: any) {
      return rejectWithValue(err.message || 'Failed to fetch older messages');
    }
  }
);

// Send message
export const sendMessage = createAsyncThunk(
  'inbox/sendMessage',
  async ({ to, body }: { to: string; body: string }, { rejectWithValue }) => {
    try {
      const res = await apiClient.post<{ data: Message }>('/api/messages/send', { to, body });
      return res.data;
    } catch (err: any) {
      return rejectWithValue(err.message || 'Failed to send message');
    }
  }
);

// Send media message (image, video, document, audio)
export const sendMediaMessage = createAsyncThunk(
  'inbox/sendMediaMessage',
  async (
    payload: {
      to: string;
      type: 'image' | 'video' | 'document' | 'audio';
      mediaUrl: string;
      caption?: string;
      filename?: string;
    },
    { rejectWithValue }
  ) => {
    try {
      const res = await apiClient.post<{ data: Message }>('/api/messages/send-media', payload);
      return res.data;
    } catch (err: any) {
      return rejectWithValue(err.message || 'Failed to send media');
    }
  }
);

// Send template message with dynamic components and rendered body
export const sendTemplateMessage = createAsyncThunk(
  'inbox/sendTemplateMessage',
  async (
    payload: {
      to: string;
      templateName: string;
      languageCode?: string;
      components?: any[];
      renderedBody?: string;
      mediaUrl?: string;
    },
    { rejectWithValue }
  ) => {
    try {
      const res = await apiClient.post<{ data: Message }>('/api/messages/send-template', payload);
      return res.data;
    } catch (err: any) {
      return rejectWithValue(err.message || 'Failed to send template message');
    }
  }
);

// Toggle AI auto-reply
export const toggleConversationAi = createAsyncThunk(
  'inbox/toggleConversationAi',
  async (conversationId: string, { rejectWithValue }) => {
    try {
      const res = await apiClient.post<{ data: { isHumanTakeover: boolean } }>(
        `/api/messages/conversations/${conversationId}/toggle-ai`
      );
      return { conversationId, isHumanTakeover: res.data.isHumanTakeover };
    } catch (err: any) {
      return rejectWithValue(err.message || 'Failed to toggle AI');
    }
  }
);

// Update conversation status (open, pending, resolved)
export const updateConversationStatusAsync = createAsyncThunk(
  'inbox/updateConversationStatusAsync',
  async (
    { conversationId, status }: { conversationId: string; status: 'open' | 'pending' | 'resolved' },
    { rejectWithValue }
  ) => {
    try {
      const res = await apiClient.patch<{ data: any }>(
        `/api/messages/conversations/${conversationId}/status`,
        { status }
      );
      return { conversationId, status, data: res.data };
    } catch (err: any) {
      return rejectWithValue(err.message || 'Failed to update conversation status');
    }
  }
);

// Assign conversation to staff
export const assignConversationStaff = createAsyncThunk(
  'inbox/assignConversationStaff',
  async (
    { conversationId, staffId }: { conversationId: string; staffId: string | null },
    { rejectWithValue }
  ) => {
    try {
      const res = await apiClient.post<{ data: any }>(
        `/api/messages/conversations/${conversationId}/assign`,
        { staffId }
      );
      return { conversationId, staffId, data: res.data };
    } catch (err: any) {
      return rejectWithValue(err.message || 'Failed to assign conversation');
    }
  }
);

const reconcileOutboundMessage = (list: Message[], message: Message) => {
  const existingIdx = list.findIndex(
    (m) =>
      m._id === message._id ||
      (Boolean(message.waMessageId) && m.waMessageId === message.waMessageId),
  );
  const optIdx = list.findIndex((m) => m._id.startsWith('optimistic_'));

  if (existingIdx !== -1) {
    // Socket event already inserted the persisted message; update it and drop lingering optimistic placeholder
    list[existingIdx] = message;
    if (optIdx !== -1 && optIdx !== existingIdx) {
      list.splice(optIdx, 1);
    }
    return;
  }

  if (optIdx !== -1) {
    list[optIdx] = message;
  } else {
    list.push(message);
  }
};

const inboxSlice = createSlice({
  name: 'inbox',
  initialState,
  reducers: {
    setActiveConversationId(state, action: PayloadAction<string>) {
      state.activeConversationId = action.payload;
    },
    updateConversationAi(
      state,
      action: PayloadAction<{ conversationId: string; isHumanTakeover: boolean }>
    ) {
      const { conversationId, isHumanTakeover } = action.payload;
      const conv = state.conversations.find((c) => c._id === conversationId);
      if (conv) {
        conv.isHumanTakeover = isHumanTakeover;
      }
    },
    updateConversationStatus(
      state,
      action: PayloadAction<{ conversationId: string; status: 'open' | 'pending' | 'resolved' }>
    ) {
      const { conversationId, status } = action.payload;
      const conv = state.conversations.find((c) => c._id === conversationId);
      if (conv) {
        conv.status = status;
      }
    },
    updateConversationAssignedTo(
      state,
      action: PayloadAction<{ conversationId: string; assignedTo: string | null }>
    ) {
      const { conversationId, assignedTo } = action.payload;
      const conv = state.conversations.find((c) => c._id === conversationId);
      if (conv) {
        conv.assignedTo = assignedTo;
      }
    },
    // Real-time WebSocket message receiver
    receiveMessage(
      state,
      action: PayloadAction<{ message: Message; conversation: any }>
    ) {
      const { message, conversation } = action.payload;
      const convId = conversation._id;

      // 1. Append or reconcile message in logs if already loaded
      if (state.messagesByConversationId[convId]) {
        const list = state.messagesByConversationId[convId];
        const exists = list.some(
          (m) =>
            m._id === message._id ||
            (Boolean(message.waMessageId) && m.waMessageId === message.waMessageId),
        );
        if (!exists) {
          if (message.direction === 'outbound') {
            const optIdx = list.findIndex(
              (m) =>
                m._id.startsWith('optimistic_') &&
                m.direction === 'outbound' &&
                (!message.body || !m.body || m.body === message.body),
            );
            if (optIdx !== -1) {
              list[optIdx] = message;
            } else {
              list.push(message);
            }
          } else {
            list.push(message);
          }
        }
      }

      // 2. Update conversation card details
      const existingConvIdx = state.conversations.findIndex((c) => c._id === convId);
      if (existingConvIdx !== -1) {
        state.conversations[existingConvIdx].lastMessageText = message.body || '[Attachment]';
        state.conversations[existingConvIdx].lastMessageAt = 'Just now';
        state.conversations[existingConvIdx].sentiment = conversation.sentiment || state.conversations[existingConvIdx].sentiment;
        if (conversation.windowExpiresAt !== undefined) {
          state.conversations[existingConvIdx].windowExpiresAt = conversation.windowExpiresAt;
        }
        if (conversation.isHumanTakeover !== undefined) {
          state.conversations[existingConvIdx].isHumanTakeover = conversation.isHumanTakeover;
        }
        if (conversation.status !== undefined) {
          state.conversations[existingConvIdx].status = conversation.status;
        }
        
        // Reorder card to the top
        const conv = state.conversations[existingConvIdx];
        state.conversations.splice(existingConvIdx, 1);
        state.conversations.unshift(conv);
      } else {
        state.conversations.unshift({
          _id: convId,
          contactName: conversation.contactName || 'WhatsApp User',
          phone: conversation.phone || '',
          sentiment: conversation.sentiment || 'neutral',
          lastMessageAt: 'Just now',
          lastMessageText: message.body || '',
          isHumanTakeover: conversation.isHumanTakeover || false,
          windowExpiresAt: conversation.windowExpiresAt || null,
          status: conversation.status || 'open',
        });
      }
    },
    addOptimisticMessage(state, action: PayloadAction<{ conversationId: string; message: Message }>) {
      const { conversationId, message } = action.payload;
      if (!state.messagesByConversationId[conversationId]) {
        state.messagesByConversationId[conversationId] = [];
      }
      state.messagesByConversationId[conversationId].push(message);
    }
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchConversations.pending, (state) => {
        state.loadingConversations = true;
        state.error = null;
      })
      .addCase(fetchConversations.fulfilled, (state, action) => {
        state.loadingConversations = false;
        state.conversations = action.payload;
        if (!state.activeConversationId && action.payload.length > 0) {
          state.activeConversationId = action.payload[0]._id;
        }
      })
      .addCase(fetchConversations.rejected, (state, action) => {
        state.loadingConversations = false;
        state.error = action.payload as string;
      })
      .addCase(fetchMessageHistory.pending, (state) => {
        state.loadingMessages = true;
      })
      .addCase(fetchMessageHistory.fulfilled, (state, action) => {
        state.loadingMessages = false;
        const { conversationId, messages, hasMore } = action.payload;
        state.messagesByConversationId[conversationId] = messages;
        state.hasMoreByConversationId[conversationId] = hasMore;
      })
      .addCase(fetchMessageHistory.rejected, (state, action) => {
        state.loadingMessages = false;
        state.error = action.payload as string;
      })
      .addCase(fetchOlderMessages.pending, (state) => {
        state.loadingOlderMessages = true;
      })
      .addCase(fetchOlderMessages.fulfilled, (state, action) => {
        state.loadingOlderMessages = false;
        const { conversationId, messages, hasMore } = action.payload;
        const existing = state.messagesByConversationId[conversationId] || [];
        const existingIds = new Set(existing.map((m) => m._id));
        const newUnique = messages.filter((m) => !existingIds.has(m._id));
        state.messagesByConversationId[conversationId] = [...newUnique, ...existing];
        state.hasMoreByConversationId[conversationId] = hasMore;
      })
      .addCase(fetchOlderMessages.rejected, (state) => {
        state.loadingOlderMessages = false;
      })
      .addCase(sendMessage.fulfilled, (state, action) => {
        const message = action.payload;
        const convId = message.conversationId || state.activeConversationId;
        if (convId && state.messagesByConversationId[convId]) {
          reconcileOutboundMessage(state.messagesByConversationId[convId], message);
        }
      })
      .addCase(sendMessage.rejected, (state, action) => {
        state.error = (action.payload as string) || 'Failed to dispatch message via Meta Cloud API';
        const convId = state.activeConversationId;
        if (convId && state.messagesByConversationId[convId]) {
          const idx = state.messagesByConversationId[convId].findIndex((m) => m._id.startsWith('optimistic_'));
          if (idx !== -1) {
            state.messagesByConversationId[convId][idx].status = 'failed';
          }
        }
      })
      .addCase(sendMediaMessage.fulfilled, (state, action) => {
        const message = action.payload;
        const convId = message.conversationId || state.activeConversationId;
        if (convId && state.messagesByConversationId[convId]) {
          reconcileOutboundMessage(state.messagesByConversationId[convId], message);
        }
      })
      .addCase(sendMediaMessage.rejected, (state, action) => {
        state.error = (action.payload as string) || 'Failed to dispatch media via Meta Cloud API';
        const convId = state.activeConversationId;
        if (convId && state.messagesByConversationId[convId]) {
          const idx = state.messagesByConversationId[convId].findIndex((m) => m._id.startsWith('optimistic_'));
          if (idx !== -1) {
            state.messagesByConversationId[convId][idx].status = 'failed';
          }
        }
      })
      .addCase(sendTemplateMessage.fulfilled, (state, action) => {
        const message = action.payload;
        const convId = message.conversationId || state.activeConversationId;
        if (convId && state.messagesByConversationId[convId]) {
          reconcileOutboundMessage(state.messagesByConversationId[convId], message);
        }
      })
      .addCase(sendTemplateMessage.rejected, (state, action) => {
        state.error = (action.payload as string) || 'Failed to dispatch template via Meta Cloud API';
        const convId = state.activeConversationId;
        if (convId && state.messagesByConversationId[convId]) {
          const idx = state.messagesByConversationId[convId].findIndex((m) => m._id.startsWith('optimistic_'));
          if (idx !== -1) {
            state.messagesByConversationId[convId][idx].status = 'failed';
          }
        }
      })
      .addCase(toggleConversationAi.fulfilled, (state, action) => {
        const { conversationId, isHumanTakeover } = action.payload;
        const conv = state.conversations.find((c) => c._id === conversationId);
        if (conv) {
          conv.isHumanTakeover = isHumanTakeover;
        }
      })
      .addCase(updateConversationStatusAsync.fulfilled, (state, action) => {
        const { conversationId, status } = action.payload;
        const conv = state.conversations.find((c) => c._id === conversationId);
        if (conv) {
          conv.status = status;
        }
      })
      .addCase(assignConversationStaff.fulfilled, (state, action) => {
        const { conversationId, staffId } = action.payload;
        const conv = state.conversations.find((c) => c._id === conversationId);
        if (conv) {
          conv.assignedTo = staffId;
        }
      });
  },
});

export const {
  setActiveConversationId,
  receiveMessage,
  addOptimisticMessage,
  updateConversationAi,
  updateConversationStatus,
  updateConversationAssignedTo,
} = inboxSlice.actions;
export default inboxSlice.reducer;
