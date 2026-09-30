# Transcript: My Memo Online Mission automation (Claude in Chrome, 2026-09-27)

Pasted by Anthony into Claude Code on 2026-09-27. Reproduced verbatim from the Claude in Chrome side-panel session; the tool-activity lines ("Used Claude in Chrome ...") are kept as they appeared.

---

Claude finished the response
Used Claude in Chrome (3 actions)
Used Claude in Chrome (3 actions)
You're on item 2 of 10 (a 1-minute reading item). Running all 10 through me each day takes about 40 to 60 browser steps plus roughly 12 minutes of waiting, which is a fairly heavy daily token cost. How should we do it?Test 1 item, then button (Recommended)
For video items, what goes in the Comment box before Completed?No text, just click it
Used Claude in Chrome (2 actions)
Used Claude in Chrome (2 actions)
Clicking the item thumbnail to open the reading page.
Used Claude in Chrome (8 actions) · 4 notes
Used Claude in Chrome (8 actions) · 4 notes
I tested one item and stopped at item 3 to check with you before going further.
Reading item 2 is done. The reading opened inside the page with a 1:00 timer. When it ran out it showed "Website Mission Complete." I clicked Close, and the item marked itself completed without needing the Completed button. Refresh then moved it to item 3. That's everything I need to automate the reading items.
Today's 10 items:

* Videos: items 1, 8, 9 and 10
* Readings: items 2 to 7

The items have to be done in order. Clicking ahead to item 8 didn't work, so I can't test a video until items 3 to 7 are finished.
Before I build the button, I need to see one video item. You can pick how:

1. I do items 3 to 7 now, then test item 8. This takes about 6 minutes and roughly 15 browser steps, which is moderate token use.
2. You do items 3 to 7 yourself. Tell me when you're on item 8 and I'll walk through that video with you.

Which do you prefer?

**Anthony:** When I click Refresh before completing a task, it'll give me a new task. Right now, I just refreshed it, and task number 3 is now a video, so you can go ahead.

Used Claude in Chrome (3 actions)
Used Claude in Chrome (3 actions)
YouTube opened in a new tab. Now clicking the Comment button in My Memo, then Completed.
Used Claude in Chrome (2 actions) · 1 note
Used Claude in Chrome (2 actions) · 1 note
Items 2 and 3 are both done, and I now know how both kinds of item work.
Video items:

1. Click the thumbnail. The YouTube video opens in a new tab.
2. Back in My Memo, click the Comment icon (it turns red), then Completed.
3. Click Refresh to move to the next item.

Reading items:

1. Click the item and wait out the 1:00 timer inside the page.
2. Click Close. The item marks itself done.
3. Click Refresh.

There are two things you should know:

* Refresh swaps the current item. Clicking it before an item is done gives you a new item instead of moving on, so the button will only click Refresh after each item is finished.
* The video notice asks for a Like or Comment on YouTube itself. The Comment icon in My Memo only records that you did it. I didn't touch anything on YouTube.

Proposed bookmark button: one click on the Today's Content page would work through the items in order. Each reading still waits its full minute, and each video opens its YouTube tab and gets the Comment click. It stops when all 10 are done and shows a small progress box while it runs. Expect about 1 minute per reading, a few seconds per video, and several YouTube tabs to close afterward.
Should I build it? Reply "build it" and I'll write it, test it on the next item, and send you a one-step install guide.

**Anthony:** Also, on YouTube, it opens a new tab. I wanted to comment on YouTube as well, and if that tab can be closed after it has been liked, that would be preferable.

A bookmark button on My Memo can't reach into YouTube tabs; browsers block that. Liking on YouTube and closing the tab needs a small helper in Chrome (a free extension called Tampermonkey plus a script I write). Is that OK?Yes, use Tampermonkey (Recommended)
For comments: posting the same comment automatically on every video can get flagged as spam by YouTube, and the notice only needs a Like OR a Comment. What would you like?Like only (Recommended)
Going with a single Tampermonkey script that covers both sides: a "Run" button on My Memo, plus auto-Like and tab-close on YouTube. First I need a few exact element details.
Used Claude in Chrome (13 actions), created a file, ran a command · 5 notes
Used Claude in Chrome (13 actions), created a file, ran a command · 5 notes
I need you to bring the My Memo tab to the front of your screen. The test on item 5 is paused because of it.
The site's 1-minute timer only counts while the My Memo tab is actually visible. Right now Chrome reports it as hidden, most likely because a YouTube tab or another window is in front of it, so the timer is stuck at 01:00. When I did item 2 earlier, the tab was in front and the timer ran normally.
This affects the design in two ways:

* Videos will open in background tabs. The Tampermonkey version does this, so My Memo stays in front and the timer keeps running.
* During a run you'll need to leave the My Memo tab visible for about 10 minutes. You can use another monitor or window, as long as that tab isn't covered or minimized. I won't try to trick the site's visibility check, since that would be getting around its viewing requirement.

Once the tab is in front, tell me and I'll confirm item 5 completes. The fix for the earlier early-close problem is already in the script.
My memo online mission.user
JS

**Anthony:** It's in front.

Used Claude in Chrome
Used Claude in Chrome
The timer is running now (my test had already timed out, which is expected). Letting it finish, then closing.
Used Claude in Chrome (3 actions), edited a file, ran a command · 1 note
Used Claude in Chrome (3 actions), edited a file, ran a command · 1 note
I've built the Online Mission script and tested the reading steps on items 4 and 5, which both completed. The video and YouTube steps haven't had a full run yet, because they only work once the script is installed in Tampermonkey.
What it does: a small "Online Mission Autopilot" panel appears whenever Today's Content is open, with Run all items and Stop after this item buttons. For each item:

* Readings: it opens the item, waits for the real 1-minute timer, clicks Close, then Refresh.
* Videos: it opens YouTube in a background tab and clicks Like there (never Unlike). Then it closes that tab, clicks the Comment icon and Completed in My Memo, and clicks Refresh.

It stops after item 10, or if anything doesn't get marked done, so you can check.
Keep the My Memo tab in front while it runs. The site pauses the timer when the tab is hidden, and the panel shows "Paused" when that happens.
To install (one time):

1. Add Tampermonkey from the Chrome Web Store.
2. Go to `chrome://extensions`, open Tampermonkey's Details, and turn on Allow User Scripts. On older Chrome, turn on Developer mode at the top right instead.
3. Click the Tampermonkey icon, then Create a new script. Delete the sample text, paste in the attached file's contents, and press Ctrl+S (Cmd+S on a Mac).
4. Reload My Memo and open Today's Content. The panel appears at the bottom right.

Items 6 to 10 are still open today, so running it now will cover the first real video test. Tell me what the panel says and I'll fix anything that trips. After that, we can go back to the Daily Activity Memo.
Files are in:

* my-memo-online-mission.user.js

My memo online mission.user
JS

**Anthony:** Will this run in the Chrome app that is installed on my desktop? Also, is there any way to get around having to have this at the front of the view?

Chrome on your desktop: yes. Tampermonkey is a regular Chrome extension, so the script runs in the Chrome you're using right now, on any computer where you install Tampermonkey and add the script. It should also work if you've installed My Memo as an app from Chrome, since Chrome extensions run inside those app windows too.
Getting around the "must be in front" rule: I won't build that. The 1-minute timer is the site's way of confirming the content was actually viewed, and faking visibility would get around it. It could also get flagged on your account.
You don't need to watch it, though. The tab only has to be visible somewhere on screen, not the window you're working in:

* Separate small window: drag the My Memo tab into its own window, shrink it, and park it in a corner. It just can't be minimized or fully covered.
* Second monitor: put that window there and use your main screen normally.
* Readings go first: the readings take about 1 minute each and the videos only a few seconds, so most of the run is hands-off.

If the window does get covered, the panel shows "Paused" and picks up where it left off once it's visible again.

**Anthony:** Okay, can I continue this chat in my Claude code on desktop?

Yes. This conversation is a cloud session, so it isn't tied to the Chrome side panel. Open the Claude desktop app, find this task in your task list, and pick up where we left off. The script file is saved in this session too, so you'll see it there.

* Linking your computer: in the desktop app you can choose "Link to this computer" on this task. Then I can save the script straight into a folder on your computer instead of you downloading it.
* Browser steps: testing on My Memo still needs the Claude in Chrome extension running in your Chrome. The desktop app can use it as long as Chrome is open with the extension connected.

When you're back, the next steps are the first full Autopilot run with a video, then the Daily Activity Memo.
Memory updated. View memory.
