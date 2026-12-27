"use client";

/**
 * 记跟进大表单上「沟通须有联系人」的两个动作（T-0727）：存的时候服务端回清单，键上方摆联系人和「记为项目进程」。
 * 表单里写的字不动；点联系人 = 带上他再存一次，记进程 = 标题、正文、下一步计划一起记进项目进程。
 */
import { App, Form, type FormInstance } from "antd";
import FollowContactAsk, { useContactAsk } from "@/components/FollowContactAsk";
import { 已记进程话, 带录音话, 进程正文 } from "@/lib/enterprise/follow-contact-gate-words";
import { 读联系人闸 } from "@/lib/enterprise/follow-contact-actions";

export function useContactAskBox(a: {
  form: FormInstance;
  /** 客户页上定死的客户；没给 = 读表单里挑的那位 */
  给定客户?: string;
  /** 带上联系人再存一次（存成了的收尾也在里面） */
  再存: () => Promise<unknown>;
  记了进程: () => void;
  带录音: boolean;
  /** 卡点那一块不在表单里，拼成字交进来 */
  卡点?: string;
  提交号?: (内容: unknown) => string;
}) {
  const { message } = App.useApp();
  // 客户、项目、类型一变，清单由 useContactAsk 撤掉重取
  const 客 = Form.useWatch("customerId", { form: a.form, preserve: true }) as string | undefined;
  const 项目id = Form.useWatch("projectId", { form: a.form, preserve: true }) as string | undefined;
  const 类型 = Form.useWatch("type", { form: a.form, preserve: true }) as string | undefined;
  const 问 = useContactAsk({ customerId: a.给定客户 ?? 客, projectId: 项目id, type: 类型, 取: 读联系人闸 });
  const 正文 = () => {
    const v = a.form.getFieldsValue(true);
    return 进程正文([v.title, v.content].map((x) => (x ?? "").trim()).filter(Boolean).join("\n"), { 下一步: v.下一步, 下一步时间: v.下一步 ? v.下一步时间?.format?.("YYYY-MM-DD HH:mm") : null, 卡点: a.卡点 });
  };
  return {
    清: 问.清,
    起: 问.起,
    收: 问.收,
    /** 点了联系人 / 记进程还没回来：表单整张锁住 */
    忙: !!问.忙,
    框: 问.缺 && (
      <div key="缺联系人" className="fca-box">
        <FollowContactAsk
          问={问}
          拦进程={a.带录音 ? 带录音话 : undefined}
          customerId={a.给定客户 ?? 客 ?? ""}
          content={正文}
          提交号={a.提交号}
          occurredAt={() => a.form.getFieldValue("occurredAt")?.toISOString()}
          onPick={(contactId) => { a.form.setFieldsValue({ contactId }); return a.再存(); }}
          onNoted={() => { 问.清(); message.success(已记进程话); a.记了进程(); }}
        />
        {问.缺.项目们.length > 0 && <div className="fm-help">记为项目进程只记文字（下一步、卡点写进正文，项目的下一步时间不改）；截图、录音、待办和计划不随它保存</div>}
      </div>
    ),
  };
}
