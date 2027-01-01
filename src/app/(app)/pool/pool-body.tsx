import type { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { fmtMonthDayTime } from "@/lib/utils";
import { 超上限标记 } from "@/lib/enterprise/market-transfer";
import { 权限组织 } from "@/lib/biz-core/org";
import { 能管公海, 能恢复, 能领公海, 能看公海小标 } from "@/lib/biz-core/permissions";
import { 退回记录范围 } from "@/lib/enterprise/release-cap";
import { 读公海页先出行 } from "@/lib/enterprise/unified-pool-db";
import { 读公海评级 } from "@/lib/enterprise/pool-rating-read";
import { 公海评级开着 } from "@/lib/biz-core/pool-rating-db";
import { 计公海时, 公海段, 记公海标 } from "@/lib/pool-timing";
import { 渠道筛选选项 } from "@/lib/enterprise/channel-options";
import { 公海分配候选 } from "@/lib/enterprise/owners";
import { 取同线可选人 } from "../customers/pick-actions";
import { 撤不了的接手人 } from "@/lib/enterprise/pool-undo";
import { 持有数, 各人持有数 } from "@/lib/biz-core/holding-cap";
import { 可选项 } from "@/lib/biz-core/dict";
import { 持有上限of } from "@/lib/project-core/org-rules";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 公海别线的 } from "@/lib/biz-core/pool-line-guard";
import PoolView from "./PoolView";
import { 读冷却天数 } from "@/lib/biz-core/return-cooldown-setting";
import { 项目链接们 } from "@/lib/biz-core/project-links";
import { 转走项目预览of } from "@/actions/customer-actions";
import { 读公海页筛, 公海计数键, 公海页读参, 按名单, type 公海页地址 } from "@/lib/enterprise/pool-page-filters";

/**
 * 企业版统一公海（2026-10-29，P7）：客户公海 + 项目公海一页看，按「公海属性」分开（11-11 起四池：线索池 / 商机池 / 订单池 / 客户池）。
 * 只在企业版、项目模式开着时有，别的版本 404（侧栏也没有入口）。规矩见 lib/enterprise/unified-pool.ts
 */
/** 公海页取数 + 拼页（从 page.tsx 拆出，脚本量速度和页面共用同一份；page.tsx 只管登录与版本判断）。计公海时：开关开着才记分段毫秒，见 pool-timing.ts */
export function 公海页主体(me: Awaited<ReturnType<typeof requireUser>>, sp: 公海页地址) {
  return 计公海时(() => 取数拼页(me, sp));
}

