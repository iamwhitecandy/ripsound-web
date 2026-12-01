import React, { useState, useEffect } from "react";
import { 
  Music, 
  Download, 
  Search, 
  Sparkles, 
  Trash2, 
  Clock, 
  Play, 
  Heart, 
  ExternalLink, 
  X, 
  Clipboard, 
  AlertCircle,
  HelpCircle,
  ArrowRight,
  ListMusic,
  User,
  CheckCircle2,
  Loader2,
  RefreshCw,
  FolderHeart,
  Eye,
  Settings,
  Flame,
  Check,
  Youtube,
  RotateCcw,
  SlidersHorizontal,
  Volume2
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";

interface Track {
  id: number;
  title: string;
  description: string;
  genre: string;
  duration: number;
  likesCount: number;
  playCount: number;
  publishedAt: string;
  author: {
    name: string;
    username: string;
    avatarURL: string;
  };
  thumbnail: string;
  url: string;
}

interface AlternativeItem {
  source: 'youtube' | 'soundcloud';
  id: string;
  title: string;
  artist: string;
  duration: number;
  durationFormatted: string;
  thumbnail: string;
  url: string;
  views?: number;
}

interface Playlist {
  id: number;
  title: string;
  description: string;
  genre: string;
  trackCount: number;
  thumbnail: string;
  author: {
    name: string;
    permalink: string;
    avatarURL: string;
  };
  tracks: Track[];
}

interface UserLikes {
  id: number;
  username: string;
  name: string;
  avatarURL: string;
  permalink_url: string;
}

interface SearchResult {
  type: "track" | "playlist" | "likes";
  track?: Track;
  playlist?: Playlist;
  user?: UserLikes;
  tracks?: Track[];
}

interface HistoryItem {
  id: string | number;
  type: "track" | "playlist" | "likes";
  title: string;
  authorName: string;
  thumbnail: string;
  url: string;
}

interface QueueItem {
  id: string;
  trackId: number;
  title: string;
  artist: string;
  url: string;
  status: "waiting" | "downloading" | "completed" | "error";
  progress: number;
  bytesDownloaded: number;
  totalBytes: number;
  error?: string;
  source?: string;
  fallbackUsed?: boolean;
}

export default function App() {
  const [url, setUrl] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [searchResult, setSearchResult] = useState<SearchResult | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [copied, setCopied] = useState<boolean>(false);

  const [showAltModal, setShowAltModal] = useState<boolean>(false);
  const [altModalTrack, setAltModalTrack] = useState<{ title: string; artist: string; thumbnail?: string } | null>(null);
  const [altQueryInput, setAltQueryInput] = useState<string>("");
  const [altSourceFilter, setAltSourceFilter] = useState<'all' | 'youtube' | 'soundcloud'>('all');
  const [altResults, setAltResults] = useState<{ youtube: AlternativeItem[]; soundcloud: AlternativeItem[] }>({ youtube: [], soundcloud: [] });
  const [altLoading, setAltLoading] = useState<boolean>(false);
  const [altError, setAltError] = useState<string | null>(null);
  const [downloadingAltId, setDownloadingAltId] = useState<string | null>(null);
  const [altSuccessNotice, setAltSuccessNotice] = useState<string | null>(null);

  const [recentDownloadNotification, setRecentDownloadNotification] = useState<{ title: string; artist: string; thumbnail?: string } | null>(null);

  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [queueActive, setQueueActive] = useState<boolean>(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("sc_downloader_history_v2");
      if (saved) {
        setHistory(JSON.parse(saved));
      } else {
        const legacySaved = localStorage.getItem("sc_downloader_history");
        if (legacySaved) {
          const legacy = JSON.parse(legacySaved);
          const migrated: HistoryItem[] = legacy.map((item: any) => ({
            id: item.id,
            type: "track",
            title: item.title,
            authorName: item.author?.name || "Unknown Artist",
            thumbnail: item.thumbnail,
            url: item.url
          }));
          setHistory(migrated);
          localStorage.setItem("sc_downloader_history_v2", JSON.stringify(migrated));
        }
      }
    } catch (e) {
      console.error("Failed to load history from localStorage", e);
    }
  }, []);

  useEffect(() => {
    if (!queueActive) return;

    const activeDownload = queue.find(item => item.status === "downloading");
    if (activeDownload) return;

    const nextItem = queue.find(item => item.status === "waiting");
    if (!nextItem) {
      setQueueActive(false);
      return;
    }

    const startDownload = async () => {
      setQueue(prev => prev.map(item => item.id === nextItem.id ? { ...item, status: "downloading", progress: 0 } : item));

      try {
        const downloadUrl = `/api/soundcloud/download?url=${encodeURIComponent(nextItem.url)}`;
        const response = await fetch(downloadUrl);
        if (!response.ok) {
          throw new Error(`Ошибка скачивания: статус сервера ${response.status}`);
        }

        const reader = response.body?.getReader();
        const contentLengthHeader = response.headers.get("Content-Length");
        const contentType = response.headers.get("Content-Type") || "audio/mpeg";
        const contentLength = contentLengthHeader ? parseInt(contentLengthHeader, 10) : 0;

        if (!reader) throw new Error("Не удалось прочитать входящий поток.");

        let receivedLength = 0;
        const chunks: Uint8Array[] = [];

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
          receivedLength += value.length;

          let progress = 0;
          if (contentLength > 0) {
            progress = Math.round((receivedLength / contentLength) * 100);
          }

          setQueue(prev => prev.map(item => item.id === nextItem.id ? { 
            ...item, 
            progress, 
            bytesDownloaded: receivedLength,
            totalBytes: contentLength 
          } : item));
        }

        const audioSource = response.headers.get("X-Audio-Source") || "soundcloud";
        const fallbackUsed = response.headers.get("X-Fallback-Used") === "true";

        const blob = new Blob(chunks, { type: "audio/mpeg" });
        const ext = "mp3";
        const blobUrl = URL.createObjectURL(blob);

        const a = document.createElement("a");
        a.href = blobUrl;
        const escapedTitle = nextItem.title.replace(/[\/\\?%*:|"<>\s]+/g, "_");
        a.download = `${escapedTitle}.${ext}`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(blobUrl);

        setQueue(prev => prev.map(item => item.id === nextItem.id ? { 
          ...item, 
          status: "completed", 
          progress: 100,
          source: audioSource,
          fallbackUsed: fallbackUsed 
        } : item));
      } catch (err: any) {
        console.error(`Queue error fetching "${nextItem.title}":`, err);
        setQueue(prev => prev.map(item => item.id === nextItem.id ? { 
          ...item, 
          status: "error", 
          error: err.message || "Ошибка соединения" 
        } : item));
      }
    };

    startDownload();
  }, [queue, queueActive]);

  const saveToHistory = (item: HistoryItem) => {
    setHistory((prev) => {
      const filtered = prev.filter((v) => v.url !== item.url);
      const updated = [item, ...filtered].slice(0, 10);
      localStorage.setItem("sc_downloader_history_v2", JSON.stringify(updated));
      return updated;
    });
  };

  const clearHistoryItem = (id: string | number, e: React.MouseEvent) => {
    e.stopPropagation();
    setHistory((prev) => {
      const updated = prev.filter((item) => item.id !== id);
      localStorage.setItem("sc_downloader_history_v2", JSON.stringify(updated));
      return updated;
    });
  };

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        setUrl(text.trim());
        setError(null);
      }
    } catch (e) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleSearch = async (e?: React.FormEvent, forcedUrl?: string) => {
    if (e) e.preventDefault();
    setError(null);
    setSearchResult(null);

    const trimmedUrl = (forcedUrl || url).trim();
    if (!trimmedUrl) {
      setError("Пожалуйста, введите ссылку на SoundCloud.");
      return;
    }

    if (!trimmedUrl.toLowerCase().includes("soundcloud.com/")) {
      setError("Некорректная ссылка. Ссылка должна содержать 'soundcloud.com/'.");
      return;
    }

    setLoading(true);

    try {
      const response = await fetch(`/api/soundcloud/info?url=${encodeURIComponent(trimmedUrl)}`);
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Не удалось загрузить информацию о ресурсе.");
      }

      setSearchResult(data);

      let historyItem: HistoryItem | null = null;
      if (data.type === "track" && data.track) {
        historyItem = {
          id: data.track.id,
          type: "track",
          title: data.track.title,
          authorName: data.track.author.name,
          thumbnail: data.track.thumbnail,
          url: trimmedUrl
        };
      } else if (data.type === "playlist" && data.playlist) {
        historyItem = {
          id: data.playlist.id,
          type: "playlist",
          title: data.playlist.title,
          authorName: `Плейлист • ${data.playlist.author.name}`,
          thumbnail: data.playlist.thumbnail,
          url: trimmedUrl
        };
      } else if (data.type === "likes" && data.user) {
        historyItem = {
          id: data.user.id,
          type: "likes",
          title: `Лайки пользователя ${data.user.name}`,
          authorName: "Коллекция любимых треков",
          thumbnail: data.user.avatarURL,
          url: trimmedUrl
        };
      }

      if (historyItem) {
        saveToHistory(historyItem);
      }
    } catch (err: any) {
      setError(err?.message || "Что-то пошло не так при разборе ссылки. Пожалуйста, попробуйте еще раз.");
    } finally {
      setLoading(false);
    }
  };

  const enqueueTrack = (track: Track) => {
    setQueue(prev => {
      const exists = prev.find(item => item.trackId === track.id);
      if (exists && exists.status === "downloading") {
        return prev;
      }
      const filtered = prev.filter(item => item.trackId !== track.id);
      const newItem: QueueItem = {
        id: `${track.id}-${Date.now()}`,
        trackId: track.id,
        title: track.title,
        artist: track.author.name,
        url: track.url,
        status: "waiting",
        progress: 0,
        bytesDownloaded: 0,
        totalBytes: 0
      };
      return [...filtered, newItem];
    });
    setQueueActive(true);
    setRecentDownloadNotification({
      title: track.title,
      artist: track.author.name || "SoundCloud",
      thumbnail: track.thumbnail
    });
    setTimeout(() => {
      setRecentDownloadNotification(prev => prev?.title === track.title ? null : prev);
    }, 10000);
  };

  const enqueueTracksBatch = (tracks: Track[]) => {
    setQueue(prev => {
      const updated = [...prev];
      tracks.forEach(track => {
        const exists = updated.find(item => item.trackId === track.id);
        if (!exists || (exists.status !== "completed" && exists.status !== "downloading")) {
          const idx = updated.findIndex(item => item.trackId === track.id);
          if (idx !== -1) {
            updated.splice(idx, 1);
          }
          updated.push({
            id: `${track.id}-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
            trackId: track.id,
            title: track.title,
            artist: track.author.name,
            url: track.url,
            status: "waiting",
            progress: 0,
            bytesDownloaded: 0,
            totalBytes: 0
          });
        }
      });
      return updated;
    });
    setQueueActive(true);
  };


  const openAlternativeModal = async (trackTitle: string, artistName: string, cover?: string, customQuery?: string) => {
    const query = customQuery || `${artistName ? artistName + ' - ' : ''}${trackTitle}`.trim();
    setAltModalTrack({ title: trackTitle, artist: artistName, thumbnail: cover });
    setAltQueryInput(query);
    setShowAltModal(true);
    setAltLoading(true);
    setAltError(null);
    setAltSuccessNotice(null);
    setAltResults({ youtube: [], soundcloud: [] });

    try {
      const res = await fetch(`/api/alternatives/search?q=${encodeURIComponent(query)}&limit=12`);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Не удалось найти альтернативные источники.");
      }
      setAltResults({
        youtube: data.youtube || [],
        soundcloud: data.soundcloud || []
      });
    } catch (err: any) {
      setAltError(err.message || "Ошибка при поиске альтернатив.");
    } finally {
      setAltLoading(false);
    }
  };

  const handleAltCustomSearch = async (newQuery: string) => {
    if (!newQuery.trim()) return;
    setAltQueryInput(newQuery);
    setAltLoading(true);
    setAltError(null);
    setAltSuccessNotice(null);

    try {
      const res = await fetch(`/api/alternatives/search?q=${encodeURIComponent(newQuery.trim())}&limit=12`);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Не удалось найти альтернативные источники.");
      }
      setAltResults({
        youtube: data.youtube || [],
        soundcloud: data.soundcloud || []
      });
    } catch (err: any) {
      setAltError(err.message || "Ошибка при поиске альтернатив.");
    } finally {
      setAltLoading(false);
    }
  };

  const downloadAlternative = (item: AlternativeItem) => {
    setDownloadingAltId(item.id);
    let downloadUrl = "";
    if (item.source === "youtube") {
      downloadUrl = `/api/youtube/download?url=${encodeURIComponent(item.url)}&title=${encodeURIComponent(item.title)}&artist=${encodeURIComponent(item.artist)}&cover=${encodeURIComponent(item.thumbnail)}`;
    } else {
      downloadUrl = `/api/soundcloud/download?url=${encodeURIComponent(item.url)}`;
    }
    window.location.href = downloadUrl;
    setAltSuccessNotice(`Начато скачивание MP3: "${item.title}". Проверьте загрузки браузера!`);
    setTimeout(() => {
      setDownloadingAltId(null);
    }, 4000);
  };

  const selectHistoryItem = (savedItem: HistoryItem) => {
    setUrl(savedItem.url);
    handleSearch(undefined, savedItem.url);
  };

  const formatCount = (num: number): string => {
    if (!num) return "0";
    if (num >= 1000000) {
      return (num / 1000000).toFixed(1).replace(/\.0$/, "") + "M";
    }
    if (num >= 1000) {
      return (num / 1000).toFixed(1).replace(/\.0$/, "") + "K";
    }
    return num.toString();
  };

  const formatDuration = (ms: number): string => {
    if (!ms) return "00:00";
    const totalSeconds = Math.floor(ms / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes}:${seconds.toString().padStart(2, "0")}`;
  };

  const completedQueueCount = queue.filter(item => item.status === "completed").length;
  const errorQueueCount = queue.filter(item => item.status === "error").length;
  const isCurrentlyProcessing = queue.some(item => item.status === "downloading");

  const getTrackQueueState = (trackId: number) => {
    const item = queue.find(q => q.trackId === trackId);
    if (!item) return null;
    return item;
  };

  return (
    <div id="app" className="min-h-screen bg-[#050505] text-zinc-100 flex flex-col font-sans relative overflow-hidden">
      
      <div className="absolute top-[-10%] right-[-5%] w-[500px] h-[500px] bg-orange-600/15 rounded-full blur-[120px] pointer-events-none -z-10 animate-pulse duration-10000"></div>
      <div className="absolute bottom-[-10%] left-[-5%] w-[600px] h-[600px] bg-indigo-900/15 rounded-full blur-[150px] pointer-events-none -z-10"></div>

      <nav id="header-nav" className="relative z-10 flex flex-col sm:flex-row items-center justify-between px-6 sm:px-12 py-6 gap-4 border-b border-white/5 bg-black/40 backdrop-blur-lg">
        <div className="flex items-center gap-3 select-none">
          <div className="w-10 h-10 bg-gradient-to-br from-orange-500 to-orange-700 rounded-lg flex items-center justify-center shadow-lg shadow-orange-500/20">
            <svg className="w-6 h-6 text-white" fill="currentColor" viewBox="0 0 24 24"><path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z"/></svg>
          </div>
          <span className="text-xl font-bold tracking-tight font-display uppercase bg-gradient-to-r from-white to-zinc-400 bg-clip-text text-transparent">CloudRip</span>
        </div>
        <div className="flex gap-8 text-xs font-semibold uppercase tracking-wider text-zinc-400">
          <button onClick={() => { setSearchResult(null); setUrl(""); }} className="hover:text-white pb-1 transition-colors">Загрузчик</button>
          {queue.length > 0 && <a href="#queue-section" className="text-orange-400 hover:text-orange-300 transition-colors">Очередь ({queue.length})</a>}
          <a href="#history-section" className="hover:text-white transition-colors">История</a>
          <a href="#instructions" className="hover:text-white transition-colors">Инструкция</a>
        </div>
      </nav>

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 py-12 flex flex-col justify-start relative z-10">
        
        <div className="text-center mb-10 space-y-3">
          <motion.h1 
            initial={{ y: -10, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ delay: 0.1, duration: 0.5 }}
            className="text-4xl sm:text-6xl font-extrabold tracking-tighter bg-clip-text text-transparent bg-gradient-to-b from-white to-zinc-400 font-display"
          >
            Capture the Sound.
          </motion.h1>
          
          <p className="text-zinc-400 text-sm sm:text-lg max-w-xl mx-auto">
            Скачивайте треки, плейлисты и любимые лайки пользователей с SoundCloud пачкой. Мгновенно и без ограничений.
          </p>
        </div>

        <motion.div 
          initial={{ y: 15, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.2, duration: 0.5 }}
          className="w-full mb-10"
        >
          <form onSubmit={handleSearch}>
            <div className="p-1.5 bg-white/5 backdrop-blur-2xl rounded-2xl border border-white/10 flex flex-col md:flex-row items-center gap-2 shadow-2xl transition-all duration-350 focus-within:border-orange-500/40 focus-within:ring-4 focus-within:ring-orange-500/10">
              
              <div className="relative flex-1 w-full flex items-center animate-none">
                <div className="absolute left-4 text-zinc-500">
                  <Search className="w-5 h-5 animate-pulse" />
                </div>
                <input
                  id="soundcloud-url"
                  type="text"
                  placeholder="Вставьте ссылку на трек, плейлист или профиль лайков пользователя..."
                  value={url}
                  onChange={(e) => {
                    setUrl(e.target.value);
                    if (error) setError(null);
                  }}
                  className="w-full bg-transparent pl-12 pr-20 py-4 outline-none text-zinc-100 placeholder:text-zinc-600 font-medium text-sm sm:text-base tracking-wide"
                  disabled={loading}
                />

                <div className="absolute right-3 flex items-center gap-1.5">
                  {url ? (
                    <button
                      id="clear-btn"
                      type="button"
                      onClick={() => setUrl("")}
                      className="p-1.5 hover:bg-white/5 text-zinc-400 hover:text-white rounded-lg transition"
                      title="Очистить"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  ) : (
                    <button
                      id="paste-btn"
                      type="button"
                      onClick={handlePaste}
                      className="inline-flex items-center gap-1 px-2.5 py-1 bg-white/5 hover:bg-white/10 active:scale-95 text-xs font-semibold text-zinc-350 rounded-lg border border-white/5 transition"
                      title="Вставить из буфера"
                    >
                      <Clipboard className="w-3.5 h-3.5 text-orange-500" />
                      <span>{copied ? "Отказ" : "Вставить"}</span>
                    </button>
                  )}
                </div>
              </div>

              <button
                id="search-btn"
                type="submit"
                disabled={loading}
                className="w-full md:w-auto bg-orange-600 hover:bg-orange-500 active:scale-95 text-white font-bold py-4 px-8 rounded-xl shadow-lg shadow-orange-600/25 hover:shadow-orange-600/40 disabled:bg-zinc-800 disabled:text-zinc-500 transition-all duration-200 text-sm uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer shrink-0"
              >
                {loading ? (
                  <span className="w-5 h-5 border-2 border-zinc-500 border-t-white rounded-full animate-spin" />
                ) : (
                  <>
                    <span>Найти</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>

            </div>
          </form>

          <AnimatePresence>
            {error && (
              <motion.div 
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                className="mt-4 bg-red-950/20 border border-red-500/20 rounded-xl p-4 flex gap-3 text-red-200 text-sm leading-relaxed"
              >
                <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-red-400" />
                <div>
                  <span className="font-semibold text-red-300">Ошибка:</span> {error}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>

        <AnimatePresence mode="wait">
          {loading ? (
            <motion.div
              key="loading-skeleton"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="bg-white/5 backdrop-blur-md border border-white/10 rounded-3xl p-8 mb-8 flex flex-col items-center justify-center h-64 space-y-4"
            >
              <div className="relative flex items-center justify-center">
                <div className="w-12 h-12 border-4 border-orange-500/20 border-t-orange-500 rounded-full animate-spin" />
                <Sparkles className="absolute w-4.5 h-4.5 text-orange-400 animate-pulse" />
              </div>
              <div className="text-center">
                <p className="font-semibold text-zinc-200">Сканирование и сборка треков SoundCloud...</p>
                <p className="text-xs text-zinc-500 mt-1">Обычно получение списка треков и метаданных занимает пару секунд</p>
              </div>
            </motion.div>
          ) : searchResult ? (
            <motion.div
              key="results-block"
              initial={{ scale: 0.98, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.98, opacity: 0 }}
              transition={{ type: "spring", stiffness: 350, damping: 30 }}
            >
              {searchResult.type === "track" && searchResult.track && (
                <div className="w-full grid grid-cols-1 lg:grid-cols-3 gap-6 mb-10">
                  <div className="lg:col-span-2 bg-white/5 backdrop-blur-md rounded-3xl border border-white/10 p-6 flex flex-col sm:flex-row gap-6 relative group overflow-hidden">
                    <div className="absolute top-0 right-0 w-32 h-32 bg-orange-500/10 rounded-full blur-2xl group-hover:bg-orange-500/15 transition-all duration-300 pointer-events-none" />

                    <a
                      href={searchResult.track.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Перейти к оригиналу трека на SoundCloud"
                      className="w-32 h-32 shrink-0 bg-zinc-800 rounded-2xl overflow-hidden relative group/artwork flex items-center justify-center mx-auto sm:mx-0 shadow-xl border border-white/5 cursor-pointer block"
                    >
                      <img
                        src={searchResult.track.thumbnail.replace("-large.", "-t500x500.") || "/placeholder-music.png"}
                        alt={searchResult.track.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover transition-transform duration-500 group-hover/artwork:scale-105"
                        onError={(e) => {
                          (e.target as HTMLImageElement).src = "/placeholder-music.png";
                        }}
                      />
                      <div className="absolute inset-0 bg-black/45 opacity-0 group-hover/artwork:opacity-100 transition-opacity flex flex-col items-center justify-center gap-1 text-[11px] text-white font-bold backdrop-blur-[1px]">
                        <ExternalLink className="w-4 h-4 text-orange-400" />
                        <span>SoundCloud</span>
                      </div>
                      <div className="absolute bottom-2 left-2 right-2 h-1 bg-black/60 rounded-full overflow-hidden">
                        <div className="h-full w-4/5 bg-orange-500 shadow-[0_0_8px_#f97316]"></div>
                      </div>
                    </a>

                    <div className="flex-1 flex flex-col justify-between text-center sm:text-left">
                      <div>
                        <div className="flex justify-between items-center mb-1">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-orange-500">Успешно обнаружен</span>
                          <span className="text-[10px] text-zinc-500 font-mono">Анализ завершен</span>
                        </div>

                        <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-white mb-1 line-clamp-2">
                          <a
                            href={searchResult.track.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="hover:text-orange-400 transition inline-flex items-center gap-1.5 group/title"
                            title="Перейти к оригиналу трека на SoundCloud"
                          >
                            <span>{searchResult.track.title}</span>
                            <ExternalLink className="w-4 h-4 text-zinc-500 group-hover/title:text-orange-400 opacity-60 group-hover/title:opacity-100 transition shrink-0" />
                          </a>
                        </h2>
                        
                        <p className="text-sm text-zinc-400 mb-4 font-medium select-all">
                          {searchResult.track.author.name} • {searchResult.track.genre || "SoundCloud"}
                        </p>
                      </div>

                      <div className="flex flex-wrap justify-center sm:justify-start gap-2 mb-4">
                        <div className="px-3 py-1 bg-zinc-900/60 rounded-full text-[10px] font-bold uppercase border border-white/5 text-zinc-300">
                          {formatDuration(searchResult.track.duration)}
                        </div>
                        <div className="px-3 py-1 bg-zinc-900/60 rounded-full text-[10px] font-bold uppercase border border-white/5 text-zinc-300">
                          👁 {formatCount(searchResult.track.playCount)}
                        </div>
                        <div className="px-3 py-1 bg-orange-950/20 rounded-full text-[10px] font-bold uppercase border border-orange-500/10 text-orange-400">
                          ❤ {formatCount(searchResult.track.likesCount)}
                        </div>
                      </div>

                      {(() => {
                        const singleTrackQState = searchResult.track ? getTrackQueueState(searchResult.track.id) : null;
                        return (
                          <div className="flex flex-wrap gap-2">
                            <button
                              onClick={() => enqueueTrack(searchResult.track!)}
                              disabled={singleTrackQState?.status === "downloading"}
                              className={`flex-1 min-w-[160px] py-3.5 px-4 font-bold rounded-xl shadow-lg transition-all text-xs sm:text-sm uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer ${
                                singleTrackQState?.status === "downloading"
                                  ? "bg-orange-700/80 text-white cursor-wait"
                                  : singleTrackQState?.status === "completed"
                                  ? "bg-emerald-600 hover:bg-emerald-500 text-white shadow-emerald-600/30 active:scale-95"
                                  : "bg-orange-600 hover:bg-orange-500 active:scale-95 text-white shadow-orange-600/30"
                              }`}
                              title="Скачать трек в MP3 (через очередь загрузки)"
                            >
                              {singleTrackQState?.status === "downloading" ? (
                                <>
                                  <Loader2 className="w-4 h-4 animate-spin text-white" />
                                  <span>Загрузка... {singleTrackQState.progress}%</span>
                                </>
                              ) : singleTrackQState?.status === "waiting" ? (
                                <>
                                  <Loader2 className="w-4 h-4 animate-spin text-white" />
                                  <span>В очереди...</span>
                                </>
                              ) : singleTrackQState?.status === "completed" ? (
                                <>
                                  <Check className="w-4 h-4 text-emerald-200" />
                                  <span>Скачано (нажмите для повтора)</span>
                                </>
                              ) : (
                                <>
                                  <Download className="w-4 h-4" />
                                  <span>Скачать MP3</span>
                                </>
                              )}
                            </button>

                            <button
                              onClick={() => openAlternativeModal(searchResult.track!.title, searchResult.track!.author.name, searchResult.track!.thumbnail)}
                              className="py-3 px-3.5 bg-red-600/15 hover:bg-red-600/25 border border-red-500/30 text-red-300 font-bold rounded-xl transition-all text-xs sm:text-sm uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer"
                              title="Искать альтернативные источники на YouTube"
                            >
                              <Youtube className="w-4 h-4 text-red-500" />
                              <span className="hidden sm:inline">YouTube</span>
                            </button>
                            
                            <a
                              href={searchResult.track.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-3.5 py-3 bg-zinc-900/80 hover:bg-zinc-800 border border-white/5 hover:border-orange-500/30 text-zinc-350 hover:text-orange-400 rounded-xl transition duration-150 flex items-center justify-center gap-1.5"
                              title="Открыть оригинал на SoundCloud"
                            >
                              <ExternalLink className="w-4 h-4" />
                              <span className="hidden sm:inline text-xs font-semibold">SoundCloud</span>
                            </a>
                          </div>
                        );
                      })()}

                      <div className="mt-3.5 pt-3 border-t border-white/5 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 bg-amber-500/5 hover:bg-amber-500/10 p-3 rounded-2xl border border-amber-500/20 transition">
                        <div className="flex items-center gap-2 text-xs text-amber-200/90 font-medium">
                          <RotateCcw className="w-4 h-4 text-amber-400 shrink-0" />
                          <span>Скачалась не та версия трека или ремикс?</span>
                        </div>
                        <button
                          onClick={() => openAlternativeModal(searchResult.track!.title, searchResult.track!.author.name, searchResult.track!.thumbnail)}
                          className="px-3.5 py-1.5 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 hover:text-white text-xs font-bold rounded-xl transition flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                          title="Открыть предложку треков и выбрать точную версию"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                          <span>Скачалось не то? Выбрать из предложки</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="bg-white/5 backdrop-blur-md rounded-3xl border border-white/10 p-6 flex flex-col justify-between">
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-widest text-zinc-400 mb-4 flex items-center justify-between">
                        <span className="flex items-center gap-1.5">
                          <Settings className="w-3.5 h-3.5 text-orange-500" />
                          <span>Аудио-движок</span>
                        </span>
                        <span className="text-[9px] font-mono bg-green-500/10 border border-green-500/30 text-green-400 px-2 py-0.5 rounded-full uppercase">320 kbps</span>
                      </h3>

                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between text-xs p-3 rounded-xl bg-orange-500/10 border border-orange-500/20">
                          <div>
                            <span className="text-zinc-100 font-semibold block">FFmpeg HLS → MP3</span>
                            <span className="text-[10px] text-zinc-400">Авто-транскодирование без .m4a</span>
                          </div>
                          <span className="text-orange-400 text-xs font-bold">HQ</span>
                        </div>

                        <div className="flex items-center justify-between text-xs p-3 rounded-xl bg-red-500/10 border border-red-500/20">
                          <div>
                            <span className="text-zinc-100 font-semibold block">YouTube Fallback</span>
                            <span className="text-[10px] text-zinc-400">Авто-поиск при сбое или превью</span>
                          </div>
                          <span className="text-red-400 text-xs font-bold">Auto</span>
                        </div>
                      </div>
                    </div>
                    
                    <div className="mt-4 pt-3 border-t border-white/5">
                      <button
                        onClick={() => openAlternativeModal(searchResult.track!.title, searchResult.track!.author.name, searchResult.track!.thumbnail)}
                        className="w-full py-2.5 px-3 bg-zinc-900/80 hover:bg-zinc-800 border border-white/10 rounded-xl text-xs font-semibold text-zinc-300 hover:text-white flex items-center justify-center gap-2 transition"
                      >
                        <Youtube className="w-3.5 h-3.5 text-red-500" />
                        <span>Открыть альтернативы на YouTube</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {searchResult.type === "playlist" && searchResult.playlist && (
                <div className="w-full grid grid-cols-1 lg:grid-cols-3 gap-6 mb-10">
                  
                  <div className="lg:col-span-1 bg-white/5 backdrop-blur-md border border-white/10 rounded-3xl p-6 flex flex-col justify-between h-fit relative group overflow-hidden">
                    <div className="absolute top-0 right-0 w-32 h-32 bg-orange-500/10 rounded-full blur-3xl pointer-events-none -z-10" />
                    
                    <div className="space-y-4">
                      <div className="w-full aspect-square bg-zinc-800 rounded-2xl overflow-hidden shadow-2xl relative border border-white/5">
                        <img 
                          src={searchResult.playlist.thumbnail?.replace("-large.", "-t500x500.") || "/placeholder-music.png"} 
                          alt={searchResult.playlist.title} 
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                          onError={(e) => {
                            (e.target as HTMLImageElement).src = "/placeholder-music.png";
                          }}
                        />
                        <div className="absolute top-3 right-3 bg-black/80 backdrop-blur-md border border-white/10 px-2.5 py-1 rounded-full text-[10px] font-mono tracking-wider font-bold text-orange-400 select-none uppercase">
                          Плейлист
                        </div>
                      </div>
                      
                      <div>
                        <span className="text-[10px] text-orange-500 font-bold uppercase tracking-widest">{searchResult.playlist.genre || "Раздел"}</span>
                        <h2 className="text-2xl font-bold tracking-tight text-white mt-1 leading-tight select-all">
                          {searchResult.playlist.title}
                        </h2>
                        <p className="text-sm text-zinc-400 font-medium mt-1">
                          Автор: <span className="text-zinc-200 select-all">{searchResult.playlist.author.name}</span>
                        </p>
                        <p className="text-xs text-zinc-500 mt-2 line-clamp-3">
                          {searchResult.playlist.description || "Описание отсутствует"}
                        </p>
                      </div>

                      <div className="flex gap-4 items-center bg-zinc-950/40 p-3 rounded-xl border border-white/5">
                        <div className="text-center flex-1">
                          <span className="block text-lg font-bold text-white tracking-tight">{searchResult.playlist.trackCount}</span>
                          <span className="text-[10px] uppercase font-bold text-zinc-550 tracking-wider">Массив треков</span>
                        </div>
                        <div className="w-px h-8 bg-white/5" />
                        <div className="text-center flex-1">
                          <span className="block text-lg font-bold text-orange-400">HQ</span>
                          <span className="text-[10px] uppercase font-bold text-zinc-550 tracking-wider">Качество</span>
                        </div>
                      </div>
                    </div>

                    <div className="mt-6 space-y-2">
                      <button
                        onClick={() => enqueueTracksBatch(searchResult.playlist!.tracks)}
                        className="w-full py-4 px-4 bg-gradient-to-r from-orange-600 to-orange-500 hover:from-orange-500 hover:to-orange-400 text-white font-extrabold rounded-xl shadow-lg shadow-orange-600/20 active:scale-[0.98] transition-all text-xs tracking-widest uppercase flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Download className="w-4 h-4 animate-bounce" />
                        <span>Скачать всю пачку ({searchResult.playlist.tracks.length})</span>
                      </button>
                    </div>
                  </div>

                  <div className="lg:col-span-2 bg-white/5 backdrop-blur-md border border-white/10 rounded-3xl p-6">
                    <h3 className="text-xs font-bold uppercase tracking-widest text-zinc-400 mb-4 font-display flex items-center gap-1.5 border-b border-white/5 pb-3">
                      <ListMusic className="w-4.5 h-4.5 text-orange-500" />
                      <span>Содержимое плейлиста</span>
                    </h3>

                    <div className="max-h-[500px] overflow-y-auto space-y-2.5 pr-1.5 custom-scrollbar">
                      {searchResult.playlist.tracks.map((it, index) => {
                        const qState = getTrackQueueState(it.id);
                        return (
                          <div 
                            key={`playlist-track-${it.id}-${index}`}
                            className="flex items-center gap-4 bg-zinc-950/30 hover:bg-zinc-950/70 p-3 rounded-2xl border border-white/5 hover:border-white/10 transition-all duration-200 group"
                          >
                            <span className="w-5 text-center text-xs font-bold font-mono text-zinc-500">
                              {index + 1}
                            </span>
                            
                            <a 
                              href={it.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="shrink-0 relative group/thumb block"
                              title="Открыть трек на SoundCloud"
                            >
                              <img 
                                src={it.thumbnail || "/placeholder-music.png"} 
                                alt={it.title} 
                                referrerPolicy="no-referrer"
                                className="w-11 h-11 object-cover rounded-xl border border-white/5 group-hover/thumb:brightness-75 transition"
                                onError={(e) => {
                                  (e.target as HTMLImageElement).src = "/placeholder-music.png";
                                }}
                              />
                              <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover/thumb:opacity-100 transition bg-black/40 rounded-xl">
                                <ExternalLink className="w-3.5 h-3.5 text-orange-400" />
                              </div>
                            </a>

                            <div className="flex-1 min-w-0">
                              <a
                                href={it.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-semibold text-zinc-100 text-sm truncate hover:text-orange-400 transition flex items-center gap-1.5 group/title"
                                title="Открыть трек на SoundCloud"
                              >
                                <span className="truncate">{it.title}</span>
                                <ExternalLink className="w-3 h-3 text-zinc-500 opacity-0 group-hover/title:opacity-100 group-hover/title:text-orange-400 transition shrink-0" />
                              </a>
                              <p className="text-xs text-zinc-400 truncate mt-0.5">
                                {it.author.name} • {formatDuration(it.duration)}
                              </p>
                            </div>

                            <div className="flex items-center gap-2">
                              <a
                                href={it.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="p-2 bg-zinc-900/80 hover:bg-zinc-800 text-zinc-400 hover:text-orange-400 border border-white/5 hover:border-orange-500/30 rounded-xl transition duration-150"
                                title="Открыть оригинал на SoundCloud"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>

                              {qState ? (
                                <div className="flex items-center gap-2 bg-zinc-900 border border-white/5 px-3 py-1.5 rounded-xl">
                                  {qState.status === "waiting" && (
                                    <span className="text-[10px] text-zinc-500 uppercase font-bold tracking-wider animate-pulse">В очереди</span>
                                  )}
                                  {qState.status === "downloading" && (
                                    <div className="flex items-center gap-1.5 text-orange-400">
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                      <span className="text-[10px] font-bold tracking-wider">{qState.progress}%</span>
                                    </div>
                                  )}
                                  {qState.status === "completed" && (
                                    <div className="flex items-center gap-1 text-green-400">
                                      <Check className="w-3.5 h-3.5" />
                                      <span className="text-[10px] uppercase font-bold tracking-wider">Готов</span>
                                    </div>
                                  )}
                                  {qState.status === "error" && (
                                    <span className="text-[10px] text-red-400 uppercase font-bold tracking-wider" title={qState.error}>Сбой</span>
                                  )}
                                </div>
                              ) : (
                                <>
                                  <button
                                    onClick={() => openAlternativeModal(it.title, it.author.name, it.thumbnail)}
                                    className="p-2 bg-red-600/10 hover:bg-red-600/30 text-red-400 hover:text-red-200 rounded-xl transition duration-150"
                                    title="Найти на YouTube"
                                  >
                                    <Youtube className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    onClick={() => enqueueTrack(it)}
                                    className="py-2 px-3 bg-orange-600/20 hover:bg-orange-600 border border-orange-500/30 text-orange-300 hover:text-white rounded-xl transition duration-150 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider cursor-pointer shadow-sm"
                                    title="Скачать трек через очередь"
                                  >
                                    <Download className="w-3.5 h-3.5" />
                                    <span className="hidden sm:inline">Скачать</span>
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {searchResult.type === "likes" && searchResult.user && (
                <div className="w-full grid grid-cols-1 lg:grid-cols-3 gap-6 mb-10">
                  
                  <div className="lg:col-span-1 bg-white/5 backdrop-blur-md border border-white/10 rounded-3xl p-6 flex flex-col justify-between h-fit relative group overflow-hidden">
                    <div className="absolute top-0 right-0 w-32 h-32 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none -z-10" />
                    
                    <div className="space-y-4">
                      <div className="w-full aspect-square bg-zinc-800 rounded-2xl overflow-hidden shadow-2xl relative border border-white/5 flex items-center justify-center">
                        <img 
                          src={searchResult.user.avatarURL?.replace("-large.", "-t500x500.") || "/placeholder-avatar.png"} 
                          alt={searchResult.user.name} 
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                          onError={(e) => {
                            (e.target as HTMLImageElement).src = "/placeholder-avatar.png";
                          }}
                        />
                        <div className="absolute top-3 right-3 bg-indigo-650 backdrop-blur-md border border-indigo-500/30 px-2.5 py-1 rounded-full text-[10px] font-mono tracking-wider font-bold text-indigo-200 select-none uppercase shadow-lg">
                          Любимое
                        </div>
                      </div>
                      
                      <div>
                        <span className="text-[10px] text-indigo-400 font-bold uppercase tracking-widest">Лайки профиля</span>
                        <h2 className="text-2xl font-bold tracking-tight text-white mt-1 leading-tight select-all">
                          {searchResult.user.name}
                        </h2>
                        <p className="text-xs text-zinc-500 mt-1 select-all font-mono">
                          @{searchResult.user.username}
                        </p>
                        <p className="text-xs text-zinc-400 mt-2.5 leading-relaxed">
                          Все публично лайкнутые треки пользователя одним пакетом. Подготовка осуществлена через SoundCloud API v2.
                        </p>
                      </div>

                      <div className="flex gap-4 items-center bg-zinc-950/40 p-3 rounded-xl border border-white/5">
                        <div className="text-center flex-1">
                          <span className="block text-lg font-bold text-white tracking-tight">{searchResult.tracks?.length || 0}</span>
                          <span className="text-[10px] uppercase font-bold text-zinc-550 tracking-wider">Всего треков</span>
                        </div>
                        <div className="w-px h-8 bg-white/5" />
                        <div className="text-center flex-1">
                          <span className="block text-lg font-bold text-indigo-400 font-mono">V2</span>
                          <span className="text-[10px] uppercase font-bold text-zinc-550 tracking-wider">API</span>
                        </div>
                      </div>
                    </div>

                    <div className="mt-6 space-y-2">
                      <button
                        onClick={() => enqueueTracksBatch(searchResult.tracks || [])}
                        disabled={!searchResult.tracks?.length}
                        className="w-full py-4 px-4 bg-gradient-to-r from-indigo-700 to-indigo-500 hover:from-indigo-600 hover:to-indigo-400 text-white font-extrabold rounded-xl shadow-lg shadow-indigo-605/20 active:scale-[0.98] transition-all text-xs tracking-widest uppercase flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                      >
                        <FolderHeart className="w-4 h-4 animate-pulse text-rose-400" />
                        <span>Скачать все лайки ({searchResult.tracks?.length || 0})</span>
                      </button>
                    </div>
                  </div>

                  <div className="lg:col-span-2 bg-white/5 backdrop-blur-md border border-white/10 rounded-3xl p-6">
                    <h3 className="text-xs font-bold uppercase tracking-widest text-zinc-400 mb-4 font-display flex items-center gap-1.5 border-b border-white/5 pb-3">
                      <Heart className="w-4.5 h-4.5 text-rose-500 animate-pulse" />
                      <span>Понравившиеся треки</span>
                    </h3>

                    <div className="max-h-[500px] overflow-y-auto space-y-2.5 pr-1.5 custom-scrollbar">
                      {searchResult.tracks && searchResult.tracks.length > 0 ? (
                        searchResult.tracks.map((it, index) => {
                          const qState = getTrackQueueState(it.id);
                          return (
                            <div 
                              key={`likes-track-${it.id}-${index}`}
                              className="flex items-center gap-4 bg-zinc-950/30 hover:bg-zinc-950/70 p-3 rounded-2xl border border-white/5 hover:border-white/10 transition-all duration-200 group"
                            >
                              <span className="w-5 text-center text-xs font-bold font-mono text-zinc-500">
                                {index + 1}
                              </span>
                              
                              <a 
                                href={it.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="shrink-0 relative group/thumb block"
                                title="Открыть трек на SoundCloud"
                              >
                                <img 
                                  src={it.thumbnail || "/placeholder-music.png"} 
                                  alt={it.title} 
                                  referrerPolicy="no-referrer"
                                  className="w-11 h-11 object-cover rounded-xl border border-white/5 group-hover/thumb:brightness-75 transition"
                                  onError={(e) => {
                                    (e.target as HTMLImageElement).src = "/placeholder-music.png";
                                  }}
                                />
                                <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover/thumb:opacity-100 transition bg-black/40 rounded-xl">
                                  <ExternalLink className="w-3.5 h-3.5 text-orange-400" />
                                </div>
                              </a>

                              <div className="flex-1 min-w-0">
                                <a
                                  href={it.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="font-semibold text-zinc-100 text-sm truncate hover:text-orange-400 transition flex items-center gap-1.5 group/title"
                                  title="Открыть трек на SoundCloud"
                                >
                                  <span className="truncate">{it.title}</span>
                                  <ExternalLink className="w-3 h-3 text-zinc-500 opacity-0 group-hover/title:opacity-100 group-hover/title:text-orange-400 transition shrink-0" />
                                </a>
                                <p className="text-xs text-zinc-400 truncate mt-0.5">
                                  {it.author.name} • {formatDuration(it.duration)}
                                </p>
                              </div>

                              <div className="flex items-center gap-2">
                                <a
                                  href={it.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="p-2 bg-zinc-900/80 hover:bg-zinc-800 text-zinc-400 hover:text-orange-400 border border-white/5 hover:border-orange-500/30 rounded-xl transition duration-150"
                                  title="Открыть оригинал на SoundCloud"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                </a>

                                {qState ? (
                                  <div className="flex items-center gap-2 bg-zinc-900 border border-white/5 px-3 py-1.5 rounded-xl">
                                    {qState.status === "waiting" && (
                                      <span className="text-[10px] text-zinc-500 uppercase font-bold tracking-wider animate-pulse">В очереди</span>
                                    )}
                                    {qState.status === "downloading" && (
                                      <div className="flex items-center gap-1.5 text-orange-400">
                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                        <span className="text-[10px] font-bold tracking-wider">{qState.progress}%</span>
                                      </div>
                                    )}
                                    {qState.status === "completed" && (
                                      <div className="flex items-center gap-1 text-green-400 font-sans">
                                        <Check className="w-3.5 h-3.5" />
                                        <span className="text-[10px] uppercase font-bold tracking-wider">Готов</span>
                                      </div>
                                    )}
                                    {qState.status === "error" && (
                                      <span className="text-[10px] text-red-400 uppercase font-bold tracking-wider" title={qState.error}>Сбой</span>
                                    )}
                                  </div>
                                ) : (
                                  <>
                                    <button
                                      onClick={() => openAlternativeModal(it.title, it.author.name, it.thumbnail)}
                                      className="p-2 bg-red-600/10 hover:bg-red-600/30 text-red-400 hover:text-red-200 rounded-xl transition duration-150"
                                      title="Найти на YouTube"
                                    >
                                      <Youtube className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      onClick={() => enqueueTrack(it)}
                                      className="py-2 px-3 bg-orange-600/20 hover:bg-orange-600 border border-orange-500/30 text-orange-300 hover:text-white rounded-xl transition duration-150 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider cursor-pointer shadow-sm"
                                      title="Скачать трек через очередь"
                                    >
                                      <Download className="w-3.5 h-3.5" />
                                      <span className="hidden sm:inline">Скачать</span>
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                          );
                        })
                      ) : (
                        <div className="text-center py-10 text-zinc-550 flex flex-col items-center justify-center gap-2">
                          <Heart className="w-8 h-8 opacity-40 text-zinc-600" />
                          <p className="text-sm">Лайкнутые треки не обнаружены или скрыты приватностью.</p>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </motion.div>
          ) : null}
        </AnimatePresence>

        <AnimatePresence>
          {queue.length > 0 && (
            <motion.div
              id="queue-section"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 15 }}
              className="bg-white/5 border border-white/10 rounded-3xl p-6 mb-10 relative overflow-hidden"
            >
              <div className="absolute top-0 right-0 w-32 h-32 bg-orange-600/5 rounded-full blur-2xl pointer-events-none" />

              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-white/5 pb-4 mb-4">
                <div>
                  <h3 className="text-sm font-bold uppercase tracking-wider text-zinc-200 flex items-center gap-2">
                    <span className="w-2.5 h-2.5 bg-orange-500 rounded-full animate-ping shrink-0" />
                    <span>Очередь запущенных загрузок ({completedQueueCount}/{queue.length})</span>
                  </h3>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    Скачивание выполняется поочередно для избежания лимитов SoundCloud.
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => setQueueActive(!queueActive)}
                    className={`px-4 py-2 text-xs font-extrabold tracking-wider uppercase rounded-xl transition ${
                      queueActive 
                        ? "bg-zinc-800 hover:bg-zinc-750 text-zinc-300 border border-white/10" 
                        : "bg-orange-600 hover:bg-orange-500 text-white"
                    }`}
                  >
                    {queueActive ? "Пауза" : "Запустить"}
                  </button>

                  <button
                    onClick={() => {
                      setQueue([]);
                      setQueueActive(false);
                    }}
                    className="p-2 hover:bg-red-500/10 text-zinc-500 hover:text-red-400 rounded-xl transition border border-white/5 hover:border-red-500/20"
                    title="Полностью очистить очередь"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="w-full bg-zinc-900/60 rounded-full h-2 mb-6 border border-white/5 overflow-hidden">
                <motion.div 
                  className="bg-orange-500 h-full shadow-[0_0_8px_#f97316]"
                  initial={{ width: 0 }}
                  animate={{ width: `${(completedQueueCount / queue.length) * 100}%` }}
                  transition={{ duration: 0.3 }}
                />
              </div>

              <div className="max-h-[300px] overflow-y-auto space-y-2 pr-1 custom-scrollbar">
                {queue.map((item, index) => (
                  <div 
                    key={`queue-item-${item.id}`}
                    className={`flex items-center justify-between gap-4 p-3 rounded-xl border transition-all duration-200 ${
                      item.status === "downloading" 
                        ? "bg-orange-950/10 border-orange-500/30" 
                        : "bg-zinc-950/20 border-white/5"
                    }`}
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-mono text-zinc-500">#{index+1}</span>
                        {item.url ? (
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-semibold text-zinc-200 text-xs truncate hover:text-orange-400 transition flex items-center gap-1 group/qtitle"
                            title="Открыть трек на SoundCloud"
                          >
                            <span className="truncate">{item.title}</span>
                            <ExternalLink className="w-3 h-3 text-zinc-500 opacity-0 group-hover/qtitle:opacity-100 group-hover/qtitle:text-orange-400 transition shrink-0" />
                          </a>
                        ) : (
                          <p className="font-semibold text-zinc-200 text-xs truncate" title={item.title}>
                            {item.title}
                          </p>
                        )}
                      </div>
                      <p className="text-[10px] text-zinc-500 truncate mt-0.5">
                        {item.artist}
                      </p>
                    </div>

                    <div className="flex items-center gap-4 shrink-0">
                      {item.status === "waiting" && (
                        <div className="flex items-center gap-1.5 text-zinc-500 text-[10px] font-bold uppercase tracking-wider">
                          <Clock className="w-3.5 h-3.5" />
                          <span>В очереди</span>
                        </div>
                      )}
                      
                      {item.status === "downloading" && (
                        <div className="flex items-center gap-3">
                          <span className="text-[10px] text-orange-400 font-bold tracking-widest">{item.progress}%</span>
                          <div className="w-16 bg-zinc-900 h-1.5 rounded-full overflow-hidden border border-white/5">
                            <div className="bg-orange-500 h-full" style={{ width: `${item.progress}%` }} />
                          </div>
                          <Loader2 className="w-3.5 h-3.5 text-orange-400 animate-spin" />
                        </div>
                      )}

                      {item.status === "completed" && (
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => openAlternativeModal(item.title, item.artist)}
                            className="flex items-center gap-1 px-2 py-0.5 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 hover:text-amber-200 text-[9px] font-bold uppercase rounded-lg border border-amber-500/25 transition cursor-pointer"
                            title="Скачался не тот трек? Выбрать другой вариант из предложки"
                          >
                            <RotateCcw className="w-2.5 h-2.5" />
                            <span>Не то?</span>
                          </button>
                          {item.fallbackUsed && (
                            <span className="flex items-center gap-1 text-[9px] font-bold px-2 py-0.5 rounded-full bg-red-500/15 border border-red-500/30 text-red-300 uppercase">
                              <Youtube className="w-3 h-3 text-red-500" />
                              <span>YouTube</span>
                            </span>
                          )}
                          <div className="flex items-center gap-1.5 text-green-400 text-[10px] font-extrabold uppercase tracking-widest">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Готово</span>
                          </div>
                        </div>
                      )}

                      {item.status === "error" && (
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => openAlternativeModal(item.title, item.artist)}
                            className="flex items-center gap-1 px-2 py-1 bg-red-600/20 hover:bg-red-600/30 text-red-300 text-[10px] font-bold uppercase rounded-lg border border-red-500/30 transition cursor-pointer"
                            title="Попробовать скачать через YouTube"
                          >
                            <Youtube className="w-3 h-3 text-red-500" />
                            <span>YouTube</span>
                          </button>
                          <div className="flex items-center gap-1.5 text-red-400 text-[10px] font-extrabold uppercase tracking-widest" title={item.error}>
                            <AlertCircle className="w-3.5 h-3.5" />
                            <span>Сбой</span>
                          </div>
                        </div>
                      )}

                      {item.url && (
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="p-1 hover:bg-white/10 rounded text-zinc-500 hover:text-orange-400 transition"
                          title="Открыть оригинал на SoundCloud"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}

                      <button
                        onClick={() => {
                          setQueue(prev => prev.filter(q => q.id !== item.id));
                        }}
                        className="p-1 hover:bg-white/5 rounded text-zinc-650 hover:text-white transition"
                        title="Убрать"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {history.length > 0 && (
          <motion.div 
            id="history-section"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.3 }}
            className="space-y-4 mt-4"
          >
            <div className="flex justify-between items-center px-1">
              <h3 className="text-xs font-bold uppercase tracking-widest text-zinc-450 font-display flex items-center gap-1.5">
                <span>Ваша история поиска</span>
                <span className="w-5 h-5 rounded-full bg-white/5 border border-white/10 text-[10px] font-bold text-orange-400 flex items-center justify-center font-mono">
                  {history.length}
                </span>
              </h3>
              
              <button
                id="clear-all-history"
                onClick={() => {
                  setHistory([]);
                  localStorage.removeItem("sc_downloader_history_v2");
                }}
                className="text-zinc-550 hover:text-red-450 text-xs transition flex items-center gap-1.5 cursor-pointer font-medium uppercase tracking-wider"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Очистить лог</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {history.map((item, idx) => (
                <motion.div
                  key={`history-${item.id}-${idx}`}
                  initial={{ y: 10, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  transition={{ delay: idx * 0.04 }}
                  onClick={() => selectHistoryItem(item)}
                  className="bg-white/5 hover:bg-white/10 border border-white/5 hover:border-white/10 rounded-2xl p-4 flex gap-4 items-center cursor-pointer transition-all duration-205 group relative overflow-hidden"
                >
                  <img
                    src={item.thumbnail || "/placeholder-music.png"}
                    alt={item.title}
                    referrerPolicy="no-referrer"
                    className="w-12 h-12 rounded-xl border border-white/5 object-cover shrink-0"
                    onError={(e) => {
                      (e.target as HTMLImageElement).src = "/placeholder-music.png";
                    }}
                  />
                  <div className="flex-1 min-w-0 pr-8">
                    <p className="font-semibold text-zinc-100 text-sm truncate group-hover:text-orange-400 transition" title={item.title}>
                      {item.title}
                    </p>
                    <p className="text-[11px] text-zinc-400 truncate mt-0.5 font-medium">
                      {item.authorName}
                    </p>
                  </div>
                  
                  <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-1 opacity-20 group-hover:opacity-100 transition-opacity">
                    {item.url && (
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="p-1.5 hover:bg-white/10 text-zinc-400 hover:text-orange-400 rounded-lg transition"
                        title="Открыть оригинал на SoundCloud"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={(e) => clearHistoryItem(item.id, e)}
                      className="p-1.5 hover:bg-white/10 text-zinc-500 hover:text-red-400 rounded-lg transition"
                      title="Убрать"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </motion.div>
              ))}
            </div>
          </motion.div>
        )}

        <div id="instructions" className="border-t border-white/5 mt-16 pt-10 text-center text-zinc-550 text-xs">
          <div className="flex justify-center items-center gap-1.5 mb-2.5 text-zinc-400 font-bold uppercase tracking-widest text-[11px] font-display">
            <HelpCircle className="w-4 h-4 text-orange-500 animate-pulse" />
            <span>Инструкция по использованию</span>
          </div>
          <p className="max-w-xl mx-auto leading-relaxed text-zinc-400 font-sans">
            Откройте <a href="https://soundcloud.com" target="_blank" rel="noopener noreferrer" className="text-orange-500 hover:text-orange-400 hover:underline font-bold">SoundCloud</a>. 
            Скопируйте ссылку из браузерной строки на любой <span className="text-zinc-200">трек</span>, <span className="text-zinc-200">плейлист (sets)</span> или <span className="text-zinc-200">профиль пользователя (или /likes)</span>, 
            чтобы скачать их поочередной пачкой в одно нажатие!
          </p>
        </div>

        <AnimatePresence>
          {showAltModal && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-4"
              onClick={() => setShowAltModal(false)}
            >
              <motion.div
                initial={{ scale: 0.95, opacity: 0, y: 15 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                exit={{ scale: 0.95, opacity: 0, y: 15 }}
                transition={{ type: "spring", duration: 0.3 }}
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-2xl bg-zinc-900 border border-white/10 rounded-3xl p-5 sm:p-6 shadow-2xl relative overflow-hidden flex flex-col max-h-[90vh]"
              >
                <div className="absolute top-0 right-0 w-56 h-56 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />

                <div className="flex justify-between items-start gap-4 pb-4 border-b border-white/10">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
                      <SlidersHorizontal className="w-5 h-5 text-amber-400" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] uppercase font-bold tracking-wider text-amber-400 bg-amber-950/40 border border-amber-500/30 px-2.5 py-0.5 rounded-full">
                          Предложка версий и альтернатив
                        </span>
                        <span className="text-[10px] text-zinc-400 font-mono">HQ MP3</span>
                      </div>
                      <h3 className="text-base font-bold text-white mt-1 line-clamp-1">
                        {altModalTrack?.title || "Поиск трека"}
                      </h3>
                      <p className="text-xs text-zinc-400">
                        {altModalTrack?.artist ? `Исполнитель: ${altModalTrack.artist}` : "Выберите подходящую версию из предложки"}
                      </p>
                    </div>
                  </div>

                  <button
                    onClick={() => setShowAltModal(false)}
                    className="p-2 text-zinc-400 hover:text-white bg-white/5 hover:bg-white/10 rounded-xl transition cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="mt-4 space-y-2.5">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleAltCustomSearch(altQueryInput);
                    }}
                    className="flex gap-2"
                  >
                    <div className="relative flex-1">
                      <input
                        type="text"
                        value={altQueryInput}
                        onChange={(e) => setAltQueryInput(e.target.value)}
                        placeholder="Уточните название, автора или ремикс..."
                        className="w-full bg-zinc-950/80 border border-white/10 rounded-2xl py-2.5 pl-3.5 pr-10 text-xs sm:text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-amber-500/50 transition shadow-inner"
                      />
                      {altQueryInput && (
                        <button
                          type="button"
                          onClick={() => setAltQueryInput("")}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300 transition"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <button
                      type="submit"
                      disabled={altLoading || !altQueryInput.trim()}
                      className="px-4 py-2.5 bg-amber-500 hover:bg-amber-400 active:scale-95 text-black font-bold text-xs rounded-2xl flex items-center gap-1.5 transition shadow-lg shadow-amber-500/20 disabled:opacity-50 cursor-pointer shrink-0"
                    >
                      {altLoading ? (
                        <Loader2 className="w-4 h-4 animate-spin text-black" />
                      ) : (
                        <Search className="w-4 h-4" />
                      )}
                      <span className="hidden sm:inline">Искать</span>
                    </button>
                  </form>

                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1 custom-scrollbar text-[11px]">
                    <span className="text-zinc-500 text-[10px] uppercase font-bold tracking-wider shrink-0 mr-1">Быстро:</span>
                    {[
                      "Official Audio",
                      "Original Mix",
                      "Radio Edit",
                      "Music Video",
                      "Remix",
                      "Acoustic"
                    ].map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => {
                          const base = (altModalTrack?.artist ? `${altModalTrack.artist} ` : "") + (altModalTrack?.title || "");
                          const newQ = `${base} ${tag}`.trim();
                          handleAltCustomSearch(newQ);
                        }}
                        className="px-2.5 py-1 bg-white/5 hover:bg-white/10 border border-white/10 hover:border-amber-500/40 text-zinc-300 hover:text-amber-300 rounded-lg transition whitespace-nowrap cursor-pointer shrink-0"
                      >
                        +{tag}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 border-b border-white/5 pt-2 pb-2.5 mt-1">
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => setAltSourceFilter("all")}
                      className={`px-3 py-1 rounded-xl text-xs font-semibold transition cursor-pointer ${
                        altSourceFilter === "all"
                          ? "bg-amber-500 text-black font-bold"
                          : "text-zinc-400 hover:text-white hover:bg-white/5"
                      }`}
                    >
                      Все ({altResults.youtube.length + altResults.soundcloud.length})
                    </button>
                    <button
                      onClick={() => setAltSourceFilter("youtube")}
                      className={`px-3 py-1 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer ${
                        altSourceFilter === "youtube"
                          ? "bg-red-600 text-white font-bold shadow-lg shadow-red-600/20"
                          : "text-zinc-400 hover:text-red-400 hover:bg-white/5"
                      }`}
                    >
                      <Youtube className="w-3 h-3" />
                      <span>YouTube ({altResults.youtube.length})</span>
                    </button>
                    <button
                      onClick={() => setAltSourceFilter("soundcloud")}
                      className={`px-3 py-1 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer ${
                        altSourceFilter === "soundcloud"
                          ? "bg-orange-600 text-white font-bold shadow-lg shadow-orange-600/20"
                          : "text-zinc-400 hover:text-orange-400 hover:bg-white/5"
                      }`}
                    >
                      <Music className="w-3 h-3" />
                      <span>SoundCloud ({altResults.soundcloud.length})</span>
                    </button>
                  </div>

                  <span className="text-[10px] text-zinc-500 hidden sm:inline">
                    Кликните «Скачать этот вариант»
                  </span>
                </div>

                {altSuccessNotice && (
                  <motion.div
                    initial={{ opacity: 0, y: -5 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="mt-2.5 p-3 rounded-2xl bg-green-950/40 border border-green-500/30 flex items-center justify-between gap-3 text-xs text-green-300"
                  >
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-green-400 shrink-0" />
                      <span>{altSuccessNotice}</span>
                    </div>
                    <button
                      onClick={() => setAltSuccessNotice(null)}
                      className="text-green-400 hover:text-white p-1"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </motion.div>
                )}

                <div className="flex-1 overflow-y-auto space-y-2.5 mt-3 pr-1 custom-scrollbar min-h-[220px]">
                  {altLoading ? (
                    <div className="py-16 flex flex-col items-center justify-center space-y-3">
                      <Loader2 className="w-8 h-8 text-amber-500 animate-spin" />
                      <p className="text-sm font-semibold text-zinc-300">Ищем лучшие версии по запросу...</p>
                      <p className="text-xs text-zinc-500">Сканирование YouTube клипов, официальных аудио и SoundCloud</p>
                    </div>
                  ) : altError ? (
                    <div className="py-12 text-center space-y-3">
                      <AlertCircle className="w-8 h-8 text-red-400 mx-auto" />
                      <p className="text-sm text-red-300">{altError}</p>
                      <button
                        onClick={() => handleAltCustomSearch(altQueryInput)}
                        className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-xs font-bold text-white rounded-xl transition cursor-pointer"
                      >
                        Попробовать снова
                      </button>
                    </div>
                  ) : (() => {
                    const filteredItems = [
                      ...(altSourceFilter === "soundcloud" ? [] : altResults.youtube),
                      ...(altSourceFilter === "youtube" ? [] : altResults.soundcloud)
                    ];

                    if (filteredItems.length === 0) {
                      return (
                        <div className="py-12 text-center space-y-2 text-zinc-500 text-xs">
                          <p className="text-sm text-zinc-400 font-medium">По запросу «{altQueryInput}» ничего не найдено.</p>
                          <p>Попробуйте сократить запрос или использовать быстрое уточнение выше.</p>
                        </div>
                      );
                    }

                    return filteredItems.map((item) => (
                      <div
                        key={`${item.source}-${item.id}`}
                        className="flex items-center gap-3 bg-zinc-950/60 hover:bg-zinc-950/90 p-3 rounded-2xl border border-white/5 hover:border-white/15 transition group"
                      >
                        <div className="w-16 h-12 bg-zinc-800 rounded-xl overflow-hidden relative shrink-0 border border-white/5">
                          <img
                            src={item.thumbnail || "/placeholder-music.png"}
                            alt={item.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                            onError={(e) => {
                              (e.target as HTMLImageElement).src = "/placeholder-music.png";
                            }}
                          />
                          <div className="absolute bottom-0.5 right-0.5 bg-black/85 px-1 py-0.2 rounded text-[9px] font-mono text-zinc-300">
                            {item.durationFormatted}
                          </div>
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5 mb-0.5">
                            {item.source === "youtube" ? (
                              <span className="flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.2 rounded bg-red-500/15 border border-red-500/30 text-red-400 uppercase">
                                <Youtube className="w-2.5 h-2.5" />
                                <span>YouTube</span>
                              </span>
                            ) : (
                              <span className="flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.2 rounded bg-orange-500/15 border border-orange-500/30 text-orange-400 uppercase">
                                <Music className="w-2.5 h-2.5" />
                                <span>SoundCloud</span>
                              </span>
                            )}
                            {item.views ? (
                              <span className="text-[10px] text-zinc-500">
                                {formatCount(item.views)} просмотров
                              </span>
                            ) : null}
                          </div>

                          <p className="font-semibold text-zinc-200 text-xs truncate group-hover:text-white transition" title={item.title}>
                            {item.title}
                          </p>
                          <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                            {item.artist}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            onClick={() => downloadAlternative(item)}
                            disabled={downloadingAltId === item.id}
                            className={`px-3 py-2 active:scale-95 text-white font-bold rounded-xl text-xs flex items-center gap-1.5 transition disabled:opacity-50 cursor-pointer ${
                              item.source === "youtube"
                                ? "bg-red-600 hover:bg-red-500 shadow-lg shadow-red-600/20"
                                : "bg-orange-600 hover:bg-orange-500 shadow-lg shadow-orange-600/20"
                            }`}
                            title="Скачать именно эту версию в MP3"
                          >
                            {downloadingAltId === item.id ? (
                              <>
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                <span>Конвертация...</span>
                              </>
                            ) : (
                              <>
                                <Download className="w-3.5 h-3.5" />
                                <span>Скачать этот вариант</span>
                              </>
                            )}
                          </button>

                          <a
                            href={item.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-2 bg-white/5 hover:bg-white/10 text-zinc-400 hover:text-white rounded-xl transition"
                            title="Слушать / открыть для проверки"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      </div>
                    ));
                  })()}
                </div>

                <div className="pt-4 border-t border-white/5 flex justify-between items-center text-[11px] text-zinc-500 mt-2">
                  <div className="flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                    <span>Автоматическое встраивание ID3 тегов и обложки • MP3 320k</span>
                  </div>
                  <button
                    onClick={() => setShowAltModal(false)}
                    className="px-3.5 py-1.5 text-xs text-zinc-400 hover:text-white bg-white/5 hover:bg-white/10 rounded-xl transition cursor-pointer"
                  >
                    Закрыть
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {recentDownloadNotification && (
            <motion.div
              initial={{ opacity: 0, y: 30, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 30, scale: 0.95 }}
              className="fixed bottom-6 right-6 z-50 max-w-md bg-zinc-900/95 backdrop-blur-xl border border-amber-500/40 p-4 rounded-2xl shadow-2xl shadow-black/80 flex flex-col gap-2.5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-amber-500/20 border border-amber-500/30 flex items-center justify-center shrink-0">
                    <Download className="w-4 h-4 text-amber-400" />
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-bold text-amber-400 tracking-wider">Загрузка запущена</span>
                    <p className="text-xs font-bold text-white line-clamp-1">{recentDownloadNotification.title}</p>
                  </div>
                </div>
                <button
                  onClick={() => setRecentDownloadNotification(null)}
                  className="text-zinc-400 hover:text-white p-1"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/5">
                <span className="text-[11px] text-zinc-400">Скачалась не та версия?</span>
                <button
                  onClick={() => {
                    const trk = recentDownloadNotification;
                    setRecentDownloadNotification(null);
                    openAlternativeModal(trk.title, trk.artist, trk.thumbnail);
                  }}
                  className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-black text-xs font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer shadow-md"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Выбрать из предложки</span>
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

      </main>

      <footer className="relative z-10 px-6 sm:px-12 py-6 border-t border-white/5 bg-black/40 backdrop-blur-lg flex flex-col md:flex-row items-center justify-between text-[10px] sm:text-xs font-semibold text-zinc-500 uppercase tracking-[0.2em] gap-4 text-center sm:text-left">
        <div className="flex flex-col sm:flex-row gap-4 sm:gap-8 items-center">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 bg-green-500 rounded-full animate-pulse"></span>
            Статус сервера: онлайн
          </div>
          {queue.length > 0 && (
            <div className="flex items-center gap-2 text-orange-400/90">
              <span className="w-1.5 h-1.5 bg-orange-500 rounded-full animate-ping"></span>
              Активная очередь: {completedQueueCount}/{queue.length}
            </div>
          )}
        </div>
        <div className="flex flex-col sm:flex-row gap-4 sm:gap-6 items-center">
          <span className="text-[10px] sm:text-xs text-zinc-550 opacity-60">© {new Date().getFullYear()} CloudRip Downloader</span>
          <span className="hidden sm:inline text-zinc-805">|</span>
          <span className="text-zinc-600">v3.0.0 Pro Edition</span>
        </div>
      </footer>

    </div>
  );
}
