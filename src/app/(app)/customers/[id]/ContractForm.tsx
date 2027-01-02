"use client";

import DatePicker from "@/components/BusinessDatePicker";

import { isFormValidationError, 跳到第一处, 没填好话, 是没填好话 } from "@/lib/form-validation";

import { cloneElement, useEffect, useRef, useState, type ReactElement, type MouseEventHandler } from "react";
import { Modal, Form, InputNumber, Input, Checkbox, Space, Button } from "antd";
import SaveButton from "@/components/SaveButton";
import { useConsequence } from "@/components/ConsequenceDialog";
import { dayjs, fmtDate } from "@/lib/utils";
import { 金额 } from "@/lib/currency";
import CurrencySelect from "@/components/CurrencySelect";
import { saveContract, listContractLinks, type 签约联动, type 签约联动结果 } from "@/actions/customer-actions";
import { useBusiness } from "@/lib/business-client";
import { 外贸订单 } from "@/lib/business-config";
import { StageTag } from "@/components/ui";
import { 金额格式 } from "@/lib/money-input";
import { 聚焦首项 } from "@/lib/modal-focus";
import { useFormGuard } from "@/components/form-guard";
import { useFormReject, type 字段对照 } from "@/components/form-reject";

/** 服务端拒绝对到哪一格：只认开头几个字；对不上的（疑似重复没录、没权限）写在按钮上方 */
const 签约字段对照: 字段对照 = [
  [/^签约金额/, ["amount"]],
  [/^日期格式/, ["signedAt"]],
  [/^不认识这个币种/, ["currency"]],
];

type 可收尾 = Awaited<ReturnType<typeof listContractLinks>>;

/** 「签约已记录，同时：1 个商机标为赢单、完成 2 条计划」——做了什么就说什么，一样没做就不提 */
function 联动说法(r?: 签约联动结果, 订单 = false): string {
  if (!r) return "";
  const 句 = [
    r.赢单 ? `${r.赢单} 个商机${订单 ? "转为订单" : "标为赢单"}` : "",
    r.完成计划 ? `完成 ${r.完成计划} 条计划` : "",
    r.完成待办 ? `完成 ${r.完成待办} 条待办` : "",
  ].filter(Boolean);
  return 句.length ? `，同时：${句.join("、")}` : "";
}

export type ContractRow = {
  id: string;
  amount: number;
  /** 币种（2026-10-03）。老行没有就当人民币 */
  currency?: string;
  signedAt: string;
  remark: string | null;
};

/**
 * 从一个商机赢单时打开（2026-10-04 J-090，管道把卡片拖进「赢单成交」）：
 * 金额、币种带这个商机的，「同时标为赢单」只认它、不列这位客户别的商机——拖的是这一张卡，不能顺手把另外几单也标成赢单。
 * 它走 saveContract 的联动赢下来，所以签约和赢单是连着记的（删签约时能退回去，L-007）
 */
export type 赢的商机 = { id: string; name: string; amount: number; currency: string };

export default function ContractForm({
  open,
  customerId,
  editing,
  赢这一单,
  onClose,
}: {
  open: boolean;
  customerId: string;
  editing: ContractRow | null;
  赢这一单?: 赢的商机 | null;
  onClose: (saved: boolean) => void;
}) {
  if (!open) return null;
  return <Inner key={editing?.id ?? 赢这一单?.id ?? "new"} customerId={customerId} editing={editing} 赢这一单={editing ? null : 赢这一单 ?? null} onClose={onClose} />;
}

