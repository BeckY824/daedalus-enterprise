/**
 * 看板包改走读取口（解耦验收第 6 条）：同一批数据改前改后逐条相同（快照在改之前的代码上存的），
 * 三个人看（本人、同级、主管切去看组员）。数据全是编造的，时钟固定注入。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ 提示们: [] as string[] }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => true, chatJSON: async (p: string) => { mocks.提示们.push(p); return null; } }));
vi.mock("@/lib/license", async (orig) => ({ ...(await orig<Record<string, unknown>>()), 读授权: () => ({ 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: false, 启用功能: ["*"], 签发时间: new Date().toISOString() } }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
process.env.CRM_CROSS_REQ_CACHE = "0";

import { dayjs } from "@/lib/utils";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 读组织 } from "@/lib/enterprise/org";
import { 注入授权读取, 注入开关读取 } from "@/lib/capability";
import { 有效沟通of, 有效沟通钻取of } from "@/packs/board/lib/eff-talk-db";
import { 生成项目复盘卡 } from "@/packs/board/lib/review-card";
import { 复盘沟通of, 复盘点阵of } from "@/packs/board/lib/review-tabs-db";
import { 客户分布of } from "@/packs/board/lib/review-extras-db";
import { 加载复盘 } from "@/packs/board/ui/overview/data";
import { 看板口of } from "@/packs/board-steps";
import { 数全仓, 底座处数 } from "../scripts/pack-read-audit.mjs";

const 现在 = new Date("2020-06-17T04:00:00.000Z");
const 前 = (天: number) => new Date(现在.getTime() - 天 * 86400e3);
const 人们 = [["boss", "sales_mgr", null], ["a1", "sales", "boss"], ["a2", "sales", null]] as const;
let 还原: (() => void)[] = [];

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  忘掉企业版范围();
  还原 = [注入授权读取(() => ({ 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: false, 启用功能: ["*"], 签发时间: 现在.toISOString() } })), 注入开关读取(() => true)];
  mocks.提示们 = [];
  await prisma.setting.create({ data: { key: 规则.按组织看客户.key, value: "true" } });
  for (const [id] of 人们) await prisma.user.create({ data: { id, name: `名${id}`, email: `${id}@t`, password: "x", title: "" } });
  for (const [id, bizRole, managerId] of 人们) await prisma.entMember.create({ data: { userId: id, bizRole, managerId } });
  let i = 0;
  for (const [id] of 人们.slice(1)) {
    const c = `c_${id}`, p = `p_${id}`, k = `k_${id}`, i2 = ++i;
    await prisma.customer.create({ data: { id: c, name: `客户${id}`, phone: `1391300010${i2}`, addrCountry: `国${i2}`, salesOwnerId: id } });
    await prisma.contact.create({ data: { id: k, name: `联系人${id}`, wechat: `wxmain_${id}`, customerId: c } });
    await prisma.contactMethod.create({ data: { customerId: c, kind: "wechat", value: `wxcust_${id}`, numberKey: `wxcust_${id}` } });
    await prisma.contactMethod.create({ data: { customerId: c, contactId: k, kind: "wechat", value: `wxpers_${id}`, numberKey: `wxpers_${id}` } });
    await prisma.project.create({ data: { id: p, name: `项目${id}`, customerId: c, contactId: k, ownerId: id, creatorId: id, createdAt: 前(30) } });
    await prisma.projectContact.create({ data: { projectId: p, contactId: k } });
    await prisma.contract.create({ data: { id: `ct_${id}`, customerId: c, amount: 100 * i2, signedAt: 前(2) } });
    for (const n of [1, 2]) {
      const f = await prisma.followUp.create({ data: { id: `f_${id}_${n}`, type: "PHONE", title: "沟通", content: `聊了第${n}次 wxmain_${id} wxcust_${id} wxpers_${id}`, customerId: c, ownerId: id, occurredAt: 前(n) } });
      await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: p, node: "" } });
    }
  }
  忘掉企业版范围();
});
afterEach(() => { 还原.forEach((f) => f()); vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(() => prisma.$disconnect());

describe("看板改走读取口：结果逐条不变", () => {
  it.each([["本人", "a1", ["a1"]], ["同级", "a2", ["a2"]], ["主管切去看组员", "boss", ["a1"]], ["主管看同级以外", "boss", ["a2"]]] as const)("%s", async (_, 我, 谁) => {
    const 出 = await 以谁的身份(我, async () => {
      const me = { id: 我, name: `名${我}`, role: "SALES" } as never;
      const 有效 = await 有效沟通of(谁, { 周数: 2, org: await 读组织(), now: 现在 });
      return {
        有效,
        钻取: await 有效沟通钻取of(谁, { 人: 谁[0], 周们: 有效.周们, 我: me, now: 现在 }),
        沟通: await 复盘沟通of(谁, { 段: "30", now: dayjs(现在), 我: me }),
        点阵: await 复盘点阵of(谁, dayjs(现在)),
        分布: await 客户分布of(谁),
        签约: (await 加载复盘(前(10), 现在, "day")),
        卡: await 生成项目复盘卡(`p_${谁[0]}`, 我, 现在),
        送模型: mocks.提示们,
      };
    });
    expect(出).toMatchSnapshot();
  });
});

it("没装看板：装配层回空、不碰读取口", async () => {
  const 口 = 看板口of(() => false);
  expect((await 口.生成项目复盘卡("p_a1", "a1", 现在)).ok).toBe(false);
  await expect(口.复盘点阵of(["a1"])).resolves.toBeDefined();
});

/**
 * 守门：各包直接查底座表的处数只减不增（文件 → 处数，经读取口读的不算）。
 * 多了、少了、新文件都会红；搬走几处就把对应数字调小（归零删行），不往上调。
 * 现查：node scripts/pack-read-audit.mjs --files
 */
