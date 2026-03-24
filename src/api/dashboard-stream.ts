type DashboardListener = (type: string, data: unknown) => void;

const listeners = new Set<DashboardListener>();

export function subscribeDashboardEvents(listener: DashboardListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function publishDashboardEvent(type: string, data: unknown): void {
  for (const listener of listeners) {
    try {
      listener(type, data);
    } catch (error) {
      console.error("[max] Dashboard event listener failed:", error);
    }
  }
}
