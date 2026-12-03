// 見本（preview/）だけで読むモジュールの型

declare module "*.jpg" {
  const url: string;
  export default url;
}

// react-native-web は型を持たない。見本では react-native と同じ形として扱う
declare module "react-native-web" {
  export * from "react-native";
}
