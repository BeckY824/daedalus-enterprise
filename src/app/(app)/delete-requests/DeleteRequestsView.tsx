"use client";

import BackToList from "@/components/BackToList";
import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { App, Button, Card, Checkbox, Input, Modal, Tag } from "antd";
import { ApproveNoteInDialog } from "@/components/ApproveNote";
import EmptyBlock from "@/components/EmptyBlock";
import { PageHead } from "@/components/ui";
import { useConsequence } from "@/components/ConsequenceDialog";
import ReasonClass from "@/components/ReasonClass";
import type { 类别现状 as 类别条 } from "@/lib/enterprise/reason-class-edit";
import { SchemeAct, SchemeBar } from "@/components/SchemeC";
import { 合计文字 } from "@/lib/currency";
import type { 处理结果 } from "@/lib/enterprise/delete-request";
import type { 处理页数据 } from "./load";

type 待行 = NonNullable<处理页数据["待处理"]>[number] & { 自己提的?: boolean };
type 我行 = 处理页数据["我的"][number];
export type 处理动作 = {
  同意: (ids: string[], 附言?: string) => Promise<处理结果>;
  拒绝: (ids: string[], 理由: string) => Promise<处理结果>;
  撤回: (id: string) => Promise<{ ok: true } | { ok: false; error: string }>;
};

const 种 = (k: string) => (k === "customer" ? "客户" : "项目");
const 名链 = (r: { kind: string; targetId: string; 名: string }, 链: boolean) => (
  <span className="obj-ell" data-tip={r.名}>
    <Tag>{种(r.kind)}</Tag>
    {链 ? <Link className="link-strong" href={`/${r.kind === "customer" ? "customers" : "projects"}/${r.targetId}`}>{r.名}</Link> : r.名}
  </span>
);

/** 一行里的数：没有的不写；金额整格 null = 看的人没权限看，也不写 */
const 数字们 = (r: 待行) =>
  [
    r.名下项目数 != null && `名下 ${r.名下项目数} 个项目`,
    r.金额?.回款.length && `回款 ${合计文字(r.金额.回款)}`,
    r.金额?.合同.length && `合同 ${合计文字(r.金额.合同)}`,
    r.类别,
  ].filter(Boolean).join(" · ");

