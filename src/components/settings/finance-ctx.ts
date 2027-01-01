/**
 * 设置页的财务卡从组织架构共用上下文里用到的那几格（T-1798）：财务包不借设置页的类型。
 * 两道拦的形状归财务包，由用的一方传进来。
 */
import type { ReactElement } from "react";
import type { useSettingsNote } from "@/components/settings/InlineNote";

export type 财务卡上下文<拦法 = unknown> = {
  value: {
    成员: { id: string; name: string }[];
    财务两道拦?: 拦法;
    财务管理开?: boolean;
    可标已开票?: string[];
    可标已开票候选?: string[];
    可标已开票停用?: { id: string; name: string }[];
  };
  能改: boolean;
  忙: (键: string) => boolean;
  占: (键: string, 开: boolean) => void;
  刷新: (键: string) => void;
  就地: Pick<ReturnType<typeof useSettingsNote>[0], "success" | "error">;
  存: (键: string, f: () => Promise<{ ok: boolean; error?: string; 提示?: string; 要确认?: string }>) => Promise<{ ok: boolean; error?: string }>;
  只看: false | ReactElement;
};
