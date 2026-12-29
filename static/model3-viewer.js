import * as THREE from './vendor/three/three.module.min.js';
import { GLTFLoader } from './vendor/three/GLTFLoader.js';
import { DRACOLoader } from './vendor/three/DRACOLoader.js';
import { OrbitControls } from './vendor/three/OrbitControls.js';

let cachedScenePromise = null;
let cachedScene = null;
let sharedEnvTex = null;
let activeCleanup = null;
let activeUpdater = null;
let activeDemoSetter = null;
let activePayload = null;
let statsGetter = null;

function isEnglish() {
  return typeof document !== 'undefined' && document.documentElement.lang === 'en';
}

function loadModel() {
  if (cachedScene) return Promise.resolve(cachedScene);
  if (!cachedScenePromise) {
    cachedScenePromise = new Promise((resolve, reject) => {
      const draco = new DRACOLoader();
      draco.setDecoderPath('/vendor/draco/');
      const loader = new GLTFLoader();
      loader.setDRACOLoader(draco);
      loader.load(
        '/model3-black.glb',
        (gltf) => {
          draco.dispose();
          cachedScene = gltf.scene;
          resolve(cachedScene);
        },
        undefined,
        (err) => {
          cachedScenePromise = null;
          draco.dispose();
          reject(err);
        }
      );
    });
  }
  return cachedScenePromise;
}

/**
 * Lightweight studio equirectangular reflection texture (~32KB) replacing
 * runtime RoomEnvironment + PMREMGenerator shader baking.
 */
