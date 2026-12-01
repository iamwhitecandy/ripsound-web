import "dotenv/config";
import express from "express";
import path from "path";
import { spawn } from "child_process";
import { createServer as createViteServer } from "vite";
import SoundCloudScraper from "soundcloud-scraper";
import ytSearch from "yt-search";

const app = express();
const PORT = Number(process.env.PORT) || 3000;

let cachedClientId: string | null = null;
let lastClientIdFetch = 0;

async function getSoundCloudClientId(): Promise<string> {
  const now = Date.now();
  if (cachedClientId && (now - lastClientIdFetch < 3600000)) {
    return cachedClientId;
  }

  try {
    const scResponse = await fetch("https://soundcloud.com", {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/110.0.0.0 Safari/537.36"
      }
    });
    const html = await scResponse.text();
    
    const scriptRegex = /<script[^>]+src=["']([^"']+)["']/g;
    let match;
    const scriptUrls: string[] = [];
    while ((match = scriptRegex.exec(html)) !== null) {
      if (match[1].includes("sndcdn.com/assets/")) {
        scriptUrls.push(match[1]);
      }
    }

    // Soundcloud sometimes has them inline or reversed order, search first few scripts
    for (const scriptUrl of scriptUrls) {
      try {
        const scriptResponse = await fetch(scriptUrl);
        const scriptCode = await scriptResponse.text();
        const cidMatch = scriptCode.match(/client_id\s*:\s*["']([a-zA-Z0-9]{32})["']/i) || 
                         scriptCode.match(/client_id\s*=\s*["']([a-zA-Z0-9]{32})["']/i) ||
                         scriptCode.match(/client_id\s*:\s*([a-zA-Z0-9]{32})/i) ||
                         scriptCode.match(/client_id\s*=\s*([a-zA-Z0-9]{32})/i);
        if (cidMatch && cidMatch[1]) {
          cachedClientId = cidMatch[1];
          lastClientIdFetch = now;
          console.log(`[SoundCloud] Fresh Client ID discovered: ${cachedClientId}`);
          return cachedClientId;
        }
      } catch (err) {
      }
    }
  } catch (error) {
    console.error("[SoundCloud] Error fetching fresh client_id:", error);
  }

  const envClientId = process.env.SOUNDCLOUD_CLIENT_ID?.trim();
  if (envClientId) {
    return envClientId;
  }
  throw new Error("Unable to discover SoundCloud client_id. Set SOUNDCLOUD_CLIENT_ID in .env.");
}

async function getTrackInfoFallback(url: string) {
  try {
    const clientId = await getSoundCloudClientId();
    const resolveUrl = `https://api-v2.soundcloud.com/resolve?url=${encodeURIComponent(url)}&client_id=${clientId}`;
    console.log(`[SoundCloud] API-v2 Resolving via fallback: ${resolveUrl}`);
    
    const response = await fetch(resolveUrl, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/110.0.0.0 Safari/537.36",
        "Accept": "application/json"
      }
    });

    if (!response.ok) {
      throw new Error(`SoundCloud API resolve error: ${response.status}`);
    }

    const trackInfo = await response.json();
    return trackInfo;
  } catch (error) {
    console.error("[SoundCloud] Fallback extractor failed:", error);
    throw error;
  }
}

app.use(express.json());

const scraperClient = new SoundCloudScraper.Client();

function formatTrackInfo(track: any) {
  return {
    id: track.id,
    title: track.title,
    description: track.description || "",
    genre: track.genre || "",
    duration: track.duration || 0,
    likesCount: track.likes_count || 0,
    playCount: track.playback_count || 0,
    publishedAt: track.created_at,
    author: {
      name: track.user?.full_name || track.user?.username || "Unknown Artist",
      username: track.user?.permalink || "unknown",
      avatarURL: track.user?.avatar_url || "/placeholder-avatar.png"
    },
    thumbnail: track.artwork_url || track.user?.avatar_url || "/placeholder-music.png",
    url: track.permalink_url || `https://soundcloud.com/${track.user?.permalink || "unknown"}/${track.permalink || "unknown"}`
  };
}

app.get("/api/soundcloud/info", async (req, res) => {
  const url = req.query.url as string;
  if (!url) {
    return res.status(400).json({ error: "Параметр 'url' обязателен." });
  }

  if (!url.toLowerCase().includes("soundcloud.com/")) {
    return res.status(400).json({ error: "Некорректная ссылка на SoundCloud." });
  }

  try {
    console.log(`[SoundCloud] Resolving metadata for: ${url}`);
    
    try {
      const rawResolved = await getTrackInfoFallback(url);
      
      if (rawResolved.kind === "track") {
        return res.json({
          type: "track",
          track: formatTrackInfo(rawResolved),
          method: "api-v2"
        });
      } else if (rawResolved.kind === "playlist") {
        console.log(`[SoundCloud] Resolving playlist: "${rawResolved.title}" (${rawResolved.tracks?.length} tracks listed)`);
        let tracks = rawResolved.tracks || [];
        
        // Find stub tracks that don't have titles or details (only IDs)
        const stubTrackIds = tracks.filter((t: any) => !t.title || !t.media).map((t: any) => t.id);
        
        if (stubTrackIds.length > 0) {
          console.log(`[SoundCloud] Enriching ${stubTrackIds.length} track stubs in playlist...`);
          try {
            const clientId = await getSoundCloudClientId();
            const fullFetchedTracks: any[] = [];
            
            // Chunk fetches in batches of 50 to prevent URI length overflows
            for (let i = 0; i < stubTrackIds.length; i += 50) {
              const chunk = stubTrackIds.slice(i, i + 50);
              const chunkUrl = `https://api-v2.soundcloud.com/tracks?client_id=${clientId}&ids=${chunk.join(",")}`;
              const chunkRes = await fetch(chunkUrl, {
                headers: {
                  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/110.0.0.0 Safari/537.36"
                }
              });
              if (chunkRes.ok) {
                const chunkJson = await chunkRes.json() as any[];
                fullFetchedTracks.push(...chunkJson);
              }
            }
            
            const trackMap = new Map<number, any>();
            fullFetchedTracks.forEach(t => trackMap.set(t.id, t));
            
            tracks = tracks.map((t: any) => {
              if (!t.title || !t.media) {
                return trackMap.get(t.id) || t;
              }
              return t;
            }).filter((t: any) => t.title && t.media);
          } catch (enrichError) {
            console.error("[SoundCloud] Stub tracks enrichment error:", enrichError);
          }
        }
        
        const formattedTracks = tracks.map((t: any) => formatTrackInfo(t));
        return res.json({
          type: "playlist",
          playlist: {
            id: rawResolved.id,
            title: rawResolved.title,
            description: rawResolved.description || "",
            genre: rawResolved.genre || "",
            trackCount: formattedTracks.length,
            thumbnail: rawResolved.artwork_url || rawResolved.user?.avatar_url || "/placeholder-music.png",
            author: {
              name: rawResolved.user?.username || "Unknown",
              permalink: rawResolved.user?.permalink || "unknown",
              avatarURL: rawResolved.user?.avatar_url || "/placeholder-avatar.png"
            },
            tracks: formattedTracks
          },
          method: "api-v2"
        });
      } else if (rawResolved.kind === "user") {
        console.log(`[SoundCloud] Resolved user: "${rawResolved.username}". Fetching likes pagination...`);
        const clientId = await getSoundCloudClientId();
        
        let likedTracks: any[] = [];
        let nextUrl: string | null = `https://api-v2.soundcloud.com/users/${rawResolved.id}/likes?client_id=${clientId}&limit=50`;
        let pagesFetched = 0;
        const maxPages = 400;
        
        while (nextUrl && pagesFetched < maxPages) {
          console.log(`[SoundCloud] Fetching page ${pagesFetched + 1} of user likes, URL: ${nextUrl}`);
          try {
            const likesResponse = await fetch(nextUrl, {
              headers: {
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/110.0.0.0 Safari/537.36"
              }
            });
            
            if (likesResponse.ok) {
              const likesJson = await likesResponse.json() as any;
              if (likesJson.collection && likesJson.collection.length > 0) {
                const tracksFromPage = likesJson.collection
                  .filter((item: any) => item.track && item.track.title)
                  .map((item: any) => formatTrackInfo(item.track));
                
                likedTracks.push(...tracksFromPage);
                
                if (likesJson.next_href) {
                  let nextHref = likesJson.next_href;
                  if (!nextHref.includes("client_id=")) {
                    const separator = nextHref.includes("?") ? "&" : "?";
                    nextHref = `${nextHref}${separator}client_id=${clientId}`;
                  }
                  nextUrl = nextHref;
                  pagesFetched++;
                } else {
                  nextUrl = null;
                }
              } else {
                nextUrl = null;
              }
            } else {
              console.warn(`[SoundCloud] Failed to fetch likes page ${pagesFetched + 1}, status: ${likesResponse.status}`);
              nextUrl = null;
            }
          } catch (fetchErr) {
            console.error(`[SoundCloud] Error fetching user likes page ${pagesFetched + 1}:`, fetchErr);
            nextUrl = null;
          }
        }
        
        console.log(`[SoundCloud] Total fetched user likes tracks count: ${likedTracks.length}`);
        
        return res.json({
          type: "likes",
          user: {
            id: rawResolved.id,
            username: rawResolved.username,
            name: rawResolved.full_name || rawResolved.username,
            avatarURL: rawResolved.avatar_url || "/placeholder-avatar.png",
            permalink_url: rawResolved.permalink_url
          },
          tracks: likedTracks,
          method: "api-v2"
        });
      } else {
        throw new Error(`Неподдерживаемый тип объекта на SoundCloud (${rawResolved.kind}).`);
      }
    } catch (apiError: any) {
      console.warn("[SoundCloud] v2 API fully resolved payload failed. Attempting scraper fallback...", apiError);
      
      if (url.includes("/sets/")) {
        const playlist: any = await scraperClient.getPlaylist(url);
        const mappedTracks = playlist.tracks.map((song: any) => ({
          id: song.id,
          title: song.title,
          description: song.description || "",
          genre: song.genre || "",
          duration: song.duration || 0,
          likesCount: song.likesCount || 0,
          playCount: song.playCount || 0,
          publishedAt: song.publishedAt,
          author: {
            name: song.author?.name || "Unknown Artist",
            username: song.author?.username || "unknown",
            avatarURL: song.author?.avatarURL || "/placeholder-avatar.png"
          },
          thumbnail: song.thumbnail || "/placeholder-music.png",
          url: song.url
        }));
        
        return res.json({
          type: "playlist",
          playlist: {
            id: playlist.id,
            title: playlist.title,
            description: playlist.description || "",
            genre: playlist.genre || "",
            trackCount: playlist.tracks.length,
            thumbnail: playlist.thumbnail || "/placeholder-music.png",
            author: {
              name: playlist.author?.name || "Unknown",
              avatarURL: playlist.author?.avatarURL || "/placeholder-avatar.png"
            },
            tracks: mappedTracks
          },
          method: "library"
        });
      } else {
        const song: any = await scraperClient.getSongInfo(url);
        return res.json({
          type: "track",
          track: {
            id: song.id,
            title: song.title,
            description: song.description || "",
            genre: song.genre || "",
            duration: song.duration || 0,
            likesCount: song.likesCount || 0,
            playCount: song.playCount || 0,
            publishedAt: song.publishedAt,
            author: {
              name: song.author?.name || "Unknown Artist",
              username: song.author?.username || "unknown",
              avatarURL: song.author?.avatarURL || "/placeholder-avatar.png"
            },
            thumbnail: song.thumbnail || "/placeholder-music.png",
            url: url
          },
          method: "library"
        });
      }
    }
  } catch (error: any) {
    console.error("[SoundCloud API Error]:", error);
    return res.status(500).json({
      error: "Не удалось получить информацию с SoundCloud. Пожалуйста, убедитесь, что ссылка правильная и профиль/плейлист/трек открыты публично.",
      details: error?.message || error
    });
  }
});

function convertHlsToMp3(streamUrl: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    console.log(`[FFmpeg HLS->MP3] Starting high-quality conversion of HLS stream...`);
    const ffmpegProc = spawn("ffmpeg", [
      "-y",
      "-headers", "User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36\r\n",
      "-i", streamUrl,
      "-vn",
      "-c:a", "libmp3lame",
      "-b:a", "320k",
      "-ar", "44100",
      "-f", "mp3",
      "pipe:1"
    ]);

    const chunks: Buffer[] = [];
    let stderrData = "";

    ffmpegProc.stdout.on("data", (chunk: Buffer) => {
      chunks.push(chunk);
    });

    ffmpegProc.stderr.on("data", (data: any) => {
      stderrData += data.toString();
    });

    ffmpegProc.on("error", (err) => {
      console.error("[FFmpeg Error]:", err);
      reject(err);
    });

    ffmpegProc.on("close", (code) => {
      if (code === 0) {
        const result = Buffer.concat(chunks);
        console.log(`[FFmpeg HLS->MP3] Conversion finished! Produced ${result.length} bytes high-quality MP3.`);
        resolve(result);
      } else {
        console.error(`[FFmpeg Error] Exited with code ${code}: ${stderrData.slice(-300)}`);
        reject(new Error(`FFmpeg conversion failed with code ${code}`));
      }
    });
  });
}

