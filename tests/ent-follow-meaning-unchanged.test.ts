/** 741：改已有的跟进，内容没动时不说无意义；任务 / 提醒改成沟通类型的除外（服务端当新记一条沟通照判） */
import { describe, expect, it } from "vitest";
import { 内容没动不说 } from "@/components/FollowMeaningLine";

describe("内容没动不说", () => {
  it("沟通改沟通、内容没动：不说", () => {
    expect(内容没动不说({ 新内容: "开店 ", 旧内容: "开店", 旧类型: "PHONE", 新类型: "MEETING" })).toBe(true);
  });
  it("内容改了：要说", () => {
    expect(内容没动不说({ 新内容: "开店了", 旧内容: "开店", 旧类型: "PHONE", 新类型: "PHONE" })).toBe(false);
  });
  it("任务 / 提醒改成沟通、内容没动：要说", () => {
    expect(内容没动不说({ 新内容: "开店", 旧内容: "开店", 旧类型: "TASK", 新类型: "PHONE" })).toBe(false);
    expect(内容没动不说({ 新内容: "开店", 旧内容: "开店", 旧类型: "REMIND", 新类型: "WHATSAPP" })).toBe(false);
  });
  it("任务改提醒、沟通改任务：仍不说", () => {
    expect(内容没动不说({ 新内容: "开店", 旧内容: "开店", 旧类型: "TASK", 新类型: "REMIND" })).toBe(true);
    expect(内容没动不说({ 新内容: "开店", 旧内容: "开店", 旧类型: "PHONE", 新类型: "TASK" })).toBe(true);
  });
});
