"use client";

/**
 * 设置页「可开票金额」卡（1217A-196，「财务管理」开着才摆）：可开票金额按合同金额 / 算法；选算法时勾成本项（居间费、其他费用、自定义费用字段），
 * 下面一句人话写出现在的算式（fee-formula.ts，和总览卡、开票列表悬停同一份）；自定义费用字段：新增、改名、可填角色（必选）、谁能看（默认同项目金额）、
 * 停用 / 启用、上下移。写操作都在服务端再判（只有能改组织设置的人，写操作日志），这里的灰只是提示。停用前先说会影响几个项目
 */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { App, Button, Card, Checkbox, Input, Modal, Radio, Select, Space, Tag } from "antd";
import { useConsequence } from "@/components/ConsequenceDialog";
import { 算式文字 } from "@/packs/finance/lib/fee-formula";
import type { 费用设置数据, 费用设置字段 } from "@/packs/finance/lib/fee-settings";
import { 存算法设置Action, 加费用字段Action, 改费用字段Action, 停启费用字段Action, 排序费用字段Action, 停用影响Action, 算法影响Action } from "@/packs/finance/ui/settings/fee-actions";

type 草稿 = { 模式: "合同金额" | "算法"; 居间费: boolean; 其他费用: boolean; 勾的字段: string[] };
type 弹窗 = { id: string | null; name: string; fill: string[]; view: string[]; 错: string; 忙: boolean };

