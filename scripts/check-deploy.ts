/**
 * Checks response headers of a deployed (or locally emulated) site (T-12.6.5):
 *
 *   npm run deploy:check -- https://clay.pages.dev
 *   npm run deploy:check -- http://localhost:8788      (after `npm run preview:pages`)
 *
 * Verifies caching rules from public/_headers, security headers and that text assets are
 * served compressed (Brotli preferred). Exits with code 1 if a check fails.
 */

import { appendFileSync } from 'node:fs';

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

async function runChecks(): Promise<void> {
  checks.length = 0;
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
}

function report(attempt: number): number {
  const failed = checks.filter((c) => !c.ok);
  console.log(`\nattempt ${attempt}:`);
  for (const c of checks) {
    const mark = c.ok ? '\x1b[32m✓\x1b[0m' : '\x1b[31m✗\x1b[0m';
    console.log(`${mark} ${c.name}  \x1b[2m${c.detail}\x1b[0m`);
  }
  console.log(`${checks.length - failed.length}/${checks.length} checks passed for ${base}`);
  return failed.length;
}

/** GitHub Actions: annotations and a job summary are readable without opening the log. */
function reportToGitHub(): void {
  if (!process.env.GITHUB_ACTIONS) return;
  for (const c of checks.filter((x) => !x.ok)) {
    console.log(`::error title=deploy:check::${c.name}: ${c.detail}`);
  }
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary) {
    const rows = checks.map((c) => `| ${c.ok ? '✅' : '❌'} | ${c.name} | \`${c.detail}\` |`);
    appendFileSync(
      summary,
      [`### deploy:check ${base}`, '', '| | Check | Value |', '|---|---|---|', ...rows, ''].join(
        '\n',
      ),
    );
  }
}

/**
 * Header rules can take a little while to apply to a brand-new deployment, so failed checks
 * are retried before giving up.
 */
async function main(attempts = isLocal ? 1 : 6, delayMs = 10_000): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    await runChecks();
    const failed = report(attempt);
    if (failed === 0 || attempt >= attempts) {
      reportToGitHub();
      if (failed) process.exit(1);
      return;
    }
    console.log(`retrying in ${delayMs / 1000} s...`);
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
}

await main();
