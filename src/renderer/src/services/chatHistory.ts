import type { ChatMessage } from './chatTypes';

const HISTORY_PREFIX = 'bunker-chat-history-v1:';
const MAX_STORED_MESSAGES = 150;

function roomKey(roomId: string): string {
  return `${HISTORY_PREFIX}${roomId.trim().toUpperCase()}`;
}

export function loadRoomChatHistory(roomId: string): ChatMessage[] {
  if (!roomId.trim()) return [];
  try {
    const raw = localStorage.getItem(roomKey(roomId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ChatMessage =>
        item &&
        typeof item === 'object' &&
        typeof item.id === 'string' &&
        typeof item.kind === 'string' &&
        typeof item.createdAt === 'number',
    );
  } catch {
    return [];
  }
}

export function saveRoomChatHistory(roomId: string, messages: ChatMessage[]): void {
  if (!roomId.trim()) return;
  try {
    // Only persist lightweight messages (text, remote GIF URLs, and completed file metadata).
    // Blob object URLs expire across reloads, so skip ephemeral blobs.
    const persistable = messages
      .filter((msg) => {
        if (msg.kind === 'text') return true;
        if (msg.kind === 'gif' && msg.isRemoteUrl) return true;
        return false;
      })
      .slice(-MAX_STORED_MESSAGES)
      .map((msg) => ({
        ...msg,
        // Never keep avatarDataUrl blobs huge in history
        avatarUrl:
          msg.avatarUrl && msg.avatarUrl.startsWith('data:') && msg.avatarUrl.length > 4096
            ? undefined
            : msg.avatarUrl,
      }));
    localStorage.setItem(roomKey(roomId), JSON.stringify(persistable));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearRoomChatHistory(roomId: string): void {
  if (!roomId.trim()) return;
  try {
    localStorage.removeItem(roomKey(roomId));
  } catch {
    // Ignore storage errors
  }
}
