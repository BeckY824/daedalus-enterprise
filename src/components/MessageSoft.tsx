"use client";
import { App } from "antd";
import { 软提示合并 } from "@/lib/message-soft";

/** 放在 <App> 里面：把 App.useApp() 给出的 message 也接上「成功 / 提示只留最新一条」（见 lib/message-soft.ts） */
export default function MessageSoft() {
  软提示合并(App.useApp().message);
  return null;
}
