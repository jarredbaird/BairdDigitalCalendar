export async function fetchTasks() {
  try {
    const r = await fetch("/api/clickup/user");
    if (!r.ok) throw new Error("not authed");
    const user = await r.json();
    // For demo, map user info to a fake task list
    return [
      {
        id: "t1",
        name: `Tasks for ${user.user?.username || "user"}`,
        status: "todo",
      },
    ];
  } catch (err) {
    return [
      { id: "t1", name: "Write report", status: "in-progress" },
      { id: "t2", name: "Review PR", status: "todo" },
      { id: "t3", name: "Prepare slides", status: "done" },
    ];
  }
}
