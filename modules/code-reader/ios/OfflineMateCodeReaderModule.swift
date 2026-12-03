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
      var request = VNDetectBarcodesRequest()
      var failure: Error?
      do {
        try VNImageRequestHandler(cgImage: image, options: [:]).perform([request])
      } catch {
        failure = error
      }
      // The iOS Simulator (27.2) can't start Vision's default reader: the first try fails with "Could not create
      // inference context" (code 9), and later ones find nothing without an error. Revisions 3 and 4 find nothing on
      // the CPU there, and revision 2 fails on its default device, but a new revision 2 request on the CPU read every
      // test code. So when the default finds nothing, try that too: it's a second chance on an iPhone as well.
      if failure != nil || (request.results ?? []).isEmpty, let fallback = OfflineMateCodeReaderModule.classicOnCPU() {
        do {
          try VNImageRequestHandler(cgImage: image, options: [:]).perform([fallback])
          request = fallback
          failure = nil
        } catch {
          // Keep the first answer: no codes, or the first error.
        }
      }
      if let failure { throw failure }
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

  /// A revision 2 request that runs on the CPU, or nil if this iOS has neither.
  static func classicOnCPU() -> VNDetectBarcodesRequest? {
    let classic = VNDetectBarcodesRequestRevision2
    guard VNDetectBarcodesRequest.supportedRevisions.contains(classic) else { return nil }
    let request = VNDetectBarcodesRequest()
    request.revision = classic
    guard let cpu = (try? request.supportedComputeStageDevices)?[.main]?
      .first(where: { if case .cpu = $0 { return true } else { return false } }) else { return nil }
    request.setComputeDevice(cpu, for: .main)
    return request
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
