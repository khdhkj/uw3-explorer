/**
 * assetManager.js
 * On-demand lazy loader & GPU memory manager for Stage 2 3D Web KartRider.
 * Never loads all assets at once; disposes replaced meshes/textures cleanly.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export function disposeObject3D(root) {
  if (!root) return;
  root.traverse((obj) => {
    if (obj.geometry) {
      obj.geometry.dispose();
    }
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        for (const key of ['map', 'emissiveMap', 'alphaMap', 'normalMap', 'roughnessMap', 'metalnessMap']) {
          if (m[key]) m[key].dispose();
        }
        m.dispose();
      }
    }
  });
}

export class AssetManager {
  constructor() {
    this.gltfLoader = new GLTFLoader();
    this.textureLoader = new THREE.TextureLoader();
    this.catalog = null;
    this.dynamics = null;
    this.replaceable = null;
    this.textureCache = new Map();
    this.metaCache = new Map();
    this.collisionCache = new Map();
    this.loadedStats = { kartsLoaded: 0, charsLoaded: 0, tracksLoaded: 0 };
  }

  async init() {
    const [catRes, dynRes, repRes] = await Promise.all([
      fetch('./assets-web/catalog.json'),
      fetch('./assets-web/dynamics/dynamics.json'),
      fetch('./assets-web/replaceable/manifest.json')
    ]);
    if (!catRes.ok) throw new Error('catalog.json 로드 실패');
    this.catalog = await catRes.json();
    this.dynamics = dynRes.ok ? await dynRes.json() : { profiles: {} };
    this.replaceable = repRes.ok ? await repRes.json() : null;
    return this.catalog;
  }

  getKartSpec(id) {
    return this.catalog.karts.find((k) => k.id === id) || this.catalog.karts[0];
  }

  getCharSpec(id) {
    return this.catalog.characters.find((c) => c.id === id) || this.catalog.characters[0];
  }

  getTrackSpec(id) {
    return this.catalog.tracks.find((t) => t.id === id) || this.catalog.tracks[0];
  }

  getDynamicsProfile(levelKey) {
    return this.dynamics?.profiles?.[levelKey] || this.dynamics?.profiles?.level2 || null;
  }

  loadGLB(url, onProgress) {
    return new Promise((resolve, reject) => {
      this.gltfLoader.load(
        url,
        (gltf) => resolve(gltf),
        (evt) => {
          if (onProgress && evt.total > 0) {
            onProgress(Math.min(1, evt.loaded / evt.total));
          }
        },
        (err) => reject(new Error(`GLB 로드 실패 (${url}): ${err?.message || err}`))
      );
    });
  }

  async loadTexture(url, srgb = true) {
    if (this.textureCache.has(url)) {
      return this.textureCache.get(url);
    }
    const tex = await new Promise((resolve, reject) => {
      this.textureLoader.load(
        url,
        (t) => {
          if (srgb) t.colorSpace = THREE.SRGBColorSpace;
          t.flipY = false; // glTF UV convention (v_gltf = 1 - v_obj)
          t.needsUpdate = true;
          resolve(t);
        },
        undefined,
        (err) => reject(err)
      );
    });
    this.textureCache.set(url, tex);
    return tex;
  }

  async loadShadowTexture() {
    const url = this.catalog.ui.kartShadowSingle || this.catalog.ui.kartShadow;
    if (this.textureCache.has(url)) return this.textureCache.get(url);
    const tex = await new Promise((resolve, reject) => {
      this.textureLoader.load(url, (t) => {
        t.colorSpace = THREE.SRGBColorSpace;
        resolve(t);
      }, undefined, reject);
    });
    this.textureCache.set(url, tex);
    return tex;
  }

  async loadKart(kartId, onProgress) {
    const spec = this.getKartSpec(kartId);
    const gltf = await this.loadGLB(spec.glb, onProgress);
    this.loadedStats.kartsLoaded++;
    return { spec, scene: gltf.scene, dynamics: this.getDynamicsProfile(spec.level) };
  }

  async loadCharacter(charId, onProgress) {
    const spec = this.getCharSpec(charId);
    const gltf = await this.loadGLB(spec.glb, onProgress);
    const faces = {};
    for (const [k, url] of Object.entries(spec.faces || {})) {
      try {
        faces[k] = await this.loadTexture(url, true);
      } catch {
        // non-fatal
      }
    }
    this.loadedStats.charsLoaded++;
    return { spec, scene: gltf.scene, faces };
  }

  async loadTrack(trackId, onProgress) {
    const spec = this.getTrackSpec(trackId);
    const [gltf, meta] = await Promise.all([
      this.loadGLB(spec.glb, onProgress),
      this._loadTrackMeta(spec)
    ]);
    const collision = await this._loadTrackCollision(meta.collisionFile);
    this.loadedStats.tracksLoaded++;
    return { spec, scene: gltf.scene, meta, collision };
  }

  async _loadTrackMeta(spec) {
    if (this.metaCache.has(spec.id)) return this.metaCache.get(spec.id);
    const res = await fetch(spec.meta);
    if (!res.ok) throw new Error(`트랙 메타 로드 실패: ${spec.meta}`);
    const data = await res.json();
    this.metaCache.set(spec.id, data);
    return data;
  }

  async _loadTrackCollision(url) {
    if (!url) return { road: [], fence: [] };
    if (this.collisionCache.has(url)) return this.collisionCache.get(url);
    try {
      const res = await fetch(url);
      if (!res.ok) return { road: [], fence: [] };
      const data = await res.json();
      this.collisionCache.set(url, data);
      return data;
    } catch {
      return { road: [], fence: [] };
    }
  }
}
