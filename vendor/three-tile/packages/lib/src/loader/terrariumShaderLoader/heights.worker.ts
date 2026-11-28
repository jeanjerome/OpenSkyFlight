/**
 * @description: Elevation worker: downloads and decodes the Terrarium source
 * tiles, keeps the most recently used ones, and computes the elevations of
 * the tiles asked for, off the main thread, flattened under the runways it
 * was last given.
 */

import { decodeTerrarium, HeightGrid, RunwayInput, setRunways, sourceRanges, tileData } from "./heights";

/** Decoded source tiles kept for the edges of the tiles loaded next (set by the loader) */
let cacheSize = 400;

/** Settings sent by the loader */
interface Settings {
	cacheSize: number;
}

interface Request {
	id: number;
	x: number;
	y: number;
	z: number;
	maxSource: number;
	/** Absolute URL of the source tiles, with {z}, {x} and {y} */
	template: string;
}

/** Decoded source tiles by "z/x/y", most recently used last; null when unavailable */
const cache = new Map<string, Promise<HeightGrid | null>>();

/** WebCodecs image decoder, where the browser has one (not in the DOM typings of this TypeScript) */
const ImageDecoderClass = (globalThis as unknown as { ImageDecoder?: ImageDecoderConstructor }).ImageDecoder;

interface ImageDecoderConstructor {
	new (init: { data: ArrayBuffer; type: string; colorSpaceConversion?: "none" | "default" }): {
		decode(): Promise<{ image: CanvasImageSource & { close(): void } }>;
		close(): void;
	};
}

/**
 * Decodes a PNG source tile from its bytes. Not through a Blob where the
 * browser can avoid it: every response read as a Blob takes room in Chrome's
 * blob storage until the worker's garbage collector frees it, which a
 * long session (about 10 GB of tiles) fills, after which every response read
 * as a Blob fails and the tiles computed afterwards are drawn flat at 0 m.
 */
async function decodeImage(buffer: ArrayBuffer): Promise<ImageBitmap> {
	if (!ImageDecoderClass) return createImageBitmap(new Blob([buffer], { type: "image/png" }));
	// The pixels are elevations: no colour management
	const decoder = new ImageDecoderClass({ data: buffer, type: "image/png", colorSpaceConversion: "none" });
	try {
		const { image } = await decoder.decode();
		try {
			return await createImageBitmap(image);
		} finally {
			image.close();
		}
	} finally {
		decoder.close();
	}
}

function source(template: string, z: number, x: number, y: number): Promise<HeightGrid | null> {
	const key = `${z}/${x}/${y}`;
	let grid = cache.get(key);
	if (grid) {
		cache.delete(key);
	} else {
		const url = template.replace("{z}", String(z)).replace("{x}", String(x)).replace("{y}", String(y));
		grid = fetch(url)
			.then(response => (response.ok ? response.arrayBuffer() : Promise.reject(new Error(String(response.status)))))
			.then(buffer => decodeImage(buffer))
			.then(image => {
				const decoded = decodeTerrarium(image);
				image.close();
				return decoded;
			})
			.catch(() => null);
	}
	cache.set(key, grid);
	while (cache.size > cacheSize) cache.delete(cache.keys().next().value as string);
	return grid;
}

self.onmessage = async (message: MessageEvent<Request | Settings | { runways: RunwayInput[] }>) => {
	if ("runways" in message.data) {
		setRunways(message.data.runways);
		return;
	}
	if ("cacheSize" in message.data) {
		cacheSize = message.data.cacheSize;
		return;
	}
	const { id, x, y, z, maxSource, template } = message.data;
	const ranges = sourceRanges(x, y, z, maxSource);
	const grids = await Promise.all(
		ranges.map(({ zs, x0, y0, x1, y1 }) => {
			const tiles: Promise<HeightGrid | null>[] = [];
			for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) tiles.push(source(template, zs, tx, ty));
			return Promise.all(tiles);
		}),
	);
	const { heights, width, rows, normals } = tileData(x, y, z, maxSource, ranges, grids);
	self.postMessage(
		{ id, heights, width, rows, normals },
		{ transfer: [heights.buffer, ...normals.map(level => level.buffer)] },
	);
};
