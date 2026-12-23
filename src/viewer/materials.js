// PBR Tissue Tuning, View Modes (Realistic/X-Ray/Hologram/Contrast), & Body Shell
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { asset } from '../utils/paths.js';

const SYSTEM_COLORS = {
  skeletal: 0xe6dfd3,
  muscular: 0xb84045,
  cardiovascular: 0xc92a35,
  nervous: 0xe8c558,
  visceral: 0xc46b73,
  joints: 0xd4cfc7,
  lymphatic: 0x62b58f
};

const SYSTEM_PBR = {
  skeletal: { roughness: 0.68, metalness: 0.02 },
  joints: { roughness: 0.68, metalness: 0.02 },
  muscular: { roughness: 0.48, metalness: 0.04 },
  visceral: { roughness: 0.28, metalness: 0.03 },
  cardiovascular: { roughness: 0.32, metalness: 0.05 },
  nervous: { roughness: 0.38, metalness: 0.06 },
  lymphatic: { roughness: 0.4, metalness: 0.04 }
};

const enhancedMaterials = new WeakSet();
const originalProps = new WeakMap();

export function enhanceMaterialForSystem(material, systemId) {
  if (!material || enhancedMaterials.has(material)) return;
  enhancedMaterials.add(material);

  // Save original properties before modifying
  originalProps.set(material, {
    color: material.color ? material.color.clone() : null,
    emissive: material.emissive ? material.emissive.clone() : null,
    emissiveIntensity: material.emissiveIntensity ?? 0,
    roughness: material.roughness ?? 0.6,
    metalness: material.metalness ?? 0.05,
    opacity: material.opacity ?? 1,
    transparent: !!material.transparent,
    depthWrite: material.depthWrite ?? true,
    wireframe: !!material.wireframe
  });

  // Note: the optimised Z-Anatomy GLBs omit UVs (TEXCOORD_*), so surface
  // variation is tuned via PBR roughness/metalness instead of unused bump maps.
  const tuning = SYSTEM_PBR[systemId];
  if (tuning) {
    if ('roughness' in material) material.roughness = tuning.roughness;
    if ('metalness' in material) material.metalness = tuning.metalness;
  }

  material.needsUpdate = true;
}

let currentViewMode = 'realistic';

export function getViewMode() {
  return currentViewMode;
}

function applyModeToMaterial(mat, mode, sys) {
  if (!mat) return;
  const orig = originalProps.get(mat);

  if (mode === 'realistic') {
    if (orig) {
      if (orig.color && mat.color) mat.color.copy(orig.color);
      if (orig.emissive && mat.emissive) mat.emissive.copy(orig.emissive);
      mat.emissiveIntensity = orig.emissiveIntensity;
      mat.opacity = orig.opacity;
      mat.transparent = orig.transparent;
      mat.depthWrite = orig.depthWrite;
      mat.wireframe = orig.wireframe;
    }
    enhanceMaterialForSystem(mat, sys);
  } else if (mode === 'xray') {
    const isBone = sys === 'skeletal' || sys === 'joints';
    mat.wireframe = false;
    mat.color?.setHex(isBone ? 0xdbeafe : 0x38bdf8);
    mat.emissive?.setHex(isBone ? 0x1d4ed8 : 0x0369a1);
    mat.emissiveIntensity = isBone ? 0.35 : 0.12;
    mat.transparent = true;
    mat.opacity = isBone ? 0.85 : 0.18;
    mat.depthWrite = isBone;
  } else if (mode === 'hologram') {
    mat.wireframe = true;
    mat.color?.setHex(0x22d3ee);
    mat.emissive?.setHex(0x06b6d4);
    mat.emissiveIntensity = 0.65;
    mat.transparent = true;
    mat.opacity = 0.55;
    mat.depthWrite = false;
  } else if (mode === 'contrast') {
    const hex = SYSTEM_COLORS[sys] || 0xffffff;
    mat.wireframe = false;
    mat.color?.setHex(hex);
    mat.emissive?.setHex(SYSTEM_COLORS[sys] || 0x000000);
    mat.emissiveIntensity = 0.12;
    mat.opacity = orig ? orig.opacity : 1;
    mat.transparent = orig ? orig.transparent : false;
    mat.depthWrite = orig ? orig.depthWrite : true;
  }

  mat.needsUpdate = true;
}

