import React, { useState } from "react";
import { COLORS } from "./lib/people";
import { Person } from "./lib/store";

export function Dialog(props: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <div
      className="dialog-back"
      onClick={(e) => {
        if (e.target === e.currentTarget) props.onClose();
      }}>
      <section className={`dialog ${props.wide ? "dialog-wide" : ""}`} role="dialog">
        <header className="dialog-head">
          <h2>{props.title}</h2>
          <button className="round" onClick={props.onClose} aria-label="Close">
            ✕
          </button>
        </header>
        <div className="dialog-body">{props.children}</div>
      </section>
    </div>
  );
}

export function Field(props: { label: string; children: React.ReactNode }) {
  return (
    <label className="field">
      <span>{props.label}</span>
      {props.children}
    </label>
  );
}

/** A field made of buttons. A label would press the first one when it's tapped. */
export function Group(props: { label: string; children: React.ReactNode }) {
  return (
    <div className="field">
      <span>{props.label}</span>
      {props.children}
    </div>
  );
}

export function Toggle(props: {
  label: string;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      className={`toggle ${props.on ? "on" : ""}`}
      aria-pressed={props.on}
      onClick={() => props.onChange(!props.on)}>
      <span className="toggle-track" />
      {props.label}
    </button>
  );
}

/** One choice out of a few, as a row of buttons. */
export function Choice<T extends string | number>(props: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="choice">
      {props.options.map((option) => (
        <button
          type="button"
          key={option.value}
          className={option.value === props.value ? "on" : ""}
          onClick={() => props.onChange(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function Stepper(props: {
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  const step = (by: number) =>
    props.onChange(Math.max(props.min, Math.min(props.max, props.value + by)));
  return (
    <div className="stepper">
      <button type="button" className="round" onClick={() => step(-1)}>
        −
      </button>
      <strong>{props.value}</strong>
      <button type="button" className="round" onClick={() => step(1)}>
        +
      </button>
    </div>
  );
}

/** A button that asks once more before it does something that can't be undone. */
export function ConfirmButton(props: {
  label: string;
  confirm: string;
  onConfirm: () => void;
  disabled?: boolean;
}) {
  const [asking, setAsking] = useState(false);
  return (
    <button
      type="button"
      className="danger"
      disabled={props.disabled}
      onClick={() => (asking ? props.onConfirm() : setAsking(true))}>
      {asking ? props.confirm : props.label}
    </button>
  );
}

export function Face(props: { person: Person; big?: boolean }) {
  return (
    <span
      className={`face ${props.big ? "face-big" : ""}`}
      style={{ borderColor: props.person.color }}>
      {props.person.emoji}
    </span>
  );
}

/** Pick people by tapping them. */
/** Chosen in a PeoplePicker when it's for nobody in particular. */
export const NOBODY = "";

export function PeoplePicker(props: {
  people: Person[];
  chosen: string[];
  onChange: (chosen: string[]) => void;
  one?: boolean;
  /** Adds a last choice for nobody, with this name. */
  nobody?: string;
}) {
  const tap = (id: string) => {
    const on = props.chosen.includes(id);
    if (props.one || id === NOBODY) props.onChange(on ? [] : [id]);
    else
      props.onChange(
        on ?
          props.chosen.filter((c) => c !== id)
        : [...props.chosen.filter((c) => c !== NOBODY), id],
      );
  };
  return (
    <div className="chips">
      {props.people.map((person) => (
        <button
          type="button"
          key={person.id}
          className={`chip ${props.chosen.includes(person.id) ? "on" : ""}`}
          onClick={() => tap(person.id)}>
          <Face person={person} /> {person.name}
        </button>
      ))}
      {props.nobody && (
        <button
          type="button"
          className={`chip ${props.chosen.includes(NOBODY) ? "on" : ""}`}
          onClick={() => tap(NOBODY)}>
          {props.nobody}
        </button>
      )}
    </div>
  );
}

export function EmojiPicker(props: {
  options: string[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="emoji-grid">
      {props.options.map((emoji) => (
        <button
          type="button"
          key={emoji}
          className={emoji === props.value ? "on" : ""}
          onClick={() => props.onChange(emoji)}>
          {emoji}
        </button>
      ))}
    </div>
  );
}

export function ColorPicker(props: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="colors">
      {COLORS.map((color) => (
        <button
          type="button"
          key={color}
          aria-label={color}
          className={color === props.value ? "on" : ""}
          style={{ background: color }}
          onClick={() => props.onChange(color)}
        />
      ))}
    </div>
  );
}
