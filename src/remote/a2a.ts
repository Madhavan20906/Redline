// A2A 1.0 JSON-RPC for the "Redline Reviewer" agent connector: the subset Jira calls on a
// non-streaming, non-push connector (SendMessage, GetTask, CancelTask). Every task finishes inside
// SendMessage, so tasks are terminal the moment they exist. No LLM: the engine decides.

export interface Invocation { invocationType?: string; issueKey?: string; text: string }
export interface Task {
  id: string;
  contextId: string;
  status: { state: 'TASK_STATE_COMPLETED'; timestamp: string; message: { role: 'ROLE_AGENT'; parts: { text: string }[]; messageId: string; taskId: string; contextId: string } };
}
export interface AgentDeps { review(inv: Invocation): Promise<string>; newId(): string; now(): string }

type Rpc = { jsonrpc: '2.0'; id: string | number | null } & ({ result: unknown } | { error: { code: number; message: string; data?: unknown[] } });

const TASK_PREFIX = 'rl-';
// shortcut: per-isolate memory, best effort; GetTask falls back to a generic completed task. Use KV if Jira ever re-reads old tasks' text.
const tasks = new Map<string, Task>();

const errorInfo = (reason: string) => [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason, domain: 'a2a-protocol.org' }];
const fail = (id: Rpc['id'], code: number, message: string, reason?: string): Rpc =>
  ({ jsonrpc: '2.0', id, error: { code, message, ...(reason ? { data: errorInfo(reason) } : {}) } });

/** Pulls the work item and invocation type out of SendMessage params (data part on work item invocations). */
export function parseInvocation(params: unknown): Invocation {
  const parts = ((params as { message?: { parts?: unknown[] } })?.message?.parts ?? []) as { text?: unknown; data?: Record<string, unknown> }[];
  const text = parts.map((p) => (typeof p.text === 'string' ? p.text : '')).filter(Boolean).join('\n');
  const data = parts.find((p) => p.data && typeof p.data === 'object')?.data ?? {};
  const issue = data.issue as { fields?: { key?: unknown } } | undefined;
  const key = typeof issue?.fields?.key === 'string' ? issue.fields.key : undefined;
  return { invocationType: typeof data.invocationType === 'string' ? data.invocationType : undefined, issueKey: key, text };
}

function makeTask(deps: AgentDeps, contextId: string, text: string, id = TASK_PREFIX + deps.newId()): Task {
  return {
    id, contextId,
    status: { state: 'TASK_STATE_COMPLETED', timestamp: deps.now(), message: { role: 'ROLE_AGENT', parts: [{ text }], messageId: deps.newId(), taskId: id, contextId } },
  };
}

export async function handleRpc(raw: string, deps: AgentDeps): Promise<Rpc> {
  let req: { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: unknown };
  try { req = JSON.parse(raw); } catch { return fail(null, -32700, 'Parse error'); }
  const id = typeof req?.id === 'string' || typeof req?.id === 'number' ? req.id : null;
  if (req?.jsonrpc !== '2.0' || typeof req.method !== 'string') return fail(id, -32600, 'Invalid request');
  const taskId = (req.params as { id?: unknown })?.id;

  switch (req.method) {
    case 'SendMessage': {
      if (!(req.params as { message?: unknown })?.message) return fail(id, -32602, 'Invalid params: message is required');
      const contextId = (req.params as { message: { contextId?: unknown } }).message.contextId;
      const task = makeTask(deps, typeof contextId === 'string' ? contextId : deps.newId(), await deps.review(parseInvocation(req.params)));
      tasks.set(task.id, task);
      if (tasks.size > 500) tasks.delete(tasks.keys().next().value!);
      return { jsonrpc: '2.0', id, result: { task } };
    }
    case 'GetTask': {
      if (typeof taskId !== 'string' || !taskId.startsWith(TASK_PREFIX)) return fail(id, -32001, 'Task not found', 'TASK_NOT_FOUND');
      return { jsonrpc: '2.0', id, result: tasks.get(taskId) ?? makeTask(deps, deps.newId(), 'Redline finished this review. The result is in the comment on the work item.', taskId) };
    }
    case 'CancelTask':
      if (typeof taskId !== 'string' || !taskId.startsWith(TASK_PREFIX)) return fail(id, -32001, 'Task not found', 'TASK_NOT_FOUND');
      return fail(id, -32002, 'Task is already complete', 'TASK_NOT_CANCELABLE');
    default:
      return fail(id, -32601, 'Method not found');
  }
}
