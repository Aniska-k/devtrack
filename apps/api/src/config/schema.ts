import { z } from "zod";

export const environmentSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().trim().min(1).max(255).default("127.0.0.1"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(10).default(0),
  MONGODB_URI: z
    .string()
    .url()
    .refine((value) => value.startsWith("mongodb+srv://"), {
      message: "Must be a MongoDB Atlas SRV URI beginning with mongodb+srv://",
    }),
  JWT_SECRET: z.string().min(32, "Must contain at least 32 characters"),
});

export type ApiEnvironment = z.infer<typeof environmentSchema>;

export function parseEnvironment(source: NodeJS.ProcessEnv): ApiEnvironment {
  const parsedEnvironment = environmentSchema.safeParse(source);
  if (!parsedEnvironment.success) {
    const details = parsedEnvironment.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    throw new Error(`Invalid API environment configuration:\n${details}`);
  }
  return parsedEnvironment.data;
}
