/**
 * TaskProvider abstraction layer
 * 
 * Provides a unified interface for task management across multiple backends:
 * - Microsoft To Do
 * - Microsoft Planner
 * - Azure DevOps
 * - Todoist (legacy)
 */

export interface TaskInput {
  title: string;
  description?: string;
  dueDate?: string;
  priority?: "p1" | "p2" | "p3" | "p4";
  labels?: string[];
  containerId?: string;
  laneId?: string;
  parentId?: string;
  assignee?: string;
  duration?: string;
}

export interface TaskResult {
  id: string;
  title: string;
  description?: string;
  dueDate?: string;
  priority?: "p1" | "p2" | "p3" | "p4";
  labels?: string[];
  containerId?: string;
  laneId?: string;
  parentId?: string;
  assignee?: string;
  duration?: string;
  completed: boolean;
  createdAt: string;
  updatedAt: string;
  url?: string;
}

export interface TaskFilter {
  containerId?: string;
  laneId?: string;
  assignee?: string;
  completed?: boolean;
  labels?: string[];
  parentId?: string;
  since?: string;
  until?: string;
}

export interface TaskContainer {
  id: string;
  name: string;
  type: "project" | "plan" | "area";
}

export interface TaskLane {
  id: string;
  name: string;
  containerId: string;
}

export interface TaskProviderCapabilities {
  supportsSubtasks: boolean;
  supportsLabels: boolean;
  supportsPriority: boolean;
  supportsDuration: boolean;
  supportsAssignment: boolean;
  supportsLanes: boolean;
  supportsRecurring: boolean;
  supportsAttachments: boolean;
  supportsComments: boolean;
}

export interface TaskProvider {
  readonly name: string;
  readonly capabilities: TaskProviderCapabilities;

  createTask(input: TaskInput): Promise<TaskResult>;
  updateTask(id: string, input: Partial<TaskInput>): Promise<TaskResult>;
  completeTask(id: string): Promise<void>;
  listTasks(filter?: TaskFilter): Promise<TaskResult[]>;
  getTask(id: string): Promise<TaskResult>;
  rescheduleTask(id: string, dueDate: string): Promise<TaskResult>;
  listContainers(): Promise<TaskContainer[]>;
  listLanes(containerId: string): Promise<TaskLane[]>;
}
