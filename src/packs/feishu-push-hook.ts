"use client";
/** 装配层：设置页「飞书推送」那一行（解耦，T-1707）。钩子照常调用；没装飞书 = 不读，那一行不出 */
import { 装着 } from "./installed";
import { useFeishuPush as use飞书推送 } from "@/packs/feishu/ui/settings/FeishuPushSwitch";

export const useFeishuPush = (x: NonNullable<Parameters<typeof use飞书推送>[0]> = {}) => use飞书推送({ ...x, 读: 装着("飞书") && (x.读 ?? true) });
