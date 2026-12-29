/* ==========================================================================
   YapUp — Yappy, the interactive 3D mascot
   Any element with data-mascot="<pose>" becomes a live 3D mascot. The <img>
   inside it is the poster, and stays in place if WebGL is unavailable.
   The nearest [data-mood] ancestor overrides the pose (see MOODS).
   ========================================================================== */

const POSES = {
  // e = elbow control point, h = hand. Coordinates are body units (radius 1).
  wave: { l: { e: [-1.85, -0.2, 0.1], h: [-1.02, -0.62, 0.38], fist: 1 }, r: { e: [1.75, -0.25, 0.15], h: [1.62, 0.72, 0.3], fist: 0 }, mouth: 1, wink: 1, brow: 0.05 },
  listening: { l: { e: [-1.85, -0.2, 0.1], h: [-1.02, -0.62, 0.38], fist: 1 }, r: { e: [2.05, 0.0, 0.1], h: [1.22, 0.78, 0.25], fist: 0 }, mouth: 0.12, brow: 0.1, lean: -0.13, pulse: 1 },
  thinking: { l: { e: [-1.6, -0.6, 0.5], h: [-0.75, -0.62, 0.85], fist: 1 }, r: { e: [1.75, -0.85, 0.9], h: [0.5, -0.24, 1.08], fist: 0.75 }, mouth: 0, brow: 0.08, lean: 0.07, look: [0.55, 0.75] },
  cheer: { l: { e: [-1.75, 0.0, 0.15], h: [-1.5, 1.05, 0.25], fist: 0 }, r: { e: [1.75, 0.0, 0.15], h: [1.5, 1.05, 0.25], fist: 0 }, mouth: 1, happy: 1, brow: 0.1, hop: 1 },
  talking: { l: { e: [-1.6, -0.5, 0.4], h: [-1.25, 0.05, 0.75], fist: 0 }, r: { e: [1.6, -0.5, 0.4], h: [1.35, 0.12, 0.75], fist: 0 }, mouth: 0.7, brow: 0.06, talk: 1 },
  present: { l: { e: [-1.85, -0.2, 0.1], h: [-1.02, -0.62, 0.38], fist: 1 }, r: { e: [1.4, -0.35, 0.45], h: [1.85, 0.18, 0.6], fist: 0 }, mouth: 0.75, brow: 0.06, look: [0.5, 0] },
  sleep: { l: { e: [-1.35, -0.35, 0.2], h: [-1.06, -0.8, 0.4], fist: 0.6 }, r: { e: [1.35, -0.35, 0.2], h: [1.06, -0.8, 0.4], fist: 0.6 }, mouth: 0.1, asleep: 1, brow: -0.05, lean: 0.12, droop: 1 },
};
const MOODS = { listening: "listening", thinking: "thinking", ready: "cheer", talking: "talking", sleep: "sleep" };

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const TAU = Math.PI * 2;
const BROWN = "#4a2316";

function canvas(w, h) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

/* ---- Painted textures ---------------------------------------------------- */

function paintBelly() {
  const c = canvas(512, 716);
  const g = c.getContext("2d");
  const X = (x) => 256 + x * 256;
  const Y = (y) => 358 - y * 256;
  g.shadowColor = "#f6e8d0";
  g.shadowBlur = 12;
  const fill = g.createLinearGradient(0, Y(1), 0, Y(-1.1));
  fill.addColorStop(0, "#fffaf0");
  fill.addColorStop(1, "#f8ead0");
  g.fillStyle = fill;
  g.beginPath();
  g.moveTo(X(0), Y(0.98));
  g.bezierCurveTo(X(0.2), Y(1.17), X(0.72), Y(1.12), X(0.75), Y(0.66));
  g.bezierCurveTo(X(0.78), Y(0.25), X(0.6), Y(0.12), X(0.62), Y(-0.25));
  g.bezierCurveTo(X(0.66), Y(-0.85), X(0.4), Y(-1.12), X(0), Y(-1.12));
  g.bezierCurveTo(X(-0.4), Y(-1.12), X(-0.66), Y(-0.85), X(-0.62), Y(-0.25));
  g.bezierCurveTo(X(-0.6), Y(0.12), X(-0.78), Y(0.25), X(-0.75), Y(0.66));
  g.bezierCurveTo(X(-0.72), Y(1.12), X(-0.2), Y(1.17), X(0), Y(0.98));
  g.fill();
  return c;
}

