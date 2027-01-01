"use server";

/** 公海「领取」（从 customers/pool-actions.ts 搬出，T-1798） */
import { 无效拒话 } from "@/lib/enterprise/pool-invalid-why";
import { 客户冷却问题 } from "@/lib/biz-core/return-cooldown-db";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { 客户分出后只能销售 } from "@/lib/biz-core/owner-sales-only";
import { 公海自领问题 } from "@/lib/enterprise/recycle-cap";
import { 权限组织 } from "@/lib/biz-core/org";
import { 领公海项目准备, 领取公海项目们 } from "@/lib/flows/claim-pool-project";
import { 只读角色, 只读话of, 没设业务角色, 没业务角色不能领话, 能领公海, 不能领公海话 } from "@/lib/biz-core/permissions";
import { requireUser } from "@/lib/auth";
import { getBusiness } from "@/lib/business";
import { recordAudit } from "@/lib/audit";
import { 钉住老签约 } from "@/lib/contract-owner";
import { 公海客户放回人们 } from "@/lib/biz-core/owner-log-db";
import { 拦原负责人, 原负责人不能领回提示 } from "@/lib/project-core/pool-rules";
import { 无效的, 无效回执 } from "@/lib/enterprise/pool-invalid";
import { 带待办勾 } from "@/lib/biz-core/carry-tasks";
import { 有规矩 } from "@/lib/house-rules";
import { 起链话 } from "@/lib/enterprise/reply-overdue";
import { 同事待分配随客户通知 } from "@/lib/enterprise/notice-sources";
import { 公海领取按线拦 } from "@/lib/biz-core/pool-line-guard";
import { 领回避话们, 领回避回执 } from "@/lib/enterprise/pool-assign-avoid";
import { 领取顺带 } from "@/lib/enterprise/claim-carry";
import { 要补潜客培育 } from "@/lib/biz-core/nurture";
import { 刷新, 先恢复话, 公海客户出手, 移交中不能领 } from "@/lib/flows/pool-claim-core";
import type { 公海结果 } from "@/lib/enterprise/pool-result";

/**
 * 领取：从公海里拿出来，负责人换成我，原负责人在他身上没做完的活跟着过来（和批量分配同一条规矩）。
 * 只领还在公海里的。**在事务里逐位删公海那一行、删到了才算我领到**：两个人同时点，后到的那位删到 0 行，
 * 这一位算「已被领走」——原来查和删分在事务两边，两边都报「已领取」，负责人归后到的、活却被先到的带走了（复查）。
 * 领的时间记进 CustomerClaim：自动掉公海从它算起，领走当天没跟进，第二天不会又被扫回去。
 * 带待办（企业版 C-06，公海页页头的勾，没传按默认勾）：跟着带过来的公海项目，进公海时关掉的那批待办重新打开给我
 */
