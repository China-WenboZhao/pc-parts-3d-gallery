// Deterministic software renderer for the review's views, comparison sheets, close-ups and contact sheets:
// orthographic, perspective or photo-mapped camera, z-buffered flat-shaded triangles in the studio look below
// (STUDIO), textured where a material has a PNG texture, PNG output.
// Bytes are identical for identical input on every Node build: the PNG data is compressed by zlibDeflate below, not
// by node:zlib, whose output changes with the zlib library a Node build links (1.3.1 in Node 22, the system 1.2.12 in
// a Homebrew Node 26 give different bytes for the same pixels). Recreated crops and renders depend on it.

// The modes of a whole-part view, and the whole-part views of a part kind.
export const VIEW_MODES = ['beauty', 'geometry_only'];
export const PART_VIEWS = ['front', 'side', 'rear_io', 'underside_oblique', 'rear_stack', 'underside', 'grille'];
// The depth step, in mm, a geometry-only render outlines: a part 0.5 mm proud of the board shows.
export const EDGE_STEP_MM = 0.5;

// Directions in product coordinates, also used by the browser. A viewing face alone does not
// establish airflow. The AC end of a PSU is -Z in its exported assembly frame.
export function inspectionViews(kind) {
  const upright = ['psu', 'case'].includes(kind), vertical = [0, 1, 0], topUp = [0, 0, -1];
  const views = [];
  const add = (id, label, direction, up) => views.push({id, label, direction, up});
  const face = {gpu: 'Cooler face', motherboard: 'Board face', psu: 'DC panel', fan: 'Front face', case: 'Front panel'};
  add('front', face[kind] ?? 'Top face', upright ? [0, 0, 1] : vertical, upright ? vertical : topUp);
  add('side', 'Three-quarter', upright ? [-1, 0.45, 0.8] : [-0.6, 1, 0.15], upright ? vertical : topUp);
  if (kind === 'gpu' || kind === 'fan')
    add('underside_oblique', kind === 'gpu' ? 'Backplate three-quarter' : 'Underside three-quarter', [-0.36, -1, 0.42], [0, 0, 1]);
  const rear = {gpu: 'I/O bracket', motherboard: 'Rear I/O', case: 'Rear panel', psu: 'AC panel'};
  if (rear[kind]) add('rear_io', rear[kind], upright ? [0, 0, -1] : [-1, 0, 0], vertical);
  if (kind === 'motherboard') add('rear_stack', 'Rear I/O from an angle', [-1, 0.22, 0.18], vertical);
  if (kind === 'cooler') add('underside', 'Contact side', [0, -1, 0], [0, 0, 1]);
  if (kind === 'psu') add('grille', 'Fan side', [0, 1, 0], topUp);
  return views;
}
export const wholePartViews = kind => inspectionViews(kind).map(v => v.id);

// A zlib stream (RFC 1950) of one fixed-Huffman deflate block (RFC 1951), by a greedy LZ77 whose candidates are the
// previous pixel (distance 3), the pixel above (distance stride, when given) and the last place the next three bytes
// occurred. The same algorithm on the same bytes gives the same stream everywhere; flat renders compress well.
const LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DISTANCE_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DISTANCE_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const MAX_MATCH = 258, MAX_DISTANCE = 32768, HASH_BITS = 15;
const codeIndex = (bases, value) => {
  let i = bases.length - 1;
  while (bases[i] > value) i--;
  return i;
};

