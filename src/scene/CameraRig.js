import * as THREE from 'three';

/**
 * Multi-Camera Studio Rig for UrbanMasque Lo-Fi Room.
 * Supports 4 framed broadcast perspectives with smooth cinematic transitions
 * and an optional idle auto-director that returns to Default on alerts/OBS Cutout.
 */
export const CAMERA_VIEWS = {
  default: {
    id: 'default',
    label: 'Default (Over-Shoulder)',
    position: new THREE.Vector3(1.50, 1.52, 1.28),
    lookAt: new THREE.Vector3(-0.02, 1.02, -0.15),
    fov: 33,
  },
  front: {
    id: 'front',
    label: 'Front (Room Behind)',
    position: new THREE.Vector3(0.32, 1.38, -0.22),
    lookAt: new THREE.Vector3(-0.04, 1.24, 0.56),
    fov: 54,
  },
  bed: {
    id: 'bed',
    label: 'From Bed (Desk Corner)',
    position: new THREE.Vector3(-1.38, 1.22, 1.34),
    lookAt: new THREE.Vector3(0.06, 1.00, -0.16),
    fov: 40,
  },
  tower: {
    id: 'tower',
    label: 'PC Tower (Facing Avatar)',
    position: new THREE.Vector3(0.84, 1.30, -0.18),
    lookAt: new THREE.Vector3(0.06, 1.20, 0.48),
    fov: 50,
  },
};

const IDLE_CYCLE_ORDER = ['default', 'bed', 'tower', 'front'];

export class CameraRig {
  constructor(camera, { onViewChange = () => {} } = {}) {
    this.camera = camera;
    this.onViewChange = onViewChange;

    this.activeViewId = 'default';
    this.currentPos = CAMERA_VIEWS.default.position.clone();
    this.currentLookAt = CAMERA_VIEWS.default.lookAt.clone();
    this.currentFov = CAMERA_VIEWS.default.fov;

    this.targetPos = this.currentPos.clone();
    this.targetLookAt = this.currentLookAt.clone();
    this.targetFov = this.currentFov;

    this.autoIdleEnabled = false;
    this.idleTimer = 0;
    this.idleIntervalSec = 14;
    this.cycleIndex = 0;

    this._applyImmediate();
  }

  setView(viewId, { instant = false } = {}) {
    const preset = CAMERA_VIEWS[viewId] || CAMERA_VIEWS.default;
    this.activeViewId = preset.id;
    this.targetPos.copy(preset.position);
    this.targetLookAt.copy(preset.lookAt);
    this.targetFov = preset.fov;
    this.idleTimer = 0;

    const idx = IDLE_CYCLE_ORDER.indexOf(preset.id);
    if (idx >= 0) this.cycleIndex = idx;

    if (instant) {
      this.currentPos.copy(this.targetPos);
      this.currentLookAt.copy(this.targetLookAt);
      this.currentFov = this.targetFov;
      this._applyImmediate();
    }

    this.onViewChange(preset);
  }

  setAutoIdle(enabled) {
    this.autoIdleEnabled = Boolean(enabled);
    this.idleTimer = 0;
  }

  _applyImmediate() {
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLookAt);
    if (Math.abs(this.camera.fov - this.currentFov) > 0.01) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }
  }

  update(dt, { isIdle = true, cutoutLocked = false } = {}) {
    if (this.autoIdleEnabled && isIdle && !cutoutLocked) {
      this.idleTimer += dt;
      if (this.idleTimer >= this.idleIntervalSec) {
        this.idleTimer = 0;
        this.cycleIndex = (this.cycleIndex + 1) % IDLE_CYCLE_ORDER.length;
        this.setView(IDLE_CYCLE_ORDER[this.cycleIndex]);
      }
    } else if (!isIdle) {
      this.idleTimer = 0;
    }

    const alpha = Math.min(1, dt * 6.0);
    this.currentPos.lerp(this.targetPos, alpha);
    this.currentLookAt.lerp(this.targetLookAt, alpha);
    this.currentFov += (this.targetFov - this.currentFov) * alpha;

    this._applyImmediate();
  }
}
