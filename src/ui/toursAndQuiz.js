// Guided Immersive Tours, Focus Mode, & Data-Driven Anatomy Quiz
import { state, getStructureInfo } from '../state/store.js';
import { getMeshRegistry, loadModel } from '../viewer/loadModel.js';
import { selectPartById, deselectPart } from '../viewer/selection.js';
import { focusOnMesh, resetView } from '../viewer/camera.js';
import { isolatePart, restoreAllParts } from '../viewer/visibility.js';

export const TOURS = [
  {
    id: 'heart',
    title: 'Journey Through the Heart',
    subtitle: 'Cardiovascular circulation from chambers to aorta',
    steps: [
      {
        keywords: ['heart', 'myocardium', 'ventricle'],
        system: 'cardiovascular',
        title: 'The Muscular Pump',
        caption: 'The human heart contracts ~100,000 times daily, driving oxygenated and deoxygenated blood through two synchronized circuits.'
      },
      {
        keywords: ['aorta', 'ascending aorta', 'arch of aorta'],
        system: 'cardiovascular',
        title: 'The Aortic Arch',
        caption: 'High-pressure oxygenated blood exits the left ventricle into the aorta, the largest artery in the body.'
      },
      {
        keywords: ['pulmonary', 'vena cava'],
        system: 'cardiovascular',
        title: 'Great Vessels',
        caption: 'The superior and inferior venae cavae return venous blood to the right atrium while pulmonary vessels connect to the lungs.'
      }
    ]
  },
  {
    id: 'breath',
    title: 'Follow a Breath',
    subtitle: 'Airway conduction to gas exchange',
    steps: [
      {
        keywords: ['trachea', 'larynx'],
        system: 'visceral',
        title: 'Conducting Airway',
        caption: 'Air travels down the cartilaginous trachea, reinforced by C-shaped rings that keep the airway open.'
      },
      {
        keywords: ['lung', 'superior lobe'],
        system: 'visceral',
        title: 'Pulmonary Lobes',
        caption: 'Inside the lungs, bronchioles branch into millions of alveoli where oxygen diffuses into pulmonary capillaries.'
      },
      {
        keywords: ['diaphragm'],
        system: 'muscular',
        title: 'The Diaphragm',
        caption: 'As the dome-shaped diaphragm contracts and flattens, thoracic volume increases and draws air into the lungs.'
      }
    ]
  },
  {
    id: 'brain',
    title: 'Inside the Brain',
    subtitle: 'Central nervous system command centers',
    steps: [
      {
        keywords: ['frontal', 'cerebrum', 'cortex', 'hemisphere'],
        system: 'nervous',
        title: 'Cerebral Cortex',
        caption: 'The folded gyri and sulci of the cerebral cortex maximize surface area for executive function, sensation, and movement.'
      },
      {
        keywords: ['cerebellum'],
        system: 'nervous',
        title: 'Cerebellum',
        caption: 'Tucked beneath the occipital lobes, the cerebellum coordinates balance, posture, and fine motor precision.'
      },
      {
        keywords: ['brainstem', 'pons', 'medulla', 'spinal cord'],
        system: 'nervous',
        title: 'Brainstem & Spinal Cord',
        caption: 'Vital autonomic functions—breathing, heart rate, and arousal—are regulated here before signals descend the spinal cord.'
      }
    ]
  }
];

function findBestPartByKeywords(keywords, preferredSystem) {
  const registry = getMeshRegistry();
  const entries = Array.from(registry.entries());

  for (const kw of keywords) {
    const lowerKw = kw.toLowerCase();
    // Prefer matching system first
    const sysMatch = entries.find(([id, node]) =>
      (!preferredSystem || node.userData?.system === preferredSystem) &&
      id.toLowerCase().includes(lowerKw)
    );
    if (sysMatch) return sysMatch[0];

    const anyMatch = entries.find(([id]) => id.toLowerCase().includes(lowerKw));
    if (anyMatch) return anyMatch[0];
  }
  return null;
}

export function createTourController(viewer, onSystemLoaded) {
  let activeTour = null;
  let stepIndex = 0;
  let overlayEl = null;

  function ensureOverlay() {
    if (overlayEl) return overlayEl;
    const container = document.getElementById('viewerContainer') || document.body;
    overlayEl = document.createElement('div');
    overlayEl.id = 'tourOverlay';
    overlayEl.className = 'tour-overlay hidden';
    overlayEl.innerHTML = `
      <div class="tour-header">
        <span class="tour-badge" id="tourBadge">GUIDED TOUR</span>
        <button type="button" class="tour-close" id="tourCloseBtn" title="Exit Tour">✕</button>
      </div>
      <h3 class="tour-title" id="tourTitle"></h3>
      <p class="tour-caption" id="tourCaption"></p>
      <div class="tour-controls">
        <button type="button" class="tour-btn" id="tourPrevBtn">← Prev</button>
        <span class="tour-progress" id="tourProgress">1 / 3</span>
        <button type="button" class="tour-btn primary" id="tourNextBtn">Next →</button>
      </div>
    `;
    container.appendChild(overlayEl);

    overlayEl.querySelector('#tourCloseBtn').addEventListener('click', stop);
    overlayEl.querySelector('#tourPrevBtn').addEventListener('click', () => goToStep(stepIndex - 1));
    overlayEl.querySelector('#tourNextBtn').addEventListener('click', () => goToStep(stepIndex + 1));
    return overlayEl;
  }

  async function goToStep(idx) {
    if (!activeTour) return;
    if (idx < 0) idx = 0;
    if (idx >= activeTour.steps.length) {
      stop();
      return;
    }
    stepIndex = idx;
    const step = activeTour.steps[stepIndex];

    const el = ensureOverlay();
    el.querySelector('#tourBadge').textContent = activeTour.title.toUpperCase();
    el.querySelector('#tourTitle').textContent = step.title;
    el.querySelector('#tourCaption').textContent = step.caption;
    el.querySelector('#tourProgress').textContent = `${stepIndex + 1} / ${activeTour.steps.length}`;
    el.querySelector('#tourPrevBtn').disabled = stepIndex === 0;
    el.querySelector('#tourNextBtn').textContent = stepIndex === activeTour.steps.length - 1 ? 'Finish ✓' : 'Next →';

    if (step.system && !state.loadedSystems.includes(step.system)) {
      await loadModel(step.system, viewer);
      onSystemLoaded?.(step.system);
    }

    const partId = findBestPartByKeywords(step.keywords, step.system);
    if (partId) {
      selectPartById(partId, viewer);
      const node = getMeshRegistry().get(partId);
      if (node) focusOnMesh(node, viewer, true, 2.2);
    }
  }

  function start(tourId) {
    const tour = TOURS.find(t => t.id === tourId);
    if (!tour) return;
    activeTour = tour;
    const el = ensureOverlay();
    el.classList.remove('hidden');
    goToStep(0);
  }

  function stop() {
    activeTour = null;
    if (overlayEl) overlayEl.classList.add('hidden');
    deselectPart();
    resetView(viewer);
  }

  return { start, stop };
}

