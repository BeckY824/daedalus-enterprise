/**
 * 打法把关打分（T-1817 甲）：把关人和 Claude 各占一半。两边都有分的那一笔，同一事务里按平均分定稿。
 * 开关、包装没装、是否切换视图由动作判；谁能打哪一边在这里判。
 */
import { 能审打法 } from "./playbook-gate";
import { 打法通过附言通知 } from "@/lib/enterprise/notice-playbook-approved";
import { 通知文字打码 } from "@/lib/biz-core/notice-mask";
import { 权限组织, 是系统管理员of } from "@/lib/biz-core/org";
import { 事务, 改到, 记, 读版, 改过的人, 查真数据, 拒, 定在事务里, 本轮两边, 生效线, type 打分边, type 操作人 } from "./playbook-db";

/** 低于它是没通过、要重写；从它到生效线（含两头）退回去改。两种都落成「没通过」 */
const 及格线 = 60;
/** 和页面框里的一样；高于生效线时整句带进通知 */
const 意见上限 = 200;

export type 打分入 = { versionId: string; 送审于: Date; 边: 打分边; 分: number; 意见: string };

async function 能打(人: 操作人, 边: 打分边): Promise<string | null> {
  if (边 === "把关人") return (await 能审打法(人)) ? null : "你不能审打法";
  const org = await 权限组织();
  return org && 是系统管理员of(org, 人.id) ? null : "Claude 的分只能由系统管理员代录";
}

export async function 打分(人: 操作人, 入: 打分入, 现在: Date): Promise<{ ok: true; 总分: number | null } | { ok: false; error: string }> {
  const { 边, 分 } = 入;
  if (边 !== "把关人" && 边 !== "Claude") return { ok: false, error: "请选打分的是哪一边" };
  if (!Number.isInteger(分) || 分 < 0 || 分 > 100) return { ok: false, error: "分数要填 0 到 100 的整数" };
  const 意见 = 入.意见.trim();
  if (意见.length > 意见上限) return { ok: false, error: `意见最多 ${意见上限} 字` };
  const 不行 = await 能打(人, 边);
  if (不行) return { ok: false, error: 不行 };
  const 定了 = await 事务(async (tx) => {
    const { 版, 条 } = await 读版(tx, 入.versionId);
    if (条.authorId === 人.id || 改过的人(版).includes(人.id)) throw new 拒("自己写的要由别人审");
    // 先占住这一版再读分：两人同时打时排队，后到的看得见先到的分，也只定稿一次
    改到(await tx.entPlaybookVersion.updateMany({ where: { id: 版.id, status: "待审", submittedAt: 入.送审于 }, data: { status: "待审" } }));
    const 错 = await 查真数据(tx, [["意见", 意见]]);
    if (错) throw new 拒(错);
    await tx.entPlaybookScore.create({ data: { versionId: 版.id, side: 边, score: 分, note: 意见, byUserId: 人.id, at: 现在 } });
    await 记(tx, 人, "update", 条.id, `打法「${条.title}」第 ${版.no} 版打分（${边} ${分}）`);
    const { 把关人, claude, 总分 } = await 本轮两边(tx, { id: 版.id, submittedAt: 入.送审于 });
    if (总分 === null) return { ok: true as const, 总分 };
    const 结论 = 总分 > 生效线
      ? { status: "生效过" as const }
      : { status: "没通过" as const, rejectNote: 总分 < 及格线 ? `总分 ${总分}，没通过：${两边话(把关人!.note, claude!.note)}` : `总分 ${总分}，要改：${两边话(把关人!.note, claude!.note)}` };
    // 审的人记把关人那一位；高于生效线时把关人写的意见带给提交人（T-1853 的附一句）
    const 附言 = 结论.status === "生效过" ? 通知文字打码(把关人!.note) : "";
    const r = await 定在事务里(tx, 人, { versionId: 版.id, 送审于: 入.送审于, 能审: true }, 现在, 结论, 附言, 把关人!.byUserId);
    return r.ok ? { ok: true as const, 总分, ...(r.通过 ? { 通过: r.通过, 附言, 审人: 把关人!.byUserId } : {}) } : r;
  });
  if (!定了.ok) return 定了;
  if ("通过" in 定了 && 定了.通过 && 定了.审人) await 打法通过附言通知(定了.审人, 定了.通过, 定了.附言 ?? "");
  return { ok: true, 总分: 定了.总分 };
}

const 两边话 = (把关人: string, claude: string) => [把关人 && `把关人：${把关人}`, claude && `Claude：${claude}`].filter(Boolean).join("；") || "两边都没写意见";
