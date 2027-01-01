import { prisma } from "@/lib/prisma";
import { recordAudit, type Actor } from "@/lib/audit";
import { 系统 } from "@/lib/project-core/timeout";
import { 丢掉的兜底键 } from "@/lib/enterprise/assign-line";

/** 同步里关键部门名（线索分配按名兜底在用的）被改掉 / 删掉：新名 null = 部门被删 */
export type 关键名变动 = { deptId: string; 旧名: string; 新名: string | null };

/**
 * 同步改掉 / 删掉了线索分配按名兜底在用的部门名：给在职系统管理员各发一条站内提醒（同一部门同一改法只一条）、写操作日志。
 * 在事务外跑，出错只记日志，不影响同步结果
 */
export async function 提醒关键部门名变动(源: string, 来源名: string, 变动们: 关键名变动[], 用户: Actor | null): Promise<void> {
  try {
    const { 读组织于 } = await import("@/lib/enterprise/org");
    const { 能改后台设置 } = await import("@/lib/enterprise/permissions");
    const { notify } = await import("@/lib/enterprise/notify");
    const org = await 读组织于(prisma);
    const 管们 = [...org.成员.keys()].filter((id) => 能改后台设置({ id }, org));
    const 名 = 来源名;
    for (const v of 变动们) {
      const 丢 = 丢掉的兜底键(v.旧名, v.新名 ?? "");
      const 句 = v.新名 === null ? `「${v.旧名}」部门在${名}通讯录同步时被删掉了` : `「${v.旧名}」部门在${名}通讯录同步时改成了「${v.新名}」`;
      let 发出 = 0;
      if (管们.length) {
        发出 = await notify(管们, {
          kind: "部门改名",
          title: `${句}，线索按部门名分配会找不到它`,
          body: `线索分配里「${丢.join("」「")}」是按部门名认的，名字对不上后这条兜底就失效了。请到设置 → 成员与部门里核对部门名，需要的话联系我们一起调整`,
          link: "/settings?tab=org",
          key: `org-sync-dept-rename:${v.deptId}:${v.旧名}>${v.新名 ?? ""}`,
        });
      }
      await recordAudit({
        user: 用户 ?? 系统,
        action: "update",
        entity: "EntOrgSync",
        entityId: 源,
        summary: `${名}通讯录同步：${句}（线索分配按名兜底会失效），${发出 > 0 ? `已提醒 ${发出} 位系统管理员` : 管们.length ? "之前已提醒过" : "没有可提醒的系统管理员"}`,
        detail: { 部门: v.新名 ?? v.旧名, 旧名: v.旧名, 新名: v.新名 ?? "已删除", 提醒人数: 发出 },
      });
    }
  } catch (e) {
    console.warn("[企业版通讯录] 关键部门名变动提醒没发出：", e instanceof Error ? e.message : e);
  }
}
