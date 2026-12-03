// 見本では、react-native を react-native-web に置き換える。撮影の画面を iPhone の作りで描くため、Platform.OS だけを ios にする
import { Platform as WebPlatform } from "react-native-web";

export * from "react-native-web";

export const Platform = {
  ...WebPlatform,
  OS: "ios" as const,
  select: <T,>(options: { ios?: T; default?: T }) => ("ios" in options ? options.ios : options.default),
};
