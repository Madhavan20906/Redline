import { Decision, GraphSource, SafetyNode } from './model';
import { samePath } from './files';

/** In-memory GraphSource: used by tests, the random generator, and as the shape both real sources must match. */
export class MemoryGraph implements GraphSource {
  private nodes = new Map<string, SafetyNode>();
  private edges = new Map<string, Set<string>>();
  constructor(nodes: SafetyNode[] = [], links: [string, string][] = [], private decisions: Decision[] = []) {
    nodes.forEach((n) => this.add(n));
    links.forEach(([a, b]) => this.link(a, b));
  }
  add(n: SafetyNode) { this.nodes.set(n.key, n); if (!this.edges.has(n.key)) this.edges.set(n.key, new Set()); }
  link(a: string, b: string) { this.edges.get(a)?.add(b); this.edges.get(b)?.add(a); }   // Jira links are undirected for us
  unlink(a: string, b: string) { this.edges.get(a)?.delete(b); this.edges.get(b)?.delete(a); }
  remove(key: string) { this.nodes.delete(key); this.edges.get(key)?.forEach((k) => this.edges.get(k)?.delete(key)); this.edges.delete(key); }
  get(key: string) { return this.nodes.get(key); }

  async node(key: string) { return this.nodes.get(key) ?? null; }
  async neighbours(key: string) {
    return [...(this.edges.get(key) ?? [])].map((k) => this.nodes.get(k)).filter((n): n is SafetyNode => !!n);
  }
  async requirementsForFile(path: string) {
    return [...this.nodes.values()].filter((n) => (n.files ?? []).some((f) => samePath(f, path)));
  }
  async decisionsFor(keys: string[]) {
    const ks = new Set(keys);
    return this.decisions.filter((d) => d.linkedKeys.some((k) => ks.has(k)));
  }
}
