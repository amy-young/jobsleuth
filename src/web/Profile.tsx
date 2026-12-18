import { type FormEvent, Fragment, type ReactNode, useEffect, useState } from "react";
import { type ChangeChoice, type ChangeSet, isGoing, MAX_REQUEST, PROFILE_SECTIONS, type ProfileSection, type Run, visible } from "../shared/run";
import { AVOID_LISTS, type AvoidList, type AvoidSave, MAX_ENTRY, type PayRead, type PaySave, type Profile as ProfileData, type ProfileAnswer, type ProfileSaved, type SectionRead } from "../shared/profile";
import type { Snapshot } from "../shared/snapshot";
import { moneyAround } from "./pay";
import {
  ADD_ENTRY,
  ADD_PLACEHOLDERS,
  AREAS_NOTE,
  boldRuns,
  card,
  CARD_GROUPS,
  boxAfter,
  CHANGE_ASK,
  CHANGE_BUTTON,
  CHANGE_HINT,
  CHANGE_REVIEW,
  changedParts,
  changePlaceName,
  changeStatus,
  changeSummary,
  type CardKey,
  cardSummary,
  changedText,
  CHIP_WORDS,
  DETAIL_SECTIONS,
  DOCUMENTS_NAME,
  ENTRY_ADDED,
  ENTRY_REMOVED,
  NO_PARTS,
  NONE_LISTED,
  PAY_FIELDS,
  PAY_HEADING,
  PAY_SAVED,
  partBlocks,
  problemText,
  REMOVE_ENTRY,
  SAVE_PAY,
  type SectionKey,
  skillsPart,
  TEMPLATE_NOTE,
  USED_FOR_WORDS,
} from "./profileText";
import { ask, NOT_ANSWERING } from "./runClient";
import { useRun } from "./RunContext";
import { runButtonReason } from "./runText";

// My profile: what the job search runs on now, read from the job-search folder (GET /api/profile). Pay is saved here
// (PUT /api/profile/pay), and entries added to and removed from the two avoid lists (PUT /api/profile/avoid). Location
// and work style, Career areas and Professional profile are changed by asking Claude: a My profile change run for that
// section, whose suggested change shows for Approve, Change my request or Decline (POST /api/run/change); nothing else
// is changed. Cards first; each opens one detail section, beside the list of
// sections, with a way back to the cards. Every string from the files is React text, never markup: parts keep their
// line breaks as plain text.

type Targets = Snapshot["targets"];
type Loaded = { answer: ProfileAnswer } | { problem: string } | null;
/** The cards, or one section open, opened from `from`'s card (Skills opens the profile with its part open). */
export type View = { at: null } | { at: SectionKey; from: CardKey };
/**
 * Where focus goes after the view changes: the open section's heading, or the button of the card it came from; or,
 * once a save is answered, the Minimum field or the list's Add field.
 */
type Focus = { to: "section" } | { to: "card"; card: CardKey } | { to: "pay" } | { to: "list"; list: AvoidList } | null;
/** What a form says about its last save, in its status line. */
export type SaveMessage = { tone: "saved" | "err"; text: string } | null;
/** A form that saves: what it last said, saving (whether it saved), and that the owner typed again (which clears what it said). */
export interface SaveControls<Body> {
  message: SaveMessage;
  onSave: (body: Body) => Promise<boolean>;
  onEdit: () => void;
}
export type PayControls = SaveControls<PaySave>;
/** Each avoid list's form. */
export type ListControls = Record<AvoidList, SaveControls<AvoidSave>>;
/**
 * A section's request box: the latest My profile change run for that section, as the server has it (null for none),
 * why a run can't start now, and what asks Claude and what answers its change, each resolving to why not, or null.
 */
export interface ChangeControls {
  run: (Run & { change: ChangeSet }) | null;
  off: string | null;
  onAsk: (request: string) => Promise<string | null>;
  onAnswer: (choice: ChangeChoice) => Promise<string | null>;
}
/** Each section's request box. */
export type ChangeBoxes = Record<ProfileSection, ChangeControls>;
/** Every form's last message, by what it saves. */
type Messages = Record<"pay" | AvoidList, SaveMessage>;
/** No form has said anything: so it starts, and so it is again whenever another section, or the cards, open. */
const NO_MESSAGES: Messages = { pay: null, skip: null, rolesAndPay: null };

export const fetchProfile = (fetchFn: typeof fetch = fetch) => ask<ProfileAnswer>(fetchFn, "/api/profile");

/**
 * Saves a form (`path` under /api/profile): whether it saved, or why not, and the profile as the folder now holds it,
 * which the server sends with a refusal too (a stale file, a value it won't take, a run going), so the page shows what
 * is there.
 */
