"use client";

import { useSettingsNote } from "./InlineNote";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { 加组员角色, 改组员角色, 加项目异常类别, 改项目异常类别 } from "@/app/(app)/projects/actions";
import { type 组织规则 } from "@/lib/project/org-rules";
import type { 导出必填拦截Action } from "./required-block-actions";
import type { 试算必填Action } from "./revert-trial-actions";
import { RevertLastCard, type 回退动作 } from "./RevertTrial";
import type { 时限范围 } from "@/lib/enterprise/edit-perm-table";
import { type 卡点默认, type 卡点角色开关 } from "@/lib/project/blocker-rules";
import type { 原因行 } from "@/lib/project/blocker";
import { type 三套提成比例, type 提成范围, type 按人提成比例 } from "@/lib/project/commission";
import { 动作出错话 } from "@/lib/stale-deploy";
import type { 字典项, 存结果, 结果, 卡忙 } from "./seg/project-shared";
import DictCard from "./seg/DictCard";
import HoldCapCard from "./seg/HoldCap";
import TimeoutCard from "./seg/Timeout";
import { useSharedBusy } from "./seg/project-shared";
import PoolRouteCard from "./seg/PoolRoute";
import AdvanceCard from "./seg/Advance";
import StageRuleCard from "./seg/StageRule";
import BlockerDefaultsCard from "./seg/BlockerDefaults";
import BlockerRolesCard from "./seg/BlockerRoles";
import BlockerReasonsCard from "./seg/BlockerReasons";
import RatesCard from "./seg/Rates";
import type { 公式设置 } from "@/lib/project/commission-formula-words";
import { 底价名 } from "@/lib/project/settle-names";
import PerUserRatesCard from "./seg/PerUserRates";


export type 项目设置 = {
  角色们: 字典项[];
  /** 进异常状态时选的类别；用的人 = 现在停在这个类别上的项目数 */
  类别们: 字典项[];
  /** 企业版组织规则，每条默认关；不是企业版 = null，卡片不出（服务端读的 企业版()） */
  组织规则: 组织规则 | null;
  /** 每人手上线索 / 商机阶段的项目数（userId → 个数），算持有上限的口径 */
  持有: Record<string, number>;
  /**
   * 每张卡这个人能不能改：null = 能改，否则是「只有……能改」那句（服务端按「后台设置谁能改」算好，
   * 不是企业版只有老板能改；共享试用区谁都不能改）
   */
  挡: Record<"字典" | "持有上限" | "节点时限" | "必填字段" | "阶段规则", string | null>;
  /** 节点时限能改时，能改哪几个节点："全部" = 都能改、能开关；没给 = 全部（老板 / 不是企业版） */
  时限节点?: 时限范围;
  /** 企业版卡点的默认值（默认类型和影响）；不是企业版 = null，卡片不出 */
  卡点默认?: 卡点默认 | null;
  /** 企业版阻碍原因字典（11-01 B9 / B10）：带用了几次、待审核；不是企业版 = null */
  卡点原因?: 原因行[] | null;
  /** 企业版卡点按业务角色的两个开关（B6 / B7）；不是企业版 = null */
  卡点开关?: 卡点角色开关 | null;
  /** 卡点的默认值、字典、开关只有总管理（业务角色 director）能改；管理员（admin）只读 */
  能改卡点?: boolean;
  /** 企业版提成比例 A（底价）/ B（溢价），百分数，内贸 / 外贸 / 不限三套；不是企业版 = null，卡片不出（服务端读的 企业版()） */
  提成比例: 三套提成比例 | null;
  /** 「财务管理」开着：提成比例说明里底价叫结算底价；关着 / 不传仍叫项目底价 */
  财务管理开?: boolean;
  /** 老板、总管理员能改提成比例 */
  能改提成比例: boolean;
  /** 能配每人的比例（总管理 + 两位财务；T-0697）：按人那张卡用这个，业务线三套仍用上一项 */
  能配每人提成比例?: boolean;
  /**
   * 导出必填拦截记录的动作（server action，SettingsBody 传进来）：只给能导入导出的人（企业版只给系统管理员），没给 = 不摆导出。
   * 走 props 不在这里 import：这个组件不直接引服务端文件，设置页各 UI 用例打包时不用再一个个替换
   */
  导出拦截?: typeof 导出必填拦截Action;
  /** 改必填清单前试算（只读，C-05）：谁能改必填清单谁有；没给 = 不摆 */
  试算必填?: typeof 试算必填Action;
  /** 组织规则改回上一版（C-02）：只系统管理员有；没给 = 不摆 */
  回退?: 回退动作;
  /**
   * 按人单设的提成比例（10-28）：人们 = 组织里的销售管理、销售（和已经单设过的人），范围 = 他的业务线用哪一套；
   * 比例 = 已单设的（离职的不在里面）。不是企业版 = null / 没给，卡片不出
   */
  按人提成?: { 人们: { id: string; name: string; 范围: 提成范围 }[]; 比例: 按人提成比例; /** 每人选结算口径 / 隐藏结算底价两个开关此刻的值（T-0497）：每人选没开 = 卡片和从前一样 */ 开关?: { 每人选: boolean; 隐底价: boolean }; 项目数?: Record<string, { 没固定: number; 已固定: number }>; 公式?: 公式设置 } | null;
};


