import { useEffect, useState } from 'react';
import { useAppDispatch, useAppSelector } from '../../store/hooks';
import { fetchConversations, fetchMessageHistory } from '../../store/slices/inboxSlice';
import ConversationList from '../../features/inbox/components/ConversationList';
import ChatWindow from '../../features/inbox/components/ChatWindow';
import { Icon } from '../../components/ui/Icon';

export default function InboxPage() {
  const dispatch = useAppDispatch();
  const activeConvId = useAppSelector((state) => state.inbox.activeConversationId);

  // Mobile layout view state ('chats' | 'chat')
  const [mobileTab, setMobileTab] = useState<'chats' | 'chat'>('chats');

  // Desktop collapsible contact list state
  const [isContactListCollapsed, setIsContactListCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem('notifyiq_inbox_contacts_collapsed') === 'true';
  });

  const toggleContactList = () => {
    setIsContactListCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('notifyiq_inbox_contacts_collapsed', String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  // Fetch initial conversations list on mount
  useEffect(() => {
    dispatch(fetchConversations());
  }, [dispatch]);

  // Fetch message history whenever active thread selection changes
  useEffect(() => {
    if (activeConvId) {
      dispatch(fetchMessageHistory(activeConvId));
    }
  }, [activeConvId, dispatch]);

  const handleSelectConversation = () => {
    setMobileTab('chat');
  };

  return (
    <div className="inbox-main-layout">
      {/* Mobile Navigation Header Bar (Shown only on mobile/tablet viewports) */}
      <div className="inbox-mobile-nav">
        <button
          type="button"
          className={`mobile-tab-btn ${mobileTab === 'chats' ? 'active' : ''}`}
          onClick={() => setMobileTab('chats')}
        >
          <Icon name="chats" size={16} />
          <span>Conversations</span>
        </button>
        <button
          type="button"
          className={`mobile-tab-btn ${mobileTab === 'chat' ? 'active' : ''}`}
          onClick={() => setMobileTab('chat')}
          disabled={!activeConvId}
        >
          <Icon name="inbox" size={16} />
          <span>Active Chat</span>
        </button>
      </div>

      {/* 1. Collapsible Conversations List Panel */}
      <div
        className={`inbox-panel-wrapper list-wrapper ${isContactListCollapsed ? 'collapsed' : ''} ${
          mobileTab === 'chats' ? 'mobile-visible' : 'mobile-hidden'
        }`}
      >
        <ConversationList
          onSelectConversation={handleSelectConversation}
          onToggleCollapse={toggleContactList}
        />
      </div>

      {/* 2. Active Chat Panel */}
      <div className={`inbox-panel-wrapper chat-wrapper ${mobileTab === 'chat' ? 'mobile-visible' : 'mobile-hidden'}`}>
        <ChatWindow
          onBackToList={() => setMobileTab('chats')}
          isContactListCollapsed={isContactListCollapsed}
          onToggleContactList={toggleContactList}
        />
      </div>
    </div>
  );
}
