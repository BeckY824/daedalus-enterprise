"use client";

import { Form, Input } from "antd";
import SaveButton from "@/components/SaveButton";
import { isFormValidationError } from "@/lib/form-validation";
import { changeMyPassword } from "@/actions/member-admin-actions";

/** 设置 · 登录与密码：改自己的密码 */
export default function PasswordTab() {
  const [pwdForm] = Form.useForm();
  // 三格都空时不传 disabled（保存键仍可点）；写过任一格传 false，焦点离开后静默换版不丢掉密码
  const 改了 = [Form.useWatch("oldPwd", pwdForm), Form.useWatch("newPwd", pwdForm), Form.useWatch("confirm", pwdForm)].some((x) => typeof x === "string" && x.length > 0);

  return (
    <div style={{ paddingTop: 8 }}>
      <Form
        form={pwdForm}
        layout="vertical"
        style={{ maxWidth: 380 }}
      >
        <Form.Item name="oldPwd" label="原密码" rules={[{ required: true, message: "请输入原密码" }]}>
          <Input.Password data-set-id="password.old" />
        </Form.Item>
        <Form.Item
          name="newPwd"
          label="新密码"
          rules={[
            { required: true, message: "请输入新密码" },
            { min: 8, message: "至少 8 位" },
          ]}
        >
          <Input.Password data-set-id="password.new" />
        </Form.Item>
        <Form.Item
          name="confirm"
          label="确认新密码"
          dependencies={["newPwd"]}
          rules={[
            { required: true, message: "请再次输入新密码" },
            ({ getFieldValue }) => ({
              validator: (_, v) =>
                !v || getFieldValue("newPwd") === v
                  ? Promise.resolve()
                  : Promise.reject(new Error("两次输入不一致")),
            }),
          ]}
        >
          <Input.Password data-set-id="password.confirm" />
        </Form.Item>
        {/* 原型 st.pwd：写明保存后其他设备会退出（企业版改密码也会让别处下线，actions.ts changeMyPassword）；按钮内转圈防连点、成没成写在按钮上 */}
        <p className="set-pwd-note">保存后，你在其他浏览器和设备上的登录会退出，要用新密码重新登录。</p>
        <SaveButton
          disabled={改了 ? false : undefined}
          已保存="密码已更新"
          做={async () => {
            try {
              const v = await pwdForm.validateFields();
              const res = await changeMyPassword(v.oldPwd, v.newPwd);
              if (res.ok) pwdForm.resetFields();
              return res;
            } catch (error) {
              return { ok: false, error: isFormValidationError(error) ? "先把标红的格填好" : "没保存上，请稍后再试" };
            }
          }}
        >
          保存
        </SaveButton>
      </Form>
    </div>
  );
}
