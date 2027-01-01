/**
 * 没人处理（T-1056，方案二-15）：五类待办满 1 个整工作日提醒处理人，满 2 个提醒系统管理员；只提醒，不自动通过。
 * 只出提醒条，发送、防重、合并都在 due-remind.ts。这里只读各表的状态列，不碰任何写口。
 *   - 整工作日按 cn-workday（法定节假日、调休、公司自定），同异议提醒：起算日之后第 N+1 个工作日 = 满 N 个
 *   - 开关打开前就挂着的，从打开那一刻起算（启用时间），不在打开当天一次轰过去；打开前登记的回款一直不催（老单不补资料）
 *   - 五类现在都是财务办；财务名单空着直接给系统管理员
 *   - 提醒里只有单子名和等了几天，不带金额
 *   - 回款凭证被退回、还没补（T-1456，proof-returned.ts）：改催负责人补传，从退回起算，满 2 个再告诉直属上级（没有就系统管理员）；在公海没有负责人，满 1 个告诉系统管理员一次。补传后转回催财务，从补传起算
 */
import { 包库 } from "@/lib/pack-db";
import { 北京日, 下一天, 是工作日 } from "@/lib/enterprise/cn-workday";
import { 凭证开着 } from "@/lib/project-core/proof-switch";
import { 启用时间, 记启用时间 } from "@/packs/finance/lib/board/settings";
import { 发货停了 } from "@/packs/finance/lib/board/shipment-gate";
import { 变更状态们, 开票申请状态们, 退款状态们, 发货状态们 } from "@/lib/project/finance-board/states";
import type { 提醒条 } from "@/packs/finance/lib/board/due-remind";
import type { 组织 } from "@/lib/enterprise/org";
import { 按财务页分 } from "@/packs/finance/lib/board/invoicing-link";
import { 能看的财务 } from "@/packs/finance/lib/board/finance-send";
import { 退回过的回款, 跟单人们, 上级或管理员 } from "@/packs/finance/lib/board/proof-returned";
import { 到卡, 回款落点 } from "@/lib/project/proof-card";

const prisma = 包库("财务");

type 待办 = { id: string; 起: Date; 名: string; link: string; /** 财务自己发起的由另一位财务点 */ 发起人?: string; /** 一单的事：财务先过「能看项目」；整批回款没有 */ 项目?: string; /** 进去重键：哪种起算 */ 种?: "退回" | "补传"; /** 凭证退回没补：催这位负责人，不催财务 */ 补证?: string; /** 退回没补、单子在公海：没有负责人，告诉系统管理员 */ 公海?: true };

const 项目名 = { project: { select: { name: true } } } as const;
const 活着 = { project: { deletedAt: null } } as const;
const 项目页 = (id: string) => `/projects/${encodeURIComponent(id)}`;

/** 一类一个取数函数 */
export const 待办取数: Readonly<Record<"开票申请" | "到账" | "退款" | "改合同" | "放行发货", { 话: string; 取: (打开: Date) => Promise<待办[]> }>> = {
  开票申请: {
    话: "开票申请等处理",
    取: async () => (await prisma.entInvoiceRequest.findMany({ where: { status: 开票申请状态们[0], ...活着 }, select: { id: true, projectId: true, createdAt: true, updatedAt: true, handledAt: true, ...项目名 } }))
      // 发票作废退回待开的，从退回那一刻算
      .map((r) => ({ id: r.id, 起: r.handledAt ? r.updatedAt : r.createdAt, 名: r.project.name, link: 项目页(r.projectId), 项目: r.projectId })),
  },
  到账: {
    话: "到账等确认",
    取: async (打开) => {
      // 「财务确认」没开就没人能点确认
      const 回款 = 凭证开着() ? await prisma.entProjectPayment.findMany({ where: { confirmedAt: null, createdAt: { gte: 打开 }, ...活着 }, select: { id: true, projectId: true, createdAt: true, confirmedAt: true, project: { select: { name: true, ownerId: true, pooledAt: true } } } }) : [];
      const 凭证 = await 退回过的回款(回款);
      const 批款 = await prisma.entPlatformReceipt.findMany({
        where: { confirmedAt: null, voidedAt: null, settle: { voidedAt: null } }, select: { id: true, createdAt: true, settle: { select: { platform: true, batchNo: true } } },
      });
      return [
        ...回款.map((r) => {
          const 况 = 凭证.get(r.id);
          return { id: r.id, 起: 况?.起 ?? r.createdAt, 名: r.project.name, link: 况?.种 === "退回" ? 到卡(r.projectId, 回款落点) : 项目页(r.projectId), 项目: r.projectId, 种: 况?.种, 补证: 况?.种 === "退回" ? r.project.ownerId : undefined, 公海: 况?.种 === "退回" && r.project.pooledAt ? true : undefined };
        }),
        ...批款.map((r) => ({ id: r.id, 起: r.createdAt, 名: [r.settle.platform, r.settle.batchNo].filter(Boolean).join(" "), link: "/invoicing" })),
      ];
    },
  },
  退款: {
    话: "退款等确认",
    取: async () => (await prisma.entRefund.findMany({ where: { status: 退款状态们[0], ...活着 }, select: { id: true, projectId: true, createdAt: true, byUserId: true, ...项目名 } }))
      .map((r) => ({ id: r.id, 起: r.createdAt, 名: r.project.name, link: 项目页(r.projectId), 项目: r.projectId, 发起人: r.byUserId })),
  },
  改合同: {
    话: "改合同等审",
    取: async () => (await prisma.entContractChange.findMany({ where: { status: { in: [变更状态们[0], 变更状态们[2]] }, ...活着 }, select: { id: true, projectId: true, status: true, createdAt: true, updatedAt: true, byUserId: true, ...项目名 } }))
      // 待重审从签回金额对不上那一刻算
      .map((r) => ({ id: r.id, 起: r.status === 变更状态们[2] ? r.updatedAt : r.createdAt, 名: r.project.name, link: 项目页(r.projectId), 项目: r.projectId, 发起人: r.byUserId })),
  },
  放行发货: {
    话: "发货等放行",
    取: async () => (await prisma.entShipment.findMany({ where: { status: 发货状态们[2], ...活着 }, select: { id: true, projectId: true, requestedAt: true, readyAt: true, updatedAt: true, project: { select: { name: true, phase: true, result: true } } } }))
      // 标了异常结局的单「同意」会被拒，不催
      .filter((r) => !发货停了(r.project))
      // 先提后备好的，备好那一刻财务才拿到
      .map((r) => { const 提 = r.requestedAt ?? r.updatedAt; return { id: r.id, 起: r.readyAt && r.readyAt > 提 ? r.readyAt : 提, 名: r.project.name, link: 项目页(r.projectId), 项目: r.projectId }; }),
  },
};

