/**
 * 能力打分·录入与存分（二阶段 6.3 第四块第二段，12-13）。读矩阵在 skill-score-db.ts，谁能给谁打在 skill-score-who.ts。
 *
 * 规矩：
 *   - 整块开关关着、切换视图中、不是企业版：一律拒（先判这三样）；上级评 / 自评各按各自开关
 *   - 只能打「当月」（月份按北京时间切、时钟由调用方注入）；过了月的分只读：不能补打、不能改（E-1269 第 4 条，Even 确认就是要这样）。
 *     弹窗带「页面月」，和提交那一刻的当月不一致（跨了北京月底）= 拒并提示刷新，不静默落进新月
 *   - 分数 = 五项各 1–5 的整数，五项必须齐
 *   - 自评锁定（E-1269）：上级已打、自评也交过 = 本人看得到上级的分了，自评不能再改（服务端在事务里拦）；首次交自评不拦
 *   - 已交的分可以改（同一格再交 = 覆盖，revision +1）；每次提交（含首次、覆盖）都写一条操作留痕，带前后值、前一位打分人、有没有覆盖别人
 *   - 同一格两人同时交：以后到的为准。用「读到的 revision 才写得进去」的比对写（updateMany），输的那一方重读再写，
 *     所以两次提交都落成一次完整覆盖、各留一条前后衔接的留痕，不会丢更新、也不会出现两条同一格
 *   - 快照：每个新建的分记录存提交那一刻的现行设置（权重来源 + 版本 + 五项权重本身、参与方开关 + 比例），覆盖已有行不动快照；
 *     不拷同月别的行（本人自评行不能带上级那行的快照）。管理侧综合分按本月第一行的快照算，之后改权重 / 比例不回改这个月。存分和留痕在同一个事务里
 */
import { 记操作 } from "@/lib/pack-write/notice";
import type { Actor } from "@/lib/audit";
import { 读人员 } from "@/lib/pack-read";
import { 查完再写 } from "@/lib/check-then-write";
import { 读组织 } from "@/lib/enterprise/org";
import { 正在切换视图 } from "@/lib/enterprise/view-as";
import { 能力打分开着, 读参与方, 读权重存档 } from "@/packs/coach/lib/skill-score-db";
import { 能给他打 } from "@/packs/coach/lib/skill-score-who";
import { 能力们, 打分方们, 月份标签, 校验分数, 选用权重, type 五项分, type 打分方 } from "@/packs/coach/lib/skill-score-rules";


type 人 = Actor & { role: string };
export type 提交结果 = { ok: true; 覆盖了他人: boolean; 次: number; 月: string } | { ok: false; error: string };

const 分字段 = (r: 五项分): 五项分 => ({ cognition: r.cognition, expertise: r.expertise, relationship: r.relationship, negotiation: r.negotiation, execution: r.execution });
const 分串 = (x: 五项分) => 能力们.map(({ 名, 键 }) => `${名}${x[键]}`).join(" ");

