import * as THREE from 'three';

/**
 * Secondary 9:16 Vertical Monitor displaying live YouTube Chat, pinned Superchats,
 * Warren's AI replies, cyberpunk 9:16 wallpaper backdrop, and UrbanMasque crest logo.
 */
export class ChatMonitor9x16 {
  constructor(width = 0.28, height = 0.495) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 540;
    this.canvas.height = 960;
    this.ctx = this.canvas.getContext('2d');

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;

    this.material = new THREE.MeshBasicMaterial({
      map: this.texture,
      toneMapped: false,
    });

    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), this.material);
    this.mesh.name = 'VerticalChatMonitorScreen';

    this.wallpaperImg = null;
    this.logoImg = null;
    this._loadBrandImages();

    this.messages = [
      {
        id: 'system-welcome',
        author: 'System',
        text: 'Welcome to UrbanMasque Lo-Fi Radio. Superchats, new subs & @urbanmasque shoutouts trigger live replies!',
        type: 'system',
      },
    ];
    this.seenIds = new Set(['system-welcome']);
    this.pinnedSuperchat = null;
    this.pinnedUntil = 0;
    this.statusText = 'CHILL · LISTENING';
    this.trackLabel = 'Low Fidelity Saints';
    this.dirty = true;
  }

  _loadBrandImages() {
    const wp = new Image();
    wp.onload = () => {
      this.wallpaperImg = wp;
      this.dirty = true;
    };
    wp.src = './textures/9x16background_wallpaper_by_urbanmasque.jpg';

    const logo = new Image();
    logo.onload = () => {
      this.logoImg = logo;
      this.dirty = true;
    };
    logo.src = './textures/logo_by_urbanmasque.png';
  }

  addMessage({ id = null, author, text, type = 'chat', amount = null }) {
    if (id) {
      if (this.seenIds.has(id)) return;
      this.seenIds.add(id);
      if (this.seenIds.size > 400) {
        const first = this.seenIds.values().next().value;
        this.seenIds.delete(first);
      }
    }

    const isMention = type === 'chat' && /@urbanmasque(?:\.?tv)?\b/i.test(String(text || ''));
    const normalizedType = isMention ? 'mention' : type;

    this.messages.push({ id, author, text, type: normalizedType, amount });
    if (this.messages.length > 30) {
      this.messages.shift();
    }
    if (normalizedType === 'superchat') {
      this.pinnedSuperchat = { author, text, amount: amount || '$5.00', kind: 'superchat' };
      this.pinnedUntil = performance.now() + 14000;
    } else if (normalizedType === 'subscriber') {
      this.pinnedSuperchat = {
        author,
        text: text || 'Just subscribed to the channel!',
        amount: 'NEW SUB',
        kind: 'subscriber',
      };
      this.pinnedUntil = performance.now() + 14000;
    } else if (normalizedType === 'mention') {
      this.pinnedSuperchat = {
        author,
        text,
        amount: '@URBANMASQUE',
        kind: 'mention',
      };
      this.pinnedUntil = performance.now() + 12000;
    }
    this.dirty = true;
  }

  setStatus(statusText) {
    this.statusText = statusText;
    this.dirty = true;
  }

  setTrack(trackLabel) {
    this.trackLabel = trackLabel;
    this.dirty = true;
  }

  update() {
    if (this.pinnedSuperchat && performance.now() > this.pinnedUntil) {
      this.pinnedSuperchat = null;
      this.dirty = true;
    }
    if (!this.dirty) return;
    this.dirty = false;
    this._redraw();
  }

  _redraw() {
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;

    // Background: Warren's 9:16 cyberpunk wallpaper dimmed cleanly for crisp chat contrast
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#0a0816');
    bg.addColorStop(1, '#130c26');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    if (this.wallpaperImg) {
      ctx.save();
      ctx.filter = 'saturate(150%) brightness(125%)';
      ctx.globalAlpha = 0.62;
      const iw = this.wallpaperImg.width;
      const ih = this.wallpaperImg.height;
      const scale = Math.max(w / iw, h / ih);
      const dw = iw * scale;
      const dh = ih * scale;
      ctx.drawImage(this.wallpaperImg, (w - dw) * 0.5, (h - dh) * 0.5, dw, dh);
      ctx.restore();

      // Lighter dark glass veil so boosted cyberpunk wallpaper stays vivid behind crisp chat bubbles
      ctx.fillStyle = 'rgba(8, 6, 18, 0.26)';
      ctx.fillRect(0, 0, w, h);
    }

    // Header bar
    ctx.fillStyle = 'rgba(18, 12, 36, 0.86)';
    ctx.fillRect(0, 0, w, 82);
    ctx.fillStyle = '#ff4b7d';
    ctx.beginPath();
    ctx.arc(32, 41, 9, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 24px "Segoe UI", sans-serif';
    ctx.fillText('LIVE CHAT', 54, 49);

    if (this.logoImg) {
      ctx.drawImage(this.logoImg, w - 72, 11, 58, 58);
    } else {
      ctx.fillStyle = '#8ceeff';
      ctx.font = '600 17px "Segoe UI", sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText('URBANMASQUE', w - 24, 47);
      ctx.textAlign = 'left';
    }

    let y = 100;

    // Pinned Superchat / New Subscriber highlight card
    if (this.pinnedSuperchat) {
      const isSub = this.pinnedSuperchat.kind === 'subscriber';
      const cardGrad = ctx.createLinearGradient(20, y, w - 20, y + 128);
      if (isSub) {
        cardGrad.addColorStop(0, 'rgba(16, 185, 129, 0.94)');
        cardGrad.addColorStop(1, 'rgba(14, 165, 233, 0.94)');
      } else {
        cardGrad.addColorStop(0, 'rgba(168, 42, 255, 0.94)');
        cardGrad.addColorStop(1, 'rgba(18, 169, 222, 0.94)');
      }
      this._roundRect(ctx, 20, y, w - 40, 128, 16, cardGrad);

      ctx.fillStyle = '#ffffff';
      ctx.font = '700 22px "Segoe UI", sans-serif';
      ctx.fillText(`${isSub ? '🎉' : '⚡'} ${this.pinnedSuperchat.author}`, 38, y + 36);

      ctx.textAlign = 'right';
      ctx.fillStyle = isSub ? '#d1fae5' : '#fff08a';
      ctx.fillText(this.pinnedSuperchat.amount, w - 38, y + 36);
      ctx.textAlign = 'left';

      ctx.fillStyle = '#ffffff';
      ctx.font = '500 20px "Segoe UI", sans-serif';
      const lines = this._wrapText(ctx, this.pinnedSuperchat.text, w - 76, 3);
      lines.forEach((line, idx) => ctx.fillText(line, 38, y + 68 + idx * 25));

      y += 146;
    }

    // Auto-scrolling chat messages: measure newest -> oldest so the latest messages
    // are ALWAYS visible (never cut off at the bottom when chat fills the screen).
    const maxY = h - 98;
    const availH = Math.max(0, maxY - y);
    ctx.font = '500 20px "Segoe UI", sans-serif';

    const measured = [];
    let usedH = 0;
    for (let i = this.messages.length - 1; i >= 0; i--) {
      const msg = this.messages[i];
      const wrapped = this._wrapText(ctx, msg.text, w - 76, 3);
      const boxH = 44 + wrapped.length * 24;
      const needed = boxH + (measured.length > 0 ? 12 : 0);
      if (usedH + needed > availH) break;
      measured.unshift({ msg, wrapped, boxH });
      usedH += needed;
    }

    for (const { msg, wrapped, boxH } of measured) {
      const isAvatar = msg.type === 'avatar';
      const isSuper = msg.type === 'superchat';
      const isSub = msg.type === 'subscriber';
      const isMention = msg.type === 'mention';
      const bubbleFill = isSuper
        ? 'rgba(182, 54, 255, 0.56)'
        : isSub
          ? 'rgba(16, 185, 129, 0.52)'
          : isMention
            ? 'rgba(148, 56, 255, 0.46)'
            : isAvatar
              ? 'rgba(16, 152, 205, 0.44)'
              : 'rgba(12, 10, 24, 0.72)';

      this._roundRect(ctx, 20, y, w - 40, boxH, 12, bubbleFill);

      ctx.font = '700 19px "Segoe UI", sans-serif';
      ctx.fillStyle = isAvatar
        ? '#5ef2ff'
        : isSuper || isMention
          ? '#ffdf73'
          : isSub
            ? '#86efac'
            : '#d5a8ff';
      const label = isSuper
        ? `⚡ ${msg.author} (${msg.amount || '$5'})`
        : isSub
          ? `🎉 ${msg.author} · NEW SUB`
          : isMention
            ? `⚡ ${msg.author}`
            : msg.author;
      ctx.fillText(label, 36, y + 28);

      ctx.font = '500 20px "Segoe UI", sans-serif';
      ctx.fillStyle = '#f2ebff';
      wrapped.forEach((line, idx) => ctx.fillText(line, 36, y + 54 + idx * 24));

      y += boxH + 12;
    }

    // Bottom status bar
    ctx.fillStyle = 'rgba(8, 6, 18, 0.85)';
    ctx.fillRect(0, h - 84, w, 84);
    ctx.fillStyle = '#6cecff';
    ctx.font = '700 17px "Segoe UI", sans-serif';
    ctx.fillText(`● ${this.statusText}`, 24, h - 50);
    ctx.fillStyle = '#c5b8de';
    ctx.font = '500 16px "Segoe UI", sans-serif';
    ctx.fillText(`♪ ${this.trackLabel.slice(0, 40)}`, 24, h - 22);

    this.texture.needsUpdate = true;
  }

  _roundRect(ctx, x, y, w, h, r, fill) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }

  _wrapText(ctx, text, maxWidth, maxLines) {
    const words = String(text || '').split(/\s+/);
    const lines = [];
    let current = '';
    for (const word of words) {
      const test = current ? `${current} ${word}` : word;
      if (ctx.measureText(test).width > maxWidth && current) {
        lines.push(current);
        current = word;
        if (lines.length >= maxLines) break;
      } else {
        current = test;
      }
    }
    if (current && lines.length < maxLines) lines.push(current);
    return lines;
  }
}
