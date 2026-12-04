import { Button, Text } from "@knk1313/mobile-foundation";
import { View, type StyleProp, type ViewStyle } from "react-native";

import type { CameraControlRanges, CameraStatusEvent } from "../../modules/fukami-depth";
import {
  biasRange,
  formatIso,
  formatKelvin,
  formatLens,
  formatShutter,
  formatStops,
  ISO_STOPS,
  nearestIndex,
  seedExposure,
  seedLens,
  seedWhiteBalance,
  SHUTTER_STOPS,
  stopsWithin,
  WHITE_BALANCE_RANGE,
  type CameraControls,
  type ControlKind,
} from "../features/exposure";
import { useStageTheme } from "../theme/stage";
import { ChoiceChips } from "./ChoiceChips";
import { Slider } from "./Slider";

export interface CameraControlPanelProps {
  kind: ControlKind;
  ranges: CameraControlRanges;
  /** 今の値。まだ届いていないときは null */
  status: CameraStatusEvent | null;
  controls: CameraControls;
  onChange: (controls: CameraControls) => void;
  onClose: () => void;
  /** 外側の配置だけに使う */
  style?: StyleProp<ViewStyle>;
}

const TITLES: Record<ControlKind, string> = {
  iso: "ISO感度",
  shutter: "シャッター速度",
  whiteBalance: "ホワイトバランス",
  bias: "露出補正",
  focus: "ピント",
};

const MODES = [
  { id: "auto", label: "自動" },
  { id: "manual", label: "手動" },
] as const;

/**
 * 札を触ると、ファインダーの下側に重ねて開く、1つの値だけの調整（docs/capture.md）。
 * 自動と手動を切り替え、手動のときはスライダーで値を決める
 */
export function CameraControlPanel({ kind, ranges, status, controls, onChange, onClose, style }: CameraControlPanelProps) {
  const theme = useStageTheme();
  const title = TITLES[kind];

  return (
    <View
      style={[
        {
          gap: theme.spacing.s,
          padding: theme.spacing.m,
          borderRadius: theme.frameRadius - theme.spacing.s,
          backgroundColor: theme.stage.sheet,
        },
        style,
      ]}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.s }}>
        <Text variant="subheading" style={{ flex: 1 }}>
          {title}
        </Text>
        <Button variant="ghost" size="sm" onPress={onClose}>
          閉じる
        </Button>
      </View>
      <PanelBody kind={kind} ranges={ranges} status={status} controls={controls} onChange={onChange} />
    </View>
  );
}

function PanelBody({ kind, ranges, status, controls, onChange }: Omit<CameraControlPanelProps, "onClose" | "style">) {
  switch (kind) {
    case "iso":
    case "shutter":
      return <ExposureBody kind={kind} ranges={ranges} status={status} controls={controls} onChange={onChange} />;
    case "whiteBalance":
      return <WhiteBalanceBody ranges={ranges} status={status} controls={controls} onChange={onChange} />;
    case "bias":
      return <BiasBody ranges={ranges} status={status} controls={controls} onChange={onChange} />;
    case "focus":
      return <FocusBody ranges={ranges} status={status} controls={controls} onChange={onChange} />;
  }
}

type BodyProps = Omit<CameraControlPanelProps, "kind" | "onClose" | "style">;

function Caption({ children }: { children: string }) {
  return (
    <Text variant="caption" tone="muted">
      {children}
    </Text>
  );
}

function ModeChips({ manual, label, onChange }: { manual: boolean; label: string; onChange: (manual: boolean) => void }) {
  return (
    <ChoiceChips
      choices={MODES}
      value={manual ? "manual" : "auto"}
      onChange={(id) => onChange(id === "manual")}
      accessibilityLabel={`${label}の決め方`}
    />
  );
}

