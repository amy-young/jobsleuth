import { type FormEvent, Fragment, type ReactNode, useEffect, useState } from "react";
import type { PayRead, PaySave, PaySaved, Profile as ProfileData, ProfileAnswer, SectionRead } from "../shared/profile";
import type { Snapshot } from "../shared/snapshot";
import { moneyAround } from "./pay";
import {
  AREAS_NOTE,
  boldRuns,
  card,
  CARD_GROUPS,
  type CardKey,
  cardSummary,
  changedText,
  CHIP_WORDS,
  DETAIL_SECTIONS,
  DOCUMENTS_NAME,
  NO_PARTS,
  NONE_LISTED,
  PAY_FIELDS,
  PAY_HEADING,
  PAY_SAVED,
  partBlocks,
  problemText,
  SAVE_PAY,
  type SectionKey,
  skillsPart,
  TEMPLATE_NOTE,
  USED_FOR_WORDS,
} from "./profileText";
import { ask, NOT_ANSWERING } from "./runClient";

// My profile: what the job search runs on now, read from the job-search folder (GET /api/profile). Pay is saved here
// (PUT /api/profile/pay); nothing else is changed. Cards first; each opens one detail section, beside the list of
// sections, with a way back to the cards. Every string from the files is React text, never markup: parts keep their
// line breaks as plain text.

type Targets = Snapshot["targets"];
type Loaded = { answer: ProfileAnswer } | { problem: string } | null;
/** The cards, or one section open, opened from `from`'s card (Skills opens the profile with its part open). */
export type View = { at: null } | { at: SectionKey; from: CardKey };
/**
 * Where focus goes after the view changes: the open section's heading, or the button of the card it came from; or,
 * once a pay save is answered, the Minimum field.
 */
type Focus = { to: "section" } | { to: "card"; card: CardKey } | { to: "pay" } | null;
/** What the Pay section says about the last save, in its status line. */
export type PayMessage = { tone: "saved" | "err"; text: string } | null;
/** The Pay section's form: what it last said, saving, and that the owner typed again (which clears what it said). */
export interface PayControls {
  message: PayMessage;
  onSave: (body: PaySave) => Promise<void>;
  onEdit: () => void;
}

export const fetchProfile = (fetchFn: typeof fetch = fetch) => ask<ProfileAnswer>(fetchFn, "/api/profile");

/**
 * Saves pay: whether it saved, or why not, and the profile as the folder now holds it, which the server sends with a
 * refusal too (a stale file, a value it won't take, a run going), so the page shows what is there.
 */
