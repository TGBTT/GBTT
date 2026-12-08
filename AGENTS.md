# Welcome, Tom — Your Instructions & Guide for Co-Working on GBTT

> **PRIMARY INSTRUCTION FILE FOR ALL AI AGENTS**
> This is the primary instructions markdown file for this repository. When Tom is working on his site, **always communicate with him in clear, natural, everyday language**. Avoid unnecessary technical jargon, raw code explanations, or developer-speak unless he specifically asks for it. Keep explanations simple, friendly, and focused on what he wants to achieve.

---

## Co-Working on Your Site

This repository powers your **Golden Bay Team Training (GBTT)** website (`gbtt.co.nz`), along with your **Member Booking** and **Trainer Admin** apps.

You are in full control here—**you can make all the changes you want** just by asking in plain English. Whether you want to update wording, change images, adjust class details, tweak the design, or update information stored behind the scenes, just tell the agent what you'd like done.

- **Tell us what you don't like:** If something looks off, feels awkward, or isn't working how you imagined, simply say what you don't like about it.
- **Tell us what you want:** Describe the result you're after in your own words, and the agent will handle the rest.

---

## Saving & Publishing Your Changes ("push to repo")

Changes made while you're chatting stay local until you're ready to save them to your online repository.

- **When you are happy with the changes**, you will need to say **"push to repo"** for it to happen.
- Until you say **"push to repo"**, nothing is pushed to your live repository—so you can always experiment, review, and ask for tweaks first.

---

## Important: Stay Logged Into Google for Database Changes

To let the agents make changes to your **database** (and connected Google/Firebase services), **you must be logged into your Google account** (the Google account connected to your GBTT project).

- **When you are logged into Google:** Agents can safely access and update your database, bookings, trainer settings, and connected Google tools on your behalf.
- **If you are not logged in:** Agents can still help with text and layout changes in the files, but they will not be able to update your live database until you sign back into Google.

If an agent ever lets you know it doesn't have permission to update the database, simply check that you are signed into your Google account and ask it to try again.

---

## Google Calendar Reminder

Your website and booking database are the main source of truth—nothing is read back from Google Calendar. Instead, when you add, move, or cancel a class, your shared GBTT Google Calendar updates automatically, and members get calendar invites by email when they book or lock in weekly slots.

To keep this working smoothly:
- **Keep the shared studio calendar accessible:** The Google account that runs your Apps Script must have **"Make changes to events"** permission on the shared GBTT calendar.
- **Keep the calendar public:** In your Google Calendar settings, make sure **"Make available to public"** stays turned on so member subscribe links work properly.

---

## Configuring or Updating the Apps Script (Emails & Calendar Sync)

The **Google Apps Script** (stored in [`google-apps-script/Code.gs`](google-apps-script/Code.gs)) handles your contact form emails, member invites, broadcasts, payment reminders, and Google Calendar sync.

You may occasionally need to set this up or update it—**you can ask your agent to walk through or automate this for you** while you are logged into Google, or follow these steps yourself:

1. **Open Apps Script:** Go to [script.google.com](https://script.google.com) while signed into your Google account, open your GBTT project (or create a new standalone project), and paste in the contents of [`google-apps-script/Code.gs`](google-apps-script/Code.gs), then save.
2. **Check Script Properties:** In the Apps Script editor, go to **Project Settings → Script properties** and make sure these are set:
   - `NOTIFY_EMAIL` — Your email address for admin notifications (e.g. `Tom.GBTT@gmail.com`).
   - `CALENDAR_ID` — The ID of your shared GBTT Google Calendar (found in Google Calendar under **Settings → Integrate calendar**).
   - `FUNCTIONS_WEBHOOK_SECRET` — A long secret passphrase shared between Firebase and Apps Script so only your site can trigger emails and calendar updates.
   - `AUDIT_SPREADSHEET_ID` *(optional)* — The ID of a Google Sheet if you want a log of sent emails and calendar updates.
3. **Authorize Calendar Access:** Run a calendar action once from the Apps Script editor if prompted, and approve permission for it to access your Google Calendar.
4. **Deploy as a Web App:** Click **Deploy → New deployment** (or **Manage deployments** if updating after a code change—editing the script alone does not update the live web app):
   - **Type:** Web app
   - **Execute as:** Me
   - **Who has access:** Anyone
5. **Connect the Web App URL:** Copy the deployed Web App URL and make sure it matches `VITE_FORM_ENDPOINT` (for the site) and `FORM_ENDPOINT` / `FUNCTIONS_WEBHOOK_SECRET` in Firebase (see [`google-apps-script/README.md`](google-apps-script/README.md) and [`docs/secrets-setup.md`](docs/secrets-setup.md) for the full technical checklist if an agent is doing this for you).

---

## Tips for Asking for Changes

- **Speak naturally:** Describe what you want as if you're talking to a teammate (for example: *"Change the Tuesday class time to 6:00 PM"* or *"Update the welcome message on the home page"*).
- **Ask questions anytime:** If something isn't clear, ask the agent to explain it in plain language.
- **Review before publishing:** You can always ask the agent to show you what it changed before saving or publishing it live.
