let THREE;

// Wait only for type used above the fold and the first opportunity to draw the rings.
const heroFonts = Promise.allSettled([
  document.fonts.load('700 1em "Space Grotesk"'),
  document.fonts.load('600 1em "Space Grotesk"'),
  document.fonts.load('400 1em Inter'),
  document.fonts.load('500 1em Inter'),
  document.fonts.load('600 1em Inter'),
  document.fonts.load('500 1em "JetBrains Mono"')
]);

const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const heroCanvas = document.querySelector('#hero-rings');
const ringFallback = document.querySelector('.ring-fallback');
let ringCleanup = null;

async function initGlassRings(context) {
  if (!heroCanvas) return;

  try {
    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-3.6, 3.6, 3.6, -3.6, 0.1, 100);
    camera.position.set(0, 0, 12);

    const renderer = new THREE.WebGLRenderer({
      canvas: heroCanvas, context,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance'
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Give input and the intro a paint opportunity before constructing the tube.
    if (window.scheduler?.yield) await window.scheduler.yield();
    // A continuous trefoil keeps the three lobes woven over and under each other.
    class GlassPath extends THREE.Curve {
      getPoint(t, point = new THREE.Vector3()) {
        const a = t * Math.PI * 2;
        return point.set(
          Math.sin(a) + 2 * Math.sin(2 * a),
          0.89 * (2 * Math.cos(2 * a) - Math.cos(a) - 0.47),
          1.12 * Math.sin(3 * a)
        );
      }
    }

    // Pointer movement and manual rotation sit above the original idle pose.
    const parallax = new THREE.Group();
    const manual = new THREE.Group();
    const sculpture = new THREE.Group();
    scene.add(parallax);
    parallax.add(manual);
    manual.add(sculpture);
    const ringGeometry = new THREE.TubeGeometry(new GlassPath(), 320, 0.57, 64, true);
    // Reflect studio strips and two softboxes in both surfaces of the glass.
    const accents = {
      clock: { value: 0 },
      hover: { value: 0 },
      cursor: { value: new THREE.Vector2() },
      lobeGlow: { value: new THREE.Vector3() },
      pulse: { value: new THREE.Vector2(0, 1) },
      motion: { value: 0 }
    };
    const glassMaterial = new THREE.ShaderMaterial({
      uniforms: accents,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: `
        varying vec3 viewNormal;
        varying vec2 tubeUV;
        varying vec2 viewPoint;
        void main() {
          tubeUV = uv;
          viewPoint = (modelViewMatrix * vec4(position, 1.)).xy;
          viewNormal = normalMatrix * normal;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }
      `,
      fragmentShader: `
        varying vec3 viewNormal;
        varying vec2 tubeUV;
        varying vec2 viewPoint;
        uniform float clock, hover, motion;
        uniform vec2 cursor, pulse;
        uniform vec3 lobeGlow;
        float strip(float x, float width) {
          return exp(-pow(abs(x) / width, 2.));
        }
        void main() {
          vec3 n = normalize(viewNormal);
          vec3 r = reflect(vec3(0., 0., -1.), n);
          float edge = pow(1. - abs(n.z), 2.);
          float band = abs(n.z) + .065 * r.y - .035 * r.x + .26;
          float key = max(dot(r, normalize(vec3(-.64, .72, -.3))), 0.);
          float fill = max(dot(r, normalize(vec3(.8, -.25, -.52))), 0.);
          float glow = pow(key, 9.) + pow(fill, 12.);
          float shine = pow(key, 85.) + pow(fill, 70.);
          float line = strip(band - .83, .022);
          vec3 prism = vec3(strip(band-.76,.045), strip(band-.82,.04), strip(band-.89,.065));
          float strength = gl_FrontFacing ? 1. : .33;
          vec3 color = vec3(.35,.23,.53) + edge * vec3(.95,.66,1.)
            + glow * vec3(.8,.55,.99) + shine + line * vec3(.55,.43,.57) + 1.35 * prism;
          float opacity = .105 + .92 * edge + .48 * glow + .65 * shine
            + .22 * line + .12 * strip(band-.83,.16);

          // Rotate three reflection patterns around the tube section. Their
          // phases blend at the junctions without deforming the single mesh.
          const float tau = 6.2831853;
          vec3 weights = max(vec3(0.), 1. - abs(tubeUV.x * 3. - vec3(.5, 1.5, 2.5)));
          weights.x += max(0., tubeUV.x * 3. - 2.5);
          weights.z += max(0., .5 - tubeUV.x * 3.);
          vec3 spin = clock * vec3(.31, -.26, .35) + vec3(0., 2., 4.);
          float sheen = dot(weights, cos(tubeUV.y * tau + spin));
          float localGlow = dot(weights, lobeGlow);
          vec2 offset = cursor * vec2(3.65, 3.34) - viewPoint;
          vec3 lamp = normalize(vec3(offset, 2.1));
          float highlight = pow(max(dot(r, lamp), 0.), 18.);
          float proximity = 1. / (1. + dot(offset,offset) * .5);
          vec3 lavender = vec3(.753,.518,.988);
          vec3 violet = vec3(.545,.361,.965);
          vec3 blue = vec3(.376,.647,.98);
          vec3 pink = vec3(.957,.447,.714);
          float shift = dot(r.xy, lamp.xy) * .09 + sheen * .045;
          vec3 film = blue * strip(band-.77-shift,.06)
                    + pink * strip(band-.90-shift,.06);
          float lit = .18*hover + .31*localGlow + .35*hover*proximity;
          color += lit * (lavender*edge + violet*.22 + film*.68)
                 + (lavender + blue*.38 + pink*.24) * highlight * (.12*motion + hover)
                 + film * (.055 + .05*sheen) * max(motion, .28 * smoothstep(0., 1., clock));

          // Two glints start at the picked UV and meet on the far side.
          float distanceAlong = abs(fract(tubeUV.x - pulse.x + .5) - .5);
          float wave = strip(distanceAlong - pulse.y*.5, .031);
          float fade = 1. - smoothstep(.62, 1., pulse.y);
          color += fade * ((lavender + .38*blue + .35*pink) * wave * (1.1 + edge)
                         + violet * edge * .35);
          gl_FragColor = vec4(color, strength * min(opacity, 1.));
        }
      `
    });
    sculpture.rotation.z = 0.095;
    const glass = new THREE.Mesh(ringGeometry, glassMaterial);
    sculpture.add(glass);

    // Eight lights, each with three fading trail samples, in one draw call.
    const lights = new THREE.BufferGeometry();
    const samples = new Float32Array(32 * 3);
    lights.setAttribute('position', new THREE.BufferAttribute(samples, 3));
    const lightMaterial = new THREE.ShaderMaterial({
      uniforms: {
        hover: accents.hover, pulse: accents.pulse,
        origin: { value: new THREE.Vector3() }, resolution: { value: 1 }
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `
        uniform float hover, resolution;
        uniform vec2 pulse;
        uniform vec3 origin;
        varying vec3 tint;
        varying float power;
        void main() {
          float id = floor(float(gl_VertexID)/4.);
          float tail = mod(float(gl_VertexID), 4.);
          float burst = (1.-pulse.y)*exp(-.55*distance(origin,position));
          power = (.44 + .24*hover + burst)*exp(-tail*1.05);
          tint = mix(vec3(.75,.52,1.),vec3(.52,.76,1.),mod(id,2.));
          if (mod(id,3.) < .5) tint = vec3(1.,.93,1.);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
          gl_PointSize = resolution*(12. + 3.*hover + burst*6. - tail*1.6);
        }
      `,
      fragmentShader: `
        varying vec3 tint;
        varying float power;
        void main() {
          vec2 q = gl_PointCoord - .5;
          float d = dot(q,q);
          gl_FragColor = vec4(tint,power*(1.65*exp(-180.*d)+.48*exp(-18.*d)));
        }
      `
    });
    const particles = new THREE.Points(lights, lightMaterial);
    particles.frustumCulled = false;
    particles.renderOrder = 1;
    scene.add(particles);

    const caustic = new THREE.Mesh(new THREE.PlaneGeometry(6.8, 1.1), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { hover: accents.hover, lift: { value: 0 } },
      vertexShader: `
        varying vec2 point;
        void main() {
          point = uv - .5;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
        }
      `,
      fragmentShader: `
        varying vec2 point;
        uniform float hover, lift;
        void main() {
          float glow = exp(-dot(point,point)*24.);
          gl_FragColor = vec4(.63,.33,1.,glow*(.11 + hover*.095 - lift*.02));
        }
      `
    }));
    caustic.position.set(0,-2.75,-3);
    scene.add(caustic);

    let orbitTime = 0;
    function orbitLights(dt) {
      orbitTime += dt * (1 + accents.hover.value * .45);
      for (let i = 0; i < 8; i++) {
        const angle = i * Math.PI / 4 + orbitTime * (.14 + .013*i);
        const cos = Math.cos(i*2.4), sin = Math.sin(i*2.4);
        for (let j = 0; j < 4; j++) {
          const phase = angle - j*.012;
          const x = 3.35*Math.cos(phase), y = 2.03*Math.sin(phase);
          lights.attributes.position.setXYZ(i*4+j, x*cos-y*sin, .9*(x*sin+y*cos), .8*y);
        }
      }
      lights.attributes.position.needsUpdate = true;
    }

    const ray = new THREE.Raycaster();
    const hits = [];
    const pointer = new THREE.Vector2();
    const target = new THREE.Vector2();
    const press = new THREE.Vector2();
    const last = new THREE.Vector2();
    const rotation = new THREE.Vector2();
    const velocity = new THREE.Vector2();
    const lobe = new THREE.Vector3();
    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    let activeId = null;
    let dragging = false;
    let inside = false;
    let dirty = false;
    let lastHitTime = 0;
    let lastMove = 0;
    let elapsed = 0;
    let lastFrame = 0;
    let frame = 0;
    let visible = false;
    let floatRange = 0;

    function locate(event) {
      const rect = heroCanvas.getBoundingClientRect();
      pointer.set((event.clientX - rect.left) / rect.width * 2 - 1,
        1 - (event.clientY - rect.top) / rect.height * 2);
      inside = Math.abs(pointer.x) <= 1 && Math.abs(pointer.y) <= 1;
      dirty = true;
    }

    function pick() {
      if (!inside) return;
      hits.length = 0;
      glass.updateWorldMatrix(true, false);
      ray.setFromCamera(pointer, camera);
      ray.intersectObject(glass, false, hits);
      return hits[0];
    }

    function focusRing(hit) {
      lobe.setScalar(0);
      if (hit) lobe.setComponent(Math.min(2, Math.floor(hit.uv.x * 3)), 1);
      heroCanvas.style.cursor = dragging ? 'grabbing' : hit ? 'grab' : '';
    }

    function leave() {
      inside = dirty = false;
      target.setScalar(0);
      focusRing(null);
    }

    function onDown(event) {
      if (event.button !== 0 || !event.isPrimary || reducedMotionQuery.matches || activeId !== null) return;
      locate(event);
      const hit = pick();
      if (!hit) {
        if (event.pointerType === 'touch') leave();
        return;
      }
      activeId = event.pointerId;
      press.set(event.clientX, event.clientY);
      last.copy(press);
      lastMove = event.timeStamp;
      velocity.setScalar(0);
      heroCanvas.setPointerCapture(activeId);
      if (event.pointerType !== 'touch') focusRing(hit);
    }

    function onMove(event) {
      if (!event.isPrimary || reducedMotionQuery.matches) return;
      if (event.pointerType === 'touch' && activeId === null) return;
      locate(event);
      if (event.pointerType !== 'touch' && inside) target.copy(pointer);
      if (event.pointerId !== activeId) return;
      const x = event.clientX, y = event.clientY;
      if (!dragging && Math.hypot(x - press.x, y - press.y) < 5) return;
      dragging = true;
      heroCanvas.style.cursor = 'grabbing';
      const scale = 3 / heroCanvas.clientWidth;
      const dx = (y - last.y) * scale, dy = (x - last.x) * scale;
      const dt = Math.max(.008, (event.timeStamp - lastMove) / 1000);
      rotation.x = THREE.MathUtils.clamp(rotation.x + dx, -1.2, 1.2);
      rotation.y = THREE.MathUtils.clamp(rotation.y + dy, -Math.PI, Math.PI);
      velocity.set(dx / dt, dy / dt).clampLength(0, 3);
      last.set(x, y);
      lastMove = event.timeStamp;
    }

    function release(event) {
      if (event.pointerId !== activeId) return;
      const cancelled = event.type !== 'pointerup';
      if (!cancelled) locate(event);
      const hit = cancelled ? null : pick();
      if (hit && !dragging && Math.hypot(event.clientX - press.x, event.clientY - press.y) < 5
          && accents.pulse.value.y >= 1) {
        accents.pulse.value.set(hit.uv.x, 0);
        lightMaterial.uniforms.origin.value.copy(hit.point);
      }
      if (cancelled || event.timeStamp - lastMove > 100) velocity.setScalar(0);
      activeId = null;
      dragging = false;
      if (cancelled || !inside || event.pointerType === 'touch') leave();
      else focusRing(hit);
    }

    heroCanvas.addEventListener('pointerdown', onDown, options);
    heroCanvas.addEventListener('pointermove', onMove, options);
    heroCanvas.addEventListener('pointerleave', leave, options);
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      heroCanvas.addEventListener(type, release, options);
    }

    // Keep the rotated tube inside the original camera without changing its scale.
    // Its circular cross-section extends at most one radius beyond the centerline.
    const centers = Array.from({ length: 80 }, (_, i) => ringGeometry.parameters.path.getPointAt(i / 80));
    const projected = new THREE.Vector3();
    const bounds = new THREE.Box3();
    function frameRotation() {
      sculpture.updateWorldMatrix(true, false);
      bounds.makeEmpty();
      for (const center of centers) bounds.expandByPoint(projected.copy(center).applyMatrix4(sculpture.matrixWorld));
      bounds.expandByScalar(ringGeometry.parameters.radius + .045);
      parallax.position.x += Math.max(0, camera.left - bounds.min.x) - Math.max(0, bounds.max.x - camera.right);
      parallax.position.y += Math.max(0, camera.bottom - bounds.min.y) - Math.max(0, bounds.max.y - camera.top);
    }

    function animate(now) {
      const dt = lastFrame ? Math.min((now - lastFrame) / 1000, .08) : 0;
      lastFrame = now;
      elapsed += dt;
      if (inside && !dragging && activeId === null && now - lastHitTime > (dirty ? 30 : 100)) {
        focusRing(pick());
        dirty = false;
        lastHitTime = now;
      }
      const blend = 1 - Math.exp(-7 * dt);
      accents.hover.value = THREE.MathUtils.damp(accents.hover.value, lobe.lengthSq(), 7, dt);
      accents.lobeGlow.value.lerp(lobe, blend);
      accents.cursor.value.lerp(target, blend);
      accents.motion.value = THREE.MathUtils.damp(accents.motion.value, inside ? 1 : 0, 6, dt);
      accents.clock.value = elapsed;
      accents.pulse.value.y = Math.min(1, accents.pulse.value.y + dt);
      orbitLights(dt);

      const lift = Math.sin(elapsed * Math.PI / 3);
      sculpture.rotation.set(Math.cos(elapsed*.28)*.035, Math.sin(elapsed*.22)*.06,
        .095 + Math.sin(elapsed*.18)*.025);
      const cursor = accents.cursor.value;
      parallax.rotation.set(cursor.y * .18, cursor.x * .21, 0);
      parallax.position.set(cursor.x*.055, lift*floatRange + cursor.y*.045, 0);
      caustic.material.uniforms.lift.value = lift;

      if (activeId === null) {
        rotation.addScaledVector(velocity, dt);
        velocity.multiplyScalar(Math.exp(-6*dt));
        rotation.multiplyScalar(Math.exp(-1.55*dt));
      }
      manual.rotation.x = THREE.MathUtils.damp(manual.rotation.x, rotation.x, 16, dt);
      manual.rotation.y = THREE.MathUtils.damp(manual.rotation.y, rotation.y, 16, dt);
      frameRotation();
      renderer.render(scene, camera);
      frame = requestAnimationFrame(animate);
    }

    function refresh() {
      cancelAnimationFrame(frame);
      lastFrame = 0;
      const still = reducedMotionQuery.matches;
      particles.visible = caustic.visible = !still;
      if (!visible || document.hidden || still) {
        activeId = null;
        dragging = false;
        leave();
        rotation.setScalar(0);
        velocity.setScalar(0);
        manual.rotation.set(0,0,0);
        parallax.rotation.set(0,0,0);
        parallax.position.setScalar(0);
        sculpture.rotation.set(0,0,.095);
        accents.hover.value = accents.motion.value = accents.clock.value = 0;
        accents.cursor.value.setScalar(0);
        accents.lobeGlow.value.setScalar(0);
        accents.pulse.value.y = 1;
      }
      if (!visible || document.hidden || context.isContextLost()) return;
      if (still) renderer.render(scene, camera);
      else frame = requestAnimationFrame(animate);
    }

    const resizeObserver = new ResizeObserver(() => {
      const { width, height } = heroCanvas.getBoundingClientRect();
      if (!width || !height) return;
      const ratio = Math.min(devicePixelRatio, width < 480 ? 1.5 : 2);
      renderer.setPixelRatio(ratio);
      renderer.setSize(width, height, false);
      lightMaterial.uniforms.resolution.value = ratio * Math.min(1, width/470);
      const aspect = width / height;
      camera.right = Math.max(3.65, 3.32 * aspect);
      camera.left = -camera.right;
      camera.top = camera.right / aspect;
      camera.bottom = -camera.top;
      camera.updateProjectionMatrix();
      floatRange = Math.min(.18, 20 * camera.top / height);
      refresh();
    });
    resizeObserver.observe(heroCanvas);
    const visibilityObserver = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      refresh();
    });
    visibilityObserver.observe(heroCanvas);
    heroCanvas.addEventListener('webglcontextlost', () => {
      cancelAnimationFrame(frame);
      heroCanvas.style.visibility = 'hidden';
      ringFallback.style.display = 'block';
    }, options);
    heroCanvas.addEventListener('webglcontextrestored', () => {
      heroCanvas.style.visibility = '';
      ringFallback.style.display = 'none';
      refresh();
    }, options);
    document.addEventListener('visibilitychange', refresh, options);
    reducedMotionQuery.addEventListener('change', refresh, options);

    ringCleanup = () => {
      cancelAnimationFrame(frame);
      listeners.abort();
      visibilityObserver.disconnect();
      resizeObserver.disconnect();
      for (const mesh of [glass, particles, caustic]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
      renderer.dispose();
    };
    window.addEventListener('pagehide', event => {
      if (!event.persisted) ringCleanup();
    }, options);
    if (import.meta.hot) import.meta.hot.dispose(ringCleanup);
  } catch (error) {
    showStaticRings(error);
  }
}

