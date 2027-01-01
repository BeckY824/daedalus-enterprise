/**
 * 企业版 · 客户被别人删了告诉负责人（T-1604，照 P-删-10「删同事负责的项目时通知项目负责人」）：
 * 客户负责人每人一条；一起进回收站的项目，负责人不是客户负责人的也告诉一声。自己删的、停用的、公海占位账号不发。
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 无负责人占位邮箱 } from "@/lib/pool";
import { 看已删, 回收站保留天数 } from "@/lib/biz-core/soft-delete-core";
import { 客户显名, 显名列 } from "@/lib/biz-core/customer-title";
import { notify } from "./notify";
import { 稳 } from "./notice-sources";

const 列几个 = 5;
const 名单 = (名们: readonly string[]) => 名们.slice(0, 列几个).map((x) => `「${x}」`).join("、") + (名们.length > 列几个 ? ` 等 ${名们.length} 个` : "");

/** 删完（事务外）调。时刻 = 这次进回收站的时刻，只认同一时刻一起进去的项目。跳过：客户 → 已经另有消息的人（同意删除申请时的申请人） */
export async function 客户被删通知(me: { id: string; name: string }, ids: readonly string[], 时刻: Date, 跳过?: ReadonlyMap<string, string>): Promise<void> {
  await 稳("客户被删通知", async () => {
    const [客户们, 项目们] = await 看全部(() => 看已删(async () => Promise.all([
      分段查([...ids], (段) => prisma.customer.findMany({ where: { id: { in: 段 }, deletedAt: 时刻 }, select: { salesOwnerId: true, ...显名列 } })),
      分段查([...ids], (段) => prisma.project.findMany({ where: { customerId: { in: 段 }, deletedAt: 时刻 }, select: { name: true, ownerId: true, customerId: true } })),
    ])));
    const 主of = new Map(客户们.map((c) => [c.id, c.salesOwnerId]));
    const 收 = new Map<string, { 客户: string[]; 项目: string[] }>();
    const 记 = (人: string | null, 哪: "客户" | "项目", 名: string, 客户id: string) => {
      if (!人 || 人 === me.id || 跳过?.get(客户id) === 人) return;
      const g = 收.get(人) ?? { 客户: [], 项目: [] };
      g[哪].push(名);
      收.set(人, g);
    };
    for (const c of 客户们) 记(c.salesOwnerId, "客户", 客户显名(c), c.id);
    for (const p of 项目们) if (主of.get(p.customerId) !== p.ownerId) 记(p.ownerId, "项目", p.name || "未命名项目", p.customerId);
    const 在职 = await 看全部(() => 分段查([...收.keys()], (段) => prisma.user.findMany({ where: { id: { in: 段 }, active: true, email: { not: 无负责人占位邮箱 } }, select: { id: true } })));
    for (const { id } of 在职) {
      const { 客户, 项目 } = 收.get(id)!;
      const 说 = [客户.length ? `客户${名单(客户)}` : "", 项目.length ? `项目${名单(项目)}` : ""].filter(Boolean).join("、");
      await notify([id], {
        kind: "回收",
        title: `${me.name} 删除了你负责的${说}`,
        body: `已进回收站，联系人和项目一起进，${回收站保留天数} 天内可以找系统管理员恢复。`,
        link: "/customers",
      });
    }
  });
}
