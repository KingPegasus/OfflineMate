Pod::Spec.new do |s|
  s.name           = 'OfflineMateCodeReader'
  s.version        = '1.0.0'
  s.summary        = 'Reads QR codes and barcodes in a photo for OfflineMate.'
  s.description    = 'Local Expo module that reads codes in an image file with the Vision framework, on the device.'
  s.license        = 'MIT'
  s.author         = 'OfflineMate'
  s.homepage       = 'https://github.com/KingPegasus/OfflineMate'
  s.platforms      = { :ios => '17.0' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'Vision', 'ImageIO', 'CoreML'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = '**/*.swift'
end
