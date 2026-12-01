import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getBusiness } from "@/lib/business";
import { dayjs } from "@/lib/utils";
import { 超上限标记 } from "@/lib/enterprise/market-transfer";
import { 企业版 } from "@/lib/enterprise/switch";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能管公海, 能恢复, 能领公海, 能看公海小标 } from "@/lib/enterprise/permissions";
import { 读公海页 } from "@/lib/enterprise/unified-pool-db";
import { 渠道筛选选项 } from "@/lib/enterprise/channel-options";
import { 公海分配候选 } from "@/lib/owners";
import { 持有数, 各人持有数 } from "@/lib/project/db";
import { 可选项 } from "@/lib/enterprise/dict";
import { 持有上限of } from "@/lib/project/org-rules";
import { 生效组织规则 } from "@/lib/project/org-rules-store";
import { 公海别线的 } from "@/lib/enterprise/pool-line-guard";
import { 公海判不出的, 公海看领范围, 公海线待处理报错 } from "@/lib/enterprise/pool-line";
import PoolView from "./PoolView";
import { 项目链接们 } from "@/lib/project/customer-detail-direct";
import { 转走项目预览of } from "../customers/actions";
import { 读公海页筛, 按名单 as 按名单of, type 公海页地址 } from "./filters";

export const dynamic = "force-dynamic";

/**
 * 企业版统一公海（2026-10-29，P7）：客户公海 + 项目公海一页看，按「公海属性」分开（11-11 起四池：线索池 / 商机池 / 订单池 / 客户池）。
 * 只在企业版、项目模式开着时有，别的版本 404（侧栏也没有入口）。规矩见 lib/enterprise/unified-pool.ts
 */