function getLiteStudioEnv() {
  if (sharedEnvTex) return sharedEnvTex;
  const w = 128;
  const h = 64;
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const v = y / (h - 1);
    for (let x = 0; x < w; x++) {
      const u = x / (w - 1);
      // Dark showroom base with cool sapphire-slate pearl reflection tint (Diamond Black feel)
      let r = 10 + v * 24;
      let g = 13 + v * 28;
      let b = 22 + v * 42;

      // Arched automotive light-tunnel softbox strips overhead (calibrated to avoid white glare blowout)
      const strip1 = Math.exp(-Math.pow((v - 0.90) * 12.0, 2));
      const strip2 = Math.exp(-Math.pow((v - 0.74) * 16.0, 2)) * (0.5 + 0.5 * Math.cos(u * Math.PI * 2));
      const keyBoost = (strip1 * 165 + strip2 * 85);
      r += keyBoost * 0.95;
      g += keyBoost * 0.98;
      b += keyBoost * 1.06;

      // Horizon body-line reflection ribbon (reveals fender & door creases on black lacquer)
      const horizon = Math.exp(-Math.pow((v - 0.50) * 18.0, 2));
      const sideHighlight = 0.35 + 0.85 * (
        Math.exp(-Math.pow((u - 0.16) * 8.0, 2)) +
        Math.exp(-Math.pow((u - 0.42) * 8.0, 2)) +
        Math.exp(-Math.pow((u - 0.76) * 8.0, 2))
      );
      r += horizon * sideHighlight * 58;
      g += horizon * sideHighlight * 72;
      b += horizon * sideHighlight * 104;

      const idx = (y * w + x) * 4;
      data[idx] = Math.min(255, Math.round(r));
      data[idx + 1] = Math.min(255, Math.round(g));
      data[idx + 2] = Math.min(255, Math.round(b));
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  sharedEnvTex = tex;
  return tex;
}

function createShowroomFloorTexture(accentHex = '#60a5fa') {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const cx = 256;
  const cy = 256;

  ctx.clearRect(0, 0, 512, 512);

  const floorGrad = ctx.createRadialGradient(cx, cy, 20, cx, cy, 245);
  floorGrad.addColorStop(0, 'rgba(46, 54, 68, 0.44)');
  floorGrad.addColorStop(0.58, 'rgba(20, 24, 32, 0.26)');
  floorGrad.addColorStop(1, 'rgba(10, 12, 16, 0)');
  ctx.fillStyle = floorGrad;
  ctx.fillRect(0, 0, 512, 512);

  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(0.46, 0.96);
  const aoGrad = ctx.createRadialGradient(0, 0, 20, 0, 0, 190);
  aoGrad.addColorStop(0, 'rgba(0, 0, 0, 0.8)');
  aoGrad.addColorStop(0.62, 'rgba(0, 0, 0, 0.36)');
  aoGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = aoGrad;
  ctx.beginPath();
  ctx.arc(0, 0, 190, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(cx, cy, 213, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = accentHex;
  ctx.globalAlpha = 0.42;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(cx, cy, 207, 0, Math.PI * 2);
  ctx.stroke();

  ctx.globalAlpha = 0.22;
  ctx.strokeStyle = '#d6dce6';
  for (let deg = 0; deg < 360; deg += 15) {
    const rad = (deg * Math.PI) / 180;
    const inner = deg % 45 === 0 ? 217 : 220;
    const outer = 224;
    ctx.lineWidth = deg % 45 === 0 ? 1.4 : 0.8;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(rad) * inner, cy + Math.sin(rad) * inner);
    ctx.lineTo(cx + Math.cos(rad) * outer, cy + Math.sin(rad) * outer);
    ctx.stroke();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function applyStudioMaterials(root) {
  const disposable = [];
  const lightMats = { head: [], fog: [], tail: [], brake: [], cabin: [], indicator: [], reverse: [] };

  // Diamond Black ("星钻黑"): deep obsidian-indigo metallic base + balanced clearcoat sheen
  const bodyPaint = new THREE.MeshPhysicalMaterial({
    color: 0x090c14,
    metalness: 0.48,
    roughness: 0.28,
    clearcoat: 0.72,
    clearcoatRoughness: 0.14,
    reflectivity: 0.88,
    envMapIntensity: 1.05,
    side: THREE.FrontSide,
  });
  // Refresh / Star-Diamond Black satin chrome-delete exterior trim (window moldings, door handles, mirror arms)
  const satinBlackTrim = new THREE.MeshStandardMaterial({
    color: 0x151820,
    metalness: 0.58,
    roughness: 0.34,
    envMapIntensity: 1.25,
  });
  const sillTrim = new THREE.MeshStandardMaterial({
    color: 0x13161d,
    metalness: 0.14,
    roughness: 0.68,
    envMapIntensity: 0.72,
  });
  const glassTint = new THREE.MeshStandardMaterial({
    color: 0x0a1019,
    metalness: 0.12,
    roughness: 0.05,
    transparent: true,
    opacity: 0.54,
    depthWrite: false,
    envMapIntensity: 1.45,
    side: THREE.FrontSide,
  });
  const frontLensGlass = new THREE.MeshStandardMaterial({
    color: 0xeaf2ff,
    metalness: 0.08,
    roughness: 0.04,
    transparent: true,
    opacity: 0.2,
    depthWrite: false,
    envMapIntensity: 1.5,
  });
  const tailLensRed = new THREE.MeshStandardMaterial({
    color: 0xaa1118,
    emissive: 0x660b10,
    emissiveIntensity: 0.45,
    metalness: 0.1,
    roughness: 0.12,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
  });
  const emblemChrome = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    metalness: 0.92,
    roughness: 0.18,
    envMapIntensity: 1.55,
  });
  // Gunmetal / dark metallic sport rims matching Diamond Black Model 3 aesthetic
  const alloyMat = new THREE.MeshStandardMaterial({
    color: 0x4b5362,
    metalness: 0.86,
    roughness: 0.24,
    envMapIntensity: 1.35,
  });
  const barrelMat = new THREE.MeshStandardMaterial({
    color: 0x1f242e,
    metalness: 0.62,
    roughness: 0.42,
    envMapIntensity: 0.85,
  });
  const rotorMat = new THREE.MeshStandardMaterial({
    color: 0xaab3c2,
    metalness: 0.88,
    roughness: 0.24,
    envMapIntensity: 1.25,
  });
  const caliperMat = new THREE.MeshStandardMaterial({
    color: 0xdc1e26,
    metalness: 0.34,
    roughness: 0.26,
    envMapIntensity: 1.15,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x1b1e24,
    metalness: 0.04,
    roughness: 0.88,
    envMapIntensity: 0.48,
  });

  // Authentic All-Black Model 3 Interior (distinct dark tones so bolsters & trim read clearly without white wash)
  const cabinBlackLeather = new THREE.MeshStandardMaterial({
    color: 0x20242d,
    metalness: 0.05,
    roughness: 0.52,
    envMapIntensity: 0.98,
  });
  const cabinHeadliner = new THREE.MeshStandardMaterial({
    color: 0x1b1f27,
    metalness: 0.03,
    roughness: 0.78,
    envMapIntensity: 0.78,
  });
  const cabinDoorSuede = new THREE.MeshStandardMaterial({
    color: 0x262b35,
    metalness: 0.06,
    roughness: 0.66,
    envMapIntensity: 0.88,
  });
  const cabinDashPlastic = new THREE.MeshStandardMaterial({
    color: 0x161920,
    metalness: 0.08,
    roughness: 0.58,
    envMapIntensity: 0.88,
  });
  const cabinCarpet = new THREE.MeshStandardMaterial({
    color: 0x12141a,
    metalness: 0.02,
    roughness: 0.92,
    envMapIntensity: 0.52,
  });

  // Calibrated exterior/interior lamps
  const headLedMat = new THREE.MeshStandardMaterial({
    color: 0xf4f8ff,
    emissive: 0xe0f2fe,
    emissiveIntensity: 1.35,
    metalness: 0.1,
    roughness: 0.15,
  });
  const fogLedMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: 0xf1f5f9,
    emissiveIntensity: 0.75,
    metalness: 0.1,
    roughness: 0.18,
  });
  const amberLedMat = new THREE.MeshStandardMaterial({
    color: 0xff8c00,
    emissive: 0xff6a00,
    emissiveIntensity: 0.75,
    metalness: 0.1,
    roughness: 0.2,
  });
  const tailRedMat = new THREE.MeshStandardMaterial({
    color: 0xd91820,
    emissive: 0xd9141c,
    emissiveIntensity: 1.45,
    metalness: 0.1,
    roughness: 0.18,
  });
  const brakeRedMat = new THREE.MeshStandardMaterial({
    color: 0xef232a,
    emissive: 0xef1f26,
    emissiveIntensity: 1.25,
    metalness: 0.1,
    roughness: 0.18,
  });
  const reflectorRedMat = new THREE.MeshStandardMaterial({
    color: 0xb91c1c,
    emissive: 0x7f1d1d,
    emissiveIntensity: 0.35,
    metalness: 0.25,
    roughness: 0.24,
  });
  const reverseWhiteMat = new THREE.MeshStandardMaterial({
    color: 0xdbe3ee,
    emissive: 0xe2e8f0,
    emissiveIntensity: 0.12,
    metalness: 0.15,
    roughness: 0.2,
  });
  const lampChromeMat = new THREE.MeshStandardMaterial({
    color: 0xd8e0ec,
    metalness: 0.92,
    roughness: 0.15,
    envMapIntensity: 1.6,
  });
  const lampBlackHousing = new THREE.MeshStandardMaterial({
    color: 0x10131a,
    metalness: 0.25,
    roughness: 0.4,
    envMapIntensity: 0.85,
  });

  disposable.push(
    bodyPaint, satinBlackTrim, sillTrim, glassTint, frontLensGlass, tailLensRed,
    emblemChrome, alloyMat, barrelMat, rotorMat, caliperMat, tireMat,
    cabinBlackLeather, cabinHeadliner, cabinDoorSuede, cabinDashPlastic, cabinCarpet,
    headLedMat, fogLedMat, amberLedMat, tailRedMat, brakeRedMat, reflectorRedMat,
    reverseWhiteMat, lampChromeMat, lampBlackHousing
  );
  lightMats.head.push(headLedMat);
  lightMats.fog.push(fogLedMat);
  lightMats.tail.push(tailRedMat, tailLensRed, reflectorRedMat);
  lightMats.brake.push(brakeRedMat);
  lightMats.indicator.push(amberLedMat);
  lightMats.reverse.push(reverseWhiteMat);

  const matCache = new Map();
  const buildFromOriginal = (mat, key, factory) => {
    const cacheKey = `${key}:${mat?.uuid || 'none'}`;
    if (matCache.has(cacheKey)) return matCache.get(cacheKey);
    const created = factory(mat);
    disposable.push(created);
    matCache.set(cacheKey, created);
    return created;
  };

  const swapMaterial = (mat, meshName = '') => {
    if (!mat) return mat;
    const name = (mat.name || '').toLowerCase();
    const mName = meshName.toLowerCase();
    const map = mat.map || null;

    // Exterior paint & matte rocker sills
    if (name === 'primary.005' || name === 'primary.007') return sillTrim;
    if (name.startsWith('primary')) return bodyPaint;
    if (name.startsWith('glass')) return glassTint;

    // Per-mesh Lamp Lenses & Emissive Bulbs (prevents shared tembus_red turning headlights red!)
    if (mName.includes('tembus_depan')) return frontLensGlass;
    if (name.startsWith('tembus_red')) return tailLensRed;
    if (name.startsWith('indicator') || mName.includes('turn_indicat')) return amberLedMat;
    if (name.startsWith('breaklight')) return brakeRedMat;
    if (name.includes('rear_light')) return tailRedMat;
    if (name.startsWith('light_pantulan') || name.startsWith('pantulans')) return reflectorRedMat;
    if (name.startsWith('revlight')) return reverseWhiteMat;
    if (mName.includes('chrome_foglight')) return headLedMat; // Upper eyebrow DRL inside headlight
    if (name.startsWith('foglight')) return fogLedMat;
    if (name.includes('front light') || name.startsWith('right_front_light')) return headLedMat;
    if (name.startsWith('back_chrome_light') || name.startsWith('aluminium_light')) return lampChromeMat;
    if (name.startsWith('black_lights') || name.startsWith('front_black')) return lampBlackHousing;

    // Infotainment Screen & Subtle Switch Backlight
    if (name.startsWith('lcds')) {
      return buildFromOriginal(mat, 'lcd', () => {
        const m = new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map,
          emissive: 0x60a5fa,
          emissiveMap: mat.emissiveMap || map,
          emissiveIntensity: 1.05,
          roughness: 0.25,
          metalness: 0.05,
        });
        lightMats.cabin.push(m);
        return m;
      });
    }
    if (name.startsWith('light_night') || name.startsWith('texture_buttons')) {
      return buildFromOriginal(mat, 'cabin_glow', () => {
        const m = new THREE.MeshStandardMaterial({
          color: 0x94a3b8,
          emissive: 0x38bdf8,
          emissiveIntensity: 0.5,
          roughness: 0.4,
        });
        lightMats.cabin.push(m);
        return m;
      });
    }

    // Metallic emblems & interior steering/console aluminum vs exterior Diamond Black trim
    if (name.startsWith('movsteer_1.0.002')) {
      const isEmblemOrInterior =
        mName.includes('chrome_bonnet') ||
        mName.includes('chrome001') ||
        mName.includes('movsteer_10') ||
        mName.includes('aluminium');
      return isEmblemOrInterior ? emblemChrome : satinBlackTrim;
    }
    if (name.startsWith('aluminium2') || name.startsWith('mirror_inside')) return emblemChrome;

    // Authentic Black Interior Materials
    if (name.startsWith('seat_leather')) return cabinBlackLeather;
    if (name.startsWith('putih')) {
      return mName.startsWith('door_') ? cabinDoorSuede : cabinHeadliner;
    }
    if (name.startsWith('door_lf')) return cabinDoorSuede;
    if (name.startsWith('carpet')) return cabinCarpet;
    if (name.startsWith('plastic') || name.startsWith('belt') || name.startsWith('movsteer_1.0.003') || name.startsWith('dvorright')) {
      return cabinDashPlastic;
    }
    if (name.startsWith('chassis') || name.startsWith('hitam') || name.startsWith('just_black') || name.startsWith('suspensi')) {
      return sillTrim;
    }

    // Wheels, Barrel, Rotors & Only Wheel Calipers Red
    if (name === 'wheels.009' || name === 'wheels.005' || name === 'wheels.008') return tireMat;
    if (name === 'wheels.007') return barrelMat;
    if (name === 'wheels.010') return rotorMat;
    if (name.startsWith('wheels')) return alloyMat;
    if (name === 'hub_rb.001' || name === 'hub_rf.002') return caliperMat;
    if (name.startsWith('hub_')) return emblemChrome;
    if (name.startsWith('satin_red')) return cabinDashPlastic;

    mat.envMapIntensity = Math.min(mat.envMapIntensity ?? 1.0, 1.0);
    return mat;
  };

  root.traverse((obj) => {
    if (!obj.isMesh) return;
    const isGlass = Array.isArray(obj.material)
      ? obj.material.some((m) => (m?.name || '').toLowerCase().startsWith('glass'))
      : (obj.material?.name || '').toLowerCase().startsWith('glass');
    const isFrontCover = obj.name.toLowerCase().includes('tembus_depan');
    const isRearCover = !isFrontCover && (Array.isArray(obj.material)
      ? obj.material.some((m) => (m?.name || '').toLowerCase().startsWith('tembus_red'))
      : (obj.material?.name || '').toLowerCase().startsWith('tembus_red'));
    const isInterior = Array.isArray(obj.material)
      ? obj.material.some((m) => /seat_leather|putih|plastic|carpet|door_lf|lcds|belt/.test((m?.name || '').toLowerCase()))
      : /seat_leather|putih|plastic|carpet|door_lf|lcds|belt/.test((obj.material?.name || '').toLowerCase());
    obj.castShadow = !isGlass && !isFrontCover && !isRearCover && !isInterior;
    obj.receiveShadow = false;
    if (isGlass || isFrontCover || isRearCover) obj.renderOrder = 2;

    if (Array.isArray(obj.material)) {
      obj.material = obj.material.map((m) => swapMaterial(m, obj.name));
    } else if (obj.material) {
      obj.material = swapMaterial(obj.material, obj.name);
    }
  });

  return { disposable, lightMats };
}

