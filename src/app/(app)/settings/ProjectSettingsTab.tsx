"use client";

import { useSettingsNote } from "./InlineNote";
import { useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Checkbox, Input, InputNumber, Radio, Segmented, Select, Space, Switch, Tag } from "antd";
import { 加组员角色, 改组员角色, 加项目异常类别, 改项目异常类别, 改组织规则 } from "@/app/(app)/projects/actions";
import { 上限最大, 时长最大, 字数上限最大, 是不限, 到上限的人数, 推进权限们, type 推进权限, type 组织规则, type 规则改动, type 节点推进范围 } from "@/lib/project/org-rules";
import BusinessDatePicker from "@/components/BusinessDatePicker";
import { useConsequence } from "@/components/ConsequenceDialog";
import { useCountConfirm } from "./use-count-confirm";
import { 开关后果of, 改回全部项目后果 } from "@/lib/enterprise/switch-table";
import InlineConfirm from "@/components/InlineConfirm";
import SaveButton from "@/components/SaveButton";
import { 写xlsx } from "@/lib/xlsx-write";
import type { 导出必填拦截Action } from "./required-block-actions";
import type { 试算必填Action } from "./revert-trial-actions";
import { RequiredTrialBar, RevertLastCard, type 回退动作 } from "./RevertTrial";
import { dayjs } from "@/lib/utils";
import { useBusinessTimeZone } from "@/lib/business-client";
// 这两张卡（超时回收、节点推进）只在企业版出现（组织规则 只有企业版才读），节点按企业版字典列
import { 企业版字典, 字典of, 本套节点名, 出口叫法上限 } from "@/lib/project/stage-dict";
import { 要沟通的节点 } from "@/lib/project/stage-gates";
import { 加企业选项, 改企业选项, 存分配谁能用 } from "./ent-dict-actions";
import { 字典种类们, 字典定义, type 字典种类 } from "@/lib/enterprise/dict-kinds";
import type { 时限范围 } from "@/lib/enterprise/edit-perm-table";
import { 分配可选角色, 谁能用, type 分配谁能用配置 } from "@/lib/enterprise/assign-use";
import { 角色名, 业务角色 as 业务角色们 } from "@/lib/sync/dept-policy";
import { 必填项们, 必填叫法, 能配必填的节点, 建议必填, 是宽的, 宽严互斥 } from "@/lib/project/required";
import {
  存卡点默认Action, 存卡点角色开关Action, 新增原因Action, 改原因名Action, 改原因状态Action, 删原因Action, 合并原因Action,
} from "@/app/(app)/projects/blocker-actions";
import { 卡点类型们, 影响等级们, 原因名上限, type 卡点默认, type 卡点角色开关, type 卡点范围 } from "@/lib/project/blocker-rules";
import type { 原因行 } from "@/lib/project/blocker";


const 节点们 = 企业版字典.节点们;
const 默认天数 = 企业版字典.默认超时天数;
import { 改提成比例, 改按人提成比例 } from "@/app/(app)/projects/commission-actions";
import {
  三套提成比例问题, 提成范围们, 按人提成比例问题, type 三套提成比例, type 提成范围, type 按人提成比例, type 按人提成提交,
} from "@/lib/project/commission";
import { 动作出错话 } from "@/lib/stale-deploy";

type 字典项 = { id: string; name: string; active: boolean; 用的人: number };
type 存结果 = { ok: boolean; error?: string };
type 结果<T extends 存结果 = 存结果> = Promise<T>;

export type 项目设置 = {
  角色们: 字典项[];
  /** 进异常状态时选的类别；用的人 = 现在停在这个类别上的项目数 */
  类别们: 字典项[];
  /** 企业版组织规则，每条默认关；不是企业版 = null，卡片不出（服务端读的 企业版()） */
  组织规则: 组织规则 | null;
  /** 企业版选项字典（分配方式、回收原因……），按种类分；不是企业版 = null，卡片不出 */
  企业选项: Record<string, 字典项[]> | null;
  /** 分配方式每一项谁能用（存过的；没存的项按默认）；不是企业版不给 */
  分配谁能用?: 分配谁能用配置;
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
  /** 老板、总管理员能改提成比例 */
  能改提成比例: boolean;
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
  按人提成?: { 人们: { id: string; name: string; 范围: 提成范围 }[]; 比例: 按人提成比例 } | null;
};

/**
 * 后售培育（P-界面-63、M-节点-10）：不是单独的节点，是潜客培育的显示名，超时天数、必填都用潜客培育这一格。
 * 阶段标题后面说一句（节点那格只有 96px，写在格里会被省略号吃掉），管理员找得到后售培育的配置在哪
 */
const 含后售注样: CSSProperties = { fontWeight: 400, marginInlineStart: 8 };
const 含后售注 = <span className="muted" style={含后售注样} title="客户名下已有交付结清的项目时，潜客培育显示成后售培育，配置同这一格">· 潜客培育含后售培育</span>;

/**
 * 设置里的「项目模式」一栏（开关开着才有）：项目组员的角色字典、异常类别字典，企业版再加组织规则；谁能改看 value.挡，别人只看。
 * 成员的上级归部门编制管，不在这里
 */
export default function ProjectSettingsTab({ value, 成员 }: { value: 项目设置; 成员: { id: string; name: string }[] }) {
  const router = useRouter();
  // 就地提示（PR9：不弹顶部 message）：贴这一页签底部
  const [就地, 提示条] = useSettingsNote();
  /*
    忙按卡分（原型 st.dict / st.switch「不锁整页签」）：一张卡在存，只灰这张卡；字典卡再细到每一行（DictCard 里）。
    例外：持有上限、超时回收、节点推进、阶段四张卡存的是同一份组织规则（改组织规则 读一份、合上改动、整份写回），
    两张同时存后到的会盖掉先到的，所以共用一个键「组织规则」；提成比例、按人提成同理共用「提成」。
    记的是这一键还有几个在跑（字典卡几行同时停用 / 启用，不会一个先回来就把别的放开）
  */
  const [忙们, set忙们] = useState<Readonly<Record<string, number>>>({});
  const 记忙 = (键: string, d: 1 | -1) => set忙们((m) => ({ ...m, [键]: Math.max(0, (m[键] ?? 0) + d) }));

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
      {value.企业选项 && <EntDictCard 各类={value.企业选项} 谁能用配置={value.分配谁能用 ?? {}} 挡={value.挡.字典} 卡={卡} />}
      {value.组织规则 && value.回退 && <RevertLastCard 回退={value.回退} {...卡("组织规则")} />}
      {value.组织规则 && <HoldCapCard 规则={value.组织规则.公海} 持有={value.持有} 成员={成员} 挡={value.挡.持有上限} {...卡("组织规则")} />}
      {value.组织规则 && <PoolRouteCard />}
      {value.组织规则 && <TimeoutCard 规则={value.组织规则.超时回收} 挡={value.挡.节点时限} 范围={value.时限节点 ?? "全部"} {...卡("组织规则")} />}
      {value.组织规则 && <AdvanceCard 规则={value.组织规则.节点推进} 挡={value.挡.必填字段} 导出={value.导出拦截} 试算={value.试算必填} {...卡("组织规则")} />}
      {value.组织规则 && <StageRuleCard 规则={value.组织规则.阶段} 挡={value.挡.阶段规则} {...卡("组织规则")} />}
      {value.卡点默认 && <BlockerDefaultsCard 默认={value.卡点默认} 挡={卡点挡} {...卡("卡点默认")} />}
      {value.卡点开关 && <BlockerRolesCard 开关={value.卡点开关} 挡={卡点挡} {...卡("卡点开关")} />}
      {value.卡点原因 && <BlockerReasonsCard 们={value.卡点原因} 挡={卡点挡} {...卡("卡点原因")} />}
      {value.提成比例 && <RatesCard 比例={value.提成比例} 能改={value.能改提成比例} {...卡("提成")} />}
      {value.提成比例 && value.按人提成 && <PerUserRatesCard 三套={value.提成比例} {...value.按人提成} 能改={value.能改提成比例} {...卡("提成")} />}
      {提示条}
    </div>
  );
}

