// Three.js Viewer - Scene Creation
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

export function createScene() {
  // Scene
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b0f17);
  scene.fog = new THREE.FogExp2(0x0b0f17, 0.045);

  // Subtle floating micro-particles for spatial depth
  const particleCount = 140;
  const particlePositions = new Float32Array(particleCount * 3);
  for (let i = 0; i < particleCount; i++) {
    particlePositions[i * 3] = (Math.random() - 0.5) * 3.5;
    particlePositions[i * 3 + 1] = Math.random() * 2.2 - 0.2;
    particlePositions[i * 3 + 2] = (Math.random() - 0.5) * 3.5;
  }
  const particleGeo = new THREE.BufferGeometry();
  particleGeo.setAttribute('position', new THREE.BufferAttribute(particlePositions, 3));
  const particleMat = new THREE.PointsMaterial({
    color: 0x7dd3fc,
    size: 0.008,
    transparent: true,
    opacity: 0.16,
    depthWrite: false
  });
  const particles = new THREE.Points(particleGeo, particleMat);
  particles.userData.isAtmosphere = true;
  scene.add(particles);

  // Renderer
  const canvas = document.getElementById('threeCanvas');

  if (!canvas) {
    throw new Error('Canvas element #threeCanvas not found');
  }

  // The canvas is laid out by CSS, at 100% of #viewerContainer. Measure the
  // container, never the canvas: renderer.setSize() must not be allowed to
  // write the element's style, or the viewer ends up observing a size it set
  // itself and can never recover from a first layout that measured zero.
  const container = canvas.parentElement || canvas;

  function viewportSize() {
    return { width: container.clientWidth, height: container.clientHeight };
  }

  const initialSize = viewportSize();

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance'
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  // updateStyle = false: only the drawing buffer, the stylesheet owns the box.
  renderer.setSize(Math.max(initialSize.width, 1), Math.max(initialSize.height, 1), false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.localClippingEnabled = true;

  // Studio IBL environment for realistic tissue, bone, and organ speculars
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const envTexture = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTexture;
  scene.environmentIntensity = 0.65;
  pmremGenerator.dispose();

  // Camera
  // The Z-Anatomy models are built to real scale: a body is roughly 1.7 units
  // (metres) tall, so near/far and the camera distance are in the same order.
  const camera = new THREE.PerspectiveCamera(
    50, // FOV
    Math.max(initialSize.width, 1) / Math.max(initialSize.height, 1), // aspect
    0.01, // near
    100 // far
  );
  camera.position.set(0, 0, 3);

  // Controls
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.05;
  controls.enablePan = true;
  controls.enableZoom = true;
  controls.enableRotate = true;
  controls.autoRotate = false;
  controls.minDistance = 0.02;
  controls.maxDistance = 20;
  controls.maxPolarAngle = Math.PI * 0.95; // Prevent camera flip
  controls.minPolarAngle = Math.PI * 0.05;
  controls.target.set(0, 0, 0);

  // Touch controls for mobile
  controls.touches = {
    ONE: THREE.TOUCH.ROTATE,
    TWO: THREE.TOUCH.DOLLY_PAN
  };

  // Lights
  const lights = createLights(scene);

  // Post-processing pipeline (subtle bloom for highlighted pathways + accurate tone mapping)
  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(Math.max(initialSize.width, 1), Math.max(initialSize.height, 1)),
    0.16, // subtle strength
    0.45, // radius
    0.85  // high threshold so only bright highlights/emissive pathways bloom
  );
  composer.addPass(bloomPass);

  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  let usePostProcessing = true;
  let continuousRender = false;

  // Handle resize
  function onResize() {
    const { width, height } = viewportSize();
    if (!width || !height) return;

    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    // Re-read the ratio here: moving the window between displays changes it,
    // and on mobile it changes with zoom.
    const dpr = Math.min(window.devicePixelRatio, currentQuality === 'low' ? 1 : 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    composer.setPixelRatio(dpr);
    composer.setSize(width, height);
    invalidate();
  }

  // Keyboard orbit, so the viewer is operable without a pointer.
  canvas.addEventListener('keydown', event => {
    const step = event.shiftKey ? 0.25 : 0.08;
    // Move the camera directly rather than through OrbitControls' internal
    // deltas: those are consumed during a pointer gesture and update() would
    // undo the change.
    const handled = {
      ArrowLeft: () => rotate(-step, 0),
      ArrowRight: () => rotate(step, 0),
      ArrowUp: () => rotate(0, -step),
      ArrowDown: () => rotate(0, step),
      '+': () => dolly(0.9),
      '=': () => dolly(0.9),
      '-': () => dolly(1.1)
    }[event.key];

    if (!handled) return;
    event.preventDefault();
    handled();
    controls.update();
    invalidate();
  });

  function rotate(dTheta, dPhi) {
    const offset = camera.position.clone().sub(controls.target);
    const spherical = new THREE.Spherical().setFromVector3(offset);
    spherical.theta -= dTheta;
    spherical.phi = THREE.MathUtils.clamp(spherical.phi - dPhi, 0.05, Math.PI - 0.05);
    camera.position.copy(controls.target).add(new THREE.Vector3().setFromSpherical(spherical));
  }

  function dolly(factor) {
    const offset = camera.position.clone().sub(controls.target).multiplyScalar(factor);
    const distance = THREE.MathUtils.clamp(offset.length(), controls.minDistance, controls.maxDistance);
    camera.position.copy(controls.target).add(offset.setLength(distance));
  }

  // Watches the container, so opening or closing a panel resizes the view even
  // though the window did not change, and so a viewer built before its first
  // real layout — a page loaded in a background tab, a box still collapsed —
  // fills in as soon as the box has a size.
  const resizeObserver = new ResizeObserver(onResize);
  resizeObserver.observe(container);
  window.addEventListener('resize', onResize);

  // Animation loop. Frames are drawn on demand: continuously redrawing up to
  // 10.4M triangles while the user reads the page costs battery and fans for
  // an image that does not change.
  let animationId = null;
  let needsRender = true;
  let settleFrames = 0;

  // Damping keeps moving the camera for a while after input stops.
  const SETTLE_FRAMES = 30;

  function invalidate(frames = 1) {
    needsRender = true;
    settleFrames = Math.max(settleFrames, frames);
  }

  controls.addEventListener('change', () => invalidate(SETTLE_FRAMES));

  // Per-frame subscribers, used by overlays that must track a 3D point on
  // screen (the selection callout).
  const frameCallbacks = new Set();

  function onFrame(callback) {
    frameCallbacks.add(callback);
    return () => frameCallbacks.delete(callback);
  }

  let currentQuality = 'high';
  const clock = new THREE.Clock();

  function setQualityPreset(preset) {
    currentQuality = preset;
    if (preset === 'low') {
      usePostProcessing = false;
      renderer.shadowMap.enabled = false;
      scene.environmentIntensity = 0.4;
    } else if (preset === 'medium') {
      usePostProcessing = true;
      bloomPass.enabled = false;
      renderer.shadowMap.enabled = true;
      scene.environmentIntensity = 0.55;
    } else {
      usePostProcessing = true;
      bloomPass.enabled = true;
      renderer.shadowMap.enabled = true;
      scene.environmentIntensity = 0.65;
    }
    onResize();
    invalidate(2);
  }

  function setContinuousRender(enabled) {
    continuousRender = !!enabled;
    if (continuousRender) {
      clock.getDelta();
      invalidate(2);
    }
  }

  function animate() {
    animationId = requestAnimationFrame(animate);

    const delta = Math.min(clock.getDelta(), 0.1);
    const elapsed = clock.elapsedTime;

    // `controls.update()` returns true while damping or autoRotate is active.
    const moving = controls.update();
    if (moving || continuousRender) settleFrames = Math.max(settleFrames, 2);

    if (!needsRender && settleFrames <= 0) return;
    if (settleFrames > 0) settleFrames--;
    needsRender = false;

    frameCallbacks.forEach(cb => cb(delta, elapsed));

    if (usePostProcessing) {
      composer.render();
    } else {
      renderer.render(scene, camera);
    }
  }

  function startRenderLoop() {
    if (!animationId) {
      invalidate();
      animate();
    }
  }

  function stopRenderLoop() {
    if (animationId) {
      cancelAnimationFrame(animationId);
      animationId = null;
    }
  }

  // Anything that changes the scene without touching the camera (loading a
  // model, hiding a structure, highlighting) calls this to ask for a frame.
  function render() {
    invalidate();
  }

  function captureScreenshot() {
    if (usePostProcessing) {
      composer.render();
    } else {
      renderer.render(scene, camera);
    }
    return canvas.toDataURL('image/png');
  }

  // Cleanup
  function dispose() {
    stopRenderLoop();
    resizeObserver.disconnect();
    window.removeEventListener('resize', onResize);
    controls.dispose();
    composer.dispose();
    envTexture.dispose();
    particleGeo.dispose();
    particleMat.dispose();
    renderer.dispose();
    scene.clear();
  }

  return {
    scene,
    camera,
    renderer,
    composer,
    bloomPass,
    controls,
    lights,
    canvas,
    startRenderLoop,
    stopRenderLoop,
    render,
    onFrame,
    setQualityPreset,
    setContinuousRender,
    captureScreenshot,
    dispose,
    onResize
  };
}

