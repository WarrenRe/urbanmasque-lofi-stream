import { resolveLiveChatId, pollLiveChat } from './youtube.js';
import { generateAvatarReply, sanitizeUsername } from './brain.js';
import { synthesizeVoiceBase64 } from './elevenlabs.js';

// Per-isolate state for 5-min regular-chat cooldown, repeat Superchat tracking & subscriber webhook queue
let lastRegularVoiceAt = 0;
const superchatCounts = new Map();
const pendingSubscribers = [];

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
  if (!env.STREAM_ACCESS_TOKEN) return false;
  const auth = request.headers.get('Authorization') || '';
  return auth === `Bearer ${env.STREAM_ACCESS_TOKEN}`;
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
          cooldownMs: Number(env.REGULAR_CHAT_COOLDOWN_MS || 300000),
          bigSuperchatUsd: Number(env.BIG_SUPERCHAT_USD || 20),
          trollSheetConfigured: Boolean(env.TROLL_WEBHOOK_URL),
        },
        200,
        env
      );
    }

    if (!isAuthorized(request, env)) {
      return jsonResponse({ error: 'Unauthorized stream token' }, 401, env);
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
        return jsonResponse({ ok: true, queued: pendingSubscribers.length }, 200, env);
      } catch (err) {
        return jsonResponse({ error: err.message || 'Invalid subscriber payload' }, 400, env);
      }
    }

    if (url.pathname === '/api/poll' && request.method === 'GET') {
      try {
        const videoId = url.searchParams.get('videoId') || '';
        let liveChatId = url.searchParams.get('liveChatId') || '';
        const pageToken = url.searchParams.get('pageToken') || '';

        if (!liveChatId) {
          if (!videoId) {
            return jsonResponse({ error: 'Provide videoId or liveChatId' }, 400, env);
          }
          liveChatId = await resolveLiveChatId(videoId, env.YOUTUBE_API_KEY);
        }

        const polled = await pollLiveChat({
          liveChatId,
          pageToken,
          apiKey: env.YOUTUBE_API_KEY,
        });

        const queuedSubs = pendingSubscribers.splice(0, pendingSubscribers.length);
        const allMessages = [...polled.messages, ...queuedSubs];
        const replies = [];
        const flaggedTrolls = [];
        const bigSuperchatUsd = Number(env.BIG_SUPERCHAT_USD || 20);

        // Skip historical chat backlog on the first poll, while still announcing queued webhook subs
        if (pageToken || queuedSubs.length > 0) {
          const superchats = pageToken ? polled.messages.filter((m) => m.type === 'superchat') : [];
          const subscribers = [
            ...(pageToken ? polled.messages.filter((m) => m.type === 'subscriber') : []),
            ...queuedSubs,
          ];
          const regularChats = pageToken ? polled.messages.filter((m) => m.type === 'chat') : [];
          const cooldownMs = Number(env.REGULAR_CHAT_COOLDOWN_MS || 300000);
          const now = Date.now();

          // 1) Process EVERY Superchat immediately (tracking repeat senders & $20+ hype tier)
          for (const sc of superchats) {
            const key = sanitizeUsername(sc.author).toLowerCase();
            const repeatCount = (superchatCounts.get(key) || 0) + 1;
            superchatCounts.set(key, repeatCount);

            const result = await generateAvatarReply({
              apiKey: env.GEMINI_API_KEY,
              model: env.GEMINI_MODEL || 'gemini-2.5-flash',
              author: sc.author,
              message: sc.text,
              isSuperchat: true,
              amount: sc.amount,
              repeatCount,
              bigSuperchatUsd,
            });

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
              const audioBase64 = await synthesizeVoiceBase64({
                apiKey: env.ELEVENLABS_API_KEY,
                voiceId: env.ELEVENLABS_VOICE_ID,
                modelId: env.ELEVENLABS_MODEL_ID || 'eleven_flash_v2_5',
                text: result.spokenText,
              }).catch(() => null);

              replies.push({
                eventType: 'superchat',
                isSuperchat: true,
                isSubscriber: false,
                author: sc.author,
                amount: sc.amount,
                repeatCount,
                originalMessage: sc.text,
                spokenText: result.spokenText,
                chatText: result.chatText || result.spokenText,
                replyText: result.spokenText,
                audioBase64,
              });
            }
          }

          // 2) Welcome EVERY New Subscriber / Member warmly (zero pressure, genuine appreciation)
          for (const sub of subscribers) {
            const result = await generateAvatarReply({
              apiKey: env.GEMINI_API_KEY,
              model: env.GEMINI_MODEL || 'gemini-2.5-flash',
              author: sub.author,
              message: sub.text,
              isSubscriber: true,
              bigSuperchatUsd,
            });

            if (!result.skipReply && result.spokenText) {
              const audioBase64 = await synthesizeVoiceBase64({
                apiKey: env.ELEVENLABS_API_KEY,
                voiceId: env.ELEVENLABS_VOICE_ID,
                modelId: env.ELEVENLABS_MODEL_ID || 'eleven_flash_v2_5',
                text: result.spokenText,
              }).catch(() => null);

              replies.push({
                eventType: 'subscriber',
                isSuperchat: false,
                isSubscriber: true,
                author: sub.author,
                amount: sub.amount || 'NEW SUB',
                originalMessage: sub.text,
                spokenText: result.spokenText,
                chatText: result.chatText || result.spokenText,
                replyText: result.spokenText,
                audioBase64,
              });
            }
          }

          // 3) Voice at most ONE regular chat message every ~5 minutes (if no Superchat/Sub just fired)
          if (
            superchats.length === 0 &&
            subscribers.length === 0 &&
            regularChats.length > 0 &&
            now - lastRegularVoiceAt >= cooldownMs
          ) {
            const chosen = regularChats[regularChats.length - 1];
            lastRegularVoiceAt = now;

            const result = await generateAvatarReply({
              apiKey: env.GEMINI_API_KEY,
              model: env.GEMINI_MODEL || 'gemini-2.5-flash',
              author: chosen.author,
              message: chosen.text,
              isSuperchat: false,
              bigSuperchatUsd,
            });

            if (result.isTroll) {
              const trollEntry = {
                username: chosen.author,
                message: chosen.text,
                reason: result.trollReason,
                skipReply: result.skipReply,
              };
              flaggedTrolls.push(trollEntry);
              ctx?.waitUntil?.(logTrollToSheet(env, trollEntry));
            }

            if (!result.skipReply && result.spokenText) {
              const audioBase64 = await synthesizeVoiceBase64({
                apiKey: env.ELEVENLABS_API_KEY,
                voiceId: env.ELEVENLABS_VOICE_ID,
                modelId: env.ELEVENLABS_MODEL_ID || 'eleven_flash_v2_5',
                text: result.spokenText,
              }).catch(() => null);

              replies.push({
                eventType: 'chat',
                isSuperchat: false,
                isSubscriber: false,
                author: chosen.author,
                amount: null,
                originalMessage: chosen.text,
                spokenText: result.spokenText,
                chatText: result.chatText || result.spokenText,
                replyText: result.spokenText,
                audioBase64,
              });
            }
          }
        }

        return jsonResponse(
          {
            liveChatId,
            nextPageToken: polled.nextPageToken,
            pollingIntervalMillis: polled.pollingIntervalMillis,
            messages: allMessages,
            replies,
            flaggedTrolls,
          },
          200,
          env
        );
      } catch (err) {
        return jsonResponse({ error: err.message || 'Poll error' }, 500, env);
      }
    }

    // Authenticated smoke-test endpoint to verify Warren's persona + ElevenLabs before going live
    if (url.pathname === '/api/speak-test' && request.method === 'POST') {
      try {
        const body = await request.json();
        const result = await generateAvatarReply({
          apiKey: env.GEMINI_API_KEY,
          model: env.GEMINI_MODEL || 'gemini-2.5-flash',
          author: body.author || 'TestViewer',
          message: body.message || 'Love the Low Fidelity Saints mix!',
          isSuperchat: Boolean(body.isSuperchat),
          isSubscriber: Boolean(body.isSubscriber),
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
        if (!result.skipReply && result.spokenText) {
          try {
            audioBase64 = await synthesizeVoiceBase64({
              apiKey: env.ELEVENLABS_API_KEY,
              voiceId: env.ELEVENLABS_VOICE_ID,
              modelId: env.ELEVENLABS_MODEL_ID || 'eleven_flash_v2_5',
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

    return jsonResponse({ error: 'Not found' }, 404, env);
  },
};
