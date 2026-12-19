import * as THREE from 'three';

const canvas = document.querySelector('#scene');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
} catch {
  canvas.remove(); // No WebGL: the page works without the record.
}

if (renderer) {
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  const rig = new THREE.Group();
  scene.add(rig);

  const accent = new THREE.Color(window.larpifyAccent || '#b5ff65');
  const barMat = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.4, metalness: 0.2, emissive: accent, emissiveIntensity: 0.16 });
  const vinyl = new THREE.MeshStandardMaterial({ color: 0x17191e, roughness: 0.28, metalness: 0.65 });
  const lineMat = new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.45 });

  // A record in the middle with a ring of equalizer bars around it.
  const record = new THREE.Group();
  record.add(new THREE.Mesh(new THREE.CylinderGeometry(1.95, 1.95, 0.12, 80), vinyl));
  for (const r of [0.9, 1.15, 1.4, 1.65, 1.95]) {
    const groove = new THREE.Mesh(new THREE.TorusGeometry(r, 0.007, 6, 120), lineMat);
    groove.rotation.x = Math.PI / 2;
    groove.position.y = 0.07;
    record.add(groove);
  }
  record.add(new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.65, 0.15, 48), barMat));
  // The play triangle on the label shows that the record spins.
  const play = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.17, 3), vinyl);
  play.rotation.y = Math.PI / 2;
  record.add(play);
  rig.add(record);

  const COUNT = 96;
  const box = new THREE.BoxGeometry(0.09, 1, 0.24);
  box.translate(0, 0.5, 0);
  const bars = new THREE.InstancedMesh(box, barMat, COUNT);
  rig.add(bars);

  // The five sources orbit the queue.
  const moons = ['#1ed760', '#ff4d4d', '#ff8a33', '#4fc3d9', '#c9ff8a'].map((c, i) => {
    const mat = new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.45, flatShading: true });
    const moon = new THREE.Mesh(new THREE.IcosahedronGeometry(0.19, 0), mat);
    moon.userData.phase = (i / 5) * Math.PI * 2;
    rig.add(moon);
    return moon;
  });
  const orbit = new THREE.Mesh(new THREE.TorusGeometry(3.7, 0.008, 6, 180), lineMat);
  orbit.rotation.x = Math.PI / 2;
  rig.add(orbit);

  scene.add(new THREE.AmbientLight(0xffffff, 0.8));
  const key = new THREE.DirectionalLight(0xffffff, 2.2);
  key.position.set(4, 7, 5);
  scene.add(key);
  const rim = new THREE.PointLight(accent, 30, 20);
  rim.position.set(-4, 2, -3);
  scene.add(rim);

  const data = new Uint8Array(128);
  const heights = new Float32Array(COUNT).fill(0.3);
  const dummy = new THREE.Object3D();
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let spin = 0, velocity = 0, turn = 0, tilt = 0, tiltTo = 0, dragX = null, clock = 0, previous = 0;

  function draw() {
    const live = window.larpifyPlaying && window.larpifyAnalyser;
    if (live) window.larpifyAnalyser.getByteFrequencyData(data);
    for (let i = 0; i < COUNT; i++) {
      const a = (i / COUNT) * Math.PI * 2;
      // Four mirrored slices, low notes first, so the whole ring moves.
      const k = Math.abs((i % 24) - 12) / 12;
      const target = live
        ? 0.1 + (data[Math.floor(k ** 1.7 * 22)] / 255) ** 2 * 1.7
        : 0.4 + 0.25 * Math.sin(a * 6 + clock * 1.6) + 0.15 * Math.sin(a * 11 - clock);
      heights[i] += (target - heights[i]) * 0.3;
      dummy.position.set(Math.cos(a) * 2.6, -0.06, Math.sin(a) * 2.6);
      dummy.rotation.set(0, -a, 0);
      dummy.scale.set(1, Math.max(0.05, heights[i]), 1);
      dummy.updateMatrix();
      bars.setMatrixAt(i, dummy.matrix);
    }
    bars.instanceMatrix.needsUpdate = true;
    moons.forEach((moon) => {
      const a = moon.userData.phase + clock * 0.35;
      moon.position.set(Math.cos(a) * 3.7, Math.sin(a * 2) * 0.25, Math.sin(a) * 3.7);
      moon.rotation.x = moon.rotation.y = clock;
    });
    record.rotation.y = turn + spin * 2;
    rig.rotation.y = spin;
    rig.rotation.x = tilt;
    renderer.render(scene, camera);
  }

  function frame(time) {
    const dt = Math.min(0.05, (time - previous) / 1000);
    previous = time;
    clock += dt;
    turn += dt * (window.larpifyPlaying ? 3.2 : 0.5);
    if (dragX === null) {
      spin += velocity + (still ? 0 : dt * 0.1);
      velocity *= 0.94;
    }
    tilt += (tiltTo - tilt) * 0.05;
    draw();
  }

  // Animate only while the hero is on screen.
  let visible = true;
  const run = () => renderer.setAnimationLoop(visible && (!still || window.larpifyPlaying) ? frame : null);

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    const narrow = w < 720;
    const wide = Math.max(1, 1.5 / camera.aspect);
    camera.position.set(0, 7, 12.5).multiplyScalar(narrow ? 1.7 : Math.min(wide, 1.35));
    camera.lookAt(0, 0, 0);
    // The record sits beside the text on wide screens and above it on phones.
    camera.setViewOffset(w, h, narrow ? 0 : -w * 0.25, narrow ? h * 0.24 : 0, w, h);
    camera.updateProjectionMatrix();
    draw();
  }

  canvas.addEventListener('pointerdown', (e) => { dragX = e.clientX; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => {
    tiltTo = (e.clientY / innerHeight - 0.5) * 0.25;
    if (dragX === null) return;
    velocity = (e.clientX - dragX) * 0.006;
    spin += velocity;
    dragX = e.clientX;
    draw();
  });
  const release = () => (dragX = null);
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);

  addEventListener('larpify:accent', (e) => {
    accent.set(e.detail);
    barMat.color.copy(accent);
    barMat.emissive.copy(accent);
    lineMat.color.copy(accent);
    rim.color.copy(accent);
    draw();
  });
  addEventListener('larpify:beat', () => { run(); draw(); });
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; run(); }).observe(canvas);
  new ResizeObserver(resize).observe(canvas);
  resize();
  run();
}
