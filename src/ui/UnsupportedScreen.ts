import type { Capabilities } from '@core/capabilities';

const STYLE = `
.unsupported {
  position: fixed; inset: 0; display: grid; place-items: center; padding: 24px;
  background: radial-gradient(ellipse at top, #3a4a5c, #12161c 70%);
  color: #e8edf2; font: 16px/1.55 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
}
.unsupported__card {
  max-width: 560px; padding: 32px 36px; border-radius: 14px;
  background: rgba(10, 14, 20, 0.72); box-shadow: 0 20px 60px rgba(0, 0, 0, 0.45);
}
.unsupported h1 { margin: 0 0 8px; font-size: 1.6rem; color: #ff9a3d; }
.unsupported p { margin: 0 0 14px; }
.unsupported ul { margin: 0 0 18px; padding-left: 1.2em; }
.unsupported li { margin-bottom: 6px; }
.unsupported a { color: #8fc7ff; }
.unsupported details { margin-top: 8px; font-size: 0.85rem; opacity: 0.75; }
.unsupported code { font-size: 0.85em; }
`;

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/**
 * Friendly fallback shown instead of the game when WebGL 2 is missing or the renderer can't
 * start (T-12.6.1). Plain DOM so it works without any of the game code running.
 */
export function showUnsupportedScreen(
  container: HTMLElement,
  caps: Pick<Capabilities, 'problems' | 'gpu'>,
  error?: unknown,
): void {
  const style = document.createElement('style');
  style.textContent = STYLE;
  document.head.appendChild(style);

  const details = [
    ...caps.problems,
    error instanceof Error ? `Renderer error: ${error.message}` : '',
    caps.gpu ? `GPU: ${caps.gpu}` : '',
    `Browser: ${navigator.userAgent}`,
  ].filter(Boolean);

  container.innerHTML = `
    <div class="unsupported" role="alert" data-testid="unsupported">
      <div class="unsupported__card">
        <h1>Your browser can't run Clay Shooting 3D</h1>
        <p>The game needs <strong>WebGL 2</strong> for its 3D graphics, and it isn't available right now.</p>
        <ul>
          <li>Update to the latest <strong>Chrome</strong>, <strong>Edge</strong>, <strong>Firefox</strong> or <strong>Safari</strong>.</li>
          <li>Turn on <strong>hardware acceleration</strong> in your browser settings, then restart the browser.</li>
          <li>Update your graphics drivers, or try another device.</li>
        </ul>
        <p>You can check your browser at <a href="https://get.webgl.org/webgl2/" target="_blank" rel="noopener">get.webgl.org/webgl2</a>.</p>
        <details>
          <summary>Technical details</summary>
          <ul>${details.map((d) => `<li><code>${escapeHtml(d)}</code></li>`).join('')}</ul>
        </details>
      </div>
    </div>`;
  document.documentElement.dataset.gameState = 'unsupported';
}
