import type { Prisma } from "@/generated/prisma";
import { prisma } from "../prisma";
import { 查完再写 } from "../check-then-write";
import { 企业版 } from "@/lib/enterprise/switch";
import { 可选项, 选的原因 } from "@/lib/enterprise/dict";
import { 项目画像项, 去不填, type 项目画像键 } from "@/lib/enterprise/dict-kinds";
import { 能管项目, 按必填推进 } from "./db";
import { 生效组织规则 } from "./org-rules-store";
import { 节点推进生效 } from "./required";
import { 客户状态自动, 跟着项目重算 } from "@/lib/enterprise/cust-status-auto-db";
import { 读产品需求, 存产品需求 } from "./profile-rules";
import { 权限组织 } from "@/lib/enterprise/org";

type 谁 = { id: string; role: string };

/**
 * 事务内留痕预约（补画像撤回，E-535）：撤回要把「谁撤的、撤了什么」和改回去的那次写入落在同一个事务里（要么都有、要么都没有）。
 * 撤回方在调 改项目画像Action 之前按（人, 项目）预约一个函数，改项目画像 在真写入的事务里取走并执行；不预约的调用不受影响。
 * 放在服务端模块内存里、不经 Action 参数：参数是浏览器能伪造的，伪造不了一条「撤销」留痕
 */
type 事务 = Prisma.TransactionClient;
const 预约们 = new Map<string, (tx: 事务, 变了: 画像字段[]) => Promise<void>>();
const 预约键 = (userId: string, projectId: string) => `${userId}\u0001${projectId}`;
export function 预约事务内留痕(userId: string, projectId: string, 写: (tx: 事务, 变了: 画像字段[]) => Promise<void>): () => void {
  const k = 预约键(userId, projectId);
  预约们.set(k, 写);
  return () => { if (预约们.get(k) === 写) 预约们.delete(k); };
}

/** 画像各列的 select（按 项目画像项 生成，加项不用改这里） */
const 画像列 = Object.fromEntries(项目画像项.map((x) => [x.键, true])) as Record<项目画像键, true>;

/** 改画像传的：各项（见 项目画像项），没传的不动；单选传 null / 空 / 「不填」= 清掉，多选传 [] = 清掉 */
export type 画像改动 = Partial<Record<Exclude<项目画像键, "productNeeds">, string | null>> & { productNeeds?: string[] | null };
export type 画像字段 = 项目画像键;

/**
 * 项目画像（企业版 P11，迁移 087）：预算能力、价格感知、决策链路、需求状态（单选）、需求类型（多选，10-31 前叫产品需求，列 productNeeds）；
 * 10-31 加七项单选（迁移 102）：采购周期、产品匹配、价值认同、决策触达、竞品信息、部署条件、场地现状。
 * 所在地（地址四格 + 详细地址）定稿 -2 版改成和客户地址一套，挪到「编辑项目」里（db.ts 改项目），不走这里。
 * 谁能改同 改项目：能管项目（负责人本人、老板、主管；公海里的先领取）。
 * 选项来自企业字典（设置 → 项目模式 里改）：新选的得是启用着的；已经存着、后来停用的那项不动它就留着（多选里也是），
 * 免得别人改了一项把停用的那项顺手抹掉。字典校验要读库，放在事务外（同 改项目 的 字段权限of）
 */
export async function 改项目画像(me: 谁, projectId: string, patch: 画像改动): Promise<{ ok: true; 变了: 画像字段[]; 自动推到?: string[] } | { ok: false; error: string }> {
  const org = await 权限组织();
  if (!企业版()) return { ok: false, error: "此版本没有项目画像" };
  if (!patch || typeof patch !== "object") return { ok: false, error: "要改什么？" };
  const id = String(projectId ?? "");
  // 事务外先按可见范围读一遍：看不到的项目和不存在一样
  const 原 = await prisma.project.findFirst({ where: { id }, select: 画像列 });
  if (!原) return { ok: false, error: "这个项目已经不在了，刷新看看" };

  const 新: Partial<Record<画像字段, string | null>> = {};
  for (const 项 of 项目画像项) {
    if (!(项.键 in patch)) continue;
    if (项.多选) {
      const v = patch.productNeeds;
      if (v != null && (!Array.isArray(v) || v.some((x) => typeof x !== "string"))) return { ok: false, error: "需求类型要选列表里的项" };
      const 选的 = (v ?? []).map((x) => x.trim()).filter(Boolean);
      const 已有 = 读产品需求(原.productNeeds);
      const 能选 = await 可选项(项.种类);
      const 不认 = 选的.find((x) => !已有.includes(x) && !能选.includes(x));
      if (不认) return { ok: false, error: `「${不认}」不在需求类型里（可能刚被停用），刷新后再选` };
      新.productNeeds = 存产品需求(选的);
    } else {
      const v = (patch as Record<string, unknown>)[项.键];
      if (v != null && typeof v !== "string") return { ok: false, error: "要选列表里的项" };
      const t = 去不填(typeof v === "string" ? v.trim() : null) ?? "";
      // 没换（含停用了还留着的那项）原样留，不再对字典
      if (t && t === 原[项.键]) { 新[项.键] = t; continue; }
      const 对 = await 选的原因(项.种类, t);
      if (!对.ok) return 对;
      新[项.键] = 对.值;
    }
  }
  const 变了 = (Object.keys(新) as 画像字段[]).filter((k) => (新[k] ?? null) !== (原[k] ?? null));
  if (!变了.length) return { ok: true, 变了 };

  // 画像各项都在必填目录里（预算能力、决策链路……需求类型；需求状态是「需求」那项的依据，lib/project/required.ts）：
  // 真变了任一项就按必填推一次（同 改项目：一次一格；组员改不了画像，公海 / 待分配 / 补全期 / 节点推进不管的由 按必填推进 挡）。
  // 节点推进没生效时不多读客户状态开关
  const 规则 = await 生效组织规则();
  const 推 = 节点推进生效(规则);
  const 状态开 = 推 ? await 客户状态自动() : false;
  return 查完再写(async (tx) => {
    const p = await tx.project.findUnique({ where: { id }, select: { id: true, ownerId: true, pooledAt: true, customerId: true } });
    if (!p) return { ok: false as const, error: "这个项目已经不在了，刷新看看" };
    if (!能管项目(me, p, org)) return { ok: false as const, error: p.pooledAt ? "这个项目在公海里，先领取再改" : 企业版() ? "只有项目负责人能改" : "只有项目负责人、老板或主管能改" };
    await tx.project.update({ where: { id }, data: Object.fromEntries(变了.map((k) => [k, 新[k] ?? null])) });
    const 留 = 预约们.get(预约键(me.id, id));
    if (留) await 留(tx, 变了);
    const 推进 = 推 ? await 按必填推进(tx, 规则, me, p.id) : [];
    if (推进.length) await 跟着项目重算(tx, 状态开, [p.customerId]);
    return { ok: true as const, 变了, ...(推进.length ? { 自动推到: 推进 } : {}) };
  });
}