function showStaticRings(error) {
  if (error) console.warn('Using static glass sculpture.', error);
  heroCanvas.style.display = 'none';
  ringFallback.style.display = 'block';
}

async function startGraphics() {
  // Start immediately, independently of navigation and form setup.
  const context = heroCanvas.getContext('webgl2', {
    alpha: true, antialias: true, powerPreference: 'high-performance'
  });
  if (!context) return showStaticRings();
  THREE = await import('./src/graphics.js');
  await initGlassRings(context);

  const mailObserver = new IntersectionObserver(([entry], observer) => {
    if (!entry.isIntersecting) return;
    observer.disconnect();
    try {
      initMailArtwork(entry.target);
    } catch (error) {
      console.warn('Using the static envelope preview.', error);
    }
  }, { rootMargin: '400px' });
  mailObserver.observe(document.querySelector('.mail-art'));
}

startGraphics().catch(showStaticRings);
heroFonts.then(() => requestAnimationFrame(() => requestAnimationFrame(window.finishIntro)));

// Mobile menu toggle
const mobileMenuBtn = document.querySelector('.mobile-menu-btn');
const navLinks = document.querySelector('.nav-links');

function toggleMobileNav() {
  const isOpen = navLinks.classList.toggle('nav-open');
  mobileMenuBtn?.setAttribute('aria-expanded', String(isOpen));
  mobileMenuBtn?.setAttribute('aria-label', isOpen ? 'Close navigation menu' : 'Open navigation menu');
}

