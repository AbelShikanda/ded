// Seeds a demo account and sample data through the running API (default :8400).
// Usage: node scripts/seed-demo.mjs [baseUrl]
// Credentials can be overridden with DEMO_EMAIL / DEMO_PASSWORD / DEMO_NAME.
const BASE = (process.argv[2] || process.env.DED_API || 'http://localhost:8400').replace(/\/$/, '');
const NAME = process.env.DEMO_NAME || 'Abel';
const EMAIL = process.env.DEMO_EMAIL || 'abel@ded.app';
const PASSWORD = process.env.DEMO_PASSWORD || 'Executive#2026!';
const H = { 'content-type': 'application/json', 'x-requested-with': 'ded-web' };
const json = async (method, path, body, cookie) => {
  const res = await fetch(`${BASE}/api${path}`, {
    method,
    headers: { ...H, ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data; try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
  if (!res.ok) { const err = new Error(`${method} ${path} -> ${res.status}: ${text}`); err.status = res.status; err.data = data; throw err; }
  return { data, res };
};
const getCookie = (res) => (res.headers.getSetCookie?.() ?? [res.headers.get('set-cookie')])[0]?.split(';')[0] ?? '';

// --- auth ---
let cookie = '';
try {
  const { data, res } = await json('POST', '/auth/register', { name: NAME, email: EMAIL, password: PASSWORD, deviceName: 'Demo seed', deviceType: 'desktop' });
  cookie = getCookie(res);
  if (data.devVerifyToken) await json('POST', '/auth/verify-email', { token: data.devVerifyToken });
  console.log(`Registered ${EMAIL}`);
} catch (e) {
  if (e.status !== 409) throw e;
  const { data, res } = await json('POST', '/auth/login', { email: EMAIL, password: PASSWORD, deviceName: 'Demo seed', deviceType: 'desktop' });
  cookie = getCookie(res);
  if (!data.user?.emailVerified) {
    const r = await json('POST', '/auth/resend-verification', {}, cookie);
    if (r.data.devVerifyToken) await json('POST', '/auth/verify-email', { token: r.data.devVerifyToken });
  }
  console.log(`Logged in as existing ${EMAIL}`);
}

const now = new Date();
const iso = (d = now) => d.toISOString();
const daysAgo = (n) => new Date(now.getTime() - n * 86400000).toISOString();
const dateStr = (offsetDays) => {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offsetDays);
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
const at = (offsetDays, hour, minute = 0) => { const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offsetDays, hour, minute, 0, 0); return d.toISOString(); };
const today = dateStr(0);
const privacy = { aiAccessible: true, kbEligible: false, shareable: false, restricted: false };
const meta = (id, createdOffsetDays = 5) => ({ id, createdAt: daysAgo(createdOffsetDays), updatedAt: iso(), deletedAt: null });

const ops = [];
const add = (entity, id, data, createdOffsetDays = 5) => ops.push({ entity, id, op: 'upsert', baseVersion: 0, data: { ...meta(id, createdOffsetDays), ...data } });

// --- diary pages ---
const diary = [
  { id: 'ddy_001', date: dateStr(-4), title: 'Setting the week’s direction', intention: 'Clarify the three outcomes that matter most this week.', highlights: 'Blocked deep-work mornings and delegated two recurring reports.', accomplishments: 'Finalised the Q1 roadmap draft; cleared inbox to zero.', outstanding: 'Waiting on finance review for the pricing sheet.', lessons: 'Protecting the first 90 minutes changed the whole day.', mood: 4, rating: 8, eveningReflection: 'Steady start. Energy was high and decisions felt clear.', tags: ['planning', 'focus'], journalText: 'The week opened with a sense of purpose. I mapped the three outcomes that matter most and said no to two meetings that did not move the needle.' },
  { id: 'ddy_002', date: dateStr(-3), title: 'Client conversations', intention: 'Listen more than I speak in every meeting.', highlights: 'Two discovery calls surfaced a clear pattern: teams want fewer tools, better follow-through.', accomplishments: 'Captured detailed notes from both calls.', outstanding: 'Send tailored proposals to Maya and Daniel.', lessons: 'Great questions are the real product in a first conversation.', mood: 4, rating: 7, eveningReflection: 'Good conversations. Need to turn notes into proposals tomorrow morning.', tags: ['clients', 'proposals'], journalText: 'Maya from Northwind described a recurring problem: commitments slip through the cracks between meetings. Daniel echoed the same frustration at a larger scale.' },
  { id: 'ddy_003', date: dateStr(-2), title: 'Deep work and proposals', intention: 'Ship two proposals and protect focus.', highlights: 'Finished both proposals before lunch.', accomplishments: 'Sent proposals to Northwind and Meridian.', outstanding: 'Follow up Friday if no reply.', lessons: 'Writing the outline the night before removed the blank-page friction.', mood: 5, rating: 9, eveningReflection: 'One of the clearest days in weeks. The work felt meaningful and measured.', tags: ['deep-work', 'writing'], journalText: 'The morning block went exactly as planned. Two proposals out the door with careful scoping and clear next steps.' },
  { id: 'ddy_004', date: dateStr(-1), title: 'Team review and follow-ups', intention: 'Align the team on priorities and close open loops.', highlights: 'Weekly review run in 35 minutes; three decisions made.', accomplishments: 'Confirmed launch date, assigned owners for every open task.', outstanding: 'Daniel’s contract review due tomorrow.', lessons: 'Decisions need owners and dates or they evaporate.', mood: 4, rating: 8, eveningReflection: 'Focused and calm. The team left with clarity.', tags: ['team', 'review'] },
  { id: 'ddy_005', date: today, title: 'Execution day', intention: 'Move the launch forward and follow up on commitments.', highlights: 'Morning review complete; priorities set for the day.', accomplishments: 'Reviewed the launch checklist and unblocked the design handoff.', outstanding: 'Send the summary note to the team.', lessons: 'Small follow-ups compound.', mood: 4, rating: 7, eveningReflection: 'A good day to build momentum.', tags: ['launch', 'execution'] },
];
for (const d of diary) {
  add('diary_dates', d.id, {
    date: d.date, title: d.title, intention: d.intention, journalHtml: d.journalText ? `<p>${d.journalText}</p>` : '', journalText: d.journalText || '', journalMode: 'rich', blocks: [], highlights: d.highlights || '', accomplishments: d.accomplishments || '', outstanding: d.outstanding || '', lessons: d.lessons || '', mood: d.mood ?? null, rating: d.rating ?? null, eveningReflection: d.eveningReflection || '', tags: d.tags || [], privacy: { ...privacy, kbEligible: false, shareable: true },
  }, 4);
}

// --- entries ---
const entries = [
  { id: 'ent_001', date: dateStr(-3), time: '09:40', title: 'Discovery call — Northwind', contentText: 'Maya described a recurring problem: commitments slip through the cracks between meetings. Teams want fewer tools and better follow-through. She asked about shared visibility and reminders for client promises.', categories: ['Work', 'Clients'], tags: ['client', 'discovery', 'proposal'], people: ['Maya Chen'], knowledgeStatus: 'pending', wordCount: 36, shareable: true },
  { id: 'ent_002', date: dateStr(-2), time: '11:15', title: 'Proposal for Northwind sent', contentText: 'Sent the tailored proposal to Maya. Scope covers the pilot workspace, onboarding workshops and a 30-day follow-through review. Next step: decision by Friday.', categories: ['Work', 'Proposals'], tags: ['proposal', 'northwind'], people: ['Maya Chen'], knowledgeStatus: 'none', wordCount: 35, shareable: true },
  { id: 'ent_003', date: dateStr(-1), time: '16:05', title: 'Weekly team review notes', contentText: 'Decisions: launch date stays on the 22nd; Priya owns the onboarding email sequence; Daniel to review the contract by tomorrow. Open question: pricing tier naming — revisit next week.', categories: ['Work', 'Meetings'], tags: ['team', 'review', 'launch'], people: ['Priya', 'Daniel'], knowledgeStatus: 'none', wordCount: 38 },
  { id: 'ent_004', date: today, time: '08:20', title: 'Morning reflection', contentText: 'A calm start. The key outcome today is to keep the launch moving and close the loop with Daniel. I want to end the day with a clear plan for tomorrow and an empty inbox.', categories: ['Personal'], tags: ['reflection', 'morning'], people: [], knowledgeStatus: 'none', wordCount: 39 },
  { id: 'ent_005', date: today, time: '13:10', title: 'Idea: follow-through scorecard', contentText: 'A simple weekly scorecard showing commitments made vs fulfilled for each client. Could become a reusable template in the Knowledgebase and a section in the weekly report.', categories: ['Ideas'], tags: ['idea', 'product'], people: [], knowledgeStatus: 'none', wordCount: 32 },
  { id: 'ent_006', date: null, time: '14:45', title: 'Book recommendation from Daniel', contentText: 'Daniel recommended “The Checklist Manifesto” — worth skimming for the follow-through playbook.', categories: ['Reading'], tags: ['inbox', 'reading'], people: ['Daniel'], knowledgeStatus: 'none', wordCount: 13 },
];
for (const e of entries) {
  add('entries', e.id, {
    date: e.date, time: e.time, title: e.title, contentHtml: `<p>${e.contentText}</p>`, contentText: e.contentText, mode: 'rich', blocks: [], categories: e.categories, tags: e.tags, people: e.people, status: 'published', archived: false,
    privacy: { ...privacy, kbEligible: e.shareable || false, shareable: e.shareable || false, restricted: false }, knowledgeStatus: e.knowledgeStatus, attachments: [], linkedTaskIds: [], linkedCommitmentIds: [], linkedGoalIds: [], wordCount: e.wordCount,
  }, 3);
}

// --- tasks ---
const tasks = [
  { id: 'tsk_001', title: 'Send launch summary note to the team', description: 'Summarise yesterday’s decisions and today’s owners.', dueDate: today, dueTime: '17:00', priority: 'high', status: 'in_progress', category: 'Launch', tags: ['launch', 'follow-up'], subtasks: [{ id: 'sub_1', title: 'Draft bullets', done: true }, { id: 'sub_2', title: 'Review and send', done: false }], goalId: 'gol_001', recurrence: null, history: [{ at: daysAgo(2), action: 'created' }, { at: daysAgo(1), action: 'status', detail: 'Started' }] },
  { id: 'tsk_002', title: 'Follow up with Maya on the Northwind proposal', description: 'Confirm receipt and ask if Friday works for a decision call.', dueDate: dateStr(1), dueTime: '10:00', priority: 'urgent', status: 'not_started', category: 'Clients', tags: ['client', 'proposal'], subtasks: [], goalId: 'gol_002', recurrence: { freq: 'weekly', interval: 1, until: null }, history: [{ at: daysAgo(2), action: 'created' }] },
  { id: 'tsk_003', title: 'Review Daniel’s contract redlines', description: 'Check scope, payment milestones and termination clause.', dueDate: today, dueTime: '15:00', priority: 'high', status: 'waiting', category: 'Legal', tags: ['contract', 'client'], subtasks: [], goalId: 'gol_002', recurrence: null, history: [{ at: daysAgo(3), action: 'created' }, { at: daysAgo(1), action: 'status', detail: 'Waiting on revised draft' }] },
  { id: 'tsk_004', title: 'Finalise onboarding email sequence', description: 'Draft three emails and schedule for the first week after signup.', dueDate: dateStr(3), dueTime: null, priority: 'medium', status: 'not_started', category: 'Launch', tags: ['launch', 'content'], subtasks: [], goalId: 'gol_001', recurrence: null, history: [{ at: daysAgo(1), action: 'created' }] },
  { id: 'tsk_005', title: 'Prepare weekly review agenda', description: '', dueDate: dateStr(-2), dueTime: null, priority: 'medium', status: 'completed', category: 'Operations', tags: ['review'], subtasks: [], goalId: null, recurrence: { freq: 'weekly', interval: 1, until: null }, history: [{ at: daysAgo(5), action: 'created' }, { at: daysAgo(2), action: 'completed' }] },
  { id: 'tsk_006', title: 'Update pricing sheet', description: 'Await finance review before finalising tiers.', dueDate: dateStr(-1), dueTime: null, priority: 'medium', status: 'waiting', category: 'Finance', tags: ['pricing'], subtasks: [], goalId: 'gol_002', recurrence: null, history: [{ at: daysAgo(6), action: 'created' }] },
  { id: 'tsk_007', title: 'Book flights for January offsite', description: '', dueDate: dateStr(7), dueTime: null, priority: 'low', status: 'not_started', category: 'Personal', tags: ['travel'], subtasks: [], goalId: null, recurrence: null, history: [{ at: daysAgo(1), action: 'created' }] },
  { id: 'tsk_008', title: 'Archive Q4 meeting notes', description: '', dueDate: dateStr(-4), dueTime: null, priority: 'low', status: 'completed', category: 'Operations', tags: ['admin'], subtasks: [], goalId: null, recurrence: null, history: [{ at: daysAgo(8), action: 'created' }, { at: daysAgo(4), action: 'completed' }] },
];
for (const t of tasks) {
  add('tasks', t.id, {
    title: t.title, description: t.description || '', dueDate: t.dueDate, dueTime: t.dueTime, priority: t.priority, status: t.status, category: t.category, tags: t.tags || [], subtasks: t.subtasks || [], attachments: [], entryId: null, goalId: t.goalId, recurrence: t.recurrence, completedAt: t.status === 'completed' ? iso(new Date(Date.now() - 2 * 86400000)) : null, history: t.history,
  }, 6);
}

// --- commitments ---
const commitments = [
  { id: 'cmt_001', description: 'Send the tailored Northwind proposal by Wednesday.', person: 'Maya Chen', organization: 'Northwind', madeBy: 'me', expectedDate: dateStr(-2), status: 'fulfilled', followUpDate: dateStr(1), notes: 'Proposal sent; follow up Friday for decision call.', history: [{ at: daysAgo(5), action: 'created' }, { at: daysAgo(2), action: 'fulfilled', detail: 'Proposal sent' }] },
  { id: 'cmt_002', description: 'Share redlined contract with Daniel’s legal counsel.', person: 'Daniel Okafor', organization: 'Meridian Labs', madeBy: 'me', expectedDate: dateStr(0), status: 'open', followUpDate: dateStr(1), notes: 'Waiting on final scope numbers from finance before sending.', history: [{ at: daysAgo(3), action: 'created' }] },
  { id: 'cmt_003', description: 'Maya to confirm pilot workspace headcount.', person: 'Maya Chen', organization: 'Northwind', madeBy: 'them', expectedDate: dateStr(-1), status: 'open', followUpDate: dateStr(1), notes: 'Promised during discovery call; nudge tomorrow if no update.', history: [{ at: daysAgo(3), action: 'created' }] },
  { id: 'cmt_004', description: 'Priya to deliver onboarding email drafts by Monday.', person: 'Priya Nair', organization: 'Team', madeBy: 'them', expectedDate: dateStr(3), status: 'open', followUpDate: null, notes: 'Agreed in weekly review.', history: [{ at: daysAgo(1), action: 'created' }] },
  { id: 'cmt_005', description: 'Book the January team offsite venue.', person: 'Me', organization: 'Team', madeBy: 'me', expectedDate: dateStr(-6), status: 'fulfilled', followUpDate: null, notes: 'Confirmed Riverside Studio for January 15–16.', history: [{ at: daysAgo(12), action: 'created' }, { at: daysAgo(6), action: 'fulfilled' }] },
];
for (const c of commitments) {
  add('commitments', c.id, {
    description: c.description, person: c.person, organization: c.organization, madeBy: c.madeBy, expectedDate: c.expectedDate, status: c.status, followUpDate: c.followUpDate, notes: c.notes, entryIds: [], taskIds: [], history: c.history,
  }, 7);
}

// --- goals ---
const goals = [
  { id: 'gol_001', title: 'Launch Executive Diary pilot', description: 'Ship a polished pilot workspace and onboard the first three clients.', category: 'work', startDate: dateStr(-30), targetDate: dateStr(45), status: 'active', progress: 62, milestones: [{ id: 'mil_1', title: 'Finalise roadmap and scope', done: true, dueDate: dateStr(-14) }, { id: 'mil_2', title: 'Complete onboarding materials', done: false, dueDate: dateStr(5) }, { id: 'mil_3', title: 'Onboard first three clients', done: false, dueDate: dateStr(30) }], updates: [{ at: daysAgo(2), text: 'Proposals sent to Northwind and Meridian; onboarding sequence in progress.', progress: 62 }] },
  { id: 'gol_002', title: 'Close two consulting engagements', description: 'Convert discovery conversations into signed contracts.', category: 'work', startDate: dateStr(-21), targetDate: dateStr(21), status: 'active', progress: 45, milestones: [{ id: 'mil_4', title: 'Send proposals to Maya and Daniel', done: true, dueDate: dateStr(-2) }, { id: 'mil_5', title: 'Contract reviews complete', done: false, dueDate: dateStr(2) }, { id: 'mil_6', title: 'Signed agreements', done: false, dueDate: dateStr(14) }], updates: [{ at: daysAgo(2), text: 'Both proposals delivered; contract review for Meridian underway.', progress: 45 }] },
  { id: 'gol_003', title: 'Build a consistent reflection habit', description: 'Write a daily page and a short evening reflection five days a week.', category: 'personal', startDate: dateStr(-60), targetDate: dateStr(30), status: 'active', progress: 70, milestones: [{ id: 'mil_7', title: 'Complete 30 daily pages', done: true, dueDate: dateStr(-10) }, { id: 'mil_8', title: 'Complete 60 daily pages', done: false, dueDate: dateStr(30) }], updates: [{ at: daysAgo(0), text: 'Five-day writing streak this week.', progress: 70 }] },
  { id: 'gol_004', title: 'Run 10k in under 55 minutes', description: 'Build a steady three-run weekly routine.', category: 'health', startDate: dateStr(-45), targetDate: dateStr(-5), status: 'completed', progress: 100, milestones: [{ id: 'mil_9', title: 'Finish 10k race', done: true, dueDate: dateStr(-5) }], updates: [{ at: daysAgo(5), text: 'Finished in 52:18 — goal achieved.', progress: 100 }] },
];
for (const g of goals) {
  add('goals', g.id, {
    title: g.title, description: g.description, category: g.category, startDate: g.startDate, targetDate: g.targetDate, status: g.status, progress: g.progress, milestones: g.milestones, entryIds: [], updates: g.updates,
  }, 20);
}

// --- reminders ---
const reminders = [
  { id: 'rem_001', title: 'Morning planning', note: 'Set your intention and top three priorities for the day.', remindAt: at(1, 8, 0), recurrence: { freq: 'daily', interval: 1, until: null }, category: 'planning' },
  { id: 'rem_002', title: 'Evening reflection', note: 'Close the day: wins, lessons and open loops.', remindAt: at(0, 21, 0), recurrence: { freq: 'daily', interval: 1, until: null }, category: 'reflection' },
  { id: 'rem_003', title: 'Weekly review', note: 'Review commitments, priorities and the week ahead.', remindAt: at(2, 16, 0), recurrence: { freq: 'weekly', interval: 1, until: null }, category: 'weekly_review' },
  { id: 'rem_004', title: 'Follow up with Maya', note: 'Check on the Northwind proposal decision timeline.', remindAt: at(1, 10, 0), recurrence: null, category: 'commitment', linkedId: 'cmt_001' },
];
for (const r of reminders) add('reminders', r.id, { title: r.title, note: r.note, remindAt: r.remindAt, recurrence: r.recurrence, category: r.category, linkedId: r.linkedId ?? null, enabled: true, lastFiredAt: null }, 2);

// --- knowledge items ---
const kb = [
  { id: 'kni_001', type: 'personal_profile', title: 'Personal profile', content: 'Priorities: health, focused work, and meaningful relationships. Best thinking happens in the first two hours of the morning. Prefers written summaries and clear next steps. Weekly rhythm: planning Monday morning, review Friday afternoon, long run Saturday.', tags: ['profile', 'personal'], category: 'Profile', status: 'approved', kbEligible: true },
  { id: 'kni_002', type: 'professional_profile', title: 'Professional profile', content: 'Consultant and product advisor helping small teams improve follow-through. Offers discovery workshops, pilot workspace setup and 30-day follow-through reviews. Positioning: fewer tools, better follow-through.', tags: ['profile', 'business'], category: 'Profile', status: 'approved', kbEligible: true },
  { id: 'kni_003', type: 'product', title: 'Pilot workspace offering', content: 'Pilot includes: shared commitment tracking, weekly scorecard, onboarding workshop for up to 8 people, and a 30-day follow-through review. Standard timeline: 2 weeks to launch, 4 weeks of active use.', tags: ['product', 'pricing'], category: 'Offerings', status: 'approved', kbEligible: true },
  { id: 'kni_004', type: 'reference', title: 'Follow-through scorecard idea', content: 'Weekly scorecard tracking commitments made vs fulfilled per client. Metrics: commitments captured, fulfilled on time, overdue, and follow-ups completed. Suitable as a weekly report section.', tags: ['idea', 'metrics'], category: 'Ideas', status: 'draft', kbEligible: true },
  { id: 'kni_005', type: 'note', title: 'Northwind discovery notes', content: 'Maya Chen (COO) described commitments slipping between meetings. Team of 14 across operations and sales. Wants shared visibility and gentle reminders for client promises. Decision by Friday after proposal review.', tags: ['client', 'northwind'], category: 'Clients', status: 'draft', kbEligible: true },
];
for (const k of kb) add('knowledge_items', k.id, { type: k.type, title: k.title, content: k.content, tags: k.tags, category: k.category, sourceEntryId: null, status: k.status, privacy: { ...privacy, aiAccessible: true, kbEligible: k.kbEligible, shareable: k.id === 'kni_002', restricted: false }, metadata: {} }, 4);

// --- a generated report ---
add('reports', 'rep_001', {
  title: 'Weekly Review', kind: 'weekly_review', periodStart: dateStr(-6), periodEnd: today,
  contentMarkdown: `# Weekly Review\n\n**Period:** last 7 days\n\n## Snapshot\n- Diary pages written: **5**\n- Entries captured: **5**\n- Tasks completed: **2**\n- Commitments fulfilled: **2**\n- Active goals: **3**\n\n## Highlights\n- Sent tailored proposals to Northwind and Meridian.\n- Ran a focused weekly team review with clear owners and dates.\n- Kept a five-day diary writing streak.\n\n## Follow-ups\n- Maya to confirm pilot workspace headcount (overdue — nudge Friday).\n- Daniel’s contract redlines due today.\n- Launch summary note to the team by 17:00.\n\n## Next week\n- Finalise onboarding sequence and confirm launch date.\n- Close contract reviews and move toward signed agreements.`,
  sources: [{ id: 'ddy_005', kind: 'diary_date', title: 'Execution day', date: today }],
  generatedBy: 'deterministic', privacy: { ...privacy, aiAccessible: true, kbEligible: false, shareable: true, restricted: false },
}, 1);

// --- push ---
let applied = 0, failed = [];
for (let i = 0; i < ops.length; i += 50) {
  const batch = ops.slice(i, i + 50);
  const { data } = await json('POST', '/sync/push', { ops: batch }, cookie);
  applied += data.applied?.length ?? 0;
  if (data.errors?.length) failed.push(...data.errors);
  if (data.conflicts?.length) console.log('conflicts:', data.conflicts.length);
}
console.log(`Seed complete: ${applied}/${ops.length} records applied${failed.length ? `, ${failed.length} errors` : ''}`);
if (failed.length) console.log(failed.slice(0, 10));
console.log(`\nLogin with:\n  Email:    ${EMAIL}\n  Password: ${PASSWORD}\n  URL:      http://localhost:5173/`);
