import * as THREE from 'three';

/**
 * Primary 16:9 Monitor Screen Controller.
 *
 * - Live OBS Mode (`cutoutMode = true`): Punches a pixel-perfect transparent alpha
 *   window strictly through the WebGL canvas on the 16:9 screen plane (respecting
 *   depth occlusion so the avatar, headphones, and boom mic stay solid in front of
 *   the live midjourney.tv Browser Source layered underneath in OBS).
 * - Demo Mode (`cutoutMode = false`): Displays a stylized generative neon visual
 *   reel simulating midjourney.tv with zero external CORS requests.
 */
export class MonitorCutout {
  constructor(width = 0.72, height = 0.405) {
    this.width = width;
    this.height = height;
    this.cutoutMode = false;

    this.canvas = document.createElement('canvas');
    this.canvas.width = 640;
    this.canvas.height = 360;
    this.ctx = this.canvas.getContext('2d');

    this.demoTexture = new THREE.CanvasTexture(this.canvas);
    this.demoTexture.colorSpace = THREE.SRGBColorSpace;

    this.demoMaterial = new THREE.MeshBasicMaterial({
      map: this.demoTexture,
      toneMapped: false,
    });

    // Alpha-punch material: overwrites framebuffer pixels with RGBA(0,0,0,0)
    // wherever this plane passes the depth test (drawn after room/avatar).
    this.cutoutMaterial = new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.0,
      depthTest: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.ZeroFactor,
      blendDst: THREE.ZeroFactor,
      blendEquationAlpha: THREE.AddEquation,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.ZeroFactor,
    });

    const geom = new THREE.PlaneGeometry(width, height);
    this.mesh = new THREE.Mesh(geom, this.demoMaterial);
    this.mesh.name = 'PrimaryMonitorScreen';
    // Render cutout at order 2 (strictly AFTER opaque room/desk/bezel at 0, strictly BEFORE foreground props like Blue Yeti mic at 30)
    this.mesh.renderOrder = 2;
  }

  setCutoutMode(enabled) {
    this.cutoutMode = Boolean(enabled);
    this.mesh.material = this.cutoutMode ? this.cutoutMaterial : this.demoMaterial;
    document.body.classList.toggle('demo-backdrop', !this.cutoutMode);
  }

  update(elapsed, beatEnergy = 0) {
    if (this.cutoutMode) return;

    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;

    // Dreamy Midjourney-inspired generative neon cityscape / aurora gradient
    const g = ctx.createLinearGradient(0, 0, w, h);
    const shift = Math.sin(elapsed * 0.25) * 20;
    g.addColorStop(0, `hsl(${265 + shift}, 65%, 14%)`);
    g.addColorStop(0.55, `hsl(${305 + shift}, 72%, 22%)`);
    g.addColorStop(1, `hsl(${195 + shift}, 80%, 18%)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // Floating surreal luminous orbs (audio-reactive)
    for (let i = 0; i < 6; i++) {
      const x = w * (0.15 + 0.7 * ((Math.sin(elapsed * (0.28 + i * 0.07) + i * 1.7) + 1) / 2));
      const y = h * (0.2 + 0.55 * ((Math.cos(elapsed * (0.22 + i * 0.05) + i * 2.1) + 1) / 2));
      const r = 46 + i * 14 + beatEnergy * 36;
      const orb = ctx.createRadialGradient(x, y, 4, x, y, r);
      orb.addColorStop(0, i % 2 === 0 ? 'rgba(92, 238, 255, 0.55)' : 'rgba(255, 92, 224, 0.52)');
      orb.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = orb;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Brutalist cyberpunk horizon silhouette
    ctx.fillStyle = 'rgba(12, 8, 24, 0.75)';
    for (let b = 0; b < 14; b++) {
      const bw = w / 14 + 4;
      const bh = 55 + ((b * 37) % 95) + Math.sin(elapsed * 0.4 + b) * 6;
      ctx.fillRect(b * (w / 14), h - bh, bw, bh);
    }

    // Subtle midjourney.tv Demo watermark
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    ctx.font = '600 13px "Segoe UI", sans-serif';
    ctx.fillText('midjourney.tv  ·  DEMO VISUAL REEL (OBS LIVE = TRANSPARENT CUTOUT)', 18, 26);

    this.demoTexture.needsUpdate = true;
  }
}
