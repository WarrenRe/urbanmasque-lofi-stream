/**
 * Viewer Memory & Rapport Manager (Token- and Latency-Optimized).
 *
 * Reads/writes UrbanMasque_Viewer_Memory (Google Sheets) via an Apps Script Web App
 * webhook (MEMORY_WEBHOOK_URL / MEMORY_WEBHOOK_SECRET):
 *   - Keeps an in-memory isolate cache of Viewer_Profiles + recent Live rows so lookups
 *     take <1 ms (zero blocking HTTP read per chat message!).
 *   - Updates the in-memory cache immediately on every reply, and persists asynchronously
 *     to Google Sheets via ctx.waitUntil(...) (0 ms added reply latency!).
 *   - Formats an ultra-compact ~30-60 token memory card strictly for the active viewer.
 */

const CACHE_TTL_MS = 5 * 60 * 1000; // Refresh profiles from Sheets every 5 minutes max
const MAX_NOTES_LEN = 220;
const MAX_RECENT_LIVE = 4;

const state = {
  loadedAt: 0,
  loadingPromise: null,
  byChannelId: new Map(),
  byUsername: new Map(),
  recentLive: [], // newest last
  localSeq: 1,
};

function clean(str, maxLen = 200) {
  return String(str || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLen);
}

function mergeNotes(existing, addition) {
  const prev = clean(existing, MAX_NOTES_LEN);
  const add = clean(addition, 120);
  if (!add) return prev;
  if (!prev) return add;
  if (prev.toLowerCase().includes(add.toLowerCase())) return prev;
  const parts = prev.split(/\s*;\s*/).filter(Boolean);
  parts.push(add);
  while (parts.length > 1 && parts.join('; ').length > MAX_NOTES_LEN) {
    parts.shift();
  }
  return parts.join('; ').slice(0, MAX_NOTES_LEN);
}

function indexProfile(profile) {
  if (!profile) return;
  if (profile.channelId) {
    state.byChannelId.set(profile.channelId, profile);
  }
  if (profile.username) {
    state.byUsername.set(profile.username.toLowerCase(), profile);
  }
}

function formatAge(iso, nowMs) {
  const ts = Date.parse(iso || '');
  if (!Number.isFinite(ts)) return '';
  const mins = Math.max(0, Math.round((nowMs - ts) / 60000));
  if (mins < 2) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.round(hrs / 24);
  if (days < 30) return `${days}d ago`;
  const mos = Math.round(days / 30);
  return `${mos}mo ago`;
}