export async function saveProfile(
  path: "pay" | "avoid",
  body: PaySave | AvoidSave,
  fetchFn: typeof fetch = fetch,
): Promise<{ saved: boolean; problem: string | null; answer: ProfileAnswer | null }> {
  const res = await fetchFn(`/api/profile/${path}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  const said = (await res?.json().catch(() => null)) as Partial<ProfileSaved> | null;
  const answer = said?.profile ? { unavailable: said.unavailable ?? null, profile: said.profile } : null;
  if (res?.ok && said?.saved === true) return { saved: true, problem: null, answer };
  return { saved: false, problem: typeof said?.problem === "string" ? said.problem : NOT_ANSWERING, answer };
}

export function Profile({ targets }: { targets: Targets }) {
  const [loaded, setLoaded] = useState<Loaded>(null);
  const [view, setView] = useState<View>({ at: null });
  const [focus, setFocus] = useState<Focus>(null);
  const [messages, setMessages] = useState<Messages>(NO_MESSAGES);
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
    const target =
      focus.to === "section" ? "#profile-section" : focus.to === "pay" ? "#pay-floor" : focus.to === "list" ? `#add-${focus.list}` : `.profile [data-card="${focus.card}"]`;
    document.querySelector<HTMLElement>(target)?.focus();
    setFocus(null);
  }, [focus]);
  const open = (at: SectionKey, from: CardKey) => {
    setView({ at, from });
    setMessages(NO_MESSAGES);
    setFocus({ to: "section" });
  };
  const back = () => {
    if (view.at !== null) setFocus({ to: "card", card: view.from });
    setView({ at: null });
    setMessages(NO_MESSAGES);
  };
  /** A form's controls: each answer shows the profile the server read, says what happened, and moves focus to the form. */
  const controls = <Body,>(key: keyof Messages, path: "pay" | "avoid", savedText: (body: Body) => string, then: Focus): SaveControls<Body> => ({
    message: messages[key],
    onSave: async (body) => {
      const { saved, problem, answer } = await saveProfile(path, body as PaySave | AvoidSave);
      if (answer) setLoaded({ answer });
      const message: SaveMessage = saved ? { tone: "saved", text: savedText(body) } : { tone: "err", text: problem ?? NOT_ANSWERING };
      setMessages((all) => ({ ...all, [key]: message }));
      setFocus(then);
      return saved;
    },
    onEdit: () => setMessages((all) => (all[key] === null ? all : { ...all, [key]: null })),
  });
  const pay = controls<PaySave>("pay", "pay", () => PAY_SAVED, { to: "pay" });
  const said = (body: AvoidSave) => (body.add === undefined ? ENTRY_REMOVED : ENTRY_ADDED);
  const lists = Object.fromEntries(AVOID_LISTS.map((list) => [list, controls<AvoidSave>(list, "avoid", said, { to: "list", list })])) as ListControls;
  const run = useRun();
  const latest = run.answer?.run;
  const box = (section: ProfileSection): ChangeControls => {
    const changeRun = latest?.type === "change" && latest.change?.section === section ? (latest as Run & { change: ChangeSet }) : null;
    return {
      run: changeRun,
      off: runButtonReason(run.answer),
      onAsk: (request) => run.start("change", { section, request }),
      onAnswer: async (choice) => {
        const problem = await run.answerChange(changeRun!.id, choice);
        // The files changed only on Approve: show what they hold now.
        if (problem === null && choice === "approve") await fetchProfile().then((answer) => setLoaded({ answer }), () => {});
        return problem;
      },
    };
  };
  const changes = Object.fromEntries(PROFILE_SECTIONS.map((section) => [section, box(section)])) as ChangeBoxes;
  return <ProfileView loaded={loaded} targets={targets} view={view} onOpen={open} onBack={back} pay={pay} lists={lists} changes={changes} />;
}

