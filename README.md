# Academic Survey Tracker

A Chrome / Edge extension for people taking an **academic reputation survey** (such as the Global Academic Survey). While you fill in the survey it
records what your browser sends. When you finish you can:

- **Keep proof** of exactly what you submitted (a JSON file with a SHA-256 fingerprint).
- **See what was collected** about you: which websites received data, cookies and trackers, and the data the survey
  gathers in the background (location from your IP address, browser, fraud and reCAPTCHA scores, time taken).
- **Send your response**, only if you tick the consent box, to the database run by this repository's owner.

## Install (about 1 minute)

1. Download `academic-survey-tracker.zip` from the [latest release](../../releases/latest) and unzip it into a folder you will keep.
2. Open `chrome://extensions` (Chrome) or `edge://extensions` (Edge) and turn on **Developer mode**.
3. Click **Load unpacked** and choose the unzipped folder (the one with `manifest.json` in it).
4. Click the puzzle-piece icon and **pin** "Survey Network Tracker".

## Use it

1. Open your survey link.
2. Click the extension icon, then **● Record this survey**. A red *REC* badge appears.
3. Fill in the survey and submit it. Wait about 10 seconds on the thank-you page.
4. Click the icon, then **■ Stop**.
5. Check the summary. To send it, tick
   **"I agree to send my survey answers, including my name, email and ORCID."** and click **Send to database**.
6. Click **Save proof (JSON)** and keep the file.

**Details** in the popup opens the full report of everything your browser sent.

## What is sent (only after you tick the box and press Send)

| Sent | Never sent |
|---|---|
| Your survey answers: name, email, ORCID, department, job title, profile, subjects, nominations, other answers | Cookie values, login and security tokens |
| What the survey collected about you: IP-based location, browser, reCAPTCHA / fraud scores, time taken | The full recording (it stays on your computer) |
| Which websites received data, cookie and tracker **names**, fingerprints of the recording and submission | Anything you type into the report's Settings |

Nothing leaves your computer unless you press Send. Your answers are your own: this extension never suggests
what to nominate, it only records what you sent.

## Good to know

- Start recording **before** the first survey page. Pages answered before recording can't be read.
- Desktop Chrome and Edge only.
- The extension reads the institution search on Qualtrics pages (to turn institution IDs into names); it does
  not change the survey.
