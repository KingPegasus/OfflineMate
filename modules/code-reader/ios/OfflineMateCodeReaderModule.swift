import ExpoModulesCore
import ImageIO
import QuartzCore
import Vision

/// Reads QR codes and barcodes in a photo with Apple's Vision framework, on the device
/// (JS side: `src/native/code-reader.ts`). Vision models can't read them: they see squares, not the data.
public class OfflineMateCodeReaderModule: Module {
  public func definition() -> ModuleDefinition {
    Name("OfflineMateCodeReader")

    /// Resolves with { codes: [{ format, text }], ms }.
    AsyncFunction("read") { (uri: String) throws -> [String: Any] in
      let started = CACurrentMediaTime()
      guard let url = URL(string: uri),
            let source = CGImageSourceCreateWithURL(url as CFURL, nil),
            let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else {
        throw Exception(name: "NOT_AN_IMAGE", description: "Couldn't open the photo.")
      }
      let request = VNDetectBarcodesRequest()
      do {
        try VNImageRequestHandler(cgImage: image, options: [:]).perform([request])
      } catch {
        // The iOS Simulator can't run the newer, machine-learning readers (revisions 3 and 4): they fail with
        // "Could not create inference context" (code 9), and on the CPU they find nothing. Revision 2 doesn't
        // need that and read every test code there. Real iPhones normally don't get here.
        let classic = VNDetectBarcodesRequestRevision2
        guard request.revision != classic, VNDetectBarcodesRequest.supportedRevisions.contains(classic) else { throw error }
        request.revision = classic
        try VNImageRequestHandler(cgImage: image, options: [:]).perform([request])
      }
      var seen = Set<String>()
      var codes: [[String: String]] = []
      for observation in request.results ?? [] {
        guard let text = observation.payloadStringValue, !seen.contains(text) else { continue }
        seen.insert(text)
        codes.append(["format": OfflineMateCodeReaderModule.formatName(observation.symbology), "text": text])
        if codes.count == 4 { break }
      }
      return ["codes": codes, "ms": Int((CACurrentMediaTime() - started) * 1000)]
    }
  }

  /// The same names as ZXing on Android.
  static func formatName(_ symbology: VNBarcodeSymbology) -> String {
    switch symbology {
    case .qr, .microQR: return "QR_CODE"
    case .ean13: return "EAN_13"
    case .ean8: return "EAN_8"
    case .upce: return "UPC_E"
    case .code128: return "CODE_128"
    case .code39, .code39Checksum, .code39FullASCII, .code39FullASCIIChecksum: return "CODE_39"
    case .dataMatrix: return "DATA_MATRIX"
    case .aztec: return "AZTEC"
    case .pdf417, .microPDF417: return "PDF_417"
    case .itf14, .i2of5, .i2of5Checksum: return "ITF"
    default: return "OTHER"
    }
  }
}