async function tagMp3Buffer(
  audioBuffer: Buffer,
  meta: {
    title: string;
    artist: string;
    album?: string;
    comment?: string;
    artworkBuffer?: Buffer | null;
    artworkMime?: string;
  }
): Promise<Buffer> {
  try {
    const NodeID3Module = await import("node-id3");
    const NodeID3 = (NodeID3Module as any).default || NodeID3Module;
    const tags: any = {
      title: meta.title,
      artist: meta.artist,
      album: meta.album || "SoundCloud Downloader",
      comment: {
        language: "eng",
        text: meta.comment || `Downloaded via CloudRip Downloader Hub`
      }
    };

    if (meta.artworkBuffer && meta.artworkBuffer.length > 0) {
      tags.image = {
        mime: meta.artworkMime || "image/jpeg",
        type: {
          id: 3,
          name: "front cover"
        },
        description: "Cover Art",
        imageBuffer: meta.artworkBuffer
      };
    }

    console.log(`[ID3 Tagging] Writing ID3v2 tags: "${meta.title}" by "${meta.artist}"...`);
    const tagged = NodeID3.write(tags, audioBuffer);
    return tagged;
  } catch (err) {
    console.warn("[ID3 Tagging] Failed to write ID3 tags, returning raw buffer:", err);
    return audioBuffer;
  }
}

