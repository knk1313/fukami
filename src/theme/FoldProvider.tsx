import { createContext, type ReactNode, useContext, useState } from "react";
import { StyleSheet } from "react-native";

import { type FoldRect, FoldView } from "../../modules/fukami-depth";

const FoldContext = createContext<FoldRect | null>(null);

/** 半開きの折り目の帯を、中の画面に配る。画面いっぱいに置く */
export function FoldProvider({ children }: { children: ReactNode }) {
  const [fold, setFold] = useState<FoldRect | null>(null);
  return (
    <FoldContext.Provider value={fold}>
      <FoldView style={StyleSheet.absoluteFill} pointerEvents="none" onFoldChange={({ nativeEvent }) => setFold(nativeEvent.fold ?? null)} />
      {children}
    </FoldContext.Provider>
  );
}

export function useFold(): FoldRect | null {
  return useContext(FoldContext);
}
