# ui-schedule: simple on/off scheduler for Node-RED Dashboard 2.0

A scheduler node for Node-RED Dashboard 2.0 with a clean schedule editor that end users can manage themselves. It sends a plain `true` (on) or `false` (off) when a schedule fires, so there are no payloads to configure.

This is a fork of [node-red-dashboard-2-simple-scheduler](https://github.com/macdudeuk2/node-red-dashboard-2-simple-scheduler) by macdudeuk, used under the MIT licence. See [What's different from the original](#whats-different-from-the-original).

## Features

- Daily, weekly, one-time, timespan and duration schedules
- Fixed output: `true` when a schedule turns something on, `false` when it turns it off
- Simple On/Off choice for single-event schedules
- Schedules persist across Node-RED restarts (file or context store)
- Timezone support with automatic daylight saving handling
- Enable or disable each schedule with a toggle; edit, copy and delete from the menu

## Installation

From the Node-RED palette manager, search for `@jackcfl/node-red-dashboard-2-simpler-schedule` and install it.

Or from the command line, in your Node-RED user directory:

```bash
cd ~/.node-red
npm install @jackcfl/node-red-dashboard-2-simpler-schedule
```

Then restart Node-RED. Requires Node-RED 3.0 or later and Dashboard 2.0.

## Usage

1. Drag the **ui-schedule** node from the palette onto your flow.
2. Open it and choose a Dashboard 2.0 group. Optionally set a timezone and a persistence method.
3. Wire its output to whatever you want to switch.
4. Deploy, open the dashboard, and add schedules with **+ Add Schedule**.

## Schedule types

| Type | When it fires | Output |
|------|---------------|--------|
| Daily | Every day at a set time | `true` or `false`, as chosen in the **Action** dropdown |
| One-time | Once, at a set date and time | `true` or `false`, as chosen in the **Action** dropdown |
| Weekly | On the selected days, between a start and end time | `true` at the start, `false` at the end |
| Timespan | Every day, between a start and end time | `true` at the start, `false` at the end |
| Duration | When triggered with the play button, for a set number of minutes | `true` immediately, `false` when the time is up |

**Example:** charge an EV overnight with a weekly schedule from 21:00 to 07:00, or switch a pump off every day at 18:00 with a daily schedule set to Turn OFF.

## Disabling an active schedule

If you disable a schedule while it is on (a window that has started but not ended, or a running duration), the node sends `false` immediately and cancels the pending timers. This way a switch is never left on by a schedule that has been turned off.

## Output

Each time a schedule fires, the node sends:

- `msg.payload`: `true` (on) or `false` (off)
- `msg.topic`: the schedule name
- `msg.schedule`: details of the schedule
  - `id`: the schedule ID
  - `name`: the schedule name
  - `type`: `daily`, `weekly`, `once`, `timespan` or `duration`
  - `event`: `start` or `end`

## Persistence

- **File system** (default): schedules are saved as `scheduler-[node-id].json` in your Node-RED user directory.
- **Context store**: schedules are saved to a Node-RED context store of your choice. This needs a persistent store configured in `settings.js`.

Schedules load automatically when Node-RED starts.

## Timezone

Set a timezone in the node's settings using an IANA name such as `Pacific/Auckland`. Leave it empty to use the system timezone.

## Controlling schedules from a flow

Besides the dashboard, you can send messages to the node's input. Set `msg.topic` to one of these commands:

| Topic | `msg.payload` |
|-------|---------------|
| `add` or `update` | A schedule object |
| `remove` or `delete` | The schedule ID |
| `enable` or `disable` | The schedule ID |
| `trigger` | The schedule ID |
| `list` | (not used) |

For single-event schedules (daily and one-time), set `action` to `"on"` or `"off"` in the schedule object. Any payload fields from the original node are ignored.

## What's different from the original

- The output is always `true` or `false`. The original lets you type a payload and choose its type; this fork removes that.
- Daily and one-time schedules have an On/Off action dropdown.
- The editor colours follow the Dashboard 2.0 theme rather than fixed colours.
- The node type is `ui-simpler-schedule` and the package has a different name, so it installs alongside the original without a clash. Schedules saved by the original are not carried over.
- The build script works on Windows.

## Credits and licence

Based on [node-red-dashboard-2-simple-scheduler](https://github.com/macdudeuk2/node-red-dashboard-2-simple-scheduler) by macdudeuk. Released under the MIT licence; see the `LICENSE` file.

## Changelog

### 1.0.0
- First release of the fork: fixed true/false output, On/Off action for single-event schedules, theme-aware colours, renamed node and package.