/**
 * main.js
 * Stage 2 Entry Point: 3D Graphics, Original Assets (Karts/Characters/Tracks),
 * Lighting/Shadows, Animations, 4-Mode Camera System & Performance Optimization.
 */
import { AssetManager } from './modules/assetManager.js';
import { SceneManager } from './modules/sceneManager.js';
import { KartRig } from './modules/kartRig.js';
import { CameraController } from './modules/cameraController.js';
import { PreviewDriver } from './modules/previewDriver.js';

const $ = (id) => document.getElementById(id);

class KartWebStage2App {
  constructor() {
    this.canvas = $('viewport-canvas');
    this.assets = new AssetManager();
    this.sceneMgr = new SceneManager(this.canvas);
    this.kartRig = new KartRig();
    this.driver = new PreviewDriver();
    const { width, height } = this.sceneMgr.resize();
    this.camCtrl = new CameraController(this.canvas, width / Math.max(1, height));

    this.sceneMgr.scene.add(this.kartRig.root);

    this.state = {
      trackId: 'track_canel',
      kartId: 'cotton_sr',
      charId: 'dao_00',
      loading: false
    };

    this.clockPrev = performance.now();
    this.elapsed = 0;
    this.fpsFrames = 0;
    this.fpsAccum = 0;
    this.fpsValue = 60;
  }

  setLoading(visible, message = '', pct = 0) {
    const ov = $('loading-overlay');
    if (!ov) return;
    ov.classList.toggle('hidden', !visible);
    if ($('loading-text')) $('loading-text').textContent = message;
    if ($('loading-bar-fill')) $('loading-bar-fill').style.width = `${Math.round(pct * 100)}%`;
  }

  async init() {
    try {
      this.setLoading(true, '에셋 카탈로그 및 원본 물리 프로파일 로드 중...', 0.15);
      const catalog = await this.assets.init();

      this._populateSelectors(catalog);
      this._bindUIEvents();

      const shadowTex = await this.assets.loadShadowTexture();
      this.kartRig.attachShadow(shadowTex);

      await this.selectTrack(this.state.trackId);
      await this.selectKart(this.state.kartId);
      await this.selectCharacter(this.state.charId);

      this.camCtrl.snapToKart(this.driver.pos, this.driver.yaw);
      this.setLoading(false);

      window.addEventListener('resize', () => {
        const { width, height } = this.sceneMgr.resize();
        this.camCtrl.resize(width, height);
      });

      this.clockPrev = performance.now();
      requestAnimationFrame((t) => this._loop(t));
    } catch (err) {
      this.setLoading(true, `초기화 오류: ${err.message}`, 0);
      console.error(err);
    }
  }

  _populateSelectors(catalog) {
    const fill = (selectEl, items, formatLabel) => {
      selectEl.innerHTML = '';
      for (const item of items) {
        const opt = document.createElement('option');
        opt.value = item.id;
        opt.textContent = formatLabel(item);
        selectEl.appendChild(opt);
      }
    };
    fill($('sel-track'), catalog.tracks, (t) => `${t.name} [${t.theme}] (${(t.sizeBytes / 1048576).toFixed(2)} MB)`);
    fill($('sel-kart'), catalog.karts, (k) => `${k.name} (${(k.sizeBytes / 1024).toFixed(0)} KB)`);
    fill($('sel-char'), catalog.characters, (c) => `${c.name} (${(c.sizeBytes / 1024).toFixed(0)} KB)`);
  }

