// Interactive exploded-view viewer for a glTF assembly.
//
// Markup (see nasa-microg.html):
//   <figure class="model-viewer" data-explode-viewer data-src="model.glb">
//     <div class="mv-stage"> <img class="mv-poster"> <canvas class="mv-canvas"> <span class="mv-status"> </div>
//     <div class="mv-controls"> <input type="range" class="mv-slider"> <button class="mv-reset"> </div>
//   </figure>
//
// The model must carry each part's explode offset in node extras: { "explode": [dx, dy, dz] }
// (meters, assembly coordinates, Z up). The build script that makes the GLB adds these by
// comparing the assembled and exploded Onshape exports.
import * as THREE from 'three';
import { TrackballControls } from 'three/addons/controls/TrackballControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

document.querySelectorAll('[data-explode-viewer]').forEach((el) => {
  // Don't download anything until the viewer is close to the screen.
  const io = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) { io.disconnect(); init(el); }
  }, { rootMargin: '400px 0px' });
  io.observe(el);
});

function init(el) {
  const stage = el.querySelector('.mv-stage');
  const canvas = el.querySelector('.mv-canvas');
  const status = el.querySelector('.mv-status');
  const slider = el.querySelector('.mv-slider');
  const resetBtn = el.querySelector('.mv-reset:not(.mv-labels)');
  const labelsBtn = el.querySelector('.mv-labels');
  // Until the visitor touches the model it turns slowly (a cue that it can be rotated) and a
  // hint sits over it. The first drag, scroll, slider move or button press ends both.
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let idle = true;
  const endIdle = () => { if (idle) { idle = false; el.classList.add('is-touched'); } };
  stage.addEventListener('pointerdown', endIdle);
  stage.addEventListener('wheel', endIdle, { passive: true });
  el.querySelectorAll('.mv-slider, .mv-reset').forEach((c) => {
    c.addEventListener('input', endIdle); c.addEventListener('click', endIdle);
  });
  // Part labels: data-labels='{"Part name in CAD": "Label text", ...}'. Unlisted parts get no label.
  const labelNames = JSON.parse(el.dataset.labels || '{}');
  const labelLayer = document.createElement('div');
  labelLayer.className = 'mv-label-layer';
  labelLayer.setAttribute('aria-hidden', 'true');
  stage.appendChild(labelLayer);
  const SVGNS = 'http://www.w3.org/2000/svg';
  const leaderSvg = document.createElementNS(SVGNS, 'svg');
  leaderSvg.setAttribute('class', 'mv-leaders');
  labelLayer.appendChild(leaderSvg);
  const fail = (msg) => { el.classList.add('is-error'); status.textContent = msg; };

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  } catch (e) {
    fail('3D view not supported on this device');
    return;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

  // Studio-style lighting: a strong key from the upper front, a softer fill from the other
  // side, a rim from behind, and only a little ambient, so faces and edges read clearly
  // against the white page instead of washing out.
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture; // subtle reflections only
  scene.add(new THREE.HemisphereLight(0xffffff, 0x60656c, 0.35));
  const key = new THREE.DirectionalLight(0xffffff, 2.2);
  key.position.set(2, 3, 2.5);
  const fill = new THREE.DirectionalLight(0xdfe6ee, 0.6);
  fill.position.set(-3, 1, 1);
  const rim = new THREE.DirectionalLight(0xffffff, 0.9);
  rim.position.set(-1, 2, -3);
  // Lights follow the camera so the model is always lit from the viewer's side.
  const lightRig = new THREE.Group();
  lightRig.add(key, fill, rim);
  scene.add(lightRig);

  const camera = new THREE.PerspectiveCamera(32, 1, 0.001, 10);
  // Trackball rotation: tumbles freely in every direction (no stops at the top or bottom),
  // and keeps drifting briefly after you let go.
  const controls = new TrackballControls(camera, canvas);
  controls.rotateSpeed = 3.0;
  controls.staticMoving = false;
  controls.dynamicDampingFactor = 0.12;
  controls.noPan = true;
  controls.noZoom = true; // keep the mouse wheel scrolling the page, not zooming the model

  const parts = [];
  const labels = []; // { obj, dot, box, line }
  let labelsOn = false;

  // Match CAD part names loosely (three.js turns spaces into underscores, etc.).
  const norm = (n) => String(n || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const labelKeys = Object.fromEntries(Object.entries(labelNames).map(([k, v]) => [norm(k), v]));
  const labelFor = (o) => labelKeys[norm(o.userData.name || o.name)];
  let home = null; // { dir, target }
  let distAssembled = 1, distExploded = 1, explodeT = 0;

  function setExplode(t) {
    for (const p of parts) p.obj.position.copy(p.base).addScaledVector(p.offset, t);
  }

  function resize() {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    controls.handleResize();
  }
  new ResizeObserver(resize).observe(stage);

  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.load(el.dataset.src, (gltf) => {
    const model = new THREE.Group();
    // Displayed on its side with the pin handle upright: the CAD's X axis (pin handle) points up
    // (+Y) and its Z axis (tool interface end) stays horizontal, facing the default view.
    model.rotation.z = Math.PI / 2;
    model.add(gltf.scene);
    scene.add(model);

    gltf.scene.traverse((o) => {
      if (Array.isArray(o.userData.explode)) {
        parts.push({ obj: o, base: o.position.clone(), offset: new THREE.Vector3(...o.userData.explode) });
        const text = labelFor(o);
        if (text) {
          const dot = document.createElement('span');
          dot.className = 'mv-tag-dot';
          const box = document.createElement('span');
          box.className = 'mv-tag-text';
          box.textContent = text;
          const line = document.createElementNS(SVGNS, 'line');
          leaderSvg.appendChild(line);
          labelLayer.append(dot, box);
          labels.push({ obj: o, dot, box, line });
        }
      }
      if (o.isMesh) {
        // Onshape writes its display colors as sRGB values, but glTF treats them as linear,
        // which makes every grey render far too light. Convert them back.
        o.material.color.convertSRGBToLinear();
        // Onshape materials are fully matte; give them a slight machined-aluminum sheen.
        o.material.roughness = 0.55;
        o.material.metalness = 0.25;
        o.material.envMapIntensity = 0.35;
      }
    });

    // Rotate around the center of the ASSEMBLED model, so dragging feels anchored to the
    // device. The camera fits the assembled model snugly, then pulls back smoothly as the
    // slider explodes the parts so they stay in view.
    setExplode(1); model.updateMatrixWorld(true);
    const exploded = new THREE.Box3().setFromObject(model, true);
    setExplode(0); model.updateMatrixWorld(true);
    const assembled = new THREE.Box3().setFromObject(model, true);
    const center = assembled.getCenter(new THREE.Vector3());
    const reach = (box, k) => {
      let r = 0;
      for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
        r = Math.max(r, center.distanceTo(new THREE.Vector3(x, y, z)));
      }
      return r * k; // k < 1: box corners are emptier than the parts themselves
    };
    const fit = (r) => r / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2));
    distAssembled = fit(reach(assembled, 0.92));
    distExploded = fit(reach(assembled.clone().union(exploded), 0.68));
    home = { dir: new THREE.Vector3(1, 0.62, 1.25).normalize(), target: center.clone() };
    camera.near = distAssembled / 100; camera.far = distExploded * 10;
    resetView();

    resize();
    el.classList.add('is-ready');
    slider.disabled = false;
    resetBtn.disabled = false;
    syncLabels();
    start();
  }, (e) => {
    if (e.lengthComputable) status.textContent = `Loading 3D model… ${Math.round((e.loaded / e.total) * 100)}%`;
  }, () => fail('Could not load the 3D model'));

  const currentDist = () => THREE.MathUtils.lerp(distAssembled, distExploded, explodeT);

  function resetView() {
    camera.up.set(0, 1, 0); // trackball rotation can roll the camera; stand it back up
    controls.target.copy(home.target);
    camera.position.copy(home.target).addScaledVector(home.dir, currentDist());
    camera.updateProjectionMatrix();
    controls.update();
  }

  // Keep the viewing angle, change only how far away the camera is.
  function applyDistance() {
    const dir = camera.position.clone().sub(controls.target).normalize();
    camera.position.copy(controls.target).addScaledVector(dir, currentDist());
  }

  // Slider: 0 = assembled, 100 = exploded. Eased so parts start and settle gently.
  const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
  slider.addEventListener('input', () => {
    const t = slider.value / 100;
    slider.style.setProperty('--p', `${slider.value}%`); // filled part of the track (css/post.css)
    explodeT = ease(t);
    setExplode(explodeT);
    applyDistance();
    slider.setAttribute('aria-valuetext', t === 0 ? 'Assembled' : t === 1 ? 'Fully exploded' : `${slider.value}% exploded`);
    syncLabels();
  });

  // Labels can only be switched on when the model is fully exploded; moving the slider away
  // hides them, and coming back to fully exploded shows them again if they were on.
  function syncLabels() {
    const full = Number(slider.value) === Number(slider.max);
    if (labelsBtn) {
      labelsBtn.disabled = !full || !labels.length;
      labelsBtn.title = full ? '' : 'Drag the slider to Exploded to show part labels';
    }
    el.classList.toggle('labels-on', full && labelsOn);
  }
  if (labelsBtn) {
    labelsBtn.addEventListener('click', () => {
      labelsOn = !labelsOn;
      labelsBtn.setAttribute('aria-pressed', String(labelsOn));
      labelsBtn.textContent = labelsOn ? 'Hide labels' : 'Show labels';
      syncLabels();
    });
  }

  // Pin each label's dot to the center of its part. The text goes on whichever side of the
  // model the part sits (so labels fan outward); if two texts would overlap, the lower one
  // slides down and its leader line angles to follow.
  const tmpBox = new THREE.Box3(), tmpV = new THREE.Vector3(), mid = new THREE.Vector3();
  const GAP = 30, PAD = 4;
  function placeLabels() {
    if (!el.classList.contains('labels-on')) return;
    const w = stage.clientWidth, h = stage.clientHeight;
    mid.copy(controls.target).project(camera);
    const midX = (mid.x + 1) / 2 * w;

    const items = [];
    for (const l of labels) {
      tmpBox.setFromObject(l.obj).getCenter(tmpV).project(camera);
      const hidden = tmpV.z > 1;
      for (const n of [l.dot, l.box]) n.style.visibility = hidden ? 'hidden' : '';
      l.line.style.visibility = hidden ? 'hidden' : '';
      if (hidden) continue;
      const ax = (tmpV.x + 1) / 2 * w, ay = (1 - tmpV.y) / 2 * h;
      const left = ax < midX;
      const bw = l.box.offsetWidth, bh = l.box.offsetHeight;
      const x = left ? ax - GAP - bw : ax + GAP;
      items.push({ l, ax, ay, left, x, y: ay - bh / 2, bw, bh });
    }

    // Resolve overlaps top to bottom: nudge each box below any earlier box it collides with.
    items.sort((a, b) => a.y - b.y);
    const placed = [];
    for (const it of items) {
      let moved = true;
      while (moved) {
        moved = false;
        for (const p of placed) {
          const overlapX = it.x < p.x + p.bw + PAD && p.x < it.x + it.bw + PAD;
          const overlapY = it.y < p.y + p.bh + PAD && p.y < it.y + it.bh + PAD;
          if (overlapX && overlapY) { it.y = p.y + p.bh + PAD; moved = true; }
        }
      }
      placed.push(it);
    }

    for (const it of items) {
      const { l, ax, ay, left, x, y, bw, bh } = it;
      l.dot.style.transform = `translate(${ax.toFixed(1)}px, ${ay.toFixed(1)}px) translate(-50%, -50%)`;
      l.box.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      const ex = left ? x + bw : x, ey = y + bh / 2;
      l.line.setAttribute('x1', ax.toFixed(1)); l.line.setAttribute('y1', ay.toFixed(1));
      l.line.setAttribute('x2', ex.toFixed(1)); l.line.setAttribute('y2', ey.toFixed(1));
    }
  }

  // Only render while the viewer is on screen.
  let running = false, visible = true, lastT = 0;
  const yAxis = new THREE.Vector3(0, 1, 0), spinOffset = new THREE.Vector3();
  function frame(t) {
    if (!running) return;
    const dt = lastT ? Math.min((t - lastT) / 1000, 0.1) : 0;
    lastT = t;
    if (idle && !reduceMotion && dt) {
      // Turntable: orbit the camera about the vertical axis, about 1 turn every 20 s.
      spinOffset.copy(camera.position).sub(controls.target).applyAxisAngle(yAxis, dt * 0.32);
      camera.position.copy(controls.target).add(spinOffset);
      camera.lookAt(controls.target);
    }
    controls.update();
    lightRig.quaternion.copy(camera.quaternion);
    renderer.render(scene, camera);
    placeLabels();
    requestAnimationFrame(frame);
  }
  function start() { if (!running && visible && home) { running = true; requestAnimationFrame(frame); } }
  new IntersectionObserver((entries) => {
    visible = entries[0].isIntersecting;
    if (visible) start(); else { running = false; lastT = 0; }
  }).observe(stage);
}
