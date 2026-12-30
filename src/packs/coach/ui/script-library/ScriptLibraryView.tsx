"use client";

import { useState, useTransition } from "react";
import AudioPlayer from "@/components/AudioPlayer";
import { useRouter } from "next/navigation";
import { useListKeep } from "@/lib/list-keep";
import { App, Button, Input, Modal, Select, Tag } from "antd";
import EmptyBlock, { FilterEmpty } from "@/components/EmptyBlock";
import { PageHead } from "@/components/ui";
import { 复制文字, 复制失败文案 } from "@/lib/clipboard";
import ListSearch from "@/components/ListSearch";
import { useFormDraft } from "@/components/FormDraft";
import type { 场景行, 话术行 } from "@/packs/coach/lib/script-lib";
import { 存新话术, 存话术修改, 删一条话术, 加场景, 改场景, 停场景 } from "@/packs/coach/ui/script-library/actions";
import { WhyOff } from "@/components/SchemeC";
import { 没改话 } from "@/lib/disabled-why";
import { useConsequence } from "@/components/ConsequenceDialog";

type 行 = 话术行 & { 能改: boolean; 来源可听?: boolean };
const 时间文 = (iso: string) =>
  new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", dateStyle: "short", timeStyle: "short", hour12: false }).format(new Date(iso));
const 空 = (s: string) => (s ? s : "—");

const 全部业务线 = ["内贸", "外贸", "通用"];

