"use client";

import { CardSave } from "@/components/settings/SaveBar";
import { Button } from "antd";
import type { BusinessConfig } from "@/lib/business-config";
import { BUSINESS_PRESETS } from "@/lib/business-config";
import SaveButton from "@/components/SaveButton";

export default function BizPresets({ 企业版, value, 套了, 套用, onSave, 放弃 }: { 企业版: boolean; value: BusinessConfig; 套了: string | null; 套用: (名: string) => void; onSave: () => Promise<{ ok: boolean; error?: string }>; 放弃: () => void }) {
  return (
    <>
      {/* 企业版只有一种用法（business-config.ts 企业版锁定）：预设、模版、公海天数、项目模式开关、状态 / 阶段显示名、演示数据都是桌面端的，不摆 */}
      {!企业版 && <div className="biz-preset">
        <span>套用预设</span>
        {/* 教培那套不再给新用户（10-03：只有通用和外贸两个模版）；正在用它的老用户还看得到，免得「恢复」不回去 */}
        {Object.keys(BUSINESS_PRESETS).filter((名) => 名 !== "教培招生" || value.fields.school === "院校").map((名) => (
          <Button data-set-id="business.act.businesssettingstab1" key={名} size="small" type={套了 === 名 ? "primary" : "default"} ghost={套了 === 名} aria-pressed={套了 === 名} onClick={() => 套用(名)}>
            {名}
          </Button>
        ))}
        {套了 ? (
          <span className="biz-preset-todo" role="status">
            已填入「{套了}」，还没保存
            <Button data-set-id="business.act.businesssettingstab1" size="small" type="text" onClick={放弃}>放弃</Button>
            <CardSave><SaveButton size="small" disabled={false} 做={onSave}>保存</SaveButton></CardSave>
          </span>
        ) : (
          <i>把下面整组填好，还能再改</i>
        )}
      </div>}
    </>
  );
}