export function applyViewModeToModel(model, mode = currentViewMode) {
  if (!model || mode === 'realistic') return;
  const visited = new Set();
  model.traverse(obj => {
    if (!obj.isMesh || obj.userData?.isBodyShell || obj.userData?.isAtmosphere) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    const sys = obj.userData?.system || 'skeletal';

    for (const mat of mats) {
      if (!mat || visited.has(mat)) continue;
      visited.add(mat);
      applyModeToMaterial(mat, mode, sys);
    }
  });
}

export function applyViewMode(mode, viewer) {
  currentViewMode = mode;
  const { scene } = viewer;
  const visited = new Set();

  scene.traverse(obj => {
    if (!obj.isMesh || obj.userData?.isBodyShell || obj.userData?.isAtmosphere) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    const sys = obj.userData?.system || 'skeletal';

    for (const mat of mats) {
      if (!mat || visited.has(mat)) continue;
      visited.add(mat);
      applyModeToMaterial(mat, mode, sys);
    }
  });

  viewer.render();
}

// External Body Shell (from sheevu/human-anatomy-3d BodyParts3D FMA7163)
let bodyShellGroup = null;
let bodyShellMaterial = null;
let bodyShellLoading = null;

export async function setBodyShellOpacity(opacity, viewer) {
  const clamped = THREE.MathUtils.clamp(opacity, 0, 0.6);

  if (clamped <= 0.005) {
    if (bodyShellGroup) {
      bodyShellGroup.visible = false;
      viewer.render();
    }
    return;
  }

  if (!bodyShellGroup && !bodyShellLoading) {
    bodyShellLoading = loadBodyShell(viewer);
  }
  if (bodyShellLoading) {
    await bodyShellLoading;
  }

  if (bodyShellGroup && bodyShellMaterial) {
    bodyShellGroup.visible = true;
    bodyShellMaterial.opacity = clamped;
    bodyShellMaterial.needsUpdate = true;
    viewer.render();
  }
}

async function loadBodyShell(viewer) {
  const loader = new GLTFLoader();
  try {
    const gltf = await loader.loadAsync(asset('models/body.glb'));
    const shell = gltf.scene;

    // Align body.glb to the current Z-Anatomy body bounds
    const refBox = new THREE.Box3();
    let hasRef = false;
    viewer.scene.traverse(obj => {
      if (obj.isMesh && obj.visible && !obj.userData?.isBodyShell && !obj.userData?.isAtmosphere) {
        refBox.expandByObject(obj);
        hasRef = true;
      }
    });

    const shellBox = new THREE.Box3().setFromObject(shell);
    if (hasRef && !refBox.isEmpty() && !shellBox.isEmpty()) {
      const refSize = refBox.getSize(new THREE.Vector3());
      const shellSize = shellBox.getSize(new THREE.Vector3());
      const scale = refSize.y / Math.max(shellSize.y, 0.001);
      shell.scale.multiplyScalar(scale);

      shell.updateMatrixWorld(true);
      const scaledBox = new THREE.Box3().setFromObject(shell);
      const refCenter = refBox.getCenter(new THREE.Vector3());
      const scaledCenter = scaledBox.getCenter(new THREE.Vector3());
      shell.position.add(refCenter.sub(scaledCenter));
    }

    bodyShellMaterial = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#9ec5d6'),
      roughness: 0.42,
      metalness: 0.02,
      sheen: 0.65,
      sheenColor: new THREE.Color('#e0f2fe'),
      sheenRoughness: 0.5,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      side: THREE.DoubleSide
    });

    shell.traverse(obj => {
      if (obj.isMesh) {
        obj.userData.isBodyShell = true;
        obj.material = bodyShellMaterial;
        obj.renderOrder = 3;
        obj.raycast = () => {}; // Non-blocking so internal organs remain clickable
      }
    });

    bodyShellGroup = shell;
    viewer.scene.add(shell);
    viewer.render();
  } catch (err) {
    console.warn('[materials] Could not load optional body.glb shell:', err);
  } finally {
    bodyShellLoading = null;
  }
}