/** 企业版选项字典：上面切换是哪一类，下面就是那一类的字典卡。只给选项，哪里都不强制必填 */
function EntDictCard({ 各类, 谁能用配置, 挡, 卡 }: {
  各类: Record<string, 字典项[]>; 谁能用配置: 分配谁能用配置; 挡: string | null; 卡: (键: string) => 卡忙;
}) {
  const [种类, set种类] = useState<字典种类>(字典种类们[0]);
  const 定义 = 字典定义[种类];
  return (
    // data-set-find：设置搜索直达的锚点（SettingsView 找卡），这几个词落在这一块，标题里没有
    <div style={{ display: "grid", gap: 8, minWidth: 0 }} data-set-find="字典 分配方式 回收原因">
      {/* 七类在 1024 宽的设置页里一排放不下，折成两行，不要左右拖（10-27）；外框的横滚只在样式没加载时兜底 */}
      <div style={{ overflowX: "auto" }}>
        <Segmented data-set-id="project.dict_tabs"
          className="seg-wrap"
          aria-label="选项类别"
          value={种类}
          onChange={(v) => set种类(v as 字典种类)}
          options={字典种类们.map((k) => ({ value: k, label: 字典定义[k].名 }))}
        />
      </div>
      <DictCard
        key={种类}
        title={`企业选项 · ${定义.名}`} 叫法="选项" 用的说法="处在用" 新的提示={`新${定义.名}`}
        说明={`${定义.说明}只给选项，不强制填。停用的选项不能再选，已经选过的照样显示。`}
        停用说明="停用后不能再选；已经选过的照样显示"
        项们={各类[种类] ?? []} 挡={挡} 跑={卡(`企业选项-${种类}`).跑}
        加={(name) => 加企业选项(种类, name)} 改={改企业选项}
      />
      {种类 === "assign" && <AssignUseCard 项们={各类.assign ?? []} 配置={谁能用配置} 挡={挡} {...卡("分配谁能用")} />}
    </div>
  );
}

/**
 * 分配方式谁能用（10-27）：每一项按业务角色勾，服务端（lib/enterprise/assign-use.ts）照这个拦；
 * 「谁能用」= 谁能选这种方式把线索分出去：线索页的指定分配、自动分配，加上新建线索向导里的五种都照这个拦（10-27 A7）；从公海领照旧非原负责人都能领
 */
function AssignUseCard({ 项们, 配置, 挡, 忙, 存 }: {
  项们: 字典项[]; 配置: 分配谁能用配置; 挡: string | null; 忙: boolean; 存: 存法;
}) {
  const 起 = () => Object.fromEntries(项们.map((x) => { const v = 谁能用(x.id, 配置); return [x.id, v === "所有人" ? [...分配可选角色] : [...v]]; }));
  const [勾, set勾] = useState<Record<string, string[]>>(起);
  const 改了 = 项们.some((x) => (勾[x.id] ?? []).join() !== (起()[x.id] ?? []).join());
  return (
    <Card title="分配方式 · 谁能用" extra={挡 && <span style={{ color: "var(--text-muted)" }}>{挡}</span>}>
      <div style={{ color: "var(--text-muted)", marginBottom: 12 }}>
        按业务角色勾谁能用这种方式分线索。总管理、管理员每样都能用。新建线索时只能选自己能用的方式：指定分配要选负责人，自动分配建好就分给销售，公海捞取建好放进线索公海，暂不分配、个人自持先记在自己名下。从公海领不看这里，非原负责人都能领。
      </div>
      {项们.map((x) => (
        <div key={x.id} style={{ display: "flex", gap: 12, alignItems: "baseline", flexWrap: "wrap", marginBottom: 8, minWidth: 0 }}>
          <span style={{ flex: "0 0 7em", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: x.active ? undefined : "var(--text-muted)" }} title={x.name}>{x.name}</span>
          <Checkbox.Group data-set-id="project.assign_use"
            aria-label={`「${x.name}」谁能用`}
            disabled={!!挡 || 忙}
            value={勾[x.id] ?? []}
            onChange={(v) => set勾({ ...勾, [x.id]: v as string[] })}
            options={分配可选角色.map((r) => ({ value: r, label: 角色名[r] }))}
          />
        </div>
      ))}
      {!挡 && (
        <Space>
          <SaveButton disabled={忙 || !改了} 做={() => 存(() => 存分配谁能用(勾))}>保存</SaveButton>
          {改了 && <Button data-set-id="project.act.projectsettingstab1" disabled={忙} onClick={() => set勾(起())}>还原</Button>}
        </Space>
      )}
    </Card>
  );
}

/** 一张卡的忙和跑（父组件按卡分键，ProjectSettingsTab 里 卡()） */
type 卡忙 = { 忙: boolean; 跑: (f: () => 结果, 成了?: string) => Promise<boolean>; 存: 存法 };
/** 保存键的「做」：成没成交给 SaveButton 显示在按钮里；弹窗等也要写了就地提示时传 成了 */
type 存法 = <T extends 存结果>(f: () => 结果<T>, 成了?: string | ((r: T) => string | undefined)) => Promise<T | { ok: false; error: string }>;

/** 一张字典卡：列出每一项，能改的人（看卡片右上角）改名、停用 / 启用、加新的；只停用不删，用过的照样认 */
function DictCard({
  title, 叫法, 用的说法, 新的提示, 说明, 停用说明, 项们, 挡, 跑: 卡跑, 加, 改,
}: {
  title: string; 叫法: string; 用的说法: string; 新的提示: string; 说明: string; 停用说明: string;
  项们: 字典项[]; 挡: string | null;
  跑: (f: () => 结果, 成了?: string) => Promise<boolean>;
  加: (name: string) => 结果;
  改: (id: string, patch: { name?: string; active?: boolean }) => 结果;
}) {
  const [新的, set新的] = useState("");
  const [改名中, set改名中] = useState<{ id: string; name: string } | null>(null);
  // 忙细到每一行（原型 st.dict「就地确认停用，不锁整页签」）：停用这一行时别的行照常能改名、停用，加新的照常能加
  const [行忙, set行忙] = useState<ReadonlySet<string>>(() => new Set());
  const 忙 = (键: string) => 行忙.has(键);
  const 跑 = async (键: string, f: () => 结果, 成了?: string) => {
    set行忙((m) => new Set(m).add(键));
    try {
      return await 卡跑(f, 成了);
    } finally {
      set行忙((m) => { const n = new Set(m); n.delete(键); return n; });
    }
  };
  const 加上 = async () => 新的.trim() && !忙("加") && (await 跑("加", () => 加(新的), "已加上")) && set新的("");
  const 改名 = async () => 改名中 && !忙(改名中.id) && (await 跑(改名中.id, () => 改(改名中.id, { name: 改名中.name }), "已改名")) && set改名中(null);

  return (
    <Card title={title} extra={挡 && <span style={{ color: "var(--text-muted)" }}>{挡}</span>}>
      <div style={{ color: "var(--text-muted)", marginBottom: 12 }}>{说明}</div>
      {项们.length === 0 && <div style={{ color: "var(--text-muted)", marginBottom: 12 }}>还没有{叫法}</div>}
      {项们.map((r) => (
        <div key={r.id} style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8, minWidth: 0 }}>
          {改名中?.id === r.id ? (
            <Space.Compact style={{ flex: "1 1 auto", minWidth: 0 }}>
              <Input data-set-id="project.dict_rename"
                autoFocus
                maxLength={20}
                aria-label={`「${r.name}」的新名字`}
                value={改名中.name}
                onChange={(e) => set改名中({ id: r.id, name: e.target.value })}
                onPressEnter={() => void 改名()}
              />
              <Button data-set-id="project.act.projectsettingstab2" type="primary" disabled={忙(r.id) || !改名中.name.trim()} onClick={() => void 改名()}>保存</Button>
              <Button data-set-id="project.act.projectsettingstab3" onClick={() => set改名中(null)}>取消</Button>
            </Space.Compact>
          ) : (
            <>
              <span style={{ flex: "1 1 auto", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: r.active ? undefined : "var(--text-muted)" }} title={r.name}>{r.name}</span>
              {!r.active && <Tag>已停用</Tag>}
              {r.用的人 > 0 && <span style={{ color: "var(--text-muted)", fontSize: 12, flex: "0 0 auto" }}>{r.用的人} {用的说法}</span>}
              {!挡 && (
                <>
                  <Button data-set-id="project.act.projectsettingstab4" size="small" type="text" disabled={忙(r.id)} onClick={() => set改名中({ id: r.id, name: r.name })}>改名</Button>
                  {r.active ? (
                    // 字典停用（原型 st.dict，P-界面-40 原地确认）：按钮自己变成问句，一行后果
                    <InlineConfirm 问={停用说明} 是="停用" 中性 做={async () => ({ ok: await 跑(r.id, () => 改(r.id, { active: false }), "已停用") })}>
                      <Button size="small" type="text" disabled={忙(r.id)}>停用</Button>
                    </InlineConfirm>
                  ) : (
                    <Button data-set-id="project.act.projectsettingstab5" size="small" type="text" disabled={忙(r.id)} onClick={() => void 跑(r.id, () => 改(r.id, { active: true }), "已启用")}>启用</Button>
                  )}
                </>
              )}
            </>
          )}
        </div>
      ))}
      {!挡 && (
        <Space.Compact style={{ width: "100%", marginTop: 4 }}>
          <Input data-set-id="project.dict_new" placeholder={新的提示} aria-label={`新${叫法}名`} maxLength={20} value={新的} onChange={(e) => set新的(e.target.value)} onPressEnter={() => void 加上()} />
          <Button data-set-id="project.act.projectsettingstab6" disabled={忙("加") || !新的.trim()} onClick={() => void 加上()}>加上</Button>
        </Space.Compact>
      )}
    </Card>
  );
}

