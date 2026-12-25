"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Col, Form, Input, InputNumber, Select, Switch, Typography } from "antd";
import InlineConfirm from "@/components/InlineConfirm";
import { 跳到第一处 } from "@/lib/form-validation";
import { ROLES } from "@/lib/constants";
import { 角色组合问题 } from "@/lib/sync/dept-policy";
import type { useConsequence } from "@/components/ConsequenceDialog";
import type { useSettingsNote } from "../InlineNote";
import BizRoleSelect from "../BizRoleSelect";
import { useViewAs } from "@/components/ViewAsContext";
import { saveUser, 解绑飞书身份 } from "../actions";
import { 设成员月上限Action } from "../credit-cap-actions";
import type { Row } from "../MembersTab";

/** 成员账号那几项（姓名、登录名、职位、账号权限、密码、月上限、解绑飞书）：弹窗和右侧抽屉共用一份字段和一份保存 */
export type 账号环境 = {
  企业版: boolean;
  按业务角色: boolean;
  isAdmin: boolean;
  用邮箱登录: boolean;
  就地: ReturnType<typeof useSettingsNote>[0];
  问后果: ReturnType<typeof useConsequence>[0];
};

type 保存回应 = { 成了: (新id?: string) => void; 出错?: (话: string) => void; 静?: boolean };

const 归一 = (v: unknown) => (Array.isArray(v) ? v.join(",") : String(v ?? ""));

export function useMemberAccount(editing: Row | null, open: boolean, { 企业版, 按业务角色, isAdmin, 用邮箱登录, 就地, 问后果 }: 账号环境) {
  const router = useRouter();
  const [form] = Form.useForm();
  /** 企业版新增成员：当场选业务角色（编辑已有成员的角色走组织架构 设成员） */
  const 新建带角色 = 企业版 && 按业务角色 && !editing;
  // 账号状态切到停用也要藏月上限（停用成员不设月上限）：看表单里的当前值，没有这一项按在职
  const 表单在职 = Form.useWatch("active", form) as boolean | undefined;
  const 摆月上限 = isAdmin && !!editing && editing.active && 表单在职 !== false && editing.月上限 !== undefined;

  // 只在换了人时回填：刷新后 editing 换了对象，不能把没保存的改动冲掉
  const 人 = editing?.id;
  useEffect(() => {
    if (!open) return;
    if (editing) form.setFieldsValue({ ...editing, password: "" });
    else {
      form.resetFields();
      form.setFieldsValue({ role: "SALES", title: "销售", active: true });
    }
  }, [open, 人, form]); // eslint-disable-line react-hooks/exhaustive-deps

  /** 改了几项没存（抽屉底部的计数和离开提示用） */
  const 值 = Form.useWatch([], form) as Record<string, unknown> | undefined;
  const 初: Record<string, unknown> = editing ? { ...editing, password: "" } : { role: "SALES", title: "销售", active: true };
  const 改了 = Object.entries(值 ?? {}).filter(([k, v]) => 归一(v) !== 归一(初[k])).length;

  // 保存中不再收第二下：网慢、连着团队时连点几下会建出几条一样的（10-07 Sam 实测建出三条重复商机）
  const [存着, set存着] = useState(false);

  /** 「月上限点数」：值变了才调动作（空 = 清回不限）；没摆这一项（没开计量 / 非管理员）不动 */
  async function 存月上限(新: number | null | undefined, 报: (话: string) => void): Promise<boolean> {
    if (!摆月上限 || !editing) return true;
    const v = typeof 新 === "number" ? 新 : null;
    if (v === (editing.月上限 ?? null)) return true;
    const r = await 设成员月上限Action(editing.id, v);
    if (!r.ok) {
      报(`月上限没改成：${r.error}`);
      return false; // 没存上：只出错误提示，不关（其余字段已存，再点保存只会重试月上限）
    }
    return true;
  }

  async function 存({ 成了, 出错, 静 }: 保存回应) {
    const 报 = 出错 ?? ((话: string) => 就地.error(话));
    const v = await form.validateFields().catch(跳到第一处(form));
    if (!v) return;
    const { 月上限: 新月上限, ...其余 } = v as { 月上限?: number | null } & Record<string, unknown>;
    const 提交 = (force?: boolean) => saveUser({ id: editing?.id, active: editing?.active ?? true, ...其余, force } as Parameters<typeof saveUser>[0]);
    /** 账号已经存上：密码框清掉，之后（部门没存上）再点保存不会又重置一次 */
    const 清密码 = () => { if (editing) form.setFieldValue("password", ""); };
    const 好了 = (id?: string) => {
      清密码();
      if (!静) 就地.success(editing ? "已保存" : "成员已创建");
      router.refresh();
      成了(id);
    };

    const res = await 提交();
    if (res.ok) {
      清密码();
      if (!(await 存月上限(新月上限, 报))) {
        router.refresh();
        return;
      }
      好了((res as { id?: string }).id);
      return;
    }
    if ("error" in res) {
      报(res.error);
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
        清密码();
        if (!(await 存月上限(新月上限, 报))) {
          router.refresh();
          return { ok: true }; // 同名确认框里已建好；月上限的错误提示已出，编辑弹窗 / 抽屉不关
        }
        好了((again as { id?: string }).id);
        return { ok: true };
      },
    });
  }
  const 保存 = async (回应: 保存回应) => {
    if (存着) return;
    set存着(true);
    try {
      await 存(回应);
    } finally {
      set存着(false);
    }
  };
  return { form, 保存, 存着, 改了, 摆月上限, 新建带角色 };
}

