/**
 * previewDriver.js
 * Stage 2 Visual Preview & Animation Test Controller.
 * Supports:
 *  - auto   : Follows actual track s00000/default spline waypoints to showcase track, lighting & animations
 *  - manual : Responsive keyboard test drive (WASD/Arrows + Space boost) snapped to col_road height
 *  - idle   : Stationary showcase mode for close-up model/material/expression inspection
 * Note: Full KartRider physics & drift state machine will replace this in Stage 3.
 */
import * as THREE from 'three';

export class PreviewDriver {
  constructor() {
    this.mode = 'auto'; // 'auto' | 'manual' | 'idle'
    this.pos = new THREE.Vector3(0, 0, 0);
    this.yaw = 0;
    this.speed = 0;
    this.steer = 0;
    this.boosting = false;
    this.manualBoostLatch = false;
    this.drifting = false;

    this.curve = null;
    this.curveLength = 100;
    this.curveT = 0;
    this.startPos = new THREE.Vector3();
    this.startYaw = 0;

    this.keys = new Set();
    this._bindKeyboard();
  }

  _bindKeyboard() {
    window.addEventListener('keydown', (e) => {
      const k = e.code;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(k)) {
        if (document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'SELECT') {
          e.preventDefault();
        }
      }
      this.keys.add(k);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  setTrackMeta(meta) {
    const sp = meta.startPos || [0, 0, 0];
    this.startPos.set(sp[0], sp[1], sp[2]);
    this.startYaw = meta.startYaw || 0;
    this.pos.copy(this.startPos);
    this.yaw = this.startYaw;
    this.speed = 0;
    this.steer = 0;
    this.curveT = 0;

    if (meta.waypoints && meta.waypoints.length >= 4) {
      const pts = meta.waypoints.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
      this.curve = new THREE.CatmullRomCurve3(pts, true);
      this.curveLength = Math.max(50, this.curve.getLength());
    } else {
      this.curve = null;
      this.curveLength = 100;
    }
  }

  resetToStart() {
    this.pos.copy(this.startPos);
    this.yaw = this.startYaw;
    this.speed = 0;
    this.curveT = 0;
  }

  setMode(mode) {
    this.mode = mode;
    if (mode === 'idle') {
      this.speed = 0;
      this.steer = 0;
      this.drifting = false;
    }
  }

  update(dt, time, sampleRoadHeightFn) {
    const boostKey = this.keys.has('Space') || this.keys.has('ControlLeft') || this.manualBoostLatch;

    if (this.mode === 'idle') {
      this.speed = 0;
      this.steer = 0;
      this.boosting = boostKey;
      this.drifting = false;
      return this.getState();
    }

    if (this.mode === 'auto' && this.curve) {
      // Periodic boost burst on showcase loop
      const autoBoost = (Math.sin(time * 0.55) > 0.65) || boostKey;
      this.boosting = autoBoost;
      const targetSpeed = autoBoost ? 52 : 34;
      this.speed = THREE.MathUtils.lerp(this.speed, targetSpeed, Math.min(1, dt * 3.5));

      this.curveT = (this.curveT + (this.speed * dt) / this.curveLength) % 1;
      const pNow = this.curve.getPointAt(this.curveT);
      const pAhead = this.curve.getPointAt((this.curveT + 0.008) % 1);
      const pFar = this.curve.getPointAt((this.curveT + 0.022) % 1);

      const newYaw = Math.atan2(pAhead.x - pNow.x, pAhead.z - pNow.z);
      const farYaw = Math.atan2(pFar.x - pAhead.x, pFar.z - pAhead.z);
      let dYaw = farYaw - newYaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;

      this.steer = THREE.MathUtils.clamp(dYaw * 2.8, -1, 1);
      this.drifting = Math.abs(this.steer) > 0.55;
      this.yaw = newYaw;
      this.pos.copy(pNow);
      if (sampleRoadHeightFn) {
        this.pos.y = sampleRoadHeightFn(this.pos.x, this.pos.z, this.pos.y);
      }
      return this.getState();
    }

    // Manual preview drive (Stage 2 graphics test)
    const accel = (this.keys.has('KeyW') || this.keys.has('ArrowUp')) ? 1 : 0;
    const brake = (this.keys.has('KeyS') || this.keys.has('ArrowDown')) ? 1 : 0;
    const left  = (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) ? 1 : 0;
    const right = (this.keys.has('KeyD') || this.keys.has('ArrowRight')) ? 1 : 0;
    const driftKey = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');

    const steerIn = left - right;
    this.steer = THREE.MathUtils.lerp(this.steer, steerIn, Math.min(1, dt * 12));
    this.boosting = boostKey && (accel > 0 || this.speed > 5);
    this.drifting = driftKey && Math.abs(this.speed) > 12 && Math.abs(steerIn) > 0;

    const maxSpd = this.boosting ? 62 : 44;
    if (accel) {
      this.speed = Math.min(maxSpd, this.speed + (this.boosting ? 38 : 24) * dt);
    } else if (brake) {
      this.speed = Math.max(-16, this.speed - 34 * dt);
    } else {
      // Air friction stop
      if (Math.abs(this.speed) < 0.35) this.speed = 0;
      else this.speed *= Math.exp(-2.2 * dt);
    }

    if (Math.abs(this.speed) > 0.5) {
      const dir = this.speed >= 0 ? 1 : -1;
      const turnRate = this.drifting ? 2.15 : 1.55;
      this.yaw += this.steer * turnRate * dir * Math.min(1, Math.abs(this.speed) / 14) * dt;
    }

    this.pos.x += Math.sin(this.yaw) * this.speed * dt;
    this.pos.z += Math.cos(this.yaw) * this.speed * dt;
    if (sampleRoadHeightFn) {
      const groundY = sampleRoadHeightFn(this.pos.x, this.pos.z, this.pos.y);
      this.pos.y = THREE.MathUtils.lerp(this.pos.y, groundY, Math.min(1, dt * 18));
    }

    return this.getState();
  }

  getState() {
    return {
      pos: this.pos,
      yaw: this.yaw,
      speed: this.speed,
      speedKmh: Math.round(Math.abs(this.speed) * 3.6),
      steer: this.steer,
      boosting: this.boosting,
      drifting: this.drifting
    };
  }
}
