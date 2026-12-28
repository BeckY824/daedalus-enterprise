/** T-1447：名片打不开的人，那一格给不给点（公海里系统管理员还要能删） */
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { ContactAttachmentsButton } from "@/app/(app)/customers/[id]/ContactAttachments";
import { 名片打不开话 } from "@/lib/attachment-rules";

vi.mock("@/components/AttachmentsPanel", () => ({ default: () => null }));
const 画 = (参: { 只读: boolean; 能删?: boolean }) =>
  renderToStaticMarkup(h(ContactAttachmentsButton, { contactId: "c1", 名字: "样本", 起始个数: 1, 分类: "名片", 打不开: true, ...参 }));

it("只读又不能删：只有张数和原因，不给点", () => {
  const 出 = 画({ 只读: true });
  expect(出).not.toContain("<button");
  expect(出).toContain(名片打不开话);
});
it("只读但能删（公海里系统管理员）、能改的人：照样点得进去", () => {
  expect(画({ 只读: true, 能删: true })).toContain("<button");
  expect(画({ 只读: false })).toContain("<button");
});
