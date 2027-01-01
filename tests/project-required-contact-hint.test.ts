/** 所属联系人缺联系方式：判定规则不变（有联系方式才算填了），新增只是把「是哪一位」说出来供提示用 */
import { describe, it, expect } from "vitest";
import { 默认组织规则 } from "@/lib/project-core/org-rules";
import { 还差, 所属联系人缺联系方式, 联系人缺联系方式, type 必填数据 } from "@/lib/biz-core/required";

const 料 = (contactId: string | null, 联系人们: 必填数据["联系人们"]): 必填数据 => ({
  项目: { node: "潜客培育", contactId, nextStepAt: null, expectedDealAt: null, amount: 0, remark: null, acceptancePassed: false },
  客户: { phone: "13800000000", extra: null },
  有客户: true,
  联系人们,
  沟通节点们: [],
});
const 规则 = { ...默认组织规则, 节点推进: { 开: true, 必填: { 潜客培育: ["主联系人"] } } };

describe("所属联系人缺联系方式", () => {
  it("有联系人但没联系方式：还差所属联系人，且指出是哪一位", () => {
    const d = 料("k1", [{ id: "k1", name: "联系人戊", phone: null, email: null, wechat: null, contactMethods: [] }]);
    expect(还差(规则, d)).toContain("主联系人");
    expect(所属联系人缺联系方式(d)).toEqual({ id: "k1", name: "联系人戊" });
  });
  it("补上一条（座机在联系方式子表里也算）：不再差，也不再指人", () => {
    const d = 料("k1", [{ id: "k1", name: "联系人戊", phone: null, email: null, wechat: null, contactMethods: [{ kind: "landline", value: "010-12345678" }] }]);
    expect(还差(规则, d)).not.toContain("主联系人");
    expect(所属联系人缺联系方式(d)).toBeNull();
  });
  it("没选联系人 / 没读号码 / 姓名占位：不指人（原提示不变）", () => {
    expect(所属联系人缺联系方式(料(null, []))).toBeNull();
    expect(所属联系人缺联系方式(料("k1", [{ id: "k1", name: "联系人戊" }]))).toBeNull();
    expect(所属联系人缺联系方式(料("k1", [{ id: "k1", name: "未知", contactMethods: [] }]))).toBeNull();
    expect(联系人缺联系方式({ id: "k1", name: "a" })).toBe(false);
  });
});
