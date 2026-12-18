// The review comment posted on the change, in Atlassian Document Format (Jira REST v3).
import { Asil } from '../engine/model';
import { PanelData } from '../panel/view';
import { asilLabel, caveats, headline, sections } from './text';

type Node = Record<string, unknown>;
const text = (t: string, marks?: Node[]): Node => (marks ? { type: 'text', text: t, marks } : { type: 'text', text: t });
const strong = (t: string) => text(t, [{ type: 'strong' }]);
const link = (t: string, href: string) => text(t, [{ type: 'link', attrs: { href } }]);
const para = (...content: Node[]): Node => ({ type: 'paragraph', content });

// ADF status lozenge colours: neutral, purple, blue, red, yellow, green.
const STATUS_COLOUR: Record<Asil | 'unknown', string> = { QM: 'neutral', A: 'blue', B: 'yellow', C: 'red', D: 'red', unknown: 'yellow' };
export const asilStatus = (a?: Asil): Node => ({ type: 'status', attrs: { text: asilLabel(a).toUpperCase(), color: STATUS_COLOUR[a ?? 'unknown'] } });

export interface CommentInput {
  data: PanelData;
  /** accountIds of people to mention, e.g. owners of the changed items. */
  mentions?: { accountId: string; name: string }[];
  reportUrl?: string;
}

export function reviewComment({ data, mentions = [], reportUrl }: CommentInput): Node {
  const content: Node[] = [];
  const top: Node[] = [];
  if (data.result.relevance !== 'not-in-safety-case') top.push(asilStatus(data.result.highestAsil), text(' '));
  top.push(strong(headline(data)));
  content.push(para(...top));

  for (const s of sections(data)) {
    const line: Node[] = [strong(`${s.title}. `), text(s.text)];
    if (s.title === 'Sign-offs' && mentions.length && !data.approval) {
      line.push(text(' Approvers: '));
      mentions.forEach((m, i) => line.push(...(i ? [text(', ')] : []), { type: 'mention', attrs: { id: m.accountId, text: `@${m.name}` } }));
      line.push(text('.'));
    }
    content.push(para(...line));
  }
  for (const c of caveats(data)) content.push(para(strong('Note. '), text(c)));

  const foot: Node[] = [];
  if (reportUrl) foot.push(link('Full report in Confluence', reportUrl), text(' · '));
  foot.push(text('Sign off and approve in the Redline panel on this work item. Labelled impact-review.'));
  content.push(para(...foot));
  return { type: 'doc', version: 1, content };
}
