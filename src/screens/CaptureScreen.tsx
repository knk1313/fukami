import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Platform, Pressable, StyleSheet, useWindowDimensions, View, type GestureResponderEvent } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import FukamiDepth, {
  DepthCameraView,
  type CameraStatusEvent,
  type DepthCameraViewRef,
  type LoadedPhoto,
  type RawFormat,
} from "../../modules/fukami-depth";
import { Capsule } from "../components/Capsule";
import { GlassIconSurface } from "../components/GlassButton";
import { GridGuide } from "../components/GridGuide";
import { LibraryButton } from "../components/LibraryButton";
import { PullDownMenu } from "../components/PullDownMenu";
import { Shutter } from "../components/Shutter";
import { Text } from "../components/Text";
import { type ToastMessage, ToastView, useToast } from "../components/Toast";
import { cameraChoices } from "../features/cameraChoices";
import { type GuideId, GUIDES, guideChoices, guideFromChoice, NO_GUIDE_ID } from "../features/composition";
import { NO_LOOK_ID, NO_LOOK_NAME, viewfinderLut, warmViewfinderLuts } from "../features/viewfinderLook";
import { cropRatio, lookPresets } from "../lut";
import { latestPhotoUriAsync, pickPhotoUri } from "../features/photo";
import { useStageTheme } from "../theme/stage";

/** 仕上げる画面を開くのに渡すもの。読み込み（load）を待たずに渡し、仕上げる画面で待つ */
export interface OpenPhoto {
  /** 読み込みが終わるまで見せる絵。撮った普通の写真か、選んだ写真の場所 */
  placeholderUri: string;
  /** RAWの現像と深度の取り出し。時間がかかる */
  load: Promise<LoadedPhoto>;
  /** 撮る画面で写りを選んだときだけ渡す。仕上げる画面の最初の写りにする */
  lookId?: string;
  /** 仕上げる画面を開いたときに出すお知らせ（RAWで撮れなかったときなど） */
  notice?: ToastMessage;
}

export interface CaptureScreenProps {
  /** false の間は、仕上げる画面の裏に隠れている。カメラを止め、戻ったら（true になったら）すぐ動かす */
  active: boolean;
  /** 前に撮る画面で選んでいた写り。撮り直しても、選んだ写りのままにする */
  initialLookId?: string;
  onOpen: (open: OpenPhoto) => void;
}

/**
 * ファインダーの範囲。選んだフィルターが切り出す比（長い辺 ÷ 短い辺）なら、その縦長の四角を、箱の中に収まる最大の大きさで真ん中に置く。
 * 余った所は黒帯になる。切り出さないときは、箱いっぱい。向きは、アプリが縦向きだけなので、縦長で決める
 */
function viewfinderRect(box: { width: number; height: number }, lookId: string | null) {
  const ratio = cropRatio(lookPresets.find((p) => p.id === lookId)?.effects.crop ?? null);
  if (ratio === null) return { left: 0, top: 0, width: box.width, height: box.height };
  const height = Math.min(box.height, box.width * ratio);
  const width = height / ratio;
  return { left: (box.width - width) / 2, top: (box.height - height) / 2, width, height };
}

/** ファインダーの枠を、切り出しが変わるとき、バネで滑らかに広げ縮めする。最初の1回は、動かさずに合わせる */
function useAnimatedRect(target: { left: number; top: number; width: number; height: number }) {
  const [values] = useState(() => ({
    left: new Animated.Value(0),
    top: new Animated.Value(0),
    width: new Animated.Value(0),
    height: new Animated.Value(0),
  }));
  const placed = useRef(false);
  const { left, top, width, height } = target;
  useEffect(() => {
    if (width === 0 || height === 0) return;
    const next = { left, top, width, height };
    if (!placed.current) {
      placed.current = true;
      for (const key of Object.keys(next) as (keyof typeof next)[]) values[key].setValue(next[key]);
      return;
    }
    // 4つの値を同じバネで動かし、左右に広がるときも、中心を保ったまま滑らかに変わる。大きさが変わる間は、重ねる絵も追う
    const animations = (Object.keys(next) as (keyof typeof next)[]).map((key) =>
      Animated.spring(values[key], { toValue: next[key], useNativeDriver: false, damping: 26, stiffness: 260, mass: 1 }),
    );
    Animated.parallel(animations).start();
    return () => animations.forEach((a) => a.stop());
  }, [left, top, width, height, values]);
  return { position: "absolute" as const, ...values };
}

