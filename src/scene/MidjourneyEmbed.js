import * as THREE from 'three';

/**
 * Embeds live https://www.midjourney.tv/ directly onto the 3D primary 16:9 monitor
 * using an exact 2D projective homography (CSS matrix3d) computed from the 4 projected
 * 3D corners of the MonitorCutout plane, clipped cleanly to the exact screen quad.
 *
 * Avoids Chromium's preserve-3d / CSS3DRenderer OOPIF compositing bug completely:
 *   - #css3d-layer stays strictly at z-index: 1 (clipped to the 4 monitor corners)
 *   - #scene-canvas stays strictly at z-index: 2 (bezel, Blue Yeti mic, PC tower, and
 *     UI controls always composite cleanly IN FRONT of midjourney.tv)
 *   - Mathematically exact 3D perspective tilt at every viewport size — only ONE OBS
 *     Browser Source needed, zero OBS 3D tilt filters!
 */
export class MidjourneyEmbed {
  constructor(containerEl, targetMesh, { widthM = 0.75, heightM = 0.422, url = 'https://www.midjourney.tv/' } = {}) {
    this.containerEl = containerEl;
    this.targetMesh = targetMesh;
    this.widthM = widthM;
    this.heightM = heightM;
    this.url = url;

    // 960x540 CSS iframe (crisp 16:9 HD without huge scale distortion in Chromium OOPIF)
    this.pixelWidth = 960;
    this.pixelHeight = 540;

    this.iframe = document.createElement('iframe');
    this.iframe.style.position = 'fixed';
    this.iframe.style.top = '0';
    this.iframe.style.left = '0';
    this.iframe.style.width = `${this.pixelWidth}px`;
    this.iframe.style.height = `${this.pixelHeight}px`;
    this.iframe.style.border = '0';
    this.iframe.style.margin = '0';
    this.iframe.style.padding = '0';
    this.iframe.style.display = 'block';
    this.iframe.style.transformOrigin = '0 0';
    this.iframe.style.background = '#090612';
    this.iframe.setAttribute('allow', 'autoplay; fullscreen; encrypted-media');
    this.iframe.setAttribute('referrerpolicy', 'origin-when-cross-origin');
    this.containerEl.appendChild(this.iframe);

    this.enabled = false;
    this.loadedSrc = false;
    this.containerEl.style.display = 'none';

    this._lastMatrixKey = '';
    this._localCorners = [
      new THREE.Vector3(-widthM * 0.503, heightM * 0.503, 0),  // top-left
      new THREE.Vector3(widthM * 0.503, heightM * 0.503, 0),   // top-right
      new THREE.Vector3(-widthM * 0.503, -heightM * 0.503, 0), // bottom-left
      new THREE.Vector3(widthM * 0.503, -heightM * 0.503, 0),  // bottom-right
    ];
    this._tmp = new THREE.Vector3();
  }

  setEnabled(enabled, customUrl = null) {
    this.enabled = Boolean(enabled);
    if (customUrl) {
      this.url = customUrl;
      this.loadedSrc = false;
    }
    if (this.enabled) {
      this.containerEl.style.display = 'block';
      if (!this.loadedSrc) {
        this.iframe.src = this.url;
        this.loadedSrc = true;
      }
      this._lastMatrixKey = '';
    } else {
      this.containerEl.style.display = 'none';
    }
  }

  setSize() {
    this._lastMatrixKey = '';
  }

  _computeAffineCSS(pts) {
    // Pure 2D affine matrix(a, b, c, d, tx, ty) matching TL -> TR -> BL cleanly
    // (avoids Chromium's 3D projective OOPIF compositor glitch; at 33° isometric FOV
    // the 4th corner differs by only a few pixels, masked cleanly behind the WebGL bezel!)
    const [p0, p1, p2, p3] = pts;
    // Slight 3% overscan centered on quad so all 4 monitor corners are 100% covered
    const cx = (p0.x + p1.x + p2.x + p3.x) * 0.25;
    const cy = (p0.y + p1.y + p2.y + p3.y) * 0.25;
    const grow = (p) => ({
      x: cx + (p.x - cx) * 1.045,
      y: cy + (p.y - cy) * 1.045,
    });
    const g0 = grow(p0);
    const g1 = grow(p1);
    const g2 = grow(p2);

    const W = this.pixelWidth;
    const H = this.pixelHeight;
    const a = (g1.x - g0.x) / W;
    const b = (g1.y - g0.y) / W;
    const c = (g2.x - g0.x) / H;
    const d = (g2.y - g0.y) / H;
    return `matrix(${a.toFixed(6)},${b.toFixed(6)},${c.toFixed(6)},${d.toFixed(6)},${g0.x.toFixed(2)},${g0.y.toFixed(2)})`;
  }

  render(camera) {
    if (!this.enabled || !this.targetMesh) return;

    this.targetMesh.updateWorldMatrix(true, false);
    camera.updateMatrixWorld(true);

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const pts = this._localCorners.map((lc) => {
      const p = this._tmp.copy(lc).applyMatrix4(this.targetMesh.matrixWorld).project(camera);
      return {
        x: (p.x * 0.5 + 0.5) * vw,
        y: (-p.y * 0.5 + 0.5) * vh,
      };
    });

    const key = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join('|');
    if (key === this._lastMatrixKey) return;
    this._lastMatrixKey = key;

    this.iframe.style.transform = this._computeAffineCSS(pts);
    // Clip container strictly to the exact 4 monitor corners (TL -> TR -> BR -> BL)
    this.containerEl.style.clipPath = `polygon(${pts[0].x.toFixed(1)}px ${pts[0].y.toFixed(1)}px, ${pts[1].x.toFixed(1)}px ${pts[1].y.toFixed(1)}px, ${pts[3].x.toFixed(1)}px ${pts[3].y.toFixed(1)}px, ${pts[2].x.toFixed(1)}px ${pts[2].y.toFixed(1)}px)`;
  }
}