function createLights(scene) {
  const lights = {};

  // Ambient light - soft overall illumination
  lights.ambient = new THREE.AmbientLight(0xffffff, 0.45);
  scene.add(lights.ambient);

  // Main directional light - key light with soft shadows
  lights.key = new THREE.DirectionalLight(0xfff8f0, 1.15);
  lights.key.position.set(2.5, 4.0, 3.0);
  lights.key.castShadow = true;
  lights.key.shadow.mapSize.set(2048, 2048);
  lights.key.shadow.camera.near = 0.5;
  lights.key.shadow.camera.far = 12;
  lights.key.shadow.camera.left = -1.2;
  lights.key.shadow.camera.right = 1.2;
  lights.key.shadow.camera.top = 1.5;
  lights.key.shadow.camera.bottom = -1.5;
  lights.key.shadow.bias = -0.0005;
  lights.key.shadow.normalBias = 0.02;
  scene.add(lights.key);

  // Fill light - softer, cool medical tone from opposite side
  lights.fill = new THREE.DirectionalLight(0x88b4ff, 0.45);
  lights.fill.position.set(-3.0, 2.0, -2.0);
  scene.add(lights.fill);

  // Rim light - defines anatomical silhouettes
  lights.rim = new THREE.DirectionalLight(0xeef6ff, 0.45);
  lights.rim.position.set(0, 1.5, -3.5);
  scene.add(lights.rim);

  // Hemisphere light for subtle sky/ground ambient variation
  lights.hemi = new THREE.HemisphereLight(0xaaccff, 0x221a14, 0.35);
  scene.add(lights.hemi);

  return lights;
}

export function updateLightsForSystem(lights, system) {
  // Adjust lighting based on visible system
  const configs = {
    muscular: { key: 1.0, fill: 0.4, ambient: 0.5 },
    skeletal: { key: 1.2, fill: 0.5, ambient: 0.6 },
    nervous: { key: 0.8, fill: 0.6, ambient: 0.5 },
    default: { key: 1.0, fill: 0.4, ambient: 0.6 }
  };

  const config = configs[system] || configs.default;
  if (lights.key) lights.key.intensity = config.key;
  if (lights.fill) lights.fill.intensity = config.fill;
  if (lights.ambient) lights.ambient.intensity = config.ambient;
}

export function setSceneBackground(scene, color) {
  scene.background = new THREE.Color(color);
}