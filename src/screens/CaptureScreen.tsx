import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Platform, Pressable, StyleSheet, Text, View, type GestureResponderEvent } from "react-native";

import FukamiDepth, {
  DepthCameraView,
  type CameraFrameEvent,
  type CameraPosition,
  type CameraStatusEvent,
  type FlashMode,
  type DepthCameraViewRef,
  type LoadedPhoto,
} from "../../modules/fukami-depth";
import { Capsule } from "../components/Capsule";
import { ControlButton } from "../components/ControlButton";
import { FanMenu } from "../components/FanMenu";
import { GridGuide } from "../components/GridGuide";
import { OptionRow } from "../components/OptionRow";
import { Reveal, SwapButton } from "../components/Reveal";
import { Shutter } from "../components/Shutter";
import { Spinner } from "../components/Spinner";
import { type ToastMessage, ToastView, useToast } from "../components/Toast";
import { TiltProvider, Upright } from "../components/Upright";
import type { IconName } from "../components/Icon";
import { aspectRatio, type CaptureAspect, cropCentered, fitInside, isInRect, nextZoom, pointAfterZoom, pointInBox, resolveFlash, shotCropRatio, type TimerOption, timerSeconds, zoomLabel } from "../features/captureAspect";
import { type GuideId, GUIDES, guideFromChoice, NO_GUIDE_ID } from "../features/composition";
import { editLookChips } from "../features/lookChoices";
import { NO_LOOK_ID, lookName, viewfinderLut, warmViewfinderLuts } from "../features/viewfinderLook";
import { cropRatio, lookPresets } from "../lut";
import { latestPhotoUriAsync, pickPhotoUri, saveCaptureToLibrary, trackSave } from "../features/photo";
import { useStageTheme } from "../theme/stage";
import { useStageLayout } from "../theme/useStageLayout";

/** 仕上げる画面を開くのに渡すもの。読み込み（load）を待たずに渡し、仕上げる画面で待つ */
export interface OpenPhoto {
  /** 読み込みが終わるまで見せる絵。撮った普通の写真か、選んだ写真の場所 */
  placeholderUri: string;
  /** placeholderUri の絵のうち、仕上がる写真に残る範囲の、幅 ÷ 高さ。省くと絵の全体 */
  placeholderRatio?: number;
  /** RAWの現像と深度の取り出し。時間がかかる */
  load: Promise<LoadedPhoto>;
  /** 撮る画面で写りを選んだときだけ渡す。仕上げる画面の最初の写りにする */
  lookId?: string;
  /** 仕上げる画面を開いたときに出すお知らせ（RAWで撮れなかったときなど） */
  notice?: ToastMessage;
  /** 開いた後で決まるお知らせ（RAWを保存できなかったときなど）。出すものがなければ undefined で終わる */
  lateNotice?: Promise<ToastMessage | undefined>;
}

export interface CaptureScreenProps {
  /** false の間は、仕上げる画面の裏に隠れている。カメラを止め、戻ったら（true になったら）すぐ動かす */
  active: boolean;
  /** 前に撮る画面で選んでいた写り。撮り直しても、選んだ写りのままにする */
  initialLookId?: string;
  onOpen: (open: OpenPhoto) => void;
}

/**
 * ファインダーの範囲。画面と同じ向き（横長の画面なら横長）の、撮る縦横比の枠を箱に収め、さらに選んだフィルターが切り出す比で切る。
 * 映像は枠いっぱいに、真ん中を残して映るので（resizeAspectFill）、撮った写真を同じ比で真ん中から切ると同じ範囲になる
 */
function viewfinderRect(box: { width: number; height: number }, landscape: boolean, aspect: CaptureAspect, lookId: string | null) {
  const full = { left: 0, top: 0, width: box.width, height: box.height };
  const ratio = aspectRatio(aspect);
  return cropCentered(fitInside(full, landscape ? ratio : 1 / ratio), cropRatio(lookPresets.find((p) => p.id === lookId)?.effects.crop ?? null));
}

/**
 * ファインダーの枠を、切り出しが変わるとき、バネで滑らかに広げ縮めする。
 * 最初の1回と、画面が回ったとき（base が変わったとき）は、動かさずに合わせる
 */
