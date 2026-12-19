import { useRef, useState } from 'react';
import {
  Check,
  ImagePlus,
  KeyRound,
  LayoutTemplate,
  LogOut,
  Mail,
  Palette,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
  UserCircle,
} from 'lucide-react';
import {
  changeFirebaseEmail,
  changeFirebasePassword,
  registerWithEmailAccount,
  sendFirebasePasswordReset,
  signInWithEmailAccount,
  updateFirebaseDisplayName,
  type AuthUserInfo,
} from './services/firebase';
import {
  AVATAR_FRAMES,
  MAX_PROFILE_VIDEO_SECONDS,
  PROFILE_COLOR_PRESETS,
  PROFILE_THEMES,
  getBannerBackgroundStyle,
  getThemeMeta,
  processProfileMediaUpload,
  type UserProfileCustomization,
} from './services/userProfile';
import { ProfileAvatarMedia, ProfileMediaBackground } from './ProfileMediaView';
import { SHELL_THEMES, type ShellThemeId } from './services/shellTheme';

type ProfileSection = 'general' | 'avatar' | 'banner' | 'mini' | 'theme' | 'account';

type Props = {
  authUser: AuthUserInfo | null;
  authBusy: boolean;
  authError: string;
  gameMode: boolean;
  displayName: string;
  userProfile: UserProfileCustomization;
  shellTheme: ShellThemeId;
  onShellThemeChange: (next: ShellThemeId) => void;
  onUserProfileChange: (next: UserProfileCustomization) => void;
  onDisplayNameChange: (name: string) => void;
  onSignInGoogle: () => void;
  onSignInGuest: () => void;
  onSignOut: () => void;
};