export function createFocusController(viewer) {
  let active = false;

  function setFocusMode(enabled) {
    active = !!enabled;
    document.body.classList.toggle('focus-vignette', active);

    if (active && state.selectedPart?.id) {
      isolatePart(state.selectedPart.id);
    } else if (!active) {
      restoreAllParts();
    }
    viewer.render();
    return active;
  }

  return {
    toggle() {
      return setFocusMode(!active);
    },
    isActive() {
      return active;
    },
    setFocusMode
  };
}

export function createQuizController(viewer) {
  let active = false;
  let score = 0;
  let total = 0;
  let targetPartId = null;
  let panelEl = null;

  const QUIZ_SEEDS = [
    'heart', 'femur', 'sternum', 'liver', 'stomach', 'lung', 'kidney', 'aorta', 'clavicle', 'mandible', 'humerus', 'tibia'
  ];

  function ensurePanel() {
    if (panelEl) return panelEl;
    const container = document.getElementById('viewerContainer') || document.body;
    panelEl = document.createElement('div');
    panelEl.id = 'quizOverlay';
    panelEl.className = 'tour-overlay quiz-overlay hidden';
    panelEl.innerHTML = `
      <div class="tour-header">
        <span class="tour-badge">ANATOMY QUIZ</span>
        <span class="quiz-score" id="quizScore">Score: 0/0</span>
        <button type="button" class="tour-close" id="quizCloseBtn" title="Exit Quiz">✕</button>
      </div>
      <h3 class="tour-title" id="quizPrompt">Click on the target structure in 3D</h3>
      <p class="tour-caption" id="quizFeedback"></p>
      <div class="tour-controls">
        <button type="button" class="tour-btn" id="quizSkipBtn">Skip</button>
        <button type="button" class="tour-btn primary" id="quizNextBtn">Next Question →</button>
      </div>
    `;
    container.appendChild(panelEl);

    panelEl.querySelector('#quizCloseBtn').addEventListener('click', stop);
    panelEl.querySelector('#quizSkipBtn').addEventListener('click', nextQuestion);
    panelEl.querySelector('#quizNextBtn').addEventListener('click', nextQuestion);
    return panelEl;
  }

  function nextQuestion() {
    const registry = getMeshRegistry();
    const candidates = [];
    for (const seed of QUIZ_SEEDS) {
      const match = Array.from(registry.keys()).find(id => id.toLowerCase().includes(seed));
      if (match) candidates.push(match);
    }
    if (!candidates.length) {
      const all = Array.from(registry.keys());
      if (all.length) candidates.push(all[Math.floor(Math.random() * all.length)]);
    }

    targetPartId = candidates[Math.floor(Math.random() * candidates.length)] || null;
    const info = targetPartId ? getStructureInfo(targetPartId) : null;
    const label = info?.name?.en || info?.name?.it || targetPartId || 'Any bone or organ';

    const el = ensurePanel();
    el.querySelector('#quizPrompt').textContent = `Find & click: ${label}`;
    el.querySelector('#quizFeedback').textContent = 'Rotate or zoom the 3D model and click directly on this structure.';
    el.querySelector('#quizScore').textContent = `Score: ${score}/${total}`;
  }

  function handleSelection(partId) {
    if (!active || !targetPartId || !partId) return;
    total++;
    const el = ensurePanel();
    if (partId === targetPartId || partId.toLowerCase().includes(targetPartId.toLowerCase().split('.')[0])) {
      score++;
      el.querySelector('#quizFeedback').textContent = `✓ Correct! You found ${targetPartId}.`;
    } else {
      el.querySelector('#quizFeedback').textContent = `✗ You clicked "${partId}". Try again or click Next.`;
    }
    el.querySelector('#quizScore').textContent = `Score: ${score}/${total}`;
  }

  function start() {
    active = true;
    score = 0;
    total = 0;
    ensurePanel().classList.remove('hidden');
    nextQuestion();
  }

  function stop() {
    active = false;
    targetPartId = null;
    if (panelEl) panelEl.classList.add('hidden');
    deselectPart();
  }

  return { start, stop, handleSelection, isActive: () => active };
}