export function zlibDeflate(data, stride = 0) {
  const out = [0x78, 0x01];
  let bits = 0, count = 0;
  const put = (value, n) => {
    bits |= value << count;
    count += n;
    while (count >= 8) {
      out.push(bits & 0xff);
      bits >>>= 8;
      count -= 8;
    }
  };
  // A Huffman code goes most significant bit first.
  const code = (value, n) => {
    let reversed = 0;
    for (let k = 0; k < n; k++) reversed |= ((value >> k) & 1) << (n - 1 - k);
    put(reversed, n);
  };
  const literal = symbol => {
    if (symbol < 144) code(0x30 + symbol, 8);
    else if (symbol < 256) code(0x190 + symbol - 144, 9);
    else if (symbol < 280) code(symbol - 256, 7);
    else code(0xc0 + symbol - 280, 8);
  };
  put(1, 1);
  put(1, 2);
  const head = new Int32Array(1 << HASH_BITS).fill(-1);
  const hashAt = i => ((data[i] << 10) ^ (data[i + 1] << 5) ^ data[i + 2]) & ((1 << HASH_BITS) - 1);
  const matchLength = (i, distance) => {
    const limit = Math.min(MAX_MATCH, data.length - i);
    let n = 0;
    while (n < limit && data[i + n] === data[i + n - distance]) n++;
    return n;
  };
  let i = 0;
  while (i < data.length) {
    let best = 0, bestDistance = 0;
    if (i + 2 < data.length) {
      const last = head[hashAt(i)];
      for (const distance of [3, stride, last >= 0 ? i - last : 0]) {
        if (distance < 1 || distance > MAX_DISTANCE || distance > i) continue;
        const n = matchLength(i, distance);
        if (n > best) [best, bestDistance] = [n, distance];
      }
    }
    const step = best >= 3 ? best : 1;
    for (let k = i; k < i + step && k + 2 < data.length; k++) head[hashAt(k)] = k;
    if (best >= 3) {
      const l = codeIndex(LENGTH_BASE, best), d = codeIndex(DISTANCE_BASE, bestDistance);
      literal(257 + l);
      put(best - LENGTH_BASE[l], LENGTH_EXTRA[l]);
      code(d, 5);
      put(bestDistance - DISTANCE_BASE[d], DISTANCE_EXTRA[d]);
    } else literal(data[i]);
    i += step;
  }
  literal(256);
  if (count) out.push(bits & 0xff);
  let a = 1, b = 0;
  for (const byte of data) {
    a = (a + byte) % 65521;
    b = (b + a) % 65521;
  }
  out.push(b >>> 8, b & 0xff, a >>> 8, a & 0xff);
  return Buffer.from(out);
}

const crcTable = Array.from({length: 256}, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'latin1');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

// 8-bit RGB PNG from a width*height*3 pixel buffer.
export function encodePng(width, height, rgb) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) rgb.copy(raw, y * (width * 3 + 1) + 1, y * width * 3, (y + 1) * width * 3);
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([signature, chunk('IHDR', header), chunk('IDAT', zlibDeflate(raw, width * 3 + 1)), chunk('IEND', Buffer.alloc(0))]);
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
// Linear to sRGB, IEC 61966-2-1.
export const toSrgb = v => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const normalize = v => {
  const length = Math.hypot(v[0], v[1], v[2]);
  return length ? [v[0] / length, v[1] / length, v[2] / length] : [0, 0, 0];
};

const SRGB_TO_LINEAR = Float64Array.from({length: 256}, (_, i) => (i / 255 <= 0.04045 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));

