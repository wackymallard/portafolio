# Homekeep: home maintenance reminders for iPhone

Homekeep reminds homeowners when maintenance jobs are due, such as changing the air filter, testing the smoke alarms, or cleaning the gutters. Tasks and reminders stay on the phone, so there's no account and no server.

![The Upcoming list, a task, and a reminder with its Mark Done and Remind Me Tomorrow buttons](docs/screens.png)

## What it does

- **Common jobs, ready to add.** Choose from 24 jobs with sensible intervals and short instructions, or create your own.
- **Reminders that keep going.** You get an optional heads-up before the due date, a reminder on the day, and repeats while the job is overdue. You choose the time of day.
- **Finish from the notification.** Press and hold a reminder to mark the job done or be reminded tomorrow.
- **Two ways to repeat.** Count from the day a job was done, which suits filters, or keep it on the same dates every year, which suits seasonal jobs.
- **History with notes.** Keep a record of what was done and when, plus part sizes, costs, or who did the work.

## Run it

You need a Mac with Xcode 16 or later. The app runs on iOS 17 and later.

1. Open `HomeMaintenance.xcodeproj`.
2. Choose an iPhone simulator and press **Run**.

To run it on your own iPhone, select the HomeMaintenance target, open **Signing & Capabilities**, and choose your team. If Xcode says the bundle identifier is taken, change it there too.

To see that reminders reach your phone, open **Settings** in the app and tap **Send a Test Reminder**.

## How it's organized

| Folder | Contents |
|---|---|
| `MaintenanceKit/` | The rules: due dates, repeats, which reminders to schedule, and the list of common jobs. It has no UI, so its tests also run on Linux. |
| `HomeMaintenance/Data/` | Saved tasks and history (SwiftData). Every change goes through `TaskStore`, which saves it and updates the reminders. |
| `HomeMaintenance/Reminders/` | Hands reminders to iOS and handles the notification buttons. |
| `HomeMaintenance/Views/` | The screens (SwiftUI). |

Two decisions are worth knowing before you change the scheduling code:

- **Due dates are calendar days, not timestamps.** A job due on March 3 stays due on March 3 when the phone changes time zone.
- **iOS keeps at most 64 pending notifications per app and drops the rest without warning.** `ReminderPlanner` picks the most important 60. Each task's next reminder and due-day reminder come first, and repeats for overdue tasks fill what's left. The plan is refreshed whenever the app opens, a task changes, or a notification button is used.

## Tests

```bash
swift test --package-path MaintenanceKit
```

That runs the scheduling tests. In Xcode, **Product → Test** runs the UI tests. One of them waits up to two and a half minutes for a real notification to arrive, then marks the task done from it. Both sets run on GitHub for every push that changes this folder.