export function ProfileView({
  loaded,
  targets,
  view,
  onOpen,
  onBack,
  pay,
  lists,
  changes,
}: {
  loaded: Loaded;
  targets: Targets;
  view: View;
  onOpen: (at: SectionKey, from: CardKey) => void;
  onBack: () => void;
  pay: PayControls;
  lists: ListControls;
  changes: ChangeBoxes;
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
              <Detail at={view.at} skills={view.from === "skills"} profile={profile} targets={targets} pay={pay} lists={lists} changes={changes} />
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

/**
 * A section's problem, or its template note, then its other lines as a muted note, then its entries, each with what
 * goes after it (a chip, a Remove), or that it lists none.
 */
function SectionLines({ read, after = [] }: { read: SectionRead; after?: (ReactNode | null)[] }) {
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
              {after[i]}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Detail({
  at,
  skills,
  profile,
  targets,
  pay: controls,
  lists,
  changes,
}: {
  at: SectionKey;
  skills: boolean;
  profile: ProfileData;
  targets: Targets;
  pay: PayControls;
  lists: ListControls;
  changes: ChangeBoxes;
}) {
  switch (at) {
    case "pay": {
      const { pay } = profile;
      if (pay.problem || pay.version === null) return <Note>{problemText(pay.problem ?? "notPay", pay.file)}</Note>;
      return <PayForm pay={pay} targets={targets} controls={controls} />;
    }
    case "location": {
      const { location } = profile;
      const chips = location.lines.map(({ chip }) => chip && <span className={`pill ${CHIP_WORDS[chip].tone}`}>{CHIP_WORDS[chip].text}</span>);
      return (
        <>
          <SectionLines read={location} after={chips} />
          <ChangeRequest key="location" section="location" controls={changes.location} />
        </>
      );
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
          <ChangeRequest key="careerAreas" section="careerAreas" controls={changes.careerAreas} />
        </>
      );
    }
    case "exclusions":
      return AVOID_LISTS.map((list) => <AvoidListForm key={list} list={list} read={profile[list]} controls={lists[list]} />);
    case "profile": {
      const open = skills ? skillsPart(profile.profile) : null;
      const files = profile.profile.map((file) => (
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
      return (
        <>
          {files}
          <ChangeRequest key="profile" section="profile" controls={changes.profile} />
        </>
      );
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
        <Status message={controls.message} />
      </div>
    </form>
  );
}

/** A form's status line, which screen readers announce. */
const Status = ({ message }: { message: SaveMessage }) => (
  <span role="status" className={message?.tone}>
    {message?.text}
  </span>
);

/**
 * One avoid list: its entries, each with Remove, then an Add field. A section that isn't there, or is there twice,
 * gets its note only. The server's entryProblem is the only rule: nothing is checked here. What is typed stays until
 * it is saved, so a refused entry can be put right or sent again.
 */
function AvoidListForm({ list, read, controls }: { list: AvoidList; read: SectionRead; controls: SaveControls<AvoidSave> }) {
  const [typed, setTyped] = useState("");
  const [saving, setSaving] = useState(false);
  const heading = <h3>{read.heading}</h3>;
  const { version } = read;
  if (read.problem || version === null)
    return (
      <div>
        {heading}
        <SectionLines read={read} />
      </div>
    );
  const send = async (change: { add: string } | { remove: number }) => {
    if (saving) return;
    setSaving(true);
    try {
      if ((await controls.onSave({ list, version, ...change })) && "add" in change) setTyped("");
    } finally {
      setSaving(false);
    }
  };
  const removes = read.lines.map((line, i) => (
    <button type="button" className="remove" aria-label={`${REMOVE_ENTRY} ${line.text}`} disabled={saving} onClick={() => send({ remove: i })}>
      {REMOVE_ENTRY}
    </button>
  ));
  return (
    <div>
      {heading}
      <SectionLines read={read} after={removes} />
      <form
        className="add"
        onSubmit={(e) => {
          e.preventDefault();
          void send({ add: typed });
        }}
      >
        <input
          id={`add-${list}`}
          aria-label={`${ADD_ENTRY} to ${read.heading}`}
          maxLength={MAX_ENTRY}
          autoComplete="off"
          placeholder={ADD_PLACEHOLDERS[list]}
          value={typed}
          onChange={(e) => {
            setTyped(e.target.value);
            controls.onEdit();
          }}
        />
        <button type="submit" className="secondary" disabled={saving}>
          {ADD_ENTRY}
        </button>
      </form>
      <div className="row">
        <Status message={controls.message} />
      </div>
    </div>
  );
}

/**
 * A section's request box, then, once Claude has finished, the change it suggests: the owner's request,
 * each place's text now and as it would become (Claude's text, shown as text), every place it reaches, and Approve,
 * Change my request and Decline. Each choice gives focus back to the box; Change my request fills it with the request
 * as it was sent. One status line, which screen readers announce, says what became of the latest run.
 */
function ChangeRequest({ section, controls }: { section: ProfileSection; controls: ChangeControls }) {
  // The ids of the request box, the review's heading and the status line, which focus moves between.
  const [boxId, reviewId, statusId] = [`change-${section}`, `change-review-${section}`, `change-status-${section}`];
  const ask = CHANGE_ASK[section];
  const [typed, setTyped] = useState("");
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [focusBox, setFocusBox] = useState(false);
  /**
   * Where the run this box started is, for focus to follow it: just asked, or seen working (focus on the status line);
   * null once it has ended and focus has moved on, or when this box asked nothing.
   */
  const [following, setFollowing] = useState<"asked" | "working" | null>(null);
  useEffect(() => {
    if (!focusBox) return;
    document.getElementById(boxId)?.focus();
    setFocusBox(false);
  }, [focusBox]);
  const { run, off } = controls;
  const going = run !== null && isGoing(run);
  const waiting = run !== null && !going && run.change.outcome === "waiting" ? run.change : null;
  // Focus follows the run this box started: the status line while Claude works, then the review's heading, or the
  // status line again when the run ended with nothing to review.
  useEffect(() => {
    if (following === null || !run) return;
    if (going) {
      // Once, after the status line shows Claude working, so moving on from it meanwhile is left alone.
      if (following === "asked") document.getElementById(statusId)?.focus();
      setFollowing("working");
      return;
    }
    document.getElementById(waiting ? reviewId : statusId)?.focus();
    setFollowing(null);
  }, [following, going, run, waiting]);
  const status = problem !== null ? { tone: "err" as const, text: problem } : run ? changeStatus(run) : null;
  const act = async (send: () => Promise<string | null>) => {
    if (sending) return null;
    setSending(true);
    setProblem(null);
    try {
      const refused = await send();
      setProblem(refused);
      return refused;
    } finally {
      setSending(false);
    }
  };
  const answer = async (choice: ChangeChoice, request: string) => {
    if ((await act(() => controls.onAnswer(choice))) !== null) return;
    setTyped(boxAfter(choice, request));
    setFocusBox(true);
  };
  return (
    <>
      {waiting ? (
        <div className="rev" role="group" aria-labelledby={reviewId}>
          <h3 id={reviewId} tabIndex={-1}>
            {CHANGE_REVIEW.heading}
          </h3>
          <h4>{CHANGE_REVIEW.asked}</h4>
          <p className="said">{waiting.request}</p>
          {waiting.edits.map((edit, i) => {
            const parts = changedParts(visible(edit.lines.old), visible(edit.lines.new));
            return (
              <div key={i} className="edit">
                <h4>{changePlaceName(edit.place)}</h4>
                <p className="lbl">{CHANGE_REVIEW.now}</p>
                <p className="was">{parts.was.map(({ text, marked }, j) => (marked ? <del key={j}>{text}</del> : text))}</p>
                <p className="lbl">{CHANGE_REVIEW.becomes}</p>
                <p className="now">{parts.now.map(({ text, marked }, j) => (marked ? <ins key={j}>{text}</ins> : text))}</p>
              </div>
            );
          })}
          {changeSummary(waiting).map((line, i) => (
            <p key={i} className="m">
              {line}
            </p>
          ))}
          <div className="row">
            <button type="button" className="primary" disabled={sending} onClick={() => void answer("approve", waiting.request)}>
              {CHANGE_REVIEW.approve}
            </button>
            <button type="button" className="secondary" disabled={sending} onClick={() => void answer("reword", waiting.request)}>
              {CHANGE_REVIEW.reword}
            </button>
            <button type="button" className="secondary" disabled={sending} onClick={() => void answer("decline", waiting.request)}>
              {CHANGE_REVIEW.decline}
            </button>
          </div>
        </div>
      ) : (
        <form
          className="ask"
          onSubmit={(e) => {
            e.preventDefault();
            void act(() => controls.onAsk(typed)).then((refused) => setFollowing(refused === null ? "asked" : null));
          }}
        >
          <label htmlFor={boxId}>{ask.label}</label>
          <p className="m" id={`${boxId}-hint`}>
            {CHANGE_HINT}
          </p>
          <textarea
            id={boxId}
            rows={2}
            maxLength={MAX_REQUEST}
            aria-describedby={`${boxId}-hint`}
            placeholder={ask.placeholder}
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value);
              setProblem(null);
            }}
          />
          <div className="row">
            <button type="submit" className="primary" disabled={sending || off !== null || typed.trim() === ""} aria-describedby={off !== null && !going ? `${boxId}-off` : undefined}>
              {CHANGE_BUTTON}
            </button>
            {off !== null && !going && <span id={`${boxId}-off`} className="m">{off}</span>}
          </div>
        </form>
      )}
      <p role="status" id={statusId} tabIndex={-1} className={`changestatus ${status?.tone ?? ""}`}>
        {status?.text}
      </p>
    </>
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