function Inner({
  customerId,
  editing,
  赢这一单,
  onClose,
}: {
  customerId: string;
  editing: ContractRow | null;
  赢这一单: 赢的商机 | null;
  onClose: (saved: boolean) => void;
}) {
  /** 疑似重复那一问：后果框（不用 antd modal.confirm） */
  const [问后果, 后果框] = useConsequence();
  /** 联动事项没读出来：就地写在框里（不弹顶部提示） */
  const [联动错, set联动错] = useState<string | null>(null);
  /** 存上了顺带办了哪些联动（赢了几个商机、完成几条计划）：对勾放着时在框里说一句 */
  const [成话, set成话] = useState<string | null>(null);
  const b = useBusiness();
  /**
   * 外贸模版：界面上把签约叫订单（2026-10-05 外贸客户建议），签约时间叫「订单确认时间」。
   * 订单号 / 付款方式 / 供应商那三格连同订单表 2026-10-29 删了，存的只有签约
   */
  const 订单 = 外贸订单(b);
  const [form] = Form.useForm();
  const 拒 = useFormReject(form, 签约字段对照);
  // DatePicker 不会把无效手输文本写入 Form；必须另存原文，不能把旧日期当成这次保存值。
  const 日期原文 = useRef<string | null>(null);
  const [日期框版本, set日期框版本] = useState(0);
  const [saving, setSaving] = useState(false);
  // 点外面不关、关前问一句、新建的草稿留在本机（2026-10-19 客户反馈，components/form-guard.tsx）
  const 守 = useFormGuard({
    open: true,
    form,
    草稿键: editing ? `编辑签约:${editing.id}` : `${订单 ? "新建订单" : "登记签约"}:${customerId}:${赢这一单?.id ?? ""}`,
    编辑: !!editing,
    关: () => onClose(false),
    忙: saving,
    afterOpenChange: 聚焦首项,
  });
  /*
    登记新签约时顺手收尾（2026-09-28 审查 S3）：这位客户进行中的商机默认勾「同时标为赢单」，
    没完成的计划和待办默认勾「一并完成」。人可以取消勾选，服务端只照勾选的做。
    编辑一笔旧签约不列——那不是「刚签下来」，牵动别的东西只会吓人一跳。
  */
  const [可收, set可收] = useState<可收尾 | null>(null);
  const [勾, set勾] = useState<签约联动>({ 赢单: [], 完成计划: [], 完成待办: [] });
  useEffect(() => {
    if (editing) return;
    let 还在 = true;
    void listContractLinks(customerId).then((r) => {
      if (!还在) return;
      // 从一个商机来的：只赢它，别的商机不列（见 赢的商机）；金额已经带好了，不再按勾选去加
      if (赢这一单) {
        set可收({ ...r, 商机: [] });
        set勾({ 赢单: [赢这一单.id], 完成计划: r.计划.map((x) => x.id), 完成待办: r.待办.map((x) => x.id) });
        return;
      }
      set可收(r);
      set勾({ 赢单: r.商机.map((x) => x.id), 完成计划: r.计划.map((x) => x.id), 完成待办: r.待办.map((x) => x.id) });
      带金额(r.商机.map((x) => x.id), r);
    }).catch(() => { if (还在) set联动错("联动事项读取失败，请关闭后重试"); });
    return () => { 还在 = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customerId, editing, 赢这一单]);
  /*
    勾着的商机金额之和先填进「签约金额」——多数时候签的就是那一单，不必再抄一遍。
    人自己动过金额或币种就不再跟着勾选变（同 lib/fill-untouched 的规矩：不覆盖手填）。
    币种跟着商机走；勾着的商机币种不一样（一单美元一单欧元）就不带——加起来是假数字，让人自己填。
  */
  // 不用 form.isFieldTouched：setFieldsValue 也会把格子记成「动过」，第一次带出之后就再也不跟了
  const 手填金额 = useRef(false);
  function 带金额(赢单: string[], r: 可收尾 | null = 可收) {
    if (!r || 手填金额.current) return;
    const 选中 = r.商机.filter((o) => 赢单.includes(o.id));
    const 币种 = [...new Set(选中.map((o) => o.currency))];
    if (币种.length > 1) {
      form.setFieldsValue({ amount: null });
      return;
    }
    const 和 = Math.round(选中.reduce((a, o) => a + o.amount, 0) * 100) / 100;
    form.setFieldsValue({ amount: 和 > 0 ? 和 : null, ...(币种[0] ? { currency: 币种[0] } : {}) });
  }
  const 有可收 = 可收 && 可收.商机.length + 可收.计划.length + 可收.待办.length > 0;

  async function submit(force: boolean) {
    // Picker 的失焦提交可能晚于保存按钮；有效手输日期也要先明确写回 Form。
    const text = 日期原文.current;
    if (text !== null && dayjs.utc(text, "YYYY-MM-DD", true).isValid()) form.setFieldValue("signedAt", dayjs(text));
    const v = await form.validateFields().catch((e) => { 跳到第一处(form)(e); throw e; });
    return saveContract({
      id: editing?.id,
      customerId,
      amount: v.amount,
      currency: v.currency,
      signedAt: v.signedAt.toDate(),
      remark: v.remark ?? null,
      force,
      ...(editing ? {} : { 联动: 勾 }),
    });
  }

  /**
   * 保存（原型 g.save）：保存中 / 已保存 / 没存上都在保存键里，不弹顶部提示。
   * 回 { ok:false, error } = 没存上，原因写在那一格下面或按钮上方（lib/form-reject）；对勾放完（SaveButton 的 成了）才关框。
   */
  const 存上了 = useRef(false);
  function 关或收尾() {
    if (存上了.current) onClose(true);
    else 守.要关();
  }
  async function 提交(): Promise<{ ok: boolean; error?: string }> {
    if (saving) return { ok: false, error: "正在保存，请稍等" };
    拒.清();
    const r = await 存一次();
    if (!r.ok && !是没填好话(r.error ?? "")) 拒.落(r.error);
    return r;
  }
  async function 存一次(): Promise<{ ok: boolean; error?: string }> {
    setSaving(true);
    try {
      const res = await submit(false);
      if (res.ok) {
        if (!editing) set成话(订单 ? `订单已建好${联动说法(res.联动, true)}` : `签约已记录${联动说法(res.联动)}`);
        守.存好了();
        存上了.current = true;
        return { ok: true };
      }
      if ("error" in res) return { ok: false, error: res.error };

      /**
       * 同学员 + 同金额 + 同一天，多半是两个人各录了一次同一笔。
       * 但续费和分期本来就可能同额同日，所以只确认、不硬拦。
       */
      const dup = res.duplicate;
      let 再存联动: 签约联动结果 | undefined;
      const 继续 = await 问后果({
        题: 订单 ? "这张订单可能已经录过了" : "这笔签约可能已经录过了",
        后果: [
          {
            标: "已有",
            话: <>该{b.customer}在 {dayjs(dup.signedAt).format("YYYY-MM-DD")} 已有一笔 <b>{金额(dup.amount, dup.currency)}</b> 的{订单 ? "订单" : "签约记录"}{dup.remark ? `（备注：${dup.remark}）` : ""}</>,
            级: "警",
          },
          { 标: "翻倍", 话: "如果是同一笔，重复录入会让业绩合计翻倍，请点取消", 级: "危" },
          { 标: "可继续", 话: "如果这是续费或分期的另一笔，可以继续录入" },
        ],
        是: "确实是另一笔，继续录入",
        危: false,
        // 再存没成（含断网抛错）：原因写在这个框里、框不关，可以在框里再点一次（后果框的规矩）
        做: async () => {
          const again = await submit(true).catch(() => null);
          if (!again) return { ok: false, error: "保存失败，请刷新确认结果后重试" };
          if (again.ok) { 再存联动 = again.联动; return { ok: true }; }
          return { ok: false, error: "error" in again ? again.error : "还是被当成重复了，请刷新确认后重试" };
        },
      });
      if (!继续) return { ok: false, error: "没录：可能和已有的一笔重复" };
      if (!editing) set成话(订单 ? `订单已建好${联动说法(再存联动, true)}` : `签约已记录${联动说法(再存联动)}`);
      守.存好了();
      存上了.current = true;
      return { ok: true };
    } catch (error) {
      if (isFormValidationError(error)) return { ok: false, error: 没填好话 };
      return { ok: false, error: "保存失败，请刷新确认结果后重试" };
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      {...守.弹窗}
      open
      title={订单 ? (editing ? "编辑订单" : 赢这一单 ? "转为订单" : "新建订单") : editing ? "编辑签约记录" : "登记签约"}
      onCancel={关或收尾}
      footer={[
        拒.总错行,
        <Button key="取消" onClick={关或收尾}>取消</Button>,
        <SaveButton key="存" 做={提交} 已保存={editing ? "已保存" : 订单 ? "订单已建好" : "签约已记录"} 没保存="没存上" 原因在别处={(因) => 拒.原因在别处(因) || 是没填好话(因)} 成了={() => { if (存上了.current) onClose(true); }}>保存</SaveButton>,
      ]}
      destroyOnHidden
    >
      {后果框}
      {联动错 && <div className="csq-err" role="alert">{联动错}</div>}
      {成话 && <div className="rec-plan-said" role="status">{成话}</div>}
      {守.提示}
      <Form
        form={form}
        layout="vertical"
        onValuesChange={(改) => { 拒.清(改); 守.改了(); }}
        onInputCapture={e => {
          if (!(e.target instanceof HTMLInputElement) || e.target.id !== "signedAt") return;
          日期原文.current = e.target.value;
        }}
        style={{ marginTop: 8 }}
        initialValues={
          editing
            ? { amount: editing.amount, currency: editing.currency ?? "CNY", signedAt: dayjs(editing.signedAt), remark: editing.remark }
            : 赢这一单
              ? { signedAt: dayjs(), currency: 赢这一单.currency, amount: 赢这一单.amount > 0 ? 赢这一单.amount : undefined, remark: 订单 ? `商机「${赢这一单.name}」转为订单` : `商机「${赢这一单.name}」赢单时登记` }
              : { signedAt: dayjs(), currency: b.currency }
        }
      >
        {赢这一单 && (
          <div className="muted" style={{ marginBottom: 12, lineHeight: "var(--lh-loose)" }}>
            {订单
              ? <>「{赢这一单.name}」转为订单。金额和币种从商机带过来了。</>
              : <>「{赢这一单.name}」标为赢单。登记一笔签约，业绩才算得进去；不登记就点取消，商机照样是赢单。</>}
          </div>
        )}
        {/* 币种 + 金额一格（2026-10-03）。label 不再写「（元）」：币种在左边那个框里 */}
        <Form.Item label={订单 ? "订单金额" : "签约金额"} required>
          <Space.Compact style={{ width: "100%" }}>
            <Form.Item name="currency" noStyle>
              <CurrencySelect onChange={() => { 手填金额.current = true; }} />
            </Form.Item>
            <Form.Item name="amount" noStyle rules={[{ required: true, message: 订单 ? "请输入订单金额" : "请输入签约金额" }, { type: "number", min: 0, message: "金额不能为负数" }]}>
              {/* 和商机金额同一个坑：parser 把空串读成 0，清空后再敲会多出一个 0（见 lib/money-input.ts） */}
              <InputNumber<number>
                style={{ width: "100%" }}
                step={1000}
                placeholder="如 19,800"
                formatter={金额格式}
                aria-label={订单 ? "订单金额" : "签约金额"}
                onChange={() => { 手填金额.current = true; }}
              />
            </Form.Item>
          </Space.Compact>
        </Form.Item>
        <Form.Item label={订单 ? "订单确认时间" : "签约时间"} name="signedAt" extra={!editing ? (订单 ? "回填订单确认时间只影响订单金额报表；同时转为订单的商机，其转化时间记录本次操作时间。" : "回填签约日期只影响签约报表；同时标为赢单时，赢单时间记录本次操作时间。") : undefined} rules={[
          { required: true, message: 订单 ? "请选择订单确认时间" : "请选择签约时间" },
          { validator: (_, value) => {
            const text = 日期原文.current;
            if (text !== null && !dayjs.utc(text, "YYYY-MM-DD", true).isValid()) return Promise.reject(new Error("请输入有效日期（YYYY-MM-DD）"));
            return !value || value.isValid() ? Promise.resolve() : Promise.reject(new Error("请输入有效日期（YYYY-MM-DD）"));
          } },
        ]}>
          <DatePicker key={日期框版本} style={{ width: "100%" }} format="YYYY-MM-DD" preserveInvalidOnBlur
            onChange={() => { 日期原文.current = null; }}
            cellRender={(date, info) => {
              if (info.type !== "date" || !dayjs.isDayjs(date)) return info.originNode;
              const node = info.originNode as ReactElement<{ onClick?: MouseEventHandler<HTMLElement> }>;
              return cloneElement(node, { onClick: event => {
                node.props.onClick?.(event);
                // 重选原日期不会触发 Picker.onChange；明确选择后重建输入，解除保留的无效文本。
                if (日期原文.current !== null && !dayjs.utc(日期原文.current, "YYYY-MM-DD", true).isValid()) {
                  日期原文.current = null;
                  form.setFieldValue("signedAt", date.startOf("day"));
                  set日期框版本(v => v + 1);
                }
              } });
            }}
          />
        </Form.Item>
        {/* 备注的提示按这一套是做什么的说（2026-10-05：通用模版原来还写着教培的「课程内容」） */}
        <Form.Item label="备注" name="remark" extra={b.template === "trade" ? "贸易条款、付款方式、供应商、交期、包装唛头等" : b.fields.school === "院校" ? "课程内容、付款方式、分期安排等" : "产品 / 服务内容、付款方式、分期安排等"}>
          <Input.TextArea rows={3} placeholder="选填" />
        </Form.Item>
        {有可收 && (
          <div className="contract-links">
            {可收.商机.length > 0 && (
              <div className="contract-links-g">
                <div className="contract-links-t">{订单 ? "同时标为已转订单" : "同时标为赢单"}</div>
                <Checkbox.Group
                  value={勾.赢单}
                  onChange={(v) => { 拒.清(); set勾({ ...勾, 赢单: v as string[] }); 带金额(v as string[]); }}
                  options={可收.商机.map((o) => ({
                    value: o.id,
                    label: (
                      <span className="contract-links-i">
                        <span>{o.name}</span>
                        <StageTag stage={o.stage} />
                        <span className="contract-links-m">{金额(o.amount, o.currency)}</span>
                      </span>
                    ),
                  }))}
                />
              </div>
            )}
            {可收.计划.length + 可收.待办.length > 0 && (
              <div className="contract-links-g">
                <div className="contract-links-t">没做完的计划和待办，一并完成</div>
                <Checkbox.Group
                  value={[...勾.完成计划, ...勾.完成待办]}
                  onChange={(v) => {
                    拒.清();
                    const 选 = new Set(v as string[]);
                    set勾({ ...勾, 完成计划: 可收.计划.filter((x) => 选.has(x.id)).map((x) => x.id), 完成待办: 可收.待办.filter((x) => 选.has(x.id)).map((x) => x.id) });
                  }}
                  options={[
                    ...可收.计划.map((x) => ({
                      value: x.id,
                      label: <span className="contract-links-i"><span>计划 · {x.subject}</span><span className="contract-links-m">{fmtDate(x.plannedAt)}</span></span>,
                    })),
                    ...可收.待办.map((x) => ({
                      value: x.id,
                      label: <span className="contract-links-i"><span>待办 · {x.title}</span>{x.dueAt && <span className="contract-links-m">{fmtDate(x.dueAt)}</span>}</span>,
                    })),
                  ]}
                />
              </div>
            )}
          </div>
        )}
      </Form>
    </Modal>
  );
}
