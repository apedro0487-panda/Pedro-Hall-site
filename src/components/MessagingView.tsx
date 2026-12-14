import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Send } from 'lucide-react';
import { usePlatform } from '../context/PlatformContext';
import { apiFetch, formatTime } from '../lib/api';
import type { ChatMessage, Conversation } from '../types';

interface DirectoryUser {
  id: number;
  name: string;
  email: string;
  roles: string[];
  online: boolean;
}

export function MessagingView() {
  const { user, token, setAuthModalOpen, onlineUserIds, wsConnected, sendWsEvent, subscribeWs, pushToast } =
    usePlatform();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [conversationsUserId, setConversationsUserId] = useState<number | null>(null);
  const [directory, setDirectory] = useState<DirectoryUser[]>([]);
  const [activeConvId, setActiveConvId] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [typingPeerId, setTypingPeerId] = useState<number | null>(null);
  const [selectedRecipient, setSelectedRecipient] = useState('');
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const convReqSeqRef = useRef(0);

  const loadConversations = useCallback(async () => {
    if (!token || !user) {
      setConversations([]);
      setConversationsUserId(null);
      setDirectory([]);
      setActiveConvId(null);
      setMessages([]);
      return;
    }
    const reqId = ++convReqSeqRef.current;
    const targetUserId = user.id;
    const [convs, users] = await Promise.all([
      apiFetch<Conversation[]>('/api/v1/conversations'),
      apiFetch<DirectoryUser[]>('/api/v1/messages/users'),
    ]);
    if (reqId !== convReqSeqRef.current) return;
    setConversations(convs);
    setConversationsUserId(targetUserId);
    setDirectory(users);
    setActiveConvId((prev) => {
      if (prev && convs.some((c) => c.id === prev)) return prev;
      return convs[0]?.id ?? null;
    });
  }, [token, user]);

  useEffect(() => {
    setConversations([]);
    setConversationsUserId(null);
    setActiveConvId(null);
    setMessages([]);
    loadConversations().catch(() => {});
  }, [user?.id, loadConversations]);

  const loadMessages = useCallback(
    async (convId: number) => {
      if (!token) return;
      const list = await apiFetch<ChatMessage[]>(`/api/v1/conversations/${convId}/messages`);
      setMessages(list);
      setConversations((prev) =>
        prev.some((c) => c.id === convId && c.unread_count > 0)
          ? prev.map((c) => (c.id === convId ? { ...c, unread_count: 0 } : c))
          : prev
      );
    },
    [token]
  );

  useEffect(() => {
    if (activeConvId && user && conversationsUserId === user.id) {
      loadMessages(activeConvId).catch(() => {});
    }
  }, [activeConvId, user?.id, conversationsUserId, loadMessages]);

  useEffect(() => {
    return subscribeWs((ev) => {
      if (ev.event === 'message:created') {
        const msg = ev.data as unknown as ChatMessage;
        if (msg.conversation_id === activeConvId) {
          setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
        }
        loadConversations().catch(() => {});
      } else if (ev.event === 'typing:start') {
        const d = ev.data as { conversationId: number; userId: number };
        if (d.conversationId === activeConvId) {
          setTypingPeerId(d.userId);
        }
      } else if (ev.event === 'typing:stop') {
        const d = ev.data as { conversationId: number };
        if (d.conversationId === activeConvId) {
          setTypingPeerId(null);
        }
      } else if (ev.event === 'message:read') {
        const d = ev.data as { conversationId: number };
        if (d.conversationId === activeConvId) {
          setMessages((prev) => prev.map((m) => (m.read_at ? m : { ...m, read_at: new Date().toISOString() })));
        }
      }
    });
  }, [activeConvId, subscribeWs, loadConversations]);

  if (!user) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-12 text-center dark:border-slate-800 dark:bg-slate-900">
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">Real-Time Messaging</h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
          Sign in to open 1:1 conversations with sellers, advertisers, publishers, and community members.
        </p>
        <button
          type="button"
          onClick={() => setAuthModalOpen(true)}
          className="mt-5 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 cursor-pointer"
        >
          Sign In to Message
        </button>
      </div>
    );
  }

  async function startConversation(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedRecipient) return;
    const res = await apiFetch<{ id: number }>('/api/v1/conversations', {
      method: 'POST',
      body: JSON.stringify({ recipientUserId: Number(selectedRecipient), subject: 'Direct Conversation' }),
    });
    setSelectedRecipient('');
    await loadConversations();
    setActiveConvId(res.id);
  }

  async function sendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!activeConvId || !draft.trim()) return;
    try {
      const created = await apiFetch<ChatMessage>(`/api/v1/conversations/${activeConvId}/messages`, {
        method: 'POST',
        body: JSON.stringify({ body: draft.trim() }),
      });
      setMessages((prev) => (prev.some((m) => m.id === created.id) ? prev : [...prev, created]));
      setDraft('');
      sendWsEvent({ event: 'typing:stop', conversationId: activeConvId });
      await loadConversations();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to send message');
    }
  }

  function handleDraftChange(val: string) {
    setDraft(val);
    if (!activeConvId) return;
    sendWsEvent({ event: 'typing:start', conversationId: activeConvId });
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      sendWsEvent({ event: 'typing:stop', conversationId: activeConvId });
    }, 1500);
  }

  const activeConv = conversations.find((c) => c.id === activeConvId) || null;
  const activePeer = activeConv?.peers[0] || null;
  const peerIsOnline = activePeer ? onlineUserIds.includes(activePeer.id) || activePeer.online : false;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Conversations Sidebar */}
      <aside className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800/90 dark:bg-slate-900/95 lg:col-span-4">
        <div className="flex items-center justify-between border-b border-slate-200/80 pb-3 dark:border-slate-800/80">
          <h1 className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100">Messages</h1>
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {wsConnected ? 'Live WebSocket' : 'Reconnecting'}
          </span>
        </div>

        <form onSubmit={startConversation} className="mt-3 flex gap-2">
          <select
            aria-label="Start conversation with user"
            value={selectedRecipient}
            onChange={(e) => setSelectedRecipient(e.target.value)}
            className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="">Start new chat...</option>
            {directory.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name} ({u.roles.join(', ')})
              </option>
            ))}
          </select>
          <button
            type="submit"
            disabled={!selectedRecipient}
            className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
          >
            Open
          </button>
        </form>

        <div className="mt-4 space-y-2">
          {conversations.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">No conversations yet.</p>
          ) : (
            conversations.map((c) => {
              const peer = c.peers[0];
              const isOnline = peer ? onlineUserIds.includes(peer.id) || peer.online : false;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setActiveConvId(c.id)}
                  className={`w-full rounded-xl border p-3.5 text-left transition-all cursor-pointer ${
                    activeConvId === c.id
                      ? 'border-blue-500/80 bg-blue-50/50 dark:border-cyan-500/70 dark:bg-cyan-950/25'
                      : 'border-slate-200/80 hover:border-slate-300 hover:bg-slate-50/80 dark:border-slate-800 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {peer?.name || c.subject}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      {isOnline ? 'Online' : 'Offline'}
                      {c.unread_count > 0 ? ` · ${c.unread_count} new` : ''}
                    </span>
                  </div>
                  <div className="mt-1 truncate text-xs text-slate-600 dark:text-slate-400">
                    {c.last_message || c.subject}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* Active Chat Panel */}
      <section className="flex h-[560px] flex-col rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800/90 dark:bg-slate-900/95 lg:col-span-8">
        {!activeConv ? (
          <div className="flex flex-1 items-center justify-center p-8 text-sm text-slate-500">
            Select or start a conversation to begin messaging.
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between border-b border-slate-200/80 px-5 py-3.5 dark:border-slate-800/80">
              <div>
                <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {activePeer?.name || activeConv.subject}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {activeConv.subject} · {peerIsOnline ? 'Online now' : 'Offline (messages persisted)'}
                </div>
              </div>
              {typingPeerId && <span className="text-xs italic text-blue-600 dark:text-cyan-400">Typing...</span>}
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto p-5">
              {messages.map((m) => {
                const mine = m.sender_id === user.id;
                return (
                  <motion.div
                    key={m.id}
                    initial={{ opacity: 0, y: 8, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{ duration: 0.18 }}
                    className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-md rounded-xl px-4 py-2.5 text-sm ${
                        mine
                          ? 'bg-blue-600 text-white'
                          : 'border border-slate-200 bg-slate-50 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
                      }`}
                    >
                      {m.body}
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      {m.sender_name} · {formatTime(m.created_at)}
                      {mine && m.read_at ? ' · Read' : ''}
                    </div>
                  </motion.div>
                );
              })}
            </div>

            <form
              onSubmit={sendMessage}
              className="flex items-center gap-2 border-t border-slate-200 p-4 dark:border-slate-800"
            >
              <input
                type="text"
                aria-label="Message text"
                value={draft}
                onChange={(e) => handleDraftChange(e.target.value)}
                placeholder="Write a message..."
                className="flex-1 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
              <button
                type="submit"
                disabled={!draft.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                <span>Send</span>
              </button>
            </form>
          </>
        )}
      </section>
    </div>
  );
}
