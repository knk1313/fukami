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
import java.io.ByteArrayInputStream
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

    AsyncFunction("loadPhotoAsync") { uri: String ->
      loadUpright(uri)
    }
  }

  private fun loadUpright(uri: String): Map<String, Any> {
    val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
    val bytes = context.contentResolver.openInputStream(Uri.parse(uri))?.use { it.readBytes() }
      ?: throw PhotoLoadException("写真を読めませんでした: $uri")
    val decoded = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
      ?: throw PhotoLoadException("写真を読めませんでした: $uri")

    val orientation = ExifInterface(ByteArrayInputStream(bytes))
      .getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
    val upright = applyOrientation(decoded, orientation)

    val dir = File(context.cacheDir, "fukami").apply { mkdirs() }
    val file = File(dir, "${UUID.randomUUID()}.jpg")
    FileOutputStream(file).use { upright.compress(Bitmap.CompressFormat.JPEG, 95, it) }

    return mapOf(
      "uri" to Uri.fromFile(file).toString(),
      "width" to upright.width,
      "height" to upright.height,
    )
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
