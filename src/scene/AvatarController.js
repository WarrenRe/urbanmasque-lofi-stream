import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { SpeechVisemeEngine } from './SpeechVisemeEngine.js';

/**
 * AvatarController — Loads Warren's real rigged 67-bone likeness (public/models/avatar.glb
 * with Neko headphones parented to the Head bone + full phoneme/blink/smile blendshapes).
 *
 * Poses the standing Mixamo humanoid skeleton cleanly into a natural seated streamer
 * posture in front of the main 16:9 monitor & keyboard, and drives:
 *   - Beat-reactive chill head-bobbing + breathing + subtle typing/mousing
 *   - Smooth over-the-right-shoulder Superchat camera turn + friendly smile
 *   - Real-time phoneme lip-sync (MouthOpen, Jaw_Down, AI, O, E, U)
 *   - Natural eye blinking (Blink_Left, Blink_Right)
 */
export class AvatarController {
  constructor(scene, attributionBar = null) {
    this.scene = scene;
    this.attributionBar = attributionBar;
    this.root = new THREE.Group();
    this.root.name = 'AvatarRoot';
    this.scene.add(this.root);

    // Seated comfortably back in the gaming chair at natural L-bend distance from the keyboard
    this.root.position.set(0.20, -0.33, 0.47);
    this.root.rotation.y = Math.PI;

    this.bones = {};
    this.baseQuats = {};
    this.morphMeshes = [];
    this.visemeEngine = new SpeechVisemeEngine();

    // 'IDLE_CHILL' | 'TALK_CHAT' | 'SUPERCHAT_CAMERA'
    this.state = 'IDLE_CHILL';
    this.lookAtCameraWeight = 0;
    this.lookAtChatWeight = 0;
    this.blinkTimer = 2.6;
    this.blinkAmount = 0;
    this.loadedCustomGlb = false;

    this._tmpEuler = new THREE.Euler(0, 0, 0, 'XYZ');
    this._tmpQuat = new THREE.Quaternion();
    this._vA = new THREE.Vector3();
    this._vB = new THREE.Vector3();
    this._vC = new THREE.Vector3();
    this._vD = new THREE.Vector3();
    this._qParentInv = new THREE.Quaternion();
    this._qDelta = new THREE.Quaternion();
  }

  async load(glbUrl = './models/avatar.glb') {
    try {
      const loader = new GLTFLoader();
      const gltf = await loader.loadAsync(glbUrl);
      this.root.add(gltf.scene);
      this._bindRigFromGltf(gltf.scene);
      this.loadedCustomGlb = true;

      // Load standalone Neko headphones & attach directly to Head bone at exact ear height
      if (this.bones.Head) {
        try {
          const hpGltf = await loader.loadAsync('./models/headphones_neko.glb');
          const hp = hpGltf.scene;
          hp.name = 'HeadphonesNeko';
          // Head bone base is at neck/skull junction (~1.628m); ears sit ~5.5cm up along local +Y
          // (Mixamo Head bone local scale is 1 or 100 depending on FBX unit scale; compute cleanly)
          const headWorldScale = new THREE.Vector3();
          this.bones.Head.getWorldScale(headWorldScale);
          const inv = headWorldScale.y > 0.0001 ? 1 / headWorldScale.y : 1;
          // Earcups baked to exact 0.238m width + compressed top bridge seated right on crown
          hp.scale.setScalar(inv);
          hp.position.set(0, 0.046 * inv, -0.004 * inv);
          hp.traverse((c) => {
            if (c.isMesh) {
              c.castShadow = true;
              c.receiveShadow = true;
            }
          });
          this.bones.Head.add(hp);
          this.attributionBar?.addFromFilename('headphones_neko by miren_max.glb');
        } catch (hpErr) {
          console.warn('[AvatarController] Headphones load failed:', hpErr.message);
        }
      }

      console.info(
        '[AvatarController] Loaded Warren avatar.glb with bones:',
        Object.keys(this.bones).length
      );
    } catch (err) {
      console.warn('[AvatarController] Failed to load avatar.glb:', err.message);
    }
  }