/**
 * 项目持有上限（企业版组织规则，默认关）：开了以后每人手上线索 / 商机阶段的项目到了上限，就领不了公海、也不能再被指派。
 * 自己建档、跟着客户转、离职交接不拦。每人可以单独设，空着 = 用默认；填 999 = 不限（10-26）
 */
function HoldCapCard({
  规则, 持有, 成员, 挡, 忙, 跑, 存,
}: {
  规则: 组织规则["公海"]; 持有: Record<string, number>; 成员: { id: string; name: string }[];
  挡: string | null; 忙: boolean; 跑: (f: () => 结果, 成了?: string) => Promise<boolean>; 存: 存法;
}) {
  const [默认, set默认] = useState<number | null>(规则.默认上限);
  const [每人, set每人] = useState<Record<string, number | null>>(规则.每人上限);
  const 改了 = 默认 !== 规则.默认上限 || 成员.some((u) => (每人[u.id] ?? null) !== (规则.每人上限[u.id] ?? null));
  const 保存 = () => 存(() => 改组织规则({ 公海: { 默认上限: 默认 ?? undefined, 每人上限: 每人 } }));
  const [先数, 后果框] = useCountConfirm();
  const 拨 = (开: boolean) => 跑(() => 改组织规则({ 公海: { 持有上限开: 开 } }), 开 ? "已开持有上限" : "已关持有上限");
  // 开之前先说会挡住谁（10-30）：一开就生效，按存着的上限数一遍现在已经到了的人；关不用问。
  // 「先数再确认」和开关总览共用一份（use-count-confirm.tsx，N8）
  const 开前预览 = () => void 先数.持有上限(规则, 到上限的人数(规则, 持有, 成员.map((u) => u.id)), async () => ({ ok: await 拨(true) }));

  return (
    <Card
      title="项目持有上限"
      extra={
        <Space>
          {挡 && <span style={{ color: "var(--text-muted)" }}>{挡}</span>}
          <Switch data-set-id="project.limit.switch"
            aria-label="项目持有上限"
            checked={规则.持有上限开}
            disabled={!!挡 || 忙}
            onChange={(开) => (开 ? 开前预览() : void 拨(false))}
          />
        </Space>
      }
    >
      {后果框}
      <div style={{ color: "var(--text-muted)", marginBottom: 12 }}>
        开了以后，每人手上线索 / 商机阶段、还在跟的项目到了上限，就不能再从线索公海领、也不能再被指派新项目；自己建档的不拦。关着时不限个数。填 {上限最大} = 不限。
      </div>
      {规则.持有上限开 && (
        <>
          <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 12, flexWrap: "wrap" }}>
            <span>默认每人最多</span>
            <InputNumber data-set-id="project.limit.default" aria-label="默认持有上限" min={1} max={上限最大} precision={0} suffix="个" style={{ width: 120 }} disabled={!!挡} value={默认} onChange={(v) => set默认(v)} />
            {是不限(默认) && <Tag color="processing" data-testid="hold-cap-unlimited-default">不限</Tag>}
          </div>
          {成员.map((u) => (
            <div key={u.id} style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8, minWidth: 0 }}>
              <span style={{ flex: "1 1 auto", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={u.name}>{u.name}</span>
              <span style={{ color: "var(--text-muted)", fontSize: 12, flex: "0 0 auto" }}>手上 {持有[u.id] ?? 0} 个</span>
              <InputNumber data-set-id="project.limit.person"
                aria-label={`${u.name}的持有上限`}
                min={0} max={上限最大} precision={0} suffix="个" style={{ width: 120, flex: "0 0 auto" }}
                placeholder={`默认 ${是不限(默认 ?? 规则.默认上限) ? "不限" : (默认 ?? 规则.默认上限)}`}
                disabled={!!挡}
                value={每人[u.id] ?? null}
                onChange={(v) => set每人((m) => ({ ...m, [u.id]: v }))}
              />
              {是不限(每人[u.id]) && <Tag color="processing" style={{ marginInlineEnd: 0, flex: "0 0 auto" }}>不限</Tag>}
            </div>
          ))}
          {!挡 && (
            <SaveButton style={{ marginTop: 4 }} disabled={忙 || !改了 || 默认 === null} 做={保存}>保存</SaveButton>
          )}
        </>
      )}
    </Card>
  );
}

/**
 * 超时回收（企业版组织规则，默认关）：线索、商机阶段按节点设最长处理天数，超过还没跟进的项目自动回到项目公海、负责人收到提醒。
 * 没设天数的节点按默认天数（企业版字典，7 天）回收；订单阶段不回收。开了以后在项目上记沟通要填下一步时间。
 * 保存前先按新设置数一遍「现在会回收几个」，有的话让老板确认
 */
function TimeoutCard({
  规则, 挡, 范围, 忙, 跑,
}: {
  规则: 组织规则["超时回收"]; 挡: string | null; 范围: 时限范围; 忙: boolean;
  跑: (f: () => 结果, 成了?: string) => Promise<boolean>;
}) {
  const [就地, 提示条] = useSettingsNote();
  const router = useRouter();
  const [问后果, 后果框] = useConsequence();
  const [天数, set天数] = useState<Record<string, number | null>>(规则.节点天数);
  // 外贸那套（C7）：空着 = 和内贸一样
  const [外贸天数, set外贸天数] = useState<Record<string, number | null>>(规则.外贸节点天数 ?? {});
  const 节点 = [...节点们.线索, ...节点们.商机];
  const 全能 = 范围 === "全部";
  const 能改 = (n: string) => !挡 && (全能 || 范围.includes(n));
  const 改了 = 节点.some((n) => (天数[n] ?? null) !== (规则.节点天数[n] ?? null) || (外贸天数[n] ?? null) !== (规则.外贸节点天数?.[n] ?? null));

  const [先数, 数框] = useCountConfirm();
  /** 先数会回收几个，有就确认；改完提示真收了几个（和开关总览共用 use-count-confirm.tsx，N8） */
  const 确认后存 = async (改: 规则改动, 成了: string) => {
    const r = await 先数.超时回收(改, async () => {
      await 跑(async () => {
        const r = await 改组织规则(改);
        if (r.ok) 就地.success(r.收回 ? `${成了}，${r.收回} 个项目回到了线索公海` : 成了);
        return r;
      });
      // 没成的原因 跑 已经写在就地小条里：框照旧关掉（同原来）
      return { ok: true };
    });
    if (r && !r.ok) 就地.error(r.error ?? "没改成，请稍后再试");
  };

  /**
   * 关开关（PR10b ⑤）：组织规则开关按 P-界面-40 用后果框确认，原来一点就关、全员的项目从此不再超时回收。
   * 不确认不生效：取消了开关还是开着（Switch 受控，checked 跟着服务端的 规则.开）
   */
  const 关掉 = () =>
    问后果({
      题: "关掉超时回收？",
      后果: [
        { 标: "全员", 级: "警", 话: "所有人的线索、商机项目不再按进程时长自动回线索公海，也不再发超时提醒" },
        { 标: "不变", 话: "已经回到公海的项目不会回来；各进程填的天数留着，再打开照旧按它算" },
        { 标: "之后", 话: "记沟通不再必须填下一步时间" },
      ],
      是: "确认关掉",
      做: async () => {
        const r = await 改组织规则({ 超时回收: { 开: false } });
        if (r.ok) router.refresh();
        return r;
      },
    });

  return (
    <Card
      title="超时回收"
      data-set-find="进程时限"
      extra={
        <Space>
          {挡 && <span style={{ color: "var(--text-muted)" }}>{挡}</span>}
          <Switch data-set-id="project.timeout.switch"
            aria-label="超时回收"
            checked={规则.开}
            disabled={!!挡 || !全能 || 忙}
            onChange={(开) => void (开 ? 确认后存({ 超时回收: { 开 } }, "已开超时回收") : 关掉())}
          />
        </Space>
      }
    >
      {后果框}
      {数框}
      {提示条}
      <div style={{ color: "var(--text-muted)", marginBottom: 12 }}>
        开了以后，线索、商机阶段的项目在一个进程上超过处理时长还没跟进，自动回到线索公海，负责人会收到提醒；下一步时间到期、逾期只提醒，不会因此回收。项目上记沟通要填下一步时间。{默认天数 ? `没填天数的进程按 ${默认天数} 天算` : "没填天数的进程不回收"}，订单阶段不回收。默认关。
        内贸、外贸项目各按各的时长算（按项目的业务线）；外贸空着 = 和内贸一样。业务线选「暂不分配」的、老项目没填业务线的负责人也没设的，按内贸算。
      </div>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 12 }}>
        <span>计时起算日</span>
        <BusinessDatePicker data-set-id="project.timeout.start"
          aria-label="超时计时起算日"
          format="YYYY-MM-DD"
          style={{ width: 160 }}
          placeholder="不设"
          disabled={!!挡 || !全能 || 忙}
          value={规则.起算日 ? dayjs(规则.起算日) : null}
          onChange={(d) => {
            const 起算日 = d ? d.format("YYYY-MM-DD") : null;
            if (起算日 !== 规则.起算日) void 确认后存({ 超时回收: { 起算日 } }, "已改起算日");
          }}
        />
        <span style={{ color: "var(--text-muted)" }}>所有项目从这天起才开始计超时，之前的日子不算。清空 = 不设，照原来的起点算。</span>
      </div>
      {/* 「仅记录用」项目也超时回收（X-147，默认关）：超时回收开着才拨得开（开关总览里它是 node_timeout 的子开关）；打开同样先数会收几个 */}
      <div className="org-rule org-rule-gap">
        <Switch data-set-id="project.timeout.record_only"
          aria-label="「仅记录用」项目也超时回收"
          size="small"
          checked={规则.仅记录用也回收 === true}
          disabled={!!挡 || !全能 || 忙 || (!规则.开 && 规则.仅记录用也回收 !== true)}
          onChange={(v) => void (v ? 确认后存({ 超时回收: { 仅记录用也回收: true } }, "已打开「仅记录用」项目也超时回收") : 跑(() => 改组织规则({ 超时回收: { 仅记录用也回收: false } }), "已关掉「仅记录用」项目也超时回收"))}
        />
        <span className="org-rule-name">「仅记录用」项目也超时回收</span>
        <p className="muted org-rule-say">开了：为记沟通建的「仅记录用」项目（还停在潜客培育的）和普通项目一样按时长回收。关着不回收、不发「明天收回」提醒。默认关{规则.开 ? "" : "；先打开超时回收才能打开"}</p>
      </div>
      {!挡 && !全能 && (
        <div style={{ color: "var(--text-muted)", marginBottom: 12 }}>
          {范围.length ? `你能改${范围.map((n) => `「${n}」`).join("")}的时限；其他进程、开关和起算日由总管理员改。` : "进程时限、开关和起算日由总管理员改。"}
        </div>
      )}
      {规则.开 && (
        <>
          {(["线索", "商机"] as const).map((阶段) => (
            <div key={阶段} style={{ marginBottom: 8 }}>
              <div style={{ fontWeight: 500, marginBottom: 8 }}>{阶段}阶段{阶段 === "线索" && 含后售注}</div>
              {节点们[阶段].map((n) => (
                <div key={n} style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8, minWidth: 0 }}>
                  <span style={{ flex: "1 1 auto", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={n}>{n}</span>
                  <span style={{ flex: "0 0 auto", color: "var(--text-muted)" }}>内贸</span>
                  <InputNumber data-set-id="project.timeout.days"
                    aria-label={`「${n}」的处理时长`}
                    min={1} max={时长最大} precision={0} suffix="天" style={{ width: 120, flex: "0 0 auto" }}
                    placeholder={默认天数 ? `默认 ${默认天数} 天` : "不回收"}
                    disabled={!能改(n)}
                    value={天数[n] ?? null}
                    onChange={(v) => set天数((m) => ({ ...m, [n]: v }))}
                  />
                  <span style={{ flex: "0 0 auto", color: "var(--text-muted)" }}>外贸</span>
                  <InputNumber data-set-id="project.timeout.warn"
                    aria-label={`「${n}」的外贸处理时长`}
                    min={1} max={时长最大} precision={0} suffix="天" style={{ width: 120, flex: "0 0 auto" }}
                    placeholder="同内贸"
                    disabled={!能改(n)}
                    value={外贸天数[n] ?? null}
                    onChange={(v) => set外贸天数((m) => ({ ...m, [n]: v }))}
                  />
                </div>
              ))}
            </div>
          ))}
          {节点.some(能改) && (
            <Button data-set-id="project.act.projectsettingstab2" type="primary" style={{ marginTop: 4 }} disabled={忙 || !改了} onClick={() => void 确认后存({ 超时回收: { 节点天数: 天数, 外贸节点天数: 外贸天数 } }, "已保存")}>保存</Button>
          )}
        </>
      )}
    </Card>
  );
}

