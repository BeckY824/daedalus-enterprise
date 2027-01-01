/** 停付费时点保存要回停用原话，不能抛错（正式构建会把抛错的字抹掉，页面什么都不说）。数据编造 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const 态 = vi.hoisted(() => {
  process.env.CRM_PACKS_PAUSED = "渠道";
  process.env.CRM_ENTERPRISE = "1";
  return { me: null as unknown };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (o) => ({ ...(await o<object>()), requireUser: async () => 态.me }));

import { prisma } from "@/lib/prisma";
import { 停用话 } from "@/lib/packs-off";
import { addChannelInvest, deleteChannel, deleteChannelInvest, deleteMainChannel, listChannelInvests, saveChannel, saveMainChannel, setChannelBalanceLine, toggleChannel, toggleMainChannel } from "@/packs/channels/ui/actions";
import { draftInvite } from "@/packs/channels/ui/ai";
import { decideChannelAssist, saveCreditPay } from "@/packs/channels/ui/credit-actions";
import { 记回款 } from "@/packs/finance/ui/projects/payment-actions";
import { 建发票Action, 确认回款Action } from "@/packs/finance/ui/projects/id/proof-actions";
import { 需要发货动作 } from "@/packs/finance/ui/projects/id/finance/shipment-actions";
import { resetDb } from "./reset";
import { 北京日 } from "./helpers/beijing-date";

const 停 = (v: string) => void (process.env.CRM_PACKS_PAUSED = v);
let 渠 = "";
const 投 = () => addChannelInvest({ channelId: 渠, amount: 100, date: 北京日(1_700_000_000_000) });
const 数 = async () => [await prisma.channel.findMany({ select: { name: true, active: true } }), await prisma.entChannelMain.count(), await prisma.entChannelInvest.count(), await prisma.setting.findMany({ select: { key: true, value: true } })];

beforeAll(async () => {
  停("");
  await resetDb();
  态.me = await prisma.user.create({ data: { email: "words@example.test", name: "停用测试员", password: "x", role: "ADMIN" } });
  await prisma.entMember.create({ data: { userId: (态.me as { id: string }).id, bizRole: "director" } });
  渠 = (await prisma.channel.create({ data: { name: "编的渠道", channelOwnerId: (态.me as { id: string }).id } })).id;
});
afterAll(async () => {
  停("");
  await resetDb();
  await prisma.$disconnect();
});

describe("停着渠道", () => {
  it.each([
    ["记投入", 投],
    ["新增主渠道", () => saveMainChannel({ name: "编的主渠道" } as never)],
    ["改渠道", () => saveChannel({ id: 渠, name: "改过的名", phone: null, remark: null })],
    ["停用渠道", () => toggleChannel(渠, false)],
    ["删渠道", () => deleteChannel(渠)],
    ["存撞单奖励", () => saveCreditPay({} as never)],
    ["停用主渠道", () => toggleMainChannel("编的主渠道号", false)],
    ["删主渠道", () => deleteMainChannel("编的主渠道号")],
    ["删投入", () => deleteChannelInvest("编的投入号")],
    ["设余额提醒线", () => setChannelBalanceLine(渠, 100)],
    ["定协助归属", () => decideChannelAssist("编的项目号", "编的来访号", true)],
    ["起草邀约", () => draftInvite({ customerId: "编的客户号" })],
  ])("%s：回停用原话，库里没变", async (_名, 做) => {
    停("渠道");
    const 前 = await 数();
    await expect(做()).resolves.toEqual({ ok: false, error: 停用话("渠道") });
    expect(await 数()).toEqual(前);
  });

  it("只读的照常给数", async () => {
    停("渠道");
    expect(await listChannelInvests(渠)).toMatchObject({ ok: true });
  });
});

it("没停时记得进去", async () => {
  停("");
  const r = await 投();
  expect(r, JSON.stringify(r)).toMatchObject({ ok: true });
  expect(await prisma.entChannelInvest.count()).toBe(1);
});

describe("停着财务", () => {
  let 项 = "", 款 = "";
  const 账 = async () => [
    await prisma.entProjectPayment.findMany({ select: { amount: true, confirmedAt: true } }),
    await prisma.entProjectInvoice.count(),
    await prisma.entShipment.count(),
  ];
  beforeAll(async () => {
    停("");
    const 人 = (态.me as { id: string }).id;
    const 客 = (await prisma.customer.create({ data: { name: "编的客户", phone: "", salesOwnerId: 人 } })).id;
    项 = (await prisma.project.create({ data: { name: "编的项目", customerId: 客, ownerId: 人, creatorId: 人 } })).id;
    款 = (await prisma.entProjectPayment.create({ data: { projectId: 项, paidAt: new Date(1_700_000_000_000), currency: "CNY", amount: 100 } })).id;
  });

  it.each([
    ["记回款", () => 记回款(项, {} as never)],
    ["录发票", () => 建发票Action(项, {} as never)],
    ["确认回款", () => 确认回款Action(款)],
    ["发货登记", () => 需要发货动作(项, {} as never)],
  ])("%s：回停用原话，库里没多", async (_名, 做) => {
    停("财务");
    const 前 = await 账();
    await expect(做()).resolves.toEqual({ ok: false, error: 停用话("财务") });
    expect(await 账()).toEqual(前);
  });
});

/**
 * 扫描守卫：有自己表的包，每个导出的服务端动作开头（第一个 await 之前）要问 包停了，
 * 或走本文件里问过的帮手（做、进门）。漏了的话库层照样拦得住，但抛错的字在正式构建里会被抹掉。
 * 不问也行的写进下面名单，带理由。
 */
