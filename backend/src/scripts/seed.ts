import bcrypt from "bcrypt";
import { closeDB, connectDB, logger, TaskModel, UserModel } from "../app";

const USERS = [
  { name: "Jasmine Washington", email: "admin@sprintsync.io", role: "admin" as const, avatar: "user-1.jpg" },
  { name: "Emily Thompson", email: "emily@sprintsync.io", role: "member" as const, avatar: "user-2.jpg" },
  { name: "Marcus Johnson", email: "member@sprintsync.io", role: "member" as const, avatar: "user-3.jpg" },
  { name: "Priya Patel", email: "priya@sprintsync.io", role: "member" as const, avatar: "user-5.jpg" },
  { name: "Arjun Singh", email: "arjun@sprintsync.io", role: "member" as const, avatar: "user-6.jpg" },
];

async function seed() {
  await connectDB();
  const pw = await bcrypt.hash("Password123!", 12);
  const byEmail = new Map<string, string>();
  for (const u of USERS) {
    const doc = await UserModel.findOneAndUpdate({ email: u.email }, { $setOnInsert: { ...u, passwordHash: pw } }, { upsert: true, new: true });
    byEmail.set(u.email, doc.id as string);
  }
  const tasks = [
    { title: "Finalize Angular 18 Signals migration", summary: "Replace remaining BehaviorSubjects in task views with signals.", email: "admin@sprintsync.io", status: "in_progress", priority: "high", days: 3 },
    { title: "Design API error retry toast", summary: "Surface clear network recovery states on task creation.", email: "emily@sprintsync.io", status: "todo", priority: "medium", days: 5 },
    { title: "Implement JWT refresh interceptor", summary: "Ensure silent session rotation on expired access tokens.", email: "member@sprintsync.io", status: "done", priority: "high", days: -2 },
    { title: "Write Playwright smoke checks", summary: "Cover login, assignee filter, and task completion.", email: "priya@sprintsync.io", status: "todo", priority: "low", days: 9 },
    { title: "Prepare sprint retrospective deck", summary: "Summarize velocity trend and carry-over bugs.", email: "arjun@sprintsync.io", status: "in_progress", priority: "medium", days: 1 },
  ];
  for (const t of tasks) {
    const assigneeId = byEmail.get(t.email)!;
    const exists = await TaskModel.findOne({ title: t.title, assigneeId });
    if (!exists) {
      await TaskModel.create({
        title: t.title,
        summary: t.summary,
        assigneeId,
        status: t.status,
        priority: t.priority,
        dueDate: new Date(Date.now() + t.days * 86400 * 1000),
      });
    }
  }
  logger.info("SprintSync seed completed (idempotent)");
  await closeDB();
}
seed().then(() => process.exit(0)).catch((e) => { logger.fatal(e); process.exit(1); });
