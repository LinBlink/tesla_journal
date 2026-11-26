import * as THREE from './vendor/three/three.module.min.js';
import { GLTFLoader } from './vendor/three/GLTFLoader.js';
import { DRACOLoader } from './vendor/three/DRACOLoader.js';
import { OrbitControls } from './vendor/three/OrbitControls.js';
import { RoomEnvironment } from './vendor/three/RoomEnvironment.js';

let cachedScenePromise = null;
let activeCleanup = null;
let activeUpdater = null;
let activePayload = null;

function isEnglish() {
  return typeof document !== 'undefined' && document.documentElement.lang === 'en';
}

function loadModel() {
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
          resolve(gltf.scene);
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

function buildStudioEnvironment(pmrem) {
  const envScene = new RoomEnvironment();
  const geo = new THREE.PlaneGeometry(8.5, 1.3);
  const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.45, 1.5, 1.62), side: THREE.DoubleSide });
  const softbox = new THREE.Mesh(geo, mat);
  softbox.position.set(0, 5.4, 0.25);
  softbox.rotation.set(Math.PI / 2, 0, 0);
  envScene.add(softbox);

  const tex = pmrem.fromScene(envScene, 0.045).texture;
  geo.dispose();
  mat.dispose();
  return tex;
}

function createShowroomFloorTexture(accentHex = '#60a5fa') {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  const cx = 512;
  const cy = 512;

  ctx.clearRect(0, 0, 1024, 1024);

  const floorGrad = ctx.createRadialGradient(cx, cy, 40, cx, cy, 490);
  floorGrad.addColorStop(0, 'rgba(42, 47, 56, 0.42)');
  floorGrad.addColorStop(0.58, 'rgba(20, 23, 30, 0.28)');
  floorGrad.addColorStop(1, 'rgba(10, 12, 16, 0)');
  ctx.fillStyle = floorGrad;
  ctx.fillRect(0, 0, 1024, 1024);

  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(0.45, 0.96);
  const aoGrad = ctx.createRadialGradient(0, 0, 40, 0, 0, 380);
  aoGrad.addColorStop(0, 'rgba(0, 0, 0, 0.78)');
  aoGrad.addColorStop(0.62, 'rgba(0, 0, 0, 0.36)');
  aoGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = aoGrad;
  ctx.beginPath();
  ctx.arc(0, 0, 380, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.13)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, 426, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = accentHex;
  ctx.globalAlpha = 0.32;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(cx, cy, 416, 0, Math.PI * 2);
  ctx.stroke();

  ctx.globalAlpha = 0.24;
  ctx.strokeStyle = '#d6dce6';
  for (let deg = 0; deg < 360; deg += 10) {
    const rad = (deg * Math.PI) / 180;
    const inner = deg % 30 === 0 ? 434 : 440;
    const outer = 447;
    ctx.lineWidth = deg % 30 === 0 ? 2.2 : 1.1;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(rad) * inner, cy + Math.sin(rad) * inner);
    ctx.lineTo(cx + Math.cos(rad) * outer, cy + Math.sin(rad) * outer);
    ctx.stroke();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function applyStudioMaterials(root) {
  const disposable = [];
  const lightMats = { head: [], tail: [], cabin: [] };

  const bodyPaint = new THREE.MeshPhysicalMaterial({
    color: 0x0e1117,
    metalness: 0.48,
    roughness: 0.24,
    clearcoat: 1.0,
    clearcoatRoughness: 0.055,
    reflectivity: 0.92,
    envMapIntensity: 1.18,
    side: THREE.DoubleSide,
  });
  const glassTint = new THREE.MeshPhysicalMaterial({
    color: 0x0a0f18,
    metalness: 0.08,
    roughness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    transparent: true,
    opacity: 0.68,
    depthWrite: false,
    envMapIntensity: 1.55,
    side: THREE.DoubleSide,
  });
  disposable.push(bodyPaint, glassTint);

  const matCache = new Map();
  const buildFromOriginal = (mat, key, factory) => {
    const cacheKey = `${key}:${mat?.uuid || 'none'}`;
    if (matCache.has(cacheKey)) return matCache.get(cacheKey);
    const created = factory(mat);
    disposable.push(created);
    matCache.set(cacheKey, created);
    return created;
  };

  const swapMaterial = (mat) => {
    if (!mat) return mat;
    const name = (mat.name || '').toLowerCase();
    const map = mat.map || null;
    const emissiveMap = mat.emissiveMap || null;
    const side = mat.side ?? THREE.DoubleSide;

    if (name.startsWith('primary')) return bodyPaint;
    if (name.startsWith('glass')) return glassTint;

    if (name === 'wheels.009' || name === 'wheels.005') {
      return buildFromOriginal(mat, 'tire', () => new THREE.MeshStandardMaterial({
        color: 0x2f333a,
        map,
        metalness: 0.04,
        roughness: 0.88,
        envMapIntensity: 0.45,
        side,
      }));
    }

    if (name.startsWith('wheels')) {
      if (name === 'wheels.010') {
        return buildFromOriginal(mat, 'rotor', () => new THREE.MeshStandardMaterial({
          color: 0xadb5c2,
          map,
          metalness: 0.88,
          roughness: 0.28,
          envMapIntensity: 1.15,
          side,
        }));
      }
      return buildFromOriginal(mat, 'rim', () => new THREE.MeshPhysicalMaterial({
        color: 0x5c6370,
        map,
        metalness: 0.78,
        roughness: 0.28,
        clearcoat: 0.35,
        clearcoatRoughness: 0.25,
        envMapIntensity: 1.2,
        side,
      }));
    }

    if (name.startsWith('hub_r')) {
      return buildFromOriginal(mat, 'hub', () => new THREE.MeshStandardMaterial({
        color: 0x9aa2b0,
        map,
        metalness: 0.82,
        roughness: 0.32,
        envMapIntensity: 1.1,
        side,
      }));
    }

    if (name.startsWith('satin_red')) {
      return buildFromOriginal(mat, 'caliper', () => new THREE.MeshPhysicalMaterial({
        color: 0xd91c24,
        map,
        metalness: 0.35,
        roughness: 0.28,
        clearcoat: 0.75,
        clearcoatRoughness: 0.16,
        envMapIntensity: 1.0,
        side,
      }));
    }

    if (name.startsWith('movsteer_1.0.002')) {
      return buildFromOriginal(mat, 'blackout', () => new THREE.MeshPhysicalMaterial({
        color: 0x3b4049,
        map,
        metalness: 0.76,
        roughness: 0.28,
        clearcoat: 0.25,
        envMapIntensity: 1.15,
        side,
      }));
    }

    if (name.includes('front light') || name.startsWith('light_pantulan') || name.startsWith('pantulans')) {
      mat.envMapIntensity = 1.25;
      mat.side = side;
      if (emissiveMap) lightMats.head.push(mat);
      return mat;
    }

    if (name.includes('rear_light') || name.startsWith('tembus_red') || name.startsWith('breaklight')) {
      mat.envMapIntensity = 1.15;
      mat.side = side;
      if (emissiveMap) lightMats.tail.push(mat);
      return mat;
    }

    if (name.startsWith('lcds') || name.startsWith('light_night')) {
      mat.side = side;
      if (emissiveMap) lightMats.cabin.push(mat);
      return mat;
    }

    if (name.startsWith('seat_leather') || name.startsWith('putih')) {
      return buildFromOriginal(mat, 'interior', () => new THREE.MeshStandardMaterial({
        color: 0x424753,
        map,
        roughness: 0.65,
        metalness: 0.04,
        envMapIntensity: 0.65,
        side,
      }));
    }

    mat.envMapIntensity = Math.min(mat.envMapIntensity ?? 1.0, 1.0);
    return mat;
  };

  root.traverse((obj) => {
    if (!obj.isMesh) return;
    const isGlass = Array.isArray(obj.material)
      ? obj.material.some((m) => (m?.name || '').toLowerCase().startsWith('glass'))
      : (obj.material?.name || '').toLowerCase().startsWith('glass');
    obj.castShadow = !isGlass;
    obj.receiveShadow = !isGlass;
    if (isGlass) obj.renderOrder = 2;

    if (Array.isArray(obj.material)) {
      obj.material = obj.material.map(swapMaterial);
    } else if (obj.material) {
      obj.material = swapMaterial(obj.material);
    }
  });

  return { disposable, lightMats };
}

function normalizeCar(root) {
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z) || 1;
  const scale = 5.15 / maxDim;
  root.scale.setScalar(scale);
  root.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
  root.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(root);
}

