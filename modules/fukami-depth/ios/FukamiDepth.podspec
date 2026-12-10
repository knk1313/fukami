Pod::Spec.new do |s|
  s.name           = 'FukamiDepth'
  s.version        = '0.1.0'
  s.summary        = 'fukami の深度の取得と、深度つきの撮影'
  s.description    = '深度つきで写真を撮り、写真に埋め込まれた深度を画像として取り出す'
  s.author         = 'knk1313'
  s.homepage       = 'https://github.com/knk1313/fukami'
  s.platforms      = {
    :ios => '16.4'
  }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  # Swift/Objective-C compatibility
  # Core Image の Metal カーネルは、-fcikernel でコンパイルし、-cikernel でつなぐ
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'MTL_COMPILER_FLAGS' => '-fcikernel',
    'MTLLINKER_FLAGS' => '-cikernel',
  }

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
  # 静的ライブラリには metallib を入れられないので、カーネルはリソースのバンドルに入れる（RawDeveloper.swift が読む）
  s.resource_bundles = { 'FukamiDepthKernels' => ['**/*.metal'] }
end
