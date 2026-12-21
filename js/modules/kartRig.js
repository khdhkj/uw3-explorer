/**
 * kartRig.js
 * Assembles the original Kart GLB + Character GLB + Ground Blob Shadow,
 * and drives wheel spin/steering, booster flap/flame FX, and character animations/expressions.
 */
import * as THREE from 'three';
import { disposeObject3D } from './assetManager.js';

export class KartRig {
  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'PlayerKartRig';

    this.chassisGroup = new THREE.Group();
    this.root.add(this.chassisGroup);

    this.kartRoot = null;
    this.charMount = new THREE.Group();
    this.charMount.name = 'CharacterMount';
    this.chassisGroup.add(this.charMount);

    this.charRoot = null;
    this.faceMesh = null;
    this.faceTextures = {};
    this.currentFaceKey = 'f00';
    this.autoExpression = true;

    this.frontSteerPivots = []; // wrapped front tires for clean Y-steer + X-spin
    this.wheelSpinNodes = [];
    this.boosterNodes = [];
    this.modNodes = [];

    this.shadowPlane = null;
    this.kartSpec = null;
    this.charSpec = null;

    this.wheelAngle = 0;
    this.boostAmount = 0; // 0..1 smooth transition
  }

  attachShadow(shadowTexture) {
    if (this.shadowPlane) {
      this.root.remove(this.shadowPlane);
      disposeObject3D(this.shadowPlane);
    }
    const geo = new THREE.PlaneGeometry(2.35, 3.05);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      map: shadowTexture,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1
    });
    this.shadowPlane = new THREE.Mesh(geo, mat);
    this.shadowPlane.position.y = 0.03;
    this.root.add(this.shadowPlane);
  }

  setKart({ spec, scene: kartScene }) {
    if (this.kartRoot) {
      this.chassisGroup.remove(this.kartRoot);
      disposeObject3D(this.kartRoot);
    }
    this.kartSpec = spec;
    this.kartRoot = kartScene;
    this.frontSteerPivots = [];
    this.wheelSpinNodes = [];
    this.boosterNodes = [];
    this.modNodes = [];

    const tireWraps = [];
    kartScene.traverse((obj) => {
      const nl = (obj.name || '').toLowerCase();
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
      if (nl === 'tire0' || nl === 'tire1' || nl === 'tire2' || nl === 'tire3') {
        tireWraps.push({ obj, isFront: nl === 'tire0' || nl === 'tire1' });
      } else if (obj.userData?.partType === 'booster' || nl.includes('booster')) {
        obj.visible = false;
        obj.traverse((m) => {
          if (m.isMesh && m.material) {
            m.castShadow = false;
            m.material.transparent = true;
            m.material.blending = THREE.AdditiveBlending;
            m.material.depthWrite = false;
          }
        });
        this.boosterNodes.push({ obj, baseScale: obj.scale.clone() });
      } else if (obj.userData?.partType === 'mod' || nl.startsWith('mod')) {
        this.modNodes.push({ obj, basePos: obj.position.clone(), baseRot: obj.rotation.clone(), name: nl });
      }
    });

    // Wrap front tires in steer pivot so steering (Y) and rolling (X) never gimbal-conflict
    for (const tw of tireWraps) {
      if (tw.isFront && tw.obj.parent) {
        const pivot = new THREE.Group();
        pivot.name = `${tw.obj.name}_steerPivot`;
        pivot.position.copy(tw.obj.position);
        tw.obj.parent.add(pivot);
        tw.obj.position.set(0, 0, 0);
        pivot.add(tw.obj);
        this.frontSteerPivots.push(pivot);
      }
      this.wheelSpinNodes.push(tw.obj);
    }

    this.chassisGroup.add(kartScene);
    this._syncSeatPosition();
  }

  setCharacter({ spec, scene: charScene, faces }) {
    if (this.charRoot) {
      this.charMount.remove(this.charRoot);
      disposeObject3D(this.charRoot);
    }
    this.charSpec = spec;
    this.charRoot = charScene;
    this.faceTextures = faces || {};
    this.faceMesh = null;

    charScene.traverse((obj) => {
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        if ((obj.name || '').toLowerCase().includes('face')) {
          this.faceMesh = obj;
        }
      }
    });

    this.charMount.add(charScene);
    this._syncSeatPosition();
    this.setExpression(this.currentFaceKey);
  }

  _syncSeatPosition() {
    const seat = this.kartSpec?.seat || [0, 0.41, 0.15];
    const off = this.charSpec?.seatOffset || [0, -0.06, -0.05];
    this.charMount.position.set(seat[0] + off[0], seat[1] + off[1], seat[2] + off[2]);
  }

  setExpression(faceKey) {
    this.currentFaceKey = faceKey;
    if (this.faceMesh && this.faceTextures[faceKey]) {
      const mat = this.faceMesh.material;
      if (mat) {
        mat.map = this.faceTextures[faceKey];
        mat.needsUpdate = true;
      }
    }
  }

  setWireframe(enabled) {
    this.chassisGroup.traverse((obj) => {
      if (obj.isMesh && obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) m.wireframe = enabled;
      }
    });
  }

  updateAnimation(time, dt, { speed = 0, steer = 0, boosting = false, drifting = false }) {
    // 1. Wheel spin (radius ~ 0.22m -> angular vel = v / r)
    this.wheelAngle += (speed / 0.23) * dt;
    for (const w of this.wheelSpinNodes) {
      w.rotation.x = this.wheelAngle;
    }
    // 2. Front wheel steering angle
    const targetSteer = THREE.MathUtils.clamp(steer, -1, 1) * 0.42;
    for (const p of this.frontSteerPivots) {
      p.rotation.y = THREE.MathUtils.lerp(p.rotation.y, targetSteer, Math.min(1, dt * 14));
    }

    // 3. Smooth booster animation (SR-series transforming rear engine flaps + flames!)
    const targetBoost = boosting ? 1 : 0;
    this.boostAmount = THREE.MathUtils.lerp(this.boostAmount, targetBoost, Math.min(1, dt * 8));

    for (const b of this.boosterNodes) {
      b.obj.visible = this.boostAmount > 0.05;
      if (b.obj.visible) {
        const flicker = 0.88 + Math.sin(time * 42 + b.obj.id) * 0.18;
        const s = (0.4 + this.boostAmount * 0.75) * flicker;
        b.obj.scale.set(b.baseScale.x * s, b.baseScale.y * s, b.baseScale.z * s * 1.25);
      }
    }

    for (const m of this.modNodes) {
      // Subtle SR booster transformation (rear modules open/extend slightly on boost)
      if (m.name.startsWith('mod1')) {
        m.obj.position.z = m.basePos.z - this.boostAmount * 0.14;
      } else if (m.name.startsWith('mod2') || m.name.startsWith('mod6')) {
        m.obj.position.y = m.basePos.y + this.boostAmount * 0.08;
        m.obj.rotation.x = m.baseRot.x - this.boostAmount * 0.14;
      } else if (m.name.startsWith('mod4')) {
        m.obj.position.x = m.basePos.x + this.boostAmount * 0.06;
      } else if (m.name.startsWith('mod5')) {
        m.obj.position.x = m.basePos.x - this.boostAmount * 0.06;
      }
    }

    // 4. Chassis subtle engine vibration, turn roll & boost pitch
    const idleVib = Math.sin(time * 28) * (0.004 + this.boostAmount * 0.006);
    this.chassisGroup.position.y = idleVib;
    const targetRoll = -steer * Math.min(1, Math.abs(speed) / 25) * (drifting ? 0.11 : 0.055);
    const targetPitch = -this.boostAmount * 0.04;
    this.chassisGroup.rotation.z = THREE.MathUtils.lerp(this.chassisGroup.rotation.z, targetRoll, Math.min(1, dt * 10));
    this.chassisGroup.rotation.x = THREE.MathUtils.lerp(this.chassisGroup.rotation.x, targetPitch, Math.min(1, dt * 8));

    // 5. Character riding animation (breathing, steering lean, boost crouch)
    if (this.charRoot) {
      const breathe = Math.sin(time * 3.8) * 0.014;
      this.charRoot.position.y = breathe;
      this.charRoot.rotation.z = THREE.MathUtils.lerp(this.charRoot.rotation.z, -steer * 0.22, Math.min(1, dt * 10));
      this.charRoot.rotation.y = THREE.MathUtils.lerp(this.charRoot.rotation.y, steer * 0.24, Math.min(1, dt * 10));
      this.charRoot.rotation.x = THREE.MathUtils.lerp(this.charRoot.rotation.x, this.boostAmount * 0.16, Math.min(1, dt * 8));
    }

    // 6. Auto expression reactions
    if (this.autoExpression) {
      const desired = boosting ? 'f01' : (drifting ? 'f02' : 'f00');
      if (desired !== this.currentFaceKey && this.faceTextures[desired]) {
        this.setExpression(desired);
      }
    }
  }
}
