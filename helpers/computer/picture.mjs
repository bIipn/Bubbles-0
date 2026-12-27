// Makes a screen's raw pixels into a JPEG that is small enough to send around,
// with the mouse pointer drawn on it, which a raw picture leaves out.
import { createRequire } from "node:module";

const jpeg = createRequire(import.meta.url)("jpeg-js");

/** An arrow, the way every system draws one. X is black, o is white. */
const ARROW = ["X", "XX", "XoX", "XooX", "XoooX", "XooooX", "XoooooX", "XooooooX", "XoooooooX", "XooooooooX", "XoooooXXXXX", "XooXooX", "XoXXooX", "XX  XooX", "X   XooX", "     XX"];

/** Blue, green, red, unused: that is the order screens keep their pixels in. */
export function toJpeg({ pixels, width, height, stride }, most, pointer, quality = 72) {
  const scale = Math.min(1, most / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const out = Buffer.allocUnsafe(w * h * 4);
  // Every pixel of the small picture is the average of the ones it stands for, so small text stays readable.
  for (let y = 0; y < h; y++) {
    const top = Math.floor((y * height) / h);
    const bottom = Math.max(top + 1, Math.floor(((y + 1) * height) / h));
    for (let x = 0; x < w; x++) {
      const left = Math.floor((x * width) / w);
      const right = Math.max(left + 1, Math.floor(((x + 1) * width) / w));
      let r = 0;
      let g = 0;
      let b = 0;
      for (let sy = top; sy < bottom; sy++) {
        for (let at = sy * stride + left * 4, end = sy * stride + right * 4; at < end; at += 4) {
          b += pixels[at];
          g += pixels[at + 1];
          r += pixels[at + 2];
        }
      }
      const n = (bottom - top) * (right - left);
      const at = (y * w + x) * 4;
      out[at] = r / n;
      out[at + 1] = g / n;
      out[at + 2] = b / n;
      out[at + 3] = 255;
    }
  }
  if (pointer) {
    const [px, py] = [Math.round((pointer.x * w) / width), Math.round((pointer.y * h) / height)];
    for (const [dy, row] of ARROW.entries()) {
      for (const [dx, c] of [...row].entries()) {
        const [x, y] = [px + dx, py + dy];
        if (c === " " || x < 0 || y < 0 || x >= w || y >= h) continue;
        out.fill(c === "X" ? 0 : 255, (y * w + x) * 4, (y * w + x) * 4 + 3);
      }
    }
  }
  return { jpeg: jpeg.encode({ data: out, width: w, height: h }, quality).data, width: w, height: h };
}
