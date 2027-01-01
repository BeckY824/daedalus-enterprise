/**
 * 企业版老线索批量转成线索阶段的项目（2026-10-28 用户：「批量转成线索阶段的项目」）。
 *
 * 企业版只用项目以后，「新线索」页只列线索阶段的项目，老 Lead 表里还在推的线索就看不见了。
 * 这里把它们照导入那样（enterprise-import/apply.ts 线索落项目）一条条建成线索阶段的项目：
 *   - 客户：线索已经连着客户就用它；否则唯一的同号客户挂它；都没有按线索名新建一位
 *   - 联系人：新建的客户、线索上有联系人名字或带着号才建一位主要联系人，项目挂上它；线索的号只记在联系人上（E-260 客户没有电话）
 *   - 项目负责人跟线索负责人走（线索没负责人：最早的管理员）；没有首条沟通，项目不带下一步时间；来源线索记这条 Lead
 * 已转化 / 已放弃的不转；已经有项目记它为来源线索的跳过（导入建过的、转化建过的、上次转过的）。
 * 要挂的客户（连着的、唯一同号的）在客户公海里：这条不转，记进「跳过」写原因，别的照转（P-公海-08，同单条转项目：先领取）。
 * Lead 行不动（不标已转化、不连客户）。
 *
 * 只做一次：跟着服务启动（instrumentation.ts）跑，做完记一个记号。不是企业版只用项目：什么都不做
 */
import { prisma, defaultClient } from "@/lib/prisma"; import { 照原样搬 } from "@/lib/name-restore";
import { 读的我 } from "@/lib/team-scope";
import { getSetting, setSetting } from "@/lib/settings";
import { 分机留存起, 同号条件 } from "@/lib/biz-core/phone-dedupe";
import { 线索建项目 } from "@/lib/project/from-lead";
import { 系统建项目分配方式, type 建给自己记 } from "@/lib/biz-core/self-assign-mode";
import { 企业版只用项目 } from "@/lib/biz-core/project-only";
import { 重算客户状态 } from "@/lib/biz-core/cust-status-auto-db";
import { 公海客户要先领取, 公海客户先领取说 } from "@/lib/enterprise/pool-customer-guard";
import { 带客户编号 } from "@/lib/customer-no";
import { 客户名拆人名 } from "@/lib/enterprise/contact-name-from-customer";
import { 记主客户挂靠 } from "@/lib/biz-core/contact-main-link";
import { 线索邮箱占着, 邮箱没带话 } from "@/lib/enterprise/lead-email";

export const 转项目记号键 = "entLeadToProject.v1";

/** 跳过：没转的线索逐条说原因（客户在公海里要先领取） */
export type 转项目计数 = { 项目: number; 新客户: number; 新联系人: number; 跳过: { leadId: string; 线索: string; 原因: string }[] };

const g = globalThis as unknown as { __entLeadToProject?: Promise<转项目计数 | null> };

