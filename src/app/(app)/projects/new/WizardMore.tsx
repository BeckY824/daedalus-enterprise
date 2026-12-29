"use client";
/**
 * 手机建档弹窗先只露必填和已经有字的格，其余收在「更多信息」里（T-1457）。
 * 直接给格子打 data-fold 标记，不逐格改向导；露出来过的格记 data-shown，之后不再收（清空、改字时格子不会从手底下消失）。
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "antd";
import { 清名片待传 } from "./wizard-card";

const 有字 = (格: Element) =>
  [...格.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input:not([type=hidden]), textarea")].some((x) => (x.type === "checkbox" || x.type === "radio" ? (x as HTMLInputElement).checked : !!x.value.trim()))
  || !!格.querySelector(".ant-select-content-has-value, .ant-select-selection-item");

export function 露出格(格: Element | null) {
  格?.removeAttribute("data-fold");
  格?.setAttribute("data-shown", "");
}

export default function WizardMore({ 收, 缺 }: { 收: boolean; /** 还缺东西的格（data-ge 名） */ 缺: readonly string[] }) {
  const 根 = useRef<HTMLDivElement>(null);
  const [全开, set全开] = useState(false);
  // 本组件和向导同生共死：向导关掉，拍过的名片原图也丢掉
  useEffect(() => 清名片待传, []);
  // 每次向导重画都重看一遍：粘贴、名片填进收起的格，红字、缺项出现，都在这里露出来
  useLayoutEffect(() => {
    let n = 0;
    for (const 格 of 根.current?.parentElement?.querySelectorAll(".cr-grid .cr-field") ?? []) {
      // 公海领取 / 重复咨询那几格是槽自己摆的（分给谁必选），不收
      if (格.closest(".dc-claim-body")) continue;
      const ge = 格.getAttribute("data-ge");
      if (!收 || 全开 || 格.hasAttribute("data-shown")) 格.removeAttribute("data-fold");
      // 缺「来源」时紧跟着的「渠道触点」格一起露（两格填一格就行，T-1485）
      else if (格.querySelector(".cr-req, .cr-err, .cr-warn") || (ge && 缺.includes(ge)) || (缺.includes("来源") && 格.previousElementSibling?.getAttribute("data-ge") === "来源") || 有字(格)) 露出格(格);
      else { 格.setAttribute("data-fold", ""); n++; }
    }
    if (根.current) 根.current.hidden = n === 0;
  });
  return (
    <div ref={根} className="cr-more-info" hidden>
      <Button block onClick={() => set全开(true)}>更多信息</Button>
    </div>
  );
}
