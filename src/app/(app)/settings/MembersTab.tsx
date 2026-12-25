"use client";

import { Read钮 } from "@/components/ViewAsContext";
import { useSettingsNote } from "./InlineNote";
import { 跳到第一处 } from "@/lib/form-validation";
import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Table, Button, Space, Tag, Modal, Form, Input, InputNumber, Select, Switch, Row as 行, Col, Alert, Typography, Grid, Popover, Tooltip, type TableColumnsType as ColumnsType } from "antd";
import { PlusOutlined, EditOutlined, StopOutlined, UndoOutlined, SafetyCertificateFilled, SafetyCertificateOutlined, SettingOutlined } from "@ant-design/icons";
import { UserCell } from "@/components/ui";
import { ROLES } from "@/lib/constants";
import { useBusiness } from "@/lib/business-client";
import { 外贸订单 } from "@/lib/business-config";
import type { SessionUser } from "@/lib/auth";
import { saveUser, deactivateUser, reactivateUser, 停用清点, 批量停用, 解绑飞书身份 } from "./actions";
import { 停用录音后果 } from "@/lib/enterprise/rec-pending-words";
import { 设不管设置, 设系统管理员 } from "./org-actions";
import { 按阶段说, 三阶段 } from "@/lib/project/member-count";
import { 按部门分组 } from "@/lib/enterprise/settings-page";
import type { 组织部门 } from "@/lib/enterprise/org-tree";
import { 角色名, 是只读角色们, 角色组合问题, type 业务角色 } from "@/lib/sync/dept-policy";
import BizRoleSelect from "./BizRoleSelect";
import { 设成员月上限Action } from "./credit-cap-actions";
import { useConsequence } from "@/components/ConsequenceDialog";
import InlineConfirm from "@/components/InlineConfirm";
import FilterSelect from "@/components/FilterSelect";
import MemberTree from "./seg/MemberTree";
import PostHandoverButton from "./seg/PostHandover";
import type { 组织架构 } from "./OrgTab";
import { useListKeep } from "@/lib/list-keep"; import { WhyOff } from "@/components/SchemeC";

/** 设置 · 团队成员：谁能进、谁是管理员。新增、编辑、停用（停用要先把名下的客户转交出去） */

/** 系统管理员小盾牌的悬停说明：说清现在是什么、点了会怎样、为什么拨不动 */
function 系统管理员说明(x: { on: boolean; 有线: boolean }, 能拨: boolean): string {
  if (!x.有线) return "系统管理员（没设业务线的总管理就是）。要只管一条线，先在组织架构里给他设业务线";
  if (!能拨) return "系统管理员，同时是本业务线的条线总管理";
  return x.on ? "系统管理员，同时是本业务线的条线总管理。点一下取消，只管本业务线" : "只管本业务线（条线总管理）。点一下设为系统管理员，两个身份并存";
}

export type Row = {
  id: string;
  name: string;
  email: string;
  title: string;
  role: string;
  active: boolean;
  customerCount: number;
  oppCount: number;
  /** 企业版：在跟（没结局）的项目按阶段数（线索 / 商机 / 订单）；有它就不摆「商机数」 */
  项目阶段?: Record<string, number>;
  /** 待认领（pending-claim.ts）：不算在 项目阶段 里，单列一格 */
  待认领?: number;
  /** 企业版：组织架构里的业务角色（可多个，按固定顺序）；有它角色列就摆它，账号角色退到编辑框里叫「账号权限」 */
  业务角色?: 业务角色[];
  /** 企业版：总管理勾了「不管设置」——还是看全部、能转让，但进不了设置页、改不了后台设置（11-01 C1） */
  不管设置?: boolean;
  /** 企业版、在职的总管理才有（P-判定-06）：on = 是系统管理员；有线 = 设了业务线（没设线的总管理就是系统管理员，开关关不掉） */
  系统管理员?: { on: boolean; 有线: boolean };
  /** 有效沟通条数（P-沟通-16：默认只算有效）；无效的单列在 无效跟进数（没传 = 非企业版，不分列） */
  followCount: number;
  无效跟进数?: number;
  /** 企业版飞书登录：第一次用飞书登录时按姓名绑上了飞书身份 */
  飞书已绑?: boolean;
  /** 企业版计量模式下才下发（二阶段 8.2）：每月点数上限，null = 不限；没下发 = 没开点数计量，编辑弹窗不摆「月上限点数」 */
  月上限?: number | null;
};

/** 管人的红、带团队的蓝，其余默认灰——跟账号角色那套颜色同一个意思 */
/** 设计语言 E4（D1 实测）：红只给出问题，「总管理」「管理员」不是出了问题——这两个用默认灰 */
const 业务角色色: Record<业务角色, string | undefined> = {
  director: undefined, admin: undefined, coach: "purple", sales_mgr: "blue", marketing_mgr: "blue",
  sales: undefined, channel_ops: undefined, project_ops: undefined,
};

