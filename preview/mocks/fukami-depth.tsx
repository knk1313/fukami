// 見本では、カメラの代わりに見本の写真を出し、深度が取れてシャッター音を消せるカメラとして準備ができたことにする
import { useEffect } from "react";
import { View, type ViewStyle } from "react-native-web";

import { samplePhoto, sampleLoadedPhoto } from "../sample";

interface Props {
  style?: ViewStyle;
  onCameraReady?: (event: { nativeEvent: { depthSupported: boolean; shutterSoundSuppressionSupported: boolean } }) => void;
}

export function DepthCameraView({ style, onCameraReady }: Props) {
  // 実機のカメラと同じく、準備ができたことは1回だけ知らせる（画面は毎回新しい関数を渡すので、関数を依存にしない）
  useEffect(() => {
    onCameraReady?.({ nativeEvent: { depthSupported: true, shutterSoundSuppressionSupported: true } });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <View style={style}>
      <img src={samplePhoto} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
    </View>
  );
}

export default { loadPhotoAsync: async () => sampleLoadedPhoto };
