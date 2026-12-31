import {
  getLiveStreamMeta,
  resolveChannelId,
  findActiveLiveVideoId,
  pollLiveChat,
} from './youtube.js';
import { generateAvatarReply, sanitizeUsername } from './brain.js';
import { synthesizeVoiceStream, synthesizeVoiceBase64 } from './elevenlabs.js';
import {
  warmViewerMemory,
  buildCompactViewerContext,
  recordViewerInteraction,
  getViewerMemoryStats,
} from './memory.js';

// Per-isolate state for timestamp-minute regular chat gating, repeat Superchatters,
// live concurrent viewer cache, auto-detected live broadcast cache, and subscriber queue.
let lastSpokenRegularMinute = -1;
let cachedViewers = { videoId: '', count: null, fetchedAt: 0 };
let cachedChannelId = '';
let cachedAutoLive = { videoId: '', liveChatId: '', checkedAt: 0 };
const superchatCounts = new Map();
const pendingSubscribers = [];
const seenMessageIds = new Set();

const MENTION_REGEX = /@urbanmasque/i;
const VIEWER_CACHE_MS = 300000;          // Refresh concurrent viewers every 5 min (saves quota)
const POLL_ACTIVE_MS = 12000;            // 12s while chat is active (message in last 3 min)
const POLL_QUIET_MS = 25000;             // 25s after 3 min quiet (~720 units/hr)
const POLL_DEEP_IDLE_MS = 45000;         // 45s after 10 min quiet (~400 units/hr -> 24h+ on free 10k key!)
const AUTO_LIVE_HIT_CACHE_MS = 60000;
const AUTO_LIVE_MISS_CACHE_MS = 900000;  // 15-min offline negative cache (protects search.list 100-unit calls!)
const QUOTA_BACKOFF_MS = 600000;         // 10-min circuit breaker on quotaExceeded

let lastGeminiError = { msg: '', at: 0 };
let lastTtsError = { msg: '', at: 0 };
let lastYtPoll = { at: 0, liveChatId: '', nextPageToken: '', videoId: '' };
let lastChatActivityAt = 0;
let ytQuotaPausedUntil = 0;

function getAdaptivePollMs(now) {
  const quietMs = lastChatActivityAt ? now - lastChatActivityAt : 11 * 60 * 1000;
  if (quietMs < 3 * 60 * 1000) return POLL_ACTIVE_MS;
  if (quietMs < 10 * 60 * 1000) return POLL_QUIET_MS;
  return POLL_DEEP_IDLE_MS;
}

function corsHeaders(env, request = null) {
  const reqOrigin = request?.headers?.get('Origin') || '';
  const configured = env.ALLOWED_ORIGIN || '*';
  let allowOrigin = configured;
  if (
    configured !== '*' &&
    (reqOrigin === configured ||
      reqOrigin === 'http://localhost:5173' ||
      reqOrigin === 'http://127.0.0.1:5173')
  ) {
    allowOrigin = reqOrigin;
  }
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    Vary: 'Origin',
  };
}

function jsonResponse(body, status, env, request = null) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...corsHeaders(env, request),
    },
  });
}

function isAuthorized(request, env) {
  const expected = String(env.STREAM_ACCESS_TOKEN || '').trim();
  if (!expected) return false;
  const auth = String(request.headers.get('Authorization') || '').trim();
  if (!auth.startsWith('Bearer ')) return false;
  const provided = auth.slice(7).trim();
  return provided === expected;
}

function markSeen(messages) {
  for (const m of messages) {
    if (m.id) seenMessageIds.add(m.id);
  }
  if (seenMessageIds.size > 600) {
    const excess = seenMessageIds.size - 350;
    let i = 0;
    for (const id of seenMessageIds) {
      seenMessageIds.delete(id);
      if (++i >= excess) break;
    }
  }
}

function msgTimestampMs(msg, fallbackNow) {
  const parsed = Date.parse(msg?.publishedAt || '');
  return Number.isFinite(parsed) ? parsed : fallbackNow;
}

