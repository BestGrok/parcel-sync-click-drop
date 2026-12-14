import prisma from "../../db.server";
import { PrismaStore } from "../sync/prismaStore.server";

export const store = new PrismaStore(prisma);
export const deleteSessions = async (shop: string) => {
  await prisma.session.deleteMany({ where: { shop } });
};
