/**
 * cameraController.js
 * 4-mode Camera System for Stage 2:
 *  - chase : Classic KartRider 3rd-person spring-damped chase camera with boost FOV kick
 *  - orbit : Free 360° OrbitControls around kart for detailed model/material/shadow inspection
 *  - driver: 1st-person cockpit/hood perspective
 *  - tour  : Cinematic flythrough along the track's real s00000/default spline
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export class CameraController {
  constructor(domElement, aspect) {
    this.camera = new THREE.PerspectiveCamera(62, aspect, 0.2, 2600);
    this.controls = new OrbitControls(this.camera, domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxDistance = 120;
    this.controls.minDistance = 2.0;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.enabled = false;

    this.mode = 'chase';
    this.currentPos = new THREE.Vector3();
    this.currentLook = new THREE.Vector3();
    this.initialized = false;
    this.tourT = 0;
    this.tourCurve = null;
  }

  setTrackWaypoints(waypoints) {
    this.tourT = 0;
    if (waypoints && waypoints.length >= 4) {
      const pts = waypoints.map((p) => new THREE.Vector3(p[0], p[1] + 9.5, p[2]));
      this.tourCurve = new THREE.CatmullRomCurve3(pts, true);
    } else {
      this.tourCurve = null;
    }
  }

  setMode(mode, kartPos, kartYaw) {
    this.mode = mode;
    this.controls.enabled = mode === 'orbit';
    if (mode === 'orbit' && kartPos) {
      const back = new THREE.Vector3(-Math.sin(kartYaw), 0, -Math.cos(kartYaw));
      this.camera.position.copy(kartPos).addScaledVector(back, 5.2).add(new THREE.Vector3(2.2, 2.5, 0));
      this.controls.target.set(kartPos.x, kartPos.y + 0.85, kartPos.z);
      this.controls.update();
    } else if (mode === 'chase') {
      this.initialized = false;
    }
  }

  snapToKart(kartPos, kartYaw) {
    const fwd = new THREE.Vector3(Math.sin(kartYaw), 0, Math.cos(kartYaw));
    this.currentPos.copy(kartPos).addScaledVector(fwd, -6.2).add(new THREE.Vector3(0, 2.9, 0));
    this.currentLook.copy(kartPos).addScaledVector(fwd, 5.0).add(new THREE.Vector3(0, 0.9, 0));
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);
    this.initialized = true;
  }

  resize(width, height) {
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  update(dt, kartPos, kartYaw, { speed = 0, boosting = false }) {
    const targetFov = this.mode === 'chase' ? (62 + Math.min(1, Math.abs(speed) / 50) * 6 + (boosting ? 11 : 0))
                    : this.mode === 'driver' ? (72 + (boosting ? 10 : 0))
                    : 58;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, Math.min(1, dt * 6));
      this.camera.updateProjectionMatrix();
    }

    if (this.mode === 'orbit') {
      this.controls.target.lerp(new THREE.Vector3(kartPos.x, kartPos.y + 0.85, kartPos.z), Math.min(1, dt * 8));
      this.controls.update();
      return;
    }

    if (this.mode === 'tour' && this.tourCurve) {
      this.tourT = (this.tourT + dt * 0.022) % 1;
      const p = this.tourCurve.getPointAt(this.tourT);
      const look = this.tourCurve.getPointAt((this.tourT + 0.03) % 1);
      look.y -= 5.5;
      this.camera.position.lerp(p, Math.min(1, dt * 4));
      this.currentLook.lerp(look, Math.min(1, dt * 4));
      this.camera.lookAt(this.currentLook);
      return;
    }

    const fwd = new THREE.Vector3(Math.sin(kartYaw), 0, Math.cos(kartYaw));

    if (this.mode === 'driver') {
      const eye = kartPos.clone().add(new THREE.Vector3(0, 1.18, 0)).addScaledVector(fwd, 0.52);
      const look = eye.clone().addScaledVector(fwd, 18).add(new THREE.Vector3(0, -0.6, 0));
      this.camera.position.copy(eye);
      this.camera.lookAt(look);
      return;
    }

    // Default: Chase Cam
    const dist = 5.9 + (boosting ? 0.85 : 0);
    const height = 2.75 + (boosting ? -0.15 : 0);
    const desiredPos = kartPos.clone().addScaledVector(fwd, -dist).add(new THREE.Vector3(0, height, 0));
    const desiredLook = kartPos.clone().addScaledVector(fwd, 5.5).add(new THREE.Vector3(0, 0.95, 0));

    if (!this.initialized) {
      this.currentPos.copy(desiredPos);
      this.currentLook.copy(desiredLook);
      this.initialized = true;
    } else {
      const s = 1 - Math.exp(-8.5 * dt);
      this.currentPos.lerp(desiredPos, s);
      this.currentLook.lerp(desiredLook, 1 - Math.exp(-12 * dt));
    }
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);
  }
}
