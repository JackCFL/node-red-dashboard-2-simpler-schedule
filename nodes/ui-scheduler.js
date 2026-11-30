const version = '1.0.4'
const packageName = '@jackcfl/node-red-dashboard-2-simpler-schedule'

/* eslint-disable no-unused-vars */
const fs = require('fs')
const path = require('path')
// Timezone support - using TZDate from @date-fns/tz
const { TZDate } = require('@date-fns/tz')
const {
  addDays,
  setHours,
  setMinutes,
  isBefore,
  isAfter,
  isEqual,
  parseISO,
  startOfDay,
  differenceInMilliseconds
} = require('date-fns')

/**
 * Simpler Scheduler Node for Node-RED Dashboard 2.0
 *
 * Fork of macdudeuk's simple scheduler (MIT).
 *
 * How the output works:
 * - The node works out ONE combined state from all schedules and sends it as
 *   msg.payload (true or false). It only sends when that combined state changes.
 * - The output is true while ANY schedule is holding it on, and false only when
 *   ALL schedules are off.
 * - Weekly and timespan schedules hold the output on while their window is open.
 * - Duration schedules hold it on from the play button until the minutes run out.
 * - Daily and one-time schedules (and weekly with a single time) act as a switch:
 *   an ON action turns it on and it stays on until an OFF action turns it off.
 * - After a restart or deploy the node sends its current state once.
 */

const DAY_INDEX = {
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3,
  thursday: 4, friday: 5, saturday: 6
}
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6]

// Longest delay a JavaScript timer accepts (about 24.8 days). Longer waits are done in chunks.
const MAX_TIMER_MS = 2147483647

// Wait this long after the node starts before announcing the state, so the rest of
// the flow (and anything that restores saved settings) has finished starting.
const STARTUP_DELAY_MS = 5000

function parseHM (str) {
  const [h, m] = String(str || '00:00').split(':').map(Number)
  return [h || 0, m || 0]
}

// A schedule that holds the output on between a start and an end time
function isWindowSchedule (schedule) {
  return schedule.type === 'timespan' ||
    (schedule.type === 'weekly' && !!schedule.startTime && !!schedule.endTime)
}

// A schedule that fires once at a time and sets the output on or off
function isEventSchedule (schedule) {
  return schedule.type === 'daily' || schedule.type === 'once' ||
    (schedule.type === 'weekly' && !(schedule.startTime && schedule.endTime))
}

/**
 * Work out where a window schedule stands right now.
 * Returns { open, end, nextStart }. Looks at yesterday's window as well as today's,
 * so a window that started before midnight (e.g. 21:00 to 07:00) is found after midnight.
 */
function windowState (schedule, timezone, now) {
  const tzNow = new TZDate(now, timezone)
  const [startHours, startMinutes] = parseHM(schedule.startTime)
  const [endHours, endMinutes] = parseHM(schedule.endTime)
  const days = schedule.type === 'timespan'
    ? ALL_DAYS
    : (schedule.days || []).map(d => DAY_INDEX[d])

  let nextStart = null
  for (let offset = -1; offset <= 7; offset++) {
    const dayStart = addDays(startOfDay(tzNow), offset)
    if (!days.includes(dayStart.getDay())) continue

    const start = setHours(setMinutes(dayStart, startMinutes), startHours)
    let end = setHours(setMinutes(dayStart, endMinutes), endHours)
    if (isEqual(end, start)) continue // zero-length window: never opens
    if (isBefore(end, start)) end = addDays(end, 1) // runs overnight

    if (!isBefore(tzNow, start)) {
      if (isBefore(tzNow, end)) return { open: true, end, nextStart: null }
    } else if (!nextStart) {
      nextStart = start
    }
  }
  return { open: false, end: null, nextStart }
}

/**
 * Next time a single-event schedule (once, daily, weekly with one time) fires
 */
function calculateNextOccurrence (schedule, timezone, now) {
  const tzNow = new TZDate(now, timezone)
  const todayStart = startOfDay(tzNow)

  switch (schedule.type) {
    case 'once': {
      const tzScheduleDate = new TZDate(parseISO(schedule.date), timezone)
      if (isBefore(tzScheduleDate, tzNow)) {
        return null // Already passed
      }
      return tzScheduleDate
    }

    case 'daily': {
      const [hours, minutes] = parseHM(schedule.time)
      let nextDate = setHours(setMinutes(todayStart, minutes), hours)
      if (isBefore(nextDate, tzNow)) {
        nextDate = addDays(nextDate, 1)
      }
      return nextDate
    }

    case 'weekly': {
      const [hours, minutes] = parseHM(schedule.time || schedule.startTime || '09:00')
      const targetDays = (schedule.days || []).map(d => DAY_INDEX[d]).sort((a, b) => a - b)
      if (targetDays.length === 0) return null
      const currentDay = tzNow.getDay()

      let daysToAdd = null
      for (const targetDay of targetDays) {
        if (targetDay > currentDay) {
          daysToAdd = targetDay - currentDay
          break
        } else if (targetDay === currentDay) {
          const todayTime = setHours(setMinutes(todayStart, minutes), hours)
          if (isAfter(todayTime, tzNow)) {
            daysToAdd = 0
            break
          }
        }
      }
      if (daysToAdd === null) {
        daysToAdd = 7 - currentDay + targetDays[0]
      }

      let nextDate = addDays(todayStart, daysToAdd)
      nextDate = setHours(setMinutes(nextDate, minutes), hours)
      return nextDate
    }

    default:
      return null
  }
}