export default function FeeAlgoCard({ 数据, 能改 }: { 数据: 费用设置数据; 能改: boolean }) {
  const router = useRouter();
  const { message } = App.useApp();
  const [问后果, 后果框] = useConsequence();
  const 页面 = JSON.stringify(数据.设置);
  const [改过, set改过] = useState<{ 基于: string; 值: 草稿 } | null>(null);
  // 刚存成功的那份：页面传下来的设置要等 router.refresh() 取回（约 2.5 秒），这段时间以它为准，算式和「改没改」才不退回旧值；页面设置对象一换（refresh 回来的新对象，哪怕内容和打开时一样）它就作废
  const [刚存, set刚存] = useState<{ 基于: 草稿; 值: 草稿 } | null>(null);
  const 已存: 草稿 = 刚存 && 刚存.基于 === 数据.设置 ? 刚存.值 : 数据.设置;
  const 现: 草稿 = 改过 && 改过.基于 === 页面 ? 改过.值 : 已存;
  const 变了 = JSON.stringify({ ...现, 勾的字段: [...现.勾的字段].sort() }) !== JSON.stringify({ ...已存, 勾的字段: [...已存.勾的字段].sort() });
  const 改 = (补: Partial<草稿>) => set改过({ 基于: 页面, 值: { ...现, ...补 } });
  const [框, set框] = useState<弹窗 | null>(null);
  const [忙, set忙] = useState(false);
  const 角色字 = (ks: readonly string[]) => ks.map((k) => 数据.角色选项.find((o) => o.value === k)?.label ?? k).join("、") || "—";
  const 填字 = (ks: readonly string[]) => ks.map((k) => 数据.填角色选项.find((o) => o.value === k)?.label ?? k).join("、") || "仅系统管理员";
  const 勾 = new Set(现.勾的字段);
  const 在减名 = 数据.字段们.filter((f) => f.enabled && 勾.has(f.id)).map((f) => f.name);
  const 算式 = 算式文字(现, 数据.扣, 在减名);

  const 做完 = (r: { ok: boolean; error?: string }, 话?: string) => {
    if (!r.ok) { message.error({ content: r.error ?? "没改成，请稍后再试", duration: 6 }); return false; }
    if (话) message.success(话);
    router.refresh();
    return true;
  };
  const 存算法 = async () => {
    set忙(true);
    try {
      const 影 = await 算法影响Action({ ...现 });
      if (!影.ok) { message.error(影.error); return; }
      await 问后果({
        题: "保存可开票金额的算法",
        后果: [
          { 标: "之后", 级: "警", 话: 影.影响 > 0 ? `会影响 ${影.影响} 个项目：它们的可开票金额按新算式重算，数会变` : "现在没有项目因此改变可开票金额" },
          { 标: "不动", 级: "常", 话: "财务手改过的项目以手改值为准，已删的项目不算" },
          ...(影.币种不同 > 0 ? [{ 标: "另有", 级: "常" as const, 话: `${影.币种不同} 个项目的自定义费用币种和合同币种不同，不会减、也不按 1:1 混算` }] : []),
        ],
        是: "保存", 危: false,
        做: async () => { const r = await 存算法设置Action({ ...现 }); if (做完(r, "已保存，各页按新算式算")) { set刚存({ 基于: 数据.设置, 值: { ...现 } }); set改过(null); } return r; },
      });
    } finally { set忙(false); }
  };
  const 切换勾 = (id: string, 开: boolean) => 改({ 勾的字段: 开 ? [...现.勾的字段, id] : 现.勾的字段.filter((x) => x !== id) });
  const 停启 = async (f: 费用设置字段) => {
    if (f.enabled) {
      const 影响 = await 停用影响Action(f.id);
      if (!影响.ok) { message.error(影响.error); return; }
      await 问后果({
        题: `停用费用字段「${f.name}」`,
        后果: [
          { 标: "之后", 级: "警", 话: 影响.影响 > 0 ? `会影响 ${影响.影响} 个项目：它们的可开票金额不再减这一项，数会变（手改过的、已删的不算）` : "现在没有项目因此改变可开票金额" },
          ...(影响.币种不同 > 0 ? [{ 标: "另有", 级: "常" as const, 话: `${影响.币种不同} 个项目这一项的币种和合同币种不同，本来就没减，不受影响` }] : []),
          { 标: "不变", 级: "常", 话: "已填的值和操作记录都还在，随时可以再启用；停用后不能再填" },
        ],
        是: "停用", 危: false,
        做: async () => { const r = await 停启费用字段Action(f.id, false); 做完(r, `已停用「${f.name}」`); return r; },
      });
      return;
    }
    // 再启用：设置里还勾着它（按算法算）= 启用后又减上这一项，和停用一样先问影响数（238 甲 4）；没勾 = 对可开票金额没影响，直接启用
    if (已存.模式 === "算法" && 已存.勾的字段.includes(f.id)) {
      const 影响 = await 停用影响Action(f.id);
      if (!影响.ok) { message.error(影响.error); return; }
      await 问后果({
        题: `启用费用字段「${f.name}」`,
        后果: [
          { 标: "之后", 级: "警", 话: 影响.影响 > 0 ? `会影响 ${影响.影响} 个项目：它们的可开票金额又要减这一项，数会变（手改过的、已删的不算）` : "现在没有项目因此改变可开票金额" },
          ...(影响.币种不同 > 0 ? [{ 标: "另有", 级: "常" as const, 话: `${影响.币种不同} 个项目这一项的币种和合同币种不同，不会减、也不按 1:1 混算` }] : []),
          { 标: "不变", 级: "常", 话: "已填的值和操作记录都在；启用后可以再填" },
        ],
        是: "启用", 危: false,
        做: async () => { const r = await 停启费用字段Action(f.id, true); 做完(r, `已启用「${f.name}」`); return r; },
      });
      return;
    }
    set忙(true);
    try { 做完(await 停启费用字段Action(f.id, true), `已启用「${f.name}」`); } finally { set忙(false); }
  };
  const 挪 = async (i: number, 方向: -1 | 1) => {
    const 序 = 数据.字段们.map((f) => f.id);
    [序[i], 序[i + 方向]] = [序[i + 方向], 序[i]];
    set忙(true);
    try { 做完(await 排序费用字段Action(序)); } finally { set忙(false); }
  };
  const 存框 = async () => {
    if (!框) return;
    set框({ ...框, 忙: true, 错: "" });
    const 入 = { name: 框.name, fillRoles: 框.fill, viewRoles: 框.view.length ? 框.view : null };
    const r = 框.id ? await 改费用字段Action(框.id, 入) : await 加费用字段Action(入);
    if (!r.ok) { set框({ ...框, 忙: false, 错: r.error ?? "没存上，请稍后再试" }); return; }
    set框(null);
    做完(r, 框.id ? "已保存费用字段" : "已新增费用字段");
  };

  return (
    <Card title="可开票金额" data-testid="org-fee-algo">
      {后果框}
      <p className="muted">开票列表、项目总览卡里的可开票金额，和开票%（已开票 ÷ 可开票金额），都按这里的设置算；财务手改过的项目以手改值为准。</p>
      <Radio.Group aria-label="可开票金额按" disabled={!能改} value={现.模式} onChange={(e) => 改({ 模式: e.target.value as 草稿["模式"] })} options={[{ value: "合同金额", label: "合同金额" }, { value: "算法", label: "算法（合同金额减成本项）" }]} />
      {现.模式 === "算法" && (
        <div className="fee-set-checks" data-testid="fee-set-checks">
          <span className="muted">减掉：</span>
          <Checkbox disabled={!能改} checked={现.居间费} onChange={(e) => 改({ 居间费: e.target.checked })}>居间费</Checkbox>
          {!数据.其他费用已迁出 && <Checkbox disabled={!能改} checked={现.其他费用} onChange={(e) => 改({ 其他费用: e.target.checked })}>其他费用</Checkbox>}
          {数据.字段们.filter((f) => f.enabled || 勾.has(f.id)).map((f) => (
            <Checkbox key={f.id} disabled={!能改 || !f.enabled} checked={勾.has(f.id)} onChange={(e) => 切换勾(f.id, e.target.checked)}>{f.name}{f.enabled ? "" : "（已停用，不减）"}</Checkbox>
          ))}
        </div>
      )}
      {现.模式 === "算法" && !数据.扣.其他费用 && 现.其他费用 && <p className="muted">其他费用现在不参与扣减（开票按已开票金额统计时的口径），勾着也不减。</p>}
      <p data-testid="fee-set-formula" className="fee-set-formula">现在的算式：可开票金额 = {算式}</p>
      {能改 && (
        <Space wrap className="org-save-row">
          <Button disabled={!变了} onClick={() => set改过(null)}>放弃修改</Button>
          <Button type="primary" disabled={!变了 || 忙} data-testid="org-fee-algo-save" onClick={存算法}>保存</Button>
        </Space>
      )}
      <h4 className="fee-set-h">自定义费用字段</h4>
      <p className="muted">在项目金额总览里摆在居间费后面，按下面的顺序；每个字段要选谁能填，不选存不了。停用只是不再减、不能再填，已填的值和记录都还在。</p>
      <ul className="fee-set-list" data-testid="fee-set-list">
        {数据.字段们.length === 0 && <li className="muted">还没有自定义费用字段</li>}
        {数据.字段们.map((f, i) => (
          <li key={f.id} className="fee-set-row" data-testid={`fee-set-row-${f.id}`}>
            <div className="fee-set-info">
              <b>{f.name}</b> {!f.enabled && <Tag>已停用</Tag>}
              <div className="muted">可填：{填字(f.fillRoles)}；谁能看：{f.viewRoles ? 角色字(f.viewRoles) : "同项目金额可见范围"}</div>
              {f.只读已勾 && <div className="fee-set-warn" role="note">原来勾的{角色字(f.只读已勾)}是只读角色，不能填费用，已按没勾处理；编辑一次保存即可去掉{f.fillRoles.length ? "" : "（现在没有别的可填角色，除系统管理员外没人能填，请补选）"}</div>}
            </div>
            {能改 && (
              <Space wrap className="fee-set-ops">
                <Button disabled={忙} onClick={() => set框({ id: f.id, name: f.name, fill: f.fillRoles, view: f.viewRoles ?? [], 错: "", 忙: false })}>编辑</Button>
                <Button disabled={忙} onClick={() => 停启(f)}>{f.enabled ? "停用" : "启用"}</Button>
                <Button disabled={忙 || i === 0} aria-label={`上移${f.name}`} onClick={() => 挪(i, -1)}>上移</Button>
                <Button disabled={忙 || i === 数据.字段们.length - 1} aria-label={`下移${f.name}`} onClick={() => 挪(i, 1)}>下移</Button>
              </Space>
            )}
          </li>
        ))}
      </ul>
      {能改 && <Button className="fee-set-add" disabled={忙} data-testid="fee-set-add" onClick={() => set框({ id: null, name: "", fill: [], view: [], 错: "", 忙: false })}>新增费用字段</Button>}
      <Modal open={!!框} className="fee-set-modal" title={框?.id ? "修改费用字段" : "新增费用字段"} okText="保存" cancelText="取消" confirmLoading={框?.忙} onOk={存框} onCancel={() => set框(null)} destroyOnHidden>
        {框 && (
          <div className="fee-set-form">
            <label>名称（最多 20 个字）<Input aria-label="费用字段名称" maxLength={20} value={框.name} onChange={(e) => set框({ ...框, name: e.target.value })} /></label>
            <label>可填人员角色（必选）<Select mode="multiple" aria-label="可填人员角色" className="org-pick" placeholder="至少选一个角色" value={框.fill} options={数据.填角色选项} onChange={(v: string[]) => set框({ ...框, fill: v })} /><span className="muted">系统管理员总能填；管理员、销售教练是只读角色，不能填。</span></label>
            <label>谁能看（不选 = 同项目金额可见范围）<Select mode="multiple" allowClear aria-label="谁能看" className="org-pick" placeholder="同项目金额可见范围" value={框.view} options={数据.角色选项} onChange={(v: string[]) => set框({ ...框, view: v })} /><span className="muted" data-testid="fee-set-view-note">看不到的人仍能看到可开票金额总数，只有这一项时能推算出来；能填的人都能看</span></label>
            {框.错 && <p role="alert" className="fee-set-err">{框.错}</p>}
          </div>
        )}
      </Modal>
    </Card>
  );
}
