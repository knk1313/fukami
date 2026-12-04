import { LayoutAnimation, type LayoutAnimationConfig } from "react-native";

/** 液体のように、少し弾んで落ち着くバネ。面の開け閉めや、中身の入れ替えに使う */
const liquid: LayoutAnimationConfig = {
  duration: 420,
  create: { type: LayoutAnimation.Types.spring, property: LayoutAnimation.Properties.opacity, springDamping: 0.78 },
  update: { type: LayoutAnimation.Types.spring, springDamping: 0.78 },
  delete: { type: LayoutAnimation.Types.easeOut, property: LayoutAnimation.Properties.opacity, duration: 160 },
};

/** 次の再描画で起きる大きさ・位置・出入りの変化を、バネの動きにする。状態を変える直前に呼ぶ */
export function animateLayout(): void {
  LayoutAnimation.configureNext(liquid);
}

/** バネの動きの設定（Animated.spring 用）。ぷるっと止まる */
export const springConfig = { useNativeDriver: true, damping: 14, stiffness: 180, mass: 0.8 } as const;

/** 中身の入れ替え（タブの切り替え、フィルターの切り替えで出入りするスライダーなど）用。弾まず、すっと入れ替わる */
export function animateContent(): void {
  LayoutAnimation.configureNext(
    LayoutAnimation.create(220, LayoutAnimation.Types.easeInEaseOut, LayoutAnimation.Properties.opacity),
  );
}