mobileMenuBtn?.addEventListener('click', () => {
  toggleMobileNav();
  if (navLinks.classList.contains('nav-open')) navLinks.querySelector('a').focus();
});
document.querySelector('.navbar').addEventListener('focusout', event => {
  if (navLinks.classList.contains('nav-open') && !event.currentTarget.contains(event.relatedTarget)) {
    toggleMobileNav();
  }
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && navLinks.classList.contains('nav-open')) {
    toggleMobileNav();
    mobileMenuBtn.focus();
  }
});
navLinks.querySelectorAll('a').forEach(link => {
  link.addEventListener('click', () => {
    navLinks.classList.remove('nav-open');
    mobileMenuBtn?.setAttribute('aria-expanded', 'false');
    mobileMenuBtn?.setAttribute('aria-label', 'Open navigation menu');
  });
});

// Measure section positions on layout changes. Scrolling only reads scrollY.
const navbar = document.querySelector('.navbar');
const indicator = navLinks.querySelector('.nav-indicator');
const progress = document.querySelector('.scroll-progress');
const sections = [...document.querySelectorAll('main section[id]')];
const sectionLinks = sections.map(section => navLinks.querySelector('a:not(.nav-resume)[href="#' + section.id + '"]'));
let starts = [];
let labels = [];
let activeIndex = -1;
let scrollRange = 0;
let scrollFrame = 0;

