"use server";
/** 编辑项目的页面入口（从 projects/actions.ts 搬出，T-1798） */
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 不在了 } from "@/lib/not-there";
import { 看全部 } from "@/lib/team-scope";
import { 说撞车 } from "@/lib/project/edit-seen-db";
import { 改项目 } from "@/lib/flows/edit-project";
import type { 编辑项目改动 } from "@/lib/project/db";
import { 回复留痕 } from "@/lib/project-core/reply-audit";
import { 是历史成交无合同 } from "@/lib/project-core/system-created";
import { 补填留痕类 } from "@/lib/project/history-deal-fill";
import { 记这个项目的自动推进 } from "@/lib/project/auto-advance";
import { 转项目通知, 市场改分通知 } from "@/lib/enterprise/notice-sources";
import { 挂项目单 } from "@/lib/flows/project-handover";
import { 名字打码还原 } from "@/lib/name-phone";
import { 没开, 开着, 刷新项目 } from "@/actions/project-action-common";

// 地址四格留痕都叫「所在地」、金额和币种都叫「合同金额」/「定金金额」，拼摘要时去重
const 项目字段名: Record<string, string> = {
  name: "名称", ownerId: "负责人", amount: "金额", currency: "币种", remark: "备注", contactId: "主联系人", expectedDealAt: "预计成交日期", channelId: "项目来源",
  level: "项目级别", projTag: "项目标签", addrCountry: "所在地", addrProvince: "所在地", addrCity: "所在地", addrDistrict: "所在地", location: "详细地址",
  dealDemand: "需求描述", contractAmount: "合同金额", contractCurrency: "合同金额", depositAmount: "定金金额", depositCurrency: "定金金额", brokerFee: "居间费", otherFee: "其他费用",
  painPoints: "痛点标注", contractStatus: "合同状态", bizLine: "业务线",
  stockStatus: "备货状态", logisticsStatus: "物流状态", trackingNo: "物流单号",
  replyStartAt: "指定回复时间", replyEndAt: "指定回复时间",
};

/** 编辑项目：名称、负责人、金额、币种、备注、主联系人；企业版还有预计成交日期、项目来源、项目级别、项目标签、所在地、需求描述、合同金额、定金金额、痛点标注、合同状态、备货状态、物流状态、物流单号、业务线（改了不重新自动分配） */
export async function 编辑项目(projectId: string, patch: 编辑项目改动) {
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    // 换了负责人时原负责人的待办和跟进计划一律搬给新负责人（E-566，不收勾）
    // 换负责人之前在谁名下（不在公海、不是待分配才算）：市场管理改分要告诉原负责人和上级（11-19）
    const 改前 = patch && typeof patch === "object" && "ownerId" in patch
      ? await 看全部(() => prisma.project.findUnique({ where: { id: String(projectId ?? "") }, select: { ownerId: true, pooledAt: true, awaitAssignAt: true } }))
      : null;
    // 历史成交・无合同（E-699 第四节 3）：这一单改之前还是「无合同」，这次补填了合同金额 → 额外留一条「谁填的、什么时候填的」，周报单列（lib/project/history-deal-fill.ts）
    const 补填前 = patch && typeof patch === "object" && "contractAmount" in patch && patch.contractAmount != null
      ? await 看全部(() => prisma.project.findUnique({ where: { id: String(projectId ?? "") }, select: { source: true, phase: true, contractAmount: true } }))
      : null;    if (typeof patch?.name === "string" && patch.name.includes("*")) patch = { ...patch, name: 名字打码还原(patch.name, (await prisma.project.findUnique({ where: { id: String(projectId ?? "") }, select: { name: true } }))?.name) }; // 名字格回填的是打过码的（T-1099）：没动的号换回原号
    if (typeof patch?.看到的?.name === "string" && patch.看到的.name.includes("*")) patch = { ...patch, 看到的: { ...patch.看到的, name: 名字打码还原(patch.看到的.name, (await prisma.project.findUnique({ where: { id: String(projectId ?? "") }, select: { name: true } }))?.name) } };
    const 回复账 = await 回复留痕(projectId, patch), r = await 改项目(me, projectId, patch);
    // 本人转自己负责的（T-1777）：没换负责人，挂一张移交单等审核
    if (!r.ok && r.要审核) return 挂项目单(me, [String(projectId)], String(patch.ownerId), r.要审核.线, null).then((挂) => { if (挂.ok) 刷新项目(projectId); return 挂; });
    if (!r.ok && r.撞) return { ok: false as const, ...(await 说撞车(me, String(projectId), r.撞, 项目字段名)) };
    if (r.ok && r.变了?.length) {
      const p = await prisma.project.findUnique({ where: { id: projectId }, select: { name: true, customerId: true } });
      await recordAudit({
        user: me, action: "update", entity: "Project", entityId: projectId,
        summary: `编辑项目「${p?.name ?? ""}」：改了${[...new Set(r.变了.map((k) => 项目字段名[k] ?? k))].join("、")}${await 回复账(r.变了)}`,
      });
      if (补填前 && 是历史成交无合同(补填前) && r.变了.includes("contractAmount")) {
        await recordAudit({
          user: me, action: "update", entity: "Project", entityId: projectId,
          summary: `「${p?.name ?? ""}」是历史成交・无合同的老单，补填了合同金额，从此计入合计`,
          detail: { 类: 补填留痕类, 金额: patch.contractAmount, 币种: patch.contractCurrency ?? null },
        });
      }
      await 记这个项目的自动推进(me, projectId, r.自动推到);
      if (r.变了.includes("ownerId")) {
        await 转项目通知(me, projectId);
        if (改前 && !改前.pooledAt && !改前.awaitAssignAt && typeof patch.ownerId === "string") await 市场改分通知(me, [{ 原: 改前.ownerId, 新: patch.ownerId, projectId }]);
      }
      刷新项目(projectId, p?.customerId);
    }
    return r.ok ? { ok: true as const, ...(r.自动推到 ? { 自动推到: r.自动推到 } : {}), ...(r.原约 ? { 原约: r.原约 } : {}) } : r;
  } catch (e) { return 不在了(e); }
}