const FACE_W = 1024;
const FACE_H = 1024; // covers x -0.9..0.9, y -0.75..1.05; the margin stops mipmaps smearing the mouth
const FACE_K = FACE_W / 1.8;

function paintFace(g, f) {
  const X = (x) => (x + 0.9) * FACE_K;
  const Y = (y) => (1.05 - y) * FACE_K;
  const K = FACE_K;
  g.clearRect(0, 0, FACE_W, FACE_H);
  g.lineCap = "round";
  g.lineJoin = "round";

  for (const s of [-1, 1]) {
    const blush = g.createRadialGradient(X(s * 0.56), Y(0.26), 0, X(s * 0.56), Y(0.26), 0.17 * K);
    blush.addColorStop(0, "rgba(255,120,90,0.42)");
    blush.addColorStop(1, "rgba(255,120,90,0)");
    g.fillStyle = blush;
    g.fillRect(X(s * 0.56) - 0.2 * K, Y(0.26) - 0.2 * K, 0.4 * K, 0.4 * K);
  }

  for (const s of [-1, 1]) {
    const open = s < 0 ? f.openL : f.openR;
    const ex = X(s * 0.35);
    const ey = Y(0.57);
    const rx = 0.2 * K;
    const ry = 0.205 * K * open;
    g.strokeStyle = BROWN;
    if (open > 0.12) {
      g.save();
      g.beginPath();
      g.ellipse(ex, ey, rx, ry, 0, 0, TAU);
      g.fillStyle = "#fffdf8";
      g.fill();
      g.clip();
      const ix = ex + f.lookX * 0.055 * K;
      const iy = ey - f.lookY * 0.055 * K;
      const r = 0.148 * K;
      const iris = g.createRadialGradient(ix, iy + r * 0.45, r * 0.1, ix, iy, r);
      iris.addColorStop(0, "#ffc247");
      iris.addColorStop(0.55, "#c9730f");
      iris.addColorStop(1, "#6b3209");
      g.fillStyle = iris;
      g.beginPath();
      g.arc(ix, iy, r, 0, TAU);
      g.fill();
      g.fillStyle = "#2b130b";
      g.beginPath();
      g.arc(ix, iy, r * 0.56, 0, TAU);
      g.fill();
      g.fillStyle = "#fff";
      g.beginPath();
      g.arc(ix + r * 0.36, iy - r * 0.42, r * 0.3, 0, TAU);
      g.arc(ix - r * 0.42, iy + r * 0.38, r * 0.13, 0, TAU);
      g.fill();
      g.restore();
      g.lineWidth = 0.034 * K;
      g.beginPath();
      g.ellipse(ex, ey, rx, ry, 0, Math.PI * 1.04, Math.PI * 1.96);
      g.stroke();
      // Lashes on the outer corner
      g.lineWidth = 0.026 * K;
      for (const [a, len] of [[0.1, 0.085], [0.24, 0.075]]) {
        const ang = s < 0 ? Math.PI + a * Math.PI : TAU - a * Math.PI;
        const px = ex + Math.cos(ang) * rx;
        const py = ey + Math.sin(ang) * ry;
        g.beginPath();
        g.moveTo(px, py);
        g.lineTo(px + s * len * K, py - len * 0.45 * K);
        g.stroke();
      }
    } else {
      // Closed: an arch when happy or winking, a droop when asleep
      const bend = f.asleep ? 0.11 : -0.15;
      g.lineWidth = 0.044 * K;
      g.beginPath();
      g.moveTo(ex - rx * 0.92, ey + 0.03 * K);
      g.quadraticCurveTo(ex, ey + (bend * 1.5 + 0.03) * K, ex + rx * 0.92, ey + 0.03 * K);
      g.stroke();
      g.lineWidth = 0.028 * K;
      g.beginPath();
      g.moveTo(ex + s * rx * 0.88, ey + 0.02 * K);
      g.lineTo(ex + s * rx * 1.28, ey + (f.asleep ? 0.05 : -0.035) * K);
      g.stroke();
    }
    // Brows
    const by = 0.86 + f.brow;
    g.strokeStyle = "#6a3420";
    g.lineWidth = 0.052 * K;
    g.beginPath();
    g.moveTo(X(s * 0.47), Y(by - 0.045));
    g.quadraticCurveTo(X(s * 0.36), Y(by + 0.06), X(s * 0.22), Y(by));
    g.stroke();
  }

  // Mouth
  const o = f.mouth;
  const w = 0.2 + 0.15 * o;
  const top = 0.24;
  if (o < 0.08) {
    g.strokeStyle = BROWN;
    g.lineWidth = 0.036 * K;
    g.beginPath();
    g.moveTo(X(-0.13), Y(0.15));
    g.quadraticCurveTo(X(0.02), Y(0.05), X(0.15), Y(0.18));
    g.stroke();
    return;
  }
  const depth = 0.1 + 0.44 * o;
  g.save();
  g.beginPath();
  g.moveTo(X(-w), Y(top));
  g.quadraticCurveTo(X(0), Y(top - 0.11), X(w), Y(top));
  g.bezierCurveTo(X(w * 0.96), Y(top - depth * 0.8), X(w * 0.45), Y(top - depth), X(0), Y(top - depth));
  g.bezierCurveTo(X(-w * 0.45), Y(top - depth), X(-w * 0.96), Y(top - depth * 0.8), X(-w), Y(top));
  g.closePath();
  const inside = g.createLinearGradient(0, Y(top), 0, Y(top - depth));
  inside.addColorStop(0, "#3b0f0c");
  inside.addColorStop(1, "#6d1c17");
  g.fillStyle = inside;
  g.fill();
  g.lineWidth = 0.026 * K;
  g.strokeStyle = BROWN;
  g.stroke();
  g.clip();
  g.fillStyle = "#f2686a";
  g.beginPath();
  g.ellipse(X(0.01), Y(top - depth), w * 0.62 * K, depth * 0.36 * K, 0, 0, TAU);
  g.fill();
  if (o > 0.35) {
    g.fillStyle = "#fffaf0";
    g.beginPath();
    g.moveTo(X(-w * 0.86), Y(top + 0.02));
    g.quadraticCurveTo(X(0), Y(top - 0.1), X(w * 0.86), Y(top + 0.02));
    g.quadraticCurveTo(X(0), Y(top - 0.25), X(-w * 0.86), Y(top + 0.02));
    g.fill();
  }
  g.restore();
}

