"use client";

import { 下一步选择器属性 } from "@/lib/project-core/next-step-picker";
import { 选择器取值 } from "@/lib/project-core/next-step-time";
import { useEffect, useRef, useState } from "react";
import AfterSaleLockTag from "@/components/AfterSaleLockTag";
import DatePicker from "@/components/BusinessDatePicker";
import { Select, Input, Tag, Checkbox } from "antd";
import AmountTextInput from "@/components/AmountTextInput";
import { FOLLOW_TYPES } from "@/lib/constants";
import FollowMeaningLine from "@/components/FollowMeaningLine"; import { 删除录音话, 退回项目录音话 } from "@/lib/enterprise/rec-pending-words"; import NeedPhoneHint from "./NeedPhoneHint";
import { useFollowJudge } from "@/components/useFollowJudge";
import { useSameCustomerCopy } from "@/components/useSameCustomerCopy";
import { 读项目客户上一条 } from "@/app/(app)/projects/actions";
import { 币种符号 } from "@/lib/currency";
import { dayjs } from "@/lib/utils";
import { 卡点类型们, 影响等级们, 原因最多, 清原因们 } from "@/lib/project-core/blocker-rules";
import { 性别们 } from "@/lib/enterprise/customer-v2";
import ReasonWrite from "@/components/ReasonWrite";
import { 手写设定 } from "@/components/ReasonWriteGate";
import { 手写来源, 卡上摆, 能判, 联系人可改, 跨阶段提醒, 并进描述, type 项目卡 } from "@/lib/agent/project-proposals";
import { 叫停话, 清取消金额话, 留下待核话 } from "@/lib/project/finance-board/states";

/**
 * 全页面 AI 的项目类建议卡（project-proposals.ts）在卡片上的那几格。
 *
 * 同名的不止一个时卡上先列候选，人挑一个（挑了把那一个的 补 —— 工具按它算好的落点、验证步、现值 —— 合进卡里）；
 * 挑之前「确认」是灰的（项目卡缺 → 「选哪一个」）。
 * 删除类的只摆名字，不给改；落库时 apply-project.ts 照库里重新认一遍，卡上的值只当人确认过的意图。
 */
/** 日期 + 钟点两段并排，比纯日期宽（F-062） */
const 带钟点宽 = { width: 170 };

