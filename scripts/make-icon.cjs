// アプリのアイコンを assets/ に描き出す。リポジトリのルートで `node scripts/make-icon.cjs` を実行する
/* global Buffer */

const CanvasKit = require("canvaskit-wasm");
const fs = require("fs");
const path = require("path");

/** fukami のアイコンを描く。中心の、くっきりした白い円（ピントの合った所）と、外へ向かって、ぼけていく輪（深み） */
function draw(ck, size, { background, scale = 1, mono = false }) {
  const surface = ck.MakeSurface(size, size);
  const c = surface.getCanvas();
  if (background) {
    const p = new ck.Paint();
    p.setShader(ck.Shader.MakeLinearGradient([0, 0], [0, size], [ck.parseColorString("#1d1d20"), ck.parseColorString("#050506")], null, ck.TileMode.Clamp));
    c.drawRect([0, 0, size, size], p);
    p.delete();
  }
  const k = (size / 1024) * scale;
  const cx = size / 2;
  const cy = size / 2;
  const white = (a) => ck.Color(255, 255, 255, a);
  // 外へ向かって、ぼけていく輪
  const rings = [
    { r: 400, w: 34, blur: 22, a: 0.16 },
    { r: 300, w: 34, blur: 12, a: 0.3 },
    { r: 210, w: 30, blur: 5, a: 0.55 },
  ];
  for (const ring of rings) {
    const p = new ck.Paint();
    p.setAntiAlias(true);
    p.setStyle(ck.PaintStyle.Stroke);
    p.setStrokeWidth(ring.w * k);
    p.setColor(white(mono ? 1 : ring.a));
    if (mono) p.setAlphaf(Math.min(1, ring.a * 1.6));
    p.setMaskFilter(ck.MaskFilter.MakeBlur(ck.BlurStyle.Normal, ring.blur * k, true));
    c.drawCircle(cx, cy, ring.r * k, p);
    p.delete();
  }
  // 中心：ピントの合った円
  const p = new ck.Paint();
  p.setAntiAlias(true);
  p.setShader(ck.Shader.MakeLinearGradient([0, cy - 110 * k], [0, cy + 110 * k], [ck.parseColorString("#ffffff"), ck.parseColorString(mono ? "#ffffff" : "#c9ccd2")], null, ck.TileMode.Clamp));
  c.drawCircle(cx, cy, 110 * k, p);
  p.delete();
  const img = surface.makeImageSnapshot();
  const bytes = img.encodeToBytes(ck.ImageFormat.PNG);
  surface.delete();
  return Buffer.from(bytes);
}

CanvasKit().then((ck) => {
  const out = (name, buf) => fs.writeFileSync(path.join("assets", name), buf);
  out("icon.png", draw(ck, 1024, { background: true }));
  out("splash-icon.png", draw(ck, 1024, { background: false }));
  // Android：前景は、安全域（中央の 66%）に収める
  out("android-icon-foreground.png", draw(ck, 512, { background: false, scale: 0.66 }));
  out("android-icon-monochrome.png", draw(ck, 432, { background: false, scale: 0.66, mono: true }));
  const bg = ck.MakeSurface(512, 512);
  const p = new ck.Paint();
  p.setShader(ck.Shader.MakeLinearGradient([0, 0], [0, 512], [ck.parseColorString("#1d1d20"), ck.parseColorString("#050506")], null, ck.TileMode.Clamp));
  bg.getCanvas().drawRect([0, 0, 512, 512], p);
  out("android-icon-background.png", Buffer.from(bg.makeImageSnapshot().encodeToBytes(ck.ImageFormat.PNG)));
  console.log("done");
});