export default function MembersTab({
  users,
  me,
  isAdmin,
  用邮箱登录,
  企业版 = false,
  下属可停用 = [],
  部门,
  成员部门,
  组织,
}: {
  users: Row[];
  me: SessionUser;
  isAdmin: boolean;
  /** 托管版：成员的登录标识是邮箱，不是用户名。见下面表单里那段注释 */
  用邮箱登录: boolean;
  /** 企业版办离职先清点、名下原地不动（11-03 C4-4）；别的版本停用对话框和原来一样 */
  企业版?: boolean;
  /** 企业版：我是他们的直属上级，能给他们办离职（D-36）。管理员不看这个，全都能办 */
  下属可停用?: string[];
  /** 企业版：组织架构的部门（同一份部门树，和「组织架构」段同序）；有它「团队成员」就按部门分组，没有就平铺 */
  部门?: 组织部门[];
  /** 成员编号 → 部门编号（来自组织架构的成员表） */
  成员部门?: Record<string, string | null>;
  /** 企业版：整份组织架构；有它就摆「部门树 + 一张成员表 + 右侧抽屉 + 批量条」，没有按部门分组的老样子 */
  组织?: 组织架构;
}) {
  const router = useRouter();
  // 就地提示（PR9：不弹顶部 message）
  const [就地, 提示条] = useSettingsNote();
  const [问后果, 后果框] = useConsequence();
  const b = useBusiness();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Row | null>(null);
  const [解绑中, set解绑中] = useState(false);
  // 解绑后这一行就收起；不改 editing——改了会触发上面的回填，把弹窗里没保存的改动冲掉
  const [刚解绑, set刚解绑] = useState<string | null>(null);
  const [恢复中, set恢复中] = useState<string | null>(null);
  const [form] = Form.useForm();
  const 按业务角色 = users.some((u) => u.业务角色);
  /** 飞书列和筛选：服务端只在接了飞书的部署（配了飞书应用或已有人绑过）才下发 飞书已绑（布尔），没下发 = 没接，不出列也不出筛选 */
  const 飞书开 = 企业版 && users.some((u) => typeof u.飞书已绑 === "boolean");
  // 记在这个标签页里（29R 推广）：进编辑弹窗、刷新后筛的还在
  const [飞书筛, set飞书筛] = useListKeep<"" | "已绑" | "未绑">("list-keep:members:feishu", "");
  const 列表们 = 飞书开 && 飞书筛 ? users.filter((u) => (飞书筛 === "已绑") === !!u.飞书已绑) : users;
  const 分组们 = 部门
    ? 按部门分组(列表们.map((u) => ({ u, deptId: 成员部门?.[u.id] ?? null })), 部门).map((g) => ({ ...g, 行们: g.成员.map((x) => x.u) }))
    : null;
  /** 企业版新增成员：当场选业务角色（编辑已有成员的角色在「组织架构」里改） */
  const 新建带角色 = 企业版 && 按业务角色 && !editing;
  /**
   * 新增时选了总管理：提醒一句他建好就能管设置。系统管理员 = 总管理且没设业务线（或带标记），
   * 能管设置 = 系统管理员且没勾「不管设置」（lib/enterprise/org-core.ts 是系统管理员of / 能管设置of）；新建的人还没设业务线、不管设置默认关
   */
  const 选的角色 = Form.useWatch("业务角色", form) as string[] | undefined;
  const 新建总管理 = 新建带角色 && !!选的角色?.includes("director");
  const [改不管设置中, set改不管设置中] = useState<string | null>(null);
  /** 拨「系统管理员」：只有能管设置的系统管理员（服务端 org-actions 设系统管理员 再拦、不能关掉最后一位） */
  const on系统管理员 = async (r: Row, on: boolean) => {
    if (改不管设置中) return;
    // 设 / 撤系统管理员（原型 st.member，P-界面-40「设管理员」= 后果框）：原来小旗点一下立即提交，只有关自己的才问；
    // 现在一律先出后果框，确认了带 确认=true 交给服务端（关自己的那句后果写在框里，不再二次弹 modal.confirm）
    const 是我 = r.id === me.id;
    await 问后果({
      题: on ? `把「${r.name}」设为系统管理员` : 是我 ? "你将不再是系统管理员" : `「${r.name}」不再是系统管理员`,
      后果: on
        ? [
            { 标: "全部权限", 级: "警", 话: "看和改全部客户、项目；后台设置、成员管理、导入导出、切换视角、回收站彻底删除" },
            { 标: "同时", 话: "还是本业务线的条线总管理" },
            { 标: "能改回", 话: "随时可以再撤掉" },
          ]
        : [
            { 标: "收回", 级: "警", 话: `${是我 ? "你" : r.name}只管本业务线，进不了后台设置` },
            ...(是我 ? [{ 标: "自己", 级: "危" as const, 话: "撤掉自己以后要别的系统管理员才能给你加回来" }] : []),
          ],
      是: on ? "设为系统管理员" : "撤掉",
      危: !on,
      做: async () => {
        const res = await 设系统管理员(r.id, on, true);
        if (!res.ok) return { ok: false, error: res.error ?? "没改成，请稍后再试" };
        if (res.提示) 就地.warning(res.提示);
        else 就地.success(on ? `${r.name} 设为系统管理员，同时还是本线条线总管理` : `${r.name} 不再是系统管理员，只管本业务线`);
        router.refresh();
        return { ok: true };
      },
    });
  };
  /** 勾 / 取消「不管设置」：只有能改组织架构的总管理（服务端 org-actions 设不管设置 再拦一遍、保至少一位能管设置的总管理） */
  const on不管设置 = async (r: Row, on: boolean) => {
    if (改不管设置中) return;
    set改不管设置中(r.id);
    try {
      const res = await 设不管设置(r.id, on);
      if (!res.ok) 就地.error(res.error ?? "没改成，请稍后再试");
      else {
        就地.success(on ? `${r.name} 不再管设置` : `${r.name} 又能管设置了`);
        router.refresh();
      }
    } finally {
      set改不管设置中(null);
    }
  };

  useEffect(() => {
    if (!open) return;
    if (editing) form.setFieldsValue({ ...editing, password: "" });
    else {
      form.resetFields();
      form.setFieldsValue({ role: "SALES", title: "销售", active: true });
    }
  }, [open, editing, form]);

  // 保存中不再收第二下：网慢、连着团队时连点几下会建出几条一样的（10-07 Sam 实测建出三条重复商机）
  const [存着, set存着] = useState(false);
  async function onOk() {
    if (存着) return;
    set存着(true);
    try {
      await 存();
    } finally {
      set存着(false);
    }
  }
  /** 编辑弹窗里「月上限点数」：值变了才调动作（空 = 清回不限）；没摆这一项（没开计量 / 非管理员）不动 */
  async function 存月上限(新: number | null | undefined): Promise<boolean> {
    if (!摆月上限 || !editing) return true;
    const 值 = typeof 新 === "number" ? 新 : null;
    if (值 === (editing.月上限 ?? null)) return true;
    const r = await 设成员月上限Action(editing.id, 值);
    if (!r.ok) {
      就地.error(`月上限没改成：${r.error}`);
      return false; // 没存上：只出错误提示，弹窗不关（其余字段已存，再点保存只会重试月上限）
    }
    return true;
  }
  async function 存() {
    const v = await form.validateFields().catch(跳到第一处(form));
    if (!v) return;
    const { 月上限: 新月上限, ...其余 } = v as { 月上限?: number | null } & Record<string, unknown>;
    const 提交 = (force?: boolean) => saveUser({ id: editing?.id, ...其余, force } as Parameters<typeof saveUser>[0]);

    const res = await 提交();
    if (res.ok) {
      if (!(await 存月上限(新月上限))) {
        router.refresh();
        return;
      }
      就地.success(editing ? "已保存" : "成员已创建");
      setOpen(false);
      router.refresh();
      return;
    }
    if ("error" in res) {
      就地.error(res.error);
      return;
    }

    /**
     * 同名不硬拦：同名同事是正常情况，拦下来管理员就建不了人。
     * 但要让他知道系统里已经有一个，避免把「张三」错建成第二条而不自知。
     */
    const 同名 = res.duplicateName;
    // 同名提醒（原型 g.confirm3 / P-界面-40）：后果框写清是谁、怎么区分；确认了带 force 再交一次，没成原因写在框里
    void 问后果({
      题: "已有同名成员",
      危: false,
      后果: [
        { 标: "已有", 级: "警", 话: <>系统里已有一位<b>{同名.name}</b>，{用邮箱登录 ? "登录邮箱" : "登录用户名"} <b>{同名.email}</b></> },
        { 标: "另一个人", 话: "可以继续创建，各处负责人下拉会自动带上登录名区分" },
        { 标: "同一个人", 话: "点取消，不要再建一条" },
      ],
      是: "确实是另一个人，继续创建",
      做: async () => {
        const again = await 提交(true);
        if (!again.ok) return { ok: false, error: "error" in again ? again.error : "没保存上，请稍后再试" };
        if (!(await 存月上限(新月上限))) {
          router.refresh();
          return { ok: true }; // 同名确认框里已建好；月上限的错误提示已出，编辑弹窗不关
        }
        就地.success(editing ? "已保存" : "成员已创建");
        setOpen(false);
        router.refresh();
        return { ok: true };
      },
    });
  }

  const [清点中, set清点中] = useState<string | null>(null);
  // 接手人同负责人候选（11-03 完成度 C3-1，lib/enterprise/permissions.ts 能当负责人）：企业版要有业务角色、不是只读管理员
  // 接手人要能当负责人：单身份的只读角色（管理员、销售教练）不进下拉；管理员兼了销售 / 销售管理的（P-角色-02）按所兼角色算，进下拉
  const 能接手 = (u: Row) => u.active && (!企业版 || (!!u.业务角色?.length && !是只读角色们(u.业务角色)));
  const 能停 = (r: Row) => r.active && (isAdmin ? r.id !== me.id : 下属可停用.includes(r.id));
  // 企业版批量离职：勾几个人，同一个接手人、同一种方式一次办完
  const [勾了, set勾了] = useState<string[]>([]);
  const 能批量 = 企业版 && (isAdmin || 下属可停用.length > 0);
  // 只算表上看得见的勾选：换筛选后被筛掉的人不在表里，批量停用不能带上他们
  const 可见勾 = 勾了.filter((id) => 列表们.some((u) => u.id === id));
  async function onBatchDeactivate(指定?: string[], 清?: () => void) {
    const 们 = (指定 ?? 可见勾).filter((id) => users.some((u) => u.id === id && 能停(u)));
    if (!们.length) return;
    if (清点中) return;
    // 企业版办离职名下原地不动（11-03 C4-4）：清点的是停用后还留在他们名下、要到离职交接里交的
    set清点中("批量");
    const 各 = await Promise.all(们.map((id) => 停用清点(id).catch(() => null)));
    set清点中(null);
    const 坏 = 各.find((x) => !x?.ok);
    if (坏 !== undefined) {
      就地.error(坏 && "error" in 坏 ? 坏.error : "清点没成功，刷新再试");
      return;
    }
    const 合 = 各.reduce((和, x) => (x && x.ok ? { 客户: 和.客户 + x.原地.客户, 项目: 和.项目 + x.原地.项目 } : 和), { 客户: 0, 项目: 0 });
    const 录音 = 各.some((x) => x && x.ok && x.录音 < 0) ? -1 : 各.reduce((和, x) => 和 + (x && x.ok ? x.录音 : 0), 0); // -1 = 有一位没数出来
    // PR9：停用成员 = 后果框（P-界面-40），清点结果放补充里；没成的原因写在框里
    void 问后果({
      题: `停用 ${们.length} 位成员`,
      宽: 480,
      后果: [
        { 标: "登不上", 级: "危", 话: "停用后这几位登不上，也不再出现在负责人、分配下拉里" },
        { 标: "名下不动", 级: "警", 话: "名下的客户、项目原地不动，到「项目 → 离职交接」里交给接手人" },
        ...停用录音后果(录音),
        { 标: "能恢复", 话: "在成员列表里点恢复可以再启用" },
      ],
      补充: <OffboardNote names={们.map((id) => users.find((u) => u.id === id)?.name ?? "")} 点={合} />,
      是: "确认停用",
      做: async () => {
        const res = await 批量停用(们, "").catch(() => null);
        if (!res) return { ok: false, error: "停用没成功，刷新再试" };
        if (!res.ok) return res;
        if (res.失败.length) {
          const 名 = (id: string) => users.find((u) => u.id === id)?.name ?? id;
          就地.warning(`停用了 ${res.停了} 位；${res.失败.map((f) => `「${名(f.id)}」${f.error}`).join("；")}`);
        } else 就地.success(`已停用 ${res.停了} 位成员，名下的到「项目 → 离职交接」里交给接手人`);
        set勾了([]);
        清?.();
        router.refresh();
        return { ok: true };
      },
    });
  }
  async function onDeactivate(r: Row) {
    if (清点中) return;
    // 企业版（11-03 C4-4 / B7-2）：不选接手人、不放公海，名下原地不动，停用后到「项目 → 离职交接」里交
    if (企业版) {
      set清点中(r.id);
      const 清 = await 停用清点(r.id).catch(() => null);
      set清点中(null);
      if (!清?.ok) {
        就地.error(清 && "error" in 清 ? 清.error : "清点没成功，刷新再试");
        return;
      }
      void 问后果({
        题: `停用成员「${r.name}」`,
        宽: 480,
        后果: [
          { 标: "登不上", 级: "危", 话: `停用后「${r.name}」登不上，也不再出现在负责人、分配下拉里` },
          { 标: "名下不动", 级: "警", 话: "名下的客户、项目原地不动，到「项目 → 离职交接」里交给接手人" },
          ...停用录音后果(清.录音),
          { 标: "能恢复", 话: "在成员列表里点恢复可以再启用" },
        ],
        补充: <OffboardNote names={[r.name]} 点={清.原地} />,
        是: "确认停用",
        做: async () => {
          const res = await deactivateUser(r.id, "");
          if (res.ok) {
            就地.success(`已停用「${r.name}」，名下的到「项目 → 离职交接」里交给接手人`);
            router.refresh();
          }
          return res;
        },
      });
      return;
    }
    const others = users.filter((u) => 能接手(u) && u.id !== r.id);
    if (!others.length) {
      就地.error("没有可接手的成员");
      return;
    }
    // 接手人默认空、必须选（11-03 C4-3）：停用 = 后果框（P-界面-40），接手人在框里选；没选点确认，原因写在框里、框不关
    let target = "";
    void 问后果({
      题: `停用成员「${r.name}」`,
      宽: 480,
      后果: [
        { 标: "登不上", 级: "危", 话: `停用后「${r.name}」登不上，也不再出现在负责人、分配下拉里` },
        // 说清转交的是往后要跟的活、历史业绩不动（排查 B2）
        { 标: "转交", 级: "警", 话: `${r.customerCount} 位${b.customer}，连同进行中的商机、没做完的计划和待办、线索、渠道，一起转交给下面选的人` },
        { 标: "不动", 话: `${外贸订单(b) ? "已经下的订单、转了订单和丢单的商机" : "已经签下的业绩、赢单和丢单的商机"}，还算在「${r.name}」头上` },
      ],
      补充: (
        <Select data-set-id="member.handover"
          showSearch
          optionFilterProp="label"
          placeholder="选接手人"
          aria-label="接手人"
          style={{ width: "100%" }}
          onChange={(v: string) => { target = v; }}
          options={others.map((u) => ({ value: u.id, label: u.name }))}
        />
      ),
      是: "确认停用",
      做: async () => {
        if (!target) return { ok: false, error: "先选接手人" };
        const res = await deactivateUser(r.id, target);
        if (!res.ok) return res;
        就地.success("已停用并转交");
        router.refresh();
        return { ok: true };
      },
    });
  }

  const 屏 = Grid.useBreakpoint();
  // 列宽三档（11-23）：设置正文封顶——浮层 1040 框里正文 732、整页最宽 782，Windows 再让出 10 左右的滚动条；
  // 原来的宽屏列宽合计 744，1200 以上浮层里任何窗口宽都放不下（员工截图 1264 宽横滚）、1024 整页正文 460–494 更放不下。
  //   手机（< 768）：照旧，表本来就横滚
  //   窄屏 768–1199：六列合计 ≤ 452（1024 整页最窄 460 − 8），行尾动作只留字不带图标
  //   桌面 ≥ 1200：八列合计 644（1200 整页 Windows 正文约 660 − 8 以内），动作「图标 + 字」（D09）
  // 桌面两档格子左右内边距 4、标签内边距 4（globals.css .member-table 同一断点）
  const 手机 = 屏.md === false;
  const 窄 = 屏.md === true && !屏.xl;
  /** 桌面宽多一列「飞书」（40）：1200 整页正文只有 660 − 8，姓名 / 角色各让出 4 个像素（操作列保持 132、状态 64，不压到格内下限以下），合计仍 ≤ 652 */
  const 有待认领列 = users.some((u) => u.项目阶段);
  const 紧 = (飞书开 || 有待认领列) && !手机 && !窄 && 屏.xl === true;
  // 待认领多占一列：从姓名、角色列匀；飞书列也开着时再放不下，跟进数先收起（1200 宽整页正文只剩 652），宽屏（xxl）照出
  const 更紧 = 紧 && 飞书开 && 有待认领列;
  /** 行尾动作：「图标 + 字」（D09，.row-act 文字款；窄屏只留字） */
  const 行钮 = (字: string, 图标: ReactNode) => ({ className: "row-act", size: "small" as const, children: 字, icon: 窄 ? undefined : 图标 });
  const 有无效列 = users.some((u) => u.无效跟进数 !== undefined);
  const 恢复它 = async (r: Row) => {
    if (恢复中) return;
    set恢复中(r.id);
    try {
      const result = await reactivateUser(r.id);
      if (!result.ok) { 就地.error(result.error); return; }
      (result.录音话 ? 就地.warning : 就地.success)(result.录音话 ? `已恢复；${result.录音话}` : "已恢复");
      router.refresh();
    } catch {
      就地.error("恢复失败，请稍后重试");
    } finally {
      set恢复中(null);
    }
  };
  /** 系统管理员小盾牌、「不管设置」小图标（角色列和成员抽屉共用） */
  const 旗们 = (r: Row) => (
    <>
        {/* 「系统管理员」（P-判定-06）：和业务线并存。角色标签旁一个小盾牌，不加宽角色列（全站一行、不多出横向滚动）。
            实心 = 是系统管理员；空心 = 只管本业务线。没设业务线的总管理本来就是，实心、拨不动 */}
        {企业版 && r.系统管理员 &&
          (isAdmin || r.系统管理员.on) && (
            <Tooltip title={系统管理员说明(r.系统管理员, isAdmin)}>
              <button
                type="button"
                role="switch"
                aria-checked={r.系统管理员.on}
                aria-label={`${r.name} 系统管理员`}
                data-testid="member-sysadmin"
                // 拨不动用 aria-disabled 不用 disabled：原生 disabled 的按钮收不到悬停，说明就弹不出来
                className={`member-flag-btn member-sysadmin${r.系统管理员.on ? " is-on" : ""}${!isAdmin ? " is-readonly" : ""}`}
                aria-disabled={!isAdmin || 改不管设置中 !== null || !r.系统管理员.有线}
                onClick={() => { if (isAdmin && 改不管设置中 === null && r.系统管理员?.有线) void on系统管理员(r, !r.系统管理员.on); }}
              >
                {r.系统管理员.on ? <SafetyCertificateFilled /> : <SafetyCertificateOutlined />}
              </button>
            </Tooltip>
          )}
        {/* 「不管设置」只对总管理有意义（11-01 C1）：能改设置的人拨，别人只在勾上时看到标记。
            和系统管理员小盾牌一样做成角色标签旁的小图标：原来的「☐ 不管设置」勾选框占掉 84px，120 宽的角色列里总管的角色标签被挤没了 */}
        {/* 只给当前是系统管理员的人摆（不管设置只管系统管理员进不进设置；条线总管理本来就进不了） */}
        {r.系统管理员?.on && 企业版 && (isAdmin || r.不管设置) && (
          <Tooltip title={r.不管设置 ? `不管设置：进不了设置页、改不了后台设置，别的权限照旧${isAdmin ? "。点一下取消" : ""}` : "管设置。点一下设为「不管设置」：进不了设置页，别的权限照旧"}>
            <button
              type="button"
              role="switch"
              aria-checked={!!r.不管设置}
              aria-label={`${r.name} 不管设置`}
              data-testid="member-no-settings"
              className={`member-flag-btn member-no-settings${r.不管设置 ? " is-on" : ""}${!isAdmin ? " is-readonly" : ""}`}
              aria-disabled={!isAdmin || 改不管设置中 !== null}
              onClick={() => { if (isAdmin && 改不管设置中 === null) void on不管设置(r, !r.不管设置); }}
            >
              <SettingOutlined />
            </button>
          </Tooltip>
        )}
    </>
  );
  /** 「月上限点数」只在成员编辑弹窗里（8.2，总控定：不加列、不动其他列）：点数计量开着时服务端才下发 月上限，系统管理员才能改 */
  // 弹窗里把账号状态切到停用也要藏（停用成员不设月上限）：看表单里的当前值，没取到按在职
  const 表单在职 = Form.useWatch("active", form) as boolean | undefined;
  const 摆月上限 = isAdmin && !!editing && editing.active && 表单在职 !== false && editing.月上限 !== undefined;
  const columns: ColumnsType<Row> = [
    // 姓名这一列只放姓名（11-01 用户：「系统清除掉小字。只留姓名即可」）：权限只看「角色」那一栏，
    // 职位、登录名这些小字容易被误当成权限。登录名在编辑弹窗里看；职位数据不动，只是不显示
    {
      title: "姓名",
      dataIndex: "name",
      // 手机照旧：行尾动作带字（D09），操作列宽 44、姓名列让出 44；桌面两档见上面「列宽三档」
      width: 手机 ? 146 : 窄 ? 96 : 紧 ? (更紧 ? 98 : 飞书开 ? 102 : 92) : 124,
      render: (v) => <UserCell name={v} size={30} />,
    },
    按业务角色
      ? {
          title: <span data-set-id="member.col.role">角色</span>,
          key: "业务角色",
          width: 手机 ? 120 : 窄 ? 108 : 紧 ? (飞书开 ? 112 : 108) : 124,
          render: (_: unknown, r: Row) => (
            <div className="member-roles">
              {/* 角色标签一行，放不下「…」，悬停看全部（11-04 用户：待定第 5 点按优化来）；系统管理员、不管设置两个小图标不截 */}
              {/* 一个标签：第一个角色 + 「+N」，放不下标签自己带「…」（Tag 是 inline-block，外层的 text-overflow 管不到它），悬停看全部。
                  「+N」并进同一个标签：分开摆时窄格里第一个标签只剩半个字、连「…」都放不下 */}
              {/* 悬停全文走全站的 TruncTip（截了才浮、显示 title）；没截但有「+N」时浏览器原生提示也是全部角色 */}
              {(r.业务角色 ?? []).length > 0 && (
                <span className="member-roles-tags">
                  {/* 「+N」单独一格不截（11-23 审查：窄格里「渠道运营 +1」的「+1」被截掉，看不出还有别的角色），只截第一个角色名；
                      title 挂在两小格上不挂标签：TruncTip 量到截了的是角色名那格，浮出它的 title（全部角色），不和标签的原生提示叠两层 */}
                  <Tag color={业务角色色[r.业务角色![0]]} className="member-role-tag">
                    <span className="member-role-main" title={(r.业务角色 ?? []).map((x) => 角色名[x]).join("、")}>{角色名[r.业务角色![0]]}</span>
                    {r.业务角色!.length > 1 && <span className="member-role-more" title={(r.业务角色 ?? []).map((x) => 角色名[x]).join("、")}>+{r.业务角色!.length - 1}</span>}
                  </Tag>
                </span>
              )}
              {旗们(r)}
            </div>
          ),
        }
      : {
          title: "角色",
          dataIndex: "role",
          width: 90,
          render: (v: string) => (
            <Tag color={v === "ADMIN" ? "red" : v === "MANAGER" ? "blue" : "default"} style={{ margin: 0 }}>
              {ROLES.find((r) => r.value === v)?.label ?? v}
            </Tag>
          ),
        },
    // 1024 宽时设置页右边只剩约 490，两个次要的数先收起，1200 以上才出（10-27）
    { title: `负责${b.customer}`, dataIndex: "customerCount", width: 手机 ? 80 : 64, responsive: ["xl"] },
    users.some((u) => u.项目阶段)
      ? {
          // 只摆总数，点开看各阶段（10-30）：三个数挤一格在 1366 宽时折两行
          title: "项目数",
          key: "项目数",
          width: 手机 ? 72 : 52,
          render: (_: unknown, r: Row) => {
            const 总 = 三阶段.reduce((a, ph) => a + (r.项目阶段?.[ph] ?? 0), 0);
            const 待 = r.待认领 ?? 0;
            // 弹层里多一行「待认领 N」（不在这个总数里）：768–1199 宽看不到「待认领」那一列时也能看到
            return 总 || 待 ? (
              <Popover trigger="click" content={<span data-testid={`member-stages-${r.id}`}>{按阶段说(r.项目阶段 ?? {}) || "线索 0 · 商机 0 · 订单 0"}{待 ? <><br />待认领 {待}（不在总数里）</> : null}</span>}>
                <Read钮 aria-label={`${r.name} 的项目分阶段`} 本人={<Button type="link" size="small" style={{ padding: 0 }} aria-label={`${r.name} 的项目分阶段`}>{总}</Button>}>{总}</Read钮>
              </Popover>
            ) : 0;
          },
        }
      : { title: "商机数", dataIndex: "oppCount", width: 手机 ? 80 : 52 },
    ...(有待认领列 && (手机 || 屏.xl)
      ? [{ title: "待认领", key: "待认领", width: 手机 ? 72 : 52, render: (_: unknown, r: Row) => r.待认领 ?? 0 }]
      : []),
    {
      // 企业版：列头写「有效/无效」，格内「12/3」（不靠悬停：飞书手机网页没有悬停）；别的版本只一个「跟进数」。有这一列时宽度 80（手机 90；58 时表头「有效/无效」折行、格内 clamp-1 把「12/3」截掉；加宽 22 后各档合计仍 ≤ 646，在 1200 宽正文−8 = 652 以内，不用从别的列匀），没有时 52，1200 以下仍先收起
      title: 有无效列 ? "有效/无效" : "跟进数", dataIndex: "followCount", width: 手机 ? (有无效列 ? 90 : 80) : 有无效列 ? 80 : 52, responsive: [更紧 ? "xxl" : "xl"],
      render: (n: number, r: { 无效跟进数?: number }) => (r.无效跟进数 === undefined
        ? n
        : <span className="num member-follow-split" title={`有效 ${n} 条、无效 ${r.无效跟进数} 条`} data-testid="member-follow-split">{n}/{r.无效跟进数}</span>),
    },
    ...(飞书开 && (手机 || 屏.xl)
      ? [{
          // 已绑 / 未绑，未绑用弱提示色（.member-fs-off）；1200 以下和跟进数一样先收起（1024 整页放不下），筛选照旧能用；手机表本来就横滚，照出
          title: <span data-set-id="member.col.bind">飞书</span>,
          key: "飞书",
          width: 手机 ? 64 : 40,
          render: (_: unknown, r: Row) => (r.飞书已绑 ? <span className="member-fs-col">已绑</span> : <span className="member-fs-col member-fs-off" title="未绑：他收不到飞书通知">未绑</span>),
        }]
      : []),
    {
      title: <span data-set-id="member.col.status">状态</span>,
      dataIndex: "active",
      // 「已停用」标签内边距 4 时 50 宽，格子 64 − 8 = 56 放得下（11-23 审查：60 时 56 宽的标签伸出格子）
      width: 手机 ? 84 : 64,
      render: (v) => (
        <Tag color={v ? "success" : "default"} style={{ margin: 0 }}>
          {v ? "在职" : "已停用"}
        </Tag>
      ),
    },
    {
      title: "",
      key: "act",
      // 两个图标按钮（手机上各撑到 44，globals.css .row-act）；120 时 1366 宽下整张表比设置页宽，最右这列被截（10-30 交互规则 G）。
      // 手机宽（< md）两颗 44 加间距要 96、再加格子内边距放不下 96，伸出格子（11-17 手机排版闸门 2H）：手机上给 128，表本来就横滚
      // 设计语言 E4（D09）：「图标 + 字」（L-B 的 .row-act 款：蓝字、不带框），两颗 + 间距 + 格子内边距要 132，CI（Linux 字体）实测伸出 4px，给到 140；手机宽各撑到 44 高要 136
      // 窄屏只留字：两颗「编辑」「停用」各 38、触屏各撑到 44（.row-act），加间距和 4+4 内边距要 98；
      // 按下停用 / 恢复时转圈盖在字上、不加宽（globals.css），不会顶出格子。桌面「图标 + 字」各 60（转圈顶替图标，宽不变）+ 间距 + 内边距 130，给 132
      width: 手机 ? 136 : 窄 ? 98 : 132,
      // 行上不标红（10-30 交互规则 D）：停用要先清点、再在弹窗里确认，红色留给弹窗
      render: (_, r) =>
        !isAdmin && 能停(r) ? (
          <Button data-set-id="members.act.memberstab1"
            {...行钮("办离职", <StopOutlined />)}
            aria-label={`给 ${r.name} 办离职`}
            loading={清点中 === r.id}
            onClick={() => onDeactivate(r)}
          />
        ) : isAdmin ? (
          <Space size={2}>
            <Button data-set-id="members.act.memberstab2"
              {...行钮("编辑", <EditOutlined />)}
              aria-label={`编辑 ${r.name}`}
              onClick={() => {
                setEditing(r);
                setOpen(true);
              }}
            />
            {r.active ? (
              <WhyOff why={r.id === me.id && "不能停用自己"}><Button data-set-id="members.act.memberstab3"
                {...行钮("停用", <StopOutlined />)}
                aria-label={`停用成员 ${r.name}`}
                disabled={r.id === me.id}
                loading={清点中 === r.id}
                onClick={() => onDeactivate(r)}
              /></WhyOff>
            ) : (
              <Button data-set-id="members.act.memberstab4"
                {...行钮("恢复", <UndoOutlined />)}
                aria-label={`恢复成员 ${r.name}`}
                loading={恢复中 === r.id}
                disabled={恢复中 !== null}
                onClick={() => void 恢复它(r)}
              />
            )}
          </Space>
        ) : null,
    },
  ];

  const 摆表 = (行们: Row[], 要表头: boolean) => (
        <Table<Row> data-set-id="member.table"
          rowKey="id"
          className="member-table"
          rowSelection={能批量 ? {
            selectedRowKeys: 可见勾.filter((id) => 行们.some((u) => u.id === id)),
            onChange: (keys) => set勾了((旧) => [...旧.filter((id) => !行们.some((u) => u.id === id)), ...(keys as string[])]),
            getCheckboxProps: (r) => ({ disabled: !能停(r) }),
          } : undefined}
          size="middle"
          dataSource={行们}
          columns={columns}
          pagination={false}
          showHeader={要表头}
          // 按列宽排、窄了横滚：不给的话长名字按全长把姓名列撑到 400 多，整张表伸出设置页（排版闸门 10-28）。
          // 名字在 UserCell 里自带省略号和 title；xl 以下那两列不显示，不算进宽度
          tableLayout="fixed"
          scroll={{ x: columns.reduce((和, c) => (c.responsive && !屏[c.responsive[0] as "xl" | "xxl"] ? 和 : 和 + (Number(c.width) || 0)), 能批量 ? 32 : 0) }}
        />
  );

  return (
    <>
      {后果框}
      {提示条}
      {!isAdmin && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 14 }}
          title={下属可停用.length
            ? `只有${企业版 ? "负责设置的总管理" : "系统管理员"}可以新增成员；你可以给直属下属办离职。`
            : `只有${企业版 ? "负责设置的总管理" : "系统管理员"}可以新增或停用成员，你可以在此查看团队构成。`}
        />
      )}
      {isAdmin && (
        <Button data-set-id="member.add"
          type="primary"
          icon={<PlusOutlined />}
          style={{ marginBottom: 14 }}
          onClick={() => {
            setEditing(null);
            setOpen(true);
          }}
        >
          新增成员
        </Button>
      )}
      {组织 && <PostHandoverButton users={users} 组织={组织} />}
      {能批量 && !组织 && 可见勾.length > 0 && (
        <Button data-set-id="member.deactivate_bulk" danger icon={<StopOutlined />} style={{ marginBottom: 14, marginLeft: isAdmin ? 8 : 0 }} loading={清点中 === "批量"} onClick={() => void onBatchDeactivate()}>
          批量停用（{可见勾.length}）
        </Button>
      )}
      {飞书开 && (
        <div className="member-filter">
          <FilterSelect data-set-id="member.fs_filter"
            aria-label="飞书绑定筛选"
            className="member-filter-sel"
            placeholder="飞书：全部"
            allowClear
            value={飞书筛 || undefined}
            onChange={(v) => {
              const 新 = (v ?? "") as "" | "已绑" | "未绑";
              set飞书筛(新);
              // 换筛选：不在新结果里的勾选一并清掉（不留看不见的勾）
              set勾了((旧) => 旧.filter((id) => users.some((u) => u.id === id && (!新 || (新 === "已绑") === !!u.飞书已绑))));
            }}
            options={[{ value: "已绑", label: "飞书：已绑" }, { value: "未绑", label: "飞书：未绑" }]}
          />
        </div>
      )}
      {组织
        ? <MemberTree users={列表们} 组织={组织} 能停={能停} 飞书开={飞书开} 能批量={能批量} 清点中={清点中} 恢复中={恢复中} 旗们={旗们}
            编辑账号={isAdmin ? (r) => { setEditing(r); setOpen(true); } : undefined} 停用={onDeactivate} 恢复={(r) => void 恢复它(r)} 批量停用={(ids, 清) => void onBatchDeactivate(ids, 清)} />
        : 分组们
        ? 分组们.map((g, i) => (
            <section key={g.键} className="org-dept-group member-dept-group" data-testid={`member-dept-group-${g.键}`}>
              <h4 className="org-dept-h">{g.标题}<span>{g.行们.length} 人</span></h4>
              {摆表(g.行们, i === 0)}
            </section>
          ))
        : 摆表(列表们, true)}

      <Modal
        open={open}
        title={editing ? `编辑成员 · ${editing.name}` : "新增成员"}
        onCancel={() => setOpen(false)}
        onOk={onOk} confirmLoading={存着}
        okText="保存"
        cancelText="取消"
        width={560}
        destroyOnHidden
      >
        <Form form={form} layout="vertical" style={{ marginTop: 8 }}>
          <行 gutter={16}>
            <Col span={12}>
              <Form.Item name="name" label="姓名" rules={[{ required: true, message: "请填写姓名" }]}>
                <Input data-set-id="member.form.name" />
              </Form.Item>
            </Col>
            <Col span={12}>
              {/*
                两种部署，这一栏的含义不同：

                自部署版存的是**登录用户名**，不是邮箱——登录页填的就是它，
                既有账号是 admin / zhangsan / lisi。之前挂着 email 格式校验，
                导致管理员按既有惯例建「lisi」时被前端直接挡死。

                托管版存的是**邮箱**：那边登录校验的是控制面账号，账号按邮箱认，
                而且他忘了密码要用它收验证码——填用户名的话 /forgot 那条路对他是断的。
                建好之后不能改：它同时是控制面账号的标识，改一边不改另一边就对不上。

                两种都强制小写并在输入时归一，服务端登录也会 toLowerCase，
                否则填了 LiSi 会出现「我填的名字登不进去」。
              */}
              <Form.Item
                name="email"
                label={用邮箱登录 ? "登录邮箱" : "登录用户名"}
                normalize={(v?: string) => v?.trim().toLowerCase()}
                rules={
                  用邮箱登录
                    ? [
                        { required: true, message: "请填写邮箱" },
                        { type: "email" as const, message: "这个邮箱看起来不对" },
                      ]
                    : [
                        { required: true, message: "请填写登录用户名" },
                        {
                          // 编辑时登录名和打开弹窗时的原值一样（导入来的 xx@import.invalid）不校验格式；改了才校验。服务端同口径
                          validator: (_, v) => {
                            const s = typeof v === "string" ? v : "";
                            if (/^[a-z0-9._-]{2,32}$/.test(s)) return Promise.resolve();
                            if (editing?.id && s === (editing.email ?? "").trim().toLowerCase()) return Promise.resolve();
                            return Promise.reject(new Error("只能用小写字母、数字和 . _ -，长度 2–32 位"));
                          },
                        },
                      ]
                }
                extra={
                  用邮箱登录
                    ? editing?.id
                      ? "登录邮箱建好之后不能改"
                      : "他用它登录，也用它找回密码。建好之后不能改"
                    : "登录时输入的就是它，如 lisi"
                }
              >
                <Input data-set-id="member.form.login" placeholder={用邮箱登录 ? "如：lisi@qiming.com" : "如：lisi"} disabled={Boolean(用邮箱登录 && editing?.id)} />
              </Form.Item>
            </Col>
            <Col span={12}>
              {/* 按 E-384 恢复（11-01 曾隐藏）：职位只在这里改，个人资料里只读；可留空，最多 20 字 */}
              <Form.Item name="title" label="职位" rules={[{
                  // 编辑时值没动（飞书 / 钉钉同步来的超长职位）不报红；改了才限 20 字。服务端同口径
                  validator: (_, v) => {
                    const s = typeof v === "string" ? v : "";
                    if (s.length <= 20) return Promise.resolve();
                    if (editing && s.trim() === (editing.title ?? "").trim()) return Promise.resolve();
                    return Promise.reject(new Error("最多 20 个字"));
                  },
                }]}>
                <Input data-set-id="member.form.title" placeholder="如：销售、财务（可不填）" />
              </Form.Item>
            </Col>
            {/*
              企业版新增成员当场选业务角色（11-19：原来只有「账号权限」那一栏，没有销售教练可选，要建完再去组织架构里设）。
              选项、灰掉的规则和组织架构那一格是同一个 BizRoleSelect；服务端 saveUser 按同一个 角色组合问题 再挡一遍。
              编辑已有成员不在这里改角色：组织架构那一格还连着系统管理员标记、留一位系统管理员这些守卫，只留一处改
            */}
            {新建带角色 && (
              <Col span={24}>
                <Form.Item
                  name="业务角色"
                  label="业务角色"
                  extra={
                    <>
                      能做什么只看业务角色，可多选；销售教练可以兼别的角色（权限取并集）。部门、业务线、上级建好后在「组织架构」里设。不选 = 什么都做不了
                      {新建总管理 && (
                        <div className="member-director-note" role="note">
                          没设业务线的总管理就是系统管理员，能管设置。新建时还没设业务线，所以他建好就能管设置
                        </div>
                      )}
                    </>
                  }
                  rules={[{ validator: (_, v?: string[]) => { const 问题 = v?.length ? 角色组合问题(v) : null; return 问题 ? Promise.reject(new Error(问题)) : Promise.resolve(); } }]}
                >
                  <BizRoleSelect data-set-id="member.form.bizrole" aria-label="业务角色" placeholder="选业务角色（如销售成员、销售教练）" allowClear />
                </Form.Item>
              </Col>
            )}
            <Col span={12}>
              <Form.Item
                name="role"
                label={按业务角色 ? "账号权限" : "角色"}
                extra={
                  按业务角色
                    ? 新建带角色
                      ? "企业版这一栏不多给权限，能做什么只看上面的业务角色。"
                      : "能做什么只看业务角色（总管理、销售管理、销售教练……在「组织架构」里设）；没设业务角色的人什么都做不了。"
                    : "销售主管与销售目前使用相同业务权限；职位仅用于展示，管理权限由角色决定。"
                }
              >
                <Select data-set-id="member.form.role" options={ROLES.map((r) => ({ value: r.value, label: r.label }))} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                name="password"
                label={editing ? "重置密码（留空不改）" : "初始密码"}
                rules={editing ? [] : [{ required: true, message: "请设置初始密码" }, { min: 8, message: "至少 8 位" }]}
              >
                <Input.Password data-set-id="member.form.password" placeholder={editing ? "留空则不修改" : "至少 8 位"} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="active" label="账号状态" valuePropName="checked">
                <Switch data-set-id="member.form.active" checkedChildren="在职" unCheckedChildren="停用" />
              </Form.Item>
            </Col>
            {摆月上限 && (
              <Col span={12}>
                <Form.Item name="月上限" label="月上限点数" extra="空 = 不限（显示「—」）；本月用到上限，这位成员的 AI 请求会被挡">
                  <InputNumber data-set-id="member.form.credit_cap" min={1} max={1000000} precision={0} controls={false} placeholder="—" className="member-cap-num" aria-label="月上限点数" />
                </Form.Item>
              </Col>
            )}
          </行>
          {editing?.飞书已绑 && 刚解绑 !== editing.id && (
            <div className="member-feishu">
              <Typography.Text type="secondary">已绑定飞书：他用飞书登录会直接进这个账号。换了飞书号或绑错了人，解绑后下次按姓名重新认。</Typography.Text>
              {/* 解绑飞书（原型 st.member）：原来直接执行；改成原地确认，一行写明后果 */}
              <InlineConfirm
                问="解绑后他下次用飞书登录按姓名重新认"
                是="解绑"
                中性
                做={async () => {
                  set解绑中(true);
                  try {
                    const r = await 解绑飞书身份(editing.id);
                    if (!r.ok) { 就地.error(r.error); return r; }
                    set刚解绑(editing.id);
                    router.refresh();
                    return r;
                  } finally {
                    set解绑中(false);
                  }
                }}
              >
                <Button data-set-id="member.unbind_feishu" size="small" loading={解绑中}>解绑飞书</Button>
              </InlineConfirm>
            </div>
          )}
        </Form>
      </Modal>
    </>
  );
}

