// RawDeveloper の、白より明るい光を白へなだらかに収めるカーネル（Core Image の Metal カーネル）。
// -fcikernel でコンパイルし、-cikernel でつなぐ（FukamiDepth.podspec）。式の説明は RawDeveloper.swift の shoulderKernel
#include <CoreImage/CoreImage.h>

extern "C" {
namespace coreimage {

float4 fukamiShoulder(sample_t s, float knee, float headroom) {
  float3 c = max(s.rgb, float3(0.0));
  float m = max(max(c.r, c.g), c.b);
  float span = 1.0 - knee;
  float t = max(min(m, headroom) - knee, 0.0) / span;
  float w = (headroom - knee) / span;
  float y = knee + span * t * (1.0 + t / (w * w)) / (1.0 + t);
  float scale = m > knee ? y / m : 1.0;
  return float4(c * scale, s.a);
}

}
}