function useAnimatedRect(target: { left: number; top: number; width: number; height: number }, base: string) {
  const [values] = useState(() => ({
    left: new Animated.Value(0),
    top: new Animated.Value(0),
    width: new Animated.Value(0),
    height: new Animated.Value(0),
  }));
  const placed = useRef<string | null>(null);
  const { left, top, width, height } = target;
  useEffect(() => {
    if (width === 0 || height === 0) return;
    const next = { left, top, width, height };
    if (placed.current !== base) {
      placed.current = base;
      for (const key of Object.keys(next) as (keyof typeof next)[]) values[key].setValue(next[key]);
      return;
    }
    // 4つの値を同じバネで動かし、左右に広がるときも、中心を保ったまま滑らかに変わる。大きさが変わる間は、重ねる絵も追う
    const animations = (Object.keys(next) as (keyof typeof next)[]).map((key) =>
      Animated.spring(values[key], { toValue: next[key], useNativeDriver: false, damping: 26, stiffness: 260, mass: 1 }),
    );
    Animated.parallel(animations).start();
    return () => animations.forEach((a) => a.stop());
  }, [left, top, width, height, values, base]);
  return { position: "absolute" as const, ...values };
}

type CameraState =
  | { status: "starting" }
  | {
      status: "ready";
      /** 触った場所にピントや露出を合わせられるか */
      pointOfInterest: boolean;
      /** 選べる表示の倍率 */
      zoomOptions: number[];
      /** 選べるフラッシュ */
      flashModes: FlashMode[];
    }
  | { status: "error"; message: string };

/** 触った所に出す輪の直径と、固定しないときに輪を消すまでの時間（ミリ秒） */
const FOCUS_RING = 52;
const FOCUS_RING_MS = 1500;
/** この長さ（ミリ秒）押し続けると、ピントと露出を固定する */
const LOCK_PRESS_MS = 500;

/** 構図の線の選択肢。名前（日本語）は読み上げに使い、ボタンにはアイコンを出す */
const GUIDE_ICONS: Record<GuideId | typeof NO_GUIDE_ID, IconName> = {
  thirds: "guideThirds",
  golden: "guideGolden",
  diagonal: "guideDiagonal",
  center: "guideCenter",
  none: "none",
};
const guideOptions = [
  ...GUIDES.map((g) => ({ value: g.id as string, accessibilityLabel: g.name, icon: GUIDE_ICONS[g.id] })),
  { value: NO_GUIDE_ID, accessibilityLabel: "なし", icon: GUIDE_ICONS.none },
];

/** 設定（右上の歯車）の道具：タイマー、フラッシュ、縦横比（docs/capture.md） */
type Tool = "timer" | "flash" | "aspect";
interface ToolValues {
  timer: TimerOption;
  flash: FlashMode;
  aspect: CaptureAspect;
}
const TOOLS: { value: Tool; accessibilityLabel: string; icon: IconName; options: { value: string; label: string; accessibilityLabel: string }[] }[] = [
  {
    value: "timer",
    accessibilityLabel: "タイマー",
    icon: "timer",
    options: [
      { value: "off", label: "Off", accessibilityLabel: "タイマーなし" },
      { value: "3", label: "3s", accessibilityLabel: "3秒" },
      { value: "10", label: "10s", accessibilityLabel: "10秒" },
    ],
  },
  {
    value: "flash",
    accessibilityLabel: "フラッシュ",
    icon: "flash",
    options: [
      { value: "off", label: "Off", accessibilityLabel: "フラッシュなし" },
      { value: "auto", label: "Auto", accessibilityLabel: "自動" },
      { value: "on", label: "On", accessibilityLabel: "常に光らせる" },
    ],
  },
  {
    value: "aspect",
    accessibilityLabel: "縦横比",
    icon: "aspect",
    options: ["4:3", "16:9", "2:1", "1:1"].map((r) => ({ value: r, label: r, accessibilityLabel: r })),
  },
];
type Mode = "default" | "settings" | "presets";

/**
 * 撮るか、ライブラリから選ぶ画面。並びは camera-app-ui-template と同じ（docs/ui.md）：
 * 右上の小さな文字、ファインダー、上の列、下の列、シャッターの列。横の画面では、ファインダーの右に操作を並べる
 */