export function ProfileEditorPanel({
  authUser,
  authBusy,
  authError,
  gameMode,
  displayName,
  userProfile,
  shellTheme,
  onShellThemeChange,
  onUserProfileChange,
  onDisplayNameChange,
  onSignInGoogle,
  onSignInGuest,
  onSignOut,
}: Props) {
  const [section, setSection] = useState<ProfileSection>('general');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Email / password state
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [emailAuthMode, setEmailAuthMode] = useState<'none' | 'login' | 'register'>('none');

  const avatarFileRef = useRef<HTMLInputElement>(null);
  const bannerFileRef = useRef<HTMLInputElement>(null);
  const miniBgFileRef = useRef<HTMLInputElement>(null);

  const isGoogleUser = Boolean(authUser && !authUser.isAnonymous);
  const isPasswordUser = Boolean(authUser && authUser.providerIds.includes('password'));
  const effectiveName = displayName.trim() || authUser?.displayName || 'Участник';
  const effectiveAvatar = userProfile.avatarDataUrl || authUser?.photoURL || '';
  const effectiveAvatarKind = userProfile.avatarDataUrl ? userProfile.avatarMediaKind : effectiveAvatar ? 'image' : 'none';
  const initial = effectiveName.slice(0, 1).toUpperCase();
  const bannerStyle = getBannerBackgroundStyle(userProfile);
  const theme = getThemeMeta(userProfile.themeId);
  const accentColor = userProfile.accentColor || theme.accent;

  const flashNotice = (msg: string) => {
    setError('');
    setNotice(msg);
    window.setTimeout(() => setNotice((prev) => (prev === msg ? '' : prev)), 3500);
  };

  const handleUpload = async (
    file: File,
    target: 'avatar' | 'banner' | 'mini',
  ) => {
    setError('');
    setBusy(true);
    try {
      const dims =
        target === 'avatar'
          ? { w: 256, h: 256 }
          : target === 'banner'
            ? { w: 720, h: 260 }
            : { w: 520, h: 320 };
      const res = await processProfileMediaUpload(file, dims.w, dims.h);
      if (target === 'avatar') {
        onUserProfileChange({ ...userProfile, avatarDataUrl: res.dataUrl, avatarMediaKind: res.kind });
        flashNotice(res.kind === 'video' ? 'Видео-аватар загружен!' : 'Аватар обновлён!');
      } else if (target === 'banner') {
        onUserProfileChange({ ...userProfile, bannerDataUrl: res.dataUrl, bannerMediaKind: res.kind });
        flashNotice(res.kind === 'video' ? 'Видео-фон профиля загружен!' : 'Фон профиля обновлён!');
      } else {
        onUserProfileChange({ ...userProfile, miniBgDataUrl: res.dataUrl, miniBgMediaKind: res.kind });
        flashNotice(res.kind === 'video' ? 'Видео-фон мини-профиля загружен!' : 'Фон мини-профиля обновлён!');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить файл.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveName = async () => {
    setBusy(true);
    setError('');
    try {
      await updateFirebaseDisplayName(displayName);
      flashNotice('Имя сохранено!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сохранить имя.');
    } finally {
      setBusy(false);
    }
  };

  const handleEmailAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (emailAuthMode === 'register') {
        await registerWithEmailAccount(emailInput, passwordInput, effectiveName);
        flashNotice('Аккаунт создан и подключён!');
      } else {
        await signInWithEmailAccount(emailInput, passwordInput);
        flashNotice('Вход по email выполнен!');
      }
      setEmailAuthMode('none');
      setPasswordInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка авторизации.');
    } finally {
      setBusy(false);
    }
  };

  const handleChangeEmail = async () => {
    if (!newEmail.trim()) return;
    setBusy(true);
    setError('');
    try {
      await changeFirebaseEmail(newEmail, currentPassword);
      setNewEmail('');
      setCurrentPassword('');
      flashNotice('Письмо для подтверждения нового email отправлено.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сменить email.');
    } finally {
      setBusy(false);
    }
  };

  const handleChangePassword = async () => {
    if (!newPassword.trim()) return;
    setBusy(true);
    setError('');
    try {
      await changeFirebasePassword(newPassword, currentPassword);
      setNewPassword('');
      setCurrentPassword('');
      flashNotice('Пароль успешно изменён!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось сменить пароль.');
    } finally {
      setBusy(false);
    }
  };

  const handleResetPassword = async () => {
    const targetEmail = authUser?.email || emailInput.trim();
    if (!targetEmail) {
      setError('Укажите email для сброса пароля.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await sendFirebasePasswordReset(targetEmail);
      flashNotice(`Письмо отправлено на ${targetEmail}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка отправки письма.');
    } finally {
      setBusy(false);
    }
  };

  const navItems: Array<{ id: ProfileSection; label: string; icon: React.ReactNode }> = [
    { id: 'general', label: 'Основное', icon: <UserCircle size={15} /> },
    { id: 'avatar', label: 'Аватар и рамка', icon: <Sparkles size={15} /> },
    { id: 'banner', label: 'Фон / Баннер', icon: <ImagePlus size={15} /> },
    { id: 'mini', label: 'Мини-профиль', icon: <LayoutTemplate size={15} /> },
    { id: 'theme', label: 'Тема и цвета', icon: <Palette size={15} /> },
    { id: 'account', label: 'Почта и пароль', icon: <KeyRound size={15} /> },
  ];

  return (
    <div className="steam-profile-editor settings-tab-pane">
      <input
        ref={avatarFileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,.mp4,.webm"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleUpload(f, 'avatar');
          e.target.value = '';
        }}
      />
      <input
        ref={bannerFileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,.mp4,.webm"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleUpload(f, 'banner');
          e.target.value = '';
        }}
      />
      <input
        ref={miniBgFileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,.mp4,.webm"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleUpload(f, 'mini');
          e.target.value = '';
        }}
      />

      {/* Steam-style profile header bar */}
      <div
        className="steam-profile-header"
        style={{ background: theme.bg, borderColor: `${accentColor}66` }}
      >
        <ProfileAvatarMedia
          src={effectiveAvatar}
          kind={effectiveAvatarKind}
          fallbackInitial={initial}
          alt={effectiveName}
          frame={userProfile.avatarFrame}
          className="steam-header-avatar"
          pauseVideo={gameMode}
        />
        <div className="steam-header-info">
          <strong>{effectiveName}</strong>
          <span>{userProfile.customStatus || (isGoogleUser ? authUser?.email : 'Редактировать профиль')}</span>
        </div>
        {isGoogleUser && (
          <button
            type="button"
            className="secondary-button danger-outline compact-btn"
            disabled={authBusy}
            onClick={onSignOut}
          >
            <LogOut size={13} /> Выйти
          </button>
        )}
      </div>

      {(notice || error || authError) && (
        <div className={`form-alert ${error || authError ? 'error' : 'ok'}`}>
          {error || authError ? <ShieldAlert size={14} /> : <Check size={14} />}
          <span>{error || authError || notice}</span>
        </div>
      )}

      <div className="steam-profile-layout">
        <nav className="steam-profile-nav" aria-label="Разделы профиля">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`steam-nav-btn ${section === item.id ? 'active' : ''}`}
              style={section === item.id ? { borderLeftColor: accentColor } : undefined}
              onClick={() => setSection(item.id)}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="steam-profile-pane" key={section}>
          {section === 'general' && (
            <div className="media-settings-card">
              <div className="media-card-head">
                <div className="media-card-title">
                  <UserCircle size={16} />
                  <strong>Основное</strong>
                </div>
              </div>
              <label className="field">
                <span>Имя профиля</span>
                <div className="inline-input-btn">
                  <input
                    value={displayName}
                    onChange={(e) => onDisplayNameChange(e.target.value)}
                    placeholder="Ваше имя"
                    maxLength={32}
                  />
                  <button
                    type="button"
                    className="join-button compact-btn"
                    disabled={busy}
                    onClick={() => void handleSaveName()}
                  >
                    Сохранить
                  </button>
                </div>
              </label>
              <label className="field">
                <span>Статус</span>
                <input
                  value={userProfile.customStatus}
                  onChange={(e) =>
                    onUserProfileChange({ ...userProfile, customStatus: e.target.value.slice(0, 60) })
                  }
                  placeholder="Например: В игре 🎮"
                  maxLength={60}
                />
              </label>
              <label className="field">
                <span>О себе</span>
                <textarea
                  rows={3}
                  className="profile-bio-input"
                  value={userProfile.bio}
                  onChange={(e) => onUserProfileChange({ ...userProfile, bio: e.target.value.slice(0, 190) })}
                  placeholder="Расскажите о себе..."
                  maxLength={190}
                />
              </label>
            </div>
          )}

          {section === 'avatar' && (
            <div className="media-settings-card">
              <div className="media-card-head">
                <div className="media-card-title">
                  <Sparkles size={16} />
                  <strong>Аватар и рамка</strong>
                </div>
                <span className="status-badge">Фото, GIF, видео до {MAX_PROFILE_VIDEO_SECONDS} сек</span>
              </div>

              {/* Steam-style 3-size preview */}
              <div className="steam-avatar-row">
                <div className="steam-avatar-previews">
                  <div className="avatar-size-item">
                    <ProfileAvatarMedia
                      src={effectiveAvatar}
                      kind={effectiveAvatarKind}
                      fallbackInitial={initial}
                      alt={effectiveName}
                      frame={userProfile.avatarFrame}
                      className="size-96"
                      pauseVideo={gameMode}
                    />
                    <small>96px</small>
                  </div>
                  <div className="avatar-size-item">
                    <ProfileAvatarMedia
                      src={effectiveAvatar}
                      kind={effectiveAvatarKind}
                      fallbackInitial={initial}
                      alt={effectiveName}
                      frame={userProfile.avatarFrame}
                      className="size-64"
                      pauseVideo={gameMode}
                    />
                    <small>64px</small>
                  </div>
                  <div className="avatar-size-item">
                    <ProfileAvatarMedia
                      src={effectiveAvatar}
                      kind={effectiveAvatarKind}
                      fallbackInitial={initial}
                      alt={effectiveName}
                      frame={userProfile.avatarFrame}
                      className="size-32"
                      pauseVideo={gameMode}
                    />
                    <small>32px</small>
                  </div>
                </div>

                <div className="steam-avatar-upload-col">
                  <button
                    type="button"
                    className="join-button compact-btn"
                    disabled={busy}
                    onClick={() => avatarFileRef.current?.click()}
                  >
                    <Upload size={14} /> Загрузить свой аватар
                  </button>
                  {userProfile.avatarDataUrl && (
                    <button
                      type="button"
                      className="secondary-button compact-btn danger-outline"
                      onClick={() =>
                        onUserProfileChange({ ...userProfile, avatarDataUrl: '', avatarMediaKind: 'none' })
                      }
                    >
                      <Trash2 size={13} /> Сбросить
                    </button>
                  )}
                  <small className="hotkey-hint">
                    Поддерживаются PNG, JPG, WebP, GIF и видео MP4/WebM до {MAX_PROFILE_VIDEO_SECONDS} сек (до 4 МБ).
                  </small>
                </div>
              </div>

              <div className="picker-group-title">Рамка аватара</div>
              <div className="steam-frames-grid">
                {AVATAR_FRAMES.map((frame) => (
                  <button
                    key={frame.id}
                    type="button"
                    className={`steam-frame-card ${userProfile.avatarFrame === frame.id ? 'active' : ''}`}
                    onClick={() => onUserProfileChange({ ...userProfile, avatarFrame: frame.id })}
                  >
                    <ProfileAvatarMedia
                      src={effectiveAvatar}
                      kind={effectiveAvatarKind}
                      fallbackInitial={initial}
                      alt={frame.label}
                      frame={frame.id}
                      className="size-48"
                      pauseVideo={gameMode}
                    />
                    <span>{frame.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {section === 'banner' && (
            <div className="media-settings-card">
              <div className="media-card-head">
                <div className="media-card-title">
                  <ImagePlus size={16} />
                  <strong>Фон / Баннер профиля</strong>
                </div>
                <span className="status-badge">Фото, GIF, видео до {MAX_PROFILE_VIDEO_SECONDS} сек</span>
              </div>

              <ProfileMediaBackground
                src={userProfile.bannerDataUrl}
                kind={userProfile.bannerMediaKind}
                fallbackStyle={bannerStyle}
                className="steam-banner-preview"
                pauseVideo={gameMode}
              />

              <div className="profile-media-btns">
                <button
                  type="button"
                  className="join-button compact-btn"
                  disabled={busy}
                  onClick={() => bannerFileRef.current?.click()}
                >
                  <Upload size={14} /> Загрузить фото / GIF / видео (до {MAX_PROFILE_VIDEO_SECONDS} с)
                </button>
                {userProfile.bannerDataUrl && (
                  <button
                    type="button"
                    className="secondary-button compact-btn danger-outline"
                    onClick={() =>
                      onUserProfileChange({ ...userProfile, bannerDataUrl: '', bannerMediaKind: 'none' })
                    }
                  >
                    <Trash2 size={13} /> Убрать фон
                  </button>
                )}
              </div>

              <div className="color-picker-row">
                <span className="quality-label">Цвет фона (если без фото/видео)</span>
                <div className="color-swatches">
                  {PROFILE_COLOR_PRESETS.map((preset) => (
                    <button
                      key={`bn-${preset.color}`}
                      type="button"
                      className={`color-swatch ${userProfile.bannerColor.toLowerCase() === preset.color ? 'active' : ''}`}
                      style={{ background: preset.color }}
                      title={preset.label}
                      onClick={() =>
                        onUserProfileChange({
                          ...userProfile,
                          bannerColor: preset.color,
                          bannerDataUrl: '',
                          bannerMediaKind: 'none',
                        })
                      }
                    />
                  ))}
                  <label className="custom-color-label" title="Выбрать любой цвет">
                    <input
                      type="color"
                      value={userProfile.bannerColor}
                      onChange={(e) =>
                        onUserProfileChange({
                          ...userProfile,
                          bannerColor: e.target.value,
                          bannerDataUrl: '',
                          bannerMediaKind: 'none',
                        })
                      }
                    />
                    <span>{userProfile.bannerColor.toUpperCase()}</span>
                  </label>
                </div>
              </div>
            </div>
          )}

          {section === 'mini' && (
            <div className="media-settings-card">
              <div className="media-card-head">
                <div className="media-card-title">
                  <LayoutTemplate size={16} />
                  <strong>Мини-профиль (карточка)</strong>
                </div>
                <span className="status-badge">Фото, GIF, видео до {MAX_PROFILE_VIDEO_SECONDS} сек</span>
              </div>

              <div
                className="steam-mini-preview-card"
                style={{ '--profile-accent': accentColor } as React.CSSProperties}
              >
                <ProfileMediaBackground
                  src={userProfile.miniBgDataUrl}
                  kind={userProfile.miniBgMediaKind}
                  fallbackStyle={{ background: theme.bg }}
                  className="steam-mini-preview-bg"
                  pauseVideo={gameMode}
                >
                  <div className="steam-mini-preview-overlay">
                    <ProfileAvatarMedia
                      src={effectiveAvatar}
                      kind={effectiveAvatarKind}
                      fallbackInitial={initial}
                      alt={effectiveName}
                      frame={userProfile.avatarFrame}
                      className="size-64"
                      pauseVideo={gameMode}
                    />
                    <div className="steam-mini-preview-meta">
                      <strong>{effectiveName}</strong>
                      <small>{userProfile.customStatus || 'В сети'}</small>
                      {userProfile.bio && <p>{userProfile.bio}</p>}
                    </div>
                  </div>
                </ProfileMediaBackground>
              </div>

              <div className="profile-media-btns">
                <button
                  type="button"
                  className="join-button compact-btn"
                  disabled={busy}
                  onClick={() => miniBgFileRef.current?.click()}
                >
                  <Upload size={14} /> Загрузить фон / видео (до {MAX_PROFILE_VIDEO_SECONDS} с)
                </button>
                {userProfile.miniBgDataUrl && (
                  <button
                    type="button"
                    className="secondary-button compact-btn danger-outline"
                    onClick={() =>
                      onUserProfileChange({ ...userProfile, miniBgDataUrl: '', miniBgMediaKind: 'none' })
                    }
                  >
                    <Trash2 size={13} /> По умолчанию
                  </button>
                )}
              </div>
            </div>
          )}

          {section === 'theme' && (
            <div className="media-settings-card">
              <div className="media-card-head">
                <div className="media-card-title">
                  <Palette size={16} />
                  <strong>Тема профиля и акцент</strong>
                </div>
              </div>

              <div className="steam-themes-grid">
                {PROFILE_THEMES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className={`steam-theme-card ${userProfile.themeId === t.id ? 'active' : ''}`}
                    style={{ background: t.bg, borderColor: userProfile.themeId === t.id ? t.accent : undefined }}
                    onClick={() =>
                      onUserProfileChange({
                        ...userProfile,
                        themeId: t.id,
                        accentColor: t.accent,
                        bannerColor: userProfile.bannerDataUrl ? userProfile.bannerColor : t.banner,
                      })
                    }
                  >
                    <span className="steam-theme-swatch" style={{ background: t.accent }} />
                    <span>{t.label}</span>
                  </button>
                ))}
              </div>

              <div className="color-picker-row">
                <span className="quality-label">Свой любой акцентный цвет</span>
                <div className="color-swatches">
                  {PROFILE_COLOR_PRESETS.map((preset) => (
                    <button
                      key={`ac-${preset.color}`}
                      type="button"
                      className={`color-swatch ${userProfile.accentColor.toLowerCase() === preset.color ? 'active' : ''}`}
                      style={{ background: preset.color }}
                      title={preset.label}
                      onClick={() => onUserProfileChange({ ...userProfile, accentColor: preset.color })}
                    />
                  ))}
                  <label className="custom-color-label" title="Выбрать любой цвет">
                    <input
                      type="color"
                      value={userProfile.accentColor}
                      onChange={(e) => onUserProfileChange({ ...userProfile, accentColor: e.target.value })}
                    />
                    <span>{userProfile.accentColor.toUpperCase()}</span>
                  </label>
                </div>
              </div>

              <div className="color-picker-row" style={{ marginTop: 14 }}>
                <span className="quality-label">Палитра оболочки Bunker P2P</span>
                <div className="shell-themes-grid">
                  {SHELL_THEMES.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      className={`shell-theme-card ${shellTheme === st.id ? 'active' : ''}`}
                      style={{
                        background: `linear-gradient(145deg, ${st.panelPreview} 0%, ${st.bgPreview} 100%)`,
                        color: st.id === 'light' ? '#111827' : '#f2f3f5',
                        borderColor: shellTheme === st.id ? accentColor : undefined,
                      }}
                      onClick={() => onShellThemeChange(st.id)}
                    >
                      <span className="shell-theme-dot" style={{ background: st.accentHint }} />
                      <div className="shell-theme-meta">
                        <strong>{st.label}</strong>
                        <small style={st.id === 'light' ? { color: '#4b5563' } : undefined}>
                          {st.description}
                        </small>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {section === 'account' && (
            <div className="media-settings-card">
              <div className="media-card-head">
                <div className="media-card-title">
                  <KeyRound size={16} />
                  <strong>Аккаунт, почта и пароль</strong>
                </div>
                <span className={`status-badge ${isGoogleUser ? 'ok' : ''}`}>
                  {isPasswordUser ? 'Email + Пароль' : isGoogleUser ? 'Google подключён' : 'Гость'}
                </span>
              </div>

              <div className="auth-provider-actions">
                <button
                  type="button"
                  className="google-auth-btn"
                  disabled={authBusy}
                  onClick={onSignInGoogle}
                >
                  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                    <path fill="#4285F4" d="M23.52 12.27c0-.79-.07-1.55-.2-2.27H12v4.3h6.46a5.52 5.52 0 0 1-2.4 3.62v3.01h3.88c2.27-2.09 3.58-5.17 3.58-8.66z" />
                    <path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.95-2.91l-3.88-3.01c-1.07.72-2.45 1.15-4.07 1.15-3.13 0-5.78-2.11-6.73-4.96H1.27v3.11A12 12 0 0 0 12 24z" />
                    <path fill="#FBBC05" d="M5.27 14.27A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.37-2.27V6.62H1.27A12 12 0 0 0 0 12c0 1.94.46 3.77 1.27 5.38l4-3.11z" />
                    <path fill="#EA4335" d="M12 4.77c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.23 0 12 0 7.31 0 3.26 2.69 1.27 6.62l4 3.11c.95-2.85 3.6-4.96 6.73-4.96z" />
                  </svg>
                  <span>{authBusy ? 'Вход...' : isGoogleUser ? 'Сменить Google' : 'Войти через Google'}</span>
                </button>
                <button
                  type="button"
                  className="secondary-button compact-btn"
                  onClick={() => setEmailAuthMode((m) => (m === 'login' ? 'none' : 'login'))}
                >
                  <Mail size={14} /> Вход по Email
                </button>
                <button
                  type="button"
                  className="secondary-button compact-btn"
                  onClick={() => setEmailAuthMode((m) => (m === 'register' ? 'none' : 'register'))}
                >
                  <UserCircle size={14} /> Регистрация
                </button>
                {isGoogleUser && (
                  <button
                    type="button"
                    className="secondary-button compact-btn"
                    disabled={authBusy}
                    onClick={onSignInGuest}
                  >
                    Гость
                  </button>
                )}
              </div>

              {emailAuthMode !== 'none' && (
                <form className="email-auth-form" onSubmit={(e) => void handleEmailAuthSubmit(e)}>
                  <div className="device-split">
                    <label className="field">
                      <span>Email</span>
                      <input type="email" required value={emailInput} onChange={(e) => setEmailInput(e.target.value)} placeholder="name@example.com" />
                    </label>
                    <label className="field">
                      <span>Пароль</span>
                      <input type="password" required minLength={6} value={passwordInput} onChange={(e) => setPasswordInput(e.target.value)} placeholder="Минимум 6 символов" />
                    </label>
                  </div>
                  <div className="email-auth-actions">
                    <button type="submit" className="join-button compact-btn" disabled={busy}>
                      {emailAuthMode === 'register' ? 'Создать аккаунт' : 'Войти'}
                    </button>
                    <button type="button" className="secondary-button compact-btn" onClick={() => setEmailAuthMode('none')}>
                      Отмена
                    </button>
                  </div>
                </form>
              )}

              {isPasswordUser ? (
                <div className="credentials-edit-box">
                  <label className="field">
                    <span>Текущий пароль</span>
                    <input type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} placeholder="Для смены email или пароля" />
                  </label>
                  <div className="device-split">
                    <label className="field">
                      <span>Новый email ({authUser?.email})</span>
                      <div className="inline-input-btn">
                        <input type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} placeholder="new@example.com" />
                        <button type="button" className="secondary-button compact-btn" disabled={busy || !newEmail.trim()} onClick={() => void handleChangeEmail()}>
                          Сменить
                        </button>
                      </div>
                    </label>
                    <label className="field">
                      <span>Новый пароль</span>
                      <div className="inline-input-btn">
                        <input type="password" minLength={6} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="Мин. 6 символов" />
                        <button type="button" className="secondary-button compact-btn" disabled={busy || newPassword.length < 6} onClick={() => void handleChangePassword()}>
                          Сменить
                        </button>
                      </div>
                    </label>
                  </div>
                  <button type="button" className="tiny-link-btn" disabled={busy} onClick={() => void handleResetPassword()}>
                    Сбросить пароль по письму ({authUser?.email})
                  </button>
                </div>
              ) : (
                <small className="hotkey-hint">
                  {isGoogleUser
                    ? `Почта: ${authUser?.email}. Для Google-аккаунта почта и пароль управляются в Google (или зарегистрируйте Email-аккаунт выше).`
                    : 'Войдите через Google или создайте Email-аккаунт для смены почты и пароля.'}
                </small>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
