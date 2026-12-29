/**
 * 新建客户弹窗「拍名片」（T-1457）：名片认出来的字段 → 认出。认法、拆法同首页名片键（lib/card-scan），邮箱不填。
 * 单独一个文件：lib/card-scan/form 点了「拍名片」才下载，不跟着向导进首屏
 */
import { 名片转表单, 是国内座机 } from "@/lib/card-scan/form";
import type { 字段 } from "@/lib/card-scan/parse";
import type { AI附加 } from "@/lib/card-scan/ai";
import type { 认出, 认出的号 } from "./wizard-prefill";

export function 名片认出(f: 字段, 附加?: AI附加 | null): 认出 {
  const { 填 } = 名片转表单(f, true, 附加, true);
  // 传真不要；手机排第一
  const 电话们 = f.phones
    .filter((p) => p.类 !== "传真")
    .sort((a, b) => Number(b.类 === "手机") - Number(a.类 === "手机"))
    .map((p): 认出的号 => ({
      kind: p.类 === "WhatsApp" ? "whatsapp" : 是国内座机(p) ? "landline" : "phone",
      value: p.e164.replace(/^\+86(?=1[3-9]\d{9}$)/, ""),
    }));
  // 没有人名的名片，姓名格里放的是公司：不再当联系人
  return { 公司: 填.school, 联系人: 填.name === 填.school ? "" : 填.name, 微信: 填.wechat, 电话们 };
}