/**
 * 企业版停用对话框的正文（11-03 C4-4 / B7-2）：不选接手人、没有「放进公海」，照清点说清停用后名下原地不动、去哪交。
 * 别的版本停用对话框照原来（选接手人、当场转交）
 */
function OffboardNote({ names, 点 }: { names: string[]; 点: { 客户: number; 项目: number } }) {
  const b = useBusiness();
  const 谁 = names.length === 1 ? `「${names[0]}」` : "他们";
  return (
    <div style={{ marginTop: 12 }}>
      {names.length > 1 && (
        <Typography.Paragraph type="secondary" ellipsis={{ rows: 2 }} style={{ fontSize: 13, marginBottom: 8 }}>
          {names.map((n) => `「${n}」`).join("")}
        </Typography.Paragraph>
      )}
      <Typography.Paragraph style={{ fontSize: 13, marginBottom: 8 }}>
        停用后{谁}登录不了；名下 {点.客户} 位{b.customer}{点.项目 ? `、${点.项目} 个项目` : ""}，连同商机、没做完的待办、线索、渠道，原地不动（负责人还是 TA）。
      </Typography.Paragraph>
      <Typography.Paragraph type="secondary" style={{ fontSize: 13, marginBottom: 0 }}>
        之后由 TA 的直属上级或系统管理员在「项目 → 离职交接」里交给接手人；手上没解决的卡点先给直属上级。重新启用的话，没交走的还在 TA 名下。
      </Typography.Paragraph>
    </div>
  );
}
