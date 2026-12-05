package com.offlinemate.codereader

import android.graphics.BitmapFactory
import android.net.Uri
import android.os.SystemClock
import com.google.zxing.BarcodeFormat
import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.MultiFormatReader
import com.google.zxing.RGBLuminanceSource
import com.google.zxing.Result
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.multi.GenericMultipleBarcodeReader
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Reads QR codes and barcodes in a photo with ZXing (JS side: `src/native/code-reader.ts`). Vision models can't
 * read them: they see squares, not the data. Everything happens on the phone.
 */
class CodeReaderModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("OfflineMateCodeReader")

    /** Resolves with { codes: [{ format, text }], ms }. Runs off the main thread. */
    AsyncFunction("read") { uri: String ->
      val started = SystemClock.elapsedRealtime()
      val path = Uri.parse(uri).path ?: throw IllegalArgumentException("Not a file: $uri")
      val bitmap = BitmapFactory.decodeFile(path) ?: throw IllegalArgumentException("Not an image: $uri")
      val pixels = IntArray(bitmap.width * bitmap.height)
      bitmap.getPixels(pixels, 0, bitmap.width, 0, 0, bitmap.width, bitmap.height)
      val source = RGBLuminanceSource(bitmap.width, bitmap.height, pixels)
      bitmap.recycle()
      // A quick look first; the slower, more thorough one (rotated or blurry codes) only when that finds nothing.
      var found = decode(source, tryHarder = false)
      if (found.isEmpty()) found = decode(source, tryHarder = true)
      mapOf(
        "codes" to found.map { mapOf("format" to it.barcodeFormat.name, "text" to it.text) },
        "ms" to (SystemClock.elapsedRealtime() - started).toInt(),
      )
    }
  }

  private fun decode(source: RGBLuminanceSource, tryHarder: Boolean): List<Result> {
    val hints = mutableMapOf<DecodeHintType, Any>(
      DecodeHintType.POSSIBLE_FORMATS to FORMATS,
      DecodeHintType.CHARACTER_SET to "UTF-8",
    )
    if (tryHarder) hints[DecodeHintType.TRY_HARDER] = true
    val reader = MultiFormatReader().apply { setHints(hints) }
    return try {
      GenericMultipleBarcodeReader(reader)
        .decodeMultiple(BinaryBitmap(HybridBinarizer(source)), hints)
        .distinctBy { it.text }
        .take(MAX_CODES)
    } catch (_: Exception) {
      // NotFoundException when there's no code, or a code that can't be read.
      emptyList()
    }
  }

  companion object {
    private const val MAX_CODES = 4
    private val FORMATS = listOf(
      BarcodeFormat.QR_CODE, BarcodeFormat.DATA_MATRIX, BarcodeFormat.AZTEC, BarcodeFormat.PDF_417,
      BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E,
      BarcodeFormat.CODE_128, BarcodeFormat.CODE_39, BarcodeFormat.ITF,
    )
  }
}
