import { ImageFormat, PaintStyle, Skia, StrokeCap, StrokeJoin } from "@shopify/react-native-skia";
import { useMemo } from "react";
import { Image, PixelRatio } from "react-native";

/**
 * 丸いボタンの中に描く線のアイコン。24×24 の中に、太さ1.8の線で描く。
 * 形は camera-app-ui-template の icons.js と同じ（docs/ui.md）
 */

type Shape =
  | { d: string; fill?: boolean }
  | { c: [number, number, number]; dash?: [number, number] }
  | { r: [number, number, number, number, number] };

const frame: Shape = { r: [4, 4, 16, 16, 2] };

const SHAPES = {
  close: [{ d: "M6 6l12 12M18 6L6 18" }],
  back: [{ d: "M14.5 5l-7 7 7 7" }],
  check: [{ d: "M5 12.5l4.5 4.5L19 7.5" }],
  sliders: [{ d: "M4 7h9M17 7h3M4 17h3M11 17h9" }, { c: [15, 7, 2] }, { c: [9, 17, 2] }],
  settings: [{ c: [12, 12, 3] }, { d: "M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8" }],
  filters: [{ c: [12, 8.5, 5] }, { c: [8.5, 14.5, 5] }, { c: [15.5, 14.5, 5] }],
  flip: [{ d: "M4 10a8 8 0 0 1 14.5-3.5M20 14a8 8 0 0 1-14.5 3.5" }, { d: "M19 3v4h-4M5 21v-4h4" }],
  lock: [{ r: [5, 10.5, 14, 10, 2] }, { d: "M8 10.5V8a4 4 0 0 1 8 0v2.5" }],
  library: [{ r: [3.5, 6.5, 14, 13, 2] }, { d: "M7 4h11.5A2 2 0 0 1 20.5 6v11" }, { d: "M4 17l4-3.5 3 2.5 2.5-2 4 3.5" }],
  timer: [{ c: [12, 13, 8] }, { d: "M12 9v4l2 2M10 3h4" }],
  flash: [{ d: "M13 3L6 13h5l-1 8 7-10h-5l1-8z" }],
  aspect: [{ r: [4, 5, 16, 14, 2] }, { d: "M4 10h16M11 10v9" }],
  guideThirds: [frame, { d: "M9.3 4v16M14.7 4v16M4 9.3h16M4 14.7h16" }],
  guideGolden: [frame, { d: "M10.1 4v16M13.9 4v16M4 10.1h16M4 13.9h16" }],
  guideDiagonal: [frame, { d: "M4.6 4.6l14.8 14.8M19.4 4.6L4.6 19.4" }],
  guideCenter: [frame, { d: "M12 4v16M4 12h16" }],
  none: [{ c: [12, 12, 8.5] }, { d: "M6 6l12 12" }],
  image: [{ r: [3.5, 5, 17, 14, 2] }, { c: [9, 10, 1.6] }, { d: "M4 17l5-4.5 4 3.5 3-2.5 4 3.5" }],
  contrast: [{ c: [12, 12, 8.5] }, { d: "M12 3.5a8.5 8.5 0 0 1 0 17z", fill: true }],
  aperture: [{ c: [12, 12, 9] }, { d: "M12 3l3 8M21 12l-8 3M12 21l-3-8M3 12l8-3M5.6 5.6l7.4 4M18.4 18.4l-7.4-4" }],
  blur: [{ c: [8, 9, 4] }, { c: [16.5, 8, 2.5] }, { c: [14, 16.5, 3.5] }],
  range: [{ d: "M4 12h16M7.5 8.5L4 12l3.5 3.5M16.5 8.5L20 12l-3.5 3.5" }, { d: "M12 5v2M12 17v2" }],
  exposure: [{ d: "M4 8h6M7 5v6M14 19h6M19 4L5 20" }],
  temperature: [{ d: "M10 14.5V5a2 2 0 0 1 4 0v9.5a4 4 0 1 1-4 0z" }, { d: "M12 10v6" }],
  tint: [{ c: [12, 12, 8.5] }, { d: "M12 3.5V12l7.4 4.2M12 12l-7.4 4.2" }],
  saturation: [{ d: "M12 3.5c3 3.6 6 7 6 10.5a6 6 0 0 1-12 0c0-3.5 3-6.9 6-10.5z" }, { d: "M12 20a6 6 0 0 0 6-6H6a6 6 0 0 0 6 6z", fill: true }],
  fade: [{ c: [12, 12, 8.5], dash: [2.5, 3] }, { c: [12, 12, 3.5] }],
  shadow: [{ d: "M19 14.5A7.5 7.5 0 1 1 9.5 5a6 6 0 0 0 9.5 9.5z" }],
  shadowHue: [{ d: "M15.5 15A6.5 6.5 0 1 1 7.5 6.5a5 5 0 0 0 8 8.5z" }, { c: [18, 18, 3] }, { d: "M18 15v3l2.6 1.5" }],
  highlight: [{ c: [12, 12, 3.5] }, { d: "M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8" }],
  highlightHue: [
    { c: [9.5, 9.5, 3] },
    { d: "M9.5 3v1.8M9.5 14.2V16M3 9.5h1.8M14.2 9.5H16M4.9 4.9l1.3 1.3M12.8 12.8l.6.6M4.9 14.1l1.3-1.3M12.8 6.2l1.3-1.3" },
    { c: [18, 18, 3] },
    { d: "M18 15v3l2.6 1.5" },
  ],
} satisfies Record<string, Shape[]>;

