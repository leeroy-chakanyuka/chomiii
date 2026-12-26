# Half run yourself, half hosted for free

chomiii has two halves.

| Half | What it does | Where it runs | What it knows |
| --- | --- | --- | --- |
| **The control room** (`backend/` + `frontend/`) | The web app, your chats, memories and permissions, and who and what chomiii knows about | A free host, or your own machine | Never your model key, browser logins or Google sign-in |
| **The computer** (`computer/`) | The bots' browser, files, logins and model key | Your own machine | Everything it needs to work, and it stays there |

The computer only calls out. Nothing on your network has to be opened.

```mermaid
flowchart LR
    You["You, on any phone or laptop"] -->|"https"| Room["Control room<br/>free host"]
    Room --> DB["Postgres<br/>free host"]
    Mine["Your computer half"] -->|"asks for work, over https"| Room
    Mine --> Model["Your model"]
    Mine --> World["Calendar, email, WhatsApp Web, shops"]
```

## Everything on your own machine

| Your computer | Do this |
| --- | --- |
| Windows | Double-click `start-chomiii.bat` |
| Mac | Double-click `start-chomiii.command`. If your Mac refuses the first time: *System Settings*, *Privacy & Security*, *Open Anyway* |
| Linux | Run `./start-chomiii.command` |

Nothing has to be installed first. If Node.js 22.18, Java 21 or a browser is missing, it fetches one from its makers, checks that
the download is not damaged, and keeps it in chomiii's own folder. The first start takes a few minutes, and later ones much less.

Your browser opens by itself. Click **Connect**, pick a model, and you can start. Google is optional.
Keep the window open while you use chomiii. If something goes wrong, the reason is in `chomiii.log` in that same folder:
`%LOCALAPPDATA%\chomiii` on Windows, `~/chomiii` elsewhere.

### On your best computer, used from the others

chomiii can run on one computer and be used from your laptop or phone. Those only open a page, so they can be slow or old.

1. On the computer that does the work, start `start-chomiii-for-my-devices` instead (`.bat` on Windows, `.command` elsewhere).
   When it asks whether Node.js may use your network, say yes, for private networks.
2. The page that opens asks for an account. Make one there, on that computer, so that your chats come along. Then click **Connect**.
3. On your laptop or phone, on the same Wi-Fi, open the address in the window, such as `http://192.168.1.20:5173/`, and sign in.

| Good to know | |
| --- | --- |
| The computer has to be on, awake, and running chomiii | Turn off sleep while it is plugged in |
| The address can change when your router restarts | The window always shows the right one |
| Use it at home, not on a public Wi-Fi | The page has no https, so somebody on the same network could read along |
| The microphone does not work on the other devices | Browsers only allow it with https |
| Others in your home only see the sign-in page | An account of their own shows nothing of yours |
| `start-chomiii` closes it to other devices again | It keeps asking you to sign in |

To use chomiii away from home, put the control room on a free host:

## The control room on a free host

You need a free [Neon](https://neon.com/pricing) database and a free [Render](https://render.com/docs/free) web service. Render's free plan
asked for no card when this was written (December 2026).

1. **Database.** Make a Neon project in the region nearest to you. Copy its connection address, which looks like `postgresql://user:password@host/name`.
2. **Web service.** In Render choose *New*, *Blueprint*, and point it at your copy of this repository. It reads [`render.yaml`](../render.yaml). Paste the Neon address as `CHOMIII_DB_URL`. Pick the **same region** as the database: every click is several trips between the two.
3. **Your account.** Open the address Render gives you. It asks for a setup code: Render made one up, under *Environment*, `CHOMIII_SETUP_CODE`. After your account exists, set `CHOMIII_SIGNUPS` to `closed`.
4. **Your computer half.** On your own machine:

```bash
cd computer && npm ci && npm start -- https://your-name.onrender.com
```

   It prints a link with a code. Open the link, check that the code is the same, and connect.

### What free means

| Limit | What you notice |
| --- | --- |
| Render sleeps after 15 minutes without a visitor | While the computer half runs, it keeps asking for work, so the control room stays awake. If both were off, the first visit takes about a minute |
| Render gives 750 hours a month | Enough for one service that is always on |
| Neon gives 100 compute hours and 1 GB a month | It sleeps between messages. A waiting computer does not touch the database at all |
| One copy of the control room | Who is connected is kept in memory. Do not run two |
| Render's own free Postgres is deleted after 30 days | That is why the database lives at Neon |

Your **model** is the only thing that costs money, unless you run one yourself with Ollama. See [the computer](computer.md#the-model).

## Google calendar and email

These use your own Google Cloud project, so nobody else is in between. Both APIs are free at this size
([Calendar](https://developers.google.com/workspace/calendar/api/guides/quotas),
[Gmail](https://developers.google.com/workspace/gmail/api/guides/quotas)). *Settings*, *Google* walks through it.
One step is easy to miss: **publish** the consent screen. While it is in testing, Google
[ends the sign-in every 7 days](https://developers.google.com/identity/protocols/oauth2/production-readiness/overview).
Google then warns that the app is not verified. That is right, because it is yours.

## Settings of the control room

| Name | Needed | What it is |
| --- | --- | --- |
| `CHOMIII_DB_URL` | yes | `postgresql://user:password@host/name`, or a `jdbc:` address with the two below |
| `CHOMIII_DB_USER`, `CHOMIII_DB_PASSWORD` | only with a `jdbc:` address | |
| `CHOMIII_PUBLIC_ORIGIN` | not on Render | The https address people open |
| `CHOMIII_SETUP_CODE` | once | Needed to make an account |
| `CHOMIII_SIGNUPS` | no | `code` (the default when hosted), `closed` or `open` |

Not tested yet: a real deploy on Render and Neon, and the Docker image itself. The same jar was tested with the
same memory limits outside Docker. See [verification](verification.md).
