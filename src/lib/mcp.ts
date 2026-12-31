import { env } from 'cloudflare:workers';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';
import * as db from './db';
import { getUserByEmail, type User } from './users';
import { todayISO, splitOverdueAndToday, groupUpcoming, DEFAULT_TIMEZONE } from './dates';
import { descriptionField, hrefField, repeatRuleField, timeString } from './validation';

function toolResult(data: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(data) }] };
}

function toolError(message: string) {
  return { content: [{ type: 'text' as const, text: message }], isError: true };
}

// A task shaped for a tool response — the DB row plus nothing the caller
// can't use (no user_id, no position).
function taskView(task: db.Task) {
  return {
    id: task.id,
    title: task.title,
    projectId: task.project_id,
    sectionId: task.section_id,
    parentTaskId: task.parent_task_id,
    description: task.description,
    href: task.href,
    dueDate: task.due_date,
    dueTime: task.due_time,
    priority: task.priority,
    repeatRule: task.repeat_rule,
    done: task.done_at !== null,
  };
}

function projectView(project: db.Project) {
  return { id: project.id, name: project.name, type: project.type, isInbox: project.is_inbox === 1 };
}

function sectionView(section: db.Section) {
  return { id: section.id, projectId: section.project_id, name: section.name };
}

/** Resolves a project by id or (case-insensitive) name; omitted means Inbox. */
async function resolveProject(userId: number, ref: string | undefined): Promise<db.Project | null> {
  const projects = await db.listProjects(env.DB, userId);
  if (!ref) return projects.find((p) => p.is_inbox === 1) ?? null;
  const trimmed = ref.trim();
  return (
    projects.find((p) => String(p.id) === trimmed) ??
    projects.find((p) => p.name.toLowerCase() === trimmed.toLowerCase()) ??
    null
  );
}

// Hints for clients that decide from them what may run without asking: an iPhone
// widget only loads by itself from tools marked read-only.
const READS = { readOnlyHint: true };
const ADDS = { readOnlyHint: false, destructiveHint: false };
const DELETES = { readOnlyHint: false, destructiveHint: true };