function updateNavigation(force = false) {
  scrollFrame = 0;
  const y = Math.max(0, window.scrollY);
  const ratio = Math.min(1, y / scrollRange);
  progress.style.transform = 'scaleX(' + ratio + ')';
  navbar.classList.toggle('scrolled', y > 12);
  let index = starts.length - 1;
  if (y < scrollRange - 1) {
    while (index > 0 && starts[index] > y) index--;
  }
  if (index === activeIndex && !force) return;
  activeIndex = index;
  sectionLinks.forEach((link, i) => {
    if (!link) return;
    link.classList.toggle('active', i === index);
    if (i === index) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  });
  const label = labels[index];
  indicator.style.opacity = label ? '1' : '0';
  if (label) {
    indicator.style.width = label.width + 'px';
    indicator.style.transform = 'translate(' + label.x + 'px,' + label.y + 'px)';
  }
}

function measureNavigation() {
  const offset = navbar.getBoundingClientRect().bottom + 12;
  starts = sections.map(section => section.offsetTop + section.offsetParent.offsetTop - offset);
  scrollRange = Math.max(1, document.documentElement.scrollHeight - innerHeight);
  const menu = navLinks.getBoundingClientRect();
  const range = document.createRange();
  labels = sectionLinks.map(link => {
    if (!link || !menu.width) return null;
    range.selectNodeContents(link);
    const box = range.getBoundingClientRect();
    return { x: box.left - menu.left - navLinks.clientLeft,
      y: box.bottom - menu.top - navLinks.clientTop + 5 + navLinks.scrollTop, width: box.width };
  });
  cancelAnimationFrame(scrollFrame);
  updateNavigation(true);
}

function scheduleNavigation() {
  if (!scrollFrame) scrollFrame = requestAnimationFrame(() => updateNavigation());
}
const navResize = new ResizeObserver(measureNavigation);
for (const element of [document.body, navbar, navLinks, ...sections]) navResize.observe(element);
window.addEventListener('scroll', scheduleNavigation, { passive: true });
window.addEventListener('resize', measureNavigation);
window.addEventListener('pageshow', measureNavigation);
window.addEventListener('hashchange', scheduleNavigation);
document.fonts.ready.then(measureNavigation);
measureNavigation();

// Track the fixed grid cell so the glass transform never shifts its own hit area.
const precisePointer = matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');

// Button transforms are limited to 4 CSS pixels, independent of button size.
function enableMagnet(button) {
  let frame = 0;
  function reset() {
    cancelAnimationFrame(frame);
    button.style.removeProperty('--pull-x');
    button.style.removeProperty('--pull-y');
  }
  button.addEventListener('pointermove', event => {
    if (!precisePointer.matches || event.pointerType === 'touch' || button.disabled) return;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const rect = button.getBoundingClientRect();
      const x = (event.clientX - rect.left) / rect.width * 2 - 1;
      const y = (event.clientY - rect.top) / rect.height * 2 - 1;
      const factor = 4 / Math.max(1, Math.hypot(x, y));
      button.style.setProperty('--pull-x', x * factor + 'px');
      button.style.setProperty('--pull-y', y * factor + 'px');
    });
  });
  button.addEventListener('pointerleave', reset);
  button.addEventListener('pointercancel', reset);
  button.addEventListener('click', reset);
}
document.querySelectorAll('.magnetic').forEach(enableMagnet);