/**
 * 字段本身。span：弹窗两列（12），抽屉一列（24）。
 * 带状态 = 弹窗里的账号状态开关；抽屉不摆，停用 / 恢复走抽屉底部的键
 */
export function MemberFields({ editing, 账号, 用邮箱登录, 按业务角色, span, 带状态 }: {
  editing: Row | null; 账号: ReturnType<typeof useMemberAccount>; 用邮箱登录: boolean; 按业务角色: boolean; span: 12 | 24; 带状态?: boolean;
}) {
  const { form, 摆月上限, 新建带角色 } = 账号;
  const 抽屉 = span === 24;
  /** 抽屉里改人时重置密码先是一颗按钮，点了才出输入框，仍随「保存」一起交 */
  const [重置开, set重置开] = useState(false);
  /**
   * 新增时选了总管理：提醒一句他建好就能管设置。系统管理员 = 总管理且没设业务线（或带标记），
   * 能管设置 = 系统管理员且没勾「不管设置」（lib/enterprise/org-core.ts 是系统管理员of / 能管设置of）；新建的人还没设业务线、不管设置默认关
   */
  const 选的角色 = Form.useWatch("业务角色", form) as string[] | undefined;
  const 新建总管理 = 新建带角色 && !!选的角色?.includes("director");
  const 账号权限 = (
    <Col span={span}>
      <Form.Item
        name="role"
        label={按业务角色 ? "账号权限" : "角色"}
        extra={
          按业务角色
            ? 新建带角色
              ? "企业版这一栏不多给权限，能做什么只看上面的业务角色。"
              : "能做什么只看业务角色；没设业务角色的人什么都做不了。"
            : "销售主管与销售目前使用相同业务权限；职位仅用于展示，管理权限由角色决定。"
        }
      >
        <Select data-set-id="member.form.role" options={ROLES.map((r) => ({ value: r.value, label: r.label }))} />
      </Form.Item>
    </Col>
  );
  return (
    <>
      <Col span={span}>
        <Form.Item name="name" label="姓名" rules={[{ required: true, message: "请填写姓名" }]}>
          <Input data-set-id="member.form.name" />
        </Form.Item>
      </Col>
      <Col span={span}>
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
                    // 编辑时登录名和打开时的原值一样（导入来的 xx@import.invalid）不校验格式；改了才校验。服务端同口径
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
      <Col span={span}>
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
        企业版新增成员当场选业务角色（11-19）。选项、灰掉的规则和组织架构那一格是同一个 BizRoleSelect；服务端 saveUser 按同一个 角色组合问题 再挡一遍。
        编辑已有成员不在这里改角色：组织架构那一格还连着系统管理员标记、留一位系统管理员这些守卫，只留一处改
      */}
      {新建带角色 && (
        <Col span={24}>
          <Form.Item
            name="业务角色"
            label="业务角色"
            extra={
              <>
                能做什么只看业务角色，可多选；销售教练可以兼别的角色（权限取并集）。{抽屉 ? "" : "部门、业务线、上级建好后在「组织架构」里设。"}不选 = 什么都做不了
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
      {账号权限}
      <Col span={span}>
        {抽屉 && editing && !重置开 ? (
          <Form.Item label="重置密码">
            <Button data-set-id="member.form.password" onClick={() => set重置开(true)}>重置密码</Button>
          </Form.Item>
        ) : (
        <Form.Item
          name="password"
          label={editing ? (抽屉 ? "重置密码" : "重置密码（留空不改）") : "初始密码"}
          rules={editing ? [] : [{ required: true, message: "请设置初始密码" }, { min: 8, message: "至少 8 位" }]}
        >
          <Input.Password data-set-id="member.form.password" autoComplete="new-password" placeholder={editing ? "留空则不修改" : "至少 8 位"} autoFocus={重置开} />
        </Form.Item>
        )}
      </Col>
      {带状态 && (
        <Col span={span}>
          <Form.Item name="active" label="账号状态" valuePropName="checked">
            <Switch data-set-id="member.form.active" checkedChildren="在职" unCheckedChildren="停用" />
          </Form.Item>
        </Col>
      )}
      {摆月上限 && (
        <Col span={span}>
          <Form.Item name="月上限" label="月上限点数" extra="空 = 不限（显示「—」）；本月用到上限，这位成员的 AI 请求会被挡">
            <InputNumber data-set-id="member.form.credit_cap" min={1} max={1000000} precision={0} controls={false} placeholder="—" className="member-cap-num" aria-label="月上限点数" />
          </Form.Item>
        </Col>
      )}
    </>
  );
}

/** 已绑飞书的成员：说明 + 就地确认解绑。解绑后这一块就收起（不改 editing，免得冲掉没保存的改动） */
export function MemberFeishu({ editing, 就地 }: { editing: Row | null; 就地: 账号环境["就地"] }) {
  const router = useRouter();
  const [解绑中, set解绑中] = useState(false);
  const [刚解绑, set刚解绑] = useState<string | null>(null);
  const 视图中 = useViewAs(); // 看别人时不摆解绑
  if (!editing?.飞书已绑 || 刚解绑 === editing.id) return null;
  return (
    <div className="member-feishu">
      <Typography.Text type="secondary">已绑定飞书：他用飞书登录会直接进这个账号。换了飞书号或绑错了人，解绑后下次按姓名重新认。</Typography.Text>
      {/* 解绑飞书（原型 st.member）：原来直接执行；改成原地确认，一行写明后果 */}
      {!视图中 && <InlineConfirm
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
      </InlineConfirm>}
    </div>
  );
}