/** 转一遍，返回各建了多少。不是企业版只用项目、或已经做过：返回 null，一行不动 */
export async function 老线索转项目(): Promise<转项目计数 | null> {
  if (!(await 企业版只用项目())) return null;
  if (await getSetting<boolean>(转项目记号键)) return null;

  const 起 = await 分机留存起();
  const 读我 = await 读的我(defaultClient); // 事务外取好：它要读库
  const 计 = await 照原样搬(() => prisma.$transaction(
    async (tx) => {
      const 计: 转项目计数 = { 项目: 0, 新客户: 0, 新联系人: 0, 跳过: [] };
      const 已有 = new Set(
        (await tx.project.findMany({ where: { sourceLeadId: { not: null } }, select: { sourceLeadId: true } })).map((p) => p.sourceLeadId!),
      );
      const 线索们 = (
        await tx.lead.findMany({ where: { status: { notIn: ["已转化", "已放弃"] } }, orderBy: { createdAt: "asc" } })
      ).filter((l) => !已有.has(l.id));
      if (!线索们.length) return 计;
      const 兜底 = await tx.user.findFirst({ where: { role: "ADMIN" }, orderBy: { createdAt: "asc" }, select: { id: true } });
      const 挂了项目的客户 = new Set<string>();

      const 建给自己: 建给自己记 = new Map();
      for (const l of 线索们) {
        const 负责人 = l.ownerId ?? 兜底?.id;
        if (!负责人) continue;
        let customerId = l.customerId;
        let 联系人Id: string | null | undefined;
        if (!customerId && l.phone?.trim()) {
          const 同号 = await tx.customer.findMany({ where: await 同号条件(tx, l.phone, 起), select: { id: true }, take: 2 });
          if (同号.length === 1) customerId = 同号[0].id;
        }
        // P-公海-08：客户在客户公海里不挂，先领取；这条跳过，别的照转
        const 公海 = customerId ? await 公海客户要先领取(tx, customerId) : null;
        if (公海) {
          计.跳过.push({ leadId: l.id, 线索: l.name, 原因: 公海客户先领取说(公海.客户名, "建项目") });
          continue;
        }
        if (!customerId) {
          // 企业版客户业务线必填（M-必填-13）：老线索没有业务线，新建的记「暂不分配」（同归档导入没选线时）；挂已有客户的不动它的线
          // 客户没有电话（E-260，11-24）：客户主表电话存空串，线索的号记在主要联系人上
          customerId = (await tx.customer.create({ data: await 带客户编号(tx, { name: l.name, phone: "", salesOwnerId: 负责人, bizLine: "暂不分配" }), select: { id: true } })).id;
          计.新客户++;
          联系人Id = null;
          // 有联系人名字、或带着号（电话 / 邮箱）就建主要联系人；没写名字的按线索名拆人名，拆不出留空（contact-name-from-customer.ts）
          if (l.contact?.trim() || l.phone?.trim() || l.email?.trim()) {
            // T-1064：有电话的线索邮箱被别的客户占着就不带（上面建客户已拿到写锁）；没电话的照旧
            const 邮箱占着 = Boolean(l.phone?.trim()) && (await 线索邮箱占着(tx, l.email, 负责人, 读我, customerId));
            // 启动时跑、没有界面：写进新客户备注，用的人才看得到
            if (邮箱占着) await tx.customer.update({ where: { id: customerId }, data: { remark: 邮箱没带话 } });
            联系人Id = (
              await tx.contact.create({
                data: { name: l.contact?.trim() || 客户名拆人名(l.name), phone: l.phone?.trim() || null, email: 邮箱占着 ? null : l.email, isPrimary: true, customerId, createdById: 负责人 },
                select: { id: true },
              })
            ).id;
            await 记主客户挂靠(tx, 联系人Id, customerId); // 主客户挂靠行（T-0445）
            计.新联系人++;
          }
        }
        // 挂老客户时 联系人Id 不给：照转化那样挂客户的主要联系人
        // 分配方式：老线索在负责人自己手里转成项目，按谁建给谁算（建给自己：市场成员 = 暂不分配，别人 = 个人自持，self-assign-mode.ts）
        await 线索建项目(tx, { 线索名: l.name, leadId: l.id, customerId, ownerId: 负责人, creatorId: 负责人, 联系人Id, 分配方式: await 系统建项目分配方式(tx, 负责人, 负责人, 建给自己) });
        挂了项目的客户.add(customerId);
        计.项目++;
      }
      // 客户状态跟着项目算（cust-status-auto-db.ts；开头已经确认是企业版只用项目）
      await 重算客户状态(tx, 挂了项目的客户);
      return 计;
    },
    { timeout: 120_000 },
  ));

  await setSetting(转项目记号键, true);
  console.log(`[老线索转项目] 项目 ${计.项目}、新客户 ${计.新客户}、新联系人 ${计.新联系人}、跳过 ${计.跳过.length}`);
  for (const t of 计.跳过) console.log(`[老线索转项目] 跳过线索「${t.线索}」（${t.leadId}）：${t.原因}`);
  return 计;
}

/** 同一个进程里只跑一遍；出错下次启动再试（事务没提交，一行没建） */
export function 转项目一次(): Promise<转项目计数 | null> {
  g.__entLeadToProject ??= 老线索转项目().catch((e) => {
    g.__entLeadToProject = undefined;
    console.error("[老线索转项目] 出错，下次再试", e);
    return null;
  });
  return g.__entLeadToProject;
}

/** 测试用：忘掉这个进程跑过 */
export function 忘掉转项目(): void {
  g.__entLeadToProject = undefined;
}
