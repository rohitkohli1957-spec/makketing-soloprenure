// The homepage enhances its existing Canvas globe with an actual 3D scene.
// Three.js loads independently so a failed CDN or WebGL context cannot break navigation.
const root = document.querySelector('.hero-visual');
const fallback = document.querySelector('#globe-canvas');
const motion = window.matchMedia('(prefers-reduced-motion: reduce)');

async function initialiseGlobe() {
  if (!root || !fallback) return;
  let renderer, observer, visibilityObserver, frame = 0, visible = true, failed = false;
  const listeners = [];
  const on = (target, name, fn, opts) => {
    target.addEventListener(name, fn, opts);
    listeners.push(() => target.removeEventListener(name, fn, opts));
  };
  const signal = active => {
    root.classList.toggle('globe3d-ready', active);
    // Inline visibility also protects against a stale cached stylesheet.
    fallback.style.visibility = active ? 'hidden' : 'visible';
    if (renderer?.domElement) renderer.domElement.style.visibility = active ? 'visible' : 'hidden';
    root.dataset.globeRenderer = active ? 'threejs' : 'canvas';
    root.dispatchEvent(new CustomEvent('globe-renderer-change', { detail: { active } }));
  };
  function restoreFallback() {
    if (failed) return;
    failed = true;
    cancelAnimationFrame(frame);
    observer?.disconnect();
    visibilityObserver?.disconnect();
    listeners.splice(0).forEach(off => off());
    renderer?.domElement.remove();
    renderer?.dispose();
    signal(false);
  }
  signal(false);
  try {
    const THREE = await import('https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.module.js');
    const mobile = window.matchMedia('(max-width: 760px)').matches;
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: !mobile, powerPreference: 'low-power' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile ? 1.35 : 1.75));
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.className = 'globe-webgl';
    renderer.domElement.id = 'globe-threejs-canvas';
    // Always overlay the fallback's exact bounds; never participate in layout flow.
    Object.assign(renderer.domElement.style, { position:'absolute', inset:'0', width:'100%', height:'100%', display:'block', zIndex:'1', pointerEvents:'none', visibility:'hidden' });
    renderer.domElement.setAttribute('aria-hidden', 'true');
    root.insertBefore(renderer.domElement, root.querySelector('.department-nodes'));

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 60);
    camera.position.set(0, -0.12, 8.5);
    const globe = new THREE.Group();
    globe.rotation.z = -0.16;
    scene.add(globe);
    const radius = 1.63;
    const polar = (lat, lon, r = radius) => new THREE.Vector3(
      r * Math.cos(lat) * Math.sin(lon),
      r * Math.sin(lat),
      r * Math.cos(lat) * Math.cos(lon)
    );

    scene.add(new THREE.AmbientLight(0x6688ff, 2.1));
    const key = new THREE.DirectionalLight(0x88e5ff, 3.2);
    key.position.set(3.5, 4, 4);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x9b56ff, 2.4);
    rim.position.set(-4, -1, 2);
    scene.add(rim);

    const body = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 48, 32),
      new THREE.MeshPhongMaterial({ color: 0x071a46, emissive: 0x06234e, emissiveIntensity: 1.0,
        shininess: 42, specular: 0x58d8ff, transparent: true, opacity: 0.91 })
    );
    globe.add(body);

    function line(points, color, opacity, parent = globe) {
      const geo = new THREE.BufferGeometry().setFromPoints(points);
      const material = new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending });
      const object = new THREE.Line(geo, material);
      parent.add(object);
      return object;
    }
    // Meridians and parallels follow the sphere's surface; there is no 2D projection trick.
    const segments = 64;
    for (let lat = -60; lat <= 60; lat += 20) {
      const points = Array.from({ length: segments + 1 }, (_, i) =>
        polar(lat * Math.PI / 180, i * Math.PI * 2 / segments, radius + 0.012));
      line(points, 0x4cd5ff, lat === 0 ? 0.68 : 0.31);
    }
    for (let lon = 0; lon < 360; lon += 20) {
      const points = Array.from({ length: segments + 1 }, (_, i) =>
        polar(-Math.PI / 2 + i * Math.PI / segments, lon * Math.PI / 180, radius + 0.015));
      line(points, 0x6c8fff, 0.36);
    }

    function glowTexture() {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 64;
      const ctx = canvas.getContext('2d');
      const grad = ctx.createRadialGradient(32, 32, 1, 32, 32, 31);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.18, 'rgba(255,255,255,.88)');
      grad.addColorStop(0.42, 'rgba(255,255,255,.30)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 64, 64);
      return new THREE.CanvasTexture(canvas);
    }
    const particleTexture = glowTexture();
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: particleTexture, color: 0x507dff, transparent: true, opacity: 0.25,
      depthWrite: false, blending: THREE.AdditiveBlending
    }));
    halo.scale.set(5.6, 5.6, 1);
    halo.position.z = -2.05;
    scene.add(halo);

    const shell = new THREE.Mesh(new THREE.SphereGeometry(radius + 0.045, 48, 32),
      new THREE.ShaderMaterial({
        uniforms: { tint: { value: new THREE.Color(0x55caff) } },
        vertexShader: 'varying vec3 n; varying vec3 e; void main(){ vec4 p=modelViewMatrix*vec4(position,1.0); n=normalize(normalMatrix*normal); e=normalize(-p.xyz); gl_Position=projectionMatrix*p; }',
        fragmentShader: 'uniform vec3 tint; varying vec3 n; varying vec3 e; void main(){ float rim=pow(1.0-abs(dot(normalize(n),normalize(e))),3.0); gl_FragColor=vec4(tint,rim*0.65); }',
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
      }));
    globe.add(shell);

    // Five data hubs correspond to the existing five department accents.
    const hubs = [[38, -36, 0x41d9ff], [13, 38, 0xd175ff], [-29, 77, 0x47ecb0],
      [-35, -83, 0xffcb5c], [23, -145, 0xff83ad]];
    const positions = hubs.map(([lat, lon]) => polar(lat * Math.PI / 180, lon * Math.PI / 180, radius + .035));
    const particles = [];
    hubs.forEach((hub, i) => {
      const material = new THREE.SpriteMaterial({ map: particleTexture, color: hub[2], transparent: true,
        opacity: .95, depthWrite: false, blending: THREE.AdditiveBlending });
      const marker = new THREE.Sprite(material);
      marker.position.copy(positions[i]);
      marker.scale.set(.35, .35, 1);
      globe.add(marker);
      const a = positions[i], b = positions[(i + 1) % positions.length];
      const lifted = a.clone().add(b).normalize().multiplyScalar(radius * 1.75);
      const curve = new THREE.QuadraticBezierCurve3(a, lifted, b);
      line(curve.getPoints(48), hub[2], 0.57);
      const moving = new THREE.Sprite(new THREE.SpriteMaterial({ map: particleTexture, color: hub[2],
        transparent: true, opacity: 1, depthWrite: false, blending: THREE.AdditiveBlending }));
      moving.scale.set(.19, .19, 1);
      globe.add(moving);
      particles.push({ curve, marker: moving, offset: i / hubs.length });
    });

    const rings = new THREE.Group();
    rings.rotation.set(1.27, 0.05, -0.10);
    scene.add(rings);
    const orbitPoints = Array.from({length: 97},(_,i)=>{
      const a = i / 96 * Math.PI * 2;
      return new THREE.Vector3(Math.cos(a)*2.30, Math.sin(a)*2.30, 0);
    });
    line(orbitPoints, 0x6ad7ff, .73, rings);
    const orbitPoints2 = orbitPoints.map(p=>p.clone().multiplyScalar(1.10));
    line(orbitPoints2, 0x9c76ff, .25, rings);
    const satellites = hubs.map((hub,i) => {
      const point = new THREE.Sprite(new THREE.SpriteMaterial({map:particleTexture, color:hub[2],
        transparent:true,opacity:.85,depthWrite:false,blending:THREE.AdditiveBlending}));
      point.scale.set(.25,.25,1);
      rings.add(point);
      return {point,offset:i*2*Math.PI/hubs.length};
    });

    const starPositions = [];
    // Deterministic lightweight star field.
    for (let i=0;i<(mobile?100:170);i++) {
      const f = n => ((Math.sin(n * 12.9898 + 78.233) * 43758.5453) % 1 + 1) % 1;
      starPositions.push((f(i*3+1)-.5)*14,(f(i*3+2)-.5)*9,-3-f(i*3+3)*5);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPositions,3));
    scene.add(new THREE.Points(starGeo,new THREE.PointsMaterial({color:0x8ec6ff,map:particleTexture,
      size:.085,transparent:true,opacity:.6,depthWrite:false,blending:THREE.AdditiveBlending})));

    const render = () => renderer.render(scene, camera);
    function resize() {
      const w = root.clientWidth, h = root.clientHeight;
      if (!w || !h || failed) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      // A narrow screen must fit the complete rotating sphere and its orbit.
      camera.position.z = 8.5 * Math.max(1, 0.94 / camera.aspect);
      camera.updateProjectionMatrix();
      render();
    }
    let elapsed=0, last=0;
    function animate(now) {
      frame=0;
      if (failed || !visible || document.hidden || motion.matches) return;
      if (last) elapsed += Math.min((now-last)/1000,.08);
      last=now;
      globe.rotation.y=elapsed*.19;
      particles.forEach(p=>p.marker.position.copy(p.curve.getPoint((elapsed*.185+p.offset)%1)));
      satellites.forEach(s=>{
        const a=elapsed*.15+s.offset;
        s.point.position.set(Math.cos(a)*2.3,Math.sin(a)*2.3,0);
      });
      render();
      frame=requestAnimationFrame(animate);
    }
    function sync() {
      cancelAnimationFrame(frame);
      frame=0;
      last=0;
      if (failed) return;
      if (visible && !document.hidden && !motion.matches) frame=requestAnimationFrame(animate);
      else render();
    }
    particles.forEach(p=>p.marker.position.copy(p.curve.getPoint(p.offset)));
    satellites.forEach(s=>s.point.position.set(Math.cos(s.offset)*2.3,Math.sin(s.offset)*2.3,0));
    on(renderer.domElement,'webglcontextlost',e=>{e.preventDefault();restoreFallback();});
    on(document,'visibilitychange',sync);
    on(motion,'change',sync);
    if ('ResizeObserver' in window) {
      observer=new ResizeObserver(resize); observer.observe(root);
    } else on(window,'resize',resize);
    if ('IntersectionObserver' in window) {
      visibilityObserver=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;sync();},{threshold:.01});
      visibilityObserver.observe(root);
    }
    resize();
    signal(true); // Only hide the Canvas after the first successful 3D frame.
    sync();
  } catch (error) {
    console.warn('3D globe unavailable; keeping Canvas fallback.', error);
    restoreFallback();
  }
}
initialiseGlobe();
