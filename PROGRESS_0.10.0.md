# Bunker Voice — Подробная сводка проекта (handoff для нового чата)

**Обновлено:** 2026-12-20 21:05 (+04:00)  
**Папка проекта:** `c:\Users\washy\Desktop\Bunker`  
**Актуальная версия:** **`0.11.3`** (Electron + React + TypeScript + WebRTC + Firebase `bunker-10`)  
**GitHub репозиторий:** `https://github.com/washy20011-design/bunker-voice`  
**Публичный релиз `v0.11.3` (OTA активен):** `https://github.com/washy20011-design/bunker-voice/releases/tag/v0.11.3`  
**Прямое скачивание установщика:** `https://github.com/washy20011-design/bunker-voice/releases/latest/download/Bunker-Voice-0.11.3-Setup.exe`  
**Манифест автообновления (`latest.json`):** `https://github.com/washy20011-design/bunker-voice/releases/latest/download/latest.json`

---

## 1. Стек и важные решения пользователя
- **Основной стек:** Electron (`33.4.11`), React (`18.3.1`), TypeScript (`5.7.2`), Vite (`6.4.6`), WebRTC (P2P), Firebase (`11.1.0`, проект `bunker-10`, `firebase-config.js`).
- **C++ версия (`cpp-voice/`) полностью удалена** по решению пользователя; все дальнейшие доработки ведутся только на **Electron + React + TypeScript**.
- **Android / APK удалён** из проекта раньше по просьбе пользователя.
- **Все старые `.exe` в `release/` сохраняются** (не удалять без явной просьбы). Не завершать запущенный процесс `Bunker Voice` без необходимости.
- **Стиль главной голосовой сцены:** мягкое рассеянное пульсирующее свечение (`SiriWaveCanvas.tsx`), без жёсткого синего шара и волнистых колец, **без надписи «Игровая» и без карточки приветствия по центру** (только чистое свечение).
- **Всегда обновлять версию синхронно в 3 местах:** `package.json`, `src/preload/preload.ts`, `src/renderer/src/services/platform.ts`.

---

## 2. Актуальные сборки в `release/`
- **Последний установщик NSIS (выбор папки + ярлык на рабочий стол и «Пуск»):** `release/Bunker Voice 0.11.3 Setup.exe` (`81 978 367` байт)
- **Последняя портативная версия:** `release/Bunker Voice 0.11.3 Portable.exe` (`81 751 469` байт)
- Предыдущие сохранённые сборки: `0.2.0`–`0.8.0` (`Bunker P2P`), `0.9.0`–`0.9.4`, `0.10.0`–`0.10.1`, `0.11.0`–`0.11.2` (`Bunker Voice`).

---

## 3. Что уже реализовано (до `0.11.3` включительно)

### Голос, звук и сеть (`0.9.x` – `0.11.3`)
- **3 режима работы** (можно менять в `Настройки → Звонки` и прямо в звонке):
  1. **Обычный** — баланс, экран до 30 FPS, **без шумоподавления** (нулевая задержка).
  2. **Приоритетный разговор** — **шумоподавление вкл.**, максимум звука (`128 кбит/с`) и экран **1440p / 60 FPS**.
  3. **Игровой разговор** — **без шумоподавления**, демонстрация экрана отключена, минимум ОЗУ (`trimMemory()`), анимации и glow выключены.
- **Низкая задержка голоса (`src/renderer/src/services/opusSdp.ts`):** `minptime=10`, `ptime=10`, `stereo=0`, `useinbandfec=1`, `usedtx=0`.
- **Демонстрация экрана 60 FPS (`webrtc.ts`, `mediaSettings.ts`):** `contentHint = 'motion'`, `degradationPreference = 'maintain-framerate'`, `priority = 'high'`, `networkPriority = 'high'`.
- **Исправлена ошибка `Requested device not found` (`src/renderer/src/App.tsx`):** автоматический откат на системный микрофон/камеру по умолчанию, если сохранённый `deviceId` отключён, и понятные русские сообщения.
- **До 10 участников в комнате + роли и модерация (`webrtc.ts`, `Sidebar.tsx`, `styles.css`):**
  - `MAX_ROOM_PEERS = 10`
  - Роли: **Владелец (`owner`, 👑)** — создатель комнаты, **Админ (`admin`, ★)**, **Участник (`member`)**.
  - Кнопки при наведении на участника: принудительный мут, выдача/снятие админки (только владелец), кик из комнаты (админ не может трогать владельца).
  - Синхронизация `adminUids`, `kickedUids`, `forceMutedUids` через документ комнаты в Firestore.