export function buildServer(user: User): McpServer {
  const server = new McpServer({ name: 'waddle', version: '1.0.0' });

  server.registerTool(
    'list_projects',
    { annotations: READS, title: 'List projects', description: 'Lists every project, including the Inbox, with its id, name, and private/work type.' },
    async () => {
      const projects = await db.listProjects(env.DB, user.id);
      return toolResult(projects.map(projectView));
    },
  );

  server.registerTool(
    'list_today',
    { annotations: READS, title: "List today's tasks", description: 'Lists open tasks that are overdue or due today.' },
    async () => {
      const tasks = await db.listOpenDatedTasks(env.DB, user.id);
      const today = todayISO(undefined, env.TIMEZONE ?? DEFAULT_TIMEZONE);
      const { overdue, today: dueToday } = splitOverdueAndToday(tasks, today);
      return toolResult({ today, overdue: overdue.map(taskView), dueToday: dueToday.map(taskView) });
    },
  );

  server.registerTool(
    'list_upcoming',
    { annotations: READS,
      title: 'List upcoming tasks',
      description: 'Lists open tasks due after today, grouped by date, up to a number of days ahead (default 7).',
      inputSchema: { days: z.number().int().positive().max(90).optional().describe('How many days ahead to include (default 7)') },
    },
    async ({ days = 7 }) => {
      const tasks = await db.listOpenDatedTasks(env.DB, user.id);
      const today = todayISO(undefined, env.TIMEZONE ?? DEFAULT_TIMEZONE);
      const cutoff = new Date(`${today}T00:00:00`);
      cutoff.setDate(cutoff.getDate() + days);
      const cutoffISO = cutoff.toISOString().slice(0, 10);
      const groups = groupUpcoming(tasks, today).filter((g) => g.date <= cutoffISO);
      return toolResult(groups.map((g) => ({ date: g.date, tasks: g.tasks.map(taskView) })));
    },
  );

  server.registerTool(
    'list_project_tasks',
    { annotations: READS,
      title: 'List a project\'s tasks',
      description: 'Lists all tasks (open and done, top-level and subtasks) in one project, matched by id or name (e.g. "Inbox").',
      inputSchema: { project: z.string().describe('Project id or name') },
    },
    async ({ project }) => {
      const resolved = await resolveProject(user.id, project);
      if (!resolved) return toolError(`No project matches "${project}".`);
      const tasks = await db.listTasksByProject(env.DB, user.id, resolved.id);
      return toolResult({ project: projectView(resolved), tasks: tasks.map(taskView) });
    },
  );

  server.registerTool(
    'create_project',
    { annotations: ADDS,
      title: 'Create a project',
      description: 'Creates a new project. Defaults to type "work" if not given.',
      inputSchema: {
        name: z.string().min(1).describe('Project name'),
        type: z.enum(['private', 'work']).optional().describe('Defaults to "work"'),
      },
    },
    async ({ name, type }) => {
      const project = await db.createProject(env.DB, user.id, name, type);
      return toolResult(projectView(project));
    },
  );

  server.registerTool(
    'create_section',
    { annotations: ADDS,
      title: 'Create a section',
      description: 'Creates a section inside a project, matched by id or name (e.g. "Inbox") — tasks can then be filed into it from the app.',
      inputSchema: {
        project: z.string().describe('Project id or name'),
        name: z.string().min(1).describe('Section name'),
      },
    },
    async ({ project, name }) => {
      const resolved = await resolveProject(user.id, project);
      if (!resolved) return toolError(`No project matches "${project}".`);
      const section = await db.createSection(env.DB, user.id, resolved.id, name);
      return toolResult(sectionView(section));
    },
  );

  server.registerTool(
    'create_task',
    { annotations: ADDS,
      title: 'Create a task',
      description: 'Creates a task. Defaults to the Inbox project and priority 4 (lowest) if not given.',
      inputSchema: {
        title: z.string().min(1).describe('Task title'),
        project: z.string().optional().describe('Project id or name — defaults to Inbox'),
        dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('YYYY-MM-DD'),
        dueTime: timeString.describe('HH:MM, 24h. Only takes effect if dueDate is also set, and if the user has notifications turned on — triggers a push notification at that time.'),
        priority: z.number().int().min(1).max(4).optional().describe('1 (urgent) to 4 (lowest, default)'),
        description: descriptionField,
        href: hrefField.describe('A link — a bare domain like "example.com" is fine, https:// is assumed'),
        parentTaskId: z.number().int().positive().optional().describe('Set to create this as a subtask'),
        repeatRule: repeatRuleField.describe(
          'Repeat on completion: "daily", "weekly", "monthly", or "every:N:days". Only takes effect if dueDate is set — completing the task then creates its next occurrence.',
        ),
      },
    },
    async ({ title, project, dueDate, dueTime, priority, description, href, parentTaskId, repeatRule }) => {
      const resolved = await resolveProject(user.id, project);
      if (!resolved) return toolError(`No project matches "${project}".`);
      try {
        const task = await db.createTask(env.DB, user.id, {
          projectId: resolved.id,
          parentTaskId: parentTaskId ?? null,
          title,
          description: description ?? null,
          href: href ?? null,
          dueDate: dueDate ?? null,
          dueTime: dueTime ?? null,
          priority,
          repeatRule: repeatRule ?? null,
        });
        return toolResult(taskView(task));
      } catch (err) {
        if (err instanceof db.NotFoundError) return toolError(err.message);
        throw err;
      }
    },
  );

  server.registerTool(
    'update_task',
    { annotations: ADDS,
      title: 'Edit a task',
      description: 'Changes a task: reschedule, rename, move or reprioritise it. Only the fields you pass change. Pass null to clear a date, time, description, link or repeat rule.',
      inputSchema: {
        taskId: z.number().int().positive(),
        title: z.string().trim().min(1).optional(),
        project: z.string().optional().describe('Project id or name to move the task to'),
        dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional().describe('YYYY-MM-DD'),
        dueTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional().describe('HH:MM, 24h'),
        priority: z.number().int().min(1).max(4).optional().describe('1 (urgent) to 4 (lowest)'),
        description: descriptionField,
        href: hrefField,
        repeatRule: repeatRuleField.describe('"daily", "weekly", "monthly" or "every:N:days"'),
      },
    },
    async ({ taskId, project, ...changes }) => {
      let projectId: number | undefined;
      if (project !== undefined) {
        const resolved = await resolveProject(user.id, project);
        if (!resolved) return toolError(`No project matches "${project}".`);
        projectId = resolved.id;
      }
      try {
        await db.updateTask(env.DB, user.id, taskId, { ...changes, projectId });
        return toolResult({ taskId, updated: true });
      } catch (err) {
        if (err instanceof db.NotFoundError) return toolError(err.message);
        throw err;
      }
    },
  );

  server.registerTool(
    'toggle_task_done',
    { annotations: ADDS,
      title: 'Toggle a task done/open',
      description: 'Flips a task between done and open — check its current "done" state first if that matters.',
      inputSchema: { taskId: z.number().int().positive() },
    },
    async ({ taskId }) => {
      try {
        const { nextOccurrenceCreated } = await db.toggleTaskDone(env.DB, user.id, taskId);
        return toolResult({ taskId, toggled: true, nextOccurrenceCreated });
      } catch (err) {
        if (err instanceof db.NotFoundError) return toolError(err.message);
        throw err;
      }
    },
  );

  server.registerTool(
    'delete_task',
    { annotations: DELETES,
      title: 'Delete a task',
      description: 'Permanently deletes a task and any of its subtasks.',
      inputSchema: { taskId: z.number().int().positive() },
    },
    async ({ taskId }) => {
      try {
        await db.deleteTask(env.DB, user.id, taskId);
        return toolResult({ taskId, deleted: true });
      } catch (err) {
        if (err instanceof db.NotFoundError) return toolError(err.message);
        throw err;
      }
    },
  );

  return server;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, mcp-session-id, mcp-protocol-version',
};

export const mcpPreflight = () => new Response(null, { status: 204, headers: CORS_HEADERS });

/** Answers one MCP request for an already authenticated user. */
export async function serveMcp(request: Request, user: User): Promise<Response> {
  // Stateless: a fresh server + transport per request. No session to keep,
  // since every tool call re-authenticates and re-queries the DB anyway.
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
  const server = buildServer(user);
  await server.connect(transport);
  const response = await transport.handleRequest(request);
  for (const [key, value] of Object.entries(CORS_HEADERS)) response.headers.set(key, value);
  return response;
}
