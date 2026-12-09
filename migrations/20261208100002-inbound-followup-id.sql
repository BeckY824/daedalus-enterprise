-- 飞书入站直写（E-1083）：直写成功后记下建出来的那条跟进 id。只加列，说明见 prisma/schema.prisma 的 InboundCommunicationIngest。
ALTER TABLE "InboundCommunicationIngest" ADD COLUMN "followUpId" TEXT;
