"use client";

import { useSaved, 存记 } from "@/lib/settings-draft";
import { isFormValidationError } from "@/lib/form-validation";

import { createContext, useContext, useState } from "react";
import { Form, Input, Avatar } from "antd";
import SaveButton from "@/components/SaveButton";
import { CardSave } from "@/components/settings/SaveBar";
import { avatarColor, initial, AVATAR_TEXT } from "@/lib/utils";
import { 改我的资料 } from "@/actions/member-admin-actions";
import ReceiveBlock, { type 接收档 } from "./ReceiveBlock";
import { IdeaKinds } from "../dashboard/HomeIdeas";
import MyAiUsage from "./MyAiUsage";
import McpKeyBlock from "./McpKeyBlock";
import type { 我的用量 } from "@/lib/enterprise/my-ai-usage";
import { useDirtyMark } from "@/lib/settings-dirty";

/** 看的人是不是系统管理员：由 SettingsBody 给（不经 SettingsView） */
const 系统管理员 = createContext(false);
export function 系统管理员提供({ 值, children }: { 值: boolean; children: React.ReactNode }) {
  return <系统管理员.Provider value={值}>{children}</系统管理员.Provider>;
}

/**
 * 个人资料：**你自己的名字和职位**。
 *
 * 这一栏 2026-09-17 才有。在那之前改名只存在于「团队成员 → 编辑成员」那个弹窗里，
 * 而那个弹窗只有管理员打得开——一个销售想把名字从邮箱前缀改成中文名，得去求管理员。
 * 名字不是权限，是称呼：它出现在左下角、每条跟进的署名、业绩榜上。
 *
 * **登录名不在这里改**，那是另一回事（它同时是控制面账号的标识，改一边不改另一边就登不进来）。
 * 头像也没有上传：颜色由名字算出来（lib/utils 的 avatarColor），改名就换色，不用管理一堆图片文件。
 */
export default function ProfileTab({ me, 接收设置 = null, 接收档 = null, AI用量 = null }: {
  /** 我的 AI 用量（T-0765）：null = 不是企业版，不摆；"读不出" = 这次读失败 */
  AI用量?: 我的用量 | "读不出" | null;
  接收档?: 接收档 | null;
  me: { name: string; title: string; email: string };
  接收设置?: { 接收: boolean; 周末假日接收: boolean; 管理员暂停: boolean } | null;
}) {
  const [form] = Form.useForm();
  const 是系统管理员 = useContext(系统管理员);
  // 导入时生成的内部占位邮箱（xx@import.invalid）不给人看，只显示登录名
  const 登录名 = me.email.replace(/@import\.invalid$/i, "");
  const 占位 = 登录名 !== me.email;
  // 头像跟着输入实时变——改名之后它长什么样，当场就看得见
  const [预览, set预览] = useState(me.name);
  // 没改时不传 disabled（保存键仍可点，空名由校验拦住）；改过传 false，静默换版才登记未提交
  const 名 = Form.useWatch("name", form);
  const [底, 记存] = useSaved(me.name);
  const 改了 = 名 !== undefined && 名.trim() !== 底;
  // 改了名字还没存：离开这一组（点左目录别的组、搜索跳走）先弹离开提示

  /** 保存（原型 st.profile）：按钮原地转圈 → ✓「已保存」，不弹顶部提示；没成的原因浮在按钮上 */
  async function 保存() {
    try {
      const v = await form.validateFields();
      return await 存记(() => 改我的资料({ name: v.name }), () => 记存(v.name.trim()));
    } catch (error) {
      return { ok: false, error: isFormValidationError(error) ? "先把标红的格填好" : "保存失败，请刷新确认结果后重试" };
    }
  }

  useDirtyMark("profile-name", 改了 ? 1 : 0, { 名: "个人资料", 存: () => 保存(), 弃: () => { form.setFieldsValue({ name: 底 }); set预览(底); } });

  return (
    <div className="set-body">
      <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 20 }}>
        <Avatar size={44} style={{ background: avatarColor(预览 || me.name), color: AVATAR_TEXT, fontSize: 15, fontWeight: 600, flex: "none" }}>
          {initial(预览 || me.name)}
        </Avatar>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 15, fontWeight: 600 }}>{预览 || me.name}</div>
          <div className="muted" style={{ fontSize: 13 }}>{登录名}</div>
        </div>
      </div>

      <Form form={form} layout="vertical" initialValues={{ name: me.name }} style={{ maxWidth: 380 }}>
        <Form.Item
          name="name"
          label="名字"
          extra="左栏、跟进署名、业绩榜上显示的就是它"
          rules={[
            { required: true, message: "名字不能为空" },
            { max: 20, message: "最多 20 个字" },
          ]}
        >
          <Input data-set-id="profile.name" onChange={(e) => set预览(e.target.value)} />
        </Form.Item>
        <Form.Item label="职位" extra={是系统管理员 ? undefined : "如需修改请联系系统管理员"}>
          <div className="profile-title-ro" data-testid="profile-title" style={me.title ? undefined : { color: "var(--text-muted)" }}>{me.title || "未填"}</div>
        </Form.Item>
        <Form.Item label="登录名" extra={占位 ? "账号的标识，建好之后不能改" : "登录用的就是它，建好之后不能改——它同时是账号的标识"}>
          <Input data-set-id="profile.login" value={登录名} disabled />
        </Form.Item>
        <CardSave><SaveButton disabled={改了 ? false : undefined} 做={保存}>保存</SaveButton></CardSave>
      </Form>
      <McpKeyBlock />
      {接收设置 && <ReceiveBlock 初值={接收设置} 档={接收档} />}
      <IdeaKinds />
      {AI用量 && <MyAiUsage 用量={AI用量} />}
    </div>
  );
}