export default function DeleteRequestsView({ 待处理, 我的, 能处理, 能撤, 类别现状, 动作 }: 处理页数据 & { /** 只含看的人能改类别的行 */ 类别现状?: Record<string, 类别条>; 动作: 处理动作 }) {
  const router = useRouter();
  const { message } = App.useApp();
  const [问后果, 框] = useConsequence();
  const [勾, set勾] = useState<string[]>([]);
  const [拒, set拒] = useState<string[] | null>(null);
  const [理由, set理由] = useState("");
  const [拒错, set拒错] = useState("");
  const [忙, set忙] = useState(false);
  const [没成, set没成] = useState<{ id: string; 话: string }[]>([]);
  // 自己提的：认服务端那一列；还没给这一列时拿「我提交的」对
  const 我提的 = new Set(我的.map((r) => r.id));
  const 自己提的 = (r: 待行) => r.自己提的 ?? 我提的.has(r.id);
  const 可处理 = (r: 待行) => 能处理 && !自己提的(r);
  const 勾中 = (待处理 ?? []).filter((r) => 勾.includes(r.id) && 可处理(r));
  const 勾能同意 = 勾中.filter((r) => !r.已失效);
  const 附言 = useRef("");

  /** 处理完：说成了几条，没成的逐条留在页面上 */
  function 收(r: Extract<处理结果, { ok: true }>, 动: string) {
    if (r.成的.length) message.success(`${动} ${r.成的.length} 条`);
    set没成(r.没成的.map((x) => ({ id: x.id, 话: `${x.名 ? `「${x.名}」` : ""}${x.原因}` })));
    set勾([]);
    router.refresh();
  }

  const 问同意 = (行们: 待行[]) => (附言.current = "", void 问后果({
    题: 行们.length > 1 ? `同意删除 ${行们.length} 条申请` : `同意删除${种(行们[0].kind)}「${行们[0].名}」`,
    后果: [
      ...(行们.length > 1 ? [{ 标: "会删", 级: "警" as const, 话: 行们.map((r) => r.名).join("、") }] : []),
      ...(行们.some((r) => r.并入过客户) ? [{ 标: "注意", 级: "警" as const, 话: "提交后有别的客户并进来过，并进来的资料一起删" }] : []),
      { 标: "能恢复", 话: "删除后进回收站，过期自动清掉" },
    ],
    补充: <ApproveNoteInDialog 记={(v) => { 附言.current = v; }} />,
    是: "删除",
    做: async () => {
      const ids = 行们.map((x) => x.id);
      const r = await (附言.current.trim() ? 动作.同意(ids, 附言.current) : 动作.同意(ids));
      if (!r.ok) return r;
      收(r, "已删除");
    },
  }));

  const 开拒 = (ids: string[]) => { set拒(ids); set理由(""); set拒错(""); };
  async function 交拒() {
    if (!拒 || 忙) return;
    if (!理由.trim()) return set拒错("请写拒绝理由");
    set忙(true);
    try {
      const r = await 动作.拒绝(拒, 理由);
      if (!r.ok) return set拒错(r.error);
      set拒(null);
      收(r, "已拒绝");
    } catch {
      set拒错("没提交成功，请刷新后再试");
    } finally {
      set忙(false);
    }
  }

  async function 撤(r: 我行) {
    try {
      const x = await 动作.撤回(r.id);
      if (!x.ok) message.error(x.error);
      else message.success("已撤回");
    } catch {
      message.error("没撤回成功，请刷新后再试");
    }
    router.refresh();
  }

  return (
    <div className="wmod-page">
      {框}
      <PageHead 返回={<BackToList 不看最近 />} title="删除申请" />
      {没成.length > 0 && (
        <div className="sc-bar-multi">
          <SchemeBar kind="warn" label="没处理成" role="alert" actions={<SchemeAct onClick={() => set没成([])}>知道了</SchemeAct>}>
            {`${没成.length} 条没处理成`}
            {没成.map((x) => <div key={x.id} className="sc-bar-sub sc-bar-sub-flush">{x.话}</div>)}
          </SchemeBar>
        </div>
      )}
      {待处理 && (
        <Card className="obj-card wmod" title="待处理的删除申请" extra={勾中.length > 0 && (
          <div className="obj-btns">
            <Button danger disabled={!勾能同意.length} onClick={() => 问同意(勾能同意)}>同意删除（{勾能同意.length}）</Button>
            <Button onClick={() => 开拒(勾中.map((r) => r.id))}>拒绝（{勾中.length}）</Button>
          </div>
        )}>
          {!待处理.length ? <EmptyBlock title="没有待处理的删除申请" /> : 待处理.map((r) => (
            <div key={r.id} className="obj-row delreq-row" data-req={r.id}>
              {可处理(r) && (
                <Checkbox aria-label={`选中「${r.名}」`} checked={勾.includes(r.id)} onChange={(e) => set勾((们) => (e.target.checked ? [...们, r.id] : 们.filter((x) => x !== r.id)))} />
              )}
              <div className="obj-main">
                {名链(r, true)}
                <span className="obj-full">{r.原因}</span>
                <span className="obj-full obj-mut">{[`${r.申请人} 提交于 ${r.提交时间}`, 数字们(类别现状?.[r.id] ? { ...r, 类别: null } : r)].filter(Boolean).join(" · ")}</span>
                {类别现状?.[r.id] && <ReasonClass 现状={类别现状[r.id]} />}
                {r.公海 && <span className="obj-full obj-mut">已被系统收回公海</span>}
                {r.并入过客户 && <span className="obj-full obj-mut">提交后有别的客户并进来过</span>}
                {r.已失效 && <span className="obj-full obj-err">{r.已失效}</span>}
                {能处理 && 自己提的(r) && <span className="obj-full obj-mut">不能处理自己提的，撤回后可直接删</span>}
              </div>
              {可处理(r) && (
                <div className="obj-btns">
                  {!r.已失效 && <Button danger onClick={() => 问同意([r])}>同意</Button>}
                  <Button onClick={() => 开拒([r.id])}>拒绝</Button>
                </div>
              )}
            </div>
          ))}
        </Card>
      )}
      {(!待处理 || 我的.length > 0) && (
        <Card className="obj-card wmod" title="我提交的">
          {!我的.length ? <EmptyBlock title="你没有提交过删除申请" /> : 我的.map((r) => (
            // 处理人自己提的会同时在上面那段，行号只标一处
            <div key={r.id} className="obj-row delreq-row" data-req={待处理?.some((x) => x.id === r.id) ? undefined : r.id}>
              <div className="obj-main">
                {名链(r, r.状态 === "待处理" && !r.已失效)}
                <span className="obj-full">{r.原因}</span>
                <span className="obj-full obj-mut">{`${r.状态} · 提交于 ${r.提交时间}`}</span>
                {(r.已失效 || r.说明) && <span className="obj-full obj-mut">{r.已失效 || r.说明}</span>}
              </div>
              {能撤 && r.能撤回 && (
                <div className="obj-btns"><Button onClick={() => void 撤(r)}>撤回</Button></div>
              )}
            </div>
          ))}
        </Card>
      )}
      <Modal open={!!拒} title={拒 && 拒.length > 1 ? `拒绝 ${拒.length} 条删除申请` : "拒绝删除申请"} okText="拒绝" cancelText="取消" confirmLoading={忙} onOk={交拒} onCancel={() => set拒(null)} destroyOnHidden>
        <Input.TextArea aria-label="拒绝理由" placeholder="写给申请人看" rows={3} maxLength={200} showCount value={理由} onChange={(e) => { set理由(e.target.value); set拒错(""); }} />
        {拒错 && <div className="obj-err" role="alert">{拒错}</div>}
      </Modal>
    </div>
  );
}