const 包目录 = { channels: "渠道", coach: "教练", feishu: "飞书", finance: "财务" } as const;
const 只读 = "只读或导出，停用照常给";
const 接住 = "库层拦住时抛只读错，动作里的 不在了 接住回原话";
const 只写设置 = "只写系统设置，不写本包的表";
const 不问的: Record<string, Record<string, string[]>> = {
  "channels/ui/actions.ts": { [只读]: ["listChannelInvests", "listChannelFunnel"] },
  "channels/ui/credit-actions.ts": { [只读]: ["listChannelCredits", "exportChannelCredits", "readCreditPay"] },
  "coach/ui/coach-desk/coach-desk-actions.ts": { [接住]: ["工作台发主题"] },
  "coach/ui/customers/id/coach-topic-actions.ts": { [接住]: ["发主题动作", "回复主题动作", "关闭主题动作", "删主题动作", "认可回复动作", "撤回认可动作", "改一句动作"] },
  "coach/ui/playbook-actions.ts": { [只读]: ["列打法"] },
  "coach/ui/script-library/actions.ts": { [接住]: ["存新话术", "存话术修改", "删一条话术", "加场景", "改场景", "停场景"], [只写设置]: ["存话术库名单"] },
  "coach/ui/script-library/star-actions.ts": {
    [接住]: ["提名录音", "撤销录音提名", "驳回录音提名", "确认录音提名"],
    [只读]: ["读加精状态", "读待确认录音", "读加精设置"],
    [只写设置]: ["存加精设置"],
  },
  "coach/ui/settings/coach-desk-actions.ts": { [只读]: ["读教练台设置"] },
  "coach/ui/settings/playbook-reviewers-actions.ts": { [只读]: ["读打法审核人"] },
  "coach/ui/settings/skill-score-actions.ts": { [只读]: ["读打分设置"] },
  "feishu/ui/feishu-inbox/actions.ts": {
    [只读]: ["搜飞书挑客户"],
  },
  "finance/ui/invoicing/actions.ts": { [只读]: ["导出核对表Action"] },
  "finance/ui/invoicing/board/pending-judge-actions.ts": { [只读]: ["读老订单提成待定Action"] },
  "finance/ui/invoicing/board/todo-detail-actions.ts": { [只读]: ["读待办详情Action"] },
  "finance/ui/projects/commission-formula-actions.ts": { [只读]: ["读公式试算", "公式没固定名单"] },
  "finance/ui/projects/id/finance/platform-actions.ts": { [只读]: ["读平台单Action", "读平台总账Action"] },
  "finance/ui/projects/id/finance/price-actions.ts": { [只读]: ["读建议价Action", "读请财务填Action"] },
  "finance/ui/projects/id/finance/shipment-actions.ts": { [只读]: ["放行摆数动作"] },
  "finance/ui/projects/id/proof-actions.ts": { [只读]: ["列凭证Action"] },
  "finance/ui/settings/fee-actions.ts": { [只读]: ["停用影响Action", "算法影响Action"] },
  "finance/ui/settings/import-unfixed-actions.ts": { [只读]: ["导入没固定名单"] },
};

function 没问的() {
  const 根 = path.resolve(__dirname, "../src/packs");
  const 出: string[] = [];
  for (const q of (readdirSync(根, { recursive: true }) as string[]).map((p) => p.replaceAll("\\", "/"))) {
    const 包 = 包目录[q.split("/")[0] as keyof typeof 包目录];
    if (!包 || !q.endsWith(".ts")) continue;
    const s = readFileSync(path.join(根, q), "utf8").replace(/\/\*[\s\S]*?\*\/|^\s*\/\/[^\n]*/gm, "");
    if (!/^\s*["']use server["']/.test(s)) continue;
    const 段们 = [...s.matchAll(/^(export )?(?:async )?function ([^\s(<]+)/gm)].map((m, i, 全) => ({ 名: m[2], 导出: !!m[1], 文: s.slice(m.index, 全[i + 1]?.index) }));
    const 问了 = (文: string) => 文.includes(`包停了("${包}")`);
    const 帮手 = new Set(段们.filter((x) => !x.导出 && 问了(x.文)).map((x) => x.名));
    // 帮手套帮手（作者进门 → 进门）
    for (let 轮 = 0; 轮 < 3; 轮++) for (const x of 段们) if (!x.导出 && [...帮手].some((n) => x.文.includes(`await ${n}(`) && !x.文.includes(`${n}(false)`))) 帮手.add(x.名);
    for (const x of 段们.filter((y) => y.导出)) {
      const 头 = x.文.split("await ")[0];
      const 走帮手 = [...帮手].some((n) => new RegExp(`(return|await) ${n}\\((?!false\\))`).test(x.文));
      if (!问了(头) && !走帮手) 出.push(`${q}#${x.名}`);
    }
  }
  return 出.sort();
}

it("扫描：写本包表的动作开头都问了 包停了", () => {
  const 名单 = Object.entries(不问的).flatMap(([q, 组]) => Object.values(组).flat().map((n) => `${q}#${n}`)).sort();
  expect(没问的(), "多出来的：开头补 if (包停了(包)) return …；不该问的写进名单并给理由。少了的：从名单里删掉").toEqual(名单);
});