export default function ScriptLibraryView({
  行们, 场景们, 条件, 能写, 默认业务线, 能管场景, 库空 = false, 可选业务线 = 全部业务线, 页头下,
}: { 行们: 行[]; 场景们: 场景行[]; 条件: { q: string; scene: string }; 能写: boolean; 默认业务线: string | null; 能管场景: boolean; 库空?: boolean; 可选业务线?: string[]; 页头下?: React.ReactNode }) {
  const { message } = App.useApp();
  const router = useRouter();
  const [忙, 开始] = useTransition();
  const [搜, 设搜] = useState(条件.q);
  const [看着, 记看着] = useListKeep<string | null>("list-keep:script-library:open", null);
  const 看 = 行们.find((r) => r.id === 看着) ?? null; // 记的是哪一条，内容用这次取回来的；删了、筛掉了就不开
  const 设看 = (r: 行 | null) => 记看着(r?.id ?? null);
  const [编, 设编] = useState<{ id: string | null; title: string; body: string; sceneId: string | null; bizLine: string | null } | null>(null);
  const [管场景开, 设管场景开] = useState(false);
  const [新场景名, 设新场景名] = useState("");
  const [改名, 设改名] = useState<Record<string, string>>({});

  // 长表单默认留草稿（本机、按人、3 天）：新建 / 编辑话术框里的标题和正文
  const 稿 = useFormDraft({
    键: 编 ? `话术:${编.id ?? "新建"}` : null, 开: !!编, 值: { 标题: 编?.title ?? "", 正文: 编?.body ?? "" },
    带回: (v) => 设编((o) => (o ? { ...o, ...(v.标题 !== undefined ? { title: v.标题 } : {}), ...(v.正文 !== undefined ? { body: v.正文 } : {}) } : o)),
  });
  const 去 = (q: string, scene: string) => {
    const p = new URLSearchParams();
    if (q.trim()) p.set("q", q.trim());
    if (scene) p.set("scene", scene);
    const s = p.toString();
    开始(() => router.replace(s ? `/script-library?${s}` : "/script-library"));
  };
  const 做 = (f: () => Promise<{ ok: boolean; error?: string }>, 成功话: string, 完?: () => void) =>
    开始(async () => {
      const r = await f();
      if (!r.ok) return void message.error(r.error ?? "没成功，请稍后再试");
      message.success(成功话);
      完?.();
      router.refresh();
    });
  const 新建 = () => 设编({ id: null, title: "", body: "", sceneId: null, bizLine: 默认业务线 });
  const 存 = () => {
    if (!编) return;
    if (!编.bizLine) return void message.error("请选业务线（内贸 / 外贸 / 通用）");
    做(() => (编.id ? 存话术修改(编.id, 编.title, 编.body, 编.sceneId, 编.bizLine) : 存新话术(编.title, 编.body, 编.sceneId, 编.bizLine)), 编.id ? "已保存" : "已新建", () => { 稿.存好了(); 设编(null); });
  };
  const [问后果, 后果框] = useConsequence();
  const 删 = (r: 行) =>
    void 问后果({
      题: `删除话术「${r.title}」？`, 后果: [{ 标: "删掉", 级: "危", 话: "删除后列表里不再显示" }], 是: "删除",
      做: async () => {
        const x = await 删一条话术(r.id);
        if (x.ok) { message.success("已删除"); 设看(null); router.refresh(); }
        return x;
      },
    });

  return (
    <div data-testid="script-library">
      {后果框}
      <PageHead
        title="话术库"
        subtitle="按场景查好用的话术，新人也能直接照着说"
        extra={能写 ? <Button type="primary" onClick={新建} data-testid="slib-new">新建话术</Button> : undefined}
      />
      {页头下}
      <div className="slib-block wmod">
      <div className="slib-tools list-bar">
        <ListSearch value={搜} onChange={设搜} onSearch={(v) => 去(v, 条件.scene)} placeholder="搜标题或正文" />
        <Select
          value={条件.scene || ""} onChange={(v) => 去(搜, v)} disabled={忙} aria-label="按场景筛选" data-testid="slib-scene-filter"
          options={[{ value: "", label: "全部场景" }, ...场景们.map((s) => ({ value: s.id, label: s.name })), { value: "未分类", label: "未分类" }]}
          popupMatchSelectWidth={false}
        />
        {能管场景 && <Button onClick={() => 设管场景开(true)} data-testid="slib-manage-scenes">管理场景</Button>}
      </div>
      {行们.length === 0 ? (
        条件.q || 条件.scene ? <FilterEmpty 话="没有符合条件的话术" 重置={() => { 设搜(""); 去("", ""); }} /> : (
          <EmptyBlock title={库空 ? "还没有话术" : "没有你能看的话术"} hint="写好的话术会按场景列在这里">
            {能写 && <Button type="primary" onClick={新建}>新建话术</Button>}
          </EmptyBlock>
        )
      ) : (
        <div role="table" aria-label="话术列表">
          <div className="slib-head" role="row"><span>标题</span><span className="slib-hide-m">场景</span><span className="slib-hide-m">来源</span><span className="slib-hide-m">创建人</span><span className="slib-hide-m">更新时间</span></div>
          {行们.map((r) => (
            <div className="slib-row" role="row" tabIndex={0} key={r.id} onClick={() => 设看(r)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); 设看(r); } }} data-testid="slib-row">
              <span className="slib-cell">{r.title}</span>
              <span className="slib-cell slib-hide-m"><Tag>{r.场景名}</Tag></span>
              <span className="slib-cell slib-hide-m">{r.来源}</span>
              <span className="slib-cell slib-hide-m">{空(r.创建人)}</span>
              <span className="slib-cell">{时间文(r.updatedAt)}</span>
            </div>
          ))}
        </div>
      )}
      </div>

      <Modal open={!!看} title={看?.title} onCancel={() => 设看(null)} destroyOnHidden
        footer={看 ? [
          <Button key="copy" onClick={() => void 复制文字(看.body).then((ok) => (ok ? message.success("已复制") : message.error(复制失败文案)))}>复制正文</Button>,
          ...(看.能改 ? [<Button key="edit" onClick={() => { 设编({ id: 看.id, title: 看.title, body: 看.body, sceneId: 看.sceneId, bizLine: 看.bizLine }); 设看(null); }}>编辑</Button>, <Button key="del" danger onClick={() => 删(看)}>删除</Button>] : []),
        ] : null}>
        {看 && (<>
          <p className="muted">{看.场景名} · {看.来源} · {空(看.创建人)} · {时间文(看.updatedAt)}</p>
          <div className="slib-body-full" data-testid="slib-body">{看.body}</div>
          {看.来源录音 && (看.来源可听
            ? <div data-testid="slib-source-rec"><AudioPlayer src={`/api/attachments/${看.来源录音}`} label="播放来源录音" name="来源录音" /></div>
            : <p className="muted" data-testid="slib-source-hidden">来源录音：你没有这条沟通记录的查看权限，只能看文字。</p>)}
        </>)}
      </Modal>

      <Modal open={!!编} title={编?.id ? "编辑话术" : "新建话术"} onCancel={() => { 稿.丢掉(); 设编(null); }} onOk={存} okText="保存" cancelText="取消" confirmLoading={忙} destroyOnHidden>
        {编 && (<>
          {稿.提示}
          <label className="slib-form-field">标题<Input value={编.title} maxLength={40} onChange={(e) => 设编({ ...编, title: e.target.value })} data-testid="slib-title" /></label>
          <label className="slib-form-field">场景<Select className="slib-select-full" value={编.sceneId ?? ""} onChange={(v) => 设编({ ...编, sceneId: v || null })} options={[{ value: "", label: "未分类" }, ...场景们.map((s) => ({ value: s.id, label: s.name }))]} /></label>
          <label className="slib-form-field">业务线<Select className="slib-select-full" value={编.bizLine ?? undefined} placeholder="请选业务线" onChange={(x) => 设编({ ...编, bizLine: x })} options={全部业务线.filter((x) => 可选业务线.includes(x) || (!!编.id && x === 行们.find((r) => r.id === 编.id)?.bizLine)).map((x) => ({ value: x, label: x }))} /></label>
          <label className="slib-form-field">话术正文<Input.TextArea rows={7} maxLength={2000} showCount value={编.body} onChange={(e) => 设编({ ...编, body: e.target.value })} data-testid="slib-text" /></label>
          <p className="muted">不要写客户名、联系人和电话。</p>
        </>)}
      </Modal>

      <Modal open={管场景开} title="管理场景" onCancel={() => 设管场景开(false)} footer={null} destroyOnHidden>
        {场景们.map((s) => (
          <div className="slib-scene-row" key={s.id}>
            <Input value={改名[s.id] ?? s.name} maxLength={12} onChange={(e) => 设改名({ ...改名, [s.id]: e.target.value })} aria-label={`场景名：${s.name}`} />
            <WhyOff why={(改名[s.id] ?? s.name) === s.name && 没改话}><Button disabled={忙 || (改名[s.id] ?? s.name) === s.name} onClick={() => 做(() => 改场景(s.id, 改名[s.id] ?? s.name), "已改名")}>改名</Button></WhyOff>
            {s.preset && <Tag>起始</Tag>}
            <Button danger disabled={忙} onClick={() => 做(() => 停场景(s.id), "已停用，原有话术归「未分类」")}>停用</Button>
          </div>
        ))}
        <div className="slib-scene-row">
          <Input value={新场景名} maxLength={12} placeholder="新场景名" onChange={(e) => 设新场景名(e.target.value)} data-testid="slib-new-scene" />
          <WhyOff why={!新场景名.trim() && "先写场景名"}><Button type="primary" disabled={忙 || !新场景名.trim()} onClick={() => 做(() => 加场景(新场景名), "已新增", () => 设新场景名(""))}>新增</Button></WhyOff>
        </div>
      </Modal>
    </div>
  );
}
