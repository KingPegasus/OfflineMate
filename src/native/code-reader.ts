import { requireOptionalNativeModule } from "expo";

/**
 * The local code reader (`modules/code-reader`): QR codes and barcodes in a photo, read on the device with ZXing
 * (Android) or Apple's Vision framework (iOS). Missing in tests.
 */
export interface DecodedCode {
  /** ZXing's name for it, such as "QR_CODE" or "EAN_13". */
  format: string;
  text: string;
}

export interface CodeReaderNative {
  read(fileUri: string): Promise<{ codes: DecodedCode[]; ms: number }>;
}

export const codeReader = requireOptionalNativeModule<CodeReaderNative>("OfflineMateCodeReader");