function paintFuzz() {
  const c = canvas(256, 256);
  const g = c.getContext("2d");
  const img = g.createImageData(256, 256);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 110 + Math.random() * 90;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}

/* ---- Geometry helpers ---------------------------------------------------- */

function bodyProfile(T, n = 64) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI - Math.PI / 2;
    // Superellipse: a rounded bean, slightly fuller at the bottom
    const sy = Math.sign(Math.sin(a)) * Math.pow(Math.abs(Math.sin(a)), 0.86);
    const r = Math.pow(Math.max(0, Math.cos(a)), 0.72);
    pts.push(new T.Vector2(Math.max(0.0001, r * (1 - 0.035 * sy)), sy * 1.4));
  }
  return pts;
}

// Front half of the body with straight-on projected UVs, so painted art is undistorted
function frontShell(T, profile, x0, x1, y0, y1) {
  const geo = new T.LatheGeometry(profile, 48, -Math.PI / 2, Math.PI);
  const p = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) - x0) / (x1 - x0), (p.getY(i) - y0) / (y1 - y0));
  return geo;
}

// A noodle limb: a tube along a quadratic curve whose vertices update in place
class Limb {
  constructor(T, material, r0, r1) {
    this.T = T;
    this.seg = 16;
    this.rad = 12;
    this.r0 = r0;
    this.r1 = r1;
    const line = new T.CatmullRomCurve3([new T.Vector3(), new T.Vector3(0, 1, 0)]);
    this.geo = new T.TubeGeometry(line, this.seg, 0.1, this.rad, false);
    this.mesh = new T.Mesh(this.geo, material);
    this.mesh.frustumCulled = false;
    this.p = new T.Vector3();
    this.t = new T.Vector3();
    this.n = new T.Vector3();
    this.b = new T.Vector3();
    this.v = new T.Vector3();
  }
  update(s, e, h) {
    const { p, t, n, b, v, geo } = this;
    const pos = geo.attributes.position;
    const nor = geo.attributes.normal;
    let k = 0;
    for (let i = 0; i <= this.seg; i++) {
      const u = i / this.seg;
      const a = (1 - u) * (1 - u), c = 2 * u * (1 - u), d = u * u;
      p.set(0, 0, 0).addScaledVector(s, a).addScaledVector(e, c).addScaledVector(h, d);
      t.set(0, 0, 0).addScaledVector(e, 2 * (1 - u) - 2 * u).addScaledVector(s, -2 * (1 - u)).addScaledVector(h, 2 * u).normalize();
      b.set(0.05, 0.03, 1).cross(t).normalize();
      n.copy(t).cross(b).normalize();
      const r = this.r0 + (this.r1 - this.r0) * u;
      for (let j = 0; j <= this.rad; j++) {
        const ang = (j / this.rad) * TAU;
        v.set(0, 0, 0).addScaledVector(n, Math.cos(ang)).addScaledVector(b, Math.sin(ang));
        nor.setXYZ(k, v.x, v.y, v.z);
        pos.setXYZ(k, p.x + v.x * r, p.y + v.y * r, p.z + v.z * r);
        k++;
      }
    }
    pos.needsUpdate = true;
    nor.needsUpdate = true;
    return t; // direction the hand points in
  }
}

