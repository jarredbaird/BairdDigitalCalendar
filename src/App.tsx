import { useEffect, useRef, useState } from "react";
import { SlidePhotos, usePreload, useSlides } from "./Background";
import {
  CalendarIcon,
  CountdownsIcon,
  HomeIcon,
  MealsIcon,
  PhotosIcon,
  SettingsIcon,
  StarsIcon,
  TasksIcon,
} from "./icons";
import { listPhotos } from "./lib/photos";
import { useSwipe } from "./lib/hooks";
import { useSaveProblem } from "./lib/store";
import CalendarPage from "./pages/CalendarPage";
import CountdownsPage from "./pages/CountdownsPage";
import HomePage from "./pages/HomePage";
import MealsPage from "./pages/MealsPage";
import PhotosPage from "./pages/PhotosPage";
import SettingsPage, { chooseFamilyCalendar } from "./pages/SettingsPage";
import StarsPage from "./pages/StarsPage";
import TasksPage from "./pages/TasksPage";

const PAGES = [
  { id: "home", icon: HomeIcon, label: "Home" },
  { id: "calendar", icon: CalendarIcon, label: "Calendar" },
  { id: "tasks", icon: TasksIcon, label: "Tasks" },
  { id: "stars", icon: StarsIcon, label: "Stars" },
  { id: "meals", icon: MealsIcon, label: "Meals" },
  { id: "countdowns", icon: CountdownsIcon, label: "Countdowns" },
  { id: "photos", icon: PhotosIcon, label: "Photos" },
  { id: "settings", icon: SettingsIcon, label: "Settings" },
] as const;

type PageId = (typeof PAGES)[number]["id"];

/** The panels on Home fade after this long, to show the photo. */
const FADE_MS = 15 * 1000;
/** Any other page goes back to Home when nobody has touched it for a while. */
const HOME_MS = 5 * 60 * 1000;

const parsedInterval = Number(import.meta.env.VITE_SLIDESHOW_INTERVAL_MS);
const ROTATE_MS = parsedInterval >= 5_000 ? parsedInterval : 60_000;

function pageFromAddress(): PageId {
  const id = window.location.hash.slice(1);
  return PAGES.find((page) => page.id === id)?.id || "home";
}

export default function App() {
  const [page, setPage] = useState<PageId>(pageFromAddress);
  const [idle, setIdle] = useState(false);
  const [photos, setPhotos] = useState<string[]>([]);
  const slides = useSlides(photos);
  // The slide showing, the one it replaced, and which way it moved.
  const [slide, setSlide] = useState({ index: 0, before: -1, direction: 0 });
  const saveProblem = useSaveProblem();

  useEffect(() => {
    const follow = () => setPage(pageFromAddress());
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const start = () => {
      // Signed out or offline for now, so look again in a minute.
      chooseFamilyCalendar().catch(() => {
        timer = setTimeout(start, 60 * 1000);
      });
    };
    start();
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    const load = () =>
      listPhotos().then(
        (found) =>
          setPhotos((now) => (now.join() === found.join() ? now : found)),
        () => {},
      );
    load();
    // They can also be chosen from a computer, so look now and then.
    const refresh = setInterval(load, 5 * 60 * 1000);
    return () => clearInterval(refresh);
  }, []);

  const movePhoto = (direction: 1 | -1, swiped = true) =>
    setSlide(({ index }) => {
      const count = slides.length;
      if (count < 2) return { index: 0, before: -1, direction: 0 };
      return {
        index: (index + direction + count) % count,
        before: index % count,
        direction: swiped ? direction : 0,
      };
    });

  // Starts over after a swipe, so the next change isn't right behind it.
  useEffect(() => {
    if (slides.length < 2) return;
    const timer = setTimeout(() => movePhoto(1, false), ROTATE_MS);
    return () => clearTimeout(timer);
  }, [slides, slide]);

  const pageRef = useRef(page);
  pageRef.current = page;
  useEffect(() => {
    let fade: ReturnType<typeof setTimeout>;
    let goHome: ReturnType<typeof setTimeout>;
    let faded = false;
    let waking = false;
    const fadeOut = () => {
      // An open form stays, and so does the page behind it.
      if (document.querySelector(".dialog")) {
        fade = setTimeout(fadeOut, FADE_MS);
        return;
      }
      faded = true;
      setIdle(true);
    };
    const active = (e?: Event) => {
      clearTimeout(fade);
      clearTimeout(goHome);
      if (e?.type === "pointerdown") waking = faded;
      faded = false;
      setIdle(false);
      fade = setTimeout(fadeOut, FADE_MS);
      goHome = setTimeout(() => {
        // Leave an open form alone, so nothing half typed is lost.
        const open = document.querySelector(".dialog");
        if (!open && pageRef.current !== "home") window.location.hash = "home";
      }, HOME_MS);
    };
    // The tap that brings the panels back does nothing else, so it can't
    // finish a task or press a button nobody could see.
    const skipWakingTap = (e: Event) => {
      if (!waking) return;
      waking = false;
      e.stopPropagation();
      e.preventDefault();
    };
    const signs = ["pointerdown", "mousemove", "keydown", "touchstart"];
    signs.forEach((sign) => window.addEventListener(sign, active));
    window.addEventListener("click", skipWakingTap, true);
    active();
    return () => {
      signs.forEach((sign) => window.removeEventListener(sign, active));
      window.removeEventListener("click", skipWakingTap, true);
      clearTimeout(fade);
      clearTimeout(goHome);
    };
  }, []);

  const swipe = useSwipe(movePhoto);
  const index = slides.length > 0 ? slide.index % slides.length : 0;
  const showing = slides[index];
  const before = slides[slide.before];
  usePreload(slides, index);

  return (
    <div className={`app page-${page} ${idle ? "panels-hidden" : ""}`}>
      {showing && (
        <SlidePhotos
          key={showing.urls[0]}
          slide={showing}
          className={`bg-current ${slideClass("in", slide.direction)}`}
        />
      )}
      {before && before !== showing && (
        <SlidePhotos
          key={`before-${before.urls[0]}`}
          slide={before}
          className={`bg-previous ${slideClass("out", slide.direction)}`}
        />
      )}
      <div className="app-overlay">
        <nav className="sidebar glass">
          {PAGES.map(({ id, icon, label }) => (
            <button
              key={id}
              className={id === page ? "on" : ""}
              onClick={() => (window.location.hash = id)}>
              {icon}
              {label}
            </button>
          ))}
        </nav>
        <div className="content">
          {page === "home" && (
            <div className="home" {...swipe}>
              <HomePage />
            </div>
          )}
          {page === "calendar" && <CalendarPage />}
          {page === "tasks" && <TasksPage />}
          {page === "stars" && <StarsPage />}
          {page === "meals" && <MealsPage />}
          {page === "countdowns" && <CountdownsPage />}
          {page === "photos" && (
            <PhotosPage
              count={slides.length}
              index={index}
              onMove={movePhoto}
              onPicked={(picked) => {
                setPhotos(picked);
                setSlide({ index: 0, before: -1, direction: 0 });
              }}
            />
          )}
          {page === "settings" && <SettingsPage />}
        </div>
        {saveProblem && <p className="notice notice-floating">{saveProblem}</p>}
      </div>
    </div>
  );
}

function slideClass(way: "in" | "out", direction: number): string {
  if (direction === 0) return "";
  return `slide-${way}-${direction > 0 ? "left" : "right"}`;
}
