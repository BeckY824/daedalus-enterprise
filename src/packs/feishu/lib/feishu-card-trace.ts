/**
 * 飞书确认卡留底（T-1830 乙）：人点确认写成后，记拟的稿和实际写进去的。开关、吞错都在 ai-card-trace 里。
 * 自动直写不经这里。
 */
import { createHash } from "node:crypto";
import type { Proposal } from "@/lib/agent/proposals";
import { 记原卡, 记确认, 记撤销按前缀 } from "@/lib/enterprise/ai-card-trace";
import { 读草稿 } from "@/packs/feishu/lib/feishu-direct";
import type { 项目判 } from "@/packs/feishu/lib/feishu-project-pick";

type 格们 = Record<string, unknown>;

/** 沟通卡的原稿：草稿里的卡；卡上写着「将记到项目：某某」（只有一个项目）的，那个项目算稿里的。没有草稿给 null */
export function 沟通原稿(draftJson: string | null, 项目: 项目判 | undefined): { 号源: object; 稿: 格们 } | null {
  const 卡 = 读草稿(draftJson)?.卡;
  if (!卡 || 卡.kind !== "add_followup") return null;
  const 单 = 项目?.种 === "单个" ? 项目.项目id : null;
  return { 号源: 卡, 稿: { ...(单 ? { projectId: 单 } : {}), ...(卡 as unknown as 格们) } };
}

const 卡号头 = (入站id: string) => `飞书:${入站id}:`;

/** 这条入站行记的沟通撤掉之后调：只标沟通卡，待办那些没撤 */
export const 沟通撤了 = (userId: string, 入站id: string) => 记撤销按前缀(userId, 卡号头(入站id), "add_followup");

/** 包住写卡：写成了才记。原稿取不到就只写不记 */
export function 留底写卡<参 extends unknown[], 果 extends { ok: boolean }>(
  写: (我: { id: string; 视图由?: unknown }, 卡: Proposal, ...参: 参) => Promise<果>,
  入站id: string,
  原稿: (交: Proposal) => { 号源: object; 稿: 格们 } | null,
) {
  return async (我: { id: string; 视图由?: unknown }, 交: Proposal, ...参: 参): Promise<果> => {
    const r = await 写(我, 交, ...参);
    const 原 = r.ok ? 原稿(交) : null;
    if (原) {
      const 卡号 = 卡号头(入站id) + createHash("sha256").update(JSON.stringify(原.号源)).digest("hex").slice(0, 16);
      const 稿: 格们 = { ...原.稿 };
      // 项目、联系人是写入链自己清掉的（这次没带），不算人改
      for (const k of ["projectId", "contactId", "contactName"]) if ((交 as unknown as 格们)[k] === undefined) delete 稿[k];
      await 记原卡(我, [{ ...稿, kind: 交.kind, 卡号 }]);
      await 记确认(null, 我.id, 卡号, 交);
    }
    return r;
  };
}
