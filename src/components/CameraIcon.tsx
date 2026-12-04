import { Canvas, Circle, Group, Path, RoundedRect } from "@shopify/react-native-skia";

/** 絵を描く元の大きさ（64×44）。表示の幅 width に合わせて拡大する */
const BASE_WIDTH = 64;
const BASE_HEIGHT = 44;

export type CameraKind = "iphone" | "contax-t2" | "leica-m6";

export interface CameraIconProps {
  kind: CameraKind;
  /** 表示の幅。高さは比で決まる */
  width: number;
  color: string;
}

/** カメラの線画。iPhone、Contax T2、Leica M6 の3つ。装飾なので、読み上げからは外す */
export function CameraIcon({ kind, width, color }: CameraIconProps) {
  const scale = width / BASE_WIDTH;
  const common = { style: "stroke", strokeWidth: 1.6, color } as const;
  return (
    <Canvas
      style={{ width, height: BASE_HEIGHT * scale }}
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      <Group transform={[{ scale }]}>
        {kind === "iphone" ? (
          <>
            <RoundedRect x={19} y={2} width={26} height={40} r={5} {...common} />
            <RoundedRect x={22} y={5} width={12} height={12} r={3} {...common} />
            <Circle cx={26} cy={9} r={1.8} {...common} />
            <Circle cx={30} cy={13} r={1.8} {...common} />
          </>
        ) : null}
        {kind === "contax-t2" ? (
          <>
            <RoundedRect x={44} y={6} width={7} height={4} r={1} {...common} />
            <RoundedRect x={4} y={10} width={56} height={28} r={7} {...common} />
            <RoundedRect x={9} y={15} width={10} height={5} r={1} {...common} />
            <RoundedRect x={45} y={15} width={9} height={5} r={1} {...common} />
            <Circle cx={32} cy={25} r={9} {...common} />
            <Circle cx={32} cy={25} r={4.5} {...common} />
          </>
        ) : null}
        {kind === "leica-m6" ? (
          <>
            <Path path="M9 10.5v-3h6v3" strokeCap="round" strokeJoin="round" {...common} />
            <Path path="M44 10.5v-3.5h7v3.5" strokeCap="round" strokeJoin="round" {...common} />
            <Path path="M51 8h4.5" strokeCap="round" {...common} />
            <RoundedRect x={3} y={10.5} width={58} height={27} r={4} {...common} />
            <Path path="M3 18h58" {...common} />
            <RoundedRect x={7} y={13} width={5} height={2.5} r={0.5} {...common} />
            <RoundedRect x={15} y={13} width={3} height={2.5} r={0.5} {...common} />
            <RoundedRect x={46} y={13} width={10} height={2.5} r={0.5} {...common} />
            <Circle cx={32} cy={28} r={9} {...common} />
            <Circle cx={32} cy={28} r={5.5} {...common} />
            <Circle cx={32} cy={28} r={2} {...common} />
          </>
        ) : null}
      </Group>
    </Canvas>
  );
}
