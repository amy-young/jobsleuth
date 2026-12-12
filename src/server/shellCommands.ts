// Reading a shell command the way the shell would, to see every program it runs and every file it names. Pure: it
// knows the shell's syntax and nothing about what is allowed (runPolicy.ts decides that).
//
// Anything whose program or files can't be read from the text alone (variables, substitutions, here-documents, brace
// expansion, unbalanced quotes) is not read at all: the answer is null, and the caller refuses it.

export interface Word {
  text: string;
  /** Whether it has an unquoted *, ? or [, so the shell would replace it with the files it matches. */
  glob: boolean;
}

export interface SimpleCommand {
  /** NAME=value words in front of the program. */
  assignments: Word[];
  /** The program and its arguments, after wrappers such as `timeout` and `nohup`. Empty when there is no program. */
  words: Word[];
  /** Files the command's input or output is sent to or taken from. */
  redirects: { write: boolean; target: Word }[];
}

/** Words that start or end a piece of shell grammar, never a program. */
const RESERVED = new Set(["if", "then", "else", "elif", "fi", "do", "done", "while", "until", "!", "esac"]);
/** Programs that run the program after them. */
const WRAPPERS = new Set(["nohup", "command", "exec", "builtin", "time"]);
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
const ENDS_WORD = /[\s;&|()<>]/;

/** Every simple command in the text, in order, across `&&`, `||`, `;`, `|`, `&`, newlines and subshells; or null. */
export function simpleCommands(source: string): SimpleCommand[] | null {
  const commands: SimpleCommand[] = [];
  let parts: { words: Word[]; redirects: SimpleCommand["redirects"] } = { words: [], redirects: [] };
  let word: Word | null = null;
  let redirect: { write: boolean; dup: boolean } | null = null;

  const add = (text: string, glob = false) => {
    word ??= { text: "", glob: false };
    word.text += text;
    if (glob) word.glob = true;
  };
  const endWord = () => {
    if (!word) return;
    if (redirect) {
      // `2>&1` and `>&-` only point one stream at another.
      if (!(redirect.dup && /^(\d+|-)$/.test(word.text))) parts.redirects.push({ write: redirect.write, target: word });
      redirect = null;
    } else parts.words.push(word);
    word = null;
  };
  const endCommand = (): boolean => {
    endWord();
    if (redirect) return false; // a redirect with nothing to go to
    if (parts.words.length || parts.redirects.length) commands.push(shaped(parts.words, parts.redirects));
    parts = { words: [], redirects: [] };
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
    } else if (c === "\n" || c === ";" || c === "(" || c === ")") {
      if (!endCommand()) return null;
      i++;
    } else if (c === "|") {
      if (!endCommand()) return null;
      i += next === "|" || next === "&" ? 2 : 1;
    } else if (c === "&" && next === ">") {
      endWord();
      if (redirect) return null;
      redirect = { write: true, dup: false };
      i += source[i + 2] === ">" ? 3 : 2;
    } else if (c === "&") {
      if (!endCommand()) return null;
      i += next === "&" ? 2 : 1;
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
    } else if (c === "{" || c === "}") {
      // A group on its own; inside a word it is brace expansion, which makes names the text doesn't show.
      if (word || (next !== undefined && !ENDS_WORD.test(next))) return null;
      if (!endCommand()) return null;
      i++;
    } else {
      add(c, c === "*" || c === "?" || c === "[");
      i++;
    }
  }
  return endCommand() ? commands : null;
}

/** Splits off the assignments, and the grammar and wrappers in front of the program. */
function shaped(all: Word[], redirects: SimpleCommand["redirects"]): SimpleCommand {
  let words = all;
  const assignments: Word[] = [];
  for (;;) {
    const first = words[0];
    if (!first) break;
    const name = programName(first.text);
    if (ASSIGNMENT.test(first.text)) {
      assignments.push(first);
      words = words.slice(1);
    } else if (RESERVED.has(name)) {
      words = words.slice(1);
    } else if (WRAPPERS.has(name)) {
      words = skipOptions(words.slice(1), []);
    } else if (name === "timeout") {
      words = skipOptions(words.slice(1), ["-s", "-k", "--signal", "--kill-after"]).slice(1); // and its duration
    } else if (name === "nice") {
      words = skipOptions(words.slice(1), ["-n", "--adjustment"]);
    } else break;
  }
  return { assignments, words, redirects };
}

function skipOptions(words: Word[], takingValues: string[]): Word[] {
  let i = 0;
  while (words[i]?.text.startsWith("-")) i += takingValues.includes(words[i]!.text) ? 2 : 1;
  return words.slice(i);
}

/** A program word as a name to compare: its last path part, lower case, without `.exe`. */
export function programName(text: string): string {
  return (text.split(/[\\/]/).pop() ?? "").toLowerCase().replace(/\.exe$/, "");
}
