/**
 * 结算写入的常量和话术（金额第一刀，1212A-67C；不碰库，界面、项目合并、服务端共用）。规矩见 lib/project/settle-write.ts 文件头。
 * 谁改这里的话，tests/ent-settle-write.test.ts 里逐句钉着。
 */
import { 结算底价名 } from "./settle-names";

/** 操作日志的动作名（AuditLog.action，entity = Project）：填 / 确认 / 撤销确认；退出订单阶段退回确认用 settle-exit（和撤销同样记提成退回） */
export const 填结算动作 = "settle-fill";
export const 确认结算动作 = "settle-confirm";
export const 撤销结算动作 = "settle-revoke";
export const 退出订单结算动作 = "settle-exit";
/** 确认之后单独改「已开票金额」（只动这一格，不动结算状态 / 确认人 / 提成） */
export const 改已开票动作 = "settle-invoiced";
/** 财务补 / 改结算底价（订单阶段、「财务管理」开着；和「填结算」「改已开票金额」同一套，进客户历史变更 → 项目）；底价的钱数只给看得到底价的人 */
export const 补底价动作 = "settle-base";
/** 撤销确认退回「被更正过的提成」时另留的一条记录（只有系统管理员在操作日志页看得到，不进客户历史变更 / 项目变更记录，不在 结算动作们 里） */
export const 退回已更正提成动作 = "settle-revoke-commission";
export const 撤销确认对不上话 = "页面上看到的确认已经不是库里现在这一次了（刚被别人撤销或重新确认过，或页面是旧的），请刷新页面核对后再操作";
/** 填结算 / 补结算底价时，库里的结算金额、币种、底价、已开票金额和打开时看到的不一样（别人刚改过）；界面收到就刷新、框里已填的留着 */
export const 填数对不上话 = "刚有人改过，已刷新，请核对后再存";
export const 确认数对不上话 = "页面上的结算金额、币种或底价和库里不一致（刚被别人改过，或页面是旧的），请刷新页面核对后再确认";
export const 结算动作们 = [填结算动作, 确认结算动作, 撤销结算动作, 退出订单结算动作, 改已开票动作, 补底价动作] as const;
export const 是结算动作 = (a: string) => (结算动作们 as readonly string[]).includes(a);

/** 库里 Project.settleSource 的取值 */
export const 结算来源 = { 财务填: "财务填", 历史迁移: "历史迁移" } as const;

export const 结算关着话 = "财务管理还没开，不能填结算";
export const 非企业版话 = "结算只在企业版有";
export const 不能填结算话 = "只有系统管理员或财务能填结算、确认结算";
export const 不能撤销结算话 = "只有系统管理员能撤销结算确认";
export const 项目不在话 = "这个项目已经不在了，刷新看看";
export const 不是订单话 = "只有订单阶段的项目能填结算";
export const 异常项目话 = "这个项目是异常状态（作废 / 丢单 / 停滞），不能填结算";
export const 已确认不能填话 = "结算已经确认，不能直接改；填错了请系统管理员先撤销确认，写明原因";
export const 没填不能确认话 = "还没有填结算金额，先填再确认";
export const 已确认过话 = "结算已经确认过了";
export const 没确认不能改开票话 = "结算还没确认，已开票金额请在「填结算」里一起填";
export const 没确认不能撤销话 = "这个项目的结算还没有确认，不用撤销";
export const 撤销要原因话 = "撤销确认要写原因";
export const 原因太长话 = "撤销原因最多 200 个字";
export const 原因上限 = 200;
export const 改开票要原因话 = "改已开票金额要写原因";
export const 改开票原因太长话 = "改已开票金额的原因最多 200 个字";
export const 币种必填话 = "结算币种必填，请选一个币种";
export const 币种不认话 = (币: string) => `不认识的币种「${币}」，请从列表里选`;
export const 金额格式话 = (名: string) => `${名}要是数字`;
export const 金额负数话 = (名: string) => `${名}不能是负数`;
/** 0 的口径：拆单没写结算金额 / 底价填 0 怎么算，先拒并说明（等 Even 定了再放） */
export const 金额零话 = (名: string) => `${名}不能是 0：0 算没填还是真的 0 还没定口径，先填大于 0 的数；确实为 0 请找系统管理员`;
export const 金额太大话 = (名: string) => `${名}太大了，请核对后再填`;
export const 小数位话 = (名: string) => `${名}最多两位小数`;
export const 提成已固定不能改底价话 = "这个项目的提成已经固定，底价不能再改；要改请系统管理员走「更正实际提成」";
export const 上线前已固定不能撤话 = "这个项目的提成在结算确认之前就已经固定了，不能撤销确认；要改提成请系统管理员走「更正实际提成」";
export const 订单预计金额只读话 = "订单阶段预计成交金额只能看，不能改；要改结算金额请财务在「结算」里填";
export const 订单底价由财务话 = `订单阶段的${结算底价名}由财务在结算里填`;
/** 项目合并拦话：「X」结算已确认，不能合并（和「已开票，不能合并」同一个说法） */
export const 结算已确认不能合并 = (名: string) => `「${名 || "未命名项目"}」结算已确认，不能合并`;
export function 结算拦合并(p: { name: string; settleStatus?: string | null }): string[] {
  return p.settleStatus === "已确认" ? [结算已确认不能合并(p.name)] : [];
}
/** 导入跳过订单阶段预计成交金额那一格：进「没写进去的」明细的原因 */
export const 导入订单金额已锁话 = "订单阶段预计成交金额已锁，这一格没改（结算金额由财务在系统里填）";
/** 撤回 / 恢复导入时项目已在订单阶段（预计成交金额只读）：这一行不动，写明 */
export const 导入撤回订单金额已锁话 = "项目现在在订单阶段，预计成交金额只读，这一行没动（撤回、恢复都不改它）；要改金额请财务在「结算」里填";
export const 导入撤回填过结算话 = "项目填过结算金额或已开票金额（含待确认的），不能撤回、也不能恢复；要改请财务或系统管理员在「结算」里处理";
/** 项目上有没有填过结算 / 已开票金额（含待确认）：撤回导入要看（删项目、改阶段会把财务填的钱带走 / 退回） */
export const 填过结算 = (p: { settleStatus?: string | null; settleAmount?: number | null; invoicedAmount?: number | null }) => p.settleStatus != null || p.settleAmount != null || p.invoicedAmount != null;

