import { cgClamp, tourFit, tourTurn, tourEase } from '../src/brain/portrait.js';
import * as THREE from 'three';
import { bmcDecode, bmcFromBase64 } from '../src/brain/meshcodec.js';
import { brainBuildAnatomy } from '../src/brain/anatomy.js';
import { studioTextures } from '../src/brain/tissue.js';
import { studioSurface } from '../src/brain/studio.js';

const CG_RAD = Math.PI / 180;
const CG_AMBER = 0xffac43;
const CG_HOME = [83, 13];

function cgSamples(meshes) {
  const list = [], v = new THREE.Vector3();
  for (const m of meshes) {
    const p = m.geometry.attributes.position;
    const stride = Math.max(1, Math.floor(p.count / 3400));
    for (let i = 0; i < p.count; i += stride) {
      v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld);
      list.push(v.x, v.y, v.z);
    }
  }
  return new Float32Array(list);
}

function cgMaterial(part, uniforms) {
  return new THREE.ShaderMaterial({
    ...studioSurface(part, !!uniforms.uPaths), uniforms: {
      ...uniforms, opacity: { value: 1 }, diffuse: { value: new THREE.Color(CG_AMBER) },
      uRest: { value: new THREE.Color(.64, .41, .325) },
      uStrength: { value: 0 }, uLes: { value: 0 },
    },
  });
}

