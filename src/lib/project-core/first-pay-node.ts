import { 同名们 } from "./stage-dict";

export const 首款节点 = "首款到账";
/** 这个节点是不是「首款到账」（旧名「首款支付」也认） */
export const 是首款节点 = (node: string | null | undefined): boolean => !!node && 同名们(node).includes(首款节点);