function trackGlassLight(surface) {
  let frame = 0;
  surface.addEventListener('pointermove', event => {
    if (!precisePointer.matches || event.pointerType === 'touch') return;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const rect = surface.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      const style = surface.style;
      style.setProperty('--mouse-x', x + 'px');
      style.setProperty('--mouse-y', y + 'px');
      if (surface.matches('.job-panel')) {
        const block = event.target.closest('.contributions li');
        if (!block) return;
        const bounds = block.getBoundingClientRect();
        const localX = event.clientX - bounds.left;
        block.style.setProperty('--mouse-x', localX + 'px');
        block.style.setProperty('--mouse-y', event.clientY - bounds.top + 'px');
        block.style.setProperty('--shine', (1 - localX / bounds.width) * 100 + '%');
      } else if (surface.matches('li')) {
        style.setProperty('--tilt-x', (0.5 - y / rect.height) * 12 + 'deg');
        style.setProperty('--tilt-y', (x / rect.width - 0.5) * 12 + 'deg');
        style.setProperty('--shine', (1 - x / rect.width) * 100 + '%');
      }
    });
  });
  surface.addEventListener('pointerleave', () => cancelAnimationFrame(frame));
}

document.querySelectorAll('.liquid-light, .expertise > li, .skills-grid > li, .projects-grid > li, .job-panel').forEach(trackGlassLight);

function revealSection(layout, selector, stagger, offset) {
  if (!layout || !('IntersectionObserver' in window) || !Element.prototype.animate) return;
  const revealObserver = new IntersectionObserver(([entry], observer) => {
    if (!entry.isIntersecting) return;
    observer.disconnect();
    if (reducedMotionQuery.matches) return;

    if (layout.matches('.experience-layout')) layout.classList.add('timeline-lit');
    const items = layout.querySelectorAll(selector);
    items.forEach((item, index) => {
      const rise = item.matches('.about-lead, li, .job-panel');
      item.animate([
        { opacity: 0, translate: offset ?? (rise ? '0 12px' : 'none') },
        { opacity: 1, translate: 'none' }
      ], {
        duration: 410,
        delay: Math.min(index * stagger, 150),
        easing: 'cubic-bezier(.2,.75,.25,1)',
        fill: 'backwards'
      });
    });
  }, { rootMargin: '0px 0px 180px' });
  revealObserver.observe(layout);
}

revealSection(document.querySelector('.about-layout'), '.about-intro > *, .expertise li', 40);
revealSection(document.querySelector('.skills-layout'), '.liquid-light, .skills-grid > li', 35);

revealSection(
  document.querySelector('.experience-layout'),
  '.liquid-light, .job-node, .job-line, .job-panel, .job-header, .contributions li, .job-stack',
  25
);

// Keep labels readable if a local logo is unavailable.
document.querySelectorAll('.skill-badges img').forEach(logo => {
  const fallback = () => {
    logo.hidden = true;
    logo.parentElement.classList.add('missing-logo');
  };
  if (logo.complete && !logo.naturalWidth) fallback();
  else logo.addEventListener('error', fallback, { once: true });
});

const decorationObserver = new IntersectionObserver(entries => {
  for (const entry of entries) entry.target.classList.toggle('offscreen', !entry.isIntersecting);
});
document.querySelectorAll('#experience, #certifications').forEach(section => decorationObserver.observe(section));

// Project demos use CSS timelines. Only visible previews need to advance.
revealSection(document.querySelector('.projects-layout'), '.liquid-light, .projects-grid > li', 40);

const projectGrid = document.querySelector('.projects-grid');
const projectDialog = document.querySelector('.project-dialog');
const closeProject = projectDialog.querySelector('.close-project');
const demoObserver = new IntersectionObserver(entries => {
  for (const entry of entries) {
    entry.target.classList.toggle('in-view', entry.isIntersecting);
  }
});
projectGrid.querySelectorAll('.project-demo').forEach(demo => demoObserver.observe(demo));

function updateDemoPlayback() {
  projectGrid.classList.toggle('paused', document.hidden || projectDialog.open);
  projectDialog.classList.toggle('paused', document.hidden);
}
document.addEventListener('visibilitychange', updateDemoPlayback);
updateDemoPlayback();

let projectOpener;
projectGrid.addEventListener('click', event => {
  const button = event.target.closest('.view-project');
  if (!button || projectDialog.open) return;

  projectOpener = button;
  const card = button.closest('.project-card');
  const demo = card.querySelector('.project-demo').cloneNode(true);
  demo.classList.remove('in-view');
  projectDialog.querySelector('#project-title').textContent = card.querySelector('h3').textContent;
  projectDialog.querySelector('figure').prepend(demo);
  projectDialog.querySelector('.project-details').replaceChildren(card.querySelector('template').content.cloneNode(true));
  projectDialog.querySelector('.dialog-stack').replaceChildren(card.querySelector('.project-tags').cloneNode(true));

  projectDialog.showModal();
  projectDialog.scrollTop = 0;
  demoObserver.observe(demo);
  updateDemoPlayback();
});

async function dismissProject() {
  if (!projectDialog.open || projectDialog.classList.contains('closing')) return;
  projectDialog.classList.add('closing');
  if (!reducedMotionQuery.matches) {
    const exit = projectDialog.getAnimations().find(animation => animation.animationName === 'project-out');
    if (exit) await exit.finished.catch(() => {});
  }
  const demo = projectDialog.querySelector('.project-demo');
  demoObserver.unobserve(demo);
  demo.remove();
  projectDialog.close();
  projectDialog.classList.remove('closing');
  updateDemoPlayback();
  projectOpener.focus({ preventScroll: true });
}