async function searchYouTube(query: string, limit: number = 6) {
  try {
    console.log(`[YouTube Search] Querying: "${query}" (limit ${limit})...`);
    const results = await ytSearch(query);
    const videos = (results.videos || []).slice(0, limit).map((v) => ({
      source: "youtube" as const,
      id: v.videoId,
      title: v.title,
      artist: v.author?.name || "YouTube Artist",
      duration: v.seconds,
      durationFormatted: v.timestamp,
      thumbnail: v.thumbnail,
      url: v.url,
      views: v.views
    }));
    console.log(`[YouTube Search] Found ${videos.length} videos.`);
    return videos;
  } catch (err) {
    console.error("[YouTube Search Error]:", err);
    return [];
  }
}

async function downloadYouTubeMp3(youtubeUrl: string): Promise<{ buffer: Buffer; title: string; thumbnail?: string }> {
  console.log(`[YouTube Downloader] Initiating MP3 conversion for: ${youtubeUrl}`);
  
  const initUrl = `https://p.savenow.to/ajax/download.php?url=${encodeURIComponent(youtubeUrl)}&format=mp3`;
  const initRes = await fetch(initUrl, {
    headers: {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
    }
  });

  if (!initRes.ok) {
    throw new Error(`YouTube converter API init failed: HTTP ${initRes.status}`);
  }

  const initData = (await initRes.json()) as any;
  if (!initData.id) {
    throw new Error(initData.text || "Failed to initialize YouTube conversion");
  }

  const taskId = initData.id;
  const progressUrl = `https://p.savenow.to/api/progress?id=${taskId}`;
  let downloadUrl: string | null = null;
  const videoTitle = initData.title || initData.info?.title || "YouTube Track";
  const thumbnail = initData.thumbnail_url || initData.info?.image;

  // Poll progress with exponential/step wait (max 20 attempts ~ 30s)
  for (let attempt = 0; attempt < 20; attempt++) {
    await new Promise((r) => setTimeout(r, 1500));
    try {
      const pRes = await fetch(progressUrl, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
        }
      });
      if (pRes.ok) {
        const pData = (await pRes.json()) as any;
        if (pData.download_url) {
          downloadUrl = pData.download_url;
          console.log(`[YouTube Downloader] Converted ready at attempt ${attempt + 1}: ${downloadUrl}`);
          break;
        }
      }
    } catch (pollErr) {
      console.warn(`[YouTube Downloader] Poll attempt ${attempt + 1} warning:`, pollErr);
    }
  }

  if (!downloadUrl) {
    throw new Error("Таймаут ожидания конвертации видео с YouTube.");
  }

  console.log(`[YouTube Downloader] Downloading converted MP3 from: ${downloadUrl}`);
  const audioRes = await fetch(downloadUrl);
  if (!audioRes.ok) {
    throw new Error(`Не удалось скачать MP3 с YouTube сервера: HTTP ${audioRes.status}`);
  }

  const arrayBuffer = await audioRes.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  console.log(`[YouTube Downloader] Download complete! Size: ${buffer.length} bytes.`);

  return {
    buffer,
    title: videoTitle,
    thumbnail
  };
}

