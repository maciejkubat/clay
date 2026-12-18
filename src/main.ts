import { WebGLRenderer, Scene, PerspectiveCamera, Color, REVISION } from 'three';
import { config } from '@core/config';
import './style.css';

// Temporary bootstrap that proves the toolchain works end to end.
// It is replaced by the Engine in US-12.2 (T-12.2.1).
const container = document.querySelector<HTMLDivElement>('#app');
if (!container) throw new Error('#app container not found');

const renderer = new WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, config.maxPixelRatio));
renderer.setSize(window.innerWidth, window.innerHeight);
container.appendChild(renderer.domElement);

const scene = new Scene();
scene.background = new Color(0x87a9c9);

const camera = new PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 5000);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

renderer.setAnimationLoop(() => renderer.render(scene, camera));

if (config.debug) {
  console.info(`[clay] v${config.version} (${config.mode}), three r${REVISION}`);
}