export function CaptureScreen({ active, initialLookId, onOpen }: CaptureScreenProps) {
  const theme = useStageTheme();
  const layout = useStageLayout();
  const cameraRef = useRef<DepthCameraViewRef>(null);
  const [camera, setCamera] = useState<CameraState>({ status: "starting" });
  const [busy, setBusy] = useState<"capture" | "pick" | null>(null);
  const { toast, show, hide } = useToast();
  // RAWで撮れなかったときの、最後に知らせた理由（以後は普通の写真で撮る）。同じ理由を、撮るたびに知らせないため
  const rawSkipped = useRef<string | null>(null);
  // 今、撮る画面が前に出ているか（仕上げる画面が閉じているか）。後から届く知らせを、どちらの画面で出すかを決める
  const activeRef = useRef(active);
  useEffect(() => {
    activeRef.current = active;
  }, [active]);
  // 長押しで、ピントと露出を固定しているか（docs/capture.md）
  const [status, setStatus] = useState<CameraStatusEvent | null>(null);
  // ファインダーに当てる写り。選ぶまでは null で、何も当てない（docs/capture.md）
  const [lookId, setLookId] = useState<string | null>(initialLookId ?? null);
  const lut = useMemo(() => viewfinderLut(lookId ?? NO_LOOK_ID), [lookId]);
  // 構図の線。null は線なし。最初は三分割
  const [guide, setGuide] = useState<GuideId | null>(GUIDES[0].id);
  const [guideOpen, setGuideOpen] = useState(false);
  const [mode, setMode] = useState<Mode>("default");
  // ズーム（表示の倍率）と、カメラの向き
  const [zoom, setZoom] = useState(1);
  const [facing, setFacing] = useState<CameraPosition>("back");
  const [tool, setTool] = useState<Tool>("aspect");
  const [toolValues, setToolValues] = useState<ToolValues>({ timer: "off", flash: "off", aspect: "4:3" });
  const { aspect } = toolValues;
  // タイマーの残りの秒数。数えていないときは null。数えている間にシャッターを押すと、やめる
  const [countdown, setCountdown] = useState<number | null>(null);
  // ファインダーの箱の大きさ。切り出すフィルターで、映す範囲を決めるのに使う
  const [box, setBox] = useState({ width: 0, height: 0 });
  // カメラの映像の形と、端末の傾き。カメラを開くまでは null
  const [cameraFrame, setCameraFrame] = useState<CameraFrameEvent | null>(null);
  // 画面と映像で、縦長・横長が食い違っているか（開いた折りたたみの iPhone）
  const across = cameraFrame !== null && cameraFrame.ratio >= 1 !== layout.landscape;
  // 輪を出す所。ファインダーの箱の左上から測る
  const [focusMark, setFocusMark] = useState<{ x: number; y: number; locked: boolean } | null>(null);
  const hasCamera = Platform.OS === "ios";
  // 写真のライブラリの、いちばん新しい写真。「写真から選ぶ」のサムネイルにする。撮る画面を開くたびに読み直す
  const [latestUri, setLatestUri] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    // 隠れている間は読まない。仕上げる画面から戻ったときに、保存した写真を含めて読み直す
    if (!active) return;
    latestPhotoUriAsync().then((uri) => {
      if (alive) setLatestUri(uri);
    });
    return () => {
      alive = false;
    };
  }, [active]);
  // すべてのフィルターのLUTを、画面が落ち着いてから先に作っておく（選んだときに待たない）
  useEffect(() => warmViewfinderLuts(800), []);

  // 隠れたら、数えているタイマーをやめる（描く途中で、前の active と比べて戻す）
  const [wasActive, setWasActive] = useState(active);
  if (wasActive !== active) {
    setWasActive(active);
    if (!active) setCountdown(null);
  }

  useEffect(() => {
    if (!focusMark || focusMark.locked) return;
    const timer = setTimeout(() => setFocusMark(null), FOCUS_RING_MS);
    return () => clearTimeout(timer);
  }, [focusMark]);

  // 構図の線を選んでいる間は、ほかの操作を暗くし、押せなくする
  const [dim] = useState(() => new Animated.Value(1));
  useEffect(() => {
    Animated.timing(dim, { toValue: guideOpen ? 0.25 : 1, duration: 220, useNativeDriver: true }).start();
  }, [guideOpen, dim]);

  const locked = status?.locked ?? false;
  const shotRect = viewfinderRect(box, layout.landscape, aspect, lookId);
  // 映している枠を、枠の左上から測ったもの。触った所（lastFocus）の座標に使う
  const frameRect = { ...shotRect, left: 0, top: 0 };
  const canFocus = camera.status === "ready" && camera.pointOfInterest;
  // 最後に合わせた所。ロックのボタンは、ここで固定し、外す
  const lastFocus = useRef<{ x: number; y: number } | null>(null);

  function focusAtPoint(x: number, y: number, lock: boolean) {
    lastFocus.current = { x, y };
    setFocusMark({ ...pointInBox(shotRect, x, y), locked: lock });
    cameraRef.current?.focusAtAsync(x, y, lock).catch(() => {
      // カメラが閉じている間などは合わせられない。次に触ったときにやり直せばよい
    });
  }

  // 触ったらそこに合わせ、長押しなら合わせた後で固定する
  function focusAt(e: GestureResponderEvent, lock: boolean) {
    focusAtPoint(e.nativeEvent.locationX, e.nativeEvent.locationY, lock);
  }

  // 倍率を変える。映像の中の被写体の位置も変わるので、輪と、最後に合わせた所を、同じ被写体の所へ動かす
  function changeZoom() {
    const next = nextZoom(zoom, zoomOptions);
    const scale = next / zoom;
    setZoom(next);
    setFocusMark((mark) => mark && { ...mark, ...pointAfterZoom(shotRect, mark, scale) });
    if (lastFocus.current) lastFocus.current = pointAfterZoom(frameRect, lastFocus.current, scale);
  }

  // ロックのボタン：固定していなければ、最後に合わせた所（まだないか、拡大して枠の外に出ていれば、映している枠の真ん中）で固定する。固定していれば外す。
  // 座標は、触ったときと同じく、映している枠（切り出すフィルターでは、箱より小さい）の左上から測る
  function toggleLock() {
    const last = lastFocus.current;
    const p = last && isInRect(frameRect, last) ? last : { x: frameRect.width / 2, y: frameRect.height / 2 };
    focusAtPoint(p.x, p.y, !locked);
  }

  // 撮るか選ぶまでを待ち、読み込み（RAWの現像、深度の取り出し）は待たずに、仕上げる画面を開く
  async function run(what: "capture" | "pick", task: () => Promise<Omit<OpenPhoto, "lookId"> | null>) {
    setBusy(what);
    hide();
    try {
      const next = await task();
      if (next) onOpen({ ...next, lookId: lookId ?? undefined });
    } catch (e) {
      show({ tone: "danger", title: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(null);
    }
  }

  const capture = () =>
    run("capture", async () => {
      const shot = await cameraRef.current?.takePictureAsync();
      if (!shot) return null;
      // RAWで撮れたときは、RAWを現像した写真を元にし、普通の写真からは深度だけを取る（docs/raw.md）
      const rawUri = shot.rawUri;
      const save = (uri: string) =>
        saveCaptureToLibrary(uri).then(
          () => undefined,
          (e: unknown): ToastMessage => ({ tone: "danger", title: "Couldn’t save the capture to Photos", detail: e instanceof Error ? e.message : String(e) }),
        );
      // ファインダーの枠と同じ比で、読み込んだ写真と深度を、真ん中から切る（撮った時の縦横比と画面の向きを使う）
      const cropToFrame = async (photo: LoadedPhoto) => {
        const ratio = shotCropRatio(photo, aspect, across);
        if (ratio === null) return photo;
        const cropped = await FukamiDepth.cropPhotoAsync(photo, ratio);
        // 切っても、RAWのハイライトの範囲（docs/raw.md）は変わらないので、引き継ぐ
        return photo.highlight ? { ...cropped, highlight: photo.highlight } : cropped;
      };
      const shotSize = shot.width && shot.height ? { width: shot.width, height: shot.height } : null;
      const shotRatio = shotSize ? shotCropRatio(shotSize, aspect, across) : null;
      // 撮った1枚は、仕上げて保存するかどうかに関わらず、撮った時点で写真のライブラリに残す。
      // 保存できなくても、撮った1枚は仕上げられるように、知らせるだけで続ける。知らせは、上に重なる仕上げる画面で出す（lateNotice）
      // 読み込みの後の片付けでファイルが消えないように、保存も待つ
      let saved: Promise<ToastMessage | undefined>;
      let load: Promise<LoadedPhoto>;
      if (rawUri) {
        // 現像がRAWのファイルを消すので、保存を待ってから現像する
        saved = trackSave(save(rawUri));
        load = saved.then(() => FukamiDepth.loadRawPhotoAsync(rawUri, shot.uri)).then(cropToFrame);
      } else {
        // 切るときは、ファインダーで見えていた範囲を残す。切れなかったときは、撮ったままの写真を残す
        const file = shotRatio === null ? Promise.resolve(shot.uri) : FukamiDepth.cropCaptureAsync(shot.uri, shotRatio).catch(() => shot.uri);
        saved = trackSave(file.then(save));
        load = Promise.all([FukamiDepth.loadPhotoAsync(shot.uri), saved]).then(([photo]) => cropToFrame(photo));
      }
      // 保存の結果が出る前に仕上げる画面を閉じていたら、ここ（撮る画面）で知らせる。最新の写真のサムネイルも読み直す
      saved.then((late) => {
        if (!activeRef.current) return;
        if (late) show(late);
        else latestPhotoUriAsync().then(setLatestUri);
      });
      if (__DEV__) {
        // 実機で、どの深度をどの大きさで使えたかを確かめるため（docs/depth.md）
        load.then((loaded) => console.log("[fukami] depth", loaded.depth ?? "なし"), () => {});
      }
      const skipped = shot.rawSkipped ? (shot.rawSkippedReason ?? "unknown reason") : null;
      // RAWで撮れなかったときは、理由が変わったときだけ、仕上げる画面で知らせる
      const notice: ToastMessage | undefined =
        skipped !== null && skipped !== rawSkipped.current
          ? {
              tone: "info",
              title: "This iPhone can’t keep depth in RAW",
              detail: `To keep depth, the photo starts from the image the iPhone processed (${skipped}).`,
            }
          : undefined;
      rawSkipped.current = skipped;
      // 読み込みが終わるまで見せる絵も、撮る縦横比で切った範囲だけにする（ファインダーと構図が変わらないように）
      const placeholderRatio = shotSize ? (shotRatio ?? shotSize.width / shotSize.height) : undefined;
      return { placeholderUri: shot.uri, placeholderRatio, load, notice, lateNotice: saved };
    });

  const cameraBlocked = !hasCamera || camera.status !== "ready";
  const captureRef = useRef(capture);
  useEffect(() => {
    captureRef.current = capture;
  });

  // タイマーを数え、0 になったら撮る。1秒ずつ減らす
  useEffect(() => {
    if (countdown === null || cameraBlocked) return;
    const timer = setTimeout(() => {
      if (countdown <= 1) {
        setCountdown(null);
        captureRef.current();
      } else {
        setCountdown(countdown - 1);
      }
    }, 1000);
    return () => clearTimeout(timer);
  }, [countdown, cameraBlocked]);

  // シャッター：タイマーがあれば数え始め、数えている間にもう一度押すとやめる
  function shutter() {
    if (countdown !== null) {
      setCountdown(null);
      return;
    }
    const seconds = timerSeconds(toolValues.timer);
    if (seconds > 0) setCountdown(seconds);
    else capture();
  }

  // カメラの向きを変える。つなぎ直す間は撮れないので、届くまで準備中にする。倍率は 1× に戻す
  function flip() {
    setFacing((p) => (p === "back" ? "front" : "back"));
    setZoom(1);
    setStatus(null);
    setFocusMark(null);
    lastFocus.current = null;
    setCamera({ status: "starting" });
  }

  const pick = () =>
    run("pick", async () => {
      const uri = await pickPhotoUri();
      return uri ? { placeholderUri: uri, load: FukamiDepth.loadPhotoAsync(uri) } : null;
    });
  const frameBase = `${box.width}x${box.height}:${across}`;
  const frame = useAnimatedRect(shotRect, frameBase);
  // フィルターや縦横比で映す枠が変わったら、前に合わせた所は枠の中の同じ場所を指さないので、忘れる
  useEffect(() => {
    lastFocus.current = null;
  }, [lookId, aspect, frameBase]);
  // 画面が回ったときと、映像の大きさごと変わる縦横比の切り替え（across のとき）では、輪が被写体からずれるので消す（固定そのものは残る）
  const nextMarkBase = across ? `${frameBase}:${aspect}` : frameBase;
  const [markBase, setMarkBase] = useState(nextMarkBase);
  if (markBase !== nextMarkBase) {
    setMarkBase(nextMarkBase);
    setFocusMark(null);
  }
  const zoomOptions = camera.status === "ready" ? camera.zoomOptions : [1];
  const flashModes = camera.status === "ready" ? camera.flashModes : null;
  // iPhoneのカメラと同じく、カメラを切り替えてもフラッシュの選びを引き継ぎ、受け付けないカメラの間だけ Off として扱う
  const effectiveFlash: FlashMode =
    !hasCamera || camera.status === "error" ? "off" : flashModes ? resolveFlash(toolValues.flash, flashModes) : toolValues.flash;
  const shownLook = lookId && lookId !== NO_LOOK_ID ? lookName(lookId) : "";

  return (
    // 縦の画面では下の安全域を除かず、下の列を画面の下端まで広げる（シャッターの上下の余白を、画面の下端までで測って、そろえるため）。
    // 画面が回っても部品の並びは変えない（変えると、カメラの部品が作り直される）
    <TiltProvider tilt={cameraFrame?.tilt ?? 0}>
      <View style={[layout.root, { backgroundColor: theme.stage.background }]}>
        {/* 右上の小さな文字：選んでいるフィルターの名前 */}
        <View style={layout.status}>
          <Text style={{ color: theme.control.muted, fontSize: theme.control.statusSize, fontWeight: theme.fontWeight.semibold }}>{shownLook}</Text>
        </View>

        {/* ファインダー。枠の縦横比は、縦の画面で 3:4、横の画面で 4:3。切り出すフィルターでは、その範囲だけを映し、外を黒帯にする */}
        <Animated.View
          style={{
            ...layout.slot,
            overflow: "hidden",
            borderRadius: theme.viewfinder.radius,
            backgroundColor: theme.control.surface,
            opacity: dim,
          }}
          pointerEvents={guideOpen ? "none" : "auto"}
          onLayout={(e) => setBox({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
        >
          <Animated.View style={frame}>
            {hasCamera ? (
              <DepthCameraView
                ref={cameraRef}
                style={StyleSheet.absoluteFill}
                active={active}
                facing={facing}
                zoom={zoom}
                flash={effectiveFlash}
                onCameraReady={({ nativeEvent }) => {
                  // 切り替え前のカメラから遅れて届いた通知は無視する
                  if (nativeEvent.facing !== facing) return;
                  // カメラを開き直すと、RAWで撮れなかった記録はネイティブ側で消えるので、こちらの記録も戻す
                  rawSkipped.current = null;
                  setCamera({
                    status: "ready",
                    pointOfInterest: nativeEvent.pointOfInterest,
                    zoomOptions: nativeEvent.zoomOptions,
                    flashModes: nativeEvent.flashModes,
                  });
                  // つないだカメラで選べない倍率なら、1× に戻す
                  if (!nativeEvent.zoomOptions.includes(zoom)) setZoom(1);
                }}
                viewfinderLut={lut}
                onCameraFrame={({ nativeEvent }) => setCameraFrame(nativeEvent)}
                onCameraStatus={({ nativeEvent }) => setStatus(nativeEvent)}
                onCameraError={({ nativeEvent }) => {
                  setCountdown(null);
                  setCamera({ status: "error", message: nativeEvent.message });
                }}
              />
            ) : null}
            {hasCamera && guide ? <GridGuide guide={guide} /> : null}
            {canFocus ? (
              <Pressable
                style={StyleSheet.absoluteFill}
                accessibilityRole="button"
                accessibilityLabel="ファインダー"
                accessibilityHint="触るとそこにピントと露出を合わせ、長押しで固定します"
                delayLongPress={LOCK_PRESS_MS}
                onPress={(e) => focusAt(e, false)}
                onLongPress={(e) => focusAt(e, true)}
              />
            ) : null}
          </Animated.View>
          {/* 合わせた所の輪。縦横比を変えて枠が動いても被写体からずれないように、枠ではなく箱に置く。枠の外に出たら出さない */}
          {focusMark && isInRect(shotRect, focusMark) ? (
            <View
              pointerEvents="none"
              style={[
                styles.ring,
                {
                  left: focusMark.x - FOCUS_RING / 2,
                  top: focusMark.y - FOCUS_RING / 2,
                  width: FOCUS_RING,
                  height: FOCUS_RING,
                  borderRadius: theme.radius.full,
                  borderColor: theme.control.foreground,
                },
              ]}
            />
          ) : null}
          {/* 撮れないときと、カメラを開けなかったときは、ファインダーの場所に理由を出す */}
          {!hasCamera || camera.status === "error" ? (
            <View style={[StyleSheet.absoluteFill, styles.center, { padding: theme.spacing.l, gap: theme.spacing.s }]}>
              <Text style={{ color: theme.control.foreground, fontSize: theme.control.labelSize, fontWeight: theme.fontWeight.semibold, textAlign: "center" }}>
                {hasCamera ? "Couldn’t open the camera" : "Capture isn’t available on this device yet"}
              </Text>
              <Text style={{ color: theme.control.muted, fontSize: theme.control.labelSize, textAlign: "center" }}>
                {hasCamera && camera.status === "error" ? camera.message : "You can still apply filters to photos from your library."}
              </Text>
            </View>
          ) : null}
          {hasCamera && camera.status === "starting" ? (
            <View style={[StyleSheet.absoluteFill, styles.center]} pointerEvents="none">
              <Spinner />
            </View>
          ) : null}
          {countdown !== null ? (
            <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center]}>
              <Upright>
                <Text accessibilityLiveRegion="assertive" style={{ color: theme.control.foreground, fontSize: theme.control.countdownSize, fontWeight: theme.fontWeight.semibold }}>
                  {countdown}
                </Text>
              </Upright>
            </View>
          ) : null}
          <View pointerEvents="none" style={[styles.overlayBottom, { bottom: theme.spacing.s }]}>
            {locked ? <Capsule>AE/AF Lock</Capsule> : null}
          </View>
        </Animated.View>

        {/* 構図の線を選んでいる間は、外を触ると閉じる */}
        {guideOpen ? <Pressable accessibilityLabel="構図の線を閉じる" style={StyleSheet.absoluteFill} onPress={() => setGuideOpen(false)} /> : null}

        <View pointerEvents="box-none" style={layout.controls}>
          {/* 上の列：各メニューを重ねて出し入れし、開くときも閉じるときも滑らかに動かす */}
          <View pointerEvents="box-none" style={[styles.contextRow, { height: theme.control.rowHeight, marginTop: theme.spacing.l }]}>
            <Reveal visible={mode === "default"} keepMounted style={[StyleSheet.absoluteFill, styles.contextLeft, { paddingHorizontal: layout.sidePadding }]}>
              <FanMenu
                options={guideOptions}
                value={guide ?? NO_GUIDE_ID}
                open={guideOpen}
                onOpenChange={setGuideOpen}
                onChange={(id) => setGuide(guideFromChoice(id))}
                active={guide !== null}
                accessibilityLabel="構図の線"
                disabled={!hasCamera}
              />
            </Reveal>
            <Reveal visible={mode === "presets"} style={[StyleSheet.absoluteFill, styles.center]}>
              <OptionRow
                items={editLookChips.map((c) => ({ value: c.id, label: c.short, accessibilityLabel: c.name, ring: theme.control.rings[c.kind] }))}
                value={lookId ?? NO_LOOK_ID}
                onChange={setLookId}
                accessibilityLabel="フィルター"
              />
            </Reveal>
            {TOOLS.map((t) => (
              <Reveal
              key={t.value}
              visible={mode === "settings" && tool === t.value}
              // 幅の狭い横の画面では、閉じるボタンと重ならないように、1つ上の行に出す
              style={[layout.landscape ? { position: "absolute", left: 0, right: 0, height: theme.control.rowHeight, bottom: theme.control.rowHeight + theme.spacing.s } : StyleSheet.absoluteFill, styles.center]}
            >
                <OptionRow
                  // フラッシュは、カメラが光らせられないもの（フラッシュのないカメラなど）を押せなくする
                  items={
                    t.value === "flash"
                      ? t.options.map((o) => ({
                          ...o,
                          disabled: o.value !== "off" && (!hasCamera || camera.status === "error" || (flashModes !== null && !flashModes.includes(o.value as FlashMode))),
                        }))
                      : t.options
                  }
                  value={t.value === "flash" ? effectiveFlash : toolValues[t.value]}
                  onChange={(v) => setToolValues((s) => ({ ...s, [t.value]: v }))}
                  accessibilityLabel={t.accessibilityLabel}
                />
              </Reveal>
            ))}
            {/* 閉じるボタンは、設定を開いたボタンと同じ右に置き、回しながら入れ替える */}
            <Reveal visible={mode !== "presets"} keepMounted style={[StyleSheet.absoluteFill, styles.contextRight, { paddingHorizontal: layout.sidePadding }]}>
              <Animated.View style={{ opacity: dim }} pointerEvents={guideOpen ? "none" : "auto"}>
                <SwapButton
                  active={mode === "settings"}
                  size={theme.control.sm}
                  primary={<ControlButton icon="settings" accessibilityLabel="設定" onPress={() => setMode("settings")} />}
                  secondary={<ControlButton icon="close" accessibilityLabel="閉じる" onPress={() => setMode("default")} />}
                />
              </Animated.View>
            </Reveal>
          </View>

          {/* 下の列 */}
          <Animated.View style={[styles.optionRow, { height: theme.control.rowHeight, marginTop: theme.spacing.s, opacity: dim }]} pointerEvents={guideOpen ? "none" : "auto"}>
            <Reveal visible={mode !== "settings"} keepMounted style={[StyleSheet.absoluteFill, styles.center]}>
              <View style={[styles.row, { gap: theme.control.rowGap }]}>
                <SwapButton
                  active={mode === "presets"}
                  size={theme.control.sm}
                  primary={<ControlButton icon="filters" accessibilityLabel="フィルター" onPress={() => setMode("presets")} disabled={!hasCamera} />}
                  secondary={<ControlButton icon="close" accessibilityLabel="閉じる" onPress={() => setMode("default")} />}
                />
                <ControlButton
                  label={zoomLabel(zoom)}
                  accessibilityLabel="ズーム"
                  onPress={changeZoom}
                  disabled={cameraBlocked || zoomOptions.length < 2}
                />
                <ControlButton
                  icon="flip"
                  accessibilityLabel="カメラを切り替える"
                  selected={facing === "front"}
                  onPress={flip}
                  disabled={cameraBlocked || busy !== null || countdown !== null}
                />
              </View>
            </Reveal>
            <Reveal visible={mode === "settings"} style={[StyleSheet.absoluteFill, styles.center]}>
              <OptionRow items={TOOLS} value={tool} onChange={setTool} accessibilityLabel="設定" />
            </Reveal>
          </Animated.View>

          {/* シャッターの列：写真から選ぶ、シャッター、AE/AF ロック。下の余白は、ホームバーの分を下回らない */}
          <Animated.View
            style={[
              styles.captureRow,
              // 横の画面では、下の余白は画面全体で空けてある
              layout.landscape
                ? { height: theme.shutterSize + theme.spacing.m * 2, paddingHorizontal: layout.sidePadding }
                : { flex: 1, minHeight: layout.bottomHeight, paddingHorizontal: theme.spacing.ll * 2, paddingBottom: layout.bottomInset },
              { opacity: dim },
            ]}
            pointerEvents={guideOpen ? "none" : "auto"}
          >
            <ControlButton
              size="md"
              thumbnailUri={latestUri}
              icon={latestUri ? undefined : "library"}
              accessibilityLabel="写真から選ぶ"
              onPress={pick}
              disabled={busy !== null || countdown !== null}
              pending={busy === "pick"}
            />
            <Shutter onPress={shutter} disabled={cameraBlocked || busy !== null} pending={busy === "capture"} />
            <ControlButton
              size="md"
              icon="lock"
              accessibilityLabel="AE/AFロック"
              selected={locked}
              onPress={toggleLock}
              disabled={!canFocus || busy !== null}
            />
          </Animated.View>
        </View>
        <ToastView toast={toast} onHide={hide} />
      </View>
    </TiltProvider>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center" },
  contextRow: { justifyContent: "center" },
  contextLeft: { flexDirection: "row", alignItems: "center", justifyContent: "flex-start" },
  contextRight: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end" },
  optionRow: { justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "center" },
  overlayBottom: { position: "absolute", left: 0, right: 0, alignItems: "center", gap: 8 },
  ring: { position: "absolute", borderWidth: 1.5 },
  captureRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
});
