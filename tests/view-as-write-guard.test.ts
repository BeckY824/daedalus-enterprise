/** T-1059：看别人视角时页面上不摆点了没用的钮。引了服务端动作的界面文件要走公用判断（useViewAs / 看别人时收）；下面名单之外的新文件没走就红。 */
import { expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import 存量 from "./view-as-write-guard.list.json";

const 读 = (p: string) => readFileSync(p, "utf8");
const 全部 = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.name === "generated" ? [] : e.isDirectory() ? 全部(path.posix.join(d, e.name)) : /\.tsx?$/.test(e.name) ? [path.posix.join(d, e.name)] : []));
const 文件 = 全部("src");
const 动作模块 = new Set(文件.filter((p) => /^\s*(\/\*[\s\S]*?\*\/\s*|\/\/[^\n]*\n\s*)*["']use server["']/.test(读(p))));
const 找 = (从: string, spec: string) => {
  const 底 = spec.startsWith("@/") ? `src/${spec.slice(2)}` : spec.startsWith(".") ? path.posix.join(path.posix.dirname(从), spec) : null;
  return 底 && [".ts", ".tsx", "/index.ts", "/index.tsx"].map((x) => 底 + x).find((x) => existsSync(x));
};
const 引了动作 = (p: string) => [...读(p).matchAll(/^import\s+(?!type\b)[^;]*?\s+from\s+["']([^"']+)["']|import\(["']([^"']+)["']\)/gm)].some((m) => 动作模块.has(找(p, m[1] ?? m[2]) ?? ""));
/** 中文名前后没有 \b（原写法一次也匹配不上 看别人时收）；认调用处的括号，注释里的「看别人时收起…」不算 */
const 走了 = (p: string) => /\buseViewAs\b|看别人时收\(/.test(读(p));
/** 自己不用判的：从动作模块只许引这几个名字（多引一个就红），后面写为什么点不出写入 */
const 免判: Record<string, string[]> = {
  "src/app/(app)/projects/handover/page.tsx": ["交接平均预看", "交接跨线预看"], // 服务端页，只往下传两个只读预看
  "src/app/(app)/projects/useBulkRelease.tsx": ["批量放回项目公海", "批量项目退回预告"], // 钮只经 useProjectBulk 摆，那里看别人时不给
  "src/app/(app)/projects/useBulkTransfer.tsx": ["取批量接手置灰", "批量转让项目", "跨线预看"], // 同上；跨线预看只读
  "src/app/(app)/projects/handover/HandoverSplit.tsx": ["交接分线"], // 看别人时整块不摆：HandoverView 里 视图中 ? null 才轮到它
  "src/app/(app)/channels/page.tsx": ["decideChannelAssist", "exportChannelCredits", "listChannelCredits", "listChannelFunnel", "readCreditPay", "saveCreditPay"], // 服务端页，只往下传；saveCreditPay、decideChannelAssist 是写入：钮在 CreditPayBox / CreditList 里看别人时不摆，服务端另拒
  "src/app/(app)/customers/[id]/useContactAskBox.tsx": ["读联系人闸"], // 只读；写钮在 FollowContactAsk 里判
  "src/components/FollowCardContact.tsx": ["读联系人闸"], // 同上
  "src/packs/finance/ui/projects/id/finance/PaymentsCard.tsx": ["记回款", "删回款"], // 从 ProjectDetail 拆出来的卡：看别人时 只看项目（view-only）把 能改、能管回款 都收掉，记、删不摆
  "src/app/(app)/projects/[id]/TransferModal.tsx": ["跨线预看"], // 从 ProjectDetail 拆出来的框：只读预看；真转由 ProjectDetail 传进来，看别人时「项目转让」不摆
  "src/app/(app)/settings/SegExtras.tsx": ["读开关改动"], // 只读
  "src/packs/finance/ui/settings/ImportUnfixed.tsx": ["导入没固定名单"], // 只读：导入后没固定提成的名单
  "src/packs/finance/ui/settings/seg/FormulaUnfixed.tsx": ["公式没固定名单"], // 只读：存完公式还没固定的名单
  "src/app/(app)/customers/[id]/useQuickSave.tsx": ["saveFollowUp"], // 速记框在 全只读（看别人）时不摆，RecordView
  "src/packs/finance/ui/invoicing/board/TodoDrawer.tsx": ["读待办详情Action"], // 只读；确认、退回的钮在 Todo 里判
  "src/app/(app)/messages/page.tsx": ["读消息页"], // 服务端页，只读；标已读在 MessagesView 里判
  "src/components/NoticeBell.tsx": ["读通知动静"], // 只读：未读数和最新时间
  "src/app/(app)/customers/[id]/TodoProjectField.tsx": ["待办项目选项"], // 只读：待办能挂的项目和现挂的那个
  "src/components/AssignReplyHint.tsx": ["读分配回复提示"], // 只读：分配前的回复时长提示
  "src/app/(app)/customers/HandoverGoneNote.tsx": ["最近移交结局"], // 只读：点旧移交消息时说清为什么没有要确认的；只有一颗收起的钮
  "src/components/NoticeSeenListener.tsx": ["看过消息"], // 不画钮；看别人时服务端直接返回、不写库（notice-seen-actions）
  "src/app/(app)/projects/new/slots/PoolClaimMarket.tsx": ["查重领取", "查重领取框数据", "查重领取复制上一条", "出口C建线索", "出口C框数据"], // 只长在新建表单里，看别人时打不开新建
  "src/app/(app)/projects/new/slots/PoolClaimSales.tsx": ["领取", "向导查号码"], // 同上
  "src/packs/finance/ui/invoicing/board/TodoOldOrders.tsx": ["批量判项目提成待判定", "读老订单提成待定Action"], // 看别人时首页下发的行全不能办，钮和勾选都收（组件里的 只看）
  "src/app/(app)/settings/seg/AssignTable.tsx": ["改企业选项", "存分配谁能用"], // 设置写段整块禁用，SettingsView 的 ViewOnlyArea
};
const 引的动作名 = (p: string) => [...读(p).matchAll(/^import\s+(?!type\b)([^;]*?)\s+from\s+["']([^"']+)["']/gm)]
  .filter((m) => 动作模块.has(找(p, m[2]) ?? ""))
  .flatMap((m) => m[1].replace(/[{}]/g, "").split(",").map((x) => x.trim()).filter((x) => x && !x.startsWith("type ")));
const 没走 = 文件.filter((p) => p.endsWith(".tsx") && 引了动作(p) && !走了(p));

it("新的界面文件引了服务端动作，要走看别人视角的公用判断", () => {
  expect(没走.filter((p) => !(存量 as string[]).includes(p) && !免判[p])).toEqual([]);
});
it("免判的文件只引登记过的动作；不再需要免判的去掉", () => {
  for (const [p, 名] of Object.entries(免判)) {
    expect(没走, p).toContain(p);
    expect(引的动作名(p).sort(), p).toEqual([...名].sort());
  }
});
it("存量名单只减不增：已经走了公用判断或删掉的文件从名单里去掉", () => {
  expect((存量 as string[]).filter((p) => !没走.includes(p))).toEqual([]);
});
