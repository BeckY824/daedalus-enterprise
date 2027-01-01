import { 名字打码页 } from "@/lib/enterprise/name-mask";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getBusiness } from "@/lib/business";
import { 有规矩 } from "@/lib/house-rules";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能改后台设置, 只读角色, 是系统管理员 } from "@/lib/enterprise/permissions";
import { 平均冷却们, 平均接手人们, 读离职交接 } from "@/lib/enterprise/offboard-handover";
import { 公海分配候选 } from "@/lib/owners";
import { 接手状况of } from "@/lib/enterprise/leave-manual-assign";
import { 接手线成员, 两线可选人 } from "@/lib/enterprise/owner-same-line-pick";
import { 离职页行线 } from "@/lib/enterprise/handover-line-page";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 项目链接们 } from "@/lib/project/customer-detail-direct";
import NoAccessPage from "@/components/NoAccessPage";
import "./handover.css";
import HandoverView from "./HandoverView";
import { 交接平均预看, 交接跨线预看 } from "./cross-line-preview";

export const dynamic = "force-dynamic";

/**
 * 「项目 → 离职交接」（11-03 B7-2）：已离职成员名下还没交走的客户（开了项目模式再加项目），
 * 他的直属上级或系统管理员给每条选接手人，或一键全部交给一个人。只在企业版有；没开项目模式也有（只列客户）。
 * 只读管理员、不是谁的直属上级的普通成员没有这一页。上级在这里还能给直属下属办离职（设置页只给系统管理员，11-03 D3-1）
 */
async function HandoverPage({ searchParams }: { searchParams?: Promise<{ focus?: string | string[] }> }) {
  const 焦点 = (await searchParams)?.focus;
  const me = await requireUser();
  if (!有规矩("移交")) return <NoAccessPage 类型="未打开" />;
  const org = await 权限组织();
  if (!org || 只读角色(me, org)) return <NoAccessPage 类型="无权限" 找谁="系统管理员" />;
  const 系统管理员 = 能改后台设置(me, org);
  // 不是系统管理员、也不是谁的手填直属上级（在职离职都算）：这一页跟他没关系，直接打网址给「没有权限」说明页
  if (!系统管理员 && !(await prisma.entMember.count({ where: { managerId: me.id, userId: { not: me.id } } }))) return <NoAccessPage 类型="无权限" 找谁="系统管理员" />;
  const 离职线 = new Map<string, string | null>();
  const [人们, 候选, 项目模式, 下属, 规则] = await Promise.all([
    读离职交接(me, undefined, 离职线),
    公海分配候选(me, { 置灰: true }),
    getBusiness().then((b) => b.projectMode === true),
    // 系统管理员在设置 → 成员里办离职；别人在这里给手填直属上级是自己的在职下属办（总管理不让上级办，同 能办离职）
    系统管理员
      ? Promise.resolve([])
      : prisma.entMember
          .findMany({ where: { managerId: me.id }, select: { userId: true } })
          .then((ms) => prisma.user.findMany({ where: { active: true, id: { in: ms.map((m) => m.userId) } }, select: { id: true, name: true }, orderBy: { name: "asc" } })),
    // 客户三态开着才摆「待交接」那张表（M-公海-52，设置缓存里读）
    生效组织规则(),
  ]);
  // T-1563：平均移交名单里关了接收的人灰着写原因；话沿用接手人下拉那一份（服务端同一道拦，不另查）
  const 灰话 = new Map(候选.map((u) => [u.id, "暂停话" in u && typeof u.暂停话 === "string" ? u.暂停话 : undefined]));
  // 项目名直接链到项目页会跳去的地址（跳转优化 PR-A：不经过 /projects/<id> 的重定向那段空白）
  // 1212A-70c：每行的业务线 + 各线能接的人（服务端算好；下拉只列同线的人）
  const 行线 = await 离职页行线(人们, 离职线, org);
  const 同线 = { 行线: Object.fromEntries(行线), 线成员: { 内贸: 接手线成员(org, "内贸"), 外贸: 接手线成员(org, "外贸") } };
  const { 线 } = await 两线可选人({}); // T-1752：选人两条线都列，名字后标线
  const 平均候选 = await 平均接手人们(me, 人们.map((p) => p.id));
  const 平均冷却 = await 平均冷却们(人们.map((p) => p.id));
  // T-0384：只有系统管理员、且全公司找不到别的能接手的人，才给人工指定入口（平时不出现；服务端另重判）
  const 人工状 = 系统管理员 && 人们.length ? await 接手状况of(人们[0].id) : null;
  const 链 = await 项目链接们(me, 人们.flatMap((p) => p.项目.map((x) => x.id)));
  return (
    <HandoverView
      人们={人们.map((p) => ({ ...p, 项目: p.项目.map((x) => ({ ...x, 项目去: 链.get(x.id) })) }))}
      候选={候选.map((u) => ({ id: u.id, name: u.name, 线: 线[u.id], ...("暂停话" in u && typeof u.暂停话 === "string" ? { 暂停话: u.暂停话 } : {}) }))}
      人工={人工状 && !人工状.找得到 && 人工状.可人工选.length ? { 候选: 人工状.可人工选 } : null}
      同线={同线}
      跨线预看={交接跨线预看}
      平均预看={交接平均预看}
      平均候选={Object.fromEntries([...平均候选].map(([id, us]) => [id, us.map((u) => ({ ...u, 暂停话: 灰话.get(u.id) }))]))}
      平均冷却={Object.fromEntries(平均冷却)}
      项目模式={项目模式}
      三态开={项目模式 && 规则.三态.开}
      系统管理员={系统管理员}
      定位id={typeof 焦点 === "string" && 焦点 ? 焦点 : undefined}
      下属={下属.filter((u) => u.id !== me.id && !是系统管理员({ id: u.id, role: "" }, org))}
    />
  );
}

export default 名字打码页(HandoverPage);