// 备货状态、物流状态（选了任一项就算）是旧的那一档，和「已备货」「已签收」同一列、互斥（客户 11-19 定稿，宽严互斥）
const 必填选项 = 必填项们.map((x) => ({ value: x.key, label: 是宽的(x.key) ? `${必填叫法(x.key)}（选了任一项就算·旧）` : 必填叫法(x.key), title: x.说明 }));
const 同一份 = (a: string[] = [], b: string[] = []) => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * 节点推进（企业版组织规则，默认关）：老板给节点配「必填哪几样」，项目在这个节点上填齐了自动推到下一节点。
 * 配了必填的节点，缺着必填谁都不能往前推（客户 11-19 定稿全员统一）；一次只自动推一格；没配的节点照原来手动推。最后一个节点由人点结局（团队版成功交付 / 企业版交付结清），不能配。
 * 改了清单不当场推：项目下次保存（改项目、记沟通、改客户资料）时按新清单走。
 * 管哪些项目（规则.范围）：默认「全部项目」——客户 11-19 最新口径「不论是存量项目还是新增项目都需要按这一规则执行」；
 * 「开启之后新建的」是第 25 题那版（只管开关第一次打开之后新建的，规则.生效于 由服务端 合上改动 记，关了再开不刷新），留作可选。
 * 改范围当场存（和开关一样），存量项目下次保存或点「完成节点」时按必填走
 */
function AdvanceCard({
  规则, 挡, 导出, 试算, 忙, 跑, 存,
}: {
  规则: 组织规则["节点推进"]; 挡: string | null; 导出?: typeof 导出必填拦截Action; 试算?: typeof 试算必填Action; 忙: boolean;
  跑: (f: () => 结果, 成了?: string) => Promise<boolean>; 存: 存法;
}) {
  const [必填, set必填] = useState<Record<string, string[]>>(规则.必填);
  const 改了 = 能配必填的节点.some((n) => !同一份(必填[n], 规则.必填[n]));
  const 阶段们 = (["线索", "商机", "订单"] as const).map((阶段) => ({ 阶段, 节点: 节点们[阶段].filter((n) => 能配必填的节点.includes(n)) }));
  const 时区 = useBusinessTimeZone();
  const 只管新建 = 规则.范围 === "新建";
  /*
    开关、「管哪些项目」改回全部项目都会立刻改全员能不能往前推（设置开关 N6）：先弹后果框，不确认不动；
    文案和开关总览同一份（switch-table.ts 开关后果of / 改回全部项目后果）。改成「开启之后新建的」只少管，不问
  */
  const [问后果, 后果框] = useConsequence();
  const 拨 = (开: boolean) => void 问后果({
    ...开关后果of("node_advance", 开, { 节点推进范围: 规则.范围 }),
    做: async () => ({ ok: await 跑(() => 改组织规则({ 节点推进: { 开 } }), 开 ? "已开节点推进" : "已关节点推进") }),
  });
  const 改范围 = (范围: 节点推进范围) => {
    const 存 = () => 跑(() => 改组织规则({ 节点推进: { 范围 } }), "已保存");
    if (范围 !== "全部") return void 存();
    void 问后果({ ...改回全部项目后果(), 做: async () => ({ ok: await 存() }) });
  };

  return (
    <Card
      title="节点推进"
      className="set-card-fit"
      data-set-find="必填"
      extra={
        <Space>
          {挡 && <span style={{ color: "var(--text-muted)" }}>{挡}</span>}
          <Switch data-set-id="project.advance.switch"
            aria-label="节点推进"
            checked={规则.开}
            disabled={!!挡 || 忙}
            onChange={拨}
          />
        </Space>
      }
    >
      {后果框}
      <div style={{ color: "var(--text-muted)", marginBottom: 12 }}>
        开了以后，给进程配上必填的几样，项目在这个进程上填齐了自动推到下一个进程（一次只推一格），进程变更里记一行「必填齐了，自动推进」。没填齐也能保存，项目页上会列出还差哪几样。配了必填的进程，没填齐谁都不能往前推，往后退照旧；没配的进程照原来手动推。改了清单以后，项目下次保存时按新清单走。默认关。
      </div>
      {/* 导不了的人（能导入导出 以外）不摆导出：点了也是服务端回「只有总管理能用」 */}
      {导出 && <RequiredBlockExport 导出={导出} 跑={跑} 忙={忙} />}
      {规则.开 && (
        <>
          <div className="set-advance-scope">
            <span>管哪些项目</span>
            <Radio.Group data-set-id="project.advance.scope"
              size="small" optionType="button" aria-label="节点推进管哪些项目" disabled={!!挡 || 忙}
              value={只管新建 ? "新建" : "全部"}
              onChange={(e) => 改范围(e.target.value as 节点推进范围)}
              options={[{ value: "全部", label: "全部项目" }, { value: "新建", label: "开启之后新建的" }]}
            />
          </div>
          <div className="set-advance-since" data-testid="节点推进生效时刻">
            {只管新建
              ? 规则.生效于
                ? `生效时刻：${dayjs(规则.生效于).format("YYYY-MM-DD HH:mm")}（${时区 ? "北京时间" : "本机时间"}），这之后新建的项目按必填走；之前的照手动推`
                : "开启之后新建的项目按必填走；之前的照手动推"
              : "存量项目和新建的项目都按必填走：存量项目点「完成节点」时缺的必填当场补齐"}
          </div>
          {阶段们.map(({ 阶段, 节点 }) => (
            <div key={阶段} style={{ marginBottom: 8 }}>
              <div style={{ fontWeight: 500, marginBottom: 8 }}>{阶段}阶段{节点.includes("潜客培育") && 含后售注}</div>
              {节点.map((n) => (
                <div key={n} style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8, minWidth: 0, flexWrap: "wrap" }}>
                  <span style={{ flex: "0 0 96px", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={n}>{n}</span>
                  <Select data-set-id="project.advance.required"
                    aria-label={`「${n}」的必填`}
                    mode="multiple"
                    allowClear
                    style={{ flex: "1 1 240px", minWidth: 0 }}
                    placeholder="不配，照原来手动推"
                    disabled={!!挡}
                    options={必填选项}
                    value={必填[n] ?? []}
                    onChange={(v: string[]) => set必填((m) => ({ ...m, [n]: 宽严互斥(v, m[n] ?? []) }))}
                  />
                </div>
              ))}
            </div>
          ))}
          {!挡 && 试算 && <RequiredTrialBar 必填={必填} 改了={改了} 试算={试算} />}
          {!挡 && (
            <Space wrap style={{ marginTop: 4 }}>
              <SaveButton disabled={忙 || !改了} 做={() => 存(() => 改组织规则({ 节点推进: { 必填 } }))}>保存</SaveButton>
              <Button data-set-id="project.act.projectsettingstab7" disabled={忙} onClick={() => set必填(Object.fromEntries(Object.entries(建议必填).map(([n, v]) => [本套节点名(n, 企业版字典), v])))}>用建议清单</Button>
            </Space>
          )}
        </>
      )}
    </Card>
  );
}

