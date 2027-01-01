"use client";
import { useFocusFlash } from "@/lib/use-focus-flash";
import { useUnfold } from "@/components/project/ProjectFold";

/** 项目下一步到期提醒点进来（?focus=next，T-1117）：摆在「下一步」那一行里面，资料块收着先展开，再滚过去闪一下 */
export default function NextStepFocus() {
  const 展开 = useUnfold();
  useFocusFlash((v) => {
    if (v !== "next") return null;
    展开();
    return '[data-focus="next"]';
  });
  return null;
}