export type IconName = keyof typeof SHAPES;

const STROKE = 1.8;

export interface IconProps {
  name: IconName;
  color: string;
  /** 一辺の長さ（px）。既定は22 */
  size?: number;
}

/**
 * アイコンを CPU のラスタライザ（Skia.Surface.Make）で画面の実画素（1:1）に合わせて描いて PNG にキャッシュする。
 * iOS の Metal（Canvas）は MSAA なしで細い曲線パスがギザつきやすく、
 * また実画素より大きく作って縮小させると ImageIO のサムネイル変換が走ってぼやけるため、画面の倍率ちょうどの実画素で描く
 */
const iconCache = new Map<string, string>();

function renderIconUri(name: IconName, color: string, size: number, scale: number): string | null {
  const px = Math.max(1, Math.round(size * scale));
  const key = `${name}|${color}|${px}`;
  const cached = iconCache.get(key);
  if (cached) return cached;

  const surface = Skia.Surface.Make(px, px);
  if (!surface) return null;
  const paint = Skia.Paint();
  let snapshot: ReturnType<typeof surface.makeImageSnapshot> | null = null;
  try {
    const canvas = surface.getCanvas();
    canvas.clear(Skia.Color("transparent"));
    canvas.scale(px / 24, px / 24);
    paint.setAntiAlias(true);
    paint.setColor(Skia.Color(color));
    paint.setStrokeCap(StrokeCap.Round);
    paint.setStrokeJoin(StrokeJoin.Round);
    paint.setStrokeWidth(STROKE);

    for (const shape of SHAPES[name] as Shape[]) {
      if ("d" in shape) {
        const path = Skia.Path.MakeFromSVGString(shape.d);
        if (!path) continue;
        try {
          paint.setStyle(shape.fill ? PaintStyle.Fill : PaintStyle.Stroke);
          paint.setPathEffect(null);
          canvas.drawPath(path, paint);
        } finally {
          path.dispose();
        }
      } else if ("c" in shape) {
        const [cx, cy, r] = shape.c;
        paint.setStyle(PaintStyle.Stroke);
        const dash = shape.dash ? Skia.PathEffect.MakeDash([shape.dash[0], shape.dash[1]], 0) : null;
        try {
          paint.setPathEffect(dash);
          canvas.drawCircle(cx, cy, r, paint);
        } finally {
          paint.setPathEffect(null);
          dash?.dispose();
        }
      } else {
        const [x, y, w, h, rx] = shape.r;
        paint.setStyle(PaintStyle.Stroke);
        paint.setPathEffect(null);
        canvas.drawRRect(Skia.RRectXY(Skia.XYWHRect(x, y, w, h), rx, rx), paint);
      }
    }
    surface.flush();
    snapshot = surface.makeImageSnapshot();
    const uri = `data:image/png;base64,${snapshot.encodeToBase64(ImageFormat.PNG, 100)}`;
    iconCache.set(key, uri);
    return uri;
  } finally {
    snapshot?.dispose();
    paint.dispose();
    surface.dispose();
  }
}

/** アイコン。触れない（押すのは、それを包むボタン） */
export function Icon({ name, color, size = 22 }: IconProps) {
  const scale = Math.max(2, PixelRatio.get());
  const uri = useMemo(() => renderIconUri(name, color, size, scale), [name, color, size, scale]);
  if (!uri) return null;
  return <Image source={{ uri, width: size, height: size, scale }} style={{ width: size, height: size }} fadeDuration={0} resizeMode="contain" pointerEvents="none" />;
}
