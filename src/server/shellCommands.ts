// Reading a shell command in a plain grammar: words (quoted and escaped as the shell would), joined by `&&`, `||`, `;`,
// `|` and newlines, with redirects. Pure: it knows only syntax; what the words mean, and which programs may start, is
// decided in runPolicy.ts.
//
// Anything outside that grammar is not read at all, and the caller refuses it: variables, substitutions,
// here-documents, process substitution, subshells and `(( ))`, groups and brace expansion, background jobs and
// unbalanced quotes. Keywords, wrappers and assignments (`if`, `nohup`, `X=1`) are just words here; as programs they
// are not on runPolicy.ts's list.

export interface Word {
  text: string;
  /** Whether it has an unquoted *, ? or [, so the shell would replace it with the files it matches. */
  glob: boolean;
}

export interface SimpleCommand {
  /** The program, exactly as written, then its arguments. Empty when there is no program. */
  words: Word[];
  /** Files the command's input or output is sent to or taken from. */
  redirects: { write: boolean; target: Word }[];
  /** Whether it points one of its streams at another (`2>&1`, `>&2`, `>&-`), which `redirects` leaves out. */
  streamsMoved: boolean;
  /** Whether its input is the output of the command before it, by one plain `|` (not `|&` or `||`) and nothing else. */
  piped: boolean;
}

/** Every simple command in the text, in order, across `&&`, `||`, `;`, `|` and newlines; or null. */
export function simpleCommands(source: string): SimpleCommand[] | null {
  const commands: SimpleCommand[] = [];
  let parts: Omit<SimpleCommand, "piped"> = { words: [], redirects: [], streamsMoved: false };
  let word: Word | null = null;
  let redirect: { write: boolean; dup: boolean } | null = null;
  // How the next command is joined to the last one so far: by nothing yet, by one `|` (with newlines after it), or otherwise.
  let join: "nothing" | "pipe" | "other" = "other";

  const add = (text: string, glob = false) => {
    word ??= { text: "", glob: false };
    word.text += text;
    if (glob) word.glob = true;
  };
  const endWord = () => {
    if (!word) return;
    if (redirect) {
      // `2>&1` and `>&-` only point one stream at another.
      if (redirect.dup && /^(\d+|-)$/.test(word.text)) parts.streamsMoved = true;
      else parts.redirects.push({ write: redirect.write, target: word });
      redirect = null;
    } else parts.words.push(word);
    word = null;
  };
  /** Ends the command before an operator (none at the end of the text), and notes how it joins the next one. */
  const endCommand = (operator?: string): boolean => {
    endWord();
    if (redirect) return false; // a redirect with nothing to go to
    if (parts.words.length || parts.redirects.length) {
      commands.push({ ...parts, piped: commands.length > 0 && join === "pipe" });
      join = "nothing";
    }
    parts = { words: [], redirects: [], streamsMoved: false };
    if (operator === "|" && join === "nothing") join = "pipe";
    else if (!(operator === "\n" && join === "pipe")) join = "other";
    return true;
  };

  for (let i = 0; i < source.length; ) {
    const c = source[i]!;
    const next = source[i + 1];
    if (c === "\\") {
      if (next === undefined) return null;
      if (next !== "\n") add(next);
      i += 2;
    } else if (c === "'") {
      const end = source.indexOf("'", i + 1);
      if (end === -1) return null;
      add(source.slice(i + 1, end));
      i = end + 1;
    } else if (c === '"') {
      let text = "";
      let j = i + 1;
      for (;; j++) {
        const d = source[j];
        if (d === undefined || d === "$" || d === "`") return null;
        if (d === '"') break;
        if (d === "\\" && source[j + 1] !== undefined && '$`"\\\n'.includes(source[j + 1]!)) {
          if (source[j + 1] !== "\n") text += source[j + 1];
          j++;
        } else text += d;
      }
      add(text);
      i = j + 1;
    } else if (c === "$" || c === "`") {
      return null;
    } else if (c === " " || c === "\t" || c === "\r") {
      endWord();
      i++;
    } else if (c === "#" && !word) {
      while (i < source.length && source[i] !== "\n") i++;
    } else if (c === "(" || c === ")" || c === "{" || c === "}") {
      return null; // subshells, (( )), functions, groups and brace expansion
    } else if (c === "\n" || c === ";") {
      if (!endCommand(c)) return null;
      i++;
    } else if (c === "|") {
      const operator = next === "|" || next === "&" ? c + next : c;
      if (!endCommand(operator)) return null;
      i += operator.length;
    } else if (c === "&" && next === ">") {
      endWord();
      if (redirect) return null;
      redirect = { write: true, dup: false };
      i += source[i + 2] === ">" ? 3 : 2;
    } else if (c === "&") {
      if (next !== "&") return null; // a background job
      if (!endCommand("&&")) return null;
      i += 2;
    } else if (c === ">" || c === "<") {
      if (next === "(" || (c === "<" && next === "<")) return null; // process substitution, here-documents
      // A number just before is the stream it redirects, not a word.
      if (/^\d+$/.test((word as Word | null)?.text ?? "")) word = null;
      else endWord();
      if (redirect) return null;
      i++;
      let write = c === ">";
      if (c === ">" && (source[i] === ">" || source[i] === "|")) i++;
      else if (c === "<" && source[i] === ">") {
        write = true;
        i++;
      }
      const dup = source[i] === "&";
      if (dup) i++;
      redirect = { write, dup };
    } else {
      add(c, c === "*" || c === "?" || c === "[");
      i++;
    }
  }
  return endCommand() ? commands : null;
}

/** A program word as a name to compare: its last path part, lower case, without `.exe`. */
export function programName(text: string): string {
  return (text.split(/[\\/]/).pop() ?? "").toLowerCase().replace(/\.exe$/, "");
}