  _bindRigFromGltf(model) {
    model.traverse((obj) => {
      if (obj.isMesh) {
        obj.castShadow = true;
        // Disable self-shadow-map receiving on scanned skin/jersey to completely eliminate shadow acne ripples
        // (smooth analytical PBR lighting gradients from all room lights still shade the avatar naturally)
        obj.receiveShadow = false;
        if (obj.material) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach((m) => {
            if ('roughness' in m && m.roughness < 0.45) m.roughness = 0.72;
            if ('metalness' in m && m.metalness > 0.15 && obj.name.includes('Warren')) {
              m.metalness = 0.04;
            }
          });
        }
        if (obj.morphTargetDictionary && obj.morphTargetInfluences) {
          this.morphMeshes.push(obj);
        }
      }
      if (obj.isBone || obj.type === 'Bone') {
        this.bones[obj.name] = obj;
        this.baseQuats[obj.name] = obj.quaternion.clone();
      }
    });
  }

  _poseBone(name, rx = 0, ry = 0, rz = 0, order = 'YXZ') {
    const bone = this.bones[name];
    const base = this.baseQuats[name];
    if (!bone || !base) return;
    this._tmpEuler.set(rx, ry, rz, order);
    this._tmpQuat.setFromEuler(this._tmpEuler);
    bone.quaternion.copy(base).multiply(this._tmpQuat);
  }

  _setMorph(name, value) {
    for (const mesh of this.morphMeshes) {
      const idx = mesh.morphTargetDictionary[name];
      if (idx !== undefined) {
        mesh.morphTargetInfluences[idx] = Math.max(0, Math.min(1, value));
      }
    }
  }

  /**
   * Analytical 2-bone IK solver (Law of Cosines) that places a humanoid arm's hand
   * cleanly onto an exact world target (e.g., mechanical keyboard keycaps) while
   * keeping the elbow bent naturally outward/downward above the desk surface.
   */
  _solveArmIK(upperBone, lowerBone, handBone, targetWorld, poleDirWorld, palmRollRad = 0) {
    if (!upperBone || !lowerBone || !handBone) return;

    // Start from bind/rest pose so IK solution is completely deterministic each frame
    upperBone.quaternion.copy(this.baseQuats[upperBone.name]);
    lowerBone.quaternion.copy(this.baseQuats[lowerBone.name]);
    this.root.updateMatrixWorld(true);

    const pS = upperBone.getWorldPosition(this._vA);
    const pE = lowerBone.getWorldPosition(this._vB);
    const pH = handBone.getWorldPosition(this._vC);

    const L1 = pS.distanceTo(pE);
    const L2 = pE.distanceTo(pH);
    const toTarget = this._vD.subVectors(targetWorld, pS);
    const maxReach = (L1 + L2) * 0.992;
    const minReach = Math.abs(L1 - L2) + 0.02;
    const dist = Math.max(minReach, Math.min(maxReach, toTarget.length()));
    const dir = toTarget.clone().normalize();

    // Law of Cosines: angle at shoulder between (S->Target) and (S->Elbow)
    const cosAngle = Math.max(-1, Math.min(1, (L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist)));
    const angle = Math.acos(cosAngle);

    // Build orthonormal bend plane using pole vector (elbow bends down + slightly outward)
    const bendAxis = poleDirWorld
      .clone()
      .addScaledVector(dir, -poleDirWorld.dot(dir))
      .normalize();

    const upperDirDesired = dir
      .clone()
      .multiplyScalar(Math.cos(angle))
      .addScaledVector(bendAxis, Math.sin(angle))
      .normalize();

    const elbowTarget = pS.clone().addScaledVector(upperDirDesired, L1);

    // 1) Aim upperBone from its current world direction (pS->pE) to upperDirDesired
    const upperDirCurr = pE.clone().sub(pS).normalize();
    this._applyWorldDeltaRotation(upperBone, upperDirCurr, upperDirDesired);
    upperBone.updateMatrixWorld(true);

    // 2) Aim lowerBone from its updated world direction (pE2->pH2) to (elbowTarget->targetWorld)
    const pE2 = lowerBone.getWorldPosition(new THREE.Vector3());
    const pH2 = handBone.getWorldPosition(new THREE.Vector3());
    const lowerDirCurr = pH2.clone().sub(pE2).normalize();
    const lowerDirDesired = targetWorld.clone().sub(pE2).normalize();
    this._applyWorldDeltaRotation(lowerBone, lowerDirCurr, lowerDirDesired);

    // 3) Pronate forearm slightly around its own axis so palm sits flat downward onto keycaps
    if (palmRollRad !== 0) {
      this._tmpEuler.set(0, palmRollRad, 0, 'XYZ');
      this._tmpQuat.setFromEuler(this._tmpEuler);
      lowerBone.quaternion.multiply(this._tmpQuat);
    }
    lowerBone.updateMatrixWorld(true);
  }

  _applyWorldDeltaRotation(bone, fromDirWorld, toDirWorld) {
    const qWorldDelta = this._qDelta.setFromUnitVectors(fromDirWorld, toDirWorld);
    const parentWorldQuat = bone.parent
      ? bone.parent.getWorldQuaternion(this._qParentInv)
      : this._qParentInv.identity();
    const boneWorldQuat = bone.getWorldQuaternion(new THREE.Quaternion());
    const desiredWorldQuat = qWorldDelta.multiply(boneWorldQuat);
    bone.quaternion.copy(parentWorldQuat.invert()).multiply(desiredWorldQuat);
  }

  setState(nextState) {
    this.state = nextState;
  }

  startSpeech(replyText, durationMs = null, isSuperchat = false) {
    this.visemeEngine.startSpeech(replyText, durationMs, isSuperchat);
  }

  stopSpeech() {
    this.visemeEngine.stopSpeech();
  }

  update(dt, elapsed, beatEnergy = 0, voiceLevel = 0) {
    if (!this.loadedCustomGlb) return;

    const targetCam = this.state === 'SUPERCHAT_CAMERA' ? 1 : 0;
    const targetChat = this.state === 'TALK_CHAT' ? 1 : 0;

    const speed = Math.min(1, dt * 4.8);
    this.lookAtCameraWeight += (targetCam - this.lookAtCameraWeight) * speed;
    this.lookAtChatWeight += (targetChat - this.lookAtChatWeight) * speed;

    // 1. Seated lower-body posture (thighs sloped gently down beneath the 0.71m desk underside so knees never clip the desktop)
    this._poseBone('LeftUpLeg', -1.16, 0.08, 0.06);
    this._poseBone('RightUpLeg', -1.16, -0.08, -0.06);
    this._poseBone('LeftLeg', 1.24, 0, 0);
    this._poseBone('RightLeg', 1.24, 0, 0);

    // 2. Spine / Neck / Head FIRST so shoulder world positions are exact before 2-bone arm IK!
    const breath = Math.sin(elapsed * 1.8) * 0.015;
    const headBob = Math.sin(elapsed * 4.1) * 0.025 + beatEnergy * 0.075;
    const idleSway = Math.sin(elapsed * 0.6) * 0.04 * (1 - this.lookAtCameraWeight);

    const camWeight = this.lookAtCameraWeight;
    const chatWeight = this.lookAtChatWeight;

    // Settle smoothly ~6.5cm deeper back into the gaming chair during Superchats so chest stays relaxed (never puffed forward!)
    this.root.position.set(0.20, -0.33, 0.48 + 0.065 * camWeight);

    // Sample full 10-viseme + ARKit-style expressive face timeline BEFORE posing head so conversational nods blend in!
    const face = this.visemeEngine.sample(dt, elapsed, voiceLevel, camWeight);

    // Relaxed neutral spine when talking to camera (let neck/head lead the turn cleanly over right shoulder)
    this._poseBone('Spine', -0.07 * (1 - camWeight) + 0.03 * camWeight + breath, -0.10 * camWeight, 0);
    this._poseBone('Spine1', -0.05 * (1 - camWeight) + 0.03 * camWeight + breath * 0.8, -0.16 * camWeight, 0);
    this._poseBone('Spine2', -0.02 * (1 - camWeight) + 0.02 * camWeight, -0.24 * camWeight + 0.12 * chatWeight, 0);
    this._poseBone(
      'Neck',
      0.12 * (1 - camWeight) - 0.02 * camWeight + face.HeadNod * 0.45,
      -0.46 * camWeight + 0.18 * chatWeight,
      face.HeadTilt * 0.35
    );
    this._poseBone(
      'Head',
      0.08 * (1 - camWeight) + headBob * (1 - camWeight * 0.45) - 0.05 * camWeight + face.HeadNod,
      idleSway - 0.78 * camWeight + 0.34 * chatWeight,
      0.03 * camWeight + face.HeadTilt
    );

    // 3. Exact 2-Bone IK:
    //    - Idle: Right hand rests palm-down ON TOP of the mouse (world ~0.49, 0.77, 0.08) with crisp L-bend elbow
    //            and zero desk clipping; Left hand rests palm-down above desk on left half of mechanical keyboard.
    //    - Superchat: Hands lift smoothly off the mouse/keyboard into a relaxed conversational gesture, then return!
    const tapL = Math.sin(elapsed * 7.5) * 0.004 * (1 - camWeight);
    const mouseMicro = Math.sin(elapsed * 1.6) * 0.006 * (1 - camWeight);
    const gestureBob = Math.sin(elapsed * 4.2) * 0.02 * (0.4 + voiceLevel) * camWeight;

    this._poseBone('LeftShoulder', 0.06, 0.0, 0.05, 'XYZ');
    this._poseBone('RightShoulder', 0.06, 0.0, -0.05, 'XYZ');

    // Wrist targets pulled slightly closer to Warren and elevated cleanly above keys & mouse (zero clipping!)
    const leftIdleTarget = new THREE.Vector3(0.08, 0.846 + tapL, 0.22);
    const leftTalkTarget = new THREE.Vector3(0.05, 0.85 + gestureBob * 0.5, 0.33);
    const leftTarget = leftIdleTarget.lerp(leftTalkTarget, camWeight);

    // Right wrist cleanly behind/above the mouse so palm & relaxed fingers rest on top without clipping
    const rightIdleTarget = new THREE.Vector3(0.47 + mouseMicro, 0.830, 0.21);
    const rightTalkTarget = new THREE.Vector3(0.45, 0.87 + gestureBob, 0.33);
    const rightTarget = rightIdleTarget.lerp(rightTalkTarget, camWeight);

    // Strong down + back pole vector creates a crisp L-shape bend at the elbow from the viewer's angle
    this._solveArmIK(
      this.bones.LeftArm,
      this.bones.LeftForeArm,
      this.bones.LeftHand,
      leftTarget,
      new THREE.Vector3(-0.20, -0.94, 0.35),
      1.18 * (1 - camWeight * 0.55)
    );

    this._solveArmIK(
      this.bones.RightArm,
      this.bones.RightForeArm,
      this.bones.RightHand,
      rightTarget,
      new THREE.Vector3(0.24, -0.94, 0.36),
      -0.68 * (1 - camWeight * 0.55)
    );

    // Palm-down resting flat over keyboard & mouse -> relaxed conversational open hand on Superchats
    this._poseBone('LeftHand', 0.05 * (1 - camWeight), 0.0, -0.06 + 0.12 * camWeight, 'XYZ');
    this._poseBone('RightHand', 0.16 * (1 - camWeight) - 0.10 * camWeight, 0.0, 0.06 - 0.14 * camWeight, 'XYZ');

    // Natural anatomical downward finger curl (+rx bends localY fingers strictly DOWN toward localZ palm,
    // NEVER sideways toward the thumb!), staggered gently from Index -> Pinky so hands look relaxed & alive.
    const fingerCurl = 1 - camWeight * 0.55;
    const curlProfile = {
      Index: [0.34, 0.42, 0.26],
      Middle: [0.40, 0.48, 0.30],
      Ring: [0.46, 0.54, 0.34],
      Pinky: [0.52, 0.58, 0.38],
    };
    for (const side of ['Left', 'Right']) {
      for (const [finger, [c1, c2, c3]] of Object.entries(curlProfile)) {
        this._poseBone(`${side}Hand${finger}1`, c1 * fingerCurl, 0, 0, 'XYZ');
        this._poseBone(`${side}Hand${finger}2`, c2 * fingerCurl, 0, 0, 'XYZ');
        this._poseBone(`${side}Hand${finger}3`, c3 * fingerCurl, 0, 0, 'XYZ');
      }
      // Subtle natural thumb tuck
      const thumbSign = side === 'Left' ? 1 : -1;
      this._poseBone(`${side}HandThumb1`, 0.16 * fingerCurl, thumbSign * 0.12 * fingerCurl, 0, 'XYZ');
      this._poseBone(`${side}HandThumb2`, 0.22 * fingerCurl, 0, 0, 'XYZ');
    }

    // 4. Full Co-Articulated 15-Shape Viseme + Jaw + Lip + Tongue + ARKit-Style Micro-Expressions
    this._setMorph('Jaw_Down', face.Jaw_Down);
    this._setMorph('MouthOpen', face.MouthOpen);
    this._setMorph('AI', face.AI);
    this._setMorph('O', face.O);
    this._setMorph('E', face.E);
    this._setMorph('U', face.U);
    this._setMorph('WQ', face.WQ);
    this._setMorph('CDGKNRST', face.CDGKNRST);
    this._setMorph('L', face.L);
    this._setMorph('MBP', face.MBP);
    this._setMorph('FV', face.FV);
    this._setMorph('Rest', face.Rest);

    // Lip funnel/pucker, roll-in/out, upper/lower lip parting, tongue lift, and subtle lateral jaw shift
    this._setMorph('MouthNarrow_Left', face.MouthNarrow);
    this._setMorph('MouthNarrow_Right', face.MouthNarrow);
    this._setMorph('MouthWhistle_NarrowAdjust_Left', face.MouthWhistle);
    this._setMorph('MouthWhistle_NarrowAdjust_Right', face.MouthWhistle);
    this._setMorph('UpperLipUp_Left', face.UpperLipUp);
    this._setMorph('UpperLipUp_Right', face.UpperLipUp);
    this._setMorph('LowerLipDown_Left', face.LowerLipDown);
    this._setMorph('LowerLipDown_Right', face.LowerLipDown);
    this._setMorph('UpperLipIn', face.UpperLipIn);
    this._setMorph('UpperLipOut', face.UpperLipOut);
    this._setMorph('LowerLipIn', face.LowerLipIn);
    this._setMorph('LowerLipOut', face.LowerLipOut);
    this._setMorph('MouthUp', face.MouthUp);
    this._setMorph('TongueUp', face.TongueUp);
    this._setMorph('Jaw_Left', Math.max(0, face.JawShift));
    this._setMorph('Jaw_Right', Math.max(0, -face.JawShift));
    this._setMorph('CheekPuff_Left', face.CheekPuff);
    this._setMorph('CheekPuff_Right', face.CheekPuff);

    // Authentic Duchenne smile (smile + eye squint + subtle nose crinkle) + asymmetric brow accents
    this._setMorph('Smile_Left', face.Smile);
    this._setMorph('Smile_Right', face.Smile);
    this._setMorph('Squint_Left', face.Squint);
    this._setMorph('Squint_Right', face.Squint);
    this._setMorph('BrowsUp_Left', face.BrowsUpL);
    this._setMorph('BrowsUp_Right', face.BrowsUpR);
    this._setMorph('EyesWide_Left', face.EyesWide);
    this._setMorph('EyesWide_Right', face.EyesWide);
    this._setMorph('NoseScrunch_Left', face.NoseScrunch);
    this._setMorph('NoseScrunch_Right', face.NoseScrunch);

    // Keep Eyes_Warren cleanly inside sockets (never displace eye bones out of rest pose)
    // and ensure right/left eyeballs stay strictly aligned with Head_Warren mesh.

    // 5. Natural Eye Blinking via real Blink_Left / Blink_Right blendshapes
    this.blinkTimer -= dt;
    if (this.blinkTimer <= 0) {
      this.blinkAmount = 1;
      this.blinkTimer = 2.6 + Math.random() * 3.5;
    }
    let blinkVal = 0;
    if (this.blinkAmount > 0) {
      this.blinkAmount = Math.max(0, this.blinkAmount - dt * 7.5);
      blinkVal = Math.sin(this.blinkAmount * Math.PI);
    }
    this._setMorph('Blink_Left', blinkVal);
    this._setMorph('Blink_Right', blinkVal);
  }
}