export function createTourView(canvas, events) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setClearColor(0, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(29, 1, .03, 50);
  const brain = brainBuildAnatomy(bmcDecode(bmcFromBase64(window.CG_BRAIN_MESH)));
  const hemispheres = brain.hemispheres;
  const cortex = hemispheres.map(h => h.mesh);
  const structures = Array.from(brain.structures.values());
  const stem = brain.brainstemMesh, cerebellum = brain.cerebellum;
  const points = cgSamples([...cortex, stem, cerebellum]);
  const uniforms = {
    ...studioTextures(window.CG_CORTICAL_ART),
    uFocus: { value: 0 }, uGlass: { value: 0 }, uFade: { value: 1 },
    uCutOpen: { value: 0 }, uHiPulse: { value: 0 }, uMedialFade: { value: .7 },
    uTintMix: { value: 0 }, uHatch: { value: 6 }, uLesInk: { value: new THREE.Color(0x29221a) },
  };
  const surface = cgMaterial('cortex', uniforms);
  const openingSide = cgMaterial('cortex', { ...uniforms, uFade: { value: 1 } });
  const prepass = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true, transparent: true });
  const masks = cortex.map(m => {
    m.material = m.userData.side === 'right' ? openingSide : surface;
    const mask = new THREE.Mesh(m.geometry, prepass);
    mask.renderOrder = 4; mask.visible = false; m.renderOrder = 5;
    m.add(mask);
    return mask;
  });
  for (const s of structures) {
    s.material = cgMaterial(s.id === 'cerebellum' ? 'cerebellum' : 'deep', uniforms);
    for (const mesh of s.meshes) mesh.material = s.material;
  }
  stem.material = cgMaterial('stem', uniforms);
  scene.add(brain.group);
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let width = 1, height = 1, dpr = 1, dirty = true, lost = false, scheduled = false;
  let layer = 'surface', selection = null, focus = 0, glass = 0, split = 0;
  let yaw = CG_HOME[0] * CG_RAD, pitch = CG_HOME[1] * CG_RAD, zoom = 1;
  let flight = null, clocked = false, weights = new Map(), startWeights = new Map();
  let driftX = 0, driftY = 0, lastTime = 0, orbiting = false;
  const ray = new THREE.Raycaster(), pointer = new THREE.Vector2();
  const direction = new THREE.Vector3(), look = new THREE.Vector3(), right = new THREE.Vector3();
  const up = new THREE.Vector3();

  function invalidate() {
    dirty = true;
    if (!scheduled && !lost) { scheduled = true; requestAnimationFrame(frame); }
  }

  function size() {
    width = Math.max(1, canvas.clientWidth);
    height = Math.max(1, canvas.clientHeight);
    dpr = Math.min(2.65, Math.max(1.45, window.devicePixelRatio || 1), Math.sqrt(4400000 / (width * height)));
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    invalidate();
  }

  function placeCamera() {
    const compact = window.matchMedia('(max-width:820px), (max-aspect-ratio: 4/5)').matches;
    const left = compact ? 0 : .196 + .117 * focus, rightEdge = compact ? 0 : .061;
    const fit = tourFit(points, yaw, pitch, camera.aspect * (1 - left - rightEdge), camera.fov * CG_RAD);
    camera.setViewOffset(width, height, .5 * (rightEdge - left) * width, 0, width, height);
    const cp = Math.cos(pitch);
    direction.set(Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp);
    right.set(Math.cos(yaw), 0, -Math.sin(yaw));
    up.crossVectors(direction, right);
    look.copy(right).multiplyScalar(fit.x).addScaledVector(up, fit.y);
    camera.position.copy(look).addScaledVector(direction, fit.distance);
    camera.zoom = zoom;
    camera.updateProjectionMatrix();
    camera.lookAt(look);
    camera.updateMatrixWorld();
  }

  function putWeight(id, weight) {
    if (weights.get(id) === weight) return;
    if (weight > 0) weights.set(id, weight);
    else weights.delete(id);
    if (brain.structures.has(id)) {
      brain.structures.get(id).material.uniforms.uStrength.value = weight;
      return;
    }
    for (const h of hemispheres) {
      const vertices = h.patchVerts.get(id);
      if (!vertices) continue;
      const a = h.geometry.attributes;
      const col = new THREE.Color(CG_AMBER);
      for (const i of vertices) {
        a.highlight.setX(i, weight);
        a.hlColor.setXYZ(i, col.r * weight, col.g * weight, col.b * weight);
      }
      a.highlight.needsUpdate = true; a.hlColor.needsUpdate = true;
    }
  }

  function opacity(m, a) {
    if (m.uniforms) m.uniforms.opacity.value = a;
    const transparent = a < .999;
    if (m.transparent !== transparent) {
      m.transparent = transparent; m.depthWrite = !transparent; m.needsUpdate = true;
    }
  }

  function materials() {
    uniforms.uFocus.value = focus;
    uniforms.uGlass.value = glass;
    uniforms.uCutOpen.value = split;
    opacity(surface, 1 - glass);
    opacity(openingSide, (1 - glass) * (1 - split));
    openingSide.uniforms.uFade.value = 1 - split;
    for (let i = 0; i < hemispheres.length; i++) {
      const h = hemispheres[i];
      // Lift the subject's right hemisphere away to reveal the left medial wall.
      const away = h.side === 'right';
      h.mesh.position.x = away ? -split * .22 : 0;
      h.mesh.visible = !away || split < .999;
      masks[i].visible = glass > .002 || (away && split > .002);
    }
    opacity(stem.material, 1 - glass * .90);
    for (const s of structures) {
      const weight = weights.get(s.id) || 0;
      const cb = s.id === 'cerebellum';
      const visible = cb || glass > .001 || split > .2;
      const behind = Math.max(weights.get('ffa') || 0, weights.get('v4') || 0);
      const fade = cb ? Math.max(.80 * glass, .92 * behind) : Math.max(glass * focus, split * .65 * focus) * .966;
      opacity(s.material, 1 - fade * (1 - weight));
      for (const [i, m] of s.meshes.entries()) {
        m.visible = visible && !(i === 1 && split > .2);
        m.renderOrder = weight > .5 ? 3 : 1;
      }
    }
  }

  function setTarget(id, nextLayer, angles, options = {}) {
    const [azimuth, elevation] = angles || CG_HOME;
    const nextYaw = tourTurn(yaw, azimuth * CG_RAD);
    const nextPitch = elevation * CG_RAD;
    selection = id;
    layer = nextLayer;
    clocked = !!options.tour && !motion.matches;
    driftX = driftY = 0;
    startWeights = new Map(weights);
    if (id && !startWeights.has(id)) startWeights.set(id, 0);
    flight = {
      begin: performance.now(), duration: motion.matches || options.snap ? 0 : options.duration ?? 980,
      from: [yaw, pitch, zoom, focus, glass, split],
      to: [nextYaw, nextPitch, options.keep ? zoom : (options.zoom ?? 1), id ? 1 : 0, layer === 'deep' ? 1 : 0, layer === 'cut' ? 1 : 0],
    };
    invalidate();
  }

  function blend(now) {
    const { from, to, begin, duration } = flight;
    const t = duration ? cgClamp((now - begin) / duration, 0, 1) : 1;
    const k = tourEase(t);
    const at = (i) => from[i] + (to[i] - from[i]) * k;
    yaw = at(0); pitch = at(1); zoom = at(2);
    // Give a wide orbit a little more breathing room halfway round.
    zoom *= 1 - Math.sin(Math.PI * k) * Math.min(.08, Math.abs(to[0] - from[0]) * .036);
    focus = at(3); glass = at(4); split = at(5);
    for (const [id, w] of startWeights) {
      const amount = id === selection ? tourEase((t - .20) / .65) : tourEase(t / .56);
      putWeight(id, w + ((id === selection ? 1 : 0) - w) * amount);
    }
    materials();
    if (t >= 1 && !clocked) flight = null;
  }

  // A user-started tour owns its clock. The camera tracks each stop along a
  // short arc. Pausing (or hiding the tab) freezes both the arc and the blend.
  function follow(elapsed, duration) {
    if (!clocked || !flight) return;
    blend(flight.begin + elapsed);
    const k = tourEase(elapsed / duration);
    const arc = { m1: 15, broca: 12, v1: 13, hippocampus: -23, cerebellum: 18 };
    yaw += (arc[selection] || 0) * CG_RAD * k;
    pitch += (selection === 'cerebellum' ? 9 : -7) * CG_RAD * k;
    zoom *= 1 + .034 * Math.sin(k * Math.PI);
    invalidate();
  }

  function stop() {
    clocked = false;
    if (flight) {
      const prev = [yaw, pitch, zoom];
      blend(Infinity);
      [yaw, pitch, zoom] = prev;
    }
    driftX = driftY = 0;
  }

  function frame(now) {
    scheduled = false;
    if (lost || !dirty) return;
    const dt = Math.min(.05, (now - lastTime) / 1000);
    lastTime = now; dirty = false;
    if (flight && !clocked) blend(now);
    if (orbiting) { yaw += dt * .22; invalidate(); }
    if (!contacts.size && !motion.matches && Math.hypot(driftX, driftY) > .004) {
      const falloff = Math.exp(-8 * dt);
      yaw += driftX * (1 - falloff) / 8;
      pitch = cgClamp(pitch + driftY * (1 - falloff) / 8, -1.552, 1.552);
      driftX *= falloff; driftY *= falloff; invalidate();
    }
    placeCamera();
    renderer.render(scene, camera);
    events.draw({ yaw: yaw / CG_RAD, pitch: pitch / CG_RAD, zoom });
    if (flight && !clocked) invalidate();
  }

  function hitAt(x, y) {
    const rect = canvas.getBoundingClientRect();
    pointer.set(((x - rect.left) / rect.width) * 2 - 1, 1 - ((y - rect.top) / rect.height) * 2);
    ray.setFromCamera(pointer, camera);
    const pickable = layer === 'deep' ? brain.pickables.filter(m => m !== cerebellum)
      : [...cortex.filter(m => m.visible), cerebellum, stem, ...(layer === 'cut' ? brain.pickables : [])];
    const hit = ray.intersectObjects(pickable.filter(m => m.visible &&
      (m !== cerebellum || m.material.uniforms.opacity.value > .5)), false)[0];
    if (!hit) return null;
    if (hit.object.userData.regionId) return hit.object.userData.regionId;
    const attr = hit.object.geometry.attributes.regionId;
    return attr ? brain.corticalIds[attr.getX(hit.face.a)] || null : null;
  }

  function setOrbit(on) {
    if (on) { stop(); lastTime = performance.now(); invalidate(); }
    orbiting = on;
  }

  function changeZoom(factor) {
    stop(); zoom = cgClamp(zoom * factor, .62, 2.8);
    events.interrupt(); invalidate();
  }

  const contacts = new Map();
  let taps = null, pinch = 0, lastHover = 0;
  function distance() {
    const [a, b] = Array.from(contacts.values());
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  canvas.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    stop(); events.interrupt(); events.hover(null);
    canvas.setPointerCapture(e.pointerId);
    const p = { x: e.clientX, y: e.clientY, t: e.timeStamp };
    contacts.set(e.pointerId, p);
    taps = contacts.size === 1 ? p : null;
    if (contacts.size === 2) pinch = distance();
    canvas.classList.add('dragging');
  });
  canvas.addEventListener('pointermove', e => {
    const prev = contacts.get(e.pointerId);
    if (!prev) {
      if (!flight && e.pointerType === 'mouse' && !contacts.size && e.timeStamp - lastHover > 90) {
        lastHover = e.timeStamp;
        const id = hitAt(e.clientX, e.clientY);
        canvas.classList.toggle('target', Boolean(id));
        events.hover(id, e.clientX, e.clientY);
      }
      return;
    }
    const x = e.clientX, y = e.clientY;
    contacts.set(e.pointerId, { x, y, t: e.timeStamp });
    if (contacts.size === 2) {
      const next = distance();
      if (pinch > 0) zoom = cgClamp(zoom * next / pinch, .62, 2.8);
      pinch = next;
    } else if (contacts.size === 1) {
      if (taps && Math.hypot(x - taps.x, y - taps.y) < 5) return;
      const sensitivity = 3.65 / Math.max(250, Math.min(width, height)) / Math.sqrt(zoom);
      const dt = Math.max(.009, (e.timeStamp - prev.t) * .001);
      const dx = (prev.x - x) * sensitivity, dy = (y - prev.y) * sensitivity;
      yaw += dx; pitch = cgClamp(pitch + dy, -1.552, 1.552);
      driftX = cgClamp(dx / dt, -2.4, 2.4); driftY = cgClamp(dy / dt, -1.6, 1.6);
      taps = null;
    }
    invalidate();
  });
  function finish(e) {
    const p = contacts.get(e.pointerId);
    if (!p) return;
    contacts.delete(e.pointerId);
    if (contacts.size) return;
    canvas.classList.remove('dragging');
    if (e.timeStamp - p.t > 100 || e.type !== 'pointerup') driftX = driftY = 0;
    if (taps && e.type === 'pointerup') events.pick(hitAt(e.clientX, e.clientY));
    taps = null; invalidate();
  }
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, finish);
  canvas.addEventListener('pointerleave', () => events.hover(null));
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    changeZoom(Math.exp(-cgClamp(e.deltaY * (e.deltaMode ? 16 : 1), -165, 165) * .0018));
  }, { passive: false });
  canvas.addEventListener('keydown', e => {
    const arrows = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
    const delta = arrows[e.key];
    if (!delta) return;
    e.preventDefault(); e.stopPropagation();
    stop(); events.interrupt();
    yaw += .15 * delta[0]; pitch = cgClamp(pitch + .15 * delta[1], -1.552, 1.552);
    invalidate();
  });
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); lost = true; events.context(false); });
  canvas.addEventListener('webglcontextrestored', () => { lost = false; events.context(true); invalidate(); });
  const observer = new ResizeObserver(size);
  observer.observe(canvas);
  window.addEventListener('resize', size);
  size();
  return {
    setTarget, follow, setOrbit, changeZoom, invalidate,
    angles: () => [yaw / CG_RAD, pitch / CG_RAD],
    home: CG_HOME,
  };
}
