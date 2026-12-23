// Floating Glassmorphic Exploration, Simulation, View Modes, Tours, & Quiz Bar
import { applyViewMode, setBodyShellOpacity } from '../viewer/materials.js';
import { TOURS, createTourController, createFocusController, createQuizController } from './toursAndQuiz.js';
import { syncSystemRow } from './sidebar.js';
import { subscribe } from '../state/store.js';

export function initExplorationBar(viewer, exploration) {
  const container = document.getElementById('viewerContainer') || document.body;

  const tours = createTourController(viewer, systemId => {
    syncSystemRow(systemId);
    exploration.markBoundsDirty();
  });
  const focus = createFocusController(viewer);
  const quiz = createQuizController(viewer);

  subscribe('selectedPart', part => {
    if (quiz.isActive() && part?.id) {
      quiz.handleSelection(part.id);
    }
  });

  // Educational disclaimer badge
  const disclaimer = document.createElement('div');
  disclaimer.className = 'edu-disclaimer';
  disclaimer.textContent = 'For education only — not for clinical/diagnostic use.';
  container.appendChild(disclaimer);

  const bar = document.createElement('div');
  bar.id = 'explorationBar';
  bar.className = 'exploration-bar';
  bar.setAttribute('role', 'region');
  bar.setAttribute('aria-label', '3D Exploration and Simulation Controls');

  bar.innerHTML = `
    <div class="exp-group">
      <select id="expViewMode" class="exp-select" title="Render Mode" aria-label="Render Mode">
        <option value="realistic" selected>Realistic PBR</option>
        <option value="xray">X-Ray</option>
        <option value="hologram">Hologram</option>
        <option value="contrast">Contrast</option>
      </select>
    </div>

    <div class="exp-divider"></div>

    <div class="exp-group exp-slider-group" title="External Body Surface (Skin)">
      <label class="exp-label" for="expSkinSlider">Skin</label>
      <input type="range" id="expSkinSlider" class="exp-slider" min="0" max="50" value="0" />
    </div>

    <div class="exp-divider"></div>

    <div class="exp-group">
      <button type="button" class="exp-btn active" id="expPlayBtn" title="Toggle Physiological Animations (Heartbeat & Breathing)">
        <span class="exp-icon">▶</span>
        <span class="exp-label">Physiology</span>
      </button>
      <select id="expSpeedSelect" class="exp-select" title="Animation Speed" aria-label="Animation Speed">
        <option value="0.5">0.5×</option>
        <option value="1" selected>1×</option>
        <option value="2">2×</option>
      </select>
    </div>

    <div class="exp-divider"></div>

    <div class="exp-group">
      <button type="button" class="exp-btn" id="expOrbitBtn" title="Toggle 360° Auto-Orbit">
        <span class="exp-icon">↻</span>
        <span class="exp-label">Orbit</span>
      </button>
      <button type="button" class="exp-btn" id="expFocusBtn" title="Focus Mode (Isolate & Vignette)">
        <span class="exp-icon">◎</span>
        <span class="exp-label">Focus</span>
      </button>
    </div>

    <div class="exp-divider"></div>

    <div class="exp-group exp-slider-group">
      <label class="exp-label" for="expExplodeSlider">Explode</label>
      <input type="range" id="expExplodeSlider" class="exp-slider" min="0" max="100" value="0" />
    </div>

    <div class="exp-divider"></div>

    <div class="exp-group">
      <button type="button" class="exp-btn" id="expClipBtn" title="Toggle Cross-Section Slice">
        <span class="exp-icon">◫</span>
        <span class="exp-label">Slice</span>
      </button>
      <select id="expClipAxis" class="exp-select" title="Slice Axis" aria-label="Slice Axis" disabled>
        <option value="y" selected>Axial (Y)</option>
        <option value="x">Sagittal (X)</option>
        <option value="z">Coronal (Z)</option>
      </select>
      <input type="range" id="expClipSlider" class="exp-slider" min="0" max="100" value="50" disabled />
    </div>

    <div class="exp-divider"></div>

    <div class="exp-group">
      <select id="expTourSelect" class="exp-select" title="Guided Immersive Tours" aria-label="Guided Immersive Tours">
        <option value="">Guided Tour…</option>
        ${TOURS.map(t => `<option value="${t.id}">${t.title}</option>`).join('')}
      </select>
      <button type="button" class="exp-btn" id="expQuizBtn" title="Start Anatomy Quiz">
        <span class="exp-label">Quiz</span>
      </button>
    </div>

    <div class="exp-divider"></div>

    <div class="exp-group">
      <select id="expQualitySelect" class="exp-select" title="Rendering Quality" aria-label="Rendering Quality">
        <option value="high" selected>High</option>
        <option value="medium">Med</option>
        <option value="low">Low</option>
      </select>
      <button type="button" class="exp-btn" id="expShotBtn" title="Save Screenshot (PNG)">
        <span class="exp-icon">📷</span>
      </button>
      <button type="button" class="exp-btn" id="expZenBtn" title="Presentation / Distraction-Free Mode">
        <span class="exp-icon">⛶</span>
      </button>
    </div>
  `;

  container.appendChild(bar);

  const viewModeSelect = bar.querySelector('#expViewMode');
  const skinSlider = bar.querySelector('#expSkinSlider');
  const playBtn = bar.querySelector('#expPlayBtn');
  const speedSelect = bar.querySelector('#expSpeedSelect');
  const orbitBtn = bar.querySelector('#expOrbitBtn');
  const focusBtn = bar.querySelector('#expFocusBtn');
  const explodeSlider = bar.querySelector('#expExplodeSlider');
  const clipBtn = bar.querySelector('#expClipBtn');
  const clipAxis = bar.querySelector('#expClipAxis');
  const clipSlider = bar.querySelector('#expClipSlider');
  const tourSelect = bar.querySelector('#expTourSelect');
  const quizBtn = bar.querySelector('#expQuizBtn');
  const qualitySelect = bar.querySelector('#expQualitySelect');
  const shotBtn = bar.querySelector('#expShotBtn');
  const zenBtn = bar.querySelector('#expZenBtn');

  viewModeSelect.addEventListener('change', () => {
    applyViewMode(viewModeSelect.value, viewer);
  });

  skinSlider.addEventListener('input', () => {
    setBodyShellOpacity(parseFloat(skinSlider.value) / 100, viewer);
  });

  let playing = true;
  playBtn.addEventListener('click', () => {
    playing = !playing;
    exploration.setPlaying(playing);
    playBtn.classList.toggle('active', playing);
    playBtn.querySelector('.exp-icon').textContent = playing ? '▶' : '⏸';
  });

  speedSelect.addEventListener('change', () => {
    exploration.setSpeed(parseFloat(speedSelect.value));
  });

  let autoOrbit = false;
  orbitBtn.addEventListener('click', () => {
    autoOrbit = !autoOrbit;
    exploration.setAutoOrbit(autoOrbit);
    orbitBtn.classList.toggle('active', autoOrbit);
  });

  focusBtn.addEventListener('click', () => {
    const on = focus.toggle();
    focusBtn.classList.toggle('active', on);
  });

  explodeSlider.addEventListener('input', () => {
    exploration.setExplode(parseFloat(explodeSlider.value) / 100);
  });

  let clipEnabled = false;
  function syncClipping() {
    clipAxis.disabled = !clipEnabled;
    clipSlider.disabled = !clipEnabled;
    exploration.setClipping(clipEnabled, clipAxis.value, parseFloat(clipSlider.value) / 100);
  }

  clipBtn.addEventListener('click', () => {
    clipEnabled = !clipEnabled;
    clipBtn.classList.toggle('active', clipEnabled);
    syncClipping();
  });

  clipAxis.addEventListener('change', syncClipping);
  clipSlider.addEventListener('input', syncClipping);

  tourSelect.addEventListener('change', () => {
    if (tourSelect.value) {
      quiz.stop();
      tours.start(tourSelect.value);
      tourSelect.value = '';
    }
  });

  quizBtn.addEventListener('click', () => {
    if (quiz.isActive()) {
      quiz.stop();
      quizBtn.classList.remove('active');
    } else {
      tours.stop();
      quiz.start();
      quizBtn.classList.add('active');
    }
  });

  qualitySelect.addEventListener('change', () => {
    viewer.setQualityPreset(qualitySelect.value);
  });

  shotBtn.addEventListener('click', () => {
    const dataUrl = viewer.captureScreenshot?.();
    if (!dataUrl) return;
    const link = document.createElement('a');
    link.download = `human-anatomy-${Date.now()}.png`;
    link.href = dataUrl;
    link.click();
  });

  let zenMode = false;
  zenBtn.addEventListener('click', () => {
    zenMode = !zenMode;
    document.body.classList.toggle('immersive-zen', zenMode);
    zenBtn.classList.toggle('active', zenMode);
  });

  // Sync animation controller state (already playing by default)
  exploration.setPlaying(true);
}