async function searchSoundCloudAlternatives(query: string, clientId: string, limit: number = 6) {
  try {
    const searchUrl = `https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(query)}&client_id=${clientId}&limit=${limit * 2}`;
    const res = await fetch(searchUrl, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
      }
    });
    if (!res.ok) return [];
    const data = (await res.json()) as any;
    const collection = data.collection || [];

    return collection
      .filter((t: any) => t.title && t.media?.transcodings && t.media.transcodings.length > 0)
      .slice(0, limit)
      .map((t: any) => ({
        source: "soundcloud" as const,
        id: t.id,
        title: t.title,
        artist: t.user?.username || t.user?.full_name || "SoundCloud Artist",
        duration: Math.floor((t.duration || 0) / 1000),
        durationFormatted: `${Math.floor((t.duration || 0) / 60000)}:${Math.floor(((t.duration || 0) % 60000) / 1000).toString().padStart(2, "0")}`,
        thumbnail: t.artwork_url || t.user?.avatar_url || "",
        url: t.permalink_url,
        hasProgressive: t.media?.transcodings?.some((tc: any) => tc.format?.protocol === "progressive" && !tc.snipped)
      }));
  } catch (err) {
    console.error("[SoundCloud Alternatives Error]:", err);
    return [];
  }
}

app.get("/api/alternatives/search", async (req, res) => {
  const explicitQuery = (req.query.q as string || "").trim();
  const query = (req.query.title || "") as string;
  const artist = (req.query.artist || "") as string;
  const limit = Math.min(Math.max(parseInt(req.query.limit as string) || 10, 1), 25);
  
  const fullQuery = explicitQuery || (artist ? `${artist} - ${query}` : query);

  if (!fullQuery.trim()) {
    return res.status(400).json({ error: "Параметр поиска пуст." });
  }

  try {
    const clientId = await getSoundCloudClientId();
    const [ytResults, scResults] = await Promise.all([
      searchYouTube(fullQuery, limit),
      searchSoundCloudAlternatives(fullQuery, clientId, Math.max(4, Math.floor(limit / 2)))
    ]);

    return res.json({
      query: fullQuery,
      youtube: ytResults,
      soundcloud: scResults
    });
  } catch (error: any) {
    console.error("[Alternatives Search Error]:", error);
    return res.status(500).json({ error: "Ошибка поиска альтернатив", details: error?.message });
  }
});

