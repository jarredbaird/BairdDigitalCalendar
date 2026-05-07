export async function fetchTasks() {
  // TODO: replace with ClickUp API calls with API token from env.
  return [
    { id: "t1", name: "Write report", status: "in-progress" },
    { id: "t2", name: "Review PR", status: "todo" },
    { id: "t3", name: "Prepare slides", status: "done" },
  ];
}
