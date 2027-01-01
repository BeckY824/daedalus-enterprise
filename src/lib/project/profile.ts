import { AsyncLocalStorage } from "node:async_hooks";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "../prisma";
import { 查完再写 } from "../check-then-write";
import { 可选项, 选的原因 } from "@/lib/biz-core/dict";
import { 项目画像项, 去不填, type 项目画像键 } from "@/lib/biz-core/dict-kinds";
import { 按必填推进详, 带推进, type 推前 } from "./db"; import { 能管项目 } from "@/lib/biz-core/project-can";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 节点推进生效 } from "@/lib/biz-core/required";
import { 客户状态自动, 跟着项目重算 } from "@/lib/enterprise/cust-status-auto-db";
import { 读产品需求, 存产品需求 } from "./profile-rules";
import { 权限组织 } from "@/lib/biz-core/org";
import { 只看换话 } from "@/lib/biz-core/permissions";
import { 读现值, 同值 } from "./profile-suggest";

type 谁 = { id: string; role: string };

/**
 * 事务内留痕（补画像撤回，E-535）：撤回要把「谁撤的、撤了什么」和改回去的那次写入落在同一个事务里（要么都有、要么都没有）。
 * 撤回方用 带事务内留痕(写, fn) 把 fn（调 改项目画像Action）包起来，改项目画像 在真写入的事务里取走并执行；不包的调用不受影响。
 * 走 AsyncLocalStorage（按调用链隔离）：同一个人同一个项目同时逐项退两项，各带各的留痕，不会串；
 * 不经 Action 参数：参数是浏览器能伪造的，伪造不了一条「撤销」留痕
 */
type 事务 = Prisma.TransactionClient;
export type 事务内留痕写 = (tx: 事务, 变了: 画像字段[]) => Promise<void>;
type 事务内留痕上下文 = { 写: 事务内留痕写; /** 取过一次就置 true：同一调用链里后面再写画像不再带这条留痕（防嵌套多记 ai_undo） */ 用过?: boolean; /** 写前期望值：键 → 现值；事务内读到的不一样就不写 */ 期望?: Partial<Record<画像字段, string[]>>; /** 粘贴直写第二步（home-paste-autoadvance 显式关）：这次写画像不顺带按必填推进（同样不经 Action 参数，浏览器伪造不了） */ 不推进?: boolean; /** 同一事务里写之前再查一遍（回 拒 整次不写；不推 = 不顺带推进） */ 前?: (tx: 事务) => Promise<{ 拒?: string; 不推?: boolean }>; /** 推进之后、提交之前记账，抛错整笔回滚 */ 后?: (tx: 事务, 推进: string[]) => Promise<void> };
const 事务内留痕 = new AsyncLocalStorage<事务内留痕上下文>();
export function 带事务内留痕<T>(写: 事务内留痕写, fn: () => Promise<T>, 期望?: Partial<Record<画像字段, string[]>>, 选项?: Pick<事务内留痕上下文, "不推进" | "前" | "后">): Promise<T> {
  return 事务内留痕.run({ 写, 期望, ...选项 }, fn);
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
export async function 改项目画像(me: 谁, projectId: string, patch: 画像改动): Promise<{ ok: true; 变了: 画像字段[]; 自动推到?: string[]; 原约?: string; 推前?: 推前; 推记?: string } | { ok: false; error: string; 原因?: "改过" | "已退" }> {
  // 只取一次：同一调用链里第二次写画像拿不到（事务重试用的是这里取到的局部变量）
  const 店 = 事务内留痕.getStore();
  const 留 = 店 && !店.用过 ? 店 : undefined;
  if (店) 店.用过 = true;
  const org = await 权限组织();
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
  // 真变了任一项就按必填推一次（同 改项目：一次一格；组员改不了画像，公海 / 待分配 / 节点推进不管的由 按必填推进 挡）。
  // 节点推进没生效时不多读客户状态开关
  const 规则 = await 生效组织规则();
  const 推 = 节点推进生效(规则) && !留?.不推进;
  const 状态开 = 推 ? await 客户状态自动() : false;
  return 查完再写(async (tx) => {
    const p = await tx.project.findUnique({ where: { id }, select: { id: true, ownerId: true, pooledAt: true, customerId: true } });
    if (!p) return { ok: false as const, error: "这个项目已经不在了，刷新看看" };
    if (!能管项目(me, p, org)) return { ok: false as const, error: p.pooledAt ? "这个项目在公海里，先领取再改" : 只看换话(org, me.id, "只有项目负责人能改") };
    if (留?.期望) {
      // 撤回：写前在事务里再核一遍「现值仍是写进去的值」，不一样就不写（外面的核对到这里之间可能被人改了）
      const 现 = 读现值((await tx.project.findUnique({ where: { id }, select: 画像列 })) as unknown as Record<string, unknown>);
      const 不符 = 变了.filter((k) => 留.期望![k] && !同值(现[k], 留.期望![k]!));
      if (不符.length) {
        // 现值已经是要改回去的值 = 并发的另一次刚退过了；否则是写入后被人又改过
        const 目标 = (k: 画像字段): string[] => (k === "productNeeds" ? 读产品需求(新[k] ?? null) : 新[k] ? [新[k]!] : []);
        const 已退 = 不符.every((k) => 同值(现[k], 目标(k)));
        return { ok: false as const, error: 已退 ? "这一项已经退回去过了" : "这一项写入后又改过，不能退", 原因: 已退 ? ("已退" as const) : ("改过" as const) };
      }
    }
    const 前果 = await 留?.前?.(tx);
    if (前果?.拒) return { ok: false as const, error: 前果.拒 };
    await tx.project.update({ where: { id }, data: Object.fromEntries(变了.map((k) => [k, 新[k] ?? null])) });
    if (留) await 留.写(tx, 变了);
    const { 到: 推进, 推前 } = 推 && !前果?.不推 ? await 按必填推进详(tx, 规则, me, p.id) : { 到: [], 推前: undefined };
    if (推进.length) await 跟着项目重算(tx, 状态开, [p.customerId]);
    await 留?.后?.(tx, 推进);
    // 这次自动推写出的那条节点变更：整张撤回时凭它认「之后没人动过节点」（T-1670）
    const 推记 = 推前 ? (await tx.projectNodeLog.findFirst({ where: { projectId: p.id, toNode: 推进[0] }, orderBy: [{ at: "desc" }, { id: "desc" }], select: { id: true } }))?.id : undefined;
    return { ok: true as const, 变了, ...带推进(推进, 推前), ...(推前 ? { 推前, 推记 } : {}) };
  });
}