/**
 * Most recent time a single-event schedule fired (used to restore the switch state after a restart)
 */
function previousOccurrence (schedule, timezone, now) {
  const tzNow = new TZDate(now, timezone)

  if (schedule.type === 'once') {
    const date = new TZDate(parseISO(schedule.date), timezone)
    return isAfter(date, tzNow) ? null : date
  }

  if (schedule.type === 'daily') {
    const [hours, minutes] = parseHM(schedule.time)
    let time = setHours(setMinutes(startOfDay(tzNow), minutes), hours)
    if (isAfter(time, tzNow)) time = addDays(time, -1)
    return time
  }

  if (schedule.type === 'weekly') {
    const [hours, minutes] = parseHM(schedule.time || schedule.startTime || '09:00')
    const days = (schedule.days || []).map(d => DAY_INDEX[d])
    for (let offset = 0; offset >= -7; offset--) {
      const dayStart = addDays(startOfDay(tzNow), offset)
      if (!days.includes(dayStart.getDay())) continue
      const time = setHours(setMinutes(dayStart, minutes), hours)
      if (!isAfter(time, tzNow)) return time
    }
  }
  return null
}

/**
 * Main Node Definition
 */
module.exports = function (RED) {
  function SimpleSchedulerNode (config) {
    RED.nodes.createNode(this, config)

    const node = this
    node.name = config.name || 'Simpler Scheduler'

    // Get the Dashboard 2.0 group this widget belongs to
    const group = RED.nodes.getNode(config.group)

    node.timezone = config.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone
    node.persistence = config.persistence || 'context' // 'context' or 'file'
    node.contextStore = config.contextStore || 'default'

    // Schedule storage
    node.schedules = []
    node.timers = {}

    // Output state
    node.active = new Set() // ids of window and duration schedules that are on right now
    node.latchOn = false // switch state set by daily / one-time ON and OFF actions
    node.latchBy = null // id of the schedule that last set the switch
    node.lastSent = undefined // last combined state sent

    function filePath () {
      return path.join(RED.settings.userDir, 'scheduler-' + node.id + '.json')
    }

    function readScheduleFile (file) {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (!Array.isArray(data)) throw new Error('file does not contain a list of schedules')
      return data
    }

    // Load schedules from persistence
    node.loadSchedules = function (callback) {
      if (node.persistence === 'context') {
        node.context().get('schedules', node.contextStore, (err, schedules) => {
          if (!err && schedules && Array.isArray(schedules)) {
            node.schedules = schedules
          } else {
            node.schedules = []
          }
          if (callback) callback()
        })
      } else if (node.persistence === 'file') {
        const file = filePath()
        let loaded = null
        // Try the main file first, then the backup copy kept from the previous save
        for (const candidate of [file, file + '.bak']) {
          if (!fs.existsSync(candidate)) continue
          try {
            loaded = readScheduleFile(candidate)
            if (candidate !== file) node.warn('Schedule file was unreadable, restored from backup')
            break
          } catch (err) {
            node.error('Error loading schedules from ' + candidate + ': ' + err.message)
          }
        }
        node.schedules = loaded || []
        if (callback) callback()
      }
    }

    // Save schedules to persistence
    node.saveSchedules = function () {
      try {
        if (node.persistence === 'context') {
          node.context().set('schedules', node.schedules, node.contextStore)
        } else if (node.persistence === 'file') {
          // Write to a temp file, keep the previous good file as a backup, then rename.
          // A power cut part-way through can no longer leave a half-written schedule file.
          const file = filePath()
          const tmp = file + '.tmp'
          const fd = fs.openSync(tmp, 'w')
          try {
            fs.writeSync(fd, JSON.stringify(node.schedules, null, 2), 0, 'utf8')
            fs.fsyncSync(fd)
          } finally {
            fs.closeSync(fd)
          }
          if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bak')
          fs.renameSync(tmp, file)
        }
      } catch (err) {
        node.error('Error saving schedules: ' + err.message)
      }
    }

    // ---- Timers -----------------------------------------------------------

    function clearTimer (key) {
      if (node.timers[key]) {
        clearTimeout(node.timers[key])
        delete node.timers[key]
      }
    }

    // Run callback at "when". Waits longer than the timer limit are done in chunks.
    function setTimer (key, when, callback) {
      clearTimer(key)
      const remaining = differenceInMilliseconds(when, new Date())
      const delay = Math.min(Math.max(remaining, 250), MAX_TIMER_MS)
      node.timers[key] = setTimeout(() => {
        delete node.timers[key]
        if (differenceInMilliseconds(when, new Date()) > 1000) {
          setTimer(key, when, callback) // woke early (long wait chunk): keep waiting
          return
        }
        callback()
      }, delay)
    }

    // ---- Output state -----------------------------------------------------

    node.activeNames = function () {
      const names = node.schedules.filter(s => node.active.has(s.id)).map(s => s.name)
      if (node.latchOn && node.latchBy) {
        const owner = node.schedules.find(s => s.id === node.latchBy)
        if (owner && !names.includes(owner.name)) names.push(owner.name)
      }
      return names
    }

    // Show the combined state on the node's status badge
    node.updateStatus = function () {
      const combined = node.latchOn || node.active.size > 0
      const names = node.activeNames()
      node.status({
        fill: combined ? 'green' : 'grey',
        shape: 'dot',
        text: combined ? 'ON: ' + names.join(', ') : 'OFF'
      })
      return combined
    }

    // Work out the combined state and send it if it has changed (or if forced)
    node.evaluate = function (schedule, event, force) {
      const combined = node.updateStatus()
      const names = node.activeNames()

      if (!force && combined === node.lastSent) return
      node.lastSent = combined

      node.send({
        payload: combined,
        topic: schedule ? schedule.name : 'scheduler',
        schedule: schedule
          ? {
              id: schedule.id,
              name: schedule.name,
              type: schedule.type,
              event: event || (combined ? 'start' : 'end')
            }
          : { event: event || 'state' },
        active: names
      })
    }

    // ---- Arming schedules -------------------------------------------------

    // Window schedules: keep track of whether the window is open, and wake at its next edge
    function armWindow (schedule) {
      const state = windowState(schedule, node.timezone, new Date())
      if (state.open) node.active.add(schedule.id)
      else node.active.delete(schedule.id)

      const when = state.open ? state.end : state.nextStart
      if (!when) {
        clearTimer(schedule.id)
        return
      }
      setTimer(schedule.id, when, () => {
        const wasOpen = node.active.has(schedule.id)
        armWindow(schedule)
        const isOpen = node.active.has(schedule.id)
        if (wasOpen !== isOpen) node.evaluate(schedule)
      })
    }

    // Single-event schedules: set the switch at the scheduled time
    function armEvent (schedule, base) {
      const next = calculateNextOccurrence(schedule, node.timezone, base || new Date())
      if (!next) return
      setTimer(schedule.id, next, () => {
        node.latchOn = schedule.action !== 'off'
        node.latchBy = schedule.id
        node.evaluate(schedule)
        if (schedule.type !== 'once') {
          // look for the next one from just after this one, in case the timer woke slightly early
          armEvent(schedule, new Date(Math.max(Date.now(), next.getTime() + 1000)))
        }
      })
    }

    function armSchedule (schedule) {
      if (!schedule.enabled) return
      if (isWindowSchedule(schedule)) armWindow(schedule)
      else if (isEventSchedule(schedule)) armEvent(schedule)
      // duration schedules only run when triggered
    }

    // Stop everything one schedule has running and take it out of the output state
    function clearSchedule (id, keepSwitch) {
      clearTimer(id)
      clearTimer(id + '-duration')
      node.active.delete(id)
      if (!keepSwitch && node.latchBy === id) {
        node.latchOn = false
        node.latchBy = null
      }
    }

    // After a restart, work out the switch state from the most recent daily / one-time action
    node.catchUpSwitch = function () {
      const now = new Date()
      let latest = null
      node.schedules.forEach(schedule => {
        if (!schedule.enabled || !isEventSchedule(schedule)) return
        const previous = previousOccurrence(schedule, node.timezone, now)
        if (!previous) return
        // a one-time action only counts if it happened in the last 24 hours
        if (schedule.type === 'once' && differenceInMilliseconds(now, previous) > 86400000) return
        if (!latest || isAfter(previous, latest.time)) latest = { time: previous, schedule }
      })
      if (latest) {
        node.latchOn = latest.schedule.action !== 'off'
        node.latchBy = latest.schedule.id
      }
    }

    // ---- Changing schedules -----------------------------------------------

    node.addOrUpdate = function (schedule) {
      if (!schedule || typeof schedule !== 'object') return
      if (!schedule.id) {
        schedule.id = 'schedule-' + Date.now() + '-' + Math.random().toString(36).substr(2, 9)
      }
      if (!schedule.name) {
        node.error('Schedule name is required')
        return
      }

      const index = node.schedules.findIndex(s => s.id === schedule.id)
      const old = index >= 0 ? node.schedules[index] : null

      // A running duration keeps counting down when it is edited
      const keepRunning = old && old.type === 'duration' && schedule.type === 'duration' &&
        schedule.enabled && node.active.has(schedule.id)
      if (!keepRunning) clearSchedule(schedule.id, !!schedule.enabled)

      if (index >= 0) node.schedules[index] = schedule
      else node.schedules.push(schedule)

      armSchedule(schedule)
      node.saveSchedules()
      node.evaluate(schedule)
    }

    node.removeSchedule = function (id) {
      const schedule = node.schedules.find(s => s.id === id)
      if (!schedule) return
      clearSchedule(id, false)
      node.schedules = node.schedules.filter(s => s.id !== id)
      node.saveSchedules()
      node.evaluate(schedule)
    }

    node.setEnabled = function (id, enabled) {
      const schedule = node.schedules.find(s => s.id === id)
      if (!schedule || schedule.enabled === enabled) return
      schedule.enabled = enabled
      clearSchedule(id, enabled)
      if (enabled) armSchedule(schedule)
      node.saveSchedules()
      node.evaluate(schedule)
    }

    // Start a duration schedule (play button). Pressing it again restarts the countdown.
    node.triggerDuration = function (id) {
      const schedule = node.schedules.find(s => s.id === id)
      if (!schedule || schedule.type !== 'duration' || !schedule.enabled) return
      const minutes = Number(schedule.durationMinutes) || 0
      if (minutes <= 0) return

      node.active.add(schedule.id)
      setTimer(schedule.id + '-duration', new Date(Date.now() + minutes * 60000), () => {
        node.active.delete(schedule.id)
        node.evaluate(schedule)
      })
      node.evaluate(schedule)
    }

    // One place that handles every command, whether it comes from the dashboard or a message
    node.runCommand = function (action, payload) {
      try {
        switch (action) {
          case 'add':
          case 'update':
            node.addOrUpdate(payload)
            break
          case 'remove':
          case 'delete':
            node.removeSchedule(payload)
            break
          case 'enable':
            node.setEnabled(payload, true)
            break
          case 'disable':
            node.setEnabled(payload, false)
            break
          case 'trigger':
            node.triggerDuration(payload)
            break
          case 'resend':
            node.evaluate(null, 'resend', true)
            break
          default:
            break // 'list' and anything unknown: nothing to do
        }
      } catch (err) {
        node.error('Error running schedule command "' + action + '": ' + err.message)
      }
    }

    // Initialize - load schedules, arm them, then announce the state once
    node.loadSchedules(() => {
      node.schedules.forEach(armSchedule)
      node.catchUpSwitch()
      node.updateStatus() // show the state on the badge straight away; the message follows below
      node.timers.startup = setTimeout(() => {
        delete node.timers.startup
        node.evaluate(null, 'startup', true)
      }, STARTUP_DELAY_MS)
    })

    // Handle input messages (from UI or programmatic control)
    node.on('input', function (msg) {
      const fromUi = msg.ui_update || msg.action
      const action = fromUi ? (msg.action || msg.ui_update?.action) : (msg.topic || msg.command)
      const payload = fromUi ? (msg.payload || msg.ui_update?.payload) : msg.payload
      node.runCommand(action, payload)
    })

    // Register widget with Dashboard 2.0
    if (group) {
      const evts = {
        onSocket: {
          'widget-action': function (conn, id, msg) {
            if (id === node.id && msg && msg.action) {
              handleWidgetAction({ action: msg.action, payload: msg.payload }, conn, id)
            }
          },
          'widget-load': function (conn, id) {
            if (id === node.id) {
              conn.emit('msg-input:' + id, {
                payload: {
                  command: 'schedules-updated',
                  schedules: node.schedules
                }
              })
            }
          }
        }
      }
      // Pass node name to widget
      const widgetConfig = {
        ...config,
        name: node.name
      }
      group.register(node, widgetConfig, evts)
    } else {
      node.error('No group configured')
    }

    // Handle a command from the dashboard, then send the schedule list back to it
    function handleWidgetAction (msg, conn, widgetId) {
      node.runCommand(msg.action, msg.payload)
      if (conn && widgetId) {
        conn.emit('msg-input:' + widgetId, {
          payload: {
            command: 'schedules-updated',
            schedules: node.schedules
          }
        })
      }
    }

    // Handle close
    node.on('close', function () {
      Object.values(node.timers).forEach(timer => clearTimeout(timer))
      node.timers = {}
    })
  }

  RED.nodes.registerType('ui-simpler-schedule', SimpleSchedulerNode)
}