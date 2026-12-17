# auto-tn-watchdog

Checks every 5 minutes, from GitHub, that the Auto TN license server, buyer site and admin page answer, and messages the owner on Zalo when one is down twice in a row (reminders every 2 hours, at most 3) and when it is back up. Back-up events (and outages of the two sites) are also written to the admin page's Thông báo tab through `POST /notify/report`.

This repo is public so that GitHub Actions minutes are free. Nothing secret is in it; logs print only `up` / `down` per site.

Secrets (Settings → Secrets and variables → Actions):

| Secret | Value |
|---|---|
| `ZALO_GROUP_BOT_TOKEN` | the group bot token (same as auto-tn-server) |
| `ZALO_OWNER_CHAT_ID` | your chat id, copied from the admin page, tab Thông báo → Zalo của bạn |
| `CRON_REPORT_TOKEN` | same value as on auto-tn-server |

To check that Zalo messages arrive: Actions → watch → Run workflow, tick **Gửi tin thử**. The run fails if Zalo did not take the message. Tick **Diễn tập sự cố** to see a whole outage: a fake site fails twice and comes back, and you get the real "down" and "back up" messages (nothing is written to the admin page).

`keepalive.yml` re-enables the schedule every month (GitHub pauses schedules after 60 days without activity). Tests: `node --test test/*.test.mjs`.
