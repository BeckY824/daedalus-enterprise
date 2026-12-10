"use client";

import { isFormValidationError } from "@/lib/form-validation";

import { useState } from "react";
import { Form, Input, Avatar } from "antd";
import SaveButton from "@/components/SaveButton";
import { Switch } from "antd";
import { avatarColor, initial, AVATAR_TEXT } from "@/lib/utils";
import { 改我的资料, 改我的接收设置 } from "./actions";
import { useDirtyMark } from "@/lib/settings-dirty";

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
export default function ProfileTab({ me, 接收设置 = null }: {
  me: { name: string; title: string; email: string };
  接收设置?: { 接收: boolean; 周末假日接收: boolean; 管理员暂停: boolean } | null;
}) {
  const [form] = Form.useForm();
  // 头像跟着输入实时变——改名之后它长什么样，当场就看得见
  const [预览, set预览] = useState(me.name);
  // 没改时不传 disabled（保存键仍可点，空名由校验拦住）；改过传 false，静默换版才登记未提交
  const 名 = Form.useWatch("name", form);
  const 改了 = 名 !== undefined && 名.trim() !== me.name;
  // 改了名字还没存：离开这一组（点左目录别的组、搜索跳走）先弹离开提示
  useDirtyMark("profile-name", 改了 ? 1 : 0);

  /** 保存（原型 st.profile）：按钮原地转圈 → ✓「已保存」，不弹顶部提示；没成的原因浮在按钮上 */
  async function 保存() {
    try {
      const v = await form.validateFields();
      return await 改我的资料({ name: v.name });
    } catch (error) {
      return { ok: false, error: isFormValidationError(error) ? "先把标红的格填好" : "保存失败，请刷新确认结果后重试" };
    }
  }

  return (
    <div className="set-body">
      <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 20 }}>
        <Avatar size={44} style={{ background: avatarColor(预览 || me.name), color: AVATAR_TEXT, fontSize: 15, fontWeight: 600, flex: "none" }}>
          {initial(预览 || me.name)}
        </Avatar>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 15, fontWeight: 600 }}>{预览 || me.name}</div>
          <div className="muted" style={{ fontSize: 13 }}>{me.email}</div>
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
        <Form.Item label="职位" extra="如需修改请联系系统管理员">
          <div className="profile-title-ro" data-testid="profile-title" style={me.title ? undefined : { color: "var(--text-muted)" }}>{me.title || "未填"}</div>
        </Form.Item>
        <Form.Item label="登录名" extra="登录用的就是它，建好之后不能改——它同时是账号的标识">
          <Input data-set-id="profile.login" value={me.email} disabled />
        </Form.Item>
        <SaveButton disabled={改了 ? false : undefined} 做={保存}>保存</SaveButton>
      </Form>
      {接收设置 && <ReceiveBlock 初值={接收设置} />}
    </div>
  );
}

/**
 * 接收设置·本人开关（E-1141 / T-0222，放在设置里、不放首页）：只有能接收线索的人有这一块。
 * 改一个存一个（开关即存）；存不上就拨回去并写原因。管理员暂停（回收次数满）时本人开着也不接收，这里写明，本人改不了。
 */
function ReceiveBlock({ 初值 }: { 初值: { 接收: boolean; 周末假日接收: boolean; 管理员暂停: boolean } }) {
  const [值, set值] = useState({ 接收: 初值.接收, 周末假日接收: 初值.周末假日接收 });
  const [忙, set忙] = useState(false);
  const [错, set错] = useState<string | null>(null);
  async function 拨(改: Partial<typeof 值>) {
    const 旧 = 值;
    set值({ ...值, ...改 });
    set忙(true);
    set错(null);
    try {
      const r = await 改我的接收设置(改);
      if (!r.ok) { set值(旧); set错(r.error); }
    } catch {
      set值(旧);
      set错("保存失败，请刷新确认结果后重试");
    } finally { set忙(false); }
  }
  return (
    <div data-testid="receive-block" data-set-find="接收设置" style={{ marginTop: 28, maxWidth: 380 }}>
      <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>接收设置</div>
      <div className="muted" style={{ fontSize: 13, marginBottom: 12 }}>关了以后，系统不再把新的线索、客户分给你（自动、指定、转给你都不分），你自己去公海领取也不行；手上已有的不动</div>
      {初值.管理员暂停 && (
        <div className="muted" data-testid="receive-admin-pause" style={{ fontSize: 13, marginBottom: 12 }}>你因回收次数已满被暂停接收，需上级或系统管理员确认恢复；暂停期间你自己的开关不起作用</div>
      )}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 12 }}>
        <span>接收新线索</span>
        <Switch data-set-id="profile.receive" data-testid="receive-main" checked={值.接收} disabled={忙} onChange={(v) => 拨({ 接收: v })} aria-label="接收新线索" />
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <span>周末、节假日也接收</span>
        <Switch data-set-id="profile.receive_weekend" data-testid="receive-weekend" checked={值.周末假日接收} disabled={忙 || !值.接收} onChange={(v) => 拨({ 周末假日接收: v })} aria-label="周末、节假日也接收" />
      </div>
      {错 && <div role="alert" data-testid="receive-error" style={{ color: "var(--danger, #cf1322)", fontSize: 13, marginTop: 8 }}>{错}</div>}
    </div>
  );
}