export async function savePay(body: PaySave, fetchFn: typeof fetch = fetch): Promise<{ saved: boolean; problem: string | null; answer: ProfileAnswer | null }> {
  const res = await fetchFn("/api/profile/pay", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  const said = (await res?.json().catch(() => null)) as Partial<PaySaved> | null;
  const answer = said?.profile ? { unavailable: said.unavailable ?? null, profile: said.profile } : null;
  if (res?.ok && said?.saved === true) return { saved: true, problem: null, answer };
  return { saved: false, problem: typeof said?.problem === "string" ? said.problem : NOT_ANSWERING, answer };
}

export function Profile({ targets }: { targets: Targets }) {
  const [loaded, setLoaded] = useState<Loaded>(null);
  const [view, setView] = useState<View>({ at: null });
  const [focus, setFocus] = useState<Focus>(null);
  const [payMessage, setPayMessage] = useState<PayMessage>(null);
  useEffect(() => {
    let current = true;
    fetchProfile().then(
      (answer) => current && setLoaded({ answer }),
      (err: unknown) => current && setLoaded({ problem: (err as Error).message }),
    );
    return () => {
      current = false;
    };
  }, []);
  useEffect(() => {
    if (focus === null) return;
    const target = focus.to === "section" ? "#profile-section" : focus.to === "pay" ? "#pay-floor" : `.profile [data-card="${focus.card}"]`;
    document.querySelector<HTMLElement>(target)?.focus();
    setFocus(null);
  }, [focus]);
  const open = (at: SectionKey, from: CardKey) => {
    setView({ at, from });
    setFocus({ to: "section" });
  };
  const back = () => {
    if (view.at !== null) setFocus({ to: "card", card: view.from });
    setView({ at: null });
  };
  const pay: PayControls = {
    message: payMessage,
    onSave: async (body) => {
      const { saved, problem, answer } = await savePay(body);
      if (answer) setLoaded({ answer });
      setPayMessage(saved ? { tone: "saved", text: PAY_SAVED } : { tone: "err", text: problem ?? NOT_ANSWERING });
      setFocus({ to: "pay" });
    },
    onEdit: () => setPayMessage(null),
  };
  return <ProfileView loaded={loaded} targets={targets} view={view} onOpen={open} onBack={back} pay={pay} />;
}

export function ProfileView({
  loaded,
  targets,
  view,
  onOpen,
  onBack,
  pay,
}: {
  loaded: Loaded;
  targets: Targets;
  view: View;
  onOpen: (at: SectionKey, from: CardKey) => void;
  onBack: () => void;
  pay: PayControls;
}) {
  if (loaded === null) return <p role="status">Loading…</p>;
  if ("problem" in loaded) return <p role="alert">Could not load your profile: {loaded.problem}</p>;
  const { unavailable, profile } = loaded.answer;
  if (unavailable !== null || profile === null) return <p>{unavailable}</p>;
  return (
    <div className="profile">
      {view.at === null ? (
        <Cards profile={profile} targets={targets} onOpen={onOpen} />
      ) : (
        <>
          <button type="button" className="go" onClick={onBack}>
            ‹ Back to my profile
          </button>
          <div className="split">
            <nav className="tabs" aria-label="Profile sections">
              {DETAIL_SECTIONS.map((key) => (
                <button key={key} type="button" className="tab" aria-current={view.at === key ? "true" : undefined} onClick={() => onOpen(key, key)}>
                  {card(key).title}
                </button>
              ))}
            </nav>
            <section className="sec" aria-labelledby="profile-section">
              <div className="ch">
                <Icon card={view.at} />
                <div>
                  <h2 id="profile-section" tabIndex={-1}>
                    {card(view.at).title}
                  </h2>
                  <p className="aff">
                    <b>Affects</b> {card(view.at).affects}
                  </p>
                </div>
              </div>
              <Detail at={view.at} skills={view.from === "skills"} profile={profile} targets={targets} pay={pay} />
            </section>
          </div>
        </>
      )}
    </div>
  );
}

function Cards({ profile, targets, onOpen }: { profile: ProfileData; targets: Targets; onOpen: (at: SectionKey, from: CardKey) => void }) {
  return CARD_GROUPS.map(({ title, cards }) => (
    <section key={title} aria-label={title}>
      <h2>{title}</h2>
      <div className="two">
        {cards.map((key) => {
          const { title, affects, open, section } = card(key);
          const said = cardSummary(key, profile, targets);
          return (
            <section key={key} className={key === "sources" ? "sec wide" : "sec"} aria-label={title}>
              <div className="ch">
                <Icon card={key} />
                <h3>{title}</h3>
              </div>
              {said.problem !== null && <p className="warnb">{said.problem}</p>}
              {said.big !== null && <p className="big">{said.big}</p>}
              {said.lines.map((line, i) => (
                <p key={i} className="l2">
                  <Marked text={line} />
                </p>
              ))}
              {said.muted !== null && <p className="m l2">{said.muted}</p>}
              {said.template && <p className="warnb">{TEMPLATE_NOTE}</p>}
              <p className="aff">
                <b>Affects</b> {affects}
              </p>
              <button type="button" className="go" data-card={key} onClick={() => onOpen(section, key)}>
                {open} ›
              </button>
            </section>
          );
        })}
      </div>
    </section>
  ));
}

const Note = ({ children }: { children: ReactNode }) => <p className="warnb">{children}</p>;

/** A line from the files, with its `**bold**` bold (boldRuns): React elements from text, never HTML. */
function Marked({ text }: { text: string }) {
  return boldRuns(text).map((run, i) => (run.strong ? <strong key={i}>{run.text}</strong> : <Fragment key={i}>{run.text}</Fragment>));
}

/** A heading inside a profile part, one level under the part's file (`h3`): `###` is `h4`, deeper ones `h5` and `h6`. */
const PART_HEADINGS = { 3: "h4", 4: "h5", 5: "h6", 6: "h6" } as const;

/** A section's problem, or its template note, then its other lines as a muted note, then its entries, or that it lists none. */
function SectionLines({ read, chips = [] }: { read: SectionRead; chips?: (ReactNode | null)[] }) {
  if (read.problem) return <Note>{problemText(read.problem, read.file, read.heading)}</Note>;
  return (
    <>
      {read.template && <Note>{TEMPLATE_NOTE}</Note>}
      {read.notes.map((note, i) => (
        <p key={i} className="m sectionnote">
          <Marked text={note} />
        </p>
      ))}
      {read.lines.length === 0 ? (
        <p className="m">{NONE_LISTED}</p>
      ) : (
        <ul className="ls">
          {read.lines.map((line, i) => (
            <li key={i}>
              <span>
                <Marked text={line.text} />
              </span>
              {chips[i]}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Detail({ at, skills, profile, targets, pay: controls }: { at: SectionKey; skills: boolean; profile: ProfileData; targets: Targets; pay: PayControls }) {
  switch (at) {
    case "pay": {
      const { pay } = profile;
      if (pay.problem || pay.version === null) return <Note>{problemText(pay.problem ?? "notPay", pay.file)}</Note>;
      return <PayForm pay={pay} targets={targets} controls={controls} />;
    }
    case "location": {
      const { location } = profile;
      const chips = location.lines.map(({ chip }) => chip && <span className={`pill ${CHIP_WORDS[chip].tone}`}>{CHIP_WORDS[chip].text}</span>);
      return <SectionLines read={location} chips={chips} />;
    }
    case "careerAreas": {
      const { careerAreas: areas } = profile;
      if (areas.problem) return <Note>{problemText(areas.problem, areas.file, "Query Categories")}</Note>;
      return (
        <>
          {areas.template && <Note>{TEMPLATE_NOTE}</Note>}
          {areas.names.length === 0 ? (
            <p className="m">{NONE_LISTED}</p>
          ) : (
            <ol className="areas">
              {areas.names.map((name, i) => (
                <li key={i}>{name}</li>
              ))}
            </ol>
          )}
          <p className="m">{AREAS_NOTE}</p>
        </>
      );
    }
    case "exclusions":
      return [profile.skip, profile.rolesAndPay].map((read) => (
        <div key={read.heading}>
          <h3>{read.heading}</h3>
          <SectionLines read={read} />
        </div>
      ));
    case "profile": {
      const open = skills ? skillsPart(profile.profile) : null;
      return profile.profile.map((file) => (
        <div key={file.file} className="partfile">
          <h3 className="m">{file.file}</h3>
          {file.problem && <Note>{problemText(file.problem, file.file)}</Note>}
          {!file.problem && file.parts.length === 0 && <p className="m">{NO_PARTS}</p>}
          {file.parts.map((part, i) => (
            <details key={i} className="part" open={part === open}>
              <summary>
                <b>
                  <Marked text={part.heading} />
                </b>
                <span>{USED_FOR_WORDS[part.usedFor]}</span>
              </summary>
              {part.template && <Note>{TEMPLATE_NOTE}</Note>}
              <div className="parttext">
                {partBlocks(part.text).map((block, j) => {
                  if (block.heading === null) return <p key={j}><Marked text={block.text} /></p>;
                  const Heading = PART_HEADINGS[block.heading as keyof typeof PART_HEADINGS];
                  return (
                    <Heading key={j}>
                      <Marked text={block.text} />
                    </Heading>
                  );
                })}
              </div>
            </details>
          ))}
        </div>
      ));
    }
    case "sources": {
      const { documents } = profile;
      if (documents.problem) return <Note>{problemText(documents.problem, DOCUMENTS_NAME)}</Note>;
      if (documents.files.length === 0) return <p className="m">{NONE_LISTED}</p>;
      return (
        <ul className="ls">
          {documents.files.map(({ name, modified }) => (
            <li key={name}>
              <span>{name}</span>
              <span className="m">{changedText(modified)}</span>
            </li>
          ))}
        </ul>
      );
    }
  }
}

export type PayDraft = Record<(typeof PAY_FIELDS)[number]["key"], string> & { version: string | null };
const draftOf = (pay: PayRead): PayDraft => ({ floor: String(pay.floor), target: String(pay.target), optimum: String(pay.optimum), version: pay.version });
/**
 * What the fields hold once the server has answered: as typed while the file is the version they were typed against (a
 * refused value stays, to be put right); the file's figures once it is another version (after a save, or when it
 * changed under the page, which the status line then asks to type again).
 */
export const payDraft = (draft: PayDraft, pay: PayRead): PayDraft => (draft.version === pay.version ? draft : draftOf(pay));

/**
 * Minimum, target and ideal, as typed, and Save pay, which is off until one differs from the file. The server's
 * payProblem is the only rule: nothing is checked here. A new read of the file (after a save, or when it changed under
 * the page) starts the fields again from it; a refused value stays as typed, to be put right.
 */
function PayForm({ pay, targets, controls }: { pay: PayRead; targets: Targets; controls: PayControls }) {
  const [draft, setDraft] = useState(() => draftOf(pay));
  const [saving, setSaving] = useState(false);
  const next = payDraft(draft, pay);
  if (next !== draft) setDraft(next);
  const { before, after } = moneyAround(targets);
  const changed = PAY_FIELDS.some(({ key }) => draft[key] !== String(pay[key]));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!changed || saving) return;
    setSaving(true);
    try {
      await controls.onSave({ floor: draft.floor, target: draft.target, optimum: draft.optimum, version: pay.version! });
    } finally {
      setSaving(false);
    }
  };
  return (
    <form className="payform" onSubmit={submit}>
      <p className="m">{PAY_HEADING}</p>
      <div className="pay">
        {PAY_FIELDS.map(({ key, label, hint }) => (
          <label key={key}>
            {label}
            <span className="money">
              <span aria-hidden="true">{before}</span>
              <input
                id={`pay-${key}`}
                inputMode="numeric"
                autoComplete="off"
                aria-describedby={`pay-${key}-hint`}
                value={draft[key]}
                onChange={(e) => {
                  setDraft({ ...draft, [key]: e.target.value.trim() });
                  controls.onEdit();
                }}
              />
              <span aria-hidden="true">{after}</span>
            </span>
            <small id={`pay-${key}-hint`}>{hint}</small>
          </label>
        ))}
      </div>
      <div className="row">
        <button type="submit" className="primary" disabled={!changed || saving}>
          {SAVE_PAY}
        </button>
        <span role="status" className={controls.message?.tone}>
          {controls.message?.text}
        </span>
      </div>
    </form>
  );
}

/** Each card's icon, from the design reference; decoration only. */
const ICONS: Record<CardKey, ReactNode> = {
  pay: (
    <>
      <rect x="3" y="6" width="18" height="13" rx="2" />
      <path d="M16 12.5h5M6 6l9-3v3" />
    </>
  ),
  location: (
    <>
      <path d="M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11z" />
      <circle cx="12" cy="10" r="2.5" />
    </>
  ),
  careerAreas: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5" />
      <circle cx="12" cy="12" r="1" />
    </>
  ),
  exclusions: <path d="M4 5h16l-6 8v6l-4-2v-4z" />,
  profile: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 21c.8-4 3.6-6 7.5-6s6.7 2 7.5 6" />
    </>
  ),
  skills: <path d="M12 3l9 5-9 5-9-5zM3 13l9 5 9-5" />,
  sources: <path d="M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6" />,
};

function Icon({ card }: { card: CardKey }) {
  return (
    <span className="ic">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        {ICONS[card]}
      </svg>
    </span>
  );
}