// The look of a beauty render: a studio lit from the camera, as the product photos it is compared with are. STUDIO is
// an environment in camera space: radiance 1 on the camera's side, rising toward the upper left (toward, as [right, up,
// toward the camera]) by gradient, and back behind the part. Surfaces take their light and reflections from it as
// three.js's MeshStandardMaterial does: Lambert diffuse and the reflection weighted by Karis's environment BRDF. Each
// face is shaded relative to a face of its material toward the camera, so that face renders its albedo (the photo
// texture or the photo-sampled hex) in any finish, and faces that turn away shade by their finish. Highlights are
// compressed as Khronos PBR Neutral does, and the output is sRGB. A 'geometry_only' pass keeps a flat Lambert in one
// colour; 'unlit' draws the albedo as it is (img2threejs's albedo-unlit view). viewer/app.js lights its scene with the
// same studio.
export const STUDIO = Object.freeze({back: 0.3, gradient: 0.18, toward: normalize([-0.5, 0.6, 0])});
const clamp01 = v => Math.min(1, Math.max(0, v));
// The studio's radiance in direction d, for a camera looking back along view and the gradient along toward (unit
// vectors in one space): the sharp reflection at roughness 0, the irradiance a diffuse face takes at roughness 1
// (within 0.002 of the environment's).
export function studioRadiance(d, view, toward, roughness) {
  const {back, gradient} = STUDIO, front = dot(d, view), across = dot(d, toward);
  // A broad linear gradient has no sharp horizon to reflect across the blades. Its cosine-
  // weighted irradiance scales the directional term by exactly 2/3.
  const mid = (1 + back) / 2, directional = ((1 - back) / 2) * front + gradient * across;
  return mid + directional * (1 - roughness / 3);
}
// The studio as an equirectangular radiance map in camera space (+z toward the camera, +y up), in three.js's layout
// (u = atan2(z, x) / 2pi + 1/2, v = asin(y) / pi + 1/2, row 0 at v = 0), RGBA floats: viewer/app.js's environment.
export function studioEquirect(width = 128, height = 64) {
  const data = new Float32Array(width * height * 4);
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
    const lat = ((j + 0.5) / height - 0.5) * Math.PI, lon = ((i + 0.5) / width - 0.5) * 2 * Math.PI;
    const radiance = studioRadiance([Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon)], [0, 0, 1], STUDIO.toward, 0);
    data.set([radiance, radiance, radiance, 1], (j * width + i) * 4);
  }
  return {width, height, data};
}
// Khronos PBR Neutral (three.js NeutralToneMapping, r180), linear in, display-linear 0..1 out, without its offset for a
// dielectric's head-on reflection, which faceShade takes off.
export function neutralToneMap(rgb) {
  const start = 0.76, peak = Math.max(...rgb);
  if (peak < start) return rgb.map(v => Math.max(0, v));
  const top = 1 - (1 - start) ** 2 / (peak + 1 - 2 * start), g = 1 - 1 / (0.15 * (peak - top) + 1);
  return rgb.map(v => clamp01(((v * top) / peak) * (1 - g) + top * g));
}
// Karis, "Physically Based Shading on Mobile" (2014): the split-sum environment BRDF as scale A and bias B of F0.
function envBrdf(roughness, nDotV) {
  const r = [1 - roughness, -0.0275 * roughness + 0.0425, -0.572 * roughness + 1.04, 0.022 * roughness - 0.04];
  const a004 = Math.min(r[0] * r[0], 2 ** (-9.28 * nDotV)) * r[0] + r[1];
  return [-1.04 * a004 + r[2], 1.04 * a004 + r[3]];
}
// The shading of one flat face of base colour color, metalness m and roughness, relative to a face toward the camera:
// pixel = albedo * scale + bias (linear). A metal's edge reflection rises to its brightest base-colour channel, not to
// white, so a dark metal stays dark.
function faceShade(normal, view, toward, {metalness: m = 0, roughness = 0.68}, color) {
  const f90 = (1 - m) * (1 - 0.85 * roughness) + m * Math.max(...color);
  const shade = n => {
    const nDotV = Math.max(1e-4, dot(n, view)), [scaleA, biasB] = envBrdf(roughness, nDotV);
    const environment = studioRadiance(n.map((v, a) => 2 * nDotV * v - view[a]), view, toward, roughness);
    return {scale: (1 - m) * studioRadiance(n, view, toward, 1) + m * environment * scaleA, bias: environment * (0.04 * (1 - m) * scaleA + biasB * f90)};
  };
  const face = shade(normal), headOn = shade(view);
  return {scale: face.scale / headOn.scale, bias: Math.max(0, face.bias - headOn.bias)};
}

