# My Memo Helper: how to use it

> The same guide is built into the helper: click **My Memo** on the My Memo site, then **Guide** (or click the helper's button in Chrome's toolbar). **Settings** is next to it: turn each reminder or check on or off, change its days, time and repeat, edit reminder wording, archive and restore, add your own reminders, set the night-time cutoff, and pick default preaching tools.

My Memo Helper does three things for My Memo (mm.watv.org):

1. **Online Mission, every night by itself.** At 1:00 AM your Mac opens My Memo, and the helper works through all 10 items of Today's Content and saves your Online Mission attendance. It can also run in the cloud at 1:07 AM, so your Mac doesn't need to be on (see "The Online Mission in the cloud" below).
2. **Your Daily Activity Memo, from a text.** Send a message in your Signal **My Memo** chat (or a Note to Self starting with `memo`), and the helper fills in and saves that day's memo, then texts you back what was saved.
3. **Fewer clicks.** Single keys move you around My Memo, and one "My Memo" button shows everything.

## Sending your memo

Open Signal, go to the **My Memo** chat (a group with only you in it), and send your memo. In My Memo the word `memo` at the start is optional: `status` works the same as `memo status`, and the helper answers in that chat.

**Note to Self** still works as a backup, but there the message must start with `memo` (other programs read Note to Self too).

Examples:

| You send | What happens |
|---|---|
| `memo door to door, online` | Ticks Door-to-Door Preaching and Online Mission for today |
| `memo yesterday street, online` | Same, for yesterday |
| `memo monday work mission` | For the most recent Monday |
| `memo 9/28 online` | For September 28 |
| `memo street, 2 men 30s, 1 woman 50s` | Enters an **unconnected preaching** record (Street Preaching, those people), then ticks Street Preaching on the memo |
| `memo door to door, 3 people` | Same, with genders and ages left out: they're spread across 20s to 40s at random, and the reply says so |
| `memo street, 2m30 1f50, tools: bible, brochure` | Short forms, and your own choice of tools (Bible is used when you name none) |
| `memo street 12` | 12 people, genders and ages spread across 20s to 40s |
| `memo street 12 at UNLV` | Same, with the place in the record's Listener box (also `@ UNLV` or `place: UNLV`) |
| `memo street, 30 20m, skye` | Adds a **preaching team member** (up to 2 besides you). A first name is enough when it matches one person in your past-year list (`skye` → Skye Lynn Lovelace); also `with Skye and Jalyn` |
| `memo` then one line per day, like `9/1 street 12` / `9/2 acquaintance, 1 40m` | Several days at once. Lines with the same date are joined. You get one reply now and one summary when all are in |
| `memo online, service: set up chairs` | Adds a Volunteer Service note |
| `memo evangelist education, meeting: Sabbath education` | An education activity with its detail |
| `memo member care, other edu: visited Bro. Kim` | Member Management with its detail |
| `memo door to door, online, done` | Saves **and** presses Completed (sends it to your leader) |
| `memo complete` | Presses **Completed** on today's memo: My Memo's final report for the day. After that the day is locked and can't be changed |
| `memo skip` | No memo today, and no reminder |
| `memo status` | Tells you today's Online Mission and memo status |
| `memo videos` | Sends today's Online Mission videos with their YouTube links, so you can tap one and comment |
| `memo videos yesterday` | The same for another day |
| `memo help` | Sends these examples |

A few minutes later you get a Signal message starting with **[My Memo]** that lists exactly what My Memo kept. If something could not be saved, that message says why in plain words.

Good to know:

- **Up to 3 activities a day.** That is My Memo's own limit.
- **Only your Major Activities can be ticked.** If you name one that isn't on your list, the reply lists yours. To change the list, use "Setting Major Activities" on the memo page.
- **Education activities need one detail**: `meeting: …`, `sermon evaluation`, `lms`, or `other edu: …`.
- **Unconnected preaching** is entered for you when the message names the people: say how you preached (door to door, street, booth, event or acquaintance) and who, like `2 men 30s`, `1 woman 50s`, `1 college woman`, `2 high school boys`, `1 young adult man`, or short forms `2m30`, `1f50`. Leave out genders or ages and they're spread at random across 20s to 40s. The Listener box gets the place when you add one (`at UNLV`), otherwise the preaching type (never a real name; a place under 4 letters gets the type added, like "CSN (Street Preaching)"), team member 1 is you, the region is your church's, and tools are Bible unless you say `tools: …` (up to 3).
- **Connected contacts** (people who gave you their details) still need to be entered in My Memo yourself for now.
- **Older days:** preaching records can go in up to 12 months back, but My Memo closes each day's memo after a while. Then the reply says the preaching was entered and the memo was not changed.
- **Small typos** in activity names are fine ("steet", "acquiantance").
- **Put free-text notes last**: anything after `service:`, `note:` or `visited member` is taken as the note.
- My Memo only keeps some notes with some activities (an old rule of its own). If it drops one, the reply says so.

## Reminders and scheduled checks