function normalizeCar(root) {
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z) || 1;
  const scale = 5.05 / maxDim;
  root.scale.setScalar(scale);
  root.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
  root.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(root);
}

function createPlateTexture(text = 'MODEL 3') {
  const canvas = document.createElement('canvas');
  canvas.width = 280;
  canvas.height = 80;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
  grad.addColorStop(0, '#f4fbf6');
  grad.addColorStop(0.32, '#c8ecd4');
  grad.addColorStop(1, '#39b562');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = '#15221a';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, canvas.width - 8, canvas.height - 8);

  ctx.fillStyle = '#0d1510';
  ctx.font = 'bold 42px "SF Pro Display", "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function attachLicensePlates(root, scene, carBox, badge = 'MODEL 3') {
  const tex = createPlateTexture(badge || 'MODEL 3');
  const plateMat = new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.36,
    metalness: 0.08,
    envMapIntensity: 0.85,
  });
  const backingMat = new THREE.MeshStandardMaterial({
    color: 0x111317,
    roughness: 0.55,
    metalness: 0.35,
  });
  const disposables = [tex, plateMat, backingMat];

  const rearSrc = root.getObjectByName('platnomor_platnomor.1_0');
  const rearAlt = root.getObjectByName('platnomor_platnomor.2_0');
  if (rearSrc) {
    const rbox = new THREE.Box3().setFromObject(rearSrc);
    const rcenter = rbox.getCenter(new THREE.Vector3());
    const rsize = rbox.getSize(new THREE.Vector3());
    const pw = Math.max(0.48, rsize.x * 0.98);
    const ph = pw * 0.285;
    const geo = new THREE.BoxGeometry(pw, ph, 0.014);
    disposables.push(geo);
    const plate = new THREE.Mesh(geo, [
      backingMat, backingMat, backingMat, backingMat, backingMat, plateMat,
    ]);
    plate.position.set(rcenter.x, rcenter.y, rbox.min.z - 0.008);
    plate.rotation.x = 0.12;
    scene.add(plate);
    scene.updateMatrixWorld(true);
    if (rearSrc.parent) rearSrc.parent.attach(plate);
    rearSrc.visible = false;
    if (rearAlt) rearAlt.visible = false;
  }

  const csize = carBox.getSize(new THREE.Vector3());
  const ccenter = carBox.getCenter(new THREE.Vector3());
  const frontTarget = root.getObjectByName('front_bumper_ok_primary_0') || root;
  const raycaster = new THREE.Raycaster(
    new THREE.Vector3(ccenter.x, carBox.min.y + csize.y * 0.27, carBox.max.z + 2.0),
    new THREE.Vector3(0, 0, -1)
  );
  const hits = raycaster.intersectObject(frontTarget, true);
  if (hits.length) {
    const hit = hits[0];
    const pw = csize.x * 0.24;
    const ph = pw * 0.285;
    const geo = new THREE.BoxGeometry(pw, ph, 0.014);
    disposables.push(geo);
    const fplate = new THREE.Mesh(geo, [
      backingMat, backingMat, backingMat, backingMat, plateMat, backingMat,
    ]);
    fplate.position.copy(hit.point).add(new THREE.Vector3(0, 0, 0.014));
    fplate.rotation.x = -0.08;
    scene.add(fplate);
  }
  return disposables;
}

