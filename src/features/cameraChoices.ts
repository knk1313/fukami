import type { Choice } from "../components/ChoiceChips";
import { lookPresets } from "../lut";
import { NO_LOOK_ID, NO_LOOK_NAME } from "./viewfinderLook";

/** 撮る画面と仕上げる画面で選べるカメラ（フィルター）。先頭の iPhone は、フィルターを当てない */
export const cameraChoices: readonly Choice[] = [
  { id: NO_LOOK_ID, label: NO_LOOK_NAME },
  ...lookPresets.map((p) => ({ id: p.id, label: p.name, description: p.description })),
];