app.get("/api/youtube/download", async (req, res) => {
  const youtubeUrl = req.query.url as string;
  const title = (req.query.title as string) || "YouTube Audio";
  const artist = (req.query.artist as string) || "YouTube";
  const artwork = req.query.artwork as string;

  if (!youtubeUrl) {
    return res.status(400).send("Параметр 'url' обязателен.");
  }

  try {
    const { buffer, title: downloadedTitle, thumbnail } = await downloadYouTubeMp3(youtubeUrl);
    
    let artworkBuffer: Buffer | null = null;
    const artUrl = artwork || thumbnail;
    if (artUrl) {
      try {
        const artRes = await fetch(artUrl);
        if (artRes.ok) {
          artworkBuffer = Buffer.from(await artRes.arrayBuffer());
        }
      } catch (artErr) {
        console.warn("Failed to fetch YouTube artwork:", artErr);
      }
    }

    const finalTitle = title !== "YouTube Audio" ? title : downloadedTitle;
    const taggedBuffer = await tagMp3Buffer(buffer, {
      title: finalTitle,
      artist: artist,
      album: "YouTube Downloads",
      artworkBuffer,
      artworkMime: artUrl?.endsWith(".png") ? "image/png" : "image/jpeg",
      comment: `Downloaded via CloudRip YouTube Fallback: ${youtubeUrl}`
    });

    const safeFilename = encodeURIComponent(finalTitle.replace(/[\/\\?%*:|"<>\s]+/g, "_"));
    res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${safeFilename}.mp3`);
    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("Content-Length", taggedBuffer.length);
    res.setHeader("X-Source", "youtube");
    res.end(taggedBuffer);
  } catch (err: any) {
    console.error("[YouTube Download Route Error]:", err);
    if (!res.headersSent) {
      res.status(500).send(`Ошибка скачивания с YouTube: ${err?.message || err}`);
    }
  }
});

app.get("/api/soundcloud/download", async (req, res) => {
  const url = req.query.url as string;
  const forceFallback = req.query.fallback === "true";

  if (!url) {
    return res.status(400).send("Параметр 'url' обязателен.");
  }

  if (!url.toLowerCase().includes("soundcloud.com/")) {
    return res.status(400).send("Некорректная ссылка на SoundCloud.");
  }

  try {
    console.log(`[SoundCloud] Preparing download for: ${url}`);

    let trackTitle = "Track";
    let artistName = "SoundCloud Creator";
    let albumName = "SoundCloud Downloads";
    let artworkUrl = "";
    let trackDurationMs = 0;
    let track: any = null;

    try {
      track = await getTrackInfoFallback(url);
      trackTitle = track.title || "Track";
      artistName = track.user?.username || track.user?.full_name || "SoundCloud Creator";
      artworkUrl = track.artwork_url || track.user?.avatar_url || "";
      trackDurationMs = track.duration || 0;
      if (track.genre) albumName = track.genre;
    } catch (infoError) {
      console.warn("[SoundCloud] Direct API resolution failed during download. Trying library fallback...", infoError);
      try {
        const song: any = await scraperClient.getSongInfo(url);
        trackTitle = song.title || "Track";
        artistName = song.author?.name || "SoundCloud Creator";
        artworkUrl = song.thumbnail || "";
        trackDurationMs = song.duration || 0;
        track = {
          title: song.title,
          artwork_url: song.thumbnail,
          genre: song.genre,
          user: { username: song.author?.name || "SoundCloud Creator" },
          media: { transcodings: [{ url: song.trackURL, format: { protocol: "progressive" } }] }
        };
      } catch (fallbackError) {
        console.warn("[SoundCloud] Scraper fallback also failed. Will attempt YouTube fallback immediately.");
      }
    }

    if (artworkUrl && artworkUrl.includes("-large.")) {
      artworkUrl = artworkUrl.replace("-large.", "-t500x500.");
    }

    let artworkBuffer: Buffer | null = null;
    let artworkMime = "image/jpeg";
    if (artworkUrl && !artworkUrl.includes("placeholder-") && !artworkUrl.includes("placeholder_")) {
      try {
        const artResponse = await fetch(artworkUrl, {
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
          }
        });
        if (artResponse.ok) {
          artworkBuffer = Buffer.from(await artResponse.arrayBuffer());
          artworkMime = artworkUrl.toLowerCase().endsWith(".png") ? "image/png" : "image/jpeg";
        }
      } catch (artErr) {
        console.warn("[SoundCloud Metadata] Failed to fetch cover art:", artErr);
      }
    }

    const triggerYouTubeFallback = async (reason: string) => {
      console.log(`[SoundCloud -> YouTube Fallback] Reason: "${reason}". Searching YouTube for "${artistName} - ${trackTitle}"...`);
      const searchQuery = `${artistName} - ${trackTitle}`;
      const ytVideos = await searchYouTube(searchQuery, 4);

      if (!ytVideos || ytVideos.length === 0) {
        throw new Error(`SoundCloud поток недоступен (${reason}), и на YouTube трек не найден.`);
      }

      const bestVideo = ytVideos[0];
      console.log(`[YouTube Fallback] Selected YouTube video: "${bestVideo.title}" (${bestVideo.url})`);

      const { buffer, title: ytTitle, thumbnail: ytThumb } = await downloadYouTubeMp3(bestVideo.url);

      if (!artworkBuffer && ytThumb) {
        try {
          const ytArtRes = await fetch(ytThumb);
          if (ytArtRes.ok) {
            artworkBuffer = Buffer.from(await ytArtRes.arrayBuffer());
            artworkMime = "image/jpeg";
          }
        } catch (e) {
          console.warn("Failed to fetch YouTube fallback thumbnail:", e);
        }
      }

      const taggedMp3 = await tagMp3Buffer(buffer, {
        title: trackTitle,
        artist: artistName,
        album: albumName,
        artworkBuffer,
        artworkMime,
        comment: `Downloaded via CloudRip YouTube Fallback from ${bestVideo.url}. Original: ${url}`
      });

      const safeFilename = encodeURIComponent(trackTitle.replace(/[\/\\?%*:|"<>\s]+/g, "_"));
      res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${safeFilename}.mp3`);
      res.setHeader("Content-Type", "audio/mpeg");
      res.setHeader("Content-Length", taggedMp3.length);
      res.setHeader("X-Audio-Source", "youtube-fallback");
      res.setHeader("X-Fallback-Used", "true");
      res.end(taggedMp3);
      console.log(`[SoundCloud -> YouTube Fallback] Sent ${taggedMp3.length} bytes MP3 to client!`);
    };

    if (forceFallback || !track) {
      return await triggerYouTubeFallback(forceFallback ? "Пользователь выбрал альтернативный источник" : "Не удалось получить данные с SoundCloud");
    }

    const transcodings = track.media?.transcodings || [];
    
    const nonSnippedCandidates = transcodings.filter((t: any) => !t.snipped);
    const hasOnlySnipped = transcodings.length > 0 && nonSnippedCandidates.length === 0;

    if (hasOnlySnipped) {
      console.log(`[SoundCloud] Track only has snipped/preview transcodings (SoundCloud Go+ restriction). Triggering YouTube fallback!`);
      return await triggerYouTubeFallback("Трек на SoundCloud является ограниченным превью (Go+)");
    }

    const candidateTranscodings = [...(nonSnippedCandidates.length > 0 ? nonSnippedCandidates : transcodings)]
      .sort((a: any, b: any) => {
        const aProto = a.format?.protocol || "";
        const bProto = b.format?.protocol || "";
        if (aProto === "progressive" && bProto !== "progressive") return -1;
        if (aProto !== "progressive" && bProto === "progressive") return 1;
        return 0;
      });

    if (candidateTranscodings.length === 0) {
      return await triggerYouTubeFallback("Не найден аудио-поток на SoundCloud");
    }

    const clientId = await getSoundCloudClientId();
    let chosenTranscoding: any = null;
    let streamUrl: string | null = null;
    let lastErrorStatus = 200;

    for (const transcoding of candidateTranscodings) {
      const mediaApiUrl = `${transcoding.url}?client_id=${clientId}`;
      try {
        const mediaResponse = await fetch(mediaApiUrl, {
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
          }
        });

        if (mediaResponse.ok) {
          const mediaJson = (await mediaResponse.json()) as any;
          if (mediaJson && mediaJson.url) {
            chosenTranscoding = transcoding;
            streamUrl = mediaJson.url;
            console.log(`[SoundCloud] Allocated stream URL with protocol: ${transcoding.format?.protocol}`);
            break;
          }
        } else {
          lastErrorStatus = mediaResponse.status;
          console.warn(`[SoundCloud] Allocation rejected for protocol ${transcoding.format?.protocol} (Status ${mediaResponse.status})`);
        }
      } catch (err) {
        console.error(`[SoundCloud] Error allocating transcoding:`, err);
      }
    }

    if (!chosenTranscoding || !streamUrl) {
      console.warn(`[SoundCloud] Stream allocation failed (Status ${lastErrorStatus}). Falling back to YouTube...`);
      return await triggerYouTubeFallback(`SoundCloud вернул ошибку ${lastErrorStatus} (возможно, Go+ или гео-блок)`);
    }

    const safeFilename = encodeURIComponent(trackTitle.replace(/[\/\\?%*:|"<>\s]+/g, "_"));

    if (chosenTranscoding.format?.protocol === "progressive") {
      console.log(`[SoundCloud] Downloading progressive MP3 stream: ${streamUrl}`);
      try {
        const audioResponse = await fetch(streamUrl, {
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
          }
        });
        if (!audioResponse.ok) {
          throw new Error(`Progressive download HTTP error: ${audioResponse.status}`);
        }

        const audioBuffer = Buffer.from(await audioResponse.arrayBuffer());
        const taggedBuffer = await tagMp3Buffer(audioBuffer, {
          title: trackTitle,
          artist: artistName,
          album: albumName,
          artworkBuffer,
          artworkMime,
          comment: `Downloaded via CloudRip Downloader Hub. Original: ${url}`
        });

        res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${safeFilename}.mp3`);
        res.setHeader("Content-Type", "audio/mpeg");
        res.setHeader("Content-Length", taggedBuffer.length);
        res.setHeader("X-Audio-Source", "soundcloud-progressive");
        res.end(taggedBuffer);
        console.log(`[SoundCloud] Sent progressive MP3 (${taggedBuffer.length} bytes) successfully!`);
      } catch (progErr: any) {
        console.warn("[SoundCloud] Progressive stream download failed. Triggering YouTube fallback...", progErr);
        return await triggerYouTubeFallback(`Ошибка скачивания progressive потока: ${progErr.message}`);
      }
    } else {
      console.log(`[SoundCloud HLS] Converting HLS stream to 320kbps MP3 via FFmpeg...`);
      try {
        const mp3Buffer = await convertHlsToMp3(streamUrl);

        // Check if converted buffer is too small (indicates snippet/failure)
        if (mp3Buffer.length < 250000 && trackDurationMs > 60000) {
          console.warn(`[SoundCloud HLS] Converted MP3 size is suspiciously small (${mp3Buffer.length} bytes for ${trackDurationMs}ms track). Falling back to YouTube...`);
          return await triggerYouTubeFallback("HLS поток оказался коротким превью");
        }

        const taggedBuffer = await tagMp3Buffer(mp3Buffer, {
          title: trackTitle,
          artist: artistName,
          album: albumName,
          artworkBuffer,
          artworkMime,
          comment: `Converted from SoundCloud HLS to 320kbps MP3 via CloudRip. Original: ${url}`
        });

        res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${safeFilename}.mp3`);
        res.setHeader("Content-Type", "audio/mpeg");
        res.setHeader("Content-Length", taggedBuffer.length);
        res.setHeader("X-Audio-Source", "soundcloud-hls-mp3");
        res.end(taggedBuffer);
        console.log(`[SoundCloud HLS] Sent pristine 320kbps MP3 (${taggedBuffer.length} bytes) successfully!`);
      } catch (hlsErr: any) {
        console.warn("[SoundCloud HLS] FFmpeg conversion failed. Triggering YouTube fallback...", hlsErr);
        return await triggerYouTubeFallback(`Ошибка конвертации HLS потока: ${hlsErr.message}`);
      }
    }
  } catch (error: any) {
    console.error("[SoundCloud Download Final Catch]:", error);
    if (!res.headersSent) {
      res.status(500).send(`Ошибка скачивания: ${error?.message || error}`);
    }
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`[SoundCloud Downloader Hub] Active on http://0.0.0.0:${PORT}`);
  });
}

startServer();