export async function 领取(ids: string[], 带待办?: boolean, 项目ids: string[] = []): Promise<公海结果> {
  const 企 = 有规矩("公海");
  const me = await requireUser();
  // E-926 第 2 题：回收次数已满时，设置里关了「暂停期间能自己去公海领」的，本人领取也停
  const 自领停 = await 公海自领问题(me.id);
  if (自领停) return { ok: false, error: 自领停 };
  const b = await getBusiness();
  const 项目们 = Array.isArray(项目ids) ? [...new Set(项目ids.filter((x): x is string => typeof x === "string" && !!x))] : [];
  // 只勾了项目行：同 领取公海项目们（一个事务、整批核持有上限）
  if (!ids.length && 项目们.length) {
    const r = await 领取公海项目们(me, 项目们, 带待办勾(带待办));
    if (!r.ok) return r;
    await 记项目领取(me, r.领到);
    const 话 = 企 ? await 起链话(r.领到) : null;
    return { ok: true, updated: 0, unchanged: 0, 没权限: 0, 项目: { 领到: r.领到, 没领到: r.没领到 }, ...(话 ? { 沟通限时: 话 } : {}) };
  }
  if (!ids.length) return { ok: true, updated: 0, unchanged: 0, 没权限: 0 };
  // 管理员只读（11-02）：公海看得到、领不走。下面的事务包着 看全部，team-scope 拦不到
  if (企 && 只读角色(me, await 权限组织())) return { ok: false, error: 只读话of(me, await 权限组织()) };
  // 没设业务角色的不能领（11-03 用户定）：权限只认业务角色，账号 ADMIN / MANAGER 不算。别人分给他（分配公海）不走这里
  if (企 && 没设业务角色(await 权限组织(), me.id)) return { ok: false, error: 没业务角色不能领话 };
  // 角色不领公海的（市管、渠运、项目组员、只看某人的，V3.5.1）
  if (企 && !能领公海(me, await 权限组织())) return { ok: false, error: 不能领公海话 };
  // 公海按业务线开着：只能领本线的（P-公海-21；关着不拦）。项目行另在 领公海项目准备 里拦
  const 别线领 = await 公海领取按线拦(prisma, me, await 权限组织(), { 客户: ids });
  if (别线领) return { ok: false, error: 别线领 };
  // T-0226：领出来就是已分出，领的人不是销售（条线总管理）不能当负责人
  const 领非销售 = await 客户分出后只能销售(me.id, ids, prisma, undefined, true);
  if (领非销售) return { ok: false, error: 领非销售 };
  // 正在移交 / 交接中的不能领（X-38 → P-转-05）：自动回收可能把等确认的客户放进公海，领走了接手人确认时就落空
  const 移交中 = await 移交中不能领(ids, "领");
  if (移交中) return { ok: false, error: 移交中 };
  // 企业版「非原负责人均可领取」（pool-rules.ts，10-26 定稿）：不让原负责人自己领回。
  // E-417 包 2 起认 poolPrevOwnerId 两列（放进公海时写的最近一次放进公海的人；曾经负责过、后来转走的不拦）：
  // 只认客户列是我的拦；名下公海项目、项目列是我的不拦（领客户优先于回避，名下公海项目照 carry-over 一起带走，M-公海-05 / X-36）
  const 不能领 = new Set<string>();
  if (拦原负责人()) {
    for (const cid of (await 公海客户放回人们(prisma, [me.id], ids)).keys()) 不能领.add(cid);
  }
  // 企业版：标了无效的不能领（统一公海 P7），和原负责人领不回一样算「没权限」那几位
  const 无效 = await 无效的(ids);
  const 原负责人的 = 不能领.size, 回避话 = await 领回避话们([...不能领].filter((x) => !无效.has(x)), me.id); // T-1085：放回过的那几位各自那一句带回页面
  for (const id of 无效) 不能领.add(id);
  if (不能领.size && 不能领.size === new Set(ids).size) return { ok: false, error: 原负责人的 ? 原负责人不能领回提示 : 无效.size === 不能领.size && 无效.size > 1 ? `${((await 无效回执(无效, ids, "领")).无效说明 ?? "")}；${await 先恢复话(me)}` : await 无效拒话("领取", [...无效][0], await 先恢复话(me)) };
  // E-926 二：领取也挡公海转回冷却（P-公海-04 只认最近一次放进公海的人，A 收回→B 领→B 放回→A 就领得回；冷却按名单挡）。
  // 本人领不算上级（经上级 = false，不然公海客户没有现负责人会被当成上级放行）；回避开关关了冷却照挡（冷却自己有开关）；先回收暂停（上面自领停）、再冷却
  let 冷却话: string | null = null;
  {
    const 待核 = [...new Set(ids)].filter((x) => !不能领.has(x));
    if (待核.length && (await 客户冷却问题(待核, me.id, me.id, undefined, false))) {
      for (const cid of 待核) {
        const 话 = await 客户冷却问题([cid], me.id, me.id, undefined, false);
        if (话) { 不能领.add(cid); 冷却话 ??= 话; 回避话[cid] = 话; }
      }
    }
  }
  if (冷却话 && 不能领.size === new Set(ids).size && !项目们.length) return { ok: false, error: 冷却话 };
  // 一起勾的项目行：事务外先备好（进门、钉老签约）；进不了门的整批项目各记一句，客户照领
  const 项目备 = 项目们.length ? await 领公海项目准备(me, 项目们, 带待办勾(带待办)) : null;
  // T-1214 领取并保存（lib/enterprise/claim-carry.ts）：预检到这儿为止；顺带建项目 / 记沟通和出公海同一个事务
  const 顺 = 领取顺带.getStore();
  if (顺?.预检) return { ok: true, updated: 0, unchanged: 0, 没权限: 0 };
  // 换负责人之前先把老签约「签约那一刻是谁的」钉住（排查 X1，和批量分配一样）
  await 钉住老签约();
  const r = await 公海客户出手([...new Set(ids)].filter((x) => !不能领.has(x)), me.id, me.id, "claim", 带待办勾(带待办),
    项目备?.ok ? { me, 上下文: 项目备.上下文, ids: 项目们 } : undefined, undefined, !顺?.不补培育 && 要补潜客培育(企, b.projectMode), 顺?.然后 ? { 然后: 顺.然后, 超限尾: 顺.超限尾 } : undefined);
  if (!r.ok) return { ok: false, error: r.超 };
  const { 到: 领到, 数: 带走, 记下: 带过来, 公海项目, 项目结果 } = r.值;
  const 项目 = 项目们.length
    ? 项目备?.ok ? { 领到: 项目结果?.领到 ?? [], 没领到: 项目结果?.没领到 ?? [] } : { 领到: [], 没领到: 项目们.map((id) => ({ id, 原因: (项目备 as { error: string }).error })) }
    : undefined;
  if (项目结果?.同事待分配.length) await 同事待分配随客户通知(me.id, me.id, 项目结果.同事待分配);
  await 记项目领取(me, 项目结果?.领到 ?? []);
  // 领取成功立刻提示「请在 X 前记录一条有效沟通」（E-577）：随客户带过来的、一起勾的线索项目，各按自己的钟点（同一刻领的钟点一样，合成一句）
  const 话 = 企 ? await 起链话([...公海项目, ...(项目结果?.领到 ?? []), ...(带过来.培育 ?? [])]) : null;
  const 限时 = 话 ? { 沟通限时: 话 } : {};
  if (!领到.length) {
    if (项目?.领到.length) 刷新(ids);
    return { ok: true, updated: 0, unchanged: ids.length - 不能领.size, 没权限: 不能领.size, ...领回避回执(回避话), ...(await 无效回执(无效, ids, "领")), ...(项目 ? { 项目 } : {}), ...限时 };
  }
  if (公海项目.length) 带走.项目 = (带走.项目 ?? 0) + 公海项目.length;
  await recordAudit({
    user: me, action: "claim", entity: "Customer", entityId: 领到.length === 1 ? 领到[0].id : null, targets: { ids: 领到.map((x) => x.id) },
    summary: `从公海领取 ${领到.length} 名${b.customer}`,
    detail: { ids: 领到.map((x) => x.id), 原负责人: 领到.map((x) => ({ id: x.id, salesOwnerId: x.值 })) },
  });
  刷新(ids);
  return { ok: true, updated: 领到.length, unchanged: ids.length - 领到.length - 不能领.size, 没权限: 不能领.size, ...领回避回执(回避话), ...(await 无效回执(无效, ids, "领")), 带走, 原负责人: 领到, 带过来, 公海项目, ...(项目 ? { 项目 } : {}), ...限时 };
}

/** 一起领到的项目行：操作日志一条、刷新项目页（单个领 领取项目 那边按个记，这里一批一条） */
async function 记项目领取(me: { id: string; name: string }, 领到: string[]): Promise<void> {
  if (!领到.length) return;
  const 名 = 领到.length === 1 ? (await prisma.project.findUnique({ where: { id: 领到[0] }, select: { name: true } }))?.name ?? "" : "";
  await recordAudit({
    user: me, action: "update", entity: "Project", entityId: 领到.length === 1 ? 领到[0] : null, targets: { ids: 领到, 含所属客户: true },
    summary: 领到.length === 1 ? `从线索公海领取项目「${名}」` : `从线索公海领取 ${领到.length} 个项目`, ...(领到.length > 1 ? { detail: { ids: 领到 } } : {}),
  });
  revalidatePath("/projects");
  revalidatePath("/pool");
  revalidatePath("/dashboard");
}