const 直接查基线: Record<string, number> = {
  "app/(app)/channels/page.tsx": 3,
  "app/(app)/script-library/page.tsx": 1,
  "app/api/receipt-ocr/route.ts": 1,
  "packs/board/lib/board-project-next-db.ts": 3,
  "packs/board/lib/board-todos-db.ts": 2,
  "packs/board/lib/eff-talk-db.ts": 2,
  "packs/board/lib/review-card.ts": 5,
  "packs/board/lib/review-extras-db.ts": 13,
  "packs/board/lib/review-tabs-db.ts": 1,
  "packs/board/ui/overview/import-batches.ts": 1,
  "packs/board/ui/overview/project-stats.ts": 10,
  "packs/channels/lib/channel-dash-db.ts": 4,
  "packs/channels/lib/channel-funnel-list.ts": 1,
  "packs/channels/lib/channel-recent.ts": 2,
  "packs/channels/lib/channel-stats-db.ts": 4,
  "packs/channels/lib/creator-deals-db.ts": 3,
  "packs/channels/ui/actions.ts": 6,
  "packs/channels/ui/ai.ts": 1,
  "packs/coach/lib/agent/coach-topic-tool.ts": 1,
  "packs/coach/lib/coach-desk-db.ts": 6,
  "packs/coach/lib/coach-topic-db.ts": 5,
  "packs/coach/lib/recording-star.ts": 10,
  "packs/coach/lib/script-lib.ts": 1,
  "packs/coach/lib/skill-score-db.ts": 9,
  "packs/coach/lib/skill-score-entry.ts": 2,
  "packs/coach/ui/script-library/star-actions.ts": 1,
  "packs/feishu/lib/feishu-ask-judge.ts": 2,
  "packs/feishu/lib/feishu-attach.ts": 3,
  "packs/feishu/lib/feishu-card-action.ts": 8,
  "packs/feishu/lib/feishu-card-autofill.ts": 1,
  "packs/feishu/lib/feishu-card-flow.ts": 3,
  "packs/feishu/lib/feishu-card-perm.ts": 2,
  "packs/feishu/lib/feishu-connect.ts": 1,
  "packs/feishu/lib/feishu-contact-pick.ts": 4,
  "packs/feishu/lib/feishu-direct.ts": 3,
  "packs/feishu/lib/feishu-full-name.ts": 3,
  "packs/feishu/lib/feishu-half-name.ts": 1,
  "packs/feishu/lib/feishu-identity.ts": 3,
  "packs/feishu/lib/feishu-inbox.ts": 8,
  "packs/feishu/lib/feishu-late-resched-undo.ts": 4,
  "packs/feishu/lib/feishu-late-resched.ts": 1,
  "packs/feishu/lib/feishu-login.ts": 6,
  "packs/feishu/lib/feishu-notice-card.ts": 10,
  "packs/feishu/lib/feishu-notice-click.ts": 2,
  "packs/feishu/lib/feishu-page-after-sale.ts": 1,
  "packs/feishu/lib/feishu-page-flow.ts": 2,
  "packs/feishu/lib/feishu-pick-hints.ts": 5,
  "packs/feishu/lib/feishu-project-pick.ts": 3,
  "packs/feishu/lib/feishu-push.ts": 14,
  "packs/feishu/lib/feishu-receipt-names.ts": 3,
  "packs/feishu/lib/feishu-reply-name.ts": 1,
  "packs/feishu/lib/feishu-repush.ts": 4,
  "packs/feishu/lib/feishu-resummary.ts": 3,
  "packs/feishu/lib/feishu-short-raw.ts": 3,
  "packs/feishu/lib/feishu-summary.ts": 1,
  "packs/feishu/lib/feishu-two-customers.ts": 2,
  "packs/feishu/lib/feishu-undo-core.ts": 2,
  "packs/feishu/lib/feishu-undo-window.ts": 1,
  "packs/feishu/lib/feishu-who.ts": 9,
  "packs/feishu/lib/feishu-write-mark.ts": 4,
  "packs/feishu/lib/feishu-wrong-customer.ts": 1,
  "packs/finance/lib/agent/commission-own-fixed.ts": 1,
  "packs/finance/lib/agent/commission-unfixed.ts": 5,
  "packs/finance/lib/agent/payment-direct.ts": 6,
  "packs/finance/lib/agent/payment-totals.ts": 2,
  "packs/finance/lib/base-price-log-mask.ts": 2,
  "packs/finance/lib/base-price-required.ts": 2,
  "packs/finance/lib/board/accept-day.ts": 9,
  "packs/finance/lib/board/base-price-tell.ts": 2,
  "packs/finance/lib/board/board-sum.ts": 4,
  "packs/finance/lib/board/board-todo.ts": 6,
  "packs/finance/lib/board/cancel-db.ts": 4,
  "packs/finance/lib/board/cancel-pending.ts": 5,
  "packs/finance/lib/board/cancel-resume.ts": 5,
  "packs/finance/lib/board/cancel-revert.ts": 5,
  "packs/finance/lib/board/cancel-tell.ts": 14,
  "packs/finance/lib/board/change-guard.ts": 2,
  "packs/finance/lib/board/change-lost.ts": 11,
  "packs/finance/lib/board/change-sign-taken.ts": 3,
  "packs/finance/lib/board/commission-unpaid.ts": 1,
  "packs/finance/lib/board/contract-change-db.ts": 15,
  "packs/finance/lib/board/contract-change-read.ts": 4,
  "packs/finance/lib/board/contract-extra-db.ts": 9,
  "packs/finance/lib/board/contract-paid.ts": 1,
  "packs/finance/lib/board/due-remind.ts": 14,
  "packs/finance/lib/board/finance-send.ts": 2,
  "packs/finance/lib/board/gate-db.ts": 1,
  "packs/finance/lib/board/invoice-ask-db.ts": 8,
  "packs/finance/lib/board/invoice-ask-taken.ts": 6,
  "packs/finance/lib/board/invoice-room.ts": 1,
  "packs/finance/lib/board/merge-money.ts": 2,
  "packs/finance/lib/board/notice-judge.ts": 1,
  "packs/finance/lib/board/notice-ship.ts": 1,
  "packs/finance/lib/board/order-age-db.ts": 7,
  "packs/finance/lib/board/order-no.ts": 2,
  "packs/finance/lib/board/owner-notify.ts": 1,
  "packs/finance/lib/board/pay-part-db.ts": 2,
  "packs/finance/lib/board/pending-judge.ts": 3,
  "packs/finance/lib/board/platform-amount.ts": 5,
  "packs/finance/lib/board/platform-card.ts": 1,
  "packs/finance/lib/board/platform-claim.ts": 1,
  "packs/finance/lib/board/platform-db.ts": 2,
  "packs/finance/lib/board/platform-todo.ts": 6,
  "packs/finance/lib/board/pre-shipped-list.ts": 2,
  "packs/finance/lib/board/price-advance.ts": 2,
  "packs/finance/lib/board/price-ask.ts": 9,
  "packs/finance/lib/board/price-db.ts": 5,
  "packs/finance/lib/board/price-read.ts": 2,
  "packs/finance/lib/board/price-relief.ts": 2,
  "packs/finance/lib/board/proof-extra.ts": 3,
  "packs/finance/lib/board/proof-return-live.ts": 2,
  "packs/finance/lib/board/proof-returned.ts": 1,
  "packs/finance/lib/board/recipients.ts": 2,
  "packs/finance/lib/board/refund-card.ts": 1,
  "packs/finance/lib/board/refund-db.ts": 3,
  "packs/finance/lib/board/refund-dup.ts": 1,
  "packs/finance/lib/board/refund-new.ts": 4,
  "packs/finance/lib/board/remind-live.ts": 1,
  "packs/finance/lib/board/settings.ts": 3,
  "packs/finance/lib/board/settle-unpaid.ts": 2,
  "packs/finance/lib/board/ship-due.ts": 1,
  "packs/finance/lib/board/ship-steps.ts": 1,
  "packs/finance/lib/board/shipment-card.ts": 4,
  "packs/finance/lib/board/shipment-db.ts": 9,
  "packs/finance/lib/board/shipment-enter.ts": 3,
  "packs/finance/lib/board/shipment-gate.ts": 5,
  "packs/finance/lib/board/shipment-notify.ts": 2,
  "packs/finance/lib/board/shipment-push.ts": 11,
  "packs/finance/lib/board/shipment-read.ts": 1,
  "packs/finance/lib/board/shipment-ready-before.ts": 3,
  "packs/finance/lib/board/shipment-return.ts": 1,
  "packs/finance/lib/board/shipment-ship-before.ts": 3,
  "packs/finance/lib/board/shipment-unpaid.ts": 2,
  "packs/finance/lib/board/shipment-unship.ts": 1,
  "packs/finance/lib/board/shipment-write.ts": 4,
  "packs/finance/lib/board/stage-batch.ts": 2,
  "packs/finance/lib/board/stage-card.ts": 1,
  "packs/finance/lib/board/stage-db.ts": 7,
  "packs/finance/lib/board/stage-receivable.ts": 2,
  "packs/finance/lib/board/stage-view-db.ts": 3,
  "packs/finance/lib/board/still-going.ts": 1,
  "packs/finance/lib/board/stop-notice.ts": 2,
  "packs/finance/lib/board/todo-detail.ts": 10,
  "packs/finance/lib/board/todo-notice.ts": 6,
  "packs/finance/lib/board/todo-target.ts": 3,
  "packs/finance/lib/board/told-correction.ts": 2,
  "packs/finance/lib/board/write.ts": 2,
  "packs/finance/lib/commission-autofix.ts": 2,
  "packs/finance/lib/commission-baseprice-resend.ts": 3,
  "packs/finance/lib/commission-db.ts": 36,
  "packs/finance/lib/commission-formula-autofix.ts": 2,
  "packs/finance/lib/commission-formula-calc.ts": 3,
  "packs/finance/lib/commission-formula-db.ts": 3,
  "packs/finance/lib/commission-formula-settings.ts": 1,
  "packs/finance/lib/commission-formula-trial.ts": 2,
  "packs/finance/lib/commission-fx-autofix.ts": 2,
  "packs/finance/lib/commission-import-skip.ts": 2,
  "packs/finance/lib/commission-offline.ts": 11,
  "packs/finance/lib/commission-split-tell.ts": 2,
  "packs/finance/lib/commission-tiers-db.ts": 1,
  "packs/finance/lib/fee-algo.ts": 2,
  "packs/finance/lib/fee-fields-admin.ts": 7,
  "packs/finance/lib/fee-impact.ts": 1,
  "packs/finance/lib/fee-values.ts": 4,
  "packs/finance/lib/finance-required-db.ts": 1,
  "packs/finance/lib/import-unfixed.ts": 5,
  "packs/finance/lib/invoice-adjust.ts": 4,
  "packs/finance/lib/invoice-change.ts": 1,
  "packs/finance/lib/invoice-list.ts": 3,
  "packs/finance/lib/invoiced.ts": 7,
  "packs/finance/lib/notice-live-money.ts": 4,
  "packs/finance/lib/order-fx-db.ts": 7,
  "packs/finance/lib/order-fx-dryrun.ts": 1,
  "packs/finance/lib/other-fee-migrate.ts": 16,
  "packs/finance/lib/payment-db.ts": 5,
  "packs/finance/lib/payment-dup.ts": 2,
  "packs/finance/lib/payment-fx-db.ts": 1,
  "packs/finance/lib/proof-card-db.ts": 3,
  "packs/finance/lib/proof-db.ts": 16,
  "packs/finance/lib/proof-invoice-sum.ts": 1,
  "packs/finance/lib/proof-number.ts": 1,
  "packs/finance/lib/recon-batch.ts": 26,
  "packs/finance/lib/recon-export.ts": 3,
  "packs/finance/lib/recon-formula-note.ts": 1,
  "packs/finance/lib/recon-import.ts": 3,
  "packs/finance/lib/recon-page.ts": 4,
  "packs/finance/lib/recon-red.ts": 2,
  "packs/finance/lib/recon-steps.ts": 8,
  "packs/finance/lib/settle-confirm-preview.ts": 2,
  "packs/finance/lib/settle-history.ts": 14,
  "packs/finance/lib/settle-write.ts": 11,
  "packs/finance/ui/projects/commission-actions.ts": 2,
  "packs/finance/ui/projects/id/finance/platform-actions.ts": 1,
  "packs/finance/ui/projects/id/proof-actions.ts": 1,
};

it("守门：直接查底座表的处数和基线一致（没列的文件按 0 算）", () => {
  expect(底座处数(数全仓())).toEqual(直接查基线);
});

it("守门：看板的客户、联系人号码、金额、沟通原文都走读取口", () => {
  const 四类 = ["客户", "联系人号码", "金额", "沟通原文"];
  expect(数全仓().看板.filter((x) => 四类.includes(x.类)).map((x) => `${x.文件}:${x.行} ${x.表}`)).toEqual([]);
});
