# Moving the Project to another Claude account

The user moves when an account's limit runs out. `docs/agents/workflow.md` routes here. The repo moves by itself, so a good move starts with everything that is a rule or a lesson being in it.

1. **Into the repo**: compare the memory and the project instructions with `docs/agents/`, `coding-standards.md` and `.claude/skills/`. A rule, a complaint or a lesson that is only in memory goes into one PR. Decisions about Finance, tax and salaries stay out: the repo is public.
2. **Pack** into one zip under `/mnt/project-files/`:
   - `SERAH-TERIMA.md`: the user's steps, Claude's first steps, what comes next, what waits for whom, and what exists only on the laptop;
   - `PROJECT-INSTRUCTIONS.md`: the text as it is set now;
   - `memory/`: one file per subject, under 4 KB, rewritten for a reader without this account. What GitHub knows, such as a merge, is left out;
   - `file-project/`: what the repo points to (`gambar-4b/` and the sources beside it), what JSM gave, and what is still waited on.
3. **Leave behind**, and name with the reason: evidence of closed issues, designs not chosen, old reports, earlier zips, chats.
4. **No password or token** in the zip: search it before it goes out. Say that it holds JSM's own data.
5. **Try it**: unpack it in an empty folder, and follow every path that the guide and the memory name.
6. **Last check**, when the running threads have ended: open PRs, `main`, CI on `main`, the newest migration. One account works in the repo at a time, so the old Project is paused before the new one starts.