export async function warmViewerMemory(env) {
  if (!env.MEMORY_WEBHOOK_URL) return false;
  const now = Date.now();
  if (state.loadedAt && now - state.loadedAt < CACHE_TTL_MS) return true;
  if (state.loadingPromise) return state.loadingPromise;

  state.loadingPromise = (async () => {
    try {
      const url = new URL(env.MEMORY_WEBHOOK_URL);
      url.searchParams.set('action', 'profiles');
      if (env.MEMORY_WEBHOOK_SECRET) {
        url.searchParams.set('secret', env.MEMORY_WEBHOOK_SECRET);
      }
      const res = await fetch(url.toString(), {
        method: 'GET',
        signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) return false;
      const data = await res.json();
      if (!data?.ok) return false;

      if (Array.isArray(data.profiles)) {
        // Keep fresh local updates made since last sync while merging sheet profiles
        for (const p of data.profiles) {
          const existing =
            (p.channelId && state.byChannelId.get(p.channelId)) ||
            (p.username && state.byUsername.get(p.username.toLowerCase()));
          if (!existing || (Date.parse(p.lastSeen || '') || 0) >= (Date.parse(existing.lastSeen || '') || 0)) {
            indexProfile(p);
          }
        }
      }
      if (Array.isArray(data.recentLive) && state.recentLive.length === 0) {
        state.recentLive = data.recentLive.slice(-MAX_RECENT_LIVE);
      }
      state.loadedAt = Date.now();
      return true;
    } catch (err) {
      console.warn('[ViewerMemory] Cache warm skipped:', err?.message || err);
      // Short backoff so we don't spam failing requests on every poll
      state.loadedAt = Date.now() - CACHE_TTL_MS + 60000;
      return false;
    } finally {
      state.loadingPromise = null;
    }
  })();

  return state.loadingPromise;
}

export function findViewerProfile({ channelId, username }) {
  if (channelId && state.byChannelId.has(channelId)) {
    return state.byChannelId.get(channelId);
  }
  const key = String(username || '').trim().toLowerCase();
  if (key && state.byUsername.has(key)) {
    return state.byUsername.get(key);
  }
  return null;
}

/**
 * Builds an ultra-compact (~30-60 token) memory card for Gemini.
 * Returns empty string for brand-new viewers (zero extra tokens!).
 */
export function buildCompactViewerContext({ channelId, username, now = Date.now() }) {
  const lines = [];
  const p = findViewerProfile({ channelId, username });

  if (p) {
    const bits = [];
    if (p.userId) bits.push(`id=${p.userId}`);
    if (p.totalInteractions > 0) bits.push(`seen=${p.totalInteractions}x`);
    const age = formatAge(p.lastSeen, now);
    if (age) bits.push(`last=${age}`);
    if (p.preferredName) bits.push(`call_them="${clean(p.preferredName, 36)}"`);
    if (p.memoryNotes) bits.push(`notes="${clean(p.memoryNotes, 180)}"`);
    if (p.lastMessage) {
      bits.push(
        `prev="${clean(p.lastMessage, 65)}" -> "${clean(p.lastReply || '', 65)}"`
      );
    }
    lines.push(`Viewer memory (returning regular): ${bits.join(' | ')}`);
  }

  // Optional tiny live room continuity (last 2 exchanges from *other* viewers, <= ~30 tokens)
  const unameLower = String(username || '').toLowerCase();
  const others = state.recentLive
    .filter((r) => String(r.username || '').toLowerCase() !== unameLower)
    .slice(-2);
  if (others.length > 0) {
    const summary = others
      .map((r) => `${clean(r.username, 20)}:"${clean(r.viewerMessage, 40)}"`)
      .join(' ; ');
    lines.push(`Recent room context: ${summary}`);
  }

  return lines.join('\n');
}

export function getViewerMemoryStats() {
  return {
    cachedProfiles: Math.max(state.byChannelId.size, state.byUsername.size),
    recentLiveCount: state.recentLive.length,
    lastLoadedAt: state.loadedAt ? new Date(state.loadedAt).toISOString() : null,
  };
}

/**
 * Updates in-memory cache immediately and asynchronously persists to Google Sheets.
 */
export async function recordViewerInteraction(
  env,
  {
    videoId = '',
    channelId = '',
    username = 'Viewer',
    eventType = 'chat',
    viewerMessage = '',
    avatarReply = '',
    preferredName = null,
    memoryUpdate = null,
    timestamp = new Date().toISOString(),
  }
) {
  const cleanUser = clean(username, 64) || 'Viewer';
  const cleanChan = clean(channelId, 64);
  const cleanMsg = clean(viewerMessage, 240);
  const cleanReply = clean(avatarReply, 240);
  const cleanPref = clean(preferredName, 40);
  const cleanMem = clean(memoryUpdate, 120);

  // 1) Update local isolate cache immediately (instant rapport on back-to-back messages)
  const existing = findViewerProfile({ channelId: cleanChan, username: cleanUser });
  const profile = existing
    ? {
        ...existing,
        channelId: cleanChan || existing.channelId,
        username: cleanUser,
        preferredName: cleanPref || existing.preferredName,
        memoryNotes: mergeNotes(existing.memoryNotes, cleanMem),
        totalInteractions: (Number(existing.totalInteractions) || 0) + 1,
        lastSeen: timestamp,
        lastMessage: cleanMsg,
        lastReply: cleanReply,
      }
    : {
        userId: `LOCAL-${state.localSeq++}`,
        channelId: cleanChan,
        username: cleanUser,
        preferredName: cleanPref,
        memoryNotes: mergeNotes('', cleanMem),
        totalInteractions: 1,
        firstSeen: timestamp,
        lastSeen: timestamp,
        lastMessage: cleanMsg,
        lastReply: cleanReply,
      };
  indexProfile(profile);

  state.recentLive.push({
    timestamp,
    userId: profile.userId,
    username: cleanUser,
    eventType,
    viewerMessage: cleanMsg,
    avatarReply: cleanReply,
    videoId,
  });
  if (state.recentLive.length > MAX_RECENT_LIVE) {
    state.recentLive.shift();
  }

  // 2) Persist to UrbanMasque_Viewer_Memory Google Sheet via Apps Script webhook
  if (!env.MEMORY_WEBHOOK_URL) return { ok: false, skipped: 'MEMORY_WEBHOOK_URL not configured' };
  try {
    const res = await fetch(env.MEMORY_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        secret: env.MEMORY_WEBHOOK_SECRET || '',
        action: 'record',
        timestamp,
        videoId,
        channelId: cleanChan,
        username: cleanUser,
        eventType,
        viewerMessage: cleanMsg,
        avatarReply: cleanReply,
        preferredName: cleanPref,
        memoryUpdate: cleanMem,
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      const saved = await res.json().catch(() => null);
      if (saved?.ok && saved.userId) {
        profile.userId = saved.userId;
        if (saved.preferredName) profile.preferredName = saved.preferredName;
        if (saved.memoryNotes) profile.memoryNotes = saved.memoryNotes;
        if (saved.totalInteractions) profile.totalInteractions = saved.totalInteractions;
        indexProfile(profile);
      }
      return saved || { ok: true };
    }
    return { ok: false, status: res.status };
  } catch (err) {
    console.warn('[ViewerMemory] Persist failed:', err?.message || err);
    return { ok: false, error: err?.message || String(err) };
  }
}
