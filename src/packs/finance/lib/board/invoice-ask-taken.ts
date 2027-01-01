/**
 * 接手客户后，之前被退回、还没重提的开票申请告诉接手人（T-1555）：退回那条只发给了原来的人，接手人不知道要重提。
 * 按接手人现在名下的项目认，每个项目只看最近一张；不写金额。从不抛，接手照样算成。
 */
import { 查通知 } from "@/lib/pack-write/notice";
import { 读项目, 读人员 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 无负责人占位邮箱 } from "@/lib/pool";
import { 按能开发 } from "@/lib/enterprise/notice-open";
import { 显名列 } from "@/lib/enterprise/customer-title";
import { 通知里的客户名, 通知里的项目名 } from "@/lib/enterprise/notice-mask";
import { 项目不在公海 } from "@/lib/project/pool-cond";
import { 到卡, 开票申请落点 } from "@/lib/project/proof-card";
import { 财务板块开着 } from "@/lib/project/finance-board/switch";
import { 还等重提的 } from "@/packs/finance/lib/board/invoice-ask-again";
import { 告诉接手人要传签好件, 收回接手签好件 } from "@/packs/finance/lib/board/change-sign-taken";

const prisma = 包库("财务");

export const 接手退回开票键头 = "invoice-ask-taken:";
const 最多列 = 5;

/** 这些客户名下（或直接给的）项目里，现在归接手人、最近一张是别人提的「已退回」、还要票、还能提的 */
async function 等重提的(接手人: string, 给: { 客户?: readonly string[]; 项目?: readonly string[] }) {
  const 列 = { id: true, name: true, result: true, customer: { select: 显名列 } } as const;
  const 归他 = { ownerId: 接手人, deletedAt: null, ...项目不在公海 };
  const 项们 = [
    ...(await 分段查([...new Set(给.客户 ?? [])], (段) => 读项目("财务").project.findMany({ where: { ...归他, customerId: { in: 段 } }, select: 列 }))),
    ...(await 分段查([...new Set(给.项目 ?? [])], (段) => 读项目("财务").project.findMany({ where: { ...归他, id: { in: 段 } }, select: 列 }))),
  ];
  const 项 = new Map(项们.map((p) => [p.id, p]));
  if (!项.size) return [];
  return [...await 还等重提的([...项.values()])].flatMap(([id, x]) => (x.byUserId === 接手人 ? [] : [{ p: 项.get(id)!, 原因: x.returnReason }]));
}

export async function 告诉接手人退回的开票(接手人: string, 给: { 客户?: readonly string[]; 项目?: readonly string[] }, 现在: Date = new Date(), 只开票 = false): Promise<void> {
  if (!接手人 || !财务板块开着()) return;
  if (!只开票) await 告诉接手人要传签好件(接手人, 给, 现在); // 同一批接手的另一件活（T-1716）
  try {
    await 看全部(async () => {
      const u = await 读人员("财务").user.findUnique({ where: { id: 接手人 }, select: { active: true, email: true } });
      if (!u?.active || u.email === 无负责人占位邮箱) return;
      const 们 = await 等重提的(接手人, 给);
      if (!们.length) return;
      const 行 = 们.slice(0, 最多列).map(({ p, 原因 }) => `${p.customer ? `${通知里的客户名(p.customer)}，` : ""}项目「${通知里的项目名(p.name, p.customer)}」，退回原因：${原因 || "没写"}`);
      await 按能开发([接手人], {
        kind: "财务待办",
        title: 们.length === 1 ? "你接手的项目有一张开票申请被退回过，请改好重提" : `你接手的 ${们.length} 个项目有开票申请被退回过，请改好重提`,
        body: [...行, ...(们.length > 最多列 ? [`另有 ${们.length - 最多列} 个项目`] : [])].join("\n"),
        link: 到卡(们[0].p.id, 开票申请落点),
        // 项目 id 不截断：撤销时要逐个认还归不归他
        key: `${接手退回开票键头}${们.map((x) => x.p.id).join(",")}:${接手人}:${Math.floor(现在.getTime() / 60_000)}`,
      });
    });
  } catch (e) {
    console.warn("[接手退回开票] 通知没发出：", e instanceof Error ? e.message : e);
  }
}

/** 撤销转让后：没读的那条里有项目不归他了就删掉，剩下还归他的重新发一条（个数、正文、链接都按剩下的）；读过的不动 */
export async function 收回接手退回开票(接手人: string): Promise<void> {
  await 收回接手签好件(接手人);
  try {
    const 们 = await 查通知("财务", prisma, { where: { userId: 接手人, readAt: null, dedupeKey: { startsWith: 接手退回开票键头 } }, select: { id: true, dedupeKey: true } });
    if (!们.length) return;
    const 指 = (k: string) => k.slice(接手退回开票键头.length).split(":")[0].split(",");
    const 还归他 = new Set((await 看全部(() => 分段查([...new Set(们.flatMap((n) => 指(n.dedupeKey)))], (段) => 读项目("财务").project.findMany({ where: { id: { in: 段 }, ownerId: 接手人, deletedAt: null }, select: { id: true } })))).map((p) => p.id));
    const 剩 = new Set<string>();
    for (const n of 们) {
      const ids = 指(n.dedupeKey);
      const 留几 = ids.filter((id) => 还归他.has(id)).length;
      if (留几 === ids.length || (留几 && !财务板块开着())) continue; // 板块关着发不出新的，先留着旧的
      const { count } = await prisma.entNotice.deleteMany({ where: { id: n.id, readAt: null } });
      if (count) for (const id of ids) if (还归他.has(id)) 剩.add(id);
    }
    if (剩.size) await 告诉接手人退回的开票(接手人, { 项目: [...剩] }, undefined, true); // 签好件是一单一条，剩下的没删，不重发
  } catch (e) {
    console.warn("[接手退回开票] 撤销后没收回：", e instanceof Error ? e.message : e);
  }
}