closeProject.addEventListener('click', dismissProject);
projectDialog.addEventListener('cancel', event => {
  event.preventDefault();
  dismissProject();
});
projectDialog.addEventListener('click', event => {
  if (event.target === projectDialog) dismissProject();
});
// The close button is the only interactive element. Keep it focused and
// let Page Up/Down and the arrow keys scroll long details on small screens.
projectDialog.addEventListener('keydown', event => {
  if (event.key === 'Tab') {
    event.preventDefault();
    closeProject.focus();
  }
});

// Certifications use the stationary list cells for pointer tracking.
const certLayout = document.querySelector('.cert-layout');
const certDialog = document.querySelector('.cert-dialog');
const certClose = certDialog.querySelector('.cert-close');
certLayout.querySelectorAll('.certifications-grid > li').forEach(trackGlassLight);
revealSection(certLayout, '.liquid-light, .certifications-grid > li', 40, '0 25px');

let credentialTrigger;
certLayout.addEventListener('click', event => {
  const trigger = event.target.closest('.cert-card button');
  if (!trigger || certDialog.open) return;

  credentialTrigger = trigger;
  const card = trigger.closest('.cert-card');
  const content = card.querySelector('template').content.cloneNode(true);
  content.querySelector('h3').id = 'credential-title';
  certDialog.querySelector('.cert-details').replaceChildren(
    card.querySelector('.cert-emblem').cloneNode(true), content
  );
  certDialog.showModal();
  certDialog.scrollTop = 0;
});

async function closeCredential() {
  if (!certDialog.open || certDialog.classList.contains('closing')) return;
  certDialog.classList.add('closing');
  if (!reducedMotionQuery.matches) {
    await Promise.allSettled(certDialog.getAnimations().map(animation => animation.finished));
  }
  certDialog.close();
  certDialog.classList.remove('closing');
  credentialTrigger.focus({ preventScroll: true });
}

certClose.addEventListener('click', closeCredential);
certDialog.addEventListener('cancel', event => {
  event.preventDefault();
  closeCredential();
});
certDialog.addEventListener('click', event => {
  if (event.target === certDialog) closeCredential();
});
certDialog.addEventListener('keydown', event => {
  // The current credentials have no external links. Close is the only tab stop.
  if (event.key === 'Tab') {
    event.preventDefault();
    certClose.focus();
  }
});

// Contact
const contactForm = document.querySelector('.contact-form');
const contactFields = [...contactForm.querySelectorAll('input, textarea')];
const sendButton = contactForm.querySelector('.send-message');
const sendLabel = sendButton.querySelector('span');
const contactStatus = contactForm.querySelector('.form-status');
contactForm.noValidate = true;

function validateContactField(field) {
  let error = '';
  if (!field.value.trim()) error = 'Enter your ' + field.name + '.';
  else if (!field.validity.valid) error = 'Enter a valid email address.';
  field.setAttribute('aria-invalid', String(Boolean(error)));
  document.getElementById(field.getAttribute('aria-describedby')).textContent = error;
  return !error;
}

contactForm.addEventListener('input', event => {
  if (event.target.getAttribute('aria-invalid') === 'true') validateContactField(event.target);
  if (!sendButton.disabled) contactStatus.textContent = '';
});

function restoreSendButton() {
  contactForm.classList.remove('sent');
  sendButton.disabled = false;
  sendLabel.textContent = 'Send Message';
}

contactForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (sendButton.disabled) return;
  contactStatus.textContent = '';
  contactFields.forEach(field => { field.value = field.value.trim(); });
  const invalid = contactFields.filter(field => !validateContactField(field));
  if (invalid.length) {
    invalid[0].focus();
    return;
  }

  const data = Object.fromEntries(new FormData(contactForm));
  data._subject = 'Portfolio: ' + data.subject;
  sendButton.disabled = true;
  sendLabel.textContent = 'Sending...';
  contactFields.forEach(field => { field.readOnly = true; });
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(contactForm.action, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(data),
      signal: controller.signal
    });
    const result = await response.json();
    if (!response.ok || (result.success !== true && result.success !== 'true')) {
      throw new Error('Submission not confirmed');
    }
    contactForm.reset();
    contactForm.classList.add('sent');
    sendLabel.textContent = 'Message Sent!';
    contactStatus.textContent = 'Thank you! Your message has been sent successfully.';
    setTimeout(() => {
      restoreSendButton();
      contactStatus.textContent = '';
    }, 4500);
  } catch {
    restoreSendButton();
    contactStatus.textContent = 'Sending could not be confirmed. Please try again or use Email me.';
  } finally {
    clearTimeout(timeout);
    contactFields.forEach(field => { field.readOnly = false; });
  }
});

document.querySelectorAll('.contact-links a, .contact-form').forEach(trackGlassLight);
const contactSection = document.querySelector('#contact');
const contactFooter = document.querySelector('.contact-footer');
contactFooter.querySelector('a').addEventListener('click', event => {
  if (!reducedMotionQuery.matches) return;
  event.preventDefault();
  document.querySelector('#home').scrollIntoView({ behavior: 'instant' });
});

if ('IntersectionObserver' in window && Element.prototype.animate) {
  const entrance = new IntersectionObserver(([entry], observer) => {
    if (!entry.isIntersecting) return;
    observer.disconnect();
    if (reducedMotionQuery.matches) return;
    const sequence = contactSection.querySelectorAll('.contact-intro, .mail-art, .contact-links a, .contact-form');
    [...sequence, contactFooter].forEach((item, index) => {
      const start = item === contactForm ? 'translateX(20px)' :
        item.matches('.mail-art') ? 'scale(.94)' : 'translateY(20px)';
      item.animate([{ opacity: 0, transform: start }, { opacity: 1, transform: 'none' }], {
        duration: 440, delay: item === contactForm ? 45 : index * 30, easing: 'cubic-bezier(.2,.75,.25,1)', fill: 'backwards'
      });
    });
  }, { rootMargin: '0px 0px 180px' });
  entrance.observe(contactSection);
}

