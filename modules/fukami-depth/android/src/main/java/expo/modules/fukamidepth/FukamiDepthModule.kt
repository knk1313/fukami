package expo.modules.fukamidepth

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.Uri
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileOutputStream
import java.util.UUID

class PhotoLoadException(message: String) : CodedException(message = message)

/**
 * Android の版。深度の取得はまだ作っていない（docs/prototype.md）。
 * 写真の向きを直す処理だけを持ち、色の変換（LUT）は iOS と同じように当てられる。
 */
class FukamiDepthModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FukamiDepth")

    Function("isDepthCaptureSupported") {
      false
    }

    // 写真から深度を推定するのは、まだ iOS だけ（docs/mono-depth.md）
    Function("monoDepthModelStatus") {
      "unsupported"
    }

    AsyncFunction("loadPhotoAsync") { uri: String ->
      loadUpright(uri)
    }
  }

  private fun loadUpright(uri: String): Map<String, Any> {
    val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
    val source = Uri.parse(uri)
    fun open() = context.contentResolver.openInputStream(source)
      ?: throw PhotoLoadException("Couldn’t read the photo: $uri")

    // ファイル全体をメモリに写さず、まず大きさだけを読む
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    open().use { BitmapFactory.decodeStream(it, null, bounds) }
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) {
      throw PhotoLoadException("Couldn’t read the photo: $uri")
    }
    // 大きな写真は、長い辺が MAX_LONG_SIDE 以下になるまで、2の累乗で縮めて読む
    var sampleSize = 1
    while (maxOf(bounds.outWidth, bounds.outHeight) / sampleSize > MAX_LONG_SIDE) {
      sampleSize *= 2
    }
    val decoded = open().use {
      BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = sampleSize })
    } ?: throw PhotoLoadException("Couldn’t read the photo: $uri")

    val orientation = open().use {
      ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
    }
    val upright = applyOrientation(decoded, orientation)
    if (upright !== decoded) {
      decoded.recycle()
    }

    try {
      val dir = File(context.cacheDir, "fukami").apply { mkdirs() }
      val file = File(dir, "${UUID.randomUUID()}.jpg")
      // 中間のファイルで画質を落とさないよう、最高品質で書く
      FileOutputStream(file).use { upright.compress(Bitmap.CompressFormat.JPEG, 100, it) }
      return mapOf(
        "uri" to Uri.fromFile(file).toString(),
        "width" to upright.width,
        "height" to upright.height,
      )
    } finally {
      upright.recycle()
    }
  }

  companion object {
    /** 読み込む写真の長い辺の上限。メモリが足りなくならないように、これより大きい写真は縮める */
    private const val MAX_LONG_SIDE = 4096
  }

  /** EXIF の向きを画素に反映する */
  private fun applyOrientation(bitmap: Bitmap, orientation: Int): Bitmap {
    val matrix = Matrix()
    when (orientation) {
      ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> matrix.setScale(-1f, 1f)
      ExifInterface.ORIENTATION_ROTATE_180 -> matrix.setRotate(180f)
      ExifInterface.ORIENTATION_FLIP_VERTICAL -> matrix.setScale(1f, -1f)
      ExifInterface.ORIENTATION_TRANSPOSE -> {
        matrix.setRotate(90f)
        matrix.postScale(-1f, 1f)
      }
      ExifInterface.ORIENTATION_ROTATE_90 -> matrix.setRotate(90f)
      ExifInterface.ORIENTATION_TRANSVERSE -> {
        matrix.setRotate(-90f)
        matrix.postScale(-1f, 1f)
      }
      ExifInterface.ORIENTATION_ROTATE_270 -> matrix.setRotate(-90f)
      else -> return bitmap
    }
    return Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, matrix, true)
  }
}