| When | What |
|---|---|
| Every day, 9 PM | **Daily Activity Memo** reminder, if nothing was sent for today |
| Every day, 9 PM | **Auto-submit** today's memo: Online Mission, Street Preaching if My Memo shows any preaching today, and the standing week's education and worship, then Completed. The 6 days before are checked too: if preaching shows up for a day after it was completed, Street Preaching is added to it and you get a message (only possible until your group's report for that day is in). Every memo is opened through the Church Activity Record, which lists 7 days (the Daily Activity Memo list shows 3) |
| All the time, in the background | **Comment drafts:** each video you have not commented on gets a 1 to 2 sentence comment drafted from the video itself. Open **My Memo → Past videos**, press **Copy** (or **Comment on YouTube**, which copies it too), paste it on YouTube, change it if you like, then tick "I commented". **New draft** writes another one. On the Mac the drafts are written through the [shared Claude runner](https://github.com/lovelaceaml-hub/automation-scripts/blob/main/claude-runner/README.md) (`~/Automation/bin/claude-run`), so an expired Claude sign-in shows in `helper.log` as `claude signed out` and a used-up plan as `claude limit reached`. |
| Every day, 8:50 PM | **Evaluation record:** your sermon preaching evaluations (Presenter: received; Evaluator: given) from Search for preaching evaluation are saved, and the 9 PM memo ticks "sermon preaching evaluation" on those days. See it with **My Memo → Evaluations** |
| Every day, 9:15 PM | **Unit activity record:** what you and each member of your unit have on the Church Activity Record for the last 7 days (activities show once a memo is completed) is saved, with each completed memo's Bible studies (contact and subjects) and the members it educated (who and on what). See it with **My Memo → Unit activity**, and on the group status page's **Studies** tab |
| Every day, 9:20 PM | **Education subjects:** each member's E·A and P·A subjects from the education status page are saved: when they listened (the "Education for Teacher" dates) and when they were evaluated (the "Completion" date). See it with **My Memo → Education subjects** |
| Every day, 9:30 PM | **More records:** attendance, Sabbath School, festival scores, education goals, your offline education and update notices are saved, and new notices are texted to you. The helper only reads these pages. See it with **My Memo → More records** |
| When you send it | **`memo school sat all but josh`** fills in Sabbath School, and **`memo eval rodrigo 3-1 5 4 5 4+ 5 5 good flow`** fills in a preaching evaluation (voice, attitude, contents, flow, understanding, emotivity). The form stays open in Chrome and you press Save yourself |
| When you send it | **`memo connected UNLV friend, m40, campus, acquaintance`** saves a Connected preaching record: listener (never a real name), age, classification, type. Add a date after the word connected, like `10/20` |
| Every day, 9 PM | **Group preaching record:** each member's connected and unconnected count for the last 3 days is saved. See it with **My Memo → Group record**: this month by week, every month, then each month's days |
| Tuesday, 9 PM | Enter **worship attendance** for the Third Day service |
| Saturday, 9 PM | Enter **worship attendance**, **Sabbath School attendance**, and the **Church Activity Record** (last 7 days, everyone in your unit) |
| Friday, 6 PM | **Education status** for all members, texted to you: both rates and everyone's course, stage and ● / ◐ / ✗ |
| 5th of the month, 9 AM | Complete the **Monthly Report** |
| Every day, 7 AM | If the night's **Online Mission** hasn't saved attendance (on the Mac or in the cloud), it's reopened and you're reminded every 6 hours until it's done |

All of these can be changed in **Settings**. Reminders repeat **every 30 minutes** (by default) until the thing is done. The last repeat of the night is at 11:30 PM; they pick up again at 6:30 AM. Things due at the same time come as one message.

- Reply **`done`** when you've entered something (or `done attendance`, `done sabbath`, `done activity record`, `done report` for just that one).
- Reply **`stop`** to stop all the reminders that are running.
- If a scheduled check fails (a page doesn't load, you're signed out), you're told, and it's tried again every 30 minutes.

Answers to your own messages always come straight away.

## The Online Mission

- It starts at 1:00 AM. The site only counts reading time while the My Memo window is **visible on screen**, so if the Mac is locked it waits and finishes after you unlock.
- If My Memo has signed you out, you get a Signal message in the morning. Sign in to My Memo in Chrome, and the run starts by itself.
- When My Memo only asks for your 6-digit PIN, the helper types it in for you from the Mac's Keychain (one try every 10 minutes, so a wrong PIN is never tried twice). Store or change it in Terminal: `security add-generic-password -s mymemo-helper -a pin -U -w`. Remove it to go back to signing in by hand: `security delete-generic-password -s mymemo-helper -a pin`.
- To run it yourself: click **My Memo** at the bottom right, then **Start Online Mission** (or **Run all items** on Today's Content).
- "Done" now means attendance was **saved**: the helper presses **Save to Online Mission Attendance** and waits for My Memo's confirmation. If the items are done but the save didn't go through, `memo status` says so and the 7 AM check opens it again.

### The Online Mission in the cloud

You agreed on October 5 to let a cloud computer (GitHub Actions, in your private my-memo-automation project) do the Online Mission at night:

- It signs in with your WATV ID, password and Common Key, kept as encrypted GitHub secrets that only this one job can read. Nothing else types them, and they never appear in logs or pictures.
- It does the 10 items the same way the Mac does: each reading waits the full 1-minute timer; videos get the comment (speech bubble) icon and Completed. It does **not** Like videos on YouTube (it has no Google sign-in), so My Memo's heart stays off on those days. Your memo's "Did you click Like" box is only ticked when a real Like happened. To like or comment, send `memo videos` and tap the links.
- It saves your attendance and checks My Memo's confirmation.
- **Your phone gets an ntfy alert if it fails.** If no success comes in by morning, Healthchecks emails you.
- When your Mac is awake, the helper copies the night's result into your history, `memo videos` and `memo status` (they show "cloud"). The Mac's 7 AM check still opens the Online Mission if the night's run didn't save.
- The night schedule is set in the project's GitHub settings (Settings > Secrets and variables > Actions > Variables > `MM_SCHEDULE_MODE`): `probe` (a quick sign-in check only, the Mac does the run), `run` (the cloud does the run), or `off`.

### Going back to the videos (to leave a real comment)

Every item the Online Mission does is kept on your Mac: the date, whether it was a video or a reading, its title and its link.

- **On your phone:** send `memo videos` (or `memo videos yesterday`) in the My Memo chat. The reply lists that day's videos with links. Tap one and comment in YouTube.
- **On the computer:** click **My Memo**, then **Past videos and readings**. Each video has a **Comment on YouTube** button and an **I commented** tick box, so you can see which ones you have done. (`memo videos` shows "(commented ✓)" for those too.)
- Days before September 30 were filled in from Chrome's own history, so only their videos are there, not their readings.

## The My Memo button and keys

Click **My Memo** at the bottom right (or press **H**) to see today's Online Mission and memo status, and to type a memo right there (same words, without `memo`).

| Key | What it does |
|---|---|
| H | Open or close the My Memo Helper panel |
| F | Put a letter on every button; type the letter to click it |
| G | Go to: pinned pages, recent pages, and this screen's links |
| P | Pin this page |
| B / N | Back / forward |
| D / U | Scroll down / up |
| T / E | Top / end of the page |
| ? | Show all keys |

Keys never fire while you are typing in a box.
