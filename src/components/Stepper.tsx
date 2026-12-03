import { Button, Stack, Text } from "@knk1313/mobile-foundation";

export interface StepperProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  /** 値の見せ方。省くと小数1桁 */
  format?: (value: number) => string;
  onChange: (value: number) => void;
}

/**
 * 値を一段ずつ上げ下げする行。調整の項目が多い fukami の編集の画面だけで使う。
 * 3本で共通に使う見込みが出たら、mobile-foundation に移す。
 */
export function Stepper({ label, value, min, max, step, format, onChange }: StepperProps) {
  const set = (v: number) => onChange(Math.round(Math.min(max, Math.max(min, v)) / step) * step);
  const shown = format ? format(value) : value.toFixed(1);
  return (
    <Stack direction="row" align="center" justify="space-between" gap="s">
      <Text variant="small" style={{ flex: 1 }}>
        {label}
      </Text>
      <Button
        variant="secondary"
        size="sm"
        onPress={() => set(value - step)}
        disabled={value <= min}
        accessibilityLabel={`${label}を下げる`}
      >
        −
      </Button>
      <Text variant="number" style={{ minWidth: 48, textAlign: "center" }} accessibilityLabel={`${label} ${shown}`}>
        {shown}
      </Text>
      <Button
        variant="secondary"
        size="sm"
        onPress={() => set(value + step)}
        disabled={value >= max}
        accessibilityLabel={`${label}を上げる`}
      >
        ＋
      </Button>
    </Stack>
  );
}