/**
 * 必填拦截记录导出（2026-11-23，lib/project/required-block.ts）：往前推被缺必填拦下的每一次都记着（开关关着也记线索验证那道），
 * 这里导近 N 天的明细、按节点分布、卡超 24 小时的项目数。开关开不开都摆（关着也有线索验证的拦截）；只摆给能导入导出的人，导不导服务端再判一遍
 */
function RequiredBlockExport({ 导出, 跑, 忙 }: { 导出: typeof 导出必填拦截Action; 跑: (f: () => 结果, 成了?: string) => Promise<boolean>; 忙: boolean }) {
  const [天, set天] = useState(30);
  // 这段时间超过一次能导的行数：只导了最新的那些，按钮旁边说清从哪一刻起（汇总表里也写着）
  const [截断话, set截断话] = useState<string | null>(null);
  const 导 = () => 跑(async () => {
    const r = await 导出(天);
    if (!r.ok) return r;
    const d = r.数据;
    const 截断 = d.汇总.截断 ? `是：记录太多，只导了最新的 ${d.汇总.次数} 行（从 ${d.汇总.最早 ?? d.汇总.起} 起）；要看更早的，缩短天数分段导` : "否";
    set截断话(d.汇总.截断 ? `记录太多，只导了最新的 ${d.汇总.次数} 行（从 ${d.汇总.最早 ?? d.汇总.起} 起）` : null);
    const 汇总表 = {
      名: "汇总", 表头: ["项", "值"],
      行: [
        ["起", d.汇总.起], ["止", d.汇总.止], ["被拦次数", String(d.汇总.次数)], ["涉及项目数", String(d.汇总.项目数)], ["卡超 24 小时的项目数", String(d.汇总.卡超24小时项目数)],
        ["是否截断", 截断],
      ],
      列宽: [24, 24],
    };
    const bytes = 写xlsx([汇总表, { 名: "按节点", ...d.按节点 }, { 名: "拦截明细", ...d.明细 }]);
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `必填拦截记录-近${天}天-${dayjs().format("YYYYMMDD")}.xlsx`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    return { ok: true };
  }, "已导出必填拦截记录");
  return (
    <div className="set-advance-scope" data-testid="必填拦截导出">
      <span>必填拦截记录</span>
      <Select data-set-id="project.block_export"
        size="small" aria-label="导出近几天的必填拦截记录" value={天} onChange={set天} className="set-block-days"
        options={[7, 30, 90, 365].map((n) => ({ value: n, label: `近 ${n} 天` }))}
      />
      <Button data-set-id="project.act.projectsettingstab8" size="small" disabled={忙} onClick={() => void 导()}>导出</Button>
      {截断话 && <span className="set-block-cut" role="status">{截断话}</span>}
    </div>
  );
}

/**
 * 卡点默认值（企业版）：发布时默认选的类型和影响（类型、影响都单选，各四个固定值）。
 * 11-01 定稿：卡点不设解决时限（库里的时限列留着，界面不显示、不让填）；阻碍原因改成下面的字典卡，多选。
 * 只有总管理员能改
 */
function BlockerDefaultsCard({
  默认, 挡, 忙, 存,
}: {
  默认: 卡点默认; 挡: string | null; 忙: boolean; 存: 存法;
}) {
  const [类型, set类型] = useState(默认.默认类型);
  const [影响, set影响] = useState(默认.默认影响);
  const 改了 = 类型 !== 默认.默认类型 || 影响 !== 默认.默认影响;
  const 保存 = () => 存(() => 存卡点默认Action({ 默认类型: 类型, 默认影响: 影响 }));
  const 行 = { display: "flex", gap: 8, alignItems: "center", marginBottom: 8, flexWrap: "wrap" as const };

  return (
    <Card title="卡点默认值" extra={挡 && <span style={{ color: "var(--text-muted)" }}>{挡}</span>}>
      <div style={{ color: "var(--text-muted)", marginBottom: 12 }}>
        在项目沟通记录上新建卡点时默认选中的类型和影响；卡点不设解决时限，只记从出现到解决用了几天。
      </div>
      <div style={行}>
        <span style={{ width: 72 }}>默认类型</span>
        <Select data-set-id="project.block_type" aria-label="默认卡点类型" style={{ width: 160 }} disabled={!!挡} value={类型} onChange={set类型} options={卡点类型们.map((t) => ({ value: t, label: t }))} />
      </div>
      <div style={行}>
        <span style={{ width: 72 }}>默认影响</span>
        <Select data-set-id="project.block_impact" aria-label="默认影响" style={{ width: 160 }} disabled={!!挡} value={影响} onChange={set影响} options={影响等级们.map((t) => ({ value: t, label: t }))} />
      </div>
      {!挡 && (
        <SaveButton style={{ marginTop: 4 }} disabled={忙 || !改了} 做={保存}>保存</SaveButton>
      )}
    </Card>
  );
}

/**
 * 卡点按业务角色的两个开关（11-01 B6 / B7）：启用 / 停用；只看自己 / 可看全部。
 * 只看自己 = 创建人、创建人的直属上级、项目负责人和组员、认领人能看到；看得到就能认领。
 * 账号角色不算数，没设业务角色的人看不到卡点。只有总管理员能改
 */
function BlockerRolesCard({
  开关, 挡, 忙, 存,
}: {
  开关: 卡点角色开关; 挡: string | null; 忙: boolean; 存: 存法;
}) {
  const [草稿, set草稿] = useState<卡点角色开关>(开关);
  const 改了 = 业务角色们.some((r) => 草稿.启用[r] !== 开关.启用[r] || 草稿.范围[r] !== 开关.范围[r]);
  const 保存 = () => 存(() => 存卡点角色开关Action(草稿));
  return (
    <Card title="卡点：谁能用" extra={挡 && <span style={{ color: "var(--text-muted)" }}>{挡}</span>}>
      <div style={{ color: "var(--text-muted)", marginBottom: 12 }}>
        按业务角色设。「只看自己」能看到自己发的、自己下属发的、自己负责或参与的项目上的、自己认领的卡点；「可看全部」看全公司。看得到就能认领。
      </div>
      <div className="blk-roles" role="table" aria-label="卡点角色开关">
        {业务角色们.map((r) => (
          <div key={r} className="blk-role-row" role="row">
            <span className="blk-role-name" role="cell">{角色名[r]}</span>
            <span role="cell">
              <Switch data-set-id="project.block_roles.switch"
                size="small" aria-label={`${角色名[r]}启用卡点`} disabled={!!挡}
                checked={草稿.启用[r]} checkedChildren="启用" unCheckedChildren="停用"
                onChange={(v) => set草稿((d) => ({ ...d, 启用: { ...d.启用, [r]: v } }))}
              />
            </span>
            <span role="cell">
              <Radio.Group data-set-id="project.block_roles.scope"
                size="small" optionType="button" aria-label={`${角色名[r]}数据范围`} disabled={!!挡 || !草稿.启用[r]}
                value={草稿.范围[r]}
                onChange={(e) => set草稿((d) => ({ ...d, 范围: { ...d.范围, [r]: e.target.value as 卡点范围 } }))}
                options={[{ value: "自己", label: "只看自己" }, { value: "全部", label: "可看全部" }]}
              />
            </span>
          </div>
        ))}
      </div>
      {!挡 && (
        <Space style={{ marginTop: 12 }}>
          <SaveButton disabled={忙 || !改了} 做={保存}>保存</SaveButton>
          {改了 && <Button data-set-id="project.act.projectsettingstab9" disabled={忙} onClick={() => set草稿(开关)}>撤销修改</Button>}
        </Space>
      )}
    </Card>
  );
}

