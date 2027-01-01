/**
 * 清空测试库。
 *
 * 顺序是有讲究的：先删指向别人的，再删被指向的，否则外键会挡住。
 * 学员表要先把自引用（推荐人、归属）置空才删得掉——它自己指自己。
 *
 * 抽出来是因为原本每个测试文件各写一份，漏一张表就会在
 * 「和别的文件一起跑」时炸在外键上，单独跑却是绿的，很难看出是清库的问题。
 * 加了新表就改这一处。
 */
import { prisma } from "@/lib/prisma";
import { 看已删 } from "@/lib/biz-core/soft-delete-core";
import { 看全部 } from "@/lib/team-scope";

/** 企业版软删（P9）：deleteMany 默认只删没进回收站的，清库要连回收站里的一起清 */
export function resetDb() {
  // 清库按全量清：不加限定。上个用例留下的企业版范围 / 身份会让 customer、followUp 的 deleteMany 只删到「看得见」的行，
  // 看不见的留着，最后 user.deleteMany 撞外键（12-03 ent-repeat-sleep-readonly 紧跟 assign 文件时偶发）
  return 看已删(() => 看全部(清空));
}

async function 清空() {
  // 对话与消息（消息随对话级联删，先删对话就够；项目单列）
  await prisma.aiConversation.deleteMany();
  await prisma.aiProject.deleteMany();
  await prisma.setting.deleteMany();
  await prisma.entChannelTenure.deleteMany(); // 渠道历任（T-1629）没有外键
  await prisma.entChannelVisit.deleteMany(); // 渠道来访（T-1629）没有外键
  await prisma.entChannelCreditOk.deleteMany(); // 协助奖确认（T-1629）没有外键
  await prisma.entPoolInvalidLog.deleteMany(); // 标无效留痕（T-1629）没有外键
  await prisma.entTenure.deleteMany(); // 在职分段（T-1477）没有外键跟着删，漏了会串到下一份用例
  await prisma.entProjectNote.deleteMany(); // 项目进程（T-0727）
  await prisma.customerStar.deleteMany(); // 客户星标（T-0553）
  await prisma.userPref.deleteMany(); // 界面偏好（T-0289）：不挂外键，单独清
  await prisma.entAiCardOnce.deleteMany(); // AI 卡只落一次（T-1361）：不挂外键
  await prisma.entAiCardTrace.deleteMany(); // 麦麦出卡留底（T-1672）：不挂外键
  await prisma.entPlatformSettle.deleteMany(); // 平台批次（T-1056）：不挂项目，单独清；单项、逐次到账随批次级联删
  await prisma.entCustomFeeField.deleteMany(); // 自定义费用字段（1217A-187）：值随字段 / 项目级联删
  await prisma.auditLog.deleteMany();
  await prisma.auditLogTarget.deleteMany(); // 批量操作对象清单（1213A-B3）：不建外键，单独清
  // 导入批次（ImportRow 随批次级联删）
  await prisma.importBatch.deleteMany();
  // 企业版数据接入（EntImportRow 随批次级联删；其余不挂外键，各自清）
  await prisma.entImportBatch.deleteMany();
  await prisma.entExternalRef.deleteMany();
  await prisma.entConflict.deleteMany();
  await prisma.entTrash.deleteMany();
  await prisma.entSnapshot.deleteMany();
  // 站内通知（11-01）：userId 不挂外键，单独清
  await prisma.entNotice.deleteMany();
  // 按人停表（T-0423）：请假 / 点亮点灭 / 接收设置版本都不挂外键，单独清（漏了会让别的文件「整库一字不差」对拍多出版本行）
  await prisma.entReceiveLeave.deleteMany();
  await prisma.entReceiveDay.deleteMany();
  await prisma.entReceiveVersion.deleteMany();
  await prisma.entDupeHit.deleteMany();
  // 话术库（6.3）：不建外键，单独清
  await prisma.entRecordingStar.deleteMany();
  await prisma.entRecordingStarVote.deleteMany();
  await prisma.entSkillScore.deleteMany();
  await prisma.entScript.deleteMany();
  await prisma.entScriptScene.deleteMany();
  await prisma.entPlaybookScore.deleteMany();
  await prisma.entPlaybookVersion.deleteMany();
  await prisma.entPlaybook.deleteMany();
  await prisma.entAiHit.deleteMany();
  await prisma.entRepeatTodo.deleteMany();
  await prisma.entRepeatEntry.deleteMany();
  await prisma.entRepeatCreateGate.deleteMany();
  await prisma.entScanQuery.deleteMany();
  await prisma.entUseCount.deleteMany();
  await prisma.entScanTrigger.deleteMany();
  await prisma.entInvalidProof.deleteMany();
  await prisma.task.deleteMany();
  await prisma.followPlan.deleteMany();
  await prisma.followUpSource.deleteMany();
  await prisma.followUp.deleteMany();
  // 附件不建外键（商机删了能撤销），不会被级联带走（2026-10-22 D-24）
  await prisma.attachment.deleteMany();
  await prisma.contract.deleteMany();
  await prisma.opportunity.deleteMany();
  await prisma.contact.deleteMany();
  await prisma.unassignedContact.deleteMany();
  await prisma.lead.deleteMany();
  await prisma.customerPool.deleteMany();
  await prisma.customerClaim.deleteMany();
  // 企业版关联客户随客户级联，先清掉省得删客户时多一层（2026-10-29）
  await prisma.entCustomerLink.deleteMany();
  // 企业版联系人挂多位客户：随联系人 / 客户级联，同上（2026-10-29）
  await prisma.contactCustomer.deleteMany();
  // 企业版项目关联客户 / 联系人：随项目 / 客户 / 联系人级联，同上（2026-10-29 P17）
  await prisma.projectCustomer.deleteMany();
  await prisma.projectContact.deleteMany();
  // 企业版客户三态：客户钟、状态留痕、冷项目随客户 / 项目级联，同上（2026-11-11，迁移 121–123）
  await prisma.entCustomerClock.deleteMany();
  await prisma.entCustomerStateLog.deleteMany();
  await prisma.entProjectCold.deleteMany();
  await prisma.entShareConfirm.deleteMany();
  await prisma.entFxRate.deleteMany(); // 汇率缓存（金额第二刀 A 单）：不挂项目，单独清；合同、发票随项目级联
  // 自引用先断开，否则删学员时互相牵制
  await prisma.customer.updateMany({
    data: { referrerCustomerId: null, attributionCustomerId: null },
  });
  await prisma.customer.deleteMany();
  // 客户编号计数（迁移 147）：客户清空后跟着清，下一位客户的编号重新从 1 起
  await prisma.customerNoSeq.deleteMany();
  // 项目、组员、节点变更随客户级联；组员角色、异常类别字典不挂客户，单独清（2026-10-23）
  await prisma.projectRole.deleteMany();
  await prisma.projectExceptionCategory.deleteMany();
  // 卡点阻碍原因字典（11-01）：不挂客户，卡点随项目级联走了之后单独清
  await prisma.entBlockerReason.deleteMany();
  await prisma.entChannelInvest.deleteMany();
  await prisma.channel.deleteMany();
  await prisma.entChannelMain.deleteMany();
  // 企业版组织架构（迁移 044）：不建外键，不会被级联带走（2026-10-24）
  await prisma.entMember.deleteMany();
  await prisma.entLeadAssign.deleteMany();
  await prisma.entLeadQuota.deleteMany();
  await prisma.entLeadQuotaBonus.deleteMany();
  await prisma.entLeadMakeup.deleteMany();
  await prisma.entLeadGiveUp.deleteMany();
  await prisma.entRequiredBlock.deleteMany();
  await prisma.entMergeApprover.deleteMany();
  await prisma.entReleaseCap.deleteMany();
  await prisma.entLegacyTransfer.deleteMany();
  await prisma.entReasonClass.deleteMany();
  await prisma.entNoReach.deleteMany(); // 没联系上顺延（T-1372）：不建到沟通的外键，单独清
  await prisma.entDeleteRequest.deleteMany();
  await prisma.entLineFix.deleteMany();
  await prisma.entMergeRequest.deleteMany();
  // 跨负责人项目合并申请（迁移 20261203210100-ent-project-merge-request）：不挂外键，单独清
  await prisma.entProjectMergeRequest.deleteMany();
  // 5.3 沟通无感录入入站采集表（迁移 20261205160000-inbound-communication-ingest）：不挂外键，单独清
  await prisma.inboundCommunicationIngest.deleteMany();
  await prisma.entCustomerMerge.deleteMany();
  // 疑似重复清单「不是同一个人」（12-15 第三批 C）：不挂外键，各自清
  await prisma.customerNotDupe.deleteMany();
  await prisma.entLeadVerifyLog.deleteMany();
  await prisma.entLeadVerify.deleteMany();
  await prisma.entFollowUpMark.deleteMany();
  await prisma.entCoachRecording.deleteMany(); // 没建外键，别的表清掉也带不走（12-16 分片顺序一变，整库对拍那条被留下的录音带红）
  await prisma.entHandover.deleteMany();
  await prisma.entTransferObjection.deleteMany();
  await prisma.entCreditCode.deleteMany();
  await prisma.entCreditRefund.deleteMany();
  await prisma.entCreditSettle.deleteMany();
  await prisma.entCreditHold.deleteMany();
  await prisma.entCreditGrant.deleteMany();
  await prisma.entCreditAccount.deleteMany();
  await prisma.entDictItem.deleteMany();
  await prisma.entDept.deleteMany();
  await prisma.user.deleteMany();
  // 查询统计（ANALYZE 的产物）是库级的，不随清库走：留着的话，后面别的文件看「查询计划」会被前面文件的大库统计带偏
  // （12-01 推送连挡：perf-85k-market-follow-hide 跑完留下 85k 级统计，后面计划用例改走整表扫）。清库顺手清掉
  await prisma.$executeRawUnsafe("DROP TABLE IF EXISTS sqlite_stat1");
  await prisma.$executeRawUnsafe("DROP TABLE IF EXISTS sqlite_stat4");
}
