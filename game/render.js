// The renderer: a dusk sky painted by a shader, a warm low sun, the island's
// chunk meshes, three drifting isles with their sunstones, a block highlight
// and a small debris pool. Everything is procedural -- no image, no model, no
// font is fetched; the whole scene is geometry and canvas textures.

import * as THREE from './vendor/three.min.js';
import { COLORS, GRID } from './config.js';
import { meshChunk } from './world.js';

const SUN_DIR = new THREE.Vector3(-0.42, 0.62, 0.66).normalize();

function skyDome() {
  const uniforms = {
    top: { value: new THREE.Color(COLORS.skyTop) },
    horizon: { value: new THREE.Color(COLORS.skyHorizon) },
    voidColor: { value: new THREE.Color(0x05070f) },
    sunDir: { value: SUN_DIR.clone() },
    sunColor: { value: new THREE.Color(COLORS.sun) },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 top;
      uniform vec3 horizon;
      uniform vec3 voidColor;
      uniform vec3 sunDir;
      uniform vec3 sunColor;
      varying vec3 vDir;
      void main() {
        vec3 dir = normalize(vDir);
        float h = clamp(dir.y, -1.0, 1.0);
        vec3 col = mix(horizon, top, pow(clamp(h, 0.0, 1.0), 0.62));
        col = mix(voidColor, col, smoothstep(-0.22, 0.04, h));
        float glow = pow(max(dot(dir, normalize(sunDir)), 0.0), 3.0);
        float disc = pow(max(dot(dir, normalize(sunDir)), 0.0), 220.0);
        col += sunColor * glow * 0.16;
        col += sunColor * disc * 1.4;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(320, 32, 20), material);
  mesh.renderOrder = -2;
  return mesh;
}

function starField(seed) {
  const count = 220;
  const positions = new Float32Array(count * 3);
  let state = seed || 7;
  const rnd = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
  for (let i = 0; i < count; i += 1) {
    const a = rnd() * Math.PI * 2;
    const y = 0.12 + rnd() * 0.85;
    const r = Math.sqrt(1 - y * y);
    positions[i * 3] = Math.cos(a) * r * 260;
    positions[i * 3 + 1] = y * 260;
    positions[i * 3 + 2] = Math.sin(a) * r * 260;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({ color: 0xf8e6c8, size: 1.5, sizeAttenuation: false, transparent: true, opacity: 0.75, depthWrite: false, fog: false });
  const points = new THREE.Points(geometry, material);
  points.renderOrder = -1;
  return points;
}

function glowTexture() {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255, 240, 190, 1)');
  g.addColorStop(0.35, 'rgba(255, 200, 110, 0.55)');
  g.addColorStop(1, 'rgba(255, 170, 80, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** One shared glow sprite texture, built on first use. */
let GLOW = null;

export function createRender(canvas, atlasCanvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(COLORS.fog, 44, 150);

  const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.06, 420);

  const islandGroup = new THREE.Group();
  scene.add(islandGroup);
  islandGroup.add(camera);

  const sky = skyDome();
  scene.add(sky);
  scene.add(starField(19));

  const sunLight = new THREE.DirectionalLight(COLORS.sun, 2.8);
  sunLight.position.copy(SUN_DIR).multiplyScalar(70);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.left = -44;
  sunLight.shadow.camera.right = 44;
  sunLight.shadow.camera.top = 44;
  sunLight.shadow.camera.bottom = -44;
  sunLight.shadow.camera.near = 1;
  sunLight.shadow.camera.far = 180;
  sunLight.shadow.bias = -0.0009;
  sunLight.shadow.normalBias = 0.04;
  scene.add(sunLight);
  scene.add(sunLight.target);

  const hemi = new THREE.HemisphereLight(0x7f8fd4, 0x40283a, 1.05);
  scene.add(hemi);
  const ambient = new THREE.AmbientLight(0xb3bce6, 0.42);
  scene.add(ambient);

  const atlas = new THREE.CanvasTexture(atlasCanvas);
  atlas.magFilter = THREE.NearestFilter;
  atlas.minFilter = THREE.NearestFilter;
  atlas.generateMipmaps = false;
  atlas.colorSpace = THREE.SRGBColorSpace;

  // Lambert keeps the palette warm and cheap; the vertex colours carry the AO
  // and per-face shading, so one material covers the whole island.
  const material = new THREE.MeshLambertMaterial({ map: atlas, vertexColors: true });

  const chunks = new Map();
  const highlight = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(1.004, 1.004, 1.004)),
    new THREE.LineBasicMaterial({ color: 0xfff2cc, transparent: true, opacity: 0.85, depthTest: true }),
  );
  highlight.visible = false;
  islandGroup.add(highlight);

  // The drifting isles ride the island's lean, so a bridge out to one still
  // lines up with it at the far end. They bob on their own on top of that.
  const platformRoot = new THREE.Group();
  islandGroup.add(platformRoot);
  const sunstones = [];

  const debrisMaterial = new THREE.MeshBasicMaterial({ color: 0xffcf7a });
  const debrisGeometry = new THREE.BoxGeometry(0.14, 0.14, 0.14);
  const debris = [];
  const debrisRoot = new THREE.Group();
  scene.add(debrisRoot);

  let glow = null;
  let beaconBeam = null;
  let beaconHalo = null;
  let beaconLit = false;

  // A tiny cube per debris piece: cheap, and it reads clearly against the sky.
  for (let i = 0; i < 46; i += 1) {
    const mesh = new THREE.Mesh(debrisGeometry, debrisMaterial.clone());
    mesh.visible = false;
    mesh.frustumCulled = false;
    debrisRoot.add(mesh);
    debris.push({ mesh, life: 0, vx: 0, vy: 0, vz: 0 });
  }

  function buildChunks(world) {
    for (const mesh of chunks.values()) {
      islandGroup.remove(mesh);
      mesh.geometry.dispose();
    }
    chunks.clear();
    for (let y = 0; y < world.sy; y += GRID.chunk) {
      for (let z = 0; z < world.sz; z += GRID.chunk) {
        for (let x = 0; x < world.sx; x += GRID.chunk) {
          const key = `${Math.floor(x / GRID.chunk)},${Math.floor(y / GRID.chunk)},${Math.floor(z / GRID.chunk)}`;
          const geometry = meshChunk(world, x / GRID.chunk, y / GRID.chunk, z / GRID.chunk);
          const mesh = new THREE.Mesh(geometry ?? new THREE.BufferGeometry(), material);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          mesh.visible = Boolean(geometry);
          mesh.matrixAutoUpdate = false;
          mesh.updateMatrix();
          islandGroup.add(mesh);
          chunks.set(key, mesh);
        }
      }
    }
  }

  function refresh(world, keys) {
    for (const key of keys) {
      const mesh = chunks.get(key);
      if (!mesh) continue;
      const [kx, ky, kz] = key.split(',').map(Number);
      const geometry = meshChunk(world, kx, ky, kz);
      mesh.geometry.dispose();
      mesh.geometry = geometry ?? new THREE.BufferGeometry();
      mesh.visible = Boolean(geometry);
    }
  }

  /** One drifting isle: a small voxel pad, meshed once, plus its sunstones. */
  function addPlatform(grid, position, stones, index) {
    const group = new THREE.Group();
    group.position.copy(position);
    const geometry = meshChunk(grid, 0, 0, 0);
    if (geometry) {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    platformRoot.add(group);

    if (!glow) glow = glowTexture();
    const gemGeometry = new THREE.OctahedronGeometry(0.34, 0);
    const gemMaterial = new THREE.MeshBasicMaterial({ color: 0xffd47a });

    stones.forEach((stone, i) => {
      const gem = new THREE.Mesh(gemGeometry, gemMaterial);
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xffc46a, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.85 }));
      halo.scale.set(2.2, 2.2, 1);
      const holder = new THREE.Group();
      holder.add(gem);
      holder.add(halo);
      group.add(holder);
      holder.position.set(stone.x, stone.y, stone.z);
      sunstones.push({
        group: holder,
        gem,
        base: stone.y,
        phase: index * 1.7 + i * 0.9,
        taken: false,
        world: new THREE.Vector3(),
      });
    });
    return group;
  }

  /** Put the beacon's light column on the plinth, dark until the run is won. */
  function placeBeacon(cell) {
    if (!glow) glow = glowTexture();
    const spot = new THREE.Vector3(cell.x + 0.5 - GRID.cx, cell.y + 0.5, cell.z + 0.5 - GRID.cz);
    if (beaconBeam) {
      beaconBeam.userData.holder.position.copy(spot);
      return;
    }
    if (!beaconBeam) {
      const height = 30;
      const geometry = new THREE.CylinderGeometry(0.25, 1.5, height, 14, 1, true);
      const material = new THREE.MeshBasicMaterial({
        color: 0xffc46a,
        transparent: true,
        opacity: 0.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      beaconBeam = new THREE.Mesh(geometry, material);
      beaconBeam.position.y = height / 2;
      beaconHalo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xffd47a, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.0 }));
      beaconHalo.scale.set(7, 7, 1);
      const holder = new THREE.Group();
      holder.add(beaconBeam);
      holder.add(beaconHalo);
      holder.position.copy(spot);
      islandGroup.add(holder);
      beaconBeam.userData.holder = holder;
      beaconHalo.userData.holder = holder;
    }
  }

  function setBeaconLit(lit) {
    beaconLit = lit;
    if (!beaconBeam) return;
    beaconBeam.material.opacity = lit ? 0.34 : 0.0;
    beaconHalo.material.opacity = lit ? 0.95 : 0.0;
    beaconBeam.visible = lit;
    beaconHalo.visible = lit;
  }

  function clearPlatforms() {
    for (const child of platformRoot.children.slice()) {
      platformRoot.remove(child);
      child.traverse((node) => {
        if (node.geometry) node.geometry.dispose();
      });
    }
    sunstones.length = 0;
    for (const piece of debris) {
      piece.life = 0;
      piece.mesh.visible = false;
    }
    setBeaconLit(false);
    beaconLit = false;
  }

  function setTilt(leanX, leanZ) {
    islandGroup.rotation.z = -leanX;
    islandGroup.rotation.x = leanZ;
  }

  function showHighlight(x, y, z) {
    highlight.position.set(x - GRID.cx + 0.5, y + 0.5, z - GRID.cz + 0.5);
    highlight.visible = true;
  }

  function hideHighlight() {
    highlight.visible = false;
  }

  function burst(x, y, z, color, count = 9) {
    let placed = 0;
    for (const piece of debris) {
      if (placed >= count) break;
      if (piece.life > 0) continue;
      piece.life = 0.55 + (placed % 4) * 0.05;
      piece.max = piece.life;
      piece.vx = (((placed * 37) % 11) / 11 - 0.5) * 3.4;
      piece.vy = 2.2 + ((placed * 13) % 7) / 7 * 2.6;
      piece.vz = (((placed * 53) % 11) / 11 - 0.5) * 3.4;
      piece.mesh.position.set(x - GRID.cx + 0.5, y + 0.5, z - GRID.cz + 0.5);
      piece.mesh.material.color.set(color);
      piece.mesh.visible = true;
      piece.mesh.scale.setScalar(0.7 + (placed % 3) * 0.25);
      placed += 1;
    }
  }

  function updateDebris(dt) {
    for (const piece of debris) {
      if (piece.life <= 0) continue;
      piece.life -= dt;
      if (piece.life <= 0) {
        piece.mesh.visible = false;
        continue;
      }
      piece.vy -= 18 * dt;
      piece.mesh.position.x += piece.vx * dt;
      piece.mesh.position.y += piece.vy * dt;
      piece.mesh.position.z += piece.vz * dt;
      piece.mesh.rotation.x += dt * 6;
      piece.mesh.rotation.y += dt * 4;
      const k = Math.max(0, piece.life / piece.max);
      piece.mesh.scale.setScalar(0.4 + k * 0.6);
    }
  }

  /** Animate the sunstones and return each one's world position for pickup tests. */
  function updateBeacon(time) {
    if (!beaconBeam || !beaconLit) return;
    beaconHalo.material.opacity = 0.75 + Math.sin(time * 2.4) * 0.18;
    beaconBeam.material.opacity = 0.3 + Math.sin(time * 1.7) * 0.06;
  }

  function updateSunstones(time) {
    for (const stone of sunstones) {
      if (stone.taken) continue;
      stone.group.position.y = stone.base + Math.sin(time * 1.3 + stone.phase) * 0.22;
      stone.gem.rotation.y = time * 0.9 + stone.phase;
      stone.gem.rotation.x = Math.sin(time * 0.7 + stone.phase) * 0.25;
      stone.group.getWorldPosition(stone.world);
    }
  }

  function takeStone(stone) {
    stone.taken = true;
    stone.group.visible = false;
  }

  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  function render() {
    renderer.render(scene, camera);
  }

  return {
    scene,
    camera,
    islandGroup,
    platformRoot,
    sunstones,
    renderer,
    material,
    buildChunks,
    refresh,
    addPlatform,
    clearPlatforms,
    placeBeacon,
    setBeaconLit,
    updateBeacon,
    setTilt,
    showHighlight,
    hideHighlight,
    burst,
    updateDebris,
    updateSunstones,
    takeStone,
    resize,
    render,
  };
}
