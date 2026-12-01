# RIPSOUND (CloudRip)

[English](#english) | [Русский](#русский)

## English

Web audio transcoding and metadata pipeline built with React 19, TypeScript, Express, and FFmpeg. Resolves public SoundCloud tracks, playlists (`/sets/`), and liked collections (`/likes`), transcodes HLS streams to 320 kbps MP3 via `ffmpeg`, embeds ID3v2 metadata and cover art, manages a sequential processing queue, and matches alternative streams across YouTube and SoundCloud when a source exposes only a preview stream.

### Interactive Demo and Screenshots

- **Live Demo (GitHub Pages):** [Open RIPSOUND Live Demo](https://iamwhitecandy.github.io/ripsound-web/) *(client-side simulation of stream resolution, sequential MP3 320 kbps processing queue, alternative stream matching, ZIP packaging, and a Web Audio preview player; supports `?lang=en|ru`)*.

#### Playlist Resolution and Web Audio Player
![RIPSOUND Playlist Resolution](docs/screenshots/01-playlist-en.png)

#### Sequential MP3 320 kbps Processing Queue and Stream Fallback
![RIPSOUND Processing Queue](docs/screenshots/02-queue-en.png)

### Tech Stack

- **Frontend:** React 19, TypeScript, Tailwind CSS v4, Motion (`motion/react`), Lucide Icons
- **Backend:** Express, TypeScript (`tsx` in development, `esbuild` bundle in production), Vite dev middleware
- **Audio & Metadata Pipeline:** `ffmpeg` (HLS to MP3 320 kbps transcoding), `node-id3`, `soundcloud-scraper`, SoundCloud API v2, `yt-search`, `@distube/ytdl-core`

### Project Structure

```text
.
├── server.ts            # Express API (metadata resolution, HLS->MP3 FFmpeg pipeline, ID3v2 tagging, fallback matching)
├── index.html           # SPA entry point
├── src/
│   ├── main.tsx         # React application bootstrap
│   ├── App.tsx          # UI: URL/catalog lookup, track/playlist/likes views, sequential queue, history, variants modal
│   └── index.css        # Tailwind CSS v4 styles and theme tokens
├── docs/
│   ├── index.html       # Standalone bilingual interactive demo (GitHub Pages)
│   └── screenshots/     # UI screenshots (English & Russian)
├── vite.config.ts
├── tsconfig.json
├── package.json
└── .env.example
```

### Requirements

- Node.js 20+ (or Bun)
- `ffmpeg` installed and available in `PATH` (used to transcode HLS audio streams into 320 kbps MP3)

### Setup and Run

1. Install dependencies:

```bash
npm install
```

2. Optionally create `.env` from `.env.example`:

```bash
cp .env.example .env
```

Environment variables:
- `PORT` — Express HTTP server port (default: `3000`).
- `NODE_ENV` — `development` (Vite dev middleware) or `production` (serves compiled assets from `dist/`).
- `SOUNDCLOUD_CLIENT_ID` — optional fallback `client_id` if automatic discovery from `soundcloud.com` assets is temporarily unavailable.

3. Start in development mode:

```bash
npm run dev
```

The application will be available at `http://localhost:3000`.

4. Production build and start:

```bash
npm run build
NODE_ENV=production npm start
```

### API Endpoints

- `GET /api/soundcloud/info?url=...` — detects resource type (`track`, `playlist`, `likes`), hydrates incomplete playlist entries, and paginates public liked collections.
- `GET /api/soundcloud/download?url=...` — streams progressive audio or transcodes HLS playlists to 320 kbps MP3 via `ffmpeg`, embeds ID3v2 tags and artwork, and falls back to matching a YouTube audio stream when the source only provides a preview snippet.
- `GET /api/alternatives/search?q=...&limit=12` — queries matching stream variants across YouTube and SoundCloud.
- `GET /api/youtube/download?url=...&title=...&artist=...` — transcodes a selected alternative audio stream and writes ID3v2 metadata.

---

## Русский

Веб-пайплайн транскодирования аудио и работы с метаданными на базе React 19, TypeScript, Express и FFmpeg. Поддерживает разбор публичных ссылок SoundCloud (отдельные треки, плейлисты `/sets/` и коллекции лайков `/likes`), конвертацию HLS-потоков в MP3 320 kbps через `ffmpeg`, автоматическое встраивание ID3v2-тегов и обложек, управление последовательной очередью обработки и подбор альтернативных потоков на YouTube и SoundCloud.

### Интерактивное демо и скриншоты

- **Интерактивное демо (GitHub Pages):** [Открыть демо RIPSOUND](https://iamwhitecandy.github.io/ripsound-web/?lang=ru) *(автономная браузерная симуляция разбора плейлистов, очереди транскодирования, подбора альтернативных потоков, сборки ZIP-архивов и Web Audio плеера)*.

#### Разбор плейлиста и веб-плеер
![Плейлист RIPSOUND](docs/screenshots/01-playlist.png)

#### Очередь обработки MP3 320 kbps и YouTube-fallback
![Очередь обработки RIPSOUND](docs/screenshots/02-queue.png)

### Стек

- **Frontend:** React 19, TypeScript, Tailwind CSS v4, Motion (`motion/react`), Lucide Icons
- **Backend:** Express, TypeScript (`tsx` в dev, `esbuild` в prod), Vite middleware
- **Аудио и метаданные:** `ffmpeg` (HLS -> MP3 320 kbps), `node-id3`, `soundcloud-scraper`, SoundCloud API v2, `yt-search`, `@distube/ytdl-core`

### Структура проекта

```text
.
├── server.ts            # Express API (resolve, очередь обработки, HLS->MP3 через FFmpeg, ID3v2, поиск альтернатив)
├── index.html           # Точка входа SPA
├── src/
│   ├── main.tsx         # Монтирование React-приложения
│   ├── App.tsx          # Интерфейс: поиск, карточка трека/плейлиста/лайков, очередь, история, выбор альтернатив
│   └── index.css        # Стили и тема Tailwind CSS v4
├── docs/
│   ├── index.html       # Автономное двуязычное интерактивное демо (GitHub Pages)
│   └── screenshots/     # Скриншоты интерфейса (EN и RU)
├── vite.config.ts
├── tsconfig.json
├── package.json
└── .env.example
```

### Требования

- Node.js 20+ (или Bun)
- Установленный `ffmpeg`, доступный в `PATH` (используется для транскодирования HLS-потоков SoundCloud в MP3)

### Настройка и запуск

1. Установите зависимости:

```bash
npm install
```

2. При необходимости создайте `.env` на основе `.env.example`:

```bash
cp .env.example .env
```

Переменные окружения:
- `PORT` — порт сервера (по умолчанию `3000`).
- `NODE_ENV` — `development` (Vite dev middleware) или `production` (раздача собранной папки `dist/`).
- `SOUNDCLOUD_CLIENT_ID` — опциональный резервный `client_id`, если автоматическое извлечение с `soundcloud.com` временно недоступно.

3. Запуск в режиме разработки:

```bash
npm run dev
```

После запуска интерфейс будет доступен по адресу `http://localhost:3000`.

4. Продакшен-сборка и запуск:

```bash
npm run build
NODE_ENV=production npm start
```

### Основные API-эндпоинты

- `GET /api/soundcloud/info?url=...` — определение типа ресурса (`track`, `playlist`, `likes`), обогащение неполных треков в плейлистах и пагинация публичных лайков.
- `GET /api/soundcloud/download?url=...` — получение progressive-потока или конвертация HLS в MP3 320 kbps через `ffmpeg` с записью ID3v2-тегов и обложки; при недоступности полного потока или Go+-превью выполняется резервный подбор на YouTube.
- `GET /api/alternatives/search?q=...&limit=12` — поиск альтернативных вариантов потоков на YouTube и SoundCloud.
- `GET /api/youtube/download?url=...&title=...&artist=...` — транскодирование выбранного альтернативного потока с записью ID3v2-тегов.
