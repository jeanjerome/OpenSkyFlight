#!/usr/bin/env node

// Dev server with transparent tile caching proxy.
// Serves static files and intercepts /tiles/{source}/{z}/{x}/{y}.png requests:
//   - If the tile exists in cache/{source}/{z}/{x}/{y}.png → serve from disk
//   - Otherwise → fetch from remote, save to cache/, and return
//
// Usage: node scripts/serve.js [--port 3000] [--cache <directory>]

import { createServer } from 'node:http';
import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';
import { join, extname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { runwaysInTile, searchAirports } from './airports.js';
import { fetchFromProvider, isStorableTile } from './http.js';

const { values } = parseArgs({
  options: {
    port: { type: 'string', default: '3000' },
    // Tile and data cache, ./cache by default: another directory starts from an empty cache
    cache: { type: 'string' },
  },
});

const PORT = parseInt(values.port, 10);
const ROOT = process.cwd();
const CACHE_DIR = values.cache ? resolve(values.cache) : join(ROOT, 'cache');

// Semaphore: limit concurrent outbound fetches to upstream servers
const MAX_OUTBOUND = 6;
let outboundCount = 0;
const outboundQueue = [];

function acquireOutbound() {
  if (outboundCount < MAX_OUTBOUND) {
    outboundCount++;
    return Promise.resolve();
  }
  return new Promise((resolve) => outboundQueue.push(resolve));
}

function releaseOutbound() {
  if (outboundQueue.length > 0) {
    const next = outboundQueue.shift();
    next();
  } else {
    outboundCount--;
  }
}

const SOURCES = {
  terrarium: (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`,
  osm: (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`,
  satellite: (z, x, y) =>
    `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
  // NASA Black Marble 2016 (night lights), GIBS WMTS, zoom 0–8
  nightlights: (z, x, y) =>
    `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/${z}/${y}/${x}.png`,
};

const MIME = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

// Content types per source (ESRI satellite returns JPEG, others PNG)
const SOURCE_CONTENT_TYPE = {
  terrarium: 'image/png',
  osm: 'image/png',
  satellite: 'image/jpeg',
};

/**
 * Tiles being fetched from their provider, by cache path: a tile asked for
 * again before its first download has been stored waits for that download
 * instead of fetching it a second time
 */
const inFlight = new Map();

/** Download a tile from its provider and store it: { status, buffer } (buffer null on failure) */
async function fetchTile(source, remoteUrl, cachePath, z, x) {
  await acquireOutbound();
  try {
    const remote = await fetchFromProvider(remoteUrl);
    if (!remote.ok) {
      console.warn(`Tile not available (${remote.status}): ${remoteUrl}`);
      return { status: remote.status, buffer: null };
    }
    const buffer = Buffer.from(await remote.arrayBuffer());
    if (isStorableTile(source, remote)) {
      const dir = join(CACHE_DIR, source, z, x);
      await mkdir(dir, { recursive: true });
      await writeFile(cachePath, buffer).catch((err) => console.warn(`Tile not stored: ${cachePath}: ${err.message}`));
    } else {
      console.warn(`Tile not cached (refused by the provider): ${remoteUrl}`);
    }
    return { status: 200, buffer };
  } catch (err) {
    console.warn(`Tile fetch failed: ${remoteUrl}: ${err.message}`);
    return { status: 502, buffer: null, error: err.message };
  } finally {
    releaseOutbound();
  }
}

async function serveTile(req, res, source, z, x, y) {
  const ext = source === 'satellite' ? 'jpg' : 'png';
  const cachePath = join(CACHE_DIR, source, z, x, `${y}.${ext}`);
  const contentType = SOURCE_CONTENT_TYPE[source] || 'image/png';

  // Try cache first
  try {
    const data = await readFile(cachePath);
    res.writeHead(200, { 'Content-Type': contentType, 'X-Cache': 'HIT' });
    res.end(data);
    return;
  } catch (_) {
    /* cache miss */
  }

  // Fetch from remote
  const urlFn = SOURCES[source];
  if (!urlFn) {
    res.writeHead(404);
    res.end('Unknown tile source');
    return;
  }

  let download = inFlight.get(cachePath);
  const shared = Boolean(download);
  if (!download) {
    download = fetchTile(source, urlFn(z, x, y), cachePath, z, x).finally(() => inFlight.delete(cachePath));
    inFlight.set(cachePath, download);
  }
  const { status, buffer, error } = await download;
  if (!buffer) {
    res.writeHead(status);
    res.end(error ? `Proxy error: ${error}` : `Remote fetch failed: ${status}`);
    return;
  }
  // SHARED: served from a download another request started
  res.writeHead(200, { 'Content-Type': contentType, 'X-Cache': shared ? 'SHARED' : 'MISS' });
  res.end(buffer);
}

async function serveStatic(req, res, urlPath) {
  const safePath = urlPath.replace(/\.\./g, '');
  const filePath = join(ROOT, safePath === '/' ? 'index.html' : safePath);
  const ext = extname(filePath);

  try {
    const data = await readFile(filePath);
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    res.end(data);
  } catch (_) {
    res.writeHead(404);
    res.end('Not found');
  }
}

const TILE_RE = /^\/tiles\/(\w+)\/(\d+)\/(\d+)\/(\d+)\.png$/;
const RUNWAYS_RE = /^\/api\/runways\/(\d+)\/(\d+)\/(\d+)$/;

/** Airports matching ?q=, or the runways of a map tile (OurAirports, see airports.js) */
async function serveAirports(req, res, answer) {
  try {
    const body = JSON.stringify(await answer());
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(body);
  } catch (err) {
    console.error(`Airports: ${err.message}`);
    res.writeHead(502, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: err.message }));
  }
}
const FLIGHTPLANS_DIR = join(ROOT, 'assets', 'flightplans');

async function serveFlightPlanList(req, res) {
  try {
    const entries = await readdir(FLIGHTPLANS_DIR);
    const files = entries.filter((f) => f.endsWith('.json')).sort();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(files));
  } catch (_) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('[]');
  }
}

const server = createServer((req, res) => {
  const urlPath = req.url.split('?')[0];
  const match = urlPath.match(TILE_RE);
  if (match) {
    const [, source, z, x, y] = match;
    serveTile(req, res, source, z, x, y);
  } else if (urlPath === '/api/flightplans') {
    serveFlightPlanList(req, res);
  } else if (urlPath === '/api/airports') {
    const query = new URL(req.url, 'http://localhost').searchParams.get('q') ?? '';
    serveAirports(req, res, () => searchAirports(CACHE_DIR, query));
  } else if (RUNWAYS_RE.test(urlPath)) {
    const [, z, x, y] = urlPath.match(RUNWAYS_RE).map(Number);
    serveAirports(req, res, () => runwaysInTile(CACHE_DIR, z, x, y));
  } else {
    serveStatic(req, res, urlPath);
  }
});

server.listen(PORT, () => {
  console.log(`OpenSkyFlight — http://localhost:${PORT}`);
  console.log(`Tile cache: ${CACHE_DIR}`);
  console.log(`Tile proxy: /tiles/{${Object.keys(SOURCES).join(',')}}/{z}/{x}/{y}.png`);
  console.log('Airports (OurAirports): /api/airports?q=…, /api/runways/{z}/{x}/{y}');
});
