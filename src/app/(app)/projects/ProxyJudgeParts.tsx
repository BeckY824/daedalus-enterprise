"use client";

/**
 * 「代判」的按钮（E-1006 / E-1012，T-0899；判无效的框在 ProxyInvalidBody，点开才载）：项目页的线索验证面板（LeadVerifyPanel）和「待复核的线索」（VerifyInbox）共用这一份。
 * 只管画，不引 actions：交给谁、判完怎样由用的那边定。
 */
import { Button } from "antd";
import { 其他没写好 } from "@/lib/enterprise/dict-kinds";
import { 手填原因缺话, type 原因门槛 } from "@/lib/enterprise/reason-text";
import { 步叫法 } from "@/lib/project-core/lead-verify-words";
import { 缺有效沟通还差 } from "@/lib/project/stage-gates";
import type { 验证钟步 } from "@/lib/project/lead-verify-creator";

export type 代判资格 = { 步: 验证钟步; 称: string; 选项: ("有效" | "无效" | "接受复核")[]; 缺项?: string[] };

/** E-1012：代判有效 / 接受复核和正常判有效同一道门（服务端 代判缺有效沟通 算好给的缺项），缺着按钮灰、写明缺哪几项 */
const 代判缺of = (代判: 代判资格): string[] => (代判.选项.some((o) => o === "有效" || o === "接受复核") && 代判.步 !== "市场复核" ? 代判.缺项 ?? [] : []);
export const 代判无效标题 = (步: 验证钟步) => `代判：${步叫法[步] ?? 步}判无效`;
/** 门槛给了 = 手写原因开着（T-1086）：只看字数 */
export const 无效原因写好 = (原因: string | null, 选项: readonly string[], 门槛?: 原因门槛 | null) => (门槛 ? !手填原因缺话(原因 ?? "", 门槛, "判无效") : 选项.length > 0 ? !!原因 && !其他没写好(原因) : !!原因?.trim());

export function ProxyJudgeButtons({ 代判, 忙, on判, on无效 }: {
  代判: 代判资格; 忙: boolean;
  /** 代判有效 / 代判接受复核：点了就交 */
  on判: (选: { 有效: true } | { 接受: true }) => void;
  /** 代判无效：先开框写原因 */
  on无效: () => void;
}) {
  const 缺 = 代判缺of(代判);
  return (
    <div className="lead-verify-proxy" data-testid="lead-verify-proxy">
      <div className="lead-verify-proxy-h" data-testid="lead-verify-proxy-title">这一步已等 90 分钟，由你（{代判.称}）代判：{步叫法[代判.步] ?? 代判.步}</div>
      <div className="lead-verify-proxy-btns">
        {代判.选项.includes("无效") && (
          <Button size="small" danger disabled={忙} onClick={on无效} data-testid="lead-verify-proxy-invalid">代判无效</Button>
        )}
        {代判.选项.includes("有效") && (
          <Button size="small" type="primary" disabled={忙 || 缺.length > 0} onClick={() => on判({ 有效: true })} data-testid="lead-verify-proxy-valid">代判有效</Button>
        )}
        {代判.选项.includes("接受复核") && (
          <Button size="small" type="primary" disabled={忙 || 缺.length > 0} onClick={() => on判({ 接受: true })} data-testid="lead-verify-proxy-accept">代判接受复核</Button>
        )}
      </div>
      {缺.length > 0 && (
        <div className="lead-verify-proxy-help" data-testid="lead-verify-proxy-miss">
          {缺有效沟通还差(缺)}。
          {代判.步 === "销售终验" ? "只能等负责人补齐后再代判接受复核。" : "可以先代判无效，或等负责人补齐后再代判有效。"}
        </div>
      )}
      {代判.步 === "销售终验" && <div className="lead-verify-proxy-help">负责人确认这一步只能代判「接受复核」；要提异议只能负责人本人提。</div>}
    </div>
  );
}