async function logTrollToSheet(env, entry) {
  if (!env.TROLL_WEBHOOK_URL) return;
  try {
    await fetch(env.TROLL_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        secret: env.TROLL_WEBHOOK_SECRET || '',
        timestamp: new Date().toISOString(),
        username: entry.username,
        message: entry.message,
        reason: entry.reason || 'Flagged troll/bait',
        actionTaken: entry.skipReply ? 'Skipped on-air' : 'Calm brush-off',
        blockedOnYouTube: 'Pending',
      }),
    });
  } catch (err) {
    console.warn('[TrollLog] Failed to post to webhook:', err.message);
  }
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(env, request) });
    }

    const url = new URL(request.url);

    if (url.pathname === '/api/health') {
      return jsonResponse(
        {
          ok: true,
          service: 'urbanmasque-lofi-worker',
          ttsMode: 'stream',
          regularChatRule: 'first-message-per-minute',
          smallRoomMaxViewers: Number(env.SMALL_ROOM_MAX_VIEWERS || 10),
          bigSuperchatUsd: Number(env.BIG_SUPERCHAT_USD || 20),
          trollSheetConfigured: Boolean(env.TROLL_WEBHOOK_URL),
          memorySheetConfigured: Boolean(env.MEMORY_WEBHOOK_URL),
          viewerMemory: getViewerMemoryStats(),
          ytAdaptivePollMs: getAdaptivePollMs(Date.now()),
          ytQuotaPaused: Date.now() < ytQuotaPausedUntil,
          lastGeminiError: lastGeminiError.msg || null,
          lastTtsError: lastTtsError.msg || null,
        },
        200,
        env,
        request
      );
    }

    if (!isAuthorized(request, env)) {
      return jsonResponse({ error: 'Unauthorized stream token' }, 401, env, request);
    }

    // Low-latency ElevenLabs audio streaming endpoint: pipes audio/mpeg chunks directly
    // from ElevenLabs /stream to the browser so playback starts on the first chunk!
    if (url.pathname === '/api/tts-stream' && request.method === 'POST') {
      try {
        const body = await request.json();
        const text = String(body.text || '').trim();
        if (!text) {
          return jsonResponse({ error: 'Missing text' }, 400, env, request);
        }
        const streamed = await synthesizeVoiceStream({
          apiKey: env.ELEVENLABS_API_KEY,
          voiceId: env.ELEVENLABS_VOICE_ID,
          modelId: env.ELEVENLABS_MODEL_ID || 'eleven_v4',
          text,
        });
        if (!streamed?.response?.body) {
          lastTtsError = { msg: 'ElevenLabs stream unavailable', at: Date.now() };
          console.error(JSON.stringify({ tag: 'TTS_STREAM_EMPTY' }));
          return jsonResponse({ error: 'ElevenLabs stream unavailable' }, 502, env, request);
        }
        lastTtsError = { msg: '', at: 0 };
        return new Response(streamed.response.body, {
          status: 200,
          headers: {
            'Content-Type': 'audio/mpeg',
            'Cache-Control': 'no-store',
            'X-ElevenLabs-Model': streamed.modelUsed,
            ...corsHeaders(env, request),
          },
        });
      } catch (err) {
        const msg = err.message || 'TTS stream failed';
        lastTtsError = { msg, at: Date.now() };
        console.error(JSON.stringify({ tag: 'TTS_STREAM_ERR', error: msg }));
        return jsonResponse({ error: msg }, 502, env, request);
      }
    }

    // Authenticated subscriber alert ingest (for StreamElements / Streamlabs / YouTube OAuth alerts)
    if (url.pathname === '/api/subscriber' && request.method === 'POST') {
      try {
        const body = await request.json();
        const author = sanitizeUsername(body.author || body.username || 'New Subscriber');
        const text = String(body.message || 'Just subscribed to the channel!').slice(0, 180);
        pendingSubscribers.push({
          id: `sub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          author,
          text,
          amount: 'NEW SUB',
          type: 'subscriber',
          publishedAt: new Date().toISOString(),
        });
        if (pendingSubscribers.length > 20) pendingSubscribers.shift();
        return jsonResponse({ ok: true, queued: pendingSubscribers.length }, 200, env, request);
      } catch (err) {
        return jsonResponse({ error: err.message || 'Invalid subscriber payload' }, 400, env, request);
      }
    }

    if (url.pathname === '/api/poll' && request.method === 'GET') {
      try {
        let videoId = url.searchParams.get('videoId') || '';
        let liveChatId = url.searchParams.get('liveChatId') || '';
        const pageToken = url.searchParams.get('pageToken') || '';
        const now = Date.now();

        // Quota-exceeded circuit breaker: stop hammering YouTube for 10 min after a 403 quota error
        if (now < ytQuotaPausedUntil) {
          const minsLeft = Math.max(1, Math.ceil((ytQuotaPausedUntil - now) / 60000));
          return jsonResponse(
            {
              videoId: videoId || lastYtPoll.videoId,
              liveChatId: liveChatId || lastYtPoll.liveChatId,
              nextPageToken: pageToken || lastYtPoll.nextPageToken,
              pollingIntervalMillis: 20000,
              quotaPaused: true,
              messages: [],
              replies: [],
              flaggedTrolls: [],
              pollErrors: [`YT quota paused (~${minsLeft}m retry)`],
            },
            200,
            env,
            request
          );
        }

        // Server-side adaptive throttle & multi-tab dedup gate:
        // Never hits YouTube twice inside the adaptive window even if Chrome + OBS are both open!
        const adaptiveMs = getAdaptivePollMs(now);
        const sameChat = !liveChatId || !lastYtPoll.liveChatId || liveChatId === lastYtPoll.liveChatId;
        if (lastYtPoll.at > 0 && sameChat && now - lastYtPoll.at < adaptiveMs) {
          return jsonResponse(
            {
              videoId: videoId || lastYtPoll.videoId,
              liveChatId: liveChatId || lastYtPoll.liveChatId,
              nextPageToken: pageToken || lastYtPoll.nextPageToken,
              pollingIntervalMillis: Math.min(20000, Math.max(8000, adaptiveMs - (now - lastYtPoll.at))),
              throttled: true,
              messages: [],
              replies: [],
              flaggedTrolls: [],
              chatMeta: {
                concurrentViewers: cachedViewers.count,
                isSmallRoom: cachedViewers.count === null || cachedViewers.count < Number(env.SMALL_ROOM_MAX_VIEWERS || 10),
                adaptivePollMs: adaptiveMs,
              },
            },
            200,
            env,
            request
          );
        }

        // Auto-detect active live broadcast on Warren's channel when ?videoId= is omitted
        if (!videoId && !liveChatId) {
          const hasHit = Boolean(cachedAutoLive.videoId && cachedAutoLive.liveChatId);
          const ttl = hasHit ? AUTO_LIVE_HIT_CACHE_MS : AUTO_LIVE_MISS_CACHE_MS;
          if (now - cachedAutoLive.checkedAt < ttl) {
            videoId = cachedAutoLive.videoId;
            liveChatId = cachedAutoLive.liveChatId;
          } else {
            if (!cachedChannelId) {
              cachedChannelId = await resolveChannelId({
                channelId: url.searchParams.get('channelId') || env.YOUTUBE_CHANNEL_ID,
                channelHandle: url.searchParams.get('handle') || env.YOUTUBE_CHANNEL_HANDLE,
                seedVideoId: env.SEED_VIDEO_ID,
                apiKey: env.YOUTUBE_API_KEY,
              });
            }
            if (cachedChannelId) {
              const foundVideoId = await findActiveLiveVideoId(cachedChannelId, env.YOUTUBE_API_KEY);
              if (foundVideoId) {
                const meta = await getLiveStreamMeta(foundVideoId, env.YOUTUBE_API_KEY);
                videoId = foundVideoId;
                liveChatId = meta.liveChatId;
                cachedViewers = { videoId, count: meta.concurrentViewers, fetchedAt: now };
              }
            }
            cachedAutoLive = { videoId, liveChatId, checkedAt: now };
          }

          if (!videoId || !liveChatId) {
            return jsonResponse(
              {
                waitingForLive: true,
                videoId: '',
                liveChatId: '',
                nextPageToken: '',
                pollingIntervalMillis: 20000,
                messages: [],
                replies: [],
                flaggedTrolls: [],
                chatMeta: {
                  concurrentViewers: null,
                  isSmallRoom: true,
                  autoDetectChannelId: cachedChannelId || null,
                },
              },
              200,
              env,
              request
            );
          }
        }

        // Refresh liveChatId (if needed) and concurrentViewers (cached every 30s; non-fatal if liveChatId already known)
        let concurrentViewers = cachedViewers.videoId === videoId ? cachedViewers.count : null;
        if (!liveChatId || (videoId && now - cachedViewers.fetchedAt >= VIEWER_CACHE_MS)) {
          if (videoId) {
            try {
              const meta = await getLiveStreamMeta(videoId, env.YOUTUBE_API_KEY);
              if (!liveChatId) liveChatId = meta.liveChatId;
              if (!cachedChannelId && meta.channelId) cachedChannelId = meta.channelId;
              concurrentViewers = meta.concurrentViewers;
              cachedViewers = { videoId, count: meta.concurrentViewers, fetchedAt: now };
            } catch (metaErr) {
              console.warn('[POLL_META_WARN]', metaErr?.message || String(metaErr));
              // Back off viewer checks for 30s; only fail if we still don't have a liveChatId
              cachedViewers = { videoId, count: concurrentViewers, fetchedAt: now };
              if (!liveChatId) throw metaErr;
            }
          }
        }
        if (!liveChatId) {
          return jsonResponse(
            { error: 'No activeLiveChatId found (is the stream live?)', streamEnded: true },
            200,
            env,
            request
          );
        }

        let polled;
        try {
          polled = await pollLiveChat({
            liveChatId,
            pageToken,
            apiKey: env.YOUTUBE_API_KEY,
          });
          lastYtPoll = {
            at: now,
            videoId,
            liveChatId,
            nextPageToken: polled.nextPageToken || pageToken,
          };
          ytQuotaPausedUntil = 0;
        } catch (chatErr) {
          if (/quotaExceeded|dailyLimitExceeded/i.test(chatErr?.message || '')) {
            ytQuotaPausedUntil = now + QUOTA_BACKOFF_MS;
          }
          if (chatErr.chatEnded) {
            cachedAutoLive = { videoId: '', liveChatId: '', checkedAt: 0 };
            return jsonResponse(
              {
                streamEnded: true,
                waitingForLive: true,
                videoId: '',
                liveChatId: '',
                nextPageToken: '',
                pollingIntervalMillis: 15000,
                messages: [],
                replies: [],
                flaggedTrolls: [],
              },
              200,
              env,
              request
            );
          }
          throw chatErr;
        }

        // On first poll (!pageToken), ignore ancient backlog (> 5 min) while answering
        // recent messages sent during page load/reconnect (capped to the latest 1 on cold start).
        let freshMessages = polled.messages.filter((m) => {
          if (m.id && seenMessageIds.has(m.id)) return false;
          if (!pageToken) {
            const ts = Date.parse(m.publishedAt || '');
            return Number.isFinite(ts) && now - ts <= 300000;
          }
          return true;
        });
        if (!pageToken && freshMessages.length > 1) {
          freshMessages = [freshMessages[freshMessages.length - 1]];
        }
        if (freshMessages.length > 0) {
          lastChatActivityAt = now;
        }
        markSeen(polled.messages);

        const queuedSubs = pendingSubscribers.splice(0, pendingSubscribers.length);
        const allMessages = [...polled.messages, ...queuedSubs];
        const replies = [];
        const flaggedTrolls = [];
        const pollErrors = [];
        if (lastGeminiError.msg && now - lastGeminiError.at < 45000) {
          pollErrors.push(lastGeminiError.msg);
        }

        const safeGenerateReply = async (opts) => {
          try {
            const viewerMemoryContext = buildCompactViewerContext({
              channelId: opts.channelId,
              username: opts.author,
              now,
            });
            const reply = await generateAvatarReply({
              ...opts,
              viewerMemoryContext,
            });
            lastGeminiError = { msg: '', at: 0 };
            return reply;
          } catch (err) {
            const msg = `Gemini: ${err?.message || 'error'}`;
            lastGeminiError = { msg, at: Date.now() };
            pollErrors.push(msg);
            const who = sanitizeUsername(opts.author);
            return {
              spokenText: opts.isSuperchat
                ? `[soft chuckle] Yo ${who}, much love for the Superchat! Appreciate you hanging out in the room tonight.`
                : opts.isSubscriber
                  ? `[soft chuckle] Yo ${who}, big thanks for subscribing and hanging out with us tonight.`
                  : `[soft chuckle] Yo ${who}, I see you in the chat! Appreciate you hanging out tonight.`,
              chatText: `yo ${who}, i see u in chat! appreciate u hanging out tonight`,
              isTroll: false,
              trollReason: '',
              skipReply: false,
            };
          }
        };

        const bigSuperchatUsd = Number(env.BIG_SUPERCHAT_USD || 20);
        const smallRoomMaxViewers = Number(env.SMALL_ROOM_MAX_VIEWERS || 10);
        // When concurrent viewers < 10 (or null during stream ramp-up), every @urbanmasque gets answered
        const isSmallRoom = concurrentViewers === null || concurrentViewers < smallRoomMaxViewers;

        // Sort strictly chronologically (oldest -> newest) so FIFO order is guaranteed
        const byTimeAsc = (a, b) => msgTimestampMs(a, now) - msgTimestampMs(b, now);

        const superchats = freshMessages.filter((m) => m.type === 'superchat').sort(byTimeAsc);
        const subscribers = [
          ...freshMessages.filter((m) => m.type === 'subscriber'),
          ...queuedSubs,
        ].sort(byTimeAsc);
        const regularChats = freshMessages.filter((m) => m.type === 'chat').sort(byTimeAsc);

        // Non-blocking warm-up of Google Sheets Viewer Memory cache (max 1x per 5 min)
        ctx?.waitUntil?.(warmViewerMemory(env));

        const persistMemory = (msg, result, eventType) => {
          if (!result || result.skipReply || !result.spokenText || result.isTroll) return;
          ctx?.waitUntil?.(
            recordViewerInteraction(env, {
              videoId,
              channelId: msg.channelId || '',
              username: msg.author || 'Viewer',
              eventType,
              viewerMessage: msg.text || '',
              avatarReply: result.chatText || result.spokenText || '',
              preferredName: result.preferredName || null,
              memoryUpdate: result.memoryUpdate || null,
              timestamp: msg.publishedAt || new Date().toISOString(),
            })
          );
        };

        // 1) SUPERCHATS (Priority 1, strict FIFO order received)
        for (const sc of superchats) {
          const key = sanitizeUsername(sc.author).toLowerCase();
          const repeatCount = (superchatCounts.get(key) || 0) + 1;
          superchatCounts.set(key, repeatCount);

          const result = await safeGenerateReply({
            apiKey: env.GEMINI_API_KEY,
            model: env.GEMINI_MODEL || 'gemini-flash-latest',
            channelId: sc.channelId || '',
            author: sc.author,
            message: sc.text,
            isSuperchat: true,
            amount: sc.amount,
            repeatCount,
            bigSuperchatUsd,
          });
          if (!result) continue;

          if (result.isTroll) {
            const trollEntry = {
              username: sc.author,
              message: sc.text,
              reason: result.trollReason,
              skipReply: result.skipReply,
            };
            flaggedTrolls.push(trollEntry);
            ctx?.waitUntil?.(logTrollToSheet(env, trollEntry));
          }

          if (!result.skipReply && result.spokenText) {
            persistMemory(sc, result, 'superchat');
            replies.push({
              eventType: 'superchat',
              priority: 1,
              isSuperchat: true,
              isSubscriber: false,
              isMention: false,
              turnToCamera: true,
              useTtsStream: true,
              author: sc.author,
              amount: sc.amount,
              repeatCount,
              originalMessage: sc.text,
              spokenText: result.spokenText,
              chatText: result.chatText || result.spokenText,
              replyText: result.spokenText,
              publishedAt: sc.publishedAt,
            });
          }
        }

        // 2) SUBSCRIBERS / MEMBERS (Priority 2, strict FIFO order received)
        for (const sub of subscribers) {
          const result = await safeGenerateReply({
            apiKey: env.GEMINI_API_KEY,
            model: env.GEMINI_MODEL || 'gemini-flash-latest',
            channelId: sub.channelId || '',
            author: sub.author,
            message: sub.text,
            isSubscriber: true,
            bigSuperchatUsd,
          });
          if (!result) continue;

          if (!result.skipReply && result.spokenText) {
            persistMemory(sub, result, 'subscriber');
            replies.push({
              eventType: 'subscriber',
              priority: 2,
              isSuperchat: false,
              isSubscriber: true,
              isMention: false,
              turnToCamera: true,
              useTtsStream: true,
              author: sub.author,
              amount: sub.amount || 'NEW SUB',
              originalMessage: sub.text,
              spokenText: result.spokenText,
              chatText: result.chatText || result.spokenText,
              replyText: result.spokenText,
              publishedAt: sub.publishedAt,
            });
          }
        }

        // 3) SMALL ROOM (< 10 concurrent viewers): ALL @urbanmasque chatters get a camera-turn reply!
        const handledMentionIds = new Set();
        if (isSmallRoom) {
          const mentions = regularChats.filter((m) => MENTION_REGEX.test(m.text || ''));
          for (const mention of mentions) {
            handledMentionIds.add(mention.id);
            const ts = msgTimestampMs(mention, now);
            const minuteBucket = Math.floor(ts / 60000);
            if (minuteBucket > lastSpokenRegularMinute) {
              lastSpokenRegularMinute = minuteBucket;
            }

            const result = await safeGenerateReply({
              apiKey: env.GEMINI_API_KEY,
              model: env.GEMINI_MODEL || 'gemini-flash-latest',
              channelId: mention.channelId || '',
              author: mention.author,
              message: mention.text,
              isSuperchat: false,
              isMentionSpotlight: true,
              bigSuperchatUsd,
            });
            if (!result) continue;

            if (result.isTroll) {
              const trollEntry = {
                username: mention.author,
                message: mention.text,
                reason: result.trollReason,
                skipReply: result.skipReply,
              };
              flaggedTrolls.push(trollEntry);
              ctx?.waitUntil?.(logTrollToSheet(env, trollEntry));
            }

            if (!result.skipReply && result.spokenText) {
              persistMemory(mention, result, 'mention');
              replies.push({
                eventType: 'mention',
                priority: 3,
                isSuperchat: false,
                isSubscriber: false,
                isMention: true,
                turnToCamera: true,
                useTtsStream: true,
                author: mention.author,
                amount: '@URBANMASQUE',
                originalMessage: mention.text,
                spokenText: result.spokenText,
                chatText: result.chatText || result.spokenText,
                replyText: result.spokenText,
                publishedAt: mention.publishedAt,
              });
            }
          }
        }

        // 4) REGULAR CHAT (Timestamp-based: FIRST message seen per clock minute; ignore 2nd+ in same minute)
        for (const msg of regularChats) {
          if (handledMentionIds.has(msg.id)) continue;
          const ts = msgTimestampMs(msg, now);
          const minuteBucket = Math.floor(ts / 60000);

          if (minuteBucket <= lastSpokenRegularMinute) {
            // Already read a message for this clock minute -> skip
            continue;
          }
          lastSpokenRegularMinute = minuteBucket;

          const isMentionInBusyRoom = MENTION_REGEX.test(msg.text || '');
          const result = await safeGenerateReply({
            apiKey: env.GEMINI_API_KEY,
            model: env.GEMINI_MODEL || 'gemini-flash-latest',
            channelId: msg.channelId || '',
            author: msg.author,
            message: msg.text,
            isSuperchat: false,
            isMentionSpotlight: isMentionInBusyRoom,
            bigSuperchatUsd,
          });
          if (!result) continue;

          if (result.isTroll) {
            const trollEntry = {
              username: msg.author,
              message: msg.text,
              reason: result.trollReason,
              skipReply: result.skipReply,
            };
            flaggedTrolls.push(trollEntry);
            ctx?.waitUntil?.(logTrollToSheet(env, trollEntry));
          }

          if (!result.skipReply && result.spokenText) {
            persistMemory(msg, result, isMentionInBusyRoom ? 'mention' : 'chat');
            replies.push({
              eventType: isMentionInBusyRoom ? 'mention' : 'chat',
              priority: 4,
              isSuperchat: false,
              isSubscriber: false,
              isMention: isMentionInBusyRoom,
              turnToCamera: true,
              useTtsStream: true,
              author: msg.author,
              amount: isMentionInBusyRoom ? '@URBANMASQUE' : null,
              originalMessage: msg.text,
              spokenText: result.spokenText,
              chatText: result.chatText || result.spokenText,
              replyText: result.spokenText,
              publishedAt: msg.publishedAt,
            });
          }
        }

        console.log(
          JSON.stringify({
            tag: 'POLL',
            videoId,
            hadPageToken: Boolean(pageToken),
            polled: polled.messages.length,
            fresh: freshMessages.length,
            viewers: concurrentViewers,
            isSmallRoom,
            replies: replies.length,
            errors: pollErrors,
          })
        );

        return jsonResponse(
          {
            videoId,
            liveChatId,
            nextPageToken: polled.nextPageToken,
            pollingIntervalMillis: Math.min(20000, Math.max(POLL_ACTIVE_MS, getAdaptivePollMs(now))),
            messages: allMessages,
            replies,
            flaggedTrolls,
            pollErrors,
            chatMeta: {
              concurrentViewers,
              isSmallRoom,
              lastSpokenRegularMinute,
              freshCount: freshMessages.length,
            },
          },
          200,
          env,
          request
        );
      } catch (err) {
        console.error('[POLL_500]', err?.stack || err?.message || String(err));
        return jsonResponse({ error: err?.message || 'Poll error' }, 500, env, request);
      }
    }

    // Authenticated smoke-test endpoint to verify Warren's persona + ElevenLabs before going live
    if (url.pathname === '/api/speak-test' && request.method === 'POST') {
      try {
        const body = await request.json();
        const result = await generateAvatarReply({
          apiKey: env.GEMINI_API_KEY,
          model: env.GEMINI_MODEL || 'gemini-flash-latest',
          author: body.author || 'TestViewer',
          message: body.message || 'Love the Low Fidelity Saints mix!',
          isSuperchat: Boolean(body.isSuperchat),
          isSubscriber: Boolean(body.isSubscriber),
          isMentionSpotlight: Boolean(body.isMention || body.isMentionSpotlight),
          amount: body.amount || '$10.00',
          repeatCount: Number(body.repeatCount || 1),
          bigSuperchatUsd: Number(env.BIG_SUPERCHAT_USD || 20),
        });
        if (result.isTroll) {
          ctx?.waitUntil?.(
            logTrollToSheet(env, {
              username: body.author || 'TestViewer',
              message: body.message || '',
              reason: result.trollReason,
              skipReply: result.skipReply,
            })
          );
        }
        let audioBase64 = null;
        let elevenLabsError = null;
        if (!result.skipReply && result.spokenText && body.inlineAudio !== false) {
          try {
            audioBase64 = await synthesizeVoiceBase64({
              apiKey: env.ELEVENLABS_API_KEY,
              voiceId: env.ELEVENLABS_VOICE_ID,
              modelId: env.ELEVENLABS_MODEL_ID || 'eleven_v4',
              text: result.spokenText,
            });
          } catch (ttsErr) {
            elevenLabsError = ttsErr.message || 'ElevenLabs TTS failed';
          }
        }
        return jsonResponse({ ...result, audioBase64, elevenLabsError }, 200, env, request);
      } catch (err) {
        return jsonResponse({ error: err.message || 'Speak test failed' }, 500, env, request);
      }
    }

    return jsonResponse({ error: 'Not found' }, 404, env, request);
  },
};
