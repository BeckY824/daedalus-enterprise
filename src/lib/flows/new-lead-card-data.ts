// 新线索卡要的三样：首页和右侧 X³ 面板取同一份（T-1380）。只用项目的企业版才有意义
import { prisma } from "@/lib/prisma";
import { 可选渠道条件, 主渠道入口们 } from "@/lib/enterprise/channel-main";
import { 渠道触点们 } from "@/lib/biz-core/touchpoint";
import { 名字打过码 } from "@/lib/biz-core/name-mask";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 有规矩 } from "@/lib/house-rules";
import { 负责人候选 } from "@/lib/biz-core/owner-candidates";
import { 新建分配方式数据 } from "@/lib/flows/after-create-assign";
import { 权限组织 } from "@/lib/biz-core/org";
import { 只看的人, 只看某人话, 被新建限角色拦, 角色不能新建话 } from "@/lib/biz-core/permissions";
import { 暂停置灰话们除 } from "@/lib/enterprise/leave-manual-assign";
import { 成员选项, 带暂停 } from "@/lib/utils";
import type { requireUser } from "@/lib/auth";
import type { 新线索企业格 } from "@/components/new-lead-context";

export async function 取新线索卡数据(user: Awaited<ReturnType<typeof requireUser>>): Promise<{ 渠道名们: string[]; 要下一步: boolean; 新线索企业?: 新线索企业格 }> {
  const 企 = 有规矩("线索分配");
  const [渠道, 规则, 候选, 分配] = await Promise.all([
    // 企业版里只有主渠道（没有子渠道）的也列：名字就是主渠道名，确认时落成子渠道名留空的那条渠道（apply.ts）
    Promise.all([prisma.channel.findMany({ where: 可选渠道条件, select: { id: true, name: true } }), 企 ? 主渠道入口们() : []])
      .then(([a, b]) => 名字打过码([...a, ...b.map((m) => ({ id: m.id, name: m.name }))].sort((x, y) => (x.name < y.name ? -1 : x.name > y.name ? 1 : 0)))), // 历史渠道（P-渠道-06）、主渠道停用了的子渠道（P-渠道-13）新数据不能选，AI 卡也不列
    生效组织规则(),
    企 ? 负责人候选() : null,
    企 ? 新建分配方式数据(user) : null,
  ]);
  const 新建组织 = await 权限组织();
  const 不能新建话 = 只看的人(新建组织, user.id) ? 只看某人话 : 被新建限角色拦(user, 新建组织) ? 角色不能新建话 : null;
  // 卡上负责人下拉把暂停接收的人置灰写原因（T-0384；自己不灰）
  const 暂停话们 = 企 ? await 暂停置灰话们除(user.id) : {};
  const 新线索企业 = 候选 && 分配
    ? {
        成员: 候选.some((u) => u.id === user.id) ? 成员选项(带暂停(候选, 暂停话们)) : [...成员选项(带暂停(候选, 暂停话们)), { value: user.id, label: user.name }],
        分配方式们: 分配.分配方式们,
        默认分配方式: 分配.默认分配方式,
        是销售: 分配.是销售,
        按区域: 分配.按区域,
        本人线: 分配.本人线,
        // 指定给自己 = 记在自己名下（服务端不查参与状态），也列
        可指定: [...分配.可指定, user.id],
        暂停可指定: 分配.暂停可指定,
        指定候选表: 分配.指定候选表,
        暂停候选表: 分配.暂停候选表,
        我id: user.id,
        // 市场判定（E-951）：开关开着的市场成员才有，卡上分配方式多摆「终止」（不再摆合不合格，Even 12-18）
        ...(分配.市场判定 ? { 市场判定: true } : {}),
        // 新建客户限角色开着、角色不够：新线索卡不让确认（1212A-71）
        ...(不能新建话 ? { 不能新建: 不能新建话 } : {}),
      }
    : undefined;
  return {
    渠道名们: [...渠道.map((c) => c.name), /* 渠道触点（P-渠道-08）也能选：主渠道留空、记触点（apply.ts） */ ...渠道触点们.filter((x) => !渠道.some((c) => c.name === x))],
    要下一步: 规则.超时回收.开,
    新线索企业,
  };
}
