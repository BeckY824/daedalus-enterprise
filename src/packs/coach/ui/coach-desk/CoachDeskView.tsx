"use client";

/**
 * 销售管理工作台（6.3）：电脑一屏一人一行，点开看项目和命中理由；手机同数据竖排（CSS 切）。
 * 数据和判定在服务端（packs/coach/lib/coach-desk-db.ts）算好，这里只画；「发起教练主题」复用教练主题的发起动作。
 * 空值一律「—」，一行放不下用省略号 + 悬停看全。
 */
import { useViewAs } from "@/components/ViewAsContext";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Input, Modal, Tooltip } from "antd";
import { PageHead } from "@/components/ui";
import { useListKeep } from "@/lib/list-keep";
import { fmtDate } from "@/lib/utils";
import { 主题标题上限, 主题内容上限 } from "@/packs/coach/lib/coach-topic";
import type { 教练台数据, 教练台行, 教练台项目 } from "@/packs/coach/lib/coach-desk-db";
import { 动作出错话 } from "@/lib/stale-deploy";
import { useFormDraft } from "@/components/FormDraft";
import { 工作台发主题 } from "@/packs/coach/ui/coach-desk/coach-desk-actions";
import { AI页签名 } from "@/lib/ai-tab-name";

function StartTopicModal({ 项目, 关 }: { 项目: 教练台项目; 关: () => void }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [忙, set忙] = useState(false);
  const [错, set错] = useState<string | null>(null);
  // 打了没发的字留草稿（刷新、发版后重开带回）；发出去了、点取消就删
  const 稿 = useFormDraft({ 键: `教练台主题:${项目.id}`, 值: { title, body }, 带回: (v) => { if (v.title !== undefined) setTitle(v.title); if (v.body !== undefined) setBody(v.body); } });
  const 不要了 = () => { 稿.丢掉(); 关(); };
  const 发 = async () => {
    set忙(true);
    set错(null);
    const r = await 工作台发主题(项目.id, { title, body }).catch((e) => ({ ok: false as const, error: 动作出错话(e, "没发出去，请重试") }));
    set忙(false);
    if (!r.ok) return set错(r.error);
    稿.存好了();
    关();
    router.refresh();
  };
  return (
    <Modal open title="发起教练主题" onCancel={不要了} destroyOnHidden width={520}
      footer={[
        <Button key="c" onClick={不要了} disabled={忙}>取消</Button>,
        <Button key="ok" type="primary" loading={忙} onClick={() => void 发()} data-testid="coach-desk-send">发送</Button>,
      ]}>
      {稿.提示}
      <p className="cd-note cd-ell">项目：{项目.名}（当前节点：{项目.节点 || "—"}）</p>
      <Input aria-label="主题" maxLength={主题标题上限} showCount placeholder="一句话" value={title} onChange={(e) => setTitle(e.target.value)} />
      <Input.TextArea aria-label="内容" className="cd-gap" maxLength={主题内容上限} autoSize={{ minRows: 3, maxRows: 10 }} placeholder="点评或建议" value={body} onChange={(e) => setBody(e.target.value)} />
      {错 && <div className="cd-err" role="alert">{错}</div>}
    </Modal>
  );
}

function PersonRow({ 行, 开, 点, 发 }: { 行: 教练台行; 开: boolean; 点: () => void; 发: (p: 教练台项目) => void }) {
  const 视图中 = useViewAs();
  const 命中们 = 行.项目们.filter((p) => p.命中.length);
  const 理由们 = 命中们.flatMap((p) => p.命中.map((m) => `${p.名}：${m.理由}`));
  return (
    <li className={`cd-person${开 ? " on" : ""}`} data-testid="coach-desk-row">
      <button type="button" className="cd-row" aria-expanded={开} onClick={点}>
        <span className="cd-name cd-ell">{行.名}<span className="cd-src">{行.来源}</span></span>
        <span className="cd-cell" data-k="在推项目"><b>{行.在推数}</b></span>
        <span className="cd-cell" data-k="需要教练">
          {行.命中项目数 > 0 ? <Tooltip title={理由们.join("；")} placement="top" styles={{ root: { maxWidth: 360 } }}><span className="cd-chip">{行.命中项目数} 个项目要教练</span></Tooltip> : <span className="cd-muted">本周无</span>}
        </span>
        <span className="cd-cell cd-ell" data-k="卡点" data-tip={行.卡点 ? `${行.卡点.项目名}：${行.卡点.标题}（${行.卡点.类型}）` : undefined}>
          {行.卡点 ? `${行.卡点.标题 || 行.卡点.类型}（${行.卡点.类型}）` : "—"}
        </span>
        <span className="cd-cell cd-ell" data-k="下一步" data-tip={行.下一步 ? `${行.下一步.项目名}：${行.下一步.文字 ?? ""}` : undefined}>
          {行.下一步 ? `${fmtDate(行.下一步.时间)} ${行.下一步.文字 ?? ""}`.trim() : "—"}
        </span>
      </button>
      {开 && (
        <div className="cd-detail wmod-in" data-testid="coach-desk-detail">
          {行.项目们.length === 0 ? <p className="cd-muted">没有在推的项目</p> : (
            <ul className="cd-plist">
              {行.项目们.map((p) => (
                <li key={p.id} className="cd-proj">
                  <div className="cd-proj-main">
                    <span className="cd-ell cd-pname">{p.名}</span>
                    <span className="cd-muted cd-ell">{p.节点 || "—"}　下一步：{p.下一步 ? `${fmtDate(p.下一步.时间)} ${p.下一步.文字 ?? ""}`.trim() : "—"}</span>
                    {p.命中.length > 0 ? (
                      <ul className="cd-why">{p.命中.map((m, i) => <li key={i} className="cd-ell">{m.理由}</li>)}</ul>
                    ) : null}
                  </div>
                  {p.能发主题 && !视图中 && <Button onClick={() => 发(p)}>发起教练主题</Button>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </li>
  );
}

export default function CoachDeskView({ 数据 }: { 数据: 教练台数据 }) {
  const [开, set开] = useListKeep<string | null>("list-keep:coach-desk:open", 数据.行们.find((x) => x.命中项目数 > 0)?.id ?? null);
  const [发, set发] = useState<教练台项目 | null>(null);
  const 开着的规则 = Object.entries(数据.配置).filter(([, v]) => v.开).length;
  return (
    <div className="cd-page wmod-page">
      <PageHead 副题明写 title="销售管理工作台" subtitle={`我带的人 ${数据.行们.length} 位；${开着的规则} 条触发规则开着（规则由系统管理员在 设置 › ${AI页签名} 里改）`} />
      {数据.行们.length === 0 ? <p className="cdesk-empty wmod">你名下还没有直属或虚线下属</p> : (
        <div className="cd-block wmod">
          <div className="cd-head" aria-hidden>
            <span>成员</span><span>在推项目</span><span>本周要教练</span><span>最新卡点</span><span>下一步</span>
          </div>
          <ul className="cd-list" aria-label="我带的人">
            {数据.行们.map((r) => <PersonRow key={r.id} 行={r} 开={开 === r.id} 点={() => set开(开 === r.id ? null : r.id)} 发={set发} />)}
          </ul>
        </div>
      )}
      {发 && <StartTopicModal 项目={发} 关={() => set发(null)} />}
    </div>
  );
}
