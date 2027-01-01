"use client";

/**
 * 联系人还没要到号码（T-1207）：能先建（姓名、联系方式至少一项），那一行标「缺号码」、点它直接补填；
 * 同名又没号码的再建一次，先问是不是同一位。节点必填要的号码照旧拦（lib/project/required.ts），这里不管。
 */
import { Button, Tag } from "antd";
import { 联系人缺联系方式 } from "@/lib/biz-core/required";
import type { ContactRow } from "./types";

/** 一条联系方式都没有（手机、座机、微信、邮箱……都算），判法同节点必填 */
export const 缺号码 = (c: ContactRow) => 联系人缺联系方式({ ...c, contactMethods: c.号码们 ?? [] });

export function 缺号码标({ 名, 补 }: { 名: string; 补?: () => void }) {
  const 标 = <Tag color="warning">缺号码</Tag>;
  return 补 ? <Button type="link" size="small" className="rcd-link-btn" aria-label={`给联系人 ${名 || "—"} 补号码`} onClick={补}>{标}</Button> : 标;
}

export const 同名没号码的 = (们: readonly ContactRow[] | undefined, 名: unknown) => {
  const n = typeof 名 === "string" ? 名.trim() : "";
  return n ? 们?.find((c) => c.name.trim() === n && 缺号码(c)) : undefined;
};
