export function canvasToBlob(canvas, type = "image/png", quality = undefined) {
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("画像を作成できませんでした。"))), type, quality),
  );
}
