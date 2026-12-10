-- 飞书入站直写（E-1083）：解出来的文字 + 跟进卡 + 候选客户（认不出 / 多候选时留给发送人本人挑）。只加列，单独一个文件。
ALTER TABLE "InboundCommunicationIngest" ADD COLUMN "draftJson" TEXT;
