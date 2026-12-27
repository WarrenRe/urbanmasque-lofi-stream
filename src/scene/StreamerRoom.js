import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MonitorCutout } from './MonitorCutout.js';
import { ChatMonitor9x16 } from './ChatMonitor9x16.js';

/**
 * UrbanMasque Lo-Fi Streamer Room powered by Warren's custom 3D assets:
 *   - Inner Room:       interior_8_bedroom by dasy444
 *   - Facing Wall:      i_am_a_man_wall (captured by urbanmasque) — wall the avatar faces
 *   - Wall Art:         urbanmasque_wall_Art
 *   - Desk & Periphs:   computer_desk (draakon_4d), custom_mechanical_keyboard,
 *                       computer_mouse (dnte), corsair_200r (Nick), computer_monitor (Marco Zakaria)
 *   - Chair & Props:    gaming_chair (urbanmasque), leather bookbag, canned soup, skateboard
 *   - Functional Units: 16:9 OBS cutout (midjourney.tv) + half-size top-mounted ring light,
 *                       9:16 vertical live chat monitor angled toward avatar
 */
export class StreamerRoom {
  constructor(scene, attributionBar = null) {
    this.scene = scene;
    this.attributionBar = attributionBar;
    this.group = new THREE.Group();
    this.group.name = 'StreamerRoomRoot';
    this.scene.add(this.group);

    this.loader = new GLTFLoader();
    this.monitorCutout = new MonitorCutout(0.75, 0.422);
    this.chatMonitor = new ChatMonitor9x16(0.28, 0.495);
    this.superchatFlash = 0;

    this.slots = {};
    this._setupLighting();
    this._buildFunctionalRig();
    this._loadCustomAssets();
  }

  _setupLighting() {
    this.ambient = new THREE.AmbientLight(0x523c74, 1.35);
    this.scene.add(this.ambient);

    // Warm golden-yellow tungsten key light originating from the half-size ring light on top of main monitor
    this.ringKey = new THREE.PointLight(0xffcc6e, 3.8, 5.4, 1.35);
    this.ringKey.position.set(0.22, 1.40, -0.20);
    this.ringKey.castShadow = true;
    this.ringKey.shadow.mapSize.set(2048, 2048);
    this.ringKey.shadow.bias = -0.0008;
    this.ringKey.shadow.normalBias = 0.035;
    this.ringKey.shadow.radius = 4;
    this.scene.add(this.ringKey);

    // Gentle camera-side fill so Warren's face & lip-sync are warmly lit on Superchat turns
    this.camFill = new THREE.PointLight(0xeee2ff, 2.2, 4.8, 1.35);
    this.camFill.position.set(1.05, 1.42, 1.08);
    this.scene.add(this.camFill);

    // Signature lo-fi neon magenta/purple accent wash
    this.neonMagenta = new THREE.PointLight(0xd12eff, 4.0, 7.2, 1.35);
    this.neonMagenta.position.set(-1.25, 1.75, 0.25);
    this.scene.add(this.neonMagenta);

    // Electric cyan wall wash illuminating the I AM A MAN facing wall behind the monitors
    this.neonCyan = new THREE.PointLight(0x28c6ff, 4.2, 7.5, 1.35);
    this.neonCyan.position.set(0.20, 1.85, -0.25);
    this.scene.add(this.neonCyan);

    // Soft under-desk/PC RGB accent
    this.deskGlow = new THREE.PointLight(0xa34aff, 1.8, 3.8);
    this.deskGlow.position.set(0.82, 0.96, -0.15);
    this.scene.add(this.deskGlow);
  }

