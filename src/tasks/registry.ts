/**
 * TaskProvider registry with lazy loading
 * 
 * Manages provider registration and retrieval with dynamic imports
 * to avoid loading unused providers.
 */

import type { TaskProvider } from "./provider.js";

type ProviderFactory = () => Promise<TaskProvider>;

const providers = new Map<string, ProviderFactory>();

/**
 * Register a task provider with a lazy-loading factory function
 */
export function registerProvider(key: string, factory: ProviderFactory): void {
  providers.set(key, factory);
}

/**
 * Get a task provider by key
 * @throws Error if provider is not registered
 */
export async function getProvider(key: string): Promise<TaskProvider> {
  const factory = providers.get(key);
  if (!factory) {
    throw new Error(`Unknown task provider: ${key}. Available providers: ${Array.from(providers.keys()).join(", ")}`);
  }
  return factory();
}

// Register all available providers with lazy imports
registerProvider("todo", async () => {
  const { createTodoProvider } = await import("./providers/todo.js");
  return createTodoProvider();
});

registerProvider("planner", async () => {
  const { createPlannerProvider } = await import("./providers/planner.js");
  return createPlannerProvider();
});

registerProvider("ado", async () => {
  const { createAdoProvider } = await import("./providers/ado.js");
  return createAdoProvider();
});

registerProvider("todoist", async () => {
  const { createTodoistProvider } = await import("./providers/todoist-legacy.js");
  return createTodoistProvider();
});