/* ---- The mascot ---------------------------------------------------------- */

function buildMascot(T) {
  const fuzz = new T.CanvasTexture(paintFuzz());
  fuzz.wrapS = fuzz.wrapT = T.RepeatWrapping;
  fuzz.repeat.set(7, 5);
  const felt = (color, extra = {}) =>
    new T.MeshPhysicalMaterial({ color, roughness: 0.78, sheen: 0.7, sheenRoughness: 0.45, sheenColor: new T.Color("#ff9a4a"), bumpMap: fuzz, bumpScale: 0.7, ...extra });
  const orange = felt("#f97316");
  const cream = felt("#fff3de", { sheenColor: new T.Color("#fff3dc"), sheen: 0.4 });

  const root = new T.Group();
  const spin = new T.Group();
  const torso = new T.Group();
  root.add(spin);
  spin.add(torso);

  const profile = bodyProfile(T);
  torso.add(new T.Mesh(new T.LatheGeometry(profile, 72), orange));

  const texture = (c) => {
    const t = new T.CanvasTexture(c);
    t.colorSpace = T.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  };
  const belly = new T.Mesh(
    frontShell(T, profile, -1, 1, -1.4, 1.4),
    new T.MeshPhysicalMaterial({ map: texture(paintBelly()), transparent: true, roughness: 0.8, sheen: 0.3, sheenColor: new T.Color("#fff3dc") })
  );
  belly.scale.setScalar(1.004);
  belly.renderOrder = 1;
  const faceCanvas = canvas(FACE_W, FACE_H);
  const faceTex = texture(faceCanvas);
  const face = new T.Mesh(frontShell(T, profile, -0.9, 0.9, -0.75, 1.05), new T.MeshStandardMaterial({ map: faceTex, transparent: true, roughness: 0.45 }));
  face.scale.setScalar(1.009);
  face.renderOrder = 2;
  torso.add(belly, face);
  torso.scale.z = 0.88;

  // Floating "!" antennas
  const drop = new T.LatheGeometry(
    [[0.0001, 0], [0.06, 0.01], [0.092, 0.05], [0.115, 0.15], [0.155, 0.34], [0.185, 0.5], [0.18, 0.62], [0.14, 0.72], [0.075, 0.775], [0.0001, 0.79]].map(([x, y]) => new T.Vector2(x, y)),
    28
  );
  const colors = new Float32Array(drop.attributes.position.count * 3);
  const cA = new T.Color("#f5661a");
  const cB = new T.Color("#fdb515");
  for (let i = 0; i < drop.attributes.position.count; i++) (drop.attributes.position.getY(i) > 0.45 ? cB : cA).toArray(colors, i * 3);
  drop.setAttribute("color", new T.BufferAttribute(colors, 3));
  const dropMat = felt("#ffffff", { vertexColors: true });
  const antennas = [[-0.62, 1.42, 0.62], [0.3, 1.58, -0.12]].map(([x, y, tilt]) => {
    const g = new T.Group();
    const dot = new T.Mesh(new T.SphereGeometry(0.115, 20, 16), orange);
    const mark = new T.Mesh(drop, dropMat);
    mark.position.y = 0.17;
    g.add(dot, mark);
    g.position.set(x, y, 0);
    g.userData = { x, y, tilt, mark };
    spin.add(g);
    return g;
  });

  const arms = [-1, 1].map((s) => {
    const limb = new Limb(T, orange, 0.17, 0.15);
    const hand = new T.Group();
    const palm = new T.Mesh(new T.SphereGeometry(0.2, 22, 18), orange);
    palm.scale.set(1, 1.05, 0.78);
    palm.position.y = 0.08;
    hand.add(palm);
    const fingers = [[-0.42, 0.15], [0, 0.18], [0.42, 0.15], [-s * 1.25, 0.1]].map(([a, len]) => {
      const f = new T.Group();
      const m = new T.Mesh(new T.CapsuleGeometry(0.074, len, 6, 12), orange);
      m.position.y = 0.2 + len / 2;
      f.add(m);
      f.rotation.z = a;
      f.position.y = 0.06;
      hand.add(f);
      return f;
    });
    spin.add(limb.mesh, hand);
    return { s, limb, hand, fingers, S: new T.Vector3(s * 0.88, 0.02, 0.05), e: new T.Vector3(), h: new T.Vector3(), fist: 0 };
  });

  const legs = [-1, 1].map((s) => {
    const leg = new T.Group();
    leg.position.set(s * 0.4, -1.12, 0);
    const shin = new T.Mesh(new T.CapsuleGeometry(0.19, 0.42, 8, 16), orange);
    shin.position.y = -0.3;
    const foot = new T.Mesh(new T.SphereGeometry(0.26, 24, 18), cream);
    foot.scale.set(0.95, 0.68, 1.3);
    foot.position.set(s * 0.03, -0.64, 0.12);
    leg.add(shin, foot);
    spin.add(leg);
    return leg;
  });

  return { root, spin, torso, antennas, arms, legs, faceCanvas, faceTex };
}

