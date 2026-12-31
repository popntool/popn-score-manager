// Drawing helpers shared by the generated share images.
export const FONT = 'system-ui,-apple-system,"Segoe UI","Noto Sans JP",sans-serif';

export function roundedRect(ctx, x, y, w, h, radius, fill, stroke = null, lineWidth = 2) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
}

export function canvasToBlob(canvas, type = "image/png", quality = undefined) {
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("画像を作成できませんでした。"))), type, quality),
  );
}