// The mail sculpture is independent of the home canvas and renders only in view.
function initMailArtwork(container) {
  const canvas = container.querySelector('canvas');
  const context = canvas.getContext('webgl2', { alpha: true, antialias: true });
  if (!context) return;
  const renderer = new THREE.WebGLRenderer({ canvas, context, alpha: true, antialias: true });
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-2.4, 2.4, 1.4, -1.4, .1, 20);
  camera.position.z = 8;
  const envelope = new THREE.Group();
  scene.add(envelope);

  // Reflected studio strips, chromatic bevels and refracted light on each fold.
  const glass = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { light: { value: 0 } },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 local;
      void main() {
        local = position;
        local.z += modelMatrix[3].z;
        vNormal = normalMatrix * normal;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: `
      varying vec3 vNormal;
      varying vec3 local;
      uniform float light;
      float band(float d, float width) {
        return exp(-d*d / (width*width));
      }
      void main() {
        vec3 n = normalize(vNormal);
        vec3 r = reflect(vec3(0., 0., -1.), n);
        vec2 p = local.xy;
        float bevel = smoothstep(.12,.68,length(normalize(cross(dFdx(local), dFdy(local))).xy));
        float edge = 1. - abs(n.z);
        float stripe = r.y + .52*r.x + .26*r.z + .25*p.x;
        float key = band(stripe-.46,.14);
        float gleam = band(abs(stripe)-.82,.095);
        float bounce = band(p.y+.65,.15);
        float softbox = band(p.x-p.y*.8+r.x,.55);
        float caustic = band(p.y+.17-abs(p.x)*.87,.12);
        vec3 prism = vec3(band(stripe-.16,.18), band(stripe+.12,.14), band(stripe+.25,.2));
        vec3 transmitted = refract(vec3(0.,0.,-1.), n, 1./1.49);
        float rimLight = band(p.x - p.y*.72 + transmitted.x*.8 + .63, .09);
        vec3 face = vec3(.29,.18,.5) + rimLight*vec3(.12,.17,.29) + softbox*vec3(.27,.32,.33)
          + bounce*vec3(.41,.18,.68) + caustic*vec3(.22,.13,.37);
        vec3 rim = vec3(.43,.24,.8) + .74*prism + .78*key + .5*gleam
          + edge*vec3(.38,.36,.56) + bounce*.09;
        float polish = max(bevel, smoothstep(.15,.6,edge));
        vec3 tint = mix(face,rim,polish);
        float opacity = .32 + .18*softbox + .13*bounce + .12*caustic + .55*polish;
        // The thicker front flap softens the pocket seam behind it.
        opacity += smoothstep(.14,.19,local.z) * .31;
        gl_FragColor = vec4(tint*(1.+.14*light), min(.97,opacity));
      }
    `
  });

  function fold(shape, z, depth, radius) {
    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth, bevelSize: radius, bevelThickness: radius, bevelSegments: 10, curveSegments: 12
    });
    const mesh = new THREE.Mesh(geometry, glass);
    mesh.position.z = z;
    mesh.renderOrder = envelope.children.length + 1;
    envelope.add(mesh);
  }

  const body = new THREE.Shape();
  body.moveTo(-.88,.66).lineTo(.88,.66).quadraticCurveTo(1,.66,1,.54)
    .lineTo(1,-.54).quadraticCurveTo(1,-.66,.88,-.66)
    .lineTo(-.88,-.66).quadraticCurveTo(-1,-.66,-1,-.54)
    .lineTo(-1,.54).quadraticCurveTo(-1,.66,-.88,.66);
  fold(body, -.14, .19, .07);

  const pocket = new THREE.Shape();
  pocket.moveTo(-.88,-.63).lineTo(.88,-.63).quadraticCurveTo(1,-.63,.9,-.53)
    .lineTo(.08,-.02).quadraticCurveTo(0,.035,-.08,-.02)
    .lineTo(-.9,-.53).quadraticCurveTo(-1,-.63,-.88,-.63);
  fold(pocket, .08, .035, .035);

  const flap = new THREE.Shape();
  flap.moveTo(-.86,.64).lineTo(.86,.64).quadraticCurveTo(.98,.64,.88,.54)
    .lineTo(.105,-.13).quadraticCurveTo(0,-.22,-.105,-.13)
    .lineTo(-.88,.54).quadraticCurveTo(-.98,.64,-.86,.64);
  fold(flap, .145, .05, .063);

  // A tilted circular orbit projects as an ellipse, passing behind the glass.
  const orbit = new THREE.Group();
  scene.add(orbit);
  orbit.position.y = -.13;
  const radius = 1.9;
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(radius, .006, 6, 192),
    new THREE.MeshBasicMaterial({ color: 0xcf89ff, transparent: true, opacity: .72 })
  );
  orbit.add(ring);
  const dotGeometry = new THREE.SphereGeometry(.035, 12, 10);
  const core = new THREE.MeshBasicMaterial({ color: 0xfffaff });
  const glow = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      varying vec2 point;
      void main() {
        point = uv - .5;
        vec4 center = modelViewMatrix * vec4(0.,0.,0.,1.);
        center.xy += position.xy * length(modelViewMatrix[0].xyz);
        gl_Position = projectionMatrix * center;
      }
    `,
    fragmentShader: `
      varying vec2 point;
      void main() {
        float d = dot(point,point);
        gl_FragColor = vec4(.76,.38,1.,.78*exp(-42.*d)+.2*exp(-16.*d));
      }
    `
  });
  const haloGeometry = new THREE.PlaneGeometry(.5,.5);
  const sparks = new THREE.Group();
  orbit.add(sparks);
  for (const sign of [-1, 1]) {
    const coreMesh = new THREE.Mesh(dotGeometry, core);
    const halo = new THREE.Mesh(haloGeometry, glow);
    coreMesh.position.x = halo.position.x = sign * radius;
    sparks.add(coreMesh, halo);
    for (let i = 1; i <= 9; i++) {
      const trail = new THREE.Mesh(haloGeometry, glow);
      trail.position.set(sign * radius * Math.cos(.018*i), -sign * radius * Math.sin(.018*i), 0);
      trail.scale.setScalar(.26 * (1-i/10));
      sparks.add(trail);
    }
  }

  const pointer = new THREE.Vector2();
  const tilt = new THREE.Vector2();
  let hovering = false;
  let visible = false;
  let frame = 0;
  let elapsed = 0;
  let previous = 0;
  function render(now) {
    const dt = previous ? Math.min(.05, (now - previous) / 1000) : 0;
    previous = now;
    const still = reducedMotionQuery.matches;
    if (!still) elapsed += dt;
    const t = still ? 0 : elapsed;
    const blend = 1 - Math.exp(-6 * dt);
    if (still) tilt.set(0,0);
    else tilt.lerp(pointer, blend);
    glass.uniforms.light.value = still ? 0 : THREE.MathUtils.lerp(glass.uniforms.light.value, hovering ? 1 : 0, blend);
    envelope.position.y = .16 + .098 * Math.sin(2*Math.PI*t/5.6);
    envelope.rotation.set(-.18 + .06*Math.sin(.85*t) + tilt.y*.18,
      .22 + .08*Math.sin(.78*t) + tilt.x*.22, .225);
    orbit.rotation.set(1.29, 0, .29 + .05*Math.sin(t*.34), 'ZXY');
    sparks.rotation.z = .48 + .37*t;
    renderer.render(scene, camera);
    container.classList.add('rendering');
    if (!still && visible && !document.hidden) frame = requestAnimationFrame(render);
  }
  function refresh() {
    cancelAnimationFrame(frame);
    previous = 0;
    if (visible && !document.hidden && !context.isContextLost()) frame = requestAnimationFrame(render);
  }
  const resize = new ResizeObserver(() => {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio, width < 410 ? 1.5 : 2));
    renderer.setSize(width, height, false);
    const half = Math.max(2.4, 1.4*width/height);
    camera.left = -half;
    camera.right = half;
    camera.top = half*height/width;
    camera.bottom = -camera.top;
    camera.updateProjectionMatrix();
    refresh();
  });
  const visibility = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    container.classList.toggle('in-view', visible);
    refresh();
  });
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  container.addEventListener('pointermove', event => {
    if (!precisePointer.matches || event.pointerType === 'touch') return;
    const rect = container.getBoundingClientRect();
    pointer.set(2*(event.clientX-rect.left)/rect.width-1, 2*(event.clientY-rect.top)/rect.height-1);
    hovering = true;
  }, options);
  container.addEventListener('pointerleave', () => {
    hovering = false;
    pointer.set(0,0);
  }, options);
  document.addEventListener('visibilitychange', refresh, options);
  reducedMotionQuery.addEventListener('change', refresh, options);
  canvas.addEventListener('webglcontextlost', () => {
    cancelAnimationFrame(frame);
    container.classList.remove('rendering');
  }, options);
  canvas.addEventListener('webglcontextrestored', refresh, options);
  resize.observe(canvas);
  visibility.observe(container);
  window.addEventListener('pagehide', event => {
    if (event.persisted) return;
    cancelAnimationFrame(frame);
    listeners.abort();
    resize.disconnect();
    visibility.disconnect();
    const resources = new Set();
    scene.traverse(node => {
      if (node.isMesh) resources.add(node.geometry).add(node.material);
    });
    resources.forEach(resource => resource.dispose());
    renderer.dispose();
  }, options);
}

// Preserve the two original text nodes, including their kerning and selection.
function initNameLight(heading) {
  const lines = [...heading.children];
  const range = document.createRange();
  const glyphs = [];
  let frame = 0;
  let fadeTimer = 0;
  let bounds;
  let x, y, targetX, targetY;

  function illuminate() {
    x += (targetX - x) * .28;
    y += (targetY - y) * .28;
    for (const { element, left, top, width, height } of glyphs) {
      const dx = x - left - width / 2;
      const dy = y - top - height / 2;
      const distance = Math.hypot(dx, dy);
      const intensity = Math.max(0, 1 - distance / (height * 1.45));
      const pull = 1.8 * intensity / Math.max(distance, 14);
      element.style.setProperty('--light-x', (x - left) + 'px');
      element.style.setProperty('--light-y', (y - top) + 'px');
      element.style.setProperty('--shine-alpha', intensity * .48);
      element.style.setProperty('--pull-x', dx * pull + 'px');
      element.style.setProperty('--pull-y', dy * pull + 'px');
    }
    frame = Math.hypot(targetX - x, targetY - y) > .3 ? requestAnimationFrame(illuminate) : 0;
  }

  function clearLetters() {
    clearTimeout(fadeTimer);
    for (const line of lines) line.classList.remove('lit-line');
    for (const glyph of glyphs) glyph.element.remove();
    glyphs.length = 0;
  }

  function reset() {
    cancelAnimationFrame(frame);
    frame = 0;
    heading.classList.remove('name-active');
    clearLetters();
  }

  function enter(event) {
    if (!precisePointer.matches || event.pointerType === 'touch' || event.buttons) return;
    reset();
    bounds = heading.getBoundingClientRect();
    for (const line of lines) {
      const text = line.firstChild;
      const box = line.getBoundingClientRect();
      for (let index = 0; index < text.length; index++) {
        range.setStart(text, index);
        range.setEnd(text, index + 1);
        const rect = range.getBoundingClientRect();
        const element = document.createElement('span');
        element.setAttribute('aria-hidden', 'true');
        element.className = 'name-glyph';
        element.dataset.letter = text.data[index];
        element.style.setProperty('--left', (rect.left - box.left) + 'px');
        element.style.setProperty('--line-width', box.width + 'px');
        glyphs.push({ element, line, left: rect.left - bounds.left, top: box.top - bounds.top,
          width: rect.width, height: box.height });
      }
    }
    for (const { line, element } of glyphs) line.append(element);
    for (const line of lines) line.classList.add('lit-line');
    x = targetX = event.clientX - bounds.left;
    y = targetY = event.clientY - bounds.top;
    illuminate();
    heading.classList.add('name-active');
  }

  heading.addEventListener('pointerenter', enter);
  heading.addEventListener('pointermove', event => {
    if (!heading.classList.contains('name-active')) return;
    targetX = event.clientX - bounds.left;
    targetY = event.clientY - bounds.top;
    if (!frame) frame = requestAnimationFrame(illuminate);
  });
  heading.addEventListener('pointerleave', () => {
    if (!glyphs.length) return;
    cancelAnimationFrame(frame);
    frame = 0;
    heading.classList.remove('name-active');
    fadeTimer = setTimeout(clearLetters, 430);
  });
  heading.addEventListener('pointerdown', reset);
  heading.addEventListener('pointercancel', reset);
  precisePointer.addEventListener('change', reset);
  new ResizeObserver(reset).observe(heading);
}

if (CSS.supports('background-clip', 'text') && !matchMedia('(forced-colors: active)').matches) {
  initNameLight(document.querySelector('#hero-name'));
}