export async function 提交分数(me: 人, 交来: unknown, 现在: Date = new Date()): Promise<提交结果> {
  const 拒 = (error: string): 提交结果 => ({ ok: false, error });
  if (!(await 能力打分开着())) return 拒("能力打分没有打开");
  if (await 正在切换视图()) return 拒("切换视图中不能打分");
  const o = 交来 as { 被评人?: unknown; 方?: unknown; 分?: unknown; 页面版本?: unknown; 页面月?: unknown } | null;
  if (!o || typeof o !== "object") return 拒("提交的内容不对");
  if (typeof o.被评人 !== "string" || !o.被评人) return 拒("没有选被评人");
  if (typeof o.方 !== "string" || !(打分方们 as readonly string[]).includes(o.方)) return 拒("打分方不对");
  const 被评人 = o.被评人;
  const 方 = o.方 as 打分方;
  const 页面版本 = typeof o.页面版本 === "number" && Number.isInteger(o.页面版本) ? o.页面版本 : null;
  const 月 = 月份标签(现在);
  const 参 = await 读参与方(月); // 上级占比到这个月才换新的（改占比从次月起）；两个开关即时
  const 许 = 能给他打(me, await 读组织(), 被评人, 方, 参);
  if (!许.ok) return 拒(许.error);
  const 分 = 校验分数(o.分);
  if (!分.ok) return 拒(分.error);
  // 弹窗是在哪个月打开的就带哪个月：跨过北京月底再存，不静默落进新月（0 行落库）
  if (typeof o.页面月 !== "string" || !o.页面月) return 拒("提交的内容不对");
  if (o.页面月 !== 月) return 拒("月份已经变了（现在是新的一个月），请刷新页面后再打分");
  const 存档 = await 读权重存档();
  const 名 = (await 读人员("教练", "不限范围").user.findUnique({ where: { id: 被评人 }, select: { name: true } }))?.name ?? 被评人;
  const 参串 = JSON.stringify(参);
  const 重试 = Symbol("重试");
  const 锁住 = Symbol("锁住");

  for (let 轮 = 0; 轮 < 6; 轮++) {
    // 存分和留痕同一个事务：留痕写不进 = 整笔回滚、错误抛出，不留「有分没痕」（所以这里不用旁路吞错的 recordAudit）。事务里只用 tx，不碰别的连接
    const 出 = await 查完再写(async (tx) => {
      const 旧 = await tx.entSkillScore.findUnique({ where: { month_subjectId_party: { month: 月, subjectId: 被评人, party: 方 } } });
      const 新值 = { cognition: 分.分.cognition, expertise: 分.分.expertise, relationship: 分.分.relationship, negotiation: 分.分.negotiation, execution: 分.分.execution, raterId: me.id, ratedAt: 现在 };
      // 自评锁定：上级已经打了、自己的自评也交过 = 看得到上级的分了，不能再改。放在事务里判，别人同时交上级分也以事务先后为准：
      // 上级的分先落库 → 这次自评改动被拒；自评改动先落库 → 上级的分随后写入，自评从那一刻起锁定（两边同时交的，谁的事务先提交谁先生效，另一边按新状态重判）。首次交自评不拦（还没看到）
      if (方 === "自评" && 旧 && (await tx.entSkillScore.findUnique({ where: { month_subjectId_party: { month: 月, subjectId: 被评人, party: "上级" } }, select: { id: true } }))) return 锁住;
      let 行id: string;
      let 次: number;
      if (旧) {
        // 权重和参与方设置当月第一次有分时锁定，覆盖已有行不动它们
        const 改 = await tx.entSkillScore.updateMany({ where: { id: 旧.id, revision: 旧.revision }, data: { ...新值, revision: 旧.revision + 1 } });
        if (改.count !== 1) return 重试; // 别人刚覆盖过：重读，在他的基础上再覆盖一次（后到为准，两条留痕前后衔接）
        行id = 旧.id; 次 = 旧.revision + 1;
      } else {
        // 新建的一行存「提交这一刻的现行设置」（权重 + 参与方 + 比例），不拷同月别的行：本人自评行里不能带上级那行的快照（会泄露上级打没打、打在什么设置下）。
        // 管理侧综合分仍按本月第一行（createdAt 最早）的快照算
        const 套 = 选用权重(存档, 被评人, 月); // 这个月已生效的那一套（权重改了从次月起，当月所有人都按改前的）
        try {
          const 建 = await tx.entSkillScore.create({
            data: { month: 月, subjectId: 被评人, party: 方, ...新值, parties: 参串, revision: 1, weightSource: 套.来源, weightVersion: 套.版本, weights: JSON.stringify(套.权重) },
          });
          行id = 建.id; 次 = 1;
        } catch (e) {
          if ((e as { code?: string })?.code === "P2002") return 重试; // 同一格别人刚建出来：回去走覆盖
          throw e;
        }
      }
      const 覆盖了他人 = !!旧 && (旧.raterId !== me.id || (页面版本 !== null && 页面版本 !== 旧.revision));
      // 留痕要和打分同一个事务，recordAudit 不收事务，直接写
      await 记操作("教练", tx, {
          userId: me.id, userName: me.name, action: 旧 ? "update" : "create", entity: "EntSkillScore", entityId: 行id,
          summary: `能力打分「${名}」${月} ${方 === "自评" ? "自评" : "上级评"}${旧 ? `改了（第 ${次} 次）` : "打了"}：${分串(分.分)}${覆盖了他人 ? "（覆盖了别人提交的分）" : ""}`,
          detail: JSON.stringify({ 月, 被评人, 方, 前: 旧 ? 分字段(旧) : null, 前打分人: 旧?.raterId ?? null, 前次: 旧?.revision ?? null, 后: 分.分, 次, 页面版本, 覆盖了他人 }),
        });
      return { ok: true as const, 覆盖了他人, 次 };
    }, { timeout: 30_000 });
    if (出 === 锁住) return 拒("上级已经打了分，你的自评已锁定，不能再改");
    if (出 === 重试) continue;
    return { ok: true, 覆盖了他人: 出.覆盖了他人, 次: 出.次, 月 };
  }
  return 拒("提交冲突次数太多，请刷新页面后再交");
}