function createMascot(T, host, { still = false, size = 0 } = {}) {
  const renderer = new T.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: still });
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;
  const view = renderer.domElement;
  view.className = "mascot-canvas";
  view.setAttribute("aria-hidden", "true");

  const scene = new T.Scene();
  scene.add(new T.HemisphereLight("#fffaf0", "#f0b48a", 2.1));
  for (const [color, power, x, y, z] of [["#fff1da", 2.3, 2.5, 4, 6], ["#ffc46b", 2.4, -4, 2.5, -3], ["#ffb257", 2.0, 4, 1.5, -3.5]]) {
    const light = new T.DirectionalLight(color, power);
    light.position.set(x, y, z);
    scene.add(light);
  }
  const camera = new T.PerspectiveCamera(28, 1, 1, 40);
  camera.position.set(0, 0.55, 11);
  camera.lookAt(0, 0.2, 0);

  const m = buildMascot(T);
  scene.add(m.root);

  const faceCtx = m.faceCanvas.getContext("2d");
  const cur = { mouth: 0.8, brow: 0, lean: 0, lookX: 0, lookY: 0, openL: 1, openR: 1, droop: 0, yaw: 0, pitch: 0 };
  const pointer = { x: 0, y: 0, at: -1e9 };
  const drag = { on: false, moved: false, x: 0, y: 0, yaw: 0, pitch: 0, v: 0, releasedAt: -1e9 };
  let poseName = "wave";
  let faceKey = "";
  let jumpAt = -1e9;
  let trickAt = -1e9;
  let trick = 0;
  let blinkAt = 1.5;
  let poseAt = 0;
  let last = 0;

  const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));

  function setPose(name) {
    if (!POSES[name] || name === poseName) return;
    poseName = name;
    poseAt = performance.now() / 1000;
  }

  function frame(t, dt, stillYaw = 0) {
    const pose = POSES[poseName];
    const calm = still || reducedMotion.matches ? 0 : 1;
    const wt = t * calm;
    const jt = t - jumpAt;
    const jumping = jt < 0.75;

    // Rotation: follow the pointer, or whatever the user dragged it to
    const near = t - pointer.at < 2.5;
    const idleYaw = Math.sin(wt * 0.7) * 0.16;
    if (!drag.on) {
      drag.yaw += drag.v * dt;
      drag.v *= Math.exp(-2.6 * dt);
      if (t - drag.releasedAt > 1.4 && Math.abs(drag.v) < 0.6) {
        drag.yaw = damp(drag.yaw, Math.round(drag.yaw / TAU) * TAU, 3.2, dt);
        drag.pitch = damp(drag.pitch, 0, 3.2, dt);
      }
    }
    cur.yaw = damp(cur.yaw, near ? pointer.x * 0.5 : idleYaw, 5, dt);
    cur.pitch = damp(cur.pitch, near ? -pointer.y * 0.16 : 0, 5, dt);
    let spinTrick = 0;
    if (trick === 1 && t - trickAt < 0.75) {
      const u = (t - trickAt) / 0.75;
      spinTrick = TAU * (u * u * (3 - 2 * u));
    }
    m.spin.rotation.set(cur.pitch + drag.pitch, cur.yaw + drag.yaw + spinTrick + stillYaw, 0);

    // Hops, squash and breathing
    let y = 0;
    let sq = Math.sin(wt * 2.1) * 0.012;
    if (jumping) {
      const u = jt / 0.75;
      if (u < 0.18) sq = -0.14 * Math.sin((u / 0.18) * Math.PI * 0.5);
      else if (u < 0.78) {
        const a = (u - 0.18) / 0.6;
        y = Math.sin(a * Math.PI) * 0.42;
        sq = 0.07 * Math.cos(a * Math.PI * 2);
      } else sq = -0.09 * Math.sin(((u - 0.78) / 0.22) * Math.PI);
    } else if (pose.hop && calm) {
      const h = Math.abs(Math.sin(wt * 4.2));
      const fade = Math.max(0, 1 - (t - poseAt) / 3.5);
      y = h * 0.24 * fade;
      sq += (h - 0.5) * 0.06 * fade;
    }
    m.root.position.y = y;
    m.root.scale.set(1 - sq * 0.6, 1 + sq, 1 - sq * 0.6);
    cur.lean = damp(cur.lean, (pose.lean || 0) + Math.sin(wt * 1.3) * 0.025, 6, dt);
    m.root.rotation.z = cur.lean;

    // Antennas lag behind and wobble
    cur.droop = damp(cur.droop, pose.droop || 0, 5, dt);
    m.antennas.forEach((a, i) => {
      const { x, y: ay, tilt, mark } = a.userData;
      const wob = Math.sin(wt * 3.1 + i * 1.4) * 0.07 + (jumping ? Math.sin(jt * 22 + i) * 0.22 * (1 - jt / 0.75) : 0) - drag.v * 0.03;
      const pulse = pose.pulse ? Math.max(0, Math.sin(wt * 7 - i * 0.9)) * 0.14 : 0;
      a.rotation.z = tilt + wob + Math.sign(tilt) * cur.droop * 0.55;
      a.position.set(x, ay + Math.sin(wt * 2.4 + i) * 0.025 - cur.droop * 0.1, 0);
      mark.position.y = 0.17 + pulse * 0.6;
      mark.scale.setScalar(1 + pulse);
    });

    // Arms
    for (const arm of m.arms) {
      const p = arm.s < 0 ? pose.l : pose.r;
      const k = still ? 1e3 : 9;
      let hx = p.h[0], hy = p.h[1];
      if (poseName === "wave" && arm.s > 0) hx += Math.sin(wt * 7.5) * 0.17 * (Math.sin(wt * 0.9) > -0.35 ? 1 : 0.15);
      if (poseName === "cheer") hx += Math.sin(wt * 9 + arm.s) * 0.1;
      if (pose.talk) hy += Math.sin(wt * 4 + arm.s * 1.2) * 0.13;
      if (jumping) hy += Math.sin((jt / 0.75) * Math.PI) * 0.3;
      arm.e.set(damp(arm.e.x, p.e[0], k, dt), damp(arm.e.y, p.e[1], k, dt), damp(arm.e.z, p.e[2], k, dt));
      arm.h.set(damp(arm.h.x, hx, k, dt), damp(arm.h.y, hy, k, dt), damp(arm.h.z, p.h[2], k, dt));
      arm.fist = damp(arm.fist, p.fist, k, dt);
      const dir = arm.limb.update(arm.S, arm.e, arm.h);
      arm.hand.position.copy(arm.h);
      arm.hand.rotation.set(Math.asin(Math.max(-1, Math.min(1, dir.z))) * 0.6, 0, Math.atan2(-dir.x, dir.y));
      for (const f of arm.fingers) f.scale.y = 1 - arm.fist * 0.42;
    }

    m.legs.forEach((leg, i) => {
      const s = i ? 1 : -1;
      const tap = calm && poseName !== "sleep" && i ? Math.max(0, Math.sin(wt * 3.4)) * 0.16 : 0;
      leg.rotation.set(jumping && y > 0 ? 0.45 : -tap, 0, s * (0.05 + y * 0.35));
    });

    // Face: only repainted when something visibly changes
    if (t > blinkAt + 0.13) blinkAt = t + 1.8 + Math.random() * 3.2;
    const blink = calm && t > blinkAt ? 0 : 1;
    const wink = trick === 2 && t - trickAt < 1.1 ? 0 : pose.wink && (still || Math.sin(wt * 0.8 + 1.4) > 0.72) ? 0 : 1;
    const shut = pose.happy || pose.asleep || jumping ? 0 : 1;
    const look = pose.look && !near ? pose.look : near ? [pointer.x, pointer.y] : [Math.sin(wt * 0.5) * 0.4, 0];
    cur.lookX = damp(cur.lookX, look[0], 10, dt);
    cur.lookY = damp(cur.lookY, look[1], 10, dt);
    cur.openL = damp(cur.openL, blink * shut, 30, dt);
    cur.openR = damp(cur.openR, blink * shut * wink, 30, dt);
    const mouth = pose.talk && calm ? 0.2 + Math.abs(Math.sin(wt * 9) * Math.cos(wt * 3.7)) * 0.8 : jumping ? 1 : pose.mouth;
    cur.mouth = damp(cur.mouth, mouth, 14, dt);
    cur.brow = damp(cur.brow, pose.brow + (jumping ? 0.06 : 0), 10, dt);
    const key = [cur.lookX * 12, cur.lookY * 12, cur.openL * 10, cur.openR * 10, cur.mouth * 16, cur.brow * 60].map(Math.round).join() + poseName;
    if (key !== faceKey) {
      faceKey = key;
      paintFace(faceCtx, { ...cur, asleep: pose.asleep });
      m.faceTex.needsUpdate = true;
    }
    renderer.render(scene, camera);
  }

  function resize() {
    const s = size || host.clientWidth || 200;
    renderer.setPixelRatio(still ? 1 : Math.min(2, window.devicePixelRatio || 1));
    renderer.setSize(s, s, false);
  }
  resize();

  if (still) return { view, renderer, setPose, frame };

  /* ---- Interaction ---- */
  const now = () => performance.now() / 1000;

  window.addEventListener(
    "pointermove",
    (e) => {
      if (drag.on) return;
      const r = view.getBoundingClientRect();
      if (!r.width) return;
      const clamp = (v) => Math.max(-1, Math.min(1, v));
      pointer.x = clamp((e.clientX - r.left - r.width / 2) / 420);
      pointer.y = clamp(-(e.clientY - r.top - r.height / 2) / 420);
      pointer.at = now();
    },
    { passive: true }
  );

  host.addEventListener("pointerdown", (e) => {
    drag.on = true;
    drag.moved = false;
    drag.x = e.clientX;
    drag.y = e.clientY;
    drag.v = 0;
    drag.t = now();
    host.setPointerCapture?.(e.pointerId);
  });
  host.addEventListener("pointermove", (e) => {
    if (!drag.on) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 6) return;
    drag.moved = true;
    host.classList.add("is-dragging");
    const t = now();
    const step = dx * 0.011;
    drag.yaw += step;
    drag.pitch = Math.max(-0.5, Math.min(0.5, drag.pitch + dy * 0.005));
    drag.v = Math.max(-14, Math.min(14, 0.6 * drag.v + (0.4 * step) / Math.max(0.008, t - drag.t)));
    drag.t = t;
    drag.x = e.clientX;
    drag.y = e.clientY;
  });
  const release = () => {
    if (!drag.on) return;
    drag.on = false;
    drag.releasedAt = now();
    if (now() - drag.t > 0.08) drag.v = 0;
    host.classList.remove("is-dragging");
  };
  host.addEventListener("pointerup", release);
  host.addEventListener("pointercancel", release);

  // A drag ends in a click too: swallow it so only real taps count
  host.addEventListener(
    "click",
    (e) => {
      if (drag.moved && e.detail !== 0) {
        drag.moved = false;
        e.stopImmediatePropagation();
        e.preventDefault();
        return;
      }
      jumpAt = trickAt = now();
      trick = (trick + 1) % 3;
    },
    true
  );
  host.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    drag.v = e.key === "ArrowLeft" ? -5 : 5;
    drag.releasedAt = now();
  });

  /* ---- Render only while on screen ---- */
  let raf = 0;
  let visible = true;
  const loop = (ms) => {
    const t = ms / 1000;
    frame(t, Math.min(0.05, Math.max(0.001, t - last)));
    last = t;
    raf = requestAnimationFrame(loop);
  };
  const sync = () => {
    const run = visible && !document.hidden;
    if (run && !raf) raf = requestAnimationFrame(loop);
    if (!run && raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  };
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    sync();
  }).observe(host);
  document.addEventListener("visibilitychange", sync);
  new ResizeObserver(resize).observe(host);

  // Snap to the starting pose instead of growing limbs from the centre
  const settle = (name) => {
    setPose(name);
    frame(now(), 5);
  };
  view.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    host.classList.remove("is-3d");
  });
  view.addEventListener("webglcontextrestored", () => host.classList.add("is-3d"));
  return { view, setPose, settle, sync };
}

