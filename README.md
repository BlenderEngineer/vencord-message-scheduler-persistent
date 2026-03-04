# Message Scheduler (Persistent)

An improved Vencord plugin that allows you to schedule Discord messages to be sent at a specific time or after a delay.

Unlike the original plugin, this version features **persistent storage** across restarts, meaning your scheduled messages will not be lost if you close Discord, restart your computer, or temporarily disable the plugin. It also supports absolute dates.

## Installation

1. Navigate to your Vencord user plugins directory (usually `~/Vencord/src/userplugins/`)
2. Clone this repository: `git clone https://github.com/BlenderEngineer/vencord-message-scheduler-persistent.git messageScheduler`
3. Rebuild your Vencord instance: `pnpm build` (or your preferred build command)
4. Make sure you enable "MessageScheduler" in your Vencord Plugins list.

## Features

- **Persistent**: Survives Discord restarts. Queued messages are saved to Vencord's local store.
- **Absolute Dates**: Support for scheduling messages out for days, months, or years ahead of time (e.g. `2026-08-01 12:00`).
- **Exact Times**: Support for exact times later today / tomorrow (e.g. `3:30pm`, `15:45`).
- **Relative Times**: Support for relative time delays (e.g., `1h30m`, `2d`, `45s`).
- **Cancellations**: Cancel any queued messages securely using their unique ID.
- **Notifications**: Optional system toasts when messages are scheduled and successfully sent.

## Commands

### `/schedule`
Schedule a message to be sent later.

**Options:**
- `message`: The message content to send
- `time`: When to send the message (e.g., `1h30m`, `3:30pm`, `2026-08-01`)

### `/scheduled`
List all scheduled messages for the current channel.

### `/cancel-scheduled`
Cancel a scheduled message.

**Options:**
- `index`: The index of the message to cancel (use `/scheduled` to see indices)

## Settings

- **Show Notifications**: Toggle notifications when messages are scheduled and sent
- **Saved Messages**: (Internal Storage) Stores your queued message data. DO NOT edit this directly.

## Examples

- `/schedule message: What's up! time: 30m` - Send "What's up!" in 30 minutes
- `/schedule message: Good morning! time: 8:00am` - Send "Good morning!" at 8:00 AM
- `/schedule message: Happy Birthday! time: 2026-08-01 12:00` - Send "Happy Birthday!" on August 1st, 2026 at noon.
