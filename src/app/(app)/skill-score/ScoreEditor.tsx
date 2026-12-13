"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { App, Button, Modal, Segmented } from "antd";
import { InfoTip } from "@/components/SchemeC";
import { 动作出错话 } from "@/lib/stale-deploy";
import { 分数范围, 能力们, type 五项分, type 打分方 } from "@/lib/enterprise/skill-score-rules";
import { 提交能力分 } from "./actions";

type 草 = Partial<Record<keyof 五项分, number>>;
const 档 = Array.from({ length: 分数范围.最大 - 分数范围.最小 + 1 }, (_, i) => 分数范围.最小 + i);

/**
 * 一行上的「打分 / 自评」按钮 + 弹窗：五项各选 1–5，五项都选了才能交。已经交过的带出原分（再交 = 改，留痕）。
 * 能不能打由服务端算好传进来（能），这里只画；点交以后服务端还会再判一遍（开关、切换视图、范围）
 */
export default function ScoreEditor({ 被评人, 名, 月, 能, 已有 }: {
  被评人: string; 名: string; 月: string;
  能: { 上级: boolean; 自评: boolean };
  已有: { 上级: { 分: 五项分; 次: number } | null; 自评: { 分: 五项分; 次: number } | null };
}) {
  const { message } = App.useApp();
  const router = useRouter();
  const [开, 设开] = useState<打分方 | null>(null);
  const [草, 设草] = useState<草>({});
  const [忙, 开始] = useTransition();
  const 打开 = (方: 打分方) => { 设草(已有[方]?.分 ?? {}); 设开(方); };
  const 还差 = 能力们.filter(({ 键 }) => typeof 草[键] !== "number").map(({ 名: 项 }) => 项);
  const 齐 = 还差.length === 0;
  const 交 = () => {
    if (!开 || !齐) return;
    const 方 = 开;
    开始(async () => {
      try {
        const r = await 提交能力分(被评人, 方, 草 as 五项分, 已有[方]?.次 ?? 0, 月);
        if (!r.ok) return void message.error(r.error);
        message.success(r.覆盖了他人 ? "已保存（覆盖了别人刚交的分）" : "已保存");
        设开(null);
        router.refresh();
      } catch (e) {
        message.error(动作出错话(e, "没成功，请稍后再试"));
      }
    });
  };
  if (!能.上级 && !能.自评) return null;
  return (
    <>
      {能.上级 && <Button size="small" onClick={() => 打开("上级")} data-testid="skill-score-rate">{已有.上级 ? "改分" : "打分"}</Button>}
      {能.自评 && <Button size="small" onClick={() => 打开("自评")} data-testid="skill-score-self">{已有.自评 ? "改自评" : "自评"}</Button>}
      <Modal open={!!开} title={`${开 === "自评" ? "自评" : `给${名}打分`} · ${月}`} onCancel={() => 设开(null)} okText="保存" cancelText="取消"
        okButtonProps={{ disabled: !齐 || 忙 }} confirmLoading={忙} onOk={交} destroyOnHidden>
        <ul className="ss-edit-list">
          {能力们.map(({ 键, 名: 项, 说明 }) => (
            <li key={键} className="ss-edit-row">
              <span className="ss-edit-name">{项}<InfoTip text={说明} label={`${项}说明`} /></span>
              <Segmented size="small" value={草[键] ?? 0} onChange={(v) => 设草({ ...草, [键]: Number(v) })} aria-label={`${项}打分`}
                options={档.map((n) => ({ value: n, label: String(n) }))} />
            </li>
          ))}
        </ul>
        {!齐 && <p className="muted" role="status" data-testid="skill-score-missing">还差：{还差.join("、")}</p>}
        <p className="muted">每项 {分数范围.最小}–{分数范围.最大} 分，五项都要打；{开 === "自评" ? "上级打分后就不能再改" : "这个月内可以再改"}，每次改动都有记录。</p>
      </Modal>
    </>
  );
}
