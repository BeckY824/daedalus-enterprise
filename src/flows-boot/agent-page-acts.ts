/**
 * 底层和公用动作（X³ 写库、存背调、建档后自动分配）和飞书包用到的页面动作「加载即登记」给 lib/biz-core/page-acts.ts（T-1798），由 instrumentation-node 引入。
 * 每个动作调用时才动态引它的模块取值：加载本文件不带进页面代码，用例里按模块路径 vi.mock 的照旧生效。
 */
import { 登记页面动作 } from "@/lib/biz-core/page-acts";

const 过程 = () => import("@/actions/project-process-actions");
const 项目 = () => import("@/app/(app)/projects/actions");
const 验证 = () => import("@/actions/project-verify-actions");
const 画像 = () => import("@/actions/project-profile-actions");
const 沟通 = () => import("@/actions/project-followup-actions");
const 客户页 = () => import("@/actions/customer-detail-actions");
const 客户 = () => import("@/actions/customer-actions");
const 线索 = () => import("@/app/(app)/leads/assign-actions");
const 删申 = () => import("@/app/(app)/delete-requests/actions");
const 待办 = () => import("@/actions/task-actions");

type 动作们 = {
  记项目进程Action: Awaited<ReturnType<typeof 过程>>["记项目进程Action"];
  改项目画像Action: Awaited<ReturnType<typeof 画像>>["改项目画像Action"];
  改项目节点: Awaited<ReturnType<typeof 项目>>["改项目节点"];
  终止项目进程: Awaited<ReturnType<typeof 项目>>["终止项目进程"];
  线索初判Action: Awaited<ReturnType<typeof 验证>>["线索初判Action"];
  市场复核Action: Awaited<ReturnType<typeof 验证>>["市场复核Action"];
  销售终验Action: Awaited<ReturnType<typeof 验证>>["销售终验Action"];
  总管理终判Action: Awaited<ReturnType<typeof 验证>>["总管理终判Action"];
  销售认领Action: Awaited<ReturnType<typeof 验证>>["销售认领Action"];
  记项目沟通Action: Awaited<ReturnType<typeof 沟通>>["记项目沟通Action"];
  saveFollowUp: Awaited<ReturnType<typeof 客户页>>["saveFollowUp"];
  saveCustomer: Awaited<ReturnType<typeof 客户>>["saveCustomer"];
  向导自动分配: Awaited<ReturnType<typeof 线索>>["向导自动分配"];
  saveContact: Awaited<ReturnType<typeof 客户页>>["saveContact"];
  deletePlan: Awaited<ReturnType<typeof 客户页>>["deletePlan"];
  deleteCustomers: Awaited<ReturnType<typeof 客户>>["deleteCustomers"];
  申请删除: Awaited<ReturnType<typeof 删申>>["申请删除"];
  savePlan: Awaited<ReturnType<typeof 客户页>>["savePlan"];
  completePlan: Awaited<ReturnType<typeof 待办>>["completePlan"];
};
declare module "@/lib/biz-core/page-acts" {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- 空接口是为了让登记方用 declare module 合并类型
  interface 页面动作表 extends 动作们 {}
}

登记页面动作({
  记项目进程Action: async (...a) => (await 过程()).记项目进程Action(...a),
  改项目画像Action: async (...a) => (await 画像()).改项目画像Action(...a),
  改项目节点: async (...a) => (await 项目()).改项目节点(...a),
  终止项目进程: async (...a) => (await 项目()).终止项目进程(...a),
  线索初判Action: async (...a) => (await 验证()).线索初判Action(...a),
  市场复核Action: async (...a) => (await 验证()).市场复核Action(...a),
  销售终验Action: async (...a) => (await 验证()).销售终验Action(...a),
  总管理终判Action: async (...a) => (await 验证()).总管理终判Action(...a),
  销售认领Action: async (...a) => (await 验证()).销售认领Action(...a),
  记项目沟通Action: async (...a) => (await 沟通()).记项目沟通Action(...a),
  saveFollowUp: async (...a) => (await 客户页()).saveFollowUp(...a),
  saveCustomer: async (...a) => (await 客户()).saveCustomer(...a),
  向导自动分配: async (...a) => (await 线索()).向导自动分配(...a),
  saveContact: async (...a) => (await 客户页()).saveContact(...a),
  deletePlan: async (...a) => (await 客户页()).deletePlan(...a),
  deleteCustomers: async (...a) => (await 客户()).deleteCustomers(...a),
  申请删除: async (...a) => (await 删申()).申请删除(...a),
  savePlan: async (...a) => (await 客户页()).savePlan(...a),
  completePlan: async (...a) => (await 待办()).completePlan(...a),
});
