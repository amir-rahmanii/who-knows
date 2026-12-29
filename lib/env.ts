import { z } from "zod";

const publicEnvironmentSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
});

export type PublicEnvironment = z.infer<typeof publicEnvironmentSchema>;

/** Parse public runtime configuration at the seam where a Supabase adapter is created. */
export function readPublicEnvironment(
  values: NodeJS.ProcessEnv = process.env,
): PublicEnvironment {
  const result = publicEnvironmentSchema.safeParse(values);

  if (!result.success) {
    throw new Error(
      `Invalid public environment configuration: ${result.error.issues
        .map((issue) => issue.path.join(".") || issue.message)
        .join(", ")}`,
    );
  }

  return result.data;
}
