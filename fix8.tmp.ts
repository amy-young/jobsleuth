const f = "src/no-unsafe-html.test.ts";
let s = await Bun.file(f).text();
const a = `// in src/ uses one of the ways to turn a string into markup or code. "eval *" is let through: it is the shell command
// in a rule that keeps Claude from using it (src/server/runRules.ts), and could not be a call.
const UNSAFE = /dangerouslySetInnerHTML|innerHTML|outerHTML|\beval\b(?! \*)/;`;
if (!s.includes(a)) throw new Error("missing");
s = s.replace(a, `// in src/ uses one of the ways to turn a string into markup or code. The shell's eval is let through where it is a
// program or option name the run policy refuses (src/server/runPolicy.ts): in quotes, or as \`--eval\`, it could not be a call.
const UNSAFE = /dangerouslySetInnerHTML|innerHTML|outerHTML|(?<!["'-])\beval\b(?!["'=])/;`);
await Bun.write(f, s);