function createPlateTexture(text = 'MODEL 3') {
  const canvas = document.createElement('canvas');
  canvas.width = 560;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
  grad.addColorStop(0, '#f4fbf6');
  grad.addColorStop(0.32, '#c8ecd4');
  grad.addColorStop(1, '#39b562');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = '#15221a';
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);

  ctx.fillStyle = '#0d1510';
  ctx.font = 'bold 88px "SF Pro Display", "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 4);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function attachLicensePlates(root, scene, carBox) {
  const tex = createPlateTexture('MODEL 3');
  const plateMat = new THREE.MeshPhysicalMaterial({
    map: tex,
    roughness: 0.34,
    metalness: 0.08,
    clearcoat: 0.45,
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

function fmtNum(v, digits = 1) {
  if (v == null || !Number.isFinite(Number(v))) return '—';
  return Number(v).toLocaleString(isEnglish() ? 'en-US' : 'zh-CN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: digits,
  });
}

function buildCalloutSpecs(payload) {
  const en = isEnglish();
  const s = payload?.summary || {};
  const p = s.latest || {};
  const t = s.telemetry || {};
  const vstate = s.state?.state || '';
  const stateLabelMap = en
    ? { online: 'Online', asleep: 'Asleep', offline: 'Offline', driving: 'Driving', charging: 'Charging', updating: 'Updating' }
    : { online: '在线', asleep: '休眠中', offline: '离线', driving: '行驶中', charging: '充电中', updating: '更新中' };
  const stateTxt = stateLabelMap[vstate] || (en ? 'Standby' : '待机');

  const gear = t.gear ? (en ? `Gear ${t.gear}` : `${t.gear} 挡`) : stateTxt;
  const speed = p.speed != null ? `${fmtNum(p.speed, 0)} km/h` : '0 km/h';
  const power = p.power != null ? `${fmtNum(p.power, 0)} kW` : '';
  const odo = p.odometer != null ? `${fmtNum(p.odometer, 1)} km` : '—';

  const bat = p.battery_level != null ? `${fmtNum(p.battery_level, 0)}%` : '—';
  const rng = p.rated_battery_range_km != null ? `${fmtNum(p.rated_battery_range_km, 0)} km` : '—';
  const kwh = t.energy_remaining != null ? `${fmtNum(t.energy_remaining, 1)} kWh` : '';
  const diff = t.brick_diff_mv != null ? (en ? `${fmtNum(t.brick_diff_mv, 0)}mV diff` : `压差 ${fmtNum(t.brick_diff_mv, 0)}mV`) : '';

  const tin = p.inside_temp != null ? `${fmtNum(p.inside_temp, 1)}°C` : '—';
  const tout = p.outside_temp != null ? `${fmtNum(p.outside_temp, 1)}°C` : '—';
  const hvacOn = t.hvac_on ?? p.is_climate_on;
  const mediaTitle = t.media?.title;
  const mediaSub = mediaTitle
    ? `♪ ${mediaTitle}${t.media?.artist ? ` · ${t.media.artist}` : ''}`
    : (hvacOn == null
      ? (en ? 'Climate —' : '温控 —')
      : hvacOn
        ? (en ? `HVAC On${t.driver_temp != null ? ` · ${fmtNum(t.driver_temp, 1)}°C` : ''}` : `空调开${t.driver_temp != null ? ` · ${fmtNum(t.driver_temp, 1)}°C` : ''}`)
        : (en ? 'HVAC Off' : '空调已关'));

  const fl = t.tpms_fl ?? p.tpms_pressure_fl;
  const fr = t.tpms_fr ?? p.tpms_pressure_fr;
  const rl = t.tpms_rl ?? p.tpms_pressure_rl;
  const rr = t.tpms_rr ?? p.tpms_pressure_rr;
  const tpmsText = [fl, fr, rl, rr].some((x) => x != null)
    ? `${fmtNum(fl)}/${fmtNum(fr)} · ${fmtNum(rl)}/${fmtNum(rr)} bar`
    : (en ? 'No TPMS reading' : '暂无胎压');

  const doors = t.doors || {};
  const openDoors = [
    ['df', en ? 'FL' : '主驾'],
    ['pf', en ? 'FR' : '副驾'],
    ['dr', en ? 'RL' : '左后'],
    ['pr', en ? 'RR' : '右后'],
    ['ft', en ? 'Frunk' : '前备箱'],
    ['rt', en ? 'Trunk' : '后备箱'],
  ].filter(([k]) => doors[k]).map(([, label]) => label);
  const doorSummary = openDoors.length
    ? (en ? `Open: ${openDoors.join(',')}` : `开: ${openDoors.join(',')}`)
    : (en ? 'Doors closed' : '门窗关闭');
  const lockTxt = t.locked === true ? (en ? 'Locked' : '已锁车') : t.locked === false ? (en ? 'Unlocked' : '未锁车') : stateTxt;
  const sentryOn = Boolean(t.sentry_mode);
  const portTxt = t.charge_port_open
    ? (en ? 'Port Open' : '充电口开')
    : sentryOn
      ? (en ? 'Sentry Active' : '哨兵警戒中')
      : (en ? `Port Closed${t.charge_limit_soc != null ? ` · ${t.charge_limit_soc}%` : ''}` : `充电口关${t.charge_limit_soc != null ? ` · ${t.charge_limit_soc}%` : ''}`);

  let accent = '#60a5fa';
  let auraColor = null;
  if (vstate === 'charging') {
    accent = '#34d399';
    auraColor = '#34d399';
  } else if (sentryOn) {
    accent = '#e82127';
    auraColor = '#e82127';
  } else if (hvacOn) {
    accent = (t.driver_temp != null && t.driver_temp >= 23) ? '#f59e0b' : '#38bdf8';
    auraColor = accent;
  } else if (vstate === 'driving') {
    accent = '#e82127';
    auraColor = '#e82127';
  } else if (vstate === 'asleep' || vstate === 'offline') {
    accent = '#94a3b8';
  }

  return {
    accent,
    auraColor,
    doors,
    isAsleep: vstate === 'asleep' || vstate === 'offline',
    isCharging: vstate === 'charging',
    isDriving: vstate === 'driving',
    items: [
      {
        id: 'drive',
        tone: vstate === 'driving' ? 'accent' : 'cool',
        kicker: en ? 'DRIVE · MOTOR' : '动力 · 车速',
        title: `${speed} · ${gear}${power ? ` · ${power}` : ''}`,
        sub: en ? `Odometer ${odo}` : `总里程 ${odo}`,
      },
      {
        id: 'cabin',
        tone: hvacOn ? 'warm' : 'neutral',
        kicker: en ? 'CABIN · MEDIA' : '座舱 · 媒体',
        title: en ? `In ${tin} / Out ${tout}` : `内 ${tin} / 外 ${tout}`,
        sub: mediaSub,
      },
      {
        id: 'battery',
        tone: vstate === 'charging' ? 'green' : 'neutral',
        kicker: en ? 'PACK · CELLS' : '电池 · 电芯',
        title: `${bat} · ${rng}`,
        sub: [kwh, diff].filter(Boolean).join(' · ') || (en ? 'Pack ready' : '电池就绪'),
      },
      {
        id: 'tpms',
        tone: t.safety?.tpms_warn ? 'accent' : 'neutral',
        kicker: en ? 'TPMS · TIRES' : '四轮胎压',
        title: tpmsText,
        sub: t.safety?.tpms_rcp_front ? (en ? `Rec ${t.safety.tpms_rcp_front} bar` : `建议 ${t.safety.tpms_rcp_front} bar`) : (en ? 'FL/FR · RL/RR' : '前轮 · 后轮'),
      },
      {
        id: 'security',
        tone: (openDoors.length || sentryOn) ? 'accent' : 'neutral',
        kicker: en ? 'BODY · SECURITY' : '安防 · 门窗',
        title: `${lockTxt} · ${doorSummary}`,
        sub: portTxt,
      },
    ],
  };
}

export async function mountModel3(stage, payload = null) {
  if (!stage) return;
  if (payload) activePayload = payload;
  if (stage.dataset.mounted === '1') {
    if (activeUpdater) activeUpdater(activePayload);
    return;
  }
  stage.dataset.mounted = '1';

  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch {
    stage.classList.add('is-3d-error');
    return;
  }

  const width = stage.clientWidth || 640;
  const height = stage.clientHeight || 380;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, height, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = buildStudioEnvironment(pmrem);
  scene.environment = envTex;

  const camera = new THREE.PerspectiveCamera(32, width / height, 0.1, 60);
  const getFraming = (w, h) => {
    const aspect = w / Math.max(1, h);
    if (aspect < 1.1) {
      return {
        fov: 35,
        cam: new THREE.Vector3(3.48, 1.34, 3.82),
        target: new THREE.Vector3(0, 0.45, 0),
      };
    }
    return {
      fov: 31,
      cam: new THREE.Vector3(3.15, 1.05, 3.38),
      target: new THREE.Vector3(0, 0.44, 0),
    };
  };

  const initialFrame = getFraming(width, height);
  camera.fov = initialFrame.fov;
  camera.position.copy(initialFrame.cam);
  camera.updateProjectionMatrix();

  const keyLight = new THREE.DirectionalLight(0xfffdf8, 2.25);
  keyLight.position.set(4.2, 6.8, 4.5);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 1.0;
  keyLight.shadow.camera.far = 18.0;
  keyLight.shadow.camera.left = -3.4;
  keyLight.shadow.camera.right = 3.4;
  keyLight.shadow.camera.top = 3.4;
  keyLight.shadow.camera.bottom = -3.4;
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.radius = 4;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0xcfe0ff, 1.08);
  rimLight.position.set(-4.6, 2.8, -4.2);
  scene.add(rimLight);

  const fillLight = new THREE.HemisphereLight(0xe2ebf8, 0x12141a, 0.56);
  scene.add(fillLight);

  const floorGeo = new THREE.PlaneGeometry(7.2, 7.2);
  let floorTex = createShowroomFloorTexture('#60a5fa');
  const floorMat = new THREE.MeshBasicMaterial({ map: floorTex, transparent: true, depthWrite: false });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0.002;
  scene.add(floor);

  const auraGeo = new THREE.RingGeometry(2.86, 2.95, 72);
  const auraMat = new THREE.MeshBasicMaterial({
    color: 0xe82127,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const auraRing = new THREE.Mesh(auraGeo, auraMat);
  auraRing.rotation.x = -Math.PI / 2;
  auraRing.position.y = 0.004;
  scene.add(auraRing);

  const shadowGeo = new THREE.PlaneGeometry(7.2, 7.2);
  const shadowMat = new THREE.ShadowMaterial({ opacity: 0.56 });
  const shadowFloor = new THREE.Mesh(shadowGeo, shadowMat);
  shadowFloor.rotation.x = -Math.PI / 2;
  shadowFloor.position.y = 0.005;
  shadowFloor.receiveShadow = true;
  scene.add(shadowFloor);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(initialFrame.target);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.enablePan = false;
  controls.minDistance = 2.4;
  controls.maxDistance = 6.8;
  controls.minPolarAngle = 0.22;
  controls.maxPolarAngle = Math.PI * 0.482;
  controls.autoRotate = true;
  controls.autoRotateSpeed = 0.72;
  controls.update();

  let raf = 0;
  let disposed = false;
  let showLabels = stage.dataset.labels !== 'off';
  let demoDoorsOpen = false;
  let auraEnabled = false;
  let liveDoors = {};

  const svgNS = 'http://www.w3.org/2000/svg';
  const overlaySvg = document.createElementNS(svgNS, 'svg');
  overlaySvg.setAttribute('class', 'model3-leaders');
  overlaySvg.setAttribute('aria-hidden', 'true');
  const calloutLayer = document.createElement('div');
  calloutLayer.className = 'model3-callouts';

  const demoBtn = stage.querySelector('[data-model-demo]');
  const syncDemoBtn = () => {
    if (demoBtn) {
      demoBtn.textContent = isEnglish()
        ? (demoDoorsOpen ? 'Close Doors' : 'Open Doors')
        : (demoDoorsOpen ? '关闭车门' : '演示开门');
      demoBtn.classList.toggle('is-active', demoDoorsOpen);
    }
  };
  const onToggleDemo = () => {
    demoDoorsOpen = !demoDoorsOpen;
    syncDemoBtn();
  };
  if (demoBtn) demoBtn.addEventListener('click', onToggleDemo);

  const labelsBtn = stage.querySelector('[data-model-labels]');
  const syncLabelBtn = () => {
    stage.classList.toggle('hide-labels', !showLabels);
    stage.dataset.labels = showLabels ? 'on' : 'off';
    if (labelsBtn) {
      labelsBtn.textContent = isEnglish()
        ? (showLabels ? 'Labels On' : 'Labels Off')
        : (showLabels ? '标注开' : '标注关');
      labelsBtn.classList.toggle('is-active', showLabels);
    }
  };
  const onToggleLabels = () => {
    showLabels = !showLabels;
    syncLabelBtn();
  };
  if (labelsBtn) labelsBtn.addEventListener('click', onToggleLabels);

  const resetBtn = stage.querySelector('[data-model-reset]');
  const onReset = () => {
    const f = getFraming(stage.clientWidth || 640, stage.clientHeight || 380);
    camera.fov = f.fov;
    camera.position.copy(f.cam);
    camera.updateProjectionMatrix();
    controls.target.copy(f.target);
    controls.autoRotate = true;
    controls.update();
  };
  if (resetBtn) resetBtn.addEventListener('click', onReset);

  const onInteract = () => {
    controls.autoRotate = false;
  };
  controls.addEventListener('start', onInteract);

  const extraDisposables = [floorGeo, floorMat, auraGeo, auraMat, shadowGeo, shadowMat];
  let lightMatsRef = { head: [], tail: [], cabin: [] };
  let anchors = [];
  let hinges = null;
  let carCenterLocal = new THREE.Vector3(0, 0.48, 0);
  const cardNodes = new Map();

  const applyPayloadToScene = (nextPayload) => {
    if (nextPayload) activePayload = nextPayload;
    const spec = buildCalloutSpecs(activePayload);
    liveDoors = spec.doors || {};

    if (floorMat.datasetAccent !== spec.accent) {
      floorMat.datasetAccent = spec.accent;
      const newTex = createShowroomFloorTexture(spec.accent);
      floorMat.map = newTex;
      floorMat.needsUpdate = true;
      if (floorTex) floorTex.dispose();
      floorTex = newTex;
    }

    auraEnabled = Boolean(spec.auraColor);
    if (spec.auraColor) auraMat.color.set(spec.auraColor);

    const headIntensity = spec.isDriving ? 1.4 : spec.isAsleep ? 0.25 : 0.9;
    const tailIntensity = spec.isDriving ? 1.35 : spec.isCharging ? 1.15 : spec.isAsleep ? 0.25 : 0.9;
    const cabinIntensity = spec.isAsleep ? 0.15 : 0.75;
    for (const m of lightMatsRef.head) m.emissiveIntensity = headIntensity;
    for (const m of lightMatsRef.tail) m.emissiveIntensity = tailIntensity;
    for (const m of lightMatsRef.cabin) m.emissiveIntensity = cabinIntensity;

    for (const item of spec.items) {
      const entry = cardNodes.get(item.id);
      if (!entry) continue;
      entry.card.className = `model3-callout tone-${item.tone}`;
      entry.kicker.textContent = item.kicker;
      entry.title.textContent = item.title;
      entry.sub.textContent = item.sub;
    }
  };
  activeUpdater = applyPayloadToScene;

  const resize = () => {
    if (disposed || !stage.isConnected) return;
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    if (!w || !h) return;
    const nextFraming = getFraming(w, h);
    if (Math.abs(camera.fov - nextFraming.fov) > 0.1) {
      camera.fov = nextFraming.fov;
    }
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    overlaySvg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  };

  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
  if (ro) ro.observe(stage);

  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    activeUpdater = null;
    cancelAnimationFrame(raf);
    if (ro) ro.disconnect();
    if (resetBtn) resetBtn.removeEventListener('click', onReset);
    if (labelsBtn) labelsBtn.removeEventListener('click', onToggleLabels);
    if (demoBtn) demoBtn.removeEventListener('click', onToggleDemo);
    controls.removeEventListener('start', onInteract);
    controls.dispose();
    overlaySvg.remove();
    calloutLayer.remove();
    if (floorTex) floorTex.dispose();
    for (const d of extraDisposables) {
      try { d.dispose(); } catch {}
    }
    envTex.dispose();
    pmrem.dispose();
    renderer.dispose();
    if (renderer.domElement.parentNode === stage) renderer.domElement.remove();
    stage.dataset.mounted = '';
  };
  activeCleanup = cleanup;

  const tmpAnchor = new THREE.Vector3();
  const tmpTarget = new THREE.Vector3();
  const tmpCenter = new THREE.Vector3();
  const tmpCamDir = new THREE.Vector3();
  const tmpRel = new THREE.Vector3();

  const updateCallouts = () => {
    if (!showLabels || !anchors.length) return;
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    if (!w || !h) return;

    const compact = w < 560;
    const padX = compact ? 8 : 14;
    const padTop = compact ? 42 : 46;
    const padBot = compact ? 8 : 12;

    tmpCenter.copy(carCenterLocal).project(camera);
    const carScreenX = (tmpCenter.x * 0.5 + 0.5) * w;
    const carScreenY = (-tmpCenter.y * 0.5 + 0.5) * h;

    const placed = [];
    for (const a of anchors) {
      const entry = cardNodes.get(a.id);
      if (!entry) continue;

      tmpAnchor.copy(a.pos).project(camera);
      tmpTarget.copy(a.target).project(camera);

      if (tmpAnchor.z > 1) {
        entry.card.style.opacity = '0';
        entry.line.setAttribute('opacity', '0');
        entry.dot.setAttribute('opacity', '0');
        continue;
      }

      const ax = (tmpAnchor.x * 0.5 + 0.5) * w;
      const ay = (-tmpAnchor.y * 0.5 + 0.5) * h;

      let tx = (tmpTarget.x * 0.5 + 0.5) * w;
      let ty = (-tmpTarget.y * 0.5 + 0.5) * h;

      const dx = tx - carScreenX;
      const dy = ty - carScreenY;
      const dLen = Math.hypot(dx, dy) || 1;
      const minOut = compact ? Math.min(w * 0.34, 132) : Math.min(w * 0.36, 215);
      if (dLen < minOut) {
        tx = carScreenX + (dx / dLen) * minOut;
        ty = carScreenY + (dy / dLen) * minOut;
      }

      const cw = entry.card.offsetWidth || (compact ? 124 : 156);
      const ch = entry.card.offsetHeight || (compact ? 42 : 48);

      const x = Math.max(padX, Math.min(w - cw - padX, tx - cw / 2));
      const y = Math.max(padTop, Math.min(h - ch - padBot, ty - ch / 2));

      tmpRel.copy(a.pos).sub(carCenterLocal).normalize();
      tmpCamDir.copy(camera.position).sub(carCenterLocal).normalize();
      const facing = tmpRel.dot(tmpCamDir);
      const opacity = facing < -0.15 ? 0.68 : facing < 0.15 ? 0.86 : 1.0;

      placed.push({ entry, ax, ay, x, y, cw, ch, opacity });
    }

    const gap = compact ? 5 : 8;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < placed.length; i++) {
        for (let j = i + 1; j < placed.length; j++) {
          const p = placed[i];
          const q = placed[j];
          const overlapX = Math.min(p.x + p.cw, q.x + q.cw) - Math.max(p.x, q.x);
          const overlapY = Math.min(p.y + p.ch, q.y + q.ch) - Math.max(p.y, q.y);
          if (overlapX > -4 && overlapY > -gap) {
            const push = (overlapY + gap) * 0.55;
            if (p.y <= q.y) {
              p.y = Math.max(padTop, p.y - push);
              q.y = Math.min(h - q.ch - padBot, q.y + push);
            } else {
              q.y = Math.max(padTop, q.y - push);
              p.y = Math.min(h - p.ch - padBot, p.y + push);
            }
          }
        }
      }
    }

    for (const p of placed) {
      p.entry.card.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0)`;
      p.entry.card.style.opacity = String(p.opacity);

      const cx = p.x + p.cw / 2;
      const cy = p.y + p.ch / 2;
      const lx = p.ax < p.x ? p.x : p.ax > p.x + p.cw ? p.x + p.cw : cx;
      const ly = p.ay < p.y ? p.y : p.ay > p.y + p.ch ? p.y + p.ch : cy;

      p.entry.line.setAttribute('x1', p.ax.toFixed(1));
      p.entry.line.setAttribute('y1', p.ay.toFixed(1));
      p.entry.line.setAttribute('x2', lx.toFixed(1));
      p.entry.line.setAttribute('y2', ly.toFixed(1));
      p.entry.line.setAttribute('opacity', String((p.opacity * 0.72).toFixed(2)));
      p.entry.dot.setAttribute('cx', p.ax.toFixed(1));
      p.entry.dot.setAttribute('cy', p.ay.toFixed(1));
      p.entry.dot.setAttribute('opacity', String(p.opacity));
    }
  };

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
    const plateDisposables = attachLicensePlates(car, scene, carBox);
    extraDisposables.push(...plateDisposables);

    // Collect hinge nodes for live / interactive door & trunk opening animations
    hinges = [
      { key: 'ft', obj: car.getObjectByName('bonnet_dummy'), axis: 'x', target: 0.62 },
      { key: 'rt', obj: car.getObjectByName('boot_dummy'), axis: 'x', target: -0.78 },
      { key: 'df', obj: car.getObjectByName('door_lf_dummy'), axis: 'z', target: -0.82 },
      { key: 'dr', obj: car.getObjectByName('door_lr_dummy'), axis: 'z', target: -0.72 },
      { key: 'pf', obj: car.getObjectByName('door_rf_dummy'), axis: 'z', target: 0.82 },
      { key: 'pr', obj: car.getObjectByName('door_rr_dummy'), axis: 'z', target: 0.72 },
    ].filter((h) => h.obj);

    const csize = carBox.getSize(new THREE.Vector3());
    const ccenter = carBox.getCenter(new THREE.Vector3());
    carCenterLocal = ccenter.clone();

    anchors = [
      {
        id: 'drive',
        pos: new THREE.Vector3(ccenter.x, carBox.min.y + csize.y * 0.43, carBox.max.z - csize.z * 0.14),
        target: new THREE.Vector3(ccenter.x + 0.12, carBox.min.y + csize.y * 0.85, carBox.max.z + 0.92),
      },
      {
        id: 'cabin',
        pos: new THREE.Vector3(ccenter.x, carBox.max.y - csize.y * 0.04, ccenter.z + csize.z * 0.02),
        target: new THREE.Vector3(ccenter.x, carBox.max.y + 0.72, ccenter.z + 0.08),
      },
      {
        id: 'battery',
        pos: new THREE.Vector3(carBox.max.x - csize.x * 0.05, carBox.min.y + csize.y * 0.25, ccenter.z),
        target: new THREE.Vector3(carBox.max.x + 0.96, carBox.min.y + csize.y * 0.42, ccenter.z),
      },
      {
        id: 'tpms',
        pos: new THREE.Vector3(carBox.min.x + csize.x * 0.05, carBox.min.y + csize.y * 0.24, carBox.max.z - csize.z * 0.22),
        target: new THREE.Vector3(carBox.min.x - 0.92, carBox.min.y + csize.y * 0.36, carBox.max.z - csize.z * 0.12),
      },
      {
        id: 'security',
        pos: new THREE.Vector3(carBox.min.x + csize.x * 0.16, carBox.min.y + csize.y * 0.56, carBox.min.z + csize.z * 0.12),
        target: new THREE.Vector3(carBox.min.x - 0.45, carBox.min.y + csize.y * 0.9, carBox.min.z - 0.82),
      },
    ];

    for (const a of anchors) {
      const line = document.createElementNS(svgNS, 'line');
      line.setAttribute('class', 'model3-leader-line');
      const dot = document.createElementNS(svgNS, 'circle');
      dot.setAttribute('r', '3.5');
      dot.setAttribute('class', 'model3-anchor-dot');
      overlaySvg.appendChild(line);
      overlaySvg.appendChild(dot);

      const card = document.createElement('div');
      card.className = 'model3-callout';
      const kicker = document.createElement('span');
      kicker.className = 'callout-kicker';
      const title = document.createElement('strong');
      title.className = 'callout-title';
      const sub = document.createElement('small');
      sub.className = 'callout-sub';
      card.append(kicker, title, sub);
      calloutLayer.appendChild(card);

      cardNodes.set(a.id, { card, kicker, title, sub, line, dot });
    }

    renderer.domElement.className = 'model3-canvas';
    renderer.domElement.setAttribute('aria-label', isEnglish() ? 'Black Tesla Model 3 3D Model' : '黑色 Tesla Model 3 3D 模型');
    stage.appendChild(renderer.domElement);
    stage.appendChild(overlaySvg);
    stage.appendChild(calloutLayer);
    stage.classList.add('is-3d-ready');
    syncLabelBtn();
    syncDemoBtn();
    applyPayloadToScene(activePayload);
    resize();

    const tick = (nowMs = 0) => {
      if (disposed || !stage.isConnected) {
        cleanup();
        return;
      }
      if (hinges) {
        for (const h of hinges) {
          const wantOpen = demoDoorsOpen || Boolean(liveDoors[h.key]);
          const goal = wantOpen ? h.target : 0;
          h.obj.rotation[h.axis] = THREE.MathUtils.lerp(h.obj.rotation[h.axis], goal, 0.11);
        }
      }
      if (auraEnabled) {
        const pulse = 0.22 + 0.24 * (0.5 + 0.5 * Math.sin(nowMs * 0.0032));
        auraMat.opacity = pulse;
      } else if (auraMat.opacity > 0.01) {
        auraMat.opacity = THREE.MathUtils.lerp(auraMat.opacity, 0, 0.12);
      }
      controls.update();
      renderer.render(scene, camera);
      updateCallouts();
      raf = requestAnimationFrame(tick);
    };
    tick();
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
window.disposeModel3Viewer = () => {
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }
};