/**
 * 阻碍原因字典（11-01 B9 / B10）：发卡点时多选。总管理员能增、改名、启用 / 停用、删、合并；
 * 用过的只能停用（或合并进别的原因），没用过的才能删。前台新加的原因先是「待审核」，启用 = 审核通过。
 */
function BlockerReasonsCard({
  们, 挡, 忙, 跑,
}: {
  们: 原因行[]; 挡: string | null; 忙: boolean; 跑: (f: () => 结果, 成了?: string) => Promise<boolean>;
}) {
  const [新名, set新名] = useState("");
  const [改名中, set改名中] = useState<{ id: string; name: string } | null>(null);
  const [并入, set并入] = useState<{ 从: string; 到?: string } | null>(null);
  const [问后果, 后果框] = useConsequence();
  const 现有 = 们.filter((r) => !r.并入);
  const 待审 = 现有.filter((r) => r.status === "待审核").length;
  const 名of = new Map(们.map((r) => [r.id, r.name]));
  const 加 = async () => {
    const n = 新名.trim();
    if (!n) return;
    if (await 跑(() => 新增原因Action(n), "已添加")) set新名("");
  };
  return (
    <>
    {后果框}
    <Card
      title="阻碍原因"
      extra={挡 ? <span style={{ color: "var(--text-muted)" }}>{挡}</span> : 待审 > 0 && <Tag color="warning">{待审} 个待审核</Tag>}
    >
      <div style={{ color: "var(--text-muted)", marginBottom: 12 }}>
        新建卡点时从这里多选。用过的原因不能删，只能停用或合并进别的原因（合并后旧卡点改挂到目标原因上）；
        前台新加的原因先是「待审核」，复盘页的统计里照样算，启用就算审核通过。
      </div>
      <div className="blk-reasons" role="list" aria-label="阻碍原因字典">
        {现有.map((r) => (
          <div key={r.id} className="blk-reason-row" role="listitem">
            <span className="blk-reason-name">
              {改名中?.id === r.id ? (
                <Input data-set-id="project.reason.rename"
                  size="small" autoFocus maxLength={原因名上限} value={改名中.name} aria-label="新名字"
                  onChange={(e) => set改名中({ id: r.id, name: e.target.value })}
                  onPressEnter={async () => { if (await 跑(() => 改原因名Action(r.id, 改名中.name), "已改名")) set改名中(null); }}
                />
              ) : (
                <>
                  <span className="blk-reason-text" title={r.name}>{r.name}</span>
                  {r.status === "待审核" && <Tag color="warning">待审核</Tag>}
                  {r.status === "停用" && <Tag>停用</Tag>}
                </>
              )}
            </span>
            <span className="blk-reason-used">{r.用了 ? `${r.用了} 条卡点在用` : "没用过"}</span>
            {!挡 && (
              <Space size={4} wrap className="blk-reason-ops">
                {改名中?.id === r.id ? (
                  <>
                    <Button data-set-id="project.act.projectsettingstab2" size="small" type="primary" disabled={忙 || !改名中.name.trim()} onClick={async () => { if (await 跑(() => 改原因名Action(r.id, 改名中.name), "已改名")) set改名中(null); }}>保存</Button>
                    <Button data-set-id="project.act.projectsettingstab3" size="small" disabled={忙} onClick={() => set改名中(null)}>取消</Button>
                  </>
                ) : (
                  <>
                    <Button data-set-id="project.act.projectsettingstab4" size="small" type="link" disabled={忙} onClick={() => set改名中({ id: r.id, name: r.name })}>改名</Button>
                    {r.status === "启用" ? (
                      <Button data-set-id="project.act.projectsettingstab10" size="small" type="link" disabled={忙} onClick={() => void 跑(() => 改原因状态Action(r.id, "停用"), "已停用")}>停用</Button>
                    ) : (
                      <Button data-set-id="project.act.projectsettingstab11" size="small" type="link" disabled={忙} onClick={() => void 跑(() => 改原因状态Action(r.id, "启用"), r.status === "待审核" ? "已审核通过" : "已启用")}>
                        {r.status === "待审核" ? "审核通过" : "启用"}
                      </Button>
                    )}
                    <Button data-set-id="project.act.projectsettingstab11" size="small" type="link" disabled={忙 || !现有.some((x) => x.id !== r.id && x.status === "启用")} onClick={() => set并入({ 从: r.id })}>合并到…</Button>
                    {r.用了 === 0 && (
                      <InlineConfirm 问="没有卡点用它，删了就没了" 做={async () => ({ ok: await 跑(() => 删原因Action(r.id), "已删除") })}>
                        <Button size="small" type="link" danger disabled={忙}>删除</Button>
                      </InlineConfirm>
                    )}
                  </>
                )}
              </Space>
            )}
            {并入?.从 === r.id && (
              <div className="blk-reason-merge">
                <span>把「{r.name}」合并到</span>
                <Select data-set-id="project.reason.merge"
                  size="small" showSearch optionFilterProp="label" placeholder="选目标原因" aria-label="合并到哪个原因"
                  style={{ width: 180 }} popupMatchSelectWidth={false} value={并入.到}
                  onChange={(v: string) => set并入({ 从: r.id, 到: v })}
                  options={现有.filter((x) => x.id !== r.id && x.status === "启用").map((x) => ({ value: x.id, label: x.name }))}
                />
                <Button data-set-id="project.act.projectsettingstab12"
                  size="small" type="primary" disabled={忙 || !并入.到}
                  onClick={async () => {
                    // 卡点原因合并（原型 st.merge，P-界面-40 后果框）：写明几条卡点会改、拆不回
                    const 到 = 并入.到!;
                    const 到名 = 名of.get(到) ?? "";
                    if (await 问后果({
                      题: `把「${r.name}」合并到「${到名}」`,
                      后果: [
                        { 标: "会改", 级: "警", 话: r.用了 ? `${r.用了} 条卡点的原因改成「${到名}」` : "现在没有卡点用它" },
                        { 标: "拆不回", 级: "危", 话: `合并后「${r.name}」不再单独出现，之后也拆不回来` },
                      ],
                      是: "合并",
                      做: async () => ({ ok: await 跑(() => 合并原因Action(r.id, 到), `已合并到「${到名}」`) }),
                    })) set并入(null);
                  }}
                >合并</Button>
                <Button data-set-id="project.act.projectsettingstab3" size="small" disabled={忙} onClick={() => set并入(null)}>取消</Button>
              </div>
            )}
          </div>
        ))}
      </div>
      {!挡 && (
        <Space.Compact style={{ marginTop: 12, width: "100%", maxWidth: 360 }}>
          <Input data-set-id="project.reason.new"
            aria-label="新阻碍原因" placeholder="新原因，比如：交期冲突" maxLength={原因名上限}
            value={新名} onChange={(e) => set新名(e.target.value)} onPressEnter={() => void 加()}
          />
          <Button data-set-id="project.act.projectsettingstab13" type="primary" disabled={忙 || !新名.trim()} onClick={() => void 加()}>添加</Button>
        </Space.Compact>
      )}
    </Card>
    </>
  );
}

/**
 * 提成比例（企业版）：底价提成 = 项目底价 × A，溢价提成 = 项目溢价 × B。内贸、外贸、不限三套，按项目负责人的业务线取（10-27 会议）。
 * 老板、总管理员能改，每次改动进操作记录。改了以后没赢单的项目预估马上按新比例算；已经赢单的实际提成不变
 */
const 范围说明: Record<提成范围, string> = {
  内贸: "负责人业务线是内贸",
  外贸: "负责人业务线是外贸",
  不限: "两边都做、没设业务线",
};
type 草稿比例 = Record<提成范围, { 底价比例: number | null; 溢价比例: number | null }>;

