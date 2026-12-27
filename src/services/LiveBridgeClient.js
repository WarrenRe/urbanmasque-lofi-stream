/**
 * Connects the 3D frontend to the Cloudflare Worker in Live Mode (?mode=live).
 * Polls GET /api/poll on YouTube's recommended interval, streams incoming chat
 * messages onto the 9:16 monitor, and queues Superchat / 5-min cooldown replies
 * with ElevenLabs audio + avatar camera-turn state changes.
 */
export class LiveBridgeClient {
  constructor({ workerUrl, token, videoId, onChatMessage, onAvatarSpeak, onStatus }) {
    this.workerUrl = (workerUrl || '').replace(/\/$/, '');
    this.token = token || '';
    this.videoId = videoId || '';
    this.onChatMessage = onChatMessage;
    this.onAvatarSpeak = onAvatarSpeak;
    this.onStatus = onStatus;

    this.nextPageToken = '';
    this.liveChatId = '';
    this.running = false;
    this.timer = null;
    this.speakQueue = [];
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
        throw new Error(`Worker HTTP ${res.status}`);
      }

      const data = await res.json();
      if (data.liveChatId) this.liveChatId = data.liveChatId;
      if (data.nextPageToken) this.nextPageToken = data.nextPageToken;
      if (data.pollingIntervalMillis) {
        nextDelayMs = Math.max(4000, Math.min(20000, data.pollingIntervalMillis));
      }

      this.onStatus?.('LIVE · WATCHING CHAT');

      for (const msg of data.messages || []) {
        this.onChatMessage?.(msg);
      }

      // Priority: Superchats, New Subscribers, & slow-chat @urbanmasque mentions first
      for (const reply of data.replies || []) {
        if (
          reply.isSuperchat ||
          reply.isSubscriber ||
          reply.isMention ||
          reply.turnToCamera ||
          reply.eventType === 'subscriber' ||
          reply.eventType === 'mention'
        ) {
          this.speakQueue.unshift(reply);
        } else {
          this.speakQueue.push(reply);
        }
      }
      this._drainSpeakQueue();
    } catch (err) {
      console.warn('[LiveBridgeClient] Poll error:', err.message);
      this.onStatus?.(`LIVE · RETRY (${String(err.message || 'error').slice(0, 26)})`);
      nextDelayMs = 10000;
    }

    if (this.running) {
      this.timer = setTimeout(() => this._pollOnce(), nextDelayMs);
    }
  }

  async _drainSpeakQueue() {
    if (this.isSpeaking || this.speakQueue.length === 0) return;
    this.isSpeaking = true;

    while (this.speakQueue.length > 0) {
      const item = this.speakQueue.shift();
      await this.onAvatarSpeak?.(item);
    }

    this.isSpeaking = false;
  }
}
