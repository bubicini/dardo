export function configuredGovernor(env?: NodeJS.ProcessEnv): {
  take(method: string, params?: unknown[], priority?: number): string | null;
  status(): { active: boolean; open: boolean; credits: number; remaining: number };
} | null;
