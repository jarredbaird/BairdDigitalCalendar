import { useEffect, useState } from "react";

const SAVED = "photoShapes";

/** Width divided by height of each photo, by its address. */
type Shapes = Record<string, number>;

function savedShapes(): Shapes {
  try {
    return JSON.parse(localStorage.getItem(SAVED) || "{}");
  } catch {
    return {};
  }
}

/** Answers 0 for a photo that can't be shown. */
function loadShape(url: string): Promise<number> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image.naturalWidth / image.naturalHeight || 0);
    image.onerror = () => resolve(0);
    image.src = url;
  });
}

/** Looks at every photo once, a few at a time, and remembers their shapes. */
async function loadShapes(photos: string[]): Promise<Shapes> {
  const saved = savedShapes();
  const shapes: Shapes = {};
  const left = [...photos];
  const work = async () => {
    for (let url = left.shift(); url; url = left.shift()) {
      shapes[url] = saved[url] || (await loadShape(url));
    }
  };
  await Promise.all([work(), work(), work(), work()]);
  localStorage.setItem(SAVED, JSON.stringify(shapes));
  return shapes;
}

/** A photo that's tall on a wide screen, or wide on a tall one. */
function isCrosswise(shape: number): boolean {
  return shape >= 1 !== window.innerWidth >= window.innerHeight;
}

export type Slide = {
  urls: string[];
  /** How much of the screen each photo gets. */
  shares: number[];
};

/**
 * Pairs up the crosswise photos. Each gets room to match its shape, so both
 * are cropped by the same small amount and together fill the screen.
 */
function inSlides(photos: string[], shapes: Shapes): Slide[] {
  const wideScreen = window.innerWidth >= window.innerHeight;
  const share = (url: string) => (wideScreen ? shapes[url] : 1 / shapes[url]);
  const slides: Slide[] = [];
  let first: string | undefined;
  let waiting: Slide | null = null;
  const pairUp = (slide: Slide, url: string) => {
    slide.urls.push(url);
    slide.shares.push(share(url));
  };
  for (const url of photos) {
    if (!shapes[url]) continue;
    if (waiting && isCrosswise(shapes[url])) {
      pairUp(waiting, url);
      waiting = null;
      continue;
    }
    const slide = { urls: [url], shares: [share(url)] };
    slides.push(slide);
    if (isCrosswise(shapes[url])) {
      waiting = slide;
      first = first || url;
    }
  }
  // With an odd number, the last one shares the screen with the first.
  if (waiting && first && waiting.urls[0] !== first) pairUp(waiting, first);
  return slides;
}

/**
 * What to show one after another: a photo that fills the screen, or two
 * crosswise ones together. The first time, looking at them all takes a moment.
 */
export function useSlides(photos: string[]): Slide[] {
  const [slides, setSlides] = useState<Slide[]>([]);
  useEffect(() => {
    let current = true;
    const saved = savedShapes();
    if (photos.length > 0 && !photos.every((url) => saved[url])) {
      loadShape(photos[0]).then((shape) => {
        if (!current) return;
        setSlides((now) =>
          now.length > 0 ? now : inSlides(photos.slice(0, 1), { [photos[0]]: shape }),
        );
      });
    }
    loadShapes(photos).then((shapes) => {
      if (current) setSlides(inSlides(photos, shapes));
    });
    return () => {
      current = false;
    };
  }, [photos]);
  return slides;
}

/** Loads the slides on either side, so a swipe has something to show. */
export function usePreload(slides: Slide[], index: number) {
  useEffect(() => {
    const count = slides.length;
    if (count < 2) return;
    [slides[(index + 1) % count], slides[(index - 1 + count) % count]]
      .flatMap((slide) => slide.urls)
      .forEach(loadShape);
  }, [slides, index]);
}

export function SlidePhotos(props: { slide: Slide; className: string }) {
  const { urls, shares } = props.slide;
  const pair = urls.length > 1;
  return (
    <div className={`bg-layer ${props.className}`}>
      {urls.map((url, place) => (
        <div
          key={url}
          className={pair ? "photo-paired" : "photo-single"}
          style={{ backgroundImage: `url("${url}")`, flexGrow: shares[place] }}
        />
      ))}
    </div>
  );
}
