export const COPILOT_PROVIDER = Symbol("COPILOT_PROVIDER");

export interface CopilotProvider {
  reply(prompt: string): Promise<string>;
}

class FixtureCopilotProvider implements CopilotProvider {
  constructor(private readonly fail: boolean) {}

  async reply(prompt: string): Promise<string> {
    if (this.fail) throw new Error("Copilot fixture failure.");
    const text = prompt.toLowerCase();
    if (/\b(plan|planning|schedule)\b/.test(text)) {
      return "Write down the outcome you want, pick one action to start with, and reserve a short block to work on it. Leave time to review what changed.";
    }
    if (/\b(priority|prioritize|priorities)\b/.test(text)) {
      return "List your choices, mark what is time-sensitive, then choose the one with the clearest impact. What would count as done today?";
    }
    return "Start by naming the outcome you want. What is one step you could take toward it, and what might get in the way?";
  }
}

export function createCopilotProvider(
  env: NodeJS.ProcessEnv,
): CopilotProvider | null {
  const host = env.HOST ?? "127.0.0.1";
  const local =
    [undefined, "development", "test"].includes(env.NODE_ENV) &&
    ["127.0.0.1", "::1", "localhost"].includes(host);
  if (!local || env.COPILOT_FIXTURE === "OFF") return null;
  return new FixtureCopilotProvider(env.COPILOT_FIXTURE === "FAIL");
}