function RatesCard({
  比例, 能改, 忙, 存,
}: {
  比例: 三套提成比例; 能改: boolean; 忙: boolean; 存: 存法;
}) {
  const [草稿, set草稿] = useState<草稿比例>(比例);
  const 交 = Object.fromEntries(提成范围们.map((k) => [k, { 底价比例: 草稿[k].底价比例 ?? undefined, 溢价比例: 草稿[k].溢价比例 ?? undefined }]));
  const 问题 = 三套提成比例问题(交);
  const 改了 = 提成范围们.some((k) => 草稿[k].底价比例 !== 比例[k].底价比例 || 草稿[k].溢价比例 !== 比例[k].溢价比例);
  const 改 = (k: 提成范围, 哪个: "底价比例" | "溢价比例", v: number | null) => set草稿((d) => ({ ...d, [k]: { ...d[k], [哪个]: v } }));
  return (
    <Card title="提成比例" extra={!能改 && <span style={{ color: "var(--text-muted)" }}>只有总管理能改</span>}>
      <div style={{ color: "var(--text-muted)", marginBottom: 12 }}>
        底价提成 = 项目底价 × 底价比例；溢价提成 =（成交金额 − 项目底价）× 溢价比例，成交金额低于底价时溢价算 0、底价提成按成交金额 × 底价比例折算。按项目负责人的业务线用内贸 / 外贸那一套，两边都做或没设业务线的用「不限」。改了以后，还没赢单的项目按新比例预估；已经赢单的实际提成不变。
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 12, marginBottom: 12 }}>
        {提成范围们.map((k) => (
          <div key={k} style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ flex: "0 0 auto", minWidth: 40, fontWeight: 600 }} title={范围说明[k]}>{k}</span>
            <span style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
              底价比例
              <InputNumber<number> data-set-id="project.commission.floor" aria-label={`${k} 底价提成比例`} min={0} max={100} precision={2} suffix="%" style={{ width: 120 }} disabled={!能改} value={草稿[k].底价比例} onChange={(v) => 改(k, "底价比例", v)} />
            </span>
            <span style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
              溢价比例
              <InputNumber<number> data-set-id="project.commission.premium" aria-label={`${k} 溢价提成比例`} min={0} max={100} precision={2} suffix="%" style={{ width: 120 }} disabled={!能改} value={草稿[k].溢价比例} onChange={(v) => 改(k, "溢价比例", v)} />
            </span>
            <span style={{ color: "var(--text-muted)", fontSize: 12 }}>{范围说明[k]}</span>
          </div>
        ))}
      </div>
      {能改 && 改了 && 问题 && <div style={{ color: "var(--danger-text)", marginBottom: 8 }}>{问题}</div>}
      {能改 && (
        <SaveButton disabled={忙 || !改了 || !!问题} 做={() => 存(() => 改提成比例(草稿 as 三套提成比例))}>保存</SaveButton>
      )}
    </Card>
  );
}

/**
 * 提成比例 · 按人设置（10-28 用户「以销售个人为单位」）：给某个销售单独定底价、溢价比例，比业务线那一套优先；
 * 留空的那项跟他业务线的那一套。只交改了的人（别人同时在改别的人不会被冲掉）；每改一个人进操作记录。
 * 人多了有个按名字找的框；名字太长省略、悬停看全
 */
type 草稿单设 = Record<string, { 底价比例: number | null; 溢价比例: number | null }>;
const 搜索门槛 = 8;

function PerUserRatesCard({
  三套, 人们, 比例, 能改, 忙, 存,
}: {
  三套: 三套提成比例; 人们: { id: string; name: string; 范围: 提成范围 }[]; 比例: 按人提成比例;
  能改: boolean; 忙: boolean; 存: 存法;
}) {
  const 原 = (id: string) => ({ 底价比例: 比例[id]?.底价比例 ?? null, 溢价比例: 比例[id]?.溢价比例 ?? null });
  const [草稿, set草稿] = useState<草稿单设>(() => Object.fromEntries(人们.map((u) => [u.id, 原(u.id)])));
  const [找, set找] = useState("");
  const 值 = (id: string) => 草稿[id] ?? 原(id);
  const 改了的: 按人提成提交 = Object.fromEntries(
    人们.filter((u) => 值(u.id).底价比例 !== 原(u.id).底价比例 || 值(u.id).溢价比例 !== 原(u.id).溢价比例).map((u) => [u.id, 值(u.id)]),
  );
  const 名 = new Map(人们.map((u) => [u.id, u.name]));
  const 问题 = 按人提成比例问题(改了的, (id) => 名.get(id) ?? "有一个人");
  const 有改动 = Object.keys(改了的).length > 0;
  const 改 = (id: string, 哪个: "底价比例" | "溢价比例", v: number | null) => set草稿((d) => ({ ...d, [id]: { ...值(id), [哪个]: v } }));
  const 词 = 找.trim().toLowerCase();
  const 显示 = 词 ? 人们.filter((u) => u.name.toLowerCase().includes(词)) : 人们;
  const 单设数 = 人们.filter((u) => 比例[u.id]).length;
  return (
    <Card
      title="提成比例 · 按人设置"
      extra={!能改 ? <span style={{ color: "var(--text-muted)" }}>只有总管理能改</span> : 单设数 > 0 && <span style={{ color: "var(--text-muted)" }}>已单设 {单设数} 人</span>}
    >
      <div style={{ color: "var(--text-muted)", marginBottom: 12 }}>
        给某个销售单独定比例，比上面按业务线的那一套优先；留空的那项跟他业务线的比例走（框里灰字就是现在用的）。离职的人自动不算。改了以后，他还没赢单的项目按新比例预估；已经赢单的实际提成不变。
      </div>
      {人们.length > 搜索门槛 && (
        <Input data-set-id="project.commission.find" allowClear placeholder="按名字找" aria-label="按名字找销售" style={{ maxWidth: 240, marginBottom: 12 }} value={找} onChange={(e) => set找(e.target.value)} />
      )}
      {人们.length === 0 ? (
        <div style={{ color: "var(--text-muted)" }}>组织里还没有销售。先在「组织架构」里把人设成销售或销售管理</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12, marginBottom: 12 }}>
          {显示.length === 0 && <div style={{ color: "var(--text-muted)" }}>没找到叫「{找.trim()}」的人</div>}
          {显示.map((u) => {
            const 线 = 三套[u.范围];
            const v = 值(u.id);
            return (
              <div key={u.id} style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap", minWidth: 0 }}>
                <span
                  title={u.name}
                  style={{ flex: "0 1 160px", minWidth: 0, maxWidth: 160, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                >
                  {u.name}
                </span>
                <span style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
                  底价比例
                  <InputNumber<number> data-set-id="project.commission.person_floor"
                    aria-label={`${u.name} 底价提成比例`} min={0} max={100} precision={2} suffix="%" style={{ width: 120 }} disabled={!能改}
                    placeholder={String(线.底价比例)} value={v.底价比例} onChange={(x) => 改(u.id, "底价比例", x ?? null)}
                  />
                </span>
                <span style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
                  溢价比例
                  <InputNumber<number> data-set-id="project.commission.person_premium"
                    aria-label={`${u.name} 溢价提成比例`} min={0} max={100} precision={2} suffix="%" style={{ width: 120 }} disabled={!能改}
                    placeholder={String(线.溢价比例)} value={v.溢价比例} onChange={(x) => 改(u.id, "溢价比例", x ?? null)}
                  />
                </span>
                <span style={{ color: "var(--text-muted)", fontSize: 12 }}>留空跟{u.范围}</span>
              </div>
            );
          })}
        </div>
      )}
      {能改 && 有改动 && 问题 && <div style={{ color: "var(--danger-text)", marginBottom: 8 }}>{问题}</div>}
      {能改 && 人们.length > 0 && (
        <Space wrap>
          <SaveButton disabled={忙 || !有改动 || !!问题} 做={() => 存(() => 改按人提成比例(改了的))}>保存</SaveButton>
          {有改动 && <Button data-set-id="project.act.projectsettingstab14" disabled={忙} onClick={() => set草稿(Object.fromEntries(人们.map((u) => [u.id, 原(u.id)])))}>撤销改动</Button>}
        </Space>
      )}
    </Card>
  );
}

const 推进权限说明: Record<推进权限, string> = {
  负责人可推: "负责人自己、系统管理员能往前推（直属上级只看、只转让）",
  仅上级推: "有直属上级的负责人自己推不动，由直属上级和总管理推（只推进程，不改别的）；跟着「按组织架构看客户」走",
};

/**
 * 阶段规则（企业版，10-26 会定）：往前推节点谁能推（默认负责人可推），线索、商机两个阶段出口的叫法。
 * 改叫法只换说法：存的结局、节点、跨阶段单向的规矩都不变。往后退、点结局不归推进权限管。每次推进都记在节点变更里
 */
/** 客户名下有多个项目时两级公海怎么走：10-27 会议定项目随客户整体转让，不再二选一，这里只说明（规矩在 lib/enterprise/pool-link.ts） */
function PoolRouteCard() {
  return (
    <Card data-set-id="project.multi_pool" title="多项目客户的公海走法">
      <div style={{ color: "var(--text-muted)", lineHeight: 1.7 }}>
        项目退回、超时只进线索公海，客户不动；线索公海的项目可以单独领，客户负责人不变。
        客户放进客户公海时，负责人自己的线索 / 商机项目一起进线索公海；领客户连这些项目一起领。
      </div>
    </Card>
  );
}