/**
 * 设置里的「项目模式」一栏（开关开着才有）：项目组员的角色字典、异常类别字典，企业版再加组织规则（企业选项字典 E-1026 起在「业务配置」栏）；谁能改看 value.挡，别人只看。
 * 成员的上级归部门编制管，不在这里
 */
export default function ProjectSettingsTab({ value, 成员, 段 }: { value: 项目设置; 成员: { id: string; name: string }[]; /** 只摆这一段的卡；不给 = 全摆 */ 段?: "dicts" | "project" | "recycle" | "blockers" | "commission" }) {
  const 在 = (s: NonNullable<typeof 段>) => !段 || 段 === s;
  const router = useRouter();
  // 就地提示（PR9：不弹顶部 message）：贴这一页签底部
  const [就地, 提示条] = useSettingsNote();
  /*
    忙按卡分（原型 st.dict / st.switch「不锁整页签」）：一张卡在存，只灰这张卡；字典卡再细到每一行（DictCard 里）。
    例外：持有上限、超时回收、节点推进、阶段四张卡存的是同一份组织规则（改组织规则 读一份、合上改动、整份写回），
    两张同时存后到的会盖掉先到的，所以共用一个键「组织规则」；提成比例、按人提成同理共用「提成」。
    记的是这一键还有几个在跑（字典卡几行同时停用 / 启用，不会一个先回来就把别的放开）
  */
  const [忙们, 记忙] = useSharedBusy();

  const 跑 = async (键: string, f: () => 结果, 成了?: string) => {
    记忙(键, 1);
    try {
      const r = await f();
      if (!r.ok) 就地.error(r.error ?? "没改成，请稍后再试");
      else {
        if (成了) 就地.success(成了);
        router.refresh();
      }
      return r.ok;
    } catch (出错) {
      就地.error(动作出错话(出错, "没改成，请稍后再试"));
      return false;
    } finally {
      记忙(键, -1);
    }
  };
  /**
   * 保存键用（原型 g.save）：成没成显示在 SaveButton 按钮里，不再写就地小条；原因回给按钮，浮在按钮上面
   */
  const 存 = async <T extends 存结果>(键: string, f: () => 结果<T>, 成了?: string | ((r: T) => string | undefined)): Promise<T | { ok: false; error: string }> => {
    记忙(键, 1);
    try {
      const r = await f();
      if (r.ok) {
        const 话 = typeof 成了 === "function" ? 成了(r) : 成了;
        if (话) 就地.success(话);
        router.refresh();
      }
      return r;
    } catch (出错) {
      return { ok: false, error: 动作出错话(出错, "没改成，请稍后再试") };
    } finally {
      记忙(键, -1);
    }
  };
  const 卡 = (键: string): 卡忙 => ({ 忙: (忙们[键] ?? 0) > 0, 跑: (f, 成了) => 跑(键, f, 成了), 存: (f, 成了) => 存(键, f, 成了) });

  // 卡点三张卡只认业务角色是不是总管理员；共享试用区照旧谁都不能改
  const 卡点挡 = value.挡.字典 === "共享试用区不能改" ? value.挡.字典 : value.能改卡点 ? null : "只有总管理能改";

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {在("dicts") && <>
      <DictCard
        data-set-id="project.roles" title="项目组员角色" 叫法="角色" 用的说法="位组员在用" 新的提示="新角色，比如：技术负责人"
        说明="拉人进项目组时给他选一个角色。停用的角色不能再选，已经用着它的组员不受影响。"
        停用说明="停用后不能再选；已经用着它的组员不变"
        项们={value.角色们} 挡={value.挡.字典} 跑={卡("角色").跑} 加={加组员角色} 改={改组员角色}
      />
      <DictCard
        data-set-id="project.exc_types" title="异常类别" 叫法="类别" 用的说法="个项目停在这个类别" 新的提示="新类别，比如：客户失联"
        说明="项目标成异常状态时选一个类别，备注可以不写。停用的类别不能再选，已经停在这个类别上的项目照样显示。"
        停用说明="停用后不能再选；已经用着它的项目不变"
        项们={value.类别们} 挡={value.挡.字典} 跑={卡("类别").跑} 加={加项目异常类别} 改={改项目异常类别}
      />
      </>}
      {在("recycle") && value.组织规则 && <HoldCapCard 规则={value.组织规则.公海} 持有={value.持有} 成员={成员} 挡={value.挡.持有上限} {...卡("组织规则")} />}
      {在("recycle") && value.组织规则 && <PoolRouteCard />}
      {在("recycle") && value.组织规则 && <TimeoutCard 规则={value.组织规则.超时回收} 挡={value.挡.节点时限} 范围={value.时限节点 ?? "全部"} {...卡("组织规则")} />}
      {在("project") && value.组织规则 && <AdvanceCard 规则={value.组织规则.节点推进} 挡={value.挡.必填字段} 导出={value.导出拦截} 试算={value.试算必填} {...卡("组织规则")} />}
      {在("project") && value.组织规则 && <StageRuleCard 规则={value.组织规则.阶段} 挡={value.挡.阶段规则} {...卡("组织规则")} />}
      {在("blockers") && value.卡点默认 && <BlockerDefaultsCard 默认={value.卡点默认} 挡={卡点挡} {...卡("卡点默认")} />}
      {在("blockers") && value.卡点开关 && <BlockerRolesCard 开关={value.卡点开关} 挡={卡点挡} {...卡("卡点开关")} />}
      {在("blockers") && value.卡点原因 && <BlockerReasonsCard 们={value.卡点原因} 挡={卡点挡} {...卡("卡点原因")} />}
      {在("commission") && value.提成比例 && <RatesCard 比例={value.提成比例} 能改={value.能改提成比例} 底价叫={底价名(!!value.财务管理开)} {...卡("提成")} />}
      {在("commission") && value.提成比例 && value.按人提成 && <PerUserRatesCard 三套={value.提成比例} {...value.按人提成} 能改={value.能配每人提成比例 ?? value.能改提成比例} {...卡("提成")} />}
      {/* 改回上一版放阶段与推进段尾（2-15） */}
      {在("project") && value.组织规则 && value.回退 && <RevertLastCard 回退={value.回退} {...卡("组织规则")} />}
      {提示条}
    </div>
  );
}