export default async function PoolPage({
  searchParams,
}: {
  /** 地址栏各项见 filters.ts 公海页地址（attr 公海属性、quick 快捷按钮、sort 排序……） */
  searchParams: Promise<公海页地址>;
}) {
  const me = await requireUser();
  if (!企业版() || (await getBusiness()).projectMode !== true) notFound();
  const sp = await searchParams;
  const 正整数 = (raw: string | undefined, fallback: number) => {
    const n = Number.parseInt(raw ?? "", 10);
    return Number.isFinite(n) && n > 0 ? n : fallback;
  };
  const pageSize = Math.min(100, Math.max(10, 正整数(sp.pageSize, 20)));
  const 筛 = 读公海页筛(sp);
  const 按名单 = 按名单of(筛);
  const 权限org = await 权限组织();
  const 能分配 = 能管公海(me, 权限org);
  // 「导入后未沟通即放回」小标和筛选只给销售管理、总管理、系统管理员（E-604 三）；销售看不到，带 poolTag 也不生效（读公海页再判一遍）
  const 能看小标 = 能看公海小标(me, 权限org);
  // 组织规则在设置缓存里读：客户三态关着时「号码不全」的标签、筛选都不出（P-界面-19 ⑦），地址栏带了也当没筛
  const 规则P = 生效组织规则();
  const [d, users, 规则, 有, 渠道筛选项, 无效原因选项] = await Promise.all([
    规则P.then((r) => 读公海页(me, { 属性: 筛.attr, 快捷: 筛.quick, 排序: 筛.sort, keyword: 筛.keyword, 来源: 筛.channelId, 号码不全: r.三态.开 ? 筛.phoneIncomplete : "", 导入未沟通: 筛.poolTag }, 正整数(sp.page, 1), pageSize, 按名单 ? { channelId: 筛.projChannel, phase: 筛.phase, createdFrom: 筛.createdFrom, createdTo: 筛.createdTo, onlyNew: 筛.onlyNew, open: 筛.open, batch: 筛.batch } : undefined, { 数号码不全: r.三态.开, 看小标: 能看小标 })),
    // 分配给谁：老板、主管才用得上；只列能当负责人的，不限业务线（P-转-08）
    能分配 ? 公海分配候选(me) : Promise.resolve([]),
    规则P,
    持有数(prisma, me.id),
    渠道筛选选项(),
    // 标无效时选的原因（P-界面-42）：字典「无效原因」启用的那几项；不能标的不查
    能分配 ? 可选项("invalid") : Promise.resolve([] as string[]),
  ]);
  // 客户池并成一行的（11-11）：按里面每个项目认
  const 平 = d.行.flatMap((r) => r.子 ?? [r]);
  // 公海不按线分，谁都看得到别线的行：别线 / 判不出的行对销售、销管、条线总管理只读（不摆领取、分配、标无效、恢复，E-494 2b；服务端各入口另拦，P-公海-07）。
  // 系统管理员没有别线（都能动），只有「判不出」的行要醒目摆设线入口
  const 全行们 = { 客户: 平.filter((r) => r.种 === "客户").map((r) => r.customerId), 项目: 平.flatMap((r) => (r.种 === "项目" && r.projectId ? [r.projectId] : [])) };
  const 别 = await 公海别线的(prisma, me, 权限org, 全行们);
  const 范 = 公海看领范围(me, 权限org);
  const 能设线 = !范.放行 && !范.无权 && 范.管;
  const 未 = 能设线
    ? await 公海判不出的(prisma, 全行们)
    : { 客户: new Set(别.客户.filter((x) => x.未定).map((x) => x.id)), 项目: new Set(别.项目.filter((x) => x.未定).map((x) => x.id)) };
  // 按行 id 给（渠道名单里客户行按项目拆成几行，id 是 c:客户:项目；客户池并出来的那行 k:客户，里面全是别线的才算）
  const 别客户 = new Set(别.客户.map((x) => x.id));
  const 别项目 = new Set(别.项目.map((x) => x.id));
  const 行按 = (客: Set<string>, 项: Set<string>) => (r: (typeof 平)[number]) => (r.种 === "客户" ? 客.has(r.customerId) : !!r.projectId && 项.has(r.projectId));
  const 行ids = (是: (r: (typeof 平)[number]) => boolean) => [...平.filter(是), ...d.行.filter((r) => r.子?.every(是))].map((r) => r.id);
  const 别线ids = 行ids(行按(别客户, 别项目));
  const 未定ids = 行ids(行按(未.客户, 未.项目));
  const 能报错 = !范.放行 && !范.无权 && !范.管;
  // 系统管理员：还没处理的「线判错了」报错（行 id → 谁：理由），行菜单上提示
  const 报错表 = 能设线 ? await 公海线待处理报错(prisma, 全行们) : new Map<string, { by: string; reason: string }>();
  const 报错们 = Object.fromEntries(平.flatMap((r) => { const 报 = 报错表.get(r.种 === "客户" ? r.customerId : (r.projectId ?? "")); return 报 ? [[r.id, `${报.by}：${报.reason}`] as const] : []; }));
  // 持有上限开着（且我不是不限）才在页头写「我手上 N / 上限 M」，领取按钮到上限时灰着写原因（交互规则 A、C）
  const 上限 = 持有上限of(规则, me.id);
  // 分配选人框（P-界面-43）：每位候选按部门分组、写当前持有 / 上限，满了置灰。持有同 持有数 的口径；上限没开 / 不限的不写（只读查询）
  const 候选持有 = 能分配 && users.length && 规则.公海.持有上限开 ? await 各人持有数(prisma, users.map((u) => u.id)) : {};
  // 超上限标记（M-公海-18，客户 11-29）：市场转客户随客户走的项目让他超了上限，转让照常成、记一条标记；现在还超着的人，选人框写「超 n」，悬停看最近一次因哪次转入
  const 超的人 = users.filter((u) => { const 限 = 持有上限of(规则, u.id); return 限 !== null && (候选持有[u.id] ?? 0) > 限; }).map((u) => u.id);
  const 标记行 = 超的人.length ? await prisma.auditLog.findMany({ where: { entity: 超上限标记, entityId: { in: 超的人 } }, orderBy: { at: "desc" }, distinct: ["entityId"], select: { entityId: true, summary: true, at: true } }) : [];
  const 最近标记 = new Map<string, string>();
  for (const r of 标记行) if (r.entityId && !最近标记.has(r.entityId)) 最近标记.set(r.entityId, `${dayjs(r.at).format("MM-DD HH:mm")} ${r.summary}`);
  const 候选信息 = Object.fromEntries(users.map((u) => {
    const 部门 = 权限org?.成员.get(u.id)?.deptId;
    const 限 = 持有上限of(规则, u.id);
    const 部 = 部门 ? 权限org?.部门.get(部门) : undefined;
    return [u.id, { 组: 部?.name || "", 组序: 部?.sort ?? 0, 持有: 限 === null ? null : (候选持有[u.id] ?? 0), 上限: 限, 超: 限 !== null && (候选持有[u.id] ?? 0) > 限 ? { 个: (候选持有[u.id] ?? 0) - 限, 提示: 最近标记.get(u.id) ?? `持有 ${候选持有[u.id] ?? 0} 个，上限 ${限} 个` } : undefined }];
  }));
  // 项目行直接链到项目页会跳去的地址（跳转优化 PR-A：不经过 /projects/<id> 的重定向那段空白；公海里的项目照样过原负责人回避）
  const 链 = await 项目链接们(me, 平.flatMap((r) => (r.种 === "项目" && r.projectId ? [r.projectId] : [])));
  const 带去 = <T extends { 种: string; projectId: string | null }>(r: T): T => (r.种 === "项目" && r.projectId && 链.has(r.projectId) ? { ...r, 项目去: 链.get(r.projectId) } : r);
  return (
    <PoolView
      {...d}
      行={d.行.map((r) => (r.子 ? { ...r, 子: r.子.map(带去) } : 带去(r)))}
      pageSize={pageSize}
      filters={能看小标 ? 筛 : { ...筛, poolTag: "" }}
      能看小标={能看小标}
      三态开={规则.三态.开}
      渠道筛选项={渠道筛选项}
      能标无效={能分配}
      能恢复={能恢复(me, 权限org)}
      能分配={能分配}
      别线ids={别线ids}
      未定ids={未定ids}
      能设线={能设线}
      能报错={能报错}
      报错们={报错们}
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
