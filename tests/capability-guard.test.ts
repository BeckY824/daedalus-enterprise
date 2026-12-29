/**
 * 静态守门（不连库）：`企业版()` 调用数不许超过基线。新功能走 src/lib/capability.ts 的 `能力()`。
 * 数法：src 下所有 .ts/.tsx，去掉注释行（// * /*  开头）和 src/lib/enterprise/switch.ts（定义）、src/lib/capability.ts（注册表自己），
 * 数 `企业版()` 出现的次数（一行多次算多次）。
 * 基线 = 12-02 在 ent/main aa04739ad 上的实测数（总表写的 1,040 是估数，实测见下）。
 * 迁移老调用到 `能力()` 后调用数会降：降了可以把基线一并改小（基线只降不升，CI 强制：超过基线用例直接红；确属「语义不是能力开关」的新增，才在提交里逐处写理由后抬基线）。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 根 = path.resolve(__dirname, "..");
// 基线只降不升（见文件头）。12-06 集成抬到 1091，12-09 再 +1 到 1092（共 5 处）；5 处语义不是能力开关、无对应能力 key：
//  - （原 ability-config.ts 2 处，12-12 老能力权重卡下线随文件删除；基线不动是因为别的在飞分支可能还有同类 +1，降基线留总控合并后统一做）
//  - src/lib/enterprise/feishu-events.ts 1 处：飞书入站事件回调，叠加 !multiTenant()；暂无飞书入站能力 key，加 key 时迁到 能力()；
//  - src/app/(app)/customers/[id]/history-why-actions.ts 1 处（12-09 起）：「问为什么」动作开头的企业版闸，照同目录 history-actions.ts 三个读动作的写法；历史变更整体是企业版功能，无对应能力 key；
//  - src/app/api/ai/stream/route.ts 1 处：名片识别免计量的前置判断，挂在计量模式内，沿用同文件另一处同写法。
// 5.1 直写审后（总控定）：回调落表恢复 ent/main 原条件 企业版() && !multiTenant()（开关全关须与 main 一致），feishu-inbound 开关只管直写与 /feishu-inbox 入口，故基线回到 1091。
// 本列（12-09）history-why-actions.ts 再 +1，故基线 1092。
// 12-15 第 3 列合并（件3 / 件4 / 件6 / 件15 各自在飞分支新增的 企业版() 合在一起）：实测 1097，基线抬到 1097；之后迁到 能力() 再降。
// 12-16 审后改：首页 AI 卡重名候选（T-0392，candidates.ts 2 处 + feishu-project-pick.ts 1 处）只在企业版有，语义是「企业版才有的接口」、无对应能力 key，基线 1097 → 1100。
// 12-18 T-0558：roster-data.ts 本周要跟数据() 1 处（F-085「本周要跟」接口，语义是「企业版才有的接口」、无对应能力 key；与 weekEnabled 同条件，基线 1100 → 1101）。
// 12-18 T-0560 联动-A：reminders-db.ts 照数() 1 处（红数补算项目下一步，仅企业版有项目下一步；与同文件 一句数 里已有的 企业版() 同条件，语义不是能力开关、无对应能力 key），基线 1101 → 1102。
// 12-19 T-0561 联动-B：project/next-step-ai.ts 取AI项目下一步 1 处（AI 工具 / 智能总结补项目下一步，仅企业版有项目下一步；语义是「企业版才有的数据」、无对应能力 key，与日程页 / 红数同条件），基线 1102 → 1103。
// 12-22 第 2 次上线（T-0696 / 0724 / 0737 / 0756 / 0759 / 0171 合在一起）+9，语义都是「企业版才有的规则或页面」、无对应能力 key：
//  - customers/actions.ts 净 +3（客户名称只能填单位名：新建、改名、企业自填名）；customers/query.ts +2（按列筛选的企业版口径）；customers/[id]/page.tsx +1（别线公海客户的只读页）；
//  - settings/exempt-actions.ts、enterprise/market-transfer.ts 各 +1（豁免次数、录入后转负责人只在企业版有）；agent/commission-unfixed.ts +2 与 agent/tools.ts −1（提成说明从 tools.ts 搬出）。基线 1103 → 1112。
// 12-22 第 3 次上线 +2：enterprise/legacy-transfer.ts 能用()（留存划转只在企业版有，T-0219）、enterprise/pool-rules.ts（别线公海客户的转让拒绝话，T-0762），语义都是「企业版才有的规则」、无对应能力 key。基线 1112 → 1114。
// 12-22 第 5 次上线 +5：enterprise/own-project-follow.ts（只负责项目、看不到客户的人记沟通 / 改沟通 / 出卡认项目，T-0808），语义都是「企业版才有的规则」、无对应能力 key。基线 1114 → 1119。
// 12-22 T-0469 +1：settings/quiet-actions.ts 设免打扰时段（免打扰只在企业版有，写法同 exempt-actions.ts），基线 1119 → 1120。
// 12-22 T-0813 +1：enterprise/paid-assign.ts 能用()（批量转让、每人限额两个付费开关只管企业版；能力() 在非企业版一律 false，不先判版本会把桌面端、团队版的批量转让关掉）。基线 1120 → 1121。
// 1228-2 这一版 +38，语义都是「企业版才有的页面、接口或规则」；带开关的几件先判版本、再判各自的开关：
//  - 重要日子提醒 4（customers/important-days/page.tsx 1、settings/important-days-actions.ts 2、enterprise/important-days.ts 1）；外部 AI 工具每人一把钥匙 10（settings/mcp-actions.ts 3、api/mcp/route.ts 2、mcp/rpc.ts 4、mcp/token.ts 1）
//  - 设置动作 3（settings/actions.ts）、没联系上顺延 1（settings/no-reach-actions.ts）、拒绝提示 1（api/refusal-hint/route.ts）、选人卡 1（customers/pick-actions.ts）
//  - X³ 6（agent/coach-topic-tool.ts、commission-own-fixed.ts、plan-reschedule.ts 各 1，run.ts 2，enterprise/ai-card-seen.ts 1）
//  - 待办和线索 7（enterprise/assign-reply-hint.ts、feishu-page-after-sale.ts、new-lead-card-data.ts、unassigned-attach.ts 各 1，todo-project.ts 2，project/reclaim-recipients.ts 1）
//  - 导入停用渠道 2（import/stopped-channel.ts）；项目 3（project/db.ts、follow-autofill.ts、follow-push-mark.ts 各 1）
// 1228 再下一版净 +14，语义都是「企业版才有的页面、接口或规则」、无对应能力 key：
//  - 入职日期 4（channels/page.tsx、settings/SettingsBody.tsx、settings/tenure-actions.ts、enterprise/phone-mask.ts 各 1）；成员停用恢复从 settings/actions.ts 搬去 member-gate.ts、member-status-actions.ts，不增
//  - 签约负责人 5（project/sign-owner.ts 2、sign-stats-db.ts 3）；待判定提成 3（commission-offline.ts 1、finance-board/pending-judge.ts 2）
//  - 名片打码 2（enterprise/card-photo-mask.ts）；转客户原因 1（dashboard/apply.ts）；上级看自动填 1（agent/autofilled-note.ts）；agent/tools.ts 1；另 dupe-say.ts、node-write.ts 各 −1
const 基线 = 1173;
const 定义文件 = new Set(["src/lib/enterprise/switch.ts", "src/lib/capability.ts"]);

function 源文件(目录: string): string[] {
  const 出: string[] = [];
  for (const e of fs.readdirSync(path.join(根, 目录), { withFileTypes: true })) {
    const p = `${目录}/${e.name}`;
    if (e.isDirectory()) {
      if (e.name === "generated" || e.name === "node_modules") continue;
      出.push(...源文件(p));
    } else if (/\.(ts|tsx)$/.test(e.name)) 出.push(p);
  }
  return 出;
}

function 数调用(): number {
  let n = 0;
  for (const f of 源文件("src")) {
    if (定义文件.has(f)) continue;
    for (const 行 of fs.readFileSync(path.join(根, f), "utf8").split("\n")) {
      if (/^\s*(\/\/|\*|\/\*)/.test(行)) continue;
      n += 行.split("企业版()").length - 1;
    }
  }
  return n;
}

describe("企业版() 调用数守卫", () => {
  it(`不超过基线 ${基线}（新功能走 能力()）`, () => {
    const n = 数调用();
    expect(n, `企业版() 现有 ${n} 处，超过基线 ${基线}：新功能请用 src/lib/capability.ts 的 能力()`).toBeLessThanOrEqual(基线);
  });
});

describe("企业版且授权有效() 调用数守卫", () => {
  // 这个助手只为 ai-rate-limit（无能力 key、授权清单签发不出）而设，不是新功能绕开 企业版() 基线的通道。
  // 在 capability.ts 以外目前只许 1 处调用（src/lib/ai-quota-db.ts）；要新增，先在提交里写理由，再抬这个数。
  const 上限 = 1;
  it(`capability.ts 以外不超过 ${上限} 处`, () => {
    const 处: string[] = [];
    for (const f of 源文件("src")) {
      if (f === "src/lib/capability.ts") continue;
      fs.readFileSync(path.join(根, f), "utf8").split("\n").forEach((行, i) => {
        if (/^\s*(\/\/|\*|\/\*)/.test(行)) return;
        if (行.includes("企业版且授权有效(")) 处.push(`${f}:${i + 1}`);
      });
    }
    expect(处.length, `企业版且授权有效( 在 capability.ts 以外有 ${处.length} 处（${处.join("、")}），上限 ${上限}：新功能请走 能力()`).toBeLessThanOrEqual(上限);
  });
});
