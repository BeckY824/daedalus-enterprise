import { describe, it, expect } from "vitest";
import { readFile, readdir } from "node:fs/promises";

/**
 * 「全站只有一个表格实现」（批 3 的验收）。
 *
 * 七张列表页原本各写各的 `<Table>`：密度、空态、分页、批量操作的写法各不相同，
 * 改一处密度要改七遍，漏一遍就长得不一样。现在它们只写列、筛选、空状态、主动作，
 * 表格本身在 components/DataList.tsx 里。
 *
 * 这条用源码判而不是跑界面：界面上「两张表格长得像」看不出是不是同一份实现，
 * 而这正是要钉住的东西。
 */
const 列表页 = [
  "src/app/(app)/customers/CustomersView.tsx",
  "src/app/(app)/leads/LeadsView.tsx",
  "src/app/(app)/channels/ChannelsView.tsx",
  "src/app/(app)/contacts/ContactsView.tsx",
  // 冷项目三选一列表（1213A-cold180，E-990 三）：到点要选的冷项目，走 DataList、不自己碰 antd 的 Table
  "src/app/(app)/projects/cold/ColdListView.tsx",
  // 沟通记录列表页（FollowUpsView）11-15 随 /follow-ups 主页删了
];

/**
 * 这几处的表格不是「列表页」：运营台、复盘里的排行、渠道雷达、设置页、导入那两屏。
 *
 * 判据是「它列的是不是库里某一张表的记录」。导入抽屉里那两张列的是
 * **这份文件的列**和**读不懂的格子**——都还没进库，也没有筛选、分页、批量、空态
 * 这些 DataList 存在的理由。硬套 DataList 只会让那个组件长出一堆只有导入用得上的口子。
 */
const 不算列表页 = [
  "src/components/DataList.tsx",
  // PR4 的 FlipRows：只在注释里写了用法「<FlipRows><Table …/></FlipRows>」，自己不画表格
  "src/components/FlipRows.tsx",
  "src/app/(app)/reports/ReportsView.tsx",
  // 企业版「数据」页按项目统计（2026-10-26）：按负责人的两张统计小表，同复盘，列的是汇总数不是业务记录
  "src/app/(app)/overview/ProjectStatsView.tsx",
  // 企业版复盘页「待办」页签（P15，10-29）：计划页那份未完成事项按卡切开的一页，列固定、分页在服务端；
  // 没有批量、列设置、筛选栏（筛选是上面四张指标卡），业务记录本身的列表页还是跟进计划页。
  // 10-29 试过换 DataList，撑不住三样：rowKey 写死 id（计划和待办的 id 会撞，这里用 key）、
  // 服务端分页强开每页条数且一页也画分页条（这里每页固定、单页不画）、行没有 Tab / 回车进入（这里 role=link）
  "src/app/(app)/overview/BoardTodos.tsx",
  // 企业版复盘页「沟通」页签（10-31 会议 U-复盘-01）：同上一页，只读、分页在服务端、点行去项目页；
  // 没有批量、列设置、筛选栏（按人、按时间筛在页签上面），沟通记录原来的列表页（/follow-ups）11-15 删了，沟通在客户档案里看
  "src/app/(app)/overview/BoardTalks.tsx",
  // 复盘页「卡点」页签（U-复盘-01）：同上，只读、分页在服务端；卡点本身的看板在项目页
  "src/app/(app)/overview/BoardBlockers.tsx",
  // 设置里的成员、登录机器、操作日志：都是一页就放得下的小表，没有筛选分页批量
  "src/app/(app)/settings/MembersTab.tsx",
  // 单 3（12-07）成员表搬进「成员与部门」的 MemberTree：只有部门树筛选、没有分页和列设置
  "src/app/(app)/settings/seg/MemberTree.tsx",
  "src/app/(app)/settings/PasswordTab.tsx",
  "src/app/(app)/settings/AuditTab.tsx",
  // 操作日志页里「按客户编号查」的结果（1213A-B3）：同一页、只读、没有筛选批量列设置，和上面那张操作日志表同一个理由
  "src/app/(app)/settings/AuditCustomerFilter.tsx",
  // AI 用量「人 × 功能 × 天」汇总（T-0208）：列的是汇总数，不是业务记录
  "src/app/(app)/settings/AiUsageReport.tsx",
  "src/app/(app)/settings/RequiredBlockTab.tsx",
  // 企业版设置「合并台账」（12-02，E-336）：系统管理员只读看项目合并 / 撤回记录，同操作记录；没有批量、列设置，筛选只有日期和搜索
  "src/app/(app)/settings/MergeLedgerTab.tsx",
  // 导入记录：列的是导入批次，不是业务记录；只有一颗撤销，没有筛选分页批量
  "src/app/(app)/settings/ImportsTab.tsx",
  // 企业版回收站（2026-10-29 P9）：四张表删了的记录混在一张里，只有恢复 / 彻底删除两颗，没有筛选、批量、列设置；
  // 各表的列表页还是各自的 DataList，删了的在那边已经不露
  "src/app/(app)/settings/TrashTab.tsx",
  // 企业版导入（2026-10-24）：批次、冲突列的是导入账本，不是业务记录；试跑报告列的是这份文件的列、值、负责人对照，都还没进库。
  // 冲突那张有分页勾选，但只为「采用原系统 / 保留我们」两颗，没有筛选、列设置、空态这些 DataList 的事
  "src/app/(app)/settings/EnterpriseImportTab.tsx",
  "src/app/(app)/settings/EnterpriseImportReport.tsx",
  // 企业版挂靠审批页（P-挂靠-02，11-10）：列的是撞号台账里的挂靠申请（等我审批、我的申请），只有批准 / 拒绝两颗、一页放得下；
  // 没有筛选、分页、批量、列设置，客户和项目本身的列表页还是各自的 DataList
  "src/app/(app)/projects/attach/AttachView.tsx",
  // 同一页「重复咨询待补建」一栏（P-公海-15 后半，11-23）：列的是撞号台账里出口 C 没建的待补建记录，只有补建 / 不补建两颗、一页放得下；
  // 没有筛选、分页、批量、列设置
  "src/app/(app)/projects/attach/UnbuiltCard.tsx",
  // 同一页「重复咨询」两栏（E-850）：待办 / 待审是重复咨询台账里的处理单，只有处理几颗按钮、一页放得下（pagination 关）；
  // 没有筛选、分页、批量、列设置，客户和项目本身的列表页还是各自的 DataList
  "src/app/(app)/projects/attach/RepeatCards.tsx",
  // 合并申请页（合并客户第二批 2b-3，11-26）：照挂靠审批页，列的是合并申请单（等我同意、我发起的），只有同意 / 拒绝、撤回申请几颗、一页放得下（服务端最多 50 张）；
  // 没有筛选、分页、批量、列设置
  "src/app/(app)/customers/merge-requests/MergeRequestsView.tsx",
  // 单日放回上限审批页（cap20，12-01）：照合并申请页，列的是放回申请单（待我审批、我的申请），只有批准 / 驳回几颗、一页放得下；
  // 没有筛选、分页、批量、列设置
  "src/app/(app)/pool/approvals/ReleaseApprovalView.tsx",
  // 企业版「我分出去的」弹窗（2026-10-25）：列的是分配账本（每条线索最近一次分配），同导入记录；
  // 只读、没有筛选、批量、列设置，线索本身的列表页还是 LeadsView
  "src/app/(app)/leads/AssignLead.tsx",
  // 企业版离职交接（11-03）：列的是要交出去的那个人名下的客户和项目，只为勾选后交给谁；
  // 没有筛选、列设置、空态，业务记录本身的列表页还是客户页、项目页
  "src/app/(app)/projects/handover/HandoverView.tsx",
  // 导入抽屉：一张列文件的列，一张列读不懂的格子。都还没进库
  "src/app/(app)/customers/ImportDrawer.tsx",
  "src/app/(app)/customers/import-steps.tsx",
  // 设置 → 附件占比（二阶段 5.2）：只读统计报表，三张小表（按部门 / 按文件类型 / 按人）是汇总数字，不是业务记录列表；
  // 没有筛选、批量、列设置、行操作，业务记录本身的列表页还是各自的 DataList
  "src/app/(app)/settings/AttachUsageTab.tsx",
  // 设置 → 功能使用情况（T-0741）：只读统计报表，一个功能一行是汇总数字，不是业务记录；没有批量、列设置、行操作
  "src/app/(app)/settings/FeatureUsageTab.tsx",
  // 企业版主渠道弹窗（11-08 渠道两层）：管的是主渠道字典（名字、可设子渠道、支持自拓、停用），一页放得下；
  // 只有搜索和改名停用，没有分页、批量、列设置，渠道本身的列表页还是 ChannelsView
  "src/app/(app)/channels/MainChannels.tsx",
];