// camera: {projection: 'orthographic'|'perspective', position, target, up, orthographicScale (half height) | fov (degrees)}
//   or {projection: 'mapped', map: point -> [x px, y px, nearness], direction (the view direction), up}, which draws
//   through a photo's registration.
// triangles: [{vertices: [[x,y,z] x3], color: [r,g,b] linear in 0..1, material?: {metalness, roughness, image, unlit},
//   uvs?: 3 x [u, v]}]; images: image index -> {width, height, rgb} (sRGB bytes) for textured triangles.
// shading: 'studio' (default), 'unlit', or a uniform sRGB colour for a geometry-only pass (uniformColor). edges, for a
// geometry-only pass with no perspective: the depth step, in the triangles' units, past which the nearer surface's
// border is drawn dark, so a part shows on the board in an orthographic top or edge view, where their faces are lit alike.
// Returns {png, width, height, foreground: {pixels, minX, minY, maxX, maxY} | null}.
export function renderTriangles({triangles, camera, viewport, background = [1, 1, 1], uniformColor = null, shading = 'studio', images = new Map(), edges = 0, captureMask = false}) {
  const [width, height] = viewport;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) throw Error('Viewport must be two positive integers');
  const mapped = camera.projection === 'mapped';
  const forward = mapped ? normalize(camera.direction) : normalize(sub(camera.target, camera.position));
  const right = normalize(cross(forward, camera.up));
  const up = cross(right, forward);
  if (!dot(right, right)) throw Error('Camera up must not be parallel to the view direction');
  const aspect = width / height;
  const perspective = camera.projection === 'perspective';
  const tanHalf = perspective ? Math.tan((camera.fov * Math.PI) / 360) : 0;
  const toWorld = ([r, u, b]) => normalize([0, 1, 2].map(a => r * right[a] + u * up[a] - b * forward[a]));
  const light = toWorld([0.3, 0.5, 1]), toward = toWorld(STUDIO.toward);
  const depth = new Float64Array(width * height).fill(-Infinity);
  const rgb = Buffer.alloc(width * height * 3);
  for (let i = 0; i < width * height; i++) {
    rgb[i * 3] = Math.round(background[0] * 255);
    rgb[i * 3 + 1] = Math.round(background[1] * 255);
    rgb[i * 3 + 2] = Math.round(background[2] * 255);
  }
  const project = v => {
    if (mapped) {
      const [x, y, key] = camera.map(v);
      return {x, y, key};
    }
    const relative = sub(v, camera.position);
    const x = dot(relative, right), y = dot(relative, up), z = dot(relative, forward);
    if (perspective) {
      if (z <= 1e-6) return null;
      return {x: ((x / (z * tanHalf * aspect)) * 0.5 + 0.5) * width, y: (0.5 - (y / (z * tanHalf)) * 0.5) * height, key: 1 / z};
    }
    return {x: ((x / (camera.orthographicScale * aspect)) * 0.5 + 0.5) * width, y: (0.5 - (y / camera.orthographicScale) * 0.5) * height, key: -z};
  };
  // A material colour is linear (glTF baseColorFactor, three.js colours), so a shaded value is encoded to sRGB for
  // the PNG. The uniform colour of a geometry-only view is already sRGB.
  const encode = linear => (shading === 'unlit' ? linear.map(clamp01) : neutralToneMap(linear)).map(v => Math.round(toSrgb(v) * 255));
  // glTF BLEND materials (e.g. glass) draw back to front over the opaque depth buffer.
  const translucent = triangles.filter(t => t.material?.opacity < 1);
  let ordered = triangles;
  if (translucent.length) {
    const distanceKey = t => t.vertices.reduce((sum, v) => sum + (project(v)?.key ?? -Infinity), 0);
    const sorted = translucent.map(t => ({t, key: distanceKey(t)})).sort((a,b) => a.key - b.key);
    ordered = triangles.filter(t => !(t.material?.opacity < 1)).concat(sorted.map(entry => entry.t));
  }
  const displayedDepth = translucent.length ? depth.slice() : depth;
  // Give a shared screen-space edge to one triangle. Without this rule a glass quad's
  // diagonal is blended twice, even though the two triangles form a single surface.
  const ownsEdge = (a,b,area) => area < 0 ? ownsEdge(b,a,-area) : a.y < b.y || (a.y === b.y && a.x < b.x);
  for (const triangle of ordered) {
    const alpha = triangle.material?.opacity ?? 1;
    if (alpha <= 0) continue;
    const [a, b, c] = triangle.vertices.map(project);
    if (!a || !b || !c) continue;
    const area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    if (Math.abs(area) < 1e-12) continue;
    let normal = normalize(cross(sub(triangle.vertices[1], triangle.vertices[0]), sub(triangle.vertices[2], triangle.vertices[0])));
    if (dot(normal, forward) > 0) normal = normal.map(n => -n);
    const material = triangle.material ?? {}, image = triangle.uvs && material.image !== null && material.image !== undefined ? images.get(material.image) : null;
    const centre = [0, 1, 2].map(k => (triangle.vertices[0][k] + triangle.vertices[1][k] + triangle.vertices[2][k]) / 3);
    const view = perspective ? normalize(sub(camera.position, centre)) : forward.map(v => -v);
    const {scale, bias} = uniformColor || shading === 'unlit' || material.unlit ? {scale: 1, bias: 0} : faceShade(normal, view, toward, material, triangle.color);
    const flat = uniformColor ? uniformColor.map(v => Math.round(clamp01(v * (0.3 + 0.7 * Math.max(0, dot(normal, light)))) * 255)) : encode(triangle.color.map(v => v * scale + bias));
    const minX = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x))), maxX = Math.min(width - 1, Math.ceil(Math.max(a.x, b.x, c.x)));
    const minY = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y))), maxY = Math.min(height - 1, Math.ceil(Math.max(a.y, b.y, c.y)));
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const px = x + 0.5, py = y + 0.5;
        const w0 = ((b.x - px) * (c.y - py) - (b.y - py) * (c.x - px)) / area;
        const w1 = ((c.x - px) * (a.y - py) - (c.y - py) * (a.x - px)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        if (alpha < 1 && ((w0 < 1e-10 && !ownsEdge(b,c,area)) || (w1 < 1e-10 && !ownsEdge(c,a,area)) || (w2 < 1e-10 && !ownsEdge(a,b,area)))) continue;
        const key = w0 * a.key + w1 * b.key + w2 * c.key;
        const index = y * width + x;
        if (key <= depth[index]) continue;
        if (alpha >= 1) depth[index] = key;
        displayedDepth[index] = Math.max(key, displayedDepth[index]);
        let color = flat;
        if (image && !uniformColor) {
          // The texel at the interpolated UV (perspective-correct), nearest, times the base colour.
          const q = perspective ? [w0 * a.key, w1 * b.key, w2 * c.key] : [w0, w1, w2], sum = q[0] + q[1] + q[2], uv = [0, 1].map(k => (q[0] * triangle.uvs[0][k] + q[1] * triangle.uvs[1][k] + q[2] * triangle.uvs[2][k]) / sum);
          const tx = Math.min(image.width - 1, Math.max(0, Math.floor(uv[0] * image.width))), ty = Math.min(image.height - 1, Math.max(0, Math.floor(uv[1] * image.height))), t = (ty * image.width + tx) * 3;
          color = encode([0, 1, 2].map(k => SRGB_TO_LINEAR[image.rgb[t + k]] * triangle.color[k] * scale + bias));
        }
        if (alpha < 1) {
          for (let k = 0; k < 3; k++) rgb[index * 3 + k] = Math.round(color[k] * alpha + rgb[index * 3 + k] * (1 - alpha));
        } else {
          rgb[index * 3] = color[0];
          rgb[index * 3 + 1] = color[1];
          rgb[index * 3 + 2] = color[2];
        }
      }
    }
  }
  if (uniformColor && edges > 0 && !perspective) {
    const border = [];
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const d = depth[y * width + x];
      if (d !== -Infinity && [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]].some(([u, v]) => u >= 0 && v >= 0 && u < width && v < height && depth[v * width + u] < d - edges)) border.push(y * width + x);
    }
    for (const i of border) for (let c = 0; c < 3; c++) rgb[i * 3 + c] = Math.round(rgb[i * 3 + c] * 0.35);
  }
  const mask = captureMask ? new Uint8Array(width * height) : null;
  let pixels = 0, fMinX = width, fMinY = height, fMaxX = -1, fMaxY = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (displayedDepth[y * width + x] === -Infinity) continue;
    if (mask) mask[y * width + x] = 1;
    pixels++;
    fMinX = Math.min(fMinX, x); fMaxX = Math.max(fMaxX, x);
    fMinY = Math.min(fMinY, y); fMaxY = Math.max(fMaxY, y);
  }
  const foreground = pixels ? {pixels, minX: fMinX, minY: fMinY, maxX: fMaxX, maxY: fMaxY} : null;
  return {png: encodePng(width, height, rgb), rgb, width, height, foreground, ...(mask && {mask})};
}

