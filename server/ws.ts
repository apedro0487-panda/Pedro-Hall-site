import type { Server as HttpServer } from 'node:http';
import type { DatabaseSync } from 'node:sqlite';
import { WebSocket, WebSocketServer } from 'ws';
import { authenticateToken } from './services/auth';

export interface RealtimeHub {
  pushToUser: (userId: number, payload: unknown) => void;
  getOnlineUserIds: () => number[];
  close: () => void;
}

export function attachWebSocketServer(httpServer: HttpServer, db: DatabaseSync): RealtimeHub {
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });
  const socketsByUser = new Map<number, Set<WebSocket>>();

  function broadcastPresence() {
    const onlineIds = Array.from(socketsByUser.keys());
    const msg = JSON.stringify({ event: 'presence:update', data: { onlineUserIds: onlineIds } });
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(msg);
      }
    }
  }

  function pushToUser(userId: number, payload: unknown) {
    const set = socketsByUser.get(userId);
    if (!set) return;
    const raw = JSON.stringify(payload);
    for (const sock of set) {
      if (sock.readyState === WebSocket.OPEN) {
        sock.send(raw);
      }
    }
  }

  wss.on('connection', (ws, req) => {
    let authedUserId: number | null = null;

    try {
      const url = new URL(req.url || '/', 'http://localhost');
      const token = url.searchParams.get('token') || '';
      const auth = authenticateToken(db, token);
      if (auth) {
        authedUserId = auth.user.id;
        let set = socketsByUser.get(authedUserId);
        if (!set) {
          set = new Set();
          socketsByUser.set(authedUserId, set);
        }
        set.add(ws);
        ws.send(
          JSON.stringify({
            event: 'presence:update',
            data: { onlineUserIds: Array.from(socketsByUser.keys()) },
          })
        );
        broadcastPresence();
      } else {
        ws.close(4001, 'Unauthorized');
        return;
      }
    } catch {
      ws.close(4001, 'Unauthorized');
      return;
    }

    ws.on('message', (rawData) => {
      if (!authedUserId) return;
      try {
        const msg = JSON.parse(String(rawData)) as {
          event?: string;
          conversationId?: number;
        };
        if ((msg.event === 'typing:start' || msg.event === 'typing:stop') && msg.conversationId) {
          const participants = db
            .prepare('SELECT user_id FROM conversation_participants WHERE conversation_id = ?')
            .all(msg.conversationId) as { user_id: number }[];
          for (const p of participants) {
            if (p.user_id !== authedUserId) {
              pushToUser(p.user_id, {
                event: msg.event,
                data: { conversationId: msg.conversationId, userId: authedUserId },
              });
            }
          }
        }
      } catch {
        // ignore malformed frames
      }
    });

    ws.on('close', () => {
      if (!authedUserId) return;
      const set = socketsByUser.get(authedUserId);
      if (set) {
        set.delete(ws);
        if (set.size === 0) {
          socketsByUser.delete(authedUserId);
        }
      }
      broadcastPresence();
    });
  });

  return {
    pushToUser,
    getOnlineUserIds: () => Array.from(socketsByUser.keys()),
    close: () => wss.close(),
  };
}
