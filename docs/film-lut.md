# Filmの色の表

Film（[filters.md](filters.md)）の色は、`src/lut/data/portra400.ts`の表（33×33×33）を元にします。読むのは`src/lut/base.ts`です。

## 出典とライセンス

[spektrafilm](https://github.com/andreavolpato/spektrafilm)（Andrea Volpato 作）のKodak Portra 400とKodak Portra Enduraの印画紙のデータから計算した表で、ライセンスはCC BY-SA 4.0です（[NOTICE.md](../src/lut/data/NOTICE.md)）。この表を入れたアプリや画像を配るときは、出典とライセンスを示し、表を変えたときは同じライセンスで公開します。

## 作り方

```sh
pip install "git+https://github.com/andreavolpato/spektrafilm"
python3 scripts/film-lut/make_lut.py
```

表に入るのは、色ごとに決まる変換だけです。粒子、ハレーション、にじみなど、場所で変わる効果は入っていません。

作るときに、次の目安を決めています。値と理由は[make_lut.py](../scripts/film-lut/make_lut.py)のコメントにあります。

- 入力のコントラストを、1/1.4乗で戻す
- フレアを足す
- 印画紙の黒と白を伸ばす
