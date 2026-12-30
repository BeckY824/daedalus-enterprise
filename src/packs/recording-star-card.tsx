/** 装配层：录音附件上的提名钮（解耦，T-1707）。它包着附件本身：没装时附件照画，只是没有提名 */
import type { ComponentProps } from "react";
import { 装着 } from "./installed";
import 提名钮 from "@/packs/coach/lib/packs/coach/lib/components/RecordingStarButton";

export function RecordingStarButton(props: ComponentProps<typeof 提名钮>) {
  return 装着("教练") ? <提名钮 {...props} /> : props.children({ 提名: null, 旁: null });
}
