import { useEffect, useRef, useState } from "react";
import qrcode from "qrcode-generator";
import { problemText } from "../lib/api";
import { useSwipe } from "../lib/hooks";
import {
  clearPhotos,
  createPickerSession,
  isPickingDone,
  PickerSession,
  showPicked,
} from "../lib/photos";
import { GoogleAccount, listAccounts } from "../lib/google";
import { ConfirmButton, Dialog } from "../ui";

const PICKING_MINUTES = 15;

/** The background with nothing in front of it, to swipe through. */
export default function PhotosPage(props: {
  /** How many slides there are, and which one is showing. */
  count: number;
  index: number;
  onMove: (direction: 1 | -1) => void;
  onPicked: (photos: string[]) => void;
}) {
  const [picking, setPicking] = useState(false);
  const swipe = useSwipe(props.onMove);
  return (
    <div className="page photos-page" {...swipe}>
      <header className="page-head">
        <button className="solid" onClick={() => setPicking(true)}>
          Choose photos
        </button>
        {props.count > 0 && (
          <span className="photo-count">
            {props.index + 1} of {props.count}
          </span>
        )}
      </header>
      {props.count === 0 && (
        <p className="blank">No photos yet. Tap Choose photos to pick some.</p>
      )}
      {props.count > 1 && (
        <>
          <button
            className="solid round photo-back"
            aria-label="Previous photo"
            onClick={() => props.onMove(-1)}>
            ‹
          </button>
          <button
            className="solid round photo-next"
            aria-label="Next photo"
            onClick={() => props.onMove(1)}>
            ›
          </button>
        </>
      )}
      {picking && (
        <ChoosePhotos
          onClose={() => setPicking(false)}
          onPicked={(photos) => {
            setPicking(false);
            props.onPicked(photos);
          }}
        />
      )}
    </div>
  );
}

/** Asks whose photos first, when more than one Google account is signed in. */
function ChoosePhotos(props: {
  onClose: () => void;
  onPicked: (photos: string[]) => void;
}) {
  const [accounts, setAccounts] = useState<GoogleAccount[] | null>(null);
  const [account, setAccount] = useState<GoogleAccount | null>(null);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    listAccounts().then(
      (all) => {
        const signedIn = all.filter((a) => a.signedIn);
        setAccounts(signedIn);
        if (signedIn.length === 1) setAccount(signedIn[0]);
        if (signedIn.length === 0) setProblem("Sign in to Google in Settings.");
      },
      (err) => setProblem(problemText(err, "Google")),
    );
  }, []);
  if (account) return <PhotoPicker {...props} account={account} />;
  return (
    <Dialog title="Whose Google Photos?" onClose={props.onClose}>
      {problem && <p className="notice">{problem}</p>}
      <div className="pick-list">
        {(accounts || []).map((a) => (
          <div className="pick-row" key={a.id}>
            <button onClick={() => setAccount(a)}>{a.email}</button>
            <ConfirmButton
              label="Clear"
              confirm="Take these photos off"
              onConfirm={() =>
                clearPhotos(a.id).then(props.onPicked, (err) =>
                  setProblem(problemText(err, "Google Photos")),
                )
              }
            />
          </div>
        ))}
      </div>
    </Dialog>
  );
}

function PhotoPicker(props: {
  account: GoogleAccount;
  onClose: () => void;
  onPicked: (photos: string[]) => void;
}) {
  const [session, setSession] = useState<PickerSession | null>(null);
  const [message, setMessage] = useState("Getting a code from Google…");
  const [copying, setCopying] = useState(false);
  const { id: account, email } = props.account;
  const onPicked = useRef(props.onPicked);
  onPicked.current = props.onPicked;

  useEffect(() => {
    let current = true;
    let timer: ReturnType<typeof setTimeout>;
    const giveUpAt = Date.now() + PICKING_MINUTES * 60 * 1000;

    const check = async (id: string) => {
      try {
        const done = await isPickingDone(account, id);
        if (!current) return;
        if (done) {
          setCopying(true);
          setMessage("Copying your photos to the calendar…");
          const photos = await showPicked(account, id);
          if (!current) return;
          if (photos.length === 0) throw new Error("no photos");
          onPicked.current(photos);
          return;
        }
      } catch (err) {
        if (!current) return;
        setCopying(false);
        setMessage(problemText(err, "Google Photos"));
      }
      if (Date.now() > giveUpAt) {
        setSession(null);
        setMessage("This code ran out. Close this and start again.");
        return;
      }
      timer = setTimeout(() => check(id), 3000);
    };

    createPickerSession(account)
      .then((created) => {
        if (!current) return;
        setSession(created);
        setMessage(
          "Scan this with your phone's camera, choose photos, and tap Done. They replace the ones chosen from this account before.",
        );
        timer = setTimeout(() => check(created.id), 3000);
      })
      .catch((err) => {
        if (current) setMessage(problemText(err, "Google"));
      });
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, []);

  // The wall calendar can't open Google's page itself, but a computer can.
  const onCalendar = navigator.userAgent.includes("BairdCalendar");
  return (
    <Dialog title="Choose photos" onClose={props.onClose}>
      {session && !copying && <QrCode text={session.pickerUri} />}
      <p>{message}</p>
      {session && !copying && (
        <p className="hint">
          The phone has to be signed in to {email || "the same Google account"}.
        </p>
      )}
      {session && !copying && !onCalendar && (
        <footer className="dialog-foot">
          <a
            className="button primary"
            href={`${session.pickerUri}/autoclose`}
            target="_blank"
            rel="noreferrer">
            Choose on this computer
          </a>
        </footer>
      )}
    </Dialog>
  );
}

function QrCode(props: { text: string }) {
  const code = qrcode(0, "M");
  code.addData(props.text);
  code.make();
  const size = code.getModuleCount();
  let path = "";
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      if (code.isDark(row, col)) path += `M${col} ${row}h1v1h-1z`;
    }
  }
  // Cameras need a white edge around the code, four squares wide.
  return (
    <svg className="qr" viewBox={`-4 -4 ${size + 8} ${size + 8}`}>
      <rect x={-4} y={-4} width={size + 8} height={size + 8} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}