function StageRuleCard({
  规则, 挡, 忙, 跑, 存,
}: {
  规则: 组织规则["阶段"]; 挡: string | null; 忙: boolean;
  跑: (f: () => 结果, 成了?: string) => Promise<boolean>; 存: 存法;
}) {
  const 阶段们 = ["线索", "商机"] as const;
  const 出口名 = 字典of(true, 规则.出口叫法).出口们;
  // 往前推权限、前两个进程要沟通、需求补全期一点就改全员能不能推（设置开关 N6）：先弹后果框，和开关总览同一份文案
  const [问后果, 后果框] = useConsequence();
  const 确认改 = (键: "push_perm" | "first_two" | "fill_period" | "record_only", 值: boolean | string, 改: 规则改动["阶段"]) => void 问后果({
    ...开关后果of(键, 值),
    做: async () => ({ ok: await 跑(() => 改组织规则({ 阶段: 改 }), "已保存") }),
  });
  const 原来 = (s: (typeof 阶段们)[number]): [string, string] => [规则.出口叫法[s]?.[0] ?? "", 规则.出口叫法[s]?.[1] ?? ""];
  const [叫法, set叫法] = useState<Record<string, [string, string]>>(() => Object.fromEntries(阶段们.map((s) => [s, 原来(s)])));
  const 改了 = 阶段们.some((s) => 叫法[s][0] !== 原来(s)[0] || 叫法[s][1] !== 原来(s)[1]);
  // 字数上限（M-节点-03）：空着 = 不设（数据交接期默认不设，正式使用后管理员来设）
  const [上限, set上限] = useState<{ 培育计划: number | null; 无效原因: number | null }>({ 培育计划: 规则.培育计划上限, 无效原因: 规则.无效原因上限 });
  const 上限改了 = 上限.培育计划 !== 规则.培育计划上限 || 上限.无效原因 !== 规则.无效原因上限;
  const 存上限 = () => 存(() => 改组织规则({ 阶段: { 培育计划上限: 上限.培育计划, 无效原因上限: 上限.无效原因 } }));
  const 存叫法 = () => 存(() => 改组织规则({
    阶段: { 出口叫法: Object.fromEntries(阶段们.map((s) => [s, [叫法[s][0].trim() || null, 叫法[s][1].trim() || null] as const])) },
  }));

  return (
    <Card title="阶段规则" extra={挡 && <span style={{ color: "var(--text-muted)" }}>{挡}</span>}>
      {后果框}
      <div style={{ color: "var(--text-muted)", marginBottom: 12 }}>
        线索阶段只能走到「{出口名.线索[0].叫法}」或「{出口名.线索[1].叫法}」，商机阶段只能「{出口名.商机[0].叫法}」或「{出口名.商机[1].叫法}」，订单只能从商机进；进了下一个阶段就退不回上一个，阶段里面往后退随便退。每次推进都记在进程变更里。
      </div>
      <div style={{ fontWeight: 500, marginBottom: 8 }}>谁能往前推进程</div>
      <Radio.Group data-set-id="project.stage.push"
        aria-label="往前推权限"
        disabled={!!挡 || 忙}
        value={规则.推进权限}
        onChange={(e) => 确认改("push_perm", e.target.value as 推进权限, { 推进权限: e.target.value as 推进权限 })}
        style={{ display: "grid", gap: 4, marginBottom: 16 }}
        options={推进权限们.map((v) => ({ value: v, label: <span>{v}<span style={{ color: "var(--text-muted)" }}>：{推进权限说明[v]}</span></span> }))}
      />
      <div style={{ display: "flex", gap: 8, alignItems: "flex-start", marginBottom: 16, minWidth: 0 }}>
        <Switch data-set-id="project.stage.talk"
          aria-label="前两个进程要沟通"
          size="small"
          style={{ flex: "none", marginTop: 3 }}
          disabled={!!挡 || 忙}
          checked={规则.前两节点要沟通}
          onChange={(v) => 确认改("first_two", v, { 前两节点要沟通: v })}
        />
        <div style={{ minWidth: 0 }}>
          <div>线索、商机前两个进程各要一条沟通才能往后推</div>
          <div style={{ color: "var(--text-muted)" }}>开了：{要沟通的节点().join("、")} 这几个进程上，各记过至少一条沟通才能推到下一个进程（必填齐了的自动推进也一样）。默认关</div>
        </div>
      </div>
      {/* 「仅记录用」（X-147，默认关）：记沟通没项目时点「新建项目」建的项目默认勾「仅记录用」，停在潜客培育、不进统计（system-created.ts） */}
      <div className="org-rule org-rule-gap">
        <Switch data-set-id="project.stage.record_only"
          aria-label="「仅记录用」项目"
          size="small"
          disabled={!!挡 || 忙}
          checked={规则.仅记录用 === true}
          onChange={(v) => 确认改("record_only", v, { 仅记录用: v })}
        />
        <span className="org-rule-name">「仅记录用」项目</span>
        <p className="muted org-rule-say">开了：客户没有能记的在推项目、记沟通时点「新建项目」建的项目默认标「仅记录用」（建的人可以取消勾选），停在潜客培育，不算在推、不进新建数和转化率、不占持有数；推进出潜客培育后照常统计。默认关</p>
      </div>
      {/* 需求状态补全期（M-权限-07）：导入的项目需求状态大多空着，给负责人一段时间补；这期间只有经理、总管理员能往前推 */}
      <div style={{ display: "flex", gap: 8, alignItems: "flex-start", marginBottom: 16, minWidth: 0 }}>
        <Switch data-set-id="project.stage.demand"
          aria-label="需求状态补全期"
          size="small"
          style={{ flex: "none", marginTop: 3 }}
          disabled={!!挡 || 忙}
          checked={规则.需求补全期}
          onChange={(v) => 确认改("fill_period", v, { 需求补全期: v })}
        />
        <div style={{ minWidth: 0 }}>
          <div>需求状态补全期</div>
          <div style={{ color: "var(--text-muted)" }}>开了：只有销售管理、总管理能往前推进程，负责人只补字段、记沟通；填齐必填也不自动推。往回退、终止进程照常。补完了记得关。默认关</div>
        </div>
      </div>
      {/* 字数上限（M-节点-03）：样式在 globals.css .org-len-*（行内样式只减不增） */}
      <div className="org-len-h">线索验证的字数上限</div>
      <div className="org-len-tip">空着 = 不设、不限字数（数据交接期先不设，正式使用后再设）。只管以后新写的，已经写下的不动。</div>
      <div className="org-len-row">
        {([["培育计划", "培育计划（还需培育时写的下一步计划）"], ["无效原因", "无效原因（字典空着、自己写的那句）"]] as const).map(([k, 名]) => (
          <div key={k} className="org-len-item">
            <span className="org-len-name">{名}</span>
            <InputNumber<number> data-set-id="project.stage.days"
              aria-label={`${k}字数上限`}
              className="org-len-input"
              min={1}
              max={字数上限最大}
              precision={0}
              suffix="字"
              placeholder="不设"
              disabled={!!挡}
              value={上限[k]}
              onChange={(v) => set上限((m) => ({ ...m, [k]: typeof v === "number" ? v : null }))}
            />
          </div>
        ))}
      </div>
      {!挡 && <SaveButton type="default" className="org-len-save" disabled={忙 || !上限改了} 做={存上限}>保存字数上限</SaveButton>}
      <div style={{ fontWeight: 500, marginBottom: 8 }}>结束状态叫法<span style={{ color: "var(--text-muted)", fontWeight: 400 }}>（空着 = 用默认；只换说法，已经定了结果的项目不变）</span></div>
      {阶段们.map((s) => {
        const [成, 没成] = 企业版字典.出口们[s];
        return (
          <div key={s} style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8, minWidth: 0, flexWrap: "wrap" }}>
            <span style={{ flex: "0 0 64px" }}>{s}阶段</span>
            {([0, 1] as const).map((i) => (
              <Input data-set-id="project.stage.label"
                key={i}
                aria-label={`${s}阶段${i === 0 ? "走成" : "没走成"}的叫法`}
                style={{ flex: "1 1 140px", minWidth: 0 }}
                maxLength={出口叫法上限}
                placeholder={(i === 0 ? 成 : 没成).叫法}
                disabled={!!挡}
                value={叫法[s][i]}
                onChange={(e) => set叫法((m) => {
                  const v: [string, string] = [...m[s]];
                  v[i] = e.target.value;
                  return { ...m, [s]: v };
                })}
              />
            ))}
          </div>
        );
      })}
      {!挡 && <SaveButton style={{ marginTop: 4 }} disabled={忙 || !改了} 做={存叫法}>保存叫法</SaveButton>}
    </Card>
  );
}