### Чаты, друзья, группы и поиск (`0.10.0` – `0.11.1`)
- **Раздел «Друзья и группы» (`src/renderer/src/SocialPanel.tsx`, `src/renderer/src/services/socialStore.ts`):**
  - Живой поиск людей по нику через Firestore `users` (автопубликация своего ника при входе/изменении).
  - Добавление в друзья, личные чаты (ЛС), создание групп с выбором участников.
  - История в Firestore + локальный кэш `localStorage`.
  - Зелёная кнопка **«Позвонить»** в ЛС, группах, шапке `#общий-чат` и настройках **«Звонки»**.
- **Ответ и пересылка сообщений** в `#общий-чат` (`ChatPanel.tsx`) и в ЛС/группах (`SocialPanel.tsx`).
- **Передача медиа/файлов через P2P DataChannel:** картинки (`Ctrl+V`/drag-and-drop), видео, файлы, голосовые, пикер Эмодзи/Стикеры/GIF, Soundboard.
- **Вкладка `Настройки → Звонки` (`SettingsModal.tsx`):** ручной ввод ID комнаты, пароля, «Новый ID», выбор режима и кнопка вызова.
- **Плавные iOS-переходы и дозированный Liquid Glow** (`styles.css`, отключаются в игровом режиме), 5 тем (включая светлую).

### Установщик, GitHub и автообновления по воздуху (`0.11.2` – `0.11.3`)
- **NSIS-установщик (`package.json`):** `oneClick: false`, `allowToChangeInstallationDirectory: true`, ярлык на рабочий стол и в меню «Пуск».
- **OTA-обновление (`src/main/updater.ts`):** проверяет `latest.json` на GitHub Releases через 5 сек после запуска и каждые 30 мин; при новой версии показывает окно **«Обновить приложение? [Да] / [Нет]»**, скачивает `Setup.exe`, запускает установку и закрывает старую версию.
- **Автопубликация (`publish-release.ps1`):** GitHub CLI (`gh`) авторизован под `washy20011-design`.
  - Команда публикации новой версии:
    ```powershell
    $env:Path = "C:\Program Files\GitHub CLI;" + $env:Path
    powershell -ExecutionPolicy Bypass -File "c:\Users\washy\Desktop\Bunker\publish-release.ps1" -Notes "Описание изменений"
    ```

---

## 4. Состояние Git (важно для нового чата!)
- Последний коммит на `origin/main`: `b9108c8` (`Bunker Voice 0.11.2`).
- **Локально НЕ закоммичены** правки версии `0.11.3` (хотя релиз `v0.11.3` на GitHub Releases уже опубликован):
  - `package.json`
  - `publish-release.ps1`
  - `src/preload/preload.ts`
  - `src/renderer/src/App.tsx`
  - `src/renderer/src/Sidebar.tsx`
  - `src/renderer/src/services/platform.ts`
  - `src/renderer/src/services/webrtc.ts`
  - `src/renderer/src/styles.css`
  - `PROGRESS_0.10.0.md`

---

## 5. Что осталось / следующие шаги
- [ ] Закоммитить и запушить изменения `0.11.3` (`git add -A && git commit -m "Bunker Voice 0.11.3: 10 peers, roles, device fallback" && git push`).
- [ ] Провести живой тест на 2+ ПК:
  - Автообновление `0.11.2 → 0.11.3` через окно «Да / Нет».
  - Поиск людей по нику в Firestore (`bunker-10`), друзья, группы, ЛС (проверить `firestore.rules` при необходимости).
  - Роли (Owner / Admin / Member), принудительный мут и кик.
  - Реальный FPS демонстрации экрана в режиме «Приоритетный разговор».
- [ ] (Опционально) Добавить в настройки кнопку **«Проверить обновления»** (IPC `bunker:check-updates` уже зарегистрирован в `src/main/main.ts`, осталось пробросить в `preload.ts` и `SettingsModal.tsx`).
