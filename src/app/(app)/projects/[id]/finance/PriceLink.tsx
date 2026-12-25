"use client";
/** 别的控件里因为参考底价被拦：旁边给到「参考底价」卡的钮；不带「请财务填」（看板气泡、首页对话卡用：价卡上有那颗钮）（T-1056） */
import { Button } from "antd";
import { 要附同意话, 不能低于话, 建议价落点, 读缺汇率话, 汇率链, 平台单照比话 } from "@/lib/project/finance-board/price-words";

export { 建议价落点 };

export function 去价链({ 话, projectId }: { 话: string | null | undefined; projectId?: string }) {
  const 缺 = 读缺汇率话(话);
  if (!缺 && ![要附同意话, 不能低于话].includes(话?.replace(平台单照比话, "") ?? "")) return null;
  return (
    <>
      <Button
        type="link" size="small" className="pc-ask" data-testid="price-jump"
        // 就地改的格子失焦就存：按下时不抢焦点
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          const 卡 = document.getElementById(建议价落点);
          // 看板、首页对话里没有这张卡：整页过去
          if (卡) 卡.scrollIntoView({ block: "start", behavior: "smooth" });
          else if (projectId) window.location.assign(汇率链(projectId, 缺 ?? []));
        }}
      >
        {缺 ? "去填" : "去参考底价卡"}
      </Button>
    </>
  );
}
