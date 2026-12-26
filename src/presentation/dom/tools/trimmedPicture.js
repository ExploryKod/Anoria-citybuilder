/** Pictures of the kits without the empty space around what they draw: a tent holds 78 of the 512 pixels of its picture, and looks tiny in a card that shows it whole. */

/** The least opaque a pixel must be to belong to the drawing (0 to 255). */
const OPAQUE_FROM = 8;

/**
 * The rectangle of the pixels that are drawn.
 * @param {ArrayLike<number>} rgba @param {number} width @param {number} height
 * @returns {{ x: number, y: number, width: number, height: number }}
 */
export function drawnBounds(rgba, width, height) {
  let [left, top, right, bottom] = [width, height, -1, -1];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (rgba[(y * width + x) * 4 + 3] < OPAQUE_FROM) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = y;
    }
  }
  if (right < 0) throw new Error('[picture] nothing is drawn in it');
  return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

async function trim(url) {
  const whole = new Image();
  whole.src = url;
  await whole.decode();
  const canvas = document.createElement('canvas');
  canvas.width = whole.naturalWidth;
  canvas.height = whole.naturalHeight;
  const pen = canvas.getContext('2d', { willReadFrequently: true });
  pen.drawImage(whole, 0, 0);
  const { x, y, width, height } = drawnBounds(pen.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
  canvas.width = width;
  canvas.height = height;
  pen.drawImage(whole, -x, -y);
  return { src: canvas.toDataURL(), width, height };
}

/** @type {Map<string, ReturnType<typeof trim>>} */
const trimmed = new Map();

/** The picture cut to what it draws, with its size in pixels; cut once. @param {string} url a picture of the game @returns {Promise<{ src: string, width: number, height: number }>} */
export function trimmedPicture(url) {
  if (!trimmed.has(url)) trimmed.set(url, trim(url));
  return trimmed.get(url);
}