  /**
   * Builds the exact functional planes that cannot be baked into static meshes:
   *  - Primary 16:9 Monitor transparent cutout (midjourney.tv) + half-size mounted ring key light
   *  - Secondary 9:16 Vertical Live Chat Monitor (angled inward toward Warren)
   */
  _buildFunctionalRig() {
    const darkMetal = new THREE.MeshStandardMaterial({
      color: 0x191a24,
      roughness: 0.38,
      metalness: 0.55,
    });
    const darkPlastic = new THREE.MeshStandardMaterial({ color: 0x14151f, roughness: 0.65 });

    // Desk anchor coordinate space (matches computer_desk by draakon_4d tabletop at y = 0.736)
    const deskAnchor = new THREE.Group();
    deskAnchor.name = 'DeskAnchor';
    deskAnchor.position.set(0.22, 0, -0.10);
    this.group.add(deskAnchor);
    this.slots.deskAnchor = deskAnchor;

    // Secondary 9:16 Vertical Portrait Monitor (tucked right beside main 16:9 monitor so it stays 100% clear of Warren's head)
    const mon2 = new THREE.Group();
    mon2.name = 'VerticalChatMonitorSlot';
    mon2.position.set(-0.54, 1.07, -0.16);
    mon2.rotation.y = 0.42;
    deskAnchor.add(mon2);
    this.slots.chatMonitor = mon2;

    const bezel2 = new THREE.Mesh(new THREE.BoxGeometry(0.304, 0.520, 0.022), darkPlastic);
    mon2.add(bezel2);
    const stand2 = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.22, 0.026), darkMetal);
    stand2.position.set(0, -0.25, -0.02);
    mon2.add(stand2);
    const base2 = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.012, 0.14), darkMetal);
    base2.position.set(0, -0.33, 0.0);
    mon2.add(base2);

    this.chatMonitor.mesh.position.set(0, 0, 0.014);
    mon2.add(this.chatMonitor.mesh);

    // Primary 16:9 Widescreen Monitor screen + half-size top-mounted ring key light
    const mon1 = new THREE.Group();
    mon1.name = 'PrimaryMonitorSlot';
    mon1.position.set(0.0, 1.07, -0.22);
    deskAnchor.add(mon1);
    this.slots.primaryMonitor = mon1;

    // Clean slim bezel backing (also hosts Marco Zakaria's monitor_frame.glb when loaded)
    const bezel1 = new THREE.Mesh(new THREE.BoxGeometry(0.79, 0.458, 0.024), darkPlastic);
    mon1.add(bezel1);
    const standNeck = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.17, 0.026), darkMetal);
    standNeck.position.set(0, -0.24, -0.02);
    mon1.add(standNeck);
    const standFoot = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.014, 0.15), darkMetal);
    standFoot.position.set(0, -0.328, 0.03);
    mon1.add(standFoot);

    this.monitorCutout.mesh.position.set(0, 0, 0.016);
    mon1.add(this.monitorCutout.mesh);

    // Half-Size Ring Key Light Mounted on Top Center of Main 16:9 Monitor
    const ringGroup = new THREE.Group();
    ringGroup.name = 'RingLightSlot';
    ringGroup.position.set(0, 0.23, 0.0);
    mon1.add(ringGroup);
    this.slots.ringLight = ringGroup;

    const mountClip = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.022, 0.042), darkMetal);
    mountClip.position.set(0, 0.008, 0);
    ringGroup.add(mountClip);

    const mountStem = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.009, 0.042, 10), darkMetal);
    mountStem.position.set(0, 0.033, 0.004);
    ringGroup.add(mountStem);

    const ringHalo = new THREE.Mesh(
      new THREE.TorusGeometry(0.07, 0.010, 14, 32),
      new THREE.MeshBasicMaterial({ color: 0xffd478 })
    );
    ringHalo.position.set(0, 0.112, 0.008);
    ringGroup.add(ringHalo);

    const ringHousing = new THREE.Mesh(
      new THREE.TorusGeometry(0.073, 0.009, 12, 32),
      darkPlastic
    );
    ringHousing.position.set(0, 0.112, 0.001);
    ringGroup.add(ringHousing);
  }

  async _loadGlb({
    url,
    sourceFilename,
    parent = this.group,
    position = [0, 0, 0],
    rotation = [0, 0, 0],
    scale = [1, 1, 1],
    name = 'Asset',
  }) {
    try {
      const gltf = await this.loader.loadAsync(url);
      const obj = gltf.scene;
      obj.name = name;
      obj.position.set(...position);
      obj.rotation.set(...rotation);
      obj.scale.set(...scale);
      obj.traverse((child) => {
        if (child.isMesh) {
          child.castShadow = true;
          child.receiveShadow = true;
        }
      });
      parent.add(obj);
      if (sourceFilename) {
        this.attributionBar?.addFromFilename(sourceFilename);
      }
      return obj;
    } catch (err) {
      console.warn(`[StreamerRoom] Could not load ${url}:`, err.message);
      return null;
    }
  }

  _loadCustomAssets() {
    const deskAnchor = this.slots.deskAnchor;

    // 1. Inner Room (interior_8_bedroom by dasy444) — shifted back slightly so facing wall clears cleanly
    this._loadGlb({
      url: './models/bedroom.glb',
      sourceFilename: 'interior_8_bedroom by dasy444.glb',
      position: [0.72, -0.02, 0.42],
      rotation: [0, 0, 0],
      name: 'BedroomShell',
    });

    // 2. I AM A MAN Wall — scaled slightly smaller & lifted so more of the full mural is clearly visible
    this._loadGlb({
      url: './models/i_am_a_man_wall.glb',
      sourceFilename: 'i_am_a_man_wall by captured by urbanmasque.zip',
      position: [0.16, 0.44, -0.82],
      rotation: [0, 0, 0],
      scale: [0.62, 0.62, 0.62],
      name: 'IAmAManWall',
    });

    // 3. UrbanMasque Wall Art — shrunk 30% (0.40x), positioned cleanly to left of reclined headphones on exposed brick wall
    this._loadGlb({
      url: './models/wall_art.glb',
      sourceFilename: 'urbanmasque_wall_Art by urbanmsque.glb',
      position: [-1.96, 1.00, -0.12],
      rotation: [0, Math.PI / 2, 0],
      scale: [0.40, 0.40, 0.40],
      name: 'UrbanMasqueWallArt',
    }).then((wallArt) => {
      if (!wallArt) return;
      wallArt.traverse((c) => {
        if (c.isMesh && c.material) {
          const mats = Array.isArray(c.material) ? c.material : [c.material];
          mats.forEach((m) => {
            if ('roughness' in m) m.roughness = Math.min(0.65, Math.max(0.32, m.roughness));
            if ('metalness' in m && m.metalness > 0.6) m.metalness = 0.45;
            if (m.color && m.color.r < 0.08 && m.color.g < 0.08 && m.color.b < 0.08) {
              m.color.setRGB(0.14, 0.13, 0.18);
            }
          });
        }
      });

      const artTarget = new THREE.Object3D();
      artTarget.position.set(-1.96, 1.30, -0.12);
      this.group.add(artTarget);

      // Soft dimmed gallery spotlight (3.0, 50% darker than 6.0)
      const artSpot = new THREE.SpotLight(0xfff0f8, 3.0, 4.5, 0.50, 0.85, 1.2);
      artSpot.position.set(-1.05, 2.25, 0.25);
      artSpot.target = artTarget;
      this.scene.add(artSpot);
    });

    // 4. Computer Desk (draakon_4d — real-world 1.80m x 0.80m x 0.736m)
    this._loadGlb({
      url: './models/desk.glb',
      sourceFilename: 'computer_desk by draakon_4d.glb',
      parent: deskAnchor,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      name: 'ComputerDesk',
    });

    // 5. Mechanical Keyboard (positioned cleanly for natural 90° L-shaped typing bend)
    this._loadGlb({
      url: './models/keyboard.glb',
      sourceFilename: 'custom_mechanical_keyboard by unknown.glb',
      parent: deskAnchor,
      position: [-0.02, 0.738, 0.22],
      rotation: [0, 0, 0],
      name: 'MechanicalKeyboard',
    });

    // 6. Computer Mouse (dnte — right beside keyboard)
    this._loadGlb({
      url: './models/mouse.glb',
      sourceFilename: 'computer_mouse by dnte.glb',
      parent: deskAnchor,
      position: [0.27, 0.738, 0.18],
      rotation: [0, 0, 0],
      name: 'ComputerMouse',
    });

    // 6b. Blue Yeti Mic (jetx3d — moved right closer to the Corsair 200R PC tower)
    // Force opaque depthWrite & renderOrder > MonitorCutout so OBS transparent cutout NEVER punches over the mic
    this._loadGlb({
      url: './models/blue_mic.glb',
      sourceFilename: 'blue_mic_low_poly by jetx3d.glb',
      parent: deskAnchor,
      position: [0.28, 0.738, 0.04],
      rotation: [0, -0.35, 0],
      scale: [0.85, 0.85, 0.85],
      name: 'BlueYetiMic',
    }).then((mic) => {
      if (!mic) return;
      mic.traverse((c) => {
        if (c.isMesh) {
          c.renderOrder = 30;
          const mats = Array.isArray(c.material) ? c.material : [c.material];
          mats.forEach((m) => {
            m.depthWrite = true;
            m.depthTest = true;
            // Ensure mic solid/grille parts never lose depth occlusion in transparent pass
            if (m.transparent && m.opacity >= 0.95) m.transparent = false;
          });
        }
      });
    });

    // 7. Corsair 200R PC Case (Nick — placed cleanly to the RIGHT of main 16:9 monitor)
    this._loadGlb({
      url: './models/pc_case.glb',
      sourceFilename: 'corsair_200r by Nick.glb',
      parent: deskAnchor,
      position: [0.58, 0.738, -0.14],
      rotation: [0, -Math.PI / 2 - 0.22, 0],
      name: 'CorsairPcCase',
    });

    // 8. Gaming Chair (urbanmasque — scooted 9cm closer with Warren to allow relaxed 90° L-bend at desk)
    this._loadGlb({
      url: './models/chair.glb',
      sourceFilename: 'gaming_chair by urbanmasque.zip',
      position: [0.20, 0, 0.63],
      rotation: [0, 0, 0],
      name: 'GamingChair',
    });

    // 9. Personal Flavor Props: Canned Soup laid completely flat on its side on the desktop
    this._loadGlb({
      url: './models/canned_soup.glb',
      sourceFilename: 'canned_soup by urbanmasque.glb',
      parent: deskAnchor,
      position: [-0.14, 0.780, -0.02],
      rotation: [Math.PI / 2, 0, 0.42],
      name: 'CannedSoup',
    });

    this._loadGlb({
      url: './models/bookbag.glb',
      sourceFilename: 'a_leather_bookbag by urbanmasque.glb',
      position: [-0.72, 0, 0.42],
      rotation: [0, 0.65, 0],
      name: 'LeatherBookbag',
    });

    this._loadGlb({
      url: './models/skateboard.glb',
      sourceFilename: 'skateboard by urbanmasque.zip',
      position: [-1.18, 0, -0.58],
      rotation: [0, 0.35, 0],
      name: 'Skateboard',
    });

    // Credit Marco Zakaria's monitor reference & urbanmasque brand art
    this.attributionBar?.addFromFilename('computer_monitor by Marco Zakaria.glb');
  }

  triggerSuperchatCelebration() {
    this.superchatFlash = 1.0;
    this.neonMagenta.color.setHex(0xd438ff);
    this.neonCyan.color.setHex(0x2be4ff);
  }

  triggerSubscriberCelebration() {
    this.superchatFlash = 0.85;
    // Keep face-side warm magenta intact; pulse the desk-side cyan accent into soft emerald-cyan
    this.neonMagenta.color.setHex(0xd438ff);
    this.neonCyan.color.setHex(0x2cf2b8);
  }

  update(dt, elapsed, beatEnergy = 0) {
    this.monitorCutout.update(elapsed, beatEnergy);
    this.chatMonitor.update();

    if (this.superchatFlash > 0) {
      this.superchatFlash = Math.max(0, this.superchatFlash - dt * 0.35);
      if (this.superchatFlash === 0) {
        this.neonMagenta.color.setHex(0xd438ff);
        this.neonCyan.color.setHex(0x2be4ff);
      }
    }
    const pulse = Math.sin(elapsed * 8) * 0.5 + 0.5;
    this.neonMagenta.intensity = 4.0 + beatEnergy * 1.4 + this.superchatFlash * (2.8 * pulse);
    this.neonCyan.intensity = 4.2 + beatEnergy * 1.2 + this.superchatFlash * (2.4 * (1 - pulse));
  }
}