const loadThree = () => import("/vendor/three.min.js");

async function mount(host) {
  let mascot;
  try {
    mascot = createMascot(await loadThree(), host);
  } catch (error) {
    console.warn("3D mascot unavailable, showing the still image.", error);
    return;
  }
  const moodEl = host.closest("[data-mood]");
  const wanted = () => MOODS[moodEl?.dataset.mood] || host.dataset.mascot || "wave";
  mascot.settle(wanted());
  host.appendChild(mascot.view);
  host.classList.add("is-3d");
  mascot.sync();
  if (moodEl) new MutationObserver(() => mascot.setPose(wanted())).observe(moodEl, { attributes: true, attributeFilter: ["data-mood"] });
}

document.querySelectorAll("[data-mascot]").forEach(mount);

// Dev helper: `await YapMascot.snapshot("wave")` returns a transparent WebP data
// URL. The stills in /mascot/ were made with it, so rerun it after model changes.
window.YapMascot = {
  poses: Object.keys(POSES),
  async snapshot(pose, { size = 480, yaw = 0 } = {}) {
    const s = createMascot(await loadThree(), document.body, { still: true, size });
    s.setPose(pose);
    for (let i = 0; i < 3; i++) s.frame(100 + i, 5, yaw);
    const url = s.view.toDataURL("image/webp", 0.9);
    s.renderer.dispose();
    s.renderer.forceContextLoss();
    return url;
  },
};