type CameraState =
  | { status: "starting" }
  | {
      status: "ready";
      depthSupported: boolean;
      rawFormat: RawFormat;
      /** 触った場所にピントや露出を合わせられるか */
      pointOfInterest: boolean;
      /** ファインダーに写りを当てられるか */
      lutSupported: boolean;
    }
  | { status: "error"; message: string };

/** 触った所に出す輪の直径と、固定しないときに輪を消すまでの時間（ミリ秒） */
const FOCUS_RING = 64;
const FOCUS_RING_MS = 1500;
/** この長さ（ミリ秒）押し続けると、ピントと露出を固定する */
const LOCK_PRESS_MS = 500;

/** 撮るか、ライブラリから選ぶ画面。ファインダーを角の丸い枠に収め、下にシャッターを置く */
export function CaptureScreen({ active, initialLookId, onOpen }: CaptureScreenProps) {
  const theme = useStageTheme();
  const insets = useSafeAreaInsets();
  const cameraRef = useRef<DepthCameraViewRef>(null);
  const [camera, setCamera] = useState<CameraState>({ status: "starting" });
  const [busy, setBusy] = useState<"capture" | "pick" | null>(null);
  const { toast, show, hide } = useToast();
  const sampleToast = useRef(0);
  // RAWで撮れなかったときの、最後に知らせた理由（以後は普通の写真で撮る）。同じ理由を、撮るたびに知らせないため
  const rawSkipped = useRef<string | null>(null);
  // 長押しで、ピントと露出を固定しているか（docs/capture.md）
  const [status, setStatus] = useState<CameraStatusEvent | null>(null);
  // ファインダーに当てる写り。選ぶまでは null で、何も当てない（docs/capture.md）
  const [lookId, setLookId] = useState<string | null>(initialLookId ?? null);
  const lut = useMemo(() => viewfinderLut(lookId ?? NO_LOOK_ID), [lookId]);
  // 構図の線。null は線なし。最初は三分割
  const [guide, setGuide] = useState<GuideId | null>(GUIDES[0].id);
  // 触った所に出す輪。固定したときは消さずに残す
  // ファインダーの箱の大きさ。切り出すフィルターで、映す範囲を決めるのに使う
  const [box, setBox] = useState({ width: 0, height: 0 });
  const { width: windowWidth } = useWindowDimensions();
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
  useEffect(() => {
    const timer = setTimeout(warmViewfinderLuts, 800);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!focusMark || focusMark.locked) return;
    const timer = setTimeout(() => setFocusMark(null), FOCUS_RING_MS);
    return () => clearTimeout(timer);
  }, [focusMark]);

  const locked = status?.locked ?? false;

  // 触ったらそこに合わせ、長押しなら合わせた後で固定する。調整を開いているときは、閉じるだけにする
  function focusAt(e: GestureResponderEvent, lock: boolean) {
    const { locationX: x, locationY: y } = e.nativeEvent;
    setFocusMark({ x, y, locked: lock });
    cameraRef.current?.focusAtAsync(x, y, lock).catch(() => {
      // カメラが閉じている間などは合わせられない。次に触ったときにやり直せばよい
    });
  }

  // 撮るか選ぶまでを待ち、読み込み（RAWの現像、深度の取り出し）は待たずに、仕上げる画面を開く
  async function run(kind: "capture" | "pick", task: () => Promise<Omit<OpenPhoto, "lookId"> | null>) {
    setBusy(kind);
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
      const load = shot.rawUri ? FukamiDepth.loadRawPhotoAsync(shot.rawUri, shot.uri) : FukamiDepth.loadPhotoAsync(shot.uri);
      if (__DEV__) {
        // 実機で、どの深度をどの大きさで使えたかを確かめるため（docs/depth.md）
        load.then((loaded) => console.log("[fukami] depth", loaded.depth ?? "なし"), () => {});
      }
      const skipped = shot.rawSkipped ? (shot.rawSkippedReason ?? "理由は分かりません") : null;
      // RAWで撮れなかったときは、理由が変わったときだけ、仕上げる画面で知らせる
      const notice: ToastMessage | undefined =
        skipped !== null && skipped !== rawSkipped.current
          ? {
              tone: "info",
              title: "この機種では、深度を残したままRAWで撮れませんでした",
              detail: `深度を残すために、iPhoneが仕上げた写真を元にしています（${skipped}）。`,
            }
          : undefined;
      rawSkipped.current = skipped;
      return { placeholderUri: shot.uri, load, notice };
    });

  const pick = () =>
    run("pick", async () => {
      const uri = await pickPhotoUri();
      return uri ? { placeholderUri: uri, load: FukamiDepth.loadPhotoAsync(uri) } : null;
    });
  // 状態のお知らせは、画面に居座らせず、変わったときだけトーストで出す
  const cameraError = camera.status === "error" ? camera.message : null;
  useEffect(() => {
    if (cameraError) show({ tone: "danger", title: cameraError });
  }, [cameraError, show]);
  const lookKey = lookId ?? NO_LOOK_ID;
  const frame = useAnimatedRect(viewfinderRect(box, lookId));

  return (
    // 下の安全域は除かず、下の列を画面の下端まで広げる（シャッターの上下の余白を、画面の下端までで測って、そろえるため）
    <SafeAreaView edges={["top", "left", "right"]} style={[styles.fill, { backgroundColor: theme.stage.background }]}>
      {/* 上の列：構図の線の選択（アイコンで開くプルダウン）と、写りの選択。どちらも、仕上げる画面と同じプルダウンにする */}
      <View style={[styles.bar, { paddingHorizontal: theme.spacing.m }]}>
        {/* ボタンを左に寄せ、横に広げない。広がると、メニューが開く起点がアイコンの真ん中からずれる */}
        <View style={{ width: theme.hitSize, alignItems: "flex-start" }}>
          {hasCamera ? (
            // 構図の線は、写りと同じプルダウンで選ぶ。ボタンは、線のアイコンだけにする
            <PullDownMenu
              choices={guideChoices}
              value={guide ?? NO_GUIDE_ID}
              onChange={(id) => setGuide(guideFromChoice(id))}
              fallbackLabel="なし"
              accessibilityLabel="構図の線"
              trigger={<GlassIconSurface icon="grid" diameter={GUIDE_BUTTON_SIZE} selected={guide !== null} />}
              hitSlop={(theme.hitSize - GUIDE_BUTTON_SIZE) / 2}
              // 開発中だけ：長押しで、お知らせの見た目を順に確かめられる
              onLongPress={__DEV__ ? () => show(SAMPLE_TOASTS[sampleToast.current++ % SAMPLE_TOASTS.length]) : undefined}
            />
          ) : null}
        </View>
        <View style={styles.title}>
          {hasCamera ? (
            <PullDownMenu choices={cameraChoices} value={lookKey} onChange={setLookId} fallbackLabel={NO_LOOK_NAME} accessibilityLabel="フィルター" />
          ) : null}
        </View>
        {/* プルダウンを真ん中に保つため、右にも左と同じ幅の場所を取る */}
        <View style={{ width: theme.hitSize }} />
      </View>

      {/* ファインダー。縦横比は 3:4。切り出すフィルターでは、その範囲だけを映し、外を黒帯にする。
          上の余白は、仕上げる画面の写真の領域（`EditScreen`の`marginTop`）と同じにして、上端の位置をそろえる */}
      <View
        style={{ width: "100%", height: (windowWidth * 4) / 3, marginTop: theme.spacing.m, flexShrink: 1, overflow: "hidden" }}
        onLayout={(e) => setBox({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
      >
        <Animated.View style={frame}>
          {hasCamera ? (
            <DepthCameraView
              ref={cameraRef}
              style={StyleSheet.absoluteFill}
              active={active}
              onCameraReady={({ nativeEvent }) => {
                // カメラを開き直すと、RAWで撮れなかった記録はネイティブ側で消えるので、こちらの記録も戻す
                rawSkipped.current = null;
                setCamera({
                  status: "ready",
                  depthSupported: nativeEvent.depthSupported,
                  rawFormat: nativeEvent.rawFormat,
                  pointOfInterest: nativeEvent.pointOfInterest,
                  lutSupported: nativeEvent.viewfinderLutSupported,
                });
              }}
              viewfinderLut={lut}
              onCameraStatus={({ nativeEvent }) => setStatus(nativeEvent)}
              onCameraError={({ nativeEvent }) => setCamera({ status: "error", message: nativeEvent.message })}
            />
          ) : (
            <View style={[styles.fill, styles.center]}>
              <View style={{ alignItems: "center", gap: theme.spacing.s, paddingVertical: theme.spacing.ll, paddingHorizontal: theme.spacing.m }}>
                <Text variant="body" style={{ fontWeight: theme.fontWeight.medium, textAlign: "center" }}>
                  この端末では、まだ撮れません
                </Text>
                <Text tone="muted" style={{ textAlign: "center" }}>
                  Android の撮影と深度の取得は、これから作ります。ライブラリの写真に色の変換を当てられます。
                </Text>
              </View>
            </View>
          )}
          {hasCamera && guide ? <GridGuide guide={guide} /> : null}
          {camera.status === "ready" && camera.pointOfInterest ? (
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
          {focusMark ? (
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
                  borderColor: theme.colors.foreground,
                },
              ]}
            />
          ) : null}
        </Animated.View>
        <View pointerEvents="none" style={[styles.overlayBottom, { bottom: theme.spacing.s }]}>
          {locked ? <Capsule>AE/AFロック</Capsule> : null}
        </View>
      </View>

      {/* 下の列：写真から選ぶ、シャッター。ファインダーの下から画面の下端までの真ん中に置き、上下の余白をそろえる。狭い画面でも欠けないよう、シャッターと上下の余白の分の高さは必ず取る（余白は、ホームバーの分を下回らない） */}
      <View style={[styles.controls, styles.fill, { minHeight: theme.shutterSize + Math.max(theme.spacing.m, insets.bottom) * 2, paddingHorizontal: theme.spacing.l }]}>
        <View style={styles.side}>
          <LibraryButton thumbnailUri={latestUri} onPress={pick} disabled={busy !== null} pending={busy === "pick"} />
        </View>
        {hasCamera ? (
          <Shutter onPress={capture} disabled={camera.status !== "ready" || busy !== null} pending={busy === "capture"} />
        ) : null}
        {/* シャッターを真ん中に保つため、右にも同じ幅の場所を取る */}
        <View style={styles.side} />
      </View>
      <ToastView toast={toast} onHide={hide} />
    </SafeAreaView>
  );
}

/** 構図の線のボタンの直径。押せる範囲は`theme.hitSize`に広げる */
const GUIDE_BUTTON_SIZE = 32;

/** 開発中の確認用。長押しで順に出す */
const SAMPLE_TOASTS: readonly ToastMessage[] = [
  { tone: "success", title: "写真に保存しました" },
  { tone: "info", title: "RAWでは撮れませんでした", detail: "深度つきの写真として保存します" },
  { tone: "danger", title: "保存できませんでした", detail: "写真への書き込みが許可されていません" },
];

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: "center", justifyContent: "center" },
  bar: { height: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  title: { flex: 1, alignItems: "center" },
  overlayBottom: { position: "absolute", left: 0, right: 0, alignItems: "center", gap: 8 },
  ring: { position: "absolute", borderWidth: 1.5 },
  // シャッターを真ん中に保つため、左右に同じ幅の場所を取る
  controls: { flexDirection: "row", alignItems: "center" },
  side: { flex: 1, alignItems: "flex-start" },
});
