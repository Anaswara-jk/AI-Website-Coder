import 'dotenv/config'
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import prisma from "./prisma";

const trustedOrigins = process.env.TRUSTED_ORIGINS?.split(',') || [];

export const auth = betterAuth({
  database: prismaAdapter(prisma, {
    provider: "postgresql",
  }),

  emailAndPassword: {
    enabled: true,
  },

  user: {
    deleteUser: { enabled: true },
  },

  trustedOrigins,
  baseURL: process.env.BETTER_AUTH_URL!,
  secret: process.env.BETTER_AUTH_SECRET!,

  /** ✅ THIS IS THE ONLY SUPPORTED HOOK */
  after: async ({ action, result }:{ action:any, result:any }) => {
    // Trigger ONLY after user signup
    if (action === "user.create" && result?.user?.id) {
      await prisma.user.update({
        where: { id: result.user.id },
        data: {
          credits: 20,
          totalCreation: 0,
        },
      });
    }
  },
});
