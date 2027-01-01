/**
 * F-062：项目下一步时间的有效时刻与解析。纯函数，一律北京墙钟，不靠宿主时区：北京和 UTC 两种宿主各跑一遍
 * （vitest 把 TZ 钉成 Asia/Shanghai，所以在用例里改 process.env.TZ）。
 */
import { describe, it, expect, afterAll } from "vitest";
import { 下一步有效时刻, 下一步墙钟, 解析下一步时间 } from "@/lib/project-core/next-step-time";
import { 截止说法, 已过期 } from "@/lib/deadline";
import { dayjs } from "@/lib/utils";
import { 规整沟通 } from "@/lib/project/wizard";
import type { 向导跟进 } from "@/lib/project/wizard";

const 原TZ = process.env.TZ;
afterAll(() => { process.env.TZ = 原TZ; });
const 京 = (s: string) => new Date(`${s.replace(" ", "T")}:00+08:00`);

for (const TZ of ["Asia/Shanghai", "UTC"]) {
  describe(`宿主时区 ${TZ}`, () => {
    const 设 = () => { process.env.TZ = TZ; };

    it("北京 00:00 = 只有日期 -> 当天 08:30；其余原样", () => {
      设();
      expect(下一步有效时刻(京("2026-12-04 00:00"))).toEqual(京("2026-12-04 08:30"));
      expect(下一步有效时刻(京("2026-12-04 08:30"))).toEqual(京("2026-12-04 08:30"));
      expect(下一步有效时刻(京("2026-12-04 15:00"))).toEqual(京("2026-12-04 15:00"));
      expect(下一步有效时刻(京("2026-12-04 23:59"))).toEqual(京("2026-12-04 23:59"));
      expect(下一步有效时刻(京("2026-12-04 00:01"))).toEqual(京("2026-12-04 00:01"));
    });

    it("北京日界：UTC 12-03 16:00 = 北京 12-04 00:00 -> 12-04 08:30；UTC 15:59 是北京 12-03 23:59 原样", () => {
      设();
      expect(下一步有效时刻(new Date("2026-12-03T16:00:00Z"))).toEqual(京("2026-12-04 08:30"));
      expect(下一步有效时刻(new Date("2026-12-03T15:59:00Z"))).toEqual(new Date("2026-12-03T15:59:00Z"));
    });

    it("字符串 ISO、空、非法", () => {
      设();
      expect(下一步有效时刻("2026-12-03T16:00:00.000Z")).toEqual(京("2026-12-04 08:30"));
      expect(下一步有效时刻(null)).toBeNull();
      expect(下一步有效时刻("乱写")).toBeNull();
      expect(下一步墙钟(京("2026-12-04 00:00"))).toBe("2026-12-04 08:30");
      expect(下一步墙钟(京("2026-12-04 15:05"))).toBe("2026-12-04 15:05");
    });

    it("解析：纯日期补 08:30；带钟点按北京墙钟；坏格式 null", () => {
      设();
      expect(解析下一步时间("2026-12-04")).toEqual(京("2026-12-04 08:30"));
      expect(解析下一步时间("2026-12-04 15:00")).toEqual(京("2026-12-04 15:00"));
      expect(解析下一步时间("2026-12-04T15:00")).toEqual(京("2026-12-04 15:00"));
      expect(解析下一步时间("2026-02-30")).toBeNull();
      expect(解析下一步时间("明天")).toBeNull();
    });

    it("规整沟通：纯日期 -> 08:30；带钟点原样；今天更早的钟点允许、昨天拒绝；带 Z 的 ISO 按瞬间", () => {
      设();
      const 跟 = (时间: string): 向导跟进 => ({ type: "PHONE", content: "聊了聊", occurredAt: "2026-12-03 01:00", 下一步时间: 时间 } as 向导跟进);
      const now = 京("2026-12-03 12:00");
      const 好 = (t: string) => 规整沟通(跟(t), { 要下一步: false, now });
      expect((好("2026-12-05") as { nextStepAt: Date }).nextStepAt).toEqual(京("2026-12-05 08:30"));
      expect((好("2026-12-05 15:00") as { nextStepAt: Date }).nextStepAt).toEqual(京("2026-12-05 15:00"));
      expect((好("2026-12-03 09:00") as { nextStepAt: Date }).nextStepAt).toEqual(京("2026-12-03 09:00"));
      expect(好("2026-12-02")).toMatchObject({ error: "下一步时间不能早于今天" });
      expect(好("2026-12-02 23:59")).toMatchObject({ error: "下一步时间不能早于今天" });
      expect(好("乱写")).toMatchObject({ error: "下一步时间格式不正确" });
      expect((好("2026-12-05T07:00:00.000Z") as { nextStepAt: Date }).nextStepAt).toEqual(new Date("2026-12-05T07:00:00.000Z"));
    });
  });
}

describe("显示口径（线上宿主 Asia/Shanghai）", () => {
    it("待办卡口径：老 00:00 写「明天 08:30」；今天 07:00 不标红、09:00 标红；逾期照旧", () => {
      process.env.TZ = "Asia/Shanghai"; // 显示走业务钟（线上固定 TZ=Asia/Shanghai），不在 UTC 宿主上验
      const 有效 = (d: Date) => 下一步有效时刻(d)!.toISOString();
      expect(截止说法(有效(京("2026-12-04 00:00")), dayjs(京("2026-12-03 12:00")))).toBe("明天 08:30");
      expect(截止说法(有效(京("2026-12-03 00:00")), dayjs(京("2026-12-03 07:00")))).toBe("今天 08:30");
      expect(已过期(有效(京("2026-12-03 00:00")), dayjs(京("2026-12-03 07:00")))).toBe(false);
      expect(已过期(有效(京("2026-12-03 00:00")), dayjs(京("2026-12-03 09:00")))).toBe(true);
      expect(截止说法(有效(京("2026-12-02 00:00")), dayjs(京("2026-12-03 07:00")))).toBe("逾期 1 天");
    });
});