// Whole-part comparison views in the board frame (+Y the top-face normal, the top edge at z = 0, the rear edge at
// x = 0), set up like the usual product photos. 'front' looks straight down on the top face with the top edge at the
// top of the image; 'side' is a perspective three-quarter view from above the rear edge; 'rear_io' looks at the rear
// edge from outside. Each view has a 'beauty' pass in material colours and a colourless 'geometry_only' pass.
export function partViews({triangles, views, kind, frameBounds, viewport = [1024, 1024], images = new Map()}) {
  if (!triangles.length) throw Error('Nothing to render');
  for (const view of views) if (!PART_VIEWS.includes(view)) throw Error('Unknown whole-part view ' + view + '; use ' + PART_VIEWS.join(', '));
  const points = triangles.flatMap(t => t.vertices);
  const min = [0, 1, 2].map(a => points.reduce((m, p) => Math.min(m, p[a]), Infinity));
  const max = [0, 1, 2].map(a => points.reduce((m, p) => Math.max(m, p[a]), -Infinity));
  const center = [0, 1, 2].map(a => (min[a] + max[a]) / 2);
  const radius = Math.max(1e-9, Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2);
  const fit = (direction, cameraUp) => {
    const f = normalize(direction.map(v => -v)), r = normalize(cross(f, cameraUp)), u = cross(r, f);
    const halfWidth = points.reduce((m, p) => Math.max(m, Math.abs(dot(sub(p, center), r))), 0);
    const halfHeight = points.reduce((m, p) => Math.max(m, Math.abs(dot(sub(p, center), u))), 0);
    return Math.max(halfHeight, halfWidth / (viewport[0] / viewport[1])) * 1.05;
  };
  const at = (direction, distance) => center.map((c, a) => c + normalize(direction)[a] * distance);
  // Explicit callers can request any standard view even without a category.
  const definitions = new Map(['gpu', 'psu', 'cooler', 'motherboard', kind].flatMap(inspectionViews).map(v => [v.id, v]));
  const cameras = {};
  for (const view of views) {
    const {direction, up} = definitions.get(view);
    if (kind === 'fan' && frameBounds && view !== 'front') {
      // Keep one whole view of the fixed wiring. Fit the inspection views to the housing.
      const {min, max} = frameBounds, corners = [];
      for (const x of [min[0], max[0]]) for (const y of [min[1], max[1]]) for (const z of [min[2], max[2]]) corners.push([x, y, z]);
      cameras[view] = framing(corners, direction, up, viewport, 0.11);
      continue;
    }
    cameras[view] = view === 'side'
      ? {projection: 'perspective', position: at(direction, (radius * 1.1) / Math.tan(Math.PI / 12)), target: center, up, fov: 30}
      : {projection: 'orthographic', position: at(direction, radius * 4), target: center, up, orthographicScale: fit(direction, up)};
  }
  return views.flatMap(view => VIEW_MODES.map(mode => {
    const image = renderTriangles({triangles, camera: cameras[view], viewport, images, uniformColor: mode === 'geometry_only' ? GEOMETRY_GREY : null, edges: EDGE_STEP_MM});
    return {view, mode, camera: cameras[view], viewport, png: image.png};
  }));
}
export const GEOMETRY_GREY = [0.7, 0.7, 0.72];

// An orthographic camera on points from direction (toward the camera), up as given, framing them with padding: the
// img2threejs material views' visible-footprint crop (padding 0.12).
export function framing(points, direction, up, viewport, padding = 0.12) {
  const box = [0, 1, 2].map(a => points.reduce(([lo, hi], p) => [Math.min(lo, p[a]), Math.max(hi, p[a])], [Infinity, -Infinity]));
  const center = box.map(([lo, hi]) => (lo + hi) / 2), radius = Math.max(1e-9, Math.hypot(...box.map(([lo, hi]) => hi - lo)) / 2);
  const f = normalize(direction.map(v => -v)), r = normalize(cross(f, up)), u = cross(r, f);
  const half = axis => points.reduce((m, p) => Math.max(m, Math.abs(dot(sub(p, center), axis))), 0);
  const scale = Math.max(half(u), half(r) / (viewport[0] / viewport[1]), 1e-6) * (1 + padding);
  return {projection: 'orthographic', position: center.map((c, a) => c + normalize(direction)[a] * radius * 4), target: center, up, orthographicScale: scale};
}
