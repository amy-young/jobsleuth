# JobSleuth

JobSleuth runs your job search from screens and buttons. It finds jobs, scores them against your background, and drafts a CV and cover letter for the ones you choose. It never submits an application.

Everything runs on your own computer, through your own Claude account. Two folders do the work:

- **`jobsleuth`** is the app you open in your browser.
- **`job-search`** holds your profile, your documents and your results. It's your copy of [job-search-kit](https://github.com/amy-young/job-search-kit).

This guide is for Windows 10 or 11. You'll use a terminal to install, then only to start JobSleuth.

**Contents:** [Before you start](#before-you-start) · [Install](#install) · [First run](#your-first-run) · [Every day](#starting-and-stopping) · [Update](#update) · [Problems](#if-something-goes-wrong)

## Before you start

You need:

- **A paid Claude plan** (Pro, Max or Team, for example). The free plan doesn't include Claude Code, which does the work behind JobSleuth. Runs use your own account, and JobSleuth tells you if you reach your plan's limit.
- **Permission to install programs** on this computer. On a work computer, ask your IT team first.
- **Your resume as a PDF.** If it's a Word file, open it in Word and choose File → Save As → PDF.
- **Your LinkedIn profile as a PDF.** On LinkedIn, open your profile and choose More → Save to PDF.
- **Optional: two or more pieces of your own writing** as PDFs, such as cover letters, blog posts or reports. Setup learns your style from them.
- **Three yearly pay figures:** the least you'd accept, what you're aiming for, and your ideal. JobSleuth can't show any results without them.

## Install

Do the steps in order. Each one ends with a check. If a check fails, stop there and see [If something goes wrong](#if-something-goes-wrong).

### 1. Install the tools

Open the Start menu, type **PowerShell**, and open it. Paste these lines one at a time and press Enter after each. Say yes if Windows asks for permission.

```powershell
winget install -e --id Git.Git
winget install -e --id Oven-sh.Bun
winget install -e --id Python.Python.3.13 --scope user
winget install -e --id MiKTeX.MiKTeX --scope user
irm https://claude.ai/install.ps1 | iex
```

The last line installs Claude Code. Use this installer, not `npm`: JobSleuth can't start the version `npm` installs.

**Close PowerShell and open a new window**, so it can see the new programs.

**Check:** each of these prints a version number.

```powershell
git --version
bun --version
python --version
lualatex --version
claude --version
```

### 2. Finish setting up Python and MiKTeX

MiKTeX makes the PDFs. The second line lets it download what it needs without asking each time.

```powershell
python -m pip install python-docx pypdf
initexmf --set-config-value=[MPM]AutoInstall=1
```

**Check:** the first line ends with "Successfully installed" or says the packages are already there. The second prints nothing.

### 3. Download JobSleuth and your job-search folder

```powershell
cd $HOME
git clone https://github.com/amy-young/jobsleuth.git jobsleuth
git clone https://github.com/amy-young/job-search-kit.git job-search
```

**Check:** your user folder (`C:\Users\<your name>`) now has a `jobsleuth` folder and a `job-search` folder.

### 4. Build two sample PDFs

The first PDF can take several minutes, because MiKTeX downloads what it needs.

```powershell
cd $HOME\job-search
python tools/build_pdf.py cv/main_example.tex
python tools/build_pdf.py cover_letters/cover_example.tex
```

**Check:** each ends with a line that starts with "built". If the first one fails or runs out of time, run it once more.

### 5. Build JobSleuth and point it at your folder

```powershell
cd $HOME\jobsleuth
bun install
bun run build
[Environment]::SetEnvironmentVariable('JOB_SEARCH_DIR', "$HOME\job-search", 'User')
```

**Check:** the build ends with "built in" and a time. The last line prints nothing; it tells JobSleuth where your job-search folder is, and you only do it once.

### 6. Sign in to Claude and trust your folder

```powershell
cd $HOME\job-search
claude
```

Sign in through the browser window that opens. When Claude asks whether you trust the files in this folder, choose yes. JobSleuth can't do either of these for you.

**Check:** you see a box where you can type to Claude. Leave it open for step 8.

### 7. Add your documents

In File Explorer, open `job-search`, then `documents`, and copy your files in:

| File | Folder |
|---|---|
| Resume or CV (PDF) | `cv` |
| LinkedIn profile (PDF) | `linkedin` |
| Writing that sounds like you (PDF) | `writing` |
| Reference letters (PDF) | `references` |

### 8. Build your profile

Back in the Claude window from step 6, type `/setup` and press Enter. Choose **Path A**, which reads your documents. Then answer its questions in your own words, and look over each change before you approve it.

- **Give your three pay figures when it asks.** They're marked optional, but JobSleuth needs them.
- **When it asks about job boards,** freehire is ready to use and lists mostly tech jobs. LinkedIn search is installed but switched off, because LinkedIn's terms don't allow automated searching. Web searches cover other sites. To use LinkedIn search anyway, open `.agents\skills\linkedin-search\SKILL.md` in your `job-search` folder with Notepad, read "Personal use only", and change `enabled: false` to `enabled: true`.
- **If it warns that your folder came from a public GitHub page,** you can continue. Your profile stays on this computer unless you publish the folder yourself, so don't.

**Check:** it says "Setup complete!" and a file named `pay_targets.json` is in your `job-search` folder. If the file is missing, type `/setup --section goals`.

Type `/exit` to close Claude, then close PowerShell.

## Your first run

1. Open a **new** PowerShell window and start JobSleuth:

   ```powershell
   cd $HOME\jobsleuth
   bun run start
   ```

2. Open **http://127.0.0.1:3000** in your browser. The first time, it says the snapshot file wasn't found. That's expected until your first run finishes.
3. Choose **Find jobs**, then **Start**. It usually takes a few minutes. You can type a job title or field in the box above **Start** first.
4. When it finishes, choose **Score jobs**. It scores new jobs against your profile. The button says how many it scores this time, such as **Score next 10**, with how many are waiting beside it when more wait than one run scores; choose it again for the rest.

You're done when Score jobs finishes and your matches are on the screen.

### When Claude asks for permission

Sometimes a card says what Claude wants to do, such as "Claude wants to run a command", with **Allow** and **Deny**. The run waits for you.

- **Allow** lets it do that one thing.
- **Deny** refuses it, and the run carries on without it. If you aren't sure, choose Deny.
- **Commands that start with `bun run .agents/skills/`** are the job searches, so allow those. If you see many of them, your folder may not be trusted yet: stop the run and do step 6 again.

Some things are always refused, whatever you choose. You'll see those marked "Never allowed".

## Starting and stopping

- **Start:** open PowerShell, run `cd $HOME\jobsleuth`, then `bun run start`, and open http://127.0.0.1:3000.
- **Keep the PowerShell window open** while you use JobSleuth.
- **Stop:** press Ctrl+C in that window. A run that's still going is stopped too.

## Using JobSleuth from your other devices

This is optional. JobSleuth answers only at addresses on this computer. To open it from your phone or laptop, use a private network that only your own devices can reach, such as a [Tailscale](https://tailscale.com) tailnet with Tailscale Serve forwarding to http://127.0.0.1:3000. Then tell JobSleuth the name it is reached at. You only do this once:

```powershell
[Environment]::SetEnvironmentVariable('JOBSLEUTH_ALLOWED_HOSTS', 'your-pc.your-tailnet.ts.net', 'User')
```

Close PowerShell, then start JobSleuth from a new window. To stop answering at those names, run this line, then start JobSleuth again from a new window:

```powershell
[Environment]::SetEnvironmentVariable('JOBSLEUTH_ALLOWED_HOSTS', $null, 'User')
```

- Use the name only, as it appears in the address bar, with no `https://` and no port. Separate several names with commas.
- At start, JobSleuth prints the extra names it answers at, and warns about any entry it ignored.
- **Never use a public address**, or a name anyone on the internet can reach. Anyone who can reach that name can do everything JobSleuth does, including starting Claude Code in your job-search folder and opening your documents.

## Update

1. Press Ctrl+C in the JobSleuth window to stop it.
2. Run:

   ```powershell
   cd $HOME\jobsleuth
   bun run update
   ```

This gets the newest JobSleuth and the newest job-search folder, then starts JobSleuth again. First it saves a copy of your job-search folder, with your profile and documents, in `JobSleuth backups` in your user folder. The copies stay on this computer, and you can delete old ones.

If an update would change something you've personalized, your job-search folder is left as it is, and the message says so. JobSleuth still works. Report it.

**If an update causes a problem,** stop JobSleuth and go back to the version before. Your profile and the jobs you've found are kept.

```powershell
bun run update --undo
```

**The first time,** if it says `Script not found "update"`, get it with these lines, then run `bun run update`:

```powershell
cd $HOME\jobsleuth
git pull
```

## If something goes wrong

| What you see | What to do |
|---|---|
| A program "is not recognized" | Close PowerShell and open a new window. If it's still missing, run its install line again. |
| `claude` is still "not recognized" | Run the line below this table, then open a new window. |
| `python` opens the Microsoft Store | In Windows Settings, search for "App execution aliases" and turn off both Python entries. Then open a new window. |
| "Failed to start server. Is port 3000 in use?" | JobSleuth may already be running, so try http://127.0.0.1:3000. If another program has the port, run `$env:PORT = 3001`, then `bun run start`, and open http://127.0.0.1:3001. |
| The page says "Demo data" | JobSleuth doesn't know where your folder is. Do the last line of step 5 again, then start it from a new window. |
| "Claude Code isn't signed in" | Do step 6 again. |
| "pay targets aren't set" | Do step 6 again, then type `/setup --section goals`. |
| On another device the page opens but says "GET /api/snapshot answered 403" | Set `JOBSLEUTH_ALLOWED_HOSTS` to the name in that device's address bar, then start JobSleuth from a new window. See [Using JobSleuth from your other devices](#using-jobsleuth-from-your-other-devices). |

```powershell
[Environment]::SetEnvironmentVariable('Path', [Environment]::GetEnvironmentVariable('Path', 'User') + ";$HOME\.local\bin", 'User')
```

### Report a problem

Tell the person who shared JobSleuth with you, or [open an issue](https://github.com/amy-young/jobsleuth/issues) if you have a GitHub account. Say which step you were on, what you clicked, and what the message said.

Issues are public. Leave out your name, employer, pay and anything from your documents, and check screenshots before you add them.

## Working on JobSleuth's code

Start with [AGENTS.md](AGENTS.md) and [architecture.md](architecture.md). `bun run check` must pass before a pull request.
