#!/usr/bin/env python3
"""フィルムの色の元になるLUT（src/lut/data/）を、spektrafilm の計算から作る。

使い方：
  pip install "git+https://github.com/andreavolpato/spektrafilm"
  python3 scripts/film-lut/make_lut.py

spektrafilm（Andrea Volpato 作、GPLv3）は、フィルムに感光させ、印画紙に焼くまでを計算する。
ここでは、sRGB の色の格子を通して、色の変換だけを表に書き出す（粒子やにじみなど、場所で変わる効果は入れない）。
フィルムと印画紙のデータ、そこから作った表は CC BY-SA 4.0（src/lut/data/NOTICE.md）。
作り方を変えたら、src/lut/data/CHANGELOG.txt に書く。
"""
import base64
import pathlib

import numpy as np
from spektrafilm import init_params, simulate

# 表の格子の数。アプリの仕上げる画面の LUT（33）と同じ
SIZE = 33
# 印画紙の黒と白は、sRGB でおよそ 0.05 と 0.82。画面で眠く見えないよう、灰色の黒と白がこの値になるように伸ばす
BLACK_TARGET = 0.03
WHITE_TARGET = 0.97
# 伸ばした後で、入力の中間の灰色（sRGB 0.5）がこの明るさになるように、撮るときの露出を決める
MID_TARGET = 0.5
# レンズやカメラの中で散る光（フレア）。入力の光の量に、白の何割を一様に足すか。
# spektrafilm はフィルムのグレア（3%）を場所で変わる効果として持つが、lut_mode では外れるので、
# 中間の灰色（18%）の3%に当たる量を、ここで足す。足さないと、暗部が印画紙の足で強く潰れる
FLARE = 0.18 * 0.03
# アプリに来る写真は、カメラの現像で、すでに画面向けのコントラストが付いている。フィルムと印画紙の計算は、
# コントラストを付ける前の光を受け取る前提なので、そのまま通すとコントラストが二重に付く。
# そこで、中間の灰色（18%）を支点に、光の量を 1/INPUT_CONTRAST 乗して、コントラストを戻してから通す。
# カメラの現像の曲線は分からないので、値は、灰色の階段の暗部が潰れすぎない所を見て決めた目安
INPUT_CONTRAST = 1.4
MID_GRAY = 0.18

OUT_DIR = pathlib.Path(__file__).resolve().parents[2] / "src" / "lut" / "data"

# name: (フィルム, 印画紙, 書き出す名前, 説明)
STOCKS = {
    "portra400": ("kodak_portra_400", "kodak_portra_endura", "Kodak Portra 400 を Kodak Portra Endura の印画紙に焼いた色"),
}


def to_linear(v):
    return np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)


def run(image, film, paper, ev):
    """sRGB の色（0〜1）を、露出を ev 段ずらしてフィルムに写し、印画紙に焼いた sRGB の色を返す"""
    params = init_params(film, paper)
    params.io.input_color_space = "sRGB"
    # lut_mode は露出の補正を0に固定するので、露出は、光の量にした入力に掛けて渡す
    params.io.input_cctf_decoding = False
    linear = to_linear(np.asarray(image, dtype=np.float64))
    image = (MID_GRAY * (linear / MID_GRAY) ** (1.0 / INPUT_CONTRAST) + FLARE) * 2.0**ev
    params.io.output_color_space = "sRGB"
    params.io.output_cctf_encoding = True
    # 1画素ごとに決まる変換だけにする（場所で変わる効果、乱数、自動露出を外す）
    params.debug.lut_mode = True
    params.camera.auto_exposure = False
    return np.asarray(simulate(image, params), dtype=np.float64)


def stretch(out, black, white):
    return np.clip((out - black) / (white - black) * (WHITE_TARGET - BLACK_TARGET) + BLACK_TARGET, 0.0, 1.0)


def gray_points(film, paper, ev):
    """黒・中間・白の灰色を通した結果（RGBの平均）"""
    ramp = np.array([[[0.0] * 3, [0.5] * 3, [1.0] * 3]])
    return run(ramp, film, paper, ev)[0].mean(axis=1)


def find_exposure(film, paper):
    """伸ばした後の中間の灰色が MID_TARGET になる露出（段）を、二分法で探す"""
    lo, hi = -2.0, 2.0
    for _ in range(24):
        ev = (lo + hi) / 2
        black, mid, white = gray_points(film, paper, ev)
        shown = (mid - black) / (white - black) * (WHITE_TARGET - BLACK_TARGET) + BLACK_TARGET
        if shown < MID_TARGET:
            lo = ev
        else:
            hi = ev
    return (lo + hi) / 2


def make(name, film, paper, description):
    ev = find_exposure(film, paper)
    black, _, white = gray_points(film, paper, ev)
    axis = np.linspace(0.0, 1.0, SIZE)
    # 並びは .cube と同じ：赤が最も速く変わる。image[b, g, r]
    b, g, r = np.meshgrid(axis, axis, axis, indexing="ij")
    grid = np.stack([r, g, b], axis=-1).reshape(SIZE, SIZE * SIZE, 3)
    out = stretch(run(grid, film, paper, ev), black, white).reshape(-1)
    data = np.round(out * 65535).astype("<u2").tobytes()
    text = (
        "// scripts/film-lut/make_lut.py が作るファイル。手で直さない。\n"
        f"// {description}（spektrafilm の {film} と {paper}、露出 {ev:+.3f} 段、黒 {black:.4f}・白 {white:.4f} を {BLACK_TARGET}・{WHITE_TARGET} に伸ばした）。\n"
        "// CC BY-SA 4.0（同じフォルダの NOTICE.md）\n"
        "\n"
        f"/** 格子の数 */\nexport const size = {SIZE};\n"
        "/** size×size×size 個の RGB（0〜65535 の符号なし16ビット、リトルエンディアン）を base64 にしたもの。赤が最も速く変わる */\n"
        f'export const data =\n  "{base64.b64encode(data).decode()}";\n'
    )
    (OUT_DIR / f"{name}.ts").write_text(text, encoding="utf-8")
    print(f"{name}: ev {ev:+.3f}, black {black:.4f}, white {white:.4f}")


if __name__ == "__main__":
    for name, (film, paper, description) in STOCKS.items():
        make(name, film, paper, description)