/** 提成没固定的原因（确认时给界面说一句） */
export const 没固定原因 = {
  没底价: "底价还没填，补上底价那一刻会自动固定提成",
  线下结清: "提成已线下结清，不在系统计提",
  待判定: "提成待判定，等销售管理选好再算",
  异常: "项目是异常状态，提成不计",
  币种对不上: "底价币种和结算币种对不上，请按结算币种重填底价",
  已固定: "提成之前已经固定过，保持不变",
} as const;

/** 历史变更项目块 / 变更记录里一条结算操作的文字（invoiced.ts 已开票历史文 转进来）。不写提成金额：财务也看得到客户历史变更 */
/** 谁能在历史里看到哪些钱（服务端按人算好再传进来，不传 = 一个钱数都不出）：金额 = 结算金额、已开票金额；底价 = 项目底价（只给能看提成或能填结算的人，教练不给） */
export type 结算可见 = { 金额: boolean; 底价: boolean };
export const 结算啥也不见: 结算可见 = { 金额: false, 底价: false };
export function 结算历史文(a: { action: string; detail: string | null }, 叫: (id: string | null) => string | null, 看: 结算可见 = 结算啥也不见): { 文: string; 因: string[] } {
  type 面 = { 结算金额?: number | null; 币种?: string | null; 状态?: string | null; 已开票金额?: number | null; 底价?: number | null };
  let d: { 改前?: 面; 改后?: 面; 原因?: string; 固定了提成?: boolean; 退回提成?: number; 负责人?: string | null } = {};
  try { d = a.detail ? JSON.parse(a.detail) : {}; } catch { /* 明细坏了只写动作 */ }
  const 钱 = (n: number | null | undefined, 币?: string | null) => (typeof n === "number" ? `${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}${币 ? ` ${币}` : ""}` : "—");
  const 负责 = typeof d.负责人 === "string" ? [`负责人 ${叫(d.负责人) ?? "已不在的成员"}`] : [];
  const 前 = d.改前 ?? {}, 后 = d.改后 ?? {};
  if (a.action === 填结算动作) {
    return {
      文: "填结算（待确认）",
      因: [
        ...(看.金额 ? [`结算金额 ${钱(前.结算金额, 前.币种)} → ${钱(后.结算金额, 后.币种)}`] : []),
        ...(看.金额 && 前.已开票金额 !== 后.已开票金额 ? [`已开票金额 ${钱(前.已开票金额)} → ${钱(后.已开票金额)}`] : []),
        ...(看.底价 && 前.底价 !== 后.底价 ? [`底价 ${钱(前.底价)} → ${钱(后.底价)}`] : []),
        ...负责,
      ],
    };
  }
  if (a.action === 确认结算动作) return { 文: "确认结算", 因: [...(看.金额 ? [`结算金额 ${钱(后.结算金额, 后.币种)}`] : []), ...(看.金额 && d.固定了提成 ? ["提成已按它固定"] : []), ...负责] };
  if (a.action === 撤销结算动作) return { 文: "撤销结算确认", 因: [...(d.原因 ? [`原因：${d.原因}`] : []), ...(看.金额 && d.退回提成 ? ["因这次确认固定的提成已退回"] : []), ...负责] };
  if (a.action === 补底价动作) return { 文: `补${结算底价名}`, 因: [...(看.底价 ? [`底价 ${钱(前.底价, 前.币种)} → ${钱(后.底价, 后.币种)}`] : []), ...负责] };
  if (a.action === 改已开票动作) return { 文: "改已开票金额", 因: [...(d.原因 ? [`原因：${d.原因}`] : []), ...(看.金额 ? [`已开票金额 ${钱(前.已开票金额)} → ${钱(后.已开票金额)}`] : []), ...负责] };
  return { 文: "退出订单阶段，结算确认退回待确认", 因: ["再进订单要重新确认"] };
}
