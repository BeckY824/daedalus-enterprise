/** 判线索出卡时用的两样：无效原因怎么收、复核 / 终判的理由预填 */
import { 可选项 } from "@/lib/biz-core/dict";
import { 收手写 } from "@/lib/biz-core/reason-write";
import { 读原因门槛 } from "@/lib/biz-core/reason-text-db";
import type { 验证步 } from "./project-proposals";

/** T-1086：开关开着收手写整句，不按字典拦、卡上不给下拉 */
export async function 无效原因选项() {
  const 门 = 收手写() ? await 读原因门槛() : null;
  const 原因们 = 门 ? [] : await 可选项("invalid");
  return { 门, 原因们 };
}

/** 复核 / 终判判无效要写一句（T-1853）：出卡时把理由填进「说明」格，人看得见改得了。只在出卡填：落库时重收不补，清空就是没写 */
export const 带理由 = (判: string, 步: 验证步, 理由: string) => (判 === "无效" && (步 === "市场复核" || 步 === "总管理终判") ? { 说明: 理由 } : {});
