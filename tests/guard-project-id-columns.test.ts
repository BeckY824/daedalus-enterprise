/**
 * 字段覆盖守卫：库里带项目 id 的表都定过挪不挪。
 * 原在 ent-project-merge.test.ts 中段；1214A-10 拆出来不连库，进 hooks/static-guards.txt 整档。
 */
import { describe, it, expect } from "vitest";

describe("字段覆盖守卫：库里带项目 id 的表都定过挪不挪", () => {
  it("schema 里每个指项目的列都在下面清单里（新加表要先想清楚项目合并挪不挪、撤回怎么回）", async () => {
    const { readFileSync } = await import("node:fs");
    const schema = readFileSync("prisma/schema.prisma", "utf8");
    const 列们: string[] = [];
    let 模型 = "";
    for (const 行 of schema.split("\n")) {
      const m = /^model (\w+) /.exec(行);
      if (m) 模型 = m[1];
      const c = /^\s+(\w*[pP]rojectId)\s+String/.exec(行);
      if (c && 模型) 列们.push(`${模型}.${c[1]}`);
    }
    // 挪（project-merge.ts 挪表 / 去重表；FollowPlan.projectId 是 挪 里单独处理：A 在潜客培育才挪，不在就撤，E-396）
    const 挪 = ["FollowUpProject.projectId", "EntFollowUpMark.projectId", "EntFollowUpMeta.projectId", "Attachment.projectId", "EntInvalidProof.projectId", "EntCoachRecording.projectId", "EntCoachTopic.projectId", "EntBlocker.projectId", "EntRepeatTodo.projectId", "ProjectContact.projectId", "ProjectCustomer.projectId", "FollowPlan.projectId"];
    // 人勾的
    const 勾 = ["ProjectMember.projectId"];
    // 不挪 / 不涉及（规划逐表清单）：项目自己的经历、前提拦住的回款提成、售后列、AI 对话自己的项目
    const 不挪 = [
      "ProjectNodeLog.projectId", "EntLeadVerify.projectId", "EntLeadVerifyLog.projectId", "EntLeadAssign.projectId", "EntLeadGiveUp.projectId",
      "EntLeadMakeup.projectId", "EntLeadMakeup.usedProjectId", "EntReplyOverdue.projectId", "EntRequiredBlock.projectId", "EntProjectCold.projectId",
      "EntProjectPayment.projectId", "EntCommission.projectId", "EntCommissionSplit.projectId", "FollowPlan.afterSaleProjectId", "AiConversation.projectId",
      // 转让异议（12-22）：合并不挪；被并的项目上有没裁定的异议时合并被拦（objection-guard.ts），已裁定的留着当历史
      "EntTransferObjection.projectId",
      // 跨负责人项目合并申请（迁移 20261203210100-ent-project-merge-request）：两头都是申请自己的记录，合并不挪；有待确认申请的项目别的合并被拦（project-merge.ts 拦的原因）
      "EntProjectMergeRequest.fromProjectId", "EntProjectMergeRequest.intoProjectId",
      // 沟通无感录入入站采集表（5.3，迁移 20261205160000）：入站原账，projectId 不建外键、照留原值；合并不挪（后续确认写沟通记录时才落到项目）
      "InboundCommunicationIngest.projectId",
      // 共享确认（1213A-H10，EntShareConfirm）：合并不挪、撤回不用回。待确认 / 被拒 / 作废的项目软删着，候选和读项目都带 deletedAt: null，两头都进不了合并；
      // 已同意的行是留痕，90 分钟提醒 / 24 小时作废只扫待确认，碰不到被并掉的项目；老链接 /projects/<被并掉的 id> 走 成立后的客户 跳客户页，不报错
      "EntShareConfirm.projectId",
    ];
    // 这里只扫列名带 projectId 的。不叫 projectId、也会指项目的几处（2a 审查人工核过，处理写在 project-merge.ts 去重表旁边）：
    //   多态 targetId —— EntExternalRef（opportunity 的挪，再同步记冲突不写）、EntImportRow（不挪，整批撤回跳过合并单里的项目）、
    //   EntConflict（不挪，改指后去定按过时）、EntTrash（指已删的项目，删了的不能并，不涉及）；
    //   EntHandover.projectIds（JSON，不挪，离职交接待确认的合并、撤回都拦）。新加这类多态 / JSON 列也要在那里补一行
    expect(列们.filter((x) => ![...挪, ...勾, ...不挪].includes(x)), "新表带项目 id：在 project-merge.ts 决定挪不挪，再补进这里").toEqual([]);
    expect([...挪, ...勾, ...不挪].filter((x) => !列们.includes(x)), "表里没有了，从清单删掉").toEqual([]);
  });
});
