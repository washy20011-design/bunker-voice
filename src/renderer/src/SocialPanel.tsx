import { useEffect, useRef, useState } from 'react';
import {
  Forward,
  MessageSquare,
  Phone,
  Plus,
  Reply,
  Search,
  SendHorizontal,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  addFriendEntry,
  createGroupConversation,
  makeDmConvId,
  makeDmRoomId,
  searchUsersByNickname,
  sendConversationMessage,
  subscribeConversationMessages,
  subscribeFriends,
  subscribeGroups,
  type SocialGroup,
  type SocialMessage,
  type SocialUser,
} from './services/socialStore';

type ActiveConv =
  | { kind: 'dm'; id: string; title: string; roomId: string; peer: SocialUser }
  | { kind: 'group'; id: string; title: string; roomId: string; group: SocialGroup };

type Props = {
  myUid: string;
  myName: string;
  myPhotoUrl: string;
  joinedRoom: string;
  onStartCallToRoom: (roomId: string) => void;
  onNotify: (text: string, tone?: 'info' | 'warning') => void;
};

function fmtTime(ts: number): string {
  return new Date(ts).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

export function SocialPanel({
  myUid,
  myName,
  myPhotoUrl,
  joinedRoom,
  onStartCallToRoom,
  onNotify,
}: Props) {
  const [tab, setTab] = useState<'friends' | 'groups'>('friends');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchBusy, setSearchBusy] = useState(false);
  const [searchResults, setSearchResults] = useState<SocialUser[]>([]);
  const [friends, setFriends] = useState<SocialUser[]>([]);
  const [groups, setGroups] = useState<SocialGroup[]>([]);
  const [activeConv, setActiveConv] = useState<ActiveConv | null>(null);
  const [messages, setMessages] = useState<SocialMessage[]>([]);
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<{ senderName: string; preview: string } | null>(null);
  const [forwardMsg, setForwardMsg] = useState<SocialMessage | null>(null);

  // Group creation modal
  const [groupModal, setGroupModal] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [selectedUids, setSelectedUids] = useState<Set<string>>(() => new Set());

  const feedRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const u1 = subscribeFriends(myUid, setFriends);
    const u2 = subscribeGroups(myUid, setGroups);
    return () => {
      u1();
      u2();
    };
  }, [myUid]);

  useEffect(() => {
    if (!activeConv) {
      setMessages([]);
      return;
    }
    return subscribeConversationMessages(activeConv.id, setMessages);
  }, [activeConv]);

  useEffect(() => {
    if (feedRef.current) {
      feedRef.current.scrollTop = feedRef.current.scrollHeight;
    }
  }, [messages.length]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 1) {
      setSearchResults([]);
      return;
    }
    let cancelled = false;
    setSearchBusy(true);
    const timer = window.setTimeout(() => {
      void searchUsersByNickname(q, myUid).then((res) => {
        if (!cancelled) {
          setSearchResults(res);
          setSearchBusy(false);
        }
      });
    }, 260);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery, myUid]);

  const openDm = (friend: SocialUser) => {
    const convId = makeDmConvId(myUid || 'local', friend.uid);
    const roomId = makeDmRoomId(myUid || 'local', friend.uid);
    setActiveConv({ kind: 'dm', id: convId, title: friend.displayName, roomId, peer: friend });
  };

  const openGroup = (group: SocialGroup) => {
    setActiveConv({ kind: 'group', id: group.id, title: group.name, roomId: group.roomId, group });
  };

  const handleAddFriend = async (u: SocialUser) => {
    const updated = await addFriendEntry(myUid, u);
    setFriends(updated);
    onNotify(`${u.displayName} добавлен(а) в друзья`, 'info');
  };

  const handleSend = async () => {
    if (!activeConv || !text.trim()) return;
    const body = text.trim();
    setText('');
    const currentReply = replyTo;
    setReplyTo(null);
    await sendConversationMessage(activeConv.id, {
      senderUid: myUid || 'local',
      senderName: myName,
      senderPhoto: myPhotoUrl,
      text: body,
      replyTo: currentReply,
    });
  };

  const handleForwardTo = async (targetConvId: string, targetTitle: string) => {
    if (!forwardMsg) return;
    await sendConversationMessage(targetConvId, {
      senderUid: myUid || 'local',
      senderName: myName,
      senderPhoto: myPhotoUrl,
      text: forwardMsg.text,
      forwardedFrom: forwardMsg.senderName,
    });
    setForwardMsg(null);
    onNotify(`Переслано в «${targetTitle}»`, 'info');
  };

  const handleCreateGroup = async () => {
    if (!newGroupName.trim()) {
      onNotify('Введите название группы', 'warning');
      return;
    }
    const members = friends.filter((f) => selectedUids.has(f.uid));
    const created = await createGroupConversation(myUid || 'local', myName, newGroupName, members);
    setGroups((prev) => [created, ...prev.filter((g) => g.id !== created.id)]);
    setGroupModal(false);
    setNewGroupName('');
    setSelectedUids(new Set());
    openGroup(created);
    onNotify(`Группа «${created.name}» создана`, 'info');
  };

  const friendIds = new Set(friends.map((f) => f.uid));

  return (
    <div className="social-shell">
      <aside className="social-list-col">
        <div className="social-search-wrap">
          <Search size={14} />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Поиск людей по нику..."
          />
          {searchQuery && (
            <button type="button" className="msg-action-btn" onClick={() => setSearchQuery('')}>
              <X size={12} />
            </button>
          )}
        </div>

        {searchQuery.trim().length > 0 && (
          <div className="social-search-results">
            <div className="social-section-label">
              {searchBusy ? 'Поиск...' : `Найдено: ${searchResults.length}`}
            </div>
            {!searchBusy && searchResults.length === 0 && (
              <div className="social-empty-mini">Никто не найден по нику «{searchQuery}»</div>
            )}
            {searchResults.map((u) => (
              <div className="social-item-row" key={u.uid}>
                <div className="avatar small">
                  {u.photoURL ? (
                    <img src={u.photoURL} alt={u.displayName} className="avatar-img" referrerPolicy="no-referrer" />
                  ) : (
                    u.displayName.slice(0, 1).toUpperCase()
                  )}
                </div>
                <div className="social-item-meta">
                  <strong>{u.displayName}</strong>
                  <small>{u.statusText || 'В сети'}</small>
                </div>
                <div className="social-item-actions">
                  {!friendIds.has(u.uid) && (
                    <button
                      type="button"
                      className="msg-action-btn"
                      title="Добавить в друзья"
                      onClick={() => void handleAddFriend(u)}
                    >
                      <UserPlus size={13} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="msg-action-btn"
                    title="Написать"
                    onClick={() => openDm(u)}
                  >
                    <MessageSquare size={13} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="social-tabs">
          <button
            type="button"
            className={`social-tab ${tab === 'friends' ? 'active' : ''}`}
            onClick={() => setTab('friends')}
          >
            Друзья ({friends.length})
          </button>
          <button
            type="button"
            className={`social-tab ${tab === 'groups' ? 'active' : ''}`}
            onClick={() => setTab('groups')}
          >
            Группы ({groups.length})
          </button>
        </div>

        <div className="social-scroll">
          {tab === 'friends' ? (
            friends.length === 0 ? (
              <div className="social-empty-mini">
                Пока нет друзей. Найдите человека через строку поиска по нику сверху!
              </div>
            ) : (
              friends.map((f) => (
                <div
                  key={f.uid}
                  className={`social-item-row clickable ${activeConv?.kind === 'dm' && activeConv.peer.uid === f.uid ? 'selected' : ''}`}
                  onClick={() => openDm(f)}
                >
                  <div className="avatar small">
                    {f.photoURL ? (
                      <img src={f.photoURL} alt={f.displayName} className="avatar-img" referrerPolicy="no-referrer" />
                    ) : (
                      f.displayName.slice(0, 1).toUpperCase()
                    )}
                  </div>
                  <div className="social-item-meta">
                    <strong>{f.displayName}</strong>
                    <small>{f.statusText || 'В сети'}</small>
                  </div>
                  <button
                    type="button"
                    className="social-mini-call"
                    title={`Позвонить ${f.displayName}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onStartCallToRoom(makeDmRoomId(myUid || 'local', f.uid));
                    }}
                  >
                    <Phone size={13} />
                  </button>
                </div>
              ))
            )
          ) : (
            <>
              <button
                type="button"
                className="social-create-group-btn"
                onClick={() => setGroupModal(true)}
              >
                <Plus size={14} /> Создать группу
              </button>
              {groups.length === 0 ? (
                <div className="social-empty-mini">Создайте группу с друзьями для общего чата и звонков.</div>
              ) : (
                groups.map((g) => (
                  <div
                    key={g.id}
                    className={`social-item-row clickable ${activeConv?.kind === 'group' && activeConv.id === g.id ? 'selected' : ''}`}
                    onClick={() => openGroup(g)}
                  >
                    <div className="avatar small group-av">
                      <Users size={15} />
                    </div>
                    <div className="social-item-meta">
                      <strong>{g.name}</strong>
                      <small>Участников: {g.memberUids.length}</small>
                    </div>
                    <button
                      type="button"
                      className="social-mini-call"
                      title={`Позвонить в «${g.name}»`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onStartCallToRoom(g.roomId);
                      }}
                    >
                      <Phone size={13} />
                    </button>
                  </div>
                ))
              )}
            </>
          )}
        </div>
      </aside>

      <section className="social-chat-col">
        {!activeConv ? (
          <div className="social-chat-empty">
            <Users size={34} />
            <h3>Выберите друга или группу</h3>
            <p>
              Ищите людей по нику слева, добавляйте в друзья, создавайте группы и звоните в 1 клик
              по зелёной кнопке <strong>«Позвонить»</strong>.
            </p>
          </div>
        ) : (
          <>
            <header className="social-chat-head">
              <div>
                <strong>{activeConv.title}</strong>
                <small>
                  {activeConv.kind === 'dm'
                    ? `Личный чат · комната ${activeConv.roomId}`
                    : `Группа · участников: ${activeConv.group.memberUids.length} · ${activeConv.roomId}`}
                </small>
              </div>
              <button
                type="button"
                className={joinedRoom === activeConv.roomId ? 'chat-call-btn active' : 'chat-call-btn'}
                onClick={() => onStartCallToRoom(activeConv.roomId)}
              >
                <Phone size={14} />
                <span>{joinedRoom === activeConv.roomId ? 'В звонке' : 'Позвонить'}</span>
              </button>
            </header>

            <div className="social-feed" ref={feedRef}>
              {messages.length === 0 ? (
                <div className="social-empty-mini center">Напишите первое сообщение!</div>
              ) : (
                messages.map((m) => (
                  <div className="chat-msg-row" key={m.id}>
                    <div className="avatar">
                      {m.senderPhoto ? (
                        <img src={m.senderPhoto} alt={m.senderName} className="avatar-img" referrerPolicy="no-referrer" />
                      ) : (
                        m.senderName.slice(0, 1).toUpperCase()
                      )}
                    </div>
                    <div className="chat-msg-body">
                      <div className="chat-msg-head">
                        <strong className={m.senderUid === myUid ? 'own' : ''}>{m.senderName}</strong>
                        <small>{fmtTime(m.createdAt)}</small>
                        <div className="chat-msg-quick-actions">
                          <button
                            type="button"
                            className="msg-action-btn"
                            title="Ответить"
                            onClick={() =>
                              setReplyTo({ senderName: m.senderName, preview: m.text.slice(0, 48) })
                            }
                          >
                            <Reply size={13} />
                          </button>
                          <button
                            type="button"
                            className="msg-action-btn"
                            title="Переслать"
                            onClick={() => setForwardMsg(m)}
                          >
                            <Forward size={13} />
                          </button>
                        </div>
                      </div>
                      {m.forwardedFrom && (
                        <div className="social-fwd-tag">↪ Переслано от {m.forwardedFrom}</div>
                      )}
                      {m.replyTo && (
                        <div className="social-reply-quote">
                          <strong>{m.replyTo.senderName}:</strong> {m.replyTo.preview}
                        </div>
                      )}
                      <div className="chat-msg-text">{m.text}</div>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="social-composer-wrap">
              {replyTo && (
                <div className="chat-reply-bar">
                  <Reply size={14} />
                  <span>
                    Ответ для <strong>{replyTo.senderName}</strong>: <em>{replyTo.preview}</em>
                  </span>
                  <button type="button" className="msg-action-btn" onClick={() => setReplyTo(null)}>
                    <X size={14} />
                  </button>
                </div>
              )}
              <div className="social-composer">
                <input
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleSend();
                    }
                  }}
                  placeholder={`Написать в «${activeConv.title}»...`}
                />
                <button
                  type="button"
                  className="send-msg-btn"
                  disabled={!text.trim()}
                  onClick={() => void handleSend()}
                >
                  <SendHorizontal size={16} />
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      {groupModal && (
        <div className="modal-backdrop" onClick={() => setGroupModal(false)}>
          <div className="social-modal" onClick={(e) => e.stopPropagation()}>
            <h3>Создать группу</h3>
            <input
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              placeholder="Название группы (например: Сквад)"
              maxLength={40}
            />
            <div className="social-section-label">Выберите друзей</div>
            <div className="social-modal-list">
              {friends.length === 0 ? (
                <div className="social-empty-mini">Сначала добавьте друзей через поиск по нику.</div>
              ) : (
                friends.map((f) => {
                  const checked = selectedUids.has(f.uid);
                  return (
                    <label className="social-check-row" key={f.uid}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          setSelectedUids((prev) => {
                            const next = new Set(prev);
                            if (next.has(f.uid)) next.delete(f.uid);
                            else next.add(f.uid);
                            return next;
                          });
                        }}
                      />
                      <span>{f.displayName}</span>
                    </label>
                  );
                })
              )}
            </div>
            <div className="social-modal-actions">
              <button type="button" className="secondary-button" onClick={() => setGroupModal(false)}>
                Отмена
              </button>
              <button type="button" className="welcome-btn primary" onClick={() => void handleCreateGroup()}>
                Создать
              </button>
            </div>
          </div>
        </div>
      )}

      {forwardMsg && (
        <div className="modal-backdrop" onClick={() => setForwardMsg(null)}>
          <div className="social-modal" onClick={(e) => e.stopPropagation()}>
            <h3>Переслать сообщение</h3>
            <div className="social-modal-list">
              {friends.map((f) => (
                <button
                  key={f.uid}
                  type="button"
                  className="social-fwd-item"
                  onClick={() =>
                    void handleForwardTo(makeDmConvId(myUid || 'local', f.uid), f.displayName)
                  }
                >
                  <MessageSquare size={14} /> {f.displayName}
                </button>
              ))}
              {groups.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  className="social-fwd-item"
                  onClick={() => void handleForwardTo(g.id, g.name)}
                >
                  <Users size={14} /> {g.name}
                </button>
              ))}
            </div>
            <div className="social-modal-actions">
              <button type="button" className="secondary-button" onClick={() => setForwardMsg(null)}>
                Закрыть
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
