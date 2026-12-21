/**
 * sceneManager.js
 * Manages Three.js WebGLRenderer, lighting, shadows, sky backdrop, track animations,
 * collision mesh visualization, and road surface height sampling.
 */
import * as THREE from 'three';
import { disposeObject3D } from './assetManager.js';

export class SceneManager {
  constructor(canvas) {
    this.canvas = canvas;
    this.scene = new THREE.Scene();

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance'
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.quality = 'high';
    this.shadowsEnabled = true;
    this.wireframeEnabled = false;
    this.showCollisionDebug = false;

    this.trackGroup = new THREE.Group();
    this.trackGroup.name = 'ActiveTrackRoot';
    this.scene.add(this.trackGroup);

    this.debugGroup = new THREE.Group();
    this.debugGroup.name = 'CollisionDebugGroup';
    this.debugGroup.visible = false;
    this.scene.add(this.debugGroup);

    this.animatedItems = { itemcubes: [], waters: [], ships: [], signs: [] };
    this.roadTriangles = []; // pre-processed AABB + vertices for fast Y sampling
    this.currentMeta = null;

    this._setupLights();
    this._setupSkyBackdrop();
    this.applyQuality('high');
    this.resize();
  }

  _setupLights() {
    this.hemiLight = new THREE.HemisphereLight(0xcce8ff, 0x6d8c52, 0.95);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff7e6, 1.35);
    this.sunLight.position.set(60, 110, 45);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 260;
    const d = 48;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.fillLight = new THREE.DirectionalLight(0xbcdfff, 0.32);
    this.fillLight.position.set(-70, 50, -60);
    this.scene.add(this.fillLight);
  }

  _setupSkyBackdrop() {
    const geo = new THREE.SphereGeometry(1800, 24, 16);
    this.skyUniforms = {
      topColor: { value: new THREE.Color('#3b82f6') },
      bottomColor: { value: new THREE.Color('#bae6fd') }
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = position;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 bottomColor;
        varying vec3 vWorldPos;
        void main() {
          float h = normalize(vWorldPos).y;
          float t = clamp(pow(max(h, 0.0), 0.55), 0.0, 1.0);
          gl_FragColor = vec4(mix(bottomColor, topColor, t), 1.0);
        }
      `
    });
    this.skyDome = new THREE.Mesh(geo, mat);
    this.skyDome.renderOrder = -10;
    this.skyDome.frustumCulled = false;
    this.scene.add(this.skyDome);
  }

  applyQuality(level) {
    this.quality = level;
    const dpr = window.devicePixelRatio || 1;
    if (level === 'low') {
      this.renderer.setPixelRatio(Math.min(dpr, 1.0));
      this.sunLight.shadow.mapSize.set(512, 512);
      this.renderer.shadowMap.enabled = false;
    } else if (level === 'medium') {
      this.renderer.setPixelRatio(Math.min(dpr, 1.5));
      this.sunLight.shadow.mapSize.set(1024, 1024);
      this.renderer.shadowMap.enabled = this.shadowsEnabled;
    } else {
      this.renderer.setPixelRatio(Math.min(dpr, 2.0));
      this.sunLight.shadow.mapSize.set(2048, 2048);
      this.renderer.shadowMap.enabled = this.shadowsEnabled;
    }
    if (this.sunLight.shadow.map) {
      this.sunLight.shadow.map.dispose();
      this.sunLight.shadow.map = null;
    }
  }

  setShadowsEnabled(enabled) {
    this.shadowsEnabled = enabled;
    this.renderer.shadowMap.enabled = enabled && this.quality !== 'low';
    this.sunLight.castShadow = this.renderer.shadowMap.enabled;
  }

  setWireframe(enabled) {
    this.wireframeEnabled = enabled;
    this.trackGroup.traverse((obj) => {
      if (obj.isMesh && obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) m.wireframe = enabled;
      }
    });
  }

  setCollisionDebug(visible) {
    this.showCollisionDebug = visible;
    this.debugGroup.visible = visible;
  }

  setTrack({ scene: trackScene, meta, collision }) {
    // Dispose previous track cleanly
    while (this.trackGroup.children.length > 0) {
      const ch = this.trackGroup.children[0];
      this.trackGroup.remove(ch);
      disposeObject3D(ch);
    }
    while (this.debugGroup.children.length > 0) {
      const ch = this.debugGroup.children[0];
      this.debugGroup.remove(ch);
      disposeObject3D(ch);
    }

    this.animatedItems = { itemcubes: [], waters: [], ships: [], signs: [] };
    this.currentMeta = meta;

    // Apply per-track lighting, fog & sky theme
    const env = meta.environment || {};
    this.skyUniforms.topColor.value.set(env.skyTop || '#3b82f6');
    this.skyUniforms.bottomColor.value.set(env.skyBottom || '#bae6fd');
    this.scene.fog = new THREE.Fog(env.fogColor || '#c8e6ff', env.fogNear ?? 260, env.fogFar ?? 980);
    this.sunLight.color.set(env.sunColor || '#fff7e6');
    this.sunLight.intensity = env.sunIntensity ?? 1.35;
    this.hemiLight.color.set(env.hemiSky || '#cce8ff');
    this.hemiLight.groundColor.set(env.hemiGround || '#6d8c52');
    this.hemiLight.intensity = env.hemiIntensity ?? 0.95;

    const maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());

    trackScene.traverse((obj) => {
      const animTag = obj.userData?.anim;
      if (animTag === 'itemcube') {
        this.animatedItems.itemcubes.push({ obj, baseY: obj.position.y, phase: this.animatedItems.itemcubes.length * 0.55 });
      } else if (animTag === 'ship') {
        this.animatedItems.ships.push({ obj, baseY: obj.position.y, baseZ: obj.position.z });
      } else if (animTag === 'sign') {
        this.animatedItems.signs.push({ obj, baseY: obj.position.y });
      }

      if (obj.isMesh) {
        obj.receiveShadow = true;
        obj.castShadow = animTag === 'itemcube' || animTag === 'ship';
        obj.frustumCulled = true;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          m.wireframe = this.wireframeEnabled;
          if (m.map) {
            m.map.anisotropy = maxAniso;
          }
          if (animTag === 'water' && m.map) {
            m.map.wrapS = THREE.RepeatWrapping;
            m.map.wrapT = THREE.RepeatWrapping;
            this.animatedItems.waters.push(m.map);
          }
          if (m.transparent) {
            m.depthWrite = false;
          }
        }
      }
    });

    this.trackGroup.add(trackScene);

    // Index road collision triangles for fast height snapping + optional wireframe debug
    this._buildCollisionData(collision);
  }

  _buildCollisionData(collision) {
    this.roadTriangles = [];
    const road = collision?.road || [];
    for (let i = 0; i + 8 < road.length; i += 9) {
      const ax = road[i],     ay = road[i + 1], az = road[i + 2];
      const bx = road[i + 3], by = road[i + 4], bz = road[i + 5];
      const cx = road[i + 6], cy = road[i + 7], cz = road[i + 8];
      this.roadTriangles.push({
        ax, ay, az, bx, by, bz, cx, cy, cz,
        minX: Math.min(ax, bx, cx), maxX: Math.max(ax, bx, cx),
        minZ: Math.min(az, bz, cz), maxZ: Math.max(az, bz, cz)
      });
    }

    // Build optional collision debug overlay (road = green, fence = orange)
    if (road.length >= 9) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(road, 3));
      const mat = new THREE.MeshBasicMaterial({ color: 0x22c55e, wireframe: true, transparent: true, opacity: 0.45 });
      const m = new THREE.Mesh(geo, mat);
      m.position.y = 0.08;
      this.debugGroup.add(m);
    }
    const fence = collision?.fence || [];
    if (fence.length >= 9) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(fence, 3));
      const mat = new THREE.MeshBasicMaterial({ color: 0xf97316, wireframe: true, transparent: true, opacity: 0.35 });
      this.debugGroup.add(new THREE.Mesh(geo, mat));
    }
    this.debugGroup.visible = this.showCollisionDebug;
  }

  /**
   * Samples exact road height (Y) directly under (x, z) from col_road triangles.
   * Prevents kart floating on slopes, ramps, and bridges.
   */
  sampleRoadHeight(x, z, refY) {
    let bestY = null;
    let bestDist = Infinity;
    for (let i = 0; i < this.roadTriangles.length; i++) {
      const t = this.roadTriangles[i];
      if (x < t.minX - 0.1 || x > t.maxX + 0.1 || z < t.minZ - 0.1 || z > t.maxZ + 0.1) continue;
      // 2D barycentric test in XZ plane
      const v0x = t.cx - t.ax, v0z = t.cz - t.az;
      const v1x = t.bx - t.ax, v1z = t.bz - t.az;
      const v2x = x - t.ax,    v2z = z - t.az;
      const dot00 = v0x * v0x + v0z * v0z;
      const dot01 = v0x * v1x + v0z * v1z;
      const dot02 = v0x * v2x + v0z * v2z;
      const dot11 = v1x * v1x + v1z * v1z;
      const dot12 = v1x * v2x + v1z * v2z;
      const denom = dot00 * dot11 - dot01 * dot01;
      if (Math.abs(denom) < 1e-8) continue;
      const inv = 1 / denom;
      const u = (dot11 * dot02 - dot01 * dot12) * inv;
      const v = (dot00 * dot12 - dot01 * dot02) * inv;
      if (u >= -0.02 && v >= -0.02 && (u + v) <= 1.02) {
        const y = t.ay + u * (t.cy - t.ay) + v * (t.by - t.ay);
        const dist = Math.abs(y - refY);
        if (dist < 14 && dist < bestDist) {
          bestDist = dist;
          bestY = y;
        }
      }
    }
    return bestY !== null ? bestY : refY;
  }

  updateEnvironment(time, dt, focusPos) {
    // Keep sky dome & shadow frustum centered around kart
    if (focusPos) {
      this.skyDome.position.copy(focusPos);
      this.sunLight.position.set(focusPos.x + 48, focusPos.y + 82, focusPos.z + 36);
      this.sunLight.target.position.copy(focusPos);
      this.sunLight.target.updateMatrixWorld();
    }

    // Animate item cubes (classic KartRider spin & float)
    for (const ic of this.animatedItems.itemcubes) {
      ic.obj.rotation.y += dt * 1.65;
      ic.obj.position.y = ic.baseY + Math.sin(time * 2.8 + ic.phase) * 0.24;
    }
    // Animate water UV scroll
    for (const wtex of this.animatedItems.waters) {
      wtex.offset.y = (wtex.offset.y + dt * 0.14) % 1;
    }
    // Animate ship bobbing
    for (const sh of this.animatedItems.ships) {
      sh.obj.position.y = sh.baseY + Math.sin(time * 1.1) * 0.35;
      sh.obj.rotation.z = Math.sin(time * 0.85) * 0.035;
    }
    // Animate signs
    for (const sg of this.animatedItems.signs) {
      sg.obj.position.y = sg.baseY + Math.sin(time * 3.0) * 0.08;
    }
  }

  resize() {
    const parent = this.canvas.parentElement;
    const w = parent ? parent.clientWidth : window.innerWidth;
    const h = parent ? parent.clientHeight : window.innerHeight;
    this.renderer.setSize(w, h, false);
    return { width: w, height: h };
  }

  render(camera) {
    this.renderer.render(this.scene, camera);
  }

  getRenderStats() {
    const info = this.renderer.info;
    return {
      calls: info.render.calls,
      triangles: info.render.triangles,
      geometries: info.memory.geometries,
      textures: info.memory.textures
    };
  }
}