async function 全部源码(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = `${dir}/${e.name}`;
    if (e.isDirectory()) {
      if (e.name === "generated") continue;
      out.push(...(await 全部源码(p)));
    } else if (p.endsWith(".tsx")) out.push(p);
  }
  return out;
}

describe("列表页共用一个表格实现", () => {
  it("几张列表页都走 DataList，自己不碰 antd 的 Table", async () => {
    const 犯规: string[] = [];
    for (const f of 列表页) {
      const src = await readFile(f, "utf8");
      if (/<Table[\s<]/.test(src)) 犯规.push(`${f} 自己渲染了 <Table>`);
      if (!/from "@\/components\/DataList"/.test(src)) 犯规.push(`${f} 没有用 DataList`);
    }
    expect(犯规, 犯规.join("\n")).toEqual([]);
  });

  it("除了那几处不是列表页的，源码里再没有第二个 <Table>", async () => {
    const 多出来的: string[] = [];
    for (const f of await 全部源码("src")) {
      if (不算列表页.includes(f)) continue;
      const src = await readFile(f, "utf8");
      if (/<Table[\s<]/.test(src)) 多出来的.push(f);
    }
    expect(多出来的, `这些地方又长出了一个表格实现：\n${多出来的.join("\n")}`).toEqual([]);
  });

  it("每页的空状态说的是各自的第一步，不是同一句「暂无数据」", async () => {
    const 文案: string[] = [];
    for (const f of 列表页) {
      const src = await readFile(f, "utf8");
      const m = src.match(/空态=\{\{\s*\n?\s*title: ([^\n]+)/);
      expect(m, `${f} 没给空状态`).toBeTruthy();
      文案.push(m![1]);
    }
    expect(new Set(文案).size, `有两页的空状态标题是同一句：${文案.join(" / ")}`).toBe(文案.length);
  });
});
