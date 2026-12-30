# Agent Hub (once the Password Manager)

The Agent Hub is the bridge between outside AI agents (Claude, ChatGPT, anything that speaks MCP) and Navigate Wealth: the systems the firm signs in to, and the work agents do. It keeps logins encrypted, holds every **skill** (the procedures staff, Vasco and chosen agents follow, and the sign-in skills that explain how to work with one system's logins), and lets agents reach them over MCP. Only super admins can open it. It was called the Password Manager until 21 December 2026, when the To-Do Skills tab moved into it.

## Where it is

Sidebar → Practice → **Agent Hub** (`/admin?module=password-manager`: the address kept the old name, so existing links and permissions still work). It is a normal admin module with five tabs: **Agents** (where it opens), **Skills**, **Logins**, **Tools** and **Activity**. Super admins open it directly; the two-factor gate in `vault-unlock.ts` stays dormant while every vault route requires super admin.

## The model: services, logins, skills

- A **service** is a system you sign in to: Allan Gray, GoAML, a bank. **Navigate Wealth** is built in, always listed first, and cannot be deleted. Add its platform account (the account agents sign in to the admin panel with) as a Navigate Wealth login.
- A **login** belongs to one service. Ten brokers with ten Allan Gray logins are ten logins under one Allan Gray service. Each login says whether AI agents may use it: **Hidden from AI**, **Ask me first** (the default), or **Allowed**. A super admin answers a request under **Activity**. An approval serves one use, within 15 minutes of being given; after that the agent has to ask again.
- **Skills** are one list under the Skills tab, of two kinds. The list says, for each one, the login or system it is for, who can use it now, its status and when it changed. Filter it by kind, by system, by drafts, or by words.
  - A **procedure** is the firm's operating manual: steps, when to stop and how to check the work, published for staff (always), team Vasco and the agents you choose. See [below](#publish-a-procedure-for-staff-and-selected-agents).
  - A **sign-in skill** is instructions written the way you would brief a new colleague: the goal, the steps, what to check, what never to do, for one system's logins. It is either **shared by every login of its service** (write it once for all ten Allan Gray logins) or **for one login only** (the differences for that login). Agents read the shared skills first, then the login's own, which win where they differ. Every agent that can reach the system reads it, unless its logins are hidden from AI.

For Navigate Wealth logins, agents also receive the **platform map** (`src/shared/platform-guide.ts`): every admin module, what it is for and its deep link. `platformGuide.test.ts` fails if the map falls out of step with the sidebar.

On any login, **Preview** shows exactly the text an agent receives (`src/shared/vault-skills.ts`, used by both the screen and the MCP server).

## Publish a procedure for staff and selected agents

Open [Agent Hub → Skills](https://www.navigatewealth.co/admin?module=password-manager&tab=skills) and choose **New skill → Procedure**, or open one from the list. A super admin can write a new procedure or save a draft while the last published version remains available. An old To-Do → Skills link takes a super admin here; other staff land on the board, and read any published procedure from a task (**Choose skill → Preview procedure**). Give it a searchable name, a category, when to use it, any prerequisites, one step per line, when to stop, and how to verify completion. Use examples without personal data, passwords or one-time codes.

1. Leave the system blank for a general procedure, or select the relevant one (a service under Logins). Select individual connections to give them read access. Changing the service clears those selections.
2. Select **Share with team Vasco** for internal questions. The website and client portal have no manual search tool. An unshared publication is still visible to staff who can access To-Do.
3. Review the procedure and select **Approve and publish**. Saving a draft alone also leaves the previous sharing rules in effect. Publish a new version to change them. To withdraw the publication immediately from new searches, choose **Edit procedure → Suspend**, or **Suspend** in an open draft. Earlier responses are not recalled.
4. Check that the title and version match across Agent Hub → Skills, a task's **Choose skill** list, team Vasco and the selected connection. Refresh the connector's tools if the manual search is missing. Test with an unassigned connection as well. A suspended skill must disappear from new searches in all three places for readers.

For example, a draft about preparing an Allan Gray switch for review should say what authority must be on file, which details to compare with the instruction, when to stop and who reviews the overview. Verify provider-specific steps before publishing. Reading a procedure never grants access to a login or authorises a transaction.

Agents find procedures with the MCP tool `search_skills`, which lists the publications shared with that connection, in its current scope (up to four a search), ahead of the sign-in skills for the logins it can see. `get_skill` reads one in full: a procedure as numbered steps, with when to stop and ask. Read the applicable procedure first, then the sign-in skills for the login. If they disagree, pause and ask the procedure owner. The older `search_operating_manual` still answers with the same procedures until the Agent Hub moves to its own function. **Skills: Read and suggest** (under **Agents → Change**) lets an agent suggest a change to a procedure shared with it, or a new procedure, with `suggest_procedure`, as well as login skills; what it suggests waits for a super admin under **Skills → Waiting for you**. It does not grant publication rights. A suggested procedure opens in the procedure editor with the agent's text and the procedure's own sharing (the agent never chooses who a procedure reaches), with the agent's note, the procedure as it stands, and a warning if a newer version was published after the agent read it or a draft is waiting. **Approve and publish** or **Save draft** goes through the manual as for any edit, then removes the suggestion; **Discard** removes it and leaves the procedure as it is. Activity logs "Suggested procedure", "Published suggestion", "Saved suggestion as a draft" and "Discarded suggestion".

### Imported provider procedures

The initial provider manual import on 14 December 2026 uses batch author
`6234c815-89f3-5a55-a12c-4ad08e5b6a55` to distinguish the import from a
personal edit. This identifier has no account or permissions. Each procedure
names its source under **Before you start**. The five providers use individual
login entries under the Navigate Wealth service in the Agent Hub. A service
link carries no permission to read a password. Review and revise procedures
through Agent Hub → Skills so later changes retain the editor and version.

## Use a published skill on a task

Open a saved task on the To-Do board. Choose a published skill and review the steps before linking it. The assigned person keeps ownership. While linking, you can also create a checklist from the procedure. This adds one unchecked item per step, in order. If anyone has already started a checklist the whole operation stops. You can link the skill alone.

An unpublished edit leaves the task on the approved version. If it is replaced or suspended, pause work, review the new procedure and remove the old link before selecting another. Existing checklist items remain as a record of the work. Review them against the new version before continuing. Duplicating a task does not copy the link. Completed, archived and template tasks cannot be linked.

After a deployment, verify on a test task that a link survives reload, a draft does not affect it and a suspension hides the procedure. The rollback test in `scripts/ops/check-task-skills.sql` exercises the version and access checks with synthetic records.

## Ask Vasco for a draft

Give the To-Do card to **Vasco**, in the same list as ChatGPT and Claude. It writes a draft at once and the card moves to Review: see [Vasco on a card](agent-tasks.md#vasco-on-a-card). To follow a linked procedure, Vasco needs the team Vasco grant on its published version.

To have ChatGPT, Claude or another outside agent do a task, give it the card: see [`agent-tasks.md`](agent-tasks.md).

## Connecting an agent

1. **Agents → Connect agent.** Give it a name (one per person per tool, e.g. “Claude — Shawn”) and choose [what it can do](#what-each-agent-may-do).
2. For Claude the callback address is filled in (`https://claude.ai/api/mcp/auth_callback`); change it only if Claude shows a different one. ChatGPT gives each app its own callback address (`https://chatgpt.com/connector/oauth/…`), so for ChatGPT paste the one its app settings show; the form will not create a ChatGPT connection without it. If a sign-in is refused with "The AI tool asked to return to X", connect the agent again with X as its callback. Leave the address empty for any other client to get a bearer token instead.
3. Copy the **Client ID** and **Client Secret** (shown once) into the tool along with the server address `https://vpjmdsltwrnpefzcgdmz.supabase.co/functions/v1/agent-hub/mcp`. Every agent uses that one address, the `agent-hub` function's own since December 2026. The two older addresses keep working for connectors already added with them, by passing each call on to that function: `https://vpjmdsltwrnpefzcgdmz.supabase.co/functions/v1/make-server-91ed8379/mcp/password-vault` and `https://www.navigatewealth.co/mcp/password-vault`. Do not give out the website one: it passes through Vercel's edge firewall, whose AI-bot rules can drop an assistant's calls after it has signed in (seen 2026-11-25: Claude received a token four times and its first authenticated call never arrived). In Claude: Settings → Connectors → Add custom connector. In ChatGPT: Settings → Apps & Connectors → Create (developer mode).
4. The tool sends you to `/oauth/authorize`, which brings you to **Agents** with a sign-in request. Review and approve it. The agent then renews its own sign-in until its connection ends. One that signed in before 27 December 2026 cannot: when **Agents** marks it **Sign in again**, connect it once more in the tool, with the same Client ID and secret.

To make it work by itself, choose **Set up schedule** under its name: [starting an agent](agent-tasks.md#connecting-and-starting-an-outside-agent).

**Pause all** stops every agent at once. **Disconnect** ends one for good and says how many passwords it had received, so you can change them.

## What each agent may do

**Agents → Change** holds the switches for one agent. It gets only the tools they switch on. A change counts from the agent's next call, and Activity records what it was set to.

| Switch          | Choices                                                                                                                                                                                                                                                                                                                 |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Tasks**       | **Off**: it cannot be given a To-Do card and has no task tools. A card it already has stays there, marked “cannot work on this at the moment”, until you take it back or switch tasks on again. **Do work**: it works on the cards it is given.                                                                         |
| **Make tasks**  | **Off**, or **On**: it can add new cards to To-Do, for example from the practice inbox. The same email never makes two. It does not need **Tasks**. See [a new card made by an agent](agent-tasks.md#a-new-card-made-by-an-agent).                                                                                      |
| **Clients**     | **Off**, or **The client on its task**: it can read the contact details, policies and document names of the client linked to a card it is working on, and nobody else's. ID, tax and bank numbers are removed. It needs **Tasks** on. See [what it is given](agent-tasks.md#what-an-outside-agent-is-given).            |
| **Skills**      | **Read**, or **Read and suggest**.                                                                                                                                                                                                                                                                                      |
| **Passwords**   | **Never** (it finds logins and reads skills only), **Ask me** or **Allowed**. A login set to “Ask me first” still asks.                                                                                                                                                                                                 |
| **Services**    | Every service, or only some.                                                                                                                                                                                                                                                                                            |
| **Submissions** | **Off**, **Read**: it sees what people sent on the website that has no task yet, without their email address or phone number, or **Make tasks**: it can also make each one's task, never two. Nothing a signed-in client sent is shown. See [sorting what came in](agent-tasks.md#sorting-what-came-in-on-the-website). |

Agents connected before 22 December 2026, when the Tasks switch was added, have their tasks on. **Make tasks**, **Clients** and **Submissions** are off for every agent, old or new, until you switch them on.

The agent list also shows how many To-Do cards each agent has open, and Vasco, which is built in: it only writes drafts on a card, and nothing about it is set here except **Pause all**. See [Vasco on a card](agent-tasks.md#vasco-on-a-card).

**Tools** lists every tool in plain words, whether it reads, writes or asks you, and which agents have it. The list is `src/shared/agent-hub-tools.ts`. The MCP server offers an agent only what is on that list and switched on for it, so the tab cannot say less than an agent can do. A new tool needs a line there and a switch that starts off.

To check a switch: turn **Tasks** off for an agent, refresh its connector's tools, and the task tools are gone. An old list does not help it: the hub refuses the call.

## What an agent can do (MCP tools)

`my_tasks`, `get_task`, `read_file`, `tick_step`, `add_note`, `attach_file`, `ask_for_help` and `send_for_review` (the To-Do cards people have given it, if its tasks are on, see [`agent-tasks.md`](agent-tasks.md)), `create_task` (a new card, if **Make tasks** is on), `get_task_client` (the client linked to its card, if **Clients** is on), `list_submissions` and `make_task` (what waits in Submissions, and its task, as far as **Submissions** allows), `search_skills` and `get_skill` (the one skill list: procedures shared with the agent, then the sign-in skills for the logins it can see; give `search_skills` a `login_id` for one login's skills), `list_services`, `search_logins`, `get_platform_guide`, `get_approval_status`, and — unless the agent may never receive passwords — `get_login` (website, username, password and the current one-time code) and `get_one_time_code`. An agent with **Skills: Read and suggest** also gets `suggest_skill` and `suggest_procedure` (see [above](#publish-a-procedure-for-staff-and-selected-agents) for procedures). `suggest_skill` suggests a skill for one login it can see, or a change to that login's skill with the same title, with an optional note on why. Nothing it suggests is published. The suggestion waits under **Skills → Waiting for you** (the Skills tab shows how many, and a banner says so); a super admin opens it, reads the agent's note and the published instructions it would change, edits it if needed and chooses **Publish** or **Discard**. Until then no agent reads it. An agent cannot suggest a service-wide skill or one for a login it cannot see, is refused if the text contains that login's password, and may have 20 suggestions waiting at once, sign-in skills and procedures together; suggesting the same title again replaces its earlier suggestion. If a skill of the same title is published for that login first, **Publish** says so and the suggestion becomes a change to that skill, to review again; if the agent sends newer text while you review, **Publish** and **Discard** ask you to reload rather than act on what you did not see. A published suggestion is marked _AI agent · <name>, approved by <reviewer>_ under Skills. Activity logs "Suggested skill", "Published suggestion" and "Discarded suggestion"; searches and reads are logged too, such as "Searched skills", "Read skill", "Searched logins" and "Checked its tasks". The older `save_skill` now makes a suggestion too, so no agent can publish a skill by itself. The older `get_skills` and `search_operating_manual` still work and give the same answers, so a connector added before December 2026 keeps working; refresh its tools to see the new ones. The setting is off by default; switch it on for agents whose suggestions you want to review; you can change it later under **Change**. When a person must approve, the answer is `waiting_for_approval` with an `approval_id`; the request appears under **Activity → Waiting for you**. Once approved, the agent repeats the call with the `approval_id`, which works once.

Agents sign in themselves, in their own browser (Claude in Chrome, ChatGPT agent mode and the like). Every password handed out is recorded on the login (“given to an AI since it last changed”) and in Activity.

## Keys and storage

The database migration generates a 32-byte master key in Supabase Vault under `navigatewealth_password_manager_key`. Include that secret and the project's Vault recovery material in your backups: restoring records requires the matching key. Firm logins are sealed with the Brokerage collection's data key, itself sealed by the master key. Records live in the service-role KV store: `password-vault:` (logins, encrypted) and `pvault-*` (services, skills, suggested skills and procedures, connections, approvals, activity, settings). Skills, services and activity are not secret and are stored in clear; activity never records a password.

## Retired on 2026-11-24

The selector-based broker-reporting workflows, the “Use for broker reporting” option on a login, autonomy presets, hosted browser sessions (`scripts/vault-browser-host.mjs`), personal collections and “My saved logins” were removed from the Password Manager. None held data in production. The broker-operations backend (`broker-ops-*.ts`, `/mcp/broker-operations`) is untouched but no longer has a screen; its OAuth server still signs agents in for this module.
