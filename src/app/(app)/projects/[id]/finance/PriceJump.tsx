"use client";
/** 别的控件里因为低于建议成交价被拦：旁边给一颗按钮，点一下到「建议成交价」卡（T-1056） */
import { Button } from "antd";
import { 要附同意话, 不能低于话 } from "@/lib/project/finance-board/price-words";

export const 建议价落点 = "project-price";

export function 去价卡({ 话 }: { 话: string | null | undefined }) {
  if (话 !== 要附同意话 && 话 !== 不能低于话) return null;
  return (
    <Button
      type="link" size="small" data-testid="price-jump"
      // 就地改的格子失焦就存：按下时不抢焦点
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => document.getElementById(建议价落点)?.scrollIntoView({ block: "start", behavior: "smooth" })}
    >
      去建议成交价卡
    </Button>
  );
}
