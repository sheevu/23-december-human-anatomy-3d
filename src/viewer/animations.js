// Physiological Animations, Exploded View, Cross-Section Clipping, & Auto-Orbit
import * as THREE from 'three';

const HEART_KEYWORDS = ['heart', 'ventricle', 'atrium', 'myocardium', 'pericardium', 'aorta', 'coronary'];
const LUNG_KEYWORDS = ['lung', 'pulmonary', 'bronch', 'diaphragm', 'pleura'];

export function createExplorationController(viewer) {
  const state = {
    playing: true,
    speed: 1.0,
    autoOrbit: false,
    explodeTarget: 0,
    explodeCurrent: 0,
    clipping: {
      enabled: false,
      axis: 'y', // 'x' | 'y' | 'z'
      position: 0.5 // 0..1 normalized across body bounds
    }
  };

  const clipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 10);
  const originalPositions = new WeakMap();
  const baseScales = new WeakMap();
  const meshCenters = new WeakMap();
  const bodyCenter = new THREE.Vector3(0, 0.85, 0);
  const bodySize = new THREE.Vector3(0.6, 1.7, 0.4);
  const scratchDir = new THREE.Vector3();
  const scratchBox = new THREE.Box3();
  const scratchNormal = new THREE.Vector3();
  let boundsDirty = true;

  // Cached mesh lists so per-frame animation does not traverse the full scene
  let explodableMeshes = [];
  let cardiacMeshes = [];
  let respiratoryMeshes = [];

  function isCardiac(name) {
    const lower = name.toLowerCase();
    return HEART_KEYWORDS.some(k => lower.includes(k));
  }

  function isRespiratory(name) {
    const lower = name.toLowerCase();
    return LUNG_KEYWORDS.some(k => lower.includes(k));
  }

  function refreshBodyBounds() {
    const box = new THREE.Box3();
    let hasMesh = false;
    explodableMeshes = [];
    cardiacMeshes = [];
    respiratoryMeshes = [];

    viewer.scene.traverse(obj => {
      if (!obj.isMesh || obj.userData?.isAtmosphere || obj.userData?.isBodyShell) return;
      if (!obj.visible) return;

      if (!originalPositions.has(obj)) {
        originalPositions.set(obj, obj.position.clone());
        baseScales.set(obj, obj.scale.clone());
        scratchBox.setFromObject(obj);
        meshCenters.set(obj, scratchBox.getCenter(new THREE.Vector3()));
      }
      box.expandByObject(obj);
      explodableMeshes.push(obj);
      hasMesh = true;

      const zaName = obj.userData?.za_name || obj.name || '';
      if (zaName) {
        if (isCardiac(zaName)) cardiacMeshes.push(obj);
        else if (isRespiratory(zaName)) respiratoryMeshes.push(obj);
      }
    });

    if (hasMesh && !box.isEmpty()) {
      box.getCenter(bodyCenter);
      box.getSize(bodySize);
    }
    boundsDirty = false;
    // Keep newly loaded systems in sync when exploded view is already active.
    if (state.explodeCurrent > 0.0005) {
      applyExplodeOffset(state.explodeCurrent);
    }
    syncContinuousRender();
  }

  function applyExplodeOffset(amount) {
    for (let i = 0; i < explodableMeshes.length; i++) {
      const obj = explodableMeshes[i];
      const orig = originalPositions.get(obj);
      const center = meshCenters.get(obj);
      if (!orig || !center) continue;

      scratchDir.subVectors(center, bodyCenter);
      if (scratchDir.lengthSq() < 0.0001) scratchDir.set(0, 0.1, 0);
      scratchDir.multiplyScalar(amount * 0.85);
      obj.position.copy(orig).add(scratchDir);
    }
  }

  function updateClippingPlane() {
    if (!state.clipping.enabled) {
      viewer.renderer.clippingPlanes = [];
      viewer.render();
      return;
    }
    if (boundsDirty) refreshBodyBounds();

    const { axis, position } = state.clipping;
    scratchNormal.set(
      axis === 'x' ? -1 : 0,
      axis === 'y' ? -1 : 0,
      axis === 'z' ? -1 : 0
    );

    const half = bodySize[axis] * 0.55;
    const minVal = bodyCenter[axis] - half;
    const maxVal = bodyCenter[axis] + half;
    const worldPos = THREE.MathUtils.lerp(minVal, maxVal, position);

    clipPlane.set(scratchNormal, worldPos);
    viewer.renderer.clippingPlanes = [clipPlane];
    viewer.render();
  }

  function syncContinuousRender() {
    const hasPhysioTargets = cardiacMeshes.length > 0 || respiratoryMeshes.length > 0;
    const needsContinuous =
      (state.playing && (hasPhysioTargets || boundsDirty)) ||
      state.autoOrbit ||
      Math.abs(state.explodeCurrent - state.explodeTarget) > 0.001;
    viewer.setContinuousRender(needsContinuous);
  }

  let simTime = 0;

  const unsubscribe = viewer.onFrame(delta => {
    if (boundsDirty) refreshBodyBounds();

    // Smoothly interpolate exploded view
    if (Math.abs(state.explodeCurrent - state.explodeTarget) > 0.0005) {
      state.explodeCurrent = THREE.MathUtils.lerp(
        state.explodeCurrent,
        state.explodeTarget,
        Math.min(1, delta * 8)
      );

      applyExplodeOffset(state.explodeCurrent);
    } else if (state.explodeTarget === 0 && state.explodeCurrent !== 0) {
      state.explodeCurrent = 0;
      for (let i = 0; i < explodableMeshes.length; i++) {
        const obj = explodableMeshes[i];
        const orig = originalPositions.get(obj);
        if (orig) obj.position.copy(orig);
      }
      syncContinuousRender();
    }

    if (!state.playing) return;
    if (!cardiacMeshes.length && !respiratoryMeshes.length) return;
    simTime += delta * state.speed;

    // 72 BPM cardiac pulse (~1.2 Hz) with double-beat systolic/diastolic curve
    const heartPhase = (simTime * 1.2) % 1;
    const lub = Math.exp(-Math.pow((heartPhase - 0.15) * 14, 2));
    const dub = 0.6 * Math.exp(-Math.pow((heartPhase - 0.32) * 16, 2));
    const heartFactor = 1 + (lub + dub) * 0.035;

    for (let i = 0; i < cardiacMeshes.length; i++) {
      const obj = cardiacMeshes[i];
      const base = baseScales.get(obj);
      if (base) obj.scale.copy(base).multiplyScalar(heartFactor);
    }

    // 15 breaths/min respiratory cycle (~0.25 Hz)
    const breathPhase = Math.sin(simTime * Math.PI * 0.5) * 0.5 + 0.5;
    const lungFactorXZ = 1 + breathPhase * 0.028;
    const lungFactorY = 1 + breathPhase * 0.018;

    for (let i = 0; i < respiratoryMeshes.length; i++) {
      const obj = respiratoryMeshes[i];
      const base = baseScales.get(obj);
      if (base) obj.scale.set(base.x * lungFactorXZ, base.y * lungFactorY, base.z * lungFactorXZ);
    }
  });

  return {
    setPlaying(playing) {
      state.playing = !!playing;
      syncContinuousRender();
    },
    setSpeed(speed) {
      state.speed = Number(speed) || 1.0;
    },
    setAutoOrbit(enabled) {
      state.autoOrbit = !!enabled;
      viewer.controls.autoRotate = state.autoOrbit;
      viewer.controls.autoRotateSpeed = 1.2;
      syncContinuousRender();
    },
    setExplode(amount) {
      if (boundsDirty) refreshBodyBounds();
      state.explodeTarget = THREE.MathUtils.clamp(amount, 0, 1);
      syncContinuousRender();
    },
    setClipping(enabled, axis = state.clipping.axis, position = state.clipping.position) {
      state.clipping.enabled = !!enabled;
      state.clipping.axis = axis;
      state.clipping.position = THREE.MathUtils.clamp(position, 0, 1);
      updateClippingPlane();
    },
    markBoundsDirty() {
      boundsDirty = true;
      syncContinuousRender();
    },
    getState() {
      return { ...state, clipping: { ...state.clipping } };
    },
    dispose() {
      unsubscribe();
      viewer.renderer.clippingPlanes = [];
    }
  };
}
