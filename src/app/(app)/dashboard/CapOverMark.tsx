"use client";
/**
 * 首页一行小标记「名下 N 人超持有上限」（客户 11-29：首页一个小标记、点进去看名单，不弹窗、不每天推送；超上限是常态）。
 * 只给能管公海 / 分配的管理角色画；N = 0、持有上限没开 / 全不限不画（数据 lib/enterprise/cap-over-mark.ts 名下超上限的人）。
 * 「看名单」开一层轻量弹层：每人 姓名、持有 / 上限、超几个；底下一句找谁放宽。样式 = 首页待办那一行（home-cth-todo，方案 C 白条 data-pill）
 */
import { RightOutlined } from "@/components/icons";
import { useState } from "react";
import { Button, Modal } from "antd";
import { InfoTip, SchemeChip } from "@/components/SchemeC";
import type { 超上限的人 } from "@/lib/enterprise/cap-over-mark";

export default function CapOverMark({ 们 }: { 们: readonly 超上限的人[] | null | undefined }) {
  const [开, set开] = useState(false);
  if (!们?.length) return null;
  const 话 = `名下 ${们.length} 人超持有上限`;
  return (
    <div className="home-cth-todo" role="status" data-testid="home-cap-over" data-pill="cap">
      <SchemeChip kind="warn">超上限</SchemeChip>
      <span className="home-cth-todo-t" title={话}>{话}</span>
      <span className="home-reply-info"><InfoTip text="点「看名单」查看每人的持有 / 上限、超几个" /></span>
      <Button type="link" size="small" className="home-cth-todo-a" onClick={() => set开(true)} data-testid="home-cap-over-open">看名单 <RightOutlined aria-hidden /></Button>
      <Modal open={开} title={话} footer={null} onCancel={() => set开(false)} destroyOnHidden>
        <ul className="cap-over-list" data-testid="home-cap-over-list">
          {们.map((p) => (
            <li className="cap-over-row" key={p.id} data-testid="home-cap-over-row">
              <span className="cap-over-name" title={p.name}>{p.name}</span>
              <span className="cap-over-n nowrap">持有 {p.有} / 上限 {p.上限}</span>
              <span className="cap-over-x nowrap">超 {p.超} 个</span>
            </li>
          ))}
        </ul>
        <p className="cap-over-note">要放宽持有上限，请找系统管理员（设置 →「项目模式」→「项目持有上限」）。</p>
      </Modal>
    </div>
  );
}
