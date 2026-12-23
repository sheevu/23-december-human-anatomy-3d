import '@fontsource-variable/inter';
import './styles/main.css';
import { createScene } from './viewer/createScene.js';
import { loadSystems, loadModel } from './viewer/loadModel.js';
import { initSelection, selectPartById } from './viewer/selection.js';
import { createExplorationController } from './viewer/animations.js';
import { initUI } from './ui/sidebar.js';
import { initExplorationBar } from './ui/explorationBar.js';
import { setViewer, setPartsData, setSystemsData, setTranslations, subscribe } from './state/store.js';
import { readState, storedState, applyState, scheduleStateWrite } from './state/urlState.js';
import { showPart, hidePart, setPartTransparency, isolatePart } from './viewer/visibility.js';
import { loadSystemsData, loadLexicon, loadDefinitions, buildPartsData } from './data/anatomy.js';
import { translationsIt, translationsEn } from './data/translations.js';

setTranslations({ it: translationsIt, en: translationsEn });

let viewer;
try {
  viewer = createScene();
  setViewer(viewer);
  window.viewer = viewer;
  viewer.canvas.__viewer = viewer;
  viewer.startRenderLoop();
} catch (err) {
  console.error('Scene creation error:', err);
}

async function init() {
  const loadingOverlay = document.getElementById('loadingOverlay');

  try {
    const [systemsData, lexicon] = await Promise.all([loadSystemsData(), loadLexicon()]);
    setSystemsData(systemsData);

    // Definitions are big; start them now and let them land whenever.
    loadDefinitions();

    const partsData = buildPartsData(systemsData, lexicon);
    setPartsData(partsData);

    if (viewer) {
      // A shared link wins over the default view; a reload falls back to
      // whatever was last looked at.
      const saved = readState() || storedState();
      const systems = saved?.systems?.length ? saved.systems : ['skeletal', 'visceral', 'cardiovascular'];

      await loadSystems(systems, viewer);

      if (saved) {
        await applyState(saved, {
          loadSystem: id => loadModel(id, viewer),
          selectPart: id => selectPartById(id, viewer),
          setVisible: (id, visible) => (visible ? showPart(id) : hidePart(id)),
          setTransparency: (id, opacity) => setPartTransparency(id, opacity),
          isolate: id => isolatePart(id)
        });
      }
    }
  } catch (error) {
    console.error('[main] Initialization error:', error);
  } finally {
    if (loadingOverlay) {
      loadingOverlay.classList.add('hidden');
      setTimeout(() => { loadingOverlay.style.display = 'none'; }, 300);
    }
    if (viewer) {
      await initUI(viewer);
      initSelection(viewer);
      const exploration = createExplorationController(viewer);
      initExplorationBar(viewer, exploration);
      subscribe('systemShown', () => exploration.markBoundsDirty());
      subscribe('systemHidden', () => exploration.markBoundsDirty());
      subscribe('loading', info => {
        if (info.loaded && !info.failed) exploration.markBoundsDirty();
      });
      trackViewState(viewer);
    }
  }
}

// Anything that changes what the link should reproduce schedules a rewrite.
function trackViewState(activeViewer) {
  ['selectedPart', 'partStates', 'systemShown', 'systemHidden', 'partIsolated',
   'allPartsRestored', 'language'].forEach(key => subscribe(key, scheduleStateWrite));

  activeViewer.controls?.addEventListener('end', scheduleStateWrite);
}

init();

document.addEventListener('visibilitychange', () => {
  if (!viewer) return;
  if (document.hidden) { viewer.stopRenderLoop(); } else { viewer.startRenderLoop(); }
});

window.ZAnatomy = { viewer, loadSystems };
