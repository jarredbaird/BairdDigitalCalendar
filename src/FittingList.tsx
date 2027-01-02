import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactElement } from "react";

/**
 * Shows the rows that fit whole, and "+3 more" for the others. Those keep their
 * place unseen, so they can still be measured.
 */
export default function FittingList(props: {
  children: ReactElement[];
  /** How many there are, when only the first ones are given. */
  total?: number;
}) {
  const rows = props.children;
  const list = useRef<HTMLUListElement>(null);
  const [fit, setFit] = useState(rows.length);

  const count = () => {
    const { clientHeight, children } = list.current!;
    const whole = (Array.from(children) as HTMLElement[]).filter((row) => {
      const fits = row.offsetTop + row.offsetHeight <= clientHeight + 1;
      row.style.visibility = fits ? "" : "hidden";
      return fits;
    });
    setFit(whole.length);
  };
  useLayoutEffect(count);
  // Titles wrap differently once the menu has given its space to the page.
  useEffect(() => {
    const watch = new ResizeObserver(count);
    watch.observe(list.current!);
    return () => watch.disconnect();
  }, []);

  const more = (props.total ?? rows.length) - Math.min(fit, rows.length);
  return (
    <>
      <ul className="fitting" ref={list}>
        {rows}
      </ul>
      <p className="fitting-more">{more > 0 && `+${more} more`}</p>
    </>
  );
}
