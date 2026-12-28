/**
 * YouTube Data API v3 Live Chat, Superchat, Concurrent Viewer & Auto-Detect Live Stream helper.
 * Read-only API key only.
 */
const YT_BASE = 'https://www.googleapis.com/youtube/v3';

export async function getLiveStreamMeta(videoId, apiKey) {
  const url = `${YT_BASE}/videos?part=snippet,liveStreamingDetails&id=${encodeURIComponent(
    videoId
  )}&key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`YouTube videos.list failed (${res.status})`);
  }
  const data = await res.json();
  const item = data?.items?.[0] || {};
  const details = item.liveStreamingDetails || {};
  const liveChatId = details.activeLiveChatId || '';
  const channelId = item.snippet?.channelId || '';
  const rawViewers = details.concurrentViewers;
  const concurrentViewers =
    rawViewers !== undefined && rawViewers !== null && rawViewers !== ''
      ? Number(rawViewers)
      : null;

  return { liveChatId, channelId, concurrentViewers };
}

/**
 * Resolves the YouTube Channel ID (UC...) once using:
 *   1) Explicit YOUTUBE_CHANNEL_ID
 *   2) YOUTUBE_CHANNEL_HANDLE via channels?forHandle=... (1 quota unit)
 *   3) SEED_VIDEO_ID (any past/current video from your channel) via videos?part=snippet (1 quota unit)
 */
export async function resolveChannelId({ channelId, channelHandle, seedVideoId, apiKey }) {
  if (channelId && String(channelId).trim()) {
    return String(channelId).trim();
  }
  if (channelHandle && String(channelHandle).trim()) {
    const cleanHandle = String(channelHandle).trim().replace(/^@/, '');
    const url = `${YT_BASE}/channels?part=id&forHandle=${encodeURIComponent(
      cleanHandle
    )}&key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url);
    if (res.ok) {
      const data = await res.json();
      const id = data?.items?.[0]?.id;
      if (id) return id;
    }
  }
  if (seedVideoId && String(seedVideoId).trim()) {
    const meta = await getLiveStreamMeta(String(seedVideoId).trim(), apiKey);
    if (meta.channelId) return meta.channelId;
  }
  return '';
}

/**
 * Finds the currently active live broadcast videoId for a YouTube channel.
 * Note: search.list costs 100 quota units, so callers MUST cache the result and only
 * invoke this at startup or when a previous liveChatId ends.
 */
export async function findActiveLiveVideoId(channelId, apiKey) {
  if (!channelId) return '';
  const url = `${YT_BASE}/search?part=id&channelId=${encodeURIComponent(
    channelId
  )}&eventType=live&type=video&order=date&maxResults=1&key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`YouTube search.list failed (${res.status})`);
  }
  const data = await res.json();
  return data?.items?.[0]?.id?.videoId || '';
}

export async function resolveLiveChatId(videoId, apiKey) {
  const { liveChatId } = await getLiveStreamMeta(videoId, apiKey);
  if (!liveChatId) {
    throw new Error('No activeLiveChatId found for that videoId (is the stream live?)');
  }
  return liveChatId;
}

export async function pollLiveChat({ liveChatId, pageToken, apiKey }) {
  const qs = new URLSearchParams({
    liveChatId,
    part: 'snippet,authorDetails',
    maxResults: '50',
    key: apiKey,
  });
  if (pageToken) qs.set('pageToken', pageToken);

  const res = await fetch(`${YT_BASE}/liveChat/messages?${qs.toString()}`);
  if (!res.ok) {
    const detail = (await res.text().catch(() => '')).slice(0, 200);
    const err = new Error(`YouTube liveChatMessages.list failed (${res.status}): ${detail}`);
    err.status = res.status;
    err.chatEnded =
      (res.status === 404 || /liveChatEnded|liveChatNotFound|liveChatDisabled/i.test(detail)) &&
      !/quotaExceeded|rateLimitExceeded/i.test(detail);
    throw err;
  }
  const data = await res.json();

  const messages = (data.items || [])
    .map((item) => {
      const snippet = item.snippet || {};
      const author = item.authorDetails?.displayName || 'Viewer';
      const type = snippet.type;

      if (type === 'superChatEvent' || type === 'superStickerEvent') {
        const sc = snippet.superChatDetails || snippet.superStickerDetails || {};
        return {
          id: item.id,
          author,
          text: sc.userComment || snippet.displayMessage || 'Sent a Superchat!',
          amount: sc.amountDisplayString || '$5.00',
          type: 'superchat',
          publishedAt: snippet.publishedAt,
        };
      }

      if (
        type === 'newSponsorEvent' ||
        type === 'memberMilestoneChatEvent' ||
        type === 'membershipGiftingEvent'
      ) {
        const detail =
          snippet.newSponsorDetails ||
          snippet.memberMilestoneChatDetails ||
          snippet.membershipGiftingDetails ||
          {};
        return {
          id: item.id,
          author,
          text:
            detail.userComment ||
            snippet.displayMessage ||
            'Just joined as a new member/subscriber!',
          amount: 'NEW MEMBER',
          type: 'subscriber',
          publishedAt: snippet.publishedAt,
        };
      }

      if (type === 'textMessageEvent') {
        return {
          id: item.id,
          author,
          text: snippet.displayMessage || '',
          amount: null,
          type: 'chat',
          publishedAt: snippet.publishedAt,
        };
      }

      return null;
    })
    .filter(Boolean);

  return {
    messages,
    nextPageToken: data.nextPageToken || '',
    pollingIntervalMillis: data.pollingIntervalMillis || 6000,
  };
}
