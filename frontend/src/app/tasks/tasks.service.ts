import { Injectable } from "@angular/core";
import { AddTask } from "./task/task.model";

@Injectable({ providedIn: "root" })
export class TasksService {
  private tasks = [
    {
      id: "t1",
      userId: "u1",
      title: "Finalize Angular 18 Signals migration",
      summary: "Replace remaining BehaviorSubjects in task views with signals.",
      dueDate: "2027-01-15",
    },
    {
      id: "t2",
      userId: "u3",
      title: "Implement JWT refresh interceptor",
      summary: "Ensure silent session rotation on expired access tokens.",
      dueDate: "2027-01-18",
    },
    {
      id: "t3",
      userId: "u3",
      title: "Prepare sprint retrospective deck",
      summary: "Summarize velocity trend and carry-over bugs.",
      dueDate: "2027-01-22",
    },
  ];

  constructor() {
    const stored = localStorage.getItem("tasks");
    if (stored) {
      this.tasks = JSON.parse(stored);
    }
  }

  getUserTasks(userId: string) {
    return this.tasks.filter((task) => task.userId === userId);
  }

  addTask(taskData: AddTask, userId: string) {
    this.tasks.unshift({
      id: crypto.randomUUID(),
      userId,
      title: taskData.title,
      summary: taskData.summary,
      dueDate: taskData.Date,
    });
    this.saveTasks();
  }

  removeTask(id: string) {
    this.tasks = this.tasks.filter((task) => task.id !== id);
    this.saveTasks();
  }

  private saveTasks() {
    localStorage.setItem("tasks", JSON.stringify(this.tasks));
  }
}