function getTelemetryState(payload) {
  const s = payload?.summary || {};
  const p = s.latest || {};
  const t = s.telemetry || {};
  const vstate = s.state?.state || '';
  const doors = t.doors || {};
  const hvacOn = Boolean(t.hvac_on ?? p.is_climate_on);
  const sentryOn = Boolean(t.sentry_mode);
  const isCharging = vstate === 'charging' || t.charging_state === 'Charging' || (p.power != null && Number(p.power) < 0 && !t.gear);
  const isDriving = vstate === 'driving' || t.gear === 'D' || t.gear === 'R' || Number(p.speed || 0) > 0;
  const isAsleep = vstate === 'asleep' || vstate === 'offline';

  let accent = '#60a5fa';
  if (isCharging) accent = '#34d399';
  else if (sentryOn) accent = '#e82127';
  else if (hvacOn) accent = (t.driver_temp != null && Number(t.driver_temp) >= 23) ? '#f59e0b' : '#38bdf8';
  else if (isDriving) accent = '#e82127';
  else if (isAsleep) accent = '#94a3b8';

  return { accent, doors, hvacOn, sentryOn, isCharging, isDriving, isAsleep };
}

export async function mountModel3(stage, payload = null) {
  if (!stage) return;
  if (payload) activePayload = payload;
  const canvasHost = stage.querySelector('.model3-canvas-wrap') || stage;
  if (stage.dataset.mounted === '1') {
    if (activeUpdater) activeUpdater(activePayload);
    return;
  }
  stage.dataset.mounted = '1';

  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }

  const width = canvasHost.clientWidth || stage.clientWidth || 640;
  const height = canvasHost.clientHeight || stage.clientHeight || 360;
  const compact = (window.innerWidth || width) <= 760;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: !compact,
      alpha: true,
      powerPreference: 'low-power',
    });
  } catch {
    stage.classList.add('is-3d-error');
    stage.dataset.mounted = '';
    return;
  }

  const dpr = Math.min(window.devicePixelRatio || 1, compact ? 1.25 : 1.5);
  renderer.setPixelRatio(dpr);
  renderer.setSize(width, height, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.environment = getLiteStudioEnv();

  const camera = new THREE.PerspectiveCamera(32, width / Math.max(1, height), 0.1, 50);
  // Default Front-Left 3/4 view showcases Model 3 Diamond Black nose, LED headlights, hood emblem & rims
  const getFraming = (w, h) => {
    const aspect = w / Math.max(1, h);
    if (aspect < 1.25) {
      return {
        fov: 36,
        cam: new THREE.Vector3(-4.75, 1.70, -5.15),
        target: new THREE.Vector3(0, 0.40, 0),
      };
    }
    return {
      fov: 31,
      cam: new THREE.Vector3(-4.58, 1.60, -4.96),
      target: new THREE.Vector3(0, 0.40, 0),
    };
  };

  const initialFrame = getFraming(width, height);
  camera.fov = initialFrame.fov;
  camera.position.copy(initialFrame.cam);
  camera.updateProjectionMatrix();

  const keyLight = new THREE.DirectionalLight(0xfffdf8, 2.45);
  keyLight.position.set(-4.2, 6.8, -4.5);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(512, 512);
  keyLight.shadow.camera.near = 1.2;
  keyLight.shadow.camera.far = 17.0;
  keyLight.shadow.camera.left = -3.3;
  keyLight.shadow.camera.right = 3.3;
  keyLight.shadow.camera.top = 3.3;
  keyLight.shadow.camera.bottom = -3.3;
  keyLight.shadow.bias = -0.0008;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x9ec5ff, 1.55);
  rimLight.position.set(4.8, 3.1, 4.4);
  scene.add(rimLight);

  const frontFillLight = new THREE.DirectionalLight(0xeef5ff, 0.58);
  frontFillLight.position.set(-1.6, 1.9, -4.9);
  scene.add(frontFillLight);

  const fillLight = new THREE.HemisphereLight(0xdce8ff, 0x161922, 0.88);
  scene.add(fillLight);

  // Calibrated cabin light: reveals black leather bolsters & cockpit without brightening black seats into white/gray
  const cabinLight = new THREE.PointLight(0xe8f1ff, 1.15, 2.4, 1.35);
  cabinLight.position.set(0, 1.05, 0.05);
  cabinLight.castShadow = false;
  scene.add(cabinLight);

  const floorGeo = new THREE.PlaneGeometry(7.0, 7.0);
  let floorTex = createShowroomFloorTexture('#60a5fa');
  const floorMat = new THREE.MeshBasicMaterial({ map: floorTex, transparent: true, depthWrite: false });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0.002;
  scene.add(floor);

  const shadowGeo = new THREE.PlaneGeometry(7.0, 7.0);
  const shadowMat = new THREE.ShadowMaterial({ opacity: 0.48 });
  const shadowFloor = new THREE.Mesh(shadowGeo, shadowMat);
  shadowFloor.rotation.x = -Math.PI / 2;
  shadowFloor.position.y = 0.005;
  shadowFloor.receiveShadow = true;
  scene.add(shadowFloor);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(initialFrame.target);
  controls.enableDamping = true;
  controls.dampingFactor = 0.09;
  controls.enablePan = false;
  controls.autoRotate = false; // Zero-idle-FPS: spin only on user interaction
  controls.minDistance = 2.8;
  controls.maxDistance = 7.8;
  controls.minPolarAngle = 0.22;
  controls.maxPolarAngle = Math.PI * 0.482;
  controls.update();

  let raf = 0;
  let disposed = false;
  let dirty = true;
  let sceneReady = false;
  let stageVisible = true;
  let demoDoorsOpen = Boolean(activePayload?.demoDoors || stage.classList.contains('is-demo'));
  let liveDoors = {};
  let resetGoal = null;
  let renderCount = 0;
  let lastFrameTime = performance.now();
  const extraDisposables = [floorGeo, floorMat, shadowGeo, shadowMat];
  let lightMatsRef = { head: [], fog: [], tail: [], brake: [], cabin: [], indicator: [], reverse: [] };
  let hinges = null;

  const prevCamPos = camera.position.clone();
  const prevTarget = controls.target.clone();

  const renderFrame = (nowMs = performance.now()) => {
    if (disposed || !sceneReady || !stageVisible || document.hidden) {
      raf = 0;
      return;
    }
    const dt = Math.min(0.1, Math.max(0.008, (nowMs - lastFrameTime) / 1000));
    lastFrameTime = nowMs;
    const doorAlpha = 1 - Math.exp(-8.5 * dt);

    let keepGoing = false;

    if (resetGoal) {
      camera.position.lerp(resetGoal.cam, Math.min(1, dt * 10));
      controls.target.lerp(resetGoal.target, Math.min(1, dt * 10));
      if (
        camera.position.distanceToSquared(resetGoal.cam) < 0.0005 &&
        controls.target.distanceToSquared(resetGoal.target) < 0.0005
      ) {
        camera.position.copy(resetGoal.cam);
        controls.target.copy(resetGoal.target);
        resetGoal = null;
      } else {
        keepGoing = true;
      }
    }

    controls.update();
    if (
      camera.position.distanceToSquared(prevCamPos) > 1e-6 ||
      controls.target.distanceToSquared(prevTarget) > 1e-6
    ) {
      prevCamPos.copy(camera.position);
      prevTarget.copy(controls.target);
      keepGoing = true;
    }

    if (hinges) {
      let anyDoorMoved = false;
      for (const h of hinges) {
        const wantOpen = demoDoorsOpen || Boolean(liveDoors[h.key]);
        const goal = wantOpen ? h.target : 0;
        const cur = h.obj.rotation[h.axis];
        const diff = Math.abs(goal - cur);
        if (diff > 0.004) {
          h.obj.rotation[h.axis] = THREE.MathUtils.lerp(cur, goal, doorAlpha);
          anyDoorMoved = true;
          keepGoing = true;
        } else if (cur !== goal) {
          h.obj.rotation[h.axis] = goal;
          anyDoorMoved = true;
        }
      }
      if (anyDoorMoved) {
        renderer.shadowMap.needsUpdate = true;
      }
    }

    renderer.render(scene, camera);
    renderCount += 1;
    dirty = false;

    if (keepGoing || dirty) {
      raf = requestAnimationFrame(renderFrame);
    } else {
      raf = 0;
    }
  };

  const invalidate = (updateShadow = false) => {
    if (disposed) return;
    dirty = true;
    if (updateShadow) renderer.shadowMap.needsUpdate = true;
    if (!raf && sceneReady && stageVisible && !document.hidden) {
      lastFrameTime = performance.now();
      raf = requestAnimationFrame(renderFrame);
    }
  };

  statsGetter = () => ({
    idle: raf === 0,
    rafPending: raf !== 0,
    renderCount,
    dpr,
    shadowAutoUpdate: renderer.shadowMap.autoUpdate,
  });

  const onControlsChange = () => invalidate();
  controls.addEventListener('change', onControlsChange);
  controls.addEventListener('start', onControlsChange);

  const onVisibility = () => {
    if (!document.hidden && dirty) invalidate();
    else if (document.hidden && raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  };
  document.addEventListener('visibilitychange', onVisibility);

  const io = typeof IntersectionObserver !== 'undefined'
    ? new IntersectionObserver((entries) => {
        const entry = entries[0];
        stageVisible = entry ? entry.isIntersecting : true;
        if (!stageVisible && raf) {
          cancelAnimationFrame(raf);
          raf = 0;
        } else if (stageVisible && (dirty || !renderCount)) {
          invalidate();
        }
      }, { threshold: 0.05 })
    : null;
  if (io) io.observe(stage);

  const resetBtn = stage.querySelector('[data-model-reset]');
  const onReset = () => {
    const f = getFraming(canvasHost.clientWidth || 640, canvasHost.clientHeight || 360);
    if (Math.abs(camera.fov - f.fov) > 0.1) {
      camera.fov = f.fov;
      camera.updateProjectionMatrix();
    }
    resetGoal = { cam: f.cam.clone(), target: f.target.clone() };
    invalidate();
  };
  if (resetBtn) resetBtn.addEventListener('click', onReset);

  const applyPayloadToScene = (nextPayload) => {
    if (nextPayload) activePayload = nextPayload;
    if (typeof activePayload?.demoDoors === 'boolean') {
      demoDoorsOpen = activePayload.demoDoors;
    }
    const spec = getTelemetryState(activePayload);
    liveDoors = spec.doors || {};

    if (floorMat.datasetAccent !== spec.accent) {
      floorMat.datasetAccent = spec.accent;
      const newTex = createShowroomFloorTexture(spec.accent);
      floorMat.map = newTex;
      floorMat.needsUpdate = true;
      if (floorTex) floorTex.dispose();
      floorTex = newTex;
    }

    const gear = activePayload?.summary?.telemetry?.gear || '';
    const headIntensity = spec.isDriving ? 1.65 : spec.isAsleep ? 0.2 : 1.05;
    const fogIntensity = spec.isDriving ? 1.0 : spec.isAsleep ? 0.1 : 0.45;
    const tailIntensity = spec.isDriving ? 1.75 : spec.isCharging ? 1.55 : spec.isAsleep ? 0.25 : 1.15;
    const brakeIntensity = spec.isDriving ? 1.45 : spec.isAsleep ? 0.15 : 0.55;
    const cabinIntensity = spec.isAsleep ? 0.25 : 1.05;
    const indicatorIntensity = spec.sentryOn ? 1.1 : spec.isAsleep ? 0.15 : 0.65;
    const reverseIntensity = gear === 'R' ? 1.85 : 0.12;
    for (const m of lightMatsRef.head) m.emissiveIntensity = headIntensity;
    for (const m of lightMatsRef.fog) m.emissiveIntensity = fogIntensity;
    for (const m of lightMatsRef.tail) m.emissiveIntensity = tailIntensity;
    for (const m of lightMatsRef.brake) m.emissiveIntensity = brakeIntensity;
    for (const m of lightMatsRef.cabin) m.emissiveIntensity = cabinIntensity;
    for (const m of lightMatsRef.indicator) m.emissiveIntensity = indicatorIntensity;
    for (const m of lightMatsRef.reverse) m.emissiveIntensity = reverseIntensity;
    cabinLight.intensity = spec.isAsleep ? 0.45 : demoDoorsOpen ? 1.55 : 1.15;
    invalidate(true);
  };
  activeUpdater = applyPayloadToScene;
  activeDemoSetter = (open) => {
    demoDoorsOpen = Boolean(open);
    cabinLight.intensity = demoDoorsOpen ? 1.55 : 1.15;
    invalidate(true);
  };

  const resize = () => {
    if (disposed || !stage.isConnected) return;
    const w = canvasHost.clientWidth || stage.clientWidth;
    const h = canvasHost.clientHeight || stage.clientHeight;
    if (!w || !h) return;
    const nextFraming = getFraming(w, h);
    if (Math.abs(camera.fov - nextFraming.fov) > 0.1) {
      camera.fov = nextFraming.fov;
    }
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    invalidate();
  };

  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
  if (ro) ro.observe(canvasHost);

  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    activeUpdater = null;
    activeDemoSetter = null;
    statsGetter = null;
    cancelAnimationFrame(raf);
    raf = 0;
    if (ro) ro.disconnect();
    if (io) io.disconnect();
    document.removeEventListener('visibilitychange', onVisibility);
    if (resetBtn) resetBtn.removeEventListener('click', onReset);
    controls.removeEventListener('change', onControlsChange);
    controls.removeEventListener('start', onControlsChange);
    controls.dispose();
    if (floorTex) floorTex.dispose();
    for (const d of extraDisposables) {
      try { d.dispose(); } catch {}
    }
    renderer.dispose();
    if (renderer.domElement.parentNode === canvasHost) renderer.domElement.remove();
    stage.dataset.mounted = '';
  };
  activeCleanup = cleanup;

  try {
    const sourceScene = await loadModel();
    if (disposed || !stage.isConnected) {
      cleanup();
      return;
    }
    const car = sourceScene.clone(true);
    const matInfo = applyStudioMaterials(car);
    extraDisposables.push(...matInfo.disposable);
    lightMatsRef = matInfo.lightMats;

    const carBox = normalizeCar(car);
    scene.add(car);
    const badge = activePayload?.badge || 'MODEL 3';
    const plateDisposables = attachLicensePlates(car, scene, carBox, badge);
    extraDisposables.push(...plateDisposables);

    hinges = [
      { key: 'ft', obj: car.getObjectByName('bonnet_dummy'), axis: 'x', target: 0.62 },
      { key: 'rt', obj: car.getObjectByName('boot_dummy'), axis: 'x', target: -0.78 },
      { key: 'df', obj: car.getObjectByName('door_lf_dummy'), axis: 'z', target: -0.82 },
      { key: 'dr', obj: car.getObjectByName('door_lr_dummy'), axis: 'z', target: -0.72 },
      { key: 'pf', obj: car.getObjectByName('door_rf_dummy'), axis: 'z', target: 0.82 },
      { key: 'pr', obj: car.getObjectByName('door_rr_dummy'), axis: 'z', target: 0.72 },
    ].filter((h) => h.obj);

    renderer.domElement.className = 'model3-canvas';
    renderer.domElement.setAttribute('aria-label', isEnglish() ? 'Low-power Black Tesla Model 3 3D Model' : '黑色 Tesla Model 3 低功耗 3D 模型');
    canvasHost.appendChild(renderer.domElement);
    stage.classList.add('is-3d-ready');

    applyPayloadToScene(activePayload);
    for (const h of hinges) {
      const wantOpen = demoDoorsOpen || Boolean(liveDoors[h.key]);
      h.obj.rotation[h.axis] = wantOpen ? h.target : 0;
    }
    sceneReady = true;
    resize();
    if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
    renderer.shadowMap.needsUpdate = true;
    renderer.render(scene, camera);
    renderCount += 1;
    dirty = false;
  } catch {
    stage.classList.add('is-3d-error');
    cleanup();
  }
}

window.mountModel3Viewer = mountModel3;
window.updateModel3Telemetry = (payload) => {
  activePayload = payload;
  if (activeUpdater) activeUpdater(payload);
};
window.setModel3DemoDoors = (open) => {
  if (activePayload) activePayload.demoDoors = Boolean(open);
  if (activeDemoSetter) activeDemoSetter(open);
};
window.disposeModel3Viewer = () => {
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }
};
Object.defineProperty(window, '__model3Stats', {
  get() { return statsGetter ? statsGetter() : null; },
});
