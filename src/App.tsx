import React from "react";
import PhotosPanel from "./components/PhotosPanel";
import CalendarPanel from "./components/CalendarPanel";
import TasksPanel from "./components/TasksPanel";

export default function App() {
  return (
    <div className="app">
      <header>
        <h1>Baird Digital Calendar</h1>
      </header>
      <main>
        <section className="left">
          <PhotosPanel />
        </section>
        <section className="right">
          <CalendarPanel />
          <TasksPanel />
        </section>
      </main>
    </div>
  );
}
