/**
 * YouTube Data API v3 Live Chat, Superchat & Concurrent Viewer poller (read-only API key).
 */
const YT_BASE = 'https://www.googleapis.com/youtube/v3';

export async function getLiveStreamMeta(videoId, apiKey) {
  const url = `${YT_BASE}/videos?part=liveStreamingDetails&id=${encodeURIComponent(
    videoId
  )}&key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`YouTube videos.list failed (${res.status})`);
  }
  const data = await res.json();
  const details = data?.items?.[0]?.liveStreamingDetails || {};
  const liveChatId = details.activeLiveChatId || '';
  const rawViewers = details.concurrentViewers;
  const concurrentViewers =
    rawViewers !== undefined && rawViewers !== null && rawViewers !== ''
      ? Number(rawViewers)
      : null;

  return { liveChatId, concurrentViewers };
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
    throw new Error(`YouTube liveChatMessages.list failed (${res.status})`);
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