/** ISO とシャッター速度。どちらかを手動にすると、両方が手動になる（iPhoneの手動の露出は2つの組のため） */
function ExposureBody({ kind, ranges, status, controls, onChange }: BodyProps & { kind: "iso" | "shutter" }) {
  if (!ranges.manualExposure) return <Caption>このカメラでは、露出を手動にできません。</Caption>;
  const manual = controls.manualExposure;
  const isoStops = stopsWithin(ISO_STOPS, ranges.minISO, ranges.maxISO);
  const shutterStops = stopsWithin(SHUTTER_STOPS, ranges.minDuration, ranges.maxDuration);
  return (
    <>
      <ModeChips
        manual={manual !== null}
        label={TITLES[kind]}
        onChange={(next) =>
          onChange({ ...controls, manualExposure: next ? seedExposure(status, ranges) : null })
        }
      />
      {manual === null ? (
        <Caption>ISO感度とシャッター速度は、明るさに合わせてiPhoneが決めます。</Caption>
      ) : kind === "iso" ? (
        <Slider
          label="ISO感度"
          value={nearestIndex(isoStops, manual.iso)}
          min={0}
          max={isoStops.length - 1}
          step={1}
          format={(i) => formatIso(isoStops[i])}
          onChange={(i) => onChange({ ...controls, manualExposure: { ...manual, iso: isoStops[i] } })}
        />
      ) : (
        <Slider
          label="シャッター速度"
          value={nearestIndex(shutterStops, manual.duration)}
          min={0}
          max={shutterStops.length - 1}
          step={1}
          format={(i) => formatShutter(shutterStops[i])}
          onChange={(i) => onChange({ ...controls, manualExposure: { ...manual, duration: shutterStops[i] } })}
        />
      )}
      {manual !== null ? (
        <Caption>
          {`ISO感度とシャッター速度は、組で手動になります。自動に戻すと、両方とも戻ります。測った明るさとの差 ${
            status ? formatStops(status.exposureOffset) : "—"
          }`}
        </Caption>
      ) : null}
    </>
  );
}

function WhiteBalanceBody({ ranges, status, controls, onChange }: BodyProps) {
  if (!ranges.manualWhiteBalance) return <Caption>このカメラでは、ホワイトバランスを手動にできません。</Caption>;
  const { min, max, step } = WHITE_BALANCE_RANGE;
  const kelvin = controls.whiteBalance;
  return (
    <>
      <ModeChips
        manual={kelvin !== null}
        label="ホワイトバランス"
        onChange={(next) => onChange({ ...controls, whiteBalance: next ? seedWhiteBalance(status) : null })}
      />
      {kelvin === null ? (
        <Caption>{`光の色に合わせてiPhoneが決めます。今は ${formatKelvin(status?.whiteBalance)}`}</Caption>
      ) : (
        <Slider
          label="色温度"
          value={kelvin}
          min={min}
          max={max}
          step={step}
          unit="K"
          format={(v) => `${Math.round(v)}`}
          onChange={(v) => onChange({ ...controls, whiteBalance: v })}
        />
      )}
    </>
  );
}

function BiasBody({ ranges, status, controls, onChange }: BodyProps) {
  if (controls.manualExposure !== null) {
    return (
      <Caption>
        {`露出を手動にしている間は、露出補正は効きません。測った明るさとの差 ${
          status ? formatStops(status.exposureOffset) : "—"
        }`}
      </Caption>
    );
  }
  const { min, max } = biasRange(ranges);
  return (
    <>
      <Slider
        label="露出補正"
        value={controls.exposureBias}
        min={min}
        max={max}
        step={0.1}
        origin={0}
        format={formatStops}
        onChange={(v) => onChange({ ...controls, exposureBias: v })}
      />
      <Button
        variant="ghost"
        size="sm"
        disabled={controls.exposureBias === 0}
        onPress={() => onChange({ ...controls, exposureBias: 0 })}
      >
        0に戻す
      </Button>
    </>
  );
}

function FocusBody({ ranges, status, controls, onChange }: BodyProps) {
  if (!ranges.manualFocus) return <Caption>このカメラでは、ピントを手動にできません。</Caption>;
  const lens = controls.lensPosition;
  return (
    <>
      <ModeChips
        manual={lens !== null}
        label="ピント"
        onChange={(next) => onChange({ ...controls, lensPosition: next ? seedLens(status) : null })}
      />
      {lens === null ? (
        <Caption>iPhoneがピントを合わせ続けます。ファインダーを触ると、そこに合わせます。</Caption>
      ) : (
        <>
          <Slider
            label="ピントの位置"
            value={Math.round(lens * 100)}
            min={0}
            max={100}
            step={1}
            format={(v) => formatLens(v / 100)}
            onChange={(v) => onChange({ ...controls, lensPosition: v / 100 })}
          />
          <Caption>0が近く、100が遠くです。</Caption>
        </>
      )}
    </>
  );
}
