import { config as loadDotEnv } from "dotenv";
import { z } from "zod";

loadDotEnv();

const environmentSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  MONGODB_URI: z
    .string()
    .url()
    .refine((value) => value.startsWith("mongodb+srv://"), {
      message: "Must be a MongoDB Atlas SRV URI beginning with mongodb+srv://",
    }),
});

const parsedEnvironment = environmentSchema.safeParse(process.env);

if (!parsedEnvironment.success) {
  const details = parsedEnvironment.error.issues
    .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
    .join("\n");
  throw new Error(`Invalid API environment configuration:\n${details}`);
}

export const env = parsedEnvironment.data;