async function 取数拼页(me: Awaited<ReturnType<typeof requireUser>>, sp: 公海页地址) {
  const 正整数 = (raw: string | undefined, fallback: number) => {
    const n = Number.parseInt(raw ?? "", 10);
    return Number.isFinite(n) && n > 0 ? n : fallback;
  };
  const pageSize = Math.min(100, Math.max(10, 正整数(sp.pageSize, 20)));
  const 原筛 = 读公海页筛(sp);
  // 认领评级的筛选和排序：开关开着、且不是按项目一条一行的名单才有；否则地址栏带了也当没带（不让重置键亮）
  const 评级可筛 = !按名单(原筛) && (await 公海评级开着());
  const 筛 = 评级可筛 ? 原筛 : { ...原筛, grade: "", sort: 原筛.sort.startsWith("rating") ? "" : 原筛.sort };
  const 权限org = await 公海段("权限组织", 权限组织);
  const 能分配 = 能管公海(me, 权限org);
  记公海标("能分配", 能分配);
  // 「导入后未沟通即放回」小标和筛选只给销售管理、总管理、系统管理员（E-604 三）；销售看不到，带 poolTag 也不生效（读公海页再判一遍）
  const 能看小标 = 能看公海小标(me, 权限org);
  // 组织规则在设置缓存里读：客户三态关着时「号码不全」的标签、筛选都不出（P-界面-19 ⑦），地址栏带了也当没筛
  const 规则P = 生效组织规则();
  const dP = 规则P.then((r) => { const { 筛选, 名单 } = 公海页读参(筛, r.三态.开); return 读公海页先出行(me, 筛选, 正整数(sp.page, 1), pageSize, 名单, { 数号码不全: r.三态.开, 看小标: 能看小标 }); });
  // 分配选人框（P-界面-43）和读公海页并行跑（1214A-06：原来排在行之后、四步依次等）：它们只要「分配给谁」和组织规则，不依赖这一页的行
  const 候选P = 公海段("分配候选", () => Promise.all([
    // 分配给谁：老板、主管才用得上；只列能当负责人的，不限业务线（P-转-08）
    能分配 ? 公海分配候选(me, { 置灰: true }) : Promise.resolve([]),
    规则P,
  ]).then(async ([users, 规则]) => {
    // 每位候选按部门分组、写当前持有 / 上限，满了置灰。持有同 持有数 的口径；上限没开 / 不限的不写（只读查询）
    const 候选持有 = 能分配 && users.length && 规则.公海.持有上限开 ? await 各人持有数(prisma, users.map((u) => u.id)) : {};
    // 超上限标记（M-公海-18，客户 11-29）：市场转客户随客户走的项目让他超了上限，转让照常成、记一条标记；现在还超着的人，选人框写「超 n」，悬停看最近一次因哪次转入
    const 超的人 = users.filter((u) => { const 限 = 持有上限of(规则, u.id); return 限 !== null && (候选持有[u.id] ?? 0) > 限; }).map((u) => u.id);
    // 标记记在转入那个人名下，销售管理读不到别人的日志：放开查（只查能分配的候选人；那句不含客户名，见 market-transfer.ts）
    const 标记行 = 超的人.length ? await 看全部(() => prisma.auditLog.findMany({ where: { entity: 超上限标记, entityId: { in: 超的人 } }, orderBy: { at: "desc" }, distinct: ["entityId"], select: { entityId: true, summary: true, at: true } })) : [];
    const 最近标记 = new Map<string, string>();
    for (const r of 标记行) if (r.entityId && !最近标记.has(r.entityId)) 最近标记.set(r.entityId, `${fmtMonthDayTime(r.at)} ${r.summary}`);
    const 范围外 = await 撤不了的接手人(users.map((u) => u.id));
    const 候选信息 = Object.fromEntries(users.map((u) => {
      const 部门 = 权限org?.成员.get(u.id)?.deptId;
      const 限 = 持有上限of(规则, u.id);
      const 部 = 部门 ? 权限org?.部门.get(部门) : undefined;
      return [u.id, { 组: 部?.name || "", 组序: 部?.sort ?? 0, 持有: 限 === null ? null : (候选持有[u.id] ?? 0), 上限: 限, 超: 限 !== null && (候选持有[u.id] ?? 0) > 限 ? { 个: (候选持有[u.id] ?? 0) - 限, 提示: 最近标记.get(u.id) ?? `持有 ${候选持有[u.id] ?? 0} 个，上限 ${限} 个` } : undefined, ...(范围外.has(u.id) ? { 撤不了: true } : {}) }];
    }));
    return { users, 候选信息 };
  }));
  const [d, { users, 候选信息 }, 规则, 有, 渠道筛选项, 无效原因选项] = await Promise.all([
    dP,
    候选P,
    规则P,
    公海段("持有数", () => 持有数(prisma, me.id)),
    公海段("渠道选项", 渠道筛选选项),
    // 标无效时选的原因（P-界面-42）：字典「无效原因」启用的那几项；不能标的不查
    能分配 ? 公海段("无效原因", () => 可选项("invalid")) : Promise.resolve([] as string[]),
  ]);
  // 客户池并成一行的（11-11）：按里面每个项目认
  const 平 = d.行.flatMap((r) => r.子 ?? [r]);
  // 只给名字的别线行（公海按业务线，1212A-64）：服务端已清空别的格，页面不摆领取 / 分配 / 勾选；不再为它们算别线（它们本来就是）
  const 只名行 = 平.filter((r) => r.别线);
  const 平算 = 平.filter((r) => !r.别线);
  // 公海不按线分，谁都看得到别线的行：销管、条线总管理对别线的行不摆分配、标无效、恢复（P-公海-07，服务端各入口另拦）
  // 别线的判定和项目链接互不依赖，一起等（1214A-06）
  const [别, 链] = await Promise.all([
    公海段("别线", () => 能分配 || 能恢复(me, 权限org)
      ? 公海别线的(prisma, me, 权限org, { 客户: 平算.filter((r) => r.种 === "客户").map((r) => r.customerId), 项目: 平算.flatMap((r) => (r.种 === "项目" && r.projectId ? [r.projectId] : [])) })
      : Promise.resolve({ 客户: [], 项目: [] })),
    // 项目行直接链到项目页会跳去的地址（跳转优化 PR-A：不经过 /projects/<id> 的重定向那段空白；公海里的项目照样过原负责人回避）
    公海段("项目链接", () => 项目链接们(me, 平.flatMap((r) => (r.种 === "项目" && r.projectId ? [r.projectId] : [])))),
  ]);
  // 认领评级（T-1176）：开关关着不查；别线行不问
  const 评级 = await 公海段("认领评级", () => 读公海评级(me, 平算.flatMap((r) => (r.种 === "客户" ? [r.customerId] : []))));
  // 按行 id 给（渠道名单里客户行按项目拆成几行，id 是 c:客户:项目；客户池并出来的那行 k:客户，里面全是别线的才算）
  const 别客户 = new Set(别.客户.map((x) => x.id));
  const 别项目 = new Set(别.项目.map((x) => x.id));
  const 是别线 = (r: (typeof 平)[number]) => (r.种 === "客户" ? 别客户.has(r.customerId) : !!r.projectId && 别项目.has(r.projectId));
  const 别线ids = [...只名行, ...平算.filter(是别线), ...d.行.filter((r) => r.子?.every(是别线))].map((r) => r.id);
  // 持有上限开着（且我不是不限）才在页头写「我手上 N / 上限 M」，领取按钮到上限时灰着写原因（交互规则 A、C）
  const 上限 = 持有上限of(规则, me.id);
  // 后到的数的两把键（算法和说明见 filters.ts 公海计数键）
  const 计数键 = 公海计数键(筛);
  const 带去 = <T extends { 种: string; projectId: string | null; customerId: string }>(r: T): T => {
    const g = r.种 === "客户" ? 评级.get(r.customerId) : undefined;
    if (g) return { ...r, 认领评级: { 级: g.级, 分: g.分, 理由: g.理由, 依据: g.依据, 先核对: g.先核对 } };
    return r.种 === "项目" && r.projectId && 链.has(r.projectId) ? { ...r, 项目去: 链.get(r.projectId) } : r;
  };
  return (
    <PoolView
      取同线可选人={能分配 ? 取同线可选人 : undefined}
      {...("先出" in d ? { 当前页: d.当前页, 库里有: true, 截断: false, 计数: d.计数, 计数键, 有历史隐藏: d.有历史隐藏, 有分线: d.有分线 } : d)}
      行={d.行.map((r) => (r.子 ? { ...r, 子: r.子.map(带去) } : 带去(r)))}
      pageSize={pageSize}
      filters={能看小标 ? 筛 : { ...筛, poolTag: "" }}
      能看小标={能看小标}
      能看退回记录={退回记录范围(me, 权限org) !== null}
      冷却天数={await 读冷却天数()}
      三态开={规则.三态.开}
      评级可筛={评级可筛}
      渠道筛选项={渠道筛选项}
      能标无效={能分配}
      能恢复={能恢复(me, 权限org)}
      能分配={能分配}
      别线ids={别线ids}
      本线数={"本线数" in d ? d.本线数 : undefined}
      别线数={"别线数" in d ? d.别线数 : undefined}
      users={users}
      候选信息={候选信息}
      无效原因选项={无效原因选项}
      // 行内领客户时列「会一起转走的项目」，和客户详情页领取前同一份数（服务端动作当参数递，界面测试不用桩）
      转走预览={转走项目预览of}
      持有={上限 === null ? null : { 有, 上限 }}
      // 只读管理员（B2-1）、没设业务角色的（11-03 D3-7 ④）、角色不领公海的（市管、渠运、项目组员、只看某人的）：领取都不摆，
      // 和服务端 领取 同一把尺（能领公海，审查 29A）；能分配的（总管理、销管）都能领，批量分配不受影响
      只读={!能领公海(me, 权限org)}
    />
  );
}
