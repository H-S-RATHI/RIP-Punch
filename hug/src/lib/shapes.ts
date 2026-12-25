/* The hand and the heart, drawn once: pressed into the fur, shown as icons, and printed on share pictures.
   Units: the hand is about 154 tall and 117 wide around (0, 0), its palm; the heart about 120 wide. */
export const PALM = "M-34-14C-30-26 30-30 35-14C42 14 34 46 14 54C-4 58-24 54-32 36Z";
/* x1, y1, x2, y2, width: four fingers and a thumb */
export const FINGERS = [[-25, -20, -36, -68, 15], [-8, -26, -12, -88, 16], [10, -26, 14, -86, 16], [27, -18, 39, -62, 14], [-28, 26, -62, -4, 18]] as const;
export const HEART = "M0 52C-20 34-58 10-58-18C-58-38-43-50-28-50C-14-50-4-42 0-32C4-42 14-50 28-50C43-50 58-38 58-18C58 10 20 34 0 52Z";
export type Shape = "hand" | "heart";

let palm: Path2D | undefined, heart: Path2D | undefined;
type C2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/* size = height in px; turn in radians; flip = the other hand */
export function draw(c: C2D, shape: Shape, x: number, y: number, size: number, turn = 0, flip = false) {
  const k = size / (shape === "hand" ? 154 : 104);
  c.save();
  c.translate(x, y); c.rotate(turn); c.scale(flip ? -k : k, k);
  if (shape === "heart") c.fill((heart ??= new Path2D(HEART)));
  else {
    c.translate(0, 18); // so the whole print, not just the palm, is centred
    c.fill((palm ??= new Path2D(PALM)));
    c.lineCap = "round";
    for (const [a, b, d, e, w] of FINGERS) { c.lineWidth = w; c.beginPath(); c.moveTo(a, b); c.lineTo(d, e); c.stroke(); }
  }
  c.restore();
}
