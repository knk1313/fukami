import ExpoModulesCore
import UIKit

/**
 画面いっぱいに置き、折りたたみの iPhone を半開きにしたときの折り目の帯を知らせる、見えないビュー（docs/ui.md）。
 平らに開いたとき、閉じたとき、折りたたみでない機種では、帯はない
 */
class FukamiFoldView: ExpoView {
  let onFoldChange = EventDispatcher()
  private var last: CGRect?
  private var sent = false

  override func layoutSubviews() {
    super.layoutSubviews()
    guard #available(iOS 27.1, *) else { return }
    // layoutSubviews の中で読むと、帯が変わるたびに UIKit がもう一度呼ぶ
    let fold = reservedRegions(kind: .division).first(where: { $0.isActive })?.frame.intersection(bounds)
    let next = fold.flatMap { $0.isNull ? nil : $0 }
    guard !sent || next != last else { return }
    sent = true
    last = next
    NSLog("[fukami] fold=%@ window=%.0fx%.0f", next.map { NSCoder.string(for: $0) } ?? "none", bounds.width, bounds.height)
    if let next {
      onFoldChange(["fold": ["x": next.minX, "y": next.minY, "width": next.width, "height": next.height]])
    } else {
      onFoldChange([:])
    }
  }
}
