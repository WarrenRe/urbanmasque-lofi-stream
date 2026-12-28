/**
 * Connects the 3D frontend to the Cloudflare Worker in Live Mode (?mode=live).
 * Polls GET /api/poll on YouTube's recommended interval, streams incoming chat
 * messages onto the 9:16 monitor, and manages strict FIFO priority queues:
 *   1) Superchats (FIFO in exact order received)
 *   2) New Subscribers / Members (FIFO)
 *   3) Small-room (<10 viewers) @urbanmasque mentions (FIFO)
 *   4) Regular 1-per-minute timestamped chat replies (FIFO, runs when priority queues are empty)
 */
export class LiveBridgeClient {
  constructor({ workerUrl, token, videoId, onChatMessage, onAvatarSpeak, onStatus }) {
    this.workerUrl = (workerUrl || '').replace(/\/$/, '');
    this.token = token || '';
    this.pinnedVideoId = videoId || '';
    this.videoId = videoId || '';
    this.onChatMessage = onChatMessage;
    this.onAvatarSpeak = onAvatarSpeak;
    this.onStatus = onStatus;

    this.nextPageToken = '';
    this.liveChatId = '';
    this.running = false;
    this.timer = null;

    // Separate strict-FIFO queues so Superchats & Subscribers ALWAYS play in exact arrival order
    this.superchatQueue = [];
    this.subscriberQueue = [];
    this.mentionQueue = [];
    this.regularQueue = [];
    this.isSpeaking = false;
  }

  start() {
    if (!this.workerUrl || !this.token) {
      this.onStatus?.('LIVE CONFIG MISSING (worker / token)');
      return;
    }
    this.running = true;
    this.onStatus?.('LIVE · CONNECTING TO YOUTUBE');
    this._pollOnce();
  }

  stop() {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
  }

  async _pollOnce() {
    if (!this.running) return;
    let nextDelayMs = 6000;

    try {
      const qs = new URLSearchParams();
      if (this.videoId) qs.set('videoId', this.videoId);
      if (this.liveChatId) qs.set('liveChatId', this.liveChatId);
      if (this.nextPageToken) qs.set('pageToken', this.nextPageToken);

      const res = await fetch(`${this.workerUrl}/api/poll?${qs.toString()}`, {
        headers: {
          Authorization: `Bearer ${this.token}`,
        },
      });

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || `Worker HTTP ${res.status}`);
      }

      const data = await res.json();
      if (data.streamEnded && !this.pinnedVideoId) {
        this.videoId = '';
        this.liveChatId = '';
        this.nextPageToken = '';
      }
      if (data.waitingForLive) {
        this.onStatus?.('LIVE · WAITING FOR YOUTUBE STREAM...');
        nextDelayMs = Math.max(10000, Math.min(30000, data.pollingIntervalMillis || 20000));
        if (this.running) {
          this.timer = setTimeout(() => this._pollOnce(), nextDelayMs);
        }
        return;
      }
      if (data.videoId && !this.videoId) this.videoId = data.videoId;
      if (data.liveChatId) this.liveChatId = data.liveChatId;
      if (data.nextPageToken) this.nextPageToken = data.nextPageToken;
      if (data.pollingIntervalMillis) {
        nextDelayMs = Math.max(4000, Math.min(20000, data.pollingIntervalMillis));
      }

      const viewers = data.chatMeta?.concurrentViewers;
      const viewerLabel = Number.isFinite(viewers) ? ` · ${viewers} WATCHING` : '';
      if ((data.messages?.length || 0) > 0 || (data.replies?.length || 0) > 0 || data.pollErrors?.length) {
        console.info('[LiveBridge]', {
          msgs: data.messages?.length || 0,
          fresh: data.chatMeta?.freshCount ?? null,
          replies: data.replies?.length || 0,
          viewers,
          errors: data.pollErrors || [],
        });
      }
      if (data.pollErrors?.length) {
        this.onStatus?.(`LIVE · ${String(data.pollErrors[0]).slice(0, 34)}`);
      } else {
        this.onStatus?.(`LIVE · WATCHING CHAT${viewerLabel}`);
      }

      for (const msg of data.messages || []) {
        this.onChatMessage?.(msg);
      }

      // Enqueue into strict FIFO priority tiers (never reverse arrival order!)
      for (const reply of data.replies || []) {
        const enriched = {
          ...reply,
          streamWorkerUrl: this.workerUrl,
          streamToken: this.token,
        };
        if (reply.isSuperchat || reply.eventType === 'superchat') {
          this.superchatQueue.push(enriched);
        } else if (reply.isSubscriber || reply.eventType === 'subscriber') {
          this.subscriberQueue.push(enriched);
        } else if (reply.isMention || reply.eventType === 'mention') {
          this.mentionQueue.push(enriched);
        } else {
          // Keep at most 2 pending regular chats so backlog never goes stale
          this.regularQueue.push(enriched);
          if (this.regularQueue.length > 2) this.regularQueue.shift();
        }
      }
      this._drainSpeakQueue();
    } catch (err) {
      console.warn('[LiveBridgeClient] Poll error:', err.message);
      this.onStatus?.(`LIVE · RETRY (${String(err.message || 'error').slice(0, 38)})`);
      nextDelayMs = 10000;
    }

    if (this.running) {
      this.timer = setTimeout(() => this._pollOnce(), nextDelayMs);
    }
  }

  _dequeueNext() {
    if (this.superchatQueue.length > 0) return this.superchatQueue.shift();
    if (this.subscriberQueue.length > 0) return this.subscriberQueue.shift();
    if (this.mentionQueue.length > 0) return this.mentionQueue.shift();
    if (this.regularQueue.length > 0) return this.regularQueue.shift();
    return null;
  }

  async _drainSpeakQueue() {
    if (this.isSpeaking) return;
    this.isSpeaking = true;

    try {
      let next = this._dequeueNext();
      while (next) {
        await this.onAvatarSpeak?.(next);
        next = this._dequeueNext();
      }
    } finally {
      this.isSpeaking = false;
    }
  }
}
