import { 删除申请开着 } from "@/lib/enterprise/delete-request-core";
import { 核手填原因 } from "@/lib/enterprise/reason-text";
import { 读原因门槛 } from "@/lib/enterprise/reason-text-db";

/**
 * 删客户的原因（T-1025，开关 delete-request 开着才核）：字数同填写框，而且必须是人这一轮自己说的话，AI 编的理由不算。
 * 关着 = 照旧，不核、卡上不带
 */
export async function 删除原因原话(写: unknown, 原话: string | undefined): Promise<{ ok: true; 带: { 原因?: string } } | { ok: false; error: string }> {
  if (!删除申请开着()) return { ok: true, 带: {} };
  const 净 = (s: string) => s.replace(/[\s\p{P}]/gu, "");
  const 核 = 核手填原因(写, await 读原因门槛(), "删除");
  if (核.ok && 净(核.值) && 净(原话 ?? "").includes(净(核.值))) return { ok: true, 带: { 原因: 核.值 } };
  return { ok: false, error: `删除客户要写原因，由人自己说：先问他为什么要删，再把他这一轮的原话照抄进 reason，不要替他写或改写${核.ok ? "" : `（现在的：${核.error}）`}` };
}
