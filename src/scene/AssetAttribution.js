/**
 * Parses creator attributions from 3D asset filenames and renders a subtle
 * translucent white credit line in the bottom-left corner of the scene window.
 */
export function parseAttributionFromFilename(filename) {
  const base = String(filename || '')
    .split(/[\\/]/)
    .pop()
    .replace(/\.(glb|gltf|fbx|obj|zip|jpg|png)$/i, '')
    .trim();
  if (!base) return null;

  // Handle double "by captured by <creator>" cleanly
  const capturedBy = base.match(/^(.+?)\s+by\s+captured\s+by\s+(.+)$/i);
  if (capturedBy) {
    return `${formatLabel(capturedBy[1])} (${formatCreator(capturedBy[2])})`;
  }

  // Pattern 1: "<asset>__by_<creator>" or "<asset> by <creator>"
  const byMatch = base.match(/^(.+?)(?:__|_|\s+)by(?:__|_|\s+)(.+)$/i);
  if (byMatch) {
    const creator = formatCreator(byMatch[2]);
    if (creator.toLowerCase() === 'unknown') return null;
    return `${formatLabel(byMatch[1])} (${creator})`;
  }

  // Pattern 2: "<asset> - <creator>"
  const dashMatch = base.match(/^(.+?)\s+-\s+(.+)$/);
  if (dashMatch) {
    return `${formatLabel(dashMatch[1])} (${formatCreator(dashMatch[2])})`;
  }

  // Pattern 3: "<asset> (<creator>)"
  const parenMatch = base.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
  if (parenMatch) {
    return `${formatLabel(parenMatch[1])} (${formatCreator(parenMatch[2])})`;
  }

  return null;
}

function formatLabel(raw) {
  return raw
    .replace(/[_-]+/g, ' ')
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatCreator(raw) {
  return raw
    .replace(/[_]+/g, ' ')
    .replace(/\burbanmsque\b/gi, 'urbanmasque')
    .trim();
}

export class AssetAttributionBar {
  constructor(elementId = 'asset-attribution') {
    this.el = document.getElementById(elementId);
    this.credits = new Set();
    this._render();
  }

  addFromFilename(filename) {
    const credit = parseAttributionFromFilename(filename);
    if (credit) {
      this.credits.add(credit);
      this._render();
    }
  }

  addExplicit(creditText) {
    const clean = String(creditText || '').trim();
    if (clean) {
      this.credits.add(clean);
      this._render();
    }
  }

  clear() {
    this.credits.clear();
    this._render();
  }

  _render() {
    if (!this.el) return;
    if (this.credits.size === 0) {
      this.el.textContent = '';
      this.el.classList.add('empty');
      return;
    }
    // Extract unique creators so every artist is visibly credited without horizontal ellipsis clipping
    const creators = new Set();
    for (const item of this.credits) {
      const m = item.match(/\(([^)]+)\)\s*$/);
      creators.add(m ? m[1] : item);
    }
    this.el.textContent = `3D Assets: ${Array.from(creators).join(' · ')}`;
    this.el.title = Array.from(this.credits).join(' · ');
    this.el.classList.remove('empty');
  }
}