export default function ProjectProposalFields({ draft, setDraft, 没存上 }: { draft: 项目卡; setDraft: (p: 项目卡) => void; 没存上?: string | null }) {
  const 候 = draft.候选 ?? [];
  const 日 = (v: string) => (v ? dayjs(v) : null);
  const 摆 = 卡上摆(draft); // 看情况才摆的格：和「还差什么」、回给模型的「已填好」同一处判断
  const 设 = (patch: Record<string, unknown>) => setDraft({ ...draft, ...patch } as 项目卡);
  // 无意义沟通（F-052）：记沟通的卡自己取一次开关（关着时那一行改说「不算有效沟通」）；别的卡不取
  const 判定 = useFollowJudge(draft.kind === "project_followup");
  // E-843：状态条与固化逐字一致——这张卡只有项目 id，停顿后按项目问服务端布尔「和同客户上一条一字不差吗」（同口径）；量的是交上去的那段
  const 复制 = useSameCustomerCopy(读项目客户上一条, draft.targetId, draft.kind === "project_followup" ? 并进描述(draft.content, draft.卡点描述) : null, draft.kind === "project_followup");

  return (
    <>
      {候.length > 0 && (
        <F label={draft.targetId ? "选的是" : "选哪一个"} block>
          {/* 长项目名 / 客户名：框和下拉里都一行「…」，悬停看全文（原生 title；11-04 全站一行规矩）。不再定 260 最小宽，窄屏不把卡撑宽 */}
          <Select
            size="small"
            className="prop-pick"
            aria-label="选哪一个项目"
            placeholder={`对上 ${候.length} 个，挑一个`}
            value={draft.targetId || undefined}
            options={候.map((c) => { const 叫 = c.说明 ? `${c.名}（${c.说明}）` : c.名; return { value: c.id, label: 叫, title: 叫 }; })}
            onChange={(id) => {
              const c = 候.find((x) => x.id === id);
              if (c) setDraft({ ...draft, targetId: c.id, targetName: c.名, ...(c.补 ?? {}) } as 项目卡);
            }}
          />
        </F>
      )}

      {draft.kind === "project_node" && (
        <>
          <F label="去哪一步">
            <span className="prop-f-v fulltext">{draft.到 ? `${draft.到.phase} · ${draft.到.node}${draft.到.result ? ` · ${draft.到.result}` : ""}` : draft.目标 || "—"}</span>
          </F>
          {draft.清取消金额 && <span className="prop-f-warn" data-testid="prop-cancel-clear">会清掉：{清取消金额话}</span>}
          {/* 跨阶段退不回去：卡本来就要人点确认，这里只把后果写上 */}
          {跨阶段提醒(draft) && <span className="prop-f-warn" data-testid="prop-cross-phase">{跨阶段提醒(draft)}</span>}
          {摆.has("异常类别") && (
            <F label="异常类别">
              <Select
                size="small"
                style={{ width: 200 }}
                value={draft.异常类别 || undefined}
                placeholder="选一类"
                options={(draft.异常类别们 ?? []).map((v) => ({ value: v, label: v }))}
                onChange={(v) => 设({ 异常类别: v })}
              />
              {draft.留下待核类别?.includes(draft.异常类别) && <span role="note" className="prop-f-v muted">{留下待核话}</span>}
              {!!draft.叫停批数 && draft.叫停类别?.includes(draft.异常类别) && <span role="note" className="prop-f-v muted">{叫停话(draft.叫停批数)}</span>}
            </F>
          )}
          {摆.has("签约日期") && (
            <F label="签约日期">
              <DatePicker size="small" format="YYYY-MM-DD" aria-label="签约日期" placeholder="必填，不能是未来" disabledDate={(x) => x.isAfter(dayjs(), "day")} value={日(draft.签约日期 ?? "")} onChange={(d) => 设({ 签约日期: d ? d.format("YYYY-MM-DD") : "" })} />
              {!draft.签约日期 && <span className="prop-f-warn" data-testid="prop-sign-date-miss">推进到订单要先填签约日期，填了才能确认</span>}
            </F>
          )}
          {摆.has("原因") && (手写来源(draft) ? (
            <ReasonWrite 填写={手写设定(draft.手写门槛!, 手写来源(draft)!, "原因", null)} 写={draft.原因} on写={(v) => 设({ 原因: v })} />
          ) : (
            <F label="原因" block>
              <Input.TextArea size="small" autoSize={{ minRows: 1, maxRows: 4 }} value={draft.原因} onChange={(e) => 设({ 原因: e.target.value })} />
            </F>
          ))}
        </>
      )}

      {draft.kind === "project_followup" && (
        <>
          <F label="方式">
            <Select
              size="small"
              style={{ width: 140 }}
              value={draft.type}
              options={FOLLOW_TYPES.filter((t) => t.value !== "TASK" && t.value !== "REMIND").map((t) => ({ value: t.value, label: t.label }))}
              onChange={(v) => 设({ type: v })}
            />{draft.type === "WHATSAPP" && <NeedPhoneHint 话={没存上} projectId={draft.targetId} />}
          </F>
          <F label="内容" block>
            {/* 无意义沟通（F-052）：内容下面边改边说一行（判定这张卡自己取、一页共用一份，没取到按默认），判为无意义的服务端不存 */}
            <div className="prop-f-stack">
              <Input.TextArea size="small" autoSize={{ minRows: 2, maxRows: 8 }} value={draft.content} onChange={(e) => 设({ content: e.target.value })} />
              {/* 量的和卡上拦截、服务端同一段：旧卡的卡点描述并进内容后再判（11-26 审查建议） */}
              <FollowMeaningLine 内容={并进描述(draft.content, draft.卡点描述)} 类型={draft.type} 判定={判定} 说结果 复制={复制} />
            </div>
          </F>
          {/* 售后回访（11-25）：交付结清的项目，锁着的标记，不摆下一步 */}
          {draft.售后回访 && <F label="标记"><AfterSaleLockTag /></F>}
          {/* 组员记（11-19 客户答复）：下一步归负责人，组员的卡不摆这两格 */}
          {摆.has("下一步") && (
            <>
              <F label="下一步计划">
                <Input size="small" style={{ width: 240 }} value={draft.下一步} onChange={(e) => 设({ 下一步: e.target.value })} />
              </F>
              <F label={draft.要时间 ? "下一步时间" : "下一步时间（可不填）"}>
                <DatePicker size="small" aria-label="下一步时间" {...下一步选择器属性()} style={带钟点宽} value={日(选择器取值(draft.下一步时间) ?? "")} onChange={(d) => 设({ 下一步时间: d ? d.format("YYYY-MM-DD HH:mm") : "" })} />
              </F>
            </>
          )}
          {摆.has("卡点") && (
            <>
              <F label="卡点类型">
                <Select size="small" style={{ width: 140 }} value={draft.卡点类型 || undefined} placeholder="选" options={卡点类型们.filter((t) => t !== "暂无卡点").map((v) => ({ value: v, label: v }))} onChange={(v) => 设({ 卡点类型: v })} />
              </F>
              <F label="影响">
                <Select size="small" style={{ width: 140 }} value={draft.影响等级 || undefined} placeholder="可不填" allowClear options={影响等级们.map((v) => ({ value: v, label: v }))} onChange={(v) => 设({ 影响等级: v ?? "" })} />
              </F>
              {/* 11-19：标题、卡点描述去掉；阻碍原因必填，能选也能直接打字新增（同项目页 原因选择） */}
              <F label="阻碍原因" block>
                <Select
                  size="small" mode="tags" aria-label="阻碍原因" maxCount={原因最多}
                  placeholder="选或直接打字新增" value={draft.阻碍原因 ?? []}
                  options={(draft.原因可选们 ?? []).map((v) => ({ value: v, label: v }))}
                  onChange={(v: string[]) => 设({ 阻碍原因: 清原因们(v) })}
                  // 不在设置字典里的（AI 写的新名字、人现打的）标出来：确认后进「待审核」
                  tagRender={({ label, value, closable, onClose }) => {
                    const 新 = !!draft.原因可选们 && !draft.原因可选们.includes(String(value));
                    return (
                      <Tag closable={closable} onClose={onClose} color={新 ? "warning" : undefined} onMouseDown={(e) => e.preventDefault()}>
                        {label}{新 ? "（新增·待审核）" : ""}
                      </Tag>
                    );
                  }}
                />
              </F>
              {/* 11-19 前出的旧卡带着「卡点描述」：不丢，确认时接在沟通内容后面（apply-project.ts 并进沟通内容） */}
              {!!draft.卡点描述?.trim() && !draft.content.includes(draft.卡点描述.trim()) && (
                <F label="卡点描述" block>
                  <span>{draft.卡点描述}（确认时接在沟通内容后面）</span>
                </F>
              )}
            </>
          )}
        </>
      )}

      {draft.kind === "blocker_resolve" && draft.最后一个 === false && (
        <F label="处理说明（选填）" block>
          <Input.TextArea size="small" autoSize={{ minRows: 1, maxRows: 4 }} value={draft.result} onChange={(e) => 设({ result: e.target.value })} />
        </F>
      )}

      {draft.kind === "blocker_resolve" && draft.最后一个 !== false && (
        <>
          <F label="解决方案" block>
            <Input.TextArea size="small" autoSize={{ minRows: 1, maxRows: 4 }} value={draft.solution} onChange={(e) => 设({ solution: e.target.value })} />
          </F>
          <F label="解决结果" block>
            <Input.TextArea size="small" autoSize={{ minRows: 1, maxRows: 4 }} value={draft.result} onChange={(e) => 设({ result: e.target.value })} />
          </F>
        </>
      )}

      {draft.kind === "payment_add" && (
        <>
          <F label="金额">
            <AmountTextInput aria-label="金额" prefix={币种符号(draft.currency)} currency={draft.currency} value={draft.amount} onChange={(n) => 设({ amount: n })} />
          </F>
          <F label="回款时间">
            <DatePicker size="small" format="YYYY-MM-DD" value={日(draft.paidAt)} onChange={(d) => 设({ paidAt: d ? d.format("YYYY-MM-DD") : "" })} />
          </F>
        </>
      )}

      {draft.kind === "lead_verify" && (
        <>
          <F label="这一步">
            <span>{draft.步 || "—"}</span>
          </F>
          {draft.步 && (
            <F label="判定">
              <Select size="small" style={{ width: 140 }} value={draft.判 || undefined} placeholder="选" options={能判(draft.步, draft.隐藏培育).map((v) => ({ value: v, label: v }))} onChange={(v) => 设({ 判: v })} />
            </F>
          )}
          {摆.has("无效原因") && (draft.手写门槛 ? (
            <ReasonWrite 填写={手写设定(draft.手写门槛, "判无效", "无效原因", null)} 写={draft.无效原因} on写={(v) => 设({ 无效原因: v })} />
          ) : (
            <F label="无效原因">
              <Select size="small" style={{ width: 200 }} value={draft.无效原因 || undefined} placeholder="选" options={(draft.无效原因们 ?? []).map((v) => ({ value: v, label: v }))} onChange={(v) => 设({ 无效原因: v })} />
            </F>
          ))}
          {摆.has("退回原因") && (
            <ReasonWrite 填写={手写设定(draft.手写门槛!, "项目退公海", "退回原因", null)} 写={draft.退回原因 ?? ""} on写={(v) => 设({ 退回原因: v })} />
          )}
          {draft.步 === "销售认领" && draft.判 === "退回公海" && !!draft.录音 && <span className="prop-f-warn">{退回项目录音话(draft.录音)}</span>}
          {摆.has("培育计划") && (
            <>
              <F label="下一步时间">
                <DatePicker size="small" format="YYYY-MM-DD" value={日(draft.下一步时间)} onChange={(d) => 设({ 下一步时间: d ? d.format("YYYY-MM-DD") : "" })} />
              </F>
              <F label="计划内容" block>
                <Input.TextArea size="small" autoSize={{ minRows: 1, maxRows: 4 }} value={draft.计划内容} onChange={(e) => 设({ 计划内容: e.target.value })} />
              </F>
            </>
          )}
          <F label={draft.判 === "异议" || (draft.判 === "无效" && (draft.步 === "市场复核" || draft.步 === "总管理终判")) ? "说明" : "说明（可不填）"} block>
            <Input.TextArea size="small" autoSize={{ minRows: 1, maxRows: 4 }} value={draft.说明} onChange={(e) => 设({ 说明: e.target.value })} />
          </F>
        </>
      )}

      {draft.kind === "contact_update" &&
        draft.改.map((c, i) => {
          const 改这项 = (v: string) => 设({ 改: draft.改.map((x, j) => (j === i ? { ...x, value: v } : x)) });
          return (
            <F key={c.field} label={联系人可改[c.field]} 现值={draft.现值?.[c.field]} block={c.field === "remark" || c.field === "address"}>
              {c.field === "gender" ? (
                <Select size="small" style={{ width: 90 }} value={c.value || undefined} allowClear options={性别们.map((v) => ({ value: v, label: v }))} onChange={(v) => 改这项(v ?? "")} />
              ) : c.field === "birthday" ? (
                <DatePicker size="small" format="YYYY-MM-DD" value={日(c.value)} onChange={(d) => 改这项(d ? d.format("YYYY-MM-DD") : "")} />
              ) : (
                <Input size="small" style={{ width: 240 }} value={c.value} onChange={(e) => 改这项(e.target.value)} />
              )}
            </F>
          );
        })}

      {/* 补画像（D2）：每项一行 = 勾选 + 现值 → 建议值（下拉只列字典启用项）+ 来源句；补空默认勾上，覆盖默认不勾并标出来 */}
      {draft.kind === "project_profile" &&
        draft.条们.map((c, i) => {
          const 改条 = (patch: Partial<typeof c>) => 设({ 条们: draft.条们.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
          return (
            <F key={c.键} label={c.名} 现值={c.现值.join("、")} block wrapSrc>
              <Checkbox aria-label={`补${c.名}`} checked={c.勾} onChange={(e) => 改条({ 勾: e.target.checked })} />
              <Select
                size="small"
                className="prop-pick"
                aria-label={`${c.名}的建议值`}
                mode={c.多选 ? "multiple" : undefined}
                value={c.多选 ? c.值 : c.值[0]}
                options={c.选项.map((v) => ({ value: v, label: v, title: v }))}
                onChange={(v: string | string[]) => 改条({ 值: Array.isArray(v) ? v : v ? [v] : [] })}
              />
              {c.覆盖 && !c.追加 && <span className="prop-f-warn">沟通里说的和现在不一样，默认不勾</span>}
              {c.追加 && <span className="prop-f-v">在原有的基础上增加</span>}
              <Src来源句 text={`沟通里：${c.来源}`} title={c.来源} />
            </F>
          );
        })}

      {/* 删客户：名字一行「…」悬停看全；删回款：日期、金额、项目名整句折行（删了不能恢复，375 下不能截掉日期金额，11-20 审查） */}
      {(draft.kind === "customer_delete" || draft.kind === "payment_delete") && (
        <F label="删除">
          <span className={draft.kind === "payment_delete" ? "prop-f-v prop-f-wrap" : "prop-f-v fulltext"}>{draft.targetName || "（先选上面哪一个）"}</span>
          {draft.kind === "customer_delete" && !!draft.targetId && !!draft.录音 && <span className="prop-f-warn">{删除录音话(draft.录音)}</span>}
        </F>
      )}
    </>
  );
}

/** 补画像来源句：一行 + 省略号（.fulltext），桌面悬停由全站 TruncTip 出全文；触屏没有悬停，点一下展开、再点或点外面收起 */
function Src来源句({ text, title }: { text: string; title: string }) {
  const [开, set开] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!开) return;
    const 外 = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) set开(false);
    };
    document.addEventListener("pointerdown", 外);
    return () => document.removeEventListener("pointerdown", 外);
  }, [开]);
  return (
    <span
      ref={ref}
      className={`prop-f-v prop-f-src fulltext${开 ? " is-open" : ""}`}
      title={title}
      role="button"
      tabIndex={0}
      aria-expanded={开}
      onClick={() => set开(!开)}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && !e.metaKey && !e.ctrlKey && (e.preventDefault(), set开(!开))}
    >
      {text}
    </span>
  );
}

/** 和 ProposalCard 的 Field 同一套样式（prop-f），这里不要逐项勾 */
function F({ label, children, block, 现值, wrapSrc }: { label: string; children: React.ReactNode; block?: boolean; 现值?: string; wrapSrc?: boolean }) {
  return (
    <div className={`prop-f${block ? " prop-f-block" : ""}${wrapSrc ? " prop-f-wrapsrc" : ""}`}>
      <span className="prop-f-l">{label}</span>
      {现值 !== undefined && (
        <span className="prop-f-was">
          {现值 || "空"} <span className="prop-f-arrow">→</span>
        </span>
      )}
      {children}
    </div>
  );
}