const 待办类名 = { 开票申请: "开票", 到账: "到账", 退款: "退款", 改合同: "合同", 放行发货: "放行" } as const;

/** 起算日之后到今天过了几个整工作日（数到 2 就够了） */
export function 整工作日(起日: string, 今: string): number {
  let n = 0;
  for (let d = 起日; d < 今 && n < 3;) { d = 下一天(d); if (是工作日(d)) n++; }
  return Math.max(0, n - 1);
}

export async function 等处理条们(人: { 财务: readonly string[]; 管: readonly string[] }, org: 组织 | null, 现在: Date): Promise<提醒条[]> {
  let 打开 = await 启用时间();
  // 没记下打开时刻（开关不是从设置页开的）：从现在记起
  // 这里补记的归应用，不带打开脚本的日志：脚本撤回时当「打开前就有的」保留（脚本自己打开时同一事务就记了，走不到这句）
  if (!打开) { await 记启用时间(现在); 打开 = (await 启用时间()) ?? 现在; }
  const 今 = 北京日(现在);
  const 出: 提醒条[] = [];
  for (const [类, { 话, 取 }] of Object.entries(待办取数)) {
    try {
      for (const t of await 取(打开)) {
        const n = 整工作日(北京日(t.起 > 打开 ? t.起 : 打开), 今);
        if (n < 1) continue;
        const 键 = `wait:${类}:${t.id}:${t.种 ? `${t.种}:` : ""}${北京日(t.起)}`;
        if (t.公海) {
          出.push({ key: `${键}:公海`, 人们: 人.管, 标题: `付款凭证被退回还没补：${t.名}`, 正文: "项目在公海，请先安排负责人", link: t.link, projectId: t.项目 });
          continue;
        }
        if (t.补证) {
          if (!org) continue;
          const 二 = n >= 2 ? 上级或管理员(org, t.补证) : [];
          const 条 = { 标题: `付款凭证被财务退回，请补传：${t.名}`, link: t.link, projectId: t.项目 };
          出.push({ ...条, key: `${键}:1`, 人们: 跟单人们(org, t.补证).filter((u) => !二.includes(u)), 正文: `已等 ${n >= 2 ? "2 个以上" : "1 个"}工作日` });
          if (二.length) 出.push({ ...条, 标题: `付款凭证被财务退回，请提醒负责人补传：${t.名}`, key: `${键}:2`, 人们: 二, 正文: "已等 2 个工作日还没补传" });
          continue;
        }
        const 办 = (t.项目 ? await 能看的财务(org, 人.财务, t.项目) : 人.财务).filter((u) => u !== t.发起人);
        const 基 = { key: 键, 标题: `${话}：${t.名}`, link: t.link };
        // 第一次扫到就已经满 2 个的：管理员只收「没人处理」那一条
        const 一 = 办.length ? (n >= 2 ? 办.filter((u) => !人.管.includes(u)) : 办) : n >= 2 ? [] : 人.管;
        // 进得了财务页的直达对应页签（开票申请在开票页签，其余在待办页签）
        const 出一条 = (key: string, 人们: readonly string[], 正文: string) => {
          for (const 组 of 按财务页分(org, 人们, 基.link, 类 === "开票申请" ? "开票" : "待办", `${待办类名[类 as keyof typeof 待办类名]}:${t.id}`)) 出.push({ ...基, key, 人们: 组.人们, link: 组.link, 正文, projectId: 组.link.startsWith("/projects/") ? t.项目 : undefined });
        };
        出一条(`${基.key}:1`, 一, `已等 ${n >= 2 ? "2 个以上" : "1 个"}工作日`);
        if (n >= 2) 出一条(`${基.key}:2`, 人.管, "已等 2 个工作日还没人处理");
      }
    } catch (e) {
      console.error(`[财务提醒] 没人处理·${类}没扫成，下一遍再试`, e);
    }
  }
  return 出;
}
