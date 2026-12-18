/**
 * Checks response headers of a deployed (or locally emulated) site (T-12.6.5):
 *
 *   npm run deploy:check -- https://clay.pages.dev
 *   npm run deploy:check -- http://localhost:8788      (after `npm run preview:pages`)
 *
 * Verifies caching rules from public/_headers, security headers and that text assets are
 * served compressed (Brotli preferred). Exits with code 1 if a check fails.
 */

interface Check {
  name: string;
  ok: boolean;
  detail: string;
}

const base = process.argv[2]?.replace(/\/$/, '');
if (!base || !/^https?:\/\//.test(base)) {
  console.error('Usage: npm run deploy:check -- <site URL>, e.g. https://clay.pages.dev');
  process.exit(1);
}
// Local emulators don't compress; only require compression on real deployments
const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1)/.test(base);

const checks: Check[] = [];
const check = (name: string, ok: boolean, detail: string) => checks.push({ name, ok, detail });

async function head(path: string): Promise<Response> {
  // GET (not HEAD): some CDNs only report Content-Encoding on real responses
  const response = await fetch(`${base}${path}`, {
    headers: { 'Accept-Encoding': 'br, gzip' },
    redirect: 'follow',
  });
  await response.arrayBuffer();
  return response;
}

function header(response: Response, name: string): string {
  return response.headers.get(name) ?? '(none)';
}

/** Fresh deployments can take a few seconds to answer; retry before giving up. */
async function waitForSite(attempts = 12, delayMs = 5000): Promise<string> {
  for (let i = 1; ; i++) {
    try {
      const response = await fetch(`${base}/`);
      if (response.ok) return await response.text();
      if (i >= attempts) throw new Error(`HTTP ${response.status}`);
    } catch (error) {
      if (i >= attempts) throw error;
    }
    console.log(`waiting for ${base} (attempt ${i}/${attempts})...`);
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
}

async function main(): Promise<void> {
  const html = await waitForSite();
  const script = /<script[^>]+src="([^"]+\.js)"/.exec(html)?.[1];
  const style = /<link[^>]+href="([^"]+\.css)"/.exec(html)?.[1];

  const index = await head('/');
  check('index.html is reachable', index.ok, `HTTP ${index.status}`);
  check(
    'index.html revalidates (no-cache)',
    /no-cache|max-age=0/.test(header(index, 'cache-control')),
    header(index, 'cache-control'),
  );
  check(
    'X-Content-Type-Options: nosniff',
    header(index, 'x-content-type-options') === 'nosniff',
    header(index, 'x-content-type-options'),
  );
  check(
    'Referrer-Policy set',
    header(index, 'referrer-policy') !== '(none)',
    header(index, 'referrer-policy'),
  );

  if (!script) {
    check('entry script found in index.html', false, 'no <script src="...js"> in HTML');
  } else {
    const js = await head(script);
    check(`entry script ${script} is reachable`, js.ok, `HTTP ${js.status}`);
    check(
      'hashed build output is immutable',
      /max-age=31536000/.test(header(js, 'cache-control')) &&
        /immutable/.test(header(js, 'cache-control')),
      header(js, 'cache-control'),
    );
    const encoding = header(js, 'content-encoding');
    check(
      'JavaScript is served compressed (br preferred)',
      isLocal || encoding === 'br' || encoding === 'gzip',
      isLocal ? `${encoding} (not required locally)` : encoding,
    );
  }
  if (style) {
    const css = await head(style);
    check(
      'stylesheet is immutable',
      /immutable/.test(header(css, 'cache-control')),
      header(css, 'cache-control'),
    );
  }

  const manifest = await head('/assets/venues/countryside/manifest.json');
  check('venue manifest is reachable', manifest.ok, `HTTP ${manifest.status}`);
  check(
    'game assets use a short cache with revalidation',
    /max-age=3600/.test(header(manifest, 'cache-control')),
    header(manifest, 'cache-control'),
  );

  let failed = 0;
  for (const c of checks) {
    if (!c.ok) failed++;
    console.log(
      `${c.ok ? '\x1b[32m✓\x1b[0m' : '\x1b[31m✗\x1b[0m'} ${c.name}  \x1b[2m${c.detail}\x1b[0m`,
    );
  }
  console.log(`\n${checks.length - failed}/${checks.length} checks passed for ${base}`);
  if (failed) process.exit(1);
}

await main();