  _bindUIEvents() {
    $('sel-track').addEventListener('change', (e) => this.selectTrack(e.target.value));
    $('sel-kart').addEventListener('change', (e) => this.selectKart(e.target.value));
    $('sel-char').addEventListener('change', (e) => this.selectCharacter(e.target.value));

    // Camera buttons
    document.querySelectorAll('[data-cam]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.cam;
        this._setCameraMode(mode);
      });
    });

    // Drive mode buttons
    document.querySelectorAll('[data-drive]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.drive;
        this.driver.setMode(mode);
        document.querySelectorAll('[data-drive]').forEach((b) => b.classList.toggle('active', b.dataset.drive === mode));
      });
    });

    // Expression buttons
    document.querySelectorAll('[data-face]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const f = btn.dataset.face;
        if (f === 'auto') {
          this.kartRig.autoExpression = true;
        } else {
          this.kartRig.autoExpression = false;
          this.kartRig.setExpression(f);
        }
        document.querySelectorAll('[data-face]').forEach((b) => b.classList.toggle('active', b.dataset.face === f));
      });
    });

    // Boost preview toggle
    $('btn-boost-toggle').addEventListener('click', (e) => {
      this.driver.manualBoostLatch = !this.driver.manualBoostLatch;
      e.currentTarget.classList.toggle('active', this.driver.manualBoostLatch);
    });

    $('btn-reset-pos').addEventListener('click', () => {
      this.driver.resetToStart();
      this.camCtrl.snapToKart(this.driver.pos, this.driver.yaw);
    });

    // Graphics & debug options
    $('sel-quality').addEventListener('change', (e) => this.sceneMgr.applyQuality(e.target.value));
    $('chk-shadows').addEventListener('change', (e) => this.sceneMgr.setShadowsEnabled(e.target.checked));
    $('chk-wireframe').addEventListener('change', (e) => {
      this.sceneMgr.setWireframe(e.target.checked);
      this.kartRig.setWireframe(e.target.checked);
    });
    $('chk-collision').addEventListener('change', (e) => this.sceneMgr.setCollisionDebug(e.target.checked));

    // Toggle sidebar collapse
    $('btn-toggle-panel').addEventListener('click', () => {
      $('control-panel').classList.toggle('collapsed');
    });

    // Keyboard shortcut C for cycling camera
    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyC' && document.activeElement?.tagName !== 'SELECT') {
        const order = ['chase', 'orbit', 'driver', 'tour'];
        const next = order[(order.indexOf(this.camCtrl.mode) + 1) % order.length];
        this._setCameraMode(next);
      } else if (e.code === 'KeyR' && document.activeElement?.tagName !== 'SELECT') {
        this.driver.resetToStart();
        this.camCtrl.snapToKart(this.driver.pos, this.driver.yaw);
      }
    });
  }

  _setCameraMode(mode) {
    this.camCtrl.setMode(mode, this.driver.pos, this.driver.yaw);
    document.querySelectorAll('[data-cam]').forEach((b) => b.classList.toggle('active', b.dataset.cam === mode));
  }

  async selectTrack(trackId) {
    this.state.trackId = trackId;
    const spec = this.assets.getTrackSpec(trackId);
    this.setLoading(true, `트랙 온디맨드 로딩 중: ${spec.name}...`, 0.25);
    const loaded = await this.assets.loadTrack(trackId, (p) => {
      this.setLoading(true, `트랙 온디맨드 로딩 중: ${spec.name} (${Math.round(p * 100)}%)`, 0.2 + p * 0.7);
    });
    this.sceneMgr.setTrack(loaded);
    this.driver.setTrackMeta(loaded.meta);
    this.camCtrl.setTrackWaypoints(loaded.meta.waypoints);
    this.camCtrl.snapToKart(this.driver.pos, this.driver.yaw);

    $('info-track').textContent = `${spec.name} · 재질 ${spec.materials} · 큐브 ${spec.itemcubes} · 체크포인트 ${spec.checkpoints}`;
    this.setLoading(false);
  }

  async selectKart(kartId) {
    this.state.kartId = kartId;
    const spec = this.assets.getKartSpec(kartId);
    this.setLoading(true, `카트 모델 로딩 중: ${spec.name}...`, 0.4);
    const loaded = await this.assets.loadKart(kartId);
    this.kartRig.setKart(loaded);
    this.kartRig.setWireframe($('chk-wireframe').checked);

    const dyn = loaded.dynamics;
    const repairedBadge = dyn?._repairedFromCorruptedRaw ? ' (손상 level1.txt 자동 보정됨)' : '';
    const vmax = dyn ? Math.sqrt(dyn.ForwardAccelForce / dyn.DragFactor).toFixed(1) : '-';
    $('info-kart').textContent = `${spec.name} · 파츠 ${spec.parts}개 · ${spec.level}${repairedBadge} · 이론 최고속 ${vmax} u/s`;
    this.setLoading(false);
  }

  async selectCharacter(charId) {
    this.state.charId = charId;
    const spec = this.assets.getCharSpec(charId);
    this.setLoading(true, `캐릭터 로딩 중: ${spec.name}...`, 0.4);
    const loaded = await this.assets.loadCharacter(charId);
    this.kartRig.setCharacter(loaded);
    this.kartRig.setWireframe($('chk-wireframe').checked);
    $('info-char').textContent = `${spec.name} · 표정 ${Object.keys(loaded.faces).length}종 (f00~f03)`;
    this.setLoading(false);
  }

  _loop(now) {
    requestAnimationFrame((t) => this._loop(t));
    const dt = Math.min(0.05, Math.max(0.001, (now - this.clockPrev) / 1000));
    this.clockPrev = now;
    this.elapsed += dt;

    // 1. Update Stage 2 preview driver & sync kart rig transform
    const drv = this.driver.update(dt, this.elapsed, (x, z, y) => this.sceneMgr.sampleRoadHeight(x, z, y));
    this.kartRig.root.position.copy(drv.pos);
    this.kartRig.root.rotation.y = drv.yaw;

    // 2. Update kart, wheels, booster flaps/flames & character animations
    this.kartRig.updateAnimation(this.elapsed, dt, drv);

    // 3. Update track animations (itemcubes, water, ship, signs) & dynamic shadow frustum
    this.sceneMgr.updateEnvironment(this.elapsed, dt, drv.pos);

    // 4. Update active camera
    this.camCtrl.update(dt, drv.pos, drv.yaw, drv);

    // 5. Render
    this.sceneMgr.render(this.camCtrl.camera);

    // 6. Update lightweight HUD (4x/sec)
    this.fpsFrames++;
    this.fpsAccum += dt;
    if (this.fpsAccum >= 0.25) {
      this.fpsValue = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsFrames = 0;
      this.fpsAccum = 0;
      const st = this.sceneMgr.getRenderStats();
      $('hud-speed').textContent = String(drv.speedKmh).padStart(3, '0');
      $('hud-boost-badge').classList.toggle('active', drv.boosting);
      $('stat-fps').textContent = `${this.fpsValue} FPS`;
      $('stat-calls').textContent = `${st.calls} calls`;
      $('stat-tris').textContent = `${(st.triangles / 1000).toFixed(1)}k tris`;
      $('stat-mem').textContent = `Geo ${st.geometries} / Tex ${st.textures}`;
    }
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const app = new KartWebStage2App();
  app.init();
});
