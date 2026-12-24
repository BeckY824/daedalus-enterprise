/**
 * 改联系人记改前值（客户 E-628 四-3，12-02 上线）：所有改联系人 / 联系方式的入口走这里，
 * 操作日志 detail 带「改前」「改后」两份值；号码变了的，另在客户上记一行资料修改（原值 → 新值），历史变更页（改动行们）直接看得到。
 * 号码字段名带「号码」二字：历史变更页按字段名给号码打码（history-data.ts 号码字段），原值、新值照那条口径脱敏。
 * 写日志失败不连累业务（recordAudit 自己吞）。
 */
import { recordAudit, type Actor } from "@/lib/audit";
import { 号码种类表, 种类叫法, 联系人号码们 } from "./customer-v2-db";

export type 联系方式源 = {
  phone: string | null | undefined;
  email: string | null | undefined;
  wechat: string | null | undefined;
  /** 子表几行（有就按它，没有按老三格拼，同 联系人号码们） */
  contactMethods?: readonly { kind: string; value: string }[] | null;
};

/** 「手机 138…；邮箱 a@b」；一格都没有写「（空）」。类型叫法走字典（换类型 = 这段文字里的类型名变了） */
export async function 联系方式文(源: 联系方式源): Promise<string> {
  const 表 = await 号码种类表();
  const 行们 = 联系人号码们({ phone: 源.phone ?? null, email: 源.email ?? null, wechat: 源.wechat ?? null }, 源.contactMethods ?? []);
  return 行们.map((x) => `${种类叫法(表, x.kind)} ${x.value}`).join("；") || "（空）";
}

export type 联系人快照 = { 姓名: string | null | undefined; 职位?: string | null; 联系方式: string };

/** Contact 那条日志 detail 里的「改前」「改后」；改前改后一样（没改点了保存）回 null：不写「改前」，放回留痕也就不算改过联系人 */
export function 前后明细(前: 联系人快照, 后: 联系人快照): { 改前: ReturnType<typeof 取快照>; 改后: ReturnType<typeof 取快照> } | null {
  const a = 取快照(前), b = 取快照(后);
  return a.姓名 === b.姓名 && a.职位 === b.职位 && a.联系方式 === b.联系方式 ? null : { 改前: a, 改后: b };
}
const 取快照 = (s: 联系人快照) => ({ 姓名: s.姓名 ?? "", 职位: s.职位 ?? "", 联系方式: s.联系方式 });

/** 号码变了：在客户上记一行资料修改，历史变更页「资料修改」里显示「联系人「X」联系号码：旧 → 新」。没变不记 */
export async function 记联系号码改动(a: { user: Actor; customerId: string; 姓名: string; 前: string; 后: string; /** 不是人手改的，摘要里写明 */ 摘要注?: string }) {
  if (a.前 === a.后) return;
  const 名 = a.姓名 || "—";
  await recordAudit({
    user: a.user, action: "update", entity: "Customer", entityId: a.customerId,
    summary: `修改联系人「${名}」的联系号码${a.摘要注 ? `（${a.摘要注}）` : ""}`,
    detail: [{ 字段: `联系人「${名}」联系号码`, 原值: a.前, 新值: a.后 }],
  });
}
