/** 扇形に開くメニューの、選択肢の置き場所。画面に依らない計算だけを置き、テストで確かめる */

export interface FanOffset {
  /** ボタンの中心からの横のずれ（右が正、px） */
  dx: number;
  /** ボタンの中心からの縦のずれ（下が正、px）。扇は上へ開くので、負か0になる */
  dy: number;
}

/**
 * n 個の選択肢を、真上から真右までの90度に等しい角度で並べる。
 * 隣り合うボタンの中心の間を、直径に gap を足した分は空け、半径は minRadius を下回らない
 */
export function fanOffsets(n: number, diameter: number, gap: number, minRadius: number): FanOffset[] {
  if (n <= 0) return [];
  const step = n > 1 ? Math.PI / 2 / (n - 1) : 0;
  const radius = n > 1 ? Math.max(minRadius, Math.ceil((diameter + gap) / (2 * Math.sin(step / 2)))) : minRadius;
  return Array.from({ length: n }, (_, i) => {
    const angle = Math.PI / 2 - step * i;
    // -0 を 0 にそろえる
    return { dx: Math.round(Math.cos(angle) * radius) || 0, dy: Math.round(-Math.sin(angle) * radius) || 0 };
  });
}
